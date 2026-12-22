/**
 * Step C, C5: the quay debrief's causal trace. "Where the time went" ties each big crane wait to the decision before
 * it; "what if I hadn't?" replays the night from its seed without one decision (a true counterfactual).
 */
import { describe, expect, it } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { whatIfNow } from '../src/game/whatif';
import { quayOutcome, stintReport } from '../src/sim/stint';

/** Act I · 4 as a player: a split with `k` bays to STS1, then the lashing call answered with `lash` (others lapse). */
function play(k: number, lash: string | null, seed = 1): GameLoop {
  const g = new GameLoop('quay-feeder', seed);
  while (g.sim.workFrom < 0) g.sim.step();
  const pos = [...g.sim.workByPos().keys()].sort((a, b) => a - b);
  g.command({ type: 'PLAN_SPLIT', groups: [pos.slice(0, k), pos.slice(k)] });
  while (!g.sim.stintEnded && g.sim.t < 6 * 3600) {
    g.sim.step();
    for (const c of g.sim.cards) if (c.status === 'open' && c.kind === 'lashHold' && lash && !g.log.some((l) => l.cmd.type === 'ANSWER_CARD' && l.cmd.id === c.id)) g.command({ type: 'ANSWER_CARD', id: c.id, option: lash });
  }
  return g;
}

describe('C5 what-if replays', () => {
  const g = play(2, 'later');
  const r = stintReport(g.sim)!;
  const idx = (type: string) => g.log.findIndex((l) => l.cmd.type === type);

  it('replaying with nothing taken out gives the same night', () => {
    const same = whatIfNow('quay-feeder', 1, g.log, g.sim, -1, 'drop');
    expect(same).toEqual(quayOutcome(g.sim));
  });
  it('lists your split and your answer, each with its replay', () => {
    const d = r.decisions!;
    expect(d.find((x) => x.idx === idx('PLAN_SPLIT'))?.whatIf).toBe('split');
    expect(d.find((x) => x.idx === idx('ANSWER_CARD'))?.whatIf).toBe('drop');
    expect(d.find((x) => x.idx === idx('ANSWER_CARD'))?.text).toMatch(/held: lashing gear/);
  });
  it('without your "work it last" the lashing hold costs time (the default: wait)', () => {
    const without = whatIfNow('quay-feeder', 1, g.log, g.sim, idx('ANSWER_CARD'), 'drop');
    expect(without.last).toBeGreaterThan(quayOutcome(g.sim).last + 3 * 60);
  });
  it("the supervisor's even split instead of yours finishes sooner (yours gives STS1 only two bays)", () => {
    const even = whatIfNow('quay-feeder', 1, g.log, g.sim, idx('PLAN_SPLIT'), 'split');
    expect(even.last).toBeLessThan(quayOutcome(g.sim).last);
  });
});

describe('C5 where the time went', () => {
  it('a lashing hold waited out shows, tied to the call left to its default', () => {
    const g = play(2, null);
    const r = stintReport(g.sim)!;
    const line = r.timeWent!.find((l) => /held by the lashers/.test(l));
    expect(line).toBeDefined();
    expect(line).toMatch(/Before it: .*held: lashing gear.*supervisor's default/);
    expect(r.decisions!.some((d) => d.idx === -1 && d.whatIf === null)).toBe(true);
  });
  it('every wait is on a crane, with a cause, and inside the shift', () => {
    const g = play(3, 'wait');
    for (const s of g.sim.waitSegs) {
      expect(s.end).toBeGreaterThanOrEqual(s.start);
      expect(['tractor', 'yard', 'rail', 'down', 'lashing']).toContain(s.cause);
    }
    const total = g.sim.waitSegs.reduce((a, s) => a + s.end - s.start, 0);
    const k = g.sim.kpi;
    expect(total).toBeCloseTo(k.craneWaitTractor + k.craneWaitYard + k.craneWaitRail + k.craneDown + k.craneWaitLash, -2);
  });
});
