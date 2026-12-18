import { describe, expect, it } from 'vitest';
import { GrowSim, CATALOGUE, MONTHS, runHandsOff, runPlanner, runSharp, type Kind } from '../demos/grow/sim';

function invariants(s: GrowSim): void {
  expect(s.m).toBeLessThanOrEqual(MONTHS);
  for (const o of s.orders) expect(o.arrives).toBeGreaterThan(s.m);
  for (const x of s.services) { expect(x.sat).toBeGreaterThanOrEqual(0); expect(x.sat).toBeLessThanOrEqual(100); }
  expect(s.history.length).toBe(s.m + 1);
  expect(s.usedCranes + s.orders.filter((o) => o.kind === 'usedCrane').length).toBeLessThanOrEqual(2);
  for (const t of s.tenders) if (t.result === 'won') expect(s.services.some((x) => x.name === t.name)).toBe(true);
  for (const h of s.history) for (const v of [h.quay, h.yard, h.gate, h.wait, h.turn, h.cash]) expect(Number.isFinite(v)).toBe(true);
}

/** A careless manager: random orders, random bids, the odd cancel. */
function chaos(seed: number): GrowSim {
  const s = new GrowSim(seed);
  let r = seed * 9301 + 49297;
  const rnd = (n: number) => { r = (r * 9301 + 49297) % 233280; return Math.floor((r / 233280) * n); };
  const kinds = Object.keys(CATALOGUE) as Kind[];
  while (!s.done) {
    if (rnd(3) === 0) s.command({ c: 'order', kind: kinds[rnd(kinds.length)] });
    if (rnd(8) === 0 && s.orders.length) s.command({ c: 'cancel', i: rnd(s.orders.length) });
    for (const t of s.tenders) if (s.m >= t.opens && s.m < t.closes) s.command({ c: 'bid', tender: t.id, level: (['low', 'fair', 'high', 'none'] as const)[rnd(4)] });
    expect(s.command({ c: 'next' })).toBeNull();
    invariants(s);
  }
  return s;
}

describe('grow Coldharbour demo', () => {
  it('is deterministic from a seed and its command log', () => {
    const a = chaos(5), b = new GrowSim(5);
    for (const e of a.log) { expect(b.m).toBe(e.m); expect(b.command(e.cmd)).toBeNull(); }
    expect(b.score()).toEqual(a.score());
    expect(b.radio).toEqual(a.radio);
  });
  it('a careless manager keeps every invariant for three years', () => {
    for (let seed = 1; seed <= 10; seed++) { const s = chaos(seed); expect(s.done).toBe(true); expect(s.m).toBe(MONTHS); }
  });
  it('kit arrives after its lead time, and the balance is paid then', () => {
    const s = new GrowSim(2);
    const cash = s.cash;
    expect(s.command({ c: 'order', kind: 'lane' })).toBeNull();
    expect(s.cash).toBeCloseTo(cash - CATALOGUE.lane.cost * 0.3, 6);
    for (let m = 0; m < CATALOGUE.lane.lead - 1; m++) s.command({ c: 'next' });
    expect(s.lanes).toBe(2);
    s.command({ c: 'next' });
    expect(s.lanes).toBe(3);
    expect(s.orders.length).toBe(0);
  });
  it('rejects what can\'t be done', () => {
    const s = new GrowSim(3);
    expect(s.command({ c: 'order', kind: 'usedCrane' })).toBeNull();
    expect(s.command({ c: 'order', kind: 'usedCrane' })).toBeNull();
    expect(s.command({ c: 'order', kind: 'usedCrane' })).toMatch(/no more cranes/);
    expect(s.command({ c: 'order', kind: 'dredge' })).toBeNull();
    expect(s.command({ c: 'order', kind: 'dredge' })).toMatch(/already/);
    let e: string | null = null;
    for (let i = 0; i < 10 && !e; i++) e = s.command({ c: 'order', kind: 'crane' });
    expect(e).toMatch(/not enough cash/);
    expect(s.command({ c: 'bid', tender: 0, level: 'low' })).toMatch(/not open/);
  });
  it('the forecast can\'t see a slump coming', () => {
    const s = new GrowSim(4);
    const f = s.forecast(false);
    for (let m = 1; m < f.length; m++) expect(s.planVolume(m)).toBeGreaterThanOrEqual(1);
  });
  it('hands off loses the big ships; the simple planner beats it on most seeds; buying ahead of tenders beats both on most', () => {
    let planner = 0, sharp = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const a = runHandsOff(seed), p = runPlanner(seed), x = runSharp(seed);
      expect(a.lost).toContain('North Sea Express');
      if (p.score().total > a.score().total) planner++;
      if (x.score().total > Math.max(a.score().total, p.score().total)) sharp++;
    }
    expect(planner).toBeGreaterThanOrEqual(5);
    expect(sharp).toBeGreaterThanOrEqual(5);
  });
});
