import { describe, expect, it } from 'vitest';
import { ContractSim, ASK, EXISTING, WEEKS, GANGS, NET_MPH, playWeek, runYes, runPlanner, weeksBy, stayOf, type Terms } from '../demos/contracts/sim';

/** A careless negotiator: random offers, random weekly choices. */
function chaos(seed: number): ContractSim {
  const s = new ContractSim(seed);
  let r = seed * 9301 + 49297;
  const rnd = (n: number) => { r = (r * 9301 + 49297) % 233280; return Math.floor((r / 233280) * n); };
  while (s.phase === 'talk') s.command({ c: 'offer', terms: { window: rnd(84) * 2, cranes: 2 + rnd(3), price: 70 + rnd(21) * 2, penalty: rnd(21) } });
  while (s.phase === 'run') { s.command({ c: 'week', overtime: rnd(2) === 0, first: rnd(2) === 0 }); invariants(s); }
  return s;
}
function invariants(s: ContractSim): void {
  expect(s.rating).toBeGreaterThanOrEqual(0); expect(s.rating).toBeLessThanOrEqual(100);
  expect(s.weeks.length).toBeLessThanOrEqual(WEEKS);
  for (const w of s.weeks) {
    for (const c of w.calls) { expect(c.berthed).toBeGreaterThanOrEqual(c.arrive); expect(c.done).toBeGreaterThan(c.berthed); }
    expect(w.penalty).toBeGreaterThanOrEqual(0); expect(w.goodwill).toBeGreaterThanOrEqual(0);
  }
}

describe('contracts demo', () => {
  it('is deterministic from a seed and its command log', () => {
    const a = chaos(6), b = new ContractSim(6);
    for (const c of a.log) expect(b.command(c)).toBeNull();
    expect(b.score()).toEqual(a.score());
    expect(b.chat).toEqual(a.chat);
  });
  it('a careless negotiator keeps every invariant, and every deal runs the full twelve weeks', () => {
    for (let seed = 1; seed <= 12; seed++) { const s = chaos(seed); expect(['done', 'walked']).toContain(s.phase); if (s.phase === 'done') expect(s.weeks.length).toBe(WEEKS); }
  });
  it('one ship at a berth at a time, and never more gangs than there are (plus the overtime gang)', () => {
    for (const ot of [false, true]) for (const first of [false, true]) {
      const t: Terms = { ...ASK, cranes: 4 };
      const calls = playWeek(t, [0, 6, -4, 10, 0, 3, -2], ot, first).calls;
      const berth = [...EXISTING.map((c) => c.berth), 0];
      for (let i = 0; i < calls.length; i++) for (let j = i + 1; j < calls.length; j++) if (berth[i] === berth[j]) {
        const a = calls[i], b = calls[j];
        expect(a.done <= b.berthed || b.done <= a.berthed).toBe(true);
      }
      // Total moves a week can't beat the gangs: (5 + overtime) gangs × 25 an hour over the hours worked.
      const moves = EXISTING.reduce((x, c) => x + c.moves, 0) + 1400;
      const hours = Math.max(...calls.map((c) => c.done));
      expect(moves).toBeLessThanOrEqual((GANGS + (ot ? 1 : 0)) * NET_MPH * hours);
    }
  });
  it('rejects bad offers and talk after the deal', () => {
    const s = new ContractSim(2);
    expect(s.command({ c: 'offer', terms: { ...ASK, cranes: 6 } })).toMatch(/outside/);
    expect(s.command({ c: 'offer', terms: { ...ASK, price: 200 } })).toMatch(/outside/);
    expect(s.command({ c: 'week', overtime: false, first: false })).toMatch(/no contract/);
    expect(s.command({ c: 'accept' })).toBeNull();
    expect(s.command({ c: 'offer', terms: ASK })).toMatch(/over/);
  });
  it('the line accepts its own terms at once and walks after enough rounds of bad offers', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = new ContractSim(seed);
      expect(s.appeal(ASK).u).toBeGreaterThanOrEqual(s.bar());
      const t = new ContractSim(seed);
      for (let i = 0; i < 10 && t.phase === 'talk'; i++) t.command({ c: 'offer', terms: { window: 120, cranes: 2, price: 110, penalty: 0 } });
      expect(t.phase).toBe('walked');
      expect(t.round).toBe(t.maxRounds);
    }
  });
  it('saying yes lands her behind North Sea Express and pays penalties; the planner beats it; a better window beats both', () => {
    let better = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const y = runYes(seed), p = runPlanner(seed);
      expect(y.score().penalty).toBeGreaterThan(0);
      expect(p.score().total).toBeGreaterThan(y.score().total);
      // A few hours later than asked, with four cranes: still close to what they wanted.
      const s = new ContractSim(seed);
      let price = 90;
      while (s.phase === 'talk') { s.command({ c: 'offer', terms: { window: 40, cranes: 4, price, penalty: 12 } }); price = Math.max(76, price - 3); }
      weeksBy(s);
      if (s.score().total > p.score().total) better++;
    }
    expect(better).toBeGreaterThanOrEqual(7);
  });
  it('the guaranteed stay follows the cranes', () => {
    expect(stayOf({ ...ASK, cranes: 4 })).toBeLessThan(stayOf({ ...ASK, cranes: 2 }));
  });
});
