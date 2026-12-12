# 04 — Technical Architecture & Platform

## 1. Platform decision: chat artifacts first, or Claude Code?

**Recommendation:** build the *main game* in **Claude Code with a GitHub repo** from the start (or at the latest from Phase 2), and keep using **chat artifacts for quick mechanic experiments** like you've been doing. If you'd rather start in chat, that's fine for Phases 0–1 — but follow the "migration-ready" rules in §3 so the move is cheap.

| | Chat artifacts | Claude Code + GitHub |
|---|---|---|
| **Pros** | Instant to start; playable on phone straight away; nothing to install; great for one-mechanic studies. | Many files; real version control (undo anything, branches for experiments); automated tests; can grow to a full game; Claude can run the sim headless to check balance; GitHub Pages gives you a link you can playtest on your phone too. |
| **Cons** | One self-contained file per artifact; large files get slow and error-prone to edit; no tests; no history beyond versions; each conversation re-reads the whole file, so context fills up fast as the game grows. | Setup (Claude Code + GitHub account); a little more process; desktop-oriented for development (though playtesting can be anywhere). |
| **Main risks** | Hitting a size wall mid-game (~3–5k lines is where it starts to hurt); regressions with no tests; sim and UI tangled together, making migration a rewrite. | Over-engineering early; spending time on tooling not gameplay. Mitigate by keeping Phase 0 tiny. |

**Migration triggers** (move to Claude Code when any is true): the single file passes ~2,500 lines; a change breaks something that used to work; you want two versions side by side; Phase 2 starts.

## 2. Target stack (Claude Code)
- **TypeScript** + **Vite** (fast dev server, static build).
- **Rendering**: **PixiJS (WebGL)** for the world view from the start, to meet the visual bar in `07_POLISH_AND_QUALITY.md`; a throwaway Canvas 2D debug view is fine for Phase 0.
- **UI panels**: plain DOM or a light framework (Preact/Svelte) for TOS screens — tables, Gantt, lists are much easier in DOM than canvas.
- **Tests**: Vitest for sim rules and scenario regression.
- **Deploy**: GitHub Pages (static) so every build has a playable URL.
- No server; saves in `localStorage`/IndexedDB with export/import to a file.

## 3. Code structure (same shape in both modes)

```
/src
  /sim            # pure logic, NO DOM, NO rendering, NO Date.now/Math.random
    clock.ts      # time, event queue
    rng.ts        # seeded RNG
    entities/     # container, vessel, cranes, blocks, trucks...
    rules/        # stack rules, ship rules, release rules, gate rules
    actors/       # lines, central planner, truckers, customs, port authority
    dispatch/     # work instructions, automation tiers
    economy.ts
    kpi.ts
    commands.ts   # the ONLY way to change state from outside
    index.ts      # createSim(scenario, seed) -> { step, dispatch(command), getState, events }
  /data           # JSON: equipment specs, vessel classes, services, tariffs, codex
  /view
    world/        # canvas renderer
    tos/          # berth gantt, bay plan, yard view, job strips, gate, EDI inbox, KPIs
    codex/
  /scenarios      # Act I stints, Act II shifts, sandbox setups
/tests            # unit + scenario regression (run 8 game-hours headless, assert KPIs in range)
ASSUMPTIONS.md
BACKLOG.md
CHANGELOG.md
```

**Migration-ready rules for chat artifacts:** in the single HTML file, keep the same separation — one `<script>` section for `sim` (no DOM access, no `Math.random`), one for `data` (plain JSON objects), one for `view`. Then moving to Claude Code is mostly copy-and-split, not a rewrite.

## 4. Non-negotiable technical rules
1. Sim is **deterministic** (seeded RNG, fixed timestep, no wall-clock reads).
2. Views never mutate state; they send **commands**.
3. All tunables in **data**, with the realism tag and source alongside (e.g. `"gcrTarget": { "value": 28, "tag": "REAL", "src": "domain §4" }`).
4. **Headless scenario tests** guard balance: e.g. "Standard call, 4 cranes, 1,800 moves, competent auto-dispatch → BMPH in 80–120 and port stay < 24h" (tunable).
5. Performance budget: 60 fps world view with ~2,000 containers visible and ~100 moving agents on a mid-range laptop; sim able to run ×300 speed headless.
6. Save format versioned from day one.

## 5. Dev workflow with Claude
- **Hybrid branching.** Work happens on a working branch. When a task is done and all checks pass, merge into `main` and push. `main` is always playable and is the only thing playtested; playtestable builds are tagged on `main` (e.g. `v0.1-playtest`). Big experiments stay on their own branch until the owner says "merge it" or "bin it".
- Checks: `npm run check` before every merge (CI runs it on every push); `npm run soak` before merging sim changes. Each branch gets a Pages preview at `/preview/<slug>/`. Details in `docs/testing.md`; decisions in `docs/decisions.md`; status in `docs/progress.md`.
- Each phase updates `ASSUMPTIONS.md`, `CHANGELOG.md` and adds scenario tests.
- `BACKLOG.md` is numbered; "do N" builds item N.
- Keep experiments (e.g. RTG Operator, Block Plan, Gate In) as separate folders/branches or chat artifacts; port proven mechanics into `/src/sim` deliberately, not by copy-paste of whole prototypes.
