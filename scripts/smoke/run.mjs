// Browser smoke test (tidy report M6, owner 2026-12-29). Builds the game, serves it, and drives it in Chromium on a
// desktop and a phone viewport. Fails (exit 1) on any page error or failed check; screenshots go to smoke-out/.
//   npm run smoke                     every check, desktop and phone
//   npm run smoke -- yard calls       only those checks
//   npm run smoke -- --phone          one viewport (--desk or --phone)
//   npm run smoke -- --no-build       reuse dist/
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { checks } from './checks.mjs';

const args = process.argv.slice(2);
const names = args.filter((a) => !a.startsWith('--'));
const only = (n) => !names.length || names.includes(n);
const views = [['desk', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]
  .filter(([n]) => !(args.includes('--desk') && n === 'phone') && !(args.includes('--phone') && n === 'desk'));
const unknown = names.filter((n) => !checks[n]);
if (unknown.length) { console.error(`Unknown check(s): ${unknown.join(', ')}. Known: ${Object.keys(checks).join(', ')}`); process.exit(2); }

let chromium;
// require() also finds a globally installed Playwright (NODE_PATH), as in the cloud sessions.
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { console.error('Playwright is not installed here (npm i -D playwright, then npx playwright install chromium).'); process.exit(2); }

if (!args.includes('--no-build')) execSync('npx vite build --logLevel error', { stdio: 'inherit' });
mkdirSync('smoke-out', { recursive: true });
const server = await preview({ preview: { port: 0, strictPort: false }, logLevel: 'error' });
const base = server.resolvedUrls.local[0].replace(/\/$/, '');

const browser = await chromium.launch();
const failures = [];
for (const [name, check] of Object.entries(checks)) {
  if (!only(name)) continue;
  for (const [view, viewport] of views) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2, hasTouch: view === 'phone' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const t0 = Date.now();
    let fails = [];
    try {
      fails = await check({ page, base, view, shot: (tag) => page.screenshot({ path: `smoke-out/${name}-${tag}-${view}.png` }) });
    } catch (e) { fails = [`threw: ${e.message.split('\n')[0]}`]; }
    fails.push(...errors.map((e) => `page error: ${e}`));
    console.log(`${fails.length ? '✗' : '✓'} ${name} · ${view} (${((Date.now() - t0) / 1000).toFixed(0)} s)${fails.map((f) => `\n    ${f}`).join('')}`);
    failures.push(...fails.map((f) => `${name} · ${view}: ${f}`));
    await page.close();
  }
}
await browser.close();
server.httpServer.close();
console.log(failures.length ? `\nSmoke failed: ${failures.length} problem(s). Screenshots in smoke-out/.` : '\nSmoke passed. Screenshots in smoke-out/.');
process.exit(failures.length ? 1 : 0);
