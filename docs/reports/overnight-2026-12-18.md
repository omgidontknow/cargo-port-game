# Overnight report, 2026-12-18 ("lights out")

Freeze point: `main` at `722126d` (R6). Branch: `claude/lights-out-2026-12-18`.

## Summary
- **Sweep #1** (200 runs, fresh seeds from 1000, every scenario, fuzz ×4): **198 clean, 2 failures.** Both are now
  regression seeds and fixed.
- **Invariant audit:** every rule now has a test that must fail when the rule is broken (26 tests). It found 4 gaps,
  all closed.
- **Reviews:** architecture (`docs/reports/architecture-review.md`), quay sim code (`docs/reports/quay-code-review.md`),
  draft yard rules (`docs/plans/YARD_RULES.md`, open questions at the top).

## Sweep results
| Round | Runs | Clean | Failures |
|---|---|---|---|
| #1 (`9884ff7`) | 200 | 198 | soak-cranes 1003 (rail overlap), soak-cranes 1012 (safe spot) |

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

## Still to come tonight
Sweep #2 on the fixes, the `sim.ts` split with its two guards, the speed check, then merge if all green.
