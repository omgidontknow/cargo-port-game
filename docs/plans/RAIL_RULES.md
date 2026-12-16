# Rail rules: how quay cranes share one rail

> Step R1 of `docs/plans/RAIL_REWORK_PLAN.md`. Owner to read and answer §6 before any code.
> These rules replace everything the sim's rail code does today, and the forecast plays exactly the same rules.

## 1. Definitions
- **Rail**: the line 20–395 m along the quay. Each crane *c* has a position *x(c)* on it (its centre).
- **Order**: cranes are numbered west to east, STS1, STS2, … That order never changes.
- **G** (the gap): 20 m. REAL: legs and booms can't overlap; anti-collision systems hold the distance.
- **Ship position *p***: one hatch section (a 40 ft bay, or two 20 ft bays under one cover, e.g. "25·27"). It covers the rail interval [*lo(p)*, *hi(p)*].
- **Next position *p(c)***: the position of the first job in *c*'s queue. It is undefined when the queue is empty.
- **States.** Every crane is in exactly one state at each tick:
  - **Working**: *x(c)* is inside [*lo*, *hi*] of *p(c)*. It stays Working until its next job is at another position or its queue is empty.
  - **Moving**: gantrying to a spot it is allowed to go to (its own next position, or a move-aside spot).
  - **Stopped**: broken down, held by the player, or not yet on the quay. It cannot move.
  - **Free**: any other case (idle, waiting).
- **Span *s(c)***: the rail a crane occupies.
  - Moving: from *x(c)* to its destination.
  - Working: [*lo*, *hi*] of *p(c)*.
  - Otherwise: just *x(c)*.

## 2. Rules

**R1 Safety.** For every two cranes *a* < *b* (west to east), at every tick: *x(b)* − *x(a)* ≥ G. A crane starts a move only if its span, once moving, stays at least G from every other crane's span. Nothing else may override this. (REAL)

**R2 Request.** A crane *c* has a **request** exactly when:
- *p(c)* is defined,
- *c* is not Working, and
- *c* is not Stopped.

Its **stretch** is the interval from *x(c)* to *p(c)*.

**R3 Request time.** Each request has a time *T(c)*.
- *T(c)* is set to the current time when *c* first has a request (or is ordered to move aside while its queue is not empty, R6).
- *T(c)* is cleared only when *c* becomes Working, or its queue becomes empty.
- No other event changes *T(c)*: not being moved aside, not a change of *p(c)* (re-split), and not anything another crane does.

This is the only thing the rail rules remember from one tick to the next. Everything else is worked out afresh each tick.

**R4 Priority.** Requests are considered in order of *T*, earliest first. Ties go to the lower crane number. (SIMPLIFIED: see §6 Q2.)

**R5 Cranes in the way.** For a request by *c* going east, the cranes in the way are the cranes east of *c* that must move for *c* to work *p(c)*.
- The *k*-th one east must end up at or beyond *hi(p(c))* + *k*·G.
- The same holds going west, mirrored.

Each tick, considering requests in R4 order:
1. If any crane in the way is **Stopped**, the request is **blocked**: it reserves nothing and orders nothing.
2. Otherwise, if any crane in the way is already reserved by an earlier request this tick, the request **waits** and reserves nothing.
3. Otherwise the request **reserves** every crane in the way:
   - each **Free** one is ordered to move aside to its required spot (R6);
   - each **Working** one keeps working its position (R7);
   - each **Moving** one finishes its move.
4. The requesting crane may start its move as soon as R1 allows it.

**R6 Move aside.** A move-aside order exists only while the request that reserved the crane exists and reserves it this tick.
- When the order disappears, the crane stops where it is.
- A move-aside is never a request: it reserves nothing.
- A crane with work that is ordered aside gets *T* set by R3, if it isn't set already.
- A crane ordered aside whose own next position lies at or beyond its required spot, in the same direction, goes to its own position instead. This is not a separate behaviour: its own request already takes it far enough, and the order only stops it being cut short.

**R7 Finishing a position.** A Working crane is never ordered to move. It moves aside only after it stops being Working. (See §6 Q1.)

**R8 Setting off behind a moving crane.** A crane whose move would be refused by R1 only because a neighbour ahead is Moving the same way may set off. It is an independent move to its own destination. It must keep at least G behind that neighbour at every tick, and it reaches its destination once that neighbour has stopped beyond it. (Owner, 2026-12-16: these are not convoys, just independent moves that avoid clashes. The code's `convoy` names are renamed in the rework.)

Turning R8 off may change timing. It must never change which request is granted next.

**R9 Reasons.** Every crane that is not moving or working has a reason, derived from the rules above:
- "waiting for STS*n* (broken down / held / not here)" (R5 blocked);
- "waiting for STS*n* to clear bay *b*" (R5 waits, or R1);
- "moving aside for STS*n*" (R6).

The forecast uses this same module and these same rules.

## 3. What these rules guarantee (to be proven by tests)
- **G1 Safety.** R1 holds at every tick, for any player input: bays moved anywhere, any order, breakdowns, holds, cranes joining.
- **G2 No starvation.** If no crane is Stopped, every request is granted within a bounded time. Why:
  - its *T* never resets (R3);
  - older requests go first (R4);
  - each crane in the way either is Free (it moves at once) or is Working (it finishes one position, R7).
- **G3 Blocked waits are real.** A request blocked by a Stopped crane reserves nothing (R5.1), so it never delays a request that doesn't need that crane.
- **G4 Determinism.** The same state gives the same orders.

## 4. Test cases (each becomes an automated test of the rail module)
Given → when → then:
- **TC1** (soak-cranes 4): STS1 and STS2 each need a position beyond the other.
  - The earlier *T* is granted.
  - The other crane moves aside and is granted next.
- **TC2** (soak-cranes 8): STS1 and STS3 both need positions beyond STS2, which is Free.
  - The earlier *T* goes first, then the other.
  - Neither waits forever.
- **TC3** (soak-fixed 10): a crane due to break down is Free until it actually breaks down. Until then it can be ordered aside.
- **TC4** (soak-cranes 10): STS2 finishes a position at time 10:00 with work left, and is ordered aside at once for STS3.
  - *T*(STS2) = 10:00.
  - After STS3 is Working, STS2's request is the earliest and is granted before any later request by STS1.
- **TC5:** a move-aside order whose request has been granted (the crane is now Working) disappears the same tick. The moved crane stops.
- **TC6:** a crane with an empty queue has no request and no *T*, and never blocks another request.
- **TC7:** STS1 is Stopped. STS2 needs to pass STS1, so STS2's request is blocked and reserves nothing. STS3's request, which doesn't need STS1, is granted.
- **TC8:** a crane is not yet on the quay (joining). It is Stopped, so it can't be ordered aside. Requests needing it are blocked with reason "not here".

Plus exhaustive checks of G1 and G2 over every reachable state of 2–4 cranes on a small rail.

## 5. What the player sees (unchanged, now always true)
- On the quay: cranes moving aside, labelled "moving aside for STS3".
- On the lanes: "waits STSn" blocks, with the reason in the tip.
- In the radio: a crane waiting long on a broken neighbour says so.
- Drag a bay: the preview shows the rail waits that order causes, by these same rules.

## 6. Owner's answers (2026-12-16)
1. **Turn length (R7):** finish the whole position, both 20 ft bays and the hatch cover.
2. **Who goes first (R4):** the oldest request. Step C adds a supervisor setting to favour the crane that sets the ship's finish (BACKLOG).
3. **Moving aside (R5, R6):** just clear of the stretch.
   - No rule is needed for going further: a crane goes on to its own next position by its own request.
   - R6 says only that a move-aside never cuts that short.
4. **Setting off behind a moving crane (R8):** keep. These are independent moves to satisfy requests while avoiding clashes, not convoys.
