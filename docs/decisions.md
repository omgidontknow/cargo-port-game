# Decisions

Append-only. Newest at the bottom. Format: date · decision · why · alternatives considered. Add new entries at the bottom of this file.




## 2027-01-01 · Act I · 3c: four reach stackers, one TP each or in pairs (owner)
- **Choice:** 3c has four machines. "One TP each" (new id `yard-four-stint`, the default): a quarter of the block and one TP per machine. "In pairs" (`yard-halves-stint`): two machines per half, as 3b's pair. The brief has the switch; both are in the Act list. No fully shared mode (owner).
- **View:** when you drive machines in more than one zone, the console and stations view show the whole block (16 bays, all TPs), each machine's orders over its own bays, a line between zones. A tap on a job, stack or dig-out in another zone picks that zone's machine, so there is no separate "pick a machine first" step.
- **Gone:** the old 3c (two machines, half a block each). Its saves replay differently.
- **Realism:** A-074.
## 2027-01-01 · Yard Acts run a series of ships (owner)
- **Choice:** 3b and 3c run four ships back to back at one berth, 8/8 then 12/12 then 18/18 boxes (owner: the first ships smaller so the next comes sooner), over a 6 h shift at ×10. Trucks bring the next ships' exports all shift; a new ship tops up only what they have not brought.
- **Why:** sorting "next ship" boxes and keeping trucks moving only matters when there is a next ship (owner).
- **Grade:** new "Ready for each ship" dimension: each ship's boxes with another ship's (or an import) on top when her first move starts. A-073.
- **Saves:** 3b saves from before this replay differently; the #112 test replays its fixture with 3b as it was.
## 2026-12-31 · Stations view v2: one art style (M8)
- **Choice:** the stations view uses one set of tokens (surfaces #0d1317/#131a20/#1a232b/#21384a, text #e4ebf0/#a9b7c2/#71818e), one type scale (11 label caps, 12.5 body, 14 title, 30 figure, 44 hero) and one row part. Amber means quay side and exports, blue land side and imports, the same as boxes; vehicles take their line's colour. Status colours (good, warn, bad) are text, dots and sparklines only. The RS tag stays green (owner: a positive action).
- **Box to lift:** selecting a collect job lights its bay number, dims every other box, rings the box white and hatches the boxes on top of it red. No callout (owner).
- **Why:** the view mixed its own cards with console rows and KPI tiles; the old 2 px outline on the wanted box was hard to see (owner).
- **Scope:** CSS scoped to `#stations`; the normal console is unchanged until the owner asks to carry the style over. Mockup: docs/playtest/station-v2-*.
## Archive
Older entries are in `docs/decisions/` (one file per period; titles below, search the file for the full entry):
<details><summary>2026-12-10 to 2026-12-23: 162 entries (<code>docs/decisions/2026-12-10_to_23.md</code>)</summary>

- 2026-12-10 · Traffic by block-signalling space reservation
- 2026-12-10 · Holding area (pool) releases tractors strictly in crane order
- 2026-12-10 · Canvas 2D debug view before PixiJS
- 2026-12-10 · Default scenario: two reach stackers, plus a one-machine starvation scenario
- 2026-12-12 · Saves are replay-based (scenario + seed + command log + tick), schema-versioned
- 2026-12-12 · Input → action → command layering
- 2026-12-12 · Two test tiers: `check` (8 h × 3 seeds × 3 scenarios) before every merge; `soak` (20 seeds × 7 days) for sim changes
- 2026-12-12 · Branch previews on GitHub Pages under `/preview/<slug>/`
- 2026-12-12 · Phone is a supported platform
- 2026-12-12 · Dev time controls 1/4/16× alongside the game's ×1/×5/×30/×300
- 2026-12-12 · Phase 1 keeps the Canvas debug look
- 2026-12-12 · Playtest tags point at `main` as playtested
- 2026-12-12 · One reach stacker order vocabulary for player and automation
- 2026-12-12 · Trucks and tractors share yard transfer points
- 2026-12-12 · Landside layout bolts onto the Phase 0 map
- 2026-12-12 · Buttons fire on pointer down/up, not `click`
- 2026-12-12 · Deadlock invariant uses wait-for chains
- 2026-12-12 · Stints prewarm, then hand over
- 2026-12-12 · Gate decisions keep a snapshot of the clerk's card
- 2026-12-12 · Gate console flags exceptions; offers only reasons that fit
- 2026-12-12 · Light teaching layer now; full onboarding stays Phase 9
- 2026-12-12 · Camera stills and card screenshots are view-only images
- 2026-12-12 · Card-switch guard at the gate
- 2026-12-13 · Keep the diagram view alongside the future illustrated view
- 2026-12-13 · Landside south of the yard, with a holding area
- 2026-12-13 · Map: whole terminal by default, "My area" button
- 2026-12-13 · Shift screen: console first
- 2026-12-13 · Dev trucks are sim commands
- 2026-12-13 · Guided first shift as its own scenario
- 2026-12-13 · The clerk types the box-number correction (C3)
- 2026-12-13 · Dev menu on by default until v1.0
- 2026-12-13 · Tap outside closes, except intro screens and required choices
- 2026-12-13 · Seal checked by eye
- 2026-12-13 · Title bar split over the two columns
- 2026-12-13 · Whole map limited by width; Big map mode
- 2026-12-13 · Decision buttons hidden while correcting the box number
- 2026-12-13 · Camera conditions live in the sim; the photo follows them
- 2026-12-13 · Site plan and schematic are two separate views
- 2026-12-14 · Schematic keeps true road lengths (L-shaped diagram)
- 2026-12-14 · Agency & fun pillars are the top design source
- 2026-12-14 · Debrief scoring, shift length, yard hints (owner)
- 2026-12-14 · Impact proposal part 1 (yard) as built
- 2026-12-14 · Schematic vehicles stay drawn along the road (owner)
- 2026-12-14 · Fun demos as throwaway pages (owner asked for mini demos; picked "Feed the crane")
- 2026-12-14 · Feed the crane v2: scarcity and dual cycling (owner: "no meaningful choices"; "too much to do, too little time and/or meaningful choices")
- 2026-12-14 · Feed the crane v3: attention is the bottleneck (owner: "many actions for the player to complete simultaneously")
- 2026-12-14 · Feed the crane shelved (owner)
- 2026-12-14 · Pillars doc review (owner)
- 2026-12-14 · Impact part 2: radio, signals, health, waves
- 2026-12-14 · Yard: due-out cues and housekeeping (owner request)
- 2026-12-14 · Bug report "RS1 appears stuck" (seed 2, yard-stint, tick 7708)
- 2026-12-14 · Bug report "RS1 stuck again" (seed 2, yard-stint, tick 9184, build f9e9428)
- 2026-12-14 · Cancel any queued reach stacker order
- 2026-12-14 · Block plan shows the queue; job rows selectable
- 2026-12-14 · Yard queue on the crane lane (A-033)
- 2026-12-15 · Terminal bar over the map (BACKLOG #23)
- 2026-12-15 · Phase 2 demo: crane and tractors (owner: "spin up a demo … to answer the questions")
- 2026-12-15 · "Orders" for the reach stacker's moves
- 2026-12-15 · Crane demo binned; quay supervisor demo instead (owner: "bin the demo but spin up a new one in line with the pillars")
- 2026-12-15 · Click away deselects (owner request)
- 2026-12-15 · Phase 2 becomes "running the ship" (owner: likes the demo's mechanic; proceed with that part of the plan, don't merge the demo)
- 2026-12-15 · Two exploration demos for the old stints (owner: "don't drop them yet … spin up some demos")
- 2026-12-15 · Crane calls become supervisor cards; long crane and KPIs in the quay demo (owner requests)
- 2026-12-15 · Quay demo: dev calls, no pause for answer-by calls, clash-aware lanes, rate targets (owner requests)
- 2026-12-15 · Shift manager demo: two ships competing for cranes, gangs and tractors (owner: "the quay role really works when there are multiple berthed ships competing…"; "build the two-ship demo")
- 2026-12-15 · Crane lanes: chips abut; a gap means real lost time (owner request)
- 2026-12-15 · Shift manager: deadlines shown as last box aboard (owner request)
- 2026-12-15 · Shift manager: the closed tide shown as blue stripes (owner request)
- 2026-12-15 · Shift manager: sailing short is the line's rule, not a player button (owner: "if the sail short decision is not performed by the shift manager lets keep it realistic")
- 2026-12-15 · Selectable text is a standing rule (owner request)
- 2026-12-15 · Shift manager: one deadline, tide shown on both berths (owner request)
- 2026-12-15 · Shift manager: tractor favour shares out only what cranes can use
- 2026-12-15 · Main game: selectable text guard
- 2026-12-15 · Demos into the game: owner answers
- 2026-12-15 · Step A: several cranes on one rail
- 2026-12-15 · Schematic: the L retired, the turned flow shape everywhere on tall screens (owner: "use the turned shape for one crane too")
- 2026-12-15 · Several cranes: radio, due-out cues and work list per crane
- 2026-12-15 · Yard queue moved into a buffer off the quay (owner bug report: "the sts cranes run over the yard queue")
- 2026-12-15 · Top bar: speeds right, scenario left; Menu as a drop-down; dev menu without the rung list (owner)
- 2026-12-16 · Rail check: an idle crane counts from when it was first seen idle
- 2026-12-16 · Step B answered: dragging comes into step B
- 2026-12-16 · Step B built: lanes, supervisor, forecast, your split
- 2026-12-16 · Crane lanes panel as wide as the yard console (owner)
- 2026-12-16 · Crane lanes: a steadier forecast (owner: "bay chips jump around")
- 2026-12-16 · Crane lanes: fixed time scale that slides (owner)
- 2026-12-16 · Gang shifts on the crane lanes; clearer draggable bays (owner)
- 2026-12-16 · Bay chips: flexibility first, with the cost shown (owner)
- 2026-12-16 · "Fixed tractors" and the Watch view (owner)
- 2026-12-16 · Map markers follow vehicles smoothly (owner: "jaggy / jumpy")
- 2026-12-16 · No shading on chips after a shift change (owner)
- 2026-12-16 · Finished bays in the lanes' past half hour (owner)
- 2026-12-16 · Move bays anywhere, with the cost shown (owner)
- 2026-12-16 · Before step C: split counts rail waits, joining crane under your split, convoy, yard cues (owner: "do 35, 36, 26, 22, 24")
- 2026-12-16 · Soak in CI, regression seeds, deep sweep (owner: option 3; "don't compromise the effectiveness")
- 2026-12-16 · Convoys and fixed-tractor fairness switched off until the forecast sees the yard feed limit
- 2026-12-16 · Rail rules agreed (docs/plans/RAIL_RULES.md)
- 2026-12-17 · ail rules amended with three fixes found by the tests
- 2026-12-17 · 4, the sim and the forecast run on the rail module
- 2026-12-17 · 5, checks you can trust
- 2026-12-17 · 5 additions (owner: "build it that way and do 1, 2 & 4"; gate option (a))
- 2026-12-17 · 6, switched back on one at a time (quick soak 11/11 after each)
- 2026-12-17 · emos for later phases, one at a time (owner)
- 2026-12-17 · tep C, a late box, not a late reefer (owner)
- 2026-12-17 · 6, forecast times a move as own cycle plus a wait per crane working (owner: "build the fix")
- 2026-12-17 · 6, tractors and the quay road (owner: measured need, safe spot, release when ready)
- 2026-12-18 · vernight ("lights out"): sweep fixes, invariant audit, sim.ts split
- 2026-12-18 · ule names can't be mistaken for anything else (owner)
- 2026-12-18 · Hold crane removed as a player control
- 2026-12-18 · TR3: a crane passed over for its next load says why
- 2026-12-18 · Tractor rules frozen, tested by a watcher
- 2026-12-18 · Rail check: a crane not on the quay yet is stopped, not idle
- 2026-12-18 · Hold command removed from the code
- 2026-12-18 · Fixed tractors: numbers that don't fit the fleet are trimmed (TR3 (b2))
- 2026-12-18 · Loaded tractor parks in holding on a long repair (TR13, BACKLOG #45 and #44)
- 2026-12-19 · Long crane by forecast finish (BACKLOG #46)
- 2026-12-19 · Tractor rules use the longest working crane (BACKLOG #50)
- 2026-12-19 · One forecast for the lanes and the sim (BACKLOG #51)
- 2026-12-19 · Forecast spec drafted; #52 findings (BACKLOG #52)
- 2026-12-19 · Forecast: measured yard feed; long crane follows the lanes (BACKLOG #52)
- 2026-12-19 · Honesty gate: 40 seeds, tighter marks, surprises left out (FORECAST_SPEC FC11, FC12)
- 2026-12-19 · #49 closed: no margin on the long crane; fixed hand-over by need (BACKLOG #54)
- 2026-12-19 · Forecast yard feed per transfer point; Feeder 700 in the gate (FC4, FC11)
- 2026-12-20 · Yard rules frozen: "get a box" for loads; Q2–Q7 answered (YARD_RULES.md)
- 2026-12-20 · TP wait timers count only a longer-than-normal wait (BACKLOG #57)
- 2026-12-20 · Vessel tile: crane lines beside the forecast, fixed height (BACKLOG #56)
- 2026-12-20 · Forecast review built (FORECAST_SPEC §0: R1–R8)
- 2026-12-20 · Forecast spec frozen (FC1–FC14)
- 2026-12-20 · Pre-step C review answers (owner)
- 2026-12-20 · xport cut-off (#60) not built; false "box?" marks fixed
- 2026-12-20 · tep C, C1 (crane and tractor controls)
- 2026-12-21 · cenario groups (owner)
- 2026-12-21 · tep C, C2a (the supervisor's calls)
- 2026-12-21 · tep C, C2b
- 2026-12-21 · tep C, C3 (call cards)
- 2026-12-21 · alls slow to ×1 by default (owner)
- 2026-12-21 · he calls' cost trade-off: labour in gang-hours (owner asked for the trade-off)
- 2026-12-21 · cost ledger in pounds (owner)
- 2026-12-22 · tep C, C4 (the night-shift Act)
- 2026-12-22 · ocked-in bays look locked
- 2026-12-22 · n the Act the controller plans the split, and the port runs around it
- 2026-12-22 · TS3 joins late because it is working another ship
- 2026-12-22 · ocked vs draggable bays, high contrast
- 2026-12-22 · selected bay is unmistakable
- 2026-12-22 · he quay ladder starts with a small feeder; the second berth will be real
- 2026-12-22 · estows via the quay, found by the lashers ahead of the crane
- 2026-12-22 · xports late against the cut-off dropped
- 2026-12-22 · ashing hold, triggered by time, on the next untouched bay
- 2026-12-22 · 5 causal trace = true replays, not forecasts
- 2026-12-23 · 6 bots in the soak, and what they found
- 2026-12-23 · tep D proposed; Phase 6's "second berth" flagged
- 2026-12-23 · cts and the build-and-run game don't conflict (owner)
- 2026-12-23 · tep D answers (owner)
- 2026-12-23 · uild-and-run plan proposed; step D started
- 2026-12-23 · uild-and-run answers (owner)
- 2026-12-23 · uild and run uses continuous time (owner: "A")
- 2026-12-23 · 0, berths and whose ship
- 2026-12-23 · 1, the terminal from data
- 2026-12-23 · 2, ships on a schedule
- 2026-12-23 · wner playtest fixes (Act I · 5)
- 2026-12-23 · uick fixes on their own branch (owner)
- 2026-12-23 · he soak's "best" quay bot plays more like a sensible player
- 2026-12-23 · laytest fixes on their own branch (BACKLOG #67, #69)

</details>

## 2026-12-24: two berths run on one set of code, through a "current berth" pointer (D3)
- **Choice:** the supervisor, split, forecast, calls, dispatch and fleet code read and write "the current berth" (`sim.cur`, set with `inBerth`), and each per-berth loop runs once for each berth. The alternative, passing a berth to every function, would have touched about 80 call sites for the same result.
- **Rule:** rail physics, crane-id arrays and the invariants stay global. Berth 1 is the player's (calls, player split); other berths are NPC (re-splits on, default answers).
- **Check:** single-berth runs are identical before and after (42 golden fingerprints).

## 2026-12-24: a crane changes berth only by hand-over, the end crane only (D3)
- **Choice:** only the end crane facing the other berth can go, because cranes can't pass on the rail. Its untouched bays go to the nearest mate that can take them, and then that berth's supervisor re-splits. It keeps the bay it has started and leaves once that bay is done.
- **Why:** this is the real constraint, and the decision stays the player's (or the scenario's). Moving cranes on their own judgement is step E.
- **Harness:** on two-berth terminals the test tranship loop chains per berth (a ship's discharge is the next ship's load at the same berth). Otherwise the two berths' ships wait on each other's boxes.

## 2026-12-24: the berth schedule is a strip in the side panel, the anchorage a chip on the map (D4)
- **Choice:** the schedule is a time strip at the top of the panel, one row per berth (§7 Q3: not a table), rather than drawn along the quay on the map. A strip along the quay would fight the cranes, ships and labels for space, and it can't show time on the phone. The anchorage is an HTML chip on the map, so its text is selectable and it works in both map views. Ships at anchor are off the map to the east, where they come in from.
- **Honesty:** the chip and the strip give an expected ship's published ETA, never the hidden real arrival (the noisy one the sim draws).
- **Lanes:** you see only your berth's cranes. The next berth's end crane appears as a one-line "Call STSn over", and the other berth's lanes follow read-only. A test run stays read-only all through, and the hand-over is played in the new sandbox.

## 2026-12-24: Act I · 6 "Two feeders" (D5)
- **Set-up:** four cranes on one rail, two per berth. Your ship (the MV Saltholm Trader, 150 moves) needs a third crane to make her window. STS3, the Halsey Point's crane next to you, is the one you can borrow. The MV Grey Plover comes in 130 min early for berth 2 while she is still busy. The spec said "three cranes"; with three, berth 2 would have only one, and it could never give it up (a berth keeps one crane), so the decision would vanish.
- **Decisions:** the split; when (or whether) to call STS3 over (sooner helps you most, and makes the Halsey Point later); the "ship in early" call (send your end crane back, or keep it). Bot runs, three seeds: never borrowing scores 64–74, borrowing and keeping it 66–76, borrowing then sending it back 71–78. More than one answer is reasonable.
- **Scoring:** a new dimension, "the other berth", scored only on what is known at the end of your shift (a last box done, or the planner's forecast). An estimate for a ship not yet at work is shown but not scored, so you aren't graded on a guess.
- **Changes to D3 found while building it:** a crane's share of tractors goes with it (otherwise a borrowed crane mostly waited for tractors: −5 to −8 min on your ship instead of −11 to −20). A crane handed over with no bays drives clear of the old berth (it used to stand in the Halsey Point's stretch). Once your ship is done, a borrowed crane goes back. Flagged for the owner: the tractors following a crane changes the "one fleet per berth, never shared" answer slightly (a tractor changes fleet; fleets stay per berth).
- **Views:** with the crane lanes folded (a phone's default) the next berth's end crane still shows as one line with "Call STS3 over"; the debrief's "where the time went" and split line count only your ship's cranes; the berth schedule draws a ship at anchor's coming stay.
- **Standard times per berth:** each berth's planner learns its move times from its own cranes (the yard's feed time stays shared). With one shared set, berth 2's slower moves (fewer tractors) made your forecast about 20 min pessimistic, and the CI preview-honesty gate failed. Single-berth runs are unchanged (one berth, one set).
- **Bugs fixed (regression seed quay-two 2):** the split could give your bays to a crane at berth 2; a bay could be given to a crane already leaving; a later ship's exports could be dropped onto a stack a reach stacker was picking from ("box not on top"); the parking drive's end counted as a job done, so the crane skipped a job and three tractors jammed behind it; berth 2's forecast treated a crane on its way out as a fixed obstacle.

## 2026-12-27: the schematic's hand-placed bends move with the terminal (owner's playtest)
- **Problem:** the schematic's gate column, public-road bends and labels were placed by hand for Coldharbour (quay end 440 m). On the two-berth Coldharbour (640 m) the gate was drawn 200 m from its roads.
- **Choice:** keep the hand-placed shape and shift those pieces by how far east this terminal's quay ends (`Diagram.dx`), rather than lay the schematic out automatically. Coldharbour's drawing is unchanged; the schematic test now also runs on the two-berth terminal.
- **Found with it:** the two-berth yard road ended 3 m short of its first transfer point (a 3 m hop for tractors). The road now ends at that transfer point's entry when it lies further east than the usual 33 m from the rail's end.

## 2026-12-27: in Act I · 6 the other ship is already working when yours comes in (owner's playtest)
- **Problem:** both ships arrived at 00:00, which the owner found unrealistic: berth windows are staggered, so two ships rarely berth at the same minute.
- **Choice:** a schedule entry can start the game already alongside (`alongside`, minutes before the start). The MV Halsey Point berthed at 21:30 and has her remaining 70 moves left; she works from the first tick, and the "clock waits while you plan" rule stays berth 1's only. Her all-fast, arrival and approach times are set to 21:30, so no anchor wait is counted.
- **Views:** while you plan the split, the berth schedule strip and berth 2's read-only lanes show above and below the planner, so you can judge STS3 from the start.
- **Checked:** the borrow-STS3 trade-off still holds (leave STS3: your ship on time, the Halsey Point 22–49 min late; call it over: she finishes early and your ship is tighter, seeds 1–3).
- **One time line (owner: "align the timings"):** when berth 2's lanes show below yours, both use one shared time line: it starts where yours does (the planner's from just before the gangs come on; the lanes' half an hour back) and reaches past both ships' windows and forecasts. Its scale is fixed per ship and only widens in whole hours, as a single ship's does. A dropped bay is placed against the time line it was drawn on.

## 2026-12-27: D6's honesty gate for two berths, with a wider band after a hand-over
- **Measured:** two ships at once, 20 seeds: median 4.3 min, 99% within 15, mean +3.8 (inside the step B band). After STS3 goes to berth 2 mid-ship, berth 2's forecast an hour out leans +6 to +8 min pessimistic (96–100% within 15).
- **Choice:** gate two ships at once on the step B band; after a hand-over, gate ≥ 85% within 15 and a mean of −4 to +10, and log the lean (BACKLOG #71) instead of tuning it now: the owner wants step E next, and the player sees the ± and the hand-over preview, which the C6 gate already checks.
- **Also found:** ships worked back to back (the soaks) forecast about +10 min pessimistic on one berth as well as two, so it is not a step D effect; logged with it.

## 2026-12-27: step E approved; gangs as a pool on top of "active means it has a gang"
- **Owner's answers:** the shift manager's first night is "Gangs are short"; the tide and sail-short rule now; step in yes; lend tractors yes; title "shift manager".
- **Choice (E0):** keep the existing meaning (a crane is active while it has a gang; `joinAt` is a gang on its way, which the forecast already understands) and add a pool on top: a scenario's ordered gangs per shift cap how many cranes hold one. A moved gang uses the hand-over pattern (finish the bay in hand, bays to the mates, then go). The pool is off unless a scenario orders gangs, so every existing scenario and its golden run is unchanged.
- **Pay:** with a pool the shift's gangs are paid as a whole at the shift's start, worked or not (REAL), and the next shift's relieve them at the crane; a gang kept on because the new shift is short, or a call-out, is paid as overtime.

## 2026-12-27: how a tide-bound ship's line decides (E1)
- **Choice:** her sailBy is the tide's close and her deadline the usual 20 min before it. Her line decides 10 min before the deadline, so the boxes already on a tractor or under the crane land in time; the loads not yet on their way are left. A tide-bound ship lets go by the close even if her last box lands late (the lashing check overlaps the last moves), and waits alongside for her window if she finishes early.
- **Why:** without the 10 min lead and the overlap she let go 3–16 min after the tide closed in the probes, which a real tide-bound ship can't.
- **The forecast's call** (makes / sails short ~N / misses) counts the moves forecast after the line's decision time: loads first (a position loads after it discharges), then discharges. It is an estimate; E5 gates its honesty with the previews.

## 2026-12-27: the manager's seat generalises "berth 1 is yours" (E2)
- **Choice:** `Sim.yours(b)` replaces the berth-1 checks for calls and commands: the controller's berth 1, or the berths the manager has stepped in at. Calls carry their berth and run per berth. Existing scenarios are unchanged (golden runs identical).
- **The manager NPC** and the manager's call share one list of choices and one pick, so the call's default is exactly what the NPC would have done, and a week left to run behaves like a manager who never answers.
- **Previews:** worked out fresh (`plansFresh`, without the forecast's memory) so a gang arriving, or leaving the other ship, compares like for like with the plan as it stands. A move's effect on the ship it leaves uses the hand-over preview (its bays go to its mates; the supervisor's re-split after is not counted, so it errs late).
- **Fix found on the way:** a tractor due to join another fleet could be given a new job at its old berth in the same step its trip ended, so it never left. Such a tractor is no longer free for new jobs.

## 2026-12-27: unanswered manager calls change nothing; #72 a join never makes her later (owner)
- **Owner:** "Default should be player choice rather than computer, e.g. when a call goes unanswered", and "#72".
- **Choice:** in the manager's seat a gang call's default is "leave it"; the NPC's pick is shown as "the usual call" but only applied when no one is in the seat (controller seat, a week left to run). The berth supervisors' calls follow the same rule (owner: "the supervisor only acts on a berth you haven't taken over"): the breakdown call's default is now "keep the split"; the others already left things as they were (the shift-change call's "order the next shift's gang" is what happens if nobody says otherwise, so it stays).
- **#72:** on a join the supervisor re-splits only if the new split's simulated finish is no worse than the plan as it stands; the forecast's anticipated re-split and the manager's previews use the same test (a joining crane that wouldn't help stands by).

## 2026-12-27: the shift manager's Acts and debrief (E4)
- **Seat:** the Acts are quay stints (`role: 'quay'`) in the manager seat, so the lanes, schedule and crane views work as for the controller; the stint ends when every ship on the schedule is done (or at its cap).
- **Debrief:** every ship scored against her window (forecast while at work; a ship not yet working is an estimate, not scored), a missed tide extra; the whole quay's labour against a budget measured from the computer manager's runs; boxes left; calls left unanswered. The what-if replays drop one of your manager commands and compare the ships' minutes late in all.
- **Sick gang:** one gang fewer for the rest of the shift, the crane with least left stopping (gangs are interchangeable, A-061), rather than a named crane: keeps one rule for "more gangs held than on the quay".
- **Fix with it:** `movable` only counts the current ship's jobs. A crane's list keeps a berth's last ship's done jobs; their bay numbers were read against the new ship, which locked her bays to that crane.

## 2026-12-28: one time line for every strip; the next ship on a computer-run berth (owner #80, #73, #74, #78)
- **Owner:** markers should move together on all strips (#80); show the next ship on a berth the computer runs (#73); shade when the berth is taken but no bay can be worked (#74); new calls land out of view (#78).
- **#80:** the berth schedule takes the lanes' time line (start and scale) instead of its own 10 h, 15-minute-stepped one; the shared span is widened to cover the schedule's need, capped at 8 h ahead so the lanes keep their room. Its tracks got the lanes' left edge and border so one time sits at one x. Rejected: keeping the schedule on its own wider scale (lines would still slide at different speeds).
- **#73:** the next ship's arrival is the announced ETA, never the true one the sim holds (no peeking); a ship at anchor shows as "next" after the forecast last box. Her label hangs to one side of her line and clears the axis labels there.
- **#74:** the shaded stretch runs from all fast (or now, while she comes alongside) to the gangs' start; its length is set by when the scenario starts the gangs (SIMPLIFIED).
- **#78:** the panel scrolls itself, never the page, and never while you press, drag or select in it (owner rule on selection).

## 2026-12-28: every strip is a fixed window of time (owner)
- **Owner:** "the shift change and the by 03:40 lines are not moving left together"; "strip should represent a fixed window of time".
- **Cause:** the lines did move together tick by tick (measured: the same px per step), but the strip's span grew by whole hours whenever the forecast slipped past its right edge, and a rescale moves far lines more than near ones. The shift label was also hidden next to the window label, so only one label moved.
- **Choice:** one fixed window for every strip (berth schedule, lanes, planner, other berths, manager seat): 30 min back, 5½ h ahead (`STRIP_SPAN`, 6 h). Work past the right edge is tagged at the edge with its finish time; the window line is drawn only when it falls on the strip. A shift change next to the window line keeps its label: the two hang off opposite sides of their lines. Replaces the 2026-12-28 #80 entry's "widened to cover the schedule's need".
- **Rejected:** widening less often (still a jump); a per-ship scale (the strips would differ again).

## 2026-12-28: the yard's KPI tile measures crane delay minutes, not a queue count (#66, owner "do 66")
- **Why:** terminals log crane lost time by cause in minutes (delay codes such as "waiting for discharge" and "waiting for load"; they come off net crane hours). No published standard for counting vehicles at transfer points was found (unverified).
- **Choice:** the tile shows minutes this stint, split no tractor / no box, from the sim's existing `craneWaitTractor` / `craneWaitYard` (the yard rules Q7 split); the count stays as a line. Without a ship the tile stays a count.
- **Later:** net vs gross crane rate in the debrief.

## 2026-12-28: plan an incoming crane, call it now or when free (#79, #85, #83; owner "do 79")
- **Choice:** the plan for a crane of the next berth is sim state (`Crane.planned`, command PLAN_INCOMING), not view state, so it survives redraws, is in the command log and applies itself when the crane joins (only bays still untouched, in your order; your split then stands). "Call when free" is a pending hand-over that goes once the crane has no bays (or lift in hand) left on a ship being worked there; CANCEL_CALL takes it back. The forecast what-if (`plansIncoming`) runs the planner with the crane swapped in as one of this berth's, joining after it is free plus a berth-change allowance.
- **#85:** a crane whose gang is on its way (joinAt set) may take bays; at join, bays you gave it stand and no re-split is made.
- **#83:** the call commands carry the target berth (`to`, the berth on screen); in the manager seat they need you stepped in there.
- **Rejected:** a view-only trial lane (lost on reload, can't apply itself at join); letting the supervisor re-split after a planned join (undoes the player's plan).

## 2026-12-28: two reach stackers share a zone by holding aisle spots (#88; owner "Approve YM1 to YM4, build #88")
- **Choice:** each machine holds a spot in the aisle; spots stay 24.5 m apart; a machine can't drive past one that is lifting, and driving machines pass side by side. Deadlocks are broken in the rule itself: an idle machine backs off, two waiting machines swap, else the later one steps aside. Neither works a stack the other is working (orders on it wait at the head of the queue). Machines always turn to the stacks to work and lengthwise to drive, now drawn that way in every scenario.
- **Rejected:** no passing (as on the crane rail): bays at each end would be out of one machine's reach, breaking YM1. Free passing at any time: a machine turned to the stacks fills the aisle in our layout.
- **Not yet:** the earned auto-assign switch (plan §1) and dragging orders (#87).

## 2026-12-28 · Act I · 3c: both machines, half a block each; "drive every machine" covers the whole yard (owner)
- **Why**: the owner wants to compare sharing the block (3b) with the usual split. The stint flag `rsAll` now means every reach stacker in the yard (in 3b that is the same pair), so the picker, the radio, the bots and the debrief work unchanged across zones. The picker lists the machines left to right as they stand on the map (owner): in a shared zone they can pass, so the order follows them.
- **Alternatives**: a second flag for "every zone" (two ways to say nearly the same thing); a fixed button order (wrong after the machines pass each other in 3b).

## 2026-12-28 · Both machines' orders side by side, below the jobs (owner)
- **Why**: driving two reach stackers, the player needs to see what each is doing and has queued without switching. Each machine gets a column: its button, then its Now and Queued orders. The picked one's list has the controls (reorder, cancel, Tip); the other is read only until tapped.
- **Alternatives**: one list for the picked machine with a picker above (the first build: the other machine's plan was hidden); one merged list (who does what gets lost).

## 2026-12-28 · Remove the per-job "Why this box?" note from the yard console (owner)
- **Why**: it opened under the jobs when a crane collect was picked, so the console jumped in height. The rule it explained (any box of the class; the yard system picks box and TP together) stays as backlog #38: stated once, near the next-loads strip.
- **Alternatives**: a fixed-height slot for it (empty space most of the time); a tooltip on the job (hidden on phones).

## 2026-12-28 · Drag a reach stacker's orders (#87; owner "let's do 87 next")
- **What**: each queued order has a handle; drag it to a new place in its queue, or onto the other machine's list when you drive two (sim command `RS_PLACE`, checked by the same `validateRsOrder` as a new order). The drop place shows as a gap; a line says which orders would be done later. ▲▼ and "→RS2" are the keyboard and phone way. Orders are one a row (no wrapping, #92).
- **Why**: reordering by arrows one step at a time was slow under a truck wave; with two machines, moving work between them is the decision 3b and 3c are about (YM4: orders move only when you move them).
- **No queue-jump limits** on the player's own orders: the yard rules' priorities (Y2.2) steer the automatic driver; a manual driver may do things in any order, and an order that no longer fits when its turn comes is cancelled with a message (as before, RS_MOVE).
- **§7 checklist**: pillars agency and readable consequences; the decision is which vehicle waits (crane's tractor vs a truck, several good answers); the interaction is in the console, not on the map (map drag would hide the stacks: kept as is); the drop preview shows the cost before you commit, and the debrief's waits trace it after; no automation added; realistic? operators re-sequencing their job list on the machine terminal is unverified: tagged SIMPLIFIED; polish: one order a row, no overlap.
- **Alternatives**: tap-to-pick, tap-to-place (two taps, but the drop place is easy to miss on a phone: the buttons cover it); a full forecast of each vehicle's wait (later, with #91's crane marks).

## 2026-12-28 · Yard console: Tip and Cancel buttons removed (owner)
- **What**: the Now card's Tip (what the automatic driver would do) and Cancel (drop the picked job or stack) buttons are removed. Esc and a tap on empty space still clear a pick; each queued order keeps its ✕.
- **Why**: owner request; they took space in the Now card and Tip told the player the answer instead of letting them decide (pillar: agency).

## 2026-12-28 · Speed comes back after calls (#93, owner)
- **What**: the speed before a call slowed or paused the game is remembered (once per run of calls); when no call is open, the game returns to it. Choosing a speed in the meantime cancels the return; pressing play after a pause-on-call uses the remembered speed.
- **Why**: the slow-down is to give the player time to decide, not to change how fast they play; staying at ×1 after answering meant a tap back up every call.
- **Alternatives**: restore after each answered call even if others are open (rejected: the next open call still needs time).

## 2026-12-29 · Two machines: plan and queues know both (#96, #97, #98; owner)
- **What**: every machine in the zone counts for the planned boxes, stack heights (slot hints, "full"), housekeeping digs and job tags; the other machine's planned boxes are dotted pink. Each queue's buttons name their machine (`yard.up:<rs>_<i>`), so either list can be edited; picking a machine only decides where new orders (taps on stacks and jobs) go. Key labels shortened.
- **Why**: in a shared block the other machine's moves change your stacks too; showing only the picked machine's plan let the player stack onto a box the other machine was about to land on, and made them switch machines just to tidy a queue.
- **Order of the two queues in the projection**: yours first, then the other machine's (the real order between machines depends on who gets there first): SIMPLIFIED, shown only as "planned".

## 2026-12-29 · TP job rows: fixed columns and who is waiting (#91, #92; owner)
- **What**: each TP job row is TP · vehicle badge · drop/collect · box (import / export class) · status · wait · tag, in columns shared by all rows (CSS subgrid, each as wide as its widest entry). One line on a desktop; two fixed lines on a phone. Only the status is cut short (full text on hover); the wait and tag never are. Tags are short ("▶ RS2 now", "✓ ordered", "◐ digging: 2 more") with the full text on hover.
- **Vehicle badge**: tractor = crane icon, "Tn (STSn)" in that crane's lane colour (the crane of its current work instruction, else the crane it is fixed to); road truck = road icon, grey, plate. Same badge in the orders lists (plate shortened).
- **Status**: collect = "the crane needs it now" (export the crane is waiting on), else "on top" / "under N boxes"; drop = the box's due-out label. The box number and "its truck is at TPn" are dropped (the row already says it).
- **Wait colour**: amber from 3 min, red from 10 min: INVENTED thresholds for emphasis only, not scored.
- **Why**: rows wrapped on a desktop and moved about; the player could not see at a glance which jobs feed a crane.

## 2026-12-29 · Orders lists: full plate, or the icon alone (owner)
- **What**: a vehicle badge in the orders lists shows the full plate (or "Tn (STSn)") when it fits on the row; if not, only its icon (never a word cut short). `fitBadges` measures after each panel redraw and on resize, and only toggles a class, so it never redraws text or clears a selection.

## 2026-12-29 · Faster merges: CI only where it matters (owner approved, tidy report M1-M3, M7)
- **What**: Soak runs only when the sim, its data, tests or test config change, and a newer push cancels the older soak. Checks skips docs-only pushes, cancels an older run on the same branch (not on main), and on main skips the work when the same commit already passed on its branch. Append-only logs merge with `union`. Merged fix branches are to be deleted (by the owner on GitHub: a cloud session's proxy refuses branch deletion).
- **Why**: a quick fix waited ~25 min, ~15 of it the same check three times; 16 soak jobs on every push (backlog edits included) queued the Checks run behind them; every merge-back stopped on a CHANGELOG/BACKLOG conflict; Pages builds a preview for every branch, so old fix branches slowed each deploy.
- **Safety**: main still only moves to a commit with a green Checks run; a `src/sim` change still needs a green Soak on its branch (the path filter matches it). Union merges can't lose lines.
- Report: `docs/reports/tidy-2026-12-29.md` (session branch).

## 2026-12-29 · Pages: no preview for merged branches (owner)
- **What**: `scripts/build-pages.sh` skips a branch whose tip is already in main's history. Replaces "delete merged fix branches" (a cloud session's proxy refuses branch deletion).
- **Why**: every branch was rebuilt (with `npm ci`) on each deploy; 13 merged fix branches slowed every Pages run and cluttered the preview list.

## 2026-12-29 · Faster checks: check:fast, split slow tests, smoke in the repo (owner approved, tidy report M4-M6)
- **check:fast** (`scripts/check-fast.mjs`): type-check, `vitest related` on the files changed since main, build. The full `npm run check` still gates main (CI Checks on the branch). A view change runs in ~30 s instead of ~5 min; a sim change still pulls in most tests.
- **Slow files split** so the 4 workers stay busy: `harness.test.ts` into three (sim, cranes, stints), `invariants.test.ts` into two (the long "real reasons to stand still" runs on their own), helpers in `tests/helpers/invariants.ts`. Same tests.
- **Smoke** (`npm run smoke`, `scripts/smoke/`): the ad-hoc scratch scripts become checks in the repo: every scenario loads and runs, yard rows, drag, call speed; desktop + phone; fails on any page error.

## 2026-12-29 · Docs tidy: archives for decisions, changelog, progress, backlog and built plans (owner: "start the docs tidy", tidy report group 3)
- **Why**: the files read every session (decisions 176 KB, CHANGELOG, progress, BACKLOG) had grown past what is worth loading each time, and the long shared files are where merges conflict. Nothing deleted; everything moved with git so history and blame survive.
- **What moved**: decisions up to 2026-12-23 to `docs/decisions/2026-12-10_to_23.md` (titles indexed at the top of `decisions.md`); CHANGELOG lines before 2026-12-24 to `docs/changelog-archive.md`; older "Done" lines to `docs/progress-archive.md`; the Closed list and 26 done or dropped rows from the open table to `docs/backlog-closed.md`; 12 built plans to `docs/plans/done/` (references updated, including code comments).
- **Not done**: moving the 7 MB of playtest screenshots. Inside the repo a move doesn't shrink the clone or speed anything up; removing them from history would need a force-push of main.
- **Alternatives**: deleting the old entries (loses history); one file per month for everything (more files to search, little gain at this size).

## 2026-12-29 · Code tidy: demos on main, splits for the files every change touches (owner: "demos on main unlinked", "Do group 4")
- **Demos on main, unlinked**: `demos/` and their tests are on main and built to `demos/<name>/`; the game links to none of them. **Why**: the session branch was main plus the demos, so every merge needed a hand-made file list and `-X ours`, and union merges brought archived CHANGELOG lines back. Now it merges like any branch. Their branch preview goes (Pages skips merged branches); the live URLs replace it.
- **sim.ts**: the command handlers (`applyCommand` and what it calls, `reject`, `incomingCommand`) move to `systems/commands.ts`, installed on Sim.prototype like the other systems; `MAINT_FAIL_ODDS` to `systems/constants.ts` (still exported from sim.ts). 1,345 → 1,076 lines. Same code; the determinism and soak tests confirm.
- **scenarios.ts**: types, sandboxes and lookup stay; the data moves to `scenarios/test-runs.ts` and `scenarios/acts.ts` (menu order kept).
- **main.ts**: the shared view state (`game`, `info`, UI selections, actions, renderer) to `state.ts` (assigned only through `setGame` / `setInfo`); drags to `drag.ts`; yard actions to `actions-yard.ts`; what-if replays to `whatif-view.ts`. 1,125 → ~890 lines. **Not moved yet**: the quay, call and manager actions, which share the call-timing state (`callRestore`, `seenCards`) with the frame loop; split them when next touched.
- **Other**: CSS rules no page uses removed; the bundle warning limit raised to 800 KB (the game needs its one chunk); `npm run smoke` checks the demo pages load.
- **Alternatives**: a full state-container rewrite of main.ts (bigger change, more risk, no gain in play); leaving the demos branch-only (keeps the manual merge step).

## 2026-12-29 · Dev menu: dev tools only (#68, owner)
- Removed what the top bar already has (pause, ×1–×16 speeds, Plain English) and the cash/reputation stubs (no economy yet; the `dev.grant` action goes too). Kept: saved states, send trucks, crane and supervisor controls, and a Debug group (step one tick, +1 min, autoplay, overlays, copy state). Step and +1 min stay: the top bar has no single-step, and their keys (. and ,) still work.

## 2026-12-29 · Renderer: PixiJS v8 and a style frame first (#6, owner: "Let's do 6")
- **PixiJS v8** (WebGL) for the world map, as docs/04 already names. Ground is built once (textures, roads, markings); boxes, ships, vehicles and cranes redraw each frame into Graphics; shadows are a blurred layer; light is a tint plus additive sprites. Labels sit above the tint.
- **Style frame first** (docs/07 §5): `demos/styleframe/` draws a real sim moment (sb-three at 02:45) with the new renderer (`src/view/pixi/world.ts`) and three lights; draft guide in `docs/plans/STYLE_GUIDE.md`. Nothing in the game changes until the owner approves the look; then the Canvas site plan is ported to it (the schematic view stays Canvas for now).
- **Why**: the look is agreed once, on one scene, before every view is redrawn to match. **Alternatives**: keep Canvas 2D and add detail (no GPU blur, glow or cheap per-frame redraw of hundreds of boxes); port first and style later (two rounds of redrawing).

## 2026-12-29 · Site plan ported to PixiJS as an art layer under the Canvas overlay (#6, owner: "start porting the game's map")
- The WebGL canvas sits under the existing map canvas. In the site plan, Pixi draws the art (ground, roads, landside buildings, stacks, ships, vehicles, reach stackers, cranes, shadows, light); the Canvas draws only what sits on top: labels, highlights, status rings, map signals, the HUD, dev overlays. Taps, drags and zoom stay on the Canvas, so input and actions are unchanged.
- **Why**: the art changes, the overlays (all the game's meaning: rings, badges, outlines, names) don't need to; porting them would be a large rewrite for no visible gain, and keeping them on the Canvas keeps them crisp and above the night tint.
- Pixi loads after the game starts (its own chunk); until then, without WebGL, or with `?gl=0`, the Canvas draws everything as before. The schematic view is still Canvas only.
- The light follows the game clock (day, dusk, night, dawn); most Acts are night shifts, so most play is under floodlights (owner: night is fine).
- **Alternatives**: port overlays to Pixi too (more work, text less crisp, no gain); replace the Canvas outright (no fallback on devices without WebGL).

## 2026-12-29 · Terminal bar: Vessel owns crane lost time, the yard gets its own figures (#104, owner: "Do 104")
- The Crane waits tile repeated the Vessel tile's "waiting N min". Now the Vessel tile keeps crane lost time (split by cause in its hover text), and the yard role's tile is **Yard service**: average minutes a vehicle waits at a TP per vehicle served, the crane minutes lost for a box still in the yard (the yard's share only), and vehicles at TPs now. Yard fill shows rehandles as a share of moves and reach stacker moves an hour instead of a raw count and % busy.
- **Why**: each tile answers one question (is the ship going well; is the yard serving its vehicles; is the yard healthy), and the yard player sees figures they control.
- **Alternatives**: keep Crane waits and drop the Vessel line (the quay player would lose it); a 30-minute window for the wait (needs a new sim sample; the stint average is view-only).

## 2026-12-30 · A buried load box costs a rehandle's time, not 100 m (#109, owner: "give this issue a backlog # and then fix")
- P3 scored each box on top of a load box as 100 m of carry. The owner's Act I·3b save showed a tractor at TP4 given a buried export M 6 m away (score 106) over a free one on top 106 m away (106): a tie, broken by container number. Now one box on top costs `REHANDLE_M`, derived from equipment.json (two manoeuvres, lock, unlock, two tiers of hoist each way, at laden speed): about 370 m.
- **Why**: a rehandle takes the machine about 2.5 min; carrying a box 100 m takes about 40 s. The weight now follows the machine's own timings, so it moves if they are retuned.
- **Alternatives**: a bigger round number (300 or 500; arbitrary); never pick a buried box while any fits on top (ignores a far-off box in a big yard).

## 2026-12-30 · The public road in runs along the fence from the west (#110, owner: "Fix 110")
- The road in was 52 m straight up from the south, so a queue of 29 trucks showed as 2 on the map and the rest were off it. It now enters from the west outside the fence (about 480 m) and turns north into the in-gate, on the site plan and the schematic. "On the public road" counts trucks queuing on that road as well as those still to arrive.
- **Why**: the gate queue is a key pressure in the yard and gate Acts; the player should see it grow.
- **Alternatives**: a counter only (no picture of the queue); a bent road inside the map's south margin (shorter, fewer trucks shown). Trucks reach the gate about a minute later from arrival; booking times are unaffected.

## 2026-12-30 · The public-road count is trucks waiting, at a fixed spot (#111, owner playtest)
- A truck on the road in counts once it first stops in the gate queue (and stays counted until it reaches the gate line); trucks not yet able to get onto the road count too. A truck still driving in does not. The marker sits 90 m short of the gate on the road, not on a truck.
- **Why**: the owner saw the count include trucks driving in, and the label jump from truck to truck; a count is not one vehicle's.
- **Alternative**: a speed threshold each tick (flickers in stop-and-go queues), so membership is sticky once stopped.

## 2026-12-30 · Housekeeping goes nearest truck first (#112, owner playtest)
- Among boxes whose truck is already here, the list orders by how soon the truck reaches its box: at a TP, holding (or driving to it), trouble window, queuing at the gate; then by arrival. Booking slot and boxes on top only break ties after that.
- **Why**: the truck at a TP is the next one the machine will serve; digging out a box for a truck still outside first wastes the wait of the one at the TP.

## 2026-12-30 · The M7 stations view is an optional view in the yard Acts, built from the yard console's own parts
- **Decision**: a "Stations view" toggle (top bar, key S, remembered) in yard Acts with trucks. When on, it takes the place of the map and the console. `yardConsoleHtml` hands its parts (TP job rows, block plan, orders, dig-out list, traces) to `src/view/stations.ts`, which places each at its station; every tap is the same named action as in the console, so nothing about giving orders changes. The holding area's rule (#107) and Call forward live on the Holding card (actions `hold.rule`, `hold.call` → `TRUCK_RULE`, `TRUCK_CALL`).
- **Why**: the owner asked for M7 v2 "as an optional view" on the holding-area branch. Reusing the console's HTML keeps one source for job tags, slot hints and queue editing.
- **Alternatives**: a fourth map mode drawn on the canvas (loses selectable text and the console's controls); a separate page (no shared state).
- **Layout**: one CSS grid, every card a direct child (so a redraw replaces only the cards that changed); the two lines are SVG rounded rectangles behind the cards, so they follow the layout on any screen. On a phone the same grid stacks to two columns.

## 2026-12-31 · Rule (owner): the TP markers on the lines sit over the bay each TP stands by
- **Decision**: in the stations view, each TP marker on the crane-feed and truck lines is drawn over the block plan's column for the bay its TP stands beside (the nearest bay to the stand's x), so the markers read as positions along the block. TP cards above follow the same left-to-right order. The block plan and the markers share one width (no side column beside the plan), and the smoke check `stations` fails if a marker is more than 3 px off its bay column, on desktop or phone.
- **Why**: travel distance informs the player's choices (owner); an evenly spaced row of markers hid it. The smaller TP chips in the plan's aisle row were dropped once the markers lined up (owner).
- **Alternatives**: evenly spaced markers (simpler, but wrong about distance); TP chips in the plan only (the lines lose the link to the yard).

## 2027-01-01 · Truck forecast strip on the In-gate card (mockup M10)
- **Decision**: the stations view's In-gate card opens with the next 3 h of trucks in half-hour slots on the clock: solid bars for booked drop-offs (amber) and pick-ups (blue), hatched for the expected visits not booked yet, a dashed line where bookings end, an amber line for the next ship's arrival, the busiest slot ringed with one hint line naming buried booked pick-ups. Hovering a slot lists its bookings. View code only (`src/view/truckcast.ts`); no sim change.
- **Why**: owner asked how to show the expected truck traffic for the next few hours; the yard operator can dig out buried pick-ups and make room for export drop-offs before a rush.
- **Alternatives**: booked trucks only (honest but blank past ~1.5 h); a line chart (harder to read per slot); lengthening the booking lead in the sim (more firm data, but a sim change; left for later).

## 2027-01-01 · The ship at the berth, live, in the stations view's top row (mockup M11)
- **Decision**: the top row becomes one strip: This ship · At the berth · the crane card · Next ship. The berth card draws the ship side on from the sim every animation frame (`src/view/berth.ts`), cranes interpolated between ticks as on the map; the rest of the view still redraws 4× a second. The picture is absolutely placed, so it takes the height the other cards give the row and never more (smoke-checked). Phone: the crane card, then the berth view full width (118 px), then the two ship cards.
- **Why**: owner asked for the vessel in berth, animated live, between the ship and STS cards, no taller than the row.
- **Alternatives**: redraw with the panel (4 Hz: the crane would jump); a canvas (no benefit at this size; SVG scales crisply).

## 2027-01-01: This ship card merged with the berth view
Owner: too much empty space either side of the ship, and fold "This ship" into the picture's card. The figures sit on the left of one card, the picture on the right at a fixed height with its width from the ship's own aspect ratio (CSS `aspect-ratio` from the viewBox), so the card is only as wide as the ship. The berth window margin went from 14 m to 5 m each side. The crane card takes the rest of the row. Phone: the figures above the picture, full width.

## 2027-01-02: Drop-off exports capped at the next ship's load
The Next ship card showed 15 / 12: drop-off trucks booked every export on the next ship, with no cap. Now a drop-off goes to the first ship whose load (her size in a yard series) isn't yet in the yard, so later ships get early deliveries (owner: "cap drop-offs at her load but allow deliveries for later scheduled ships"). The yard labels say "export, later ship". The crane's working-bay outline now holds between moves (it used the crane's current job only, which is empty between moves, so it flickered). M12 mocks up ship targets (#116) before any build.

## 2027-01-02: Ship targets (#116, M12) built; the sail is scored
Owner: "build the ship targets as mocked up, sailing count should contribute towards the score. the this ship card needs to remain fixed height." Each yard-series ship gets a berth window (A-078). The This ship card shows sail forecast against target, crane rate against 22/h, minutes the crane waited for the yard and progress against plan while she works; a phase line with a countdown, a hint and Skip (×30 to her next stage) while she comes in or leaves. The card is one fixed height in every stage (desktop; on a phone its figures block is). Next ship: her first move, "ready by her first move", and chips for the ships that sailed. Moments: a sail-away banner with ✓/✗ per target and a first-move check, shown ~7 s (at most 15 game minutes), never blocking. The debrief has one ✓/✗ line per ship and a new "Ships on time" dimension (20). The berth picture gains mooring lines, a gangway and tugs. Crane waits for the yard are now kept per ship (`waitYard`). Restows on the card count restows only (they used to include hatch covers).

## 2027-01-02: Realistic loads in the yard series: Feeder 300, fuller bays
Owner: "wouldnt expect to have just one box above and below deck in each bay. combination of smaller ship and larger loads. scenarios with 4 RSes can easily manage larger loads." The yard series Acts now use a smaller ship (Feeder 300, A-079) with her work concentrated in three middle bays, 3-4 tiers deep, and a later port's boxes under hers and in her end bays (the crane's work sequence leaves them on board). 3b's loads went up from 16/24 to 20/30 a ship and 3c's to 24/40. Windows: 3b at 19 moves/h (two machines, the good bot made 18-22), 3c at 25 (four machines made 24-28; at 22 every ship was 30-60 min early). The stints run 7 h so the second ship sails in the shift. Found on the way: the job tag picked whichever machine was selected when two machines held orders for one job (now: the one at work on it, then the machine order); two tests had stale set-ups. Open for the owner: #117 (discharge yard waits, frozen rule Y4.3) and #118 (3c productivity target).

## 2027-01-02: New quay Acts with ships overlapping in time (I · 9, I · 10)
Owner chose (b) "overlapping in time" over ships placed by the metre. Built from what the sim already has (schedule, anchorage, ETA noise, crane calls, gang pool), no new systems: I · 9 "a busy neighbour" (quay seat: borrow STS3 from a berth turning ships round; now slows her ship, later is late for yours) and I · 10 "back to back" (manager seat: five ships, four gangs, queues at anchor). Tried and dropped: three cranes a berth on I · 9 (the joining fourth crane took the short crane's bays and finished her later), and the Feeder 700 on the two-berth quay with three cranes a berth (crashes; not a supported set-up). A-080.

## 2027-01-02: Act I · 3d, a yard fed from two berths
Owner wanted yard Acts with more ships and cranes (the quay Acts I · 9/I · 10 stay). Built on the two-berth layout (coldharbour-2b) with its two blocks: one crane per berth, four reach stackers, ships overlapping in time. The stations view shows one ship card per berth (each drawn with the sim's berth context set to it), a Next ships card with a section per berth, both cranes on the crane card, a second row of TP cards for the eight TPs, and no Skip while the other berth works. Yard penalties are divided by the number of cranes (one-crane Acts unchanged). A-081.
