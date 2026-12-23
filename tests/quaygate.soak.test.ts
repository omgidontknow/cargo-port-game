import { describe, expect, test } from 'vitest';
import { writeFileSync, mkdirSync } from 'fs';
import { QUAY_SCENARIOS, runQuay, QuayRun } from './helpers/quay';

/**
 * Step C, C6 (STEP_C_PLAN §4): the calls are worth answering, and their previews are honest.
 * - A bot that takes the answer whose preview finishes first ("best") against one that leaves every call to the
 *   supervisor ("leave"): best should win on most nights. Every scenario: the last box no later on average, no later on
 *   at least 60% of nights, and over 15 min later (step B's band) on at most 10%. Acts: score no lower on 70%.
 *   Paired nights differ by noise as well as by the answer: an answer that drops or moves a job shifts every random
 *   draw after it (tractors, yard), so one night can go either way (seed 7, Act I · 5: short-ship previews 4 min
 *   sooner, finishes 11 min later; seeds 4, 5, 8, 9 it finishes sooner).
 * - Preview honesty: the applied answer's previewed finish against the real last box. Calls raised within 90 min of
 *   the last box meet the step B band at 1 h out (median ≤ 7 min, ≥ 85% within 15, mean within ±4); all calls land
 *   inside the ± they showed at least 70% of the time.
 */
const SEEDS = Array.from({ length: 8 }, (_, i) => i + 1);
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

describe('Quay calls gate', () => {
  const runs: QuayRun[] = [];
  const report: string[] = [];
  for (const id of QUAY_SCENARIOS) {
    test(`${id}: best preview vs leave it, pooled and fixed`, () => {
      const pairs: { best: QuayRun; leave: QuayRun }[] = [];
      for (const mode of ['pooled', 'fixed'] as const) for (const seed of SEEDS) {
        const best = runQuay(id, mode, 'best', seed), leave = runQuay(id, mode, 'leave', seed);
        for (const r of [best, leave]) {
          expect(r.violations, `${id} ${mode} ${r.bot} seed ${seed}`).toEqual([]);
          expect(r.ended, `${id} ${mode} ${r.bot} seed ${seed}: the night ends`).toBe(true);
        }
        runs.push(best, leave); pairs.push({ best, leave });
      }
      const d = pairs.map((p) => (p.best.last - p.leave.last) / 60);
      const muchWorse = d.filter((x) => x > 15).length, noLater = d.filter((x) => x <= 1).length;
      const sc = pairs.filter((p) => p.best.score !== null && p.leave.score !== null);
      const noLower = sc.filter((p) => p.best.score! >= p.leave.score!).length;
      report.push(`${id}: best vs leave, last box ${mean(d) >= 0 ? '+' : ''}${mean(d).toFixed(1)} min on average; better ${d.filter((x) => x < -1).length}, same ${d.filter((x) => Math.abs(x) <= 1).length}, worse ${d.filter((x) => x > 1).length} (over 15 min: ${muchWorse})${sc.length ? `; score no lower ${noLower}/${sc.length}, mean ${mean(sc.map((p) => p.best.score!)).toFixed(0)} vs ${mean(sc.map((p) => p.leave.score!)).toFixed(0)}` : ''}`);
      expect(mean(d), report[report.length - 1]).toBeLessThanOrEqual(1);
      expect(muchWorse, report[report.length - 1]).toBeLessThanOrEqual(Math.floor(pairs.length / 10));
      expect(noLater / pairs.length, report[report.length - 1]).toBeGreaterThanOrEqual(0.6);
      if (sc.length) expect(noLower / sc.length, report[report.length - 1]).toBeGreaterThanOrEqual(0.7);
    }, 1_800_000);
  }
  test('preview honesty over every call', () => {
    const err: number[] = [], near: number[] = [], inside: boolean[] = [];
    for (const r of runs) for (const p of r.previews) {
      const e = (p.finish - r.last) / 60;
      err.push(e); inside.push(Math.abs(e) * 60 <= p.spread + 60);
      if (r.last - p.t <= 90 * 60) near.push(e);
    }
    const an = near.map(Math.abs), a = err.map(Math.abs);
    const ins = inside.filter(Boolean).length / inside.length;
    report.push(`Previews, raised ≤ 90 min before the last box (${near.length}): median |err| ${median(an).toFixed(1)} min, within 15 min ${(100 * an.filter((x) => x <= 15).length / an.length).toFixed(0)}%, mean ${mean(near).toFixed(1)}`);
    report.push(`Previews, all (${err.length}): median |err| ${median(a).toFixed(1)} min, mean ${mean(err).toFixed(1)} (positive = pessimistic), inside the ± shown ${(100 * ins).toFixed(0)}%`);
    try { mkdirSync('test-results', { recursive: true }); writeFileSync('test-results/quay-calls-gate.txt', report.join('\n') + '\n'); } catch { /* read-only CI */ }
    console.log(report.join('\n'));
    expect(near.length).toBeGreaterThanOrEqual(40);
    const checks = { median: median(an) > 7, within15: an.filter((x) => x <= 15).length / an.length < 0.85, mean: Math.abs(mean(near)) > 4, inside: ins < 0.7 };
    expect(checks, report.join('\n')).toEqual({ median: false, within15: false, mean: false, inside: false });
  });
});
