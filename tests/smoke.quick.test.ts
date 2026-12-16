import { expect, test } from 'vitest';
import { runChecked } from './helpers/run';

// Quick soak: one fresh seed per soak scenario, two days, heavy fuzz (the full soak runs in CI).
for (const [scenario, seed] of [['soak', 21], ['soak-cranes', 21], ['soak-fixed', 21]] as const) {
  test(`${scenario} seed ${seed}: 2 days, heavy fuzz`, () => {
    const { violations } = runChecked(scenario, seed, { hours: 48, fuzz: true, fuzzRate: 4 });
    expect(violations).toEqual([]);
  });
}
