# Cargo Port Game — working agreement

A single-player **container terminal simulation game** (working title *Stack Overflow*, home terminal **Coldharbour**). Built phase by phase so I can playtest each phase while the next is built.

## What I want
- **Real container-terminal systems**, simulated as closely as practical, including ones automated today. Automation is something the player earns and configures, not something that removes the player.
- **Real terms and concepts taught in context** (bay plan, crane split, rehandle, VGM, last free day, COARRI…).
- **Fun first.** Realism serves the fun.
- **Growth**: a hands-on career prologue that widens into running the whole terminal, then building and expanding it, then a greenfield terminal from nothing.
- **Very high polish**, visually and in execution. Nothing may visibly break: no vehicles driving through each other, no gridlock, no stuck agents.
- I'm not a port professional. Protect the game from my (and your) unrealistic assumptions.

## Read first (source of truth, in priority order when they conflict)
1. `docs/07_POLISH_AND_QUALITY.md`: the quality bar. Traffic is correct by construction (space reservation, no ghosting), invariants, test regime, art direction.
2. `docs/02_DOMAIN_REFERENCE.md`: how real terminals work. Every mechanic must trace to it.
3. `docs/06_REALISM_PROTOCOL.md`: REAL / SIMPLIFIED / INVENTED tags and `ASSUMPTIONS.md`.
4. `docs/01_GAME_DESIGN_BRIEF.md`: vision, journey, play priorities, UI.
5. `docs/03_SYSTEMS_SPEC.md`: simulation model.
6. `docs/04_TECH_ARCHITECTURE.md`: stack and code structure.
7. `docs/05_BUILD_PLAN.md`: phases and acceptance criteria.

If something in the docs is wrong about real ports, say so and propose a correction.

## Rules
1. **Tag every mechanic** REAL, SIMPLIFIED or INVENTED. Log SIMPLIFIED and INVENTED items in `ASSUMPTIONS.md`. Never present an invented mechanic as real.
2. **Don't invent domain facts.** If unsure, check with web search and cite the source, or ask me, or mark it unverified.
3. **Manual first, automate when it hurts.** Automation unlocks after the player has felt the problem. It is configurable, imperfect and overridable.
4. **Play priorities**, in order: live dispatching, planning puzzles, building & layout, business & contracts.
5. **Teach in context.** Real terms where a real operator sees them, with a tap/hover explanation and a codex entry.
6. **The simulation is the truth.** It is headless and deterministic (seeded RNG, fixed timestep). Views send commands and never mutate state.
7. **Containers only, in depth.** Pilots, tugs, customs, lines and truckers are external actors, not run by the player.
8. **No visible bugs ship.** No ghosting, teleporting or cheating watchdogs. A known visible glitch blocks a phase.

## Stack
TypeScript + Vite, PixiJS (WebGL) for the world view, DOM for control (TOS) panels, Vitest for tests, GitHub Pages for playable builds. Details in `docs/04_TECH_ARCHITECTURE.md`.

## Git workflow (hybrid)
- Work on the session branch (e.g. `claude/...`). Commit after each change that works, with a short clear message, and push the branch.
- When a task is done and all checks pass ("Run/check it" below), merge it into `main` and push `main`.
- `main` must always be playable. I only playtest `main`.
- Tag playtestable builds on `main`, e.g. `v0.1-playtest`.
- Big or risky experiments stay on their own branch until I say "merge it" or "bin it".
- Never commit broken code. Finish it or revert it.

## "Run/check it" means, before every commit
- Type-check and unit tests pass.
- Headless invariant + soak tests pass (see `docs/07_POLISH_AND_QUALITY.md` §3–4): zero overlaps, zero deadlocks, containers conserved.
- Browser smoke test for UI changes; screenshots for visual changes.
- `ASSUMPTIONS.md`, `BACKLOG.md` and `CHANGELOG.md` updated in the same commit.

## How to work with me
- I often read on my phone: keep replies short and put detail in files.
- Make routine changes without asking. If a change touches lots of files or removes features, tell me first.
- After each change: what changed and how to test it.
- **"backlog: …"** adds an item to `BACKLOG.md` (numbered) without building it. **"do N"** builds item N.
- When I ask "is it realistic?", answer first and wait before building.
- If something I ask for would break realism badly, tell me the real-world version first and let me choose.
- Use subagents only when I ask.

## Where we are
Design review done (doc fixes committed). Building Phase 0 (`docs/05_BUILD_PLAN.md`).
