import { expect, test } from 'vitest';
import { runChecked } from './helpers/run';

// D3: two berths at once, six cranes, cranes handed over between berths every few hours, 7 days.
for (const seed of [1, 2, 3]) {
  test(`soak-berths seed ${seed}: 7 days, zero violations`, () => {
    const { sim, violations } = runChecked('soak-berths', seed, { hours: 7 * 24 });
    expect(violations).toEqual([]);
    for (const b of [0, 1]) expect(sim.calls.filter((c) => c.berth === b && c.status === 'gone').length).toBeGreaterThan(20);
  });
}
