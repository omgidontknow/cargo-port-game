import { createSim, Sim } from '../../src/sim/sim';
import { scenarioById, Scenario } from '../../src/sim/scenarios';
import { checkInvariants } from '../../src/sim/invariants';
import { Rng } from '../../src/sim/rng';
import { makeBot } from '../../src/game/bots';

export interface RunResult { sim: Sim; violations: string[]; }

/** Run headless with invariants checked EVERY tick. Stops at the first violation. */
export function runChecked(scenario: Scenario | string, seed: number, opts: { hours?: number; untilGone?: boolean; fuzz?: boolean; bot?: 'good' | 'fuzz' } = {}): RunResult {
  const sc = typeof scenario === 'string' ? scenarioById(scenario) : scenario;
  const sim = createSim(sc, seed);
  const end = (opts.hours ?? 12) * 3600;
  const fuzz = opts.fuzz ? Rng.create(`fuzz${seed}`) : null;
  let violations: string[] = [];
  const bot = opts.bot ? makeBot(opts.bot, seed) : null;
  const send = (c: Parameters<typeof sim.dispatch>[0]) => sim.dispatch(c);
  while (sim.t < end) {
    bot?.step(sim, send);
    if (fuzz && fuzz.next() < 0.002) sim.dispatch(fuzz.next() < 0.5 ? { type: 'HOLD_CRANE' } : { type: 'RELEASE_CRANE' });
    if (fuzz && sim.crane.held && fuzz.next() < 0.01) sim.dispatch({ type: 'RELEASE_CRANE' });
    try { sim.step(); } catch (e) { violations = [`exception at t=${sim.t}: ${(e as Error).message}`]; break; }
    violations = checkInvariants(sim);
    if (violations.length) break;
    if (opts.untilGone && sim.calls[0]?.status === 'gone') break;
  }
  return { sim, violations };
}
