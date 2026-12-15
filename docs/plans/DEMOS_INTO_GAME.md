# Bringing the quay and shift-manager demos into the game

> Status: **explanation for the owner** (2026-12-15). Nothing here is built. Answers: "how do we bring these 2 experiences into the main game? is it a direct merge? do you rebuild based on what we've learnt?"
> The two experiences: the **quay supervisor** (`demos/quay/`, one ship, crane lanes, calls) and the **shift manager** (`demos/berths/`, two berths on one rail, cranes cross, gangs, overtime, the tide). The crane seat (`demos/bay/`) is touched on in §7.

## 1. Short answer
**Not a direct merge. It's a rebuild on the game's real sim, using the demos as the spec and as a parts bin.**
- About a third of the demo code is pure logic or UI with no model underneath. It ports almost as-is: the bay split, the what-if forecasts, the lanes and chips, the cards, the hover tips and the selection guard.
- The other two thirds is a toy model of cranes, tractors and yards that the game already does properly, or must do properly. That part is thrown away and rebuilt on the real sim.
- What carries over most is what we learnt: the rules, the wording, the forecasts that have to be honest, and the bugs we already found. §4 lists them so none gets re-learnt the hard way.

## 2. Why not just merge the demo code
Each demo is its own tiny world, and the game is one world. Merging would leave two worlds that disagree.

| | Demos | Game (`src/sim`) |
|---|---|---|
| Tractors | A timed leg: "drive 2 min, wait 1 min at the yard". No roads, no other vehicles. | Real roads, a lane graph with reservations; no overlap or stuck vehicles allowed (polish bar). |
| Cranes | A point on a line with a gap rule; boom and gantry as timers. | One STS crane today (`sim.crane`), real geometry, hatch covers, yard queue. |
| Yard | "One yard block per ship", a fixed time per box. | Block A with real stacks, reach stackers, buried boxes, the yard queue. |
| Ships | A list of bays with counts. | A vessel with a stow, bays, deck/hold, real containers (ISO 6346 numbers). |
| Time and saves | A seeded sim, no saves, no command log. | A fixed timestep, a command log, autosaves, replay, a harness and a soak. |
| UI | Each page has its own layout and CSS. | One shell: terminal bar, map, role panel, radio, codex, stint brief and debrief. |

Merging would also break three CLAUDE.md rules:
- **One deterministic sim:** a second model would sit beside `src/sim`.
- **Input through named actions:** the demos wire their buttons straight to their own sim.
- **Polish bar:** the demos' tractors can't overlap only because they aren't drawn on roads at all.

The demos stay on this branch as the reference until each part is in the game. Then they're binned, unless you'd like them kept as a "lab" page; your call (Q5).

## 3. What ports almost as-is (the parts bin)
These pieces have no model under them. They only need the game's data fed in.

1. **The bay split** (`split()` in `demos/berths/sim.ts`). Contiguous blocks of bays per crane by dynamic programming, with the reach rule for a broken crane (cranes can't pass). Pure maths over "bay, moves left, crane position, when it's free". It moves to `src/sim/quay/split.ts` with its tests.
2. **What-if forecasts** (`whatIf()`, `lastMove()`, `leftAt()`, `shortFor()`). Copy the set of cranes, change one thing, re-split, and read when each ship's last box lands and what would be left. This becomes the *planner's estimate* in the game (see §5.2: it must stay an estimate, not the truth).
3. **Crane lanes UI.** Abutting chips, the "now" line, hatched unavailable time, the last-box line, tide stripes, footer labels anchored so they don't run off the edge, and "on S02 · done by ~03:10" heads. The drawing code ports. Clicks become named actions (`quay.moveBay`, `quay.cross`, `quay.park`, `quay.man`, `quay.favour` …).
4. **Call cards with previewed answers.** Every answer shows "Star ~03:32 · Kestrel ~02:26" before you press it, and hovering one previews it on the lanes. This ports, and fits the game's existing radio and pause-on-call.
5. **Hover tips that stay open**, and the **selection guard**. The guard is already in the main game as of today.
6. **Debrief layout.** Grades per ship with "why" and "what would have helped". It fits the existing stint debrief.
7. **Bots and test shapes.** "Every plan finishes", "decisions matter", "no free plan", "what-if roughly matches the outcome", "sail short within the rule". These become harness checks on the real sim.

## 4. What we learnt, which the game must keep
Each of these came from your playtests of the demos. Most would be easy to lose in a rebuild.

**Deadlines and the tide**
- One deadline per ship: **last box aboard**. Sailing comes ~20 min later (lashing checks, pilot, lines off). For a tide ship that is the tide cut-off: no separate tide line.
- The tide is one tide for the port: show it on every berth, and say which ships it binds (draught).
- A ship doesn't need a set % loaded to sail. **The line decides** whether to sail short. The game shows their stated rule and forecasts it; it isn't the player's button.

**Forecasts**
- **Forecasts must be honest.** They need an allowance for tractors bunching (+7%), and round-trip what-ifs (a lent crane comes home). Otherwise "will make it" turns into "missed it" with no warning, which feels like cheating.
- Explain a forecast that looks fine but isn't (the 20 min before sailing), or remove the reason for the doubt (today's change: one deadline).

**Cranes and tractors**
- Cranes can't pass. A broken crane blocks its neighbours from the bays beyond it, so the re-split has to respect reach. Your STS4 screenshot found this.
- The boom goes up **once** per crossing. It's a visible bug when a crane waiting mid-crossing raises it again.
- Tractor favour is a **priority when short**, not a reservation. Favouring a berth that's already fed must cost nothing (today's fix).

**UI**
- Chips abut. A gap appears only where there's a real wait.
- Every option names **which crane** and **where**: "Move STS2 across to berth 2 (Kestrel)".
- Answers by deadline don't pause the game, and replies to your own decisions don't pause it either.
- All text is selectable.

**Open questions**
- Dragging bays against the automatic split (still open: Q1 below).
- Fixed tractor gangs against a pool (open from the quay demo).

## 5. How the rebuild goes
### 5.1 The order: seats as a ladder
The game's acts climb the job ladder (gate → yard → quay → whole terminal), and the two demos are two rungs:
1. **Quay supervisor** (one ship, one berth): Phase 2 as planned in `PHASE2_PLAN.md`.
2. **Shift manager** (the whole quay: berths, crane moves between ships, gangs, overtime, tides, the line's rules): the next rung. It's built on step 1's machinery, so it comes after it.

The quay seat comes first because the shift manager *needs* everything the quay seat builds: several cranes, the split, the forecasts and the lanes. It then adds a second berth, crossing and gangs on top. Building the shift manager first would mean building the quay seat anyway, without being able to test it on its own.

### 5.2 The steps (each one playtestable on `main`)
**Step A: several cranes on the real map (the risky part)**
- `sim.crane` becomes `sim.cranes[]` on one rail: the gap rule, no passing, gantry, boom.
- Ships carry mixed 20 ft and 40 ft bays with real bay numbers: odd for 20 ft, the even number between for 40 ft (owner: option 3).
- Tractors serve several cranes on the real roads, with the pooled dispatcher and the "capped at need" rule from day one.
- Gates: a soak with 2–3 cranes, invariants (no two vehicles in one place, no stuck vehicle, cranes keep their gap), and a geometry test. **Nothing is built on top until this runs clean** (polish bar).
- Playtest: watch a 2–3 crane ship being worked. No controls yet.

**Step B: the split and the forecasts in the sim**
- The ported `split()`, and an NPC berth supervisor who re-splits on events (breakdown, a crane joining or leaving).
- The forecast becomes a **planner's estimator**, separate from the sim. It uses averages, the 7% allowance and the engineer's guesses. The real sim then plays out with its real roads, queues and yard.
  - This is better than the demo, where the forecast and the outcome used the same toy model. In the game they can disagree for real reasons (a buried box, a jam at the TP), which is the soft information pillar.
- A harness check keeps the estimator honest: the forecast error at 1 h out stays within a set band across seeds.

**Step C: the quay supervisor stint**
- Lanes in the role panel. The calls (slow yard, late reefer, restow, breakdown, blocked crane) go through the radio with cards and previewed answers. Then the debrief.
- This is Phase 2 as already planned. The open questions (Q1 dragging, gangs vs pool) need answers by here.

**Step D: a second berth on the map**
- A layout change: the quay gets longer for two berths, with yard blocks behind each and a shared tractor road. This touches the site plan and the schematic, so it needs its own screenshot pass.
- Ships come on a schedule: berthing, sailing, an anchored ship waiting (Arno).

**Step E: the shift manager stint**
- Crossing a crane between berths (boom up once, gantry, boom down), parking, gangs as a limited resource, the overtime call-out.
- The tide (from a tide table in the scenario), the line's sail-short rule, and the KPIs per ship.
- Calls and cards as in the demo, with previews. NPC quay supervisors run the bays on each berth unless you step in.

**Step F: link the seats**
- The quay supervisor's night can be disrupted by the shift manager taking a crane (an NPC, or you on a later night).
- Your yard and quay choices start to matter to each other, which is the "one terminal" payoff.

### 5.3 What happens to the demo code along the way
| Demo part | Where it goes | How |
|---|---|---|
| `split()`, reach rule | `src/sim/quay/split.ts` | Port with tests |
| `whatIf`, `leftAt`, `shortFor` | `src/sim/quay/forecast.ts` (the estimator) | Port, then feed it real data |
| Crane/boom/gantry state machine | `src/sim` cranes | Rebuild on real geometry; keep the boomUp rule |
| Tractor dispatch | `src/sim` traffic and dispatcher | Rebuild on roads; keep "favour = priority, capped at need" |
| Lanes, chips, footer, tips | `src/view/quay/` | Port; clicks → named actions |
| Cards, previews | `src/view/consoles.ts` + radio | Port the pattern |
| Scoring, grades | `src/sim/stint.ts` | Rebuild in the stint framework |
| Events (breakdowns, late reefer…) | Scenario + seeded RNG | Rebuild as scenario events |
| Toy yard, timed legs | none | Bin |

## 6. Risks
- **Traffic with many cranes** (step A) is the big one. Four cranes and 10+ tractors on real roads is where overlaps and deadlocks live. It's a gate, not a step to rush.
- **Forecast honesty in a richer world.** A real yard makes the outcome noisier than the toy did. The estimator needs tuning and a harness band, or the cards will lie.
- **Screen space.** Two berths × two cranes of lanes, plus the map and the cards, is a lot on a phone. The demo's phone layout is the starting point, not the answer.
- **Scope.** The shift manager is a whole act on its own. Step D (two berths on the map) changes the layout everyone has played so far.
- **Realism numbers.** Every time and size in the demos is INVENTED (A-034). The rebuild is the moment to source the important ones, or keep them flagged.

## 7. The crane seat (`demos/bay/`)
It doesn't fit the ladder as a stint of its own (decided before). Its pieces are hatch-cover order, the late box, restows and dual cycling.
- They become real sim mechanics in step A: a crane works deck, hatch, hold.
- They become calls in steps C and E: the restow request and the late box.
- They also become a short codex lesson.

## 8. Your decisions (answered 2026-12-15: see `DEMO_FEEDBACK_MAP.md` §8)
Answers: Q1 yes, with an override button. Q2 yes. Q3 yes. Q4 offer both as a choice. Q5 keep the demos as a lab page. Bay numbering: option 3, mixed 20 ft and 40 ft bays with real numbers.

- **Q1 Bay dragging.** Keep the supervisor's automatic split, with an optional drag override as in the quay demo? (Recommended: automation that's earned and overridable, per the pillars. Losing the override takes away agency.)
- **Q2 Order.** Quay supervisor first, then the shift manager (recommended, §5.1)? Or the shift manager straight after step A?
- **Q3 Two berths on the map** (step D): fine to lengthen the quay and change the layout?
- **Q4 Tractors.** Pool with favour (as in the shift manager), or gangs per crane (as in the quay demo's switch), or gangs first and pooling earned?
- **Q5 The demos afterwards.** Bin them once each part is in the game, or keep them as a "lab" page on `main`?
