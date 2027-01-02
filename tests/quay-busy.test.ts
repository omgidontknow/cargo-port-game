import { expect, test } from 'vitest';
import { Sim } from '../src/sim/sim';
import { SCENARIOS, scenarioById, Scenario } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';
import { stintReport } from '../src/sim/stint';

// Owner (2027-01-02): new quay Acts with several cranes and ships overlapping in time at neighbouring berths.
const run = (sim: Sim, cap = 12 * 3600) => {
  while (!sim.stintEnded && sim.t < cap) { sim.step(); if (sim.tick % 1200 === 0) expect(checkInvariants(sim)).toEqual([]); }
  return sim;
};
const late = (sim: Sim, name: string) => { const c = sim.calls.find((x) => x.name === name)!; return c.tLastMove - c.deadline; };

test('the two new Acts follow Act I · 8', () => {
  const acts = SCENARIOS.filter((s) => s.group === 'act').map((s) => s.id);
  expect(acts.slice(-2)).toEqual(['quay-busy', 'mgr-busy']);
  expect(scenarioById('quay-busy').seat).toBeUndefined();
  expect(scenarioById('mgr-busy').seat).toBe('manager');
});

test('Act I · 9: two cranes miss her window; STS3 borrowed gets her out, and costs berth 2 time', () => {
  const sc: Scenario = { ...scenarioById('quay-busy'), playerSplit: false };
  const alone = run(new Sim(sc, 1));
  expect(alone.stintEnded).toBe(true);
  expect(late(alone, 'MV Saltholm Trader')).toBeGreaterThan(5 * 60);
  const borrow = new Sim(sc, 1);
  while (borrow.t < 30 * 60) borrow.step();
  borrow.dispatch({ type: 'CALL_CRANE', crane: 2 });
  run(borrow);
  expect(late(borrow, 'MV Saltholm Trader')).toBeLessThanOrEqual(0);
  expect(late(borrow, 'MV Halsey Point')).toBeGreaterThan(late(alone, 'MV Halsey Point'));
  expect(borrow.quayCranes[2].stats.moves).toBeGreaterThan(0);
  // Ships overlap: the Grey Plover is in at berth 2 while the Saltholm Trader is still working.
  const grey = borrow.calls.find((c) => c.name === 'MV Grey Plover')!;
  expect(grey.tFirstMove).toBeGreaterThan(0);
  expect(grey.tFirstMove).toBeLessThan(borrow.calls[0].tLastMove);
  expect(stintReport(borrow)!.score).toBeGreaterThan(stintReport(alone)!.score);
}, 240000);

test('Act I · 10: five ships back to back; left alone they run late, the usual calls get them out', () => {
  const alone = run(new Sim(scenarioById('mgr-busy'), 1));
  expect(alone.stintEnded).toBe(true);
  expect(alone.calls.length).toBe(5);
  expect(alone.calls.every((c) => c.tLastMove > 0)).toBe(true);
  const r = stintReport(alone)!;
  expect(r.lines.filter((l) => /^Berth \d: MV/.test(l.label)).length).toBe(5);
  // The NPC shift manager (seat off) makes the usual gang moves; the stint runs the whole night to compare.
  const base = scenarioById('mgr-busy');
  const managed = run(new Sim({ ...base, seat: undefined, cards: false, stint: { ...base.stint!, endsWithShip: false } }, 1));
  const total = (s: Sim) => s.calls.reduce((a, c) => a + Math.max(0, c.tLastMove - c.deadline), 0);
  expect(total(alone)).toBeGreaterThan(20 * 60);
  expect(total(managed)).toBeLessThan(total(alone) / 2);
}, 300000);
