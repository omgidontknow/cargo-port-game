# Rail rules: how quay cranes share one rail

> **Renamed 2026-12-18 (owner):** the rules are RR1, RR2, … (were R1, R2, …), so they can't be mistaken for the rail rework steps R1–R6.
> Step R1 of `docs/plans/done/RAIL_REWORK_PLAN.md`. Agreed with the owner on 2026-12-16 (answers in §6) and reviewed again on 2026-12-17 (fixes in §7).
> **Frozen 2026-12-17 (owner).** A rule changes only if a test fails. The failing case and the proposed fix go to the owner first.
> **Amended 2026-12-17 (owner agreed):** four fixes found by the tests and the soak (§8), marked *[fix 1–4]* below.
> These rules replace everything the sim's rail code does today. The forecast plays exactly the same rules, from the same module.

## 1. Definitions
- **Rail**: the line 20–395 m along the quay. Each crane *c* has a position *x(c)* on it (its centre).
- **Order**: cranes are numbered west to east, STS1, STS2, … That order never changes.
- **G** (the gap): 20 m. REAL: legs and booms can't overlap; anti-collision systems hold the distance.
- **Ship position *p***: one hatch section, either a 40 ft bay or two 20 ft bays under one cover (e.g. "25·27"). It covers the rail interval [*lo(p)*, *hi(p)*]. A crane works it from anywhere inside that interval.
- **Next position *p(c)***: the position of the first job in *c*'s queue. It is undefined when the queue is empty.
- **States.** Every crane is in exactly one state at each tick. Take the first that applies:
  1. **Stopped**: broken down, or not yet on the quay (the player hold was removed 2026-12-18). It cannot move. A crane becomes Stopped only when it is not Moving: a Moving crane finishes its move first.
  2. **Working**: *x(c)* is inside [*lo*, *hi*] of *p(c)*. It stays Working while its next job is at that position. *[fix 4]* It starts Working only once every neighbour's span is at least G from the whole of [*lo*, *hi*] (a neighbour that hasn't started its own position counts where it stands, or along its move); until then it is Free, with a request. A crane closing up behind a leader (RR8) is exempt. Short gantry moves inside its own position also count as Working, not Moving, and are never requests:
     - between the two 20 ft bays under one hatch (about 6–7 m);
     - the end of a gantry once inside its position.
  3. **Moving**: gantrying to a destination it was allowed to start for (RR1, RR8). It finishes the move even if its next position changes meanwhile (re-split); its new request starts when it stops.
  4. **Free**: any other case (idle, or waiting).
- **Span *s(c)***: the rail a crane occupies.
  - Moving: from *x(c)* to its destination.
  - Working: [*lo*, *hi*] of *p(c)*.
  - Otherwise: just *x(c)*.
- **Stretch** of a crane *c* with a next position: [min(*x(c)*, *lo(p(c))*), max(*x(c)*, *hi(p(c))*)], from where it stands to the far end of the whole position.

## 2. Rules

**RR1 Safety.** Two parts:
- **RR1a The gap (absolute).** For every two cranes *a* < *b* (west to east), at every tick: *x(b)* − *x(a)* ≥ G. Cranes never pass. Nothing overrides RR1a. (REAL)
- **RR1b Starting a move.** A crane may start a move to a destination only if:
  - its span for that move stays at least G from every other crane's span (*[fix 4]* for a move to its own position, the span includes the whole position), and
  - the move doesn't enter an area claimed by another crane's request (RR5), unless this crane is the one that claim reserves and the move is its own move-aside.

  RR8 is the only exception to the first condition. RR1a still holds during it.

**RR2 Request.** A crane *c* has a **request** exactly when:
- *p(c)* is defined,
- *c* is not Working, and
- *c* is not Stopped.

**RR3 Request time.** Each crane with work has a time *T(c)*.
- *T(c)* is set to the current time when it is unset and either:
  - *c* first has a request (RR2), or
  - *c* is reserved by another crane's request (RR5) while its queue is not empty.
- *T(c)* is cleared only when *c* becomes Working, or its queue becomes empty.
- Nothing else changes *T(c)*: being moved aside, a change of *p(c)* (re-split), being Stopped, and anything another crane does all leave it as it is.

The rail rules carry only two things from one tick to the next: each crane's *T*, and each move in progress (its destination). Everything else is worked out afresh each tick.

**RR4 Priority.** Requests are considered in order of *T*, earliest first. Ties go to the lower crane number. (SIMPLIFIED: see §6 Q2.)

**RR5 Cranes in the way, claims and reservations.**

The **cranes in the way** of *c*'s request are every crane, on either side, that must move so that *c*'s stretch is at least G clear. Counting outward from *c*:
- the *k*-th crane east must end at or beyond *hi(stretch)* + *k*·G;
- the *k*-th crane west must end at or before *lo(stretch)* − *k*·G.

*[fix 3]* For this, a Moving crane counts where its move ends, except a crane moving aside, which counts where it stands until it gets there (so it stays reserved and its order isn't cancelled half way).

The **required spot** of each such crane is that limit. It always lies on the rail, because impossible requests can't exist (RR5a).

Each tick, requests are considered in RR4 order. For each request by *c*:
1. If *c* is itself reserved by an earlier request this tick, *c*'s request **waits**. It reserves and claims nothing.
2. Otherwise, if any crane in the way is **Stopped**, the request is **blocked**. It reserves and claims nothing.
3. Otherwise, if any crane in the way is already reserved by an earlier request this tick, the request **waits**. It reserves and claims nothing.
   *[fix 1]* It also waits if its claim (its stretch plus the move-aside paths it would claim) would come within G of a claim granted earlier this tick. One exception: the stretch of the neighbour it may set off behind (RR8) doesn't count, because that crane is leaving it.
4. Otherwise the request is **granted**:
   - It **claims** its stretch, plus each crane in the way's path to its required spot.
   - It **reserves** every crane in the way:
     - each **Free** one is ordered to move aside to its required spot (RR6);
     - each **Working** one keeps working its position (RR7);
     - each **Moving** one finishes its move.
   - *c* may start its move as soon as RR1b allows.

**RR5a Impossible requests.** A request is **impossible** if its cranes in the way can't all reach their required spots within the rail: the rail ends before they can stand G apart beyond the stretch.

It reduces to a fixed range per crane. With *n* cranes on the rail (joining ones included: they stand on it), STS*k* can only ever work positions inside [20 + (*k*−1)·G, 395 − (*n*−*k*)·G], so that all its neighbours fit on either side. A position outside that range can't be given to that crane.
- An impossible request can never be granted, so it must never exist.
  - The drag preview refuses a drop that would create one, and says why: "STS2 and STS3 can't get out of the way: the rail ends at bay 38".
  - The supervisor never makes such a split.
  - A re-split that would create one is refused.
- (REAL: a physical limit, not a rule choice. It is the one exception to "no order is refused".)

**RR6 Move aside.**
- A move-aside order exists only while the request that reserved the crane exists and is granted this tick. When the order disappears, the crane stops where it is.
- While reserved, a crane obeys only its move-aside order: its own request waits (RR5.1). One exception: if the crane's own stretch lies entirely at or beyond its required spot in the direction it is being moved, it goes to its own position instead. Its own move already clears the way, so the order only stops it being cut short. *[fix 2]* This applies only if RR1b (or RR8) lets it start that move now; otherwise it moves aside to the required spot.
- A move-aside is not a request. The crane's own request, if it has one, keeps its own *T* (RR3).

**RR7 Finishing a position.** A Working crane is never ordered to move. It moves aside only after it stops being Working, i.e. once it has finished every job at that position, hatch cover included. (§6 Q1.)

**RR8 Setting off behind a moving crane.** A crane *c* may start a move that RR1b would refuse only because a neighbour *n* ahead is Moving the same way. All of these must hold:
- *n* is Moving towards a position of its own (not moving aside);
- *n*'s destination, with its whole position, ends at least G beyond *c*'s destination, with *c*'s whole position;
- *c*'s move needs no claimed area (RR1b's second condition still applies).

During the move *c* keeps at least G behind *n* at every tick (RR1a). It reaches its destination once *n* has stopped beyond it. This is an independent move to *c*'s own destination, not a convoy (owner). Turning RR8 off may change timing; it must never change which request is granted next.

**RR9 Reasons.** Every crane that is neither Moving nor Working shows one reason, from the rule that holds it:
- "waiting for STS*n*: broken down / not here yet" (RR5.2, a Stopped crane in the way);
- "STS*n* goes first" (RR5.1 or RR5.3, an earlier request);
- "waiting for STS*n* to finish bay *b*" (RR7, a Working crane in the way);
- "waiting for STS*n* to pass" (RR1b, a Moving crane);
- "moving aside for STS*n*" (RR6).

The forecast uses this same module and shows the same reasons. It applies the rules at each forecast event (a move done, a crane arriving or repaired), not every tick. That's the same rules on coarser timing, and it is expected, not a mismatch.

## 3. What these rules guarantee (to be proven by tests)
- **G1 Safety.** RR1a holds at every tick, for any player input: bays moved anywhere, any order, breakdowns, cranes joining.
- **G2 No starvation.** Every request with no Stopped crane in its way is granted within a bounded time, because:
  - its *T* never resets (RR3);
  - earlier requests go first (RR4), and nobody enters a claimed area (RR1b);
  - each crane in the way is Free (it moves at once), Moving (it finishes its move) or Working (it finishes one position, RR7).
- **G3 Blocked waits are real.** A request blocked by a Stopped crane reserves and claims nothing (RR5.2). It never delays a request that doesn't need that crane, and it keeps its *T* for when the crane can move again.
- **G4 Determinism.** The same state always gives the same orders.
- **G5 No impossible request.** No reachable state has an impossible request (RR5a), whatever the player and the supervisor do.

## 4. Test cases (each becomes an automated test of the rail module)
Given → when → then.
- **TC1** (soak-cranes 4): STS1 and STS2 each need a position beyond the other.
  - The earlier *T* is granted first; the other crane moves aside.
  - The other is granted next.
- **TC2** (soak-cranes 8): STS1 and STS3 both need positions beyond STS2, which is Free.
  - The earlier *T* goes first, then the other.
  - Neither waits forever.
- **TC3** (soak-fixed 10): a crane due to break down is Free until it actually breaks down. Until then it can be ordered aside.
- **TC4** (soak-cranes 10): STS2 finishes a position at 10:00 with work left and is reserved at once for STS3.
  - *T*(STS2) = 10:00.
  - Once STS3 is Working, STS2's request is the earliest and is granted before any later request by STS1.
- **TC5:** when a move-aside order's request is granted and its crane is Working, the order disappears that tick and the moved crane stops.
- **TC6:** a crane with an empty queue has no request and no *T*. It is never reserved with a *T*, and it never holds up another request except by standing in its way (when it is moved aside).
- **TC7:** STS1 is Stopped and STS2 needs to pass it.
  - STS2's request is blocked and claims nothing.
  - STS3's request, which doesn't need STS1, is granted.
  - When STS1 can move again, STS2 keeps its original *T*.
- **TC8:** a crane not yet on the quay (joining) is Stopped. It can't be ordered aside, and requests needing it are blocked with "not here yet".
- **TC9 (claim):** STS2 is granted and STS3 is ordered aside to its required spot. STS4, not in the way and with a newer *T*, wants to move into that spot. STS4 may not start that move (RR1b) until STS2 is Working.
- **TC10 (reserved crane's own request):** STS3 is reserved to move east for STS2, but its own next position is west of its required spot. STS3 moves east and its own request waits. If its own next position is east of the required spot, it goes straight there (RR6 exception).
- **TC11 (both sides):** STS2 stands partly inside its next position, with STS1 too close on the west and STS3 too close on the east. Both are in the way and both are reserved.
- **TC12 (setting off behind):** STS3 may set off behind a Moving STS2 only if STS2's destination position ends at least G beyond STS3's. If not, STS3 waits with "waiting for STS2 to pass".

- **TC13 (impossible):** STS1, STS2 and STS3 are on the rail. Dropping a bay near the east end onto STS1, with too little rail left east of it for STS2 and STS3, is refused with the reason. The supervisor's split never does it.
- **TC14 (within a position):** STS1 Working at "13·15" moves from bay 13 to bay 15. It stays Working, makes no request, and can't be ordered aside.

Plus exhaustive checks of G1, G2 and G5 over every reachable state of 2–4 cranes on a small rail.

## 5. What the player sees (unchanged, now always true)
- On the quay: cranes moving aside, labelled "moving aside for STS3".
- On the lanes: "waits STSn" blocks, with the reason (RR9) in the tip.
- In the radio: a crane waiting long on a broken neighbour says so.
- Drag a bay: the preview shows the rail waits that order causes, by these same rules.

## 6. Owner's answers (2026-12-16)
1. **Turn length (RR7):** finish the whole position, both 20 ft bays and the hatch cover.
2. **Who goes first (RR4):** the oldest request. Step C adds a supervisor setting to favour the crane that sets the ship's finish (BACKLOG #39).
3. **Moving aside (RR5, RR6):** just clear of the stretch. No rule is needed for going further: a crane goes on to its own next position by its own request. RR6 only makes sure a move-aside never cuts that short.
4. **Setting off behind a moving crane (RR8):** keep. These are independent moves to satisfy requests while avoiding clashes, not convoys.

## 7. Review fixes (2026-12-17)
1. Claims: a granted request claims its stretch and its move-aside paths; nobody else starts a move into them (RR1b, RR5.4, TC9).
2. A reserved crane obeys only its move-aside order (RR5.1, RR6, TC10).
3. "In the way" counts both sides (RR5, TC11).
4. The stretch runs to the far end of the whole position (§1).
5. States have a precedence order; a crane becomes Stopped only between moves (§1).
6. RR1 is split into the absolute gap (RR1a) and the start condition (RR1b); RR8 is the only exception to RR1b.
7. RR8 needs the leading crane's destination to end at least G beyond the follower's (TC12).
8. What is carried between ticks: *T*, and moves in progress (RR3).
9. Each wait reason names its cause (RR9).
10. G2 is stated per request: "no Stopped crane in its way".
11. Header updated; TC9–TC12 added.
12. Impossible requests (RR5a, G5, TC13).
13. Moves within a crane's own position are Working (§1, TC14).
14. The forecast applies the rules per event (RR9 note).
15. No limit on adding work to a Working crane's position: a position's work is finite, so the wait always ends (owner).
16. RR5's "clamped to the rail" replaced: required spots are always on the rail, by RR5a. RR5a stated as a fixed range per crane.
17. A Moving crane finishes its move when a re-split changes its next position (§1).

## 8. Holes found by the tests and the soak (2026-12-17): fixes agreed by the owner and written into §1, RR1b, RR5, RR5.3 and RR6
The frozen text was built as `src/sim/quay/rail.ts` and tested (`tests/rail.test.ts`, `tests/rail.quick.test.ts`). As written, 198 of 400 random worlds deadlock. Three holes, each shown by the smallest world that deadlocks without its fix (bays in metres, every job 10 s). With all three fixes, all 400 random worlds (with breakdowns and holds) and every world on the exhaustive grid finish safely. The owner agreed the fixes the same day; they are now in the rules above and on by default in the module (`fixes: false` gives the first frozen text, kept so the tests prove each fix is needed). Fix 4 came later, from the sim soak (below).

**Fix 1. Two granted requests whose claims touch.** STS1 at 40 wants bay 240. STS2 at 60 wants bay 70.
- Neither crane is in the other's way *where it stands*, so both are granted.
- STS1's claim (40–240) and STS2's (60–70) overlap, so neither may start (RR1b). Deadlock.
- **Proposed RR5.3:** a request also waits if its claim (stretch and move-aside paths) would come within G of a claim granted earlier this tick. Reason "STSn goes first", or "waiting for STSn to pass" if STSn is Moving.
- Exception for RR8: the stretch of the neighbour it may set off behind doesn't count (that crane is leaving it). Without this, RR8 could never apply.

**Fix 2. The RR6 exception sends a crane where it can't go.** STS1 at 40 wants 130; STS2 at 70 wants 170; STS3 at 110 has no work.
- STS2 must move aside to 150; its own bay 170 is beyond that, so RR6 sends it to 170.
- That needs STS3 out of the way, but STS3 is only asked to go to 170. Nobody asks it further. Deadlock.
- **Proposed RR6:** the exception applies only if RR1b (or RR8) lets the crane start the move to its own position now. Otherwise it moves aside as ordered.

**Fix 3. A crane moving aside stops being "in the way" and its order is cancelled.** STS1 at 50 wants 250 then 310; STS3 at 130 wants 330; STS4 at 180 wants 140 then 80; STS2 at 90 has no work.
- "In the way" looks at where a Moving crane will end. A crane moving aside will end clear, so next tick it is no longer in the way, so not reserved, so RR6 cancels its order and it stops. Next tick it is in the way again. It creeps 1 m every other tick for ever.
- **Proposed RR5:** a crane moving aside counts where it stands, not where it is going, until it gets there.

**Readings of the text the module uses (no rule change, noted for the record).**
- RR6 exception: "its own stretch lies beyond the required spot" is read as its own *position*. The stretch always includes where the crane stands, which is never beyond.
- RR3: a reserved crane that is Working gets no *T* (RR3 clears *T* on Working; setting it would contradict that).
- TC1 is resolved by fix 1, not by a reservation: neither crane is in the other's way where it stands.
- TC11 can't happen with real position widths and RR1b. Both sides can only be in the way when a neighbour is moving in, and RR1b doesn't let it start that move. It is tested on a constructed state.

**Fix 4 (agreed by the owner 2026-12-17). A crane starts Working a position its neighbour is still within G of.** Found by the sim (soak seed 4), then by a stricter test check: a Working crane may gantry anywhere in its position, so its neighbours must stay G clear of the *whole position*, not just of where it stands.
- Smallest world: STS1 at 100 wants position 140–150; STS2 at 160 has no work; STS3 works at 185 for a long time.
- STS2 must move aside to 170 but can't (STS3 at 185). STS1's path to 140 is G clear of STS2, so RR1b lets it go. On arrival it is Working, its request ends, STS2's order is cancelled, and STS1 gantries to 150: 10 m from STS2.
- The same happens with no move at all: a crane finishing a position whose next position is next door starts Working at once, even if a neighbour stands within G of the new one.
- **Proposed §1 Working:** a crane starts Working a position only once its neighbours are G clear of the whole position (a neighbour that hasn't started its own position counts where it stands, or along its move). Until then it is Free with a request, so RR5 moves the neighbour aside as usual. Once started, it stays Working there.
- **Proposed RR1b:** a crane setting off for its own position needs the whole position G clear too, not just its path.
- Tests: TC5 now shows both versions; "hole 4" deadlocks/breaks without the fix and finishes with it; the random worlds and the exhaustive grid check the stronger gap (G from a Working crane's whole position).
- Reading: a crane closing up behind a leader (RR8) is exempt; RR8 already keeps it G back and the leader is leaving.
- Sim reading: a crane not working this ship is idle (Free, can be moved aside); only a crane due to join is "not here yet".
