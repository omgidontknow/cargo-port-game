# Assumptions log

Every SIMPLIFIED or INVENTED mechanic, plus any REAL claim not covered by `docs/02_DOMAIN_REFERENCE.md`. Format in `docs/06_REALISM_PROTOCOL.md` §2.

## A-001 Reach stacker handling rate
Tag: SIMPLIFIED
Real world: Reach stackers are far slower than STS cranes. A container-handling-equipment planning document gives ~15 moves/h as a target for lift trucks (incl. reach stackers) as the primary system at a small terminal, noting sustained averages of 6–8 moves/h are more common in normal operation. An intermodal study used ~3 min/move (stacking ~15/h, rail ~25/h, truck ~10/h). A comparison deck lists ~20/h. My earlier "15–25/h" guess was at the optimistic end.
Game: rate is not set directly. It emerges from the reach stacker's motions (drive, lift/lower, lock/unlock) in data; tuned so a short-travel tractor-to-stack move takes ~2.5–4 min (≈15–24/h peak), with lower sustained rates once travel and digging are included.
Why: one reach stacker cannot keep a 25–35 moves/h STS crane busy; two roughly can. This is the starvation lesson (misconception §13.5).
Source: "Container Lift Trucks" overview (scribd.com/document/276146537); intermodal study figures reported by smartloadinghub.com; equipment comparison deck (slideshare.net/AhmedTohamy16/container-terminal-handling-equipment). All secondary.
Confidence: medium-low (no primary measured study found yet)
Status: needs-review

## A-002 Mobile harbour cranes at small terminals
Tag: REAL (note only; not modelled in Phase 0)
Real world: Small terminals that use reach stackers in the yard often work ships with mobile harbour cranes (MHCs) rather than STS cranes, at lower rates than STS. Manufacturers quote maxima (e.g. Liebherr's LPS 420 E portal crane, a related design, up to 30 cycles/h); typical sustained MHC container rates are lower and operator-dependent.
Game: Coldharbour starts with one STS crane (per build plan). MHCs are a candidate later equipment option with a lower cycle rate.
Source: liebherr.com (LPS 420 E product page; MHC pages). No independent MHC moves/h figure found yet.
Confidence: low (unverified typical rate)
Status: open

## A-003 Storage vs demurrage
Tag: REAL
Real world: After free time the terminal charges storage; demurrage is the shipping line's charge for its container (in terminal), detention the line's charge outside. Some US terminals call their storage charge "demurrage".
Game: the economy pays the player storage only. Codex explains all three terms and the US usage.
Source: domain §8.4; [32], [35]
Confidence: high
Status: verified

## A-004 Secondary-source claims from Marine Insight [18]
Tag: REAL (secondary source, verify)
Real world: 2008 rehandle simulation (~2 extra moves per pick from a full 21-box bay); Long Beach free-time cut (2005); DG location/quantity records.
Game: used only as tuning context and codex notes.
Source: [18]; originals found for Long Beach [35]; candidates for the others [36], [37], not yet confirmed.
Confidence: medium
Status: needs-review

## A-005 Traffic by space reservation on a lane graph
Tag: SIMPLIFIED
Real world: Automated terminals (AGVs) use traffic control that reserves space ahead of each vehicle. Manned tractors drive under site rules (one-way systems, speed limits, give way) without formal reservations.
Game: every vehicle (manned or not) drives on directed lanes cut into cells and may only enter cells it has reserved. Junction boxes are reserved through (box + enough space to clear it). Overlap is impossible by construction (docs/07 §2).
Why: quality bar: no ghosting, no gridlock. Looks like disciplined manned driving.
Source: docs/07 §2
Confidence: high (as a design choice)
Status: verified

## A-006 Reach stacker geometry
Tag: SIMPLIFIED
Real world: Reach stackers drive freely around the yard, turn 90° to face a stack, and reach up to 3 rows deep (lower stacking height in rows 2–3).
Game: each reach stacker works its own zone of block A and moves along an aisle (1D); turning and approach are a timed "maneuver". Stacking limit 4/4/3 tiers by row. The boom reaching over row 1 is not blocked by row-1 height.
Why: keeps two machines from ever overlapping; time cost of maneuvering preserved.
Source: manufacturer load charts (approx.), A-001
Confidence: medium
Status: open

## A-007 STS crane cycle
Tag: SIMPLIFIED
Real world: a cycle is trolley + hoist motions (often combined), spotting into cell guides, twistlock lock/unlock, landing on the chassis; deck boxes need their cones handled on the quay.
Game: motions are sequential with trapezoid speed profiles (gantry 0.75 m/s, trolley 3 m/s, hoist 1.25/2.5 m/s loaded/empty), plus spotting and lock times with an operator-skill spread. Cone handling is folded into the landing time. With boxes supplied instantly the crane's own rate is ~28–29 moves/h (target 25–35, domain §4).
Why: GCR emerges from motions, not a hard-coded number (docs/06 §4).
Source: domain §4; equipment.json
Confidence: medium
Status: open

## A-008 Bay work order and hatch covers
Tag: SIMPLIFIED
Real world: per bay: discharge deck → hatch cover off → discharge hold → load hold → hatch cover on → load deck (domain §6.3). Bays often have 2–3 hatch cover panels; row order varies by driver and plan.
Game: that order per bay; one hatch cover per 40' bay; discharge top tier down across rows, load bottom tier up. Hatch covers are landed on a dedicated apron strip between the crane legs (real terminals also use the backreach or other hatches).
Source: domain §6.3
Confidence: medium
Status: open

## A-009 Load list by category (pre-stow)
Tag: SIMPLIFIED
Real world: the line's central planner pre-stows by category (POD, size, weight class…); the terminal vessel planner assigns actual boxes and sequence (domain §2, §13.1).
Game: each load slot has a weight-class category (heavy low). The actual box is chosen by the dispatcher (TOS) when a tractor is sent: the most accessible box of that class.
Source: domain §2, §6.5
Confidence: medium
Status: open

## A-010 Crane sequence and tractor order (holding area)
Tag: SIMPLIFIED
Real world: cranes work a planned sequence; tractors queue under the crane; drivers and foremen swap jobs when a tractor is late; STS cranes usually have several lanes under the portal.
Game: the crane works its work-instruction list strictly in order; tractors must arrive in that order. Tractors that are early wait in a holding area (pool) and are released one by one. One crane lane.
Why: makes the crane queue deadlock-free by construction; visible cost of strict order = more waiting.
Confidence: medium
Status: open (more lanes and sequence flexibility are backlog items)

## A-011 Vessel call timings
Tag: INVENTED (placeholders)
Real world: pilotage/berthing, unlashing, lashing and departure all take time and vary (domain §6.1).
Game: approach 15 min, unlashing 10 min before the first move, lashing and paperwork 20 min after the last, departure 12 min.
Confidence: low (unverified)
Status: needs-review

## A-012 All boxes 40', all treated as 8'6" high
Tag: SIMPLIFIED
Real world: 20' and 40' boxes, standard (8'6") and high-cube (9'6") heights; 20' bays and twin lifts.
Game: Phase 0 used 40' boxes only. Since step A (2026-12-15), ships have mixed 20' and 40' bays and the yard holds both (a load takes a box of its bay's length); still no twin lifts, and every box counts as 8'6": stacking height counts tiers, not metres.
Confidence: high (known simplification)
Status: open (updated 2026-12-20: 20' boxes exist; heights and twin lifts still simplified)

## A-013 Fictional owner codes
Tag: INVENTED
Real world: owner codes are registered with the BIC.
Game: fictional lines Northwind Lines (NWLU), Tidewater Feeders (TDWU), Kestrel Shipping (KSTU). These codes may coincide with real BIC registrations; not checked.
Confidence: low (unverified)
Status: open

## A-014 Automatic dispatch and yard slot choice in Phase 0
Tag: SIMPLIFIED
Real world: a TOS dispatches work instructions to tractors and yard machines; yard planners set stacking rules.
Game: Phase 0 dispatches tractors automatically in crane order (nearest free tractor) and reach stackers serve the lowest crane order first. Yard slot choice is a heuristic: avoid burying boxes due out, stay near the transfer point, keep stacks low. The player takes over slot choice in Phase 1 and tractor dispatch in Phase 2.
Confidence: medium
Update 2026-12-20: superseded in detail by `docs/plans/TRACTOR_RULES.md` (which crane is served, which tractor) and `docs/plans/YARD_RULES.md` (which box, which TP, where a box is set down), both frozen with tests.
Status: open

## A-015 GCR definition
Tag: REAL (definition choice)
Real world: definitions differ; "moves" may include hatch covers and restows; "hours" may exclude breaks (domain §4).
Game: GCR = container moves (hatch covers excluded) ÷ hours from first to last move, all delays included. BMPH = moves ÷ hours from all fast to departure.
Source: domain §4, §12
Confidence: high
Status: verified

## A-016 Soak harness: transhipment loop
Tag: INVENTED (test harness only)
Real world: transhipment (ship → yard → ship) is real (domain §1), but not as a closed loop.
Game: the soak scenario has back-to-back calls where each ship's discharge is the next ship's load, so the yard stays in steady state for multi-day tests. Not a gameplay mode.
Confidence: high
Status: verified

## A-017 Trucks: size, speed and arrivals
Tag: SIMPLIFIED
Real world: road tractor + 40' chassis is about 16.5–17.5 m long and up to 2.55 m wide (EU/UK limit). Arrivals follow appointment slots plus walk-ins, peaking by time of day.
Game: every truck is 17.5 × 2.55 m with one speed profile. Arrivals are Poisson at a fixed rate per scenario (30/h gate stint, 14/h yard stint). No time-of-day peaks yet.
Confidence: medium
Status: open

## A-018 Coldharbour gate layout and policy
Tag: SIMPLIFIED / INVENTED (layout)
Real world: gates have several in-lanes, a trouble window/parking, and several out-lanes. Many terminals refuse trucks without a VBS appointment; others take walk-ins in spare slots.
Game: the landside sits south of the yard: two in-gate lanes with a remote clerk (camera + OCR), a six-bay trouble window, a four-bay holding area before the yard, one out-gate lane. A decided truck keeps its gate lane (or trouble bay) until there is space ahead; the trouble-window clock starts when the truck reaches a bay. Distances are kept realistic; the geographic arrangement is compacted to fit the screen (INVENTED layout). **Coldharbour policy: no appointment = refused** (INVENTED house rule, flagged as such in the codex). Import boxes become available as soon as they are discharged (real: often the next shift or business day). The clerk checks the seal from the door camera.
Source: ABB OCR gate and remote clerk: https://www.abb.com/gb/en/industries/ports/solutions/ocr-systems/gate-solutions; https://www.worldcargonews.com/automation/2024/04/what-does-gate-automation-look-like-for-the-people-involved/
Confidence: medium
Status: open

## A-019 Gate: expected handling of each problem
Tag: SIMPLIFIED
Real world (domain §8): holds (customs, line) stop a pick-up at the gate; missing VGM means no gate-in ("No VGM, no load", SOLAS); seal discrepancies, missing bookings and unpaid terminal charges go to the trouble window; an OCR misread is corrected by the clerk; a pick-up for a box that is not in the yard is a **dry run**.
Game: admit = clean or OCR-corrected; trouble ticket = seal, no booking, no VGM, terminal hold; refuse = customs hold, line hold, no appointment, box not available. Some real terminals refuse no-VGM trucks outright rather than ticket them.
Source: domain §8.1–8.3; Maersk SOLAS VGM: https://eascpcd.maersk.com/news/articles/2020/04/22/solas-vgm-requirement; Hapag-Lloyd terminal VGM: https://www.hapag-lloyd.com/fr/services-information/cargo-fleet/vgm/terminal-vgm.html; EIR: https://www.portcast.io/glossary/eir-equipment-interchange-receipt; dry run: https://www.wearewarp.com/glossary/dry-run
Confidence: medium
Status: open

## A-020 Trouble window: times and outcomes
Tag: INVENTED (numbers), REAL (that tickets cost a lot of time)
Real world: PierPass reports trouble tickets on roughly 5% of LA/LB transactions; top causes are booking/release and documentation problems; each costs tens of minutes.
Game: seal 20–45 min then admit; no booking 20–50 min, 70% admitted; no VGM 15–40 min then admit; terminal hold 10–25 min (paid) then admit; a needless ticket (clean truck) 10–20 min then admit; a ticket for a refusable case 10–20 min then refuse. Automatic clerk decides in 60–150 s (+40 s for an OCR fix).
Source: PierPass trouble tickets report: https://www.pierpass.org/resources/trouble-tickets-report-3/; https://www.pierpass.org/news/trouble-tickets-terminal-example/; ABB remote clerk (transaction ~10 → 2.5 min): https://new.abb.com/news/detail/130845/transforming-terminal-operations-by-embracing-technology
Confidence: low
Status: open

## A-021 Stint problem mix
Tag: INVENTED
Real world: ~5% of gate transactions have a problem (PierPass).
Game: the 'normal' mix is ~5% problems. The gate stint uses a deliberately bad night (~48% problems) so every case shows up in 15 minutes of play. The brief says so.
Confidence: high (it is a game choice)
Status: open

## A-022 Stint score and grade
Tag: INVENTED
Real world: terminals judge clerks and operators on KPIs (turn time, errors, moves/h, rehandles), not a 0–100 score.
Game: score = 100 − penalties, graded A–E. Gate: wrong admit 15, held box released 10, inventory error 10, wrong refusal 6, needless ticket 4, slow-but-safe 2, wrong reason 2, slow gate (avg − 2 min) × 4/min; cap 40 per group. Yard: rehandles 1.5 each (cap 30), truck wait over 4 min × 3/min, productivity under 12 moves/h × 3, blocked boxes added × 1 (cap 20). The debrief shows the real KPIs next to the score.
Update 2026-12-14 (owner): the overall total stays, shown with a grade per dimension, each graded from the share of its own penalty cap kept. Gate: nothing wrong got through (wrong admits, held boxes released; cap 30), hauliers served fairly (wrong refusals, needless tickets, slow-but-safe; 24), records right (inventory, wrong reason; 20), gate speed (40). Yard: productivity (30), vehicle wait (30), rehandles (30), yard left tidy (20). Personal bests (total and each dimension) are kept per scenario in the browser.
Confidence: high (it is a game choice)
Status: open

## A-023 Blocked-box metric
Tag: INVENTED
Real world: yard planners watch "digging" risk informally, or via TOS stacking rules.
Game: a box counts as blocked when a box due out later sits on top of it, or an import sits on an export (imports leave by truck at unknown times). Exports leave by ship order first (this ship before the next), then heavy before medium before light. The debrief compares the count at stint start and end. The yard's slot hints (A-030) use the same rule.
Confidence: medium
Status: open

## A-024 Automatic reach stacker priority
Tag: INVENTED
Real world: TOS job priority rules vary by terminal; waterside work usually comes first to protect crane productivity.
Game: the automatic driver serves waterside jobs (crane order) first; a truck waiting more than 15 min jumps the queue. In the yard stint the player sets the order manually.
Confidence: medium
Status: open

## A-025 Guided first shift: teaching order
Tag: INVENTED
Real world: new gate clerks learn on the job, usually shadowing an experienced clerk.
Game: the first gate shift is quieter (15 trucks/h) and, once the player takes over, problems arrive in a fixed teaching order (clean trucks first, then one new problem at a time), then the normal mix. Plain-English explanations are on; each problem is explained the first time it appears in a shift.

## A-026 Gate card: what the camera reads
Tag: SIMPLIFIED
Real world: OCR portals read the container number and ISO size/type, and usually the truck plate; seal numbers are often checked by the clerk from the image rather than read by OCR (practice varies; unverified detail).
Game: the card groups "From the gate camera" (box number and size/type by OCR; the seal is checked by the clerk's eye: the card shows only the booking's seal number to compare with the tag in the image) and "From the system" (booking ref, weight/VGM, appointment, holds). Only the box number can be misread for now (C2 awaiting the owner); see A-028 for how. The clerk types the correction from the image (REAL practice for remote clerks).

## A-027 OCR misread combined with a second problem
Tag: SIMPLIFIED
Real world: OCR misreads and document problems are independent, so both can happen on one visit; the clerk fixes the read first, then the lookups run.
Game: on a bad night 20% of drop-offs with a document problem are also misread (3% on a normal day). INVENTED rates.

## A-028 Gate camera conditions drive OCR misreads
Tag: SIMPLIFIED
Real world: OCR portals misread characters that are hidden or degraded in the image: door locking bars in front of the number, glare from floodlights, dirt, peeling paint, dents, rain, night lighting and an angled truck. ISO 6346 grammar (4 letters, 6 digits, check digit) lets engines confuse letter for letter and digit for digit; a single wrong character fails the check digit. Engines report a confidence per character (detail of real scores unverified).
Game: the sim picks each truck's camera conditions (seeded): light (night, floodlit, dawn, rain), glare, grime and mud, peeling paint, a dent, skew, where the lock bars sit (door make) and where and how large the number is painted, and the seal tag's state (angle, dirt, fading, glare). The photo is drawn from them. Each character gets a simulated confidence from what covers it; on a misread truck a visible cause is placed on one character (letters about 40%, the check digit sometimes) and the OCR swaps the least legible character for a look-alike that breaks the check digit. INVENTED: the confidence numbers and rates. Not a real OCR engine run on the picture. Seal discrepancies are now mostly near misses (one digit changed 50%, two digits swapped 25%, a different seal 25%; INVENTED split). Every cause leaves the character readable by eye.
Confidence: medium
Status: open

## A-029 Schematic map: true lengths, moved positions
Tag: SIMPLIFIED
Real world: control-room and ATC ground displays are schematic but keep distances where it matters.
Game: the schematic draws every road at its real length (a few short junction connectors are off by up to ~11 m, listed in decisions.md) but moves and turns areas to fit the screen; the site plan is the to-scale map. The berth position (bow 100 m along the quay) is INVENTED for the fictional terminal and was chosen so the crane works on the diagram's straight quay.
Confidence: high
Status: open

## A-030 Yard slot hints and causal traces
Tag: INVENTED (aids), REAL (the cause they show)
Real world: a TOS suggests or enforces yard slots from stacking rules; nobody traces a rehandle back to the clerk or driver who caused it in real time, though planners do this informally afterwards.
Game: with a box in hand, each stack in your bays is outlined green (landing it buries nothing, by the A-023 rule) or amber (it would bury a box). On for the first yard shift, then off; switchable. When a vehicle gets a box that had to be dug out, the console and debrief show a trace: the vehicle and its wait, the buried box, and who put each box on top and when ("you", "already there when your shift began", or the other machine). The wait counted is the whole time the vehicle stood at the transfer point, not only the digging.
Confidence: high (game aids)
Status: open

## A-031 Radio calls, map signals, health strip and truck waves
Tag: INVENTED (thresholds, wording, wave size and timing), SIMPLIFIED (wave arrivals), REAL (the situations)
Real world: terminals run on radio: crane drivers, tractor and truck drivers and the control room call in when they wait. Truck appointment systems (VBS) show booked peaks ahead (domain [21]); planners use quiet periods for housekeeping (domain [19]); yard congestion backs up the gate and drivers lose money while idle (domain §11). Gate queues reaching public roads: widely reported, **unverified** in our sources.
Game: a read-only observer in the sim makes calls with cooldowns: crane waiting ≥45 s (warn) / 3 min (bad); 10/20/30/50 crane moves without a 20 s wait (good); a tractor at a transfer point ≥90 s / 4 min past a normal hand-over, only while the crane is waiting; a truck at a TP ≥4 / 10 min past normal (since 2026-12-20, BACKLOG #57: the normal hand-over per kind of visit is learnt from the reach stacker's own work time for each vehicle, priors 85 s tractor drop, 210 s tractor pick-up, 90 s truck drop, 240 s truck pick-up; a TP timer on the map shows from normal + max(30 s, 25%), amber 1 min (trucks 3.5) and red 2.5 min (trucks 7.5) after that); any truck queued outside the fence for 20 s, and 4 or more; the trouble window full for 30 s; a truck 35 min since joining the queue; the planner 5 min before a wave. In a yard stint only the player's zone's transfer points call. Health samples every game minute (gate queue, trucks outside, turn time over the last 30 min, % of the minute the crane waited, vehicles waiting at TPs, yard fill). Tile colours: amber/red from queue 3/6, turn 30/45 min, crane waiting 25/50%, TP waits 1.5/3, yard fill 80/90%. Since 2026-12-15 the tiles sit in the terminal bar over the map, with a Ship tile showing crane moves over the last 15 minutes as moves per hour (a rolling GCR; real GCR is usually reported per call or shift, so the window is SIMPLIFIED, chosen so the number responds to play). Yard stint wave: 3× truck arrivals from 52 to 67 min (20-35 min into the stint); arrivals stay exponential, the gap drawn at the rate in force when the previous truck arrived.
Confidence: medium (situations), low (numbers)
Status: open

## A-032 Truck bookings ahead, due-out cues and housekeeping list
Tag: REAL (appointments known ahead; load sequence by weight class), SIMPLIFIED (lead times, one-hour windows, trucks arrive within their window), INVENTED (the "soon" thresholds, the cues)
Real world: in a vehicle booking system a haulier books a slot for a named box (domain §8.1 [21]), so the terminal knows which imports leave in which window, often hours ahead. Pre-stow plans load slots by weight class, so the yard knows which classes the crane needs next (domain §7.1). Housekeeping in quiet periods is standard (domain [19]).
Game: yard stint only (gate stints keep trucks deciding on arrival). Each visit is booked 20–90 min (uniform) before it arrives; a collection reserves its box at booking. Windows are one hour. "Soon" = slot starting within 30 min, or an export whose class is in the crane's next 6 loads when not enough boxes of that class are on top anywhere. "Now" = its truck has arrived (any state) or the box is bound to a load. Blocking rule (A-023) extended: a booked import under an unbooked one, or under one booked for a later window, is blocked. Bookings made late in a shift can raise the blocked count without the player's fault (accepted: they are visible 20+ min ahead).
Confidence: medium
Status: open

## A-033 Yard queue between the ship crane and the yard
Tag: REAL (tractors leave the crane and queue for the yard), SIMPLIFIED (one first-come-first-served queue, the crane waits only once it is full), INVENTED (where it is and its size: a buffer of 4 side-by-side bays, 24 m long, with a through lane, on the road from the quay to the yard just past the east end of the crane rail; 8 m merge boxes either end)
Real world: the quay crane does not wait for a specific yard slot; the terminal operating system gives the box a yard position and the tractor drives off and queues at the block. Research models of the quay–yard interface give the stack and the crane buffer lanes where vehicles wait (search leads, not read in full: core.ac.uk 48624641; US patent 6652211). Unverified for Coldharbour's kind of terminal.
Game: when the crane is about to land a box and no transfer point is free (or others are already queued), the tractor takes a place in the yard queue, leaves the crane and parks in a free buffer bay, off the crane lanes, so cranes can travel and park over the whole rail. The head takes the next free TP in any zone (the queue is served before new export pickups). Up to 4 queue; then the crane waits ("yard queue full"). Traffic not queuing passes the bays on the through lane. A tractor still driving into its bay when a TP frees parks first, then goes on. With 5–6 tractors in today's scenarios the queue rarely passes 2: the crane then waits for tractors instead.
Confidence: medium
Status: open

## A-034 Shift manager demo (two berths, one rail)
Tag: REAL (cranes on one rail can't pass; tide-bound sailings; anchoring for a berth; the shift manager moves cranes and gangs), SIMPLIFIED (interchangeable gangs; contiguous bay blocks per crane; one yard block per ship; pooled tractors with a 1.6× share for a favoured berth, never more than a crane can use), INVENTED (every time and size: 110 s a move, 4 min boom up/down, 25 s per bay of gantry, 15 min gang walk, 45 min overtime call-out with a 4 h minimum, 20 min last box to lines off, 30 min to berth the next ship, the 7% forecast allowance for tractors bunching, the night's events and their ranges)
Real world: cranes share the quay rail and must keep apart; moving one between berths is routine and costs some minutes with the boom raised. Overtime call-outs with minimum paid hours are common in port labour agreements, but the terms vary by port: unverified for Coldharbour. Semi-diurnal tides come about every 12 h 25 min. A deep-draught or tide-bound ship can only use a window around high water; the game models only its closing time ("off by"), and the next window ~12 h 25 min later. Ships don't need a set share of cargo loaded to sail: the line and master can sail short (leave exports behind for the next call). Only Kestrel is tide-bound: the Star's draught clearing the channel at any tide is INVENTED; the tide is drawn on both berths, faint on the Star's. Modelled as the line's stated rule: sail short at the tide if every import is off and ≤20 exports are left (INVENTED numbers; unverified as practice; general industry knowledge, no source cited).
Game: branch preview only (`demos/berths/`), to test the shift-manager seat before it's planned into the game.
Confidence: medium for the shape, low for every number
Status: open

## A-035 Several ship cranes on one rail (step A)
Tag: REAL (cranes share one rail and can't pass; each works a contiguous run of bays; work goes in bay order; a broken crane blocks its neighbours; the long crane sets the finish), SIMPLIFIED (a crane books the whole stretch of rail to where it is going before it moves, so cranes heading the same way go one after another instead of in convoy: BACKLOG #26; one tractor lane per crane under the portal; a crane reserves the whole bay position it works plus its sweep; cranes keep 20 m apart centre to centre, portal drawn 19 m wide; any bay not started can go to any crane at any point in its order (owner, 2026-12-16); the only order refused is one where two neighbouring cranes could end up each waiting for the other for good (a real planner wouldn't issue it; the check assumes any timing: SIMPLIFIED); a breakdown starts between moves, never mid-lift; a 20 ft box takes a whole yard slot), INVENTED (4 m lane pitch; favour weight 1.6 for the long crane in a pooled fleet; tractor need estimate = round trip ÷ crane cycle, cap = need + 2 while other cranes are short; the engineer's repair guess is ±30%; the Feeder 700 ship and its cargo; the 4-zone yard with one transfer point per zone)
Real world: quay cranes on a common rail keep a safety distance (typically a bay or two; terminal-specific, unverified for Coldharbour). Crane splits by bay are planned so cranes finish together; the crane that finishes last is the "long crane" (the game uses its forecast finish, BACKLOG #46). Pooled versus dedicated (gang) tractor allocation both exist in practice.
Game: test scenarios "Three-crane feeder (watch)", "Crowded rail", "Breakdown"; dev menu "Cranes and tractors (step A)". The yard queue sits in a buffer off the quay, clear of the crane rail (A-033). The yard's next-loads list interleaves the working cranes' lists one move each (SIMPLIFIED: cranes taken as working at the same pace); a broken crane's loads drop out until it's repaired.
Confidence: medium for the shape, low for every number
Status: open

## A-036 Crane split, planner's forecast and the berth supervisor (step B)
Tag: REAL (a shift or operations controller re-splits the ship between cranes live after a breakdown or a crane joining; planners estimate with standard times per kind of move; a berth window gives the time the last box must be done), SIMPLIFIED (the split is a best contiguous west-to-east run per crane by expected time; standard times per kind of move (deck/hold discharge, deck/hold load, hatch cover) learnt as running means from finished moves, plus each crane's recent pace; a move is the crane's own cycle plus a wait for tractors and the yard, learnt per crane working and scaled by the cranes working at that point of the forecast (as cranes finish or break down, waits shrink; its own cycle doesn't), and a crane with fixed tractors keeps them while broken down; rail waits are left out of standard times (the forecast models gantry and breakdowns itself); the forecast shown assumes the supervisor's next re-split, when a crane joins or a broken crane is back, and keeps the re-split it expected unless a fresh one is 5 min better; the planner re-forecasts with the latest standard times every 10 min and on a breakdown, repair or join, and in between the forecast moves only with work done; a bay handed to a started crane west of where it is working goes to the end of its run, and it comes back west for it; a bay right next to the one its crane is working can move (the cranes then wait for each other on the rail, REAL: crane interference), and the forecast includes those waits), INVENTED (waits taken as proportional to the cranes working; prior wait per move per crane working; 15% allowance on every estimate (none for a ship worked by one crane, since 2026-12-20, BACKLOG #55); the prior standard time counts as 10 moves; the ± shown on the forecast is 25% of the time left, at least 10 min, tuned so the forecast an hour out is not optimistic; supervisor thresholds: re-split only if it brings the last box 5 min forward, drift check every 15 min, 10 min hold-off after a re-split, drift = long crane 10 min behind the next; berth windows 5 h 15 min (3 h 45 min on the crowded rail) after work starts, set from measured runs; the "Uneven ship" cargo, all hold work at the west end and all deck at the east)
Real world: crane split and sequence planning is a vessel planner's job; on the night the controller moves bays between cranes. Exact rules and thresholds vary by terminal (unverified for Coldharbour).
Game: crane lanes in the panel (several cranes), Ship tile "last box ~hh:mm · by hh:mm", Supervisor calls on the radio, drag or tap a bay to the next crane ("Your split", Hand back). Forecast an hour out over 60 test runs (R6): median error 7.5 min, 78% within 15 min (82% on seeds 21–40), mean 5 min optimistic; 1–4 h out, 90% of forecasts land inside the ± shown (hours out around a breakdown it can be an hour off). The supervisor's split ties step A's even split on the test ships (within 2 min).
Confidence: medium for the shape, low for every number
Update 2026-12-20 (forecast review): one-crane ships use the same stored forecast and 10-minute re-forecast (R1); the ± band (25% of the time left, 5 min steps, at least 10 min; INVENTED) now lives on the sim side and is shared by the screen and the gate (FC13).
Status: open

## A-045 Player crane and tractor controls (step C, C1)
Tag: REAL (controllers call extra cranes, stand gangs down, feed the long crane first, and run pooled or dedicated tractors; a gang is paid for the whole shift), SIMPLIFIED (feed first is the pooled favour, weight 1.6 with the need + 1 soft cap, TR3 (b); a called crane joins at once, with no travel or call-out notice; a released crane parks where it is; gang cost counted as shifts, plus hours and idle hours as measures; fixed tractors − / + move one tractor's number between cranes), INVENTED (the 1.6 weight, A-035; once a crane finishes, fixed tractors go to the long crane up to its need, the rest by need, BACKLOG #54).
Real world: gang call-out notice, minimum paid hours and whether an idle gang can be stood down mid-shift vary by port and agreement (unverified for Coldharbour).
Game: crane lanes: Feed first (pooled), − n + (fixed), Call STS3 (parked or joining), Release (a crane with no bays), "tractors pooled / fixed" switch. KPIs: gang seconds, idle gang seconds, gang shifts.
Confidence: medium for the shape, low for the numbers
Status: open

## A-049 The night-shift Act (Act I · 4, quay controller)
Tag:
- REAL: a ship is judged against her berth window; dock labour is paid by the shift; leaving a box behind upsets the line.
- SIMPLIFIED: the score has four separate grades: on time, labour against a budget, service to the line, and calls answered.
- INVENTED:
  - the night itself: STS1 breaks down 70 min into the work for 50 min; one export box arrives 70 min late, 100 min in; random breakdowns at 0.05 per crane-hour (15–45 min);
  - the window: the last box 290 min after work starts;
  - the labour budget: 40 gang-h;
  - the penalty weights: 1.5 points per minute late (max 40), 2 per gang-hour over budget (max 30), 10 per box left behind (max 20), 5 per call left to the default (max 15).

Tuned from measured runs (seeds 1–6, three bot policies):
- with every call left to the supervisor, the ship is late by 0–24 min on 4 of 6 nights and pays 48 gang-h;
- answering well can save gang-hours or minutes, but a greedy "fastest finish" policy was 29 min late on one night with random breakdowns.

Added 2026-12-22 (owner):
- the controller plans the crane split. REAL: the crane split (crane work schedule) is planned before the ship arrives and changed during the work. SIMPLIFIED: the controller does both; the vessel planner's office is not modelled;
- the bay list arrives with the ship, and work can start 25 min after arrival. That's the sim's 15 min approach plus 10 min unlashing;
- the supervisor reports breakdowns and repairs but moves no bays;
- night trucks through an automatic gate at 8 an hour (INVENTED rate).

Re-measured with two bot players (seeds 1–4):
- "lazy" sends the even two-crane split and never changes it: late on 3 of 4 nights, 48 gang-h;
- "active" picks the best split by forecast and moves a bay when that saves 5 min: on time on 3 of 4 nights, 27–37 gang-h.

Real world: real berth windows and labour budgets come from the line's contract and the terminal's planning; these figures are not from a real terminal.

Game: Act I · 4, scored in `stint.ts` (quayReport).
Confidence: low for every number.
Status: open (tune from playtests)

**STS3 is finishing another ship at berth 2 until about 02:25** (owner 2026-12-22, "make it late for a reason").
- REAL: a crane shared between neighbouring berths finishes one ship before it moves to the next. Pulling it off early delays that ship.
- INVENTED: the MV Kestrel Bay is a picture only. She isn't simulated: her finish is the join time, and pulling STS3 off her makes her late by the time left.
- INVENTED: the service penalty is 1 point per 3 min late, at most 20. Our own ship's lateness costs 1.5 points a minute, so pulling STS3 early only pays when it saves a fair share of that time.

## A-048 Cost rates in pounds (the sim's cost ledger)
Tag:
- REAL that these costs exist: gangs are paid by the shift; overtime is paid at a premium; a line can claim for a short-shipped box.
- INVENTED: every amount.
  - £300 per gang-hour, so £2,400 per gang-shift. This assumes a gang of about 8 at roughly £35–40 an hour each, wages and on-costs; unverified.
  - Overtime at ×1.5, so £450 per gang-hour.
  - £1,500 claim per short-shipped box; unverified, and it varies by contract.

Real world: rates vary by port, labour agreement and contract. None of these figures is sourced.

Game:
- the sim logs every cost as it happens (`src/sim/ledger.ts`; rates in `src/data/costs.ts`);
- the player sees gang-hours for now; the £ total is only in the labour tooltip on the crane lanes;
- money shows on screen when the economy arrives.

Confidence: low for every amount.
Status: needs-review (replace with sourced or owner-given figures)

## A-047 Labour in gang-hours, and each call's labour preview (step C)
Tag:
- REAL: a gang is ordered per shift and paid for the whole shift (02_DOMAIN_REFERENCE §10, [33]); working past a shift change is overtime, paid at a premium.
- SIMPLIFIED:
  - labour is counted in gang-hours, not money: one gang per crane, 8 h per shift booked, overtime hours × the rate;
  - a crane called from the park books a full shift when it starts;
  - a card's labour preview uses the same forecast as its finish;
  - "if it runs late" is the same labour with every crane's end pushed out by the forecast's ±.
- INVENTED: the overtime rate (×1.5); the 2 h overtime limit (A-046).

Real world (unverified for Coldharbour):
- overtime rates and limits come from local labour agreements;
- gang size, and whether a gang can be stood down part-way through a shift, vary by port.

Game:
- each call's answers show the ship's finish and the gang-hours still to pay, against the default;
- the crane lanes show "labour N gang-h" paid so far for the ship;
- no money, and no single score (00_AGENCY_AND_FUN §3.4).

Confidence: high for "paid by the shift", low for the overtime rate.
Status: open

## A-046 The supervisor's calls (step C, C2a)
Tag: REAL (a berth supervisor brings these decisions to the shift controller: re-split after a breakdown or call another crane; a crane held by its neighbour; gangs running past a shift change, answered by booking the next shift's gang, overtime, or moving work), SIMPLIFIED (three fixed answers per call; one card per shift change for all cranes past it; overtime for all of them; previews are the planner's forecast at the moment the card comes up), INVENTED (thresholds: rail wait ≥15 min within 45 min; gangs 90 min ahead, ≥10 min past; overtime cap 2 h at ×1.5; a breakdown's default applied after 10 min).
Real world: overtime limits and rates, and how far ahead a relief gang must be ordered, are set by local labour agreements (unverified for Coldharbour).
Game: cards (C3 shows them); off until then. KPI `overtime` (gang seconds worked past a shift change).
C2b (2026-12-21): slow yard (REAL concept: a bay's loads held up by the yard; SIMPLIFIED: raised from the forecast's yard feed, ≥10 min in all for one bay within 45 min; INVENTED threshold); crane with no tractors (#44; 5 min, INVENTED); late box (REAL: an export box not yet at the terminal, waited for or short-shipped; SIMPLIFIED: scripted, the hold is on the load job, not a modelled box at the gate; the box reaches its crane 5 min after it is in, INVENTED; short-shipping's cost is the line's claim, not yet priced); random breakdowns (SIMPLIFIED: a flat rate per hour of work, length uniform min–max; rate INVENTED per scenario); the ± under repair widens by 30% of the engineer's remaining guess (from the guess's own 70–130% range).
C3 (2026-12-21): the calls are shown as cards; pausing the game on a call is a game convenience (INVENTED), not a real-world thing: the real supervisor's call doesn't stop the quay.
Confidence: medium for the shape, low for the numbers
Status: open

## A-044 Don't bury boxes due soon (yard rules Q5)
Tag: SIMPLIFIED (due soon is the yard's own due-out list: one of the next 6 loads' weight classes, or an import whose truck is booked within 30 min, A-032), INVENTED (the weight: +600 per box due soon in a stack, between "another ship's export under an import" (+300) and "booked" (+10,000))
Real world: yard planners and reach-stacker drivers avoid stacking on boxes about to leave (common practice; exact rules unverified).
Game: every box the automatic reach stacker sets down (drops and digging moves). Tested 2026-12-20: digging moves down 3–18% in 5 of 7 scenarios, ship times within ±2 min (uneven-ship 7 min faster).
Confidence: medium for the shape, low for the weight
Status: open

## A-043 "Get a box": a load's box and transfer point chosen at the yard (yard rules §P)
Tag: SIMPLIFIED (a load job goes to a tractor with no box, only while the yard holds more fitting unbooked boxes than tractors already sent; box and transfer point are chosen together at the yard queue entry, at the tractor's own TP, or among TPs still ahead on the one-way yard road; a freed TP goes to the waiting load tractor whose crane needs it soonest, ties to the longest waiting), INVENTED (the score: blockers × 100 + carry in m + vehicles at the zone's TPs × 30; no digging ahead for loads)
Real world: unverified. Terminal operating systems may assign the box at dispatch or late, once the vehicle is in the yard; we have not confirmed which is usual. Owner signed off the rule 2026-12-20 with that marked.
Game: all scenarios. Against booking box and TP at dispatch it was never slower and up to 40 min faster per ship in multi-crane scenarios (`docs/plans/done/YARD_Q1B_TEST.md`).
Confidence: low (timing of the real choice), medium (the queue and order rules)
Status: open

## A-042 Loaded tractor parks in holding during a long repair
Tag: SIMPLIFIED (the whole queue for the crane loops round to the holding area, keeping its jobs; empty ones are then handed back to other work), INVENTED (same trigger as A-041: the engineer's estimate over 1.5 × the crane's round trip)
Real world: unverified. A control room may park a laden tractor in a buffer, send its box back to the yard, or re-plan the slot; we have no source for which is usual.
Game: owner's choice, 2026-12-18 (BACKLOG #45). Sending the box back to the yard on a very long repair is BACKLOG #48.
Confidence: low
Status: open

## A-041 Tractors to the quay: queue limit, release when ready, long waits
Tag: REAL in principle (terminals stage tractors in a buffer and call them forward to the crane; a stopped crane's tractors are sent to other work), SIMPLIFIED (one lane per crane, one-way; a crane's expected wait is the engineer's repair estimate or the work left in the blocking crane's position), INVENTED (numbers: 3 tractors out per crane; release when back within one drive from holding; let one go when the wait is over 1.5 × the round trip; ~5 m/s for the drive)
Real world: dispatch systems send tractors ahead so they arrive just in time; when a crane stops, the control room redeploys them (general practice from the container-terminal literature; numbers unverified).
Game: several cranes only (one crane unchanged). Owner-agreed rules, 2026-12-17.
Confidence: medium for the shape, low for the numbers
Status: open

## A-040 Yard feed rate in the forecast
Tag: SIMPLIFIED. The forecast assumes each transfer point hands out one export box per cycle (a zone has one in the four-reach-stacker yard, two in the two-reach-stacker yard); the cycle is timed from the tractor's arrival at the stand until it leaves with the box (since 2026-12-20, yard rules P7; before, from the tractor being sent, about 385 s). Gate trucks also use the transfer points; the forecast leaves that out. The planner measures that cycle (StdTimes.feed, prior 210 s; about 210 s in the sim). So a crane whose remaining loads sit in one zone can't go faster than that. Until 2026-12-19 it was a fixed 150 s (the reach stacker's own cycle), which made the forecast optimistic at the end of a ship (BACKLOG #52).
Real world: yard equipment rates vary widely with stack depth and rehandles (unverified figure; tuned to the sim, not a source).
Game: on since rail rework R6 (`FEED_LIMIT = true`).
Confidence: low
Update 2026-12-20 (forecast review R2, R3): a load whose tractor is already at its TP gets only what's left of its cycle (SIMPLIFIED); a load the yard has no box left for gets no wait and is marked "box?" / "or later" instead (SIMPLIFIED: a planner sees a late gate-in the same way, as not here, time unknown; the cause is BACKLOG #60).
Status: open

## A-038 Cranes take turns on the rail (bays move anywhere)
Tag: REAL (cranes on one rail can't pass; a crane whose next bay is too close to a neighbour waits or the neighbour moves aside), SIMPLIFIED (first come, first served: the crane that has waited longest gets its stretch; the others finish the bay they are on and back off towards the rail end; moving aside costs only gantry time), INVENTED (no rule against any order of bays: a real controller would rarely send a crane across two others)
Real world: crane drivers and the controller agree by radio who goes first; anti-collision systems stop cranes closing within a set distance. How the turn is decided varies by terminal (unverified).
Game: any untouched bay can go to any crane at any point in its order; the lanes and the forecast show the rail waits it causes.
Confidence: medium for the shape, low for the rule details
Update 2026-12-17: the turn-taking now follows docs/plans/RAIL_RULES.md exactly (one module for sim and forecast). A crane starts working a bay position only once its neighbours are a gap clear of the whole position (fix 4, owner agreed).
Update 2026-12-16: cranes may travel in convoy behind a neighbour heading the same way to a bay, held a gap behind (REAL in principle: anti-collision keeps the distance; SIMPLIFIED: no speed matching beyond holding back). The supervisor's split weighs rail waits through the forecast (SIMPLIFIED: a few candidate splits, not a full search).
Status: open

## A-037 Shift changes and crane gangs (crane lanes)
Tag: REAL (dockworkers are ordered per shift and paid for the whole shift, so a crane still working after a shift change needs a gang from the next shift: 02_DOMAIN_REFERENCE, [33]), SIMPLIFIED (each crane keeps its own gang; no pooling, overtime or ordering deadline yet: BACKLOG #30, #31; the cost is shown as gang shifts, not money), INVENTED (8 h shifts changing at 04:00, 12:00 and 20:00; "maybe" when the crane's forecast ± straddles the change).
Game: the crane lanes draw each shift change; work after it is hatched amber with "+1 gang" on the crane (blue "maybe +1 gang" when within the ±); the lanes' summary and the Ship tile say "shift 04:00: STS2 runs over · +1 gang", and a drag preview shows the change in gangs. Display only: nothing in the sim pays for gangs yet.

## A-050 The first-split Act (Act I · 4, small feeder)
Asked for by the owner on 2026-12-22 (`docs/plans/QUAY_LADDER.md` Q1): a short first quay level, so the split's effect shows quickly.
- SIMPLIFIED: the MV Wren is the Feeder 500 with 16 boxes off and 16 on, worked by two cranes. Her west end is mostly hold work (holdShare 0.9 / 0.2).
- INVENTED: the 75 min berth window. It is calibrated so that the best split finishes inside it on seeds 1–3 (66–71 min, with the late box) and the poorest is about 30 min late. The test is in `tests/step-c4.test.ts`.
- INVENTED: a late export box 20 min in, for 25 min, and gate trucks at 6 an hour. There are no breakdowns.
- Labour is not graded tonight: the budget is 2 gangs × 8 h, which is what is paid anyway.

## A-051 Restow via the quay (QUAY_EVENTS_PLAN §1)
Built 2026-12-22, to the owner's choice of via the quay only.
- REAL: boxes for a later port on top of a bay's cargo, missed by the pre-stow, have to be shifted. Via the quay, each is landed on the apron and loaded again (two crane moves). When the stow plan was at fault the line pays (02_DOMAIN_REFERENCE: restows, restow surprises).
- SIMPLIFIED:
  - the boxes go back on deck in the same bay, after the bay's own work: their own row if it has room, else the lowest stack;
  - the apron holds them in one stack under the crane, with no tractor;
  - the moves count in the ship's moves (domain: "moves may include restows").
- INVENTED:
  - the lashers find it about 40 min before the bay's planned start (`RESTOW_AHEAD`);
  - a restow takes about 110 s (the standard-time prior), with no wait for tractors;
  - in Act I · 5 there are 2 boxes at the 8th position west to east.
- The forecast doesn't know about it until it is found, which is the surprise.

## A-052 Lashing hold (QUAY_EVENTS_PLAN §1)
Built 2026-12-22, for Act I · 4.
- REAL: the lashing gang unlashes a bay ahead of the crane. Damaged or missing twistlocks and lashing bars have to be replaced before the bay is worked.
- SIMPLIFIED:
  - the whole bay position is held, deck and hold;
  - the crane gantries to the held bay and stands by there, holding its place on the rail as if working it (C6, 2026-12-23; it used to stand where it was, which the forecast didn't match and which could leave a neighbour waiting on it);
  - tractors aren't sent for the bay until 3 min before the hold actually lifts.
- INVENTED:
  - 25 min into the work, the lashers find damaged gear at the next bay of the crane forecast to finish last, at least 10 min ahead (`LASH_MIN_AHEAD`), with nothing sent for it yet, and not the late box's bay;
  - the hold lasts 35 min from then (the gear comes from the store);
  - the lashers' guess is the truth ×0.7–1.3, like the engineer's after a breakdown;
  - the forecast uses the guess, and after it passes, 5 more minutes at a time.


## A-053 Debrief what-if replays (C5)
INVENTED (a game device): real controllers get no replay of the night. The wait causes in "Where the time went" use the sim's own counters. Tractor, yard and rail waits are split as in Q7 of the yard rules.

## A-054 The two-berth terminal (step D, D1)
- REAL: berthed ships keep a clearance between them. The Singapore MPA's berthing clearance guideline for container terminals gives 20 m between ships of 100–180 m LOA. Hong Kong (Kwai Chung) gives 15 m at each end up to 200 m LOA. Berth 2's ship starts 30 m after the longest ship at berth 1 ends (a 170 m Feeder 700 from x 100), rounded up from the 20 m.
- SIMPLIFIED: the yard is one stack of bays across two blocks (A, B), numbered on from block A (positions read B-01-2-3 and so on). Each block is split evenly into reach stacker zones with its own transfer points.
- INVENTED: the 20 m cross aisle between blocks A and B; the quay, rail and road lengthened by exactly 200 m; the gate's road moving with the quay's east end.

## A-055 Ships on a schedule and the anchorage (step D, D2)
- REAL: ships wait at anchor when no berth is free (`02_DOMAIN_REFERENCE` §2), and they arrive early or late against their ETA.
- REAL: the per-ship KPIs follow `02_DOMAIN_REFERENCE` §11. BMPH is the ship's moves ÷ time at berth (all fast to let go). Port stay runs from arrival off the port to departure, with the wait at anchor reported separately. "On time" means let go by the end of the berth window.
- SIMPLIFIED: berths are given first come, first served. Real berth allocation also weighs windows, lines and contracts.
- SIMPLIFIED: the last box is due 20 min before she should sail (the lifecycle's lashing and pilot time).
- INVENTED: the size of the arrival noise. It is normally distributed with a standard deviation set per scenario (20 min in the test run), capped at 3 standard deviations. Unverified until sourced.

## A-056 Ships come in and leave on an outer track
- REAL: a ship is brought alongside by tugs, pushed sideways onto the berth (`02_DOMAIN_REFERENCE` §2).
- SIMPLIFIED: she comes up a straight track 40 m seaward of the berth line (centreline), which keeps her clear of any ship alongside. She stops off her berth and is pushed in over the last 30% of the 15 min approach. Leaving, she is pulled off first, then goes west along the track.
- INVENTED: the 40 m offset and the time split.

## A-057 Cranes are pre-positioned before the ship berths, booms up
- REAL: cranes are placed before a ship arrives, with booms raised clear of the berth; they are not moved while she is being berthed, and booms come down only once she is secured. Sources: [Port Authority of NSW HMI 001-2023, Port Botany boom-out crane operations](https://www.portauthoritynsw.com.au/sites/default/files/2025-07/HMI%20001-2023%20Port%20Botany%20-%20Boom%20Out%20Crane%20Operations.pdf); [MxSoCal vessel–terminal gantry crane safety letter](https://mxsocal.org/assets/pdf/hsp/app-n-vessel---terminal-gantry-crane-safety-letter.pdf); [Marine Pilots, safe working with harbour cranes](https://www.marine-pilots.com/articles/13503-safe-working-with-harbour-cranes). Idle booms are topped up (raised).
- SIMPLIFIED: each crane goes straight to its first bay (the split is known when she arrives, from her MOVINS), not to a holding spot mid-ship. A move is started only while she is on the outer track, and only if it ends before the tugs push her in; otherwise it waits until she is all fast. The boom is drawn raised (shortened, seen from above) whenever its berth has no ship secured.
- INVENTED: none beyond A-056's timings.
## A-058 STS3's planned maintenance overrunning (Act I · 5, BACKLOG #69)
- REAL: cranes are taken out of service for planned maintenance, and the work can run over the engineers' estimate.
- SIMPLIFIED: the engineers give one estimate and revise it once, 30 min before it is due (or say it's done if it finishes sooner).
- INVENTED: the real finish, 15% early to 25% late on the time left; the 40% chance that a crane called off unfinished maintenance breaks down again that night, 60–180 min later, for 20–45 min. It replaces the berth-2 story (the MV Kestrel Bay was only a picture, with no boxes or tractors, owner 2026-12-23).
## A-059 Two berths at once, cranes handed over (step D3)
- REAL: cranes on one quay rail serve neighbouring berths and are moved between ships; they cannot pass each other, so only the end crane next to the other berth can go; it travels with its boom up.
- SIMPLIFIED: each berth has its own tractor fleet, never shared (owner, STEP_D_PLAN §9 Q3); a crane moves only when handed over by a person (scenario event or your Call / Release), never on the shift manager's own judgement (step E); a handed-over crane finishes its bay in hand, and its other untouched bays go to the nearest crane staying.
- INVENTED: the 8-tractor transfer stations (8 stands per station) when a terminal has more than 12 tractors; the test tranship loop chaining ships per berth.

## A-060 Act I · 6, two feeders and a crane to borrow (step D5)
- REAL: a ship can arrive well ahead of her ETA and wait at anchor until her berth is free; cranes go where the work is, so a terminal lends a crane to the busier berth and wants it back when the next ship comes in; a crane's gang (and the tractor drivers working with it) moves with the crane.
- SIMPLIFIED: the Grey Plover's early arrival is scripted (01:50, ETA 04:00), not drawn; a crane handed over takes its share of its berth's tractors (fleet ÷ cranes, at most all but one), each joining the new fleet once its trip in hand is done (it changes A-059's "never shared": the fleets stay one per berth, a tractor just changes fleet); a crane handed over with no bays yet drives to the line between the berths and waits there; once your ship is done, a crane you borrowed goes back to its own berth on its own (the shift manager's obvious move; step E makes it a decision); the other berth's ships are scored only on what is known at the end (a last box done, or the planner's forecast for a ship at work); a ship not yet at work is shown with an estimate, not scored.
- SIMPLIFIED: each berth's planner keeps its own standard times, learnt from its own cranes (A-036); the yard's feed time is shared.
- INVENTED: the ship sizes, windows and arrival time; the "ship in early" call's threshold (15 min ahead of ETA) and its 10-min expiry; the estimate of the other berth's outlook (her ship at work: the planner's forecast shortened in proportion to the cranes, plus ~10 min for a crane to come across; a ship not started: her moves at tonight's measured pace per crane, starting ~55 min after the ship before her); the other-berth score (0.4 points a minute late, at most 20).
- UNVERIFIED (STEP_D_PLAN §7): the clear distance between two berthed ships, the boom-up rule for passing a berthed ship, the size of feeders' ETA noise.
- The MV Halsey Point starts the Act already alongside (berthed 21:30, INVENTED), so the two ships don't arrive together (owner's playtest, 2026-12-27).

## A-061 Gangs as a quay-wide pool (step E, E0)
- REAL: dock gangs are ordered per shift and paid for the whole shift, worked or not (02_DOMAIN_REFERENCE §8 [33]); a crane works only with a gang; gangs can be moved between cranes and an extra gang called out on overtime.
- SIMPLIFIED: gangs are interchangeable; a move between cranes is a fixed walk whatever the distance; the next shift's gang relieves this shift's at the crane (no gap at the change); with fewer gangs in the new shift, the cranes with least work left stop after their bay in hand (or work on, on overtime, if no other crane can take their bays).
- INVENTED: the walk (15 min), a call-out's travel time (45 min) and its 4 h minimum paid at the overtime rate; a call-out goes home at the next shift change; the gang numbers per shift in each scenario.

## A-062 Tide-bound ships and the line's sail-short rule (step E, E1)
- REAL: deep-draught ships can be tide-bound (they must sail inside the tide's window); semi-diurnal high waters come about 12 h 25 min apart; the line, not the terminal, decides to sail short; imports are normally all discharged first (sources as in the shift manager demo, `demos/berths/sim.ts` REALISM).
- SIMPLIFIED: the tide is a window ending at her sailBy, with no draught or under-keel calculation; when the line sails short, a tide-bound ship's lashing check and pilot overlap the last moves, so she always lets go by the close.
- INVENTED: each line's rule (every import off and at most N exports left; 20 in the tests); the window opening 2 h before the close; the line deciding 10 min before her last-box time.

## A-063 The shift manager's seat and NPC (step E, E2)
- REAL: the shift (operations) manager allocates gangs and cranes between berths, lends equipment and orders overtime; berth supervisors run their ships and bring decisions up (02_DOMAIN_REFERENCE §3, §8).
- SIMPLIFIED: stepping in gives you a berth's calls and split whole (no partial delegation); a lent tractor joins the other fleet once its trip in hand is done; a working berth keeps one tractor per working crane.
- INVENTED: the NPC's rules (a free gang whenever it helps; a gang moved only if the ship it leaves still makes her window; a call-out only if a window or tide would be missed and it saves at least 10 min); it looks every 5 min, leaves a berth 20 min after acting for it, and a manager's call defaults after 10 min.

## A-064 The shift manager's Acts (step E, E4)
- REAL: a docker off sick leaves a gang short, and the shift manager has to cover it; gangs are ordered per shift, so a night planned to finish by the change orders none for the next shift and pays overtime if the work runs on (02_DOMAIN_REFERENCE §8 [33]).
- SIMPLIFIED: the sick docker takes a whole gang out for the rest of the shift (unverified: whether a gang can work a member short depends on the local agreement); gangs are interchangeable, so the crane with least work left stops.
- INVENTED: both Acts' set-ups (ships, sizes, windows, three gangs for four cranes in Act I · 7, four then five for six in Act I · 8, the 01:30 sick gang, STS2's 45 min breakdown); the labour budgets (28 and 78 gang-h, measured from the computer manager's runs over seeds 1–4); the manager's scoring (every ship's minutes late ×1.2, cap 40; a missed tide −20; labour over budget ×2, cap 30; boxes left ×4, cap 20; calls left unanswered ×3, cap 15).

## A-065 Crane waits by cause (#66)
- REAL: terminals log crane delays in minutes by cause; waits for the terminal's own tractors or boxes count against it.
- SIMPLIFIED: only two causes (no tractor; box not at the quay yet, per yard rules Q7); real delay-code lists are much longer and ship-side delays are logged apart.

## A-066 Calling a crane over: now or when free (#79)
- REAL: cranes on one rail are moved between neighbouring berths, usually when they finish a ship or as planned by the shift (02_DOMAIN_REFERENCE §2); planners plan a crane's bays before it arrives (unverified: no source cited for the planning practice).
- SIMPLIFIED: "when free" means the crane has no bays left on its ship there; the planned bays it can't take at join (started or done) are dropped, not re-planned.
- INVENTED: 5 min for the berth change (boom up, gang aboard at the new ship), on top of the gantry time.

## A-067 Two reach stackers in one block (#88)
- REAL: small terminals run more than one reach stacker in a block; they drive round each other and need clear space to lift (unverified for this layout: our block has one aisle).
- SIMPLIFIED: both machines work all of the zone (YM1); the automatic driver shares jobs by the crane's order (YM3).
- INVENTED: the 24.5 m spacing (never the same or the next bay at once), passing 2.5 m to each side of the aisle, not driving past a machine that is lifting, the 3 s turn (drawing and spacing only), and Act I · 3b's set-up (a slightly bigger truck wave, 16 an hour).

## A-068 TP job rows: which crane a tractor feeds, and wait colours (#91, #92)
- **SIMPLIFIED**: a tractor's badge names the crane of its current work instruction (else the crane it is fixed to). Real yard screens (TOS job lists) show the vehicle and job; how they show the crane is not verified.
- **INVENTED**: wait shown amber from 3 min and red from 10 min, for emphasis only (not scored).

## A-069 Light on the site plan follows the clock (#6)
- **SIMPLIFIED**: day 07:00–19:00, dusk 19:00–21:00, night 21:00–05:00, dawn 05:00–07:00, the same all year. At a UK port, sunset runs from about 16:00 in December to about 21:30 in June (unverified against a specific port).
- **INVENTED**: floodlight mast spacing (every 60 m on the apron and along the yard) is for the look only; real masts are spaced to a lighting design, which we have not sourced.

## A-070 Yard service and yard fill figures (#104)
- **SIMPLIFIED**: Yard service = vehicle-minutes standing ready at TPs ÷ vehicles served (one per take or give), since the stint began. Terminals report truck turnaround time and treat it as the whole process (gate, yard, operations) ([APM Terminals, Compass gate analytics](https://compass.apmterminals.com/docs/deviation-management/deviation-management-gate)); the yard's own share shown alone is our simplification.
- **REAL**: rehandles as unproductive moves, reported as a share of moves ([Marine Insight on unproductive moves](https://www.marineinsight.com/why-were-up-to-75-of-container-moves-at-one-terminal-classed-as-unproductive/)); yard-equipment moves an hour as a productivity ratio of throughput per asset ([BTS port metrics](https://www.bts.gov/sites/bts.dot.gov/files/2024-08/PPFSWG%20071516%20Smith%20Port%20Metrics%20Presentation_0.pdf)).
- **INVENTED**: the 3 and 6 minute amber and red marks on Yard service.

## A-071 Load box choice: a rehandle as metres of carry (#109)
- **SIMPLIFIED**: when the yard picks a box for a load (YARD_RULES P3), each box on top of it costs `REHANDLE_M`: the time of one pick and place (two manoeuvres, lock, unlock, about two tiers of hoist each way) times laden travel speed, from equipment.json (about 370 m). Real terminal systems weigh rehandles against travel in their own cost models; the exact weighting here is ours.

## A-072 Truck holding area rule and call-forward (#107, M7 stations view)
- **REAL**: terminals park admitted trucks in a buffer inside the gate until the yard is ready for them, and ship work usually comes first (TTI 167830-1; National Academies ch. 10, as cited in BACKLOG #107).
- **SIMPLIFIED**: two rules only. Ship first: a truck in the holding area waits while the ship's tractors that will soon want a TP (laden ones in the yard queue, empty load tractors on their way, discharge tractors under the crane) would take every free TP. First come: the next free TP. The default is First come (as before), so older runs do not change. Call forward sends one truck to the next free TP whatever the rule.
- **INVENTED**: the stations view's figures are rolling windows chosen for display (crane moves/h and wait % over the last 15 min; trucks out over the last hour).

## A-073 A series of ships in the yard Acts (3b, 3c)
- **REAL**: export boxes arrive by truck in the days before their ship (the receiving window) and wait in the yard; the yard keeps each ship's boxes accessible for loading, and a box under another ship's box costs a rehandle.
- **SIMPLIFIED**: one berth, ships back to back (the next arrives as the last one leaves). Each new ship pre-stacks, at random, only the part of her load the trucks have not brought (it came before the shift); the first ship also pre-stacks half of the second ship's load. No receiving cut-off.
- **INVENTED**: ship sizes (8 off / 8 on, then 12/12, then 18/18), four ships, 10 trucks an hour with 60 % bringing exports, a 6 h shift at ×10, and the "ready for each ship" grade (1.5 points per buried box, up to 20) measured when her first move starts.

## A-074 Four reach stackers in one block (Act I · 3c)
- **REAL**: terminals split a long block between machines so they don't collide, and a transfer point usually serves the machine working those bays.
- **SIMPLIFIED**: two fixed layouts: each machine in its own quarter with one TP, or two machines sharing each half and its two TPs (the 3b rules: never the same or the next bay at once, no driving past one that is lifting). No machine crosses into another's bays. Four machines on 16 bays is more than a real block of this size would get; it is there to give the player a fleet to balance.
- **INVENTED**: 8 tractors and 14 trucks an hour for 3c, chosen so four machines have work.

## A-075 Truck forecast and the next ship's expected arrival (stations view)
- **REAL**: truck appointment systems book visits into time slots, and planners watch the booked trucks per slot to prepare the yard before a rush. The booked bars are exactly the sim's bookings (A-032).
- **SIMPLIFIED**: the visits not booked yet are an average: the Act's truck rate (and its waves), times the chance a visit due then has not been booked yet, with the booking lead spread evenly over its range (20–90 min in the yard Acts). Real planners would use the history of past days.
- **SIMPLIFIED**: when the next ship comes after this one sails, her expected arrival is the crane forecast's last box, plus 20 min lashing and let-go, 12 min clearing the berth, and the Act's gap between ships (the sim's own timings). Before the crane's first move there is no forecast, so the card says "after this one".

## A-076 The ship at the berth, side on (stations view) Drawn as a cutaway (hull side open over the holds, water a light tint over the hull) so the boxes below deck show: a drawing convention, not what you would see from the water.
- **REAL**: the ship's bays, tiers, hatch covers and the cranes' positions and hoist heights are the sim's own (Feeder 500/700 geometry in `src/sim/vessel.ts`, crane motion in `src/sim/systems/cranes.ts`).
- **SIMPLIFIED**: a bay's rows are folded into one column (a tier shows a box if any row holds one; blue if any is an import still to come off, amber for exports loaded); the hold is seen through the hull; no lashing gear or deck houses but the bridge; the waterline is drawn at a fixed draught.

## A-077 Drop-off exports capped at each ship's load (yard series Acts)
REAL in kind: a shipper's box is booked on a named ship, and the terminal only takes it in for a ship whose load it fits. SIMPLIFIED: no rolled or overbooked boxes; once the next ship's load is in the yard, drop-offs are booked on the ship after (owner, 2027-01-02). Ships of a scheduled Act keep the old rule (no cap).

## A-078 Ship targets in the yard series (#116)
REAL in kind: a ship has a berth window agreed with her line, and the terminal is judged on making it. INVENTED: each series ship's window is her moves at 22 moves/h from her first move, plus 10 min for hatch covers and bay moves, rounded up to 5 min; measured runs with a good yard do about 22-25 moves/h here, so a good yard makes it with a few minutes to spare. Typical real STS gross rates are often quoted at 25-30 moves/h (unverified); the sim's single crane with hatch covers is slower. The planner's "going late" call comes once, when the forecast is 5+ min past the window. "Ships on time" is scored in 3b/3c (weight 20, half a point a minute late; INVENTED). The phase steps (pilot, all fast, lashers, first move; lashing checks, let go, clear) are REAL; their times (15, 10, 20, 12 min) are INVENTED as in step A.

## A-079 Feeder 300 and her loads (yard series Acts)
INVENTED proportions, unverified: a small feeder (LOA 100 m, beam 16 m, 5 bays, 3 rows × 4 tiers in the hold, 5 rows × 3 tiers on deck). Her two end bays are full of boxes for a later port; Coldharbour's crane works her three middle bays, where a later port's boxes also sit at the bottom of each hold row (they stay on board: the crane discharges only what is above them). Loads per ship (in/out): 3b 20/20 then 30/30; 3c 24/24 then 40/40. Berth window rate: 19 moves/h for two reach stackers (3b), 25 for four (3c), from bot runs, not from a real terminal. The yard stints run 7 h (was 6 h) so the second ship sails inside the shift. A real feeder of this size (~300-400 TEU) and her calls need checking against a source.

## A-080 Acts I · 9 and I · 10: ships overlapping in time (quay)
INVENTED set-ups: Act I · 9 gives berth 1 two cranes and berth 2 four, so your third crane is STS3 borrowed from a berth that turns one ship round for the next during your night; Act I · 10 runs five ships through two berths with six cranes and four gangs (five from 04:00), ETAs moved by noise (25 min), so a ship can wait at anchor while her window runs. Ship names, lines, loads, ETAs and windows are invented; tuned so that left alone ships run late (I · 9: your ship 13-29 min; I · 10: 45-48 points) and the usual calls get them out (I · 9: 81-83; I · 10: 97-100 with the NPC manager). Crane counts per berth and gang shortages are plausible for a small two-berth feeder terminal but unverified.

## A-081 Act I · 3d: a yard fed from two berths
INVENTED set-up: two berths, one crane on each, four reach stackers (two per block, each in its own half with two TPs), six Feeder 300 ships back to back at each berth, berth 2's first ship 20 min after berth 1's so their work overlaps all night (loads 20/20, 20/20, then 30/30 each way; berth windows at 22 moves/h). Either ship's boxes can be in either block (SIMPLIFIED: real yards allocate by berth where they can). Score penalties for rehandles, order and buried boxes are per crane, so two cranes' work is not marked twice as hard as one. Tuned so a good player gets every ship out on time (good bot 43-44) and a yard left alone stalls both cranes.
