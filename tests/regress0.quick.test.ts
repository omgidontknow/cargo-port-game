import { expect, test } from 'vitest';
import { runChecked } from './helpers/run';
import { REGRESSIONS } from './regressions';

// Quick soak (owner, 2026-12-16): every regression seed, spread over files so they run in parallel.
REGRESSIONS.filter((_, i) => i % 3 === 0).forEach((r) => {
  test(`regression ${r.scenario} seed ${r.seed} (${r.found}): ${r.what}`, () => {
    const { violations } = runChecked(r.scenario, r.seed, { hours: r.hours, fuzz: r.fuzz, fuzzRate: r.fuzzRate, breaks: r.breaks });
    expect(violations).toEqual([]);
  });
});
