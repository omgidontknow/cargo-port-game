import { describe, expect, test } from 'vitest';
import { runChecked } from './helpers/run';

/**
 * Pre-merge sim check (docs/testing.md): 8 simulated hours across several seeds and scenarios,
 * invariants every tick: no overlaps, no deadlocks, containers conserved. (The 7-day soak is `npm run soak`.)
 */
/** Step A: several cranes on one rail (watch-only scenarios). */
describe('headless multi-crane check: 8 h x seeds', () => {
  for (const scenario of ['three-crane', 'crowded-rail', 'breakdown', 'uneven-ship']) {
    for (const seed of [1, 2]) {
      test(`${scenario} seed ${seed}`, () => {
        const { sim, violations } = runChecked(scenario, seed, { hours: 8, fuzz: seed === 2 });
        expect(violations).toEqual([]);
        expect(sim.kpi.craneMovesTotal).toBeGreaterThan(120);
      });
    }
  }
});
