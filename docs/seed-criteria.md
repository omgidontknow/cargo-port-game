# What a seed run must pass

A seed run is one scenario, one seed and a set number of game hours. The checks below run **every sim tick** (`src/sim/invariants.ts`). The first broken rule fails the run and names the rule. An exception thrown by the sim also fails the run.

## 1. Every tick: physical rules (nothing impossible)
- **Vehicles:** no NaN position or speed, and no negative speed. Each vehicle body sits only in road cells it owns. No two vehicles closer than their half-widths plus 0.2 m (**overlap**). Reach stackers stay at least 5.5 m apart.
- **Containers:** each box is in exactly one place. Its recorded location matches where it is: ship bay/row/tier, yard stack, tractor, truck or crane. Box count is conserved (created − departed = boxes in the terminal). No unknown boxes.
- **Ship:** no deck boxes unless the hatch cover is closed. Both 20 ft bays of a 40 ft position keep their hatches in step. A box only goes in a bay of its own length (20 ft vs 40 ft).
- **Yard:** no stack above its maximum tier.
- **Stands:** an occupied stand is booked by the vehicle standing on it.

## 2. Every tick: crane rail rules (`docs/plans/RAIL_RULES.md`, RR1–RR9)
- Cranes are never closer than the crane gap, and their reserved moves never overlap.
- No crane sits within the gap of another crane's working bay position ("fix 4").
- **Mutual wait:** two cranes waiting for each other for over 2 min fails.
- **Idle blocker:** waiting over 2 min for a crane that has been idle over 1 min fails.
- **Early warning:** a crane waiting its turn over 15 min fails if no crane in its chain is broken down, working or moving.
- No crane asks for a position beyond the rail's reach. The split never gives a crane a position it can't reach.

## 3. Every tick: quay road rules (`docs/plans/TRACTOR_RULES.md`, TR1–TR11; built in rail rework R6)
- **Queue room:** at every berth, each bay must leave room for 3 tractors queued in the crane lane (3 × 17.5 m + 2 × 1.5 m gaps). Computed from the rule and the tractor size, not hard-coded.
- **Safe spot:** a tractor bound for a crane may not wait ≥ 2 min on the shared road (outside the crane lanes and pool stands) behind another tractor for the same crane.

## 4. Every tick: progress (nothing stuck)
- **Stuck in traffic:** any vehicle waiting over 10 min fails, unless the wait is legitimate (e.g. queued for a busy crane). It also fails if it is stuck behind a vehicle that could move.
- **Deadlock:** a wait cycle (A waits for B waits for A) lasting over 2 min fails.
- **Blocked 3 h:** any vehicle blocked 3 h fails. Exception: a tractor in its own crane's lane counts from when that crane last stopped (broken down or waiting its turn on the rail).
- **Stall:** a ship being worked where nothing moves for 15 min fails, unless every crane is genuinely stopped (e.g. all broken down).

## 5. Per run: output targets
- 7-day `soak` runs: more than 20 ship calls completed. 7-day `soak-cranes` and `soak-fixed` runs: more than 25.
- Stress run: more than 3 calls completed in 72 h.

## The seed sets
| Set | Where | Runs |
|---|---|---|
| Unit/harness | `npm run check` | 8 h × seeds × scenarios, short |
| Quick soak | `npm run soak:quick` | 12 regression seeds (7 days each), 3 smoke runs (48 h, heavy fuzz) and 3 rail-rule checks (1000+ checks each for 2, 3 and 4 cranes): 18 tests |
| Soak (CI) | `npm run soak` | `soak` seeds 1–20; `soak-cranes` and `soak-fixed` seeds 1–10 (even seeds fuzzed); all 7 days; plus stress (8 tractors, 1 reach stacker, near-full yard, 72 h fuzzed) |
| Deep sweep (CI, weekly) | `npm run sweep` | 200 runs, seeds 100+, all three scenarios, 7 days, heavy fuzz (4×) |

**Fuzz** fires random player and dev commands during the run: hold or release a crane, move a bay, change the split, toggle the supervisor, change tractor mode or numbers, break a crane down for 5–40 min, call a crane. Heavy fuzz fires them 4 times as often.

## Separate: the forecast honesty gate (`stepb.soak`)
This gate checks forecast accuracy, not run safety (`docs/plans/FORECAST_SPEC.md` FC11, FC12). Four scenarios (uneven ship, three-crane, breakdown, Feeder 700: one crane in the two-reach-stacker yard) × 40 seeds. The ship's finish forecast, made 1 h out, is compared with the real finish. It must meet all of these:
- median error ≤ 7 min;
- ≥ 85% within 15 min;
- ≥ 70% of finishes inside the shown ± band (forecasts 1–4 h out; the band is ± the larger of 10 min and 25% of the time left);
- mean error within ±4 min (neither too optimistic nor too pessimistic).

Samples with a breakdown starting after them are left out; samples taken during a repair count for the ± only (FC12).

A **ship-length guard** also checks that, on average, ships don't take longer than on main before the rail rework (`tests/baselines`).
