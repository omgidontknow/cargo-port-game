# Quay sim code review (lights out, 2026-12-18)

A static read of the R6 tractor and rail code in `src/sim/sim.ts`: `dispatchTractors`, `handBack`, `mayRelease`,
`safeSpot`, `expectedWait`, `releaseFront`, `tractorCap`, `pickCrane`, `updateFixed`. Nothing here changes gameplay;
items marked *fix in split* are comment or constant moves for step 7, and the rest are questions for the owner.

## Correct as far as I can see
- **Order is kept whole.** `dispatchTractors` assigns each crane's jobs strictly in order; `handBack` undoes only from
  the back (newest job first, and stops at the first tractor that isn't parked empty in holding); `releaseFront`
  shifts every job up one and un-assigns only the last. No path leaves a hole in a crane's order.
- **Safe spot** builds the queue from the cranes' stop positions, nose to tail, so it adapts to `RELEASED` and the
  tractor length (owner rule: no hard-coded distance).
- **A handed-back job isn't grabbed again at once**: `pickCrane` only offers cranes for which `craneTakesTractors` is
  true, and a stopped crane isn't one of those.
- **Tractor cap** keeps one tractor free for the crane the others wait for, even with a single crane working.

## Tidy-ups (fix in split, no behaviour change)
1. **Two orphan doc comments.** `/** Free = no job and parked … */` sits above `handBack` (it belongs to `isFree`),
   and the "Waiting for its turn on the rail …" block sits above `mayRelease` (it belongs to `railHeld`). Editors
   show the wrong text on hover.
2. **Layout numbers inside functions.** `tripGuess` uses `410` and `407` (quay and yard x), and `driveFromHolding`
   uses `60` m for the connector and 5 m/s. These break silently if the layout or the yard changes, which is the
   same risk as backlog item 42 (yard scaling). Move them to named constants or read them from `layout`.
3. **Several rules for the same "stopped" test.** `craneStopped`, `craneTakesTractors` and `railHeld` overlap.
   A short table in `docs/plans/RAIL_RULES.md`, or a single function returning the reason, would make them easier
   to read.

## Questions for the owner (logged, not decided)
- **Q1. A crane the player holds hands its tractors back.** `expectedWait` returns *Infinity* when the crane in
  the way is held by the player or inactive, so every waiting crane behind it hands back its parked tractors and
  releases the one under it. That suits a long hold, but a 30-second hold to look at something costs the waiting
  crane its tractors. Real practice: a supervisor's short stop wouldn't trigger a tractor re-plan. One option is to
  treat a hold as "unknown" and wait one round trip before releasing.
- **Q2. Loaded tractors wait however long the wait is.** `releaseFront` only lets empty tractors go (a loaded one
  carries a box for this crane's bay). That's realistic for a discharge already lifted, but a long breakdown could
  keep a loaded tractor at the crane for an hour. Accepted for now; it's in the R6 notes.

## Not reviewed tonight
The yard side (`chooseLoadBox`, `chooseStack`, `bookDropStand`, `serveYardQueue`) is written up as draft rules in
`docs/plans/YARD_RULES.md`. Its review belongs with the yard work.
