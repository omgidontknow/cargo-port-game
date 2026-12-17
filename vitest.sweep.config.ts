import { defineConfig } from 'vitest/config';
// Deep sweep: run by .github/workflows/sweep.yml, one shard per job.
export default defineConfig({ test: { include: ['tests/sweep/*.test.ts'], testTimeout: 6 * 3600 * 1000, pool: 'forks' } });
