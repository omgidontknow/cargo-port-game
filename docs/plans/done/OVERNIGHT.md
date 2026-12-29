# Overnight run: deep sweep, review and tidy

> Archived 2026-12-29: built. Kept for history; the status line below is as it was when last edited.

> Code word: **"lights out"**. Say it and I start this plan on whatever `main` is at that moment, so changes made before bed are included.
> Owner, 2026-12-16: soaks keep finding old bugs; clear out residual problems before step C, without slowing day work.
> Refreshed 2026-12-17 after rail rework R6 merged (`722126d`): new sweep coverage, invariant audit, yard rules draft.
> 2026-12-17: added the architecture review against `ARCH_PRINCIPLES.md`.

## Already in place
- **Soak in CI:** the full soak (20 seeds × 7 days, stress, forecast gate, regression seeds) runs as the **Soak** workflow on every push. Quick soak locally.
- **Deep sweep workflow** (`.github/workflows/sweep.yml`, by hand or weekly; input `ref` picks the branch or commit).
- **Regression seeds** (`tests/regressions.ts`): every seed that ever failed.
- **Pass criteria** for every run: `docs/seed-criteria.md`.

## After the code word (in this order)
1. **Freeze point.** Note `main`'s ref. All work goes on a new branch from it.
2. **Widen the sweep** (test code only, no game change):
   - **Fresh seeds** (1000 and up). Seeds 100+ are partly regression seeds already, so they mostly re-confirm known cases.
   - **All quay scenarios:**
     - soak-cranes, soak-fixed and soak, 7 days each;
     - the one-ship test scenarios (breakdown, uneven ship, three cranes, crowded rail, feeder700, crane-only), 16 h each, so no time is wasted after the ship leaves.
   - **Yard and gate scenarios** (default, starved, yard-stint, gate-stint, gate-first), 12 h each, with the bots and fuzz they support.
   - Still about 200 runs, 20 shards, heavy fuzz (×4).
3. **Start sweep #1** in CI on the branch.
4. **While it runs** (reading and writing docs only, no game code):
   - **Invariant audit:** for each rule in `docs/seed-criteria.md`, check that it tests what it says and that no exemption can hide a real bug. Priority: the two R6 exemptions to "blocked 3 h" (a crane stopped for ever must still be caught, by the rail or stall checks). Every rule gets a test that must fail when the rule is broken. Add the missing ones.
   - **Code review of the quay sim**, including the R6 tractor rules: release order, tractor cap, safe spot, release when ready, front release, hand-back. Also rail turn-taking, bay moves, re-splits, breakdowns mid-move, joining cranes.
   - **Yard rules draft** (`docs/plans/YARD_RULES.md`, BACKLOG #43), written the way `RAIL_RULES.md` was:
     - which box a load takes and **when** it is booked (#38);
     - reach stacker order choice and digging out;
     - transfer points;
     - the yard queue;
     - truck jobs.

     Each rule is stated plainly, numbered, and tagged REAL / SIMPLIFIED / INVENTED. Where the code does something odd, the draft describes what the code does, marked as a question for you. **A draft for your review: nothing is built from it, and it is not frozen.**
   - **Architecture review** against the principles in `docs/plans/ARCH_PRINCIPLES.md` (owner, 2026-12-17). Check the first assessment there against the code. For each principle, the report says: where we are, what breaks it (file and line), whether to adopt it, and what adopting it would take (size, files touched, risk to replays). Written to `docs/reports/architecture-review.md`.
   - **Docs tidy:** `progress.md` next steps; superseded `ASSUMPTIONS` and `BACKLOG` entries.
5. **Fix** what the sweep, audit and review find. Each sweep failure becomes a regression seed first, then a fix. Every fix passes `npm run check` and CI's soak.
6. **Sweep #2** on the fixes. Repeat steps 5–6 until a sweep is clean (at most three rounds; anything still open is written up, not forced).
7. **Split `src/sim/sim.ts`** (2,150 lines) into modules: tractor dispatch and release order, crane programs, breakdowns. Code moves only, no behaviour change. Proven by identical replay fingerprints over every scenario, then one more sweep.
   During the split, add the cheap guards from the review that change no behaviour:
   - a test that `src/sim` imports no view, DOM, game or wall-clock code;
   - a file-size **review prompt** in `npm run check`: a warning for files over 500 lines, unless `docs/file-size-reviewed.md` lists the file with a reason and it has not grown 20% since. Never fails the check. Each file it flags tonight gets a line in the report: split, or keep, and why.
8. **Speed check:** frame time at ×300 with three cranes on a phone viewport, before and after.
9. **Merge** to `main` only if every check passes: check, CI soak, last sweep clean, forecast gate, browser smoke. Otherwise the work stays on its branch.

## What you get in the morning
- A short report in `docs/reports/overnight-<date>.md`: sweep results per round, bugs found and fixed (with seeds), audit and review findings, what's left open.
- `docs/plans/YARD_RULES.md` (draft) with its open questions listed at the top.
- `docs/reports/architecture-review.md`: each principle, where we stand, and what adopting it would take.
- The live build ref and a link to main, if merged.

## Not tonight (next, by day, with you)
- **Tractor and quay road rules** (`TRACTOR_RULES.md`): write and freeze, then a pure module and tests per rule. Before step C.
- **Forecast spec** (F-numbered rules, cited in the code, a unit test per rule). Covers BACKLOG #40 and #42.
- Freezing the yard rules after you've reviewed the draft.
- **Adopting the architecture principles** you agree to after reading the review: config tables, typed events, rewind. None of this is built overnight.

## Rules
- Nothing that changes gameplay or the UI. Anything that would is written up for you instead.
- No merge of a failing or half-done step; `main` stays playable.
- New realism questions are logged, not decided.
