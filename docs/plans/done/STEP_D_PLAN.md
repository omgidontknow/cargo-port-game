# Step D plan: a second berth on the map

> Archived 2026-12-29: built. Kept for history; the status line below is as it was when last edited.

> Status: **proposal for the owner** (2026-12-23). Nothing built. Questions in §9 (all answered 2026-12-23).
> Context: `DEMOS_INTO_GAME.md` §5.2 (steps A–F), `QUAY_LADDER.md` (Q3 "Two feeders" waits for this), `docs/plans/done/STEP_C_PLAN.md` (step C built, C1–C6), `05_BUILD_PLAN.md` (Phases 3, 5, 6, 7).
> Sources: pillars (00) §2, §7, §8; domain (02) §2 (quay, anchorage), §6.1 (ship call steps), §10 (bunching, berth conflict), §11 (BMPH, port stay, berth schedule reliability).

## 0. The goal in one line
Coldharbour gets its second berth for real: a longer quay with both berths on one crane rail, a yard behind each, ships that arrive on a schedule (and wait at anchor if the berth is busy), and berth 2 worked on the map by an NPC supervisor while you run berth 1. Then the first two-ship Act: who gets STS3, and when.

## 1. What you'll be able to playtest
- **One Coldharbour, two berths.** The quay about doubles in length. Berth 1 is today's berth, berth 2 east of it. One crane rail runs the whole quay, so cranes can move between berths by gantrying along it, past each other never. A second yard block sits behind berth 2, and the tractor road loops behind both.
- **Ships on a schedule.** Each ship has an arrival time, a berth window and a berth. A ship whose berth is still busy waits at anchor (a marker off the quay, with its waiting time counting). Berthing (pilot, tugs, lines) and sailing take time, as today.
- **Berth 2 runs itself.** An NPC supervisor splits and works it with the step B and C rules (and the same imperfections). You watch it on the map, the Watch view and a read-only set of lanes.
- **STS3 for real.** Today's "MV Kestrel Bay at berth 2" is faked off-screen. In step D she is on the map: STS3 works her, finishes, raises its boom and gantries to berth 1. Pull it early and you see Kestrel Bay slow down.
- **A new Act, Act I · 6 "Two feeders".** Two small ships, staggered. The decision is who gets the third crane, and when; then the second ship arrives early: make her wait at anchor, or give up a crane to start her.
- **Per-ship KPIs** in the debrief and the Watch view: BMPH (berth moves per hour), port stay, time at anchor, on time against the window.

## 2. How step D fits the later Build and Run parts
Step D is the first piece of the "run the whole terminal" game, and the base the "build it" game needs. So it is built so they can reuse it, not just for one Act.

| Later part | Plan doc | What it needs from step D | How step D provides it |
|---|---|---|---|
| **Run: Control Room** (Phase 3, Act II: live ops for 1–2 berths, 3–4 cranes) | `05_BUILD_PLAN.md`; steps E–F | Several ships at once, per-berth supervisors, per-ship KPIs, the berth schedule | All of it: D is the quay half of Phase 3. Step E adds crossing cranes as a decision, gangs as a limit, the tide; step F links the seats. |
| **Run: Planning** (Phase 5: berth Gantt, weekly services, ETA noise) | `05_BUILD_PLAN.md`, demo `berthplan` | A schedule the sim follows, arrival noise, anchorage | D's schedule is the berth Gantt's data: in Phase 5 the player edits it; in D it is fixed by the scenario. |
| **Build & grow** (Phase 6: place blocks, buy cranes with lead times, a new berth, growth from small Coldharbour) | `05_BUILD_PLAN.md`, demo `grow` | A layout that isn't hard-coded | D makes the layout **from data**: a terminal description (quay length, berths, rail, yard blocks, roads, gate). Today's layout becomes one description; the two-berth one is another. Phase 6 then adds a berth or block by changing the description, not the code. |
| **Business** (Phase 7: lines, contracts, windows, reputation) | `05_BUILD_PLAN.md`, demo `contracts` | Ships belong to lines and services with windows; per-ship KPIs | D's ships carry their line and window; their KPIs are what Phase 7 contracts are judged on. |
| **Greenfield** (Phase 8: design quay, yard, gate) | `05_BUILD_PLAN.md` | Layout from data, checked by the same invariants | Same description, built by the player. |

**Acts and the build-and-run game don't conflict (owner, 2026-12-23).** The Acts are contrived scenarios, each using part or all of a port's components. The build-and-run game (Phases 6 and 8) builds a port from scratch, or grows one. With the layout made from data, each Act names the terminal description it needs, and the player's own port is just another description. Phase 6's "second berth" is something the player builds in their port; Act I · 5's berth 2 is part of that scenario.

## 3. Build pieces (in order, each checked before the next)
### D0. Several ships at once (sim, no visible change)
- Today the sim has one active ship (`activeCall`, used in about 60 places in `src/sim` and 20 in `src/view`). D0 gives each berth its own call, and every system asks "which ship is this crane, job or tractor working?" instead.
- No behaviour change: every scenario plays tick for tick as before (the sim fingerprint and the soak prove it). Merges on its own once green.
- **Built (2026-12-23):**
  - `Sim.berths` holds each berth's ship, its own crane list and its next arrival. `activeCall` and `pending` now mean berth 1's. `Crane.berth` and `callOf(cr)` say which ship a crane works.
  - The ship's life (arrive, all fast, work, sail, the next arrival) runs per berth. So do gang hours, calling and releasing a crane, a crane joining, wait logging, the rail view, the ledger's ship, the radio and short-shipping, each with its own crane's or job's ship.
  - The planner (split, forecast, calls, supervisor, late box, lashing, restow, the yard's due-out cues) is explicitly berth 1's (`quayCranes`). The rail simulation in the forecast keeps every crane on the rail, and only this ship's jobs are grouped by bay. Berth 2's planner comes with its NPC supervisor in D3.
  - New invariants: call ids match their index; one berth per ship; every crane listed once, at its own berth. They have must-fail tests (`tests/berths.test.ts`).
  - Proof of no change: 38 golden runs (every scenario, seeds 1 and 2, the quay bot and the good bot, a hash every game hour plus KPIs, cards, ledger and score) are identical before and after.

### D1. The terminal from data, then the two-berth layout (sim + views)
- `layout.ts` builds from a terminal description. First the description of today's terminal, which must give the same layout (tested: same geometry, same fingerprints).
- Then the two-berth description: quay and rail about doubled, berth 2 east of berth 1, a second yard block (its own reach stacker zones and transfer points), the tractor road and yard queue reaching both, the gate unchanged.
- Site plan and schematic both draw it; camera fit and zoom work on a longer quay; phone layout checked. A screenshot pass for your approval before anything else builds on it.
- **Built (2026-12-23), part 1, merges with D1:**
  - `src/sim/terminal.ts` holds the terminal descriptions. `buildLayout(opts, terminal)` builds from one, and so do the sim's rail ends, berths and crane park.
  - Coldharbour's description gives exactly the layout played since Phase 0: 13 layout hashes are tested in `tests/terminal.test.ts`, and the 38 golden runs are identical.
- **Built, part 2 (screenshots approved by the owner, merged 2026-12-23):**
  - `COLDHARBOUR_2B`: the quay, rail and road 200 m longer; berth 2 at x 300 (the gap is sourced, A-054); block B east of block A with four more transfer points. The yard is two blocks, bays numbered on from A.
  - Test scenario 'two-berth': the three-crane feeder at berth 1, berth 2 empty until D2 and D3. It runs in the harness, and 6 runs (3 seeds, with and without fuzz) had no violations.
  - Site plan and schematic draw it: block and berth labels, paving, rails and fence to the new east end.
  - Not yet: two berths with the landside in the schematic (its gate drawing is tuned to Coldharbour's gate road). It's done when a scenario needs it.
- Each scenario names its terminal description (§9 Q2). Today's scenarios and Acts keep today's one-berth layout, so their tuning, baselines and gates are unchanged. The two-berth layout is used by the new Act, a two-berth sandbox and its own soak scenarios.

### D2. Ships on a schedule (sim)
- A scenario lists ships: name, line, vessel class, berth, ETA, window. A free berth takes the next ship; a busy one sends her to anchor. Berthing and sailing as today (step A timings).
- Arrival noise: the ETA can move by a seeded amount (REAL: ships arrive early and late; the size INVENTED until sourced).
- Per-ship KPIs: BMPH, port stay, waiting at anchor, on time (`02_DOMAIN_REFERENCE` §11 definitions).
- **Built (2026-12-23):** `Scenario.schedule` and `etaNoise`, `Sim.expected` and `Sim.anchorage`, `src/sim/shipKpis.ts`, test scenario 'schedule' (four feeders, two cranes), `tests/schedule.test.ts`. The vessel class is the scenario's for now (one class per run). Every ship's plan is built on arrival (work due 25 min later) so cranes pre-position (A-057). Ships use an outer track to come in and leave (A-056). Ships at anchor are not drawn yet (D4).

### D3. Berth 2's NPC supervisor, and cranes between berths (sim)
- Each berth has a supervisor: berth 2's runs as the step B/C supervisor does (splits, re-splits, answers its own calls with the defaults). Berth 1 is yours in an Act.
- A crane belongs to one berth at a time. Moving to the other berth: boom up, gantry along the rail under the rail rules, boom down (the demo's boomUp rule). In D this only happens when a crane is handed over: a scenario event, or your Call / Release. Crossing as a decision on its own, for the shift manager, is step E.
- Tractors: each berth has its own tractor fleet (owner, §9 Q3), on the shared road.
- The rail rules already handle any number of cranes on one rail; they get a soak with six.
- **Built (2026-12-24, on the branch):** a "current berth" pointer, so each berth's supervisor, split, forecast, calls, dispatch and fleet run in turn on the same code; berth 1 stays yours (calls and player split), other berths' are NPC (re-splits on, defaults for calls). Commands for another berth's crane are refused ("not yours"), except Call on the next berth's end crane, which asks for a hand-over. A hand-over (`handCrane`): only the end crane facing the other berth; its untouched bays go to the nearest mate that can take them, then that berth's supervisor re-splits; it keeps its bay in hand, then (`switchBerth`) booms up and gantries under the rail rules and joins the other ship (or parks if there's none). Scenario `handovers` and `DEV_HAND_CRANE`; Release with a berth is wired for D4's buttons. The tranship loop (a test harness) chains per berth on two-berth terminals. Invariants: a crane only has jobs for its berth's ship; a tractor only works for its own berth's cranes. Step time: 'soak-berths' (six cranes, 16 tractors) about 0.8 s of compute per game hour, no slower than the three-crane soak (`docs/testing.md`).

### D4. Views
- Your berth's lanes as today; the other berth's lanes read-only (the Watch view's style).
- On the map: the anchorage marker with waiting ships and their ETA, berth labels, each ship's window, a crane changing berth (boom up while it travels).
- The berth schedule as a simple time strip along the quay (ships as bars on their berth), not a table (§7 Q3).
- **Built (2026-12-24, on the branch):** every berth's ship is drawn on the site plan and the schematic (before, only berth 1's), each titled with her window's end; berth labels on the two-berth layout. The **berth schedule** strip at the top of the side panel (`src/view/schedule.ts`): one row per berth, about an hour back and nine ahead; bars per ship (at work, coming in, sailed), a tick at her window's end, a diamond at the forecast last box (red when late), hatched stretches for time at anchor, dashed bars for ships expected (from her ETA, or from when the berth should be free, with the wait hatched). The **anchorage chip** on the map: ships at anchor, which berth they wait for and how long, and the next due by her published ETA (never the hidden real arrival). **Lanes:** yours show only your berth's cranes, plus the next berth's end crane with "Call STSn over" (a hand-over) and "To berth 2" on your end crane once it has no bays; the other berth's lanes follow below, read only, under their supervisor. A crane handed over says where it goes next ("…, then berth 1"; "boom up, to berth 1" while it travels). Sandbox 'Sandbox: Two berths, two ships' (`sb-two`) to play it; it's in the quay fuzz-bot soak. Fixed on the way: "Waiting at TPs" read NaN on the eight-zone yard (a counter sized for four zones; a new invariant checks every KPI is a number).

### D5. Act I · 6 "Two feeders" (QUAY_LADDER Q3)
- Berth 1: your ship. Berth 2: an NPC ship finishing early in the night. Three cranes.
- Decisions: the split; when to take STS3 from berth 2 (sooner helps you, slows her, and her line counts it); then a third ship arrives early for berth 2: hold her at anchor, or release a crane back to start her.
- Calls as in step C, plus "ship arrived early" (new card) with previews for both ships.
- Debrief: both ships' KPIs, where the time went, what-if replays.
- **Built (2026-12-24, on the branch):** `quay-two`. Four cranes (two a berth, see decisions), the MV Saltholm Trader yours, the MV Halsey Point at berth 2, the MV Grey Plover in 130 min early. New call "ship in early" with your forecast and the other berth's outlook for each answer; a borrowed crane takes its tractors and goes back when your ship is done; the debrief adds the other berth's ships and a score for them. Tests `tests/d5-act.test.ts`; in the quick soak and the CI quay soak and gate.

### D6. Checks and tuning
- **Built (2026-12-27):** new invariants (a ship not yet alongside has had no work; each ship's times in order: all fast, first move, last move, let go, sailed) with must-fail tests (`tests/d6-invariants.test.ts`); a per-ship honesty gate in the CI soak (`tests/d6-honesty.soak.test.ts`): two ships at once meet the step B band, and after a crane changes berth mid-ship ≥ 85% within 15 min, mean ≤ +10 (measured +6 to +8, BACKLOG #71). Already in place from D3–D5: a crane works only its berth's ship, tractors only their berth's cranes, box conservation, the two-berth soak (`soak-berths`) in the quick and CI soaks, the quay bots on every quay scenario including `quay-two` and `sb-two`, pooled and fixed.
- `npm run check`; soak with two berths and six cranes, pooled and fixed, the quay bots on both berths; regression seeds as always.
- Invariants as today plus: a crane works only its berth's ship; a ship at anchor has no work started; per-ship box counts conserved; berth windows and KPIs consistent.
- Forecast honesty per ship (the step B band), with a crane leaving or joining mid-ship.
- Browser smoke on desktop and phone, both map views, screenshots.

## 4. What does NOT change in step D
- No crossing as a free decision, no gangs as a limited pool, no tide (step E). No linking seats (step F).
- The existing Acts, gate and yard stints, and their layouts, are unchanged.
- The player still sits at one berth.

## 5. Risks
| Risk | Handling |
|---|---|
| **Big refactor** (about 80 places assume one ship) | D0 alone, with zero behaviour change proven by fingerprints and the soak, before any new feature. |
| **Layout change touches everything** | D1's first step reproduces today's layout from data exactly; the change to two berths is then one description. Screenshot pass for your approval. |
| **Retuning** | Avoided: existing Acts keep their layout. The new two-berth scenarios get their own baselines and gates. |
| **Traffic with two berths** (more tractors on a longer road) | The soak and sweep, as for step A; overlaps and deadlocks are blocking bugs. |
| **Phone space** (two sets of lanes, a longer quay) | The other berth collapsed by default; the map fit tested on a phone first. |
| **Performance** (more vehicles, two forecasts) | Measure the step time and forecast time per tick in D1 and D3; budget kept in `docs/testing.md`. |

## 6. §7 checklist
1. **Pillars:** P1 the cranes must not wait (now across two ships); P3 see it go wrong (anchorage, a crane leaving, the other ship slowing); P6 trade-offs (your ship or theirs); P8 calm then disruption (the early arrival); P10 teaches berth windows, anchorage, BMPH, crane hand-over; P12 sailing on time keeps the service.
2. **Decisions:** who gets the shared crane and when; hold a ship at anchor or start her; split as before. Each has a cost on both ships, so more than one answer is good.
3. **On the map:** cranes moving between berths, the anchorage, the schedule strip along the quay; the lanes as today.
4. **Soft information:** ETA noise, the other supervisor's forecast (an estimate, with its ±).
5. **See it go wrong:** the waiting ship at anchor with its clock, the other berth's lanes slipping, the crane in transit.
6. **Trace it back:** the debrief's where-the-time-went and what-if cover both ships.
7. **Automation:** berth 2's supervisor is rule-based (step B/C rules), visible, overridable later (step E), imperfect in the known ways.
8. **Decision density:** the split, the crane timing, the early arrival, plus step C's calls: aiming at the 6–12 a night (BACKLOG #65 decides from your playtest).
9. **Calm to pressure:** the first ship alone, then the shared crane, then the early arrival.
10. **Realism:** §7 below.
11. **Polish bar:** two berths of traffic with no overlaps, no stuck or jumping vehicles; readable at phone size.

## 7. Realism flags
- REAL: several berths along one quay, cranes on one rail serving more than one berth, ships waiting at anchor when no berth is free, ETA varying, berth windows, BMPH and port stay as KPIs (`02_DOMAIN_REFERENCE` §2, §6, §11).
- SIMPLIFIED: berthing and sailing as fixed times (no pilot or tug availability); one tractor fleet per berth; a crane changes berth only at a hand-over.
- **UNVERIFIED, needs a source or your call:** the clear distance between two berthed ships (I've seen "about 10% of ship length" quoted, but I haven't sourced it); the boom-up rule for moving past a berthed ship (from the demo); the size of ETA noise for feeders. Each goes to `ASSUMPTIONS.md` as INVENTED until sourced.

## 8. Rough size
About 6–8 sessions: D0 2, D1 1–2 (with the screenshot pass), D2 1, D3 1–2, D4 1, D5 and D6 1. This is a **big change** (the layout everyone has played, about 80 places in the sim): it stays on its branch and waits for your "merge it", except D0, which changes nothing you can see and merges when green.

## 9. Questions for the owner
1. ~~Second berth: there from the start, or built in Phase 6?~~ **Answered (2026-12-23): no conflict.** Acts are contrived scenarios with part or all of a port; the build-and-run game builds its own port from scratch.
2. ~~One layout for every scenario?~~ **Answered with Q1:** each scenario names its own terminal description; existing Acts keep theirs (no retuning).
3. ~~Tractors: a fleet per berth, or one shared pool?~~ **Answered: one fleet per berth.** A shared pool or lending tractors can come with the shift manager (step E).
4. ~~The new Act: Act I · 6, or the start of Act II?~~ **Answered: Act I · 6.**
5. ~~The berth gap and the boom-up rule~~ **Answered: use sourced real figures where I can find them; mark the rest INVENTED** in `ASSUMPTIONS.md`.
