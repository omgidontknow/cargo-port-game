import { expect, test } from 'vitest';
import { runChecked } from './helpers/run';
import { REGRESSIONS } from './regressions';
import { scenarioById } from '../src/sim/scenarios';
import { makeQuayBot } from '../src/game/bots';

// Quick soak (owner, 2026-12-16): every regression seed, spread over files so they run in parallel.
REGRESSIONS.filter((_, i) => i % 3 === 1).forEach((r) => {
  test(`regression ${r.scenario} seed ${r.seed} (${r.found}): ${r.what}`, () => {
    const sc = r.tractorMode ? { ...scenarioById(r.scenario), tractorMode: r.tractorMode } : r.scenario;
    const { violations } = runChecked(sc, r.seed, { hours: r.hours, fuzz: r.fuzz, fuzzRate: r.fuzzRate, breaks: r.breaks, quayBot: r.quayBot ? makeQuayBot(r.quayBot, r.seed) : undefined, untilStintEnd: !!r.quayBot });
    expect(violations).toEqual([]);
  });
});
