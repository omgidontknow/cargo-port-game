import { describe, expect, test } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';

// TR3: a crane whose next load can't be handed out says why (no free TP, or the box isn't in the yard yet).
describe('load wait reason (TR3)', () => {
  const setup = () => {
    const sim = createSim(scenarioById('default'), 1);
    const cr = sim.cranes[0];
    const load = () => sim.wis.find((w) => w.kind === 'LOAD' && w.status !== 'DONE' && w.crane === cr.id && !sim.tractors.some((t) => t.wi === w.id));
    for (let i = 0; i < 200000 && !load(); i++) sim.step();
    const wi = sim.wis.find((w) => w.kind === 'LOAD' && w.crane === cr.id && !sim.tractors.some((t) => t.wi === w.id))!;
    cr.wi = wi.id;
    return { sim, cr, wi };
  };
  test('a box and a free TP: no load wait (any wait is for a free tractor)', () => {
    const { sim, cr } = setup();
    expect(sim.loadWait(cr)).toBeNull();
  });
  test('fitting boxes but every TP taken: noTP', () => {
    const { sim, cr } = setup();
    for (const st of sim.layout.net.stands) if (st.kind === 'yard') st.bookedBy = 999;
    expect(sim.loadWait(cr)).toBe('noTP');
  });
  test('no fitting box in the yard: noBox', () => {
    const { sim, cr, wi } = setup();
    for (const c of sim.containers.values()) if (sim.fitsLoad(c, wi)) c.boundWi = 999;
    expect(sim.loadWait(cr)).toBe('noBox');
  });
  test('must fail: a tractor already has the job, so no load wait', () => {
    const { sim, cr, wi } = setup();
    for (const c of sim.containers.values()) if (sim.fitsLoad(c, wi)) c.boundWi = 999;
    sim.tractors[0].wi = wi.id;
    expect(sim.loadWait(cr)).toBeNull();
  });
});
