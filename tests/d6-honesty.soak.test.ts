import { describe, expect, test } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { forecastPlans, lastBox } from '../src/sim/quay/forecast';

/**
 * Step D, D6: each ship's "last box" forecast an hour out stays honest with two ships at once, and after a crane
 * changes berth mid-ship. Two ships, three cranes each ('two-ships'); then the same with STS3 handed to berth 2 at
 * 01:00 or 01:30. Samples taken before a breakdown or a hand-over (a surprise no forecast could know) are left out.
 * - Two ships at once: the step B band (median |error| ≤ 7 min, ≥ 85% within 15, mean within ±4).
 * - After a hand-over, at the berth that gained the crane: ≥ 85% within 15, mean within +10 / −4. Measured 2026-12-27:
 *   +6 to +8 min pessimistic (BACKLOG); the band is wider on purpose, so a worse drift still fails.
 */
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Forecast errors (min, + = pessimistic) an hour before each ship's last box: [clean, after a hand-over]. */
function errors(handAt?: number): [number[], number[]] {
  const clean: number[] = [], after: number[] = [];
  const base = scenarioById('two-ships');
  for (const seed of SEEDS) {
    const s = createSim(handAt ? { ...base, handovers: [{ crane: 2, to: 1, at: handAt }] } : base, seed);
    const fc = new Map<number, { t: number; f: number }[]>();
    const changes: number[] = [];
    const berthOf = s.cranes.map((c) => c.berth);
    while (s.t < 12 * 3600) {
      const down = s.cranes.map((c) => c.downUntil >= 0);
      s.step();
      s.cranes.forEach((c, k) => { if (c.berth !== berthOf[k]) { changes.push(s.t); berthOf[k] = c.berth; } if (!down[k] && c.downUntil >= 0) changes.push(s.t); });
      if (s.tick % 120 === 0) for (const b of s.berths) {
        const c = s.calls[b.call];
        if (c?.status !== 'working') continue;
        const f = s.inBerth(b.id, () => lastBox(forecastPlans(s)));
        if (!fc.has(c.id)) fc.set(c.id, []);
        fc.get(c.id)!.push({ t: s.t, f });
      }
    }
    for (const c of s.calls) {
      const last = c.tLastMove, p = fc.get(c.id)?.find((x) => x.t >= last - 3600);
      if (c.status === 'working' || last < 0 || !p || p.t > last - 3000 || !Number.isFinite(p.f)) continue;
      if (changes.some((t) => t > p.t && t <= last)) continue;
      (changes.some((t) => t > c.tFirstMove && t <= p.t) ? after : clean).push((p.f - last) / 60);
    }
  }
  return [clean, after];
}

describe('D6: forecast honesty per ship, two berths', () => {
  test('two ships at once: the step B band', { timeout: 600_000 }, () => {
    const [e] = errors();
    const a = e.map(Math.abs);
    expect(e.length).toBeGreaterThanOrEqual(30);
    expect(median(a)).toBeLessThanOrEqual(7);
    expect(a.filter((x) => x <= 15).length / a.length).toBeGreaterThanOrEqual(0.85);
    expect(Math.abs(mean(e))).toBeLessThanOrEqual(4);
  });
  test('after a crane changes berth mid-ship', { timeout: 900_000 }, () => {
    const after = [...errors(3600)[1], ...errors(5400)[1]];
    const a = after.map(Math.abs);
    expect(after.length).toBeGreaterThanOrEqual(15);
    expect(a.filter((x) => x <= 15).length / a.length).toBeGreaterThanOrEqual(0.85);
    expect(mean(after)).toBeLessThanOrEqual(10);
    expect(mean(after)).toBeGreaterThanOrEqual(-4);
  });
});
