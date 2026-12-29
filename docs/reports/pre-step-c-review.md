# Pre-step C review (2026-12-20)

Main at `7e2bf0e`. Checked against `docs/plans/done/STEP_C_PLAN.md` (written 2026-12-16), the four frozen rule sets (rail, tractor, yard, forecast), the code, `ASSUMPTIONS.md`, `BACKLOG.md` and `docs/progress.md`. Ranked by risk to step C. **You pick what to fix.**

## Summary
- **The base is in good shape.** On main:
  - `npm run check` 267 tests;
  - quick soak 23/23;
  - forecast gate passes on both seed sets (median 6.6 / 5.7 min, 93% / 95% within 15);
  - CI green;
  - the four rule sets agree with each other and with the code.
  - Deep sweep (200 runs × 7 days on main): queued on CI, result to follow.
- **The risk is in the step C plan, not the code.** It was written before this week's work. Two of its cards and its preview idea lean on things that don't exist or can't be honest yet (H1, H2).
- **A few texts are stale**, one of them on screen (M1).

## High: decide before building step C
**H1. "Feed first" can't be previewed honestly.**
- The plan's cards show each answer's effect ("ship ~03:40 → ~03:55"). The "best preview" bot relies on that too.
- The forecast doesn't model the tractor favour (FC3). Modelling it was tried on 2026-12-19 and made the forecast worse (FORECAST_SPEC Q1).
- So "feed STS2 first" would preview as "no change", which is misleading.
- Options:
  - **(a)** Model the favour in the forecast. This is a forecast spec change and needs a gate run; it failed once.
  - **(b)** Offer feed first with no number: "effect not forecast", stated on the card.
  - **(c)** Preview by running a copy of the sim ahead. The sim is fast (an hour ahead in about 0.3 s), but the copy would know things the planner can't (FC1: true repair time, random numbers) unless those are hidden from it. That is real work.
- **Recommend (b) for step C**, with (a) or (c) on the backlog.

**H2. Three of the seven cards need sim features that aren't built.**
- **Restow request (card 4):** no restows in the sim at all.
- **Late box (card 3):** today exports arrive all through the ship, so "no box in the yard" is routine (the new "box?" mark), not an event. With an export cut-off (BACKLOG #60) it becomes a rare, real exception, which is what the card needs.
- **Breakdown (card 1):** only scheduled breakdowns exist. That is fine for a scenario, but the forecast's "surprise" check (FC12) has nothing random to test.
- **Recommend:**
  - build #60 (cut-off) as part of C4, with the late box as an explicit scenario event;
  - make restow a small C2 piece, or drop it from the first step C build;
  - keep breakdowns scheduled.
- The plan's size (3–4 sessions) looks low with these: about 5.

**H3. The step C plan contradicts itself, and parts are already built.**
- **"Feed first" already exists as the pooled favour.** TR3 gives the favoured crane weight 1.6, with a soft cap at its need + 1 and a hard cap at need + 2. It is frozen and tested, but only in the dev menu. The plan's C1 describes a new "priority, capped at need" rule from the demo.
  - **Recommend:** C1 just gives the player TR3's favour, with no new rule.
- **Fixed tractors:**
  - The plan's C1 says feed first is not offered in fixed mode. Your answer in its §8.3 says fixed mode offers moving a tractor between cranes (− / +).
  - Per-crane numbers already exist in the sim (`TRACTOR_MODE sizes`), dev menu only.
  - **Recommend:** follow §8.3. BACKLOG #54 (fixed tractors shared by need) then belongs in step C.
- **Stale line in the plan:** §6.7 still says the supervisor is "blind to rail waits (#35)". #35 is done.

## Medium: fix soon, small
**M1. The yard's "Why this box?" text is wrong since "get a box".**
- It says the box was booked "when the tractor was sent" (fewest on top, nearest TP, least busy machine).
- Now box and TP are chosen when the tractor reaches the yard. The score is boxes on top × 100 + the reach stacker's carry + 30 per vehicle waiting at that zone (YARD_RULES P3).
- This teaches the player the wrong rule. `src/view/consoles.ts:556`.

**M2. `docs/progress.md` is out of date.**
- It still says "Phase 1 built, ready for playtest. Next: … Phase 2 plan".
- Its next-steps list is from before step A.
- **Recommend:** rewrite both to: step B done, rules frozen, step C next.

**M3. Stale assumptions and backlog items.**
- **A-012** "All boxes 40 ft": 20 ft boxes and 20 ft bays exist since step A.
- **A-014** "Phase 0 automatic dispatch": superseded by TRACTOR_RULES and YARD_RULES. Point to them.
- **A-010** "One crane lane": still true. Fine.
- **BACKLOG #25** (any box of the class): done by "get a box". Close it.
- **BACKLOG #38** ("Why this box?" as one rule): its text describes the old timing. Rewrite it with M1.

**M4. The step B playtest list (`docs/playtest/STEP_B.md`, 2026-12-16) misses this week's changes:**
- loads getting their box at the yard;
- the "box?" / "+" marks;
- timers only past a normal hand-over;
- the new Vessel box;
- the shift line.
- **Recommend:** add a short "new since 16 Dec" section (below), then you play it before step C.

**M5. Two view files are due a split.**
- `main.ts` (877 lines) and `consoles.ts` (674) were already marked "split with step C's UI work" (`docs/file-size-reviewed.md`).
- **Recommend:** split them as the first part of C3, not mid-way through it.

## Low
- **L1. Three always-on switches.** `FEED_LIMIT`, `CONVOY` and `FAIR_FIXED` are always true, leaving 11 dead "off" branches. Remove them; the code is simpler and nothing changes in play.
- **L2. Unused exports:** a handful (`Peak`, `MOVE_CATS`, `FIXTURES`, …). Tidy with L1.
- **L3. Speed is fine.**
  - Three cranes run at about 11,600× real time (×300 in the game uses about 3% of a second per second).
  - One-crane ships now re-forecast (R1): about 0.25 s per 8 h of game time, harmless.
- **L4. The live site publishes after the quick checks on main, without waiting for main's soak.** It's safe because the branch soak gates main; your call whether to make it wait.

## Backlog sort
| When | Items |
|---|---|
| **Before C** (small) | M1–M3 text fixes; L1–L2 cleanup; playtest (M4) |
| **During C** | #30 gang shift call (simple version, planned); #39 who gets the rail first (supervisor setting); #41 long breakdown re-split; #44 crane with no tractors (card 7); #54 fixed tractors by need (if fixed − / + is offered); #60 export cut-off (makes the late box card real); maybe #48 (loaded tractor back to the yard, as an answer on a long repair) |
| **After C** | #28 drag a started bay; #29 plan a joining crane's bays; #42 forecast per yard block (step D, several blocks); #47 dual cycling (needs mixed ship plans); #59 imports by onward journey; #2, #7 |
| **Close** | #25 (done by "get a box") |

## Playtest: new since 16 Dec (add to `STEP_B.md`)
- [ ] **Three-crane feeder, ×30:** watch for "box?" on a lane and "~hh:mm+" on a finish or the last box. Hover them: is the reason clear?
- [ ] **Vessel box:** each crane's line beside the forecast ("▶ bay 07"), and the bar no longer jumps in height.
- [ ] **Yard (Watch view, RS tabs):** load tractors arrive with no box and get one at the TP. Does the yard read right?
- [ ] **Timers over tractors and trucks at TPs:** only on waits longer than normal. Too few now, or about right?
- [ ] **Shift line:** "shift 04:00: STS1 runs over · +1 gang". Does it match the lanes?

## Owner's answers (2026-12-20)
1. **Feed first preview:** no number; the card says "effect not forecast" (H1 (b)).
2. **Feed first rule:** the existing TR3 favour, exposed to the player. No new rule.
3. **Fixed tractors:** − / + per crane in step C, with #54.
4. **Export cut-off (#60):** before step C, as its own merge.
5. **Restow card:** left out of the first step C build (backlog).
6. **Breakdowns:** add seeded random ones in step C (extend the FC12 surprise check).
7. **Small fixes (M1–M3, L1–L2):** now, one merge.
8. **Playtest:** checklist added to `STEP_B.md`; step C work doesn't wait for it.
9. **File split:** `main.ts` and `consoles.ts` split first, at the start of C3.
10. **Into step C:** #41 (long-breakdown re-split), #44 (crane with no tractors card), with #30 and #54. #39 and #48 stay after C.
11. **#25:** closed.
12. **Live site:** publishes as now (doesn't wait for main's soak).

## Questions (asked)
1. **H1:** feed first with no previewed number in step C (b)? Or model the favour first (a)?
2. **H2:** build the export cut-off (#60) with step C so the late box is a real event? Restow: a small C2 piece, or leave it out of the first build?
3. **H3:** feed first = the existing favour (no new rule), and fixed mode gets − / + per crane (with #54)?
4. Fix M1–M3 and L1–L2 now (one small merge)?
