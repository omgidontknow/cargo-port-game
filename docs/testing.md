# Testing and dev tools

## Saves
- **Auto-save** to `localStorage` (`stack-overflow/autosave`) every 30 s and when the tab is hidden or closed. The game resumes it on load. Use "New game" or `?new=1` to start fresh.
- **Export / import**: JSON file via the top bar.
- **Format** (`src/game/save.ts`): scenario + seed + command log + tick. A save is loaded by replaying the log, since the sim is deterministic. The schema is versioned (`schema`), with an append-only `MIGRATIONS` chain (n → n+1). Newer or foreign saves are rejected with a clear message.
- Caveat: replay assumes the same sim code. When the sim changes, an old save replays to a different state. That's fine for testing, but snapshot saves may be needed once real progress exists (see `decisions.md`).

## Dev menu: `?dev=1`
- **Jump to rung**: list in `src/data/rungs.ts`. Rungs not built yet are stubs showing their phase.
- **Preset scenarios**: JSON fixtures in `src/data/fixtures/`, each a save with `id` and `name`. Direct link: `?fixture=<id>`.
- **Time**: pause, 1× / 4× / 16×, single step. The game bar keeps the design speeds ×1 / ×5 / ×10 / ×30 / ×300 (keys 1–5).
- **Grant cash / reputation**: stubs until the economy exists (Phases 6–7).
- **Debug overlays**: paths, reservations, vehicle states.
- **Copy state**: puts seed + save JSON on the clipboard, for bug reports. Paste it into a file and import it, or add it as a fixture.
- Invariants are checked every tick while in dev mode. A violation pauses the game and shows a red banner.
- Other URL options: `?scenario=…&seed=…&t=<sec>&speed=…&paused=1&devmenu=1`.

## Headless tests
| Command | What | When |
|---|---|---|
| `npm test` | Unit tests, save round-trip, fixtures, actions, **harness**: default / starved / soak scenarios × seeds 1–3 × 8 simulated hours, invariants every tick (no overlaps, no deadlock/stuck agents, containers conserved), plus a fuzz run | Every commit |
| `npm run check` | Type-check + `npm test` + production build | CI on every code push; must be green before main moves |
| `npm run check:fast` | Type-check + `vitest related` (the tests importing what changed since main; the full suite if config, packages or test helpers changed) + build | Locally before pushing |
| `npm run smoke` | Builds, serves and drives the game in Chromium on desktop and phone: every scenario loads and runs, TP rows (#91/#92), order drag (#87), call speed (#93), the demo pages load. Exit 1 on a page error or failed check. `-- yard calls`, `--desk`/`--phone`, `--no-build` | Before every merge; add a check in `scripts/smoke/checks.mjs` for new UI |
| `npm run soak:quick` | Every regression seed (`tests/regressions.ts`) + one 2-day heavy-fuzz run per soak scenario, a few minutes | While working on `src/sim` |
| `npm run soak` | 20 seeds × 7 days + stress + honesty gate. Runs in CI as the **Soak** workflow (one job per file, in parallel), with the regression seeds | A `src/sim` change merges only when it is green |
| `npm run sweep` | Deep sweep: 200 runs × 7 days over the soak scenarios, fuzz ×4, 20 shards (CI: Actions → Deep sweep, weekly or by hand) | Overnight; every failure becomes a regression seed |

Pass criteria for every seed run: `docs/seed-criteria.md`.

Performance budget (step D, measured 2026-12-24 without invariant checks): a game hour should cost at most about 1 s of compute, so ×16 play stays far under one core. Measured: 'soak-cranes' (one berth, three cranes, 12 tractors) 1.0 s per game hour (128 µs a step); 'soak-berths' (two berths, six cranes, 16 tractors) 0.8 s per game hour (97 µs a step).

Adding a scenario or rung: add it to the harness list in `tests/harness.test.ts`.

## Build tag
The top bar shows `build main@<commit>` (previews: `<branch>@<commit>`). Claude quotes this when a change is live, so you can check you have the new version (reload if not).

## Plain-English helper
- **Plain English** button in the top bar, `?plain=1`, or Dev menu → Plain-English helper (remembered in `localStorage`). Adds everyday explanations to the gate card, yard console and stint brief, plus a "What should I do?" button at the gate showing the right call and why.
- For testers who don't know ports. It is the seed of the brief's "Ask the old hand" mentor (§8).

## Bots (Phase 1)
- `src/game/bots.ts`: `makeBot('good' | 'fuzz', seed)` plays the player's seat in a stint (gate decisions after a 15–55 s think; manual RS orders). `fuzz` makes random choices 35% of the time at the gate and random shifts in the yard.
- The harness runs `gate-stint` and `yard-stint` 8 h × seeds 1–3 with a bot (seed 3 careless), and the guided `gate-first` 8 h with a careless bot. `tests/phase1.test.ts` checks scoring, wrong admits, OCR fix, RS order validation, mid-stint save/resume, dev trucks (`DEV_TRUCKS` replays identically) and the guided shift's teaching order.
- Dev menu "Autoplay" lets the good bot take the seat in the browser.
- Fixtures `gate-mid` and `yard-mid` load a stint 25 / 20 minutes in.

## CI and previews
- `.github/workflows/checks.yml` runs `npm run check` on every push, except pushes that only change docs (`*.md`, `docs/`). A newer push to a branch cancels its older run. On `main` it skips the work when the same commit already passed on its branch (main only fast-forwards to checked commits).
- `.github/workflows/soak.yml` runs only when `src/sim`, `src/data`, `tests` or the test config change; a newer push cancels the older soak.
- `.gitattributes`: `CHANGELOG.md`, `docs/decisions.md` and `ASSUMPTIONS.md` merge with `union` (both sides' new lines kept, no conflict). Check the order after a merge; BACKLOG.md merges normally.
- The Pages build skips any branch already merged into main (no preview for it), so merged fix branches cost nothing and need not be deleted; the owner can tidy them on GitHub any time (a cloud session can't delete remote branches).
- `.github/workflows/pages.yml` runs after a successful check run. It builds `main` at the site root and every other branch at `/preview/<branch-slug>/`. The index is at `/preview/`.
- Live site: `https://omgidontknow.github.io/cargo-port-game/`.

## No accounts
The game is a static site: no authentication, no server, saves are local only.
