/**
 * Can the cranes work their bays in these orders without getting stuck? (Pure; used by bay moves and the tests.)
 *
 * Cranes share one rail and can't pass; they keep `gap` metres apart (REAL). Any order is allowed (owner, 2026-12-16:
 * "move wherever, with impact visible"): a crane whose next bay is too close to its neighbour waits, and the forecast
 * counts the wait. The one thing that can't work is two neighbours each waiting for the other: one wants to go
 * where the other is still standing and vice versa. Whatever the timing, that must never be reachable.
 *
 * `cranes[k]` is crane k's rail ranges, west to east crane order: where it is now, then each bay position it still
 * has to work, in order ({lo, hi} = crane-centre x needed). A crane with nothing left moves out of the way.
 * Returns the pair (west crane index) that could get stuck, or -1.
 *
 * Pairs are enough: a stuck state of three cranes always has two neighbours waiting for each other.
 */
export function stuckPair(cranes: { lo: number; hi: number }[][], gap: number): number {
  for (let k = 0; k + 1 < cranes.length; k++) if (canStick(cranes[k], cranes[k + 1], gap)) return k;
  return -1;
}

function canStick(w: { lo: number; hi: number }[], e: { lo: number; hi: number }[], gap: number): boolean {
  if (w.length <= 1 || e.length <= 1) return false; // one of them has nothing left: it moves aside
  const n = w.length, m = e.length;
  // State (i, j): west crane at its i-th place, east at its j-th; i = n or j = m: finished (out of the way).
  const ok = (i: number, j: number) => i >= n || j >= m || e[j].lo - w[i].hi >= gap - 1e-6;
  const seen = new Set<number>();
  const todo: [number, number][] = [[0, 0]];
  seen.add(0);
  while (todo.length) {
    const [i, j] = todo.pop()!;
    if (i >= n || j >= m) continue;
    const a = ok(i + 1, j), b = ok(i, j + 1);
    if (!a && !b) return true;
    if (a && !seen.has((i + 1) * (m + 1) + j)) { seen.add((i + 1) * (m + 1) + j); todo.push([i + 1, j]); }
    if (b && !seen.has(i * (m + 1) + j + 1)) { seen.add(i * (m + 1) + j + 1); todo.push([i, j + 1]); }
  }
  return false;
}
