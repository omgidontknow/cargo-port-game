# Tractor rules: tractors between the yard and the quay cranes

> Rules are numbered TR1, TR2, … (not T1, which is a tractor).
> **Frozen 2026-12-18.** Each rule has its own test in `tests/tractor-rules.test.ts` (part of `npm run check`), with a check that must fail when the rule is broken. A rule changes only if a test fails or you change it, as with `RAIL_RULES.md`. Written from the code (rail rework R6, `src/sim/systems/tractors.ts`); writing the tests found one gap, fixed: a held crane was still sent tractors (TR3 says a stopped crane never is).
> Not covered here: the crane rules on the rail (`RAIL_RULES.md`) and the yard side of a transfer point (`YARD_RULES.md`). The tractor rules read two things from the crane side and change neither: **is the crane stopped**, and **how long is its wait likely to be** (TR10).
> Proposals waiting their turn: BACKLOG #48 (loaded tractor back to the yard on a very long repair); question Q3 (§3). Added after the freeze (owner, 2026-12-18): TR13 (BACKLOG #45). #44 decided: no sim change beyond TR13; step C's call card 7.
> **Scope.** TR1–TR3, TR5, TR6 and TR12 apply always. TR4, TR7–TR11 and TR13 apply only with two or more cranes on the rail; with one crane there is no cap and no release limit, and a stopped crane is not treated as stopped (its tractors queue for it).

## 1. Definitions
- **Job**: one box move for a crane (a discharge or a load). Each crane works its jobs in a fixed **order**.
- **Holding area**: the tractor park between the yard and the quay. **Quay road**: the shared road from holding to the crane lanes. **Lane**: one lane per crane, one way, under the crane.
- **Released**: a tractor allowed out of holding towards its crane (or kept on by a dual cycle, TR6). **Out**: released and on the quay road or in the lane, not yet done at the crane.
- **Stopped crane**: broken down, or waiting its turn on the rail (from the crane rules). (The hold command was removed altogether on 2026-12-18; the tests use breakdowns instead.)
- **Round trip**: how long a tractor is away on one of a crane's jobs: drive, yard waits and handling, but not its queuing at the crane. Measured, smoothed (a fifth of the way to each new trip).
- **Cycle**: the crane's own time per move, its waits left out. Measured, smoothed the same way.
- ***N***: the number of tractors on the quay fleet (all of them, busy or free).
- ***W***: the number of working cranes: on the quay, working the ship alongside, with moves left. A stopped crane with moves left counts.
- **Need**: round trip ÷ cycle, the tractors a crane needs never to wait. Before anything is measured: a guess from the drive to the middle of the yard and back at about 5 m/s, plus 2 min yard handling.

## 2. Rules

**TR1 Order.** A crane's jobs are given to tractors strictly in its order: job *k*+1 never before job *k*. A crane's tractors reach it in that order. *SIMPLIFIED.*

**TR2 Order kept at the holding area.** Every tractor going to a crane passes through the holding area.
- (a) At the entrance, a tractor drives straight through only if its job is its crane's next job to release and the release conditions (TR7) are met. Otherwise it parks in a free holding space.
- (b) A parked tractor leaves only when its job is its crane's next job to release and the release conditions (TR7) are met.
- (c) After the holding area, tractors keep their order: the quay road and the lanes are one way and no tractor passes another.

*INVENTED* (a dispatcher's sequencing, simplified to one checkpoint).

> Note (not part of the rule): tractors often reach the holding area out of order, because yard waits and transfer points differ; TR2 puts them back in order before the shared road. Out of order at the crane would deadlock it: a crane works only the tractor for its current job, and a wrong one in the lane blocks the right one behind it. The sim also checks each tractor leaving holding is the next in order and stops with "release order broken" if not (a bug guard; it has never fired).

**TR3 Which crane is served next.** Whenever a tractor is free, the next job handed out goes to a crane chosen as below; TR5 then picks which free tractor does it. Two modes, chosen by the player (dispatch: pooled or fixed tractors).
- **Long crane**: the working crane with the latest forecast finish on this ship (the forecast the lanes show, with the supervisor's expected re-split while a crane is down or joining: BACKLOG #52, FORECAST_SPEC FC10), which sets the ship's finish. *REAL* (changed 2026-12-19, BACKLOG #46; was most moves left). Worked out again when the forecast's inputs change and at least every minute. It is exact, not damped: whether a rule using it needs a margin is decided per rule (BACKLOG #49).
- **Pooled:**
  - (a) The crane with the lowest score is served: tractors it holds ÷ its weight. A tie goes to the lower crane number.
  - (b) Weight 1.6 for the **favoured crane**: the one the player picked ("favour STS2"), or, if the player picked none, the **longest working crane**: of the cranes on the quay with work and not broken down, the one with the latest forecast finish (*changed 2026-12-19, BACKLOG #50*: the long crane itself may be broken down). Weight 1 for the others. *INVENTED* (A-035).
  - (c) A crane already holding need + 1 goes after every crane that doesn't (a soft limit; TR4's cap, need + 2, is the hard one).
- **Fixed:**
  - (a) Each crane has a number of tractors: the player's numbers if set, otherwise all tractors split evenly between the cranes with work.
  - (b) A crane with no work left gives its number to the longest working crane (as in pooled (b); *changed 2026-12-19, BACKLOG #50*).
  - (b2) *Added 2026-12-18 (a test failed: CI soak, fixed tractors 5/5/1 with 10 tractors left STS3 none and the ship stalled).* If the numbers add up to more than the fleet, the biggest is cut by one until they fit (the lower crane number on a tie). Every crane with work keeps at least one while another has two or more.
  - (b3) *Added 2026-12-20 (step C, BACKLOG #54).* Once a crane on this ship has finished (no work left) and two or more cranes still have work, the player's numbers and the even split give way: the long crane gets tractors up to its need (round trip ÷ cycle, rounded up), and the rest go to the other working cranes in proportion to their need (largest remainder; a tie to the lower crane number). With one crane left working, it gets them all. (b2) still applies. *INVENTED* (A-045).
  - (c) A tractor with no job moves to the crane furthest below its number. A tractor changes crane only when free, never mid-job.
  - (d) Each crane draws only on its own tractors; when several want one, the crane with fewest tractors on its work goes first (a tie: the lower crane number). *SIMPLIFIED.*
  - (e) Switching from pooled to fixed: every tractor with a job (driving to the yard or crane, parked in holding, queued in the lane or under the crane) joins the crane that job is for. Tractors with no job are shared out by (a)–(c) above, so a crane already over its number gets none until it drops below.
- Either mode: a crane is served only if it is on the quay and not stopped, has a job without a tractor, and holds fewer than its cap (TR4).
- Either mode: a crane whose next job is a load is passed over until the yard holds more boxes that fit it (same ship, weight class and size, not given to another job) than tractors already sent for that kind of box (`YARD_RULES.md` P2). *Changed 2026-12-20 (yard rules §P, owner sign-off): a free transfer point is no longer needed; the tractor takes one at the yard.* By TR1 the crane's later jobs wait too. The crane's status says why: "waiting: box not in yard" (the late box, step C card 3) while no tractor has the job; once one has it, "waiting: yard (no free TP)" or "waiting: yard (box)" (P4, P5; counted as waiting for yard, Q7).

> Note (not part of the rule): **feed first** (step C, built 2026-12-20) is the player's pick of the favoured crane in pooled (b): the same weight 1.6 and caps, no new rule (owner, pre-step C review). With fixed tractors the player sets numbers with − / + instead (fixed (a)).

**TR4 Cap.** A crane *holds* every tractor with a job for it: driving to it, queued, under it, or taking its box to the yard. It is given no more tractors once it holds its cap:
- (a) its need, rounded up, + 2;
- (b) when *W* is 2 or more: also at most (*N* − 1) ÷ (*W* − 1), rounded down, so the other working cranes together can never hold every tractor;
- (c) the cap is the smaller of (a) and (b), and at least 1. When *W* is 1, (a) alone.

*INVENTED* (A-041).

> Note (not part of the rule): *N* = 12, *W* = 3: (b) gives 11 ÷ 2 = 5, so any two cranes hold at most 10 and one tractor is always left for the third. A crane needing 3.4 gets (a) 4 + 2 = 6, so its cap is 5. Rule (a) also applies to a crane working alone: in soak-cranes seed 6 all twelve tractors queued at the one working crane and jammed the lanes when it broke down.

**TR5 Which tractor.** For a load: the free tractor nearest (by road) the yard queue entry; one already at a transfer point counts as 0 (*changed 2026-12-20, yard rules §P*). It is sent with no box; box and transfer point are chosen at the yard (`YARD_RULES.md` P3–P5); it collects the box, then goes to the crane through the holding area (TR2). For a discharge: the free tractor nearest the crane's lane; it drives to the crane empty through the holding area. *SIMPLIFIED.*

**TR6 Dual cycle.** A tractor that has just delivered an export box under a crane, and is now empty in that crane's lane, takes the crane's next discharge on the spot, without going back to the holding area, when all of these hold:
- (a) that discharge is the crane's next tractor job in its order;
- (b) no other tractor has been released for it;
- (c) the crane's stop for that box is at or ahead of the tractor in the lane (lanes are one way);
- (d) with fixed tractors, the tractor belongs to that crane.

Otherwise it goes back to the holding area as usual. This is the one exception to TR2's route through the holding area; the order (TR1) still holds. *REAL* (dual cycling: a tractor brings an export and leaves with an import, saving an empty trip).

**TR7 Release from holding.** With several cranes, a tractor leaves holding for its crane only when all three hold:
- (a) the crane can use it, or a stopped crane is expected back before the tractor could get there (TR10);
- (b) fewer than **3** of the crane's tractors are out (one under the crane, two queued; *INVENTED*, A-041);
- (c) **safe spot**: there is room for it in the crane's own lane, behind the tractors already out, nose to tail. It never queues on the shared quay road. *REAL* (zone control from vehicle traffic practice).

**TR8 Queue room.** A layout requirement, checked every tick, not a decision: every bay of a ship alongside leaves room in its crane lane, before the shared road, for the queue limit of TR7(b) (3) tractors nose to tail. Worked out from that limit, the tractor length and the gap, so it follows any change to them. *INVENTED.*

**TR9 Hand back.** A stopped crane not expected back before a tractor could drive to it from holding (the same test as TR7(a)) gives back the tractors parked in holding for its discharges (empty), newest job first. It stops at the first one that isn't parked empty there, so its order stays whole. Their jobs go back to unassigned. *INVENTED.*

**TR10 Expected wait.**
- Broken down: the engineer's estimate (a guess, not the truth).
- Waiting on the rail: what is left of the position of the crane in its way, at that crane's measured cycle, plus that crane's own wait if it is waiting too (up to three deep).
- Waiting on a crane that is not on the quay: unknown, treated as endless.
- Not stopped: 0.

**TR11 Front release on a long wait.** A stopped crane expecting to wait more than 1.5 of its round trips lets the empty tractor at the front of its queue go: first the one parked under it, then each one as it reaches the front. Every tractor behind moves up one job, and the last job goes back to unassigned (undoing only the back keeps the order whole). This happens only when all of these hold: the crane is not holding a box; every tractor with a job for it is empty (on its way to a discharge); none is between leaving holding and the lane, or crossing a junction; and every tractor behind can reach the stop of the job it moves up to (lanes are one way). The tractor let go becomes free and goes to the holding area. *INVENTED* (owner, R6). One loaded tractor stops it; TR13 moves a loaded one out of the way first.

**TR12 Free tractors.** A tractor with no job drives to the holding area and parks in a free space. The holding area has a space for every tractor (*N* or more spaces). *INVENTED* (layout requirement: today true in every scenario, 8–12 spaces for 0–12 tractors, but not checked; the sim stops with "holding area full" if it ever fails).


**TR13 Park loaded (added 2026-12-18, BACKLOG #45).** A stopped crane expecting to wait more than 1.5 of its round trips, not holding a box, with a loaded tractor (an export box for it) at the front of its queue, sends every tractor out on the quay for it on past the crane and round to the holding area. Each keeps its job and box and waits there like any tractor not yet released, so the order stays whole and the loaded one goes back first after the repair; empty ones parked there are then handed back (TR9). Only when the crane has not started on the loaded one (lowering onto its box), none is between leaving holding and the lane, or crossing a junction, and the holding area has a space for each. *INVENTED* (owner; A-042). A very long repair could send the box back to the yard instead (BACKLOG #48).

## 3. Questions open (not decided)
- ~~Q1 A short hold.~~ Closed 2026-12-18: the player can no longer hold a crane.
- ~~Q2~~ Closed 2026-12-18: loaded tractors at a long repair park in holding (TR13).
- **Q3 A crane with no tractors** while all are queued at stopped cranes: BACKLOG #44, step C card 7.
- ~~Q4~~ Closed 2026-12-18 (hold button removed; a held crane's own wait is now unknown too). Was: **a held crane is two things at once.** To the cranes waiting behind it, its hold is endless (TR10), so they give tractors back. To itself, its own wait is 0, so tractors keep being released to it (TR7(a)) and it never hands any back (TR9, TR11). Both can't be right. Options: (a) one estimate for both, "unknown" (it keeps what it has, gets no more); (b) decide with Q1 when a real hold control arrives in step C.

## 4. Tests (`tests/tractor-rules.test.ts`)
Fixed (b3) and feed first: `tests/step-c1.test.ts` (each with a must-fail check).

A watcher checks every decision, tick by tick, on six real runs (pooled, fixed, a breakdown, a switch to fixed, a favoured crane, one crane, and a crane broken down twice while discharging), judging each against the sim's own unbroken functions. Rules with a formula (TR3 crane choice, TR4 cap, TR10 expected wait) are also tested on set-up cases. Every rule has a must-fail run that breaks it on purpose; the test fails if the watcher misses it.

**Findings while writing them (not changes):**
- **TR6 never happens** in any scenario today (28 runs, 8 h each, checked). Ships discharge a bay before loading it, so a tractor that has just delivered an export box almost always finds the crane's next job is another load. Its conditions are checked whenever it does happen, and the must-fail run shows the check works. Real dual cycling (discharge and load in the same bay visit) needs ship plans that mix them: BACKLOG #47.
- **TR9 almost never happens.** It needs every empty for the stopped crane parked at its holding space, but some are usually queued in the holding road behind loaded ones (TR2), so the hand-back stops at the first. TR11 (front release) does the work in practice (3 to 5 times a run). Checked whenever it happens; must-fail run included.
