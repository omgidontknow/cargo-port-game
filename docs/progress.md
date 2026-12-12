# Progress

_Updated before every merge to `main`._

## Current phase
**Between Phase 0 and Phase 1.** Testing foundations are done. The Phase 1 plan is waiting for the owner's go-ahead.

## Done
- Phase 0: deterministic sim core, reservation traffic, STS + reach stacker ops, ship call, KPIs, debug view, soak (see CHANGELOG).
- Foundations:
  - game loop with command log;
  - input → action layer (mouse / keyboard / touch);
  - saves: autosave, export/import, schema v1 with migrations;
  - `?dev=1` dev menu: rungs (stubs), fixtures, time, grant (stubs), overlays, copy state;
  - headless harness in `npm run check`;
  - CI checks on every push;
  - Pages with per-branch previews;
  - phone layout.
- Working docs: CLAUDE.md, platforms, testing, decisions, progress.
- Release `v0.1-playtest` (Phase 0 + foundations) created by the owner on GitHub.

## In progress
- Nothing. Awaiting Phase 1 go-ahead.

## Known issues
- On a phone the world view starts small (the whole quay fits). Pinch to zoom. A proper phone camera comes with the PixiJS view (backlog #6).
- Replay saves diverge after sim code changes (decisions.md).
- Default scenario: the crane waits ~30 min per call for tractors (backlog #7).

## Next steps
1. Owner approves the Phase 1 scope (Act I: yard operator + gate clerk stints).
2. Build Phase 1. Add its rungs and fixtures to the dev menu and harness.
