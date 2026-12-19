# Forecast spec: the planner's finish times for a ship

> Rules are numbered FC1, FC2, … **Draft, 2026-12-19, for owner review.** Written from the code (`src/sim/quay/forecast.ts`, `src/sim/systems/shipPlan.ts`). Not frozen yet: once you agree the rules, each one gets its own test with a check that must fail when it is broken, as with `TRACTOR_RULES.md`.
> Not covered here: how the supervisor picks a split (`supervisor.ts`, A-036), the crane rules on the rail (`RAIL_RULES.md`) and the tractor rules (`TRACTOR_RULES.md`). The forecast reads all three. It changes none of them.

## 1. Definitions
- **Forecast**: for each crane, its remaining jobs in order, grouped by position (the lane "chips"), each with a start and an end time, plus the crane's waits on the rail. The ship's **last box** is the latest crane end.
- **Split as it stands**: each crane's remaining jobs as the sim holds them now.
- **Expected re-split**: the split the forecast expects the supervisor to make next, while a crane is joining or down.
- **Stored forecast**: the one the sim keeps (FC8). Everything except drag previews reads it.
- **Honesty gate**: the soak test that compares the forecast an hour before the last box with the real last box (`tests/stepb.soak.test.ts`).

## 2. Rules

**FC1 What it starts from.** The forecast starts from the sim's own state: each crane's remaining jobs in its order, its rail position and any gantry move in progress, the move it is working (only the part still to run), and the export boxes in the yard by zone. It uses no information the planner wouldn't have. *SIMPLIFIED.*

**FC2 Time per move.** A move takes the crane's own cycle plus a wait for tractors and the yard: `own × (1 + allowance) + wait × (1 + allowance) × max(1, nw)`. Both times are the standard times for that kind of move, measured on this terminal (`planTimes`). The allowance is 15% (A-036). Only the wait grows with the number of cranes working; the crane's own cycle does not. *SIMPLIFIED.*

**FC3 Cranes sharing the tractors (nw).** Pooled tractors: nw is the number of cranes working at that moment of the forecast. A crane that is down, not here yet, or finished takes no share. Fixed tractors: a crane keeps its share while it has work, down included. *SIMPLIFIED.* **The tractor favour is not modelled** (every working crane gets an equal share). See Q1 and #52.

**FC4 Yard feed.** A load waits for its box: each yard zone delivers one box every 150 s (`FEED_SECONDS`, A-040). The forecast takes the free zone with a box of the right kind, with about two boxes already on their way. A box already booked comes from its own zone. *SIMPLIFIED.*

**FC5 The rail.** The cranes move along the rail by the sim's own rail rules (`railDecide`), applied at each event (a move or job done, a crane back). Gantry moves use the planner's average speed. *SIMPLIFIED* (RAIL_RULES R9).

**FC6 Cranes not available.** A broken crane is back at the later of a minute from now and its repair guess. A joining crane starts at its join time. Until then each one stands on the rail as an obstacle (RAIL_RULES TC8). *SIMPLIFIED.*

**FC7 Expected re-split.** With the supervisor on and no split of yours in force:
- (a) a joining crane: the forecast uses the split the supervisor is expected to make when the crane arrives;
- (b) a broken crane: the forecast uses the expected re-split only if it saves at least 5 min (`MIN_SAVING`), as the supervisor would decide;
- (c) sticky: once the forecast has expected a split, it keeps it unless a fresh one is at least 5 min better (as a planner's plan is).

*SIMPLIFIED* (A-036).

**FC8 One stored forecast.** The sim works the forecast out at a fixed point of its step (before the tractors are dispatched), when an input changes and at least every minute, and stores it. The inputs are: a move started or done, a breakdown, repair or join, a split change, tractor mode, a supervisor or override toggle, a re-forecast. Only the sim's step writes it, so replays never depend on what the screen drew. *Technical rule* (BACKLOG #51).

**FC9 Who reads it.** The lanes ("done ~hh:mm"), the Ship tile, the long crane and the honesty gate all read the stored forecast. Drag previews ("what if I move this bay") are worked out on demand and never stored. *Technical rule.*

**FC10 Long crane.** The long crane is the working crane with the latest finish. **Interim:** it is ranked on the split as it stands, not on the expected re-split (FC7), so while a crane is joining or down the lanes' "long" mark can differ from the sim's long crane. #52 closes this gap.

**FC11 Honest.** Over the gate's 60 samples (20 seeds × 3 scenarios), an hour before the last box the forecast must be within: median error ≤ 10.5 min, at least 75% within 15 min, at least 70% inside the shown ± band, and a mean error of at least −6 min (it must not be too optimistic on average). *Owner's bar.*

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
10. **Realism:** planners do forecast with standard times and allowances. The equal tractor share (FC3) and the feed model (FC4) are simplified; see A-036 and A-040.
11. **Polish:** no traffic effect. Finish times update on events and once a minute, so they are steady to read.

## 4. Open questions
**Q1 (#52): rank the long crane on the expected re-split?** With FC10 ranked on the expected re-split, the tractor favour follows the crane that will be long after the re-split. Ships finish slightly faster, but the forecast gets more optimistic in three-crane (the late joiner):

| Seeds | Interim (current split) | Full #51 (expected re-split) |
|---|---|---|
| 1–20 | 80% within 15, mean −5.3 ✅ | 73%, −6.7 ❌ |
| 21–40 | 78%, −4.3 ✅ | 80%, −4.6 ✅ |
| 1–40 (combined) | ~79%, −4.8 | ~76%, −5.7 |

Three-crane mean an hour out: interim about −5.6 min, full about −8.3 min over 40 seeds. So the effect is real but small. It shows up in one scenario. On seeds 1–20 it tips the gate; on a fresh sample it doesn't. Things tried that don't fix it:
- refreshing the forecast more often (every 10 s): 73%;
- modelling the favour as a bigger tractor share for the favoured crane (FC3 with weights): worse, 67%, −6.8.

The last one suggests the favour isn't the gap. A probe on seed 8 (full #51) shows the forecast falling about 30 min over the last 1.5 h with no breakdown or re-split, then climbing back. That points at the end of the ship: the tractor share as cranes finish, or the yard feed for the last loads. Not diagnosed yet.

**Proposal:**
- (a) Keep the interim. It's merged and passes.
- (b) Diagnose the late-ship optimism in three-crane first (FC3/FC4 at the end of a ship). That is a forecast gap whichever way the long crane is ranked.
- (c) Then switch FC10 to the expected re-split once the gate passes on both seed sets.
- (d) Optional: run the gate on 40 seeds (about 5 min instead of 2.5 min), so one unlucky sample can't decide. That changes your bar, so it's your call.

**Q2 (#49):** does the fixed hand-over or the pooled favour need a margin when two cranes finish close together? Still open; separate from the forecast itself.
