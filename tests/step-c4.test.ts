/**
 * Step C, C4: the night-shift Act (quay controller). Its stint ends with the ship's last box; the debrief grades
 * time, labour, service and calls answered, and lists each call with what the forecast said.
 */
import { describe, expect, it } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { SCENARIOS, scenarioById } from '../src/sim/scenarios';
import { stintReport } from '../src/sim/stint';
import { labourPaid } from '../src/sim/quay/labour';

function play(seed: number, answer: 'none' | 'default'): Sim {
  const s = createSim(scenarioById('quay-night'), seed);
  const done = new Set<number>();
  while (!s.stintEnded && s.t < 12 * 3600) {
    s.step();
    if (answer === 'none') continue;
    for (const c of s.cards) if (c.status === 'open' && !done.has(c.id)) { done.add(c.id); s.dispatch({ type: 'ANSWER_CARD', id: c.id, option: c.def }); }
  }
  return s;
}

describe('C4 night-shift Act', () => {
  it('is the fourth Act, with calls, a quay stint that ends with the ship, and a labour budget', () => {
    const acts = SCENARIOS.filter((x) => x.group === 'act');
    expect(acts.map((x) => x.id).indexOf('quay-night')).toBe(3);
    const sc = scenarioById('quay-night');
    expect(sc.name).toMatch(/^Act I · 4/);
    expect(sc.cards).toBe(true);
    expect(sc.stint?.role).toBe('quay');
    expect(sc.stint?.endsWithShip).toBe(true);
    expect(sc.stint?.labourBudget).toBeGreaterThan(0);
  });

  it('the stint ends with the last box, not before (must fail if it ends on the clock)', () => {
    const s = createSim(scenarioById('quay-night'), 1);
    while (s.calls[0]?.status !== 'working') s.step();
    s.run(3600);
    expect(s.stintEnded).toBe(false);
    while (!s.stintEnded && s.t < 12 * 3600) s.step();
    const c = s.calls[0];
    expect(s.stintEnded).toBe(true);
    expect(c.status).not.toBe('working');
    expect(s.t - c.tLastMove).toBeLessThan(60);
  });

  it('the debrief: four grades, the calls listed, labour against the budget', () => {
    const s = play(1, 'default');
    const r = stintReport(s)!;
    expect(r.role).toBe('quay');
    expect(r.over).toBe(true);
    expect(r.dims.map((d) => d.key)).toEqual(['time', 'labour', 'service', 'calls']);
    const decided = s.cards.filter((c) => c.status === 'answered' || c.status === 'expired');
    expect(decided.length).toBeGreaterThan(0);
    expect(r.calls.length).toBe(decided.length);
    expect(r.calls.join(' ')).toMatch(/Forecast then: ship ~\d\d:\d\d/);
    // Answered (even with the default): no points lost for calls.
    expect(r.dims.find((d) => d.key === 'calls')!.score).toBe(100);
    const labour = labourPaid(s.kpi);
    const lab = r.dims.find((d) => d.key === 'labour')!.score;
    if (labour > s.scenario.stint!.labourBudget!) expect(lab).toBeLessThan(100); else expect(lab).toBe(100);
    expect(r.lines.find((l) => l.label === 'Cost of the night')!.value).toMatch(/^£\d/);
  });

  it('calls left unanswered cost points (must fail if attention is free)', () => {
    const s = play(1, 'none');
    const r = stintReport(s)!;
    const missed = s.cards.filter((c) => c.status === 'expired').length;
    expect(missed).toBeGreaterThan(0);
    expect(r.dims.find((d) => d.key === 'calls')!.score).toBeLessThan(100);
    expect(r.calls.some((c) => /no answer: default/.test(c))).toBe(true);
  });
});
