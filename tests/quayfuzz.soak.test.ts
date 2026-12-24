import { expect, test } from 'vitest';
import { QUAY_SCENARIOS, runQuay } from './helpers/quay';

// Step C, C6 (STEP_C_PLAN §4): every quay scenario, pooled and fixed, with a bot that splits at random and answers the
// supervisor's calls at random (some late, some left to lapse) and moves the odd bay. Even seeds add random breakdowns
// and the dev pokes. Invariants every tick, plus every call answerable, every answer applied, no call open past its bay.
// (D4: plus the two-berth sandbox, where the bot plays berth 1 next to an NPC berth.)
for (const id of [...QUAY_SCENARIOS, 'sb-two']) for (const mode of ['pooled', 'fixed'] as const) {
  test(`${id} ${mode}: fuzz bot, seeds 1-10`, () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = runQuay(id, mode, 'fuzz', seed, seed % 2 === 0);
      expect(r.violations, `${id} ${mode} seed ${seed}`).toEqual([]);
      expect(r.ended, `${id} ${mode} seed ${seed}: the night ends`).toBe(true);
    }
  });
}
