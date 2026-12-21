import { describe, expect, test } from 'vitest';
import { writeFileSync, mkdirSync } from 'fs';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { forecastPlans, lastBox, spreadNow } from '../src/sim/quay/forecast';
import BASE from './baselines/ship-durations.json';

/**
 * Step B honesty gate (B6): the planner's "last box" forecast an hour out is close to what happens, and the
 * supervisor's split is never worse than step A's even split. Numbers are written to test-results/ for the docs.
 */
// FORECAST_SPEC FC11 (owner, 2026-12-19): 40 seeds × 3 ships = 120 samples an hour out (was 60; 20 seeds alone misled
// on #52), so one unlucky sample set can't swing it. GATE_SEEDS_FROM=41 runs it on seeds 41–80 instead (a fresh sample;
// the ship-length guard, which has baselines for seeds 1–20, is skipped then).
const FROM = Number(process.env.GATE_SEEDS_FROM ?? 1);
const SEEDS = Array.from({ length: 40 }, (_, i) => i + FROM);
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

describe('Step B honesty gate', () => {
  const report: string[] = [];
  const all60: number[] = [];
  /** Ship durations with the supervisor, per scenario and seed (minutes), for the ship-length guard. */
  const durations: Record<string, number[]> = {};
  /** Forecasts 1–4 h out: inside the ± the lanes show? */
  const inSpread: boolean[] = [];
  /** Samples an hour out left out of the point marks (FC12). */
  const excluded = { surprise: 0, repair: 0 };
  // feeder700: one crane in the two-reach-stacker yard (two transfer points per zone), so the forecast's yard feed is
  // checked in both layouts (FC4; the per-transfer-point bug of 2026-12-19 hid because every scenario here had one each).
  for (const id of ['uneven-ship', 'three-crane', 'breakdown', 'feeder700']) {
    test(`${id}: forecast an hour out, and supervisor vs even split`, () => {
      const errs: number[] = [], durA: number[] = [], durB: number[] = [];
      for (const seed of SEEDS) {
        for (const sup of [false, true]) {
          const s = createSim(scenarioById(id), seed); s.supervisor = sup;
          const fc: { t: number; f: number; down: boolean; sp: number }[] = [];
          // FC12: breakdowns as they start (a surprise to any forecast made before them).
          const breaks: number[] = [];
          let start = -1;
          while (s.t < 16 * 3600) {
            const wasDown = s.cranes.map((c) => c.downUntil >= 0);
            s.step();
            s.cranes.forEach((c, k) => { if (!wasDown[k] && c.downUntil >= 0) breaks.push(s.t); });
            const call = s.calls[0];
            if (call?.status === 'working' && start < 0) start = s.t;
            if (sup && call?.status === 'working' && s.tick % 120 === 0) { const f = lastBox(forecastPlans(s)); fc.push({ t: s.t, f, down: s.cranes.some((c) => c.downUntil >= 0 && s.t < c.downUntil), sp: spreadNow(s, f) }); }
            if (call && call.status !== 'working' && call.tLastMove > 0) break;
          }
          const last = s.calls[0].tLastMove;
          (sup ? durB : durA).push((last - start) / 60);
          if (sup) {
            // FC12: a sample with a breakdown starting after it is left out (no forecast could know); one taken while a
            // crane is under repair counts for the ± only (the engineer's guess is soft information, shown as the ±).
            const surprise = (at: number) => breaks.some((b) => b > at && b <= last);
            const p = fc.find((x) => x.t >= last - 3600);
            if (p && !surprise(p.t)) { if (p.down) excluded.repair++; else errs.push((p.f - last) / 60); } else if (p) excluded.surprise++;
            for (const h of [1, 2, 3, 4]) {
              const q = fc.find((x) => x.t >= last - h * 3600);
              if (q && q.t < last - (h - 0.5) * 3600 && !surprise(q.t)) inSpread.push(Math.abs(q.f - last) <= q.sp); // the ± shown then (FC12: wider under repair)
            }
          }
        }
      }
      all60.push(...errs);
      durations[id] = durB;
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
      if (FROM !== 1) return;
      const base = (BASE as unknown as Record<string, number[]>)[id];
      if (!base) return; // no baseline from before the rail rework (one crane: the rail rework changed nothing)
      const vsMain = slower(base, durB.slice(0, base.length));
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
    try { mkdirSync('test-results', { recursive: true }); writeFileSync('test-results/stepb-durations.json', JSON.stringify(durations)); } catch { /* read-only CI */ }
    // Marks (owner, FORECAST_SPEC FC11, 2026-12-19): raised after #52 (the forecast then did 92–97% within 15 min, median
    // 3–5.5, mean about 0), with headroom; the mean is now two-sided, so a forecast drifting pessimistic fails too.
    const n = abs.length, within = abs.filter((e) => e <= 15).length;
    const checks = { median: median(abs) > 7, within15: within / n < 0.85, inside: inside < 0.7, mean: mean < -4 || mean > 4 };
    report.push(`Left out (FC12): ${excluded.surprise} with a breakdown after the sample, ${excluded.repair} taken during a repair (± only)`);
    report.push(`Gate (${n} samples; median ≤ 7, ≥ 85% within 15, ≥ 70% inside ±, mean within ±4): ${Object.entries(checks).map(([k, f]) => `${k} ${f ? 'FAIL' : 'ok'}`).join(', ')}`);
    try { writeFileSync(`test-results/stepb-honesty${FROM === 1 ? '' : `-${FROM}`}.txt`, report.join('\n') + '\n'); } catch { /* read-only CI */ }
    expect(n).toBeGreaterThanOrEqual(140);
    expect(checks, report.join('\n')).toEqual({ median: false, within15: false, inside: false, mean: false });
  });
});
