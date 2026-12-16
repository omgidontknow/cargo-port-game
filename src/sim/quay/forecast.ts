/**
 * The planner's forecast (step B, ported from the shift-manager demo, fed the game's data): when each crane and the
 * ship will finish, from what a planner can know. Never reads the truth the planner can't see: the sim's random
 * numbers, breakdowns still to come, a crane's true repair time, how deep a box is buried in the yard.
 * Estimates use the terminal's standard times per kind of move plus an allowance for tractors bunching.
 */
import type { Crane, Sim } from '../sim';
import { CRANE_GAP, RAIL_MAX, RAIL_MIN } from '../sim';
import type { VesselCall, WI } from '../types';
import { baysAt, posLabel } from '../vessel';
import { gantrySeconds, runCost, splitPositions, SplitCrane, SplitPos, SplitResult } from './split';
import { MIN_SAVING } from './supervisor';

/** Allowance on every estimate for tractors bunching and small delays (INVENTED, A-036: 7% from the demo; tuned by the harness band). */
export const ALLOWANCE = 0.15;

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
}

/** Remaining work instructions of a crane, in its order. */
export function remaining(sim: Sim, cr: Crane): number[] {
  return cr.seq.slice(cr.seqIdx).filter((id) => sim.wis[id].status !== 'DONE');
}

/** Planner's seconds for one instruction (the one in hand counts only what's left of its standard time). */
export function wiSeconds(sim: Sim, w: WI, cr?: Crane): number {
  const std = (cr ? sim.planTimes.forCrane(w, cr.id) : sim.planTimes.of(w)) * (1 + ALLOWANCE);
  if (cr && cr.wi === w.id && cr.program && !cr.yielding) return Math.max(std * 0.15, std - (sim.t - cr.wiStart));
  return std;
}

/** Crane-centre x range a position needs. */
export function posRange(call: VesselCall, pos: number): { lo: number; hi: number } {
  const xs = baysAt(call, pos).map((b) => call.berthX + call.bays[b].dx);
  return { lo: Math.min(...xs), hi: Math.max(...xs) };
}

/** When the planner thinks a crane can start new work. */
export function availAt(sim: Sim, cr: Crane): number {
  if (cr.downUntil >= 0 && sim.t < cr.downUntil) return Math.max(sim.t + 60, cr.downGuess);
  if (!cr.active && cr.joinAt >= 0) return Math.max(sim.t, cr.joinAt);
  return sim.t;
}

/** One step of a crane's plan: a move, or the gantry to a position. */
interface Item { pos: number; work: number; floor: number; move: boolean }

/** Cranes taking tractors now: working, not broken down, with work left. */
function workingNow(sim: Sim): number {
  return sim.cranes.filter((c) => c.active && !(c.downUntil >= 0 && sim.t < c.downUntil) && remaining(sim, c).length > 0).length;
}

/**
 * Each crane's lane as it stands (the supervisor's or your split), position by position.
 * Tractor-aware (SIMPLIFIED, A-036): a crane's recent pace reflects today's share of the tractors; as other cranes
 * finish or break down, the pool spreads over fewer cranes and its waits for tractors shrink; its own cycle doesn't.
 * Fixed tractors with set numbers per crane don't move between cranes.
 */
export function cranePlans(sim: Sim, preview?: { pos: number; to: number; at?: number } | null, anticipate = false): CranePlan[] {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status !== 'working') return sim.cranes.map((cr) => ({ crane: cr.id, chips: [], end: -Infinity, avail: availAt(sim, cr), waits: [] }));
  const lists = sim.cranes.map((cr) => remaining(sim, cr));
  if (preview) movePreview(sim, lists, preview.pos, preview.to, preview.at);
  const plans = simulate(sim, lists);
  if (preview || !anticipate || !sim.supervisor || sim.splitOverride) return plans;
  // The supervisor's next move, as the planner expects it: a joining crane takes bays when it arrives; a broken
  // crane's bays are re-split when it is back (if that saves enough, as the supervisor would decide).
  const joining = sim.cranes.some((c) => !c.active && c.joinAt >= 0);
  const down = sim.cranes.some((c) => c.active && c.downUntil >= 0 && sim.t < c.downUntil);
  if (!joining && !down) return plans;
  // Sticky, as a planner's plan is: keep the split it last expected unless a fresh one is at least MIN_SAVING better.
  // (Read-only memory per sim, so the sim and its saves are untouched.)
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
  const use = joining || gain >= (memo?.used ? 0 : MIN_SAVING);
  antMemo.set(sim, { groups: pick.groups, used: use });
  return use ? altPlans : plans;
}

/** The split the forecast last expected the supervisor to make, per sim (view-side memory; see cranePlans). */
const antMemo = new WeakMap<Sim, { groups: Map<number, number[]>; used: boolean }>();

/** The forecast shown to the player: the current split, with the supervisor's expected next re-split. */
export function forecastPlans(sim: Sim): CranePlan[] {
  return cranePlans(sim, null, true);
}

/** Event simulation of each crane's lists of instructions (see cranePlans). */
function simulate(sim: Sim, lists: number[][]): CranePlan[] {
  const call = sim.calls[sim.activeCall];
  const plans: CranePlan[] = sim.cranes.map((cr) => ({ crane: cr.id, chips: [], end: -Infinity, avail: availAt(sim, cr), waits: [] }));
  // Items per crane, in order.
  const items: Item[][] = sim.cranes.map((cr, k) => {
    const out: Item[] = [];
    let x = cr.x, last = -1;
    for (const id of lists[k]) {
      const w = sim.wis[id], pos = call.bays[w.bay].pos;
      if (pos !== last) {
        const r = posRange(call, pos), px = (r.lo + r.hi) / 2;
        // A crane already at its position (mid-move) doesn't gantry again.
        if (cr.wi !== id) { const g = gantrySeconds(Math.abs(px - x)); if (g > 0) out.push({ pos, work: g, floor: g, move: false }); }
        x = px; last = pos;
      }
      const work = wiSeconds(sim, w, cr);
      const own = sim.planTimes.ownOf(w) * (1 + ALLOWANCE);
      out.push({ pos, work, floor: Math.min(work, cr.wi === id ? own * (work / Math.max(1, sim.planTimes.forCrane(w, cr.id) * (1 + ALLOWANCE))) : own), move: w.kind === 'DSCH' || w.kind === 'LOAD' });
    }
    return out;
  });
  // Pooled: a crane that is down or not here yet takes no tractors. Fixed: a crane keeps its tractors while it has work
  // (down included); they are shared again only as cranes finish. Fixed with set numbers: no sharing at all.
  const fixed = sim.tractorMode === 'fixed', fixedSizes = fixed && !!sim.fixedPlan;
  const nNow = Math.max(1, fixed ? sim.cranes.filter((c) => c.active && lists[c.id].length > 0).length : workingNow(sim));
  const idx = sim.cranes.map(() => 0), frac = sim.cranes.map(() => 0);
  // The rail (as the sim does it, REAL): a crane starting a new position needs its sweep and that position clear of
  // every neighbour's held stretch by CRANE_GAP; otherwise it waits. A crane with no work left moves aside.
  const posOf = (id: number) => call.bays[sim.wis[id].bay].pos;
  // A crane waiting on the rail for its next bay isn't there yet: it holds only where it stands.
  const atBay = (cr: Crane, k: number) => cr.wi >= 0 && !cr.railWait && lists[k].length > 0;
  const held = sim.cranes.map((cr, k) => (atBay(cr, k) ? posRange(call, posOf(lists[k][0])) : { lo: cr.x, hi: cr.x }));
  const xAt = sim.cranes.map((cr) => cr.x);
  const curPos = sim.cranes.map((cr, k) => (atBay(cr, k) ? posOf(lists[k][0]) : -1));
  const waitFrom = sim.cranes.map(() => -1), waitBy = sim.cranes.map(() => -1);
  const blocker = (k: number, at: number): number => {
    const it = items[k][idx[k]];
    if (!it || it.pos === curPos[k] || frac[k] > 0) return -1;
    const r = posRange(call, it.pos), lo = Math.min(xAt[k], r.lo), hi = Math.max(xAt[k], r.hi);
    // Turn-taking as the sim does it (Sim.railYields): a crane that has waited longer, on whose side this one is, gets
    // its stretch first; this one steps aside (to the edge of that stretch) and waits for it.
    const myAge = waitFrom[k] < 0 ? Infinity : waitFrom[k];
    for (let w = 0; w < sim.cranes.length; w++) {
      if (w === k || waitFrom[w] < 0 || waitBy[w] < 0 || waitFrom[w] > myAge || (waitFrom[w] === myAge && w > k)) continue;
      const dir = Math.sign(waitBy[w] - w);
      if (Math.sign(k - w) !== dir || idx[w] >= items[w].length) continue;
      const wr = posRange(call, items[w][idx[w]].pos), n = Math.abs(k - w);
      const need = dir > 0 ? Math.max(wr.hi, xAt[w]) + n * CRANE_GAP : Math.min(wr.lo, xAt[w]) - n * CRANE_GAP;
      if (dir > 0 ? lo < need : hi > need) {
        if (dir > 0 ? xAt[k] < need : xAt[k] > need) { held[k] = { lo: need, hi: need }; xAt[k] = need; curPos[k] = -1; }
        return w;
      }
    }
    for (let j = 0; j < sim.cranes.length; j++) {
      if (j === k) continue;
      const o = sim.cranes[j];
      const down = o.active && plans[j].avail > at + 1e-9 && o.downUntil >= 0;
      if (!down && (idx[j] >= items[j].length || !o.active && plans[j].avail > at + 1e-9)) continue; // done (moves aside) or not here yet
      // Only a neighbour on the side it travels towards can hold it up: moving away never waits.
      const east = (held[j].lo + held[j].hi) / 2 > xAt[k];
      if (east !== (r.lo + r.hi) / 2 > xAt[k]) continue;
      if (held[j].lo < hi + CRANE_GAP && held[j].hi > lo - CRANE_GAP) return j;
    }
    return -1;
  };
  let t = sim.t;
  const startOf = (k: number, it: Item, at: number) => {
    const p = plans[k];
    let chip = p.chips[p.chips.length - 1];
    if (!chip || chip.pos !== it.pos) { chip = { pos: it.pos, label: posLabel(call, it.pos), start: at, end: at, moves: 0 }; p.chips.push(chip); }
    return chip;
  };
  for (let guard = 0; guard < 20000; guard++) {
    const ready = sim.cranes.map((_, k) => idx[k] < items[k].length && plans[k].avail <= t + 1e-9);
    const by = sim.cranes.map((_, k) => (ready[k] ? blocker(k, t) : -1));
    // Everyone ready is waiting on someone: a jam the sim's own order of play would break; let the first go.
    if (ready.some(Boolean) && ready.every((r, k) => !r || by[k] >= 0) && sim.cranes.every((_, k) => ready[k] || idx[k] >= items[k].length || plans[k].avail === Infinity)) by[by.findIndex((b) => b >= 0)] = -1;
    const working = ready.map((r, k) => r && by[k] < 0);
    sim.cranes.forEach((_, k) => {
      if (by[k] >= 0 && waitFrom[k] < 0) { waitFrom[k] = t; waitBy[k] = by[k]; }
      if (by[k] < 0 && waitFrom[k] >= 0) { if (t > waitFrom[k] + 1) plans[k].waits.push({ start: waitFrom[k], end: t, by: waitBy[k] }); waitFrom[k] = -1; }
      if (working[k] && frac[k] === 0) { const it = items[k][idx[k]]; if (it.pos !== curPos[k]) { const r = posRange(call, it.pos); held[k] = r; xAt[k] = (r.lo + r.hi) / 2; curPos[k] = it.pos; } }
    });
    const nw = fixed ? sim.cranes.filter((c, k) => idx[k] < items[k].length && (c.active || plans[k].avail <= t + 1e-9)).length : working.filter(Boolean).length;
    const waiting = sim.cranes.map((_, k) => idx[k] < items[k].length && plans[k].avail > t + 1e-9 ? plans[k].avail : Infinity);
    if (!nw && waiting.every((x) => x === Infinity)) break;
    const speed = fixedSizes ? 1 : nNow / Math.max(1, nw);
    // Only the waiting part of a move scales with the tractors a crane gets; its own cycle doesn't.
    const dur = (it: Item) => it.floor + Math.max(0, it.work - it.floor) / speed;
    let dt = Math.min(...waiting) - t;
    sim.cranes.forEach((_, k) => { if (working[k]) dt = Math.min(dt, (1 - frac[k]) * dur(items[k][idx[k]])); });
    if (!Number.isFinite(dt)) break;
    sim.cranes.forEach((_, k) => {
      if (!working[k]) return;
      const it = items[k][idx[k]];
      const chip = startOf(k, it, t);
      frac[k] += dt / dur(it);
      if (frac[k] >= 1 - 1e-9) {
        chip.end = t + dt;
        if (it.move) chip.moves++;
        idx[k]++; frac[k] = 0;
        plans[k].end = t + dt;
      }
    });
    t += dt;
  }
  return plans;
}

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
  const posOf = (id: number) => call.bays[sim.wis[id].bay].pos;
  const byPos = new Map<number, number[]>();
  for (const l of lists) for (const id of l) { const p = posOf(id); if (!byPos.has(p)) byPos.set(p, []); byPos.get(p)!.push(id); }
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

/** The ship's last box as the planner sees it (-Infinity: nothing left; Infinity: work no crane can do). */
export function lastBox(plans: CranePlan[]): number {
  return Math.max(-Infinity, ...plans.map((p) => p.end));
}

/** The split problem as a planner sees it now: working cranes, positions with work left, what can't move. */
export function splitProblem(sim: Sim, withJoining = false, ignoreDown = false): { cranes: Crane[]; specs: SplitCrane[]; positions: SplitPos[] } {
  const call = sim.calls[sim.activeCall];
  const cranes = sim.cranes.filter((c) => c.active || (withJoining && c.joinAt >= 0));
  if (!call) return { cranes, specs: [], positions: [] };
  const n = sim.cranes.length;
  const specs: SplitCrane[] = cranes.map((cr) => {
    const k = cr.id;
    let reachLo = RAIL_MIN + k * CRANE_GAP, reachHi = RAIL_MAX - (n - 1 - k) * CRANE_GAP;
    // A broken crane can't move out of the way: its neighbours can only reach up to a gap from it.
    for (const o of sim.cranes) {
      if (ignoreDown || o === cr || !(o.downUntil >= 0 && sim.t < o.downUntil)) continue;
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
    return { pos, lo: r.lo, hi: r.hi, work: e.secs, lockedTo: sim.movable(owner, pos) ? -1 : e.owner };
  });
  return { cranes, specs, positions };
}

/** A fresh best split for the working cranes (rail waits counted). */
export function bestSplit(sim: Sim): { cranes: Crane[]; result: SplitResult } {
  const { cranes, specs, positions } = splitProblem(sim);
  return { cranes, result: waitAwareSplit(sim, sim.cranes.map((cr) => remaining(sim, cr)), cranes, specs, positions) };
}

/** Each crane's instructions if `groups` were given out now, ordered as Sim.applySplit orders them. */
function splitLists(sim: Sim, cur: number[][], cranes: Crane[], groups: number[][]): number[][] {
  const call = sim.calls[sim.activeCall];
  const posOf = (id: number) => call.bays[sim.wis[id].bay].pos;
  const byPos = new Map<number, number[]>();
  for (const l of cur) for (const id of l) { const p = posOf(id); if (!byPos.has(p)) byPos.set(p, []); byPos.get(p)!.push(id); }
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
function waitAwareSplit(sim: Sim, cur: number[][], cranes: Crane[], specs: SplitCrane[], positions: SplitPos[]): SplitResult {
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
