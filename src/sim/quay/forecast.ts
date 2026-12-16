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
import { gantrySeconds, splitPositions, SplitCrane, SplitPos, SplitResult } from './split';

/** Allowance on every estimate for tractors bunching and small delays (INVENTED, A-036: 7% from the demo; tuned by the harness band). */
export const ALLOWANCE = 0.07;

/** One bay position on a crane's lane: when the planner expects it to start (gantry included) and finish. */
export interface Chip { pos: number; label: string; start: number; end: number; moves: number }
export interface CranePlan {
  crane: number;
  chips: Chip[];
  /** Expected finish of its last position (its own "done by"); -Infinity when it has nothing left. */
  end: number;
  /** When it can start new work: now, after the engineer's guess, or when it joins. */
  avail: number;
}

/** Remaining work instructions of a crane, in its order. */
export function remaining(sim: Sim, cr: Crane): number[] {
  return cr.seq.slice(cr.seqIdx).filter((id) => sim.wis[id].status !== 'DONE');
}

/** Planner's seconds for one instruction (the one in hand counts only what's left of its standard time). */
export function wiSeconds(sim: Sim, w: WI, cr?: Crane): number {
  const std = sim.stdTimes.of(w) * (1 + ALLOWANCE);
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

/** Each crane's lane as it stands (the supervisor's or your split), position by position. */
export function cranePlans(sim: Sim): CranePlan[] {
  const call = sim.calls[sim.activeCall];
  return sim.cranes.map((cr) => {
    const avail = availAt(sim, cr);
    const chips: Chip[] = [];
    if (!call || call.status !== 'working') return { crane: cr.id, chips, end: -Infinity, avail };
    let t = avail, x = cr.x;
    for (const id of remaining(sim, cr)) {
      const w = sim.wis[id];
      const pos = call.bays[w.bay].pos;
      let chip = chips[chips.length - 1];
      if (!chip || chip.pos !== pos) {
        const r = posRange(call, pos), px = (r.lo + r.hi) / 2;
        chip = { pos, label: posLabel(call, pos), start: t, end: t, moves: 0 };
        chips.push(chip);
        // A crane already at its position (or mid-move) doesn't gantry again.
        if (!(cr.wi === id)) t += gantrySeconds(Math.abs(px - x));
        x = px;
      }
      t += wiSeconds(sim, w, cr);
      chip.end = t;
      if (w.kind === 'DSCH' || w.kind === 'LOAD') chip.moves++;
    }
    return { crane: cr.id, chips, end: chips.length ? t : -Infinity, avail };
  });
}

/** The ship's last box as the planner sees it (-Infinity: nothing left; Infinity: work no crane can do). */
export function lastBox(plans: CranePlan[]): number {
  return Math.max(-Infinity, ...plans.map((p) => p.end));
}

/** The split problem as a planner sees it now: working cranes, positions with work left, what can't move. */
export function splitProblem(sim: Sim): { cranes: Crane[]; specs: SplitCrane[]; positions: SplitPos[] } {
  const call = sim.calls[sim.activeCall];
  const cranes = sim.cranes.filter((c) => c.active);
  if (!call) return { cranes, specs: [], positions: [] };
  const n = sim.cranes.length;
  const specs: SplitCrane[] = cranes.map((cr) => {
    const k = cr.id;
    let reachLo = RAIL_MIN + k * CRANE_GAP, reachHi = RAIL_MAX - (n - 1 - k) * CRANE_GAP;
    // A broken crane can't move out of the way: its neighbours can only reach up to a gap from it.
    for (const o of sim.cranes) {
      if (o === cr || !(o.downUntil >= 0 && sim.t < o.downUntil)) continue;
      if (o.id < k) reachLo = Math.max(reachLo, o.x + CRANE_GAP * (k - o.id));
      else reachHi = Math.min(reachHi, o.x - CRANE_GAP * (o.id - k));
    }
    // A crane with work in hand works west to east: nothing behind it.
    // (A crane that has finished its run may go back west to help: nobody is working towards it.)
    const rest = remaining(sim, cr);
    const started = cr.seqIdx > 0 || cr.wi >= 0;
    const minPos = started && rest.length ? call.bays[sim.wis[rest[0]].bay].pos : -Infinity;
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

/** A fresh best split for the working cranes. */
export function bestSplit(sim: Sim): { cranes: Crane[]; result: SplitResult } {
  const { cranes, specs, positions } = splitProblem(sim);
  return { cranes, result: splitPositions(specs, positions) };
}
