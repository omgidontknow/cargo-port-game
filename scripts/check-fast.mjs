// Fast local check (tidy report M4, owner 2026-12-29): type-check, the tests that import what changed since main
// (vitest related), and the build. The full `npm run check` still runs in CI on the branch before main moves.
// Falls back to the full test suite when the change touches config, packages or test helpers.
import { execSync, spawnSync } from 'node:child_process';

const sh = (c) => execSync(c, { encoding: 'utf8' }).trim();
const run = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' }); if (r.status !== 0) process.exit(r.status ?? 1); };

let base = 'origin/main';
try { sh(`git rev-parse --verify ${base}`); } catch { base = 'main'; }
const changed = [...new Set([
  ...sh(`git diff --name-only ${base}...HEAD`).split('\n'),
  ...sh('git diff --name-only HEAD').split('\n'),
  ...sh('git ls-files --others --exclude-standard').split('\n'),
].filter(Boolean))];
const code = changed.filter((f) => /^(src|tests)\/.*\.(ts|json)$/.test(f));
const wide = changed.some((f) => /^(package(-lock)?\.json|tsconfig\.json|vite(st)?[.a-z]*\.config\.ts|tests\/helpers\/)/.test(f));

console.log(`check:fast · ${changed.length} file(s) changed since ${base}${wide ? ' · config or helpers changed: full suite' : ''}`);
run('npx', ['tsc', '--noEmit']);
if (wide) run('npx', ['vitest', 'run']);
else if (code.length) run('npx', ['vitest', 'related', '--run', '--passWithNoTests', ...code]);
else console.log('no src/tests changes: no tests to run');
run('npx', ['vite', 'build', '--logLevel', 'warn']);
console.log('check:fast passed. The full check runs in CI on push.');
