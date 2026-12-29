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
  // The demo pages: built on main at demos/<name>/, not linked from the game (owner, 2026-12-29).
  // The game is one ~520 KB chunk (sim + view + codex); splitting it buys nothing on a page that needs all of it.
  build: { chunkSizeWarningLimit: 800, rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), quay: resolve(import.meta.dirname, 'demos/quay/index.html'), bay: resolve(import.meta.dirname, 'demos/bay/index.html'), berths: resolve(import.meta.dirname, 'demos/berths/index.html'), control: resolve(import.meta.dirname, 'demos/control/index.html'), dispatch: resolve(import.meta.dirname, 'demos/dispatch/index.html'), berthplan: resolve(import.meta.dirname, 'demos/berthplan/index.html'), yardplan: resolve(import.meta.dirname, 'demos/yardplan/index.html'), grow: resolve(import.meta.dirname, 'demos/grow/index.html'), contracts: resolve(import.meta.dirname, 'demos/contracts/index.html'), styleframe: resolve(import.meta.dirname, 'demos/styleframe/index.html') } } },
});
