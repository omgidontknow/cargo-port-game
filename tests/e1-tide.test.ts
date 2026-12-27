import { expect, test } from 'vitest';
import { Sim } from '../src/sim/sim';
import { scenarioById, Scenario } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';
import { forecastPlans } from '../src/sim/quay/forecast';
import { TIDE_GAP, TIDE_OPEN, tideOutcome } from '../src/sim/quay/tide';

// E1: the MV Halsey Point (berth 2, 80 moves) tide-bound, her line sailing short with every import off and ≤ 20 exports left.
const tidal = (sailBy: number): Scenario => {
  const b = scenarioById('two-ships');
  return { ...b, schedule: b.schedule!.map((v, i) => (i === 1 ? { ...v, sailBy, tide: { sailShort: 20 } } : v)) };
};
function run(sailBy: number) {
  const sim = new Sim(tidal(sailBy), 1);
  let pre = '';
  while (sim.t < 16 * 3600) {
    sim.step();
    const c = sim.calls.find((x) => x.name === 'MV Halsey Point');
    if (c?.status === 'working' && !pre && sim.t >= c.deadline - 3600) pre = sim.inBerth(1, () => tideOutcome(sim, c, forecastPlans(sim))!.kind);
    if (sim.tick % 1200 === 0) expect(checkInvariants(sim)).toEqual([]);
  }
  return { sim, c: sim.calls.find((x) => x.name === 'MV Halsey Point')!, pre };
}

test('a tide she can make: she sails on it, nothing left behind', { timeout: 60_000 }, () => {
  const { c, pre } = run(200);
  expect(pre).toBe('makes');
  expect(c.tide).toMatchObject({ misses: 0, short: 0 });
  expect(c.tLetGo).toBeLessThanOrEqual(c.sailBy);
});

test('every import off and a few exports to go: her line sails short, and she lets go before the tide closes', { timeout: 60_000 }, () => {
  const { sim, c, pre } = run(160);
  expect(pre).toBe('short');
  expect(c.tide!.misses).toBe(0);
  expect(c.tide!.short).toBeGreaterThan(0);
  expect(c.tide!.short).toBeLessThanOrEqual(20);
  expect(c.tLetGo).toBeLessThanOrEqual(c.sailBy);
  expect(sim.wis.filter((w) => w.call === c.id && w.shortShipped).length).toBe(c.tide!.short);
});

test('too much left: she misses the tide, finishes, and waits alongside for the next one', { timeout: 60_000 }, () => {
  const { c, pre } = run(145);
  expect(pre).toBe('misses');
  expect(c.tide!.misses).toBe(1);
  expect(c.sailBy).toBe(145 * 60 + TIDE_GAP);
  expect(c.tLetGo).toBeGreaterThanOrEqual(c.sailBy - TIDE_OPEN - 60);
  expect(c.tLastMove).toBeLessThan(c.sailBy - TIDE_OPEN);
});

test('the must-fail check: letting go outside her tide', () => {
  const sim = new Sim(tidal(200), 1);
  while (!sim.calls[1]) sim.step();
  const c = sim.calls.find((x) => x.name === 'MV Halsey Point')!;
  c.tLetGo = c.sailBy + 3600;
  expect(checkInvariants(sim).join(' ')).toMatch(/outside her tide/);
});
