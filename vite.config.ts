import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

/** Hash of the simulation code and data: saves replay identically only on the same sim (decisions.md). */
function simHash(): string {
  const h = createHash('sha1');
  const walk = (dir: string): void => {
    for (const f of readdirSync(dir).sort()) {
      const p = `${dir}/${f}`;
      if (statSync(p).isDirectory()) walk(p); else h.update(p).update(readFileSync(p));
    }
  };
  walk('src/sim'); walk('src/data');
  return h.digest('hex').slice(0, 10);
}

function gitInfo(): string {
  try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'local'; }
}
const build = process.env.BUILD_LABEL || gitInfo();

export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(build), __SIM__: JSON.stringify(simHash()) },
  // Phase 2 demo pages (branch preview only until the owner says "merge it" or "bin it").
  build: { rollupOptions: { input: { main: resolve(__dirname, 'index.html'), quay: resolve(__dirname, 'demos/quay/index.html'), bay: resolve(__dirname, 'demos/bay/index.html'), berths: resolve(__dirname, 'demos/berths/index.html'), control: resolve(__dirname, 'demos/control/index.html'), dispatch: resolve(__dirname, 'demos/dispatch/index.html'), berthplan: resolve(__dirname, 'demos/berthplan/index.html'), yardplan: resolve(__dirname, 'demos/yardplan/index.html'), grow: resolve(__dirname, 'demos/grow/index.html'), contracts: resolve(__dirname, 'demos/contracts/index.html') } } },
});
