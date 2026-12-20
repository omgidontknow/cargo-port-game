# Yard rules: DRAFT for review (not frozen)

> Overnight run, 2026-12-18 (BACKLOG #43). Written the way `RAIL_RULES.md` was: each rule plainly, numbered, tagged.
> It describes **what the code does today** (`src/sim/systems/transfer.ts`, `reachStackers.ts`, `tractors.ts`, `src/sim/landside.ts`), so you can say what's wrong.
> Nothing is built from this draft. Questions for you are marked **Q**.
> **Reviewed against the code 2026-12-19.** Corrections are marked ✎ and listed in §0. Two are new questions (Q6, Q7).
> **2026-12-20:** Q1 has a proposed answer, "get a box" (§P, tested on the branch, `docs/plans/YARD_Q1B_TEST.md`). Q6 answered by the owner. Still to agree: §P itself, Q2–Q5, Q7.

## 0. Review 2026-12-19: what the draft got wrong or left out
1. ✎ **Block vs zone.** There is one yard block (rows A-01…), split into **zones**, one per reach stacker. The draft said "block" where the code means zone. Fixed throughout.
2. ✎ **Two layouts.** The four-reach-stacker yard (every multi-crane scenario) has **one transfer point per zone**. The two-reach-stacker yard (default, Feeder 700, the stints) has **two per zone**. Some rules only bite in one layout (Y1.3, Y3.2, Y5.1).
3. ✎ **Weighted scores, not strict order.** Y1.3 and Y3.2 add their criteria into one score, so a big difference in a later criterion can beat a small one in an earlier criterion. The weights are now stated.
4. ✎ **The reach stacker digs ahead.** For a tractor or truck still on its way to collect a box, the reach stacker already digs that box out. Only the hand-over waits for it to arrive. The draft left this out, and it matters for Q1. (New Y2.3.)
5. ✎ **Setting a box down.** Y2.4's stack choice is used for every box the reach stacker sets down (drops from tractors and trucks), not only when digging out. Booked boxes are avoided heavily, not "never".
6. ✎ **No automatic housekeeping.** The automatic reach stacker only works for whoever is at its transfer points. It never tidies the stacks ahead. Only you can, in the yard stint, with the due-soon list. (New Y2.6, Q6.)
7. ✎ **When a transfer point is booked and freed.** A load's is booked at dispatch (Y1.3, BACKLOG #53), a discharge's as the crane is about to land the box (Y3.2), and a truck's after the gate (Y5.1). Each is freed only once the vehicle has left the stand. (Y3.1)
8. ✎ **Who gets a freed transfer point first.** In each tick: the yard queue's head, then new load pickups, then trucks. (Y4.2)
9. ✎ **Load waits are counted as tractor waits.** A crane waiting for a load because the zone's transfer point is taken shows as "waiting for tractor" in its stats and the KPIs. Only a discharge held for lack of a yard place counts as "waiting for yard". So the yard's share of lost time is under-reported. (New Q7.)
10. ✎ Q2 belongs to Y2.2 (the 15-min truck rule), not Y2.3.

## Open questions (summary)
- **Q1 (Y1.3, with #53):** should the load box be chosen when the tractor is dispatched (as now), or as late as possible? And should its transfer point be taken at dispatch (as now), or only when the tractor arrives? → **Proposed: "get a box" (§P). For sign-off.**
- **Q2 (Y2.2):** should a reach stacker serve a waiting truck before the crane's next tractor after 15 min?
- **Q3 (Y3.2):** should a discharged box go to the emptiest zone, or to the zone of its onward journey?
- **Q4 (Y4.2):** should the yard queue (4 places) be first come, first served, or follow the crane's order? → **For pickups, answered by §P (P5: the crane's order). Drops still to decide.**
- **Q5 (Y2.4):** should digging out put the moved box somewhere it won't be in the way again?
- **Q6 (Y2.6):** should the automatic reach stacker housekeep when idle (dig out boxes due soon)? → **Answered (owner, 2026-12-19): no.** Those moves take time and would hit the schedules. Y2.6 stands; only the player housekeeps.
- **Q7 (Y4.3):** should a crane waiting for a load because the yard can't hand it out count as "waiting for yard"?

## §P. Proposed answer to Q1: "get a box" (for sign-off; replaces Y1.3, Y1.4, Y2.3's dig-ahead for loads, Y3.3 and, for pickups, Y4.2)
Tested on the branch against today's rules and option B (transfer point on arrival, box at dispatch): fastest in every multi-crane scenario (three-crane 287 → 252 min, crowded-rail 210 → 170), never slower, 0 stuck or overlapping vehicles in 168 runs, honesty gate passed on seeds 1–40 and 41–80. Numbers: `docs/plans/YARD_Q1B_TEST.md`.
1. **P1 A load job is handed out with no box.** It still goes to a tractor in the crane's strict order (TR1), the nearest free tractor to the yard queue entry (one already at a transfer point counts as 0). SIMPLIFIED.
2. **P2 Only as many as there are boxes.** A tractor is sent for a load only while the yard holds more fitting boxes (Y1.1, not yet bound) than tractors already sent for that kind of box. Export boxes keep arriving during a ship, so a crane can be short of a kind for a while; the crane's panel says "no box" (as `loadWait` does today). SIMPLIFIED.
3. **P3 Box and transfer point are chosen together, where the tractor decides:** at the yard queue entry; at its transfer point, if it is already at one; or on the yard road past the queue, among the transfer points still ahead of it (the road is one-way). Y1.3's score is used over the free transfer points: blockers × 100 + carry (m) + vehicles at that zone's transfer points × 30. The box is booked from then until it is loaded (as Y1.4). SIMPLIFIED.
4. **P4 No free transfer point:** the tractor waits in a yard queue bay; with the queue full, it goes round to the holding area and is sent again when a bay frees. It never stops on the road. INVENTED (the queue size stays 4, Y4.1).
5. **P5 Who gets a freed transfer point:** the waiting load tractor (in the queue or in holding) whose crane needs it soonest, by its job's place in the crane's order (`order − releasedThrough`, the reach stacker's own key, Y2.2). On a tie, the one that has waited longest (BACKLOG #58). One that can't use any free transfer point (none in a zone holding its kind) keeps every zone holding its kind from those behind it, so a crane's next box is never overtaken by a later one. The queue is where tractors wait, not the order they're served in. SIMPLIFIED.
   - Found testing: served in arrival order, the last boxes of a kind went to later jobs and one crane waited 68 min for its next load.
6. **P6 No digging ahead for loads.** With no box named until the transfer point is taken, the reach stacker has nothing to dig for in advance; Q6 (no housekeeping) stands. In the tests this cost little: 2–9 digging moves per ship.
7. **P7 The forecast follows it** (forecast spec FC4): a transfer point's cycle is timed from the tractor's arrival until it leaves with the box, and a ship worked by one crane gets no bunching allowance (BACKLOG #55).
- **Tractor rules this changes (need your sign-off):** TR3 (a load waits for an unclaimed fitting box, not a free transfer point) and TR5 (a load's target is the yard queue entry, not a transfer point).
- **Realism: unverified.** I haven't confirmed how real terminal systems time the box choice for a load (at dispatch, or late, once the vehicle is in the yard). Marked unverified until checked.
- **Not decided here:** drops (discharges) keep Y3.2 and first come, first served in the queue (Q4, drops).

## Y1. Which box a load takes, and when (#38)
1. **Y1.1 A load job names a class, not a box.**
   - A crane's load job (work instruction) is planned from the stowage plan with a slot and a weight class.
   - Any box for that ship, of that class and the bay's length (20 or 40 ft), sitting in the yard, will do.
   - REAL: pre-stow planning by class is common practice. Exact rules vary by terminal.
2. **Y1.2 Free boxes only.** A box already booked to another job (`boundWi`) is skipped. SIMPLIFIED.
3. **Y1.3 The box is chosen when a tractor is dispatched to the job**, not when the crane needs it (`chooseLoadBox`, called from `dispatchTractors`).
   - ✎ One score per fitting box, lowest wins: boxes on top of it × 100, plus the reach stacker's carry from its stack to the nearest free transfer point of its zone (metres), plus vehicles booked at that zone's transfer points × 30. Ties go to the lower box number. So one box on top weighs as much as 100 m of carry.
   - ✎ In the four-reach-stacker yard the zone has one transfer point, and it must be free, so the last term is always 0; the carry is to that one stand. In the two-reach-stacker yard it picks the closer of the two stands, and counts the other one's vehicle.
   - The box and the transfer point are booked together. If no transfer point in any zone holding a match is free, the tractor isn't dispatched yet (and the crane's next loads behind it wait too: TR1).
   - SIMPLIFIED.
   - **Q1:** keep the box fixed at dispatch? And should the transfer point be taken at dispatch (as now: held through the tractor's drive, ~385 s per box against the reach stacker's ~150 s, which slows the end of a ship, BACKLOG #53), or only on arrival? The reach stacker already digs the box out while the tractor drives (Y2.3), so a later booking keeps that head start.
4. **Y1.4 A booked box stays booked** until it is loaded, even if a better one frees up. SIMPLIFIED.

## Y2. Reach stacker order choice
1. **Y2.1 One reach stacker per zone**, working only its own bays and transfer points. SIMPLIFIED.
2. **Y2.2 It picks its next order from whoever is at its transfer points**, lowest key first (`autoRsOrder`, `clientKey`):
   - **tractors:** their job's place in the crane's order, counted from the crane's progress (`order − releasedThrough`), so the crane's next box comes first;
   - **trucks:** after the tractors (key +1,000,000), oldest first;
   - **a truck waiting over 15 min** jumps ahead of every tractor (key −1,000,000).
   - INVENTED (the 15 min).
   - **Q2:** is 15 min the right line for trucks to jump the crane's tractors? Real yards usually favour the ship, with a cap on truck turn time.
3. **Y2.3 Each client gets one of three orders:**
   - *take* its drop: lift the box off and stack it;
   - *give* the box it wants: if that box is on top, hand it over;
   - *shift*: if the box is buried, move the top box away first.
   - A buried box takes one shift per box on top, each chosen again on the next pick.
   - ✎ *take* and *give* wait for the vehicle to be at the stand. *shift* does not: the reach stacker starts digging as soon as a vehicle is booked to collect the box, while it is still on its way. SIMPLIFIED.
4. **Y2.4 Where the reach stacker sets a box down** (`chooseStack`): ✎ for every box it sets down in its zone, whether a drop from a tractor or truck, or a box moved off another when digging. One score per stack with room, lowest wins:
   - each box in the stack already booked to a job or a truck: +10,000 (avoided unless there is no other room);
   - for a box with no outbound ship (an import): each export box in the stack +300 (don't bury exports under imports). An export box gets no such penalty, even on another ship's exports;
   - then boxes already in the stack × 8, distance /6 per metre, row × 2.
   - SIMPLIFIED.
   - **Q5:** it doesn't check whether the moved box will itself be needed soon, so it can be dug out twice. Add a "due soon" check?
5. **Y2.5 The player can take over** a reach stacker (manual): orders are checked (`validateRsOrder`), queued, and run the same programs. REAL controls, SIMPLIFIED physics.
6. ✎ **Y2.6 No automatic housekeeping.** The automatic reach stacker idles when nobody is at its transfer points. It never digs out a box due soon ahead of time. In the yard stint you can, with the due-soon list (`due.ts`). SIMPLIFIED.
   - **Q6:** should the automatic reach stacker housekeep when idle? Real yards do housekeeping in quiet spells (common practice; details unverified). It would make the yard faster and take one of your yard-stint jobs off you.

## Y3. Transfer points
1. **Y3.1 Each zone has transfer points (TPs)** on the road side, shared by tractors and trucks: ✎ one per zone in the four-reach-stacker yard, two in the two-reach-stacker yard. A vehicle books a TP before driving to it, and one vehicle holds a TP at a time. ✎ Booked: a load pickup at dispatch (Y1.3), a discharge as the crane is about to land the box (Y3.2), a truck after the gate (Y5.1). Freed: once the vehicle's body has left the stand. REAL (a typical RS yard layout), SIMPLIFIED (fixed TPs).
2. **Y3.2 A discharged box's TP is chosen as the crane is about to land it** (`bookDropStand`):
   - only zones with at least 5 free slots left, after boxes already on their way;
   - ✎ then one score: vehicles booked at the zone's transfer points × 100, minus its free slots; ties go to the lower TP. So the emptier zone wins unless the other has 100 more free slots than it has waiting vehicles × 100.
   - ✎ In the four-reach-stacker yard the first term is always 0 (the one stand must be free), so it is simply the emptiest zone.
   - SIMPLIFIED.
   - **Q3:** real planners send imports to the zone of their onward journey (truck, rail, transhipment vessel). Ours spread load only. Change when imports have onward plans?
3. **Y3.3 A load's TP** is the free TP of the box's zone nearest its stack (Y1.3).

## Y4. The yard queue
1. **Y4.1 Laden tractors with no TP wait in the yard queue buffer**, off the quay, not under the crane (A-033). At most 4 queue (`YARD_QUEUE_CAP`). With 4 queued, the crane holds the box until a place frees ("waiting for yard"). INVENTED (4).
2. **Y4.2 The queue is first come, first served:**
   - the head takes the first TP that frees, before any new pickup is booked (`serveYardQueue`);
   - a tractor already on its way into a buffer bay parks first, then goes on.
   - ✎ In each tick, a freed transfer point goes first to the yard queue's head, then to new load pickups, then to trucks (the order of the sim's step).
   - **Q4:** first come, first served ignores which crane is shortest of tractors. Follow the crane order instead?
3. ✎ **Y4.3 How a yard wait is counted.** A crane holding a discharged box for lack of a yard place counts it as "waiting for yard". A crane waiting for a load because no transfer point is free, or the box isn't in the yard, counts it as "waiting for tractor". The crane's panel and the radio say why while no tractor has the job yet (`loadWait`: no TP / no box), but not once a tractor is waiting at the stand for the reach stacker.
   - **Q7:** count those load waits as "waiting for yard" too? It would show the yard's real share of lost time in the stats, KPIs and debrief "where the time went". Reporting only; nothing else changes.

## Y5. Truck jobs (landside)
1. **Y5.1 A truck with an appointment books a TP** after the gate: ✎ to collect, the free TP of its box's zone nearest the box; to drop, the same choice as a discharge (Y3.2). REAL (appointments), SIMPLIFIED.
2. **Y5.2 Trucks queue for a TP** if none is free, and the reach stacker serves them per Y2.2.
3. **Y5.3 Trouble trucks** go to the trouble window first and only then to the yard (see `landside.ts`). Out of scope for this draft.

## What this draft is not
- Not frozen: nothing changes in the code until you've answered Q1–Q7 and the rules are frozen.
- Rules are stated from the code. Where the code and this text disagree, the code is what runs today, and the difference is a finding for the review.
