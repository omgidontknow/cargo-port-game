import { describe, expect, it } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { run, working } from './helpers/invariants';

/** Rail rework R5, split from invariants.test.ts so the slow runs go in parallel: real reasons to stand still pass. */
describe('invariants: real reasons to stand still pass', () => {
  it('every crane broken down for 2 h: no stall', () => {
    const sim = working();
    sim.cranes.forEach((c) => { if (c.active) sim.dispatch({ type: 'DEV_BREAK', crane: c.id, minutes: 120 }); });
    expect(run(sim, 3 * 3600)).toEqual([]);
    expect(sim.cranes.some((c) => c.downUntil >= 0)).toBe(false);
  }, 60_000);

  it('the working cranes broken down while the third is not on the quay yet: no stall', () => {
    const sim = working();
    const absent = sim.cranes.filter((c) => !c.active);
    expect(absent.length).toBeGreaterThan(0); // three-crane: STS3 joins two hours in
    sim.cranes.forEach((c) => { if (c.active) sim.dispatch({ type: 'DEV_BREAK', crane: c.id, minutes: 90 }); });
    expect(run(sim, 2 * 3600)).toEqual([]);
  }, 60_000);

  it('STS1 broken down for an hour: the others carry on, no violation', () => {
    const sim = working();
    sim.dispatch({ type: 'DEV_BREAK', crane: 0, minutes: 60 });
    expect(run(sim, 3600 + 1800)).toEqual([]);
  }, 60_000);

  it('the gap between ships is not a stall', () => {
    const sim = createSim(scenarioById('soak-cranes'), 3);
    expect(run(sim, 30 * 3600)).toEqual([]);
    expect(sim.kpi.callsCompleted).toBeGreaterThanOrEqual(3);
  }, 120_000);
});
