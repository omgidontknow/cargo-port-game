import { describe, expect, it } from 'vitest';
import { GrowSim, CATALOGUE, MONTHS, B2_LOA, runHandsOff, runPlanner, runSharp, type Kind } from '../demos/grow/sim';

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
  it('berth windows: no two ships on one berth at once while there is room; big ships only at B1', () => {
    const s = runPlanner(3);
    for (let m = 0; m <= MONTHS; m += 6) {
      const w = s.weekAt(Math.min(m, s.m));
      for (const x of w.windows) { expect(x.start).toBeGreaterThanOrEqual(0); expect(x.start).toBeLessThan(168); }
      const svc = s.servicesAt(Math.min(m, s.m));
      w.windows.forEach((x) => { const sv = svc.find((v) => v.name === x.name); if (sv && sv.loa > B2_LOA) expect(x.berth).toBe(0); });
    }
    const w0 = new GrowSim(1).weekAt(0);
    expect(w0.windows.every((x) => x.clash === 0)).toBe(true);
  });
  it('cranes: ships that overlap and want more cranes than there are share them and work slower (must fail without sharing)', () => {
    const s = new GrowSim(1);
    const svc = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, loa: 350 }));
    const base = svc.map(() => ({ c: 4, perCrane: 25, moves: 4000 })); // 40 h of work each: five can't avoid overlapping in 168 h
    const plenty = s.week(svc, base, 16), few = s.week(svc, base, 4);
    expect(plenty.windows.every((x) => x.granted === 4)).toBe(true);
    expect(few.peak).toBeGreaterThan(4);
    expect(few.windows.some((x) => x.granted < 4)).toBe(true);
    for (let h = 0; h < 168; h++) expect(few.demand[h]).toBeLessThanOrEqual(16);
  });
  it('money adds up: profit is revenue less labour, fixed, upkeep and interest; kit is paid apart', () => {
    const s = runPlanner(2);
    for (const h of s.history.slice(1)) {
      const mo = h.money!;
      const rev = mo.rev.reduce((a, r) => a + r.amount, 0);
      expect(h.profit).toBeCloseTo(rev - mo.labour - mo.fixed - mo.upkeep - mo.interest, 9);
      expect(mo.capex).toBeGreaterThanOrEqual(0);
    }
    expect(s.history.some((h) => (h.money?.capex ?? 0) > 0)).toBe(true);
  });
  it('needs: the start terminal is enough for its three services; Northline\'s bigger ships need more cranes and B1 dredged', () => {
    const s = new GrowSim(1), k = s.kit(), n = s.needs(0);
    expect(n.cranes).toBeLessThanOrEqual(k.cranes);
    expect(n.blocks).toBeLessThanOrEqual(k.blocks);
    expect(n.lanes).toBeLessThanOrEqual(k.lanes);
    while (s.upsizeKnown() < 0) s.command({ c: 'next' });
    const later = s.needs(s.upsizeKnown());
    expect(later.cranes).toBeGreaterThanOrEqual(4);
    expect(later.depth).toBe(16);
  });
  it('why: each ship\'s cranes needed against cranes she gets; Northline\'s bigger ships need 4 and get 2 with no new cranes', () => {
    const s = new GrowSim(1);
    let l = s.load(), i = s.active().findIndex((x) => x.name === 'North Sea Express');
    expect(l.why[i].needs).toBe(2); expect(l.why[i].granted).toBeCloseTo(2, 6);
    while (s.m < s.upsizeKnown() || s.upsizeKnown() < 0) s.command({ c: 'next' });
    l = s.load(); i = s.active().findIndex((x) => x.name === 'North Sea Express');
    expect(l.why[i].needs).toBe(4); expect(l.why[i].granted).toBeLessThanOrEqual(2);
    expect(l.mph[i]).toBeLessThan(85);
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
