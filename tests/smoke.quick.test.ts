import { expect, test } from 'vitest';
import { runChecked } from './helpers/run';

// Quick soak: one fresh seed per soak scenario, two days, heavy fuzz (the full soak runs in CI).
for (const [scenario, seed] of [['soak', 21], ['soak-cranes', 21], ['soak-fixed', 21], ['soak-berths', 21]] as const) {
  test(`${scenario} seed ${seed}: 2 days, heavy fuzz`, () => {
    const { violations } = runChecked(scenario, seed, { hours: 48, fuzz: true, fuzzRate: 4 });
    expect(violations).toEqual([]);
  });
}

// C6: the quay controller bot (random split and answers) on both Acts, one fresh seed each.
import { runQuay } from './helpers/quay';
for (const id of ['quay-feeder', 'quay-night', 'quay-two']) {
  test(`${id} seed 21: fuzz bot plays the night`, () => {
    const r = runQuay(id, 'pooled', 'fuzz', 21, true);
    expect(r.violations).toEqual([]);
    expect(r.ended).toBe(true);
  });
}
