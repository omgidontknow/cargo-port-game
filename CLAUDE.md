# Cargo Port Game: working agreement

Single-player **container terminal simulation game** (working title *Stack Overflow*, home terminal **Coldharbour**), built phase by phase so I can playtest each phase.

## Every session
- **At the start of every session and after any compaction, read this file and `docs/progress.md`.**
- Design sources, in priority order: `docs/00_AGENCY_AND_FUN.md` (design pillars: read before planning or building any phase; apply its §7 checklist in every plan) > `docs/07_POLISH_AND_QUALITY.md` > `02_DOMAIN_REFERENCE` > `06_REALISM_PROTOCOL` > `01_GAME_DESIGN_BRIEF` > `03_SYSTEMS_SPEC` > `04_TECH_ARCHITECTURE` > `05_BUILD_PLAN`. Also read `docs/platforms.md`, `docs/testing.md` and `docs/decisions.md`. If the docs conflict, or are wrong about real ports, flag it. Don't silently pick one.

## Git
- Each session works on its own branch. Commit working changes with short, clear messages and push the branch.
- Merge to `main` only when all checks pass. **`main` must always be playable**: it is what I playtest.
- Big experiments stay on their branch until I say "merge it" or "bin it". Never commit broken code.
- Quick fixes from my playtests go on their own short branch from `main` (`claude/fix-<topic>-<n>`) and merge on their own, so they don't wait for big work. After one lands, merge `main` back into the session branch with a normal merge (never "keep ours"), so a later merge can't undo the fix. Then delete the local fix branch (merged branches get no preview build, so the remote one can stay).
- Merge to `main` automatically once all checks pass (check, soak when `src/sim` changed, browser smoke, CI); don't ask first. Report the check results and the live build ref afterwards. The live build ref is always the last thing said after a merge, with a link to main (https://omgidontknow.github.io/cargo-port-game/). Big experiments still wait for "merge it".
- Never pipe git commands through `tail` (or anything else): a failure must stop the command.
- No fixed `sleep` waits. Run long jobs (check, soak, CI) in the background and wait on a condition that ends as soon as it's met (the job finishing, CI concluding).

## Polish bar
- It must look fantastic.
- Vehicles that overlap, drive through each other or get stuck are **blocking bugs**. No ghosting, teleporting or cheating watchdogs.
- All UI text must be selectable (owner rule): redraws must never wipe a selection or block one starting. Only canvases, map marks and drag handles may opt out.

## Architecture
- Keep the sim separate from rendering. `src/sim` is headless: no DOM, no wall clock, no `Math.random`.
- Keep input separate from actions. Mouse, keyboard and touch all trigger the same named actions (`src/input/actions.ts`), and actions send sim commands. Views never mutate state.
- The sim is deterministic from a seed: seeded RNG, fixed timestep, command log.

## Realism
- Tag every mechanic REAL, SIMPLIFIED or INVENTED. Log SIMPLIFIED and INVENTED items in `ASSUMPTIONS.md`.
- Don't invent domain facts: cite a source, ask me, or mark the fact unverified.
- Teach real terms in context (hover/tap plus a codex entry). Automation is earned, configurable and overridable.

## Run and check
```
npm run dev          # http://localhost:5173  (?dev=1 for the dev menu)
npm run check        # type-check + unit/harness tests (8 h × seeds × scenarios) + build. CI runs it on every code push.
npm run check:fast   # type-check + only the tests touching what changed + build (~30 s for a view change). Before pushing.
npm run smoke        # browser smoke, desktop + phone (every Act loads, yard rows, drag, calls). Before every merge.
npm run soak:quick   # regression seeds + short heavy-fuzz runs, a few minutes. While working on src/sim.
npm run soak         # full soak (20 seeds × 7 days, stress, honesty gate); runs in CI as the Soak workflow.
npm run sweep        # deep sweep shard (CI: Actions → Deep sweep, 200 runs × 7 days, heavy fuzz, weekly).
```
Before every merge:
- `npm run check:fast` passes locally and CI **Checks** (the full `npm run check`) is green on the branch; if `src/sim` changed, `npm run soak:quick` passes locally and the CI **Soak** workflow is green on the branch;
- any soak or sweep failure becomes a regression seed in `tests/regressions.ts` before it is fixed;
- `npm run smoke` passes (add a check to `scripts/smoke/checks.mjs` for new UI), with screenshots for visual changes, on desktop and a phone viewport;
- update `docs/progress.md`, plus `ASSUMPTIONS.md`, `BACKLOG.md` and `CHANGELOG.md` where relevant;
- add a `docs/decisions.md` entry for any design or technical choice.

## Working with me
- I read on my phone: keep replies short and put details in files. After each change, say what changed and how to test it.
- "backlog: …" adds a numbered `BACKLOG.md` item. "do N" builds item N.
- When I ask "is it realistic?", answer and wait. If a request would break realism badly, tell me the real-world version first.
- Tell me before changes that touch lots of files or remove features. Use subagents only when I ask.
