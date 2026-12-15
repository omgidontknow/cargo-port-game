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
    // The hatch-cover call: the option that finishes the ship soonest.
    if (s.coverCall) { const o = s.coverOptions().filter((x) => !x.blocked).sort((x, y) => s.shipForecast(x.cost) - s.shipForecast(y.cost))[0]; s.command({ c: 'cover', to: o.to }); }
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
  describe('tractor gangs', () => {
    /** The smart bot with gangs: sized by the work, a down crane's gang lent to STS3. */
    function gangBot(s: QuaySim): void {
      s.command({ c: 'gangs', on: true });
      s.command({ c: 'gang', crane: 0, d: -1 }); s.command({ c: 'gang', crane: 1, d: 1 });
      smart(s, () => {
        const g = s.gangs!, c3 = s.cranes[2];
        if (c3.state !== 'away' && c3.queue.length && g[2] < 3) { const from = g[1] > 2 ? 1 : 0; if (g[from] > 1) { s.command({ c: 'gang', crane: from, d: -1 }); s.command({ c: 'gang', crane: 2, d: 1 }); } }
      });
    }
    it('splits the tractors and keeps every one in one gang', () => {
      const s = new QuaySim(3);
      expect(s.command({ c: 'gang', crane: 0, d: 1 })).toMatch(/switch to gangs/);
      expect(s.command({ c: 'gangs', on: true })).toBeNull();
      expect(s.gangs!.reduce((a, x) => a + x, 0)).toBe(s.nTractors);
      expect(s.command({ c: 'gang', crane: 0, d: 1 })).toMatch(/No spare/);
      expect(s.command({ c: 'gang', crane: 2, d: -1 })).toMatch(/no tractors/);
      expect(s.command({ c: 'gang', crane: 0, d: -1 })).toBeNull();
      s.run(600);
      expect(s.tractors.filter((t) => t.gang === 0).length).toBe(s.gangs![0]);
      expect(s.tractors.filter((t) => t.gang === -1).length).toBe(1); // the spare waits in the yard
      expect(s.command({ c: 'gangs', on: false })).toBeNull();
      expect(s.tractors.every((t) => t.gang === -1)).toBe(true);
    });
    it('a gang only serves its own crane', () => {
      const s = new QuaySim(4);
      s.command({ c: 'gangs', on: true });
      for (let k = 0; k < 3000; k++) {
        s.step();
        for (const t of s.tractors) if (t.state !== 'free' && t.gang >= 0 && (t.state === 'toCrane' || t.state === 'atCrane')) {
          const own = s.cranes[t.gang];
          // Its bay is its own crane's, or one just moved away from it (then it heads back to the yard).
          if (own.queue.length) expect(own.queue[0] === t.bay || !s.cranes.some((c) => c.queue[0] === t.bay)).toBe(true);
        }
      }
    });
    for (const seed of [1, 2, 3]) it(`seed ${seed}: gangs finish the ship, deterministically`, () => {
      const a = new QuaySim(seed); gangBot(a);
      for (let i = 0; i < N_BAYS; i++) expect(a.remaining(i)).toBe(0);
      const b = new QuaySim(seed);
      for (const e of a.log) { while (b.t < e.t) b.step(); expect(b.command(e.cmd)).toBeNull(); }
      while (!b.done) b.step();
      expect(b.sailed).toBe(a.sailed);
    });
  });
  it('dev menu summons each call on demand, and replays from the log', () => {
    const s = new QuaySim(2);
    s.run(15 * 60); // before any scheduled call
    for (const ev of ['restow', 'late', 'slow', 'down', 'cover'] as const) expect(s.command({ c: 'dev', ev })).toBeNull();
    expect(s.bays.some((b) => b.restow?.state === 'asked')).toBe(true);
    expect(s.bays.some((b) => b.late)).toBe(true);
    expect(s.slowYard).not.toBeNull();
    expect(s.cranes.some((c) => c.state === 'down')).toBe(true);
    expect(s.command({ c: 'dev', ev: 'slow' })).toMatch(/already/);
    let asked = false;
    while (!s.done) { s.step(); if (s.coverCall) { asked = true; s.command({ c: 'cover', to: -1 }); } }
    expect(asked).toBe(true);
    for (let i = 0; i < N_BAYS; i++) expect(s.remaining(i)).toBe(0);
    const b = new QuaySim(2);
    for (const e of s.log) { while (b.t < e.t) b.step(); expect(b.command(e.cmd)).toBeNull(); }
    while (!b.done) b.step();
    expect(b.sailed).toBe(s.sailed);
  });
});

describe('quay demo: hatch cover clashes', () => {
  it('blocks landing the cover on a hatch next to another crane', () => {
    let blockedSeen = 0, cleanSeen = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = new QuaySim(seed);
      while (!s.done && s.t < START + 8 * 3600) {
        s.step();
        if (s.coverCall) {
          for (const o of s.coverOptions()) {
            if (o.to < 0) continue;
            const near = s.cranes.some((c) => c.id !== s.coverCall!.crane && c.state !== 'away' && Math.abs(c.pos - o.to) < GAP);
            expect(!!o.blocked).toBe(near);
            if (o.blocked) { blockedSeen++; expect(s.command({ c: 'cover', to: o.to })).toMatch(/Can't/); } else cleanSeen++;
          }
          s.command({ c: 'cover', to: -1 });
        }
        if (s.radio.length && s.bays.some((b) => b.restow?.state === 'asked')) for (const b of s.bays) if (b.restow?.state === 'asked') s.command({ c: 'restow', bay: b.i, accept: false });
      }
    }
    expect(cleanSeen + blockedSeen).toBeGreaterThan(0);
  });
});

describe('quay demo: pooled, long crane fed first', () => {
  const run = (seed: number, f?: (s: QuaySim) => void) => { const s = new QuaySim(seed); f?.(s); while (!s.done && s.t < START + 9 * 3600) s.step(); return s; };
  it('feeds the long crane first, and your pick overrides it', () => {
    const s = new QuaySim(3);
    while (s.t < START + 30 * 60) s.step();
    const long = s.cranes.filter((c) => c.state !== 'away' && c.state !== 'down' && c.queue.length).reduce((a, c) => (s.forecast(c) > s.forecast(a) ? c : a));
    expect(s.fedId()).toBeGreaterThanOrEqual(0);
    expect(s.forecast(s.cranes[s.fedId()])).toBeGreaterThanOrEqual(s.forecast(long) - 180);
    const other = s.cranes.find((c) => c.id !== s.fedId() && c.state !== 'away')!;
    s.command({ c: 'feed', crane: other.id });
    expect(s.fedId()).toBe(other.id);
    s.command({ c: 'feed', crane: other.id }); // hand back
    expect(s.fedId()).toBe(s.autoFed);
    s.command({ c: 'autoLong', on: false });
    expect(s.fedId()).toBe(-1);
  });
  it('is deterministic and finishes', () => {
    const a = run(5), b = run(5);
    expect(a.t).toBe(b.t); expect(a.radio.length).toBe(b.radio.length);
    expect(a.done).toBe(true);
  });
  it('does no worse on average than the even split', () => {
    let auto = 0, even = 0;
    for (let seed = 1; seed <= 8; seed++) { auto += run(seed).t; even += run(seed, (s) => s.command({ c: 'autoLong', on: false })).t; }
    console.log('mean finish (min after start): auto', Math.round((auto / 8 - START) / 60), 'even', Math.round((even / 8 - START) / 60));
    expect(auto).toBeLessThanOrEqual(even + 8 * 120);
  });
});
