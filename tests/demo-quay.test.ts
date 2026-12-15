import { describe, expect, it } from 'vitest';
import { QuaySim, GAP, N_BAYS, WINDOW_END, START } from '../demos/quay/sim';

/** A bot that plays the night well: the reference for "good play makes the window". */
function smart(s: QuaySim, check?: () => void): void {
  s.command({ c: 'place', crane: 0, bay: 5, index: 5 });
  s.command({ c: 'feed', crane: 1 });
  while (!s.done) {
    s.step(); check?.();
    const ask = s.bays.find((b) => b.restow?.state === 'asked'); if (ask) s.command({ c: 'restow', bay: ask.i, accept: false });
    for (const c of s.cranes) if (c.state === 'wait' && c.cause === 'late' && c.queue.length > 1) s.command({ c: 'place', crane: c.id, bay: c.queue[0], index: 1 });
    if (s.cranes[1].state === 'down' && !s.sts3Called) s.command({ c: 'callSTS3' });
    // Blocked for a while: give the bay to the crane in the way (what the driver's radio call suggests).
    for (const c of s.cranes) if (c.blockedBy >= 0 && s.t - c.blockedSince > 200 && c.queue.length) {
      const by = s.cranes[c.blockedBy]; s.command({ c: 'place', crane: by.id, bay: c.queue[0], index: by.queue.length });
    }
    const c3 = s.cranes[2], c2 = s.cranes[1];
    if (c3.state === 'idle' && c3.queue.length === 0 && c2.queue.length > 1) s.command({ c: 'go', crane: 2, bay: c2.queue[c2.queue.length - 1] });
  }
}
function invariants(s: QuaySim): void {
  const here = s.cranes.filter((c) => c.state !== 'away');
  for (let k = 1; k < here.length; k++) expect(here[k].pos - here[k - 1].pos).toBeGreaterThanOrEqual(GAP - 1e-6);
  for (const b of s.bays) for (const t of b.tasks) expect(t.n).toBeGreaterThanOrEqual(0);
}

describe('quay supervisor demo', () => {
  it('is deterministic from a seed and its command log', () => {
    const a = new QuaySim(7), b = new QuaySim(7);
    smart(a);
    for (const e of a.log) { while (b.t < e.t) b.step(); expect(b.command(e.cmd)).toBeNull(); }
    while (!b.done) b.step();
    expect(b.sailed).toBe(a.sailed);
    expect(b.score()).toEqual(a.score());
  });
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`seed ${seed}: every move done, rail order kept, good play beats doing nothing`, () => {
      const none = new QuaySim(seed);
      while (!none.done) { none.step(); if (none.t % 30 === 0) invariants(none); }
      const good = new QuaySim(seed);
      smart(good, () => { if (good.t % 30 === 0) invariants(good); });
      for (const s of [none, good]) for (let i = 0; i < N_BAYS; i++) expect(s.remaining(i)).toBe(0);
      expect(good.sailed).toBeLessThan(none.sailed);
      expect(good.score().total).toBeGreaterThan(none.score().total);
      expect(none.sailed).toBeGreaterThan(WINDOW_END); // doing nothing misses the window
    });
  }
  it('good play can make the window', () => {
    const made = [1, 2, 3, 4, 5].filter((seed) => { const s = new QuaySim(seed); smart(s); return s.sailed <= WINDOW_END; });
    expect(made.length).toBeGreaterThanOrEqual(4);
  });
  it('refuses impossible commands', () => {
    const s = new QuaySim(1);
    expect(s.command({ c: 'go', crane: 2, bay: 3 })).toMatch(/Call STS3 over first/);
    expect(s.command({ c: 'restow', bay: 3, accept: true })).toMatch(/No restow/);
  });
  it('STS3 can be booked early and given a bay before it arrives', () => {
    const s = new QuaySim(2);
    expect(s.command({ c: 'callSTS3' })).toBeNull(); // 22:00: booked, leaves berth 2 at 23:30
    const c3 = s.cranes[2];
    expect(c3.arriveAt).toBe(START + 120 * 60);
    expect(s.command({ c: 'place', crane: 2, bay: 9, index: 0 })).toBeNull();
    expect(s.cranes[1].queue).not.toContain(9);
    expect(s.plan(c3)[0].start).toBe(c3.arriveAt); // planned from its arrival
    s.run(110 * 60);
    expect(s.remaining(9)).toBe(s.bays[9].total); // nobody works it while STS3 is away
    s.run(60 * 60);
    expect(s.remaining(9)).toBeLessThan(s.bays[9].total); // STS3 started on it after arriving
    while (!s.done) s.step();
    for (let i = 0; i < N_BAYS; i++) expect(s.remaining(i)).toBe(0);
  });
  it('the bay a crane is working starts now in its plan', () => {
    const s = new QuaySim(1);
    s.run(15 * 60);
    const c = s.cranes[0];
    expect(Math.abs(c.pos - c.queue[0])).toBeLessThan(0.01);
    expect(s.plan(c)[0].start).toBe(s.t);
  });
});
