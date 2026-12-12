# Cargo Port Game

A container terminal simulation game (working title *Stack Overflow*, home terminal Coldharbour): real systems, real jargon, from a hands-on career to running (and building) a whole terminal.

- Working agreement for Claude: `CLAUDE.md`
- Design and realism docs: `docs/`
- Status: **Phase 0** (simulation core + debug view). What to try: `docs/playtest/PHASE0.md`.

## Run
```
npm install
npm run dev        # debug view at http://localhost:5173
npm test           # type-check separately with: npm run typecheck
npm run soak       # 20 seeds x 7 game-days + stress (takes several minutes)
npm run build      # static build in dist/ (deployed to GitHub Pages from main)
```
URL options: `?scenario=default|starved|soak|crane-only&seed=1&speed=30&t=3600` (start at game second t).

## Code layout
`src/sim` headless deterministic simulation (no DOM, no Math.random, no wall clock). `src/data` tunables with realism tags. `src/view` debug view (Canvas 2D; PixiJS arrives with the style frame). `tests` unit, scenario, invariant, soak.
