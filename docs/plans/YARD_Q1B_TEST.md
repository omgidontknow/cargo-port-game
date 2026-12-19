# Yard rules Q1, option B: transfer point taken on arrival (experiment)

Branch only (`TP_ON_ARRIVAL = true` in `src/sim/systems/constants.ts`). Main still books the transfer point (TP) at dispatch.

## What B does
- A load job goes to the nearest free tractor even when every TP of the box's zone is taken (the box must still fit).
- The tractor drives to the yard queue entry. There it takes a free TP in its box's zone; else a queue bay; else it goes round to holding and is sent again when a TP or bay frees.
- The queue serves pickups first come, first served per zone; drops stay strictly first come, first served.
- The reach stacker still digs the box out while the tractor drives (Y2.3).
- The measured feed time per box is ~265 s under B (about 385 s with dispatch booking). The forecast prior follows it.
  The physical TP cycle doesn't get shorter. What goes is the time the TP is booked while still empty (seeds 1–4, 4.5 h):

  | | booked, tractor still driving | tractor at the stand | total |
  |---|---|---|---|
  | three-crane A | 194 s | 188 s | 382 s |
  | three-crane B | 59 s | 210 s | 269 s |
  | feeder700 A | 154 s | 250 s | 404 s |
  | feeder700 B | 50 s | 303 s | 353 s |

  The time at the stand goes *up* under B (+22 s, +53 s): under A a load is only handed out once a TP is free, which usually means the reach stacker is free to start digging. Under B loads go out while the TPs are still busy, so the reach stacker starts on the box later, but the tractor arrives just as soon. In the 2-RS yard that's the likely cause of B's slowdown.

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
- **One- and two-RS yards were 1–3% slower: found and mostly fixed ("rebox", below).**
- **Rule changes this needs (owner sign-off):** TR3 (a load no longer waits for a free TP, only for a fitting box) and TR5 (the target is the zone's TP nearest the box, picked on arrival). The rule tests were made B-aware.

## The one- and two-RS slowdown (analysed 2026-12-19)
Where the crane's wait for tractors went (seeds 1–6). Almost all of it is a loaded tractor still driving to the crane, the same under A and B. The extra B wait is **load tractor at the TP, RS handing over its own box** (default +2 min per ship, Feeder 700 +6, one RS +12), plus, with one RS, the RS taking a discharge drop first (+11).

**Cause:** under B the box is still chosen at dispatch, scored against the zone's nearest TP. The TP is only taken on arrival, and the near one is often busy by then. The tractor gets the zone's other TP, so the RS carries the box further.

| | wrong TP (A → B) | stack → TP carry (A → B) |
|---|---|---|
| default | 18% → 40% | 18 → 27 m |
| Feeder 700 | 23% → 47% | 20 → 30 m |
| starved (1 RS) | 29% → 74% | 28 → 65 m |
| three-crane (1 TP per zone) | 0% → 0% | 12 → 12 m |

That's why the 4-RS yards (one TP per zone) only gain.

Not the cause: zone balance. Raising the per-zone busy penalty in the box choice from 30 to 1000 changed nothing.

**Fix tested, "rebox" (SIMPLIFIED, like #22's "any eligible box"):** when the tractor takes its TP, it swaps to the fitting box in that zone that suits that TP best (blockers first, then carry). It doesn't swap once the RS has the box. Ship minutes, seeds 1–8 (0 invariant errors in all 168 runs):

| | A | B | B + rebox |
|---|---|---|---|
| default | 236.0 | 238.7 | 236.7 |
| feeder700 | 370.9 | 376.8 | 374.0 |
| starved | 325.5 | 334.9 | 326.1 |
| three-crane | 287.2 | 259.8 | 259.0 |
| crowded-rail | 210.1 | 178.3 | 178.7 |
| breakdown | 295.1 | 266.0 | 266.4 |
| uneven-ship | 297.1 | 274.2 | 274.0 |

Left over: Feeder 700 +3 min (about 1%), from the RS serving discharge drops and earlier loads first while a load waits. The forecast test (FC4) now checks that a slower feed pushes the finish back, 3 h in. Under B a faster feed often changes nothing, because the feed is no longer the limit.
