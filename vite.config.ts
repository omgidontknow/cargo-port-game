import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

function gitInfo(): string {
  try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'local'; }
}
const build = process.env.BUILD_LABEL || gitInfo();

export default defineConfig({ base: './', define: { __BUILD__: JSON.stringify(build) } });
