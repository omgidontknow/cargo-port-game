import { describe, expect, it } from 'vitest';
import { GrowSim, CATALOGUE, MONTHS, B2_LOA, LOAN, REEFER, DEAL_FUND, runHandsOff, runPlanner, runSharp, plugsOf, playWeek, type Kind } from '../demos/grow/sim';

function invariants(s: GrowSim): void {
  expect(s.m).toBeLessThanOrEqual(MONTHS);
  for (const o of s.orders) expect(o.arrives).toBeGreaterThan(s.m);
  for (const x of s.services) { expect(x.sat).toBeGreaterThanOrEqual(0); expect(x.sat).toBeLessThanOrEqual(100); }
  expect(s.history.length).toBe(s.m + 1);
  expect(s.usedCranes + s.orders.filter((o) => o.kind === 'usedCrane').length).toBeLessThanOrEqual(2);
  for (const t of s.tenders) if (t.result === 'won') expect(s.services.some((x) => x.name === t.name)).toBe(true);
  for (const h of s.history) for (const v of [h.quay, h.yard, h.gate, h.wait, h.turn, h.cash]) expect(Number.isFinite(v), JSON.stringify({ m: h.m, h: { ...h, money: null }, kit: s.kit(h.m), out: s.outages, ev: s.events.map((e) => e.kind + e.m + e.answer) })).toBe(true);
  for (const l of s.loans) { expect(l.balance).toBeGreaterThanOrEqual(-1e-9); expect(l.balance).toBeLessThanOrEqual(l.principal + 1e-9); }
  expect(s.loans.length).toBe(new Set(s.loans.map((l) => l.tender)).size); // one loan per service
  for (const t of s.tenders) if (t.counter) expect(t.result).toBeNull();
  expect(s.kit().cranes + s.kit().used).toBeGreaterThanOrEqual(0);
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
    for (const t of s.tenders) if (s.m >= t.opens && s.m < t.closes) s.command({ c: 'bid', tender: t.id, level: (['low', 'fair', 'high', 'none'] as const)[rnd(4)], offer: ([-10, 0, 10] as const)[rnd(3)], deal: rnd(3) === 0 });
    for (const t of s.tenders) if (t.counter && rnd(2)) s.command({ c: 'counter', tender: t.id, accept: rnd(2) === 0 });
    const e = s.openEvent(); if (e && rnd(3)) s.command({ c: 'answer', event: s.events.indexOf(e), key: e.opts[rnd(e.opts.length)].key });
    if (rnd(6) === 0) for (const t of s.tenders) if (s.loanLimit(t) > 0) s.command({ c: 'loan', tender: t.id, amount: Math.max(0.5, s.loanLimit(t) * (rnd(2) ? 1 : 0.5)) });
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
    expect(e).toMatch(/not enough cash/i);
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
  it('money adds up: profit is revenue less labour, fixed, upkeep, interest and events; kit and loan repayments are paid apart', () => {
    for (const s of [runPlanner(2), chaos(7)]) {
      for (let i = 1; i < s.history.length; i++) {
        const h = s.history[i], mo = h.money!;
        const rev = mo.rev.reduce((a, r) => a + r.amount, 0);
        expect(h.profit).toBeCloseTo(rev - mo.labour - mo.fixed - mo.upkeep - mo.interest - mo.loanInterest - mo.events, 9);
        expect(mo.capex).toBeGreaterThanOrEqual(0);
        expect(mo.repaid).toBeGreaterThanOrEqual(0);
      }
      expect(s.history.some((h) => (h.money?.capex ?? 0) > 0)).toBe(true);
    }
  });
  it('loans: only against a signed service, once; repaid monthly over ten years; what is owed comes off the value (must-fail without)', () => {
    const s = new GrowSim(1);
    for (const t of s.tenders) expect(s.loanLimit(t)).toBe(0); // nothing signed yet
    expect(s.command({ c: 'loan', tender: 0, amount: 1 })).toMatch(/signed service/);
    const t = s.tenders[0];
    while (s.m < t.opens) s.command({ c: 'next' });
    s.command({ c: 'bid', tender: t.id, level: 'low', offer: 10 });
    while (!t.result && !s.done) { if (t.counter) s.command({ c: 'counter', tender: t.id, accept: true }); else s.command({ c: 'next' }); }
    if (t.result !== 'won') return; // seed 1 wins it today; guard so a retune shows up in the other tests instead
    const lim = s.loanLimit(t);
    expect(lim).toBeGreaterThan(0);
    expect(s.command({ c: 'loan', tender: t.id, amount: lim + 1 })).toMatch(/up to/);
    const cash = s.cash, before = s.score().total;
    expect(s.command({ c: 'loan', tender: t.id, amount: lim })).toBeNull();
    expect(s.cash).toBeCloseTo(cash + lim, 9);
    expect(s.score().total).toBeCloseTo(before, 0); // borrowed cash is owed: no free value
    expect(s.loanLimit(t)).toBe(0);
    s.command({ c: 'next' });
    const ln = s.loans[0], mo = s.history[s.history.length - 1].money!;
    expect(mo.loanInterest).toBeCloseTo(lim * LOAN.rate / 12, 9);
    expect(ln.balance).toBeCloseTo(lim - (GrowSim.payment(lim) - lim * LOAN.rate / 12), 9);
    expect(GrowSim.payment(lim) * LOAN.years * 12).toBeGreaterThan(lim); // interest is paid
  });
  it('negotiated tenders: promising more and a co-funding deal raise the chance; promising less lowers it; the deal orders a crane', () => {
    const s = new GrowSim(2), t = s.tenders[0];
    const p = (offer: -10 | 0 | 10, deal: boolean) => s.winChance({ bid: 'fair', offer, deal });
    expect(p(10, false)).toBeGreaterThan(p(0, false));
    expect(p(-10, false)).toBeLessThan(p(0, false));
    expect(p(0, true)).toBeGreaterThan(p(0, false));
    while (s.m < t.opens) s.command({ c: 'next' });
    s.command({ c: 'bid', tender: t.id, level: 'low', offer: 10, deal: true });
    expect(s.servicesAt(t.closes + t.startsIn).find((x) => x.name === t.name)!.promise).toBe(t.promise + 10);
    const orders = s.orders.length;
    while (!t.result) { if (t.counter) s.command({ c: 'counter', tender: t.id, accept: true }); else s.command({ c: 'next' }); }
    if (t.result === 'won') {
      const sv = s.services.find((x) => x.name === t.name)!;
      expect(sv.priority).toBe(true);
      expect(sv.promise).toBe(t.promise + 10);
      expect(s.orders.length).toBe(orders + 1);
      expect(s.orders[s.orders.length - 1].kind).toBe('crane');
      expect(s.radio.some((r) => r.text.includes(`£${DEAL_FUND}m toward a new crane`))).toBe(true);
    }
  });
  it('counter-offers: a near miss can bring one; signing takes the new terms; no answer means it lapses', () => {
    let seen = 0, signed = 0, lapsed = 0;
    for (let seed = 1; seed <= 40; seed++) for (const accept of [true, null]) {
      const s = new GrowSim(seed);
      while (!s.done) {
        for (const t of s.tenders) if (s.m >= t.opens && s.m < t.closes && !t.bid) s.command({ c: 'bid', tender: t.id, level: 'high' });
        for (const t of s.tenders) if (t.counter && t.counter.m === s.m) {
          seen++;
          if (accept) { const before = t.bid; expect(s.command({ c: 'counter', tender: t.id, accept: true })).toBeNull(); expect(t.result).toBe('won'); expect(before).toBe('high'); expect(t.bid).toBe('fair'); signed++; }
        }
        const pend = s.tenders.filter((t) => t.counter && t.counter.m === s.m).map((t) => t.id);
        s.command({ c: 'next' });
        for (const id of pend) { expect(s.tenders[id].result).toBe('lost'); lapsed++; }
      }
    }
    expect(seen).toBeGreaterThan(0); expect(signed).toBeGreaterThan(0); expect(lapsed).toBeGreaterThan(0);
  });
  it('events: one card at a time, every few months; the default applies when left, the answer when given', () => {
    const a = runHandsOff(3);
    expect(a.events.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < a.events.length; i++) expect(a.events[i].m - a.events[i - 1].m).toBeGreaterThanOrEqual(3);
    for (const e of a.events) expect(e.answer).toBeNull();
    // Answer a pay claim with "accept": labour goes up 6%; left, it doesn't.
    for (let seed = 1; seed <= 20; seed++) {
      const s = new GrowSim(seed);
      while (!s.done && !(s.openEvent()?.kind === 'pay')) s.command({ c: 'next' });
      if (s.done) continue;
      const e = s.openEvent()!, base = s.labourPerMove;
      expect(s.command({ c: 'answer', event: s.events.indexOf(e), key: 'nope' })).toMatch(/no such/);
      s.command({ c: 'answer', event: s.events.indexOf(e), key: 'accept' });
      s.command({ c: 'next' });
      expect(s.labourPerMove).toBeCloseTo(base * 1.06, 9);
      expect(s.command({ c: 'answer', event: s.events.indexOf(e), key: 'refuse' })).toMatch(/closed/);
      return;
    }
    throw new Error('no pay claim in 20 seeds');
  });
  it('a breakdown left to the default takes a crane out for the month', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = new GrowSim(seed);
      while (!s.done && !(s.openEvent()?.kind === 'breakdown')) s.command({ c: 'next' });
      if (s.done) continue;
      const have = s.kit().cranes + s.kit().used;
      s.command({ c: 'next' }); // default: normal parts
      expect(s.kit(s.m - 1).cranes + s.kit(s.m - 1).used).toBe(have - 1);
      expect(s.kit().cranes + s.kit().used).toBe(have);
      return;
    }
    throw new Error('no breakdown in 20 seeds');
  });
  it('reefers: plugs earn by the day; short of plugs, reefers are turned away; a third rack needs the substation', () => {
    const s = new GrowSim(1);
    expect(plugsOf(s.kit())).toBe(REEFER.rackPlugs);
    const l = s.load();
    expect(l.plugsNeed).toBeGreaterThan(0);
    expect(l.reeferShort).toBe(0);
    s.command({ c: 'next' });
    const r = s.history[1].money!.rev.find((x) => x.unit === 'plug-days')!;
    expect(r.amount).toBeCloseTo((l.plugsNeed * 30.4 * REEFER.perDay) / 1e6, 6);
    // Too few plugs: short, and capped revenue (must fail if plugs were unlimited).
    const few = s.load(s.active(), s.m, { ...s.kit(), racks: 0 });
    expect(few.reeferShort).toBe(1);
    expect(s.command({ c: 'order', kind: 'reefer' })).toBeNull(); // rack 2
    expect(s.command({ c: 'order', kind: 'reefer' })).toMatch(/substation/);
    expect(s.command({ c: 'order', kind: 'power' })).toBeNull();
    expect(s.command({ c: 'order', kind: 'reefer' })).toBeNull(); // rack 3, power on order
    expect(plugsOf({ racks: 3, power: false })).toBe(2 * REEFER.rackPlugs);
    expect(plugsOf({ racks: 3, power: true })).toBe(3 * REEFER.rackPlugs);
  });
  it('a ship squeezed out by a priority ship still gets worked: every forecast stays finite', () => {
    for (let seed = 1; seed <= 30; seed++) { const s = chaos(seed); for (const f of s.done ? [] : s.forecast()) expect(Number.isFinite(f.quay)).toBe(true); }
  });
  it('priority: a co-funding line\'s ship gets her cranes first in an overlap (must fail without priority)', () => {
    const s = new GrowSim(1);
    const svc = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, loa: 350 }));
    const base = svc.map(() => ({ c: 4, perCrane: 25, moves: 4000 }));
    const plain = s.week(svc, base, 4), i = plain.windows.findIndex((x) => x.granted < 4 - 1e-6);
    expect(i).toBeGreaterThanOrEqual(0);
    const prio = s.week(svc, base, 4, svc.map((_, j) => j === i));
    expect(prio.windows[i].granted).toBeCloseTo(4, 6);
    const others = (w: typeof plain) => w.windows.reduce((a, x, j) => a + (j === i ? 0 : x.granted), 0);
    expect(others(prio)).toBeLessThanOrEqual(others(plain) + 1e-9);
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
  it('money forecast: next month matches what happens when nothing unforeseen does (must fail if costs or revenue were left out)', () => {
    for (const seed of [1, 2, 3]) {
      const s = new GrowSim(seed);
      s.command({ c: 'order', kind: 'tractor' }); s.command({ c: 'order', kind: 'reefer' });
      for (let m = 0; m < 2; m++) { // no events, no slump, no tender in the first months
        const f = s.moneyForecast(true)[1];
        s.command({ c: 'next' });
        const h = s.history[s.history.length - 1], rev = h.money!.rev.reduce((a, r) => a + r.amount, 0);
        expect(f.rev).toBeCloseTo(rev, 9);
        expect(f.cost).toBeCloseTo(rev - h.profit, 9);
        expect(f.cash).toBeCloseTo(s.cash, 9);
      }
    }
    const f = runPlanner(4).moneyForecast(); expect(f.length).toBe(1); // nothing left to forecast at the end
  });
  it('playback: a week of the month just played; one ship per berth, never more cranes than there are, everyone worked', () => {
    for (const seed of [1, 5, 9]) {
      const s = runSharp(seed), chaosRun = chaos(seed);
      for (const sim of [s, chaosRun]) {
        const p = sim.played!;
        expect(p.m).toBe(MONTHS - 1);
        const fr = playWeek(p);
        expect(fr.length).toBe(168);
        expect(playWeek(p)).toEqual(fr); // deterministic
        for (const f of fr) {
          for (const b of [0, 1]) expect(f.ships.filter((x) => ['moor', 'work', 'unmoor'].includes(x.phase) && p.ships[x.i].berth === b).length).toBeLessThanOrEqual(1);
          expect(f.ships.reduce((a, x) => a + x.cranes, 0)).toBeLessThanOrEqual(p.have + 1e-9);
          for (const x of f.ships) { expect(x.left).toBeGreaterThanOrEqual(0); expect(x.cranes).toBeLessThanOrEqual(p.ships[x.i].c + 1e-9); if (f.storm) expect(x.cranes).toBe(0); }
        }
      }
    }
    // The start terminal: no clashes, so nobody waits at anchor, and every ship gets her cranes.
    const s = new GrowSim(1); s.command({ c: 'next' });
    const fr = playWeek(s.played!);
    for (const f of fr) for (const x of f.ships) { expect(x.waited).toBe(0); if (x.phase === 'work') expect(x.cranes).toBeCloseTo(s.played!.ships[x.i].c, 9); }
    expect(s.played!.sat.length).toBe(3);
  });
  it('playback: a ship whose berth is taken waits at anchor (must fail if berths could hold two ships)', () => {
    const s = new GrowSim(1); s.command({ c: 'next' });
    const p = { ...s.played!, ships: s.played!.ships.map((x) => ({ ...x, berth: 0 as const, start: 0 })) };
    const fr = playWeek(p);
    expect(fr.some((f) => f.ships.some((x) => x.phase === 'anchor' && x.waited > 0))).toBe(true);
  });
});
