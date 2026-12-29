# Yard rules Q1, option B: transfer point taken on arrival (experiment)

> Archived 2026-12-29: built. Kept for history; the status line below is as it was when last edited.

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

## "Get a box" (built 2026-12-19, owner's proposal; `GET_A_BOX`, on top of B)
A load job still goes out in the crane's order (TR1), but with **no box**. The tractor gets its box and TP together when it reaches the yard queue's entry, using main's box scoring (Y1.3) over the free TPs. A tractor already at a TP is given a box right there; one already past the queue entry chooses only among the TPs ahead of it. Rebox isn't needed.
- **Count:** tractors are sent for a kind of box (call, weight class, size) only while there are more such boxes in the yard, not yet bound, than tractors already sent for that kind. This matters because export boxes keep arriving during the ship: the yard is short of a kind for 3–49 min per 10 h, depending on the scenario. (*2026-12-20, #60:* not so today: exports are all in the yard before work starts and no crane waits for one; the 3–49 min counted cranes that weren't waiting.)
- **Who gets a free TP:** the waiting load tractor (queued or in holding) whose crane needs it soonest (job order − released, as the reach stacker ranks clients); on a tie, the one waiting longest. One that can't be served keeps every zone holding a box for it from those behind it. The queue is a place to wait, not the order of service.
  - Found while testing: served in arrival order, the last boxes of a kind (all behind one zone's single TP) went to later jobs. STS1's next load drove round to holding for 68 min while STS1 waited.
  - Ties broken by tractor number let one crane's next load lose to another's for 28 min (backlog #58: same pattern latent on main).
- **No proactive digging** (owner: those jobs take time and would hit the schedules).

Ship minutes, seeds 1–8, 0 invariant errors (stuck, overlap, deadlock) in all 168 runs:

| | A (main) | B + rebox | get a box | crane waiting for tractors, A → get a box (min) | laps per ship |
|---|---|---|---|---|---|
| default | 236.0 | 236.7 | 235.8 | 33 → 33 | 0 |
| feeder700 | 370.9 | 374.0 | **365.3** | 51 → 46 | 0 |
| starved | 325.5 | 326.1 | 326.1 | 123 → 123 | 0 |
| three-crane | 287.2 | 259.0 | **252.1** | 181 → 93 | 6.3 |
| crowded-rail | 210.1 | 178.7 | **170.1** | 227 → 117 | 4.0 |
| breakdown | 295.1 | 266.4 | **256.2** | 272 → 143 | 14.0 |
| uneven-ship | 297.1 | 274.0 | **266.8** | 176 → 109 | 4.5 |

Tractor time queued on the road falls too (three-crane 47 → 21 tractor-min per ship).

Open:
- Longest wait for a box is still 10–46 min in a few runs. These are mostly the end of a ship, when the remaining boxes of a kind sit behind one zone's single TP, or a breakdown. That's a limit of the box mix in the yard, not of the rule.
- Laps round the loop when the queue is full stay (up to 14 per ship in a breakdown).
- Rules to sign off: TR3 (a load waits for an unclaimed fitting box, not a TP), TR5 (load target is the yard queue entry), and the yard queue's service order (urgency, not arrival).

**Honesty gate with "get a box", first try: FAILED** (fixed below). Median miss 7.5 min (limit 7) and mean +4.5 min (limit ±4); 91% within 15 min, 96% inside the ±. By scenario: breakdown median 9.8, mean +5.5; Feeder 700 mean +8.1. The forecast is now pessimistic: ships finish sooner than it expects. The measured TP time per box went *up* slightly (three-crane 268 → 296 s), so the forecast's per-TP feed model no longer matches how the yard behaves. That needs working out before this could merge.

## Forecast fixed for "get a box" (2026-12-20)
- **Yard feed timed from arrival.** A TP can now be booked for a tractor still in holding, so "booked → left" counted a drive the forecast already has on the crane side. The feed is now timed from the tractor's arrival at the stand until it leaves with the box (the reach stacker's hand-over), prior 210 s. Switching the feed term off entirely took the multi-crane error to ~0, which is how I found it.
- **No allowance for a ship worked by one crane (BACKLOG #55).** The 15% allowance covers cranes getting in each other's way; a lone crane hardly has that, so Feeder 700 read about +10 min pessimistic. Dropping it only for multi-crane ships' last crane made breakdown optimistic (−4 min), so that was left as it is.
- **Gate:** passes on seeds 1–40 and on fresh seeds 41–80.

| | median | within 15 min | mean | inside ± |
|---|---|---|---|---|
| main (A), seeds 1–40 | 6.0 | 94% | +1.9 | 98% |
| get a box, seeds 1–40 | 5.6 | 92% | +1.5 | 95% |
| get a box, seeds 41–80 | 5.7 | 93% | 0.0 | 94% |

Feeder 700's median went from 7.6 to 2.1. Breakdown is the weakest (median ~9.5) but within the marks.

## 2026-12-20 · Q4 drops by crane order, Q5 due-soon stacking (after the freeze cleanup)
Seeds 1–8, ship minutes (first to last move), mean crane wait for yard / for tractor (min), digging moves per ship. 0 invariant errors in all 224 runs. fcfs = drops first come, first served; crane = the long crane's drop first; Q5 = +600 per box due soon buried.

| scenario | variant | ship min | wait yard | wait tractor | digs |
|---|---|---|---|---|---|
| breakdown | crane-Q5 | 254.0 | 74.5 | 88.2 | 30.4 |
| breakdown | crane-noQ5 | 254.4 | 74.2 | 86.0 | 33.8 |
| breakdown | fcfs-Q5 | 257.5 | 72.9 | 89.2 | 28.8 |
| breakdown | fcfs-noQ5 | 257.4 | 71.8 | 89.4 | 32.8 |
| crowded-rail | crane-Q5 | 163.2 | 37.8 | 77.6 | 11.9 |
| crowded-rail | crane-noQ5 | 167.6 | 40.3 | 79.7 | 15.3 |
| crowded-rail | fcfs-Q5 | 166.9 | 42.2 | 76.7 | 12.6 |
| crowded-rail | fcfs-noQ5 | 168.5 | 43.4 | 78.6 | 15.3 |
| default | crane-Q5 | 233.8 | 11.4 | 21.4 | 2.4 |
| default | crane-noQ5 | 234.1 | 11.4 | 21.7 | 2.5 |
| default | fcfs-Q5 | 233.8 | 11.4 | 21.4 | 2.4 |
| default | fcfs-noQ5 | 234.1 | 11.4 | 21.7 | 2.5 |
| feeder700 | crane-Q5 | 363.7 | 15.1 | 30.4 | 11.0 |
| feeder700 | crane-noQ5 | 363.7 | 15.0 | 30.6 | 11.3 |
| feeder700 | fcfs-Q5 | 363.7 | 15.1 | 30.4 | 11.0 |
| feeder700 | fcfs-noQ5 | 363.7 | 15.0 | 30.6 | 11.3 |
| starved | crane-Q5 | 324.5 | 63.1 | 60.2 | 1.9 |
| starved | crane-noQ5 | 324.5 | 63.1 | 60.2 | 1.9 |
| starved | fcfs-Q5 | 324.5 | 63.1 | 60.2 | 1.9 |
| starved | fcfs-noQ5 | 324.5 | 63.1 | 60.2 | 1.9 |
| three-crane | crane-Q5 | 250.0 | 39.4 | 61.0 | 30.6 |
| three-crane | crane-noQ5 | 258.0 | 48.2 | 66.6 | 33.0 |
| three-crane | fcfs-Q5 | 248.8 | 35.0 | 58.9 | 30.4 |
| three-crane | fcfs-noQ5 | 247.7 | 35.8 | 57.5 | 30.0 |
| uneven-ship | crane-Q5 | 255.2 | 38.2 | 60.0 | 30.5 |
| uneven-ship | crane-noQ5 | 259.8 | 42.8 | 61.6 | 32.8 |
| uneven-ship | fcfs-Q5 | 253.2 | 35.7 | 56.2 | 30.0 |
| uneven-ship | fcfs-noQ5 | 260.1 | 43.0 | 62.5 | 31.4 |

Result: crane order no better (three-crane +1 to +10 min), so drops stay first come, first served. Q5 kept: fewer digs in 5 of 7, ship times within ±2 min, uneven-ship −7 min.
