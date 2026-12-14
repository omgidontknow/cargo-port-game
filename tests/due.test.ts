import { describe, expect, test } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { makeBot } from '../src/game/bots';
import { blocks } from '../src/sim/stint';
import { buriedDue, dueOut, nextLoads } from '../src/sim/due';
import type { Container } from '../src/sim/types';

/** Due-out cues and VBS pre-booking (A-032). */
describe('due out', () => {
  test('yard stint: collections are booked 20-90 min ahead and keep their box', () => {
    const s = createSim(scenarioById('yard-stint'), 1);
    const bot = makeBot('good', 1);
    const firstSeen = new Map<string, number>();
    const leads: number[] = [];
    const seenTrucks = new Set<number>();
    while (s.t < 3 * 3600) {
      bot.step(s, (c) => s.dispatch(c)); s.step();
      for (const c of s.containers.values()) if (c.pickupSlot !== undefined && !firstSeen.has(c.id)) firstSeen.set(c.id, s.t);
      for (const k of s.landside!.trucks) {
        if (seenTrucks.has(k.id) || k.kind !== 'PICK' || k.gcase === 'NOT_AVAILABLE') continue;
        seenTrucks.add(k.id);
        const t0 = firstSeen.get(k.box);
        if (t0 !== undefined && t0 > 60) leads.push(k.tArrive - t0);
      }
    }
    expect(leads.length).toBeGreaterThan(5);
    for (const l of leads) { expect(l).toBeGreaterThanOrEqual(20 * 60 - 1); expect(l).toBeLessThanOrEqual(90 * 60 + 1); }
  });

  test('a booked import under one collected later (or not booked) is blocked', () => {
    const imp = (slot?: number) => ({ flow: 'IMP', outCall: -1, wclass: 'M', pickupSlot: slot }) as Container;
    expect(blocks(imp(3600), imp())).toBe(true);
    expect(blocks(imp(3600), imp(7200))).toBe(true);
    expect(blocks(imp(7200), imp(3600))).toBe(false);
    expect(blocks(imp(), imp())).toBe(false);
  });

  test('next loads, due labels and the buried list are consistent', () => {
    const s = createSim(scenarioById('yard-stint'), 2);
    s.run(40 * 60);
    const loads = nextLoads(s);
    expect(loads.length).toBeGreaterThan(0);
    for (const b of buriedDue(s, 0)) {
      expect(['now', 'soon']).toContain(b.due.k);
      expect(b.above).toBeGreaterThan(0);
      expect(s.yard.stacks[b.bay][b.row][b.tier]).toBe(b.c.id);
    }
    for (const c of s.containers.values()) {
      const d = dueOut(s, c, loads);
      if (c.flow === 'IMP' && c.pickupSlot === undefined && (c.truckRef ?? -1) < 0) expect(d.k).toBe('unknown');
    }
  });
});

describe('reach stacker orders', () => {
  test('RS_CANCEL with an index drops that queued order; without, the last one', () => {
    const s = createSim(scenarioById('yard-stint'), 1);
    s.run(s.scenario.stint!.start + 1);
    const r = s.rs[0];
    const o = (b: number) => ({ k: 'shift' as const, from: { bay: b, row: 0 }, to: { bay: b, row: 1 } });
    r.orders = [o(1), o(2), o(3), o(4)];
    s.dispatch({ type: 'RS_CANCEL', rs: 0, index: 1 }); s.step();
    expect(r.orders.some((x) => (x as { from: { bay: number } }).from.bay === 2)).toBe(false);
    const n = r.orders.length;
    s.dispatch({ type: 'RS_CANCEL', rs: 0, index: 99 }); s.step();
    expect(r.orders.length).toBeLessThanOrEqual(n);
    s.dispatch({ type: 'RS_CANCEL', rs: 0 }); s.step();
    expect(r.orders.some((x) => (x as { from: { bay: number } }).from.bay === 4)).toBe(false);
  });
  test('RS_MOVE swaps a queued order with its neighbour; ends of the queue stay put', () => {
    const s = createSim(scenarioById('yard-stint'), 1);
    s.run(s.scenario.stint!.start + 1);
    const r = s.rs[0];
    const o = (b: number) => ({ k: 'shift' as const, from: { bay: b, row: 0 }, to: { bay: b, row: 1 } });
    const bays = () => r.orders.map((x) => (x as { from: { bay: number } }).from.bay);
    r.orders = [o(1), o(2), o(3)];
    s.dispatch({ type: 'RS_MOVE', rs: 0, index: 2, by: -1 }); s.dispatch({ type: 'RS_MOVE', rs: 0, index: 0, by: -1 }); s.step();
    const b = bays();
    expect(b.slice(-2)).toEqual([3, 2]);
    s.dispatch({ type: 'RS_MOVE', rs: 0, index: r.orders.length - 1, by: 1 }); s.step();
    expect(bays().slice(-2)).toEqual([3, 2]);
  });
});
