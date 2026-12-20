# Progress

_Updated before every merge to `main`._

## Current phase
**Phase 1 (Act I stints) built, ready for playtest.** Next: owner playtest, then Phase 2 plan.

## Done
- Step A: up to three ship cranes on one rail (gap, order, rail waits, late joiner, breakdowns), pooled or gang tractors, per-crane status, test scenarios (`docs/plans/STEP_A_PLAN.md`).
- Selectable text everywhere (owner rule, CLAUDE.md polish bar): main game panels no longer redraw under a press or a selection.
- Yard console: "RS1 orders" heading (codex: Orders), tap the Now line to show it on the block plan, TP "doing it now" fix, terminal-bar tooltips no longer overlap term tooltips; Now order chip, yard queue on the TP heading, roomier sections; stronger order chips; schematic flow shape on wide screens (yard between ship and gate); block plan above housekeeping, with row and bay labels; tap empty space to deselect; Now and queued order chips line up.
- Terminal bar over the map (BACKLOG #23): health strip, KPIs and Vessel merged into one row of tiles; folds to chips (starts folded on a phone).
- Pillars doc reviewed with the owner: P10–P12, phone tap-then-tap, attention, learnable people (real firms' names, legal risk flagged), rules as a toy, four more decisions, time compression, seeded challenges accepted; two extra checklist questions cut.
- Fun demo "Feed the crane" (three versions) tried and shelved: not fun yet; BACKLOG #19 to revisit.
- Phase 0: deterministic sim core, reservation traffic, STS + reach stacker ops, ship call, KPIs, debug view, soak (see CHANGELOG).
- Foundations: game loop with command log, input → action layer, saves, `?dev=1` dev menu, harness in `npm run check`, CI, per-branch previews, phone layout.
- Release `v0.1-playtest` (Phase 0 + foundations).
- Playtest feedback round 1: decision review pop-up; gate card UX pass; plain-English helper (`?plain=1`).
- Typed box-number correction at the gate (C3).
- Playtest feedback round 2 (`docs/playtest/PHASE1_FEEDBACK.md`): new landside layout with holding area, map controls and tap-for-info, console-first shift screen, gate card regrouped, guided first shift, dev truck sender.
- Two map views: site plan (to scale, aerial style) and schematic (every road at its true length; ship, yard, gate in order: top to bottom on wide screens, turned a quarter on a phone). Berth moved 50 m west for it.
- Gate camera conditions (A-028): varied photos; misreads (letters, digits, check digit) on the character the image makes hardest to read; near-miss seal discrepancies.
- Yard queue between the ship crane and the yard (A-033), in its own buffer of four bays off the quay (moved off the crane lanes after cranes parked over it).
- Yard console: ✕ and ▲▼ on queued orders; planned/leaving boxes in the block plan; corner tag for "you put it here"; selectable job text (owner requests).
- Yard due-out cues and housekeeping (owner request): truck collections booked 20–90 min ahead, slot hours on boxes, due soon/now marks, crane's next loads, "due out soon" list with tap-to-dig.
- Yard rules draft reviewed against the code (2026-12-19): 10 corrections (§0), new Q6 (auto housekeeping) and Q7 (load waits counted as yard waits).
- Yard rules frozen 2026-12-20 (`docs/plans/YARD_RULES.md`, tests `tests/yard-rules.test.ts` with must-fail checks): loads "get a box" (box and TP chosen at the yard, in the crane's order; BACKLOG #53), drops first come, first served (Q4: crane order tried, no better), reach stackers don't bury boxes due soon (Q5), yard-caused load waits counted as waiting for yard (Q7), longest-waiting tie-break (#58), no allowance for one-crane forecasts (#55). TR3/TR5 reworded.
- #57 TP wait timers and calls count only past a normal hand-over (learnt per kind); #56 Vessel tile with crane lines beside the forecast and a fixed height.
- Forecast spec frozen 2026-12-20: every rule FC1–FC14 has a test that fails when the rule is broken (checked by breaking each in the code).
- Forecast review built 2026-12-20 (FORECAST_SPEC §0, `tests/forecast-rules.test.ts`): one crane on the stored forecast (R1); "box?" / "or later" mark when the yard has no box left for a load (R2, owner option 1); a load at its TP counts only what's left (R3); ± band FC13 on the sim side; shift line FC14. Export cut-off logged as #60.
- #49 closed (no margin); #54 logged (fixed tractors shared by need once a crane finishes).
- Forecast spec (`docs/plans/FORECAST_SPEC.md`, FC1–FC12), draft for owner review; gate raised to 40 seeds × 4 scenarios (Feeder 700 added) and tighter marks, surprises left out (FC11, FC12); yard feed per transfer point. #52 built: measured yard feed (FC4), long crane follows the lanes (FC10); honesty gate 92–97% within 15 min, mean about 0.
- Tractor rules (`docs/plans/TRACTOR_RULES.md`, TR1–TR12): frozen 2026-12-18, one test per rule with a must-fail check (`tests/tractor-rules.test.ts`); found and fixed a held crane still being sent tractors; TR6 and TR9 seldom or never fire today (BACKLOG #47). Rail rules renamed RR1–RR9. Hold crane removed entirely (owner: no requirement); tests use breakdowns. TR13 (park loaded, BACKLOG #45) added after the freeze; #44 decided (no sim change, step C card 7). Long crane now by forecast finish (#46, exact; whether its users need a margin is #49). Tractor rules use the longest working crane (#50); lanes and sim share one stored forecast (#51; the long crane follows the expected re-split once the forecast spec fixes #52).
- Impact proposal v2, part 2: radio calls with go-there, map wait signals (both views), terminal health strip, truck wave in the yard stint (`docs/plans/IMPACT_PART2.md`).
- Impact proposal v2, part 1 (yard): causal traces ("what cost you time"), slot hints (first shift on), this-ship/next-ship and "yours" cues in the block plan, debrief with overall total + per-area grades + personal bests + biggest time losses.
- **Phase 1**: gate clerk stint and yard operator stint, with brief, debrief, score, codex v1 (34 terms), bots, fixtures, harness. Playtest guide: `docs/playtest/PHASE1.md`.

## In progress
- Overnight run 2026-12-18 (`docs/plans/OVERNIGHT.md`, report `docs/reports/overnight-2026-12-18.md`): deep sweeps, invariant audit, quay code review, architecture review, yard rules draft (`docs/plans/YARD_RULES.md`), `sim.ts` split into `src/sim/systems/`.
- Rail rework (`docs/plans/RAIL_REWORK_PLAN.md`, rules `docs/plans/RAIL_RULES.md`): R1–R6 done and on main (`722126d`): rail rules module, convoys, fixed-tractor fairness, yard feed limit, tractors to the quay (measured need, safe spot, queue limit, release when ready, front release; A-041), forecast fix (own cycle plus a wait per crane working; gate 78% / 82%). Next: "lights out" (`docs/plans/OVERNIGHT.md`: wider deep sweep, invariant audit, yard rules draft, sim.ts split), then tractor rules and a forecast spec before step C.
- Step A (several cranes on the real map): built, watch-only.
- Step B (crane lanes, berth supervisor, honest forecast, drag a bay with Your split / Hand back; `docs/plans/STEP_B_PLAN.md`): built, on main (64c4761). Steadier forecast (re-forecast every 10 min and on events) after owner feedback; fixed-scale sliding time line; gang shift changes; bays next to a working crane can be dragged (the forecast shows rail waits as "waits STSn"); bays drawn at their true times; Watch view (Menu → Watch view, `?watch=1`); tractor mode "gangs" renamed "fixed tractors"; bays move anywhere (any crane, any point, reorder), cranes take turns on the rail and the forecast shows the waits. Then (owner): the split counts rail waits (#35), a crane joining your split takes its share (#36), cranes travel in convoy (#26, built but switched off until #37), yard next-loads and drop/collect cues (#22, #24); playtest checklist `docs/playtest/STEP_B.md`. Next: owner playtest, then step C (`docs/plans/STEP_C_PLAN.md`, answered, ready to build). Calls, cards and grades come in step C.
- Impact proposal v2 (`docs/plans/IMPACT_PROPOSAL.md`): parts 1 (yard) and 2 (radio, signals, health, waves) built; next part 3 (gate as flow). C2 (more kinds of misread) parked (BACKLOG #20); C3 (typed correction) is built.

## Known issues
- On a phone the whole-map view is small; use My area or pinch. Wide screens get the flow schematic (yard between ship and gate); its lower-left corner is empty.
- Replay saves diverge after sim code changes: autosaves from other sim code now start fresh; imported save files still replay into the new sim (decisions.md).
- Per-area grades judge only what happened: a yard player who does nothing still gets A for rehandles (the overall total and productivity grade catch it).
- Default scenario: the crane waits ~30 min per call for tractors (backlog #7).
- On a phone the radio log sits below the console; the map ticker carries the latest calls.
- When the yard is slow, the holding area fills and admitted trucks wait in their gate lane (realistic; no gate metering yet).

## Next steps
0. Before step C: review and freeze the yard rules (`docs/plans/YARD_RULES.md`, Q1–Q5, with BACKLOG #53), forecast spec frozen 2026-12-20 (`docs/plans/FORECAST_SPEC.md`, FC1–FC14, `tests/forecast-rules.test.ts`). Done: overnight report Q1–Q3 (hold removed; TR13; #44 decided), tractor rules frozen 2026-12-18. Can wait until after step C: #54, #48, #47, #42.
1. Owner playtests round 2 (`docs/playtest/PHASE1.md`), starting with the guided first shift.
2. Owner playtests the yard changes.
3. Owner playtests the radio, signals, the yard stint's truck wave, and the yard's due-out cues and housekeeping list. Then part 3 (gate as flow), then `v0.2-playtest`.
4. Owner explores two new demos on the branch preview, each with its questions: `demos/bay/` (crane seat) and the quay demo's tractor gangs. Then answers plan Q3 (fold 2a into 2b?) and Q4 (keep, fold in or drop the crane and dispatcher stints).
5. Owner tries the shift manager demo (`demos/berths/`, branch preview): two ships, one rail of cranes, three gangs; its brief lists 5 questions.
6. Phase 2 plan revised to "running the ship" (owner liked the quay supervisor demo's mechanic; build it into the game, don't merge the demo): `docs/plans/PHASE2_PLAN.md`, Q1 (ships vary) and Q2 (yes) answered; Q3 and Q4 wait for the demos. Demo stays on the branch preview (`demos/quay/`). Gate part 3 parked by the owner ("it has its charms").
