import { describe, expect, test } from 'vitest';
import { runChecked } from './helpers/run';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { isValidContainerNumber } from '../src/sim/iso6346';

describe('Phase 0 acceptance', () => {
  test('STS own cycle gives 25-35 moves/h when boxes are supplied instantly', () => {
    for (const seed of [1, 2, 3]) {
      const { sim, violations } = runChecked('crane-only', seed, { untilGone: true });
      expect(violations).toEqual([]);
      expect(sim.calls[0].status).toBe('gone');
      const g = sim.kpi.lastCallGcr;
      expect(g).toBeGreaterThanOrEqual(25);
      expect(g).toBeLessThanOrEqual(35);
    }
  });

  test('default scenario: whole call worked, invariants every tick, boxes conserved', () => {
    const { sim, violations } = runChecked('default', 7, { untilGone: true });
    expect(violations).toEqual([]);
    const call = sim.calls[0];
    expect(call.status).toBe('gone');
    expect(call.moves).toBe(96);
    expect(sim.kpi.hatchMoves).toBe(8);
    expect(sim.kpi.createdBoxes - sim.kpi.departedBoxes).toBe(sim.containers.size);
    for (const id of sim.containers.keys()) expect(isValidContainerNumber(id)).toBe(true);
    // every discharged box is in the yard, nothing left on vehicles
    expect(sim.tractors.every((t) => t.load === null)).toBe(true);
  });

  test('one reach stacker starves the crane (misconception 5)', () => {
    const two = runChecked('default', 3, { untilGone: true });
    const one = runChecked('starved', 3, { untilGone: true });
    expect(two.violations).toEqual([]);
    expect(one.violations).toEqual([]);
    expect(one.sim.kpi.lastCallGcr).toBeLessThan(two.sim.kpi.lastCallGcr - 3);
    expect(one.sim.kpi.craneWaitTractor).toBeGreaterThan(two.sim.kpi.craneWaitTractor * 2);
  });

  test('deterministic replay from seed', () => {
    const a = createSim(scenarioById('default'), 11);
    const b = createSim(scenarioById('default'), 11);
    const c = createSim(scenarioById('default'), 12);
    for (let i = 0; i < 4 * 3600 * 2; i++) {
      if (i === 9000) { a.dispatch({ type: 'HOLD_CRANE' }); b.dispatch({ type: 'HOLD_CRANE' }); c.dispatch({ type: 'HOLD_CRANE' }); }
      if (i === 9600) { a.dispatch({ type: 'RELEASE_CRANE' }); b.dispatch({ type: 'RELEASE_CRANE' }); c.dispatch({ type: 'RELEASE_CRANE' }); }
      a.step(); b.step(); c.step();
    }
    expect(a.fingerprint()).toBe(b.fingerprint());
    expect(a.eventsHash).toBe(b.eventsHash);
    expect(c.fingerprint()).not.toBe(a.fingerprint());
  });

  test('holding the crane stops crane moves and is logged', () => {
    const sim = createSim(scenarioById('default'), 5);
    sim.run(40 * 60);
    sim.dispatch({ type: 'HOLD_CRANE' });
    sim.run(5 * 60); // let the current move finish
    const m = sim.kpi.craneMovesTotal;
    sim.run(20 * 60);
    expect(sim.kpi.craneMovesTotal).toBe(m);
    expect(sim.events.some((e) => e.msg.includes('on hold'))).toBe(true);
    sim.dispatch({ type: 'RELEASE_CRANE' });
    sim.run(20 * 60);
    expect(sim.kpi.craneMovesTotal).toBeGreaterThan(m);
  });

  test('fuzz: random hold/release commands never break invariants', () => {
    const { violations } = runChecked('default', 21, { hours: 8, fuzz: true });
    expect(violations).toEqual([]);
  });
});
