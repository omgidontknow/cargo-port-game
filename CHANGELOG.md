# Changelog

## Unreleased
- Grow Coldharbour demo (branch only): the later version from the `claude/grow-loan-demand` branch (bank card with overdraft and loan prospects, month playback, revenue vs costs charts, illustrated intro, why kit can't be ordered). That branch is binned.
- Yard console orders lists: a truck shows its full number plate when there is room; when the column is too narrow it shows just the road icon (owner).
- Yard console: jobs at your transfer points line up in fixed columns and stay on one line (two on a phone). A tractor shows the crane it feeds ("T1 (STS2)", crane icon, that crane's colour); a road truck shows its plate (road icon, grey), here and in the orders lists. Collect jobs say "on top" or "under N boxes"; no box number (hover the row) (#91, #92).
- Yard, two machines (Act I · 3b): the block plan, slot hints and housekeeping now count both machines' orders; the other machine's planned boxes are dotted pink (#96). You can reorder, hand over, cancel and show either machine's orders whichever is picked; the pick only says where new orders go (#97). Shorter key: "export, next ship", "planned" (#98).
- Yard console: drag an order by its handle (⠿) to change when the reach stacker does it, or, driving two machines, onto the other machine's list (#87). A line says which orders would be done later before you let go; ▲▼ and "→RS2" do the same by tap. Orders are one a row, so they no longer wrap.
- Calls: once you've answered every open call, the game goes back to the speed it ran at before the call slowed it (#93). Choose a speed yourself and it stays.
- Yard console: the Tip and Cancel buttons are gone (owner). Esc, or a tap on empty space, still drops a job or stack you picked.
- Gate and yard consoles: no more empty strip above the first heading (owner).
- Yard console: picking a crane's collect job no longer opens the "Why this box?" note, so the console keeps its height (owner).
- New Act I · 3c, **Yard operator: two reach stackers, half a block each** (owner): the 3b feeder and truck wave, but RS1 keeps to bays 01-08 (TP3, TP4) and RS2 to bays 09-16 (TP1, TP2). You drive both; pick one at the top of the console or tap it on the map.
- Yard console: an import's booked hour (01) and an export's class (H) now sit centred in the box, also when it has the pink or red due edge (owner, phone).
- New Act I · 3b, **Yard operator: two reach stackers** (#88): you drive RS1 and RS2, which share all of Block A. Below the jobs, RS1 and RS2 sit side by side, each with its orders underneath so both lists are in view (tap one to give it orders), in the machines' order on the map, left to right (they can pass each other). Pick the machine at the top of the yard console (or tap it on the map) and give it jobs; the other shows what it is doing. They never work the same or the next bay at once and can't drive past one that is lifting, so plan who goes where; the debrief shows each machine's share and the minutes lost to the other. Reach stackers now turn to the stacks to work and drive lengthwise along the aisle.
- Plan with a crane before you call it over (#79): the next berth's end crane has its own lane (free there ~, with you ~); drag bays onto it to see the what-if, then **Call now** (shows what it costs that berth) or **Call when free** (it comes once its bays there are done; Cancel takes it back). Planned bays become its plan when it joins. Bays can also go to a crane whose gang is on its way (#85); in the manager seat the call goes to the berth you stepped into (#83).
- The "Waiting at TPs" tile is now **Crane waits** (#66): minutes the cranes stood ready with nothing to work this stint, by cause (no tractor, no box), with a codex entry. The TP count stays as a line.
- Every strip shows a fixed window of time (owner): half an hour back and 5½ hours ahead, sliding with the clock and never rescaling. A crane whose bays run past the right edge shows "→ 05:10" there; the window line shows only when it falls on the strip.
- A shift change next to the window line keeps its label (owner): "by 03:40" and "shift 04:00" now hang off either side of their lines instead of the shift label being hidden.
- One time line for every strip (owner #80): the berth schedule, your lanes (or the split planner) and the other berths' lanes share one start and scale, so the window and shift lines slide together; the schedule's tracks now line up with the lanes'.
- A berth the computer runs shows its next ship on its lanes (owner #73): her announced arrival (or "next", at anchor) and her window's end; the "Call STSn over" line says what's next at that berth.
- The split planner shades the time the ship has the berth but no bay can be worked yet (owner #74): coming alongside, lines, lashers, until the gangs come on.
- A new call scrolls the right-hand panel to show it (owner #78), never while you press, drag or select there.
- The Vessel tile now shows in the multi-ship Acts (owner #81). Times before midnight read 23:30, not "-1:-30".
- A tractor's info card names its crane and bay (owner): "driving to STS2, bay 18", "under STS2, bay 18"; on other legs, "For STS2, bay 18 (MV …)" (a load) or "From STS2…" (a box off the ship).
- Step E started (the shift manager). E0: gangs can be a quay-wide pool, ordered per shift and paid as a whole; a gang can be sent from one crane to another (it finishes its bay, then walks over) or called out on overtime (45 min to get in, at least 4 h paid). No change to today's scenarios.
- E1: a ship can be tide-bound. Just before her last-box time her line decides: sail short (every import off and few exports left: the rest wait for her next call) or keep her for the next tide, about 12½ h later, holding the berth. The forecast says which it will be.
- E2: a shift manager's seat. Step in at a berth (its calls and split come to you) and hand it back; hand a crane between berths, lend tractors, move gangs or call one out. A berth short of a gang asks the manager, with each answer's effect on both ships; left alone, a manager NPC decides by simple rules.
- E4: two new Acts as shift manager. Act I · 7 "Gangs are short": two feeders, four cranes, three gangs; where do the gangs go, and is an overtime gang worth it? Act I · 8 "The whole quay": six cranes, four gangs (five from 04:00), a window ship, a tide-bound feeder, a third ship due; a gang goes home sick and a crane breaks down. The debrief scores every ship against her window, the quay's labour, boxes left behind and calls answered; "what if you hadn't?" replays the night without one of your gang moves.
- Fix: a crane that had worked a berth's last ship kept every bay of the next one to itself, so gangs sent to the berth's other cranes found nothing to do (a two-berth bug since step D).
- Your call, not the computer's (owner): a manager's call left unanswered changes nothing; the usual pick is marked "the usual call". The computer manager only decides when nobody is in the manager's seat.
- The supervisor only acts on a berth you haven't taken over (owner): a breakdown call left unanswered on your berth now keeps the split as it is (it used to re-split the ship). Every other call already defaulted to leaving things as they are; the shift-change call's default is the next shift's gang, which comes unless you say otherwise.
- #72: a crane joining no longer re-splits the ship if that makes her later (it stands by instead); the forecast and the manager's previews follow the same rule.
- E3: the shift manager's console (Sandbox: Shift manager): gang row, each berth's header with step in / hand back and lend tractors, both berths' lanes on one time line, the tide window on the schedule and the ship's tag, parked cranes faded on the map.
- Fix (E2): a tractor sent to the other berth (lent, or going with a handed-over crane) no longer picks up new jobs at its old berth before it goes.
- Step D finished (D6): new checks that a ship isn't worked before she berths and that each ship's times stay in order, and a forecast honesty gate for each ship with two berths (also after a crane changes berth mid-ship).
- Act I · 6 (owner's playtest): the two ships no longer arrive together. The MV Halsey Point has been alongside berth 2 since 21:30 and is part-way through her work when your ship comes in. While you plan your split, the berth schedule and berth 2's crane lanes show too. Your crane lanes (or split planner) and berth 2's now share one time line, so the same time sits at the same place on both.
- New Act I · 6, "Two feeders" (D5): your feeder at berth 1 and the MV Halsey Point at berth 2 share one rail of four cranes. Two cranes won't get yours out in her window: borrow STS3 from berth 2 (sooner helps you, and slows her). Then the MV Grey Plover turns up early for berth 2, and her supervisor asks for a crane back. The call shows what each answer does to your ship and to the other berth's ships. A borrowed crane brings its tractors, and goes back when your ship is done. The debrief scores the other berth too. Fixes found on the way: a reach-stacker crash when a later ship's boxes arrived, a crane that skipped a job after moving berth, and berth 2's forecast when a crane was leaving.
- Fix: on the two-berth Coldharbour the schematic drew the gate, trouble window and truck holding apart from their roads (the in-road stopped short), and the yard road's east end was 3 m off the first transfer point, so tractors hopped 3 m there. Both now line up; the standard Coldharbour is unchanged.
- Two berths on screen (D4): both ships are drawn on the map, each with her window; a berth schedule strip shows every ship at each berth (at work, expected, waiting at anchor, forecast last box); an anchorage chip on the map lists ships waiting off the port. Your crane lanes now show only your berth's cranes, with "Call STS4 over" from berth 2 and "To berth 2" for an idle end crane; berth 2's lanes follow, read only. New: 'Sandbox: Two berths, two ships'. Fixed: "Waiting at TPs" showed NaN on the two-berth layout.
- Two ships at once (D3, sim only): each berth now has its own supervisor, three cranes and tractor fleet, and a crane can be handed over to the next berth (only the end crane facing it; it finishes its bay, booms up and travels). Views come in D4.
- Playtest fixes: restows now show while they happen (the crane's tag, an amber stripe on the bay in the crane lanes, a radio line when the boxes are on the quay and when they're back). In Act I · 5, STS3 is now in planned maintenance that's running over: the engineers' estimate can slip either way, and calling it off early risks it breaking down later in the night.
- Ships on a schedule (D2) and playtest fixes: a new test run, 'Ships on a schedule', has four feeders that arrive about their ETA and wait at anchor when the berth is busy, with per-ship KPIs (moves per hour at berth, port stay, wait at anchor, on time) in the sim. Fixed from your playtest: a restow or lashing hold now gives one message, not a radio line as well as the card; ships come in on a track seaward of the berth and are pushed in sideways, so they no longer sail over the ship at berth 2 (now drawn as a proper ship on the schematic); cranes move to their first bays with booms up before the ship berths, as real terminals do; the live bay in the crane lanes no longer pokes left of the now line.
- Two-berth Coldharbour (D1): terminals are now built from a description. Coldharbour plays exactly as before; a new two-berth layout (berth 2, block B, a longer quay) is in the test run 'Two-berth terminal'.
- Behind the scenes (D0): the quay now has berths, each with its own ship and cranes, ready for a second ship alongside in step D. Nothing plays differently.
- Quay checks (C6): bots now play every quay scenario in the soak (random answers, best preview, leave it to the supervisor). Fixed: a crane held by the lashers now gantries to the bay and waits there, instead of standing where it was and blocking its neighbour; the gang-shift call's "give bay N" answer now does exactly what it showed, and is withdrawn if the bay starts first.
- Quay debrief (C5): "Where the time went" lists the biggest crane waits by bay and cause, each with the decision before it. "What if you hadn't?" replays the night without one of your decisions (or with the supervisor's even split instead of yours) and shows the real difference in last box, labour and cost.
- Lashing hold in Act I · 4: the lashers find damaged gear on a bay due soon and hold it about 35 min (their guess ±30%). A call lets you wait, work it last, or give it to the other crane, with each answer's finish time. The lanes show a "held: lashing" band, the ship a dashed amber outline, and the debrief a line.
- Restows in Act I · 5: the lashers find two boxes for a later port on top of a bay, not on the bay list. They come off to the quay and go back on (4 extra moves), shown on the map. A call lets you shift them now, work the bay last, or give it to the neighbouring crane. The debrief lists the restows, billed to the line.
- New Act I · 4, Quay controller: first split. The MV Wren is a small feeder with two cranes and under an hour of work, so you plan the split and see it play out quickly. The night shift is now Act I · 5.
- Selected bays stand out: a thick white frame with a glow, while the other bays dim (crane lanes and split planner).
- Act I · 4: the split planner now works like the crane lanes. Drag each bay from the bays-to-plan strip onto a crane's lane, along a lane to reorder, or back to the strip. While you drag, the lanes show the plan with the bay there, and the drop text shows the last box and the change. Crane lanes: much stronger contrast between locked bays (bright, solid) and draggable bays (dark, dashed). STS3 is late for a reason: it is finishing the MV Kestrel Bay at berth 2 until 02:25, shown on the map. Pulling it off early makes her late, which counts against service.
- Act I · 4: the split planner now looks like the crane lanes. Each crane's bays sit on the time line at their forecast times, with the window, the shift change, STS3's join and the rail waits. Tap a bay to see what giving it to each crane does to the last box. Once a split is sent, a changed draft also shows how it compares with the sent one.
- **Act I · 4: you plan the crane split.** When the ship's bay list arrives, tap each bay, then the crane to work it. A live forecast shows the last box against the berth window and the gang-hours. The clock waits while you plan, and sending the split starts the shift. The supervisor no longer re-splits the ship: it reports breakdowns and STS3's gang coming on, and the lanes are yours all night. Night trucks now come through the gate, so the rest of the port is running too.
- Tractors table: fixed column widths, so the columns no longer jump about as rows change; long reasons stay on one line (full text on hover). Crane lanes: bays that are locked in (their boxes are already on the way, or the crane is on them) are now solid with a small padlock; draggable bays stay dashed. The tooltip says why.
- **New: Act I · 4, Quay controller: night shift.** You run berth 1 for a whole ship, the MV Ardent Tern. STS1 and STS2 work her, and STS3 is on call. The supervisor's calls come in: a breakdown, a late box, gangs past the 04:00 shift change, and more. The shift ends with her last box. The debrief grades you on time, labour (gang-hours), service to the line and calls answered, and lists each call with what the forecast said. The call pill now sits at the bottom of the map, clear of the radio ticker.
- Behind the scenes: the sim now keeps a cost ledger in pounds: gangs booked, overtime, and claims for short-shipped boxes. The rates are placeholders for now. Hover "labour" on the crane lanes to see the cost so far.
- Supervisor's calls now show **labour** as well as time. Each answer shows the ship's finish and the gang-hours still to pay against the default, for example: overtime is "−21 gang-h", and giving a bay away is "+38 min, −8 gang-h". The crane lanes show the labour paid so far. Gangs are paid by the whole shift (8 h); overtime at ×1.5. An answer now shows as "sent…" the moment you tap it.
- A supervisor's call now slows the game to ×1 instead of pausing it (owner). Pausing on big calls is still an option on "On a call: …".
- Step C, C3: **the supervisor's calls are on in the sandboxes.** When a crane breaks down, a box is late, gangs run past a shift change, a crane is held by its neighbour, the yard is slow or a crane has no tractors, a call card appears above the crane lanes: each answer with what it does to the ship's finish, and what happens if you don't answer. Big calls pause the game, the rest slow it to ×1 (change it with "On a call: …"). A ☎ pill on the map shows calls waiting. The radio says the call and your answer.
- Step C, C2b (behind the scenes, except one thing): more supervisor's calls: slow yard, a crane with no tractors, a late export box (wait or short-ship it). Breakdowns can now come at random (seeded), for the night shift to use. Fixed: when the middle crane broke down, the supervisor couldn't work out a new split at all. **Visible:** while a crane is under repair, the forecast's ± is wider, because the engineer's repair time is a guess. On a phone, the crane lanes now show each crane's full status, with the tractor controls on the line below.
- Step C, C2a (behind the scenes): the berth supervisor can now bring decisions to you as calls. A crane breaks down: re-split, keep your split, or call the parked crane. A crane is held by its neighbour: give the bay away, work it last, or leave it. Gangs are running past a shift change: order gangs, overtime, or move a bay. Each answer shows the ship's finish before you choose. Calls are switched off until the call cards arrive (C3), so play is unchanged.
- The scenario menu is now in three groups. **Acts** are numbered levels to play in order (Act I · 1–3). **Sandbox** is free play with every control: three-crane feeder, breakdown, uneven ship. **Test runs** are visible but read-only. A first visit opens Act I · 1.
- Step C begins: the crane lanes now have controls. With pooled tractors, "Feed first" gives a crane a bigger share. With fixed tractors, − and + move tractors between cranes. "Call STS3" brings a parked crane in now, and "Release" stands down the gang of a crane with no bays left. A gang is paid per shift, so a crane kept on past a shift change costs another gang. A "tractors pooled / fixed" switch sits at the top. Once a crane finishes, fixed tractors go to the long crane first.
- Fixed: the crane lanes' "box?" mark no longer shows when the box is just being moved aside by a reach stacker, or is already in the crane's hands. Every export box is in the yard before a ship starts, so the mark is now rare.
- Fixed: the yard's "Why this box?" note now explains the current rule: a load tractor comes with no box, and the box and its transfer point are chosen together when it reaches the yard.
- The crane lanes now say when the forecast can't know: if the yard has no export box left for a crane's load, a "box?" mark shows where it is needed, and that crane's finish (and the ship's last box, if it is the long crane) reads "~hh:mm+", meaning or later. The forecast for a load already at its transfer point counts only what's left of the hand-over.
- The Vessel box keeps the terminal bar short: each crane's line now sits beside the forecast, and the bar no longer changes height as lines come and go. Timers over tractors and trucks at transfer points now show only when the wait is longer than a normal hand-over, so you see far fewer of them, and the ones you see matter.
- Yard rules frozen. A tractor sent for an export box now gets its box and transfer point once it reaches the yard, in the crane's order, so a transfer point is no longer held through its drive. Multi-crane test ships finish about 40 min sooner. Reach stackers avoid stacking boxes on ones due out soon. A crane waiting because the yard can't hand over its next box counts as "waiting for yard". One-crane forecasts are no longer padded.
- Fixed: in the two-reach-stacker yard (default, Feeder 700, the stints), the forecast no longer thinks the yard can only hand out one box at a time per reach stacker area; each transfer point counts.
- The forecast honesty check is stricter (40 seeds, tighter marks) and no longer counts a breakdown it could not have known about against the forecast.
- The crane lanes' finish times are more honest near the end of a ship: the planner now times how long the yard takes to hand out each export box, which is longer than the reach stacker's own cycle. The long crane (and so the tractor favour) now follows the lanes' forecast, including the re-split the supervisor is expected to make when a crane joins or is repaired (BACKLOG #52).
- The crane lanes now read a forecast the game stores, updated on events and once a minute, so their finish times are steadier and the screen can never change what the game does (BACKLOG #51).
- With no favourite set, pooled tractors now favour the crane that finishes last among those not broken down, and with fixed tractors a finished crane's tractors go to that crane. Before, a long repair made the broken crane the long crane, so the favour did nothing and spare tractors went to the broken crane (BACKLOG #50).
- The long crane is now the crane with the latest forecast finish (the "done ~hh:mm" on the crane lanes), not the one with most moves left: it counts gantry moves, hatch covers, rail waits, the yard and breakdowns. Pooled tractors favour it and, with fixed tractors, a finished crane's tractors go to it (BACKLOG #46).
- Fixed: during a long crane repair, a loaded tractor at the front of the crane's queue no longer blocks every tractor behind it. It drives on round to the holding area with its box and job, the empty ones are freed for other cranes, and it goes back first after the repair (tractor rule TR13, BACKLOG #45).
- Codex: new entry for EDI (electronic data interchange). The COARRI and CODECO hovers now say what EDI is.
- Fixed: with fixed tractors, numbers that added up to more than the fleet could leave a crane with none for good, stalling the ship. The biggest share is now trimmed to fit and every working crane keeps at least one (tractor rules TR3 (b2)).
- The hold command is gone from the code too (it had no player control already). Soak tests break cranes down at random instead.
- Tractor rules frozen: one test per rule TR1–TR12, each with a check that must fail when the rule is broken, in `npm run check`. Fixed: a crane on hold (test-only) was still sent new tractors.
- A crane waiting for a tractor now says why when its next load can't be handed out: "waiting: no free TP" (every transfer point near a fitting box is taken) or "waiting: box not in yard" (the export hasn't arrived). Shown on the crane's status, its info card and the radio (tractor rules TR3).
- Removed the Hold crane button, the H key and the "crane held" dev fixture (owner: no requirement for it). The hold stays as a test-only command for the soak tests. A held crane now counts as stopped with no known end, so its tractors are handed back like those of the cranes waiting behind it (tractor rules Q4).
- Docs: tractor rules TR1–TR12 drafted and reviewed (`docs/plans/TRACTOR_RULES.md`); rail rules renamed RR1–RR9; backlog #44–#46; step C card 7.

### Overnight 2026-12-18: deep sweeps, checks and the sim split
- Fixed: a crane put on hold part-way through a gantry move finished the move, but the rail rules had already let a neighbour move aside into its position (found by the deep sweep).
- Checks: every invariant has a test that fails when the rule is broken; four gaps closed (breakdown overrun, a ship finishing with jobs open, release waits, finished cranes and stalls).
- The sim's code is split into systems (ship plan, cranes, tractors, transfer points, reach stackers); no change in play, proven by identical replays.
- `npm run check` also checks the sim stays headless and prompts a review of files over 500 lines.
- Reports: `docs/reports/overnight-2026-12-18.md`, architecture review, quay code review; draft yard rules `docs/plans/YARD_RULES.md`.

### Step B: crane lanes, the berth supervisor and an honest forecast
- Several cranes: a "Crane lanes" box at the top of the panel shows each crane's bays on a time line, with now, the forecast last box and the berth window ("by 05:40"). Folded to one line on a phone; tap ▾ to open.
- Ship tile: "last box ~05:45 ±15 · by 05:40 · 6 min late", green / amber / red by how much time is spare. The ± shrinks as the ship nears done.
- The berth supervisor (radio "Supervisor") splits the ship between the cranes by expected time and re-splits when a crane breaks down, comes back, joins or runs long. It says what it did, or why the split stays.
- Your split: drag a bay at the end of a crane's run onto the next crane's lane (or tap it, then pick "To STS2: last box ~05:32 (−8 min)"). While dragging, the lanes show what would happen. The split is then yours: the supervisor only suggests ("I'd move 22 to STS2… Hand back the split?"). Hand back returns it.
- A bay handed to a crane that has started further east goes to the end of its run: it comes back for it.
- A crane due to join shows the bays it will take, dotted.
- Bay chips on the crane lanes have square corners (owner).
- Steadier crane lanes (owner): the planner re-forecasts every 10 min and on a breakdown, repair or join ("re-forecast 01:20" in the lanes), not after every move, so chips no longer jump with each slow lift. The ± is a little wider and now holds about 8 times in 10.
- Fixed: switching scenario from the yard stint left its console (block plan, RS orders) on screen, frozen, until a click (owner).
- Crane lanes time line keeps one scale per ship and slides left as time passes, instead of rescaling (owner). It widens only if the work runs past its right edge.
- Crane lanes show shift changes (04:00, 12:00, 20:00): work after one is hatched with "+1 gang" on that crane, and the lanes and the Ship tile say "shift 04:00: STS2 runs over · +1 gang". Dragging a bay previews the change in gangs. Bays you can drag have a ⠿ grip (owner).
- Crane lanes: a bay right next to the one its crane is working can now be dragged too. The cranes wait for each other on the rail (they keep 20 m apart), and the lanes show it as a grey "waits STS1" strip, counted in the drag preview (owner).
- Fixed: crane lanes drew every bay at least an eighth of the time line wide, so a bay with one box left looked like 20 min and pushed the next bay late. Bays now sit at their true times; a very short one is a thin sliver (tap or hover for its name) (owner).
- Fixed: the marker following a tractor to the yard queue (and the wait timers and amber/red held-up rings on vehicles) jumped along in steps; it now moves smoothly with the vehicle, in both map views (owner).
- Crane lanes: no more hatching on bay chips after a shift change; the dotted shift line and "+1 gang" on the crane say it (owner).
- Crane lanes: the half hour before now shows each crane's finished bays, faded (owner).
- Crane lanes: move bays anywhere (owner). Drag any bay that hasn't started along its own lane to reorder, or onto another crane's lane at the point you want it, even into the middle of that crane's run. The preview shows the new last box, the rail waits (cranes can't pass, so one waits for the other to clear) and the gang change before you let go. Tapping a bay also offers "STS1 next". No order is refused: cranes take turns on the rail (the one that has waited longest goes first; the others finish the bay they are on and move aside), and the forecast plays the same rule. Crane lane strips are taller.
- The berth supervisor now counts rail waits when it splits (BACKLOG #35): it also tries moving each cut one bay and having a crane work its bays east to west, and keeps whichever the forecast says finishes first (only if it saves 5 min or more). The forecast no longer treats a crane waiting on the rail as already at its next bay.
- A crane joining while you have the split takes its share of bays; the rest of your split stays, and the radio says so (BACKLOG #36).
- Cranes taking turns on the rail: a crane moved aside keeps its place in the queue, so it can't be starved by the cranes either side (soak find).
- Rail rework: cranes and the forecast now follow one set of written rail rules (`docs/plans/RAIL_RULES.md`), so the lanes' rail waits match what the cranes do. Wait reasons name the real cause ("waiting for STS3 to finish bay 22" rather than the idle crane in between). Fixed: a crane could gantry inside its bay to within 20 m of an idle neighbour trapped by a third crane (soak).
- Tractors to the quay (several cranes): each crane gets as many tractors as it measurably needs (round trip over its cycle) plus two; at most 3 wait out on the quay per crane, and only with room in its own lane, so no queue backs onto the shared road; a crane broken down or waiting its turn on the rail gets tractors only when it is expected back soon, gives back the ones waiting in holding, and on a long wait sends the empty one at the front of its queue to other work (owner).
- Ship forecast: a crane left working alone at the end is no longer forecast far too late (its moves were timed by the busy middle of the ship). The forecast an hour out is now within 15 min about 4 times in 5.
- Fixed: a crane sent aside just after landing a box did that move again and waited forever for a tractor (deep sweep).
- Soak in CI: the full soak runs as a parallel Soak workflow on every push; `npm run soak:quick` (regression seeds plus short heavy-fuzz runs) locally; deep sweep workflow (manual and weekly).
- Yard: under the crane's next loads, "Each load takes any box of its class for this ship: H 8 on top · 5 buried"; picking a tractor's export collect explains "Why this box?": the load takes any box of its class, but the yard system books one when the tractor is sent, and from then on only that box will do (BACKLOG #22).
- Yard: transfer-point jobs read DROP (green) or COLLECT (yellow) at a glance; terminal tractors show 🚜 as road trucks show 🚚; the box's import/export is a small square (BACKLOG #24).
- Watch view (Menu → Watch view, or `?watch=1`): the crane lanes and a reach stacker's yard panel side by side, updating live, with nothing to click (tabs RS1–RS4) (owner).
- The tractor mode "gangs" is now called "fixed tractors", so it isn't confused with dockworker gangs (owner).
- Desktop: with several cranes the side panel is as wide as the yard and gate consoles (half the screen, 440–780 px), so the lanes have room. A short breakdown strip shortens its label ("fixing ~35 min", "~35m"); the full text is in its tooltip.
- New test scenario "Uneven ship (two cranes, slow end)". Berth windows on the multi-crane test ships. `?dev=1`: supervisor on/off and the last re-splits.

### Top bar and menus (owner requests)
- Speed buttons (with Pause) now sit on the right, the scenario picker on the left.
- Menu works on desktop: it opens as a drop-down under the bar (its items used to appear off the right edge).
- Dev menu: the "Jump to rung" list is gone (it repeated the scenario picker). Saved states stay.

### Step A: several ship cranes on the real map (watch-only)
- Up to three ship cranes share the quay rail, each in its own colour with its own lane underneath. They keep their gap, work west to east, and wait (and say so) when a neighbour is in the way. Idle cranes move aside.
- The ship's bays are split into even runs by moves; a late crane takes bays from both neighbours when it joins. The long crane is marked.
- Tractors: pooled (the long crane favoured) or gangs (each crane its own tractors). Breakdowns stop a crane; the engineer gives a rough repair time.
- Inspector, pulse Ship tile and crane status tags show every crane. Test scenarios: "Three-crane feeder (watch)", "Crowded rail", "Breakdown". `?dev=1` dev menu: "Cranes and tractors (step A)" (break a crane, call STS3 now, move a boundary bay, tractor mode).
- One-crane scenarios play exactly as before.
- Schematic on a tall screen (a phone): the wide shape turned a quarter, so the ship runs down the right edge, the yard sits in the middle and the gate on the left. Ship, yard, gate keep their order in every schematic (owner rule). Labels stay upright.

### Changed: the yard queue moved off the crane lanes into a buffer (owner report)
- In the multi-crane scenarios STS2 and STS3 parked over the yard queue, which sat at the east end of the crane lanes. The queue now has its own place: a buffer of four bays (Q1–Q4) on the road from the quay down to the yard, past the end of the crane rail. Queued tractors park side by side; other traffic passes on a through lane. Cranes use the whole rail again.
- Every scenario's timings change a little (laden tractors take the new road to the yard). Plan and schematic draw the bays amber dashed with "Yard queue n/4" beside them.
- Fixed: the map's crane wait bubble read "STS STS1 waiting".

### Several cranes: work list, radio and due-out cues cover every crane
- Work list (debug panel): every crane's work instructions, under a heading per crane with how many are left.
- Radio: each crane calls its own waits ("Stood here a minute") and rhythm ("10 moves straight"). A tractor at a TP names the crane it's holding up ("STS2's waiting on me") and only says so while that crane is waiting. A crane waiting for a neighbour on the rail or broken down doesn't call: the map tag shows that. One-crane games read exactly as before.
- Due-out cues: the next loads come from every working crane, and a cue names the crane ("next H load on STS2 in 3 of its moves"). The yard console shows one next-loads strip per crane. Yard time-loss traces name the crane the tractor was loading.

### Schematic: the L is retired (owner request)
- One-crane scenarios on a phone now use the turned shape too, so every schematic reads ship, yard, gate. The L put the gate beside the yard; it showed a phone ~25% bigger, which the owner traded for consistency.

### Demo: control room (branch preview only; owner: "build demos 1-6, one at a time")
- `demos/control/`: one day shift (06:00–14:00) as shift controller of the whole small terminal: one ship with two cranes, ten tractors, two yard blocks with three reach stackers, the gate's morning peak. The NPC planner's plan has flaws. Calls ("Needs you") are pinned on the map: a reach stacker breakdown, trouble trucks, a late export, crane waits, gate queues, the planner's suggestion. Tap a crane (tractors), a block (who it serves first, where imports go), a reach stacker then a block (move it), the gate (lanes, overtime clerk). Debrief with grades and crane losses linked to your last decision there. Wide and phone layouts.
- Every call now has a real cost (owner: "there seems no downside to sending something to the trouble lane"). Trouble trucks come in three kinds, named on the card: a quick fix (best sorted in the lane, ~3 min), a booking the haulier must reissue (~16 min: better in the trouble area), and a box that can't move today (turn it away). The trouble area has 3 bays and adds ~40 min to a driver's turn (domain doc: about an hour per trouble ticket). New answer: turn it away, which counts a 2 h wasted trip and a customer complaint if the problem was fixable. Accepting a late export now costs about 8 min of crane time (the stowage plan is redone). The planner's suggestion no longer gives its answer away in the hint. An answer that can't be carried out (the trouble area full, no machine free) leaves the call open.

### Demo: contracts (branch preview only)
- `demos/contracts/`: Orient Star wants a new weekly service (1,400 moves, 300 m ships, B1 only). Negotiate the berth window (drag the ship on the week chart, or step it), the cranes you guarantee (which sets her guaranteed time alongside), the price a move and the penalty for each hour over. The line has hidden priorities; its replies hint at them, and it walks after a few rounds. Then run twelve weeks: each week shows the ships' ETAs and a forecast, and you can buy an overtime gang or put her first for gangs (other lines then lose time, which costs goodwill). Score: what the contract earned, plus a renewal if the line is happy. The debrief compares saying yes to their terms and a simple planner. Wide and phone layouts.

### Demo: grow Coldharbour (branch preview only)
- `demos/grow/`: three years as terminal manager, one month a turn. Coldharbour starts with two berths, two quay cranes, four yard blocks, two gate lanes and three weekly services. Order kit (a new crane takes 14 months, a used one from a sister terminal 5, a yard block 6, a gate lane 3; 30% deposit, the rest on delivery), bid for tendered services at three prices, and watch a chart of how busy the quay, yard and gate are, with a dashed forecast of what you have on order and what you're bidding for. Lines rate you monthly on waiting, moves an hour against their promise and truck turn times, and give 3 months' notice when they've had enough. A slump comes unannounced; one line moves to bigger, deeper ships with 10 months' notice. Score: what the terminal is worth after three years. The debrief compares hands off and a simple planner. Wide and phone layouts.

### Demo: yard planner (branch preview only)
- `demos/yardplan/`: 30 export boxes for the Arno arrive at the gate one at a time; you put each on one of 9 stacks in block C (4 high, two stacks already hold another ship's boxes). At loading the crane takes boxes in stowage order (Hamburg, then Antwerp, then Rotterdam; heavy before light) and the reach stacker can only lift the top box: every box dug off is a rehandle that can make the crane wait. Boxes arrive in the wrong order (light early, heavy late), one box weighs in heavier at VGM and two are rolled to next week. The night before, 5 housekeeping moves to tidy. Auto puts a box on the nearest stack with room (the planner's habit). The debrief compares you with that habit and with the yard rule. Wide and phone layouts.

### Demo: berth planner (branch preview only)
- `demos/berthplan/`: a week at Coldharbour on a time chart. Two berths (B1 400 m, 15 m deep; B2 260 m, 12 m deep), five quay cranes shared between them, a dozen liner calls, each with a weekly berth window and a promised berth productivity. ETAs move as ships approach (more than 4 days out, only the proforma time is known). Change a ship's berth, its cranes, or hold it until later, from its card or (with a mouse) by dragging it on the chart; the whole week's forecast redraws as you go. The chart shows waits at anchor (red when inside the window), sailings after the promise, and hours when ships want more cranes than there are. Events: a gale delays a ship, another comes early, a crane breaks, and two lines ask favours (an extra call; bring a ship forward 8 h). The debrief compares your week with hands off and a simple planner rule.

### Demo: tractor dispatcher (branch preview only)
- `demos/dispatch/`: one ship, three cranes, three yard blocks and ten tractors, not enough to keep three cranes busy. You decide which crane each tractor works for: tap a tractor then a crane, or take and give from a crane's card. The top bar shows each crane's tractors against its need and its forecast last box, and marks the long crane. Calls: a hatch lid, a crane fault (pauses), a reach stacker down, a tractor breakdown, a crane finishing, a crane starving or left with no tractors. The debrief replays the same ship hands off and with a simple long-crane rule, for comparison. Wide and phone layouts.

### Shift manager: one deadline, the tide on both berths, tractor favour fixed (owner reports)
- One deadline per ship: the last-box time. For Kestrel it's the tide cut-off: the blue tide stripes now start there, and the amber 20-min zone and the separate "tide 03:00" marker are gone (the 20 min stays in the hover tips).
- The tide shows on both berths: strong stripes on Kestrel, faint ones on the Star, whose draught clears the channel at any tide (INVENTED for the demo).
- Fixed: "Favour B2" took tractors from the Star even when Kestrel's cranes already had all they could use, so B1 got slower for nothing. Favouring a berth now only matters when the pool is short: no crane is given (or forecast) more tractors than it can use, and the spare goes to the other berth.

### Main game: text is always selectable (owner rule)
- The clock, terminal bar, pulse, ticker, inspector and radio/log panel no longer redraw while you press in them or while text is selected in them, and the clock only rewrites when it changes. Console parts already skipped redraws under a selection; they now also hold while the pointer is down and when the selection ends inside them.

### Shift manager: boom fix, re-split on breakdown, the 20 min before sailing shaded (owner reports)
- Fixed: a crossing crane held up on the way (blocked, or no bay yet) kept lowering and raising its boom ("boom up" over and over). The boom now goes up once per crossing.
- When a crane breaks down, the berth supervisor re-splits on the engineer's guess. A broken crane can't move out of the way, so the cranes either side can only take bays they can reach: in a case like STS4 broken at K10, STS3 can't take K10 or K12 (cranes can't pass).
- The ~20 min between a ship's last box and her sailing (lashing checks, pilot, lines off) is shaded amber on her lanes, so a forecast ending inside it reads as late even when it's before the tide line.

### Shift manager: clearer crane options (owner request)
- Every crane option names the crane and where it goes: "Move STS2 across to berth 2 (Kestrel)", "Park STS2 (off the Star)", "Man STS4 on berth 2 (Kestrel)", "Call the overtime gang to man STS4 on berth 2 (Kestrel)".
- Lane heads read "on S02 · done by ~03:10"; slightly wider on desktop so it fits.

### Demos: text is always selectable (owner rule)
- Quay, crane seat and shift manager: all panel text can be selected (buttons' text too). Panels don't redraw while you press on them or while a selection sits in them, the clock and header no longer rewrite every frame, and a click that ends a text selection doesn't also act. Only the canvas, map marks and the quay demo's draggable bay chips opt out. Added to the polish bar in CLAUDE.md.

### Shift manager: the line can sail Kestrel short (owner: keep it realistic; include it if it affects the manager)
- Skerry Feeders, not the shift manager, decide. Their rule is on the radio at 22:00: if Kestrel isn't finished by her last-box time, they sail short on the tide when every import is off and 20 exports or fewer are left; any more and she waits ~12½ h for the next tide.
- What it changes for you: forecasts, KPIs, the berth heading and every answer say "sails short ~N" (amber) or "misses the tide" (red), so a small miss reads differently from a big one. Arno isn't held up when she sails short. The call card reads "Kestrel will sail short: ~N exports left behind" and explains the rule.
- Graded as boxes that missed the ship: 1–10 left B, 11–20 C, missed tide D.

### Shift manager: the tide marked out (owner request)
- Kestrel's lanes are striped blue from the tide to the end of the view: once the tide has gone she can't sail for ~12½ h. Hover or tap the stripes for the next tide. The label row reads "last box by 02:40 · tide 03:00", so missing the last-box line by a little (cutting into the 20 min margin) reads differently from missing the tide.

### Demo delay bands: hover tips stay open (owner: the ⓘ tip only flickered)
- The lanes redraw several times a second, which closed the browser's tooltip at once. Delay bands (away, crossing, breakdown, clash waits) now show the page's own tip, which stays while the mouse rests on the band, in both the quay and shift manager demos. Tap still shows it as a toast on a phone.

### Shift manager: one deadline, the last box aboard (owner: confused by "ship off", "window" and "tide")
- Every deadline and forecast in the shift manager demo is now the **last box aboard**: header, KPIs, berth headings, the lane lines and labels, call cards, answer previews, the quay view, brief and debrief. The sailing (the Star's 06:00 window) or off-berth time (Kestrel's tide) is shown next to it as the reason, 20 min later (lashing checks, pilot aboard, lines off).
- So the bay chips now end on the forecast line, and the red dashed line is the time they must end by.

### Demo crane lanes: no gaps between bays (owner request)
- Bay chips on the STS strips (quay and shift manager demos) now touch: the gantry move to a bay is counted in that bay's chip, and the 2 px spacers are gone. A gap now only means real time with no bay: a clash wait (red band), or the crane away, crossing or broken down.
- Shift manager on a phone: chips show bay numbers only (the berth heading names the ship).

### Shift manager demo: two ships, one rail (branch preview only; owner: "build the two-ship demo")
- New demo `demos/berths/`: you're the shift manager. MV Coldharbour Star (berth 1, 8 bays, sail by 06:00) and MV Kestrel (berth 2, 6 bays, off by 03:00 for the tide) share four cranes on one rail, three gangs and ten pooled tractors. STS4 is parked with no gang; STS3 on Kestrel has a trainee.
- Your levers: cross an end crane to the other berth (boom up, gantry, boom down), park an end crane to free its gang, man a parked crane, call the overtime gang (45 min, 4 h minimum) and send it home, favour a berth with tractors. Each berth's supervisor re-splits the bays when cranes come or go.
- Calls that pause: the pilot moves the tide, Arno's agent gives an ETA (firmed up later), a crane breaks down (the engineer's guess, not the truth), cranes run out of work. Every answer shows when each ship would sail, against its deadline; hover or hold to see it in the KPI bar.
- Crane lanes grouped by berth with each ship's deadline and forecast lines, a fixed now line, and a quay view with both hulls, the cranes on one rail, tractors and the two yard blocks.
- Debrief: grades for the Star's window, Kestrel's tide, Arno's wait at anchor and overtime paid, with "For an A", where the time went, and a best per night.
- The quay and crane-seat briefs link to it.

### Yard console: orders and tooltips (owner requests)
- New "RS1 orders · now and queued" heading over the Now and Queued box. Codex: Orders (the moves you give your machine; TP jobs are what vehicles ask for).
- Tap the Now line to show the move in progress on the block plan, like a queued order.
- Fixed: a TP job said "doing it now" when the reach stacker was still finishing the move for the vehicle that had just left that TP.
- Terminal bar: a tile's explanation shows when you hover anywhere on the tile except a term (GCR, RS…), which keeps its own pop-up.
- The Now order is a chip like the queued ones (tap it to show it on the block plan); "game paused" is gone from the panel (the map says it).
- Yard queue moved onto the "Jobs at your transfer points" heading line (count and tractors); the "empty: …" line is gone.
- A little more space between the sections of the role panel.
- Order chips (Now and queued) have a stronger fill and border so they stand out from the card.
- The block plan now comes before "Due out soon · housekeeping" in the yard console (owner request).
- Block plan: row numbers down the left (Row 1–3, row 1 next to the aisle) and a Bay label over the bay numbers.
- Schematic, wide map areas (owner request): the yard now sits between the ship and the gate. Ship and quay along the top, the yard road and Block A across the middle, the trouble window, holding and in-gate down the right and along the bottom, the public roads coming in from below. Every road still at its true length. Tall or narrow map areas (phones, half-width windows) keep the L shape; the old quarter-turned L is gone.

### Click away to deselect; order chips line up
- Tapping empty space (panel background, headings, gaps) drops a selected job, stack, order or trace, like Esc.
- The Now order chip is the same height as the queued chips, and both start at the same left edge.

### Phase 2 demos: crane seat and tractor gangs (branch preview only; owner: "spin up some demos for me to explore")
- New `demos/bay/` crane seat: STS1 on bay 10, seen end-on. The crane works by itself; you make the seat's calls: a restow (shift on board, or land it and put it back), where the hatch cover goes (apron, which shuts a lane, or bay 12's hatch, a gantry trip each way), a late box (wait, or load what's here) and dual cycling the hold (a tractor brings a load and takes a discharge back). A forecast shows the finish against the supervisor's time. Pauses on calls; answer on the card or on the picture. Debrief: time, crane waits by cause, tractor trips, knock-ons for others, and the questions the demo should answer.
- Quay demo: Tractors switch, Computer (pooled) or Gangs. With gangs each crane has a fixed gang you size with − and + on its lane; a gang only serves its own crane, so a broken-down crane's gang stands idle and STS3 arrives with none (a card offers to move one over). Tractors are coloured by gang. Debrief adds tractor-minutes idle while a crane waited.
- Both briefs list the questions each demo should answer, and link to each other.
- Quay demo, crane calls as supervisor cards (owner: "show me what it would look like"): STS1 asks where a hatch cover goes when lashing cages fill its apron (wait for the apron, or a neighbour's hatch: free on a finished bay, two extra cover moves on one still to be worked). The line's restow request now asks the route: shift on board (quicker, exports roll to the next call) or via the quay. Every answer shows its cost per crane and on the ship's finish; hover or hold it to see it on the crane lanes (hatched tails on the bays it slows).
- Quay demo, owner requests: a Dev button summons any call now (hatch cover, restow, late box, slow yard, breakdown), through the command log so a replay matches; the debrief notes it. Calls with an answer-by time (the restow request) no longer pause the game: their card counts down instead. Answer costs are spelled out ("STS1 finishes 4 min later · Ship done: no change"). The crane lanes forecast clashes: a bay that would bring two cranes closer than one empty bay (or make them pass) waits for the other crane, shown as a red band ("waits 64m · STS2") and a red edge on the bay. Berth rate shows the rate needed to make the window, is green, amber or red against it, and has a sparkline (last 2½ h, needed rate dashed); crane rates are coloured the same way and read "/h". Crane colours no longer clash with status colours (STS2 violet, STS3 orchid). Restows on the ship are now a white-striped cap on the 'to come off' bar (they were pink, too close to STS3), with a key beside the yard. Hatch cover: landing it on a neighbour's hatch is blocked when another crane is within one empty bay of it. Fixed: the game could pause with nothing to answer (after an unanswered restow, or a reply to your own answer). Tractors: "Computer" is now **Pooled** (vs Gangs). Pooled dispatch feeds the long crane first ("Fed · auto" on its lane, re-checked each minute, switches only when another crane is 3+ min longer); a crane's Feed button overrides it, tap again to hand back, or switch "Long crane first" off. Forecasts count the bigger share. Delay periods on the crane lanes (away, being fixed, waiting for a clash) now shade the full height of the lane instead of sitting as a chip. More space between the Needs-you cards. The now line on the crane lanes stays put from the first minute; the schedule slides towards it (the scale still zooms to keep the window and finish in view). Delay labels shorten to fit (full, short, then ⓘ), tap any delay to read it in full, and a "Clash waits" line under the lanes lists every wait. A green ship-done line (red if past the window) runs through the lanes, labelled underneath. Debrief: the customers grade says what happened (including exports rolled by an on-board restow) and, short of an A, what would have earned it; every restow request counts, not just the first; a night with no restow request can now score an A.
- Quay demo KPIs (owner: highlight the long crane, ship completion and the right KPIs): a bar over the lanes with ship done, minutes spare or past the window, the long crane, moves left, berth rate (moves/h), crane rates (GCR) and crane intensity. The long crane's lane is outlined and tagged LONG.

### Phase 2 demo: quay supervisor (branch preview only)
- The crane-and-tractors demo is binned (owner: not fun, not in line with the pillars).
- New `demos/quay/`: one night shift as quay supervisor on berth 1. Split and order ten bays between the cranes (drag bays between crane lanes, or tap a bay for Now / Next / Last), pick which crane is fed first, and handle the calls: a slow yard, a late reefer (wait or short-ship), a line's restow request (accept or decline), a crane breakdown (bring STS3 over or not). Lanes show each crane's forecast against the 06:00 window. Pauses on calls; each call that pauses gets a card in Needs you with its options and Carry on. Hatched bands show when a crane can't work; drop a bay on STS3 before it arrives to call it over. Debrief: grades for schedule, cost (gang hours) and customers, where the time went, and a best score per night; replay the same night to try another split.

### Terminal bar over the map (BACKLOG #23, owner request)
- The terminal health strip, the KPIs and the Vessel box are merged into one bar along the top of the map, so they stay in view. Five tiles at most: Ship (name, status, moves per hour over the last 15 min with a sparkline, moves done of the plan, crane waiting now and this shift), Gate queue, Turn time, Waiting at TPs, Yard fill (with rehandles and reach stacker busy %). Your role's tiles come first and are marked.
- The Ship tile is labelled "Vessel" before the ship's name (owner: players won't recognise the name alone).
- ▴ folds the bar to a row of coloured chips; tap the chips to open it again. On a phone it starts folded.
- Gone from the side panel: the Vessel box and the KPIs box. Crane moves total now reads as "moves done/planned" on the Ship tile; BMPH is dropped until there's more than one crane (Phase 2).
- The crane's tap-for-info card on the map now shows its current move and why it's waiting; outside the stints it also has the Hold/Release crane button.

### Yard queue between the ship crane and the yard (owner request, A-033)
- Tractors no longer wait under the crane for a free transfer point. A tractor with a box and no free TP leaves the crane and queues at the east end of the crane lane (up to 4), then takes the next free TP in order. The crane keeps working while there is room; once the queue is full it waits ("yard queue full").
- You can see it: dashed queue places and "Yard queue n/4" on both maps, a badge on the first tractor in the queue, a radio call when 2 are waiting, and a "Yard queue" line under your TP jobs. Codex: Yard queue.

### Yard console: queue and block plan (owner requests)
- Tap a queued order to show it on the block plan: its box gets a yellow outline and the stacks it moves between get yellow edges (the vehicle too, for a TP move). Tap again or Cancel to clear; it follows the order as it moves up the queue and runs.
- Tapping a housekeeping row whose box has a truck on the map also selects that truck (info card and highlight); picking any stack highlights trucks coming for its boxes.
- Collect jobs: the badge no longer says "on top once dug out" when the box is already on top. It warns if a queued move would take the wanted box to another stack, or land a box on top of it.
- Each queued order has its own ✕ to cancel it, and ▲▼ to do it earlier or later. "Undo last" is gone. The order RS1 is doing now can't be cancelled (it may be holding the box). An order that no longer fits when its turn comes is cancelled with a message.
- Block plan shows the queue's effect: boxes a queued move will land are drawn as dashed "planned" boxes; boxes a queued move will lift away are faded ("leaving"). Hover for which order.
- "You put it here" is now a dark corner tag (like a spreadsheet cell note) instead of a white underline that looked like "box wanted".
- Full stacks are no longer dimmed (it looked like the boxes differed, and a full stack is plain to see).
- Jobs at your transfer points now sit above the Now/Queued card; their text is centred vertically in its fixed-height row.
- The instruction box ("Pick a job below, or tap a stack…") is gone. Cancel and Tip sit in the top-right of the Now card; Cancel is greyed out until you've picked a job or stack, and the tip shows as a line in the card.
- Job rows are coloured by flow, as in the block plan: imports blue, exports orange (left bar and a small box chip), with ↓ for a drop into the yard and ↑ for a collect.
- Jobs list keeps one row per transfer point, in TP order, with a fixed height (2 lines on desktop, 3 on a phone; an empty TP shows "TP4 · empty"), so the panel below doesn't jump. A vehicle with a box to drop and one to collect still adds a second row.
- The "you put it here" tag is bright lime.
- Housekeeping rows say when digging is under way or queued ("▶ digging now", "◐ 1 move queued, 1 more needed", "✓ move(s) ordered: on top once done"), and warn when a queued move lands a box on top.
- Text in housekeeping rows and "what cost you time" rows can be selected too.
- Text in a job row can be selected (e.g. to copy a box number). A tap still picks the job; a drag or double-click selects text, and the row stops refreshing while text is selected.
- Clearer wording: a box the crane has already asked for now says "the crane needs it now" (was "being loaded now").

### Fix: "RS1 stuck" (second report)
- Cause: the autosave was started on an older version and resumed on a newer one whose simulation differs, so earlier orders no longer fitted ("SA98 UFV at TP3 is not collecting a box") and RS1 sat idle. Saves now record a hash of the simulation code; an autosave from different simulation code starts its scenario fresh with a message, instead of replaying into a different game.
- The Now card says when RS1 is idle with vehicles waiting ("idle · 2 vehicles waiting for your orders") and when the game is paused.

### Yard console layout (owner request)
- The instruction box ("Pick a job below, or tap a stack…") now sits right under the reach stacker heading, so the Now/Queued card is next to the jobs list.
- It keeps a fixed height (2 lines of text, 3 on a phone) with its buttons on their own row, so the cards below no longer jump when the message changes. Only switching the Tip on makes it taller.

### Fix: "RS1 stuck" was the game sitting paused
- Replaying the reported save shows RS1 doing every order; the game was paused, so each order advanced time by one tick only. Paused is now obvious: a "Paused · tap to play" pill on the map (pinned at the bottom of the screen on a phone).
- Opening the Codex from a mid-shift debrief and closing it now goes back to work, like "Back to work" (it used to leave the game paused).

### Yard: see what's due out, and tidy ahead (owner request)
- **Truck appointments are booked ahead** in the yard stint: a haulier books a collection 20–90 minutes before arriving, and the box is reserved then. In the block plan, a booked import shows the hour of its slot (01 = 01:00–02:00).
- **Due marks**: a pink edge = due soon (truck slot within 30 min, or an export whose weight class the crane needs in its next 6 loads and none is on top elsewhere); red = a vehicle is waiting for it now (with where: queuing at the gate, at TP3…). Hover a stack for every box's due time; jobs show it too.
- **Crane's next loads**: the weight classes of the next load moves, e.g. H H H M M L.
- **Due out soon (housekeeping)**: boxes due soon that have boxes on top, most urgent first. Tap one to start digging it out, then tap where the top box goes. When no vehicle is waiting, the hint suggests it.
- The "yard left tidy" count now also counts a booked import under one collected later (or not booked yet).

### Radio, map signals, health strip and truck waves (impact proposal v2, part 2)
- **Radio**: the crane, tractors, hauliers, the gate, the trouble window and the planner call in when something waits too long ("STS1: Stood here a minute: waiting on a tractor", "HK54 HNS (Fenmoor Freight): Been sat at TP4 4 minutes, mate. RS1 (that's you)?"). Good runs get a call too ("10 moves straight, no waiting"). Each call escalates once at most, with cooldowns, so the radio never spams. In the yard stint only your own transfer points call.
- **Go there**: tap a call (on the map's ticker or in the panel's radio log) to centre the map on it, with a ring.
- **Map signals** in both views: a timer on the crane when it waits, timers on vehicles waiting at transfer points, "N on the public road" when the gate queue spills out, "window full" at the trouble window. Amber, then red and pulsing.
- **Terminal health** strip in the panel: gate queue, turn time, crane waiting, waiting at TPs, yard fill, each with the last 30 game minutes as a sparkline. Your role's gauges come first and are highlighted.
- **Truck wave** in the yard stint: arrivals triple for 15 minutes, 20 minutes into the shift, while the crane is busy. The planner warns you 5 minutes ahead: tidy up while it's quiet.

### Yard: jobs show what you've already ordered
- A job you've given orders for is dimmed with a green tag: "✓ ordered (→ A-01-1)" or "▶ doing it now", and moves to the bottom of the list.
- A collection you're digging out shows an amber tag: "digging ordered: 1 more to move", or "on top once dug out: tap its stack to hand it over" when only the hand-over is left.

### Yard operator: see your past self (impact proposal v2, part 1)
- **What cost you time**: when a vehicle waits because its box was buried, the yard console traces it: "T5 (loading STS1) waited 3.8 min at TP4 ← NWLU 100140 5 was under 1 box ← you put NWLU 100164 2 on it at 01:08". Tap a line to mark the stack.
- **Slot hints**: with a box in hand, stacks are outlined green (good slot) or amber (would bury a box). On for your first yard shift, then off; the "Slot hints" button switches them.
- **Block plan cues**: exports for the ship working now (orange) vs the next ship (striped); boxes you put down this shift are underlined in white.
- **Debrief**: the overall score now comes with a grade per area (yard: productivity, vehicle wait, rehandles, yard left tidy; gate: nothing wrong got through, hauliers served fairly, records right, gate speed), personal bests per scenario, and the yard's three biggest time losses with their causes.
- Blocked-box rule: an export for the next ship on one for this ship now counts as blocking.

### Two map views: site plan and schematic
- **Site plan · to scale**: the map the simulation runs on, now drawn as an aerial plan: concrete paving with slab joints, tarmac roads with painted edge lines and direction arrows, painted bays, quay edge with fenders and bollards, crane rails, the fence, grass outside, and shadows under containers, vehicles, the crane and the ship. Scale bar and north arrow in the corner.
- **Schematic · true lengths** (new): the same roads rearranged to fit the screen, in the original map's flat look (owner preferred it to a mimic-panel style). Every road is drawn at its real length (checked by a test; the worst is one 18 m junction drawn about 11 m long). The tractor loop is bent into an L: quay along the top, Block A running north–south beside the yard road, tractor pool under the quay, and the gate, trouble window and holding area along the bottom with the public road down the west edge. About 1.4× more zoom on the whole map on a desktop. On a wide map area (a phone) the diagram turns on its side, water on the left, about 1.2× more zoom.
- **Berth moved 50 m west** (bow at 100 m instead of 150 m along the quay) so every crane position sits on the straight part of the schematic's quay. Tractors drive the same loop, so cycle distances are unchanged; only where they wait under the crane moves.
- Switch with the chip at the top right of the map (bottom left on a phone) or the V key. The choice is remembered; the schematic is the default. Tap-for-info works in both.

### Camera photos and OCR misreads that make sense
- Every gate photo is different: night, floodlit, dawn or rain; floodlight glare, grime, mud, peeling paint, dents, a slightly angled truck, different box colours, number placement and size, and lock bars in slightly different places.
- The OCR misreads the character the photo makes hardest to read: one behind a lock bar, washed out by glare, under mud, flaking or dented. Letters can be misread now (N→M, W→V, L→I, U→J…), and so can the check digit.
- Trucks stop in slightly different spots, so the doors sit a little off-centre, nearer or further each time.
- Pick-up photos look back down the approach lane (lamp posts, often the next truck's headlights) instead of yard stacks the rear camera could not see.
- The decision review says why, e.g. "in the image, a door lock bar covers the 7th character (3)".
- The seal tag close-up varies too (angle, dirt, faded print, glare), and a wrong seal is usually a near miss: one digit changed or two digits swapped.

### Speed buttons
- The chosen game speed is always highlighted; while paused it shows dimmed with a dashed border.

### Playtest round 4
- **OCR misread + a second problem**: some drop-offs are misread *and* have another issue (seal, booking, VGM, appointment). It only shows once you correct the box number. "What should I do?" says "correct it first" without giving the rest away. Dev menu can send these; the guided shift includes one.
- **Correcting the box number hides Admit, Trouble ticket and Refuse** until you press Use this number or Cancel (no more misclicks).
- **Delivery vs collection**: coloured badge on the card (⬇ orange delivering an export / ⬆ blue collecting an import), coloured card edge and lane chips; pick-ups get a rear-camera photo of the empty trailer; on the map, collection trucks show a faint dashed blue slot where their box will go.
- **Title bar**: two halves. Over the map: title, build, play/speeds, clock. Over the console: role, time left, Debrief, scenario (picking one starts it), then Codex, Plain English, Menu, Dev. Step and +1 min moved to the dev menu (keys . and , still work).
- **Trouble window** is a fixed grid of six bays, so the card no longer jumps as bays fill.
- **Map**: tighter whole-map framing, and a **Big map** button that gives the map the whole screen.
- Trouble ticket and Refuse buttons start with a capital letter. Scroll bars match the dark UI.

### Seal is a by-eye check
- The card no longer reads the seal for you. It shows the booking's seal number; you compare it with the tag in the camera image. The summary says "System checks pass. Now check the seal by eye."
- The decision review still shows door seal vs booking seal side by side, so you can see what you missed.

### Playtest round 3 tweaks
- Dev menu on by default until v1.0 (`?dev=0` hides it). Per-tick invariant checks still need `?dev=1`.
- Tap outside to close: dev menu, map info pop-up, Menu, codex, reviews and the mid-shift debrief. The brief and the end-of-shift report stay until you choose.
- Role and time left moved to the title bar; the role panel starts with the console.
- Build tag is larger and brighter.
- End-of-shift report: "Admitted a truck that should have been stopped" (was "Admitted a problem").

### Type the box number yourself (C3)
- "Correct the box number" opens a box where you type the number from the camera image, as real remote clerks do. The check digit is checked as you type. Enter to use it, Escape to cancel.
- A typo is yours: it stays on the card, the booking lookup finds nothing for a wrong number, and admitting it is an inventory error ("Admitted with a wrong box number (typed)").
- Bots and old saves still use the one-tap correction (a FIX command without a number).

### Playtest round 2: map, screen layout, gate card, guided first shift
- **New layout**: the gate, trouble window (now 6 bays) and a new 4-bay holding area sit south of the yard, so the whole terminal fits the screen. A decided truck stays in its lane until there is room ahead, and the lane says so ("admitted, waiting for space…"). The trouble-window clock starts when the truck reaches a bay.
- **Map**: opens on the whole terminal; **+ / − / Whole map / My area** buttons; can't zoom or pan off into empty space; gentler trackpad zoom; labels stay readable; rings on held-up vehicles (amber 30 s, red 2 min); **tap a truck, tractor, crane, reach stacker, stack or bay** for a plain-words pop-up.
- **Shift screen**: the console is the main area with larger text; the card stands out; rare controls are under **Menu**; phones get a **Map: on/off** button. The card no longer redraws while you read it (text can be selected).
- **Gate card**: "From the gate camera" (box number and size/type by OCR, seal from the image) and "From the system" (booking ref, ship, weight, appointment). Plain words first, the term in brackets ("No booking from the line (COPARN)"). Appointment is a check line. Seal says "can't check: no booking" when there is none. Each problem is explained the first time you meet it in a shift.
- **Verdicts** name the truck: "Admitted a truck whose box has a customs hold".
- **Guided first shift** (new scenario and rung): quieter, problems one at a time in a teaching order, Plain English on.
- **Dev menu** (`?dev=1`): send 1 or 5 trucks, or a truck with a chosen problem.

### Build tag and Plain English button
- Top bar shows the build (`main@<commit>` on the live site, `<branch>@<commit>` on previews) so you can tell which version is loaded.
- **Plain English** on/off button in the top bar (no dev link needed).

### Camera image, card screenshots, double-tap guard, tap-outside to close (playtest feedback)
- The door camera is now a picture (canvas → PNG): painted box number with boxed check digit, ISO type code, and a close-up of the bolt seal tag. Not text fields.
- The whole clerk card is frozen as an image when it first appears and again at the moment you decide. The review shows those screenshots (this browser session only; not in saves).
- **Bug fixed**: after a decision the card jumps to the next truck; a quick second tap (or a phone double-tap) decided that next truck unseen. Decisions are now ignored for 1 s after the card changes by itself, with a "New truck on the card" notice and a highlight.
- Pop-ups close when you tap outside them, or press Escape (brief → start the shift; debrief → back to work).

### Gate card UX pass + plain-English helper (playtest feedback)
- Gate card: one-line summary at the top ("✓ All checks pass", "✗ 1 problem: seal", or "⚠ OCR read fails its check digit…").
- Every check shows ✓/✗. Seal shows door vs booking side by side with match/different.
- An OCR misread no longer shows false failures: booking, VGM and seal read "? can't check yet" until the read is fixed.
- Only reasons that fit the visit are offered (drop-off: seal / no booking / no VGM / no appointment; pick-up: terminal hold / customs / line / not available / no appointment).
- Dev: **Plain-English helper** (`?plain=1` or dev menu): everyday explanations under every line at the gate and in the yard, in the brief, and a "What should I do?" button at the gate.
- Fixed: playtest note wrongly said "heavy exports low"; the game (and domain doc) says heavy exports on top.

### Gate decision review (playtest feedback)
- Wrong decisions in "Your last decisions" and in the debrief's mistakes list have a **Review** button. It opens a pop-up showing the card exactly as you saw it, each check to make (camera vs OCR, check digit, booking, VGM, door seal vs booking seal, holds, VBS slot) with ✓/✗, what you chose, the right call and why.
- When the reason you chose can't apply to that visit (e.g. a seal ticket on an import pick-up), the review says so.
- The game pauses while the review is open (from the console) and resumes when you close it.

### Phase 1: Act I stints (gate clerk, yard operator)
- Landside: public road, two-lane in-gate with OCR and door camera, four-bay trouble window, yard line, one out-gate. Road trucks with VBS slots, drop-offs and pick-ups, dry runs, CODECO and EIR events.
- Gate cases: clean, OCR misread (check digit fails), seal mismatch, no booking, no VGM, no appointment, customs / line / terminal hold, box not available.
- Gate clerk stint (`gate-stint`): pick a lane, read the card, Admit / Trouble ticket / Refuse with a reason. Wrong admits of held boxes are penalised and explained.
- Yard operator stint (`yard-stint`): drive RS1 by hand. Pick a job, tap a stack in the block plan; rehandles cost visible time. Undo, hint, tip.
- Reach stacker orders (take / give / shift) shared by player and automation; trucks and tractors share the transfer points.
- Stint flow: brief, warm-up, 60 game-minutes (~12 min at ×5), debrief with real KPI names, score and grade (A-022), codex links.
- Codex v1: 34 terms in five groups, reachable from the top bar and every underlined word.
- Dev: rungs Gate and Yard built; fixtures `gate-mid`, `yard-mid`; good/careless bots; harness runs both stints 8 h × 3 seeds.
- Invariants: wait-for chain deadlock check (a queue behind a vehicle at its stop is legitimate; a cycle or a wait behind a free vehicle is a bug).
- Input: buttons react on pointer down/up, so live panel updates never eat a tap.

### Foundations (before Phase 1)
- Game loop with a command log; saves = scenario + seed + commands, replayed. Schema v1 with a migration chain.
- Auto-save to localStorage (every 30 s and on tab hide); JSON export/import; resume on load.
- Input → action layer: buttons, keyboard and touch (drag pan, pinch zoom) trigger the same actions.
- Dev menu (`?dev=1`): jump to rung (stubs), preset fixtures, time 1/4/16× + step, grant stubs, overlays (paths, reservations, vehicle states), copy state. Invariants every tick in dev mode.
- Phone layout (world on top, panel below, large buttons).
- Headless harness: 3 scenarios × 3 seeds × 8 h with invariants every tick, in `npm run check`.
- CI: checks on every push; Pages deploys main plus per-branch previews at `/preview/<slug>/`.
- Docs: CLAUDE.md rewritten (lasting rules); new platforms, testing, decisions and progress docs; brief §10 points to platforms.md.

### Phase 0: simulation core + debug view
- Headless deterministic sim (seeded RNG, 0.5 s fixed tick, commands only): clock, events, ISO 6346 containers with check digits.
- Lane graph with block-signalling space reservation: tractors cannot overlap or gridlock by construction; junctions reserved through; holding area keeps tractors in crane order.
- One berth, STS crane cycle from real motions (gantry, trolley, hoist, spotting, twistlocks), hatch covers to the apron, deck/hold order per bay.
- Reach-stacker block (A-01..16, 3 rows, 4/4/3 tiers), digging/rehandles, two-zone or one-machine yard.
- Feeder call lifecycle: approach, all fast, unlashing, work, lashing, departure; MOVINS/COPRAR and COARRI events.
- KPIs: GCR, BMPH, crane waiting for tractors/yard, rehandles, reach stacker utilisation.
- Debug view: world, WI list, tractors, reach stackers, event log, term hovers, play/pause/step/speeds, hold-crane command.
- Tests: ISO 6346, RNG, traffic stress, crane own cycle 25–35/h, starvation, determinism, fuzz; soak 20 seeds × 7 days + stress, invariants every tick.
- GitHub Pages workflow for playtest builds from `main`.
- Docs: hybrid git workflow (session branch → `main` when checks pass; tag playtest builds).
- Docs: storage (terminal) vs demurrage/detention (line) fixed in domain §8.4 and economy spec.
- Docs: Marine Insight [18] claims tagged "secondary source, verify"; original sources added where found.
- Docs: Phase 0 now uses two reach stackers by default, a one-reach-stacker starvation scenario, and tests the STS cycle with instant supply.
- ASSUMPTIONS: A-001 to A-004 (reach stacker rate, MHCs, storage vs demurrage, secondary sources).
- Project set up: design docs, working agreement, empty assumptions log and backlog.
