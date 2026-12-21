/**
 * Step C, C2a (docs/plans/STEP_C_PLAN.md §3): the supervisor's calls. A breakdown waits for your answer; a crane held
 * by its neighbour and gangs running past a shift change are raised from the forecast; each answer does what it says
 * and its preview is the forecast of that answer. Each test has a check that fails when the rule is broken.
 */
import { describe, expect, it } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { runChecked } from './helpers/run';
import { Rng } from '../src/sim/rng';
import { bestSplit, lastBox, splitProblem } from '../src/sim/quay/forecast';

const on = (id: string, seed = 1) => createSim({ ...scenarioById(id), cards: true }, seed);
const working = (s: Sim) => s.calls[s.activeCall]?.status === 'working';
function untilWorking(s: Sim): void { while (!working(s) && s.t < 6 * 3600) s.run(60); }
function until(s: Sim, f: () => boolean, max = 8 * 3600): void { while (!f() && s.t < max) s.step(); }
function cmd(s: Sim, c: Parameters<Sim['dispatch']>[0]): string | null {
  const before = s.lastReject;
  s.dispatch(c); s.step();
  return s.lastReject !== before ? s.lastReject!.msg : null;
}
const open = (s: Sim, kind: string) => s.cards.find((c) => c.kind === kind && c.status === 'open');

describe('C2 breakdown call', () => {
  it('the supervisor waits for the answer (must fail if it decides on its own)', () => {
    // Its decision is said on the radio ("STS1 down, engineer says … Split stays / Moving …").
    const said = (s: Sim) => s.radio.calls.filter((c) => c.who === 'Supervisor' && /down, engineer says/.test(c.msg)).length;
    const mk = (cards: boolean) => {
      const s = createSim({ ...scenarioById('three-crane'), cards }, 1);
      untilWorking(s); s.run(20 * 60);
      s.dispatch({ type: 'DEV_BREAK', crane: 0, minutes: 120 });
      until(s, () => s.cranes[0].downUntil >= 0);
      s.run(60);
      return s;
    };
    expect(said(mk(false))).toBe(1);
    const s = mk(true);
    const c = open(s, 'breakdown')!;
    expect(c).toBeTruthy();
    expect(c.weighty).toBe(true);
    expect(said(s)).toBe(0);
    expect(c.options.map((o) => o.id)).toEqual(['resplit', 'keep', 'call']);
    // Answered: the supervisor decides now.
    expect(cmd(s, { type: 'ANSWER_CARD', id: c.id, option: 'resplit' })).toBeNull();
    s.step();
    expect(said(s)).toBe(1);
    expect(c.status).toBe('answered');
  });

  it('keep makes the split yours; call brings the parked crane on; unanswered, the default is applied', () => {
    const mk = () => { const s = on('three-crane'); untilWorking(s); s.run(20 * 60); s.dispatch({ type: 'DEV_BREAK', crane: 0, minutes: 120 }); until(s, () => !!open(s, 'breakdown')); return s; };
    const k = mk();
    expect(cmd(k, { type: 'ANSWER_CARD', id: open(k, 'breakdown')!.id, option: 'keep' })).toBeNull();
    expect(k.splitOverride).toBe(true);
    const c = mk();
    expect(c.cranes[2].active).toBe(false);
    expect(cmd(c, { type: 'ANSWER_CARD', id: open(c, 'breakdown')!.id, option: 'call' })).toBeNull();
    expect(c.cranes[2].active).toBe(true);
    c.run(120);
    expect(c.cranes[2].seq.length - c.cranes[2].seqIdx).toBeGreaterThan(0);
    const d = mk();
    const card = open(d, 'breakdown')!;
    d.run(card.expires - d.t + 2);
    expect(card.status).toBe('expired');
    expect(card.answer).toBe('resplit');
    expect(d.radio.calls.some((x) => x.who === 'Supervisor' && /down, engineer says/.test(x.msg))).toBe(true);
  });

  it("each answer's preview is the forecast of that answer (keep: the current lanes)", () => {
    const s = on('three-crane');
    untilWorking(s); s.run(20 * 60);
    s.dispatch({ type: 'DEV_BREAK', crane: 0, minutes: 120 });
    until(s, () => s.cranes[0].downUntil >= 0);
    // The card is raised in the same tick as the breakdown's event: compare with the forecast just then.
    const c = s.cards[0];
    // Keep (the lanes as they stand) is what the lanes show; the others differ from it as their own forecasts do.
    const keep = c.options.find((o) => o.id === 'keep')!.finish!;
    expect(keep).toBe(lastBox(s.forecastNow()));
    const call = c.options.find((o) => o.id === 'call')!.finish!;
    expect(call).toBeLessThan(keep);
  });
});

describe('C2 crane held by its neighbour', () => {
  it('is raised from the forecast; give and later move the bay (must fail if the answer does nothing)', () => {
    for (const option of ['give', 'later'] as const) {
      const s = on('crowded-rail', 1);
      until(s, () => !!open(s, 'railHeld'));
      const c = open(s, 'railHeld')!;
      expect(c).toBeTruthy();
      expect(c.def).toBe('leave');
      const owner = () => s.cranes.find((k) => s.cranePositions(k, k.seqIdx).includes(c.pos))!.id;
      const order = () => s.cranePositions(s.cranes[c.crane], s.cranes[c.crane].seqIdx);
      expect(owner()).toBe(c.crane);
      expect(cmd(s, { type: 'ANSWER_CARD', id: c.id, option })).toBeNull();
      if (option === 'give') expect(owner()).toBe(c.other);
      else { expect(owner()).toBe(c.crane); expect(order()[order().length - 1]).toBe(c.pos); }
      expect(s.splitOverride).toBe(true);
    }
  });
});

describe('C2 gangs past a shift change', () => {
  it('overtime instead of a new gang: no extra shift at the change, overtime paid (must fail if overtime is ignored)', () => {
    const run = (option: string | null) => {
      const s = on('three-crane', 1);
      until(s, () => !!open(s, 'gangShift'));
      const c = open(s, 'gangShift')!;
      expect(c.other).toBe(4 * 3600);
      if (option) expect(cmd(s, { type: 'ANSWER_CARD', id: c.id, option })).toBeNull();
      while (s.calls[0].status === 'working' && s.t < 10 * 3600) s.run(60);
      return { s, c };
    };
    const order = run(null), ot = run('overtime');
    expect(order.c.status).toBe('expired');
    expect(order.c.answer).toBe('order');
    expect(order.s.kpi.overtime).toBe(0);
    expect(ot.s.kpi.overtime).toBeGreaterThan(0);
    expect(ot.s.kpi.gangShifts).toBeLessThan(order.s.kpi.gangShifts);
  });
});

describe('C2 answers', () => {
  it('are refused when calls are off, twice, or with no such option', () => {
    const off = createSim(scenarioById('crowded-rail'), 1);
    untilWorking(off);
    expect(cmd(off, { type: 'ANSWER_CARD', id: 0, option: 'leave' })).toMatch(/off/);
    const s = on('crowded-rail', 1);
    until(s, () => !!open(s, 'railHeld'));
    const c = open(s, 'railHeld')!;
    expect(cmd(s, { type: 'ANSWER_CARD', id: c.id, option: 'nope' })).toMatch(/no such answer/);
    expect(cmd(s, { type: 'ANSWER_CARD', id: c.id, option: 'leave' })).toBeNull();
    expect(cmd(s, { type: 'ANSWER_CARD', id: c.id, option: 'leave' })).toMatch(/already/);
    expect(cmd(s, { type: 'ANSWER_CARD', id: 99, option: 'leave' })).toMatch(/no such call/);
  });

  it('random answers with random breakdowns: every ship finishes, invariants hold, replays are exact', () => {
    for (const [id, seed] of [['breakdown', 1], ['three-crane', 2], ['crowded-rail', 3], ['uneven-ship', 4]] as const) {
      const rng = Rng.create(`cards${seed}`);
      const sc = { ...scenarioById(id), cards: true };
      const { sim, violations } = runChecked(sc, seed, {
        hours: 10, untilGone: true, fuzz: true,
        onTick: (s) => { for (const c of s.cards) if (c.status === 'open' && rng.next() < 0.01) s.dispatch({ type: 'ANSWER_CARD', id: c.id, option: rng.pick(c.options).id }); },
      });
      expect(violations).toEqual([]);
      expect(sim.calls[0].status).toBe('gone');
      expect(sim.cards.length).toBeGreaterThan(0);
      // Replay from the command log.
      const r = createSim(sc, seed);
      let i = 0;
      while (r.t < sim.t - 1e-9) { while (i < sim.commandLog.length && sim.commandLog[i].t <= r.t + 1e-9) r.dispatch(sim.commandLog[i++].cmd); r.step(); }
      expect(r.fingerprint()).toBe(sim.fingerprint());
    }
  }, 300000);
});

describe('C2b #41: a long breakdown of the middle crane', () => {
  it('the split still has an answer: bays only reachable after the repair stay with their crane (must fail on the old engine)', () => {
    const s = createSim(scenarioById('breakdown'), 1);
    untilWorking(s); s.run(30 * 60);
    // The scenario's own STS2 breakdown (an hour, about 01:00).
    until(s, () => s.cranes[1].downUntil >= 0);
    const { cranes, result } = bestSplit(s);
    expect(Number.isFinite(result.finish)).toBe(true);
    // Every group is within its crane's reach, but for bays kept for after the repair.
    const { specs, positions } = splitProblem(s);
    const byPos = new Map(positions.map((p) => [p.pos, p]));
    cranes.forEach((_c, i) => { for (const pos of result.groups[i]) { const p = byPos.get(pos)!; if (!p.afterRepair) { expect(p.lo).toBeGreaterThanOrEqual(specs[i].reachLo - 1e-6); expect(p.hi).toBeLessThanOrEqual(specs[i].reachHi + 1e-6); } } });
    expect(positions.some((p) => p.afterRepair)).toBe(true);
  });
});
