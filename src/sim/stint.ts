import { posLabel } from './vessel';
import type { Sim } from './sim';
import type { Container, GateDecision, YardTrace } from './types';
import { labourPaid, SHIFT_HOURS, OVERTIME_RATE } from './quay/labour';
import { COST_KINDS } from './ledger';
import { lastBox } from './quay/forecast';
import { shipRate } from './systems/constants';
import { berthOutlook } from './quay/cards';

/**
 * Stint debrief (docs/01 §3 Act I): real KPI names, an INVENTED score (A-022) and the mistakes that cost points.
 * Pure function of the simulation state, so it can be shown live during the stint too.
 */
export interface ReportLine { label: string; value: string; term?: string; note?: string }
export interface StintReport {
  role: 'gate' | 'yard' | 'quay';
  title: string;
  minutes: number;
  over: boolean;
  score: number;
  grade: string;
  lines: ReportLine[];
  penalties: { what: string; points: number }[];
  mistakes: string[];
  /** Truck id behind each mistake (gate only; same order as `mistakes`), for the review pop-up. */
  mistakeRefs: number[];
  /** Grade per dimension alongside the overall total (owner decision 2026-12-14). */
  dims: Dim[];
  /** Yard: the biggest time losses with their causes (pillars §6). */
  losses: YardTrace[];
  /** Quay: each of the supervisor's calls, what was decided and what the forecast said it would do. */
  calls: string[];
  /** Quay (C5): each decision you took, in order, and whether a "what if I hadn't?" replay applies to it. */
  decisions?: QuayDecision[];
  /** Quay (C5): where the cranes' time went, biggest first, each tied to the decision before it that touched it. */
  timeWent?: string[];
}
/**
 * One of your decisions (C5). `idx` is its place in Sim.commandLog; `whatIf`: 'drop' replays the night without it,
 * 'split' replays it with the supervisor's even split instead of yours, null: no replay (a default, or same as one).
 */
export interface QuayDecision { idx: number; t: number; kind: string; text: string; cranes: number[] | 'all'; pos: number[] | 'all'; whatIf: 'drop' | 'split' | null }

/** The quay stint's outcome, for the debrief and for its "what if" replays (game/whatif.ts). */
export function quayOutcome(sim: Sim): { last: number; labour: number; short: number; cost: number; late?: number } {
  if (sim.manager) return managerOutcome(sim);
  const call = sim.stintCall!;
  const snap = sim.stintSnap;
  const done = call.status !== 'working' && call.tLastMove > 0;
  const last = done ? call.tLastMove : call.status === 'working' ? lastBox(sim.forecastNow()) : NaN;
  const costAt = (L: typeof sim.ledger) => COST_KINDS.reduce((a, k) => a + (L.total[k.kind] ?? 0), 0);
  return {
    last,
    labour: labourPaid(sim.kpi) - (snap ? labourPaid(snap.kpi) : 0),
    short: sim.kpi.shortShipped - (snap ? snap.kpi.shortShipped : 0),
    cost: costAt(sim.ledger),
  };
}

/** D5: a ship at another berth, as your night left her: her last box (done, or forecast), her window, her wait at anchor. */
export interface OtherShip { name: string; berth: string; last: number; forecast: boolean; estimate: boolean; deadline: number; late: number; wait: number; early: number }

/** D5: the other berths' ships in the stint: those that were working, alongside or waiting while you ran berth 1. */
export function otherShips(sim: Sim, t0: number, t1: number, all = false): OtherShip[] {
  const out: OtherShip[] = [];
  // Your ship done, a crane you borrowed goes back to its own berth (scenario craneReturn): her outlook counts it.
  const own = sim.stintCall;
  const back = sim.scenario.craneReturn && own && own.status !== 'working' ? Math.max(0, sim.berths[0].cranes.length - (sim.scenario.berthCranes?.[0] ?? 0)) : 0;
  const dl = (sailBy: number) => (sailBy >= 0 ? Math.ceil((sailBy - 20 * 60) / 300) * 300 : -1);
  for (const c of sim.calls) {
    if ((c.berth === 0 && !all) || (c.status === 'gone' && c.tLastMove < t0)) continue;
    let last = NaN, forecast = false, estimate = false;
    if (c.tLastMove > 0 && c.status !== 'working') last = c.tLastMove;
    else {
      const extra = c.berth === 1 ? back : 0;
      const moves = sim.wis.filter((w) => w.call === c.id && (w.kind === 'DSCH' || w.kind === 'LOAD') && w.status !== 'DONE').length;
      const ol = berthOutlook(sim, c.berth, { name: c.name, arrived: c.tArrived, sailBy: c.sailBy, moves, approach: c.tApproach }, extra);
      last = c.status === 'working' ? (extra ? ol.curDone : sim.inBerth(c.berth, () => lastBox(sim.forecastNow()))) : ol.done;
      // E4: a ship not yet working (approaching, or berthing) is an estimate; at work, the lanes' forecast.
      forecast = true; estimate = c.status !== 'working';
    }
    const deadline = c.deadline >= 0 ? c.deadline : dl(c.sailBy);
    out.push({ name: c.name, berth: sim.berths[c.berth].name, last, forecast, estimate, deadline, late: Number.isFinite(last) && deadline >= 0 ? last - deadline : 0, wait: Math.max(0, c.tApproach - c.tArrived), early: c.eta - c.tArrived });
  }
  const sc = sim.scenario;
  for (const a of sim.anchorage) {
    const b = a.visit.berth ?? 0;
    if (b === 0 && !all) continue;
    const moves = (a.visit.discharge ?? sc.discharge) + (a.visit.load ?? sc.load);
    const last = berthOutlook(sim, b, { name: a.visit.name, arrived: a.arrived, sailBy: a.visit.sailBy * 60, moves, approach: -1 }, b === 1 ? back : 0).done;
    const deadline = dl(a.visit.sailBy * 60);
    out.push({ name: a.visit.name, berth: sim.berths[b].name, last, forecast: true, estimate: true, deadline, late: deadline >= 0 ? last - deadline : 0, wait: Math.max(0, t1 - a.arrived), early: a.visit.eta * 60 - a.arrived });
  }
  return out;
}

/** The call raised for each kind of wait. */
const CAUSE_CALL: Record<string, string> = { tractor: 'noTractors', yard: 'slowYard', rail: 'railHeld', down: 'breakdown', lashing: 'lashHold' };
const CAUSE: Record<string, string> = { tractor: 'waiting for tractors', yard: 'waiting on the yard', rail: 'waiting on the rail for its neighbour', down: 'broken down', lashing: 'held by the lashers' };

/** C5: your decisions in the stint, and the supervisor's defaults where you left a call. */
export function quayDecisions(sim: Sim, t0: number): QuayDecision[] {
  const call = sim.stintCall!;
  const name = (k: number) => sim.cranes[k]?.name ?? `crane ${k}`;
  const out: QuayDecision[] = [];
  sim.commandLog.forEach((e, idx) => {
    if (e.t < t0 - 1 || e.rejected) return;
    const c = e.cmd;
    // Another berth's cranes (D5) are left out of the split's line unless you gave them bays (you can't).
    const yours = (k: number) => k < (sim.scenario.berthCranes?.[0] ?? Infinity);
    if (c.type === 'PLAN_SPLIT') out.push({ idx, t: e.t, kind: c.type, text: `Your split: ${c.groups.map((g, k) => (g.length || yours(k) ? `${name(k)} ${g.length ? g.map((p) => posLabel(call, p)).join(', ') : 'none'}` : '')).filter(Boolean).join(' · ')}`, cranes: 'all', pos: 'all', whatIf: 'split' });
    else if (c.type === 'MOVE_POS') out.push({ idx, t: e.t, kind: c.type, text: `Moved bay ${posLabel(call, c.pos)} to ${name(c.crane)}${c.at !== undefined ? ` (its bay no. ${c.at + 1})` : ''}`, cranes: [c.crane], pos: [c.pos], whatIf: 'drop' });
    else if (c.type === 'FEED_FIRST') out.push({ idx, t: e.t, kind: c.type, text: `Feed first: ${c.crane >= 0 ? name(c.crane) : 'off'}`, cranes: c.crane >= 0 ? [c.crane] : 'all', pos: [], whatIf: 'drop' });
    else if (c.type === 'CALL_CRANE') out.push({ idx, t: e.t, kind: c.type, text: `Called ${name(c.crane)} to the ship`, cranes: 'all', pos: 'all', whatIf: 'drop' });
    else if (c.type === 'RELEASE_CRANE') out.push({ idx, t: e.t, kind: c.type, text: `Released ${name(c.crane)}`, cranes: 'all', pos: 'all', whatIf: 'drop' });
    else if (c.type === 'TRACTOR_MODE') out.push({ idx, t: e.t, kind: c.type, text: `Tractors: ${c.mode === 'fixed' ? `fixed${c.sizes ? ` (${c.sizes.join('/')})` : ''}` : 'pooled'}`, cranes: 'all', pos: [], whatIf: 'drop' });
    else if (c.type === 'ANSWER_CARD') {
      const k = sim.cards[c.id];
      if (!k || k.answer !== c.option) return;
      const o = k.options.find((x) => x.id === c.option);
      out.push({ idx, t: e.t, kind: k.kind, text: `${k.title} <b>${o?.label ?? c.option}</b>${c.option === k.def ? ' (the default anyway)' : ''}`, cranes: k.cranes.length ? k.cranes : [k.crane], pos: k.pos >= 0 ? [k.pos] : [], whatIf: c.option === k.def ? null : 'drop' });
    }
  });
  for (const k of sim.cards) if (k.status === 'expired' && k.t >= t0) {
    const o = k.options.find((x) => x.id === k.def);
    out.push({ idx: -1, t: k.expires, kind: k.kind, text: `${k.title} <b>${o?.label ?? k.def}</b> (no answer: the supervisor's default)`, cranes: k.cranes.length ? k.cranes : [k.crane], pos: k.pos >= 0 ? [k.pos] : [], whatIf: null });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** C5: the biggest stretches of crane time lost, by crane, bay and cause, each with the last decision that touched them. */
export function quayTimeWent(sim: Sim, t0: number, decisions: QuayDecision[]): string[] {
  const call = sim.stintCall!;
  const groups = new Map<string, { crane: number; pos: number; cause: string; sec: number; first: number }>();
  for (const s of sim.waitSegs) {
    if (s.end < t0 || (s.call !== undefined && s.call !== call.id)) continue; // D5: your ship's waits only
    const key = `${s.crane}|${s.pos}|${s.cause}`;
    const g = groups.get(key) ?? { crane: s.crane, pos: s.pos, cause: s.cause, sec: 0, first: s.start };
    g.sec += s.end - Math.max(s.start, t0); g.first = Math.min(g.first, Math.max(s.start, t0));
    groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.sec >= 120).sort((a, b) => b.sec - a.sec).slice(0, 6).map((g) => {
    // The decision behind it: the call about this kind of trouble on this crane or bay, else the latest decision about
    // this bay, else the latest about this crane (your split touches every crane).
    const prior = [...decisions].reverse().filter((d) => d.t <= g.first + 60);
    const onCrane = (d: QuayDecision) => d.cranes === 'all' || d.cranes.includes(g.crane);
    const onPos = (d: QuayDecision) => d.pos !== 'all' && d.pos.includes(g.pos);
    const before = prior.find((d) => d.kind === CAUSE_CALL[g.cause] && (onPos(d) || onCrane(d))) ?? prior.find(onPos) ?? prior.find(onCrane);
    const where = g.pos >= 0 ? ` at ${posLabel(call, g.pos)}` : '';
    const link = before ? ` <span class="dim">Before it: ${fmtT(before.t)} ${before.text}.</span>` : ' <span class="dim">No decision of yours touched it before.</span>';
    return `${sim.cranes[g.crane].name}${where}: <b>${Math.round(g.sec / 60)} min</b> ${CAUSE[g.cause] ?? g.cause} (from ${fmtT(g.first)}).${link}`;
  });
}
export interface Dim { key: string; label: string; score: number; grade: string }

const grade = (s: number) => (s >= 90 ? 'A' : s >= 75 ? 'B' : s >= 60 ? 'C' : s >= 40 ? 'D' : 'E');
const mm = (sec: number) => `${(sec / 60).toFixed(1)} min`;

export function stintReport(sim: Sim): StintReport | null {
  const s = sim.scenario.stint;
  if (!s || !sim.stintActive) return null;
  const t0 = s.start;
  const t1 = Math.min(sim.t, s.start + s.length);
  const minutes = (t1 - t0) / 60;
  return s.role === 'gate' ? gateReport(sim, t0, t1, minutes) : s.role === 'quay' ? (sim.manager ? managerReport(sim, t0, t1, minutes) : quayReport(sim, t0, t1, minutes)) : yardReport(sim, t0, t1, minutes);
}

type Penalty = { what: string; points: number; dim: string };
/** Dimensions: key, label and the most points its penalties can take (a dimension's grade is its share kept). */
type DimDef = { key: string; label: string; max: number };

function finish(role: StintReport['role'], title: string, minutes: number, over: boolean, lines: ReportLine[], penalties: Penalty[], defs: DimDef[], mistakes: string[], mistakeRefs: number[] = [], losses: YardTrace[] = [], calls: string[] = []): StintReport {
  const lost = penalties.reduce((a, p) => a + p.points, 0);
  const score = Math.max(0, Math.round(100 - lost));
  const dims = defs.map((d) => {
    const p = penalties.filter((x) => x.dim === d.key).reduce((a, x) => a + x.points, 0);
    const sc = Math.max(0, Math.round(100 * (1 - p / d.max)));
    return { key: d.key, label: d.label, score: sc, grade: grade(sc) };
  });
  return { role, title, minutes, over, score, grade: grade(score), lines, penalties: penalties.filter((p) => p.points > 0.5).map(({ what, points }) => ({ what, points })), mistakes, mistakeRefs, dims, losses, calls };
}

function gateReport(sim: Sim, t0: number, t1: number, minutes: number): StintReport {
  const ls = sim.landside!;
  const decided = ls.decisions.filter((d) => d.t >= t0 && d.t <= t1 && d.d.by === 'player');
  const count = (k: GateDecision['kind']) => decided.filter((d) => d.d.kind === k).length;
  const all = [...ls.done, ...ls.trucks];
  // Every truck that reached a gate lane during the stint: how long it waited for the clerk.
  const atGate = all.filter((k) => k.tGate >= t0 && k.tGate <= t1);
  const waits = atGate.map((k) => (k.tDecision >= 0 ? k.tDecision : t1) - k.tGate);
  const avgWait = waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 0;
  const finished = ls.done.filter((k) => k.tGate >= t0 && k.tOut >= 0 && k.tOut <= t1 && !k.refused);
  const turn = finished.length ? finished.reduce((a, k) => a + (k.tOut - k.tGate), 0) / finished.length : 0;
  const tickets = decided.filter((d) => d.d.action === 'TROUBLE').length;
  const queued = all.filter((k) => k.tArrive <= t1 && (k.tGate < 0 || k.tGate > t1) && k.tArrive >= t0 - 3600).length;
  const held = ls.done.filter((k) => k.tOut >= t0 && k.tOut <= t1 && k.decision?.kind === 'wrongAdmit' && (k.gcase === 'CUSTOMS_HOLD' || k.gcase === 'LINE_HOLD')).length;
  const lines: ReportLine[] = [
    { label: 'Gate transactions', value: `${decided.length} (${(decided.length / Math.max(1, minutes / 60)).toFixed(0)}/h)`, term: 'Gate' },
    { label: 'Correct decisions', value: decided.length ? `${decided.filter((d) => d.d.correct).length} of ${decided.length}` : '-' },
    { label: 'Avg time at the gate lane', value: mm(avgWait), note: 'arrival at the lane to your decision' },
    { label: 'Truck turn time (in-gate to out-gate)', value: finished.length ? mm(turn) : '-', term: 'TurnTime' },
    { label: 'Trouble ticket rate', value: decided.length ? `${Math.round((100 * tickets) / decided.length)}%` : '-', term: 'Trouble', note: 'real terminals: about 5%' },
    { label: 'Trucks still queuing outside', value: String(queued) },
  ];
  const penalties: Penalty[] = [
    { what: `Admitted a truck that should have been stopped (${count('wrongAdmit')})`, points: 15 * count('wrongAdmit'), dim: 'security' },
    { what: `Box on hold left the terminal (${held})`, points: 10 * held, dim: 'security' },
    { what: `Wrong box number recorded (${count('inventory')})`, points: 10 * count('inventory'), dim: 'records' },
    { what: `Refused a truck that could be fixed (${count('wrongRefuse')})`, points: 6 * count('wrongRefuse'), dim: 'service' },
    { what: `Needless trouble tickets (${count('needlessTicket')})`, points: 4 * count('needlessTicket'), dim: 'service' },
    { what: `Unfixable problem sent to the window (${count('slowButSafe')})`, points: 2 * count('slowButSafe'), dim: 'service' },
    { what: `Wrong reason given (${count('wrongReason')})`, points: 2 * count('wrongReason'), dim: 'records' },
    { what: `Slow gate (avg ${mm(avgWait)} per truck; target under 2 min)`, points: Math.min(40, Math.max(0, (avgWait - 120) / 60) * 4), dim: 'speed' },
  ];
  const defs: DimDef[] = [
    { key: 'security', label: 'Nothing wrong got through', max: 30 },
    { key: 'service', label: 'Hauliers served fairly', max: 24 },
    { key: 'records', label: 'Records right', max: 20 },
    { key: 'speed', label: 'Gate speed', max: 40 },
  ];
  const wrong = decided.filter((d) => !d.d.correct);
  const mistakes = wrong.map((d) => `${fmtT(d.t)} ${d.plate}: ${d.d.verdict}. Should be: ${d.d.expected}.`);
  return finish('gate', sim.scenario.stint!.title, minutes, sim.stintEnded, lines, penalties, defs, mistakes, wrong.map((d) => d.truck));
}

/** #116: each series ship whose last box fell in [t0, t1] (or still working at t1, on the forecast): against her window. */
export interface ShipResult { call: number; name: string; last: number; deadline: number; late: number; rate: number; waitYard: number; forecast: boolean }
export function shipResults(sim: Sim, t0: number, t1: number): ShipResult[] {
  const out: ShipResult[] = [];
  for (const c of sim.calls) {
    if (c.deadline < 0 || c.tFirstMove < 0) continue;
    const done = c.tLastMove >= 0 && c.status !== 'working';
    if (done && (c.tLastMove < t0 || c.tLastMove > t1)) continue;
    if (!done && (c.status !== 'working' || sim.t < t1 - 1)) continue;
    const last = done ? c.tLastMove : sim.inBerth(c.berth, () => lastBox(sim.forecastNow()));
    if (!Number.isFinite(last)) continue;
    const hrs = ((done ? c.tLastMove : sim.t) - c.tFirstMove) / 3600;
    out.push({ call: c.id, name: c.name, last, deadline: c.deadline, late: last - c.deadline, rate: hrs > 0 ? c.moves / hrs : 0, waitYard: c.waitYard ?? 0, forecast: !done });
  }
  return out;
}

function yardReport(sim: Sim, t0: number, t1: number, minutes: number): StintReport {
  const s = sim.scenario.stint!;
  const r = sim.rs[s.rs ?? 0];
  const snap = sim.stintSnap!;
  // #88: you drive every machine (a shared zone, or one each half): count them all, and all their zones.
  const mine = s.rsAll ? sim.rs : [r];
  const zones = [...new Set(mine.map((m) => m.zone))];
  const sum = (f: (m: typeof r) => number) => mine.reduce((a, m) => a + f(m), 0);
  const moves = sum((m) => m.stats.takes + m.stats.gives - snap.rsStats[m.id].takes - snap.rsStats[m.id].gives);
  const shifts = sum((m) => m.stats.shifts - snap.rsStats[m.id].shifts);
  const wait = zones.reduce((a, z) => a + sim.kpi.tpWait[z] - snap.kpi.tpWait[z], 0);
  const avgWait = moves > 0 ? wait / moves : wait;
  const craneWait = (sim.kpi.craneWaitTractor + sim.kpi.craneWaitYard) - (snap.kpi.craneWaitTractor + snap.kpi.craneWaitYard);
  const blocked = zones.reduce((a, z) => a + blockedBoxes(sim, z), 0);
  const blockedDelta = blocked - zones.reduce((a, z) => a + snap.blocked[sim.rs.findIndex((m) => m.zone === z)], 0);
  const perH = moves / Math.max(1e-6, minutes / 60);
  const lines: ReportLine[] = [
    { label: 'Productive moves', value: `${moves} (${perH.toFixed(1)}/h)`, note: 'boxes onto or off a vehicle' },
    { label: 'Rehandles', value: `${shifts}${moves ? ` (${(shifts / moves).toFixed(2)} per move)` : ''}`, term: 'Rehandle' },
    { label: 'Avg vehicle wait at your TPs', value: mm(avgWait), term: 'TP', note: 'ready at a transfer point, waiting for you' },
    { label: 'Crane waiting (tractors + yard)', value: mm(craneWait), term: 'Starvation' },
    { label: 'Blocked boxes in your bays', value: `${blocked} (${blockedDelta >= 0 ? '+' : ''}${blockedDelta} since you started)`, term: 'Blocked', note: 'boxes with a later-leaving box on top: future rehandles' },
  ];
  if (mine.length > 1) {
    // Each machine's share, and the minutes lost to the other one being in the way (YM2).
    for (const m of mine) {
      const n = m.stats.takes + m.stats.gives - snap.rsStats[m.id].takes - snap.rsStats[m.id].gives;
      const idle = m.idle - snap.rsIdle[m.id], way = (m.stats.inWay ?? 0) - (snap.rsStats[m.id].inWay ?? 0);
      lines.push({ label: `${m.name}`, value: `${n} moves · idle ${mm(idle)} · waited for the other ${mm(way)}`, note: 'idle: no order to work; waited: the other machine in the way' });
    }
  }
  // Counts scale with the work: two cranes feeding the yard (Act I · 3d) bring twice the boxes. One crane: as before.
  const per = Math.max(1, sim.cranes.length);
  const penalties: Penalty[] = [
    { what: `Rehandles (${shifts})`, points: Math.min(30, (shifts / per) * 1.5), dim: 'rehandles' },
    { what: `Vehicles waited ${mm(avgWait)} per move (target under 4 min)`, points: Math.min(30, Math.max(0, (avgWait - 240) / 60) * 3), dim: 'wait' },
    { what: `Low productivity (${perH.toFixed(1)} moves/h; target ${12 * mine.length}+)`, points: Math.min(30, Math.max(0, 12 * mine.length - perH) * 3 / mine.length), dim: 'moves' },
    { what: `More blocked boxes than you started with (+${Math.max(0, blockedDelta)})`, points: Math.min(20, Math.max(0, blockedDelta) / per), dim: 'order' },
  ];
  const defs: DimDef[] = [
    { key: 'moves', label: 'Productivity (moves/h)', max: 30 },
    { key: 'wait', label: 'Vehicle wait', max: 30 },
    { key: 'rehandles', label: 'Rehandles', max: 30 },
    { key: 'order', label: 'Yard left tidy', max: 20 },
  ];
  // A series of ships: each ship's boxes ready (not under another box) when her work started (INVENTED weights, A-073).
  if (sim.scenario.yardSeries) {
    const ships = sim.seriesLog.filter((x) => x.t >= t0 && x.t <= t1);
    const buried = ships.reduce((a, x) => a + x.buried, 0), total = ships.reduce((a, x) => a + x.total, 0);
    lines.push({ label: 'Ships started in your shift', value: String(ships.length) });
    // #116 (owner 2027-01-02): one line per ship with the same ✓ / ✗ as her sail-away banner.
    const sails = shipResults(sim, t0, t1);
    for (const x of ships) if (!sails.some((r) => r.call === x.call)) lines.push({ label: `${sim.calls[x.call]?.name ?? 'Ship'}: her boxes buried when work started`, value: `${x.buried} of ${x.total}`, term: 'Blocked', note: 'with a box that is not hers on top' });
    for (const r of sails) {
      const x = ships.find((y) => y.call === r.call);
      lines.push({ label: r.name, value: `${r.late <= 0 ? '✓' : '✗'} last box ${signedMin(r.late)}${r.forecast ? ' (forecast)' : ''} · ${r.rate >= shipRate(sim.scenario) ? '✓' : '✗'} crane ${Math.round(r.rate)}/h · waited for yard ${Math.round(r.waitYard / 60)} min${x ? ` · ${x.buried ? '✗' : '✓'} ${x.buried} of ${x.total} buried at first move` : ''}`, term: 'BerthWindow', note: `window ${fmtT(r.deadline)}` });
    }
    const lateMin = sails.reduce((a, r) => a + Math.max(0, r.late) / 60, 0);
    penalties.push({ what: `Ships' boxes buried when their work started (${buried} of ${total})`, points: Math.min(20, (buried / per) * 1.5), dim: 'ready' });
    penalties.push({ what: `Ships past their window (${sails.filter((r) => r.late > 0).length} of ${sails.length}, ${Math.round(lateMin)} min in all)`, points: Math.min(20, lateMin * 0.5), dim: 'sail' });
    defs.push({ key: 'ready', label: 'Ready for each ship', max: 20 });
    defs.push({ key: 'sail', label: 'Ships on time', max: 20 });
  }
  // Biggest time losses: your vehicles that waited while you dug their box out, longest first.
  const losses = sim.traces.filter((x) => mine.some((m) => m.id === x.rs) && x.t >= t0 && x.t <= t1).sort((a, b) => b.wait - a.wait || a.t - b.t).slice(0, 3);
  return finish('yard', s.title, minutes, sim.stintEnded, lines, penalties, defs, [], [], losses);
}

const gbp = (n: number) => `£${Math.round(n).toLocaleString('en-GB')}`;
const signedMin = (sec: number) => { const m = Math.round(sec / 60); return m === 0 ? 'on the minute' : m > 0 ? `${m} min late` : `${-m} min early`; };

/**
 * Quay controller (step C, C4): the ship against her berth window, labour against the night's budget, service to
 * the line (boxes left behind) and the calls you answered. Penalty weights INVENTED (A-049). No single number
 * plays it (pillars §3.4): each dimension has its own grade, and money is shown, not scored on its own.
 */
function quayReport(sim: Sim, t0: number, t1: number, minutes: number): StintReport {
  const st = sim.scenario.stint!;
  const call = sim.stintCall!;
  const snap = sim.stintSnap!;
  const working = call.status === 'working';
  const done = !working && call.tLastMove >= t0;
  // The last box: done, or the lanes' forecast while she is still working.
  const last = done ? call.tLastMove : working ? lastBox(sim.forecastNow()) : NaN;
  const late = Number.isFinite(last) && call.deadline >= 0 ? last - call.deadline : 0;
  const hours = Math.max(1e-6, ((done ? call.tLastMove : t1) - Math.max(call.tFirstMove, t0)) / 3600);
  const labour = labourPaid(sim.kpi) - labourPaid(snap.kpi);
  const budget = st.labourBudget ?? 0;
  const shifts = sim.kpi.gangShifts - snap.kpi.gangShifts;
  const otH = (sim.kpi.overtime - snap.kpi.overtime) / 3600;
  const short = sim.kpi.shortShipped - snap.kpi.shortShipped;
  const cards = sim.cards.filter((c) => c.t >= t0 && c.status !== 'lapsed' && c.status !== 'open');
  const missed = cards.filter((c) => c.status === 'expired').length;
  const brk = sim.cranes.reduce((a, c) => a + c.stats.down, 0) / 60;
  const L = sim.ledger;
  const others = sim.berths.length > 1 ? otherShips(sim, t0, t1) : [];
  // Scored on what is known: a box done, or the planner's forecast for a ship at work; an estimate is shown, not scored.
  const scored = others.filter((o) => !o.estimate);
  const costs = COST_KINDS.filter((k) => L.total[k.kind] > 0).map((k) => `${k.label.toLowerCase()} ${gbp(L.total[k.kind])}`).join(', ');
  const lines: ReportLine[] = [
    { label: 'Last box', value: Number.isFinite(last) ? `${fmtT(last)}${done ? '' : ' (forecast)'}, window ${fmtT(call.deadline)}: ${signedMin(late)}` : '-', term: 'BerthWindow' },
    { label: 'Moves', value: `${call.moves} (${(call.moves / hours).toFixed(1)} an hour for the ship)` },
    { label: 'Labour paid', value: `${Math.round(labour)} gang-h: ${shifts} gang-shift${shifts === 1 ? '' : 's'} × ${SHIFT_HOURS} h${otH > 0.01 ? `, ${otH.toFixed(1)} h overtime × ${OVERTIME_RATE}` : ''}`, term: 'GangHour', note: `tonight's budget: ${budget} gang-h` },
    { label: 'Cost of the night', value: `${gbp(L.entries.filter((e) => e.t >= t0).reduce((a, e) => a + e.gbp, 0))}`, note: costs ? `${costs} (placeholder rates)` : 'placeholder rates' },
    { label: 'Boxes left behind', value: String(short), term: 'ShortShip' },
    ...(sim.lashHold && sim.lashHold.found >= 0 ? [{ label: 'Lashing hold', value: `${posLabel(call, sim.lashHold.pos)} held ${Math.round((sim.lashHold.until - sim.lashHold.found) / 60)} min (guess ~${Math.round((sim.lashHold.guess - sim.lashHold.found) / 60)}); a crane stood by ${Math.round(sim.lashHold.waited / 60)} min`, term: 'Lashing', note: sim.lashHold.waited > 60 ? 'its gang paid while it waited' : 'no crane waited for it' }] : []),
    ...(sim.restow?.revealed ? [{ label: 'Restows', value: `${sim.kpi.restows - snap.kpi.restows} moves via the quay (${sim.restow.boxes.length} box${sim.restow.boxes.length === 1 ? '' : 'es'} for Brennmark at ${posLabel(call, sim.restow.pos)})`, term: 'Restow', note: 'billed to the line: the stow plan missed them' }] : []),
    ...(sim.maint ? [{ label: `${sim.cranes[sim.maint.crane].name} maintenance`, value: sim.maint.pulled >= 0 ? `called off at ${fmtT(sim.maint.pulled)}, unfinished${sim.maint.failed ? `: it broke down again later` : ': it held'}` : `finished ${fmtT(sim.maint.truth)} (engineers' estimate ${fmtT(sim.maint.guess)})` }] : []),
    { label: 'Calls', value: cards.length ? `${cards.length - missed} answered by you, ${missed} left to the supervisor` : 'none yet', term: 'Call' },
    { label: 'Crane breakdowns', value: brk > 0 ? `${Math.round(brk)} crane-min under repair` : 'none' },
    ...others.map((o) => ({ label: `${o.berth}: ${o.name}`, value: `last box ${Number.isFinite(o.last) ? `${fmtT(o.last)}${o.estimate ? ' (estimate, not scored)' : o.forecast ? ' (forecast)' : ''}` : '-'}${o.deadline >= 0 ? `, window ${fmtT(o.deadline)}: ${signedMin(o.late)}` : ''}`, term: 'BerthWindow', note: o.wait > 60 ? `waited ${Math.round(o.wait / 60)} min at anchor${o.early > 60 ? ` (in ${Math.round(o.early / 60)} min early)` : ''}` : undefined })),
  ];
  const penalties: Penalty[] = [
    { what: `Last box ${signedMin(late)} after the berth window`, points: late > 0 ? Math.min(40, (late / 60) * 1.5) : 0, dim: 'time' },
    { what: `Labour over budget (${Math.round(labour)} of ${budget} gang-h)`, points: Math.min(30, Math.max(0, labour - budget) * 2), dim: 'labour' },
    { what: `Export boxes left behind (${short})`, points: Math.min(20, short * 10), dim: 'service' },
    { what: `Calls left to the supervisor's default (${missed})`, points: Math.min(15, missed * 5), dim: 'calls' },
    ...(others.length ? [{ what: `The other berth's ships late on their windows (${scored.filter((o) => o.late > 0).map((o) => `${o.name.replace(/^MV /, '')} ${signedMin(o.late)}`).join(', ') || 'none'})`, points: Math.min(20, scored.reduce((a, o) => a + Math.max(0, o.late) / 60, 0) * 0.4), dim: 'theirs' }] : []),
  ];
  const defs: DimDef[] = [
    { key: 'time', label: 'On time (berth window)', max: 40 },
    { key: 'labour', label: 'Labour (gang-hours)', max: 30 },
    { key: 'service', label: 'Service to the line', max: 20 },
    { key: 'calls', label: 'Calls answered', max: 15 },
    ...(others.length ? [{ key: 'theirs', label: 'The other berth (her ships on time)', max: 20 }] : []),
  ];
  const callLines = cards.map((c) => {
    const o = c.options.find((x) => x.id === c.answer);
    const d = c.options.find((x) => x.id === c.def);
    const who = c.status === 'answered' ? 'you' : 'no answer: default';
    const pv = o && o.finish !== null ? ` Forecast then: ship ~${fmtT(o.finish)} ±${Math.round(c.spread / 60)} min${o.labour !== null ? `, ${Math.round(o.labour)} gang-h to pay` : ''}` : '';
    const vs = o && d && o !== d && o.finish !== null && d.finish !== null
      ? ` (default: ~${fmtT(d.finish)}${d.labour !== null ? `, ${Math.round(d.labour)} gang-h` : ''})` : '';
    return `${fmtT(c.t)} ${c.title} <b>${o?.label ?? c.answer}</b> (${who}).${pv}${vs}.`;
  });
  const r = finish('quay', st.title, minutes, sim.stintEnded, lines, penalties, defs, [], [], [], callLines);
  r.decisions = quayDecisions(sim, t0);
  r.timeWent = quayTimeWent(sim, t0, r.decisions);
  return r;
}

// ---------------------------------------------------------------- E4: the shift manager's report
/** Lateness that counts: a ship scored (done, or at work with a forecast), late past her window. */
const lateOf = (o: OtherShip) => (o.estimate ? 0 : Math.max(0, o.late));

/** The shift manager's outcome (what-if replays): the night's latest last box and the ships' minutes late, summed. */
function managerOutcome(sim: Sim): { last: number; labour: number; short: number; cost: number; late: number } {
  const st = sim.scenario.stint!;
  const ships = otherShips(sim, st.start, sim.t, true);
  const costAt = (L: typeof sim.ledger) => COST_KINDS.reduce((a, k) => a + (L.total[k.kind] ?? 0), 0);
  return {
    last: ships.reduce((a, o) => (Number.isFinite(o.last) ? Math.max(a, o.last) : a), -Infinity),
    labour: labourPaid(sim.kpi),
    short: sim.kpi.shortShipped,
    cost: costAt(sim.ledger),
    late: ships.reduce((a, o) => a + lateOf(o), 0),
  };
}

/** E4: the shift manager's decisions (gangs, cranes, tractors, stepping in) and the calls you answered. */
export function managerDecisions(sim: Sim, t0: number): QuayDecision[] {
  const name = (k: number) => sim.cranes[k]?.name ?? `crane ${k}`;
  const berth = (b: number) => sim.berths[b]?.name ?? `berth ${b + 1}`;
  const out: QuayDecision[] = [];
  sim.commandLog.forEach((e, idx) => {
    if (e.t < t0 - 1 || e.rejected) return;
    const c = e.cmd;
    const add = (kind: string, text: string, cranes: number[] | 'all' = 'all') => out.push({ idx, t: e.t, kind, text, cranes, pos: 'all', whatIf: 'drop' });
    if (c.type === 'GANG_MOVE') add(c.type, `Sent ${name(c.from)}'s gang to ${name(c.to)}`, [c.from, c.to]);
    else if (c.type === 'GANG_CALLOUT') add(c.type, `Called out an overtime gang for ${name(c.target)}`, [c.target]);
    else if (c.type === 'CALL_CRANE') add(c.type, `A free gang to ${name(c.crane)}`, [c.crane]);
    else if (c.type === 'HAND_CRANE') add(c.type, `Handed ${name(c.crane)} to ${berth(c.to)}`, [c.crane]);
    else if (c.type === 'LEND_TRACTORS') add(c.type, `Lent ${c.n} tractors from ${berth(c.from)} to ${berth(c.to)}`);
    else if (c.type === 'STEP_IN') add(c.type, `Stepped in at ${berth(c.berth)}`);
    else if (c.type === 'HAND_BACK') add(c.type, `Handed ${berth(c.berth)} back to its supervisor`);
    else if (c.type === 'MOVE_POS' || c.type === 'PLAN_SPLIT' || c.type === 'FEED_FIRST' || c.type === 'TRACTOR_MODE') add(c.type, `${c.type === 'MOVE_POS' ? `Moved a bay to ${name(c.crane)}` : c.type === 'FEED_FIRST' ? `Feed first: ${c.crane >= 0 ? name(c.crane) : 'off'}` : c.type === 'TRACTOR_MODE' ? `Tractors ${c.mode}` : 'Your split'}${'berth' in c && c.berth !== undefined ? ` (${berth(c.berth)})` : ''}`);
    else if (c.type === 'ANSWER_CARD') {
      const k = sim.cards[c.id];
      if (!k || k.answer !== c.option) return;
      const o = k.options.find((x) => x.id === c.option);
      const leave = c.option === k.def;
      out.push({ idx, t: e.t, kind: k.kind, text: `${berth(k.berth)}: ${k.title} <b>${o?.label ?? c.option}</b>${leave ? ' (changes nothing)' : ''}`, cranes: k.cranes.length ? k.cranes : [k.crane], pos: [], whatIf: leave ? null : 'drop' });
    }
  });
  for (const k of sim.cards) if (k.status === 'expired' && k.t >= t0) {
    out.push({ idx: -1, t: k.expires, kind: k.kind, text: `${berth(k.berth)}: ${k.title} <b>no answer</b> (nothing changed)`, cranes: k.cranes.length ? k.cranes : [k.crane], pos: [], whatIf: null });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** E4: the shift manager's debrief: every ship against her window (the tide), the quay's labour, boxes left, calls. */
function managerReport(sim: Sim, t0: number, t1: number, minutes: number): StintReport {
  const st = sim.scenario.stint!;
  const ships = otherShips(sim, t0, t1, true);
  // The whole night (E4): the night's gangs are ordered at 00:00, before you take the seat at 00:05, and a call can
  // come up in that warm-up; nobody else runs the quay before you, so everything counts.
  const labour = labourPaid(sim.kpi);
  const budget = st.labourBudget ?? 0;
  const shifts = sim.kpi.gangShifts;
  const otH = sim.kpi.overtime / 3600;
  const short = sim.kpi.shortShipped;
  const cards = sim.cards.filter((c) => c.status !== 'lapsed' && c.status !== 'open');
  const missed = cards.filter((c) => c.status === 'expired').length;
  const missedTide = sim.calls.filter((c) => c.tide && c.tide.misses > 0);
  const L = sim.ledger;
  const costs = COST_KINDS.filter((k) => L.total[k.kind] > 0).map((k) => `${k.label.toLowerCase()} ${gbp(L.total[k.kind])}`).join(', ');
  const callOf = (o: OtherShip) => sim.calls.find((c) => c.name === o.name);
  const tideNote = (o: OtherShip) => {
    const c = callOf(o);
    if (!c?.tide) return undefined;
    return c.tide.misses ? `missed the tide: sailed ~${Math.round(c.tide.misses * 12.4)} h later` : c.tide.short ? `Kestrel sailed her short: ${c.tide.short} export${c.tide.short === 1 ? '' : 's'} left behind` : 'caught her tide';
  };
  const lines: ReportLine[] = [
    ...ships.map((o) => ({ label: `${o.berth}: ${o.name}`, value: `last box ${Number.isFinite(o.last) ? `${fmtT(o.last)}${o.estimate ? ' (estimate, not scored)' : o.forecast ? ' (forecast)' : ''}` : '-'}${o.deadline >= 0 ? `, window ${fmtT(o.deadline)}: ${signedMin(o.late)}` : ''}`, term: 'BerthWindow', note: [tideNote(o), o.wait > 60 ? `waited ${Math.round(o.wait / 60)} min at anchor` : ''].filter(Boolean).join('; ') || undefined })),
    { label: 'Labour paid', value: `${Math.round(labour)} gang-h: ${shifts} gang-shift${shifts === 1 ? '' : 's'} × ${SHIFT_HOURS} h${otH > 0.01 ? `, ${otH.toFixed(1)} h overtime × ${OVERTIME_RATE}` : ''}`, term: 'GangHour', note: `tonight's budget: ${budget} gang-h` },
    { label: 'Cost of the night', value: `${gbp(L.entries.reduce((a, e) => a + e.gbp, 0))}`, note: costs ? `${costs} (placeholder rates)` : 'placeholder rates' },
    { label: 'Boxes left behind', value: String(short), term: 'ShortShip' },
    { label: 'Calls', value: cards.length ? `${cards.length - missed} answered by you, ${missed} left unanswered` : 'none yet', term: 'Call' },
  ];
  const lateMin = ships.reduce((a, o) => a + lateOf(o), 0) / 60;
  const penalties: Penalty[] = [
    { what: `Ships late on their windows (${ships.filter((o) => lateOf(o) > 0).map((o) => `${o.name.replace(/^MV /, '')} ${signedMin(o.late)}`).join(', ') || 'none'})`, points: Math.min(40, lateMin * 1.2), dim: 'time' },
    ...(missedTide.length ? [{ what: `Missed the tide (${missedTide.map((c) => c.name.replace(/^MV /, '')).join(', ')})`, points: 20 * missedTide.length, dim: 'time' }] : []),
    { what: `Labour over budget (${Math.round(labour)} of ${budget} gang-h)`, points: Math.min(30, Math.max(0, labour - budget) * 2), dim: 'labour' },
    { what: `Export boxes left behind (${short})`, points: Math.min(20, short * 4), dim: 'service' },
    { what: `Calls left unanswered (${missed})`, points: Math.min(15, missed * 3), dim: 'calls' },
  ];
  const defs: DimDef[] = [
    { key: 'time', label: 'Ships on time (windows, the tide)', max: 40 },
    { key: 'labour', label: 'Labour (gang-hours)', max: 30 },
    { key: 'service', label: 'Service to the lines', max: 20 },
    { key: 'calls', label: 'Calls answered', max: 15 },
  ];
  const callLines = cards.map((c) => {
    const o = c.options.find((x) => x.id === c.answer);
    const who = c.status === 'answered' ? 'you' : 'no answer: nothing changed';
    const pv = o && o.finish !== null ? ` Forecast then: her last box ~${fmtT(o.finish)}` : '';
    return `${fmtT(c.t)} ${sim.berths[c.berth]?.name ?? ''}: ${c.title} <b>${o?.label ?? c.answer}</b> (${who}).${pv}`;
  });
  const r = finish('quay', st.title, minutes, sim.stintEnded, lines, penalties, defs, [], [], [], callLines);
  r.decisions = managerDecisions(sim, 0);
  return r;
}

/** Order a box leaves in: imports when their truck is booked, else any time (customers decide); exports by ship, then heavy first (domain §7.1). */
function rank(c: Container): number | null {
  if (c.flow === 'IMP') return null;
  const call = c.outCall >= 0 ? c.outCall : 99;
  return call * 10 + (c.wclass === 'H' ? 1 : c.wclass === 'M' ? 2 : 3);
}

/** Does `above`, sitting over `below`, block it (it will probably have to be moved first)? INVENTED metric, A-023. */
export function blocks(below: Container, above: Container): boolean {
  const rb = rank(below), ra = rank(above);
  // Two imports: a booked collection (VBS, A-032) under one collected later, or not booked yet.
  if (rb === null && ra === null) return below.pickupSlot !== undefined && (above.pickupSlot === undefined || above.pickupSlot > below.pickupSlot);
  return (rb !== null && ra === null) || (rb === null && ra !== null) || (rb !== null && ra !== null && ra > rb);
}

/** Slot hint (INVENTED aid): would landing `box` on this stack block a box already in it? null = stack full. */
export function slotHint(sim: Sim, boxId: string, bay: number, row: number): 'good' | 'risky' | null {
  const box = sim.containers.get(boxId);
  const st = sim.yard.stacks[bay][row];
  if (!box || st.length >= sim.yard.maxTiers[row]) return null;
  for (const id of st) { if (id === boxId) continue; const b = sim.containers.get(id); if (b && blocks(b, box)) return 'risky'; }
  return 'good';
}

/**
 * Boxes that will (probably) need a rehandle: an export under an import or under a lighter export,
 * or an import under an export (INVENTED metric, A-023).
 */
export function blockedBoxes(sim: Sim, zone: number): number {
  let n = 0;
  for (const bay of sim.yard.baysInZone(zone)) for (const stack of sim.yard.stacks[bay]) {
    for (let i = 0; i < stack.length; i++) {
      const b = sim.containers.get(stack[i])!;
      for (let j = i + 1; j < stack.length; j++) if (blocks(b, sim.containers.get(stack[j])!)) { n++; break; }
    }
  }
  return n;
}

export function fmtT(t: number): string {
  const h = Math.floor(t / 3600) % 24, m = Math.floor((t % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
