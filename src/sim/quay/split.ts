/**
 * The crane split (step B, ported from the shift-manager demo): give each working crane one contiguous run of bay
 * positions, in rail order, so the last crane finishes as early as possible (REAL: cranes can't pass, so each works
 * a block of bays; splits are planned to finish together, not to share bays evenly).
 * Pure: no sim access. Inputs are what the planner knows; times are the planner's estimates.
 */

/** A bay position with work left. */
export interface SplitPos {
  pos: number;
  /** Crane-centre x the position needs (one bay, or both 20' bays of a pair). */
  lo: number; hi: number;
  /** Estimated seconds of work left in it. */
  work: number;
  /** Index (into the cranes list) of the crane it must stay with (started, or too close to move), or -1. */
  lockedTo: number;
  /**
   * No crane can reach it while a broken crane blocks the rail (BACKLOG #41): it stays with its crane (lockedTo),
   * which works it once the broken crane is repaired and moves. Its run isn't held to that crane's reach now.
   */
  afterRepair?: boolean;
}

/** A crane that can take work, in rail order (west to east). */
export interface SplitCrane {
  id: number;
  /** Where it is now, and when it is free to start new work (now; after its move in hand; the engineer's guess). */
  x: number; avail: number;
  /** Crane-centre limits it can reach (rail ends, neighbours that can't move out of the way). */
  reachLo: number; reachHi: number;
  /** A crane that has started works west to east: no positions west of this one (-Infinity: not started). */
  minPos: number;
}

export interface SplitResult {
  /** Positions per crane (same order as the cranes given), west to east. */
  groups: number[][];
  /** Estimated finish per crane (-Infinity: nothing to do). */
  ends: number[];
  /** Estimated time the last position is done (the long crane's finish). */
  finish: number;
}

/** Gantry seconds for a move of d metres (SIMPLIFIED: 0.75 m/s with a short settle, as the sim's gantry). */
export function gantrySeconds(d: number): number { return d < 0.01 ? 0 : d / 0.75 + 8; }

/** Finish time of one crane working `ps` in order, or Infinity if it may not or cannot. Empty: -Infinity. */
export function runCost(c: SplitCrane, ci: number, ps: SplitPos[]): number {
  if (!ps.length) return -Infinity;
  let t = c.avail, x = c.x;
  for (const p of ps) {
    if (p.lockedTo >= 0 && p.lockedTo !== ci) return Infinity;
    if (p.pos < c.minPos) return Infinity;
    if (!p.afterRepair && (p.lo < c.reachLo - 1e-6 || p.hi > c.reachHi + 1e-6)) return Infinity;
    const px = (p.lo + p.hi) / 2;
    t += gantrySeconds(Math.abs(px - x)) + p.work;
    x = px;
  }
  return t;
}

/**
 * Best split by dynamic programming over the cut points (at most a dozen positions and a few cranes).
 * Ties go to the earlier cut, so the result is deterministic. Infinite finish: no valid split exists.
 */
export function splitPositions(cranes: SplitCrane[], positions: SplitPos[]): SplitResult {
  const ps = [...positions].sort((a, b) => a.pos - b.pos);
  const k = cranes.length, n = ps.length;
  if (!k) return { groups: [], ends: [], finish: n ? Infinity : -Infinity };
  // best[i][j]: the best latest finish giving positions j.. to cranes i..
  const best: number[][] = [], cut: number[][] = [];
  for (let i = 0; i <= k; i++) { best.push(new Array(n + 1).fill(Infinity)); cut.push(new Array(n + 1).fill(n)); }
  for (let j = 0; j <= n; j++) best[k][j] = j === n ? -Infinity : Infinity;
  for (let i = k - 1; i >= 0; i--) for (let j = 0; j <= n; j++) {
    let b = Infinity, bc = n;
    for (let e = j; e <= n; e++) {
      const v = Math.max(runCost(cranes[i], i, ps.slice(j, e)), best[i + 1][e]);
      if (v < b - 1e-6) { b = v; bc = e; }
    }
    best[i][j] = b; cut[i][j] = bc;
  }
  const groups: number[][] = [], ends: number[] = [];
  let j = 0;
  for (let i = 0; i < k; i++) {
    const e = cut[i][j];
    const run = ps.slice(j, e);
    groups.push(run.map((p) => p.pos));
    ends.push(runCost(cranes[i], i, run));
    j = e;
  }
  return { groups, ends, finish: best[0][0] };
}
