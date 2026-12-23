import { createSim, Sim } from '../../src/sim/sim';
import { scenarioById, Scenario } from '../../src/sim/scenarios';
import { checkInvariants } from '../../src/sim/invariants';
import { Rng } from '../../src/sim/rng';
import { makeBot, type QuayBot } from '../../src/game/bots';

export interface RunResult { sim: Sim; violations: string[]; }

/** Run headless with invariants checked EVERY tick. Stops at the first violation. */
/** Random breakdowns in fuzz runs: chance a tick, and how long (min). */
export interface Breaks { rate: number; min: number; max: number }
/** About 10% of the time one crane is down, a few minutes at a time (like the old test-only hold it replaced). */
export const BREAKS: Breaks = { rate: 0.0002, min: 1, max: 10 };

export function runChecked(scenario: Scenario | string, seed: number, opts: { hours?: number; untilGone?: boolean; fuzz?: boolean; fuzzRate?: number; breaks?: Breaks; bot?: 'good' | 'fuzz'; quayBot?: QuayBot; untilStintEnd?: boolean; onTick?: (sim: Sim) => void } = {}): RunResult {
  const sc = typeof scenario === 'string' ? scenarioById(scenario) : scenario;
  const sim = createSim(sc, seed);
  const end = (opts.hours ?? 12) * 3600;
  const fuzz = opts.fuzz ? Rng.create(`fuzz${seed}`) : null;
  // Step C, C1 player controls, on their own stream so the older fuzz (and its regression seeds) replay unchanged.
  const fuzzC = opts.fuzz ? Rng.create(`fuzzC1${seed}`) : null;
  let violations: string[] = [];
  const bot = opts.bot ? makeBot(opts.bot, seed) : null;
  const send = (c: Parameters<typeof sim.dispatch>[0]) => sim.dispatch(c);
  const qb = opts.quayBot;
  let checked = 0;
  while (sim.t < end) {
    bot?.step(sim, send);
    qb?.step(sim, send);
    // Random breakdowns of any crane (they replaced the test-only hold, 2026-12-18).
    const br = opts.breaks ?? BREAKS;
    if (fuzz && fuzz.next() < br.rate) sim.dispatch({ type: 'DEV_BREAK', crane: fuzz.int(0, sim.cranes.length - 1), minutes: fuzz.int(br.min, br.max) });
    // Several cranes (step A): poke the dev controls at random, as a tester would.
    if (fuzz && sim.cranes.length > 1 && fuzz.next() < 0.0005 * (opts.fuzzRate ?? 1)) {
      const r = fuzz.next(), k = fuzz.int(0, sim.cranes.length - 1);
      if (r < 0.3) sim.dispatch({ type: 'DEV_MOVE_POS', pos: fuzz.int(0, 9), crane: k });
      // Player moves anywhere (owner, 2026-12-16): often to a point in the crane's order, or a reorder in its own lane.
      else if (r < 0.45) { const pos = fuzz.int(0, 9); sim.dispatch(fuzz.next() < 0.7 ? { type: 'MOVE_POS', pos, crane: k, at: fuzz.int(0, 5) } : { type: 'MOVE_POS', pos, crane: k }); }
      else if (r < 0.5) sim.dispatch(fuzz.next() < 0.8 ? { type: 'SPLIT_AUTO' } : { type: 'DEV_SUPERVISOR', on: fuzz.next() < 0.7 });
      else if (r < 0.7) sim.dispatch({ type: 'TRACTOR_MODE', mode: fuzz.next() < 0.5 ? 'pooled' : 'fixed', favour: fuzz.int(-1, sim.cranes.length - 1), sizes: fuzz.next() < 0.5 ? [] : sim.cranes.map(() => fuzz.int(1, 5)) });
      else if (r < 0.8) sim.dispatch({ type: 'DEV_BREAK', crane: k, minutes: fuzz.int(5, 40) });
      else sim.dispatch({ type: 'DEV_CALL_CRANE', crane: k });
    }
    if (fuzzC && sim.cranes.length > 1 && fuzzC.next() < 0.0004 * (opts.fuzzRate ?? 1)) {
      const r = fuzzC.next(), k = fuzzC.int(0, sim.cranes.length - 1);
      if (r < 0.35) sim.dispatch({ type: 'FEED_FIRST', crane: fuzzC.int(-1, sim.cranes.length - 1) });
      else if (r < 0.6) sim.dispatch({ type: 'RELEASE_CRANE', crane: k });
      else if (r < 0.8) sim.dispatch({ type: 'CALL_CRANE', crane: k });
      else {
        // Fixed − / +: the view's way, one tractor's number moved between two cranes.
        const want = sim.fixedWant(), j = fuzzC.int(0, sim.cranes.length - 1);
        if (want && j !== k && want[j] > 1) { want[j]--; want[k]++; sim.dispatch({ type: 'TRACTOR_MODE', mode: 'fixed', sizes: want }); }
      }
    }
    try { sim.step(); } catch (e) { violations = [`exception at t=${sim.t}: ${(e as Error).message}`]; break; }
    opts.onTick?.(sim);
    violations = checkInvariants(sim);
    // C6: every answer a bot sent was applied (the call shows it), unless the call lapsed or closed first.
    if (qb) for (; checked < qb.sent.length && qb.sent[checked].t < sim.tick; checked++) {
      const a = qb.sent[checked], c = sim.cards[a.id];
      if (c && c.status === 'open') violations.push(`answer ${a.option} to call ${a.id} (${c.kind}) not applied`);
      else if (c && c.status === 'answered' && c.answer !== a.option) violations.push(`call ${a.id} (${c.kind}) answered ${c.answer}, bot sent ${a.option}`);
    }
    if (violations.length) break;
    if (opts.untilStintEnd && sim.stintEnded) break;
    if (opts.untilGone && sim.calls[0]?.status === 'gone') break;
  }
  return { sim, violations };
}
