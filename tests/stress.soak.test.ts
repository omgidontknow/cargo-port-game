import { expect, test } from 'vitest';
import { runChecked } from './helpers/run';
import { scenarioById } from '../src/sim/scenarios';

// Stress (docs/07 §4): congested peaks may get slow, never broken.
test('stress: 8 tractors, one reach stacker, nearly full yard, fuzzed commands', () => {
  const base = scenarioById('soak');
  const sc = { ...base, id: 'stress', tractors: 8, reachStackers: 1 as const, backgroundImports: 90 };
  const { sim, violations } = runChecked(sc, 99, { hours: 72, fuzz: true });
  expect(violations).toEqual([]);
  expect(sim.kpi.callsCompleted).toBeGreaterThan(3);
});
