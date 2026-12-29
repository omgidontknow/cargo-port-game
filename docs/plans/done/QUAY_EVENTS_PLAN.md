# Plan: restow and lashing surprises, and exports against the cut-off (owner's picks, 2026-12-22)

> Archived 2026-12-29: built. Kept for history; the status line below is as it was when last edited.

Status: **agreed 2026-12-22.** Owner: shift via the quay only (no on-board shift); rolls cost less than short-shipping a box that was in; the cut-off call replaces the scripted late box. Source: `docs/plans/QUAY_LADDER.md`, "keep the seat busy".

## 1. Restow / lashing surprise
**The real thing** (02_DOMAIN_REFERENCE: "Restows / shifts", "Restow surprises: the pre-stow didn't account for something; the Master rejects part of the plan"):
- A box on board has to be moved before the plan can go on. For example, it sits on top of boxes for this port, or the Master rejects its stowage because of weight, dangerous goods or lashing.
- It is shifted either **on board** (cell to cell, one crane move, if a slot is free) or **via the quay** (landed and loaded again, two moves).
- Restows are usually billed to the line when the stow plan was at fault. (REAL, rates unverified)

**In the game:**
- **Restow:** when a bay's hatch comes off (or its deck is reached), the lashing gang or the chief officer reports N extra boxes to shift, 1–4 of them. They become real crane moves on that bay.
- **Lashing:** a variant where the lashers find damaged lashing gear, and the bay is held for 10–25 min (engineer-style guess ±30%) before the crane can work it.
- **The call's answers,** each with its previewed last box and gang-hours, like the other cards:
  1. *Shift via the quay now*: two moves per box, on this crane. Always possible.
  2. *Shift on board*: one move per box. Only if the ship has a free slot in reach, and slower per move (INVENTED: ×1.3).
  3. *Work it last on this crane*: lashing only. The hold lifts while the crane works elsewhere.
  4. *Give the bay to the neighbour*, if it can reach it.
  - Default, when there's no answer: shift via the quay now.
- **Where you see it:** the bay's chip on the lane grows (more moves) or gets a "held: lashing" band. A marker sits on the ship on the map.
- **The debrief** lists "restows: N moves, billed to the line" (a separate £ line) and the time they cost.

**Built 2026-12-22 (restow, Act I · 5):** see A-051. Not built: the map marker on the ship (the apron box and its label show it).

**Built 2026-12-22 (lashing hold, Act I · 4):** see A-052. 15 min into the work (25 until 2026-12-23: pre-positioned cranes run a few minutes ahead, A-057), the lashers find damaged gear at the next bay of the crane forecast to finish last (10+ min ahead, nothing sent for it yet, not the late box's bay, and not its last bay if another qualifies) and hold it 35 min; their guess is ±30%. The call offers wait (default), work it last (hidden when it is already last) and give it to the neighbour, each with its forecast. The lanes show a "held: lashing" band, the map a dashed amber outline on the bay, and the debrief a line.

## 2. Exports late against the cut-off
**Dropped by the owner, 2026-12-22.** Not to be built; the scripted late box stays in Act I · 4 and Act I · 5. Kept below for the record.

**The real thing** (02_DOMAIN_REFERENCE: "Cut-offs", "Roll-over"):
- Exports must be in the terminal by the CY cut-off. A box that arrives later is **rolled** to the next ship, unless the line asks the terminal to accept it late. A late acceptance is usually charged. (REAL; the exact times and fees are unverified)

**In the game (replaces today's single scripted late box):**
- Each ship has a CY cut-off, a set time before work starts. Feeders get a short one (INVENTED: 2 h; real practice varies by line and terminal).
- A few of her exports, 2–5 boxes, come **through the gate on real trucks**: some before the cut-off and some after. You see them on the map, queueing at the gate.
- **At the cut-off,** the supervisor calls you with the boxes still out and their ETAs:
  1. *Roll them*: they're left for the next ship. No wait, but a service penalty per box (smaller than short-shipping a box that was already in).
  2. *Accept late*: their bays wait for them. The line pays a late-gate fee (£, placeholder), but you risk the berth window. You can still reorder bays on the lanes so those bays come last.
  3. *Accept some*: per box, by bay.
  - Default, when there's no answer: roll the late ones.
- **Later surprises:** a truck you accepted can still be slow, for example stuck at the trouble window. That's soft information: its ETA is a guess.
- **The debrief** shows boxes rolled, boxes accepted late, the fees, and any time lost waiting.

## 3. Where they go
- **Act I · 4 (first split):** one lashing hold, kept simple.
- **Act I · 5 (night shift):** a restow and the cut-off call, replacing today's single late box.
- **Sandboxes:** a "Dev" button to trigger each one.

## 4. §7 checklist
1. **Pillars:** soft information (ETAs and guesses), trade-offs (time against service and money).
2. **Decisions:** shift now or later, on board or via the quay, roll or accept. There's more than one good answer, depending on the spare time.
3. **On the map:** the trucks at the gate and the bay marker on the ship. The lanes are the main place you act.
4. **Uncertain:** lashing-hold guesses and truck ETAs.
5. **Seeing it go wrong:** the chips grow, the hold bands show, and the last box moves on the forecast.
6. **Tracing it back:** the debrief's calls section with each one's forecast.
7. Not automated (the supervisor's default only).
8. **Decision density:** 2–3 more decisions per Act, spread through the shift rather than all at the start.
9. **Calm to pressure:** the cut-off comes early and the restow mid-shift.
10. **Realism:** tagged as above. Times and fees are INVENTED placeholders. The cut-off length is unverified for feeders.
11. **Polish:** the late trucks use the existing gate and roads (no new traffic rules).

## 5. Rough size
About two sessions: restow and lashing first (sim, card, lanes, tests), then the cut-off (gate trucks for the worked ship, card, debrief). Both touch `src/sim`, so each goes through soak:quick and the CI Soak before merge.

## 6. Questions for the owner
1. Is "shift on board" worth it, or is "via the quay" alone (simpler) enough?
2. Should rolled exports cost less than short-shipping a box that was already in? (Real: a roll after the cut-off is the shipper's lateness; leaving a box that was in time is the terminal's fault.)
3. Is it OK to replace today's scripted late box with the cut-off call?

## 7. Owner's answers (2026-12-22)
1. Via the quay only. The "shift on board" answer is dropped.
2. Yes: a rolled export (late against the cut-off) costs less than short-shipping a box that was in time.
3. Yes: the cut-off call replaces today's single scripted late box.
