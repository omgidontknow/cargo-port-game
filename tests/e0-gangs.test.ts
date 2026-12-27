import { expect, test } from 'vitest';
import { Sim } from '../src/sim/sim';
import { scenarioById, Scenario } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';
import { CALLOUT_MIN, CALLOUT_TRAVEL, freeGangs, GANG_WALK, holds } from '../src/sim/quay/gangs';
import { labourPaid } from '../src/sim/quay/labour';

// E0: gangs as a quay-wide pool. Two ships, six cranes, five gangs: STS6 starts parked.
const pooled = (over: Partial<Scenario> = {}): Scenario => ({ ...scenarioById('two-ships'), gangs: [5], parked: [2], npcManager: false, ...over });
const runTo = (sim: Sim, t: number, ok = true) => { while (sim.t < t) { sim.step(); if (ok && sim.tick % 600 === 0) expect(checkInvariants(sim)).toEqual([]); } };
const send = (sim: Sim, cmd: Parameters<Sim['dispatch']>[0]): string => {
  const n = sim.events.length; sim.dispatch(cmd); sim.step();
  return sim.events.slice(n).map((e) => e.msg).join(' | ');
};
const working = (sim: Sim) => { while (!sim.calls.filter((c) => c.status === 'working').length || sim.calls.filter((c) => c.status === 'working').length < 2) sim.step(); };

test('the shift\'s gangs are paid as a whole, used or not', () => {
  const sim = new Sim(pooled(), 1);
  sim.step();
  expect(sim.kpi.gangShifts).toBe(5);
  expect(sim.cranes.filter(holds).length).toBe(5);
  expect(sim.cranes[2].active).toBe(false);
  expect(freeGangs(sim)).toBe(0);
  // Through 04:00 the next shift's five are paid; nobody books a gang per crane.
  runTo(sim, 4 * 3600 + 60);
  expect(sim.kpi.gangShifts).toBe(10);
});

test('a parked crane can\'t be called with no gang free', () => {
  const sim = new Sim(pooled(), 1);
  working(sim);
  send(sim, { type: 'CALL_CRANE', crane: 2 });
  expect(sim.lastReject?.msg).toMatch(/no gang free/);
  expect(sim.cranes[2].joinAt).toBe(-1);
});

test('a gang moved between cranes: its crane finishes the bay in hand, the gang walks, the other crane joins', () => {
  const sim = new Sim(pooled(), 1);
  working(sim);
  runTo(sim, sim.t + 20 * 60);
  // STS5 (berth 2) gives its gang to STS3 (berth 1, parked).
  const log = send(sim, { type: 'GANG_MOVE', from: 4, to: 2 });
  expect(log).toMatch(/STS5's gang to STS3 after its bay in hand/);
  expect(sim.cranes[4].gangTo).toBe(2);
  let left = -1;
  while (sim.t < 4 * 3600 && !sim.cranes[2].active) {
    sim.step();
    if (left < 0 && !sim.cranes[4].active) { left = sim.t; expect(Math.abs(sim.cranes[2].joinAt - (sim.t + GANG_WALK))).toBeLessThanOrEqual(1); }
  }
  expect(left).toBeGreaterThan(0);
  expect(sim.cranes[2].active).toBe(true);
  expect(sim.t - left).toBeGreaterThanOrEqual(GANG_WALK - 1);
  expect(sim.cranes.filter(holds).length).toBe(5);
  expect(checkInvariants(sim)).toEqual([]);
});

test('a call-out gang gets in after its travel time and is paid at least its minimum', () => {
  const sim = new Sim(pooled(), 1);
  working(sim);
  const before = labourPaid(sim.kpi), t0 = sim.t;
  expect(send(sim, { type: 'GANG_CALLOUT', target: 2 })).toMatch(/overtime gang called out for STS3/);
  expect(Math.abs(sim.cranes[2].joinAt - (t0 + CALLOUT_TRAVEL))).toBeLessThanOrEqual(2);
  expect(freeGangs(sim)).toBe(0);
  runTo(sim, t0 + CALLOUT_TRAVEL + 60);
  expect(sim.cranes[2].active || sim.calls[sim.berths[0].call].status !== 'working').toBe(true);
  // Home at 04:00; paid four hours from 00:45-ish at ×1.5 however little it works.
  runTo(sim, 8 * 3600);
  expect(labourPaid(sim.kpi) - before).toBeGreaterThanOrEqual(5 * 8 + (CALLOUT_MIN / 3600) * 1.5 - 0.01);
});

test('a smaller next shift: the cranes with least left stop after their bay in hand', () => {
  const sim = new Sim(pooled({ gangs: [5, 3] }), 1);
  runTo(sim, 4 * 3600 - 60);
  runTo(sim, 4 * 3600 + 30 * 60);
  const held = sim.cranes.filter(holds).length, leaving = sim.cranes.filter((c) => c.gangTo !== undefined && c.gangTo !== -1).length;
  expect(held - leaving).toBeLessThanOrEqual(3);
  runTo(sim, 6 * 3600);
  expect(sim.cranes.filter(holds).length).toBeLessThanOrEqual(3);
});

test('gang moves and call-outs at random keep every invariant (fuzz)', { timeout: 120_000 }, () => {
  for (const seed of [1, 2, 3]) {
    const sim = new Sim(pooled({ gangs: [5, 4, 5] }), seed);
    let k = seed * 7;
    while (sim.t < 10 * 3600) {
      sim.step();
      if (sim.tick % 1200 === 0) {
        k = (k * 1103515245 + 12345) % 2147483648;
        const a = k % 6, b = (k >> 8) % 6;
        sim.dispatch(k % 3 === 0 ? { type: 'GANG_CALLOUT', target: b } : { type: 'GANG_MOVE', from: a, to: b });
        expect(checkInvariants(sim), `seed ${seed} t ${sim.t}`).toEqual([]);
      }
    }
  }
});

test('the must-fail check: more gangs held than on the quay', () => {
  const sim = new Sim(pooled(), 1);
  working(sim);
  sim.cranes[2].joinAt = sim.t + 600;
  expect(checkInvariants(sim).join(' ')).toMatch(/gangs: 6 held, only 5 on the quay/);
});
