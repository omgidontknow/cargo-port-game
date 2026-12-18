import { test } from 'vitest';
import { mkdirSync, writeFileSync } from 'fs';
import { runChecked } from '../helpers/run';

/**
 * Deep sweep (owner, 2026-12-16; widened 2026-12-18 for the overnight run): fresh seeds over every scenario with heavy
 * fuzz, one shard per CI job. SWEEP_SHARD / SWEEP_SHARDS pick this job's share; SWEEP_RUNS caps the total number of
 * runs; SWEEP_SEED moves the seed range (default 1000, fresh seeds). Failures are written to sweep-results/ (and fail
 * the job); add each one to tests/regressions.ts before fixing it.
 *
 * The run list, in order (seeds count up per group):
 * - quay, 7 days: soak-cranes, soak-fixed, soak (fuzz ×4);
 * - one-ship tests, 16 h (no time wasted after the ship leaves): breakdown, uneven-ship, three-crane, crowded-rail,
 *   feeder700, crane-only (fuzz ×4);
 * - yard and gate, 12 h, with the bots: default, starved (fuzz), yard-stint, gate-stint, gate-first (good and fuzz bots
 *   in turn).
 */
interface Run { scenario: string; seed: number; hours: number; fuzz: boolean; bot?: 'good' | 'fuzz' }
const GROUPS: { scenarios: string[]; hours: number; share: number; bots?: boolean }[] = [
  { scenarios: ['soak-cranes', 'soak-fixed', 'soak'], hours: 7 * 24, share: 0.3 },
  { scenarios: ['breakdown', 'uneven-ship', 'three-crane', 'crowded-rail', 'feeder700', 'crane-only'], hours: 16, share: 0.4 },
  { scenarios: ['default', 'starved', 'yard-stint', 'gate-stint', 'gate-first'], hours: 12, share: 0.3, bots: true },
];
const shard = Number(process.env.SWEEP_SHARD ?? 0), shards = Number(process.env.SWEEP_SHARDS ?? 1), runs = Number(process.env.SWEEP_RUNS ?? 6);
const base = Number(process.env.SWEEP_SEED ?? 1000);

export function sweepRuns(total: number, seed0: number): Run[] {
  const all: Run[] = [];
  for (const g of GROUPS) {
    const n = Math.round(total * g.share);
    for (let i = 0; i < n; i++) {
      const scenario = g.scenarios[i % g.scenarios.length], seed = seed0 + Math.floor(i / g.scenarios.length);
      const stint = scenario.endsWith('-stint') || scenario === 'gate-first';
      all.push({ scenario, seed, hours: g.hours, fuzz: !stint, bot: g.bots && stint ? (seed % 2 ? 'fuzz' : 'good') : undefined });
    }
  }
  return all.slice(0, total);
}
const mine = sweepRuns(runs, base).filter((_, i) => i % shards === shard);

test(`deep sweep shard ${shard}/${shards}: ${mine.length} runs`, () => {
  const out: string[] = [];
  let bad = 0;
  for (const r of mine) {
    const { sim, violations } = runChecked(r.scenario, r.seed, { hours: r.hours, fuzz: r.fuzz, fuzzRate: 4, bot: r.bot });
    const t = sim.t, d = `${Math.floor(t / 86400)}d ${String(Math.floor(t / 3600) % 24).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}`;
    const tag = `${r.scenario} seed ${r.seed} ${r.hours}h${r.fuzz ? ' fuzz×4' : ''}${r.bot ? ` bot ${r.bot}` : ''}`;
    out.push(`${violations.length ? 'FAIL' : 'ok  '} ${tag} ${violations.length ? `at ${d}: ${violations.join('; ')}` : ''}`);
    if (violations.length) bad++;
  }
  mkdirSync('sweep-results', { recursive: true });
  writeFileSync(`sweep-results/shard-${shard}.txt`, out.join('\n') + '\n');
  if (bad) throw new Error(`${bad} of ${mine.length} runs failed:\n${out.filter((l) => l.startsWith('FAIL')).join('\n')}`);
}, 6 * 3600 * 1000);
