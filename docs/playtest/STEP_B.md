# Step B playtest: crane lanes, the supervisor and moving bays

About 20–30 minutes. Live build: https://omgidontknow.github.io/cargo-port-game/ (add `&dev=1` for the dev menu). Scenario links pick the ship; `paused=1` starts paused.

## 1. Read the lanes (5 min)
Open **Sandbox: Three-crane feeder**: `?scenario=sb-three&paused=1` (since 2026-12-21 the "Test:" scenarios are read-only; the sandboxes are the same ships, playable)
- [ ] Each crane has a lane: bays as chips on a time line, "now" fixed, the time line sliding left.
- [ ] "last box ~hh:mm · by hh:mm" at the top. Is it clear whether the ship is on time?
- [ ] STS3 "joins later": its dotted chips are the supervisor's guess of what it will take.
- [ ] Hatched bands: a crane waiting for its neighbour ("waits STS3"). Tap one: does it say why?
- [ ] Shift line at 04:00 and "+1 gang" on cranes running over it.
- [ ] Faded chips on the left are bays already done.

**Tell me:** anything you had to guess at; anything that jumps around without a reason.

## 2. Watch the supervisor (5 min)
Same scenario, play at ×60 to ×300.
- [ ] At about 02:25 STS3 joins: the radio says which bays it takes and the new last box.
- [ ] **Breakdown** (`?scenario=sb-breakdown`): STS2 goes down; the supervisor re-splits on the engineer's guess. Does the radio make sense? Does the forecast move the way you'd expect?
- [ ] Do cranes still wait for each other a lot? (They should wait less after today's change, #35.)

**Tell me:** is the supervisor's call one you'd have made?

## 3. Move bays (10 min)
**Uneven ship** (`?scenario=sb-uneven&paused=1`), or the three-crane sandbox.
- [ ] Drag a bay along its own lane to reorder. The preview shows the new last box before you let go.
- [ ] Drag a bay into the middle of the other crane's lane. Check the rail wait that appears (hatched), and the cost in minutes.
- [ ] On a phone: tap a bay, then tap a lane (or "STS1 next").
- [ ] The badge says "Your split"; **Hand back** returns it to the supervisor.
- [ ] Under your split, STS3 joining should still get bays (it takes its share; the radio says so, #36).
- [ ] Try to make the cranes jam: odd orders, bays on the "wrong" crane. They should take turns, never stall.

**Tell me:** did any preview lie (the real finish far from the preview)? Did any move feel impossible that a real supervisor could make?

## 4. Watch view (2 min)
Menu → Watch view (or `?watch=1`): lanes and a reach stacker's yard panel live, read-only.
- [ ] Is it useful for watching a whole ship? Anything missing?

## 5. Phone (3 min)
- [ ] Lanes readable; chips tall enough to tap; text selectable; nothing redraws under your finger.

## 6. New since 16 Dec (5 min)
Open **Three-crane feeder** at ×30.
- [ ] "box?" on a crane's lane and "~hh:mm+" on its finish (and on the last box when it is the long crane): the yard has no box left for that load yet. Hover them: is the reason clear?
- [ ] Vessel box: each crane's line beside the forecast ("▶ bay 07" = working bay 07); the bar no longer jumps in height.
- [ ] Yard (Watch view, RS tabs): load tractors arrive with no box and get one at the TP ("get a box"). Does the yard read right? Does "Why this box?" match what you see?
- [ ] Timers over tractors and trucks at TPs show only on waits longer than a normal hand-over. Too few now, or about right?
- [ ] Shift line: "shift 04:00: STS1 runs over · +1 gang". Does it match the lanes?

## Known and on purpose
- Calls, cards, grades and feed first come in step C.
- A started bay can't be moved yet (BACKLOG #28).
- All timings are INVENTED (see `ASSUMPTIONS.md`).
