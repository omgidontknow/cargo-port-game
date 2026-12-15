# Step B plan: the crane split and honest forecasts

> Status: **draft for the owner** (2026-12-15). Nothing here is built.
> Context: `DEMOS_INTO_GAME.md` §5.2 sets the steps:
> - **A**: several cranes on the real map (built, watch-only);
> - **B**: the split and the forecasts (this plan);
> - **C**: the quay supervisor stint, where you take the controls;
> - **D**: a second berth;
> - **E**: the shift manager.
>
> Sources: pillars (00) §2, §3.6, §7; domain (02) §3 (the operations controller handles exceptions live) and §13 (misconceptions 2 and 5); `PHASE2_PLAN.md` §2–§4; `DEMO_FEEDBACK_MAP.md` §4–§5 (forecasts must be honest; the reach rule after a breakdown); `demos/berths/sim.ts` (`split`, `plan`, `lastMove`) and `demos/quay/` (the lanes).

## Flag first: what "step B" is
I told you earlier that step B is "you in the quay seat", and `progress.md` said the same. That was wrong: by the agreed plan, step B is still NPC-run, and step C is where you take the controls. Step B builds the two things your controls will stand on:
1. A **berth supervisor** (an NPC) who splits the bays between cranes properly and re-splits when something happens.
2. A **planner's forecast** of when each crane and the ship will finish, which has to stay honest on the real roads and the real yard.

If you'd rather your next playtest has controls, see Q1: B and the first part of C can ship together.

## 0. The goal in one line
The ship's work is split well and re-split on events by a supervisor you can watch and learn, and every crane shows a "done by ~03:10" you can trust, because the harness proves it.

## 1. What you'll be able to playtest
- **Crane lanes in the role panel (read-only).** One lane per crane, with:
  - its bays as chips that abut;
  - a fixed "now" line;
  - hatched bands while the crane is broken down, waiting to join, or held by a neighbour;
  - "STS2 · bays 14–22 · done by ~03:10" at the end of each lane.

  A ship-wide **last box ~03:40** line is drawn against the ship's **last box by 04:00** deadline. Tap a chip to see the bay on the ship and on the map. This is the demo's lane view, ported; dragging comes in step C.
- **The supervisor at work, on the radio.** For example: "STS2 down, engineer says ~30 min. Moving bay 14 to STS1, done by ~03:25." Or: "STS3 on at 23:00: takes 26–34." Each re-split shows on the lanes as it happens.
- **Scenarios:** today's "Three-crane feeder" and "Breakdown", now with a deadline. A new "Uneven ship" has heavy bays at one end, so an even split is visibly wrong and the supervisor's split visibly better.
- **Dev menu:**
  - turn the supervisor off, to compare against the step A even split;
  - "forecast vs actual" for the current ship;
  - the existing break-down / call STS3 / move-a-bay buttons, which now trigger a re-split.

## 2. Build pieces (in order, each checked before the next)
### B1. The split engine (port)
- `split()` from `demos/berths/sim.ts` moves to `src/sim/quay/split.ts`. It's pure maths: dynamic programming over contiguous runs of bay positions in rail order, minimising the latest finish, with the **reach rule** (a broken crane blocks its neighbours from the bays beyond it).
- Adapted to the game's rules from step A:
  - a position already started stays with its crane;
  - only untouched whole positions move (the same `movable` rule);
  - each crane's run stays contiguous, west to east;
  - once a crane has started, it isn't handed bays behind it.
- Its inputs are what a planner knows: moves left per position, where each crane is, when it's free (the engineer's guess for a breakdown), and a cycle-time estimate (B3).
- It replaces both the even split at the start of the ship and step A's greedy "STS3 joins and takes bays" loop. The demo's split tests are ported with it.

### B2. The berth supervisor (NPC)
- **When it re-splits:**
  - at the start of work;
  - when a crane breaks down or is repaired;
  - when a crane joins or leaves;
  - when drift appears: every 15 min it checks whether the long crane is forecast to finish more than 10 min after the others.
- **Rules that keep it sane:**
  - it moves bays only if that saves at least 5 min;
  - it doesn't re-split again within 10 min of the last re-split;
  - it never touches a started bay.

  The numbers are INVENTED; tune them in playtests.
- **Every re-split is said on the radio** with its reason and what moved. That makes the supervisor a learnable NPC (pillar P11).
- **Imperfect in a learnable way** (pillar §3.6). It plans on averages: it can't see a buried box in the yard, a jam at a TP, or that the engineer's guess is optimistic. That gap is your job in step C.
- **Logged as sim commands** (`SPLIT`, with the reason), so replays and saves match.

### B3. The planner's forecast (port, fed real data)
- `src/sim/quay/forecast.ts` holds the pure functions `plan`, `lastMove` and `whatIf`, ported from the demo. They read a **snapshot of what a planner could know**: positions, moves left, rates and guesses. They never read the sim's RNG, future breakdowns, the yard's burial depth or the true repair time.
- **Cycle-time estimate per crane:** the crane's own recent cycles (the last 30 min), blended with a default until it has some. Gantry time comes from the real gantry speed. Hatch covers count as moves.
- **The 7% allowance for tractors bunching** is carried over from the demo. It's INVENTED; B6 tunes it.
- Runs once a game minute and on each re-split, not every tick. `whatIf` is there now, ready for step C's previewed answers ("Move 14 to STS1: ship ~03:25 instead of ~03:40").

### B4. The deadline
- Each ship call gets **one deadline: last box aboard**. Sailing follows ~20 min later, as in the sim today (lashing checks, pilot, lines off). This follows your rule from the demos: one deadline, no separate sailing line.
- The time comes from the scenario: the berth window agreed with the line. The concept is REAL; the times are INVENTED.
- Shown on the lanes, the Ship tile and the ship's tap-info. Being late costs nothing in step B: grades come in step C.

### B5. The lanes and the Ship tile
- The lanes drawing ports from `demos/quay/main.ts`: chips, the now line, hatched bands, footer labels that don't run off the edge, and hover tips that stay open.
- Clicks go through named actions: `quay.selectBay` now, `quay.moveBay` in step C.
- **Placement:**
  - desktop: in the role panel, above the radio;
  - phone: they come first, above the map, as you answered for Phase 2 (Q2). On a narrow phone each lane folds to one line ("STS2 · 14–22 · ~03:10"), and a tap opens it.
- The Ship tile gains "last box ~03:40 · by 04:00", in green, amber or red by slack.

### B6. Keeping the forecast honest (the harness gate)
- **Records:** for every ship call in check and soak, the forecast is recorded at 2 h, 1 h and 30 min before the actual last box, then compared with what happened.
- **Bands** (proposed; a first run sets the final numbers, shown to you):
  - at 1 h out, median error ≤ 6 min and 90% within 15 min;
  - mean error not optimistic by more than 3 min, because a forecast that lies early feels like cheating (your demo feedback).
- **The supervisor must matter:** "Uneven ship" and "Breakdown" finish earlier with it on than with the step A even split, over 20 seeds.
- **No churn:** at most 4 re-splits an hour.

## 3. What does NOT change in step B
- Tractor dispatch (pooled or gangs), traffic, the yard queue, one berth.
- No player controls on the quay (step C). No grades for the ship (step C).
- The gate and yard stints and one-crane scenarios play as now. With one crane, the split is trivial, so their fingerprints stay identical; a check proves it.

## 4. Checks (the gate before step C)
- `npm run check`, plus the soak over every scenario, pooled and gangs. Step A's invariants all stay, plus new ones every tick:
  - each crane's run is contiguous, west to east;
  - no crane holds a position it can't reach;
  - no re-split moves a started bay.
- The forecast bands and the supervisor-matters checks (B6) run in the harness.
- **Misconception 5** (more cranes aren't faster for ever; the long crane sets departure): the lanes make it visible. Measured over seeds as in step A.
- **Performance:** split plus forecast under 1 ms per run for 3 cranes and 12 positions. Frame time at ×300 on the phone smoke.
- **Browser smoke:** desktop and phone, lanes open and folded, with screenshots. All text selectable; the lanes never redraw under a press.

## 5. Risks and how they're handled
| Risk | Handling |
|---|---|
| The real yard makes the forecast noisy (buried boxes, TP jams) | The honesty bands in the harness, the allowance tuned against them, and "~" on every time. If the 15 min band can't be met, the lanes show a range instead ("03:30–03:50"), and I tell you before choosing. |
| Re-splits upset traffic (the strict release order from the holding area) | Moves only touch the untouched tail, which step A already renumbers safely. Soak over "Breakdown" and "Uneven ship", in both dispatch modes. |
| A supervisor that flips bays back and forth | The 5 min / 10 min rules and the churn check. |
| Lanes crowd the phone | Folded one-line lanes; the phone smoke checks it. |
| Scope creep into step C | No drag and no cards in B. `whatIf` is built and tested, but nothing shows it until step C. |

## 6. §7 checklist
1. **Pillars:**
   - P1: the cranes must not wait (the forecast shows which crane is long);
   - P3: see it go wrong (lanes, slack colour);
   - P10: teaches the long crane, rail reach and why splits aren't even by bay count;
   - P11: the supervisor is a learnable NPC.
2. **Decisions and trade-offs:** none for you yet. They're proved to exist: "Uneven ship" shows a good and a bad split. Step C hands them over: move a bay, feed first, call STS3.
3. **On the map:** the lanes are a timeline control tied to the map. Tap a chip and the bay lights up on the ship. Re-splits show on the map as cranes change course.
4. **Soft information:** the forecast is an estimate with an allowance; the engineer's repair time is a guess; the supervisor plans on averages.
5. **Seeing it go wrong:** the slack colour on the Ship tile, the last-box line crossing the deadline, a crane's lane running long.
6. **Tracing it back:** every re-split is logged with its reason, ready for step C's causal traces ("STS2 finished at 03:52 ← the supervisor kept bay 18 on STS2 at 01:10").
7. **Automation:**
   - rule-based: the split engine plus the supervisor's rules;
   - configurable and overridable: dev now, you in step C;
   - imperfect in a learnable way: blind to the yard, trusts the engineer.
8. **Decision density:** n/a (no player role in B). Step C targets one weighty call every few minutes, with fast-forward between.
9. **Calm to pressure:** two cranes and slack; STS3 joins; a breakdown eats the slack.
10. **Realism:** §7.
11. **Polish:** §4 is the gate.

## 7. Realism flags
| Item | Tag |
|---|---|
| Contiguous bay runs per crane, cranes can't pass, a broken crane blocks its neighbours' reach | REAL |
| The split planned to equalise finish (not bay count); the long crane sets departure | REAL (domain §13, misconception 5) |
| Re-splitting live after a breakdown or a crane joining | REAL (the shift / operations controller, domain §3) |
| One deadline, "last box aboard", from the berth window | REAL concept; times INVENTED per scenario |
| Forecast from recent cycle times plus a 7% bunching allowance | SIMPLIFIED (method), INVENTED (7%) |
| Supervisor thresholds (5 min saving, 10 min hold-off, 15 min drift check) | INVENTED |
| The engineer's repair guess ±30% | INVENTED (from step A, A-035) |

These go into `ASSUMPTIONS.md` as a new entry (A-036) when built.

## 8. Questions for you
- **Q1. Playtest shape.**
  - **(a) Recommended:** step B on `main` on its own: watch the supervisor and the lanes, and judge whether the times are believable. It's short, and it's the honesty gate the cards in step C depend on.
  - **(b)** Step B together with the first slice of step C (drag a bay, with the override button), so your next playtest on `main` has a control. Bigger, and later.
- **Q2. Deadlines.** One fixed "last box by" per scenario, from the berth window: OK? The tide comes with the second berth (step E).
- **Q3. Radio volume.** Should the supervisor announce every re-split, or only ones that move the finish by 10 min or more (with the rest in the log)? I recommend every one at first; we can quieten it after your playtest.
- **Q4. "Uneven ship".** Is a new test scenario with heavy bays at one end fine? It's the clearest way to show a split matters.

## 9. Rough size
About 2–3 sessions:
- B1–B3, the sim side, are mostly ports with tests;
- B5, the lanes, is a port plus phone work;
- B6, the honesty gate, may need a round of tuning.

Smaller than step A, because the traffic core isn't touched.
