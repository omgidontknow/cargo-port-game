/**
 * The planner's forecast (step B, ported from the shift-manager demo, fed the game's data): when each crane and the
 * ship will finish, from what a planner can know. Never reads the truth the planner can't see: the sim's random
 * numbers, breakdowns still to come, a crane's true repair time, how deep a box is buried in the yard.
 * Estimates use the terminal's standard times per kind of move plus an allowance for tractors bunching.
 */
import type { Crane, Sim } from '../sim';
import { CRANE_GAP } from '../sim';
import { railDecide, type RailCrane, type RailMove } from './rail';
import type { VesselCall, WI } from '../types';
import { baysAt, boxFeet, posLabel } from '../vessel';
import { gantrySeconds, runCost, splitPositions, SplitCrane, SplitPos, SplitResult } from './split';
import { MIN_SAVING } from './supervisor';

/*
 * The yard feed (FC4, BACKLOG #37): each transfer point hands out one export box per cycle (timed from the tractor's
 * arrival until it leaves with the box: measured, StdTimes.feed; a zone has one or two), so when the remaining loads of
 * a kind all sit in one zone the cranes loading them go at the yard's pace.
 */

/** Allowance on every estimate for tractors bunching and small delays (INVENTED, A-036: 7% from the demo; tuned by the harness band). */
export const ALLOWANCE = 0.15;
/** A late export box: from the gate to its crane (s; INVENTED, A-046). */
export const LATE_TRIP = 5 * 60;

/**
 * FC13: how sure the forecast is, the ± shown with it: 25% of the time left, in 5 min steps, at least 10 min
 * (INVENTED, A-036: from the measured errors; an hour out ~±15 min, four hours out ~±60). The screen and the gate both use it.
 */
export function spreadSecs(now: number, t: number): number { return Math.max(600, Math.round((0.25 * (t - now)) / 300) * 300); }

/**
 * FC12 (step C): the ± for a time, widened while a crane is under repair by the engineer's own uncertainty (the guess
 * is 70–130% of the truth: ±30% of the repair time still to come, at its largest crane).
 */
export function spreadNow(sim: Sim, t: number): number {
  let soft = 0;
  for (const c of sim.quayCranes) if (c.downUntil >= 0 && sim.t < c.downUntil) soft = Math.max(soft, 0.3 * Math.max(0, c.downGuess - sim.t));
  return spreadSecs(sim.t, t) + Math.round(soft / 300) * 300;
}

/** One bay position on a crane's lane: when the planner expects it to start (gantry included) and finish. */
export interface Chip { pos: number; label: string; start: number; end: number; moves: number }
export interface CranePlan {
  crane: number;
  chips: Chip[];
  /** Expected finish of its last position (its own "done by"); -Infinity when it has nothing left. */
  end: number;
  /** When it can start new work: now, after the engineer's guess, or when it joins. */
  avail: number;
  /** Times it waits for a neighbour to clear the rail (cranes keep CRANE_GAP apart), and who it waits for. */
  waits: { start: number; end: number; by: number }[];
  /** Times it stands by at a bay the lashers hold (QUAY_EVENTS_PLAN §1), to their guess. */
  holds?: { start: number; end: number; pos: number }[];
  /** Times its loads wait on the yard feed (FC4), and which zone they come from. */
  feed: { start: number; end: number; zone: number }[];
  /**
   * The first of its loads whose box isn't in the yard (FC4, R2): no box of its kind on a stack or booked to it. The
   * forecast counts no wait for it (nobody knows when the next one comes in), so its finish may be later: "or later".
   */
  short?: { at: number; pos: number; load: string };
}

/** Remaining work instructions of a crane, in its order. */
export function remaining(sim: Sim, cr: Crane): number[] {
  if (cr.berth !== sim.cur) return []; // D3: another berth's crane has no work on this ship
  return cr.seq.slice(cr.seqIdx).filter((id) => sim.wis[id].status !== 'DONE');
}

/** Planner's seconds for one instruction (the one in hand counts only what's left of its standard time). */
export function wiSeconds(sim: Sim, w: WI, cr?: Crane): number {
  const std = (cr ? sim.planTimes.forCrane(w, cr.id) : sim.planTimes.of(w)) * (1 + ALLOWANCE);
  if (cr && cr.wi === w.id && cr.program && !cr.yielding) return Math.max(std * 0.15, std - (sim.t - cr.wiStart));
  return std;
}

/**
 * FC2: a job's parts as the planner times them. work: the standard time (the move in hand: only what's left); floor: its
 * own part, the lower of that and the crane's own cycle; wait: the wait for tractors and the yard (moves only). The move in
 * hand scales own and wait by the share still to run. Allowance included.
 */
export function jobTimes(sim: Sim, w: WI, cr: Crane): { work: number; floor: number; wait: number } {
  const work = wiSeconds(sim, w, cr);
  const own = sim.planTimes.ownOf(w) * (1 + ALLOWANCE);
  const left = cr.wi === w.id ? Math.min(1, work / Math.max(1, sim.planTimes.forCrane(w, cr.id) * (1 + ALLOWANCE))) : 1;
  const wait = w.kind === 'DSCH' || w.kind === 'LOAD' ? sim.planTimes.waitOf(w) * (1 + ALLOWANCE) * left : 0;
  return { work, floor: Math.min(work, own * left), wait };
}

/**
 * FC2: a job's time with nw cranes sharing the tractors (FC3): only the wait grows with nw. BACKLOG #55: the allowance is
 * for cranes getting in each other's way, so a ship worked by one crane gets none.
 */
export function moveSeconds(it: { floor: number; wait: number }, nw: number, cranes: number): number {
  return (it.floor + it.wait * Math.max(1, nw)) * (cranes === 1 ? 1 / (1 + ALLOWANCE) : 1);
}

/** Crane-centre x range a position needs. */
export function posRange(call: VesselCall, pos: number): { lo: number; hi: number } {
  const xs = baysAt(call, pos).map((b) => call.berthX + call.bays[b].dx);
  return { lo: Math.min(...xs), hi: Math.max(...xs) };
}

/** When the planner thinks a crane can start new work. */
export function availAt(sim: Sim, cr: Crane): number {
  // Before work starts (a split being planned): nothing until the lashers are done and the gangs are on.
  const call = sim.calls[sim.activeCall];
  const t0 = call && call.status !== 'working' && sim.workFrom > sim.t ? sim.workFrom : sim.t;
  if (cr.downUntil >= 0 && sim.t < cr.downUntil) return Math.max(t0 + 60, cr.downGuess);
  if (!cr.active && cr.joinAt >= 0) return Math.max(t0, cr.joinAt);
  return t0;
}

/** Each crane's plan if the ship were split as `groups` (crane id -> positions in work order): a split being planned. */
export function draftPlans(sim: Sim, groups: number[][]): CranePlan[] {
  const byPos = sim.workByPos();
  return simulate(sim, sim.cranes.map((cr) => (groups[cr.id] ?? []).flatMap((p) => (byPos.get(p) ?? []).filter((id) => sim.wis[id].status !== 'DONE'))));
}

/** One job of a crane's plan, at its position (bay x). */
interface Item { id: number; short: boolean; pos: number; work: number; floor: number; wait: number; move: boolean; x: number; load: string | null; zone: number; ready: number }

/**
 * Each crane's lane as it stands (the supervisor's or your split), position by position.
 * Tractor-aware (SIMPLIFIED, A-036): a crane's recent pace reflects today's share of the tractors; as other cranes
 * finish or break down, the pool spreads over fewer cranes and its waits for tractors shrink; its own cycle doesn't.
 * Fixed tractors with set numbers per crane don't move between cranes.
 */
export function cranePlans(sim: Sim, preview?: { pos: number; to: number; at?: number } | null, anticipate = false): CranePlan[] {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status !== 'working') return sim.cranes.map((cr) => ({ crane: cr.id, chips: [], end: -Infinity, avail: availAt(sim, cr), waits: [], feed: [] }));
  const lists = sim.cranes.map((cr) => remaining(sim, cr));
  if (preview) movePreview(sim, lists, preview.pos, preview.to, preview.at);
  const plans = simulate(sim, lists);
  if (preview || !anticipate || !sim.supervisor || sim.splitOverride) return plans;
  // The supervisor's next move, as the planner expects it: a joining crane takes bays when it arrives; a broken
  // crane's bays are re-split when it is back (if that saves enough, as the supervisor would decide).
  const joining = sim.quayCranes.some((c) => !c.active && c.joinAt >= 0);
  const down = sim.quayCranes.some((c) => c.active && c.downUntil >= 0 && sim.t < c.downUntil);
  if (!joining && !down) return plans;
  // Sticky, as a planner's plan is: keep the split it last expected unless a fresh one is at least MIN_SAVING better.
  // (Memory per sim, outside its saved state; only the sim's step updates it: Sim.updateForecast, #51.)
  const memo = antMemo.get(sim);
  const fresh = anticipated(sim, lists);
  const kept = memo ? anticipated(sim, lists, memo.groups) : null;
  let pick = fresh;
  if (fresh && kept) pick = lastBox(simulate(sim, fresh.lists)) < lastBox(simulate(sim, kept.lists)) - MIN_SAVING ? fresh : kept;
  else if (kept) pick = kept;
  if (!pick) { antMemo.delete(sim); return plans; }
  const altPlans = simulate(sim, pick.lists);
  // A repaired crane's re-split: only if it saves enough (as the supervisor decides), with the same stickiness.
  const gain = lastBox(plans) - lastBox(altPlans);
  const use = useResplit(joining, gain, !!memo?.used);
  antMemo.set(sim, { groups: pick.groups, used: use });
  return use ? altPlans : plans;
}

/** The lanes as they stand without one job (a short-shipped load: the card's preview). */
/** D5: each crane's plan if `cr` were handed to the next berth now (Sim.previewHand), or null if it can't be. */
export function cranePlansHanded(sim: Sim, cr: Crane): CranePlan[] | null {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status !== 'working') return null;
  const lists = sim.previewHand(cr);
  return lists ? simulate(sim, lists.map((l, k) => (sim.cranes[k].berth === sim.cur ? l : []))) : null;
}

/** BACKLOG #79: allowance for a crane changing berth: boom up, then down and its gang aboard at the new ship (INVENTED). */
export const BERTH_CHANGE_SECS = 5 * 60;

/**
 * BACKLOG #79: when crane `cr` of the next berth would leave it for this one (sim.cur): at once if it has no bays
 * there, after the bay in hand if called now, after all its bays there if called when free.
 */
export function incomingFree(sim: Sim, cr: Crane, now: boolean): number {
  if (cr.berth === sim.cur) return sim.t;
  const theirs = sim.inBerth(cr.berth, () => {
    const c = sim.calls[sim.activeCall];
    if (!c || c.status !== 'working' || !cr.active) return null;
    const p = sim.forecastNow()[cr.id];
    if (!p || !p.chips.length) return null;
    const first = p.chips[0];
    return now ? (sim.movable(cr, first.pos) ? sim.t : first.end) : p.end;
  });
  return Math.max(sim.t, theirs ?? sim.t);
}

/** BACKLOG #79: when it could start here (free there, the berth change, then the gantry to `pos` or this ship's near end). */
export function incomingAt(sim: Sim, cr: Crane, now: boolean, pos?: number): number {
  const call = sim.calls[sim.activeCall];
  if (!call) return Infinity;
  const xs = pos !== undefined ? [posRange(call, pos).lo, posRange(call, pos).hi] : call.bays.map((b) => call.berthX + b.dx);
  const d = Math.min(...xs.map((x) => Math.abs(x - cr.x)));
  return incomingFree(sim, cr, now) + BERTH_CHANGE_SECS + gantrySeconds(d);
}

/**
 * BACKLOG #79: each crane's plan here if crane `cr` came over (free at `free`, then the berth change) and took
 * `planned` (positions, in order) from the cranes that hold them now. Pure: `cr`'s state is swapped in and put back.
 */
export function plansIncoming(sim: Sim, cr: Crane, planned: number[], free: number, preview?: { pos: number; to: number; at?: number } | null): CranePlan[] {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status !== 'working') return cranePlans(sim);
  const byPos = sim.workByPos();
  // A bay being dragged to one of this berth's cranes: moved there first (as the sim would), and out of the plan.
  if (preview && preview.to !== cr.id) planned = planned.filter((p) => p !== preview.pos);
  const want = new Set(planned);
  const base = sim.cranes.map((k) => (k === cr ? [] : remaining(sim, k)));
  if (preview && preview.to !== cr.id) movePreview(sim, base, preview.pos, preview.to, preview.at);
  const lists = base.map((l) => l.filter((id) => sim.wis[id].call !== call.id || !want.has(call.bays[sim.wis[id].bay].pos)));
  lists[cr.id] = planned.flatMap((p) => (byPos.get(p) ?? []).filter((id) => sim.wis[id].status !== 'DONE'));
  // As one of this berth's cranes, joining then (simulate takes another berth's crane for a fixed obstacle).
  const active = cr.active, joinAt = cr.joinAt, berth = cr.berth;
  try { cr.active = false; cr.joinAt = free + BERTH_CHANGE_SECS; cr.berth = sim.cur; return simulate(sim, lists); } finally { cr.active = active; cr.joinAt = joinAt; cr.berth = berth; }
}

export function cranePlansWithout(sim: Sim, wi: number): CranePlan[] {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status !== 'working') return cranePlans(sim);
  return simulate(sim, sim.cranes.map((cr) => remaining(sim, cr).filter((id) => id !== wi)));
}

/**
 * FC7: does the forecast use the expected re-split? (a) A joining crane: always. (b) A broken crane once back: only if it
 * brings the last box forward by MIN_SAVING. (c) Sticky: once used, it stays used while it is no worse.
 */
export function useResplit(joining: boolean, gain: number, usedBefore: boolean): boolean {
  // BACKLOG #72: a joining crane's re-split only if it is no worse than leaving the split (the supervisor's rule).
  return gain >= (joining || usedBefore ? 0 : MIN_SAVING);
}

/** The split the forecast last expected the supervisor to make, per sim (see cranePlans; only Sim.updateForecast asks with anticipate, so it moves with the sim, not the screen). */
const antMemo = new WeakMap<Sim, { groups: Map<number, number[]>; used: boolean }>();

/**
 * The forecast shown to the player: the current split, with the supervisor's expected next re-split. The sim works it
 * out at a fixed point of its step and stores it (Sim.updateForecast, BACKLOG #51); this reads the stored one.
 */
export function forecastPlans(sim: Sim): CranePlan[] {
  return sim.forecastNow();
}

/**
 * Event simulation of each crane's lists of instructions (see cranePlans). The rail is the sim's own rules
 * (src/sim/quay/rail.ts), applied at each event (a move or a job done, a crane back), not every tick (RAIL_RULES R9).
 * SIMPLIFIED: gantry moves at the planner's average speed (gantrySeconds); setting off behind (RR8) as a plain move.
 */
function simulate(sim: Sim, lists: number[][]): CranePlan[] {
  const call = sim.calls[sim.activeCall];
  const plans: CranePlan[] = sim.cranes.map((cr) => ({ crane: cr.id, chips: [], end: -Infinity, avail: availAt(sim, cr), waits: [], feed: [] }));
  const posOf = (id: number) => { const w = sim.wis[id]; return sim.calls[w.call].bays[w.bay].pos; };
  // The yard as the planner knows it: export boxes of each kind per zone; a booked box's zone (-1: already off the stack).
  const stock = new Map<string, number[]>(), boundZone = new Map<number, number>();
  const zones = sim.layout.block.zones.length;
  for (const c of sim.containers.values()) {
    if (c.outCall !== call.id) continue;
    // A box a reach stacker is moving aside (a dig or housekeeping) is still in the yard, in that stacker's zone.
    const z = c.loc.k === 'yard' ? sim.yard.zoneOfBay(c.loc.bay) : c.loc.k === 'rs' ? sim.rs[c.loc.id].zone : -1;
    if (c.boundWi >= 0) { boundZone.set(c.boundWi, z); continue; }
    if (z < 0) continue;
    const key = `${c.wclass}|${boxFeet(c.iso)}`;
    if (!stock.has(key)) stock.set(key, new Array(zones).fill(0));
    stock.get(key)![z]++;
  }
  // Each transfer point hands out one box per cycle: a zone with two (the two-reach-stacker yard) feeds two at a time.
  const tps = new Array(zones).fill(0);
  for (const st of sim.layout.net.stands) if (st.kind === 'yard' && st.zone !== undefined && st.zone >= 0) tps[st.zone]++;
  const tpFree: number[][] = tps.map((n) => new Array(Math.max(1, n)).fill(sim.t));
  const zoneFree = tpFree.map((f) => Math.min(...f));
  // R3: a load whose tractor is already at its transfer point gets only what's left of its cycle (timed from arrival).
  const atTp = new Map<number, number>();
  for (const tr of sim.tractors) {
    const since = tr.leg === 'atPickup' ? sim.loadBooked[tr.stand] : undefined, z = boundZone.get(tr.wi);
    if (since === undefined || z === undefined || z < 0) continue;
    const f = tpFree[z];
    let j = 0;
    for (let k = 1; k < f.length; k++) if (f[k] < f[j]) j = k;
    f[j] = Math.max(f[j], since + sim.planTimes.feed);
    zoneFree[z] = Math.min(...f);
    atTp.set(tr.wi, f[j]);
  }
  /** The time the yard can have this load's box at the crane: the first transfer point free in a zone with a box of its kind. */
  const feedReady = (it: Item, now: number): number => {
    if (!it.load) return -Infinity;
    const there = atTp.get(it.id);
    if (there !== undefined) return there;
    let z = it.zone;
    if (z < 0) {
      // None in the yard: the sim waits for it too, but the planner can't say when (R2: marked, not guessed).
      const st = stock.get(it.load);
      if (st) for (let k = 0; k < zones; k++) if (st[k] > 0 && (z < 0 || zoneFree[k] < zoneFree[z])) z = k;
      if (z < 0) { it.short = true; return -Infinity; }
      st![z]--; it.zone = z;
    }
    // Tractors are sent a few moves ahead, so an idle zone can have about two boxes on their way already.
    const F = sim.planTimes.feed, f = tpFree[z];
    let j = 0;
    for (let k = 1; k < f.length; k++) if (f[k] < f[j]) j = k;
    f[j] = Math.max(f[j], now - 2 * F) + F;
    zoneFree[z] = Math.min(...f);
    return f[j];
  };
  // Work items per crane, in order (gantry moves come from the rail).
  const items: Item[][] = sim.cranes.map((cr, k) => lists[k].map((id) => {
    const w = sim.wis[id];
    const { work, floor, wait } = jobTimes(sim, w, cr);
    // A load not yet fetched draws a box of its kind from the yard (FC4); one already booked comes from its zone.
    // A load whose box is already with the crane (or set on the ship, the job not yet done) draws nothing.
    const bound = w.kind === 'LOAD' ? boundZone.get(w.id) ?? (w.container !== null ? -1 : undefined) : undefined;
    const load = w.kind === 'LOAD' && bound !== -1 ? `${w.category}|${call.bays[w.bay].size}` : null;
    return { id, short: false, pos: posOf(id), work, floor, wait, move: w.kind === 'DSCH' || w.kind === 'LOAD', x: call.berthX + call.bays[w.bay].dx, load, zone: bound ?? -1, ready: -Infinity };
  }));
  // Cranes drawing on the tractors and the yard. Pooled: a crane that is down or not here yet takes none. Fixed: a crane
  // keeps its tractors while it has work (down included). With set numbers the yard is still shared, so waits scale too.
  const fixed = sim.tractorMode === 'fixed';
  const idx = sim.cranes.map(() => 0), frac = sim.cranes.map(() => 0);
  // The rail state, starting from the sim's own (moves in progress and request times included).
  const x = sim.cranes.map((cr) => cr.x);
  const move: (RailMove & { v: number } | null)[] = sim.cranes.map((cr) => (cr.railMove ? { ...cr.railMove, v: speedFor(Math.abs(cr.railMove.to - cr.x)) } : null));
  const T = sim.cranes.map((cr) => cr.railT);
  // Fix 4: the position each crane is already Working ("lo|hi"), carried like T.
  const worked = sim.cranes.map((cr) => cr.railPos?.split('|').map(Number) ?? null);
  const same = (a: number[] | null, lo: number, hi: number) => !!a && Math.abs(a[0] - lo) < 0.01 && Math.abs(a[1] - hi) < 0.01;
  const neverHere = sim.cranes.map((cr) => !cr.active && cr.joinAt < 0);
  const waitFrom = sim.cranes.map(() => -1), waitBy = sim.cranes.map(() => -1);
  const startOf = (k: number, at: number) => {
    const p = plans[k], it = items[k][idx[k]];
    let chip = p.chips[p.chips.length - 1];
    if (!chip || chip.pos !== it.pos) { chip = { pos: it.pos, label: posLabel(call, it.pos), start: at, end: at, moves: 0 }; p.chips.push(chip); }
    return chip;
  };
  let t = sim.t;
  const lh = sim.lashHold;
  const holdPos = lh && lh.found >= 0 && !lh.lifted ? lh.pos : -1;
  // The lashers' guess, or (past it, the gear not yet replaced) a few minutes more at a time.
  const holdEnd = holdPos < 0 ? -Infinity : Math.max(lh!.guess, sim.t + 5 * 60 * (lh!.guess > sim.t ? 0 : 1));
  const held = sim.cranes.map(() => false);
  for (let guard = 0; guard < 20000; guard++) {
    const view: RailCrane[] = sim.cranes.map((cr, k) => {
      const it = items[k][idx[k]];
      const r = it ? posRange(call, it.pos) : null;
      const out = plans[k].avail > t + 1e-9;
      // Another berth's crane (D3): a fixed obstacle on the rail, as this berth's planner can't move it; one on its way
      // to its new berth (D5) is leaving, so it gets out of the way.
      const stop = cr.berth !== sim.cur ? (cr.transit ? null : 'broken') : neverHere[k] ? null : out ? (cr.active ? 'broken' : 'absent') : null; // idle (not this ship): can be moved aside
      return { x: x[k], next: r && it ? { lo: r.lo, hi: r.hi, x: it.x } : null, stop, move: move[k], T: T[k], started: !!r && same(worked[k], r.lo, r.hi) };
    });
    const orders = railDecide(view, t, sim.railCfg);
    const working = sim.cranes.map(() => false);
    sim.cranes.forEach((_, k) => {
      const o = orders[k], nx = view[k].next;
      T[k] = o.T;
      worked[k] = o.state === 'working' && nx ? [nx.lo, nx.hi] : null;
      if (o.move && !move[k]) {
        move[k] = { ...o.move, v: speedFor(Math.abs(o.move.to - x[k])) };
        if (o.move.kind !== 'aside' && items[k][idx[k]]) startOf(k, t); // the chip starts with the gantry to it
      } else if (!o.move && move[k]) move[k] = null; // a move aside withdrawn (RR6): it stops
      working[k] = o.state === 'working' && !move[k] && idx[k] < items[k].length;
      // A bay the lashers hold: the crane stands by there till their guess (it can't know the truth).
      if (working[k] && frac[k] === 0 && holdEnd > t + 1e-9 && items[k][idx[k]].pos === holdPos) {
        working[k] = false; held[k] = true;
        const hs = (plans[k].holds ??= []);
        const last = hs[hs.length - 1];
        if (last && last.pos === holdPos && last.end >= t - 1e-6) last.end = holdEnd; else hs.push({ start: t, end: holdEnd, pos: holdPos });
      } else held[k] = false;
      const r = o.reason;
      const waits = !!r && r.k !== 'aside' && r.k !== 'impossible' && !move[k];
      if (waits && waitFrom[k] < 0) { waitFrom[k] = t; waitBy[k] = r.by; }
      if (!waits && waitFrom[k] >= 0) { if (t > waitFrom[k] + 1) plans[k].waits.push({ start: waitFrom[k], end: t, by: waitBy[k] }); waitFrom[k] = -1; }
    });
    // A load starting: when can the yard have its box here (its own cycle's second half runs after the box arrives)?
    sim.cranes.forEach((_, k) => {
      const it = items[k][idx[k]];
      if (!working[k] || frac[k] !== 0 || it.ready !== -Infinity) return;
      // The late box (step C): not before it is gated in and driven to the crane (LATE_TRIP, INVENTED).
      it.ready = Math.max(feedReady(it, t), sim.lateBox?.wi === it.id ? sim.lateBox.until + LATE_TRIP : -Infinity) + it.floor / 2;
      if (it.short && !plans[k].short) plans[k].short = { at: t, pos: it.pos, load: it.load! };
    });
    const nw = fixed ? sim.cranes.filter((c, k) => idx[k] < items[k].length && (c.active || plans[k].avail <= t + 1e-9)).length : working.filter(Boolean).length;
    // Only the waiting part of a move scales; its own cycle doesn't. (Tried in R6: scaling by each crane's measured
    // need, as the sim's cap does. It made the forecast worse; see decisions.md.)
    // R6 forecast fix: a move is the crane's own cycle plus its wait for tractors and the yard, which grows with the
    // cranes working at that point (StdTimes.waitPer), not the all-cranes average of the busy middle of the ship.
    // BACKLOG #55: the allowance is for cranes getting in each other's way (tractors bunching), so a ship worked by one
    // crane gets none. (Taking it off a multi-crane ship's last crane as well made the breakdown forecasts optimistic.)
    const dur = (it: Item, _k: number) => moveSeconds(it, nw, sim.quayCranes.length);
    let dt = Infinity;
    sim.cranes.forEach((_, k) => {
      if (plans[k].avail > t + 1e-9 && idx[k] < items[k].length) dt = Math.min(dt, plans[k].avail - t);
      if (move[k]) dt = Math.min(dt, Math.abs(move[k]!.to - x[k]) / move[k]!.v);
      if (working[k]) { const it = items[k][idx[k]]; dt = Math.min(dt, frac[k] < 1 ? (1 - frac[k]) * dur(it, k) : it.ready - t); }
      if (held[k]) dt = Math.min(dt, holdEnd - t);
    });
    if (!Number.isFinite(dt)) break;
    sim.cranes.forEach((_, k) => {
      const m = move[k];
      if (m) {
        const d = m.to - x[k], step = m.v * dt;
        if (Math.abs(d) <= step + 1e-6) { x[k] = m.to; move[k] = null; } else x[k] += Math.sign(d) * step;
      }
      if (!working[k]) return;
      const it = items[k][idx[k]];
      const chip = startOf(k, t);
      frac[k] = Math.min(1, frac[k] + dt / dur(it, k));
      if (frac[k] >= 1 - 1e-9 && t + dt < it.ready - 1e-6) {
        // Its own work is done but the yard hasn't fed the box yet: a wait on the yard (FC4).
        const f = plans[k].feed[plans[k].feed.length - 1];
        if (f && f.zone === it.zone && Math.abs(f.end - (t + dt)) < 1e-6) f.end = it.ready; else plans[k].feed.push({ start: t + dt, end: it.ready, zone: it.zone });
      }
      if (frac[k] >= 1 - 1e-9 && t + dt >= it.ready - 1e-6) {
        chip.end = t + dt;
        if (it.move) chip.moves++;
        idx[k]++; frac[k] = 0;
        plans[k].end = t + dt;
      }
    });
    t += dt;
    if (sim.cranes.every((_, k) => idx[k] >= items[k].length)) break;
  }
  // A crane still waiting at the end (blocked for good, or the guard ran out): its work never finishes.
  sim.cranes.forEach((_, k) => { if (idx[k] < items[k].length) plans[k].end = Infinity; });
  return plans;
}

/** The planner's average gantry speed over a move of d metres (m/s). */
function speedFor(d: number): number { return d < 0.01 ? 1 : d / gantrySeconds(d); }

/** What-if (the drag preview): move a position's instructions to crane `to`, keeping its run west to east. View-safe: copies only. */
function movePreview(sim: Sim, lists: number[][], pos: number, to: number, at?: number): void {
  // Exactly as the sim would do it (Sim.previewMove).
  const m = sim.previewMove(pos, to, at);
  if (m) m.forEach((l, k) => { lists[k] = l; });
}

/**
 * The split the supervisor is expected to make next: with a joining crane (known to the planner) and with a broken
 * crane back in service (so neighbours aren't blocked by it). SIMPLIFIED: as if the bays moved now; their owner may
 * work a few of them first. Null when no split is possible.
 */
function anticipated(sim: Sim, cur: number[][], given?: Map<number, number[]>): { lists: number[][]; groups: Map<number, number[]> } | null {
  const call = sim.calls[sim.activeCall];
  const lists = cur.map((l) => l.slice());
  const posOf = (id: number) => { const w = sim.wis[id]; return sim.calls[w.call].bays[w.bay].pos; };
  const byPos = new Map<number, number[]>();
  // This ship's work only (a crane at another berth keeps its own list).
  for (const l of lists) for (const id of l) { if (call && sim.wis[id].call !== call.id) continue; const p = posOf(id); if (!byPos.has(p)) byPos.set(p, []); byPos.get(p)!.push(id); }
  let cranes: Crane[], groups: number[][];
  if (given) {
    // An earlier plan: still usable if every position with work left is in it (finished ones just drop out).
    const all = new Set([...given.values()].flat());
    if ([...byPos.keys()].some((p) => !all.has(p))) return null;
    cranes = [...given.keys()].map((k) => sim.cranes[k]);
    groups = cranes.map((c) => given.get(c.id)!.filter((p) => byPos.has(p)));
  } else {
    const { cranes: cs, specs, positions } = splitProblem(sim, true, true);
    const res = waitAwareSplit(sim, cur, cs, specs, positions);
    if (!Number.isFinite(res.finish)) return null;
    cranes = cs; groups = res.groups;
  }
  cranes.forEach((cr, i) => {
    const mine = new Set(groups[i]);
    const kept = lists[cr.id].filter((id) => mine.has(posOf(id)));
    const have = new Set(kept.map(posOf));
    const extra = [...mine].filter((p) => !have.has(p)).sort((a, b) => a - b);
    lists[cr.id] = kept.concat(...extra.map((p) => byPos.get(p) ?? []));
  });
  return { lists, groups: new Map(cranes.map((c, i) => [c.id, groups[i]])) };
}

/**
 * E2: the plan now as the planner expects it (a joining crane takes bays when it arrives), worked out fresh, without
 * the forecast's memory, so a what-if (a gang arriving, a crane leaving) compares like for like with the plan as it stands.
 */
export function plansFresh(sim: Sim): CranePlan[] {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status !== 'working') return cranePlans(sim);
  const lists = sim.cranes.map((cr) => remaining(sim, cr));
  const plain = simulate(sim, lists);
  if (!sim.quayCranes.some((c) => !c.active && c.joinAt >= 0)) return plain;
  const a = anticipated(sim, lists);
  if (!a) return plain;
  const alt = simulate(sim, a.lists);
  return lastBox(alt) <= lastBox(plain) ? alt : plain; // #72: a worse re-split isn't made
}

/** E2: plansFresh if crane cr's gang arrived at `at` (it joins and takes bays then). */
export function plansWithGang(sim: Sim, cr: Crane, at: number): CranePlan[] {
  const active = cr.active, joinAt = cr.joinAt;
  const without = plansFresh(sim);
  let withIt: CranePlan[];
  try { cr.active = false; cr.joinAt = at; withIt = plansFresh(sim); } finally { cr.active = active; cr.joinAt = joinAt; }
  // #72: if no split with it is better, the supervisor keeps the split and it stands by (out of the way): no worse.
  return lastBox(withIt) <= lastBox(without) ? withIt : without;
}

/** The ship's last box as the planner sees it (-Infinity: nothing left; Infinity: work no crane can do). */
export function lastBox(plans: CranePlan[]): number {
  return Math.max(-Infinity, ...plans.map((p) => p.end));
}

/** The split problem as a planner sees it now: working cranes, positions with work left, what can't move. */
export function splitProblem(sim: Sim, withJoining = false, ignoreDown = false): { cranes: Crane[]; specs: SplitCrane[]; positions: SplitPos[] } {
  const call = sim.calls[sim.activeCall];
  // A joining crane is in the split when asked for, or when it already holds bays (parked in the way, see Sim.startWork).
  const cranes = sim.quayCranes.filter((c) => c.active || (c.joinAt >= 0 && (withJoining || c.seqIdx < c.seq.length)));
  if (!call) return { cranes, specs: [], positions: [] };
  const n = sim.cranes.length;
  const specs: SplitCrane[] = cranes.map((cr) => {
    const k = cr.id;
    let reachLo = sim.railCfg.min + k * CRANE_GAP, reachHi = sim.railCfg.max - (n - 1 - k) * CRANE_GAP;
    // A broken crane can't move out of the way: its neighbours can only reach up to a gap from it.
    for (const o of sim.cranes) {
      // So can a crane due to join later (parked where it is till then, RAIL_RULES TC8).
      // And another berth's crane (D3): working her ship, it won't make room for this one.
      if (o === cr || !(o.berth !== sim.cur || !ignoreDown && (o.downUntil >= 0 && sim.t < o.downUntil || !o.active && o.joinAt >= 0))) continue;
      if (o.id < k) reachLo = Math.max(reachLo, o.x + CRANE_GAP * (k - o.id));
      else reachHi = Math.min(reachHi, o.x - CRANE_GAP * (o.id - k));
    }
    // A crane with work in hand works west to east: nothing behind it.
    // (A crane that has finished its run may go back west to help: nobody is working towards it.)
    const rest = remaining(sim, cr);
    const started = cr.seqIdx > 0 || cr.wi >= 0;
    // (Only while it works west to east: a run given east to west, to keep clear of a neighbour, has no such limit.)
    const ps = rest.map((id) => call.bays[sim.wis[id].bay].pos);
    const eastward = ps.every((p, i) => i === 0 || p >= ps[i - 1]);
    const minPos = started && rest.length && eastward ? ps[0] : -Infinity;
    // Handed over to another berth (D3): it keeps only the bay it has started; nothing new.
    if (cr.handTo !== undefined && cr.handTo >= 0) return { id: cr.id, x: cr.x, avail: availAt(sim, cr), reachLo: Infinity, reachHi: -Infinity, minPos };
    return { id: cr.id, x: cr.x, avail: availAt(sim, cr), reachLo, reachHi, minPos };
  });
  const work = new Map<number, { secs: number; owner: number }>();
  cranes.forEach((cr, ci) => {
    for (const id of remaining(sim, cr)) {
      const w = sim.wis[id], pos = call.bays[w.bay].pos;
      const e = work.get(pos) ?? { secs: 0, owner: ci };
      e.secs += wiSeconds(sim, w, cr);
      work.set(pos, e);
    }
  });
  const positions: SplitPos[] = [...work.entries()].map(([pos, e]) => {
    const r = posRange(call, pos);
    const owner = cranes[e.owner];
    const p: SplitPos = { pos, lo: r.lo, hi: r.hi, work: e.secs, lockedTo: sim.movable(owner, pos) ? -1 : e.owner };
    // BACKLOG #41: a position no crane can reach while a broken crane blocks the rail stays with its crane (worked
    // after the repair), so the rest of the ship can still be re-split round the broken crane.
    const reach = (s: SplitCrane) => p.lo >= s.reachLo - 1e-6 && p.hi <= s.reachHi + 1e-6 && pos >= s.minPos;
    if (!specs.some(reach)) { p.lockedTo = e.owner; p.afterRepair = true; }
    return p;
  });
  return { cranes, specs, positions };
}

/** A fresh best split for the working cranes (rail waits counted). */
export function bestSplit(sim: Sim): { cranes: Crane[]; result: SplitResult } {
  const { cranes, specs, positions } = splitProblem(sim);
  return { cranes, result: waitAwareSplit(sim, sim.cranes.map((cr) => remaining(sim, cr)), cranes, specs, positions) };
}

/** Each crane's plan under the best split now (a card's re-split preview, for its gang-hours as well as its finish). */
export function bestSplitPlans(sim: Sim): CranePlan[] {
  const { cranes, result } = bestSplit(sim);
  if (!Number.isFinite(result.finish)) return [];
  return simulate(sim, splitLists(sim, sim.cranes.map((cr) => remaining(sim, cr)), cranes, result.groups));
}

/** Each crane's instructions if `groups` were given out now, ordered as Sim.applySplit orders them. */
function splitLists(sim: Sim, cur: number[][], cranes: Crane[], groups: number[][]): number[][] {
  const call = sim.calls[sim.activeCall];
  const posOf = (id: number) => { const w = sim.wis[id]; return sim.calls[w.call].bays[w.bay].pos; };
  const byPos = new Map<number, number[]>();
  for (const l of cur) for (const id of l) { if (call && sim.wis[id].call !== call.id) continue; const p = posOf(id); if (!byPos.has(p)) byPos.set(p, []); byPos.get(p)!.push(id); }
  const lists = cur.map((l) => l.slice());
  cranes.forEach((cr, i) => {
    const old = cur[cr.id], mine = new Set(groups[i].flatMap((p) => byPos.get(p) ?? []));
    const untouched = (id: number) => sim.wis[id].tractor === -1 && sim.wis[id].status === 'PLANNED';
    let cut = old.length;
    while (cut > 0 && (!mine.has(old[cut - 1]) || untouched(old[cut - 1])) && old[cut - 1] !== cr.wi) cut--;
    const head = old.slice(0, cut).filter((id) => mine.has(id)), inHead = new Set(head);
    lists[cr.id] = head.concat(groups[i].flatMap((p) => byPos.get(p) ?? []).filter((id) => !inHead.has(id)));
  });
  return lists;
}

/**
 * The split engine plans each crane's run on its own; neighbours working bays next to each other then wait on the
 * rail (BACKLOG #35). So the planner also tries each cut point one position either way, and each crane working its
 * run east to west, and keeps the split whose
 * forecast (rail waits included) finishes first. The result's finish is that forecast, so it compares like for like
 * with the lanes.
 */
export function waitAwareSplit(sim: Sim, cur: number[][], cranes: Crane[], specs: SplitCrane[], positions: SplitPos[]): SplitResult {
  const base = splitPositions(specs, positions);
  if (!Number.isFinite(base.finish) || cranes.length < 2) return base;
  const byPos = new Map(positions.map((p) => [p.pos, p]));
  // Validity and the engine's own estimate, whatever the order a crane works its run in.
  const cost = (gs: number[][]) => gs.map((g, i) => runCost(specs[i], i, [...g].sort((a, b) => a - b).map((p) => byPos.get(p)!)));
  const cuts: number[][][] = [base.groups];
  for (let i = 0; i + 1 < cranes.length; i++) {
    const a = base.groups[i], b = base.groups[i + 1];
    if (a.length) cuts.push(base.groups.map((g, k) => (k === i ? a.slice(0, -1) : k === i + 1 ? [a[a.length - 1], ...b] : g)));
    if (b.length) cuts.push(base.groups.map((g, k) => (k === i ? [...a, b[0]] : k === i + 1 ? b.slice(1) : g)));
  }
  // Each with one crane working its run east to west instead (away from its east neighbour, say).
  const cands: number[][][] = [];
  for (const gs of cuts) { cands.push(gs); gs.forEach((g, i) => { if (g.length > 1) cands.push(gs.map((h, k) => (k === i ? [...h].reverse() : h))); }); }
  let best = base.groups, bestEnd = Infinity;
  cands.forEach((gs, n) => {
    if (n > 0 && cost(gs).some((c) => c === Infinity)) return;
    const end = lastBox(simulate(sim, splitLists(sim, cur, cranes, gs)));
    // Keep the engine's own split unless another is clearly better (forecasts are estimates).
    if (n === 0 ? end < bestEnd : end < bestEnd - MIN_SAVING) { best = gs; bestEnd = end; }
  });
  return { groups: best, ends: cost(best), finish: bestEnd };
}
