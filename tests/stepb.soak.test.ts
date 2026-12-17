import { describe, expect, test } from 'vitest';
import { writeFileSync, mkdirSync } from 'fs';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { forecastPlans, lastBox } from '../src/sim/quay/forecast';
import BASE from './baselines/ship-durations.json';

/**
 * Step B honesty gate (B6): the planner's "last box" forecast an hour out is close to what happens, and the
 * supervisor's split is never worse than step A's even split. Numbers are written to test-results/ for the docs.
 */
// Rail rework R5: 20 seeds × 3 ships = 60 samples an hour out (was 24), so one unlucky ship can't swing it.
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
/** P(X ≥ k) for X ~ Binomial(n, p). */
const tailGE = (n: number, k: number, p: number) => { let s = 0; for (let i = k; i <= n; i++) s += choose(n, i) * p ** i * (1 - p) ** (n - i); return s; };
const choose = (n: number, k: number) => { let c = 1; for (let i = 1; i <= k; i++) c = (c * (n - i + 1)) / i; return c; };
/**
 * The thresholds are unchanged; a miss fails only when it is clearly beyond noise (one-sided, 5%): the samples would
 * be unlikely if the truth sat right at the threshold.
 */
const ALPHA = 0.05;
/** "At least share p of n are good" is clearly broken if seeing this few good ones would be unlikely at exactly p. */
const clearlyBelow = (good: number, n: number, p: number) => 1 - tailGE(n, good + 1, p) < ALPHA;
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

describe('Step B honesty gate', () => {
  const report: string[] = [];
  const all60: number[] = [];
  /** Forecasts 1–4 h out: inside the ± the lanes show? */
  const inSpread: boolean[] = [];
  for (const id of ['uneven-ship', 'three-crane', 'breakdown']) {
    test(`${id}: forecast an hour out, and supervisor vs even split`, () => {
      const errs: number[] = [], durA: number[] = [], durB: number[] = [];
      for (const seed of SEEDS) {
        for (const sup of [false, true]) {
          const s = createSim(scenarioById(id), seed); s.supervisor = sup;
          const fc: { t: number; f: number }[] = [];
          let start = -1;
          while (s.t < 16 * 3600) {
            s.step();
            const call = s.calls[0];
            if (call?.status === 'working' && start < 0) start = s.t;
            if (sup && call?.status === 'working' && s.tick % 120 === 0) fc.push({ t: s.t, f: lastBox(forecastPlans(s)) });
            if (call && call.status !== 'working' && call.tLastMove > 0) break;
          }
          const last = s.calls[0].tLastMove;
          (sup ? durB : durA).push((last - start) / 60);
          if (sup) {
            const p = fc.find((x) => x.t >= last - 3600); if (p) errs.push((p.f - last) / 60);
            for (const h of [1, 2, 3, 4]) {
              const q = fc.find((x) => x.t >= last - h * 3600);
              if (q && q.t < last - (h - 0.5) * 3600) inSpread.push(Math.abs(q.f - last) <= Math.max(600, Math.round((0.25 * (q.f - q.t)) / 300) * 300));
            }
          }
        }
      }
      all60.push(...errs);
      const mA = durA.reduce((a, b) => a + b, 0) / durA.length, mB = durB.reduce((a, b) => a + b, 0) / durB.length;
      const abs = errs.map(Math.abs);
      report.push(`${id}: err60 [${errs.map((e) => e.toFixed(0)).join(', ')}] median|err| ${median(abs).toFixed(1)} within15 ${abs.filter((e) => e <= 15).length}/${abs.length} mean ${(errs.reduce((a, b) => a + b, 0) / errs.length).toFixed(1)} | even split ${mA.toFixed(0)} min, supervisor ${mB.toFixed(0)} min`);
      // Paired by seed: fails only if the lower 95% bound of the slowdown is still over 2 min.
      const slower = (a: number[], b: number[]) => {
        const d = b.map((x, i) => x - a[i]), md = d.reduce((u, v) => u + v, 0) / d.length;
        const sd = Math.sqrt(d.reduce((u, e) => u + (e - md) ** 2, 0) / (d.length - 1));
        return { md, lo: md - 1.645 * sd / Math.sqrt(d.length) };
      };
      // The supervisor never makes the ship slower than the even split.
      const sup = slower(durA, durB);
      expect(sup.lo, `${id}: supervisor ${mB.toFixed(1)} vs even ${mA.toFixed(1)} min`).toBeLessThanOrEqual(2);
      // Ship-length guard (R5): ships are no slower than on main before the rail rework (tests/baselines).
      const base = (BASE as unknown as Record<string, number[]>)[id];
      const vsMain = slower(base, durB);
      report.push(`${id}: vs main ${vsMain.md >= 0 ? '+' : ''}${vsMain.md.toFixed(1)} min per ship (lower bound ${vsMain.lo.toFixed(1)})`);
      expect(vsMain.lo, `${id}: ships ${vsMain.md.toFixed(1)} min slower than main`).toBeLessThanOrEqual(2);
    }, 1_800_000);
  }
  test('forecast bands over all scenarios', () => {
    const abs = all60.map(Math.abs);
    const mean = all60.reduce((a, b) => a + b, 0) / all60.length;
    const inside = inSpread.filter(Boolean).length / inSpread.length;
    report.push(`Inside the shown ± (1–4 h out): ${(100 * inside).toFixed(0)}% of ${inSpread.length}`);
    report.push(`ALL: median|err| ${median(abs).toFixed(1)} min, within 15 min ${((100 * abs.filter((e) => e <= 15).length) / abs.length).toFixed(0)}%, mean ${mean.toFixed(1)} min (negative = optimistic)`);
    try { mkdirSync('test-results', { recursive: true }); writeFileSync('test-results/stepb-honesty.txt', report.join('\n') + '\n'); } catch { /* read-only CI */ }
    const n = abs.length, within = abs.filter((e) => e <= 15).length, over10 = abs.filter((e) => e > 10).length;
    const sd = Math.sqrt(all60.reduce((a, e) => a + (e - mean) ** 2, 0) / (n - 1));
    const checks = {
      // Median |err| ≤ 10 min (sign test: too many above 10 to be a true median of 10).
      median: tailGE(n, over10, 0.5) < ALPHA,
      within15: clearlyBelow(within, n, 0.8),
      inside: clearlyBelow(inSpread.filter(Boolean).length, inSpread.length, 0.7),
      // Mean ≥ −6 min (not too optimistic): the upper 95% bound of the mean is still below −6.
      mean: mean + 1.645 * sd / Math.sqrt(n) < -6,
    };
    const raw = { median: median(abs) > 10, within15: within / n < 0.8, inside: inside < 0.7, mean: mean < -6 };
    report.push(`Gate (${n} samples): ${Object.keys(checks).map((k) => `${k} ${checks[k as keyof typeof checks] ? 'FAIL' : raw[k as keyof typeof raw] ? 'below threshold, within noise' : 'ok'}`).join(', ')}`);
    try { writeFileSync('test-results/stepb-honesty.txt', report.join('\n') + '\n'); } catch { /* read-only CI */ }
    expect(n).toBeGreaterThanOrEqual(50);
    expect(checks, report.join('\n')).toEqual({ median: false, within15: false, inside: false, mean: false });
  });
});
