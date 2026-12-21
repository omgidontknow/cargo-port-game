# Phase 1 playtest note

**Build:** Act I. Two hands-on stints at Coldharbour: **Gate clerk** and **Yard operator (reach stacker)**. Each stint is one game hour (~12 real minutes at ×5), then a debrief.

## How to start
- New to ports? Start with **Act I · 1 Gate clerk: first shift (guided)** (`?scenario=gate-first`): problems one at a time, everything explained.
- Then "Act I · 2 Gate clerk: night shift" and "Act I · 3 Yard operator: reach stacker" (Menu ▾ in the top bar), or `?scenario=gate-stint` / `?scenario=yard-stint`.
- Map: **Whole map** / **My area** buttons; tap anything on the map for what it is and what it's doing.
- Read the brief, press **Start the shift**. The terminal is already running; you take over.
- **Codex** (top bar) explains every underlined word.
- Dev: `?dev=1`, then rungs, fixtures `gate-mid` / `yard-mid`, Autoplay (a bot plays your seat) and **Send trucks now** (5 at once, or one with a chosen problem).

## New to ports? Use the plain-English helper
Add `?plain=1` to the URL (or Dev menu → Plain-English helper). Every line gets an everyday explanation, and the gate has a **What should I do?** button that shows the right call and why.

## Gate clerk: what to try
1. Tap a lane (Gate 1 / Gate 2). Compare the camera image with the OCR box number: a red check digit means a misread. Press **Correct the box number** and type it from the image (the check digit is checked as you type), then decide.
2. Drop-offs: check booking and VGM, and compare the seal tag in the image with the booking's seal number yourself. Pick-ups: check customs, line and terminal holds and whether the box is in the yard.
3. **Admit**, **Trouble ticket** (reason) or **Refuse** (reason). Try admitting a held box once: the debrief explains why it costs points.
4. Watch trucks at the gate, the trouble window and the holding area. A red ring means a vehicle has been held up for over 2 minutes. Report any overlap or stuck truck.

## Yard operator: what to try
1. Pick a job (truck or tractor at a TP). Drop-off: tap the stack to put the box on. Pick-up: if the box is buried, tap stacks to move the boxes on top (rehandles), then it goes to the truck.
2. Keep imports off exports, and keep heavy exports on top (heavy boxes are loaded onto the ship first): good slots reduce rehandles later.
3. **Undo** removes the last queued order; **Tip** shows what an expert would do.
4. With a box in hand, **slot hints** outline stacks green (good) or amber (would bury a box). On for your first yard shift, then off; the button by the block plan switches them.
5. **What cost you time** (under the block plan): each time a vehicle waits for a buried box, the cause is traced back to who put the box on top, and when. Tap a line to mark the stack. Try burying an export for this ship under an import and watch for it when the crane loads.
6. The debrief gives an overall score plus a grade per area, your personal bests, and the three biggest time losses.

## Expected (good bot, seeds 1–3)
| Stint | Score | Notes |
|---|---|---|
| Gate | A (~100) | ~35 transactions/h, turn time ~13 min |
| Yard | B/A (85–99) | ~15 moves/h, 1–7 rehandles (the bot digs; it doesn't plan ahead) |
| Careless bot | C at the gate, B/A in the yard | |

## Screenshots
`docs/playtest/phase1/`: gate desktop, gate debrief, yard desktop, gate phone, yard phone.

## Realism review
- New tags: A-017 to A-024 in `ASSUMPTIONS.md`.
- INVENTED: problem mix for the stint (a bad night, A-021), score (A-022), blocked-box metric (A-023), "no appointment = refused" house rule (A-018).
- Open question for you: should no-VGM trucks be refused outright (some terminals) or ticketed (current)?
