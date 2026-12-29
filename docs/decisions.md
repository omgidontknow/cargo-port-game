# Decisions

Append-only. Newest at the bottom. Format: date · decision · why · alternatives considered.

## 2026-12-10 · Traffic by block-signalling space reservation
- **Why**: no overlaps or gridlock by construction (docs/07 §1). Junction boxes are reserved through, with FIFO queues.
- **Alternatives**: steering / collision avoidance (can ghost or jam); a central scheduler (complex, brittle).

## 2026-12-10 · Holding area (pool) releases tractors strictly in crane order
- **Why**: the crane needs boxes in sequence. The decision is made at the pool's first diverge and the release at its last merge, so there are no queue jumps.
- **Alternatives**: flexible sequencing within a category (backlog #2, later).

## 2026-12-10 · Canvas 2D debug view before PixiJS
- **Why**: Phase 0 is about sim correctness. A style frame and PixiJS come before Phase 3 (backlog #6).
- **Alternatives**: start in PixiJS now (slower to iterate on).

## 2026-12-10 · Default scenario: two reach stackers, plus a one-machine starvation scenario
- **Why**: one machine starves the crane (~18 GCR); two gives a realistic ~25 GCR. Source in A-001.

## 2026-12-12 · Saves are replay-based (scenario + seed + command log + tick), schema-versioned
- **Why**: tiny, exact, deterministic, and doubles as a bug repro.
- **Caveat**: replay depends on sim code, so old saves diverge after sim changes. Load time grows with the tick count (fine for stints of hours).
- **Alternatives**: full state snapshots (large; every sim class needs serialisation). Revisit when long careers exist; add snapshot plus replay-tail saves then.

## 2026-12-12 · Input → action → command layering
- **Why**: mouse, keyboard and touch trigger the same named actions. Actions are logged and testable without a DOM.
- **Alternatives**: per-widget handlers (duplicated logic, phone drift).

## 2026-12-12 · Two test tiers: `check` (8 h × 3 seeds × 3 scenarios) before every merge; `soak` (20 seeds × 7 days) for sim changes
- **Why**: the soak takes ~8 min, too slow for every commit. The harness catches most regressions in ~20 s.
- **Alternatives**: the full soak on every merge (slow), or CI-only soak (results arrive after the merge).

## 2026-12-12 · Branch previews on GitHub Pages under `/preview/<slug>/`
- **Why**: playtest a branch on the phone before it reaches `main`. One Pages site holds main plus all branch builds. The deploy runs via `workflow_run`, so it runs in main's context, which the github-pages environment allows.
- **Alternatives**: separate repos or gh-pages branch folders; Netlify/Vercel previews (extra service).

## 2026-12-12 · Phone is a supported platform
- **Why**: the owner playtests on a phone. Hands-on rungs get full phone support; management layers get a check-in mode (see platforms.md).
- **Supersedes**: brief §10 "phone-friendly is a bonus".

## 2026-12-12 · Dev time controls 1/4/16× alongside the game's ×1/×5/×30/×300
- **Why**: the owner asked for 1/4/16× in the dev menu. The brief's speeds stay in the game bar.

## 2026-12-12 · Phase 1 keeps the Canvas debug look
- **Why**: owner's choice. The art pass (PixiJS + style frame, backlog #6) stays before Phase 3, as in the build plan.
- **Alternatives**: style frame before Phase 1 (delays the first stints).

## 2026-12-12 · Playtest tags point at `main` as playtested
- **Why**: `v0.1-playtest` = Phase 0 + testing foundations, the build the owner actually plays. Tags are created by the owner in GitHub Releases (the session proxy blocks tag pushes).

## 2026-12-12 · One reach stacker order vocabulary for player and automation
- **What**: RS work is `take` (truck/tractor → stack), `give` (stack → truck/tractor), `shift` (stack → stack). The automatic driver produces the same orders the player queues; both pass `validateRsOrder` when queued and again when executed.
- **Why**: one code path to test; the bot and the player cannot do anything the other can't; automation stays overridable.

## 2026-12-12 · Trucks and tractors share yard transfer points
- **Why**: real reach-stacker blocks serve both sides from the same aisle. A client abstraction (tractor or truck at a stand) keeps RS code unchanged.
- **Alternatives**: separate landside TPs (simpler, less realistic, no conflict to manage).

## 2026-12-12 · Landside layout bolts onto the Phase 0 map
- **What**: gate east of the block, trouble window between gate and yard, out-gate to the west. Phase 0 geometry is unchanged when the scenario has no landside.
- **Why**: Phase 0 saves, fixtures and soak tests stay valid.

## 2026-12-12 · Buttons fire on pointer down/up, not `click`
- **Why**: the panel re-renders several times a second; a `click` whose target was replaced in between is lost, which made taps feel dead on phones. Keyboard activation (`click` with `detail === 0`) still works.

## 2026-12-12 · Deadlock invariant uses wait-for chains
- **What**: each blocked vehicle points at the vehicle holding the cell it needs. Cycle > 2 min = deadlock. A chain ending at a vehicle at its stop (clerk, crane, reach stacker) or moving is a real queue. Anything else blocked > 10 min = stuck. Anything blocked > 3 h = error.
- **Why**: trucks legitimately queue for long times at the gate and trouble window; a flat timeout gave false alarms and could hide real gridlock.

## 2026-12-12 · Stints prewarm, then hand over
- **What**: a stint scenario runs everything automatically until `stint.start`, then the player's seat goes manual. Saves replay from the same prewarm, so they stay deterministic.
- **Why**: the player starts in a working terminal, not an empty one.

## 2026-12-12 · Gate decisions keep a snapshot of the clerk's card
- **What**: each `GateDecision` stores `shown` (docs, OCR read, holds, location as displayed). The live card and the review pop-up render from the same snapshot type, so the review shows exactly what the player saw.
- **Why**: the owner could not tell whether the game or they were wrong. Containers move and holds change after the decision, so re-deriving the card later would lie.

## 2026-12-12 · Gate console flags exceptions; offers only reasons that fit
- **What**: summary line, ✓/✗ on every check (seal compared for you), "can't check yet" when a misread blocks a lookup, reasons filtered by visit type.
- **Why**: owner goal: an industry insider should wish real systems were this good. Real OCR gate systems already flag exceptions; the player's skill is the judgement (admit / ticket / refuse), not comparing 10-character codes by eye.
- **Alternatives**: raw data to compare (more "realistic" friction, but it tested eyesight, not the job).

## 2026-12-12 · Light teaching layer now; full onboarding stays Phase 9
- **Doc conflict flagged**: brief §8 makes the teaching layer (codex, debrief, "Ask the old hand") core to Act I; build plan puts onboarding in Phase 9.
- **Decision**: a plain-English helper (dev switch, `?plain=1`) and "What should I do?" ship now so non-experts can playtest; its text becomes the old-hand mentor later. Guided onboarding flow stays in Phase 9.

## 2026-12-12 · Camera stills and card screenshots are view-only images
- **What**: the door camera is a canvas-drawn PNG per truck; the clerk card is captured (DOM clone with inlined styles → SVG image) when shown and when decided. Kept in memory for the session, not in saves.
- **Why**: owner wants proof of what was on screen, and a camera that is a picture rather than text. The sim snapshot (`GateDecision.shown`) stays the record of data; the screenshots are the record of pixels.
- **Alternatives**: html2canvas-style library (extra dependency); storing images in saves (large).

## 2026-12-12 · Card-switch guard at the gate
- **What**: gate decisions are ignored for 1 s (0.3 s after the player picks a lane) after the card changes truck.
- **Why**: a double tap decided a second, unseen truck. Likely cause of the owner's "the fields differed" report.

## 2026-12-13 · Keep the diagram view alongside the future illustrated view
- **What**: when the illustrated renderer arrives (backlog #6), the current diagram-style "systems" view stays as a switchable view. Both draw the same sim geometry.
- **Why**: owner likes the diagram view for watching the whole system flow; the illustrated view adds appeal.

## 2026-12-13 · Landside south of the yard, with a holding area
- **What**: the gate, trouble window (6 bays) and a 4-bay holding area sit in a column south of the yard; the out road runs west. A truck keeps its lane or bay until it can move on; the trouble clock starts at the bay.
- **Why**: the whole terminal now fits the screen (owner: keep distances realistic, not the geography); playtest showed lanes reading "empty" while a decided truck still blocked them, and trucks with nowhere to wait.
- **Result**: 8 h bot runs: no stuck vehicles; gate stint 252 trucks (was 225), turn time 12–18 min average.

## 2026-12-13 · Map: whole terminal by default, "My area" button
- **What**: the map opens on the whole terminal; +/−, Whole map and My area buttons; zoom and pan limited to the terminal; labels never smaller than 10 screen px; amber/red rings on vehicles held up over 30 s / 2 min; tap anything for a plain-words info pop-up.
- **Why**: playtest items A1–A5.

## 2026-12-13 · Shift screen: console first
- **What**: in a stint the console takes ~56% of a desktop screen with larger text; rarely used controls move behind Menu; on phones the map can be switched off. Only changed parts of the console redraw.
- **Why**: B1–B3. Full redraws several times a second made card text impossible to select and the card hard to read.

## 2026-12-13 · Dev trucks are sim commands
- **What**: "Send trucks" in the dev menu issues `DEV_TRUCKS` commands (n, optional problem). They go in the command log like player input.
- **Why**: saves are replays; anything that changes the sim must be a logged command or replays diverge.

## 2026-12-13 · Guided first shift as its own scenario
- **What**: `gate-first` (rung "Gate clerk: first shift (guided)") with a scripted problem order and the helper on; the night shift stays as the harder stint.
- **Why**: D6. Lighter than the Phase 9 onboarding flow; the script and explanations can feed it later.

## 2026-12-13 · The clerk types the box-number correction (C3)
- **What**: `GATE FIX` takes an optional `value`: the number the player typed. It replaces the read even if wrong (`typed`), and the card looks everything up by the number shown. Without `value` (bots, old saves) the read is corrected automatically.
- **Why**: owner noticed fixing was one tap; real remote clerks key the correction from the image. The skill is reading the image carefully; the check digit helps, as in real systems.

## 2026-12-13 · Dev menu on by default until v1.0
- **What**: the Dev button shows unless `?dev=0`. Per-tick invariant checks are separate (`?dev=1` or the dev server) so normal play is not slowed.
- **Why**: owner tests with it all the time. Hide or remove before v1.0 (BACKLOG).

## 2026-12-13 · Tap outside closes, except intro screens and required choices
- **What**: dev menu, map info, Menu dropdown, codex, decision review and the mid-shift debrief close on an outside tap. The shift brief and the end-of-shift report do not (Escape still works).

## 2026-12-13 · Seal checked by eye
- **What**: the card shows the booking's seal number only; the player compares it with the tag in the door image. No ✓/✗ on that line; the summary reminds the player to check it. The review shows both numbers.
- **Why**: owner's choice (option b). The card used to show the door seal as if a machine had read it, which contradicted "from the image". Real practice: seals are often checked by the clerk from the image (unverified detail, A-026).

## 2026-12-13 · Title bar split over the two columns
- **What**: the bar's right half sits exactly over the console and starts with the role box (left-aligned, the panel's heading), then the scenario picker, then Codex / Plain English / Menu / Dev at the far right.
- **Why**: owner asked for role/time above the role panel; left-aligned reads as the primary focus of that column.

## 2026-12-13 · Whole map limited by width; Big map mode
- **What**: whole-map framing trimmed; a Big map toggle hides the console so the map gets the full screen.
- **Why**: the map spans ~480 m east-west, so in a ~700 px column the whole map cannot be much larger.
- **Correction (owner, 2026-12-13)**: the quay is not what sets that width; the quay apron is just land drawn under everything. The width comes from the tractor loop (west connector x=0 to east connector x=440): yard block 200 m, the tractor holding area west of it (~150 m), and the connectors and truck road. Compacting those is the lever (open, with the yard work).

## 2026-12-13 · Decision buttons hidden while correcting the box number
- **Why**: Admit sat right under "Use this number"; a misclick could admit a box with a wrong number.

## 2026-12-13 · Camera conditions live in the sim; the photo follows them
- **What**: `src/sim/gatecam.ts` picks each truck's camera conditions from a forked RNG (`gatecam`) and derives the misread from them; the view draws the photo from the same conditions (lock bars drawn over the paint so they hide characters). The review names the cause.
- **Why**: owner asked for misreads tied to what the image shows (lock bars, glare, dirt) and for more varied photos. Putting the conditions in the sim keeps it deterministic and lets tests prove the misread character is the least legible one. A real OCR engine on the rendered image was rejected: heavy, not deterministic across browsers, and the sim must stay headless.
- **Fixtures**: `gate-mid.json` regenerated (truck RNG use changed).

## 2026-12-13 · Site plan and schematic are two separate views
- **What**: the map the sim runs on is the *site plan* (to scale) and is now drawn in an aerial style with a scale bar and north arrow, so nobody mistakes it for a diagram. A new *schematic* draws the same road network through a monotone per-axis squeeze (empty land shrinks; quay, yard and gate keep their room) in the original map's flat style (a mimic-panel style was tried first; the owner preferred the original look). The title chip names the view and switches it.
- **Why**: owner read the old flat-coloured map as a schematic, while the code treated it as a scaled plan; the quay-length discussion showed the confusion. The schematic gives the compact, readable view the owner wanted without changing the terminal or any distance.
- **How**: the squeeze is view-only (`src/view/schematic.ts`); vehicles move along the squeezed roads by the same fraction of each road, so their on-screen speed varies (normal for a schematic). A monotone map keeps road order, so nothing crosses or overlaps that does not on the plan; tests check this and the round trip. Tap-for-info undoes the squeeze. Default view: schematic (more compact for play); the choice is stored.
- **Later**: a hand-drawn schematic layout (Tube-map angles) can replace the squeeze without touching the sim.


## 2026-12-14 · Schematic keeps true road lengths (L-shaped diagram)
- **What**: the schematic is no longer a squeeze. `src/view/diagram.ts` gives every sim road its own diagram polyline of the same length: most areas are moved as rigid pieces (block and yard road turned a quarter, pool moved up, gate/trouble/holding column turned to run east), and the bends are hand-placed. Vehicles are placed by route distance along the diagram roads. A test checks every length (tolerance 2%, plus a short documented list of junction connectors where the L bends: YX.0/road190 +11 m, through lane −6 m, QE.1 −4 m, YX.1 +2.4 m, YE.0 +1.5 m, quay-only east connector +3 m), that roads stay joined, that nothing touches that does not touch on the site plan, that taps map back to the same road, and the compactness.
- **Why**: owner wants the ATC-style schematic: flexible positions and directions, distances kept. An earlier sketch used "≈" break marks; owner rejected them (not agreed; distances must hold).
- **Shape**: the loop is a hairpin (quay lanes out, yard road back), so it can only be bent, not shortened. Bent into an L it is about 270 × 416 m with the landside in the corner (site plan 482 × 380). Wide map areas (phone) draw it turned a quarter (water on the left) with upright text.
- **Berth**: moved from x=150 to x=100 (sim change) so the crane's bays (berth +22 to +104 m) lie on the straight quay of the L. The loop is the same for every tractor, so cycle distance is unchanged; queue room in front of the crane is still over 100 m. Soak and check pass.
- **Rejected**: folding the west end (pool) down instead: the quay lanes and the pool road are the two sides of the hairpin, so any fold needs one side longer than the other; the L is the fold that balances (checked with a sketch).

## 2026-12-14 · Agency & fun pillars are the top design source
- **What**: owner's `docs/00_AGENCY_AND_FUN.md` added and put first in CLAUDE.md's design-source order. Every plan answers its §7 checklist. Claude's review suggestions are in it as marked "Proposed addition" blocks (P10 real knowledge pays, P11 rhythm and flow, P12 stakes beyond the shift, per-dimension grades, phone tap-then-tap, attention as the scarce resource, learnable people, rules as a toy, missing decisions, time compression as a realism flag, seeded challenges), pending the owner's accept/cut.
- **Conflicts flagged** (§9 of the doc): Phase 1 gate card is a form with right-answer checks; Phase 2 STS driver stint risks the machine-handling anti-pattern; the impact proposal needs revising (yard first; radio, map signals and causal traces instead of a text feed).

## 2026-12-14 · Debrief scoring, shift length, yard hints (owner)
- **Score**: overall total kept, shown with a grade per dimension (e.g. moves/h, rehandles, truck turn time); personal best for each. Resolves pillars P7 vs §3.4 in favour of a total, with the breakdown so trade-offs stay visible.
- **No early end**: mistakes never end a shift; always recoverable (brief §9).
- **Yard slot hints**: on by default in the first yard shift, off after (switchable).

## 2026-12-14 · Impact proposal part 1 (yard) as built
- **Causal traces** are recorded in the sim (`Sim.traces`) at the moment a dug-out box reaches its vehicle: each box lifted off a box that a vehicle or the ship is waiting for (`boundWi`/`truckRef`) is remembered with who last put it down (`Container.yIn`). Deterministic, no RNG; replays rebuild them. Wait = whole time the vehicle stood at the TP (honest and simple; it includes time the machine spent elsewhere).
- **Same-shift payoff** needed no scenario change: the yard stint's ship already loads exports from the yard during the shift, so burying them bites within the hour. The proposal's "dwell fade" cue was swapped for a "you put it there" marker, which serves the trace better in a one-hour shift.
- **Slot hints** reuse the blocked-box rule (A-023), now ordering exports by ship then weight. First-shift default via a browser counter of finished yard shifts.
- **Per-area grades** come from the existing penalties grouped by area, each graded against its own cap, so the overall total is unchanged.

## 2026-12-14 · Schematic vehicles stay drawn along the road (owner)
- Tried a rigid cab + trailer (first pinned to the road, then towed with off-tracking); owner preferred the original drawing: the body laid along the road centreline, as the map has done since Phase 0. Reverted.

## 2026-12-14 · Fun demos as throwaway pages (owner asked for mini demos; picked "Feed the crane")
- **Why**: the owner isn't convinced the game is fun yet. Small single-mechanic demos test the fun cheaply before building it into the game.
- **How**: each demo is its own page under `demos/<name>/` with its own tiny sim, built as an extra Vite page. It doesn't touch `src/`. It stays on its branch (preview link) until the owner says "merge it" or "bin it".
- **Feed the crane** tests whether tractor dispatching (who goes where, and who goes next) is a fun decision. INVENTED numbers (cycle times, loop size, 16 moves in 3.5 min) are tuned for feel, not realism. Cranes admit tractors by move kind (discharge/load), not by a strict tractor sequence: a SIMPLIFIED take on real job lists, where the crane works its own sequence and any empty tractor can take the next discharge.

## 2026-12-14 · Feed the crane v2: scarcity and dual cycling (owner: "no meaningful choices"; "too much to do, too little time and/or meaningful choices")
- v1 had none: on a one-way loop every move costs exactly one lap, so who goes where barely mattered and a simple reactive rule played as well as a person.
- v2 creates choices from real practice. **Dual cycling** (REAL: quay cranes alternating discharge and load, tractors carrying a box both ways) makes chaining worth up to 2 moves per lap. **Long crane** (REAL term: the crane with the most work left sets the ship's finish) makes starving one crane a deliberate trade. **Scarcity** (4 tractors) means you can't feed both.
- SIMPLIFIED: a crane takes its next two moves in either order, and boxes of one kind in any order. A crane starved for 12 s takes whatever comes (planner re-sequences) so the player can't deadlock it.
- INVENTED: all times, the 4:00 window, and the pace-based finish estimate. Tuned so a planning bot makes the deadline on every test seed and the reactive auto dispatcher never does.

## 2026-12-14 · Feed the crane v3: attention is the bottleneck (owner: "many actions for the player to complete simultaneously")
- v2's shortage of tractors made the player wait for things to finish. v3 gives plenty of tractors (8), and every one stops and waits for orders after each leg, blocking its lane. The player's speed and choices are what limit the ship.
- Each import needs a block choice while it blocks the crane. That's the action that's both frequent and meaningful (dual cycling, queues, the broken machine).
- One-tap flow: after an order, the longest-waiting tractor is auto-selected; the player still picks every destination.
- INVENTED: the medal times (from bots with 1.5 s and 2.5 s reactions) and all timings. Tractors waiting for orders with no automatic fallback is INVENTED for the demo; real terminals' systems assign jobs automatically.

## 2026-12-14 · Feed the crane shelved (owner)
- Owner verdict on v3: not fun as it is, but worth more experiments later. Removed from the branch so it can merge; the code is in git history at ff2633f. BACKLOG #19.
- Lessons: free resources gave no choices (v1); scarcity made the player wait (v2); a stream of orders kept the player busy but wasn't enough on its own (v3). Being busy isn't fun by itself: the next experiment needs decisions whose consequences you can see and that you care about.

## 2026-12-14 · Pillars doc review (owner)
- Accepted into `docs/00_AGENCY_AND_FUN.md`: pillars P10 Real knowledge pays, P11 Rhythm and flow, P12 Stakes beyond the shift; phone tap-then-tap (§3.1); attention is the scarce resource (as written, §3.2); learnable people (§3.3); rules as a toy (§3.6); restows, load-order edits, empties, rail added to the decision inventory (§4); time compression as a realism flag; seeded challenges and replays (§6).
- Cut: the two extra checklist questions (phone, attention).
- **Names: owner chose real firms' names where possible**, including for hauliers with habits. Claude flagged a defamation/trademark risk; every real name gets reviewed before any public release, and persons stay invented.
- C2 (more kinds of misread) parked as BACKLOG #20: close to "not fun".


## 2026-12-14 · Impact part 2: radio, signals, health, waves
- The radio is a read-only observer inside `src/sim` (`radio.ts`): deterministic from the sim state, it never touches the RNG, the event log or `eventsHash`, so replays and existing tests are unchanged.
- Calls must be true and point at a decision: a tractor only says "crane's waiting on me" when the crane is waiting; in the yard stint only the player's zone talks; each vehicle escalates at most twice. Early probes without these rules gave ~60 calls an hour, mostly noise.
- Signals are drawn in screen space after the world in both views, so they stay readable at any zoom and never move or hide vehicles.
- Wave size 3× for 15 min (2.2× barely changed anything). The good bot still scores 87–100 across seeds 1–4, so it stays fair; the pressure is on human attention, which bots don't model.
- Saves need nothing new: loading replays the run, which rebuilds the radio and health history exactly.
- Real names (pillars review) not applied yet to hauliers in calls; that needs the per-name review first.

## 2026-12-14 · Yard: due-out cues and housekeeping (owner request)
- Owner: the yard role would be more interesting if you could see which boxes leave soon, and could tidy proactively. Moving a top box anywhere already worked (tap a stack, tap a stack); it wasn't discoverable or motivated.
- Imports had no knowable departure time (trucks picked a box on arrival). Made realistic: VBS bookings 20–90 min ahead reserve the box (yard stint only, so gate stints and their tests are unchanged).
- Exports: any box of the right weight class can fill a load slot, so marking every this-ship export "soon" was noise (first screenshot). Only exports that are needed soon *and* uncovered (no free box of that class on top anywhere) get marked; the "next loads" strip shows the sequence.
- The housekeeping list is information, not automation: one tap selects the stack to dig; the player still chooses where every box goes (pillars: automation is earned).

## 2026-12-14 · Bug report "RS1 appears stuck" (seed 2, yard-stint, tick 7708)
- Replayed on its build (1084165): the sim never stalled; RS1 finished every order and then waited for orders, as a manual machine should. The last two orders came one tick apart with the save one tick later: the game was paused (when paused, each order steps one tick).
- One way to stay paused without meaning to: Debrief (pauses) → Codex → close. Fixed. Added a paused pill so the state can't be missed on a phone.

## 2026-12-14 · Bug report "RS1 stuck again" (seed 2, yard-stint, tick 9184, build f9e9428)
- Replayed on its build: no stall in the sim. The autosave's first orders came from the 1084165 session; resumed on f9e9428 (new truck bookings, different yard), they were rejected, leaving RS1 idle with vehicles waiting. The last two orders were again one tick apart (paused).
- Decision: saves carry `sim`, a hash of `src/sim` + `src/data` baked in at build time. An autosave with a different (or no) hash starts the same scenario and seed fresh, with a toast. Imported files and fixtures still load as before. This replaces the known issue "replay saves diverge after sim code changes" for autosaves.

## 2026-12-14 · Cancel any queued reach stacker order
- Owner asked for a ✕ on each queued order instead of "Undo last". `RS_CANCEL` takes an optional `index` into the queue; without it, it still drops the last order (older saves replay unchanged). An out-of-range index does nothing. The order in progress stays uncancellable, since the machine may be holding a box.
- Same day: `RS_MOVE {rs, index, by}` swaps a queued order with its neighbour. Not validated at reorder time: the existing check at execution cancels an order that no longer fits, with a message (the player's call, visible).

## 2026-12-14 · Block plan shows the queue; job rows selectable
- The view projects RS's current + queued orders onto the block (`projectQueue` in consoles.ts) and draws arrivals as "planned" boxes and departures as "leaving". If arrivals would overflow the drawn tiers, it draws the stack as it will be. The term "planned" is a generic TOS word, not a specific product's.
- Job rows are `div role="button"` (text in a `<button>` can't be drag-selected in Chromium; tested). Enter/Space activate them. A tap that ends with text selected in the row doesn't trigger it, and `patchChildren` leaves a part alone while a selection sits in it.
- Full-stack dimming dropped: it read as a box property, and a full stack is plain to see (owner). No replacement marker.
- STS–yard tractor queue: proposed in `docs/plans/YARD_QUEUE.md`, waiting for the owner.
- Owner: removed the yard instruction box. The picked job (highlighted row) and picked stack (yellow) already show the step; Cancel/Tip moved into the Now card (stable height). Step-by-step instructions are gone; the Plain English lines stay.

## 2026-12-14 · Yard queue on the crane lane (A-033)
- **What**: laden tractors leave the crane without a TP and queue (up to 4) at the east end of the crane lane; the head takes the next free TP; the crane waits only when the queue is full. Code: `dropSlot`, `serveYardQueue`, legs `toQueue`/`inQueue`, `YARD_QUEUE_CAP`.
- **Why there**: the yard road has 17 m before TP1, too short for queue stands, and new stands would mean reworking the schematic's hand-placed bends. The crane lane carries only crane-bound tractors (others use the through lane), so a queue there blocks no other flow; tractors queued east of the crane don't stand in the way of the next one coming to the crane from the west.
- **Deadlock guard**: once someone is queued, a new tractor at the crane queues too (no overtaking for a free TP), and export pickups never give a TP to a tractor stuck on the crane lane behind the queue. Test: 8 tractors with both reach stackers stopped fills the queue to 4 with geometry checks clean.
- **Signals**: map badge on the queue head, dashed places and a "Yard queue n/4" label in both views, radio call from the head once 2 are queued, a one-line "Yard queue" row under the TP jobs, codex term.

## 2026-12-15 · Terminal bar over the map (BACKLOG #23)
- **What**: health strip, KPIs and Vessel merged into one bar (`src/view/pulse.ts`) in its own row above the map (`#pulse`, then `#mapArea` holding the canvas and overlays), so it never covers the map and the map's own overlays keep their places.
- **De-duplication**: crane waiting appeared as a KPI (total min) and a gauge (% last minute): one tile line shows both. "Crane moves" duplicated the Vessel line: now "moves/plan" with a progress bar. BMPH equals roughly GCR with one crane: dropped until Phase 2. GCR shown as a rolling 15-minute rate (needs `moves` in the health sample, an observer-only field) instead of the shift average, so it moves with what the player does now; the shift average stays in the debrief.
- **Phone**: folded to chips by default (5 chips, one row, scrolls sideways if needed); tap opens the tiles. Fold state is per session (`ui.pulse` action), not saved.
- **Crane status and Hold**: to the crane's tap-for-info card; the radio already calls out crane waits.

## 2026-12-15 · Phase 2 demo: crane and tractors (owner: "spin up a demo … to answer the questions")
- **What**: `demos/crane/` (own tiny model, nothing shared with `src/`), branch preview only until "merge it" / "bin it". Two modes: "Work bay 10" (crane seat, Q2) and "Feed the ship" (dispatcher, Q1/Q3/Q4/Q5), plus "both in a row" (Q2's fold-in option). Settings on the start sheet map one-to-one to the plan's questions.
- **Model**: one-way loop with car-following (never closer than 19 m) and side lanes under each crane (3) and at each block's transfer point (3); a tractor that finds its side lane full goes round (counted). Cranes share a rail, keep 32 m apart (unverified) and never pass; a blocked crane asks an idle neighbour to move aside, and the crane with more work left keeps its place (otherwise three cranes on 7 bays deadlock, which is the point Q1 is about, but must not hang).
- **Tuning (INVENTED)**: crane ~90 s a move when fed (~40/h net, ~30/h gross), yard crane 80 s, tractors 15 km/h on a ~900 m loop. Bot sweep: 10 bays/3 cranes needs ~12 tractors to make the window; 9 misses it, 15 is comfortable; 3 cranes on 7 bays lose ~45–60 min blocked by each other.
- **Bay mode**: one bay end-on; the crane works by itself; three calls (restow on board vs via the quay; hatch cover on the apron vs bay 14's hatch; wait for a late box vs load what's here). Choices interact (a box landed on the apron leaves no room for the cover). If the player waits and the lanes are full of later boxes, a tractor pulls out and goes round so the late one can get under (else it deadlocks).

## 2026-12-15 · "Orders" for the reach stacker's moves
- The owner asked for a word to tell the moves you give the machine apart from TP jobs. Chose **Orders**: plain, already used in the UI ("order 2", "Cancel this order"). The real term is a work instruction sent to the driver's in-cab terminal (VMT); the codex entry says so (tag SIMPLIFIED). "Work instruction" was rejected as a heading: long, and WI already names the crane's planned moves.
- A TP job is credited with the move in progress only until the box leaves or reaches that vehicle (RS phase), so a new vehicle at the same TP isn't shown as "doing it now".
- Schematic "flow" shape for wide map areas (owner: the yard is the interface between the ship and the outside world). True road lengths force the loop to be either the tall L (quay lanes folded down beside the yard road) or the site plan's two long rows; a horizontal block in the middle of the L would leave an empty loop interior. So the flow shape keeps the site plan's loop and yard (shifted with the quay) and only folds the in-gate and public roads under the trouble window. The map uses flow unless it would draw clearly smaller than the L (ratio < 0.92 to switch to it, < 0.86 to switch back), which keeps phones on the L. Replaces the quarter-turned L.
- Pulse tile explanations stay on the whole tile; term spans in the bar carry an empty `title`, which blocks the inherited native tooltip, so it never stacks on a term pop-up.

## 2026-12-15 · Crane demo binned; quay supervisor demo instead (owner: "bin the demo but spin up a new one in line with the pillars")
- **Why binned**: the crane demo failed the pillars' §7 checklist. Most taps were chores (send a tractor, pick a crane) with an obvious right answer. There was no forecast to plan against and few consequences you could trace back to a choice.
- **What instead**: `demos/quay/` (own tiny model, nothing shared with `src/`, branch preview only until "merge it" / "bin it"). The player is the quay supervisor for one night. They make few, weighty decisions: the bay split between cranes (the system's split is even by bays, not by work), queue order, feed-first, and four seeded calls (slow yard, late reefer, restow request, breakdown with an overtime crane on offer). The computer does the routine: the dispatcher sends tractors and cranes work by themselves. Like ATC: watch, plan, intervene.
- **§7 checklist**: meaningful choice (split, late box, restow, STS3: each has a cost on another axis); visible consequence (lane forecasts move as you drag; the window line); causal debrief ("STS2 waiting for tractors at bay 18: 61 min"); the same night replays from its seed, so a different split can be compared; realism list on the brief; calm then chaos (calls between 22:20 and 00:05).
- **Scoring**: schedule (points slide with minutes late, so 50 and 100 min late differ), cost (gang hours: a crane with bays queued keeps its gang), customers (short-ship, restow answer). Calibrated with bots over seeds 1–6: doing nothing sails 06:40–07:40; a good-play bot sails 05:40–06:00. Waits aren't graded separately: a third crane shares the same tractors and waits more, and that already shows in cost.
- **Blocked cranes**: a crane blocked for 3 min says so on the radio, naming the crane in the way and the fix. The game never re-splits by itself.
- **Every call that pauses gets a card** (owner: paused on the slow-yard call, "not clear what I'm supposed to do"). The card says what the call means for the ship, gives the options as buttons (slow yard: work those bays later or leave the plan; blocked crane: give the bay to the crane in the way; late box: wait or sail without it), and offers "Carry on". Cards show the yard's guessed end time, not the true one. Answering a call resumes the game once no other call is still open (owner request); every call has a "leave it" answer (Wait for it, Leave the plan, Let it wait, Do without it).
- **Crane lanes** (owner): the time a crane can't work is a hatched band (STS3 on berth 2 or on its way, a crane being fixed, up to the engineer's guess, never the true repair time). A bay can be dropped on STS3 before it's here: that calls it over, booked to leave berth 2 at 23:30 if it's still busy there, and the bay starts when it arrives. The bay a crane is at starts at "now" in its plan, so its chip stays pinned under the now line. Lane labels are three fixed lines with short status words, so lanes never change height. The crane lanes sit above the ship strip (owner: they are the primary control); on a phone they come first, then the strip, Needs you, the bay card and the radio. Confirmations float at the bottom of the screen.
- Tags: REAL for the shared rail and no passing, the slowest crane deciding the finish, deck/hatch/hold order, restows and short-shipping. SIMPLIFIED for the tractor cycle and the even-split dispatcher. UNVERIFIED for one bay between working cranes. INVENTED for all times. Shown on the brief.

## 2026-12-15 · Click away deselects (owner request)
- A new action, `ui.deselect`, fires on a tap that starts and ends on nothing interactive (not a button, input, link, role="button" row, term, canvas, the info card or a sheet), with no text selected. It clears the yard console's picks (job, source stack, order, trace). The map keeps its own tap handling, and the gate console always shows one lane's truck, so neither changes.

## 2026-12-15 · Phase 2 becomes "running the ship" (owner: likes the demo's mechanic; proceed with that part of the plan, don't merge the demo)
- Phase 2 builds live crane-split control (crane lanes, feed first, calls with cards, causal debrief) into the game on the real map and sim, in place of the crane driver and hand-dispatcher stints. Planning the split before arrival stays in Phase 5. This reorders `05_BUILD_PLAN`, flagged in the plan (§1) for the owner. The old Q1–Q6 are superseded by Q1–Q4 in `docs/plans/PHASE2_PLAN.md`.

## 2026-12-15 · Two exploration demos for the old stints (owner: "don't drop them yet … spin up some demos")
- **Crane seat** (`demos/bay/`, branch preview only). Rebuilt from the binned bay sim with the pillar fixes that the binned one lacked: a target (the supervisor wants bay 10 done by 23:08 so STS1 can move on) and a live forecast against it; a fourth call, dual cycling, whose benefit (fewer empty trolley runs and tractor trips) has a real risk (a load that can't go in yet blocks a lane); pause and auto-resume on calls with cards; a causal debrief (waits by cause, knock-ons for others: a rolled export, a changed bay plan, a cover left on bay 12). The crane still drives itself: choosing each box is the chore the pillars warn about, so it's a question for the owner, not built.
- Calibrated with bots over all 16 combinations of calls and 4 seeds: finishes span ~23:03 to ~23:17, so the calls matter (at least 8 min apart) and good play makes 23:08. The hatch cover on the apron is nearly always the better call unless the restow already holds the apron: realistic (covers go on the apron when there's room), flagged as an owner question ("which calls are real choices?").
- No overlaps: the hatch cover only lands on the apron once lane 3 is clear (the tractor there pulls out first), and lane 3 stays shut until the cover is lifted again; a test checks every box is in one place, slots fill bottom-up, and one tractor per open lane.
- **Tractor gangs** in the quay demo: a Computer / Gangs switch instead of a separate dispatcher demo, to test whether tractors belong to the supervisor's seat ("the seat widens"). Gangs start as an even split (the odd one to the crane with more work), − and + move tractors via a spare pool, busy tractors finish their trip before changing gang, and the forecast uses the gang size. Hand dispatch (tap a tractor, tap a crane) is left out on purpose: the binned demo showed it's a chore; it's an owner question.
- Tags: REAL for gangs vs pooling and for dual cycling; SIMPLIFIED for one load per emptied row and any slot of the class; INVENTED for all times and the target.

## 2026-12-15 · Crane calls become supervisor cards; long crane and KPIs in the quay demo (owner requests)
- The crane seat's calls are shown inside the quay supervisor role, as cards from the crane ("STS1 asks"), instead of a seat of their own. Two are built: the hatch cover (lashing cages fill STS1's apron from 23:00, so its next hatch cover has nowhere to land; wait for the gang's guess, or land it on a neighbour's hatch) and the restow route (shift on board, quicker but exports roll; or via the quay). Dual cycling isn't built here: the quay model's tractors don't carry a load and a discharge on one trip.
- Each answer shows what it costs: minutes per crane and on the ship's finish ("STS1 +4 · ship ±0"), and while hovered or held, hatched tails on the bays it slows in the lanes. "Only the long crane's minutes move the ship" is the lesson: a call on a short crane is cheap, the same call on the long crane is not.
- KPI bar (REAL terms): ship done (forecast), spare or past window, long crane (the crane that finishes last), moves left, berth rate (moves/h over 30 min, BMPH), gross crane rates (GCR), crane intensity (crane-hours left ÷ long crane hours left; near the number of cranes means a balanced split). On a phone the GCR tile is hidden.
- Tags: REAL for covers on the apron or another hatch, restows on board or via the quay, rolled exports, the long crane and the KPIs. SIMPLIFIED: a cover on a bay still to be worked costs it two cover moves. INVENTED: lashing cages and all times.

## 2026-12-15 · Quay demo: dev calls, no pause for answer-by calls, clash-aware lanes, rate targets (owner requests)
- **Dev button** summons a call on the bays where it bites (the long crane's current and next bays first). It's a logged command, so replays match; the debrief says dev calls were used. Blocked cranes can't be summoned: they come from the split.
- **Answer-by calls don't pause** (owner): a call with a deadline (the restow request) keeps the game running and its card counts down; no answer counts as a no. It also doesn't hold a game paused for another call.
- **Clash-aware lanes**: forecasts are now made for all cranes together. When a bay would bring two cranes closer than GAP bays (or make them pass) while the other is working, the later one waits until the other's bay is done (a red band on the lane, the crane it waits for named). Iterated up to 8 passes. Only a forecast: the cranes themselves still stop when blocked, and the radio still calls it.
- **Rate targets**: needed berth rate = moves left ÷ hours to the window; green at or above, amber within 15 %, red below (not shown in the first 20 min). Each crane's needed rate uses its own queue and when it's free. Sparkline: berth rate every 5 min over 30 min windows, needed rate dashed, as on the main game's terminal bar.
- **Crane colours** avoid the status colours: blue, violet, orchid (green, amber, red and yellow mean ok, warning, problem and selected).
- **Restow marking**: restows are striped white on the discharge bar, not a hue, so they never read as a crane. A key sits beside the yard.
- **Cover on a neighbour's hatch** needs the crane to gantry over that bay: blocked (button disabled, reason shown) if another working crane is within GAP bays of it. The neighbour's later lift-off/on goes into the joint plan, so its clash waits show in the preview. SIMPLIFIED: real separation rules vary by terminal (in metres, not bays).
- **Pooled, long crane first** (owner, 2026-12-15): "Computer" renamed "Pooled" (the industry word; the other mode is dedicated gangs). Pooled dispatch gives the long crane a 1.6× share by default, re-picked each minute with 3 min hysteresis so it doesn't flip-flop. Your Feed pick overrides; a toggle turns the auto rule off. Over 8 seeds it saves ~2 min on average: the bay split still matters more. UNVERIFIED how real TOS weight it.
- **Fixed now line** (owner): now sits at 4% of the lane width always; the axis span may zoom but scales around now, so the line never moves.
- **Customers grade explained** (owner): the debrief lists the cause of anything short of an A (short-shipped box, restows declined or missed, exports rolled by an on-board restow) and the fix. Rolled exports are other shippers' boxes left behind, so they cost the grade (B). All restow requests count; none asked no longer caps it at B.
- **Pauses**: only calls with a card pause. Replies to your own answers and news (an unanswered restow expiring) don't.

## 2026-12-15 · Shift manager demo: two ships competing for cranes, gangs and tractors (owner: "the quay role really works when there are multiple berthed ships competing…"; "build the two-ship demo")
- Built as a separate demo (`demos/berths/`) one seat above the quay supervisor, rather than adding a second ship to the quay demo: the levers are different (which ship gets which crane, gangs, overtime) and the berth supervisors split the bays for you. If the owner wants both, the two seats can meet later (Q2 in the brief).
- Forecasts are honest about what the manager knows: the engineer's guess for a breakdown, the agent's ETA for Arno (not the true arrival), and a 7% allowance for tractors bunching. Measured over 4 seeds: crossing STS2 to Kestrel and back forecast within ~10 min of what happened, apart from breakdowns nobody saw coming. A crossing to Kestrel is forecast assuming it comes back when she's done (what a manager would do next), and says so on the button.
- Tuned so no plan is free: doing nothing misses Kestrel's tide on 5–6 of 6 nights; crossing STS2 makes the tide but makes the Star tighter or late; the overtime gang usually makes both but costs at least 4 h (a late breakdown on Kestrel can still beat it). Tests check this, plus the rail rules (order, gap, never more cranes than gangs) on every plan.
- Taps are never lost: panels don't re-render while a pointer is down on them.
- §7 checklist:
  1. Pillars: meaningful decisions with trade-offs, soft information, see it going wrong, trace it back.
  2. Decisions: which ship gets which crane and when; overtime or not; when to send it home; tractor priority. Several good answers (cross early, cross late, overtime).
  3. On the map: tap a crane on the quay or its lane; the answers sit on the crane card and the call cards. The lanes are the main view, as in the quay demo.
  4. Soft information: tide moves, Arno's ETA firms up, the engineer's guess. Conflicting goals: the Star's window vs Kestrel's tide vs overtime cost vs Arno.
  5. Seeing it go wrong: header and KPI bar go red, forecast and deadline lines on each berth, a card pauses the game.
  6. Tracing back: each answer shows both ships' sail times before you choose; the debrief lists the waits by crane and cause and says what would have earned an A.
  7. Automation: the berth supervisors' split is rule-based (balanced contiguous blocks) and re-done on every change; not configurable here (a question for the owner).
  8. Decision density: a call every 30–60 min of game time plus the opening choice; 1×–3× speed for the rest.
  9. Calm to pressure: the opening is calm (Kestrel's problem is visible from the start, not urgent); the tide call, breakdown and Arno's ETA come later.
  10. Realism: A-034. Every number is INVENTED; the overtime terms vary by port.
  11. Polish: cranes keep the gap and never pass (tested); labels fit on a phone; no page errors in the smoke.

## 2026-12-15 · Crane lanes: chips abut; a gap means real lost time (owner request)
- The move to a bay is part of that bay's chip (as a crane plan counts it), so consecutive bays touch. Visible gaps are reserved for time the crane can't work: clash waits, away, crossing, breakdown. Alternative: draw the gantry move as its own sliver; rejected, it's ~1 min and would read as a gap.

## 2026-12-15 · Shift manager: deadlines shown as last box aboard (owner request)
- The cranes work to the last box; the ship's sailing (window) or off-berth time (tide) comes ~20 min later. Showing sailing times made the lanes read wrong (chips ending 20 min before the forecast line). Now everything the cranes control is shown as last box, with the sailing reason beside it. Grades still judge the sailing, which is the same test shifted by 20 min. REAL: ships sail after cargo completion plus lashing checks and pilotage; the 20 min is INVENTED (A-034).

## 2026-12-15 · Shift manager: the closed tide shown as blue stripes (owner request)
- The tide is a hard cliff, unlike the Star's window (late is late, but she still sails). Stripes from the tide to the next one make the cliff visible on the lanes; the last-box line stays the target. SIMPLIFIED: the tide is a single "off by" time; real tidal windows open and close around high water, and the next one opens a little before ~12 h 25 min later (A-034).

## 2026-12-15 · Shift manager: sailing short is the line's rule, not a player button (owner: "if the sail short decision is not performed by the shift manager lets keep it realistic")
- The line decides; the terminal only sees the outcome. Modelled as a stated rule (every import off, ≤20 exports left) told at the start, applied at Kestrel's last-box time, and forecast on every answer, so the manager plays against it: a late crossing that leaves a few boxes is now a real middle option between crossing early and the overtime gang. Alternative: a card asking the player to sail short; rejected, it isn't the manager's call.
- REAL: lines can sail short, leaving exports for the next call; imports are normally all discharged first. INVENTED: the rule's numbers and its fixed time (A-034). Forecast boxes left assume each bay is discharged before it's loaded, as the cranes do.

## 2026-12-15 · Selectable text is a standing rule (owner request)
- Added to CLAUDE.md's polish bar. In the demos: page-wide user-select, with only canvas, map marks and drag handles opting out; panel writes go through one helper that skips a redraw while the pointer is down in the panel or a selection is in it; clicks that end a selection are swallowed (except on buttons). Checked with a script that drag-selects in each panel while the game runs and confirms the selection survives 2 s of redraws.

## 2026-12-15 · Shift manager: one deadline, tide shown on both berths (owner request)
- The owner found "last box by 02:40", "off the berth 03:00" and an amber prep zone too many lines. The deadline the player works to is the last-box time; for a tide ship that is the tide cut-off, so the tide stripes start there. The 20 min prep is explained in tips only.
- The tide is one tide for the port, so it is drawn on both berths; it binds only Kestrel (draught). REAL: tidal windows depend on a ship's draught against the channel depth. INVENTED: that the Star clears at any tide.

## 2026-12-15 · Shift manager: tractor favour shares out only what cranes can use
- The forecast split the pool by weight (favoured berth 1.6×) as if each share were reserved, and the dispatcher kept feeding a favoured crane past its need. So favouring a berth whose cranes were already fed only slowed the other berth. Now: shares are capped at each crane's need (round-trip time over crane cycle) and the rest is shared among the others (water-fill), and the dispatcher skips a crane holding ceil(need)+1 tractors while another is below. Favour is a priority when tractors are short, as a real pooled dispatch would be (no idle tractors queued at a fed crane).

## 2026-12-15 · Main game: selectable text guard
- Same guard as the demos: a held() check (pointer down in the element, or the selection's anchor or focus inside it) on every periodic panel write; text writes only when changed. Force renders after the player's own action still redraw.

## 2026-12-15 · Demos into the game: owner answers
- Bay dragging: the automatic split is the default, and an **override button** lets the player drag bays; the NPC supervisor then keeps the player's split until it is handed back. This follows the pillars: automation is earned, configurable and overridable.
- Tractors: the player **chooses** pooled (with favour) or gangs per crane.
- Order: quay supervisor (steps A–C) before the shift manager (D–E). The quay is lengthened to two berths in step D.
- The demos become a **lab page** once their parts are in the game. Not merged or binned for now.
- Bay numbering: **option 3**, mixed 20 ft and 40 ft bays with real numbers (odd for 20 ft, even for 40 ft spanning two). REAL convention; the owner chose it over game labels (option 1) and all-40 ft real numbers (option 2) as the most realistic. Built in step A; the demos keep their all-40 ft numbering.


## 2026-12-15 · Step A: several cranes on one rail
- **Lanes per crane** under the portal (4 m pitch) rather than pull-ins off one service lane: every crane can be fed without tractors queuing through a neighbour's work. SIMPLIFIED (A-035).
- **Whole-position rail reservation:** a crane reserves its sweep plus the whole bay position it works, so two cranes on adjacent 20 ft bays can't deadlock waiting for each other.
- **West-to-east monotone rule:** a bay can move to the east neighbour only if that crane hasn't started; otherwise rail waits could form a cycle. Moves are neighbour-only, from the end of a run, and only untouched bays.
- **Deadlock-safe dispatch:** in a pooled fleet a crane gets at most need + 2 tractors while others are working, and rail-blocked or broken cranes get no new tractors, so the fleet can't all sit at a crane that can't work. Gangs change only when a tractor is free.
- **Yard grown to 4 zones and 4 reach stackers** for the three-crane scenarios (two RS ran at ~90% and starved the cranes); one-crane scenarios keep their yard.
- **Schematic:** with several crane lanes the L can't hold the 170 m quay at true lengths (the loop is folded, so the L's quay arm is fixed at ~200 m by the 200 m block; the ship reaches 270 m along the lanes, and moving her east clashes with the yard queue). Owner asked to refit, then ruled: keep the yard as the interface between ship and outside world in every schematic. So tall screens get the flow shape turned a quarter (ship right, yard middle, gate left): true lengths, ~25% bigger on a phone than the wide shape. Built as a view turn (canvas rotation, labels turned back upright; names along a road or the ship read along it), not new geometry. The shape that shows biggest is used, flow shapes preferred over the L as before. The L stays for one crane on tall screens; owner asked whether to retire it for consistency.
- **Soak:** two new 7-day soaks (pooled with a late joiner and a breakdown; gangs), fuzzed on even seeds with the new dev commands; invariants check rail gap and order, reservation overlap, and rail waits that never resolve.
- **Identity:** one-crane scenarios keep byte-identical fingerprints, checked before every commit.

## 2026-12-15 · Schematic: the L retired, the turned flow shape everywhere on tall screens (owner: "use the turned shape for one crane too")
- Every schematic keeps ship, yard, gate in order (owner rule). The L folded the loop so the gate sat beside the yard; it was ~25% bigger on a phone than the turned shape, and couldn't hold the multi-crane quay at true lengths. Owner chose consistency. The L geometry and its tests were removed (it's in git history if wanted).

## 2026-12-15 · Several cranes: radio, due-out cues and work list per crane
- Radio: per-crane episodes and rhythm streaks. With several cranes, only tractor and yard waits are called: a rail wait or a breakdown isn't the yard's or a driver's to fix, and the crane's map tag already says it. STS1 keeps the one-crane keys and wording, so one-crane games read the same. Crane-wait health is the average share across the cranes working (it used to sum, which could pass 100%).
- Due-out: interleave the working cranes' next loads one move each for "soon" (the yard sees demand from all of them), but label a box by the crane that wants its class first, counted in that crane's own moves: a number the player can check on the map.
- Work list: grouped by crane, each in its own work order. Alternative: one list in time order; rejected, no single order exists before the moves happen.
- Fingerprints unchanged for every scenario (radio and due are read-only).

## 2026-12-15 · Yard queue moved into a buffer off the quay (owner bug report: "the sts cranes run over the yard queue")
- Cause: the yard queue's four places sat on every crane lane from x ~335 to 410, and the extra cranes parked at the rail's east end, over them. Tractors may drive under a portal, so no vehicle check fired and no invariant compared cranes with the queue.
- First fix (ending the rail short of the queue) was dropped at the owner's call: the queue should not sit on the rail at all. Now: a buffer station (4 parallel 24 m bays plus a through lane, 8 m merge boxes) on the east connector between the quay and the yard road, x 440, y 45–85, where laden tractors already pass on their way to the yard. Distances are not kept: every scenario's timings change.
- Queued tractors book a bay like a stand; serving the queue frees the bay and books a TP. A tractor still driving into its bay with space held ahead parks first (reroutes are only safe within the current link; new `Traffic.canReroute`).
- The schematic's east margin grew (26 m) so the buffer clears the map badge on a phone. Alternatives: west of the cranes (rejected: the wrong side for the yard road); under the yard road by the TPs (rejected: no room between the TP stations).

## 2026-12-15 · Top bar: speeds right, scenario left; Menu as a drop-down; dev menu without the rung list (owner)
- Owner: "swap the position of the scenario drop down and the gameplay speed buttons". Pause moved with the speeds (one group). On desktop the right half now grows to fit (min 440 px) instead of matching the console column exactly; the left half gives way. Alternative: keep the fixed width and shrink the buttons; rejected, the Dev button was already clipped.
- Owner: "menu button doesn't seem to do anything". On desktop the bar is one row, so the opened items were placed off the right edge. Menu now opens as a drop-down under the bar on desktop; on a phone it still opens inline.
- Owner: "dev menu duplicates the scenario drop down". The "Jump to rung" list started the same scenarios as the top-bar picker (and listed two Phase 2 seats the Phase 2 plan dropped). Removed with its action and `src/data/rungs.ts`; the dev menu keeps the saved states, renamed so they aren't mistaken for scenarios.

## 2026-12-16 · Rail check: an idle crane counts from when it was first seen idle
- The soak (three cranes, seed 2, day 7) flagged "STS2 waiting 101 min for idle STS3". Traced: STS2 was moving aside for STS1 and rightly waited while STS3 worked the bays beside it; STS3 finished its last move on the very tick the checker ran, before STS2 could re-check the rail. Not a stuck crane: a checker that judged one tick too early.
- Fix: the checker notes when it first sees each crane idle, and flags a rail wait only after the blocker has been idle a minute. Kept in the checker (a WeakMap per sim), so the sim's state and saves don't change. The same seed now runs 7 days clean.

## 2026-12-16 · Step B answered: dragging comes into step B
- Owner: "some dragging would be nice" (Q1). Step B gets one control: drag a whole bay at a run's end to the neighbouring crane, with an override (the supervisor keeps your split) and Hand back. While on override the supervisor says what it would do instead of doing it. Calls, cards and grades stay in step C.
- "Uneven ship" is uneven in time (hold and hatch-cover work at one end), because step A already splits by move count; the gain is measured before it is claimed.

## 2026-12-16 · Step B built: lanes, supervisor, forecast, your split
- Forecast: event simulation over each crane's remaining moves at the planner's standard times × the crane's recent pace + 15% allowance; tractor sharing scales only the waiting part of a move. Tuned on 8 seeds × 3 ships; the allowance went from the demo's 7% to 15% because the forecast ran optimistic at the end of a ship. A soak test holds it to: median error an hour out ≤ 10 min, ≥ 80% within 15 min, mean not more than 6 min optimistic (now 9 min, 83%, −3 min), and ≥ 70% of forecasts 1–4 h out inside the ± shown (now 76%).
- Rule change from the answered plan (flagged to the owner): "not behind a started crane" left nothing to drag mid-ship, since every bay at a run boundary is behind the eastern crane. A bay handed to a started crane behind it now goes to the end of its run, and the crane comes back west for it. The run ends are judged by place on the ship, so the move can be undone. Runs stay contiguous (new invariant).
- The supervisor's split ties step A's even split on every test ship (within 2 min). At the start an even split is already near-best given gantry times; after STS2's breakdown STS1 can't reach past it; a joining crane takes the same bays either way. The soak test only asks that it is never worse. Reported to the owner rather than tuning a ship to show a gain.
- Lanes live in their own box above the console, re-drawn only when they change and not while pressed, except mid-drag. Movable chips are drag handles and opt out of text selection; everything else stays selectable. Tap-then-tap gives buttons with the what-if, so it works on a phone and with a keyboard.
- Berth windows: a scenario field (minutes after work starts), the time rounded up to 5 min. Set from measured runs so the window is tight: sometimes made, sometimes missed.
- New sim commands: MOVE_POS (player), SPLIT_AUTO (hand back), DEV_SUPERVISOR. All in the command log, so saves replay them. The fuzzing harness sends them too.
- Smoke test caught the forecast hours out: Three-crane read "111 min late" an hour in (STS3 not counted until it joined) and Breakdown ~+140 min during the breakdown. Fixes: the forecast shown assumes the supervisor's next re-split (a joining crane takes its bays; a repaired crane's bays are re-split if that saves 5 min); in gangs a broken crane keeps its tractors, so its return doesn't slow the others; rail waits no longer count as move time; the prior counts as 10 moves. Three-crane an hour in is now within ~10 min. Hours out it is still loose (−76 to +69 min around a breakdown), so the lanes show "±" (20% of the time left) instead of false precision. Alternative: hide the forecast until it is good; rejected, the player needs it most early.
- Bays a joining crane will take show dotted on its lane (not draggable: they are still its neighbours' until it arrives).

## 2026-12-16 · Crane lanes panel as wide as the yard console (owner)
- Owner asked to match the yard panel: `body.cranes #panel` uses the same clamp(440px, 50%, 780px). The narrower map then picks the upright schematic, as the yard role does. Phone unchanged (full width).
- Fixed: the breakdown strip label was cut off ("being fi"): it now picks the longest wording that fits. The "+88 min" change next to a long crane showed in capitals (the LONG tag's style leaked onto it).

## 2026-12-16 · Crane lanes: a steadier forecast (owner: "bay chips jump around")
- Cause: the forecast re-learnt standard times and each crane's pace after every finished move, so one slow lift moved every chip; the time axis also rescaled each minute.
- The planner now forecasts from a snapshot of its standard times, refreshed every 10 min and on a breakdown, repair or join (`Sim.planTimes`, `REFORECAST_EVERY`). Between refreshes chips move only as work gets done. The lanes say "re-forecast hh:mm" (tooltip explains). The axis moves in 30 min / 1 h steps.
- The expected re-split after a repair or join is kept unless a fresh one is 5 min better (as the supervisor decides), so it doesn't flip each minute.
- Tried and dropped: a median pace and capping slow moves (steadier, but 10 min optimistic an hour out: slow moves happen); a 15 min refresh (failed the 10 min median error gate).
- Measured, 2 seeds × 3 ships: minutes with a ≥3 min chip jump fell from ~80–95 to ~37–54 per ~300 min ship. Honesty gate: median error an hour out 9.8 min, 83% within 15, mean 3 min optimistic. The ± is now 25% of time left (was 20%): 83% of forecasts 1–4 h out land inside it.

## 2026-12-16 · Crane lanes: fixed time scale that slides (owner)
- Owner: the rescaling timeline was unconvincing; keep a fixed scale and move left. Each ship's span is set when the lanes first show it (half an hour of history to past the window and the forecast, whole hours) and kept; the axis starts 30 min before now and slides continuously. It widens by whole hours only if the forecast runs past the right edge (never from a drag preview), and never shrinks: near the end of a ship the right side is simply empty.

## 2026-12-16 · Gang shifts on the crane lanes; clearer draggable bays (owner)
- Owner: show that finishing by a shift change saves money, with each crane keeping its own gang. Built as display only (A-037): shift lines, hatched work after the change, "+1 gang" per crane, a summary line on the lanes and the Ship tile, gang change in the drag preview. Counted in gang shifts, not money, until the rules are sourced. Shift times are a data table (`src/data/shifts.ts`), not a scenario field, so every multi-crane scenario shows them.
- Draggable bays: a ⠿ grip and a solid left edge on bays that can move, and a hint that tapping any bay says why it stays (that panel already existed). Drag any bay / started bays / plan a joining crane: BACKLOG #27–29. Calls, cost and pooled gangs: #30–31.

## 2026-12-16 · Bay chips: flexibility first, with the cost shown (owner)
- Owner: "aim for flexibility in moving the bay chips as long as the impact is clear to the player". First step: the "two positions clear of the working bay" lock is gone (it was a planner's rule, not physics). The sim already keeps cranes 20 m apart (rail check, idle cranes move aside), so a crane now waits for its neighbour instead; tested by the harness fuzz and the soak.
- The forecast now models that rail rule (a crane starting a new position waits while a neighbour holds the rail within CRANE_GAP; a crane with no work left moves aside), so the drag preview counts the wait, and the lanes draw it as a grey hatched "waits STS1" strip.
- Started bays (with a handover time cost): BACKLOG #28. Drag any bay with the block behind it: #27.
- The soak found two rail bugs the lock had hidden, both fixed: an idle crane squeezed between two working ones could wait for each other forever (the squeezed one now gives way); and a crane joining with no supervisor took a neighbour's last bay in work order rather than its end bay by place. The forecast first made a crane wait for a neighbour it was moving away from (30 min too late on one test ship, honesty median 10.5 min, over the gate); it now only waits for a neighbour on the side it travels towards (median back to 9.8 min).

## 2026-12-16 · "Fixed tractors" and the Watch view (owner)
- The tractor dispatch mode "gangs" is "fixed tractors" in everything the player reads, so it isn't confused with labour gangs (shift changes). Owner then: rename the code too, old saves don't matter. So `tractorMode: 'fixed'`, `TRACTOR_MODE.sizes`, `fixedPlan`, `Tractor.fixedTo`, scenario `soak-fixed`. An old autosave from before is started again (the existing "new version of the game" check).
- Watch view (#33): Menu → Watch view (or `?watch=1`), outside stints. The crane lanes go read only, and the panel shows a reach stacker's yard panel (tabs per RS) built from the yard console with its controls hidden; actions inside `.watch` are ignored at the input layer, text stays selectable.


## 2026-12-16 · Map markers follow vehicles smoothly (owner: "jaggy / jumpy")
- Markers on vehicles (yard queue head, TP wait timers, held-up rings) used the vehicle's sim position, which moves once per sim step, while the vehicle is drawn between steps. In the schematic they were also snapped to the nearest road, which jumps between parallel lanes. A signal now names its vehicle (`Signal.veh`), and the view places it where it draws that vehicle: the same between-steps route distance, along the diagram's road in the schematic. View-only; the sim just adds the id.

## 2026-12-16 · No shading on chips after a shift change (owner)
- Owner asked to remove it. The shift line on the lanes, "+1 gang" / "maybe +1 gang" on the crane, and the summary line still show the cost. The grey hatched rail-wait strips stay (they are time, not a label).

## 2026-12-16 · Finished bays in the lanes' past half hour (owner)
- Owner picked "draw finished faded" over shrinking the space. Built view-only from each work instruction's `tDone`: runs of finished work per position, each starting where the one before ended (gantry counted in the bay, as on forecast chips). The bay still being worked shows its finished part faded, labelled once (on the faded part only if the live chip is too short).

## 2026-12-16 · Move bays anywhere, with the cost shown (owner)
- Owner: "should be able to move wherever, with impact visible". Before: only the end bay of a run, to the next crane. Now: any untouched bay to any crane's lane, at the drop point in its order (`MOVE_POS.at`), including a reorder within its own crane; tap offers "STSn next".
- Why it is safe: cranes can't pass (REAL), so a crane waits while its next bay is within 20 m of a neighbour. First tried refusing orders that could jam (`quay/order.ts`, `stuckPair`); the soak still found jams (waiting cranes treated as frozen, three-crane squeezes), so refusals were dropped for **turn-taking** (`Sim.railYields`): the crane that has waited longest claims its side of the rail; every free crane on that side (idle, waiting or already moving aside, nothing in its spreader) backs off towards the rail end; a crane on a claimed side may not start a gantry into the claimed stretch (it finishes the bay it is on first, so turns last a bay, not one box); a later waiter may only push cranes nobody older has claimed. A crane keeps its place in the queue while it waits. The forecast plays the same rule, so previews match.
- Two fixes found on the way: a supervisor re-split now keeps moves already given to tractors at the front of the crane's queue (the lane under the crane takes them in order), and the stall checker starts counting when a ship's work starts (not during the gap between ships).
- The forecast's drag preview uses the sim's own move (`Sim.previewMove`), so the preview and the result can't differ in order.
- The split invariant "each crane's bays west of its neighbour's" is gone (bays can now interleave); the rail invariant (two cranes waiting for each other > 2 min) is the guard, and the soak runs moves.
- Compared with the quay demo (`demos/quay`): the demo also let you move anything; when a crane couldn't reach its bay it raised a "blocked" card (give the bay away, or let it wait). The main game keeps that radio call out for now and refuses nothing: the cranes take turns instead.
- Found on the way, backlogged: the supervisor's split ignores rail waits; a crane joining under your split gets no bays.

## 2026-12-16 · Before step C: split counts rail waits, joining crane under your split, convoy, yard cues (owner: "do 35, 36, 26, 22, 24")
- **#35 Split counts rail waits.** The split engine (DP over contiguous runs) stays; the planner also tries each cut one position either way, and each crane working its run east to west, and keeps the split whose forecast (rail waits included) finishes first, only if it saves `MIN_SAVING` (5 min): forecasts are estimates, and a 1 min margin made one seed worse. Found on the way: the forecast placed a crane that is waiting on the rail at its next bay already, so it predicted no wait; fixed. A started crane's "west to east only" limit applies only while its run goes west to east. Over Three-crane seeds 1–6: one seed 104 → 1 min of rail waits, none worse.
- **#36 Joining under your split.** The supervisor gives the joining crane the bays its best split would (untouched ones only) and leaves your other choices alone; the radio says so. Option "ask you by a radio call" left for step C's calls.
- **#26 Convoy.** A crane may set off behind the one crane in its way if that crane is already on its way to a bay (a normal move, which nothing replaces mid-way), a gap ahead, moving the same way, and stops a gap beyond everything the follower needs. The follower's motion is held a gap behind; a "close up" step finishes the move once the leader stops. Yields never convoy (a yield can be re-targeted mid-way, which could stop the leader in front of its follower). The rail invariant checks where convoy pairs stop rather than their swept spans. REAL in principle (anti-collision keeps the distance); SIMPLIFIED (no acceleration matching).
- **#22 / #24 Yard cues.** Teach the any-box-of-the-class rule where the player looks (under the strip, and "Why this box?" on a picked export collect), rather than drop the strip. No block-plan outline (owner: too much noise). REAL-ish: the TOS binds a box to the job at dispatch; SIMPLIFIED: our pick rule (fewest on top, nearest free TP, least busy machine). Jobs coloured by what the vehicle needs (drop / collect), not by flow (owner, 2026-12-15); flow stays as a small square. Colours from the Okabe–Ito set (bluish green, yellow).

## 2026-12-16 · Soak in CI, regression seeds, deep sweep (owner: option 3; "don't compromise the effectiveness")
- The full soak moves to its own CI workflow (**Soak**), one job per soak file in parallel, on every push; a `src/sim` change merges only when it is green. It is separate from **Checks** so the Pages deploy doesn't wait for it.
- Locally, `npm run soak:quick`: every regression seed plus one 2-day heavy-fuzz run per soak scenario.
- `tests/regressions.ts` keeps every run that ever failed (scenario, seed, fuzz, what broke); the quick soak and CI replay them all. A failure is added there before it is fixed.
- **Deep sweep** (`.github/workflows/sweep.yml`): 200 runs × 7 days over the soak scenarios with fuzz ×4 (`fuzzRate`), 20 shards; by hand or weekly. Results per shard in the job summary and as artifacts. It drives the overnight plan (`docs/plans/OVERNIGHT.md`).
- Nothing is checked less often than before: invariants still run every tick.

## 2026-12-16 · Convoys and fixed-tractor fairness switched off until the forecast sees the yard feed limit
- The CI soak's honesty gate failed with convoys on (71–75% of hour-out forecasts within 15 min; needs 80%). Cause: near the end of a ship the remaining exports often sit in one yard zone with one TP, so cranes crawl at the yard's pace, which the forecast doesn't model; convoys moved more runs' endings onto it. Also found: with fixed tractors the shared TP always went to the lowest-numbered crane (end crane idle 22 min); fixed by serving the crane with fewest tractors on its work, which also moved the gate.
- Owner chose option B: merge with both off (`CONVOY`, `FAIR_FIXED` in sim.ts), switch them back on with BACKLOG #37 (forecast knows the yard feed limit). Gate with both off: 83% within 15 min, median 8.8 min.
- With convoys off, regression seed soak-cranes 8 showed a false stall: STS1 and STS2 broken down and STS3 not yet on the quay (holding bays under your split, #36); the stall clock ran on through that and fired as STS3 arrived. The stall check now ignores a crane not yet on the quay, and its clock starts only once some crane could move.
- CI soak then caught a rail starvation (soak-cranes seed 10, now a regression seed): a crane pushed aside the moment it finished a bay never got a place in the queue, and a stale move-aside kept it from claiming, so the cranes either side took turns for 3 h. Fixes: a crane keeps its waiting age (`railAge`) from when it first waited or was pushed aside with work left, until it finishes that job; a newer claimant waits rather than push a crane that has waited longer for its own bay; a move-aside ends once the claim it served is gone. Still SIMPLIFIED turn-taking (A-037 family): longest waiter first.

## 2026-12-16 · Rail rules agreed (docs/plans/RAIL_RULES.md)
- A working crane finishes its whole position before moving aside.
- The oldest request gets the rail first. Step C adds a supervisor setting to favour the crane that sets the finish (BACKLOG #39).
- A crane moves aside just clear of the stretch. No extra rule takes it further: its own request carries it to its next bay.
- "Convoys" are renamed: they're independent moves that set off behind a crane moving the same way, keeping the gap. They are kept.
- The rules are written as defined-term conditions with separate test cases, not examples (owner).


## 2026-12-17: Rail rules amended with three fixes found by the tests
The pure rail module (`src/sim/quay/rail.ts`) built from the frozen RAIL_RULES.md deadlocked in 198 of 400 random worlds. Three holes, each with a minimal failing world (RAIL_RULES §8): claims of two granted requests touching (fix 1), the R6 own-position exception sending a crane where it can't go (fix 2), and a crane moving aside losing its order half way (fix 3). The owner agreed all three; they are in the rule text and on by default. `fixes: false` keeps the first text so the tests prove each fix is needed. With the fixes: 400 random worlds with stops and an exhaustive 2–4 crane grid finish with no gap break and no starvation.

## 2026-12-17: R4, the sim and the forecast run on the rail module
- The sim's own rail code (railClear, canFollow, railYields, railAge, …) is gone. Once a tick `railDecide` (src/sim/quay/rail.ts) says who moves; a crane's gantry waits for its order (railGo), a move-aside order becomes a move-aside program, a withdrawn order stops the crane where it is. The forecast steps the same module from the sim's real state (x, moves in progress, T), so the two can't disagree.
- How the sim maps onto the rules: a crane's next position is the work item in hand, else the next in its order; a crane due to join is "not here yet" (Stopped); a crane not working this ship is idle (Free, can be moved aside). Broken down and held are Stopped.
- A position reachable only past a parked joining crane goes to the nearest crane that can reach it (often the joiner); the split treats a joining crane like a down one for its neighbours' reach. Positions a crane can never work (R5a) are refused when a bay is moved.
- Tractors go only to a crane that will use them soon: no request, or moving to its own bay, or granted and not waiting. Sending them to a crane waiting its turn parked them for hours (soak).
- Wait reasons follow the chain to the root cause (a reserved crane that can't move aside names who stops it).
- Rule fix 4 (soak seed 4, then a stricter test check): a crane starts Working a position only once its neighbours are G clear of the whole position. Owner agreed 2026-12-17; written into RAIL_RULES §1 Working and R1b.
- Yard feed limit in the forecast (BACKLOG #37): one RS per zone feeds about one export box per FEED_SECONDS (150 s, A-040); built behind `FEED_LIMIT = false`, to be switched on with convoys (R6), one at a time.
- Tractor cap also applies when only one crane is working (its need + 2): CI soak seed 6 (now a regression seed) queued all 12 tractors at the only working crane; it broke down as STS3 joined, and the queue jammed STS3's one tractor.
- Honesty gate with R4 (convoys and feed limit off): median 9.8 min, 88% within 15 min, mean 2.5 min optimistic, 82% inside the ±. Passes.

## 2026-12-17: R5, checks you can trust
- Invariant unit tests (`tests/invariants.test.ts`): states that must pass (every crane broken down for 2 h; working cranes down while the third isn't on the quay yet; STS1 held an hour; the gap between ships) and must fail (cranes frozen with work: stall; two cranes 10 m apart; two tractors in one place; two cranes waiting for each other; a crane whose gantry never takes its order).
- Rail early warning (invariants.ts): the crane with the oldest request, nothing Stopped or Working in its way, waiting on the rail for 15 min is a violation naming the crane. It replaces finding the same bug as a tractor blocked 3 h later.
- Honesty gate: 20 seeds × 3 ships = 60 samples an hour out (was 24). Thresholds unchanged (median ≤ 10 min, ≥ 80% within 15, mean ≥ −6, ≥ 70% inside the ±; supervisor no more than 2 min slower than the even split). A miss fails only when clearly beyond noise (one-sided 5%: binomial for shares, sign test for the median, mean bound, paired by seed for the supervisor).
- What the bigger gate shows: with 60 samples the forecast is below the old 24-sample numbers on main too (main: median 9.8, 75% within 15; branch: 10.4, 73%). Both pass as within noise. On the branch, three-crane and breakdown ships run about 2–5 min longer than on main (stricter turn-taking, fix 4); convoys come back in R6.

## 2026-12-17: R5 additions (owner: "build it that way and do 1, 2 & 4"; gate option (a))
- Rail early warning follows the chain of who each waiting crane waits for. Real only if it ends at a crane that is Stopped, Working or Moving; anything else (an idle crane, nobody, a loop) for 15 min is a violation naming the crane. Every waiting crane is covered, not only the oldest request.
- Fix 4 checked in the game itself: once a crane has started a bay position, a neighbour within 20 m of the position's ends is a violation (a crane closing up behind a leader, R8, is exempt).
- One-crane proof: 8 one-crane scenarios × 2 seeds × (no bot, good bot, fuzz bot), 8 h each, fingerprint every hour: all 384 identical to main. The rework touches only multi-crane play.
- Ship-length guard in the gate: each scenario's ship time (supervisor, 20 seeds) against main before the rework (`tests/baselines/ship-durations.json`), paired by seed; fails if clearly more than 2 min slower. Now: uneven +0.5, three-crane +3.9, breakdown +4.9 min per ship (within the allowance at 95%).
- Gate marks (option a): median ≤ 10.5 min, ≥ 75% within 15, strict. The branch misses 75% by one forecast (44/60); owner: keep 75% and let the gate stay red on the branch until R6 brings it back. BACKLOG #40 raises them back.

## 2026-12-17: R6, switched back on one at a time (quick soak 11/11 after each)
| Step | Within 15 min | Median | Ships vs main: three-crane / breakdown |
|---|---|---|---|
| R4/R5 (all off) | 73% | 10.4 | +3.9 / +4.9 |
| + convoys | 77% | 11.0 | +4.4 / −1.4 |
| + fixed-tractor fairness | 72% | 11.0 | +4.4 / +1.4 |
| + yard feed limit | 72% | 11.0 | +4.4 / +1.4 |
- Convoys win the breakdown ship back. Fairness makes the breakdown forecast pessimistic (mean +9 min: the forecast doesn't see how much faster shared fixed tractors finish). The feed limit hardly moves anything.
- Three-crane is the main miss (median 12.7 min, mostly optimistic, ships 4.4 min slower than main) in every step: something since R4 the forecast doesn't model. The gate stays red (owner's choice) until BACKLOG #40 fixes it.

## 2026-12-17: Demos for later phases, one at a time (owner)
- Owner: "Build demos 1-6 but one at a time", checking in after each. Order: 1 control room (phase 3), 2 tractor dispatcher (phase 2 stint), 3 berth planner, 4 yard planner (phase 5), 5 grow Coldharbour (phases 6–7), 6 contracts (phase 7). Each is a lab page on the branch preview (`demos/<name>/`), its own tiny deterministic model with REAL / SIMPLIFIED / INVENTED tags on the page, never merged.
- Control room: tuned so no single setting wins (quay first finishes the ship but truck turn times balloon; moving a reach stacker to block B for the peak helps both). Scores slide with minutes late and truck turn time.
- Control room calls (owner, 2026-12-17: "no downside to sending something to the trouble lane"): every option must cost something. Trouble trucks get a kind (quick fix, reissued booking, can't move today) and the right answer depends on it; checked by a test that reading the case beats always-aside, always-in-lane and always-away on most seeds. A truck sent away with a fixable problem counts as a 2 h wasted trip and a complaint, so turning trucks away can't hide them from the turn-time average.
- Tractor dispatcher: ten tractors for three cranes (they need 12–15 to never wait), so someone starves. Tuned so the planner's 4/3/3 split, never touched, misses the 11:15 tide on most seeds and a simple long-crane rule makes it: the lesson is to feed the crane that will finish last, which is not always the one with most moves (far export blocks lengthen loading trips). Reassigning takes effect at a tractor's next stop once it is empty (no U-turns). Calls of one kind at one crane wait 5 min after an answer before asking again.
- Berth planner: the tension is the shared crane pool. The planner's first plan gives a big ship four cranes, which leaves the other berth one, so its feeders overrun their promise; holding or moving ships, or trimming cranes, trades one line's promise against another's. A berth serves its ships strictly in plan order (SIMPLIFIED). The forecast replays the rest of the week on a copy of the sim with ETAs as the truth, so once every ship has arrived it matches what happens exactly (tested). The lines' favours earn points but tend to cost more than they earn when the week is tight: a gamble, not a free win.
- Yard planner: the skill is the stacking rule itself (never put a box on one the crane needs earlier), so the page doesn't give it away: Auto is the planner's nearest-stack habit, and the rule only appears in the debrief. A player who reads the load order lands near the rule (about 850–990); stacking by habit scores about 300–650. The crane takes any box of the class it needs (as in the main game, BACKLOG #22), so grouping by class is enough. A dug-out box goes where it does least harm; with every stack full it goes on the ground beside the block (SIMPLIFIED).
- Grow Coldharbour: one month a turn over three years, not the 10 weeks first planned: real quay cranes take more than a year from order, so weeks would make lead times meaningless (compressed lead times still UNVERIFIED). The tension is that the big tender (a 4-crane service, 6 months from award to first call) comes with less notice than a new crane needs, so you either buy ahead on a guess, scrape together used cranes, or lose it. A simple planner that only buys against its own forecast beats hands off on most seeds; buying cranes the moment a big tender opens beats both on most, but can lose when the bid fails (a test checks both). The forecast assumes trend growth and can't see the slump.
- Contracts: the line opens with a window right behind North Sea Express, so saying yes means paying penalties every week; the best answer is a few hours later with four cranes, close enough to what the line wants that it still signs. The line weighs price, window, time alongside and the penalty clause with hidden weights, wants more than its own opening terms early on and less as the rounds go by, and walks after 4–6 rounds. A week's ETAs are known when it starts (ships are at sea), so the weekly choices (overtime gang, priority) are a clean trade between penalty, overtime and other lines' goodwill. Each week is played on its own (SIMPLIFIED).

## 2026-12-17: Step C, a late box, not a late reefer (owner)
- The "late reefer" call becomes **late box**: any regular export box still on its way to the terminal. No reefer card until reefers are supported (BACKLOG #11): "Let's not do a card for reefers until they're actually supported. Any regular box can be late."

## 2026-12-17: R6, forecast times a move as own cycle plus a wait per crane working (owner: "build the fix")
- **Problem** (the gate's breakdown lean, about +12 min on both seed sets): a crane left working alone at the end was forecast far too late (seed 14: +76 min). Its moves were timed with the running average of the busy middle of the ship, when three cranes loaded at once and hold loads waited 5–18 min each for their box and tractor. With fixed tractors the forecast never scaled that wait down.
- **Fix**: a move = the crane's own cycle (waits taken out, as before) + a wait for tractors and the yard. The wait is learnt per crane working at the time (`StdTimes.waitPer`) and multiplied by the cranes the forecast expects working at that point, in every tractor mode (the yard is shared even with set tractor numbers). Close to how planners work from net productivity plus allowances for delays (general practice; exact method unverified).
- **Result** (gate, 60 samples each): seeds 1–20 within 15 min 67% → **78%**, median 9.2 → 7.5 min, inside ± 85% → 90%, mean +0.7 → −5.2 min; seeds 21–40 65% → **82%**, median 6.1 min, inside ± 92%, mean −4.3 min. Breakdown lean gone (+13 → −0.5 and +12 → +0.8 min). The forecast now leans a little optimistic (uneven ship −10 / −6.5 min), inside the −6 mark overall. Ship lengths unchanged.
- Invariant: a tractor queued in its own crane's lane counts its 3 h "blocked" limit from when the crane last stopped, not from when the queue first formed. Found by regression seed 150 after this change: STS1 waited about 3 h for its turn on the rail (allowed), and when it was finally granted the rail, its queue tripped the check at once.
- The gate can run on a fresh seed set: `GATE_SEEDS_FROM=21` (seeds 21–40; the ship-length guard is skipped then).

## 2026-12-17: R6, tractors and the quay road (owner: measured need, safe spot, release when ready)
- **Measured tractor need** (owner: "go with measured need for the cap and forecast"): each crane's need = a tractor's measured round trip over the crane's measured cycle (smoothed); cap = need + 2, also with one crane working. Ship lengths back near main (uneven +2.9, three-crane +1.5, breakdown −0.4 min). Using it in the forecast made the forecast worse, so the forecast keeps its old speed rule; the forecast change is parked (owner: industry practice before own ideas).
- **Safe-spot rule** (zone control from vehicle-traffic practice; owner: "should be in regardless"): a tractor leaves the holding area for a crane only with room for it in that crane's own lane, so no crane's queue backs onto the shared road. Proved on seeds 8 and 10 with the queue limit off: without it the new check flags "queued on the shared road"; with it, seed 10 passes and seed 8's road jam is gone.
- **At most RELEASED (3) tractors out on the quay per crane**; **queue room**: every bay of a berthed ship must leave room for that queue before the shared road (computed from RELEASED, tractor length and gap; invariant + tests).
- **Release when ready** (owner: "why was the crane issuing orders if it was not yet ready"): a crane broken down or waiting its turn on the rail gets tractors out of holding only if it is expected back within one drive from holding (engineer's repair estimate; on the rail, what is left of the blocking crane's position at its measured cycle). A stopped crane hands back the empty tractors parked in holding.
- **Front release on long waits** (owner): while stopped with an expected wait over 1.5 × its round trip, the empty tractor at the front of its queue (the one parked under it straight away, then each next) goes to other work; every tractor behind with a job for that crane moves up one job and only the last job is unassigned (undoing only the back of the release order). Loaded tractors wait (their box belongs to that crane's bay).
- **Rejected**: pulling all a stopped crane's quay tractors back with the release order rewound (built, four rounds of fixes, reverted: every rewind broke the order).
- **Rail bug found on the way**: a crane could be sent aside part-way through a move after landing its box, so the job ran twice and the crane waited forever (seed 150). Fixed: never sent aside once the move's box is handled.
- The "blocked 3 h" check accepts a tractor waiting in its own crane's lane while that crane is stopped; the rail early warning and the stall check watch the crane.
- 7 deep-sweep seeds (heavy fuzz; also failing on main) added to the regressions; all pass.

## 2026-12-18: Overnight ("lights out"): sweep fixes, invariant audit, sim.ts split
- **A hold takes effect between jobs, for the rail too**: a crane held part-way through a gantry move finishes the move and only then counts as stopped to the rail rules; a move inside its own position sets its target (sweep #1, seed 1003: a neighbour was sent into the position the held crane was still moving through).
- **Safe-spot check** looks only at tractors whose job has been released from the holding area; before that a tractor is in ordinary yard traffic (seed 1012).
- **Stall check**: a crane with no tractor because every tractor is queued for a crane stopped for a real reason counts as stopped too (seed 1003). The realism question behind it is BACKLOG #44, not decided.
- **Invariant audit**: every rule in `docs/seed-criteria.md` has a test that must fail when the rule is broken. New: breakdown overrun, a ship finishing with jobs open; release waits are no longer exempt from "blocked 3 h"; finished cranes are no excuse for a stall.
- **`sim.ts` split** into `src/sim/systems/` (ship plan, cranes, tractors, transfer points, reach stackers, constants). Methods moved verbatim as `this: Sim` methods of small classes and installed on `Sim.prototype` (interface merging keeps the types), so every call site is unchanged. `private` dropped from Sim's members (the systems use them; views still never mutate state, by rule). Proven by identical fingerprints over every scenario × 2 seeds × fuzz on/off, sampled every hour of 10 h.
- **Guards**: `tests/boundaries.test.ts` (no view, input, game, DOM, wall clock, `Math.random` or env in `src/sim`); a file-size review prompt at the end of `npm run check` (warns over 500 lines unless `docs/file-size-reviewed.md` lists the file; never fails).
- **Rail early warning**: "waiting on an idle crane" counts the idle time only while the waiting crane has been waiting on that blocker without a break (sweep #3, seeds 1404 and 1411: a crane just released from a hold isn't a crane that waited a minute).

## 2026-12-18: Rule names can't be mistaken for anything else (owner)
- Rail rules are **RR1–RR9** (were R1–R9, which clashed with rail rework steps R1–R6); tractor rules are **TR1–TR11** (not T1, which is a tractor). Renamed in the rules docs, `rail.ts`, comments, two check messages and tests; no behaviour change. Older docs (decisions, rework plan, reports) keep the old names as history.

## 2026-12-18 · Hold crane removed as a player control
- **What**: the Hold crane button (STS1 only), the H key and the `crane-held` dev fixture are gone. `HOLD_CRANE` / `RELEASE_CRANE` stay as test-only sim commands (soak fuzz, unit tests). For tractors a held crane is now a stopped crane with an unknown (endless) wait, the same estimate the cranes behind it already used.
- **Why**: owner found no requirement for it; it came from one bullet in `03_SYSTEMS_SPEC` (struck) and was built in phase 1 as a simple control. It also caused the tractor-rules conflict Q4 (wait 0 for itself, endless for its neighbours).
- **Alternatives**: keep it with an "unknown" wait; bring it back in step C as an explained stop. Real stoppages (wind, lashing, hatch covers) can come later as events with cards.

## 2026-12-18 · TR3: a crane passed over for its next load says why
- **What**: a crane whose next job is a load is passed over until a fitting box (same ship, weight class, size; buried counts, dug out on arrival) and a free TP in its area both exist. Its status, info card and radio now say "no free TP" or "box not in yard" instead of only "waiting: tractor". TR3 reworded to say which crane is served next (TR5 picks the tractor).
- **Why**: owner review: "waiting on a tractor" hid the real cause, so the player couldn't tell a busy yard from a missing box. Buried boxes stay buried until a tractor calls for them, as owner described real yards.
- **Alternatives**: a separate radio call per cause; pre-digging boxes ahead of the crane (yard rules, later).

## 2026-12-18 · Tractor rules frozen, tested by a watcher
- **What**: `TRACTOR_RULES.md` frozen. `tests/tractor-rules.test.ts` watches every dispatch decision tick by tick on six real runs, judging each against the sim's own (unsabotaged) functions on the state the dispatcher saw; formula rules (TR3 choice, TR4 cap, TR10 wait) also get set-up cases. Every rule has a must-fail run that breaks it on one sim instance. A held crane no longer takes new tractors (`craneTakesTractors`), matching TR3.
- **Why**: owner asked; same pattern as the rail rules. Watching real runs catches rules breaking in combinations a hand-built case misses; the must-fail runs stop a silent watcher passing for a rule that holds.
- **Alternatives**: hand-built states per rule only (brittle, the sim's state is large); asserting counts of each event (TR6 and TR9 seldom fire, so those would fail for the wrong reason; logged as BACKLOG #47 instead).

## 2026-12-18 · Rail check: a crane not on the quay yet is stopped, not idle
- **What**: the "waiting on an idle crane" check no longer counts a crane that hasn't joined the ship as idle. The rail rules already treat it as stopped (absent), as the stall check does.
- **Why**: quick soak, regression soak-cranes seed 1012 after the held-crane fix: STS1 waited 2 min on the rail for STS3, due to join 34 min later; the checker flagged it. A real wait, so a checker gap, not a sim bug. New invariant test covers it.

## 2026-12-18 · Hold command removed from the code
- **What**: `HOLD_CRANE` / `RELEASE_CRANE`, the crane's `held` flag and every check of it are gone (sim, rail rules module, tractors, invariants, crane status). The soak fuzz now breaks a random crane down for 5–40 min instead; tests that used the hold use `DEV_BREAK`. Rail rules: Stopped is broken down or not on the quay. Tractor rules TR10: endless only for a crane not on the quay.
- **Why**: owner: no player or test requirement justifies code for it. Breakdowns already stop a crane for a real reason, with an estimated end the rules use.
- **Alternatives**: keep it test-only (rejected: dead weight, and it caused Q4 and the held-crane gap).

## 2026-12-18 · Fixed tractors: numbers that don't fit the fleet are trimmed (TR3 (b2))
- **What**: with fixed tractors, if the numbers per crane add up to more than the fleet, the biggest share is cut by one until they fit, and every crane with work keeps at least one while another has two or more.
- **Why**: CI soak (soak-fixed seed 2, regression seed added first): numbers 5/5/1 with 10 tractors left STS3 with none for good; its neighbour waited on it and the ship stalled. A frozen rule changed because a test failed.
- **Fuzz**: random breakdowns now stand in for the removed hold at about the hold's old disruption (one crane down ~10% of the time, 1–10 min). The first try (every ~8 min, 5–40 min) cut ships finished below the soak's floor; the regression seed keeps that harsher setting.

## 2026-12-18 · Loaded tractor parks in holding on a long repair (TR13, BACKLOG #45 and #44)
Owner's choice. When a stopped crane expects a long wait (same trigger as TR11) and a loaded tractor is at the front of its queue, every tractor out on the quay for it loops round to the holding area, keeping its job and box; the crane's release order restarts just before the loaded one, so it goes back first and the order stays whole (seed 114). Empty ones parked there are then freed by the existing hand-back (TR9). Sending the whole queue back, not only the loaded one, avoids a later-order tractor sitting in the lane ahead of it. Alternatives: back to the yard (logged as #48, for very long repairs), or wait (old behaviour). #44 decided with it: no other sim change; swapping loads between cranes dropped; step C's card 7 raises the case for the player.
- **Quick soak found two things (same day)**: (1) soak-cranes seed 8: a crane waiting on the rail had already started lowering onto the loaded tractor when TR13 sent it to holding; the crane took the box and the release order broke (stall). Fix: TR13 skips a tractor the crane has started on. (2) soak-cranes seed 162 (new path): two released tractors for STS2 queued just over 2 min on the yard road behind a burst of tractors leaving holding (the fuzz had just switched tractor modes); the safe-spot check called it "queued on the shared road". It cleared by itself. Checker fix: the check is for a full lane, so it now fires only when the front of that crane's queue is in its lane; a queue whose front is giving way at a road merge is ordinary traffic (jams are still caught by "blocked 3 h" and the stall check). Both seeds were already regressions.

## 2026-12-19 · Long crane by forecast finish (BACKLOG #46)
- **What**: the long crane is the working crane with the latest finish in the current split's forecast (`cranePlans`), not the most moves left. Ties go to the lower number; with no forecast (no ship working) it falls back to most moves left.
- **Exact, not damped** (owner): the value itself is accurate; whether pooled favour or fixed hand-over need a margin is a separate question (BACKLOG #49). Test runs show up to ~20 changes in 12 h when two cranes finish close together.
- **When worked out**: the forecast costs ~10–20 sim steps, so the sim works it out once a tick at a fixed point (before dispatch) only when an input changed (a move started or done, breakdown, repair, join, split, tractor mode, re-forecast) and at least every minute. Only the sim writes it; views read it, so a render never changes what the sim sees (replays exact).
- **Not the lanes' anticipated split**: the lanes show the supervisor's expected re-split while a crane is down or joining; that forecast keeps view-side memory, so the sim uses the current split. The two can differ during a breakdown. *Superseded the same day by #51 (below).*
- **1-minute recheck kept** (owner, 2026-12-19): measured against a fresh answer every tick over ten 12 h runs, the stored long crane was stale 0–1% of the time, at most 56 s, only when two cranes finished within a minute or two of each other. Every tick would be exact but 10–20× slower; a 10 s recheck was offered and declined.

## 2026-12-19 · Tractor rules use the longest working crane (BACKLOG #50)
Owner: the long crane stays an exact fact (latest forecast finish, broken or not); the tractor rules ask a different question. Pooled favour (no player favourite) and the fixed hand-over of a finished crane's tractors now go to the crane with the latest forecast finish among those on the quay, with work and not broken down. A short wait on the rail doesn't exclude a crane, so the choice doesn't flicker with every rail turn (in pooled, a rail-held crane simply isn't served that moment, as before). The ranking is stored with the long crane, at the same recheck.

## 2026-12-19 · One forecast for the lanes and the sim (BACKLOG #51)
- **What**: the sim works out the forecast the lanes show (the split as it stands, plus the supervisor's expected re-split while a crane is down or joining) at a fixed point of its step, when its inputs change and at least every minute, and stores it. The lanes, the Ship tile, the long crane and the honesty gate all read that one forecast; drag previews still work out their what-ifs on demand.
- **Why**: the expected re-split is sticky (a planner keeps the split it last expected unless a new one is clearly better). That memory used to move whenever the screen redrew, so the sim couldn't read it without replays depending on the screen. Now only the sim's step moves it.
- **Visible change**: the lanes' "done ~hh:mm" times update on events and once a minute instead of every frame (steadier).
- **Test**: the long crane agrees with the lanes' forecast every check of a breakdown run, and reading the forecast every tick (as a screen does) leaves the sim's fingerprint unchanged. With the old view-side memory the agreement check fails (422 of 430).
- **Honesty gate fails (not merged)**: overall 73% within 15 min (needs 75%), mean −6.7 min (needs ≥ −6); all of it in three-crane (late joiner): ships ~2.5 min faster per ship, forecast an hour out more optimistic (mean −4.7 → −9.3). Experiments: refreshing once a minute only (72%) or every 10 s (73%) changes nothing, so it isn't staleness; keeping the stored forecast but ranking the long crane on the split as it stands passes (80%, −5.3). So the cause is behaviour: the tractor favour follows the expected re-split, and the forecast's tractor model doesn't know the favoured crane goes faster.
- **Interim merged** (owner, 2026-12-19): the stored, shared forecast goes in; the long crane stays ranked on the split as it stands until the forecast spec makes the forecast model the favoured crane (BACKLOG #52). While a crane is joining or down, the lanes' "long" mark (expected re-split) can still differ from the tractor rules' choice.

## 2026-12-19 · Forecast spec drafted; #52 findings (BACKLOG #52)
- **What**: `docs/plans/FORECAST_SPEC.md` writes the forecast down as rules FC1–FC11 from the code, with the §7 checklist. Draft for owner review; tests per rule come after the freeze.
- **#52 found**: ranking the long crane on the expected re-split fails the gate on seeds 1–20 (73%, −6.7) but passes on seeds 21–40 (80%, −4.6; interim 78%, −4.3). Over 40 seeds three-crane reads about 2.5 min more optimistic. Modelling the favour as a bigger tractor share made it worse (67%), so the favour isn't the gap; a seed-8 probe shows a ~30 min optimistic dip in the last 1.5 h with no event, pointing at the end of the ship.
- **Kept**: the interim (long crane on the split as it stands). Proposal in the spec's Q1: diagnose the end-of-ship gap, switch once the gate passes on both seed sets, optionally gate on 40 seeds (owner's call).

## 2026-12-19 · Forecast: measured yard feed; long crane follows the lanes (BACKLOG #52)
- **Cause found**: at the end of a ship, the last loads sit in few zones. A crane waiting on a load holds ~2 tractors (needs ~4) with 7–9 idle, because its next loads can't be handed out: the zone's one transfer point is taken ~385 s per export box, measured from the tractor being sent (the sim books the stand at dispatch) until it leaves with the box. The forecast's feed limit assumed 150 s, the reach stacker's own cycle. Probes: load waits in the last 20 min were 138 s (deck) and 181 s (hold) against a model of 42 s and 106 s. Earlier in the ship the model was about right.
- **Fix (FC4)**: the planner measures the transfer-point cycle per export box (`StdTimes.feed`, prior 380 s, the same running average as the standard times) and paces each zone by it. Measured rather than a new constant: it follows the yard as it is (a busier landside or a different layout changes it), as a planner's yard rate would.
- **Then FC10**: the long crane is ranked on the stored forecast, expected re-split included (the full #51), so it is always the crane the lanes mark as long.
- **Gate on 40 seeds**: seeds 1–20 92% within 15 min, median 5.5, mean −0.8 (was 80% / −5.3); seeds 21–40 97%, median 3.1, mean 0.0 (was 78% / −4.3); three-crane is ~6 min faster per ship than main's baseline. A fixed 385 s probe gave the same picture (three-crane mean −1.8, 39/40 within 15 min).
- **Rejected on the way**: modelling the favour as a bigger tractor share (worse: 67%, −6.8); refreshing the forecast more often (no change).
- **Flagged**: booking the transfer point from dispatch is the sim's rule, and it is what makes a zone slow; whether it is realistic is BACKLOG #53, for the yard rules.

## 2026-12-19 · Honesty gate: 40 seeds, tighter marks, surprises left out (FORECAST_SPEC FC11, FC12)
- **Owner**: raise the marks (Q3 option C) and don't fail the forecast for breakdowns it couldn't know about; a breakdown should surprise the player.
- **FC11**: 40 seeds (120 samples, ~4 min), median ≤ 7, ≥ 85% within 15, ≥ 70% inside ±, mean within ±4 (two-sided: pessimism fails too). Why 40: on #52, seeds 1–20 and 21–40 gave opposite verdicts for the same change. At the change: median 4.7, 94%, 97% inside, mean −0.4.
- **FC12**: a sample with a breakdown starting after it is left out; one taken during a repair counts for the ± only (the engineer's 70–130% guess is soft information); a known breakdown counts in full. None are left out today (scheduled breakdowns end before the samples); it is in place for random breakdowns. Rejected: a hindsight forecast to score against (complex, and the model would check itself). Later: a reaction check for surprises (step C).
- **Ship-length guard**: still on seeds 1–20 (its baselines).

## 2026-12-19 · #49 closed: no margin on the long crane; fixed hand-over by need (BACKLOG #54)
- **Owner**: an up-to-date long crane has little impact. Cranes finish once or twice a ship, and pooled priority only matters as a tractor is handed out. Flips happen only near a tie, when either choice gives about the same finish. So no margin, no damping.
- **Instead**: fixed mode should share a finished crane's tractors by need, long crane first up to its need, rest in proportion to need (#54, not built yet). Found while checking: the player's fixed button never sets numbers per crane, so the "all to the long crane" hand-over is only reachable from the soak fuzz today; players get the even split.

## 2026-12-19 · Forecast yard feed per transfer point; Feeder 700 in the gate (FC4, FC11)
- **Bug** (in the #52 fix, found reviewing the yard rules): the forecast fed one box per zone. Right for the four-reach-stacker yard (one transfer point each), wrong for the two-reach-stacker yard (two per zone: default, Feeder 700, the stints), where it read too pessimistic when the yard was the bottleneck (Feeder 700 an hour out: +11.5 min, against +8.3 before #52).
- **Fix**: each transfer point is its own server with the measured cycle; a zone with two feeds two boxes at a time. Feeder 700 +8.7, default +4.5 (both back to pre-#52 values); four-reach-stacker results unchanged by construction.
- **Gate**: Feeder 700 added as a fourth scenario (one crane, two-reach-stacker yard), so the per-transfer-point model is checked; it hid because every gate scenario had one transfer point per zone. 160 samples: median 6.0, 94% within 15, mean +1.9. Test with a must-fail: removing a zone's second transfer point makes a yard-bound forecast later.
- **Logged**: the remaining one-crane pessimism (~+9 min) is the 15% allowance (BACKLOG #55, spec Q4); it predates #52.

## 2026-12-20 · Yard rules frozen: "get a box" for loads; Q2–Q7 answered (YARD_RULES.md)
- **Owner**: signed off §P and the suggested answers to Q2–Q7. Arose from BACKLOG #53 (a load's transfer point held through the tractor's drive).
- **§P "get a box"**: a load job goes out with no box, only while the yard has an unbooked fitting box per tractor sent (P2). Box and TP are chosen together at the yard (P3); with none free the tractor waits in a queue bay or holding, never on the road (P4); a freed TP goes to the waiting tractor whose crane needs it soonest, ties to the longest waiting (P5). No dig-ahead for loads (P6). Why: tested against today's rule and "TP on arrival, box at dispatch" (option B): never slower, three-crane 287 → 252 min, crowded-rail 210 → 170, 0 invariant errors in 168 runs (`YARD_Q1B_TEST.md`). Option B was dropped: picking the box early sent tractors to the wrong TP in the two-reach-stacker yard.
- **Removed**: the dispatch-time load path (`chooseLoadBox`), option B and its rebox experiment, and the flags `TP_ON_ARRIVAL` / `GET_A_BOX`.
- **Forecast (P7)**: the TP cycle is timed from the tractor's arrival (prior 210 s); no allowance for a one-crane ship (#55). Gate passed on seeds 1–40 and 41–80.
- **Q4**: drops by crane order (long crane first) tried over 7 scenarios × 8 seeds: no better (three-crane 1–10 min slower), so drops stay first come, first served. The queue head still blocks those behind it.
- **Q5**: +600 per box due soon in a stack when setting down a box not due soon (INVENTED weight, A-044). Digging moves down 3–18% in 5 of 7 scenarios, ship times within ±2 min (uneven-ship 7 min faster).
- **Q7**: a crane whose next load's tractor waits for a TP or the hand-over counts it as "waiting for yard" (stats, KPIs, debrief). Reporting only; forecast timings unchanged.
- **#58**: equal rank → longest waiting, for load TPs (P5) and the reach stacker's choice (Y2.2).
- **Tractor rules**: TR3 (a load waits for an unclaimed box, not a free TP) and TR5 (the target is the yard queue entry) reworded.
- **Realism**: when a real TOS fixes the box for a load is unverified (A-043).

## 2026-12-20 · TP wait timers count only a longer-than-normal wait (BACKLOG #57)
- **Owner**: a timer over a vehicle at a TP should show only once a reasonable hand-over plus a margin has passed, still timed from arrival. Crane timers stay strict.
- **Normal**: learnt per kind of visit (tractor or truck, drop or pick-up) from the reach stacker's own working time for that vehicle (its take or give, and digging out the vehicle's box), not the time from arrival: that would fold queueing into "normal" and hide real waits. Running mean, prior counted as 5 visits.
- **Shown** from normal + max(30 s, 25% of normal); amber and red follow at the old gaps. The TP radio calls use the old thresholds plus normal.
- **Effect**: TP timers in normal play from ~1 at a time to ~0.1–0.2; in the starved yard and the yard stint's truck wave they still show (1.5–2.2).
- **Kept in the radio** (read-only observer), so replays and the events hash are unchanged.

## 2026-12-20 · Vessel tile: crane lines beside the forecast, fixed height (BACKLOG #56)
- **Layout**: label and value span the Vessel tile; under them the per-crane lines sit in a column beside the forecast lines, STS1 level with "last box" (owner, 2026-12-20), using the map tag's short status ("⏳ tractor", "▶ 07"; the full status on hover). With several cranes the tile has a fixed height (label, value and three lines), so the bar no longer jumps as the forecast and shift lines come and go. One-crane ships keep the short tile.
- **Phone**: the forecast gets most of the width; each crane shows only its name, "long" and what it is doing (moves and rate hidden).

## 2026-12-20 · Forecast review built (FORECAST_SPEC §0: R1–R8)
- **R1**: one crane uses the same stored forecast and 10-minute re-forecast as several (`sim.ts` step). Display only today (one-crane ships show no forecast, owner Q5), but the gate's Feeder 700 part now tests the planner learning, not the priors.
- **R2, owner option 1: mark, don't guess.** Booked truck arrivals can't be used: only the yard stint books trucks ahead. A load the yard has no box left for keeps no wait in the numbers (so the supervisor and split engine decide as before) and is marked: "box?" on the lane, "done ~hh:mm+" and "last box ~hh:mm+". "Or later" rather than a wider ±, because a missing box can only make the ship later. The cause (exports still arriving during loading) is BACKLOG #60, an export cut-off.
- **R3**: a load at its TP reserves that TP until arrival + cycle (not a fresh full cycle). Greedy zone choice means one sample can move a few seconds either way; on average the forecast is ~30 s earlier at those moments, as it should be.
- **R4**: the ± is FC13, one function in `forecast.ts`; the gate no longer has its own copy of the formula.
- **R5–R8**: spec text (FC2, FC3, FC14 shift line); Q2 closed.
- Gate seeds 1–40 after: median 6.6, 93% within 15, 94% inside ±, mean +1.5 (before: 6.2, 93%, mean +1.7).

## 2026-12-20 · Forecast spec frozen (FC1–FC14)
- **One test per rule** in `tests/forecast-rules.test.ts`, each checked by breaking the rule in the code.
- **Small refactor for testing**, no change in behaviour: `jobTimes` and `moveSeconds` (FC2) and `useResplit` (FC7) are now exported functions; the forecast calls them as before.
- **FC7 (b) is tested on a set-up**: in the scenarios a repaired crane's re-split never differs from the split as it stands, so the test piles two bays onto one crane first. A gain between 0 and 5 min never comes up naturally, so the 5-minute threshold is tested on `useResplit` directly.
- **FC5 agreement**: a crane held on the rail in the sim is forecast held by the same crane 99–100% of the time in three-crane.

## 2026-12-20 · Pre-step C review answers (owner)
Review: `docs/reports/pre-step-c-review.md`; step C plan revised in its §10.
- **Feed first** is the existing TR3 favour, exposed to the player, with **no previewed number** (the forecast doesn't model the favour; modelling it failed the gate on 2026-12-19). No new rule.
- **Fixed tractors** get − / + per crane in step C, with #54.
- **Export cut-off (#60)** before step C, so the "late box" card is a real, rare event.
- **Restow card** out of the first step C build (#61). **Random breakdowns** in (seeded), with the FC12 surprise check.
- **#41 and #44** into step C; #39 and #48 after.
- **Cleanup**: the always-on switches `CONVOY`, `FAIR_FIXED` and `FEED_LIMIT` removed (their "off" paths were dead since rail rework R6); no change in play. The yard's "Why this box?" text corrected to the "get a box" rule.
- **Live site** keeps publishing after main's quick checks (main only gets code whose branch soak passed).


## 2026-12-20: export cut-off (#60) not built; false "box?" marks fixed
- **Found:** #60 rested on a wrong measurement. A ship's exports are all in the yard before work starts (pre-stacked when the call is made), and in the default game export trucks bring boxes for the next ship. Measured over 5 ship scenarios × 10 h: no crane ever waited "box not in yard". The old 3–49 min counted `loadWait` on cranes that weren't waiting.
- **The "box?" marks (about 15% of 5-min samples in multi-crane scenarios) were false**, from two forecast bugs: a free export box on a reach stacker (moved aside in a dig) wasn't counted as stock, and a load whose box was already with the crane (or set on the ship, the job not yet done) still drew a box from the stock. Both fixed in `forecast.ts`; R2's test now also requires no mark in a natural run (fails on the old code).
- **Decision:** no cut-off now (nothing for it to change). #60 stays open for when trucks deliver exports for the ship being worked. Step C's late box is a scripted event. YARD_RULES P2 text corrected (rule unchanged).

## 2026-12-20: step C, C1 (crane and tractor controls)
- **Feed first** is a player command naming the pooled favoured crane (TR3 (b)), as the owner decided in the pre-step C review; refused with fixed tractors, where − / + sets numbers instead.
- **Release** only once a crane has no bays left (move them first): simpler than a release that re-splits, and it keeps one decision per control. A released crane parks where it is; the rail rules already move a parked crane aside.
- **Gang cost in shifts**, not hours: the codex and domain doc say gangs are paid per whole shift, so the cost is a gang per crane per shift it is on the ship. That makes Release matter exactly when it saves something: a standby crane kept past a shift change costs a next-shift gang. Hours and idle hours are kept as measures for the debrief.
- **#54 rule (TR3 fixed (b3))** as written in the backlog item, which the owner put into step C: once a crane finishes, the long crane gets its need first, the rest by need. Its target numbers moved into `fixedWant()` so the test can check them directly (a behaviour-only test passed with the rule switched off).
- The C1 controls sit on the crane lanes (the player's existing quay surface), not a new panel; cards (C3) come later.

## 2026-12-21: scenario groups (owner)
- The scenario menu has three groups, each scenario with one purpose: **Acts** (numbered levels "Act I · n", played in order, with brief, score and debrief), **Sandbox** (free play with every control, no score) and **Test runs** (what the checks run; visible but read-only: no lane controls, drags or bay taps).
- The quay ships the player could change (three cranes, breakdown, uneven ship) got sandbox copies (`sb-three`, `sb-breakdown`, `sb-uneven`), same set-up, so the tests keep their ids and the sandbox is the playable twin.
- No "acting up" label between Acts (owner): step C's night shift becomes the next numbered Act level.
- First launch (no save, no `?scenario=`) now opens Act I · 1 (guided gate shift), not the Phase 0 test ship.
- Test runs stay visible until the game is nearer complete; then they can move behind `?dev=1`.

## 2026-12-21: step C, C2a (the supervisor's calls)
- **Cards are a sim system, off by default** (`scenario.cards`), so C2 can merge before the card UI (C3) and every test baseline stays the same.
- **Previews are worked out once, when a card comes up**, and stored on it: deterministic (the sim's own step computes them) and what the controller compares. They are the forecast's numbers, so the honesty gate covers them; C6 checks them against the outcome.
- **The breakdown card replaces the supervisor's immediate re-split**: its 'down' event waits for the answer (or the default after 10 min). Drift re-splits wait too while it is open, so "keep the split" means it.
- **One shift-change card per shift change**, not one per crane (the scratch run raised three at once: noise).
- **Overtime in place of the next gang**: a crane on overtime isn't charged a shift at the change; overtime seconds are kept as their own measure. If it is still working when the overtime ends, the next shift's gang is booked then.

## 2026-12-21: step C, C2b
- **#41 is mostly physics, not a missing rule.** A broken crane blocks the rail next to its own bays, so its neighbours can reach few of them, and in the test ships they are as loaded anyway. The real bug was the split engine having no answer when the middle crane was down; fixed (unreachable bays stay with their crane for after the repair). The useful answer to a long breakdown is calling a parked crane, which the breakdown call offers with its preview.
- **Slow yard is raised from the forecast's yard feed** (a bay ahead), not from a crane already waiting: a bay already started can't be moved, so only an early warning leaves "work it last" open.
- **Previews are shown against the lanes' forecast**: each answer's plain-forecast difference is added to the stored forecast (which expects the supervisor's next re-split, such as a crane joining). Without it, previews were up to an hour off what the lanes showed (three-crane, STS3 due to join).
- **Late box: the hold is on the load job** (loads take any box of their class, YARD_RULES "get a box"), so no new box state at the gate. Short-shipping drops the job; the slot sails empty.
- **Random breakdowns on their own RNG stream** and off unless a scenario sets them, so no existing run or regression seed changes. The night-shift stint (C4) decides the rate.
- **FC12 surprises: the ± widens under repair** by the engineer's own uncertainty, and the honesty gate's ± check uses the ± shown at the time.

## 2026-12-21: step C, C3 (call cards)
- **One pause-on-call setting for the player, not per scenario or per kind**: pause on big calls (weighty: breakdown, late box), ×1 on the others; or ×1 on all; or keep going. Saved in the browser. The plan (§C3) had it off in sandbox; it is on there by default, because at ×30–×300 a call expires to its default before the player sees it, which makes the sandbox calls pointless. Easy to switch off with the button on the panel.
- **The sim knows nothing of pausing**: the view stops the tick batch when a new call appears and pauses or slows; the decision is a pure function (`callReaction`) so it is tested without a browser.
- **Calls go above the crane lanes** in the quay panel, not in a pop-up: the lanes show what each answer does, and the map stays visible beside them. A pill on the map shows waiting calls.
- **Calls on in all three sandboxes**; the Acts get them with the night-shift Act (C4). Test runs stay without them, so their baselines are unchanged.

## 2026-12-21: calls slow to ×1 by default (owner)
- The default on a call is now **slow to ×1**, not pause (owner). Pause on big calls stays as an option on the "On a call: …" button. Supersedes the C3 default above.

## 2026-12-21: the calls' cost trade-off: labour in gang-hours (owner asked for the trade-off)
**Why.** A measure over 9 sandbox runs found that no answer to a call ever beat the default on the ship's finish. A call was "take the default, or lose time": not a decision by P6.

**What.** Each answer now shows two things against the default:
- the ship's finish;
- the gang-hours still to pay.

Labour is its own goal, beside time.

**Gang-hours, not money.** Gangs paid by the shift is REAL and sourced. Money would mean inventing wage rates and a late-departure penalty. It would also invite one combined number, which pillar §3.4 rules out.

**Result** (same 9 runs):
- the shift-change call: overtime finishes at the same time as ordering gangs and saves 6–22 gang-h, but its worst case within the ± can cost more;
- moving a bay off: saves 8 gang-h, but finishes 36–51 min later;
- rail held, giving the bay away: saves 8 gang-h for +35 min;
- breakdowns and slow yard still mostly tie.

**The default stays the careful supervisor's.** The defaults are "order gangs", "re-split" and "wait for the box", so a player who knows better (P10) beats it on labour. An unanswered call costs labour, which makes attention matter.

**Instant feedback.** An answer shows as "sent…" at once. The sim applies commands on its next tick, up to about a second away at ×1.

**Still open:**
- the Act's score should grade labour as its own dimension (C5);
- overtime is nearly always cheaper for a short overrun. That is real practice, as far as we know (unverified), but it makes the gangs call one-sided when the overrun is well inside the 2 h limit. A real reason to order gangs (fatigue, hour limits) needs a source before it goes in.

## 2026-12-21: a cost ledger in pounds (owner)
- **The sim keeps every cost, in £, as it happens** (owner: the cost of running the port matters in later phases). There is one ledger (`src/sim/ledger.ts`) with entries by kind:
  - a gang booked for a shift;
  - overtime, one entry per spell, growing while it runs;
  - a short-shipped box's claim.

  Later phases add their costs and revenue there, not as new counters.
- **Rates live in one data file** (`src/data/costs.ts`), each tagged. All amounts are placeholders for now (A-048).
- **Gang-hours are the source figure.** Money is worked out from them (£ per gang-hour), so the two always agree; a test checks it.
- **The player still sees gang-hours.** The only £ on screen is a tooltip on the crane lanes, there for playtesting.
- **Money is one goal, not the score** (pillars §3.4).

## 2026-12-22: step C, C4 (the night-shift Act)
**What it is.** Act I · 4 "Quay controller: night shift". It's the three-crane feeder with:
- a west end heavier in the hold;
- the supervisor's calls on;
- one breakdown you'll always get (STS1, 70 min in);
- one late export box;
- a few random breakdowns.

The owner asked to test step C in an Act rather than the sandboxes.

**When it ends.** The stint ends with the ship's last box, not on the clock: the quay controller's night is the ship. The 10 h `length` is only a cap.

**The score.** Four grades, no single number to maximise (pillars §3.4):
- on time;
- labour, in gang-hours against a budget;
- service to the line (boxes left behind);
- calls answered.

Money (£) is shown in the numbers, not graded on its own. It would double-count labour.

**Tuned with bot players**, not by feel:
- the window tightened from 315 to 290 min, until leaving every call to the supervisor finished late on most nights;
- the calls penalty went up from 3 to 5 per call, because doing nothing still scored a B.

**The debrief lists every call:** its answer, who gave it, and the forecast with its ± at the time. That's the start of C5's causal trace; the full trace (each wait linked to a decision) is still C5.

**Differences from the plan (§C4):**
- the plan's clock times (22:20–00:10) don't fit the sim's day, which starts at 00:00. The ship works roughly 00:25–05:15, and the 04:00 shift change gives the gangs call;
- there are no guided hints on first play yet.

**§7 checklist:**
- pillars: P1 berth window; P6 time against labour; P8 breakdowns; P3 lanes; P7 grades;
- decisions on the lanes and in the calls;
- soft information: the engineer's guess, the forecast's ±, random breakdowns;
- the trace back to decisions is in the debrief's calls list;
- calm, then calls from about 70 min in;
- realism: A-049.

**Found while building it:** after a breakdown the forecast leans about 20 min pessimistic for an hour or more, though still inside its ±. Logged as BACKLOG #62, not fixed here.

## 2026-12-22: locked-in bays look locked
The owner tried to put bay 14 ahead of 25-27 and couldn't tell why it wouldn't go. 25-27 was locked in: its boxes were already on the way (tractors dispatched), so it stays first. That has always been the rule (a bay with any job given out can't move). Only the look changes: locked bays are solid with a padlock, and their tooltip says why. Owner: "started" was the wrong word for it, since the crane hadn't touched it yet. The wording is now "its boxes are already on the way".

## 2026-12-22: in the Act the controller plans the split, and the port runs around it
Owner, playing Act I · 4:
- "I don't think the supervisor should be setting the splits in the controller scenario at all. There's hardly anything to do as it is."
- "Starting split: player must plan the split."
- "Acts should be part of a complete port; gate etc missing."

**What changed** (new scenario flag `playerSplit`, Act I · 4 only; the sandboxes keep the supervisor):
- **The bay list arrives as she approaches.** Work can't start until you send a split (`PLAN_SPLIT`, every bay to exactly one crane it can reach).
- **The clock waits while you plan.** After the brief the game stays paused, and sending the split starts it.
- **If you don't send a split,** the gangs stand by from 00:25, paid, and the supervisor chases you on the radio. The berth window doesn't move.
- **The supervisor reports but never moves bays.** It reports breakdowns, repairs and STS3's gang coming on, and warns when STS3 has no bays.
- **Breakdowns don't raise a call any more:** the answer is on the lanes. "Hand back" is gone in the Act.
- **The planning panel** shows the ship west to east, one cell per bay in its crane's colour. Tap a bay, then a crane; the panel moves on to the next bay with no crane. It shows the planner's own forecast for the draft (`draftPlans`: last box ±, window, gang-hours) and each crane's finish.
- **Night trucks** come through an automatic gate at 8 an hour, so the reach stackers serve the gate and the ship.

**Why:** it's the controller's main decision (pillars P3: the plan is the player's). The bot players show it matters, with a ~35 min and ~15 gang-h spread between a lazy split and a good one.

**Realism:** the split is normally planned before arrival by the vessel planner and changed by the controller during the work. Here the controller does both (A-049).

**Follow-up (same day):** the owner said "the split planner should look like the normal lanes, otherwise it's not possible to compare different plans". The planner now draws each crane's draft as a lane:
- bays at the planner's forecast times, with the joining crane's band, the rail waits, the window, the shift change and the last-box line;
- bays not yet given to a crane wait in a strip above;
- a selected bay lists each crane with the last box if it went there (± minutes against the draft);
- once a split is sent, the summary compares the draft with it.

**Then dragging** (owner: "draggable chips, just like the crane schedule, the same UI waiting for bays to be dropped in"). The planner uses the lanes' drag code:
- drag from the bays-to-plan strip onto a crane's lane, along a lane to reorder, or back to the strip;
- while dragging, the lanes show the what-if, and the drop text gives the last box and its change;
- the drop point picks the place in that crane's order, as on the lanes;
- tapping still works;
- the strip always shows, so the lanes don't jump when a drag starts.

## 2026-12-22: STS3 joins late because it is working another ship
The owner found STS3's late join in Act I · 4 unexplained: the crane looked free before then. Asked to choose between "late for a reason" and "available from the start", they chose "make it late for a reason".
- STS3 finishes the MV Kestrel Bay at berth 2 until 02:25. She is drawn east of our ship, under STS3, and STS3's status, its lanes and the planner all say so.
- Calling STS3 early ("Pull STS3 off berth 2") makes her late by the time left. The debrief shows that, and it counts against service (A-049).
- Rejected: STS3 free from the start, trading its gang-hours against speed. That works as a cost trade-off, but it is a weaker story.

## 2026-12-22: locked vs draggable bays, high contrast
On the owner's request, locked bays are now bright solid blocks in the crane's colour with dark text, and draggable bays are dark, see-through and dashed.

## 2026-12-22: a selected bay is unmistakable
The owner asked for selection to be clear. A selected bay (on the crane lanes or in the planner) gets a thick white frame with an accent glow, the other bays dim to 40% while one is selected, and the choice bar below gets an accent edge. This is CSS only, using `:has`.

## 2026-12-22: the quay ladder starts with a small feeder; the second berth will be real
The owner chose two things:
- **Q1 "first split":** a short two-crane feeder level comes first, as Act I · 4. The night shift becomes Act I · 5.
- **The second berth:** Q3 (two feeders) waits for step D's real second berth on the map. Berth 2 won't be faked off-screen.

Not answered yet: which "keep it busy" ideas come first. Scenarios can now name their first ship (`shipName`).

## 2026-12-22: restows via the quay, found by the lashers ahead of the crane
The owner's picks were via the quay only, rolls cheaper than short-shipping, and the cut-off call replacing the late box (`QUAY_EVENTS_PLAN.md`).
- The restow boxes are real containers for a later port, on board from the start but not on the bay list. Nothing discharges them until they are found.
- When found, their moves are added to the bay's work: off to the apron at the start, back on at the end. So every answer pays for them; the call is about which crane does it and when ("Shift them now", "Work it last", or "Give the bay to the neighbour").
- They are found about 40 min ahead, which is before tractors are sent for the bay, so the bay can still move. If the crane is about to start a bay with a restow nobody has found yet, it is found then (a safety net).
- The lashing hold goes to the backlog. The cut-off call is next.

## 2026-12-22: exports late against the cut-off dropped
The owner dropped it (QUAY_EVENTS_PLAN §2, BACKLOG #60). The scripted late box stays as the export-timing call in Act I · 4 and Act I · 5. Nothing was built for it, so nothing is removed.

## 2026-12-22: lashing hold, triggered by time, on the next untouched bay
- **Triggered by time:** a fixed bay index landed on a crane's first bay in some splits (no time to answer, only a wait). Like the late box, it now comes at a set time into the work and picks the next bay due, so every split gets the call.
- **Bay choice:** the bay must be 10+ min ahead and have nothing sent for it. Tractors go a few moves ahead, so a bay only "planned" 10 min out could already be locked.
- **When the call lapses:** only when a crane starts work on the bay, not when a tractor is assigned.
- **Forecast:** it shows the lashers' guess, not the truth. The player sees a guess, as with the engineer's.
- **Which crane:** the one forecast to finish last, so the hold touches the ship's finish. On any crane, it mostly landed on the one with time to spare. It also skips the late box's bay: in the first smoke run both calls picked bay 22.
- **Tuning (Act I · 4, after 25 min, a 35-min hold),** by split (k = bays to STS1), seeds 1–3:
  - k=2: working it last finishes ~01:43; waiting or giving it away ~01:49.
  - k=3: every answer ~01:36, inside the 01:40 window. The bay is that crane's last, so "work it last" isn't offered.
  - k=4: every answer ~01:38.
  - A 25-min hold mostly lifted before the crane got there, so it was raised to 35 min.
  - The previews point the right way. The good split still makes the window whatever the answer.

## 2026-12-22: C5 causal trace = true replays, not forecasts
- **"What if you hadn't?" re-runs the night,** from the same seed and command log, without the one decision. The sim is deterministic and saves already replay, so this is the real counterfactual. A forecast-based "what if" would carry the forecast's ±15 min error into the lesson.
- **Cost:** a replay runs the whole shift again. It runs in the browser in 30 ms slices with a progress %, and only when you press the button.
- **Later answers are matched by the call's key,** since ids shift when the night plays out differently. An answer whose call never comes up in the replay is skipped. With nothing taken out, the replay gives exactly the same night (tested).
- **Where the time went:** waits are logged per crane, bay and cause. Each is linked to the call about that kind of trouble, else the latest decision about the bay, else about the crane. A crane-first link tied a lashing wait to a later slow-yard call (found in testing).
- **Rejected commands** are flagged in the command log and left out of the decisions.


## 2026-12-23: C6 bots in the soak, and what they found
- **Three quay bots** (`src/game/bots.ts`, `makeQuayBot`) send only the commands the lanes and call cards send:
  - **fuzz**: a random split, random answers after a random wait (some past expiry, so the default applies), the odd bay moved;
  - **best**: the even split, then the answer whose preview finishes first (ties go to less labour, then the default);
  - **leave**: the even split, every call left to the supervisor.
- **Where they run:** every quay scenario with calls (Acts I · 4 and I · 5, the three sandboxes), pooled and fixed.
  - `tests/quayfuzz.soak.test.ts`: fuzz, seeds 1–10; even seeds add breakdowns and dev pokes.
  - `tests/quaygate.soak.test.ts`: best against leave, seeds 1–8, plus preview honesty.
  - Both are in the CI Soak matrix; `soak:quick` plays both Acts with the fuzz bot once.
- **New invariants** (plan §4):
  - every call's default is one of its answers;
  - no call stays open past its expiry, or after the bay it is about is finished;
  - a closed call carries an answer it offered;
  - every answer a bot sent was applied.
- **Best against leave, the gate:**
  - the last box no later on average;
  - no later on at least 60% of nights;
  - over 15 min later on at most 10%;
  - Acts: a score no lower on at least 70% of nights.
  - A first gate (more than 5 min later on at most 10%) failed on Act I · 5. Paired nights differ by noise as well as by the answer: dropping or moving a job shifts every random draw after it. On seed 7, short-shipping previewed 4 min sooner and finished 11 min later; on seeds 4, 5, 8 and 9 it finished sooner. Best is 6 min sooner on average and scores no lower on 16 of 16 nights. Overtime was checked separately: same finish as ordering a gang, as previewed.
- **Preview honesty:** the applied answer's preview against the real last box.
  - Calls raised within 90 min of the last box: the step B band at 1 h out (median ≤ 7 min, ≥ 85% within 15, mean within ±4). Measured: median 2.8 min, 100% within 15, mean 0.0 (84 calls).
  - All calls: inside the ± shown at least 70%. Measured 96%. Further out, previews lean pessimistic (mean +14 min; BACKLOG #64).
- **Bugs found and fixed** (each a regression seed first):
  - **Deadlock:** a crane held by the lashers stood where it was, keeping an early claim on the rail it couldn't use, so its neighbour waited on it (Act I · 4, seed 7: 15 min stall). It now gantries to the held bay and stands by there, which is what the forecast already assumed.
  - **Gang-shift call:** its "give bay N to the neighbour" answer re-picked the bay and crane when applied, so it could do something other than what it showed. It now applies what it offered, and the answer is withdrawn (the call stays open for the shift question) once that bay starts. This also caused the best bot losing on sb-uneven.
  - **Checker gaps:** restow boxes on the apron weren't counted (container count one short), and a crane held by the lashers wasn't a real reason to stand in the stall check.
- **Calls a night (bots, measured):**
  - Act I · 4: 2–4 calls (the late box, the lashing hold, sometimes slow yard or rail held), plus the split.
  - Act I · 5: 3–7 calls (restow, late box, gang shift, slow yard, rail held), plus the split.
  - The plan's target is 6–12 decisions a night. With drags, feed-first and tractor changes, a human makes more than the bots, but the calls alone are below it. Not tuned: owner question.

## 2026-12-23: step D proposed; Phase 6's "second berth" flagged
- **Step D plan written** (`docs/plans/STEP_D_PLAN.md`), proposal only.
- **The layout comes from data** (a terminal description: quay, berths, rail, blocks, roads, gate). That way Phase 6 (build and grow) and Phase 8 (greenfield) can add a berth or block without new code.
- **Doc conflict flagged for the owner:**
  - `05_BUILD_PLAN.md` Phase 6 has the player *build* the second berth.
  - Act I · 5 already puts STS3 at berth 2, and the owner agreed to two berths on the map.
  - Proposal: two berths from the start, and Phase 6 grows from there.
- **Step D is a big change:** it stays on its branch until "merge it". D0 (several ships at once, no visible change) is the exception and merges when green.

## 2026-12-23: Acts and the build-and-run game don't conflict (owner)
- The owner: "The acts are contrived scenarios with part / all of the port components, whereas the build and run phase of the game can build a port from scratch."
- So each scenario names the terminal description it needs. Phase 6's "second berth" is built in the player's own port; Act I · 5's berth 2 belongs to that scenario.
- Step D keeps today's layout for the existing Acts, so they need no retuning. The two-berth layout is for new scenarios (STEP_D_PLAN §9 Q1–Q2 answered).

## 2026-12-23: step D answers (owner)
- One tractor fleet per berth. A shared pool, or lending tractors, can come with the shift manager in step E.
- The two-ship Act is Act I · 6 "Two feeders".
- Real figures for the gap between berthed ships and the boom-up rule where a source can be found; anything unsourced is marked INVENTED in `ASSUMPTIONS.md`.
- Every step D question is now answered. Building waits for the owner's go.

## 2026-12-23: build-and-run plan proposed; step D started
- Owner: "Can we kick off the build and run phase too?" Agreed as a plan first (`docs/plans/BUILD_AND_RUN_PLAN.md`), with step D building alongside it. The plan's first slice needs step D's D0–D3: several ships, the layout from data, a schedule, a supervisor per berth.
- The plan's pieces are named R0–R7, to keep them apart from step B's B1–B7.
- **Gate flagged:** `05_BUILD_PLAN.md` has the Control Room proven fun before building and business are added; the plan asks the owner (§9 Q6).

## 2026-12-23: build-and-run answers (owner)
- Start from small Coldharbour, one berth; "from nothing" comes later (R7).
- **The seat:** "less about performing the individual roles and more about running the whole show". You are the terminal's controller and manager; NPCs do the jobs. Dropping into a single seat stays possible but is not the main loop.
- **The terminal can go bust.** The rule (an overdraft limit over several weeks) is proposed in R0 and marked INVENTED.
- The first slice is a quarter (about 12 weeks) with one tender.
- The open game starts before the Phase 3 "fun on its own" gate, with building kept small.
- **The time model was re-asked:** continuous time with speed control, or turns. I suggested continuous.

## 2026-12-23: build and run uses continuous time (owner: "A")
- Like Airport CEO: the clock always runs at the speed you set. Buying, building and taking on services happen any time, each with its delivery time. Weekly and monthly reports, no turn screens.
- The week is still the real sim. R0 measures whether it runs fast enough at top speed; the quiet stretches can fall back to the honest forecast if needed.
- Every build-and-run question is now answered.

## 2026-12-23: D0, berths and whose ship
- Each berth holds one ship and its own list of cranes. A crane works one berth (`Crane.berth`); D3 moves cranes between the lists.
- Code about a crane or a job asks for that crane's or job's ship. The planner (split, forecast, calls, supervisor, scripted surprises, due-out cues) stays berth 1's, the quay seat's, until D3 gives berth 2 its own NPC planner. Threading a berth through the planner now would be untested code, since no scenario has two berths before D1.
- The forecast's rail simulation keeps every crane on the rail, because the other berth's cranes are obstacles on the shared rail.
- No behaviour change was the bar. It was proven by 38 golden runs (state hashes every game hour) compared before and after each step, plus `npm run check` and soak:quick.

## 2026-12-23: D1, the terminal from data
- A terminal is a `TerminalDesc` (quay and rail ends, berths, crane park, blocks with their transfer points, pool, gate road, bounds). Scenarios name one; the default is Coldharbour, so the Acts are unchanged.
- **A second block joins the same yard** (one `YardBlock` across blocks A and B, bays numbered on), not a second yard. Every yard system already works through `bayX` and zones, so this keeps the change small. Separate yards per berth can come with the build-and-run game if a layout needs them.
- **Berth spacing uses a real figure:** 20 m between ships of 100–180 m (Singapore MPA). Berth 2 starts 30 m after a Feeder 700 at berth 1.
- The two-berth layout stays on the branch until the owner approves the screenshots (STEP_D_PLAN §8).

## 2026-12-23: D2, ships on a schedule
- A scenario may list ships (`schedule`: name, line, berth, ETA, sail-by, cargo). Each one's actual arrival is the ETA moved by seeded noise drawn from its own random stream, so nothing else in the run changes. A ship arriving at a busy berth waits at anchor; the first at anchor takes a berth when it frees (first come, first served, A-055).
- Per-ship KPIs are computed from the ship's own timestamps (`src/sim/shipKpis.ts`), not kept as running totals, so they can't drift.
- Every ship's plan (work instructions and split) is now built when she arrives, with work due to start 25 min later. Before, only the Acts did this. It lets the cranes be in place when she berths (A-057). The deadline, late box, lashing hold and split clock all count from that planned start, as the Acts already did.
- Views stay for D4: the test run shows the schedule's ships berthing and sailing. Ships at anchor are not drawn yet.

## 2026-12-23: owner playtest fixes (Act I · 5)
- One message per event: when a call card is raised, the lashers' radio report of the same restow or lashing hold is not posted as well.
- Ships no longer sail through a ship alongside: they use an outer track and are pushed in sideways (A-056). The berth-2 ship gets a proper hull on the schematic.
- Cranes are pre-positioned with booms up before the ship berths (A-057; owner asked "is that realistic?", then "yes, pre-position the cranes").
- The live bay chip in the crane lanes never starts left of the now line.
- Act I · 4's lashing hold is found 15 min into the work, not 25. With the cranes already at their bays they run a few minutes ahead, and at 25 min the only bay left far enough ahead was the crane's last, which made "work it last" disappear. The lashers now also prefer a bay that isn't the crane's last, and the late box never takes the held bay (one call per bay).
- Tests tuned to exact timings were re-pointed: the rail-held call now comes from the breakdown scenario, seed 2 (crowded-rail no longer has an early rail hold now cranes start in place); the slow-yard 'work it last' check uses three-crane seed 2; the Q5 yard sample uses seed 4; and two staged tests pick a state that fits their purpose.

## 2026-12-23: quick fixes on their own branch (owner)
- Playtest fixes go on a short branch from main and merge on their own; big work stays on the session branch. Why: a merge carries the whole branch, so a quick fix otherwise waits for unfinished work to go green.
- After a quick fix reaches main, main is merged back into the session branch with a normal merge (not `-X ours`), so the session branch's later file checkout onto main can't overwrite the fix.

## 2026-12-23: the soak's "best" quay bot plays more like a sensible player
- The CI calls gate (quaygate) failed after pre-positioning: the ship now finishes earlier, and the best bot short-shipped the late export box (−10 points) even when waiting still made the berth window; in Act I · 5 it chased a 4-min preview gain inside a ±55 min spread and lost 36–50 min on seed 6 to noise.
- Fix, in the bot only (no game change): an answer with a hidden cost (short-shipping's claim) only when no other answer finishes inside the window; finishes within 5 min count as a tie (less labour, then the default wins). Gate after: Act I · 4 mean −3.0 min, no seed later, score no lower 16/16; Act I · 5 mean −1.8, none later, 16/16.
- Main passed before only narrowly: there too the bot short-shipped every Act I · 4 night and won on score only because "leave" lost more points for missed calls.
## 2026-12-23: playtest fixes on their own branch (BACKLOG #67, #69)
- Restows show while they happen (#67): the crane's tag reads "restow n/m", the bay's chip in the lanes gets an amber stripe and its tooltip counts the restow moves, and the radio says when the boxes are all on the quay and when they are back on board. No extra map label (owner).
- STS3 in Act I · 5 (#69): planned maintenance overrunning replaces "finishing the MV Kestrel Bay at berth 2" (owner's pick: it keeps the decision). Calling it off early now risks a later breakdown instead of costing a service penalty for another ship (A-058). The berth-2 ship drawing is gone; a real berth-2 ship comes with step D.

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
