# Yard rules Q1, option B: transfer point taken on arrival (experiment)

Branch only (`TP_ON_ARRIVAL = true` in `src/sim/systems/constants.ts`). Main still books the transfer point (TP) at dispatch.

## What B does
- A load job goes to the nearest free tractor even when every TP of the box's zone is taken (the box must still fit).
- The tractor drives to the yard queue entry. There it takes a free TP in its box's zone; else a queue bay; else it goes round to holding and is sent again when a TP or bay frees.
- The queue serves pickups first come, first served per zone; drops stay strictly first come, first served.
- The reach stacker still digs the box out while the tractor drives (Y2.3).
- The measured feed time per box is ~265 s under B (about 385 s with dispatch booking). The forecast prior follows it.

## Jam test (2026-12-19)
7 scenarios × seeds 1–8, A (main) vs B, one ship call each. Invariants were checked every 10 s of sim time: stuck in traffic, overlap, deadlock, stall.

| scenario | ship A (min) | ship B (min) | change | laps round the loop per ship (B) |
|---|---|---|---|---|
| three-crane | 287 | 260 | −27 | 10.5 |
| crowded-rail | 210 | 178 | −32 | 3.5 |
| breakdown | 295 | 266 | −29 | 15.2 |
| uneven-ship | 297 | 274 | −23 | 4.0 |
| default (2 RS) | 236 | 239 | +3 | 0 |
| feeder700 (2 RS) | 371 | 377 | +6 | 0 |
| starved (1 RS) | 326 | 335 | +9 | 0 |

- **Invariant errors (stuck, overlap, deadlock): 0 in all 112 runs.**
- **Tractor time queued on the road** (seeds 1–4): lower under B in every run, e.g. three-crane about 46 → 32 tractor-min per ship. The extra waiting is parked in holding, off the road.
- Quick soak: 23/23 passed. Unit, harness and rule tests: all passed (415).
- Honesty gate (40 seeds × 4 scenarios): **passes**, but closer to the marks than main: median 6.4 min (main 6.0), 86% within 15 min (main 94%, mark 85%), mean +1.9, 91% inside the ± (main 98%). Three-crane and breakdown are the loose ones (median about 8). The forecast still paces loads as if each held a TP for the whole cycle; B's queue and holding laps add spread it doesn't model.

## Costs and open points
- **Laps:** when the queue is full, a tractor drives the loop back to holding (up to ~15 per ship in a breakdown). That means more driving (fuel), but no jam.
- **One- and two-RS yards are 1–3% slower.** The cause is not found yet. Likely the tractor no longer waits at its own TP, so an RS that is ahead has no tractor ready.
- **Rule changes this needs (owner sign-off):** TR3 (a load no longer waits for a free TP, only for a fitting box) and TR5 (the target is the zone's TP nearest the box, picked on arrival). The rule tests were made B-aware.
