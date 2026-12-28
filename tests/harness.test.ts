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

/** Phase 1 stints: the player's seat is played by a bot (good on seeds 1-2, careless on seed 3). */
describe('headless stint check: 8 h x seeds, bot in the seat', () => {
  for (const scenario of ['gate-stint', 'yard-stint', 'yard-two-stint', 'yard-halves-stint']) {
    for (const seed of [1, 2, 3]) {
      test(`${scenario} seed ${seed}`, () => {
        const { sim, violations } = runChecked(scenario, seed, { hours: 8, bot: seed === 3 ? 'fuzz' : 'good' });
        expect(violations).toEqual([]);
        expect(sim.landside!.stats.arrived).toBeGreaterThan(40);
        if (scenario !== 'gate-stint') expect(sim.kpi.craneMovesTotal).toBeGreaterThan(50);
      });
    }
  }
  test('gate-first (guided) seed 1, careless bot', () => {
    const { sim, violations } = runChecked('gate-first', 1, { hours: 8, bot: 'fuzz' });
    expect(violations).toEqual([]);
    expect(sim.landside!.stats.arrived).toBeGreaterThan(40);
  });
});
