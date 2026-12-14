import { describe, expect, test } from 'vitest';
import { Demo, naiveDispatch, humanBot, runAuto, poseOf, bodiesOverlap } from '../demos/feed-the-crane/sim';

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
  test.each([1, 2, 3, 4, 5, 6])('attention matters: quick orders finish, slow ones run late (seed %i)', (seed) => {
    const quick = new Demo(seed), qb = humanBot(1.5, 1);
    let bad = 0;
    while (!quick.over) { qb(quick); quick.step(); bad += overlaps(quick); }
    expect(bad).toBe(0);
    expect(quick.movesDone()).toBe(quick.movesTotal());
    const slow = new Demo(seed), sb = humanBot(6, 3);
    while (!slow.over) { sb(slow); slow.step(); }
    const fin = (x: Demo) => (x.cranes.every((c) => c.phase === 'done') ? Math.max(...x.cranes.map((c) => c.doneAt)) : 999);
    expect(fin(slow)).toBeGreaterThan(fin(quick) + 20);
  });
  test.each([1, 2, 3, 4, 5, 6, 7, 8])('random player: no overlaps, no deadlock (seed %i)', (seed) => {
    const d = new Demo(seed), bot = randomBot(seed);
    let bad = 0;
    while (!d.over) { bot(d); naiveDispatch(d); d.step(); bad += overlaps(d); }
    expect(bad).toBe(0);
    expect(d.movesDone()).toBeGreaterThanOrEqual(10);
  });
});
