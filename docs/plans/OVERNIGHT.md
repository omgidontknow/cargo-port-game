# Overnight run: deep sweep, review and tidy

> Code word: **"lights out"**. Say it and I start this plan on whatever `main` is at that moment, so changes made before bed are included.
> Owner, 2026-12-16: soaks keep finding old bugs; clear out residual problems before step C, without slowing day work.

## Before the code word (built 2026-12-16)
- **Soak in CI** (agreed option 3):
  - a quick soak locally (a few seeds plus every regression seed), about 3–5 min;
  - the full soak (20 seeds × 7 days, stress, honesty gate, regression seeds) as the **Soak** workflow, one job per file in parallel, on every push;
  - a merge of a `src/sim` change waits for CI's full soak.
- **Deep sweep workflow** (`.github/workflows/sweep.yml`, manual and weekly; `npm run sweep` runs one shard):
  - about 200 seeds × 7 days over every quay and yard scenario, heavy fuzz (bay moves anywhere, breakdowns, holds), sharded into parallel jobs;
  - each failure reported with scenario, seed, game time and violation.
- **Regression seeds** (`tests/regressions.ts`): every seed that ever failed, run by the quick soak and CI.

## Carried in (2026-12-16 evening): the held batch
The branch holds #35, #36, #22, #24, the "Why this box?" note, soak in CI and rail fixes, not yet on main. Blocked:
- convoys off: heavy fuzz still finds 3 h rail blocks (soak-cranes seed 21 at fuzz ×4), and the forecast gate sits at 79% (needs 80%);
- convoys on: the rail is clean but the forecast gate fails (71%): the forecast doesn't see the end-of-ship yard feed limit (BACKLOG #37).
Overnight, first: build #37, make the rail clean with convoys on (seed 21 heavy fuzz becomes a regression seed first), switch convoys and fixed-tractor fairness back on, then merge only if everything is green. The sweep then runs on that.

## After the code word (overnight, in this order)
1. **Freeze point.** Note `main`'s ref. Everything below runs against it on a new branch.
2. **Start sweep #1** in CI on that ref.
3. **While it runs** (reading, not changing):
   - code review of the quay sim (rail turn-taking, bay moves, re-splits, breakdowns mid-yield, holds, joining cranes);
   - invariants audit (does each rule check what it says; can any hide a real bug);
   - docs tidy (`progress.md` next steps, superseded `ASSUMPTIONS` / `BACKLOG` entries).
4. **Fix** what the sweep and the review find. Each sweep failure becomes a regression seed first, then a fix. Every fix passes `npm run check` and CI's soak.
5. **Sweep #2** on the fixes. Repeat 4–5 until a sweep is clean (at most three rounds; anything still open is written up, not forced).
6. **Split `src/sim/sim.ts`** into `src/sim/quay/` modules (rail, moves, crane programs): pure moves, no behaviour change, proven by identical replay fingerprints over every scenario, then one more sweep.
7. **Speed check**: frame time at ×300 with three cranes on a phone viewport, before and after.
8. **Merge** to `main` only if every check passes (check, CI soak, last sweep clean, browser smoke). Otherwise the work stays on its branch.

## What you get in the morning
- a short report in `docs/reports/overnight-<date>.md`: sweep results per round, bugs found and fixed (with seeds), review findings, what's left open;
- the live build ref and a link to main, if merged.

## Rules
- Nothing that changes gameplay or the UI. Anything that would is written up for you instead.
- No merge of a failing or half-done step; `main` stays playable.
- New realism questions are logged, not decided.
