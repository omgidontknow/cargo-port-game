/**
 * "What if I hadn't?" (step C, C5): replay a quay stint from its seed and command log with one decision taken out
 * (or, for your split, the supervisor's even split instead), to the end of the stint, and report its outcome.
 * A true counterfactual: the same seed, the same everything else, the sim run again. Headless; the view runs it in
 * slices so the page stays responsive.
 *
 * Later call answers are matched by the call's key (the same event), not its id: with the decision gone the night can
 * play out differently, so a call may come at another time, under another id, or not at all (its answer is skipped).
 */
import type { Command, Sim } from '../sim/sim';
import { quayOutcome } from '../sim/stint';
import { GameLoop, type LoggedCommand } from './loop';

export interface WhatIfResult { last: number; labour: number; short: number; cost: number; late?: number }

export function* whatIf(scenarioId: string, seed: number, log: LoggedCommand[], orig: Sim, drop: number, mode: 'drop' | 'split', slice = 4000): Generator<number, WhatIfResult> {
  const g = new GameLoop(scenarioId, seed);
  const cmds = [...log].map((c, i) => ({ ...c, i })).sort((a, b) => a.tick - b.tick || a.i - b.i);
  const end = (orig.scenario.stint?.start ?? 0) + 16 * 3600;
  let j = 0, n = 0;
  // Answers waiting for their call to come up in the replay (it may come later than it did): key, option, give up at.
  let waiting: { key: string; option: string; until: number }[] = [];
  const answer = (key: string, option: string): boolean => {
    const k = g.sim.cards.find((x) => x.key === key && x.status === 'open');
    if (!k) return false;
    if (k.options.some((o) => o.id === option)) g.command({ type: 'ANSWER_CARD', id: k.id, option });
    return true;
  };
  const apply = (c: LoggedCommand & { i: number }) => {
    const cmd: Command = c.cmd;
    if (c.i === drop) { if (mode === 'split' && cmd.type === 'PLAN_SPLIT') g.command({ type: 'PLAN_SPLIT', groups: g.sim.evenGroups() }); return; }
    if (cmd.type === 'ANSWER_CARD') {
      const key = orig.cards[cmd.id]?.key;
      if (key && !answer(key, cmd.option)) waiting.push({ key, option: cmd.option, until: g.sim.t + 30 * 60 });
      return;
    }
    g.command(cmd);
  };
  while (!g.sim.stintEnded && g.sim.t < end) {
    while (j < cmds.length && cmds[j].tick <= g.sim.tick) apply(cmds[j++]);
    if (waiting.length) waiting = waiting.filter((w) => !answer(w.key, w.option) && g.sim.t < w.until);
    g.sim.step();
    if (++n % slice === 0) yield Math.min(1, (g.sim.t - (orig.scenario.stint?.start ?? 0)) / Math.max(1, orig.t - (orig.scenario.stint?.start ?? 0)));
  }
  return quayOutcome(g.sim);
}

/** Run a what-if to the end in one go (tests, bots). */
export function whatIfNow(scenarioId: string, seed: number, log: LoggedCommand[], orig: Sim, drop: number, mode: 'drop' | 'split'): WhatIfResult {
  const it = whatIf(scenarioId, seed, log, orig, drop, mode, 1e9);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}
