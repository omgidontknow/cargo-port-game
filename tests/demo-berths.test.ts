import { describe, expect, it } from 'vitest';
import { BerthSim, GAP, RAIL_W, RAIL_E, SHORT_MAX } from '../demos/berths/sim';

type Policy = 'none' | 'cross' | 'ot';
/** Three plans for the night: do nothing, cross STS2 to Kestrel and back, or call the overtime gang for STS4. */
function play(seed: number, pol: Policy, check?: (s: BerthSim) => void): BerthSim {
  const s = new BerthSim(seed);
  if (pol === 'cross') expect(s.command({ c: 'move', crane: 1 })).toBeFalsy();
  if (pol === 'ot') { expect(s.command({ c: 'callOT' })).toBeFalsy(); expect(s.command({ c: 'man', crane: 3 })).toBeFalsy(); }
  let back = false;
  while (!s.done) {
    s.step(); check?.(s);
    if (pol !== 'none' && s.ships[1].doneAt && !back) {
      back = true;
      if (pol === 'cross') s.command({ c: 'move', crane: 1 });
      if (pol === 'ot') { s.command({ c: 'standDown', crane: 3 }); s.command({ c: 'releaseOT' }); s.command({ c: 'move', crane: 2 }); }
    }
  }
  return s;
}
/** Cranes share one rail: order kept, gap kept, on the rail, never two on one bay. */
function rail(s: BerthSim): void {
  const cs = s.cranes;
  for (let k = 0; k < cs.length; k++) {
    expect(cs[k].pos).toBeGreaterThanOrEqual(RAIL_W - 1e-6);
    expect(cs[k].pos).toBeLessThanOrEqual(RAIL_E + 1e-6);
    if (k) expect(cs[k].pos - cs[k - 1].pos).toBeGreaterThanOrEqual(GAP - 1e-6);
  }
  const working = cs.filter((c) => c.work).map((c) => c.work!.bay);
  expect(new Set(working).size).toBe(working.length);
  // A crane only works its own berth's ship.
  for (const c of cs) if (c.work) expect(s.ships[s.bays[c.work.bay].ship].berth).toBe(c.berth);
  // Never more cranes working than gangs on shift.
  expect(cs.filter((c) => c.berth).length).toBeLessThanOrEqual(s.gangs());
}

describe('shift manager demo (berths)', () => {
  it('keeps the rail rules on every plan', () => {
    for (const pol of ['none', 'cross', 'ot'] as Policy[]) for (const seed of [1, 2, 3]) play(seed, pol, rail);
  });
  it('every plan finishes, and every box is moved unless a ship misses its tide', () => {
    for (const pol of ['none', 'cross', 'ot'] as Policy[]) for (const seed of [1, 2, 3, 4, 5]) {
      const s = play(seed, pol);
      expect(s.done).toBe(true);
      expect(s.ships[0].sailed).toBeGreaterThan(0);
      expect(s.ships[1].sailed).toBeGreaterThan(0);
      expect(s.movesLeft(0)).toBe(0);
      if (!s.ships[1].missedTide) expect(s.movesLeft(1)).toBe(0);
    }
  });
  it('is deterministic from the seed and command log', () => {
    const a = play(7, 'cross'), b = play(7, 'cross');
    expect(a.score()).toEqual(b.score());
    expect(a.radio.map((r) => r.text)).toEqual(b.radio.map((r) => r.text));
  });
  it('the decision matters: doing nothing misses the tide, helping Kestrel makes it', () => {
    let noneMissed = 0, crossMade = 0, otMade = 0;
    const seeds = [1, 2, 3, 4, 5, 6];
    for (const seed of seeds) {
      if (play(seed, 'none').ships[1].missedTide) noneMissed++;
      if (!play(seed, 'cross').ships[1].missedTide) crossMade++;
      if (!play(seed, 'ot').ships[1].missedTide) otMade++;
    }
    expect(noneMissed).toBeGreaterThanOrEqual(5);
    expect(crossMade + otMade).toBeGreaterThanOrEqual(8);
  });
  it('crossing costs the Star, overtime costs money: no free plan', () => {
    let crossStar = 0, otStar = 0, otH = 0;
    for (const seed of [1, 2, 3, 4]) {
      const c = play(seed, 'cross').score(), o = play(seed, 'ot').score();
      crossStar += c.starLate; otStar += o.starLate; otH += o.otH;
      expect(c.otH).toBe(0);
    }
    expect(otH).toBeGreaterThanOrEqual(16);
    expect(crossStar).toBeGreaterThan(otStar);
  });
  it('refuses what a real rail would not allow', () => {
    const s = new BerthSim(3);
    expect(s.command({ c: 'move', crane: 0 })).toBeTruthy(); // STS1 is boxed in by STS2
    expect(s.command({ c: 'man', crane: 3 })).toBeTruthy(); // no free gang
    expect(s.command({ c: 'releaseOT' })).toBeTruthy(); // no overtime gang called
    const t = new BerthSim(3);
    expect(t.command({ c: 'standDown', crane: 2 })).toBeFalsy(); // STS3 is the line's end on berth 2…
    expect(t.command({ c: 'man', crane: 3 })).toBeTruthy(); // …but parked, it sits between STS4 and the berth
    expect(s.command({ c: 'standDown', crane: 0 })).toBeFalsy(); // STS1 parks at the west end
    expect(s.command({ c: 'man', crane: 3 })).toBeFalsy(); // its gang walks to STS4
  });
  it('what-if previews agree with what then happens (roughly)', () => {
    const s = new BerthSim(2);
    for (let k = 0; k < 600; k++) s.step();
    const w = s.whatIf([{ crane: 1, berth: 2 }]);
    s.command({ c: 'move', crane: 1 });
    while (!s.ships[1].doneAt && !s.done) s.step();
    expect(Math.abs(s.ships[1].doneAt + 20 * 60 - w.kes)).toBeLessThan(45 * 60);
  });
  it('the line sails Kestrel short on the tide only within its rule, and Arno is not held up by it', () => {
    let shorts = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = new BerthSim(seed);
      let moved = false;
      while (!s.done) {
        s.step();
        if (!moved && s.t >= 22 * 3600 + 100 * 60) { moved = true; s.command({ c: 'move', crane: 1 }); } // a late crossing
      }
      const k = s.ships[1], sc = s.score();
      if (k.shortShipped) {
        shorts++;
        expect(k.shortShipped).toBeLessThanOrEqual(SHORT_MAX);
        expect(k.missedTide).toBe(false);
        expect(k.sailed).toBeLessThanOrEqual(k.deadline + 5 * 60); // the move in hand may land a minute or two late
        expect(['B', 'C']).toContain(sc.grades.kestrel);
        expect(s.offBerth(k.sailed)).toBeLessThan(k.deadline + 3600);
        expect(s.bays.every((b) => b.dis === 0 && b.load >= 0)).toBe(true);
      }
      if (k.missedTide) expect(k.shortShipped).toBe(0);
    }
    expect(shorts).toBeGreaterThanOrEqual(2);
  });
});
