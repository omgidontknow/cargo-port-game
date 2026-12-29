import { describe, expect, test } from 'vitest';
import { runChecked } from './helpers/run';

/**
 * Pre-merge sim check (docs/testing.md): 8 simulated hours across several seeds and scenarios,
 * invariants every tick: no overlaps, no deadlocks, containers conserved. (The 7-day soak is `npm run soak`.)
 */
describe('headless sim check: 8 h x seeds x scenarios', () => {
  for (const scenario of ['default', 'starved', 'soak', 'yard-two']) {
    for (const seed of [1, 2, 3]) {
      test(`${scenario} seed ${seed}`, () => {
        const { sim, violations } = runChecked(scenario, seed, { hours: 8, fuzz: seed === 3 });
        expect(violations).toEqual([]);
        expect(sim.kpi.craneMovesTotal).toBeGreaterThan(50);
      });
    }
  }
});
