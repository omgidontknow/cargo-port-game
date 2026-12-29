# Architecture principles: outside recommendations, first assessment

> Owner, 2026-12-17: shared a set of recommendations ("Cargo Port Simulation Game (Web)") and asked whether we agree, and to add a review against them, with the cost of adopting each, to the overnight plan.
> This is the first assessment, from a quick survey of the code. The overnight review (`docs/plans/done/OVERNIGHT.md`, step 4) checks it properly and writes the full report. **Nothing here is decided until the owner has read the review.**

## Where the code stands (survey, 2026-12-17)
- `src/sim` is headless: no DOM, no wall clock, no `Math.random`. Nothing in it imports from `view`, `input` or `game`. This is a rule in `CLAUDE.md`, but no test enforces it.
- **Fixed timestep:** `src/game/loop.ts` already uses an accumulator (sim `dt` fixed; speed multiplies real time; tick cap per frame). Pause, ×1 to ×300 work.
- **Commands:** every player action is a named action (`src/input/actions.ts`) that sends a sim command; commands are logged and replay deterministically.
- **Events:** the sim keeps a hashed event log (`sim.events`) that the radio and views read.
- **Grid:** the yard is a row/bay/tier grid; roads are a network graph (`network.ts`).
- **Runtime dependencies:** none (dev only: TypeScript, Vite, Vitest, `@types/node`).
- **No React, no PixiJS.** Views are Canvas 2D plus plain DOM.
- **File size:** 15 of 43 files in `src` are over 250 lines. The largest are `sim.ts` (2,151), `view/main.ts` (882), `view/world.ts` (710), `view/consoles.ts` (674) and `sim/landside.ts` (593).
- **Balance numbers:** some are in `src/data/equipment.json`; many are constants inside sim files (crane priors, wait priors, caps, timings).

## Verdict per recommendation

| # | Recommendation | Agree? | Where we are | Cost to adopt |
|---|---|---|---|---|
| 1 | Headless sim, zero UI imports | **Yes** | Done in practice | Small: add a test that fails if any `src/sim` file imports a view, DOM or game module or uses `window`/`document`/`Math.random`/`Date`/`performance` |
| 2 | ECS (miniplex or custom) | **No, not as a rewrite** | Classes plus plain data records | Large: rewrite of the sim, new replay fingerprints, every soak rerun. Our scale (tens of vehicles, thousands of boxes) needs no ECS for speed. The useful part, "data in records, logic in separate systems", we get by splitting `sim.ts` into systems (tractor dispatch, crane programs, breakdowns, rail), already step 7 |
| 3 | Fixed-timestep accumulator | **Yes** | Done (`loop.ts`) | None. Review checks that no view advances the sim outside the loop |
| 4a | Command pattern | **Yes** | Done: named actions → logged sim commands | None |
| 4b | Undo/redo | **Partly** | `yard.undo` only | Time keeps running in this game, so a true undo is rarely right. A **rewind** (replay the command log to an earlier minute) is cheap because the sim is deterministic: medium, and a design choice for the owner, not a tidy-up |
| 4c | Event queue (`SHIP_ARRIVED`, penalties) | **Yes** | Event log exists, but some views poll sim state to spot changes | Small to medium: typed event kinds, views subscribe instead of diffing. Review lists where views diff state |
| 4d | Spatial grid / partitioning | **Yes** | Yard grid and road graph exist | None now. Speed check (step 8) says whether traffic look-ups need a grid |
| 5 | Folder layout (`core/components/systems/commands/config`, `renderer`, `ui`, `shared`) | **The boundaries yes, the renaming no** | `sim`, `view`, `input`, `game`, `data`, `scenarios` | Renaming every folder touches every import and every open branch for no gain. Adopt the parts with value: a `src/sim/config/` for balance tables (row 8) and `systems/` modules from the `sim.ts` split |
| 6 | Greybox vertical slice first | **Already past it** | Phased build; each phase greybox-first | None |
| 7 | No sprites/shaders/sound until 10 sim days run clean | **Partly, and in tension with `CLAUDE.md`** ("It must look fantastic") | Soak is 7 days; no economy yet | Owner's call. Suggest: no new art assets until a phase's soak is clean; drawn-in-code polish stays. Raise soak to 10 days once money exists |
| 8 | All balance numbers in config tables | **Yes** | Partly (`equipment.json`) | Medium: move constants to `src/sim/config/` with a REAL/SIMPLIFIED/INVENTED tag and source per number. Replays must stay identical (same values, new place) |
| 9 | Files under 250 lines | **As a prompt to review, not a limit** (owner, 2026-12-17) | 15 files over 250 | Small: `npm run check` lists files over **500** lines as a warning ("review whether to split"). A short reviewed list (`docs/file-size-reviewed.md`: file, line count when reviewed, one-line reason) silences a file until it grows by 20% or more. `demos/` exempt (disposable). The real gain is the `sim.ts` split, which happens anyway |
| 10 | No sim maths in click handlers or render loops | **Yes** | Rule exists; a few views compute game figures (e.g. the forecast ± band in `view/lanes.ts`) | Small: review lists each case; move them into the sim or a pure helper it owns |
| 11 | Ask before new third-party dependencies | **Yes** | Zero runtime dependencies today | None: add the line to `CLAUDE.md` (owner's file, so only with the owner's OK) |

## Summary
- Most of this we already do (1, 3, 4a, 4d, 6, 11), and the review should add tests so it stays true.
- Worth adopting: the import-boundary test, config tables, typed events, a file-size review prompt (not a limit), and the `sim.ts` split into systems.
- Not recommended: an ECS rewrite and the folder renaming. Both cost a lot and change no behaviour the player sees.
- Needs the owner: rewind or undo, the "no premature assets" rule against "it must look fantastic", and the dependency rule in `CLAUDE.md`.
