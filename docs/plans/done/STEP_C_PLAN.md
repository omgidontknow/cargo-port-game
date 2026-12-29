# Step C plan: the quay supervisor stint ("Night shift, berth 1")

> Archived 2026-12-29: built. Kept for history; the status line below is as it was when last edited.

> Status: **building** (C1 built 2026-12-20: feed first, call / release a crane, gang shifts, fixed − / + and #54; see §11); **answered** (2026-12-16); **revised after the pre-step C review (2026-12-20, §10 overrides earlier sections where they differ)**. Nothing here is built yet.
> Context: `DEMOS_INTO_GAME.md` §5.2 (steps A–F), `PHASE2_PLAN.md` §2–§6, `docs/plans/done/STEP_B_PLAN.md` (built: split engine, berth supervisor, honest forecast, lanes, drag a bay anywhere, Watch view).
> Sources: pillars (00) §2, §3.6, §7, §8; domain (02) §3 (the operations controller handles exceptions live), §6.2–6.4, §13 (misconceptions 2 and 5); the quay demo (`demos/quay/`: calls, cards, previews, debrief); BACKLOG #28–#31, #35, #36.

## 0. The goal in one line
You run the ship side of a night shift: the cranes drive themselves, you shape the split, decide who gets fed first and answer the calls, and the debrief shows which of your choices made the ship sail late.

## 1. What you'll be able to playtest
- **A new stint, "Night shift, berth 1"** (about 8 game hours, ~10–15 min at top speed). A brief, the ship, two cranes plus STS3 on call, a "last box by" deadline from the berth window.
- **Your controls**, all through named actions and logged sim commands:
  - the lanes you already have (drag any bay anywhere, tap-then-tap on a phone, Hand back);
  - **feed first**: one crane gets a bigger share of the pooled tractors ("priority, capped at need", from the demo);
  - **call STS3** (gang hours cost) and **release a crane** early.
- **Calls with cards.** The game pauses on a call; the card says what it means in plain words and lists the answers, each with a **previewed** effect on the lanes ("ship ~03:40 → ~03:55"), including "leave it". The game carries on once every open call is answered. First set (from the demo, rebuilt on the real sim):
  1. **Crane breakdown**: engineer's guess (a guess, never the truth). Answers: let the supervisor re-split / keep your split / call STS3 on overtime.
  2. **Slow yard**: a buried load or a busy reach stacker (from the real yard, not scripted). Answers: move the bay later in the crane's order / feed that crane first / leave it.
  3. **Late box**: an export box for the next bay is still on its way to the terminal (any regular box; owner 2026-12-17: no reefer card until reefers are supported, BACKLOG #11). Answers: wait (hold the bay open) / short-ship it (customer cost).
  4. **Restow request** from the line: real moves, paid. Answers: accept (money, time) / refuse (customer cost).
  5. **Crane held by its neighbour**: raised when a rail wait passes a threshold ("STS2 waiting for STS3 at bay 14, ~20 min"). Answers: reorder / move the bay / leave it.
  6. **Gang runs past shift change** (BACKLOG #30): order a gang / overtime / move bays.
  7. **Crane with no tractors** (owner 2026-12-18, from overnight seed 1003; BACKLOG #44): raised when a crane has work but every tractor is queued for cranes that are stopped (broken down, held or waiting on the rail), e.g. "STS3 has bay 06 but all 12 tractors are queued at STS1 and STS2 (STS2 broken down, ~25 min)". Answers: move the bay back to a crane that can work it / feed STS3 first (the next tractors freed go to it) / leave it (wait for the repair). Raised only when the shortage lasts beyond the long-wait trigger (TR11/TR13), so short stops don't nag. "Swap loads" dropped (owner, 2026-12-18).
- **Debrief** in the stint framework: grades for **schedule** (last box vs deadline), **cost** (gang hours, overtime, restows) and **customers** (short-shipped boxes, refused restows); **where the time went**, per crane, bay and cause, each traced back to a decision ("STS2 waited 18 min at bay 18 ← you moved bay 18 to STS2 at 01:10"); replay the same night from its seed; a best score per night.

## 2. Build pieces (in order, each checked before the next)
### C1. Feed first and crane calls (sim)
- `FEED_FIRST {crane | -1}`: the pooled dispatcher gives that crane priority, capped at its need (demo rule). Fixed-tractor mode: not offered (each crane has its own).
- `CALL_CRANE` / `RELEASE_CRANE` become player commands (they are dev-only today), with gang-hour costs.
- Tests: priority never starves the others past a stated cap; determinism; soak in both dispatch modes.

### C2. The call engine (sim)
- `src/sim/quay/calls.ts`: a call is raised by a sim condition (breakdown, yard wait over N min on one bay, rail wait over N min, a late box's ETA past its bay's planned time, scenario restow event, forecast crossing the gang's shift end). Each has id, bay, crane, options, and a default ("leave it").
- Answers are sim commands (`ANSWER_CALL {id, option}`), logged and replayable.
- **Previews** use the existing forecast (`cranePlans` with a what-if): each option shows the ship finish and the cost change. The harness checks previews stay within the honesty band.

### C3. Cards and pause-on-call (view)
- Cards in the role panel (map beside, as Q2 agreed), pinned to their bay on the map and on the lanes. On a phone: lanes, map, cards stacked.
- Pause-on-call is a setting (default on in the stint, off in sandbox). All card text selectable.
- Radio carries the call and the answer ("STS2 down, engineer says ~30 min").

### C4. The stint and its scenario
- `Night shift, berth 1`: 10-bay uneven ship, STS1–STS2 working, STS3 on call from 23:00, deadline from the berth window, calls spread 22:20–00:10 (demo arc), then the long crane plays out with fast-forward.
- Brief and guided hints on first play (like the yard's first shift).

### C5. Debrief, grades, causal traces
- Every decision (move, feed first, call, answer) is logged with the forecast before and after; the debrief attributes waits (yard, tractor, rail, breakdown) per crane and bay, then links each to the latest decision that changed it.
- Grades and personal bests in `stint.ts`, as the yard stint does.
- **Built 2026-12-22:**
  - **Where the time went:** the sim logs each crane wait by bay and cause (`Sim.waitSegs`). The debrief shows the six biggest, each tied to the decision before it: first a call about that kind of trouble, then one about that bay, then one about that crane.
  - **What if you hadn't?:** a button per decision replays the night from its seed without it (your split: with the supervisor's even split), to the end of the shift (`src/game/whatif.ts`). Later call answers are matched by the call's key and wait up to 30 game min for it to come up.
  - Not built: "the forecast before and after" each decision (the calls list already shows what the forecast said).

### C6. Checks and tuning
- See §4.
- **Built 2026-12-23:** quay bots (fuzz, best preview, leave it) in the CI soak over every quay scenario, pooled and fixed (`tests/quayfuzz.soak.test.ts`, `tests/quaygate.soak.test.ts`); the §4 call invariants; the best-vs-leave and preview-honesty gates. Found and fixed: a held crane deadlocking the rail, the gang-shift call's "give a bay" answer, two checker gaps (`docs/decisions.md`, 2026-12-23). Calls a night measured (2–4 in Act I · 4, 3–7 in Act I · 5); tuning towards 6–12 decisions waits for the owner.

## 3. What does NOT change in step C
- One berth (step D adds the second), no tide, no crossing cranes between ships (step E).
- Gate and yard stints unchanged; the Watch view stays read-only.
- Drag a started bay (#28) and planning a joining crane's bays (#29) stay on the backlog unless playtests ask.

## 4. Checks (the gate before step D)
- `npm run check`; soak over every quay scenario and the new stint, pooled and fixed, with a **bot player** that answers calls at random (fuzz) and one that answers "best preview" (sanity: the best-preview bot should beat "leave it" on most seeds).
- Invariants as today (rail, traffic, stuck vehicles) plus: every call is answerable, every answer is applied, no call stays open past its bay's end.
- Preview honesty: the previewed finish vs the actual one within the step B band at 1 h out.
- Browser smoke on desktop and phone, with a call open, with screenshots.

## 5. Risks
| Risk | Handling |
|---|---|
| Calls feel scripted | Raised by real conditions (yard, rail, breakdowns), not timers; the scenario only sets the late box and the restow. |
| Previews lie (noisy real yard) | Ranges ("03:40–03:55") when the band can't be met; told to you before choosing. |
| Too many calls / dead time | Thresholds tuned to the 6–12 decisions a night target; fast-forward between. |
| Phone space with cards | The demo's phone layout first; phone smoke with a card open. |
| Rail turn-taking with three cranes (just fixed) | The soak's fuzz already moves bays anywhere; the bots add more. |

## 6. §7 checklist
1. **Pillars**: P1 the cranes must not wait; P3 see it go wrong (lanes, rail waits, slack); P6 trade-offs (feed the long crane or the others; restow money or time; wait for the late box or short-ship); P8 calm then disruption; P10 teaches the long crane, rail interference, deck/hold order; P12 sailing on time keeps the service.
2. **Decisions and trade-offs**: every card has at least two decent answers, each with a cost (time, money, customer). Overriding the supervisor means it stops reacting for you.
3. **On the map**: lanes are a timeline control; cards pin to their bay and crane on the map.
4. **Soft information**: engineer's and yard's guesses; previews are estimates; the line's restow price vs the time it costs.
5. **Seeing it go wrong**: lane forecasts against the deadline line, rail-wait bands, the Ship tile's slack colour.
6. **Tracing it back**: causal traces in the debrief (C5).
7. **Automation**: the supervisor and dispatcher are rule-based, overridable (your split, feed first) and imperfect (blind to the yard and to the true repair time; trusts the engineer).
8. **Decision density**: 6–12 weighty calls a night plus continuous re-planning; quiet stretches fast-forward.
9. **Calm to pressure**: two cranes and slack; STS3 call; breakdown and slow yard stack up; the long crane decides.
10. **Realism**: §7.
11. **Polish**: §4 is the gate.

## 7. Realism flags
| Item | Tag |
|---|---|
| Re-splitting and reprioritising live | REAL (domain §3, operations controller); how freely without the vessel planner: SIMPLIFIED |
| Feed first (priority capped at need) | SIMPLIFIED |
| Short-shipping a late box, line restow requests | REAL concepts; costs INVENTED |
| Gang hours as the cost measure, overtime rates | SIMPLIFIED / INVENTED |
| Pause-on-call | INVENTED (game convenience) |
| Call thresholds and all timings | INVENTED, logged in `ASSUMPTIONS.md` |
| Role title "quay supervisor" | unverified (varies by terminal) |

## 8. Your answers (2026-12-16)
1. **Pause on call**: weighty calls only (breakdown, late box, restow), "or maybe only just slow down to 1x". Proposal: weighty calls pause; the others drop the speed to ×1 and wait on the card. A setting lets you pick pause / slow / neither per kind.
2. **Gang shift call (#30)**: a simple version in C (owner agreed): one call ("STS2 runs ~25 min past 23:00") with order a gang / overtime / move bays, each previewed, and a cost line in the debrief. Shift times and costs INVENTED until sourced. Pooled gangs wait for step E (#31).
3. **Tractors**: both pooled and fixed. Pooled offers *feed first*; fixed offers moving a tractor from one crane's gang to another (the demo's − / +).
4. **"Best preview" bot in the soak**: yes (owner agreed). It checks the previews don't mislead and that answering calls beats "leave it" on most seeds.

## 9. Rough size
About 3–4 sessions: C1–C2 sim (1–1.5), C3 cards and phone (1), C4–C5 stint and debrief (1), tuning (0.5).

## 10. Revisions after the pre-step C review (2026-12-20, owner)
Source: `docs/reports/pre-step-c-review.md`.
- **Feed first = the existing pooled favour** (TRACTOR_RULES TR3 (b): weight 1.6, soft cap need + 1, hard cap need + 2), exposed as a player control. No new "priority, capped at need" rule. Its card answer shows **no previewed number** ("effect not forecast"): the forecast doesn't model the favour (FORECAST_SPEC FC3, Q1). The best-preview bot skips answers with no preview.
- **Fixed tractors:** offered, with − / + per crane (the sim's `TRACTOR_MODE sizes`), and BACKLOG #54 (a finished crane's tractors shared by need). Replaces C1's "fixed: not offered".
- **Cards in the first build:** breakdown, slow yard, late box, crane held by its neighbour, gang past shift change (#30, simple), crane with no tractors (#44). **Restow left out** (backlog).
- **Late box**: every export is already in the yard before work starts (#60 re-measured 2026-12-20; no cut-off needed), so a missing box never happens by itself. The card is a scripted event: one export box held back (e.g. still at the gate) for a set time.
- **Breakdowns:** seeded random ones added (the scenario can still place them); the forecast's surprise rule FC12 gets its own check, as FC12 already plans.
- **Also in step C:** #41 (on a long breakdown the supervisor re-splits the broken crane's bays). #39 and #48 stay after C.
- **C3 starts by splitting** `src/view/main.ts` and `src/view/consoles.ts` (`docs/file-size-reviewed.md`).
- **Rough size:** about 5 sessions (was 3–4).
- **Where it sits (owner, 2026-12-21):** the night shift is the next numbered Act level in the menu (e.g. "Act I · 4 Quay supervisor: night shift, berth 1"; whether it is Act I or the first level of Act II is decided at C4). No separate "acting up" label. Until then, the quay controls are played in the **Sandbox** scenarios (`sb-three`, `sb-breakdown`, `sb-uneven`); the "Test:" scenarios are read-only.


## 11. Build log
- **C1 (2026-12-20).** Player commands `FEED_FIRST {crane}` (pooled only; -1 = the long crane), `CALL_CRANE {crane}` (a parked or joining crane joins now), `RELEASE_CRANE {crane}` (only with no bays left; it parks, its gang stands down). Gang cost: a crane on the ship at any time in a shift costs a gang for that shift (`kpi.gangShifts`, per crane `stats.shifts`), plus gang hours and idle gang hours as measures. Fixed tractors: − / + per crane (sets the numbers, TR3 fixed (a)); TR3 fixed (b3), #54. Lanes: Feed first / Fed first, − n +, Call STS3 (also on a parked crane's one-line lane), Release with "gang idle N min", and a "tractors pooled / fixed" switch. Tests: `tests/step-c1.test.ts`. Realism: A-045.
- **C2a (2026-12-21).** The supervisor's calls (cards), in `src/sim/quay/cards.ts`. Off unless `scenario.cards` (or dev `DEV_CARDS`), so nothing changes in play until C3's card UI. Three cards: **breakdown** (weighty; the supervisor's 'down' re-split waits for your answer: re-split (default), keep the split (it becomes yours), call the parked crane), **crane held by its neighbour** (a forecast rail wait ≥15 min starting within 45 min: give the bay to the crane in the way, work it last, or leave it (default)), **gangs past a shift change** (90 min ahead, cranes forecast ≥10 min past it, one card per shift change: order gangs (default), overtime up to 2 h, or give the first crane's last bay to a neighbour). Each option carries its preview: the ship's last box from the forecast, worked out when the card is raised. Unanswered: the default at expiry (breakdown 10 min, rail by the wait's start, gangs at the change); a card that no longer applies lapses. Answer: `ANSWER_CARD {id, option}`. Found: the supervisor never re-splits on a breakdown in the test scenarios (the re-split is never worth 5 min): BACKLOG #41, due in C2b, so the breakdown card's re-split and keep previews are usually the same time today. Tests: `tests/step-c2.test.ts` (must-fail checks confirmed for the hold, give and overtime). Realism: A-046.
- **C2b (2026-12-21).** #41: the split engine keeps an answer when the middle crane is down (bays reachable only after the repair stay with their crane); a re-split now happens where it helps, but rarely (the broken crane blocks its own stretch of rail; the others are as loaded). Cards: **slow yard** (forecast yard feed ≥10 min for a bay within 45 min: work it last / feed first, no preview / leave it), **crane with no tractors** (#44: every tractor queued for stopped cranes for 5 min: give its next bay to a working neighbour / feed first / leave it), **late box** (scenario `lateBox {after, minutes}`: the last load of the long crane's next untouched bay is held, no tractor till it is in; weighty; wait (default) / short-ship (`kpi.shortShipped`) / work the bay last; the forecast knows the hold). Previews are now shown against the lanes' forecast (the stored one, with the expected re-split). Random breakdowns: scenario `randomBreaks {perHour, min, max}`, own seeded stream. FC12: the ± widens under repair (`spreadNow`), and the gate checks the ± shown. Tests: `tests/step-c2.test.ts` (15).
- **C3 (2026-12-21).** Split first: `consoles.ts` into `fmt.ts`, `gate.ts`, `yard.ts`; `main.ts` 912 → 763 lines (`panels.ts`, `dom.ts`, `devmenu.ts`, `sheets.ts`). Then the cards: a **Calls** section at the top of the quay panel (`src/view/calls.ts`), one card per open call: kind, title, time, a pin to its bay (map and lanes), each answer as a button with its detail, the ship's last box and its difference from the default, the cost; "No answer in N min: …" underneath; the last two answered calls listed ("your call" / "no answer: default"). A **☎ N calls waiting** pill on the map scrolls to them. **Pause-on-call** is one player setting (`On a call: …` button, saved): pause on big calls (breakdown, late box) and ×1 on the rest (default), ×1 on all, or keep going. The radio says the call and the answer. All three sandboxes have calls on; Acts and test runs don't yet (the night-shift Act is C4). Phone: options one per line, 44 px buttons. **Differs from §C3**: the plan had pause-on-call off in sandbox; it is on there by default, because at ×300 the calls expire to their default before you see them (decisions.md). Tests: `tests/step-c3.test.ts` (5).
- **Calls' trade-off (2026-12-21, after C3).** A measure showed no answer ever beat the default on the finish. Labour is now counted in gang-hours (`src/sim/quay/labour.ts`: whole shifts booked, overtime × rate), and each answer shows its gang-hours against the default, with the worst case in the ±. C5's grades should add labour as its own dimension. Tests: `tests/step-c3.test.ts` (9; the preview is within one gang-shift of what gets paid).
- **C4 (2026-12-22).** Act I · 4 "Quay controller: night shift" (`quay-night`):
  - quay stint (`role: 'quay'`, `endsWithShip`, `labourBudget`); the stint ends with the last box;
  - brief; HUD with the berth window; the lanes and calls are the console;
  - debrief with four grades (time, labour, service, calls) and every call listed, with its forecast and ± at the time.

  Tuned with bot players (A-049). Not done yet: guided hints on first play; C5's full causal trace. Tests: `tests/step-c4.test.ts` (4).
