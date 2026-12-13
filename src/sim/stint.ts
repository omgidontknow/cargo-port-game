import type { Sim } from './sim';
import type { Container, GateDecision } from './types';

/**
 * Stint debrief (docs/01 §3 Act I): real KPI names, an INVENTED score (A-022) and the mistakes that cost points.
 * Pure function of the simulation state, so it can be shown live during the stint too.
 */
export interface ReportLine { label: string; value: string; term?: string; note?: string }
export interface StintReport {
  role: 'gate' | 'yard';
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
}

const grade = (s: number) => (s >= 90 ? 'A' : s >= 75 ? 'B' : s >= 60 ? 'C' : s >= 40 ? 'D' : 'E');
const mm = (sec: number) => `${(sec / 60).toFixed(1)} min`;

export function stintReport(sim: Sim): StintReport | null {
  const s = sim.scenario.stint;
  if (!s || !sim.stintActive) return null;
  const t0 = s.start;
  const t1 = Math.min(sim.t, s.start + s.length);
  const minutes = (t1 - t0) / 60;
  return s.role === 'gate' ? gateReport(sim, t0, t1, minutes) : yardReport(sim, t0, t1, minutes);
}

function finish(role: 'gate' | 'yard', title: string, minutes: number, over: boolean, lines: ReportLine[], penalties: { what: string; points: number }[], mistakes: string[], mistakeRefs: number[] = []): StintReport {
  const lost = penalties.reduce((a, p) => a + p.points, 0);
  const score = Math.max(0, Math.round(100 - lost));
  return { role, title, minutes, over, score, grade: grade(score), lines, penalties: penalties.filter((p) => p.points > 0.5), mistakes, mistakeRefs };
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
  const penalties = [
    { what: `Admitted a truck that should have been stopped (${count('wrongAdmit')})`, points: 15 * count('wrongAdmit') },
    { what: `Box on hold left the terminal (${held})`, points: 10 * held },
    { what: `Wrong box number recorded (${count('inventory')})`, points: 10 * count('inventory') },
    { what: `Refused a truck that could be fixed (${count('wrongRefuse')})`, points: 6 * count('wrongRefuse') },
    { what: `Needless trouble tickets (${count('needlessTicket')})`, points: 4 * count('needlessTicket') },
    { what: `Unfixable problem sent to the window (${count('slowButSafe')})`, points: 2 * count('slowButSafe') },
    { what: `Wrong reason given (${count('wrongReason')})`, points: 2 * count('wrongReason') },
    { what: `Slow gate (avg ${mm(avgWait)} per truck; target under 2 min)`, points: Math.min(40, Math.max(0, (avgWait - 120) / 60) * 4) },
  ];
  const wrong = decided.filter((d) => !d.d.correct);
  const mistakes = wrong.map((d) => `${fmtT(d.t)} ${d.plate}: ${d.d.verdict}. Should be: ${d.d.expected}.`);
  return finish('gate', sim.scenario.stint!.title, minutes, sim.stintEnded, lines, penalties, mistakes, wrong.map((d) => d.truck));
}

function yardReport(sim: Sim, _t0: number, _t1: number, minutes: number): StintReport {
  const s = sim.scenario.stint!;
  const r = sim.rs[s.rs ?? 0];
  const snap = sim.stintSnap!;
  const st0 = snap.rsStats[r.id];
  const moves = r.stats.takes + r.stats.gives - st0.takes - st0.gives;
  const shifts = r.stats.shifts - st0.shifts;
  const wait = sim.kpi.tpWait[r.zone] - snap.kpi.tpWait[r.zone];
  const avgWait = moves > 0 ? wait / moves : wait;
  const craneWait = (sim.kpi.craneWaitTractor + sim.kpi.craneWaitYard) - (snap.kpi.craneWaitTractor + snap.kpi.craneWaitYard);
  const blocked = blockedBoxes(sim, r.zone);
  const blockedDelta = blocked - snap.blocked[r.zone];
  const perH = moves / Math.max(1e-6, minutes / 60);
  const lines: ReportLine[] = [
    { label: 'Productive moves', value: `${moves} (${perH.toFixed(1)}/h)`, note: 'boxes onto or off a vehicle' },
    { label: 'Rehandles', value: `${shifts}${moves ? ` (${(shifts / moves).toFixed(2)} per move)` : ''}`, term: 'Rehandle' },
    { label: 'Avg vehicle wait at your TPs', value: mm(avgWait), term: 'TP', note: 'ready at a transfer point, waiting for you' },
    { label: 'Crane waiting (tractors + yard)', value: mm(craneWait), term: 'Starvation' },
    { label: 'Blocked boxes in your bays', value: `${blocked} (${blockedDelta >= 0 ? '+' : ''}${blockedDelta} since you started)`, term: 'Blocked', note: 'boxes with a later-leaving box on top: future rehandles' },
  ];
  const penalties = [
    { what: `Rehandles (${shifts})`, points: Math.min(30, shifts * 1.5) },
    { what: `Vehicles waited ${mm(avgWait)} per move (target under 4 min)`, points: Math.min(30, Math.max(0, (avgWait - 240) / 60) * 3) },
    { what: `Low productivity (${perH.toFixed(1)} moves/h; target 12+)`, points: Math.min(30, Math.max(0, 12 - perH) * 3) },
    { what: `More blocked boxes than you started with (+${Math.max(0, blockedDelta)})`, points: Math.min(20, Math.max(0, blockedDelta) * 1) },
  ];
  return finish('yard', s.title, minutes, sim.stintEnded, lines, penalties, []);
}

/** Group a box leaves by: imports any time (customers decide), exports heavy first (domain §7.1). */
function rank(c: Container): number | null {
  if (c.flow === 'IMP') return null;
  return c.wclass === 'H' ? 1 : c.wclass === 'M' ? 2 : 3;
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
      const rb = rank(b);
      for (let j = i + 1; j < stack.length; j++) {
        const a = sim.containers.get(stack[j])!;
        const ra = rank(a);
        if ((rb !== null && ra === null) || (rb === null && ra !== null) || (rb !== null && ra !== null && ra > rb)) { n++; break; }
      }
    }
  }
  return n;
}

function fmtT(t: number): string {
  const h = Math.floor(t / 3600) % 24, m = Math.floor((t % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
