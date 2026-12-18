# Tractor rules: tractors between the yard and the quay cranes

> Rules are numbered TR1, TR2, … (not T1, which is a tractor).
> **Draft for review (2026-12-18), not frozen.** Written from the code as it is (rail rework R6, `src/sim/systems/tractors.ts`), not a change. Every rule below is what the sim does today and passed the overnight sweeps (800 runs). Once you freeze it, each rule gets its own test, and a rule changes only if a test fails, as with `RAIL_RULES.md`.
> Not covered here: the crane rules on the rail (`RAIL_RULES.md`) and the yard side of a transfer point (`YARD_RULES.md`). The tractor rules read two things from the crane side and change neither: **is the crane stopped**, and **how long is its wait likely to be** (TR10).
> Proposals waiting their turn: BACKLOG #45 (loaded tractor waits in holding), #44 (crane with no tractors), Q1 (a short hold).

## 1. Definitions
- **Job**: one box move for a crane (a discharge or a load). Each crane works its jobs in a fixed **order**.
- **Holding area**: the tractor park between the yard and the quay. **Quay road**: the shared road from holding to the crane lanes. **Lane**: one lane per crane, one way, under the crane.
- **Released**: a tractor allowed out of holding towards its crane. **Out**: released and on the quay road or in the lane, not yet done at the crane.
- **Stopped crane**: broken down, held by the player, or waiting its turn on the rail (from the crane rules).
- **Round trip**: how long a tractor is away on one of a crane's jobs: drive, yard waits and handling, but not its queuing at the crane. Measured, smoothed (a fifth of the way to each new trip).
- **Cycle**: the crane's own time per move, its waits left out. Measured, smoothed the same way.
- ***N***: the number of tractors on the quay fleet (all of them, busy or free).
- ***W***: the number of working cranes: on the quay, working the ship alongside, with moves left.
- **Need**: round trip ÷ cycle, the tractors a crane needs never to wait. Before anything is measured: a guess from the drive to the middle of the yard and back at about 5 m/s, plus 2 min yard handling.

## 2. Rules

**TR1 Order.** A crane's jobs are given to tractors strictly in its order: job *k*+1 never before job *k*. A crane's tractors reach it in that order. *SIMPLIFIED.*

**TR2 Order kept at the holding area.** Every tractor going to a crane passes through the holding area.
- (a) At the entrance, a tractor drives straight through only if its job is its crane's next job to release and the release conditions (TR7) are met. Otherwise it parks in a free holding space.
- (b) A parked tractor leaves only when its job is its crane's next job to release and the release conditions (TR7) are met.
- (c) After the holding area, tractors keep their order: the quay road and the lanes are one way and no tractor passes another.

*INVENTED* (a dispatcher's sequencing, simplified to one checkpoint).

> Note (not part of the rule): tractors often reach the holding area out of order, because yard waits and transfer points differ; TR2 puts them back in order before the shared road. Out of order at the crane would deadlock it: a crane works only the tractor for its current job, and a wrong one in the lane blocks the right one behind it. The sim also checks each tractor leaving holding is the next in order and stops with "release order broken" if not (a bug guard; it has never fired).

**TR3 Who gets a free tractor.** Two modes, chosen by the player (dispatch: pooled or fixed tractors).
- **Long crane**: the working crane with most moves left on this ship. *SIMPLIFIED*: really the crane with the latest finish, which sets the ship's finish (BACKLOG #46).
- **Pooled:**
  - (a) The free tractor goes to the crane with the lowest score: tractors it holds ÷ its weight.
  - (b) Weight 1.6 for the **favoured crane**: the one the player picked ("favour STS2"), or the long crane if the player picked none. Weight 1 for the others. *INVENTED* (A-035).
  - (c) A crane already holding need + 1 is skipped while any other crane wants a tractor.
- **Fixed:**
  - (a) Each crane has a number of tractors: the player's numbers if set, otherwise all tractors split evenly between the cranes with work.
  - (b) A crane with no work left gives its number to the long crane.
  - (c) A free tractor moves to the crane furthest below its number. A tractor changes crane only when free, never mid-job.
  - (d) Each crane draws only on its own tractors; when several want one, the crane with fewest tractors on its work goes first. *SIMPLIFIED.*
- A stopped crane is never offered a free tractor.

> Note (not part of the rule): **feed first** (step C plan) is the player's version of the favoured crane: a priority "capped at need". Not built yet; when it is, it replaces (b) and this rule is amended.

**TR4 Cap.** A crane *holds* every tractor with a job for it: driving to it, queued, under it, or taking its box to the yard. It is given no more tractors once it holds its cap:
- (a) its need, rounded up, + 2;
- (b) when *W* is 2 or more: also at most (*N* − 1) ÷ (*W* − 1), rounded down, so the other working cranes together can never hold every tractor;
- (c) the cap is the smaller of (a) and (b), and at least 1. When *W* is 1, (a) alone.

*INVENTED* (A-041).

> Note (not part of the rule): *N* = 12, *W* = 3: (b) gives 11 ÷ 2 = 5, so any two cranes hold at most 10 and one tractor is always left for the third. A crane needing 3.4 gets (a) 4 + 2 = 6, so its cap is 5. Rule (a) also applies to a crane working alone: in soak-cranes seed 6 all twelve tractors queued at the one working crane and jammed the lanes when it broke down.

**TR5 Which tractor.** For a load: the free tractor nearest the box's transfer point. For a discharge: the free tractor nearest the crane's lane. *SIMPLIFIED.*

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

**TR8 Queue room.** Every bay of a ship alongside leaves room in its crane lane, before the shared road, for 3 tractors nose to tail. Worked out from the queue limit, the tractor length and the gap, so it follows any change to them. *INVENTED.*

**TR9 Hand back.** A stopped crane not expected back before a tractor could drive to it from holding gives back the empty tractors parked in holding for it, newest job first. It stops at the first one that isn't parked empty there, so its order stays whole. Their jobs go back to unassigned. *INVENTED.*

**TR10 Expected wait.**
- Broken down: the engineer's estimate (a guess, not the truth).
- Waiting on the rail: what is left of the position of the crane in its way, at that crane's measured cycle, plus that crane's own wait if it is waiting too (up to three deep).
- Waiting on a crane that is held or not working: unknown, treated as endless (see Q1).

**TR11 Front release on a long wait.** A stopped crane expecting to wait more than 1.5 of its round trips lets the empty tractor at the front of its queue go: first the one parked under it, then each one as it reaches the front. Every tractor behind moves up one job, and the last job goes back to unassigned (undoing only the back keeps the order whole). This happens only when every tractor with a job for that crane is empty and none is driving out of holding or through a junction. *INVENTED* (owner, R6). One loaded tractor stops it (BACKLOG #45).

## 3. Questions open (not decided)
- **Q1 A short hold.** TR10 treats a held crane's wait as endless, so cranes waiting behind it hand back tractors (TR9, TR11) even for a 30-second hold. A real hold control arrives with step C; decide then.
- **Q2 Loaded tractors at a long repair** wait however long it takes (TR11). Your proposal is BACKLOG #45.
- **Q3 A crane with no tractors** while all are queued at stopped cranes: BACKLOG #44, step C card 7.

## 4. Tests to write once frozen
One test per rule, each set up so the rule decides the outcome, plus one that must fail if the rule is removed. They become part of `npm run check`.
