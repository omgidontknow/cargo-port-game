import { defineConfig } from 'vitest/config';
// Quick soak: regression seeds and a short fresh run, a few minutes (the full soak runs in CI).
export default defineConfig({ test: { include: ['tests/**/*.quick.test.ts'], testTimeout: 1800000, pool: 'forks' } });
