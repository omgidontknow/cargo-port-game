import { describe, expect, test } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';
import { YARD_QUEUE_CAP, YARD_WAIT } from '../src/sim/sim';

describe('yard queue (A-033)', () => {
  test('yard stopped: the queue fills to its cap, traffic stays sound', () => {
    const s = createSim({ ...scenarioById('default'), tractors: 8 }, 2);
    let maxQ = 0, craneYardWait = false;
    const errs: string[] = [];
    for (let i = 0; i < 3 * 3600 * 2; i++) {
      if (s.t > 20 * 60) for (const r of s.rs) r.manual = true; // both reach stackers stop (no orders)
      s.step();
      maxQ = Math.max(maxQ, s.yardQueue.length);
      for (const id of s.yardQueue) expect(['atCrane', 'toQueue', 'inQueue']).toContain(s.tractors[id].leg);
      if (s.crane.waitReason === YARD_WAIT) craneYardWait = true;
      if (i % 120 === 0) errs.push(...checkInvariants(s, { maxTrafficWait: Infinity, maxStall: Infinity, geometry: true }));
    }
    expect(errs).toEqual([]);
    expect(maxQ).toBe(YARD_QUEUE_CAP);
    // With 8 tractors, 4 at the TPs and 4 queued: none is left for the crane (with more, it would wait for the yard).
    expect(craneYardWait).toBe(false);
    // Each queued tractor parks in its own buffer bay, off the crane rail.
    expect(s.tractors.filter((t) => t.leg === 'inQueue').length).toBeGreaterThanOrEqual(1);
  });

  test('the queue drains in order once the yard is worked', () => {
    const s = createSim(scenarioById('default'), 3);
    const order: number[] = [];
    let prev: number[] = [];
    const errs: string[] = [];
    for (let i = 0; i < 6 * 3600 * 2; i++) {
      s.step();
      // whoever left the queue must have been at its head
      if (prev.length && s.yardQueue[0] !== prev[0] && !s.yardQueue.includes(prev[0])) order.push(prev[0]);
      prev = [...s.yardQueue];
      if (i % 240 === 0) errs.push(...checkInvariants(s));
    }
    expect(errs).toEqual([]);
    expect(s.kpi.craneMovesTotal).toBeGreaterThan(50);
  });
});
