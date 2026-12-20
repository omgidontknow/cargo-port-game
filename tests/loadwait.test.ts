import { describe, expect, test } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';

// TR3 / YARD_RULES §P: a crane whose next load is not on its way says why: no box in the yard, its tractor waiting for a
// transfer point, or its tractor at the transfer point waiting for the hand-over.
describe('load wait reason (TR3, §P)', () => {
  const setup = () => {
    const sim = createSim(scenarioById('default'), 1);
    const cr = sim.cranes[0];
    const load = () => sim.wis.find((w) => w.kind === 'LOAD' && w.status !== 'DONE' && w.crane === cr.id && !sim.tractors.some((t) => t.wi === w.id));
    for (let i = 0; i < 200000 && !load(); i++) sim.step();
    const wi = load()!;
    cr.wi = wi.id;
    const t = sim.tractors[0]; t.load = null;
    return { sim, cr, wi, t };
  };
  test('no tractor yet, a fitting box free: no load wait (any wait is for a free tractor)', () => {
    const { sim, cr } = setup();
    expect(sim.loadWait(cr)).toBeNull();
  });
  test('no tractor, every fitting box spoken for: noBox', () => {
    const { sim, cr, wi } = setup();
    for (const c of sim.containers.values()) if (sim.fitsLoad(c, wi)) c.boundWi = 999;
    expect(sim.loadWait(cr)).toBe('noBox');
  });
  test('its tractor boxless in the yard queue or holding: noTP', () => {
    const { sim, cr, wi, t } = setup();
    t.wi = wi.id; t.leg = 'inQueue';
    expect(sim.loadWait(cr)).toBe('noTP');
    t.leg = 'inPool';
    expect(sim.loadWait(cr)).toBe('noTP');
  });
  test('its tractor at the TP without the box: handover', () => {
    const { sim, cr, wi, t } = setup();
    t.wi = wi.id; t.leg = 'atPickup';
    expect(sim.loadWait(cr)).toBe('handover');
  });
  test('must fail: its tractor has the box, so no load wait', () => {
    const { sim, cr, wi, t } = setup();
    for (const c of sim.containers.values()) if (sim.fitsLoad(c, wi)) c.boundWi = 999;
    t.wi = wi.id; t.leg = 'atPickup'; t.load = [...sim.containers.keys()][0];
    expect(sim.loadWait(cr)).toBeNull();
  });
});
