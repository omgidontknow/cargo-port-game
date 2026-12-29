import { expect, test } from 'vitest';
import { runChecked } from './helpers/run';

// #88: two reach stackers sharing Block A (YARD_RULES YM1-YM4), ships back to back and a gate, 7 days. Seed 2 also
// pokes the dev controls at random.
for (const seed of [1, 2, 3]) {
  test(`yard-two seed ${seed}: 7 days, zero violations`, () => {
    const { sim, violations } = runChecked('yard-two', seed, { hours: 7 * 24, fuzz: seed === 2 });
    expect(violations).toEqual([]);
    expect(sim.kpi.callsCompleted).toBeGreaterThan(12);
    for (const r of sim.rs) expect(r.stats.takes + r.stats.gives).toBeGreaterThan(500);
  });
}
