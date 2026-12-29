# Step E plan: the shift manager

> Status: **approved 2026-12-27** (owner: "go with your picks"). Building: E0, E1 and E2 built; E3 mostly built.
> Context: `DEMOS_INTO_GAME.md` §5.2 (step E), `QUAY_LADDER.md` (Q4 "Gangs are short", Q6 "Shift manager"), `docs/plans/done/STEP_D_PLAN.md` (two berths, built), the shift manager demo (`demos/berths`, played 2026-12-17), `DEMO_FEEDBACK_MAP.md` (sail-short rule).
> Sources: pillars (00) §2, §7, §8; domain (02) §3 (roles), §6.1 (ship call), §8 (labour: gangs ordered per shift, paid for the full shift [33]), §4 (tide as an external constraint).

## 0. The goal in one line
You move up a seat: from one ship to the whole quay for a night. The berth supervisors (NPCs) work their ships; you decide where the cranes and gangs go, when to call out overtime, and how to get a tide-bound ship away, and you can step into a berth when it matters.

## 1. What you'll be able to playtest
- **The shift manager seat.** Both berths' lanes, the berth schedule and the map, with each berth run by its supervisor (step B–C rules, their imperfections included). Your tools are the quay-wide ones:
  - **cranes:** send the end crane to the other berth (D3's hand-over, now your call, not a script);
  - **gangs:** fewer gangs than cranes. Move a gang from one crane to another (it walks over, about 15 min), park a crane that has none, call out an overtime gang (it takes about 45 min to get in and is paid a minimum);
  - **tractors:** lend tractors from one berth's fleet to the other's;
  - **step in:** take over a berth's split yourself (the quay controller's lanes and calls from Acts I · 4–6), then hand it back to its supervisor.
- **Calls to the manager,** with cards and previews like step C, but quay-wide: "Berth 2 wants a crane", "STS4's gang has gone home sick", "Grey Plover is in early", "the tide closes at 05:40", the line's sail-short decision.
- **The tide.** A tide-bound ship must sail inside her tide window (from a tide table in the scenario). Miss it and the next is about 12 h 25 min later. Her line has a stated sail-short rule (from the demo: every import off and no more than 20 exports left); the line decides, and the card's preview tells you which way it will go.
- **Two new Acts** (§3, E5): "Gangs are short" and "Shift manager".
- **Debrief per ship and per quay:** both ships' windows and the tide, gang-hours and overtime, short-shipped boxes, and where the time went across both berths.

## 2. How step E fits what's built and what's next
- **Reuses:** D's berths, per-berth supervisors and fleets, hand-overs, parking, schedule and anchorage, per-ship KPIs; C's calls engine, cards, previews, labour and £ ledger, debrief traces.
- **Crossing cranes:** the plan listed "crossing a crane between berths (boom up, gantry, boom down)". D3 already built it for the end crane (booms up, gantries, booms down). With two berths on one rail no other crossing is possible (cranes never pass), so E only makes it the manager's decision, with a preview, instead of a scripted or controller's call-over.
- **Feeds build and run (R1):** "staff run every seat, you drop into one" is this step's step-in and hand-back. The week runner can use the manager's NPC as its default.
- **Phase 3 (control room):** E is most of its quay half. Wind stops and reefers stay in Phase 3.

## 3. Build pieces (in order, each checked before the next)
### E0. Gangs as a quay-wide pool (sim)
- **Built (2026-12-27):** `src/sim/quay/gangs.ts`: `scenario.gangs` (per shift) and `parked`; GANG_MOVE (the crane finishes its bay in hand, its bays go to its mates, the gang walks 15 min) and GANG_CALLOUT (in after 45 min, paid at least 4 h at ×1.5, home at the shift change); CALL_CRANE takes a free gang (it walks over); the ordered gangs paid per shift as a whole; a smaller next shift stops the cranes with least left. Tests `tests/e0-gangs.test.ts` (with a fuzz and a must-fail check). Off unless a scenario orders gangs: single-berth golden runs identical. A-061.
- A scenario orders N gangs per shift for the whole quay (today each crane has its own). A crane works only with a gang; the gang count can be below the crane count.
- Commands: move a gang between cranes (walk time, its crane parks), call out an overtime gang (arrival delay, minimum paid hours), stand a gang down.
- The labour ledger and previews (C, gang-hours) count the pool; the forecast knows when a gang arrives.
- No behaviour change in today's scenarios (one gang per crane): golden runs identical.

### E1. The tide and the line's rule (sim)
- **Built (2026-12-27):** `src/sim/quay/tide.ts`. A schedule entry can be `tide: { sailShort: N }`: her sailBy is her tide's close; 10 min before her last-box time her line decides (sail short, leaving the loads not yet on their way, or keep her for the next tide, 12 h 25 min on); she can sail only inside her window (from 2 h before the close), waiting alongside if she finishes early. `tideOutcome` says which it will be from a forecast. Invariant: she lets go only inside her tide. Tests `tests/e1-tide.test.ts` (make, sail short, miss, must-fail). A-062.
- Tide windows from the scenario's tide table; a ship can be tide-bound (must sail inside a window). A berth window stays as today for other ships.
- At the last chance, her line applies its stated rule: sail short (exports left behind, counted) or wait for the next tide (the berth stays blocked, the next ship waits at anchor).
- Forecast and previews say which it will be ("on this plan: sails short, 12 exports left").

### E2. The manager's commands and NPC (sim)
- **Built (2026-12-27):** `scenario.seat: 'manager'` (and `steppedIn`); commands STEP_IN / HAND_BACK (handing back, the supervisor answers that berth's open calls with their defaults and takes the split), HAND_CRANE, LEND_TRACTORS, and GANG_MOVE / GANG_CALLOUT / CALL_CRANE at any berth. A berth's own commands (split, tractors, its calls) need you stepped in there. Calls now carry their berth. `src/sim/quay/manager.ts`: the NPC (controller seat, or `npcManager`) and the manager's call "Berth N needs a gang" (send the free gang / move a gang from a crane at the other berth / call one out / leave it), each previewed on her ship and, for a move, the ship it leaves; unanswered, nothing changes (owner, 2026-12-27: your call, not the computer's; the NPC's pick is marked "the usual call"). Tests `tests/e2-manager.test.ts`. A-063.
- **Not yet (E4, as the Acts need them):** the early-ship and crane-request calls for the manager's seat (today they are the controller's, D5); a hand-over option on the gang call.
- Named actions and sim commands: hand a crane to the other berth, move a gang, call out overtime, lend tractors, step in, hand back.
- A manager NPC with simple rules (helps the berth with the later forecast against its window, calls overtime only when a window or tide would be missed), so a berth left alone behaves sensibly, and the week runner (R1) has a default.
- Calls raised to the manager (C's engine): crane request, gang short, early ship, tide closing, sail-short warning; each with previews on both ships.

### E3. Views
- **Built (2026-12-27):** `src/view/gangs.ts` and `renderManager` (main.ts): in the manager's seat the console shows the schedule, a gang row (working / on its way with its time / leaving / parked; tap a crane for its choices: its gang to another crane, a free gang, a call-out with its cost, hand it to the other berth), and each berth's header (ship, forecast against due time and tide, Lend 2 tractors, Step in / Hand back), then each berth's lanes on one time line: editable where you've stepped in (one berth at a time on screen), read only elsewhere. Calls show their berth. Schedule: tide window band; ship tag: "tide hh:mm". Map: a crane with no gang is drawn faded. Sandbox scenario "Shift manager".
- **Not yet:** gang markers walking between cranes on the map; the folded one-line-per-berth phone layout.
- The manager's console: both berths' lanes stacked on one time line (as now in Act I · 6), a gang strip (who has a gang, who's walking, overtime coming), the berth schedule with tide windows drawn on it.
- On the map: gang markers walking between cranes, a parked crane greyed, the tide window on the ship tag.
- Step in / hand back buttons on each berth's lanes. Phone: tap-then-tap, folded lanes by default, as today.

### E4. Acts
- **Built (2026-12-27):** both Acts (`mgr-short`, `mgr-night`), the sick gang (A-064), the manager's debrief and what-if replays, and a fix found on the way (a crane's done jobs from the berth's last ship locked every bay of the next one to it). Measured over seeds 1–4: left alone, Act I · 7's Halsey Point is 30–45 min late and Act I · 8's Grey Plover about an hour late; the computer manager's calls bring them in on time for overtime. **For E5:** the computer manager sometimes makes things worse (Act I · 8 seed 1: both early ships later than left alone), so "the usual call" isn't always good advice.
- **Later (owner, 2026-12-27):** the folded one-line-per-berth phone layout comes after the two Acts.
- **Act I · 7 "Gangs are short" (Q4):** two ships, four cranes, three gangs. You're the shift manager for the first time: where do the gangs go, and is overtime worth it? About 4–6 h.
- **Act I · 8 "Shift manager" (Q6):** the whole quay over a night: a tide-bound feeder on berth 2, a window ship on berth 1, a third ship due, a sick gang, a breakdown. Step in where it matters.

### E5. Checks and tuning
- Invariants: a working crane has a gang; gangs counted once; a walking gang works nowhere; overtime paid at least its minimum; a tide-bound ship sails only inside a window; short-shipped boxes stay in the yard, conserved.
- Bots: the manager NPC, a "leave it" manager, a "best preview" manager, and fuzz; in the quick and CI soaks.
- Preview honesty for the manager's calls (the C6 gate), both ships.
- Browser smoke, desktop and phone, both map views, screenshots.

## 4. What does NOT change in step E
- The quay controller seat and Acts I · 4–6 play as they do now.
- The rail, tractor, yard and forecast rules (frozen), except the forecast learning gang arrivals.
- One rail, two berths: no third berth, no wind, no reefers (Phase 3).

## 5. Risks
- **Too much on one screen.** Two berths of lanes plus gangs plus calls is a lot on a phone. Mitigation: the lanes fold to one line per berth; the gang strip is one row; calls carry the decisions.
- **Gang pool changes C's labour maths.** Mitigation: E0 lands first with golden runs identical, then the pool is switched on per scenario.
- **Dead time** if the supervisors handle everything. Mitigation: the Acts are built around shortages (gangs, a tide) so the manager has a decision every 20–40 min; BACKLOG #65 tunes calls a night.

## 6. §7 checklist
1. **Pillars:** P1 (the tide and windows can't wait), P3 (parked cranes, walking gangs, a slipping berth on the map), P6 (your gang helps one ship and slows the other), P8 (sick gang, early ship, breakdown), P12 (a line's sail-short rule and reputation, later).
2. **Decisions:** which crane gets a gang; overtime or not (cost against a window or tide); which berth gets the end crane and when; lend tractors; step in or trust the supervisor. Each has a cost on the other ship or in £, so more than one answer is good.
3. **On the map:** cranes crossing, gangs walking, parked cranes, the tide on the ship tag; decisions on cards and lanes as today.
4. **Soft information:** ETA noise, the overtime gang's arrival (an estimate), each supervisor's forecast with its ±, the line's rule applied at the last moment.
5. **See it go wrong:** a berth's lanes slipping past its window or tide line, a ship at anchor with its clock, a crane parked with no gang.
6. **Trace it back:** the debrief's where-the-time-went across both ships ("STS4 parked 50 min: no gang ← you moved its gang to STS2 at 01:10").
7. **Automation:** the supervisors and the manager NPC are rule-based, visible, overridable (step in), imperfect in learnable ways.
8. **Decision density:** gangs, cranes, tide, overtime and calls: aiming at the 6–12 decisions a night (BACKLOG #65).
9. **Calm to pressure:** both ships working with enough gangs, then a sick gang, then the early ship and the tide closing.
10. **Realism:** §7 below.
11. **Polish bar:** no new vehicle movement except cranes (already checked) and gang markers (cosmetic, not traffic); readable at phone size.

## 7. Realism flags
- REAL: gangs ordered per shift and paid for the whole shift (02 §8 [33]); a crane needs a gang to work; tide-bound ships sail on the tide; semi-diurnal tides about 12 h 25 min apart; the line, not the terminal, decides to sail short; imports normally all discharged first (from the demo, sourced there).
- SIMPLIFIED: gangs interchangeable; a gang moves between cranes as a fixed walk time; tide windows as fixed times from a table (no draught or under-keel calculation).
- INVENTED (to tag in ASSUMPTIONS): gang walk 15 min, overtime gang arrival 45 min and its 4 h minimum, the line's sail-short threshold (20 exports), the number of gangs a night.
- **UNVERIFIED, needs a source or your call:** the job title (shift manager vs operations manager vs duty manager varies by terminal; the demo used "shift manager"); whether a terminal can lend tractors between berths mid-shift (common in pooled terminals, I believe, but not sourced).

## 8. Rough size
About 6–8 sessions: E0 1–2, E1 1, E2 1–2, E3 1, E4 1–2, E5 1. Big change (labour model, a new seat): stays on its branch until you say "merge it", with each piece pushed for the preview.

## 9. Questions for the owner (answered 2026-12-27: "go with your picks": 1 the shift manager's first night, 2 tide now, 3 step in yes, 4 lend tractors yes, 5 "shift manager")
1. **First Act:** start with "Gangs are short" as the manager's first night (my pick: gangs are a manager's decision, so it teaches the seat), or keep it a quay controller Act and go straight to "Shift manager"?
2. **Tide in step E:** build the tide and the sail-short rule now (my pick: it's the demo's strongest pressure), or leave it for Phase 3 with wind?
3. **Step in:** can the manager take over a berth's split and hand it back (my pick: yes, it's how build and run's "drop into a seat" works)?
4. **Tractors:** lend tractors between berths as a manager decision (my pick: yes, one button per berth, + and −), or keep fleets fixed?
5. **Job title:** "shift manager" (as the demo) unless you know your terminals use another.
