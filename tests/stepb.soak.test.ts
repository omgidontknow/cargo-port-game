import { describe, expect, test } from 'vitest';
import { writeFileSync, mkdirSync } from 'fs';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { forecastPlans, lastBox } from '../src/sim/quay/forecast';

/**
 * Step B honesty gate (B6): the planner's "last box" forecast an hour out is close to what happens, and the
 * supervisor's split is never worse than step A's even split. Numbers are written to test-results/ for the docs.
 */
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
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
      // The supervisor never makes the ship slower on average than the even split (2 min of noise allowed).
      expect(mB, `${id}: supervisor ${mB.toFixed(0)} vs even ${mA.toFixed(0)} min`).toBeLessThanOrEqual(mA + 2);
    }, 1_800_000);
  }
  test('forecast bands over all scenarios', () => {
    const abs = all60.map(Math.abs);
    const mean = all60.reduce((a, b) => a + b, 0) / all60.length;
    const inside = inSpread.filter(Boolean).length / inSpread.length;
    report.push(`Inside the shown ± (1–4 h out): ${(100 * inside).toFixed(0)}% of ${inSpread.length}`);
    report.push(`ALL: median|err| ${median(abs).toFixed(1)} min, within 15 min ${((100 * abs.filter((e) => e <= 15).length) / abs.length).toFixed(0)}%, mean ${mean.toFixed(1)} min (negative = optimistic)`);
    try { mkdirSync('test-results', { recursive: true }); writeFileSync('test-results/stepb-honesty.txt', report.join('\n') + '\n'); } catch { /* read-only CI */ }
    expect(inside).toBeGreaterThanOrEqual(0.7);
    expect(all60.length).toBeGreaterThanOrEqual(20);
    expect(median(abs)).toBeLessThanOrEqual(10);
    expect(abs.filter((e) => e <= 15).length / abs.length).toBeGreaterThanOrEqual(0.8);
    expect(mean).toBeGreaterThanOrEqual(-6);
  });
});
