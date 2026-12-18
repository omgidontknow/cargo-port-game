# Overnight report, 2026-12-18 ("lights out")

Freeze point: `main` at `722126d` (R6). Branch: `claude/lights-out-2026-12-18`.

## Summary
- **Four deep sweeps, 800 runs** (fresh seeds from 1000, every scenario, fuzz ×4): 6 failures in rounds 1 and 3,
  all regression seeds now, all fixed; **the last sweep is clean (200/200)**. One real sim bug (a held crane's
  move); the rest were checks that fired on correct play.
- **`sim.ts` split** into `src/sim/systems/` with identical replays; two new guards in `npm run check`.
- **Merged to main** with every check green (see the end).
- **Invariant audit:** every rule now has a test that must fail when the rule is broken (26 tests). It found 4 gaps,
  all closed.
- **Reviews:** architecture (`docs/reports/architecture-review.md`), quay sim code (`docs/reports/quay-code-review.md`),
  draft yard rules (`docs/plans/YARD_RULES.md`, open questions at the top).

## Sweep results
| Round | Runs | Clean | Failures |
|---|---|---|---|
| #1 (`9884ff7`, seeds 1000+) | 200 | 198 | soak-cranes 1003 (rail overlap), soak-cranes 1012 (safe spot) |
| #2 (`e9afeab`, fixes, seeds 1200+) | 200 | **200** | none |
| #3 (`437d42b`, the split, seeds 1400+) | 200 | 198 | soak-fixed 1404, soak-cranes 1411 (rail early warning; also on main) |
| #4 (`8bbc18d`, check fix, seeds 1600+) | 200 | **200** | none |

## Bugs found and fixed
1. **Held crane still moving, neighbour sent into its position** (soak-cranes 1003, fuzz ×4, 1d 13:58). A hold takes
   effect between jobs, so a crane held part-way through a gantry move finishes that move. The rail rules already
   treated it as stopped, so its position was no longer kept clear and a neighbour was sent to move aside into it.
   A move inside its own position also never set its `target`. **Fix:** a held crane counts as stopped only once it
   has finished gantrying; a move inside its position sets its target. *Sim change (rail view), REAL behaviour kept.*
2. **Safe-spot check fired on yard traffic** (soak-cranes 1012, 4d 13:49). A tractor still driving from the yard to the
   holding area, its job not yet released, queued in the yard behind another tractor for the same crane. The rule is
   about tractors let out of holding with nowhere to wait. **Fix:** the check only looks at released jobs (test code).
3. **Stall check vs. a starved crane** (found after fix 1 changed seed 1003's path, 3d 22:19). The player gave STS3 a
   bay while all 12 tractors were queued for STS1 (waiting behind STS2) and STS2 (broken down, 25 min). A queued
   tractor can't back out of a one-way lane, and loaded ones carry their crane's box, so STS3 waited for the repair.
   **Fix (test code):** a crane with no tractor, because every tractor is queued for a crane stopped for a real
   reason, counts as stopped too, like a rail wait behind a broken crane. **See owner question Q3.**

4. **Rail early warning fired on a crane just released from a hold** (soak-cranes 1411 at 8:30, soak-fixed 1404 at
   2d 16:30; both also fail on main). While STS1 was held, STS2's move aside was withdrawn and it stopped 0.25 mm short
   of its spot. On release the rail rules asked it for the last 0.25 mm, and it went, but that same tick the check
   counted STS2's idle minute from *before* the release, when STS1 was held and not waiting. Its "waited 102 min" runs
   from STS1's first request, which by rule stays fixed through a hold. **Fix (test code):** "idle" counts only while
   the crane has been waiting on that blocker without a break. No sim change.

## Invariant audit (gaps closed)
- A breakdown that overruns its end by a minute is now an error (it would hide a stopped crane from the other checks).
- Waiting for a release order is no longer exempt from "blocked 3 h"; it is counted from the crane's last stop.
- A ship with every crane finished but work still open now counts as a stall (finished cranes were an excuse).
- New rule: a ship can't move on to finishing with jobs not done.

## Questions for you (logged, not decided)
- **Q1. A short player hold makes waiting cranes hand back tractors** (quay review Q1).
- **Q2. Loaded tractors stay at a broken crane however long the repair** (quay review Q2).
- **Q3. Should a crane that suddenly gets work be able to pull tractors from a stopped crane?** Real dispatchers would
  re-route empty tractors, and an export box can often go to any eligible load slot ("any eligible box", #22).
  Today the sim waits for the repair. Options: (a) leave it (the player caused it by moving a bay); (b) empty
  tractors still in the holding area go to the new crane first (small change); (c) loaded tractors swap to an
  equivalent load job on another crane (bigger, touches the load plan).

## `sim.ts` split (step 7)
- `src/sim/sim.ts` 2,157 → 639 lines: the core (setup, commands, the step, calls, fingerprint). The rest moved verbatim
  into `src/sim/systems/`: `shipPlan.ts` (291), `cranes.ts` (310), `tractors.ts` (418), `transfer.ts` (191),
  `reachStackers.ts` (318), `constants.ts` (55).
- How: each system is a small class of `this: Sim` methods, installed on `Sim.prototype`; interface merging keeps the
  types, so no call site changed. `private` dropped from Sim's members (the systems need them).
- Proof: **identical fingerprints** before and after over every scenario × seeds 1–2 × fuzz on/off, sampled every hour
  for 10 h (56 runs, 560 samples).
- Guards added: `tests/boundaries.test.ts` (29 sim files clean, plus a must-fail test of the checker) and the file-size
  review prompt at the end of `npm run check` (`docs/file-size-reviewed.md`).

## Speed check (step 8)
Three-crane, ×300, phone viewport (390 × 844), 300 frames, three rounds each, main (`722126d`) against the branch:
median frame 16.7 ms on both, p95 16.8 ms, mean 17.3–17.4 ms (60 fps, no page errors). The split costs nothing.

## Browser smoke
Branch build, desktop and phone: mid-ship drag (uneven ship), crane lanes, watch view, yard loads, yard jobs and
"Why this box?": all as before, no page errors.

## File-size review (files over 500 lines)
| File | Lines | Split or keep |
|---|---|---|
| `src/sim/sim.ts` | 639 | Keep: split tonight; the rest is one core. |
| `src/sim/landside.ts` | 594 | Keep: one state machine (trucks, gate, out-gate). Review when the gate grows. |
| `src/view/consoles.ts` | 675 | Split with step C's supervisor console (one file per console). |
| `src/view/world.ts` | 711 | Split by layer when it next grows. |
| `src/view/main.ts` | 883 | Split by panel with step C's UI work. |

## Merge
All green on `8bbc18d`: `npm run check` (219 tests), quick soak (22), CI Checks and Soak (with the forecast gate),
last sweep 200/200, browser smoke on desktop and phone. Merged to `main` by fast-forward.
