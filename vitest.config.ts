import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], exclude: ['tests/**/*.soak.test.ts', 'tests/**/*.quick.test.ts', 'tests/sweep/**'], testTimeout: 120000 } });
