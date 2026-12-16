import { expect, test } from 'vitest';
import { runChecked } from './helpers/run';

// Step A soak: three cranes, ships back to back, 7 game-days, invariants every tick. Even seeds also poke the dev
// controls at random (move bays, switch pooled/fixed tractors, break and call cranes), as a tester would.
for (const seed of [6, 7, 8, 9, 10]) {
  test(`soak-cranes seed ${seed}: 7 days, zero violations`, () => {
    const { sim, violations } = runChecked('soak-cranes', seed, { hours: 7 * 24, fuzz: seed % 2 === 0 });
    expect(violations).toEqual([]);
    expect(sim.kpi.callsCompleted).toBeGreaterThan(25);
  });
}
