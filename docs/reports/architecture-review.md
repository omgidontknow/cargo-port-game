# Architecture review against the outside principles

> Overnight run, 2026-12-18, on `main` at `722126d`. Checks the first assessment in `docs/plans/ARCH_PRINCIPLES.md` against the code.
> **Nothing here is built without your OK**, except the two guards the plan already agreed: the import-boundary test and the file-size review prompt (step 7).

## Summary
- **The first assessment holds.** One correction: views already read the event log rather than diffing state (row 4c is smaller than first thought).
- **Already true, now or soon tested:**
  - the headless sim (1);
  - the fixed timestep (3);
  - commands (4a);
  - views never write to the sim (10, write side).
- **Worth adopting, in order of value for cost:**
  1. Config tables for balance numbers (8).
  2. Splitting `sim.ts` into systems (2, the useful half; step 7 of tonight's plan).
  3. Typed event kinds (4c).
  4. Moving the two bits of game maths out of views (10).
- **Not recommended:**
  - an ECS rewrite (2);
  - renaming the folders (5).
- **Your call:**
  - rewind vs undo (4b);
  - "no premature assets" vs "it must look fantastic" (7);
  - the dependency line in `CLAUDE.md` (11).

## Principle by principle

### 1. Headless sim, no UI imports
- **Where we are:** clean. No file in `src/sim` imports from `view`, `input` or `game`.
  - No `document`, `localStorage`, `Math.random`, `Date`, `performance` or `process.env` in `src/sim`.
  - The grep for "window" only finds the trouble *window* and appointment *window* in comments and strings.
- **What breaks it:** nothing today. Nothing stops it either.
- **Adopt:** yes. Tonight, step 7 adds `tests/boundaries.test.ts`, which fails on any such import or call in `src/sim`.
- **Cost:** small, test only, no replay risk.

### 2. ECS
- **Where we are:** the sim is one class (`Sim`, `src/sim/sim.ts`, 2,151 lines) holding plain data records (`Crane`, `Tractor`, `WI`, `VesselCall`), with logic in methods.
  - Some logic is already in separate modules: `quay/rail.ts`, `quay/forecast.ts`, `quay/split.ts`, `landside.ts`, `traffic.ts`.
- **What breaks it:** `sim.ts` mixes several systems in one class:
  - vessel lifecycle, `sim.ts:864–910`;
  - the crane step and programs, from `sim.ts:926`;
  - tractor dispatch and release, around `sim.ts:1343–1460`;
  - reach stackers, from `sim.ts:1827`;
  - the rail glue.
- **Adopt:** the separation, yes; an ECS library, no.
  - At tens of vehicles and thousands of boxes, speed doesn't need ECS.
  - A rewrite would change every replay and invalidate every soak and regression seed.
- **Cost:**
  - **The split** (step 7, code moves only): medium. Proven by identical replay fingerprints.
  - **ECS:** large, high risk, no player-visible gain.

### 3. Fixed-timestep accumulator
- **Where we are:** done.
  - `src/game/loop.ts` is the only place outside tests that calls `sim.step()`:
    - `loop.ts:31` and `:47`, the accumulator;
    - `:21`, fast-forward to a stint's start time.
  - No view advances the sim.
- **Adopt:** already adopted. **Cost:** none.

### 4a. Command pattern
- **Where we are:** done.
  - Input goes through named actions (`src/input/actions.ts`) to sim commands (`sim.dispatch`), with a command log and deterministic replay (`tests/save.test.ts`).
  - Views don't assign to sim state: a grep for `sim.x = …` in `src/view` and `src/input` finds nothing.
- **Cost:** none.

### 4b. Undo/redo
- **Where we are:** only `yard.undo` (the last reach stacker order).
- **Assessment:** time keeps running, so undoing one command while ships, trucks and breakdowns go on rarely means anything.
  - A **rewind** is cheap and honest: replay the command log to an earlier minute.
  - The sim is deterministic, and saves already replay this way.
- **Cost:** medium. It's a design decision (does rewinding cost score? is it limited per shift?), so **your call**.

### 4c. Event queue
- **Where we are:** better than first assessed.
  - The sim appends `LogEvent`s to `sim.events` (`sim.ts:250`, `:364`), with a running hash.
  - The radio, the log panel (`view/main.ts:832`) and the calls read it.
- **What's missing:** event kinds are loose strings with free-text payloads. A view that wants "ship arrived" filters by kind and parses nothing, but nothing types the payload.
- **Adopt:** yes, typed kinds (a union type per kind, with its fields), when the economy adds penalties and contracts.
- **Cost:** small to medium:
  - a type change plus each `log(...)` call site (about 60);
  - no behaviour change;
  - the replay hash stays the same if the text is kept.

### 4d. Spatial partitioning
- **Where we are:** the yard is a grid (bay/row/tier); roads are a cell graph with owners (`network.ts`, `traffic.ts`).
  - Collision is per-cell ownership, not pairwise, except the invariant checker's overlap check, which is O(n²) over vehicles. That's fine at about 40 vehicles.
- **Adopt:** nothing needed now. Step 8 (speed check) will say if the checker or traffic needs more.

### 5. Folder layout
- **Where we are:** `src/sim` (with `quay/`), `src/view`, `src/input`, `src/game`, `src/data`.
- **Assessment:** the boundaries the recommendation wants are already there under other names. Renaming touches every import and every open branch for no behaviour change.
- **Adopt:** two folders only, as they come:
  - `src/sim/config/` for balance tables (8);
  - `src/sim/systems/` for the parts split out of `sim.ts` (step 7).
- **Cost:** small, if done with those changes.

### 6. Greybox vertical slice first
- **Where we are:** phases are greybox-first; the demos are throwaway slices. Already past this.
- **Cost:** none.

### 7. No sprites, shaders or sound until 10 sim days run clean
- **Where we are:**
  - Soak is 7 days.
  - Art is drawn in code (Canvas 2D).
  - There are no asset files and no economy yet.
- **Tension:** `CLAUDE.md` says "it must look fantastic".
- **Suggestion (your call):**
  - no new art *files* (sprites, audio) until a phase's soak and sweep are clean;
  - drawn-in-code polish carries on;
  - raise the soak to 10 days once money and contracts exist.
- **Cost:** none, a rule.

### 8. Balance numbers in config tables
- **Where we are:** half done.
  - `src/data/equipment.json` holds machine numbers with tags, read through `V(...)` (`sim.ts:19`).
  - About 65 named constants sit in sim files:
    - `sim.ts` 20, `layout.ts` 16, `landside.ts` 6, `gatecam.ts` 5;
    - `radio.ts` 4, `quay/supervisor.ts` 4, `quay/forecast.ts` 3, and others.
  - Some timings are inline literals, for example in `vesselLifecycle`:
    - 15 min approach, `sim.ts:872`;
    - 10 min unlashing, `:880`;
    - 20 min lashing, `:892`;
    - 12 min departure, `:895`.
- **Adopt:** yes.
  - Move balance numbers (not layout geometry or rule constants like `CRANE_GAP`) to `src/sim/config/*.ts` as typed tables.
  - Each number gets a REAL / SIMPLIFIED / INVENTED tag and a source, matching `ASSUMPTIONS.md`.
- **Cost:** medium:
  - about 10 files;
  - replays must stay identical (same values, new place), proven by fingerprints;
  - worth doing with or straight after the `sim.ts` split.

### 9. Files under 250 lines
- **Where we are:**
  - 14 files over 250 lines.
  - 5 over 500: `sim/sim.ts` 2,151, `view/main.ts` 882, `view/world.ts` 710, `view/consoles.ts` 674, `sim/landside.ts` 593.
- **Adopt:** as a review prompt (owner, 2026-12-17), not a limit. Step 7 adds the warning to `npm run check` and `docs/file-size-reviewed.md`.
- **Cost:** small.
- Each flagged file gets a split-or-keep line in the overnight report.

### 10. No sim maths in click handlers or render loops
- **Write side:** clean (see 4a).
- **Game figures computed in views:**
  - `view/lanes.ts:75`, `spreadSecs`: the forecast's ± band (25% of the time left, at least 10 min). The honesty gate tests this band, so it belongs in `sim/quay/forecast.ts`.
  - Due-out urgency and radio wording are in the sim already (`due.ts`, `radio.ts`); nothing else found.
- **Adopt:** yes, move `spreadSecs` into the forecast module and have the view import it.
- **Cost:** small, no behaviour change.

### 11. Ask before new dependencies
- **Where we are:** no runtime dependencies. The dev dependencies are TypeScript, Vite, Vitest and `@types/node`.
- **Adopt:** yes, but it's a line in `CLAUDE.md`, which is your file. **Your OK needed.**

## Suggested order (after you've read this)
1. The boundary test and the file-size prompt (tonight, step 7).
2. Split `sim.ts` (tonight, step 7, if the sweeps are clean).
3. Config tables, the `spreadSecs` move, typed events: one tidy branch, by day, before step C adds money.
4. Rewind, the asset rule and the dependency rule: when you decide.
