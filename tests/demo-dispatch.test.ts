import { describe, expect, it } from 'vitest';
import { DispatchSim, N_TRACTORS, runHandsOff, runLongCraneRule, balance } from '../demos/dispatch/sim';

function invariants(s: DispatchSim): void {
  expect(s.tractors.length).toBe(N_TRACTORS);
  for (const c of s.cranes) expect(c.done).toBeLessThanOrEqual(c.jobs.length);
  // A tractor under a crane is the one the crane is serving; one crane serves at most one tractor.
  for (const c of s.cranes) if (c.serving >= 0) expect(s.tractors[c.serving].state).toBe('underCrane');
  for (const tr of s.tractors) if (tr.state === 'underCrane') expect(s.cranes[tr.at.i].serving).toBe(tr.id);
  // A load box is claimed by exactly the tractor fetching or carrying it.
  for (const c of s.cranes) c.jobs.forEach((j, i) => { if (j.by >= 0) { const t = s.tractors[j.by]; expect(t.job).toEqual([c.id, i]); } });
  for (const tr of s.tractors) if (tr.job) expect(s.cranes[tr.job[0]].jobs[tr.job[1]].by).toBe(tr.id);
  // Reach stacker queues hold only tractors waiting at that block.
  for (const r of s.rs) for (const id of r.q) { expect(s.tractors[id].state).toBe('blockQ'); expect(s.tractors[id].at).toEqual({ k: 'block', i: r.block }); }
  // Broken-down tractors carry nothing and belong to no crane.
  for (const tr of s.tractors) if (tr.state === 'down') { expect(tr.loaded).toBe(false); expect(tr.crane).toBe(-1); }
}

/** A busy, careless dispatcher: reassigns a random tractor to a random place every few minutes. */
function chaos(seed: number, check: (s: DispatchSim) => void): DispatchSim {
  const s = new DispatchSim(seed);
  let r = seed * 9301 + 49297;
  const rnd = (n: number) => { r = (r * 9301 + 49297) % 233280; return Math.floor((r / 233280) * n); };
  while (!s.done) {
    s.step();
    if (s.t % 97 === 0) s.command({ c: 'assign', tr: rnd(N_TRACTORS), crane: rnd(4) - 1 });
    if (s.t % 600 === 0) balance(s);
    // Keep at least something on every open crane so the ship finishes.
    if (s.t % 1800 === 0) for (const c of s.cranes) if (c.state !== 'done' && !s.assigned(c.id).length) s.command({ c: 'shift', from: -1, to: c.id });
    // Every open call can be answered (regression: repeated calls once shared an id and the answer went to the old one).
    for (const c of s.calls) if (!c.answered) expect(s.command({ c: 'answer', call: c.id, option: c.options[rnd(c.options.length)].id })).toBeNull();
    check(s);
  }
  return s;
}

describe('tractor dispatcher demo', () => {
  it('is deterministic from a seed and its command log', () => {
    const a = runLongCraneRule(5), b = new DispatchSim(5);
    for (const e of a.log) { while (b.t < e.t) b.step(); expect(b.command(e.cmd)).toBeNull(); }
    while (!b.done) b.step();
    expect(b.lastBox).toBe(a.lastBox);
    expect(b.score()).toEqual(a.score());
  });
  for (let seed = 1; seed <= 30; seed++) {
    it(`seed ${seed}: the ship finishes hands off and with the long-crane rule`, () => {
      expect(runHandsOff(seed).lastBox).toBeGreaterThan(0);
      expect(runLongCraneRule(seed).lastBox).toBeGreaterThan(0);
    });
  }
  for (let seed = 1; seed <= 8; seed++) {
    it(`seed ${seed}: invariants hold under a careless dispatcher, and the ship still finishes`, () => {
      const s = chaos(seed, invariants);
      expect(s.lastBox).toBeGreaterThan(0);
    });
  }
  it('call ids are unique, so a repeated call can be answered', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const s = new DispatchSim(seed);
      while (!s.done) { s.step(); for (const c of s.calls) if (!c.answered) expect(s.command({ c: 'answer', call: c.id, option: c.options[0].id })).toBeNull(); }
      expect(new Set(s.calls.map((c) => c.id)).size).toBe(s.calls.length);
      expect(s.lastBox).toBeGreaterThan(0);
    }
  });
  it('the long-crane rule beats hands off on most seeds (so dispatching matters)', () => {
    let wins = 0;
    for (let seed = 1; seed <= 12; seed++) if (runLongCraneRule(seed).lastBox < runHandsOff(seed).lastBox) wins++;
    expect(wins).toBeGreaterThanOrEqual(9);
  });
  it('hands off misses the tide on most seeds (the puzzle is real)', () => {
    let late = 0;
    for (let seed = 1; seed <= 12; seed++) if (runHandsOff(seed).score().late > 0) late++;
    expect(late).toBeGreaterThanOrEqual(7);
  });
});
