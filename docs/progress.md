# Progress

_Updated before every merge to `main`._

## Current phase
**Phase 1 (Act I stints) built, ready for playtest.** Next: owner playtest, then Phase 2 plan.

## Done
- Phase 0: deterministic sim core, reservation traffic, STS + reach stacker ops, ship call, KPIs, debug view, soak (see CHANGELOG).
- Foundations: game loop with command log, input → action layer, saves, `?dev=1` dev menu, harness in `npm run check`, CI, per-branch previews, phone layout.
- Release `v0.1-playtest` (Phase 0 + foundations).
- Playtest feedback round 1: decision review pop-up; gate card UX pass; plain-English helper (`?plain=1`).
- Typed box-number correction at the gate (C3).
- Playtest feedback round 2 (`docs/playtest/PHASE1_FEEDBACK.md`): new landside layout with holding area, map controls and tap-for-info, console-first shift screen, gate card regrouped, guided first shift, dev truck sender.
- Two map views: site plan (to scale, aerial style) and schematic (every road at its true length, bent into an L to fit the screen; turned on its side on a phone). Berth moved 50 m west for it.
- Gate camera conditions (A-028): varied photos; misreads (letters, digits, check digit) on the character the image makes hardest to read; near-miss seal discrepancies.
- Impact proposal v2, part 1 (yard): causal traces ("what cost you time"), slot hints (first shift on), this-ship/next-ship and "yours" cues in the block plan, debrief with overall total + per-area grades + personal bests + biggest time losses.
- **Phase 1**: gate clerk stint and yard operator stint, with brief, debrief, score, codex v1 (34 terms), bots, fixtures, harness. Playtest guide: `docs/playtest/PHASE1.md`.

## In progress
- **Fun demo "Feed the crane"** (`demos/feed-the-crane/`, branch `claude/quirky-franklin-o1t2ue` preview only): tractor dispatching mini-game, v3 (attention-bound: 8 tractors waiting on your orders). Awaiting owner playtest: merge it or bin it.
- Design pillars `docs/00_AGENCY_AND_FUN.md` added as the top design source; Claude's "Proposed addition" blocks await the owner's accept or cut.
- Impact proposal v2 (`docs/plans/IMPACT_PROPOSAL.md`): part 1 (yard) built; next part 2 (radio calls, map signals, health strip, waves). C2 (more kinds of misread) awaits a decision; C3 (typed correction) is built.

## Known issues
- On a phone the whole-map view is small; the schematic turns on its side to help, or use My area or pinch.
- Quay-only scenarios (Phase 0) leave the corner of the schematic's L empty.
- Replay saves diverge after sim code changes (decisions.md).
- Per-area grades judge only what happened: a yard player who does nothing still gets A for rehandles (the overall total and productivity grade catch it).
- Default scenario: the crane waits ~30 min per call for tractors (backlog #7).
- When the yard is slow, the holding area fills and admitted trucks wait in their gate lane (realistic; no gate metering yet).

## Next steps
1. Owner playtests round 2 (`docs/playtest/PHASE1.md`), starting with the guided first shift.
2. Owner playtests the yard changes; accept/cut the proposed pillar additions; decide C2.
3. Impact proposal part 2 (radio calls, map signals, health strip, waves), then part 3 (gate as flow), then `v0.2-playtest`.
4. Phase 2 plan (dispatcher: tractors by hand), with the pillars' §7 checklist.
