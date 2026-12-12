import { expect, test } from 'vitest';
import { runChecked } from './helpers/run';

// Soak (docs/07 §4): 20 seeds x 7 game-days, invariants every tick. Seeds split over 4 files to run in parallel.
for (const seed of [4, 8, 12, 16, 20]) {
  test(`soak seed ${seed}: 7 days, zero violations`, () => {
    const { sim, violations } = runChecked('soak', seed, { hours: 7 * 24 });
    expect(violations).toEqual([]);
    expect(sim.kpi.callsCompleted).toBeGreaterThan(20);
  });
}
