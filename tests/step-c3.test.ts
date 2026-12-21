/**
 * Step C, C3: the supervisor's calls as cards in the view, and pause-on-call.
 * The view code is plain strings, so it runs here without a browser.
 */
import { describe, expect, it } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { SCENARIOS, scenarioById } from '../src/sim/scenarios';
import { callReaction, callsHtml, newCalls } from '../src/view/calls';
import type { Card } from '../src/sim/quay/cards';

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
