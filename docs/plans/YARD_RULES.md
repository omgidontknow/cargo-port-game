# Yard rules: DRAFT for review (not frozen)

> Overnight run, 2026-12-18 (BACKLOG #43). Written the way `RAIL_RULES.md` was: each rule plainly, numbered, tagged.
> It describes **what the code does today** (`src/sim/sim.ts` on `main` at `722126d`), so you can say what's wrong.
> Nothing is built from this draft. Questions for you are marked **Q**.

## Open questions (summary)
- **Q1 (Y1.3):** should the load box be chosen when the tractor is dispatched (as now), or as late as possible?
- **Q2 (Y2.3):** should a reach stacker serve a waiting truck before the crane's next tractor after 15 min?
- **Q3 (Y3.2):** should a discharged box go to the emptiest block, or to the block of its onward journey?
- **Q4 (Y4.2):** should the yard queue (4 places) be first come, first served, or follow the crane's order?
- **Q5 (Y2.4):** should digging out put the moved box somewhere it won't be in the way again?

## Y1. Which box a load takes, and when (#38)
1. **Y1.1 A load job names a class, not a box.**
   - A crane's load job (work instruction) is planned from the stowage plan with a slot and a weight class.
   - Any box for that ship, of that class and the bay's length (20 or 40 ft), sitting in the yard, will do.
   - REAL: pre-stow planning by class is common practice. Exact rules vary by terminal.
2. **Y1.2 Free boxes only.** A box already booked to another job (`boundWi`) is skipped. SIMPLIFIED.
3. **Y1.3 The box is chosen when a tractor is dispatched to the job**, not when the crane needs it (`chooseLoadBox`, called from `dispatchTractors`, `sim.ts:1357`).
   - Fewest boxes on top of it counts most (×100), then distance from its stack to the nearest free transfer point of that block, then that block's reach stacker backlog (×30). Ties go to the lower box number.
   - The box and the transfer point are booked together. If no transfer point in any block holding a match is free, the tractor isn't dispatched yet.
   - SIMPLIFIED.
   - **Q1:** real terminals often fix the box at dispatch, as here. Some re-pick later if a better one turns up. Keep it as is?
4. **Y1.4 A booked box stays booked** until it is loaded, even if a better one frees up. SIMPLIFIED.

## Y2. Reach stacker order choice
1. **Y2.1 One reach stacker per block (zone)**, working only its own bays and transfer points. SIMPLIFIED.
2. **Y2.2 It picks its next order from whoever is at its transfer points**, lowest key first (`autoRsOrder`, `clientKey`):
   - **tractors:** their job's place in the crane's order, counted from the crane's progress (`order − releasedThrough`), so the crane's next box comes first;
   - **trucks:** after the tractors (key +1,000,000), oldest first;
   - **a truck waiting over 15 min** jumps ahead of every tractor (key −1,000,000).
   - INVENTED (the 15 min).
3. **Y2.3 Each client gets one of three orders:**
   - *take* its drop: lift the box off and stack it;
   - *give* the box it wants: if that box is on top, hand it over;
   - *shift*: if the box is buried, move the top box away first.
   - A buried box takes one shift per box on top, each chosen again on the next pick.
   - **Q2:** is 15 min the right line for trucks to jump the crane's tractors? Real yards usually favour the ship, with a cap on truck turn time.
4. **Y2.4 Digging out (shift) puts the box on top in the best other stack of the block** (`chooseStack`):
   - never on a box already booked to a job or truck (×10,000);
   - for a box with no ship, avoid stacks holding export boxes (×300);
   - then lower stacks, nearer, lower rows.
   - SIMPLIFIED.
   - **Q5:** it doesn't check whether the moved box will itself be needed soon, so it can be dug out twice. Add a "due soon" check?
5. **Y2.5 The player can take over** a reach stacker (manual): orders are checked (`validateRsOrder`), queued, and run the same programs. REAL controls, SIMPLIFIED physics.

## Y3. Transfer points
1. **Y3.1 Each block has transfer points (TPs)** on the road side, shared by tractors and trucks. A vehicle books a TP before driving to it, and one vehicle holds a TP at a time. REAL (a typical RS yard layout), SIMPLIFIED (fixed TPs).
2. **Y3.2 A discharged box's TP is chosen as the crane is about to land it** (`bookDropStand`):
   - only blocks with at least 5 free slots left, after boxes already on their way;
   - then the block whose reach stacker has the fewest waiting (×100);
   - then the emptiest block; ties go to the lower TP.
   - SIMPLIFIED.
   - **Q3:** real planners send imports to the block of their onward journey (truck, rail, transhipment vessel). Ours spread load only. Change when imports have onward plans?
3. **Y3.3 A load's TP** is the free TP of the box's block nearest its stack (Y1.3).

## Y4. The yard queue
1. **Y4.1 Laden tractors with no TP wait in the yard queue buffer**, off the quay, not under the crane (A-033). At most 4 queue (`YARD_QUEUE_CAP`). With 4 queued, the crane holds the box until a place frees ("waiting for yard"). INVENTED (4).
2. **Y4.2 The queue is first come, first served:**
   - the head takes the first TP that frees, before any new pickup is booked (`serveYardQueue`);
   - a tractor already on its way into a buffer bay parks first, then goes on.
   - **Q4:** first come, first served ignores which crane is shortest of tractors. Follow the crane order instead?

## Y5. Truck jobs (landside)
1. **Y5.1 A truck with an appointment books a TP** in the block of its box (collect) or of free space (drop), after the gate. REAL (appointments), SIMPLIFIED.
2. **Y5.2 Trucks queue for a TP** if none is free, and the reach stacker serves them per Y2.2.
3. **Y5.3 Trouble trucks** go to the trouble window first and only then to the yard (see `landside.ts`). Out of scope for this draft.

## What this draft is not
- Not frozen: nothing changes in the code until you've answered Q1–Q5 and the rules are frozen.
- Rules are stated from the code. Where the code and this text disagree, the code is what runs today, and the difference is a finding for the review.
