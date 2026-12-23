# Progress

_Updated before every merge to `main`._

## Current phase
**Phase 2 (running the ship), between step B and step C.** Steps A and B are built and on main. The rail, tractor, yard and forecast rules are frozen, each rule with a test. Pre-step C review done 2026-12-20 (`docs/reports/pre-step-c-review.md`). #60 export cut-off re-measured: not needed now (exports are all in the yard before work starts); the false "box?" marks it was meant to fix were forecast bugs, now fixed. Step C in progress: C1 built (feed first, call / release a crane, gang shifts, fixed − / +, #54). C2a built (the supervisor's calls engine: breakdown, crane held, gangs past shift change, with previews; off until C3). C2b built (slow yard, no tractors #44, scripted late box, random breakdowns, #41 split fix, ± widens under repair). C3 built (main.ts / consoles.ts split; call cards above the crane lanes, pause-on-call setting, ☎ pill, radio; calls on in the sandboxes). Calls now trade time against labour (gang-hours); costs are kept in £. C4 built: Act I · 4, Quay controller night shift (2026-12-22). In the Act you now plan the crane split yourself, and the supervisor never re-splits; trucks come through the gate (2026-12-22). The split planner is drag and drop; STS3 joins late because it is finishing another ship at berth 2 (2026-12-22). Act I · 4 is now a short first-split level (the MV Wren, two cranes). The night shift is Act I · 5. The quay Act ladder is proposed in `docs/plans/QUAY_LADDER.md`; the owner chose the small feeder first and a real second berth (2026-12-22). Restows (via the quay) built in Act I · 5; the lashing hold in Act I · 4. C5 debrief causal trace built (where the time went; what-if replays). C6 built (2026-12-23): quay bots in the CI soak over every quay scenario, call invariants, best-vs-leave and preview-honesty gates; it found and fixed a held-crane rail deadlock and the gang-shift call's "give a bay" answer. Open: tuning the number of calls a night (measured 2–4 in Act I · 4, 3–7 in Act I · 5, against the plan's 6–12 decisions): owner question. Exports against the cut-off: dropped by the owner (2026-12-22); the scripted late box stays. Next: the owner's playtest of Act I · 4 (`docs/playtest/STEP_C.md`), then C5 (full causal trace in the debrief) and C6 (bots in the soak, tuning), then the rest of step C (`docs/plans/STEP_C_PLAN.md`, revised §10).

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
- Scenario menu in three groups (owner, 2026-12-21): Acts (numbered, in order), Sandbox (free play: `sb-three`, `sb-breakdown`, `sb-uneven`), Test runs (read-only). First visit opens Act I · 1.
- Step C, C2b (2026-12-21): slow yard, no tractors (#44) and late box calls; random breakdowns (seeded, own stream); #41 split engine fix for a middle-crane breakdown; FC12 ± widens under repair (`tests/step-c2.test.ts`).
- Step C, C3 (2026-12-21): call cards in the quay panel with previews and defaults, on-a-call setting (default slow to ×1, owner; pause on big calls is an option), ☎ pill on the map, calls on in the sandboxes (`tests/step-c3.test.ts`).
- Calls' cost trade-off (2026-12-21): labour in gang-hours (`src/sim/quay/labour.ts`); each answer's finish and gang-hours against the default; labour paid on the crane lanes (A-047).
- Cost ledger in £ (2026-12-21, owner): every gang shift, overtime spell and short-ship claim logged as it happens (`src/sim/ledger.ts`, rates `src/data/costs.ts`, all placeholders, A-048); `tests/ledger.test.ts`.
- Step C, C4 (2026-12-22): Act I · 4 Quay controller: night shift. Quay stint ending with the ship; debrief grades on time, labour, service, calls; tuned with bot players (A-049); BACKLOG #62 forecast bias after a breakdown (`tests/step-c4.test.ts`).
- Step C, C2a (2026-12-21): the supervisor's calls engine (`src/sim/quay/cards.ts`): breakdown, crane held by its neighbour, gangs past a shift change; answers with forecast previews and defaults; off until the card UI (A-046, `tests/step-c2.test.ts`).
- Step C, C1 (2026-12-20): crane lanes controls: Feed first (pooled), − / + tractors (fixed; #54 rule TR3 fixed (b3)), Call a crane, Release a crane with no bays; gang shifts counted (A-045, `tests/step-c1.test.ts`).
- #60 export cut-off re-measured 2026-12-20: no crane waits for a missing box (exports pre-stacked); false "box?" marks fixed (box on a reach stacker; box already with the crane). Not built; open for when trucks feed the worked ship.
- Forecast spec frozen 2026-12-20: every rule FC1–FC14 has a test that fails when the rule is broken (checked by breaking each in the code).
- Forecast review built 2026-12-20 (FORECAST_SPEC §0, `tests/forecast-rules.test.ts`): one crane on the stored forecast (R1); "box?" / "or later" mark when the yard has no box left for a load (R2, owner option 1); a load at its TP counts only what's left (R3); ± band FC13 on the sim side; shift line FC14. Export cut-off logged as #60.
- #49 closed (no margin); #54 logged (fixed tractors shared by need once a crane finishes).
- Forecast spec (`docs/plans/FORECAST_SPEC.md`, FC1–FC12), draft for owner review; gate raised to 40 seeds × 4 scenarios (Feeder 700 added) and tighter marks, surprises left out (FC11, FC12); yard feed per transfer point. #52 built: measured yard feed (FC4), long crane follows the lanes (FC10); honesty gate 92–97% within 15 min, mean about 0.
- Tractor rules (`docs/plans/TRACTOR_RULES.md`, TR1–TR12): frozen 2026-12-18, one test per rule with a must-fail check (`tests/tractor-rules.test.ts`); found and fixed a held crane still being sent tractors; TR6 and TR9 seldom or never fire today (BACKLOG #47). Rail rules renamed RR1–RR9. Hold crane removed entirely (owner: no requirement); tests use breakdowns. TR13 (park loaded, BACKLOG #45) added after the freeze; #44 decided (no sim change, step C card 7). Long crane now by forecast finish (#46, exact; whether its users need a margin is #49). Tractor rules use the longest working crane (#50); lanes and sim share one stored forecast (#51; the long crane follows the expected re-split once the forecast spec fixes #52).
- Impact proposal v2, part 2: radio calls with go-there, map wait signals (both views), terminal health strip, truck wave in the yard stint (`docs/plans/IMPACT_PART2.md`).
- Impact proposal v2, part 1 (yard): causal traces ("what cost you time"), slot hints (first shift on), this-ship/next-ship and "yours" cues in the block plan, debrief with overall total + per-area grades + personal bests + biggest time losses.
- **Phase 1**: gate clerk stint and yard operator stint, with brief, debrief, score, codex v1 (34 terms), bots, fixtures, harness. Playtest guide: `docs/playtest/PHASE1.md`.

## In progress
- Nothing mid-build. Owner playtest of this week's changes: `docs/playtest/STEP_B.md`, "New since 16 Dec" (step C doesn't wait for it).
- Earlier work now finished: overnight run 2026-12-18 (`docs/reports/overnight-2026-12-18.md`); rail rework R1–R6 (`docs/plans/RAIL_REWORK_PLAN.md`); step A (several cranes); step B (crane lanes, berth supervisor, honest forecast, drag a bay; `docs/plans/STEP_B_PLAN.md`); impact proposal parts 1–2 (part 3, gate as flow, parked by the owner).

## Known issues
- On a phone the whole-map view is small; use My area or pinch. Wide screens get the flow schematic (yard between ship and gate); its lower-left corner is empty.
- Replay saves diverge after sim code changes: autosaves from other sim code now start fresh; imported save files still replay into the new sim (decisions.md).
- Per-area grades judge only what happened: a yard player who does nothing still gets A for rehandles (the overall total and productivity grade catch it).
- Default scenario: the crane waits ~30 min per call for tractors (backlog #7).
- On a phone the radio log sits below the console; the map ticker carries the latest calls.
- When the yard is slow, the holding area fills and admitted trucks wait in their gate lane (realistic; no gate metering yet).

## Next steps
1. **Step C** (`docs/plans/STEP_C_PLAN.md`, §10 overrides): C1 built; C2 call engine (six cards, no restow; seeded random breakdowns, FC12 check); C3 starts by splitting `main.ts` and `consoles.ts`; C4 the stint (with #41); C5 debrief; about 5 sessions.
2. Owner playtests whenever ready: `docs/playtest/STEP_B.md` (step B and "New since 16 Dec"), and the older lists (`docs/playtest/PHASE1.md`) and demos on the branch preview.
- Can wait until after step C: #28, #29, #39, #42, #47, #48, #59, #61 (restow card).
