import { test } from 'vitest';
import { mkdirSync, writeFileSync } from 'fs';
import { runChecked } from '../helpers/run';

/**
 * Deep sweep (owner, 2026-12-16): many seeds × 7 days over the soak scenarios with heavy fuzz, one shard per CI job.
 * SWEEP_SHARD / SWEEP_SHARDS pick this job's share; SWEEP_RUNS is the total number of runs. Failures are written to
 * sweep-results/ (and fail the job); add each one to tests/regressions.ts before fixing it.
 */
const SCENARIOS = ['soak-cranes', 'soak-fixed', 'soak'];
const shard = Number(process.env.SWEEP_SHARD ?? 0), shards = Number(process.env.SWEEP_SHARDS ?? 1), runs = Number(process.env.SWEEP_RUNS ?? 6);
const mine = Array.from({ length: runs }, (_, i) => i).filter((i) => i % shards === shard)
  .map((i) => ({ scenario: SCENARIOS[i % SCENARIOS.length], seed: 100 + Math.floor(i / SCENARIOS.length) }));

test(`deep sweep shard ${shard}/${shards}: ${mine.length} runs`, () => {
  const out: string[] = [];
  let bad = 0;
  for (const r of mine) {
    const { sim, violations } = runChecked(r.scenario, r.seed, { hours: 7 * 24, fuzz: true, fuzzRate: 4 });
    const t = sim.t, d = `${Math.floor(t / 86400)}d ${String(Math.floor(t / 3600) % 24).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}`;
    out.push(`${violations.length ? 'FAIL' : 'ok  '} ${r.scenario} seed ${r.seed} ${violations.length ? `at ${d}: ${violations.join('; ')}` : ''}`);
    if (violations.length) bad++;
  }
  mkdirSync('sweep-results', { recursive: true });
  writeFileSync(`sweep-results/shard-${shard}.txt`, out.join('\n') + '\n');
  if (bad) throw new Error(`${bad} of ${mine.length} runs failed:\n${out.filter((l) => l.startsWith('FAIL')).join('\n')}`);
}, 6 * 3600 * 1000);
