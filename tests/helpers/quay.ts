import { runChecked } from './run';
import { scenarioById } from '../../src/sim/scenarios';
import { makeQuayBot } from '../../src/game/bots';
import { stintReport } from '../../src/sim/stint';

/** Step C, C6: every quay scenario with the supervisor's calls (the two Acts and the sandboxes). */
export const QUAY_SCENARIOS = ['quay-feeder', 'quay-night', 'quay-two', 'sb-three', 'sb-breakdown', 'sb-uneven'];

export interface QuayRun {
  id: string; mode: 'pooled' | 'fixed'; bot: 'fuzz' | 'best' | 'leave'; seed: number;
  violations: string[]; ended: boolean; last: number; score: number | null;
  /** Closed calls with a previewed finish for the answer applied: when raised, the preview, the ± shown. */
  previews: { kind: string; t: number; finish: number; spread: number }[];
  calls: number;
}

/** One quay run with a bot, invariants every tick, to the end of the stint (Acts) or until the ship sails (sandboxes). */
export function runQuay(id: string, mode: 'pooled' | 'fixed', bot: 'fuzz' | 'best' | 'leave', seed: number, fuzz = false): QuayRun {
  const sc = { ...scenarioById(id), tractorMode: mode };
  const act = !!sc.stint;
  const { sim, violations } = runChecked(sc, seed, { hours: 16, fuzz, quayBot: makeQuayBot(bot, seed), untilStintEnd: act, untilGone: !act });
  const call = act ? sim.stintCall! : sim.calls[0]; // an Act: your ship (on two berths calls[0] can be the other berth's); else the run's first ship
  const previews: QuayRun['previews'] = [];
  for (const c of sim.cards) {
    if (c.status !== 'answered' && c.status !== 'expired') continue;
    const f = c.options.find((o) => o.id === c.answer)?.finish;
    if (f !== null && f !== undefined && Number.isFinite(f)) previews.push({ kind: c.kind, t: c.t, finish: f, spread: c.spread });
  }
  return {
    id, mode, bot, seed, violations,
    ended: act ? sim.stintEnded : call?.status === 'gone',
    last: call?.tLastMove ?? -1,
    score: act && sim.stintEnded ? stintReport(sim)?.score ?? null : null,
    previews, calls: sim.cards.length,
  };
}
