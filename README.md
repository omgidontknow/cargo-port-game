# Cargo Port Game

A container terminal simulation game (working title *Stack Overflow*, home terminal Coldharbour): real systems, real jargon, from a hands-on career to running (and building) a whole terminal.

- Working agreement for Claude: `CLAUDE.md`
- Design and realism docs: `docs/`
- Status: see `docs/progress.md`. What to try in Phase 0: `docs/playtest/PHASE0.md`.
- Play: https://omgidontknow.github.io/cargo-port-game/ · branch previews: `/preview/`

## Run
```
npm install
npm run dev        # http://localhost:5173 (add ?dev=1 for the dev menu)
npm run check      # type-check + tests (incl. 8 h headless harness) + build: before every merge
npm run soak       # 20 seeds x 7 game-days + stress (several minutes): before merging sim changes
npm run build      # static build in dist/
```
URL options: `?dev=1`, `?fixture=<id>`, `?scenario=default|starved|soak|crane-only&seed=1&speed=30&t=3600`, `?new=1`, `?paused=1`. Details: `docs/testing.md`.

## Code layout
`src/sim` headless deterministic simulation (no DOM, no Math.random, no wall clock). `src/data` tunables with realism tags. `src/game` loop + saves. `src/input` actions and bindings. `src/view` debug view (Canvas 2D; PixiJS arrives with the style frame). `tests` unit, scenario, invariant, soak.
