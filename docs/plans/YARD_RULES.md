# Yard rules (frozen 2026-12-20)

> **Frozen 2026-12-20** after review (BACKLOG #43, #53). The owner signed off §P ("get a box") and the answers to Q2–Q7 below.
> Each rule has a test in `tests/yard-rules.test.ts` (part of `npm run check`), with a check that must fail when the rule is broken. A rule changes only if a test fails or the owner changes it, as with `RAIL_RULES.md` and `TRACTOR_RULES.md`.
> Code: `src/sim/systems/transfer.ts`, `reachStackers.ts`, `tractors.ts`, `src/sim/landside.ts`. Test numbers: `docs/plans/done/YARD_Q1B_TEST.md`.
> **Layouts.** There is one yard block (rows A-01…), split into **zones**, one per reach stacker. The four-reach-stacker yard (every multi-crane scenario) has one transfer point (TP) per zone; the two-reach-stacker yard (default, Feeder 700, the stints) has two per zone.

## Answers (2026-12-20)
- **Q1 (when a load's box and TP are chosen):** "get a box" (§P below). Replaces the old Y1.3, Y1.4's timing, Y2.3's dig-ahead for loads, Y3.3 and, for pickups, Y4.2.
- **Q2 (15-min truck rule):** kept (Y2.2).
- **Q3 (where a discharged box goes):** kept: the emptiest zone (Y3.2). Sending it to the zone of its onward journey is BACKLOG #59.
- **Q4 (yard queue order for drops):** tried following the crane's order (the long crane's drop first). Over 7 scenarios × 8 seeds it was no better (three-crane 1–10 min slower, others within ±4 min), so drops stay **first come, first served** (Y4.2).
- **Q5 (don't bury boxes due soon):** yes (Y2.4).
- **Q6 (automatic housekeeping):** no (Y2.6).
- **Q7 (count yard-caused load waits as "waiting for yard"):** yes, for reporting only (Y4.3).

## §P. Loads: "get a box"
1. **P1 A load job is handed out with no box.** It still goes to a tractor in the crane's strict order (TR1), the nearest free tractor to the yard queue entry; one already at a TP counts as 0 (TR5). SIMPLIFIED.
2. **P2 Only as many as there are boxes.** A tractor is sent for a load only while the yard holds more fitting boxes (Y1.1, not yet bound) than tractors already sent for that kind of box. If a fitting box is missing, the crane's panel says "box not in yard". (*Text corrected 2026-12-20, #60:* a ship's exports are all in the yard before work starts, so today this doesn't happen; it is step C's late-box event. The rule is unchanged.) SIMPLIFIED.
3. **P3 Box and TP are chosen together, where the tractor decides:** at the yard queue entry; at its TP, if it is already at one; or on the yard road past the queue, among the TPs still ahead of it (the road is one-way). One score over the free TPs and fitting boxes, lowest wins: boxes on top × ~370 (#109: one rehandle's time as metres of laden carry, from equipment.json; was 100) + the reach stacker's carry from the stack to the TP (m) + vehicles at that zone's TPs × 30. The box is booked from then until it is loaded, even if a better one frees up. SIMPLIFIED.
4. **P4 No free TP:** the tractor waits in a yard queue bay; with the queue full, it goes round to the holding area and is sent again when a bay frees. It never stops on the road. INVENTED (the queue size, 4: Y4.1).
5. **P5 Who gets a freed TP:** the waiting load tractor (in the queue or in holding) whose crane needs it soonest, by its job's place in the crane's order (`order − releasedThrough`, the reach stacker's own key, Y2.2). On a tie, the one that has waited longest (BACKLOG #58). One that can't use any free TP (none in a zone holding its kind) keeps every zone holding its kind from those behind it, so a crane's next box is never overtaken by a later one. The queue is where tractors wait, not the order they are served in. SIMPLIFIED.
6. **P6 No digging ahead for loads.** With no box named until the TP is taken, the reach stacker has nothing to dig for in advance. (It cost 2–9 digging moves per ship in the tests.)
7. **P7 The forecast follows it** (FORECAST_SPEC FC4): a TP's cycle for a load is timed from the tractor's arrival until it leaves with the box, and a ship worked by one crane gets no bunching allowance (BACKLOG #55).
- **Realism: unverified.** How real terminal systems time the box choice for a load (at dispatch, or late, once the vehicle is in the yard) is not confirmed. Marked unverified until checked (ASSUMPTIONS A-043).

## Y1. Which boxes fit a load
1. **Y1.1 A load job names a class, not a box.** A crane's load job is planned from the stowage plan with a slot and a weight class. Any box for that ship, of that class and the bay's length (20 or 40 ft), sitting in the yard, will do. REAL: pre-stow planning by class is common practice; exact rules vary by terminal.
2. **Y1.2 Free boxes only.** A box already booked to another job (`boundWi`) is skipped. SIMPLIFIED.

## Y2. Reach stacker order choice
1. **Y2.1 One reach stacker per zone**, working only its own bays and TPs. SIMPLIFIED. (A zone set up with two machines follows §YM instead, #88.)
2. **Y2.2 It picks its next order from whoever is at its TPs**, lowest key first (`autoRsOrder`, `clientKey`):
   - **tractors:** their job's place in the crane's order, counted from the crane's progress (`order − releasedThrough`), so the crane's next box comes first;
   - **trucks:** after the tractors, oldest first;
   - **a truck waiting over 15 min** jumps ahead of every tractor (Q2: kept). INVENTED (the 15 min).
   - **On a tie**, whoever has been at (or sent to) its stand longest (BACKLOG #58; was the lower-numbered vehicle).
3. **Y2.3 Each client gets one of three orders:** *take* its drop (lift it off and stack it); *give* the box it wants, if on top; *shift* the top box away first, if buried (one shift per box on top, each chosen again on the next pick). *take* and *give* wait for the vehicle to be at the stand. *shift* can start once a box is booked to a vehicle at or on its way to a stand (for loads that is only once the TP is taken, P6). SIMPLIFIED.
4. **Y2.4 Where the reach stacker sets a box down** (`chooseStack`), for every box it sets down: a drop from a tractor or truck, or a box moved off another when digging. One score per stack with room, lowest wins:
   - each box in the stack already booked to a job or a truck: +10,000 (avoided unless there is no other room);
   - **each box in the stack due soon (`due.ts`: one of the next 6 loads' classes, or a truck booked within 30 min), when the box being set down is not itself due soon or now: +600** (Q5; INVENTED weight, A-044);
   - for a box with no outbound ship (an import): each export box of another ship in the stack +300;
   - then boxes already in the stack × 8, distance ÷ 6 per metre, row × 2.
   - SIMPLIFIED. (Q5 tested over 7 scenarios × 8 seeds: digging moves down 3–18% in 5, the same or +1% in 2; ship times within ±2 min, uneven-ship 7 min faster.)
5. **Y2.5 The player can take over** a reach stacker (manual): orders are checked (`validateRsOrder`), queued, and run the same programs. REAL controls, SIMPLIFIED physics.
6. **Y2.6 No automatic housekeeping.** The automatic reach stacker idles when nobody is at its TPs. It never digs out a box due soon ahead of time (Q6, owner 2026-12-19: those moves take time and would hit the schedules). In the yard stint you can, with the due-soon list. SIMPLIFIED.

## Y3. Transfer points
1. **Y3.1 Each zone has TPs** on the road side, shared by tractors and trucks. One vehicle holds a TP at a time. Booked: a load's when its box is chosen (P3), a discharge's as the crane is about to land the box (Y3.2), a truck's after the gate (Y5.1). Freed: once the vehicle's body has left the stand. REAL (a typical RS yard layout), SIMPLIFIED (fixed TPs).
2. **Y3.2 A discharged box's TP is chosen as the crane is about to land it** (`bookDropStand`): only zones with at least 5 free slots left, after boxes already on their way; then one score: vehicles booked at the zone's TPs × 100, minus its free slots; ties go to the lower TP. In the four-reach-stacker yard that is simply the emptiest zone. SIMPLIFIED. (Q3: kept; onward-journey zones are BACKLOG #59.)

## Y4. The yard queue
1. **Y4.1 Tractors with no TP wait in the yard queue buffer** (4 bays, `YARD_QUEUE_CAP`), off the quay: laden ones from the crane, and empty ones for a load (P4). With 4 queued, a crane holds a discharged box until a place frees ("waiting for yard"). INVENTED (4, A-033).
2. **Y4.2 Who gets a freed TP, each tick:** load tractors first, by P5; then queued drops, **strictly first come, first served** (Q4); then trucks. A drop tractor already on its way into a buffer bay parks first, then goes on, and those behind it wait.
3. **Y4.3 How a yard wait is counted.** A crane counts its wait as "waiting for yard" when it holds a discharged box for lack of a yard place, or (Q7) when its next load's tractor is waiting for a TP (in the queue or holding) or at the TP for the hand-over. Waiting for a free tractor, or for an export box not yet in the yard, stays "waiting for tractor". Reporting only (stats, KPIs, debrief); the forecast's timings are unchanged. The crane's panel and the radio say which (`loadWait`: no box / no TP / hand-over).

## Y5. Truck jobs (landside)
1. **Y5.1 A truck with an appointment books a TP** after the gate: to collect, the free TP of its box's zone nearest the box; to drop, the same choice as a discharge (Y3.2). REAL (appointments), SIMPLIFIED.
2. **Y5.2 Trucks queue for a TP** if none is free, and the reach stacker serves them per Y2.2.
3. **Y5.3 Trouble trucks** go to the trouble window first and only then to the yard (`landside.ts`). Out of scope here.

## YM. Two reach stackers in one zone (owner 2026-12-28, BACKLOG #88)
> Approved by the owner 2026-12-28 ("Approve YM1 to YM4"). Applies to zones set up with two machines (`rsShare`: the test scenario `yard-two` and Act I · 3b). It replaces **Y2.1** there; every other rule stands. Tests: `tests/yard-rules.test.ts`, "yard rules for a shared zone", each with a must-fail check. Code: `reachStackers.ts` (`rsCanClaim`, `rsPathClear`, `rsRoomHere`, `rsSidestep`, `rsMakeRoom`, `rsTakenBy`, `rsClash`).
1. **YM1 A zone can have two reach stackers.** Both work all its bays and all its TPs. A job at a TP belongs to the zone until a machine is given it. SIMPLIFIED.
2. **YM2 In the way.** Each machine holds a spot in the aisle (where it is, or where it is driving to). Two spots are never within 24.5 m (the same or the next bay, pitch 12.5 m); the machine that asks second waits. A machine can't drive past one turned to the stacks (lifting), nor turn to work while the other is within a body length or driving past. Driving machines pass each other, one to each side of the aisle. An idle machine on a spot the other wants backs off; two machines each waiting for the other's spot swap if they can, else the one that started waiting later steps aside. INVENTED (the 1-bay gap and the passing; real reach stackers drive round each other and need clear space to lift: A-067).
3. **YM3 Automatic assignment.** A free automatic machine takes the next job by Y2.2's key among the jobs no other machine has (in hand or queued); on a tie of the key, the job nearer to it, then Y2.2's tie-break. Neither machine sets a box down on a stack the other is working, or starts an order on it. SIMPLIFIED.
4. **YM4 Orders stay with their machine.** An order given to RS1 is worked by RS1 only, until you move or cancel it; giving the other machine a job one already has is refused ("RS2 already has TP2's job"); an order on a stack or vehicle the other machine is working waits at the head of the queue ("waits for RS2"). Y2.5's checks run per machine.
