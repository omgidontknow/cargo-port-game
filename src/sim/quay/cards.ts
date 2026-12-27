/**
 * Calls (step C, C2a): the decision cards the berth supervisor brings to the controller. Each card names what
 * happened, offers two or three answers, and shows each answer's effect on the ship's last box before you choose
 * (previews: the planner's forecast, worked out once when the card is raised, so the sim stays deterministic).
 * Unanswered, a card's default is applied when it expires. Off unless the scenario (or dev) turns cards on; with
 * cards off nothing here runs and the supervisor acts alone, as in step B.
 *
 * REAL: the shift / operations controller is asked to decide exactly these: a breakdown re-split, a crane held by
 * its neighbour, a gang running past shift change (domain §3, §5). Thresholds, expiry times and overtime cost:
 * INVENTED (A-046).
 */
import type { Crane, Sim } from '../sim';
import { posLabel } from '../vessel';
import { nextShiftChange } from '../../data/shifts';
import { bestSplitPlans, cranePlans, cranePlansHanded, cranePlansWithout, lastBox, spreadNow, type CranePlan } from './forecast';
import { PRIOR } from './stdtimes';
import { labourAhead, OVERTIME_RATE, type LabourWhatIf } from './labour';

export { OVERTIME_RATE };
import { hhmm, MIN_SAVING } from './supervisor';
import { applyGangCard } from './manager';

export type CardKind = 'gangShort' | 'breakdown' | 'railHeld' | 'gangShift' | 'slowYard' | 'noTractors' | 'lateBox' | 'restow' | 'lashHold' | 'earlyShip';

export interface CardOption {
  id: string;
  label: string;
  /** What it does, in a few words. */
  detail: string;
  /** The ship's last box if you choose this (forecast; null: not forecast). */
  finish: number | null;
  /** Gang-hours still to pay if you choose this (forecast, labour.ts; null: not forecast). */
  labour: number | null;
  /** The most it could come to within the forecast's ± (only when more than `labour`). */
  labourHi?: number;
  /** A cost neither the finish nor the gang-hours show (the line's claim for a short-shipped box). */
  cost?: string;
  /** D5: what it does to the other berth's ships (an estimate, in words). */
  theirs?: string;
}

type Opt = Omit<CardOption, 'labour' | 'labourHi'>;

/** An answer with its gang-hours, from the same forecast as its finish (`plans`), and their worst case within the ±. */
function opt(sim: Sim, o: Opt, plans: CranePlan[] | null, w?: LabourWhatIf): CardOption {
  if (!plans || !plans.length || o.finish === null) return { ...o, labour: null };
  const mid = labourAhead(sim, plans, w);
  const hi = labourAhead(sim, plans, w, spreadNow(sim, lastBox(plans)));
  return hi > mid + 0.05 ? { ...o, labour: mid, labourHi: hi } : { ...o, labour: mid };
}

const fin = (plans: CranePlan[] | null): number | null => { const f = plans && plans.length ? lastBox(plans) : NaN; return Number.isFinite(f) ? f : null; };

export interface Card {
  id: number;
  kind: CardKind;
  /** Raised at (sim time). */
  t: number;
  crane: number;
  /** Every crane it is about (a shift change: all the cranes running past it). */
  cranes: number[];
  /** The bay position it is about (rail held, move a bay), else -1. */
  pos: number;
  /** For a rail hold: the crane in the way. For a shift: the shift change. */
  other: number;
  title: string;
  text: string;
  options: CardOption[];
  /** The berth it is about (E2: the manager may be at either). */
  berth: number;
  /** Applied if unanswered at `expires`. */
  def: string;
  /** Pauses the game when it comes up (C3; breakdowns). */
  weighty: boolean;
  /** The forecast's ± when it came up (s), so its previews are read as the estimates they are. */
  spread: number;
  expires: number;
  status: 'open' | 'answered' | 'expired' | 'lapsed';
  answer: string | null;
  tAnswer: number;
  key: string;
  /** A shift change's "give a bay" answer: the crane it goes to (as offered; -1 none). */
  moveTo?: number;
}

/** How often the cards look at the forecast for something to raise (s). */
export const CARD_CHECK = 30;
/** Rail held: a wait at least this long (s)… */
export const RAIL_HELD_MIN = 15 * 60;
/** …starting within this long (s). */
export const RAIL_HELD_SOON = 45 * 60;
/** Gang: raised this long before a shift change (s) when a crane is forecast past it by at least SHIFT_PAST. */
export const SHIFT_AHEAD = 90 * 60;
export const SHIFT_PAST = 10 * 60;
/** Overtime: at most this long past the shift change (s); then a gang from the next shift is booked. */
export const OVERTIME_MAX = 2 * 3600;
/** A breakdown card's default (the supervisor's re-split) is applied after this long (s). */
export const BREAKDOWN_EXPIRES = 10 * 60;

/** Slow yard: a bay's loads forecast to wait on the yard at least this long in all (s), starting within RAIL_HELD_SOON. */
export const SLOW_YARD_MIN = 10 * 60;
/** No tractors: a crane with work, every tractor queued for stopped cranes, for at least this long (s). */
export const NO_TRACTORS_MIN = 5 * 60;

/** Once a tick, before the supervisor (cards on only). */
export function cardsTick(sim: Sim): void {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status !== 'working') {
    for (const c of sim.cards) if (c.status === 'open' && c.berth === sim.cur && c.kind !== 'gangShort') c.status = 'lapsed';
    return;
  }
  // A breakdown: the supervisor waits for your answer (its 'down' event becomes a card).
  if (sim.supervisor && sim.quayCranes.length > 1 && !sim.playerSplit) {
    for (let i = sim.splitDue.length - 1; i >= 0; i--) {
      const d = sim.splitDue[i];
      if (d.why !== 'down' || d.viaCard) continue;
      sim.splitDue.splice(i, 1);
      raiseBreakdown(sim, sim.cranes[d.crane]);
    }
  }
  for (const c of sim.cards) {
    if (c.status !== 'open' || c.berth !== sim.cur || c.kind === 'gangShort') continue;
    withdrawMove(sim, c);
    if (stale(sim, c)) { c.status = 'lapsed'; sim.log('ops', `Supervisor: ${c.title} (no longer needed)`); continue; }
    if (sim.t >= c.expires) { apply(sim, c, c.def, false); }
  }
  if (sim.t < sim.nextCardCheck) return;
  sim.nextCardCheck = sim.t + CARD_CHECK;
  const plans = sim.forecastNow();
  raiseRailHeld(sim, plans);
  if (!sim.pool) raiseGangShift(sim, plans);
  raiseSlowYard(sim, plans);
  raiseNoTractors(sim);
  raiseEarlyShip(sim);
}

/** E2: the manager hands this berth back: its supervisor answers its open calls with their defaults now. */
export function handBackCards(sim: Sim): void {
  for (const c of sim.cards) if (c.status === 'open' && c.berth === sim.cur && c.kind !== 'gangShort') apply(sim, c, c.def, false);
}

/** Answer a card (the controller, or its default at expiry). Returns an error, or null. */
export function answerCard(sim: Sim, id: number, option: string): string | null {
  const c = sim.cards[id];
  if (!c) return 'no such call';
  if (c.status !== 'open') return 'that call is already dealt with';
  if (!c.options.some((o) => o.id === option)) return 'no such answer';
  if (c.kind === 'gangShort') { applyGangCard(sim, c, option, true); return null; }
  apply(sim, c, option, true);
  return null;
}

/**
 * A shift change's "give a bay to a neighbour" answer, once that bay has started (its own crane got to it first): the
 * answer is withdrawn and the call stays open for the shift question (C6: it used to sit there, offering a finished bay).
 */
function withdrawMove(sim: Sim, c: Card): void {
  if (c.kind !== 'gangShift' || c.pos < 0) return;
  const call = sim.calls[sim.activeCall];
  if (!sim.wis.some((w) => w.call === sim.activeCall && call.bays[w.bay].pos === c.pos && (w.status !== 'PLANNED' || w.tractor !== -1))) return;
  sim.log('ops', `Supervisor: ${posLabel(call, c.pos)} has started: "${c.options.find((o) => o.id === 'move')?.label}" is off the call`);
  c.options = c.options.filter((o) => o.id !== 'move');
  c.pos = -1; c.moveTo = -1;
}

/** The card no longer applies (the crane is back, the wait has gone, the shift has changed). */
function stale(sim: Sim, c: Card): boolean {
  const cr = sim.cranes[c.crane];
  if (c.kind === 'breakdown') return !(cr.downUntil >= 0 && sim.t < cr.downUntil);
  if (c.kind === 'gangShift') return c.cranes.every((k) => !sim.cranes[k].active);
  if (c.kind === 'noTractors') return !cr.active || !starved(sim, cr);
  if (c.kind === 'lateBox') return sim.lateBox?.wi !== c.other;
  if (c.kind === 'lashHold') { const h = sim.lashHold; return !h || h.lifted || sim.wis.some((w) => (w.status === 'ACTIVE' || w.status === 'DONE') && w.call === sim.activeCall && sim.calls[w.call].bays[w.bay].pos === c.pos); }
  if (c.kind === 'restow') return !sim.restow || sim.restow.wis.some((id) => sim.wis[id].status !== 'PLANNED');
  if (c.kind === 'earlyShip') return cr.berth !== sim.cur || (cr.handTo !== undefined && cr.handTo >= 0) || !sim.berths[sim.cur].cranes.includes(cr) || sim.berths[sim.cur].cranes.length < 2;
  return !cr.active;
}

/**
 * Raise a card. Its previews come in as the plain forecast of each answer; they are shown as the lanes' forecast
 * (which expects the supervisor's next re-split, e.g. a crane joining) plus each answer's difference from the plain
 * forecast of the lanes as they stand (`base`), so every answer compares like for like with what the lanes show.
 */
function raise(sim: Sim, c: Omit<Card, 'id' | 't' | 'status' | 'answer' | 'tAnswer' | 'spread' | 'berth'>, base = lastBox(cranePlans(sim))): void {
  if (sim.cardKeys.has(c.key)) return;
  sim.cardKeys.add(c.key);
  const now = lastBox(sim.forecastNow());
  for (const o of c.options) {
    if (o.finish === null || !Number.isFinite(o.finish)) { o.finish = null; continue; }
    if (Number.isFinite(base) && Number.isFinite(now)) o.finish = now + (o.finish - base);
  }
  const card: Card = { ...c, berth: sim.cur, id: sim.cards.length, t: sim.t, status: 'open', answer: null, tAnswer: -1, spread: Number.isFinite(now) ? spreadNow(sim, now) : 0 };
  sim.cards.push(card);
  sim.log('ops', `Supervisor asks: ${card.title}`);
  sim.radio.announce('Supervisor', `${card.title} ${card.text}`, card.weighty ? 'warn' : 'info', sim.cranes[card.crane] ?? null);
}

function apply(sim: Sim, c: Card, option: string, byYou: boolean): void {
  c.status = byYou ? 'answered' : 'expired';
  c.answer = option;
  c.tAnswer = sim.t;
  const o = c.options.find((x) => x.id === option)!;
  sim.log('ops', `${byYou ? 'Controller' : 'Supervisor (no answer)'}: ${c.title} ${o.label}`);
  const call = sim.calls[sim.activeCall];
  const cr = sim.cranes[c.crane];
  sim.radio.announce(byYou ? 'Control' : 'Supervisor', byYou ? `${c.title} ${o.label}.` : `No answer from control: ${o.label.toLowerCase()}.`, 'info', cr ?? null);
  if (c.kind === 'breakdown') {
    if (option === 'keep') { sim.splitOverride = true; return; }
    sim.splitOverride = false;
    if (option === 'call') {
      const j = sim.cranes[c.other];
      if (j && !j.active) { sim.log('ops', `Controller: ${j.name} called to ${call.name}; its gang is on from ${hhmm(sim.t)}`); sim.joinCrane(j); return; }
    }
    sim.splitDue.push({ why: 'down', crane: cr.id, viaCard: true });
    return;
  }
  if (c.kind === 'railHeld') {
    if (option === 'give') sim.movePosition(c.pos, c.other, true);
    if (option === 'later') sim.movePosition(c.pos, cr.id, true, laterAt(sim, cr));
    return;
  }
  if (c.kind === 'lashHold') {
    if (option === 'later') sim.movePosition(c.pos, cr.id, true, laterAt(sim, cr));
    if (option === 'give') sim.movePosition(c.pos, c.other, true);
    return;
  }
  if (c.kind === 'restow') {
    if (option === 'later') sim.movePosition(c.pos, cr.id, true, laterAt(sim, cr));
    if (option === 'give') sim.movePosition(c.pos, c.other, true);
    return;
  }
  if (c.kind === 'lateBox') {
    if (option === 'shortship') sim.shortShip(c.other);
    if (option === 'later') sim.movePosition(c.pos, cr.id, true, laterAt(sim, cr));
    return;
  }
  if (c.kind === 'slowYard' || c.kind === 'noTractors') {
    if (option === 'later') sim.movePosition(c.pos, cr.id, true, laterAt(sim, cr));
    if (option === 'give') sim.movePosition(c.pos, c.other, true);
    if (option === 'feed') {
      if (sim.tractorMode === 'pooled') { sim.favour = cr.id; sim.log('ops', `Controller: feed ${cr.name} first`); }
    }
    return;
  }
  if (c.kind === 'earlyShip') {
    if (option !== 'send') return;
    // Hand it over, and the supervisor re-splits its bays between the cranes staying (as the preview showed).
    const err = sim.handCrane(cr.id, c.other, 'Controller');
    if (err) sim.log('ops', `Supervisor: can't send ${cr.name}: ${err}`);
    return;
  }
  if (c.kind === 'gangShift') {
    if (option === 'overtime') for (const k of c.cranes) sim.cranes[k].overtimeUntil = c.other + OVERTIME_MAX;
    // The bay and crane it offered (C6: it used to re-pick them here, so the answer could differ from its preview).
    if (option === 'move' && c.pos >= 0 && (c.moveTo ?? -1) >= 0) sim.movePosition(c.pos, c.moveTo!, true);
  }
}

// ------------------------------------------------------------------ breakdown

function raiseBreakdown(sim: Sim, cr: Crane): void {
  sim.refreshPlanTimes(); // the planner re-forecasts on a breakdown
  const guess = Math.max(5, Math.round((cr.downGuess - sim.t) / 300) * 5);
  const keepP = cranePlans(sim);
  const keep = lastBox(keepP);
  const bestP = bestSplitPlans(sim);
  const best = fin(bestP);
  // The supervisor re-splits only if it saves enough; otherwise "re-split" leaves the split as it is.
  const resplitP = best !== null && keep - best >= MIN_SAVING ? bestP : keepP;
  const options: CardOption[] = [
    opt(sim, { id: 'resplit', label: 'Re-split the ship', detail: `the supervisor moves ${cr.name}'s bays to the other cranes`, finish: fin(resplitP) }, resplitP),
    opt(sim, { id: 'keep', label: `Keep the split`, detail: `${cr.name}'s bays wait for it (the split becomes yours)`, finish: keep }, keepP),
  ];
  const j = callable(sim, cr);
  if (j) { const p = withCrane(sim, j); options.push(opt(sim, { id: 'call', label: `Call ${j.name}`, detail: `its gang comes on now and takes bays`, finish: fin(p) }, p, { called: j.id })); }
  raise(sim, {
    kind: 'breakdown', crane: cr.id, cranes: [cr.id], pos: -1, other: j ? j.id : -1, key: `down:${cr.id}:${Math.round(cr.downUntil)}`,
    // Owner (2026-12-27): on a berth you run, an unanswered call changes nothing: the split stays as it is (and is yours).
    title: `${cr.name} down.`, text: `Engineer says ~${guess} min.`, options, def: 'keep', weighty: true,
    expires: sim.t + BREAKDOWN_EXPIRES,
  });
}

/** A crane that could be called to the ship (parked, or due later), nearest the broken one. */
function callable(sim: Sim, cr: Crane): Crane | null {
  return sim.quayCranes.filter((c) => !c.active && c.downUntil < 0).sort((a, b) => Math.abs(a.id - cr.id) - Math.abs(b.id - cr.id))[0] ?? null;
}

/** Each crane's plan if crane j came on now and the supervisor re-split (j's join is always taken). */
function withCrane(sim: Sim, j: Crane): CranePlan[] {
  const active = j.active, joinAt = j.joinAt;
  try {
    j.active = true; j.joinAt = -1;
    return bestSplitPlans(sim);
  } finally { j.active = active; j.joinAt = joinAt; }
}

// ------------------------------------------------------------------ rail held

function raiseRailHeld(sim: Sim, plans: CranePlan[]): void {
  if (sim.quayCranes.length < 2) return;
  const call = sim.calls[sim.activeCall];
  for (const p of plans) {
    const cr = sim.cranes[p.crane];
    if (!cr.active) continue;
    const w = p.waits.find((x) => x.end - x.start >= RAIL_HELD_MIN && x.start <= sim.t + RAIL_HELD_SOON);
    if (!w) continue;
    const chip = p.chips.find((c) => c.end > w.end - 1);
    const by = sim.cranes[w.by];
    if (!chip || !by || !by.active) continue;
    const key = `rail:${cr.id}:${chip.pos}`;
    if (sim.cardKeys.has(key)) continue;
    const leaveP = cranePlans(sim);
    const options: CardOption[] = [];
    if (!sim.canMovePos(chip.pos, by.id)) { const p = preview(sim, chip.pos, by.id); options.push(opt(sim, { id: 'give', label: `Give ${chip.label} to ${by.name}`, detail: `${by.name} works it; ${cr.name} goes on`, finish: fin(p) }, p)); }
    const at = laterAt(sim, cr);
    if (!sim.canMovePos(chip.pos, cr.id, at)) { const p = preview(sim, chip.pos, cr.id, at); options.push(opt(sim, { id: 'later', label: `Work ${chip.label} last`, detail: `${cr.name} comes back for it at the end`, finish: fin(p) }, p)); }
    if (!options.length) continue;
    options.push(opt(sim, { id: 'leave', label: 'Leave it', detail: `${cr.name} waits for ${by.name}`, finish: fin(leaveP) }, leaveP));
    raise(sim, {
      kind: 'railHeld', crane: cr.id, cranes: [cr.id, by.id], pos: chip.pos, other: by.id, key,
      title: `${cr.name} held by ${by.name}.`,
      text: `It waits ~${Math.round((w.end - w.start) / 60)} min from ${hhmm(w.start)} for ${by.name} to clear ${posLabel(call, chip.pos)}.`,
      options, def: 'leave', weighty: false, expires: Math.max(sim.t + 5 * 60, Math.min(w.start, sim.t + RAIL_HELD_MIN)),
    });
  }
}

/** "Last" in a crane's bays left (MOVE_POS's at). */
function laterAt(sim: Sim, cr: Crane): number { return sim.cranePositions(cr, cr.seqIdx).length; }

function preview(sim: Sim, pos: number, to: number, at?: number): CranePlan[] {
  return cranePlans(sim, { pos, to, at });
}

// ------------------------------------------------------------------ gang past shift change

function raiseGangShift(sim: Sim, plans: CranePlan[]): void {
  const S = nextShiftChange(sim.t);
  const key = `gang:${S}`;
  if (S - sim.t > SHIFT_AHEAD || sim.cardKeys.has(key)) return;
  const past = plans.filter((p) => sim.cranes[p.crane].active && Number.isFinite(p.end) && p.end >= S + SHIFT_PAST).sort((a, b) => a.end - b.end);
  if (!past.length) return;
  const call = sim.calls[sim.activeCall];
  const baseP = cranePlans(sim);
  const now = lastBox(baseP);
  const names = past.map((p) => `${sim.cranes[p.crane].name} ~${hhmm(p.end)}`).join(', ');
  const over = past.reduce((a, p) => a + Math.min(p.end, S + OVERTIME_MAX) - S, 0);
  const late = past.some((p) => p.end > S + OVERTIME_MAX);
  const n = past.length, gangs = n === 1 ? 'a gang' : `${n} gangs`;
  const options: CardOption[] = [
    opt(sim, { id: 'order', label: `Order ${gangs}`, detail: `from the ${hhmm(S)} shift, to finish her: paid the whole shift`, finish: now }, baseP),
    opt(sim, { id: 'overtime', label: 'Overtime', detail: `the gangs work on, ~${Math.round(over / 60)} gang-min at ×${OVERTIME_RATE}, up to ${hhmm(S + OVERTIME_MAX)}${late ? ' (then a gang is booked)' : ''}`, finish: now }, baseP, { overtime: { cranes: past.map((p) => p.crane), until: S + OVERTIME_MAX } }),
  ];
  // The crane nearest to finishing in time may get there if a neighbour takes its last bay.
  const first = sim.cranes[past[0].crane];
  const m = moveOff(sim, first);
  if (m) options.push(opt(sim, { id: 'move', label: `Give ${posLabel(call, m.pos)} to ${sim.cranes[m.to].name}`, detail: `${first.name} may finish before ${hhmm(S)}`, finish: fin(m.plans) }, m.plans));
  raise(sim, {
    kind: 'gangShift', crane: first.id, cranes: past.map((p) => p.crane), pos: m ? m.pos : -1, other: S, key, moveTo: m ? m.to : -1,
    title: `Gangs past ${hhmm(S)}.`,
    text: `Forecast: ${names}. The shift changes at ${hhmm(S)}.`,
    options, def: 'order', weighty: false, expires: S,
  });
}

/** The crane's last bay it could hand to a working neighbour, and the best neighbour for it (by forecast). */
function moveOff(sim: Sim, cr: Crane): { pos: number; to: number; finish: number | null; plans: CranePlan[] } | null {
  const ps = sim.cranePositions(cr, cr.seqIdx);
  for (const pos of [...ps].reverse()) {
    let best: { pos: number; to: number; finish: number | null; plans: CranePlan[] } | null = null;
    for (const o of sim.quayCranes) {
      if (o === cr || !o.active || Math.abs(o.id - cr.id) !== 1 || sim.canMovePos(pos, o.id)) continue;
      const p = preview(sim, pos, o.id), f = fin(p);
      if (!best || (f ?? Infinity) < (best.finish ?? Infinity)) best = { pos, to: o.id, finish: f, plans: p };
    }
    if (best) return best;
  }
  return null;
}

// ------------------------------------------------------------------ slow yard

function raiseSlowYard(sim: Sim, plans: CranePlan[]): void {
  const call = sim.calls[sim.activeCall];
  for (const p of plans) {
    const cr = sim.cranes[p.crane];
    if (!cr.active) continue;
    for (const chip of p.chips) {
      if (chip.start > sim.t + RAIL_HELD_SOON) break;
      const waits = p.feed.filter((f) => f.start >= chip.start - 1 && f.end <= chip.end + 1);
      const total = waits.reduce((a, f) => a + f.end - f.start, 0);
      if (total < SLOW_YARD_MIN) continue;
      const key = `yard:${cr.id}:${chip.pos}`;
      if (sim.cardKeys.has(key)) break;
      const zone = waits.sort((a, b) => b.end - b.start - (a.end - a.start))[0].zone;
      const options: CardOption[] = [];
      const at = laterAt(sim, cr);
      if (!sim.canMovePos(chip.pos, cr.id, at)) { const p = preview(sim, chip.pos, cr.id, at); options.push(opt(sim, { id: 'later', label: `Work ${chip.label} last`, detail: `the yard has longer to get its boxes ready`, finish: fin(p) }, p)); }
      if (sim.tractorMode === 'pooled' && sim.favour !== cr.id) options.push({ id: 'feed', label: `Feed ${cr.name} first`, detail: 'its tractors are sent first (effect not forecast)', finish: null, labour: null });
      if (!options.length) break;
      const leaveP = cranePlans(sim);
      options.push(opt(sim, { id: 'leave', label: 'Leave it', detail: `${cr.name} waits on the yard`, finish: fin(leaveP) }, leaveP));
      raise(sim, {
        kind: 'slowYard', crane: cr.id, cranes: [cr.id], pos: chip.pos, other: zone, key,
        title: `Slow yard for ${cr.name}, ${chip.label}.`,
        text: `Its loads for ${posLabel(call, chip.pos)} (yard ${sim.rs[zone]?.name ?? `zone ${zone + 1}`}) are forecast to wait ~${Math.round(total / 60)} min from ${hhmm(chip.start)}.`,
        options, def: 'leave', weighty: false, expires: Math.max(sim.t + 5 * 60, Math.min(chip.start, sim.t + RAIL_HELD_MIN)),
      });
      break;
    }
  }
}

// ------------------------------------------------------------------ no tractors (BACKLOG #44)

/** A crane able to work, waiting for tractors, while every tractor has a job for a stopped crane. */
export function starved(sim: Sim, cr: Crane): boolean {
  if (!cr.active || (cr.downUntil >= 0 && sim.t < cr.downUntil) || cr.railWait || cr.seqIdx >= cr.seq.length) return false;
  if (!cr.waitReason?.startsWith('waiting for tractor') || sim.holding(cr) > 0) return false;
  const stopped = (c: Crane) => (c.downUntil >= 0 && sim.t < c.downUntil) || !!c.railWait;
  return sim.tractors.length > 0 && sim.tractors.every((t) => t.wi >= 0 && stopped(sim.cranes[sim.wis[t.wi].crane]));
}

function raiseNoTractors(sim: Sim): void {
  if (sim.quayCranes.length < 2) return;
  const call = sim.calls[sim.activeCall];
  for (const cr of sim.quayCranes) {
    if (!starved(sim, cr)) { sim.starvedSince[cr.id] = -1; continue; }
    if ((sim.starvedSince[cr.id] ?? -1) < 0) sim.starvedSince[cr.id] = sim.t;
    if (sim.t - sim.starvedSince[cr.id] < NO_TRACTORS_MIN) continue;
    const ps = sim.cranePositions(cr, cr.seqIdx);
    const key = `notr:${cr.id}:${ps[0] ?? -1}`;
    if (sim.cardKeys.has(key)) continue;
    const holders = [...new Set(sim.tractors.map((t) => sim.wis[t.wi].crane))].map((k) => sim.cranes[k].name);
    const options: CardOption[] = [];
    // Its next bay it hasn't started, to a working neighbour.
    let gpos = -1, gto = -1;
    for (const pos of ps) {
      const to = sim.quayCranes.find((o) => o !== cr && o.active && Math.abs(o.id - cr.id) === 1 && !(o.downUntil >= 0 && sim.t < o.downUntil) && !sim.canMovePos(pos, o.id));
      if (to) { gpos = pos; gto = to.id; const p = preview(sim, pos, to.id); options.push(opt(sim, { id: 'give', label: `Give ${posLabel(call, pos)} to ${to.name}`, detail: `${to.name} works it`, finish: fin(p) }, p)); break; }
    }
    if (sim.tractorMode === 'pooled' && sim.favour !== cr.id) options.push({ id: 'feed', label: `Feed ${cr.name} first`, detail: 'the next tractors freed go to it (effect not forecast)', finish: null, labour: null });
    const leaveP = cranePlans(sim);
    options.push(opt(sim, { id: 'leave', label: 'Leave it', detail: 'wait for the repair', finish: fin(leaveP) }, leaveP));
    raise(sim, {
      kind: 'noTractors', crane: cr.id, cranes: [cr.id], pos: gpos, other: gto, key,
      title: `${cr.name} has no tractors.`,
      text: `All ${sim.tractors.length} tractors are queued for ${holders.join(' and ')}, which ${holders.length > 1 ? 'are' : 'is'} stopped.`,
      options, def: 'leave', weighty: false, expires: sim.t + 15 * 60,
    });
  }
}

// ------------------------------------------------------------------ late box (scripted)

/**
 * Restow via the quay (QUAY_EVENTS_PLAN §1; raised by Sim.restowCheck): the shifts are already in the bay's work, so
 * every answer pays for them; the choice is which crane, and when. REAL: the lashers or the chief officer find it.
 */
export function raiseRestow(sim: Sim, cr: Crane, pos: number, n: number): void {
  const call = sim.calls[sim.activeCall];
  const nowP = cranePlans(sim);
  const chip = nowP.find((p) => p.crane === cr.id)?.chips.find((c) => c.pos === pos);
  const options: CardOption[] = [opt(sim, { id: 'now', label: 'Shift them now', detail: `${cr.name} lands ${n === 1 ? 'it' : 'them'} on the quay, works the bay, puts ${n === 1 ? 'it' : 'them'} back`, finish: fin(nowP) }, nowP)];
  const at = laterAt(sim, cr);
  if (!sim.canMovePos(pos, cr.id, at)) { const p = preview(sim, pos, cr.id, at); options.push(opt(sim, { id: 'later', label: `Work ${posLabel(call, pos)} last`, detail: `${cr.name} does its other bays first`, finish: fin(p) }, p)); }
  let give: { to: number; plans: CranePlan[]; f: number } | null = null;
  for (const k of sim.quayCranes) {
    if (k === cr || !k.active || sim.canMovePos(pos, k.id)) continue;
    const p = preview(sim, pos, k.id); const f = lastBox(p);
    if (!give || f < give.f) give = { to: k.id, plans: p, f };
  }
  if (give) options.push(opt(sim, { id: 'give', label: `Give ${posLabel(call, pos)} to ${sim.cranes[give.to].name}`, detail: `${sim.cranes[give.to].name} does the bay and its restows`, finish: fin(give.plans) }, give.plans));
  raise(sim, {
    kind: 'restow', crane: cr.id, cranes: [cr.id], pos, other: give ? give.to : -1, key: `restow:${pos}`,
    title: `Restow at bay ${posLabel(call, pos)}.`,
    text: `The lashers found ${n} box${n === 1 ? '' : 'es'} for Brennmark on top, not on the bay list: ${2 * n} more moves via the quay${chip ? `; the bay is planned from ~${hhmm(chip.start)}` : ''}. Restows are billed to the line.`,
    options, def: 'now', weighty: true, expires: Math.max(sim.t + 3 * 60, Math.min(chip ? chip.start : sim.t + 10 * 60, sim.t + 10 * 60)),
  });
}

/**
 * Lashing hold (QUAY_EVENTS_PLAN §1; raised by Sim.lashTick): the bay can't be worked till the gear is replaced, about
 * `guessMin` by the lashers' guess. Wait for it, work it last (the hold lifts meanwhile), or give it to the neighbour.
 */
export function raiseLashHold(sim: Sim, cr: Crane, pos: number, guessMin: number): void {
  const call = sim.calls[sim.activeCall];
  const h = sim.lashHold!;
  const nowP = cranePlans(sim);
  const chip = nowP.find((p) => p.crane === cr.id)?.chips.find((c) => c.pos === pos);
  const options: CardOption[] = [opt(sim, { id: 'wait', label: 'Wait for the lashers', detail: `${cr.name} stands by at ${posLabel(call, pos)} till ~${hhmm(h.guess)} if it gets there first`, finish: fin(nowP) }, nowP)];
  const at = laterAt(sim, cr);
  const left = sim.cranePositions(cr, cr.seqIdx);
  if (left[left.length - 1] !== pos && !sim.canMovePos(pos, cr.id, at)) { const p = preview(sim, pos, cr.id, at); options.push(opt(sim, { id: 'later', label: `Work ${posLabel(call, pos)} last`, detail: `${cr.name} does its other bays while the gear is swapped`, finish: fin(p) }, p)); }
  let give: { to: number; plans: CranePlan[]; f: number } | null = null;
  for (const k of sim.quayCranes) {
    if (k === cr || !k.active || sim.canMovePos(pos, k.id)) continue;
    const p = preview(sim, pos, k.id); const f = lastBox(p);
    if (!give || f < give.f) give = { to: k.id, plans: p, f };
  }
  if (give) options.push(opt(sim, { id: 'give', label: `Give ${posLabel(call, pos)} to ${sim.cranes[give.to].name}`, detail: `${sim.cranes[give.to].name} works it once it's lashed`, finish: fin(give.plans) }, give.plans));
  raise(sim, {
    kind: 'lashHold', crane: cr.id, cranes: [cr.id], pos, other: give ? give.to : -1, key: `lash:${pos}`,
    title: `Bay ${posLabel(call, pos)} held: lashing gear.`,
    text: `The lashers found damaged gear at ${posLabel(call, pos)}: nobody works it till it's replaced, about ${guessMin} min (their guess; could be ±30%)${chip ? `. ${cr.name} is planned there from ~${hhmm(chip.start)}` : ''}.`,
    options, def: 'wait', weighty: true, expires: Math.max(sim.t + 3 * 60, Math.min(chip ? chip.start : sim.t + 10 * 60, sim.t + 10 * 60)),
  });
}

/** Raised by the sim when it holds the late box back (Sim.lateBoxTick). */
export function raiseLateBox(sim: Sim, cr: Crane, pos: number): void {
  const late = sim.lateBox!;
  const call = sim.calls[sim.activeCall];
  const waitP = cranePlans(sim);
  const plan = waitP.find((p) => p.crane === cr.id);
  const chip = plan?.chips.find((c) => c.pos === pos);
  const dropP = cranePlansWithout(sim, late.wi);
  const options: CardOption[] = [
    opt(sim, { id: 'wait', label: 'Wait for it', detail: `${cr.name} holds ${posLabel(call, pos)} open till it comes`, finish: fin(waitP) }, waitP),
    opt(sim, { id: 'shortship', label: 'Short-ship it', detail: 'the box is left behind; the slot sails empty', finish: fin(dropP), cost: "the line's claim" }, dropP),
  ];
  const at = laterAt(sim, cr);
  if (!sim.canMovePos(pos, cr.id, at)) { const p = preview(sim, pos, cr.id, at); options.push(opt(sim, { id: 'later', label: `Work ${posLabel(call, pos)} last`, detail: 'the box has longer to arrive', finish: fin(p) }, p)); }
  raise(sim, {
    kind: 'lateBox', crane: cr.id, cranes: [cr.id], pos, other: late.wi, key: `late:${late.wi}`,
    title: `Late box for bay ${posLabel(call, pos)}.`,
    text: `An export box for ${cr.name}'s ${posLabel(call, pos)} is still on its way to the terminal, ETA ${hhmm(late.until)}${chip ? `; the bay is planned from ~${hhmm(chip.start)}` : ''}.`,
    options, def: 'wait', weighty: true, expires: Math.max(sim.t + 5 * 60, Math.min(late.until, chip ? chip.start : late.until)),
  });
}

// ------------------------------------------------------------------ a ship in early for the other berth (D5)

/** A ship this much earlier than her ETA is "in early" (s). */
export const EARLY_MIN = 15 * 60;
/** A crane handed over: boom up, gantry along, boom down, the gang across (s; INVENTED, A-060). */
export const HANDOVER_TRANSIT = 10 * 60;
/** After a ship's last box till the next ship's first move: lashers, pilot and sailing, then in, all fast, unlashed and the first box under way (measured on this quay, about 55 min). */
const TURN = 55 * 60;

/** Crane-seconds a move takes, on the planner's prior (discharge and load evenly), before any crane has a pace of its own. */
const SEC_PER_MOVE = (PRIOR.DSCH_DECK + PRIOR.DSCH_HOLD + PRIOR.LOAD_DECK + PRIOR.LOAD_HOLD) / 4;

/** Crane-seconds per move as worked tonight (first to last move, hatch covers and waits in) by that berth's cranes, else any crane's, else the prior. */
function paceNow(sim: Sim, b: number): number {
  const worked = (c: Crane) => c.stats.moves >= 15 && c.stats.tLast > c.stats.tFirst;
  const here = sim.cranes.filter((c) => worked(c) && c.berth === b);
  const cs = here.length ? here : sim.cranes.filter(worked);
  if (!cs.length) return SEC_PER_MOVE;
  return cs.reduce((a, c) => a + (c.stats.tLast - c.stats.tFirst) / c.stats.moves, 0) / cs.length;
}

/**
 * The other berth's outlook with `extra` more cranes (an estimate, in words, plus her new ship's finish): her ship at
 * work done (its supervisor's forecast, shortened in proportion to the cranes), then the ship waiting started and done
 * (her moves at the planner's prior rate, shared by the cranes). INVENTED estimator (A-060); shown as an estimate.
 */
export function berthOutlook(sim: Sim, b: number, ship: { name: string; arrived: number; sailBy: number; moves: number; approach: number }, extra: number): { text: string; done: number; curDone: number } {
  const berth = sim.berths[b];
  const n = berth.cranes.filter((c) => !(c.handTo !== undefined && c.handTo >= 0)).length, k = n + extra;
  const cur = sim.calls[berth.call];
  const parts: string[] = [];
  let curDone = NaN;
  let start = ship.approach >= 0 ? ship.approach + 25 * 60 : sim.t + 25 * 60;
  const pace = paceNow(sim, b);
  if (cur && cur.status === 'working' && cur.name === ship.name) {
    // She is the one working: her forecast, shortened in proportion to the cranes.
    const fc = sim.inBerth(b, () => lastBox(sim.forecastNow()));
    const rem = Number.isFinite(fc) ? Math.max(0, fc - sim.t) : 0;
    curDone = sim.t + (extra > 0 && n > 0 ? rem * n / k + HANDOVER_TRANSIT : rem);
    return { text: `${berth.name}, ${k} crane${k === 1 ? '' : 's'}: ${ship.name.replace(/^MV /, '')} done ~${hhmm(curDone)} (estimate)`, done: curDone, curDone };
  }
  if (cur && cur.status === 'working' && cur.name !== ship.name) {
    const fc = sim.inBerth(b, () => lastBox(sim.forecastNow()));
    const rem = Number.isFinite(fc) ? Math.max(0, fc - sim.t) : 0;
    const done = sim.t + (extra > 0 && n > 0 ? rem * n / k + HANDOVER_TRANSIT : rem);
    parts.push(`${cur.name.replace(/^MV /, '')} done ~${hhmm(done)}`);
    curDone = done;
    start = Math.max(start, done + TURN);
  } else if (extra > 0) start = Math.max(start, sim.t + HANDOVER_TRANSIT);
  const done = start + ship.moves * pace / Math.max(1, k);
  parts.push(`${ship.name.replace(/^MV /, '')} starts ~${hhmm(start)}, done ~${hhmm(done)}${ship.sailBy >= 0 ? ` (window ${hhmm(ship.sailBy)})` : ''}`);
  return { text: `${berth.name}, ${k} crane${k === 1 ? '' : 's'}: ${parts.join(' · ')} (estimate)`, done, curDone };
}

/** A ship for the next berth is in early (at anchor, or straight in): send your end crane facing it back, or keep it. */
function raiseEarlyShip(sim: Sim): void {
  const own = sim.berths[sim.cur];
  for (const b of sim.berths) {
    if (b.id === sim.cur || Math.abs(b.id - sim.cur) !== 1) continue;
    const anc = sim.anchorage.find((a) => (a.visit.berth ?? 0) === b.id && a.arrived < a.visit.eta * 60 - EARLY_MIN);
    const c = sim.calls[b.call];
    const inEarly = c && (c.status === 'approaching' || c.status === 'alongside') && c.tArrived < c.eta - EARLY_MIN;
    const sc = sim.scenario;
    const ship = anc ? { name: anc.visit.name, arrived: anc.arrived, eta: anc.visit.eta * 60, sailBy: anc.visit.sailBy * 60, moves: (anc.visit.discharge ?? sc.discharge) + (anc.visit.load ?? sc.load), approach: -1 }
      : inEarly ? { name: c.name, arrived: c.tArrived, eta: c.eta, sailBy: c.sailBy, moves: sim.wis.filter((w) => w.call === c.id && (w.kind === 'DSCH' || w.kind === 'LOAD')).length, approach: c.tApproach } : null;
    if (!ship) continue;
    const key = `early|${ship.name}`;
    if (sim.cardKeys.has(key)) continue;
    const cr = b.id > sim.cur ? own.cranes[own.cranes.length - 1] : own.cranes[0];
    if (!cr || own.cranes.length < 2 || (cr.handTo !== undefined && cr.handTo >= 0) || cr.downUntil >= 0) continue;
    const base = cranePlans(sim);
    // Without it: it finishes the bay in hand, its other bays go to the nearest crane staying (as the answer does).
    const without = cranePlansHanded(sim, cr);
    const keep = berthOutlook(sim, b.id, ship, 0), send = berthOutlook(sim, b.id, ship, 1);
    const early = Math.round((ship.eta - ship.arrived) / 60);
    const where = anc ? `at anchor: ${b.name.toLowerCase()} is still busy` : `coming in to ${b.name.toLowerCase()}`;
    raise(sim, {
      kind: 'earlyShip', crane: cr.id, cranes: [cr.id], pos: -1, other: b.id, key,
      title: `${ship.name} is in ${early} min early for ${b.name.toLowerCase()}.`,
      text: `She is ${where}. ${b.name}'s supervisor asks for ${cr.name} back to work her.`,
      options: [
        opt(sim, { id: 'send', label: `Send ${cr.name} back to ${b.name.toLowerCase()}`, detail: `It finishes its bay in hand; its other bays go to the crane next to it (drag them after)`, finish: fin(without), theirs: send.text }, without),
        opt(sim, { id: 'keep', label: `Keep ${cr.name} here`, detail: `${b.name} works her with what it has`, finish: fin(base), theirs: keep.text }, base),
      ],
      def: 'keep', weighty: true, expires: sim.t + 10 * 60,
    }, lastBox(base));
  }
}
