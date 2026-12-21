/**
 * Step C, C3: the supervisor's calls as cards in the view, and pause-on-call.
 * The view code is plain strings, so it runs here without a browser.
 */
import { describe, expect, it } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { SCENARIOS, scenarioById } from '../src/sim/scenarios';
import { callReaction, callsHtml, newCalls } from '../src/view/calls';
import type { Card } from '../src/sim/quay/cards';
import { labourAhead, labourPaid, OVERTIME_RATE, SHIFT_HOURS } from '../src/sim/quay/labour';
import { nextShiftChange } from '../src/data/shifts';

function untilCard(s: Sim, max = 4 * 3600): Card {
  while (!s.cards.some((c) => c.status === 'open') && s.t < max) s.step();
  const c = s.cards.find((x) => x.status === 'open');
  if (!c) throw new Error('no call');
  return c;
}

describe('C3 calls panel', () => {
  it('every sandbox has calls on; acts and test runs are unchanged', () => {
    for (const sc of SCENARIOS.filter((x) => x.group === 'sandbox')) expect(sc.cards, sc.id).toBe(true);
    for (const sc of SCENARIOS.filter((x) => x.group === 'test')) expect(sc.cards ?? false, sc.id).toBe(false);
  });

  it('an open breakdown call shows each answer as a button, the default marked, and what happens with no answer', () => {
    const s = createSim(scenarioById('sb-breakdown'), 1);
    const c = untilCard(s);
    expect(c.kind).toBe('breakdown');
    const h = callsHtml(s, 'pause');
    for (const o of c.options) expect(h).toContain(`data-action="quay.answer:${c.id}/${o.id}"`);
    expect((h.match(/DEFAULT|>default</gi) ?? []).length).toBe(1);
    expect(h).toContain('No answer in');
    expect(h).toMatch(/ship ~\d\d:\d\d/);
  });

  it('an answered call leaves the open list and is shown as your call', () => {
    const s = createSim(scenarioById('sb-breakdown'), 1);
    const c = untilCard(s);
    s.dispatch({ type: 'ANSWER_CARD', id: c.id, option: 'keep' }); s.step();
    expect(c.status).toBe('answered');
    const h = callsHtml(s, 'pause');
    expect(h).not.toContain(`quay.answer:${c.id}/`);
    expect(h).toContain('your call');
    // and the radio says so
    expect(s.radio.calls.some((r) => /Keep the split/.test(r.msg))).toBe(true);
  });

  it('pause on big calls, ×1 on small ones, per the setting (must fail if a small call pauses)', () => {
    const big = { weighty: true } as Card, small = { weighty: false } as Card;
    expect(callReaction('pause', [big])).toBe('pause');
    expect(callReaction('pause', [small])).toBe('slow');
    expect(callReaction('pause', [small, big])).toBe('pause');
    expect(callReaction('slow', [big])).toBe('slow');
    expect(callReaction('off', [big])).toBeNull();
    expect(callReaction('pause', [])).toBeNull();
  });

  it('newCalls only returns calls past the seen mark that are still open', () => {
    const s = createSim(scenarioById('sb-breakdown'), 1);
    const c = untilCard(s);
    expect(newCalls(s, 0).map((x) => x.id)).toContain(c.id);
    expect(newCalls(s, s.cards.length)).toEqual([]);
    s.dispatch({ type: 'ANSWER_CARD', id: c.id, option: 'keep' }); s.step();
    expect(newCalls(s, 0).some((x) => x.id === c.id)).toBe(false);
  });
});

describe('Labour trade-off (gang-hours)', () => {
  const working = (s: Sim) => s.calls[s.activeCall]?.status === 'working';

  it('labourPaid counts whole shifts plus overtime at its rate', () => {
    const s = createSim(scenarioById('sb-three'), 1);
    s.kpi.gangShifts = 3; s.kpi.overtime = 3600;
    expect(labourPaid(s.kpi)).toBeCloseTo(3 * SHIFT_HOURS + OVERTIME_RATE);
  });

  it('labourAhead: a gang per shift change worked past, or overtime up to its limit (must fail if overtime is priced as a gang)', () => {
    const s = createSim(scenarioById('sb-three'), 1);
    while (!working(s)) s.run(60);
    const cr = s.cranes.find((c) => c.active)!;
    const S = nextShiftChange(s.t);
    const at = (end: number) => [{ crane: cr.id, end, avail: s.t }];
    const ot = { overtime: { cranes: [cr.id], until: S + 2 * 3600 } };
    expect(labourAhead(s, at(S - 600))).toBe(0);
    expect(labourAhead(s, at(S + 40 * 60))).toBe(SHIFT_HOURS);
    expect(labourAhead(s, at(S + 40 * 60), ot)).toBeCloseTo((40 / 60) * OVERTIME_RATE);
    expect(labourAhead(s, at(S + 3 * 3600), ot)).toBeCloseTo(2 * OVERTIME_RATE + SHIFT_HOURS);
    // The ±: a crane just before the change is "+1 gang" if it slips 20 min.
    expect(labourAhead(s, at(S - 600), {}, 20 * 60)).toBe(SHIFT_HOURS);
  });

  it('the shift-change call: overtime and order finish together but pay differently, and the preview is what gets paid', () => {
    const play = (answer: string | null) => {
      const s = createSim(scenarioById('sb-three'), 1);
      let c: Card | undefined;
      while (!(c = s.cards.find((x) => x.kind === 'gangShift' && x.status === 'open')) && s.t < 10 * 3600) s.step();
      expect(c).toBeTruthy();
      const before = labourPaid(s.kpi);
      const pick = c!.options.find((o) => o.id === (answer ?? c!.def))!;
      if (answer) { s.dispatch({ type: 'ANSWER_CARD', id: c!.id, option: answer }); s.step(); }
      while (s.calls[s.activeCall]?.status === 'working' && s.t < 14 * 3600) s.run(60);
      return { c: c!, pick, paid: labourPaid(s.kpi) - before };
    };
    const order = play('order'), over = play('overtime');
    expect(order.pick.finish).toBe(over.pick.finish);
    expect(over.pick.labour!).toBeLessThan(order.pick.labour! - 4);
    // Honest: what is paid after the call matches its preview within one gang-shift.
    for (const r of [order, over]) expect(Math.abs(r.paid - r.pick.labour!)).toBeLessThanOrEqual(SHIFT_HOURS);
    expect(over.paid).toBeLessThan(order.paid);
  });

  it('the card shows the default\'s gang-hours and the others against it', () => {
    const s = createSim(scenarioById('sb-three'), 1);
    while (!s.cards.some((x) => x.kind === 'gangShift' && x.status === 'open') && s.t < 10 * 3600) s.step();
    const h = callsHtml(s, 'slow');
    expect(h).toMatch(/\d+ gang-h<\/span> to pay|\d+ gang-h to pay/);
    expect(h).toMatch(/−\d+ gang-h/);
  });
});
