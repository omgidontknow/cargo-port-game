# Forecast spec: the planner's finish times for a ship (frozen 2026-12-20)

> Rules are numbered FC1–FC14. **Frozen 2026-12-20** after review (§0; owner: "go"). Written from the code (`src/sim/quay/forecast.ts`, `src/sim/systems/shipPlan.ts`). Every rule has a test with a check that must fail when it is broken (§0, tests), as with `TRACTOR_RULES.md` and `YARD_RULES.md`. A change to the forecast now goes through this spec first.
> Not covered here: how the supervisor picks a split (`supervisor.ts`, A-036), the crane rules on the rail (`RAIL_RULES.md`) and the tractor rules (`TRACTOR_RULES.md`). The forecast reads all three. It changes none of them.

## 0. Review 2026-12-20: spec against the code, and recommendations
Read against `forecast.ts`, `shipPlan.ts`, `stdtimes.ts`, `sim.ts` and the view after the yard rules freeze. **R** = recommendation. **Owner 2026-12-20:** the forecast feeds the supervisor and the split engine (several cranes), so R2 got a closer look; go with the rest. **Built 2026-12-20:** R1, R2 (as a mark, option 1), R3, R4 (FC13), R5–R8 written in below; tests in `tests/forecast-rules.test.ts`. Gate after: seeds 1–40 median 6.6 min, 93% within 15, 94% inside ±, mean +1.5 (Feeder 700 median 3.1, 40/40).

**Gaps and one bug**
- **R1 (bug, FC8): one crane is a different path.** The forecast is stored and the standard times refreshed every 10 min only with several cranes (`sim.ts` step). With one crane the forecast is worked out on demand, and its standard times are the ones from the moment work started. So the Feeder 700 part of the gate mostly checks the priors (tuned to the sim), not the planner learning. *Recommend:* the same path for one crane (store, refresh every 10 min), then re-run the gate. Small change; the player doesn't see a one-crane forecast today (see Q5). **Built** (FC8).
- **R2 (FC4): exports not in the yard yet.** If no box of a load's kind is in the yard, the forecast assumes no wait. Since "get a box" (P2) a crane can wait "box not in yard", 3–49 min per 10 h in the tests, so the forecast is optimistic there. The planner does know when exports are due: their trucks are booked (VBS). *Recommend:* a load whose kind is short takes its box no earlier than the next booked arrival of that kind (and is marked on its chip); with no booking, as now. Needs a gate run. **Not possible as written:** only the yard stint books trucks ahead; in the ship scenarios nobody knows when the next export truck comes. **Owner: option 1, mark it, don't guess** (FC4 (d)); the real cause, exports still arriving during loading, is BACKLOG #60 (export cut-off). *Re-measured 2026-12-20 (#60):* wrong cause. Every export is in the yard before work starts, and no crane waited "box not in yard" in 5 ship scenarios × 10 h (the 3–49 min counted cranes that weren't waiting). The marks (about 15% of samples) were false: a free box on a reach stacker during a dig wasn't counted, and a load whose box the crane already had still drew one. Both fixed; a natural run now has no mark.
- **R3 (FC4): a load already at its TP** gets a full fresh cycle in the forecast; it should only get what's left of it. Small; makes the last minutes steadier. **Built** (FC4 (c)).
- **R4 (new FC13): the ± band is not in the spec.** FC11 marks it ("≥ 70% inside ±") but it is defined only in the view: 25% of the time left, rounded to 5 min, at least 10 min (A-036). *Recommend:* write it in as FC13 and move it into the sim side, so the gate and the screen can't drift apart. **Built** (FC13; `spreadSecs` in `forecast.ts`, used by the lanes and the gate).

**Spec text that doesn't say what the code does**
- **R5 (FC2):** a move's own part is the lower of the crane's recent pace and its own cycle; the move in hand counts only what's left; for a load, the second half of the crane's own cycle runs after the box arrives (so the yard wait overlaps the first half). Write these in. **Done** (FC2).
- **R6 (FC3):** with pooled tractors, a crane gantrying or held on the rail takes no share of the tractors in the forecast (the sim's own tractors still queue for it). SIMPLIFIED; write it in. **Done** (FC3).
- **R7:** stale text: `StdTimes.feed`'s comment (still "from the tractor being sent", "one TP per zone"); Q2 is about the tractor rules and #49 is closed (no margin), so close it here. **Done** (comment fixed; Q2 closed).
- **R8:** the shift line on the Ship tile ("shift 04:00: STS2 runs over · +1 gang") reads the forecast but no spec covers it. Either a rule here or its own short spec when gang shifts are built (BACKLOG #30). **Done:** FC14, a short rule here.

**Tests (one per rule, with a must-fail check; frozen 2026-12-20)**
- Already covered: FC4 (`stepb.test.ts`: feed measured, per-TP), FC8/FC9 (`tractor-rules.test.ts`: one stored forecast), FC10 (tractor rules), FC11/FC12 (the gate, `stepb.soak.test.ts`).
- Added 2026-12-20: R1 (FC8 one crane), R2 (FC4 (d)), R3 (FC4 (c)), FC13.
- Added on freeze (`tests/forecast-rules.test.ts`): FC1 (the true repair time, the RNG and how deep a box is buried change nothing; the engineer's guess does), FC2 (`jobTimes`, `moveSeconds`: the formula, the move in hand, no allowance with one crane), FC3 (a broken crane: pooled takes no share, fixed keeps it), FC5 (a crane held on the rail is forecast held by the same crane: 99–100% agreement in three-crane), FC6 (available times; no work before), FC7 (`useResplit`: joining always, repaired only with 5 min saved, sticky; in the sim, a piled-up split is expected to be re-split, an even one isn't), FC14 (over / maybe).
- Each was checked by breaking the rule in the code: the test fails.

**New question**
- **Q5: show the last box for a one-crane ship?** Today the Vessel tile shows "last box ~hh:mm ±" only with several cranes. With R1 done it would be honest for one crane too (Feeder 700 median miss 2 min). **Owner 2026-12-20: no, keep it hidden for one crane.**

## 1. Definitions
- **Forecast**: for each crane, its remaining jobs in order, grouped by position (the lane "chips"), each with a start and an end time, plus the crane's waits on the rail. The ship's **last box** is the latest crane end.
- **Split as it stands**: each crane's remaining jobs as the sim holds them now.
- **Expected re-split**: the split the forecast expects the supervisor to make next, while a crane is joining or down.
- **Stored forecast**: the one the sim keeps (FC8). Everything except drag previews reads it.
- **Honesty gate**: the soak test that compares the forecast an hour before the last box with the real last box (`tests/stepb.soak.test.ts`).

## 2. Rules

**FC1 What it starts from.** The forecast starts from the sim's own state: each crane's remaining jobs in its order, its rail position and any gantry move in progress, the move it is working (only the part still to run), and the export boxes in the yard by zone. It uses no information the planner wouldn't have. *SIMPLIFIED.*

**FC2 Time per move.** A move takes the crane's own cycle plus a wait for tractors and the yard: `own × (1 + allowance) + wait × (1 + allowance) × max(1, nw)`. Both times are the standard times for that kind of move, measured on this terminal (`planTimes`). The allowance is 15% (A-036); a ship worked by one crane gets none (*changed 2026-12-20, BACKLOG #55*: the allowance is for cranes getting in each other's way). Only the wait grows with the number of cranes working; the crane's own cycle does not. The own part is the lower of the crane's recent pace and its own cycle. The move in hand counts only what's left of its standard time. For a load, the second half of the crane's own cycle runs after the box arrives, so a wait on the yard overlaps the first half. *SIMPLIFIED.*

**FC3 Cranes sharing the tractors (nw).** Pooled tractors: nw is the number of cranes working at that moment of the forecast. A crane that is down, not here yet, or finished takes no share. A crane gantrying, or held on the rail, takes no share either (the sim's own tractors still queue for it). Fixed tractors: a crane keeps its share while it has work, down included. *SIMPLIFIED.* **The tractor favour is not modelled** (every working crane gets an equal share). See Q1 and #52.

**FC4 Yard feed.** A load waits for its box. Each transfer point hands out one export box per **transfer-point cycle**, and a zone has as many as its layout gives it: one each in the four-reach-stacker yard (the multi-crane scenarios), two in the two-reach-stacker yard (default, Feeder 700, the stints). The cycle is timed from the tractor's arrival at the stand until it has left with the box (*changed 2026-12-20, yard rules P7*: the TP is now taken at the yard, not at dispatch). The planner measures that cycle like the other standard times (`StdTimes.feed`: prior 210 s, then the running average of the last ~60 boxes; A-040). - (a) A load not yet given a box takes one from the free zone that has a box of its kind, with about two boxes already on their way.
- (b) A box already booked to a load comes from its own zone; one already off the stack has no yard wait.
- (c) A load whose tractor is already at its transfer point gets only what's left of that cycle: its box is ready at the later of now and arrival + cycle (*2026-12-20, R3*).
- (d) A load for which the yard has no box of its kind left (those there go to earlier loads in the forecast) gets no yard wait: nobody knows when the next one comes in. It is not guessed but **marked**: the first such load per crane shows "box?" on the lanes, that crane's finish reads "done ~hh:mm+" ("or later"), and the last box gets the same "+" when it is that crane's (*2026-12-20, R2, owner option 1*). The supervisor and the split engine read the same unmarked numbers. One-crane ships show no forecast (Q5). A box a reach stacker is moving aside counts in its zone; a load whose box is with the crane draws none (*2026-12-20, #60 re-measure*). Today every export is in the yard before work starts, so the mark shows only when a box really is missing (step C's late box).

*SIMPLIFIED.*
(Until 2026-12-19 this was a fixed 150 s, the reach stacker's own cycle. The stand is really taken about 380 s per box, because it's booked from dispatch, so the forecast thought the yard could feed the last loads more than twice as fast as it does. That was the end-of-ship optimism behind #52. Fixed the same day: the first version fed one box per zone, which made the forecast in the two-reach-stacker yard too pessimistic, by up to 3 min an hour out on Feeder 700. That's why FC11 now includes Feeder 700. Gate trucks also use the transfer points; the forecast leaves that out, SIMPLIFIED.)

**FC5 The rail.** The cranes move along the rail by the sim's own rail rules (`railDecide`), applied at each event (a move or job done, a crane back). Gantry moves use the planner's average speed. *SIMPLIFIED* (RAIL_RULES R9).

**FC6 Cranes not available.** A broken crane is back at the later of a minute from now and its repair guess. A joining crane starts at its join time. Until then each one stands on the rail as an obstacle (RAIL_RULES TC8). *SIMPLIFIED.*

**FC7 Expected re-split.** With the supervisor on and no split of yours in force:
- (a) a joining crane: the forecast uses the split the supervisor is expected to make when the crane arrives;
- (b) a broken crane: the forecast uses the expected re-split only if it saves at least 5 min (`MIN_SAVING`), as the supervisor would decide;
- (c) sticky: once the forecast has expected a split, it keeps it unless a fresh one is at least 5 min better (as a planner's plan is).

*SIMPLIFIED* (A-036).

**FC8 One stored forecast.** With one crane or several (*one crane too since 2026-12-20, R1*: before, a one-crane forecast was worked out on demand and its standard times were never refreshed after work started), the sim works the forecast out at a fixed point of its step (before the tractors are dispatched), when an input changes and at least every minute, and stores it. The inputs are: a move started or done, a breakdown, repair or join, a split change, tractor mode, a supervisor or override toggle, a re-forecast. Only the sim's step writes it, so replays never depend on what the screen drew. *Technical rule* (BACKLOG #51).

**FC9 Who reads it.** The lanes ("done ~hh:mm"), the Ship tile, the long crane and the honesty gate all read the stored forecast. Drag previews ("what if I move this bay") are worked out on demand and never stored. *Technical rule.*

**FC10 Long crane.** The long crane is the working crane with the latest finish in the stored forecast (FC8), expected re-split included, so it is always the crane the lanes mark as long. (From 2026-12-19, BACKLOG #52; before, it was ranked on the split as it stands.)

**FC11 Honest.** The gate runs 40 seeds × 4 scenarios (uneven ship, three-crane, breakdown, and Feeder 700: one crane in the two-reach-stacker yard): 160 samples, taken an hour before the last box. Over those samples the forecast must meet all of these:
- median error ≤ 7 min;
- at least 85% within 15 min;
- at least 70% of finishes inside the shown ± band (forecasts 1–4 h out);
- mean error between −4 and +4 min, so a forecast that drifts too pessimistic fails as well as one too optimistic.

*Owner's bar* (raised 2026-12-19, from Q3; was 20 seeds, median ≤ 10.5, ≥ 75% within 15, mean ≥ −6). At the change, the forecast did: median 4.7 min, 94% within 15 min, 97% inside the ±, mean −0.4 min (three scenarios). With Feeder 700 added: median 6.0, 94%, 98% inside, mean +1.9. The gate takes about 5 min.

**FC13 The ± band.** The ± shown with a forecast time is 25% of the time left, in 5 min steps, at least 10 min (`spreadSecs` in `forecast.ts`, A-036). The lanes, the Vessel box, the shift line (FC14) and the gate's "inside ±" mark (FC11) all use this one function. *INVENTED* (from the measured errors). *Added 2026-12-20, R4.*

**FC14 The shift line.** "shift 04:00: STS2 runs over · +1 gang" reads the stored forecast. Ahead of the next shift change, a working crane whose finish is later than the change + its ± (FC13) runs over and needs a gang from the next shift; within ± of the change it is "maybe". Once a change has passed during the ship, the line says how many cranes carried on after it. Each crane keeps its own gang (A-037). *SIMPLIFIED.* *Added 2026-12-20, R8; gang shifts proper are BACKLOG #30.*

**FC12 Surprises don't count against the forecast.** A breakdown is meant to surprise the planner and make the player adapt, so a miss it causes is not a forecast fault.
- (a) A sample with a breakdown starting after it (and before the last box) is left out of every mark.
- (b) A sample taken while a crane is under repair counts for the ± band only, not for the point marks (median, within 15, mean). The engineer's repair estimate (70–130% of the real time) is soft information, shown as the ±.
- (c) A breakdown that has already started is known information: the forecast must handle it, so later samples count in full.

The gate reports how many samples it left out. Today none are: the only breakdowns are scheduled ones, all over before the samples are taken. (a) and (b) matter once breakdowns can strike at random. Later (step C): give surprises their own check, so that the forecast reacts within a few minutes of a breakdown and its ± widens. *Owner's rule, 2026-12-19.* **Done 2026-12-21 (C2b):** the ± widens under repair by 30% of the engineer's remaining guess (`spreadNow`); `tests/step-c2.test.ts` checks the forecast moves within 5 min of a breakdown on the long crane and the ± widens, then narrows on repair; the gate's ± check uses the ± shown at the time. Random breakdowns exist (scenario `randomBreaks`), so (a) and (b) now matter.

## 3. Checklist (00_AGENCY §7)
1. **Pillar:** read the situation and plan ahead. The forecast is the planner's tool for that.
2. **Decision:** which bays to move between cranes, when to call in a crane, pooled or fixed tractors, which crane to favour. The forecast shows the cost of each choice before you make it (drag previews).
3. **On the map:** yes. The lane chips and finish times sit under the cranes.
4. **Uncertain information:** yes. The ± band shows uncertainty, and the forecast is honestly imperfect (FC11).
5. **Seeing it go wrong:** a finish time that slips, and rail waits drawn in the lanes.
6. **Tracing it back:** the chips show which bays and which waits make a crane long.
7. **Automation:** the supervisor's re-split is forecast as rules (FC7). You can override it (your split turns FC7 off).
8. **Decision density:** no change.
9. **Calm to pressure:** no change.
10. **Realism:** planners do forecast with standard times and allowances, and they know the yard's rate per area from experience. The equal tractor share (FC3) and the feed model (FC4) are simplified; see A-036 and A-040. Resolved 2026-12-20 (BACKLOG #53, yard rules §P): a load's transfer point is now taken only once the tractor is at the yard.
11. **Polish:** no traffic effect. Finish times update on events and once a minute, so they are steady to read.

## 4. Open questions
**Q1 (#52): rank the long crane on the expected re-split? Resolved 2026-12-19.** Ranking it that way failed the gate on seeds 1–20 (73% within 15 min, mean −6.7) and passed on seeds 21–40. The forecast was optimistic in three-crane either way. The full ranking only made it worse.
- **Cause:** at the end of a ship, the last loads sit in few zones. A crane waiting on a load then holds about 2 tractors while it needs 4, with 7–9 idle. Its next loads can't be handed out because the zone's one transfer point is taken, about 385 s per box. The forecast assumed 150 s (FC4). Modelling the tractor favour (a bigger share for the favoured crane) made the forecast worse, so the favour was never the gap.
- **Fix:** the planner measures the transfer-point cycle (FC4), and the long crane follows the stored forecast (FC10).
- **Honesty gate after the fix:**

| Seeds | Before (interim) | After |
|---|---|---|
| 1–20 | 80% within 15, mean −5.3 | 92%, mean −0.8 |
| 21–40 | 78%, mean −4.3 | 97%, mean 0.0 |
| Three-crane, seeds 1–20 | mean −4.7 | mean −2.7 |
| Three-crane, seeds 21–40 | mean −6.5 | mean −1.6 |

Ships are no slower (three-crane is about 6 min faster than main's baseline). The marks themselves are unchanged. Raising them is your call (Q3).

**Q2 (#49):** does the fixed hand-over or the pooled favour need a margin when two cranes finish close together? **Closed 2026-12-20:** #49 is closed with no margin; it belongs to the tractor rules, not the forecast.

**Q3: raise the gate's marks? Resolved 2026-12-19: raised, on 40 seeds (FC11); surprises left out (FC12).** The marks (median ≤ 10.5, ≥ 75% within 15, mean ≥ −6) were set to what the forecast did before the rail rework. It now does much better: 92–97% within 15 min, median 3–5.5 min, mean about 0. Tighter marks would catch a future slip sooner. The gate's own comment says raising them is BACKLOG. Your call.

**Q4 (#55): one crane reads pessimistic.** With one crane, the forecast an hour out is about +9 min (Feeder 700: 37/40 within 15 min). The 15% allowance on every move (A-036) offsets bunching and small delays that show up with several cranes; one crane has little of either, so the allowance is pure padding. This was already the case before #52. Options: an allowance that scales with the cranes working, or a measured allowance (like the feed). Not urgent: it passes the gate, and a cautious forecast is the safer miss. **Done 2026-12-20:** no allowance with one crane (Feeder 700 median miss 7.6 → 2.1 min); taking it off a multi-crane ship's last crane as well made breakdown forecasts optimistic, so that was not done.
