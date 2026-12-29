# Rail rework: get to the bottom of the repeated soak failures

> Archived 2026-12-29: built. Kept for history; the status line below is as it was when last edited.

> Owner, 2026-12-16: "Let's get to the bottom of the logic problems causing the repeated soak failures. How do we do this right, and how will it conflict with the existing branch?"
> Status: plan, not started. Needs the owner's go (touches the core of `src/sim/sim.ts`, `src/sim/quay/forecast.ts` and the invariants).

## 1. What keeps going wrong (diagnosis)

Every soak failure since "bays move anywhere" has had one of three causes.

### A. The rail controller has no single owner
Who may move on the rail is decided in three places that each hold part of the state:
- **`railClear`**: when a crane starts a gantry. It checks gaps, reserves a target, starts a convoy, and sets `railWait`.
- **`railYields`**: every tick. It picks the oldest waiter, sets `railClaims`, pushes cranes aside, and (now) cancels stale move-asides.
- **`gantryActs`**: until-acts that re-check `railClear` mid-move, plus the convoy "close up".

State is spread over 9 fields per crane plus a sim-wide map:
- `railWait`, `yielding`, `yieldTo`, `convoy`, `railAge`, `target`, `program`, `held`, `downUntil`;
- `railClaims` (on the sim).

The rules only exist as the sum of these pieces, so nobody can say from the code whether every waiting crane eventually gets its turn. Each patch fixed the seed in front of it and shifted timing elsewhere:
- per-box ping-pong → `moreHere`;
- starvation → `betweenBays` → claims;
- false "waiting for each other";
- `since` lost on a `by` change;
- a crane pushed aside before it asked → `railAge`;
- a stale move-aside;
- an idle crane holding an old age;
- the 3 h block still found at heavy fuzz.

That cycle is the pattern you noticed: "soaks find old bugs in things not recently changed". The bugs were always there; new timing walks into them.

### B. The forecast keeps its own copy of the rules
`forecast.ts` `simulate()` re-implements turn-taking (the `blocker` function), tractor sharing and gantry times. Any change to the sim's rules silently makes the forecast wrong:
- turn-taking: the 112-min miss in `crossing.test`;
- convoys: the honesty gate;
- fixed-tractor fairness: the honesty gate again.

The forecast also can't see the yard feed limit (BACKLOG #37).

### C. The checks are sometimes wrong themselves
- Two false stall alarms: the gap between ships, and "broken or not yet arrived".
- One false "waiting for each other".
- The invariants are the tests' only oracle, and nothing tests them.

### What is *not* the problem
- Traffic, tractors, the yard and the gate.
- Every rail failure is about who moves on the rail, and when.

## 2. Doing it right

### Step R1: write the rules down first (no code)
A short spec in `docs/plans/RAIL_RULES.md`, for owner review. Plain language, a handful of rules:

1. **Safety.** Cranes never pass and never come closer than the portal gap, at every tick, mid-move included.
2. **Requests.** A crane with work asks for the stretch of rail its next bay needs.
   - The request keeps its time of asking until the crane starts working that bay. Being pushed aside, a re-split or a breakdown elsewhere doesn't reset it.
3. **Order.** The oldest request is granted first.
   - Granting means everyone inside that stretch who is *between bays* is told to move aside, as far as needed.
   - A crane *in the middle of a bay* finishes that bay first. It finishes the bay, not the whole position, which bounds the wait.
   - Nobody else may enter a granted stretch.
4. **Obstacles.** A broken-down, held or not-yet-arrived crane can't move.
   - A request that needs it to move waits, with that crane named as the reason. This is a real wait, shown to the player.
   - A request that doesn't need it is unaffected.
5. **Convoy.** Cranes moving the same way may share a grant, held a gap apart. It's an optimisation, never a rule other rules depend on.
6. **Liveness, the promise.** If no crane is broken down, held or absent, every request is granted within a bounded time. The bound is roughly the time for each crane ahead of it in the queue to finish one bay plus the moves aside.

These are the same behaviours you've already approved. They are just stated once, with nothing implied.

### Step R2: one pure module that owns the rail
New `src/sim/quay/rail.ts`:
- headless and deterministic, no sim, DOM or clock;
- input: crane positions, states (moving / mid-bay / free / broken / held / absent) and requests;
- output: per crane "go to x", "move aside to x" or "wait (because crane N)".

The sim calls it once per tick and does what it says. `railClear`, `railYields`, `railClaims`, `railAge`, `yieldTo` and `canFollow` move into it or go.

### Step R3: prove it in isolation before wiring it in
- **Exhaustive check.**
  - Setup: 2–4 cranes on a small rail (bays as slots), every combination of requests, breakdowns, holds and joins.
  - Search every reachable state and assert rules 1 and 6:
    - no two cranes overlap;
    - no reachable loop where a request is never granted while no obstacle exists.
  - This takes seconds and would have caught every starvation we've had.
- **Random property tests.** Thousands of random request and event sequences on a realistic rail, for the continuous (non-slot) version.
- Only when both pass does it go into the sim.

### Step R4: the forecast uses the same module
- `forecast.ts` `simulate()` drops its `blocker` copy and steps `rail.ts` itself, so the sim and the forecast can't disagree about the rail again.
- Its tractor model stays its own (a full-sim clone is too slow for the drag preview).
- Add the yard feed limit (BACKLOG #37): when the remaining loads of a class sit in zones with few free transfer points, cap how fast those loads can be fed, and say so on the lanes.

### Step R5: make the checks trustworthy
- Unit tests for each invariant: scripted states that must pass (broken, absent, gap between ships) and must fail (real stall, real overlap).
- A per-crane early warning: "has work, its request is the oldest, no obstacle, not granted for 15 min". It names the crane and the rule broken, instead of a tractor 3 h later.
- The forecast gate:
  - more seeds (24 → about 60 samples);
  - fail only when the shortfall is clearly beyond noise.

  The thresholds stay as they are; only noise stops tripping it.

### Step R6: switch things back on, one at a time
Each change comes in a separate commit, with quick soak plus gate before the next:
1. Plain turn-taking on `rail.ts` (convoys off).
2. Convoys.
3. Fixed-tractor fairness.
4. The yard feed limit in the forecast.

Then the full soak in CI, then a deep sweep (the overnight run).

### Proof it changed nothing it shouldn't
- One-crane scenarios and the gate/yard stints don't touch the rail. Their replay fingerprints must be identical before and after.
- Multi-crane scenarios will differ (that's the point). They're judged by the soak, the sweep and the gate.

## 3. Conflicts with the existing branch

The branch holds the batch: #35, #36, #22, #24, "Why this box?", the green outline removal, soak in CI, regression seeds, fixed-tractor fairness (off), convoys (off), the rail patches and the stall-check fixes.

| Part of the branch | Effect of the rework |
|---|---|
| Rail patches in `sim.ts` (`railAge`, "older waiter", stale move-aside, convoy `canFollow`/close-up) | **Replaced** by `rail.ts`. Their behaviour is kept as rules 2, 3 and 5; the code goes. |
| Turn-taking mirror in `forecast.ts` (`blocker`, `atBay`) | **Replaced**: the forecast steps `rail.ts`. |
| #35 wait-aware split (`waitAwareSplit`) | **Kept.** It calls `simulate()`, so it gets the new rail for free. Its numbers will move; re-check "no seed worse" on Three-crane. |
| #36 joining crane under your split | **Kept.** Uses `giveBays`, unrelated to rail code. |
| Fixed-tractor fairness (`FAIR_FIXED`) | **Kept**, switched on in R6. |
| Stall-check fixes in `invariants.ts` | **Kept**, and covered by the new invariant unit tests (R5). |
| #22 / #24 / "Why this box?" / outline removal (view only) | **No conflict.** |
| Soak in CI, quick soak, sweep, regression seeds | **No conflict.** These are the tools the rework is judged by. All 4 regression seeds must pass. |
| `docs/plans/done/OVERNIGHT.md` "carried in" block | **Superseded** by this plan. The sweep part of the overnight run stays. |

So the rework is not a merge conflict in the git sense. It's done **on this branch**, and it replaces only the rail parts of what's there. The rest of the batch ships with it.

### Why not merge the rest first?
Main already runs turn-taking without convoys, so it already carries the latent starvation (soak-cranes seed 10 fails on main's logic). Once the CI soak and regression seeds land on main, main would fail its own soak, so nothing sim-related can merge cleanly until the rail is right.

If you want the yard view changes (#22, #24) on main sooner, they can go alone: they're view-only. Say so and I'll split them out.

## 4. Order of work and checkpoints
1. **R1 rules doc → owner reads it.** The only point where your input changes the design: for example, "finish the bay" vs "finish the position" before moving aside.
2. **R2 + R3:** `rail.ts` and its exhaustive and property tests. Nothing in the game changes yet.
3. **R4 + R5:** the sim and the forecast both use `rail.ts`; the invariant tests and early warning are added.
4. **R6:** switch things on one at a time. Then the full soak (CI), the gate, a deep sweep, smoke, merge.

Suggested split:
- 1–2 in daytime, where you can check the rules;
- 3–4 can be the overnight run ("lights out"), with a merge only if everything is green.

## 5. §7 checklist (docs/00_AGENCY_AND_FUN.md)
1. **Pillars:** honest, readable systems the player can reason about. The rail must behave the same way every time, and the forecast must tell the truth about it.
2. **Player decisions:** bay order and splits (drag a bay). The trade-off is a crane's rail waits against its idle time. This rework makes those trade-offs predictable; it adds no new decision.
3. **On the map:** yes. Cranes move aside visibly on the quay, and the lanes show "waits STSn".
4. **Soft information:** breakdown guesses stay uncertain. The rail rules themselves become certain, so they can be learned.
5. **Seeing it go wrong:** every wait names its cause ("waiting for STS2: broken down"). No silent starvation.
6. **Tracing a bad outcome:** a slow ship traces to "you put bay 22 under STS2's neighbour", and the forecast shows it before you let go.
7. **Automation:** the rail is a fixed rule set (oldest request first). The player overrides through bay order and splits, not rail moves. Imperfect but learnable: first come, first served isn't optimal, and the split tool is where skill shows.
8. **Decision density:** unchanged.
9. **Calm to pressure:** unchanged.
10. **Realism:**
    - REAL: no passing, the portal gap, cranes finishing a lift before moving, a broken crane blocking its neighbours.
    - SIMPLIFIED: "oldest request first". Real berths coordinate by radio and the crane supervisor, and the terminal system sequences crane work to avoid interference. Logged in ASSUMPTIONS (A-037 family).
11. **Polish bar:** the point of the rework. No overlap, no ghosting, no stuck cranes, no watchdogs. Safety holds at every tick by construction, and the tests prove it.
