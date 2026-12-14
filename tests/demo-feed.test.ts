import { describe, expect, test } from 'vitest';
import { Demo, naiveDispatch, smartDispatch, runAuto, poseOf, bodiesOverlap } from '../demos/feed-the-crane/sim';

function overlaps(d: Demo): number {
  let n = 0;
  for (let i = 0; i < d.tractors.length; i++) for (let j = i + 1; j < d.tractors.length; j++)
    if (bodiesOverlap(poseOf(d, d.tractors[i]), poseOf(d, d.tractors[j]))) n++;
  return n;
}
// A sloppy player: random tractor to random crane every few seconds.
function randomBot(seed: number) {
  let s = seed * 9301 + 49297;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  return (d: Demo) => { if (Math.round(d.t * 20) % 40 === 0) d.assign(Math.floor(r() * d.tractors.length), Math.floor(r() * d.cranes.length)); };
}

describe('feed the crane demo', () => {
  test('deterministic from a seed', () => {
    const a = runAuto(3), b = runAuto(3);
    expect(a.t).toBe(b.t);
    expect(a.movesDone()).toBe(b.movesDone());
    expect(a.cranes.map((c) => c.waitTotal)).toEqual(b.cranes.map((c) => c.waitTotal));
  });
  test.each([1, 2, 3, 4, 5])('auto dispatcher: no overlaps, finishes most moves (seed %i)', (seed) => {
    const d = new Demo(seed);
    let bad = 0;
    while (!d.over) { naiveDispatch(d); d.step(); bad += overlaps(d); }
    expect(bad).toBe(0);
    expect(d.movesDone()).toBeGreaterThanOrEqual(12);
  });
  test.each([1, 2, 3, 4, 5, 6])('planning beats reacting: a planner makes the deadline, the auto dispatcher does not (seed %i)', (seed) => {
    const p = new Demo(seed);
    let bad = 0;
    while (!p.over) { smartDispatch(p); p.step(); bad += overlaps(p); }
    expect(bad).toBe(0);
    expect(p.movesDone()).toBe(p.movesTotal());
    const a = runAuto(seed);
    expect(a.movesDone()).toBeLessThan(a.movesTotal());
  });
  test.each([1, 2, 3, 4, 5, 6, 7, 8])('random player: no overlaps, no deadlock (seed %i)', (seed) => {
    const d = new Demo(seed), bot = randomBot(seed);
    let bad = 0;
    while (!d.over) { bot(d); naiveDispatch(d); d.step(); bad += overlaps(d); }
    expect(bad).toBe(0);
    expect(d.movesDone()).toBeGreaterThanOrEqual(10);
  });
});
