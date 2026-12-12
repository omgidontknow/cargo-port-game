# Progress

_Updated before every merge to `main`._

## Current phase
**Phase 1 (Act I stints) built, ready for playtest.** Next: owner playtest, then Phase 2 plan.

## Done
- Phase 0: deterministic sim core, reservation traffic, STS + reach stacker ops, ship call, KPIs, debug view, soak (see CHANGELOG).
- Foundations: game loop with command log, input → action layer, saves, `?dev=1` dev menu, harness in `npm run check`, CI, per-branch previews, phone layout.
- Release `v0.1-playtest` (Phase 0 + foundations).
- Playtest feedback round 1: decision review pop-up; gate card UX pass; plain-English helper (`?plain=1`).
- **Phase 1**: gate clerk stint and yard operator stint, with brief, debrief, score, codex v1 (34 terms), bots, fixtures, harness. Playtest guide: `docs/playtest/PHASE1.md`.

## In progress
- Nothing. Awaiting the owner's Phase 1 playtest.

## Known issues
- On a phone the world view is small; the console below is the main screen. Pinch to zoom. Proper phone camera with the PixiJS view (backlog #6, #9).
- Replay saves diverge after sim code changes (decisions.md).
- Default scenario: the crane waits ~30 min per call for tractors (backlog #7).
- When the yard is slow, trucks back up from the yard line onto the gate road (realistic, but no gate metering yet).

## Next steps
1. Owner playtests Phase 1 (`docs/playtest/PHASE1.md`).
2. Fixes from the playtest, then `v0.2-playtest`.
3. Phase 2 plan (dispatcher: tractors by hand).
