# Phase 2 plan: running the ship (quay operations)

> Status: **draft for the owner** (2026-12-15, revised). Nothing here is built in the game.
> The owner liked the mechanic in the quay supervisor demo (`demos/quay/`, branch preview) and asked to build that part of the plan into the game. The demo itself is not merged.
> Replaces the earlier draft (crane driver stint + tractor dispatcher stint, questions Q1–Q6), which tested badly against the pillars. The binned `demos/crane/` was the proof of that.
> Sources: pillars (00) §2, §3, §7, §8; domain (02) §3 roles, §6.2–6.4, §13; build plan (05) Phase 2 and Phase 5; decisions 2026-12-15 (quay demo).

## 0. The idea in one line
You run the ship side of a night shift. Your tools are the crane split (which crane works which bays, in what order), which crane gets fed first, and the calls that come in. The ship has to sail inside its berth window, and the slowest crane decides when it does.

## 1. Flag: this moves a Phase 5 mechanic into Phase 2
`05_BUILD_PLAN` puts the **crane split** under Phase 5 (planning roles), and Phase 2 is "STS driver + tractor dispatcher, tractors by hand". The demo showed that the hand-dispatching seat is chores, while live re-splitting is the fun part. The proposal:
- Phase 2 builds the **live** version: a split made by an NPC planner, which the player adjusts during the shift. This is REAL: the shift / operations controller handles exceptions live (domain §3), and re-splitting after a breakdown or delay is ordinary practice (see the realism flags in §6).
- Phase 5 keeps **planning the split before the ship arrives**, plus load-sequence editing. The player does the same thing, but earlier and with more freedom.
- Hand dispatching of tractors is dropped as a stint. The dispatcher stays automatic (imperfect, configurable), as in the demo. That matches pillars §8 ("not a chore") and §3.6 (automation the player tunes).
- `05_BUILD_PLAN`'s Phase 2 accept checks still hold: misconceptions 2 (cranes can't work any bay, anytime) and 5 (more cranes aren't faster for ever; the long crane sets departure) are what the stint is about. Check 3 is already covered by the yard stint.

## 2. What carries over from the demo (proved fun)
- **Crane lanes**: one lane per crane, with its bays as chips on a time axis, the forecast finish and the berth-window line. Drag a bay to another crane or another place in the line; or tap a bay and use Now / Next / Last. Hatched bands show when a crane can't work, and the bay it's working is pinned under "now".
- **Feed first**: one crane gets a bigger share of the tractors (a rule the dispatcher follows).
- **Calls with cards**: the game pauses for a call. Each card says what the call means and gives the answers, including "leave it". Once every open call has an answer, the game carries on.
  - Calls from the demo: slow yard, late reefer (wait or short-ship), the line's restow request, a crane breakdown with an overtime crane on offer, a crane blocked by its neighbour.
- **Debrief**: grades for schedule, cost (gang hours) and customers; where the time went, per crane, bay and cause; the same night replays from its seed, and there's a best score per night.

## 3. What's new in the game (not in the demo)
- **The real map and traffic.** Tractors drive the real roads, under the cranes and to the real yard. Cranes gantry along the real rail. This is the polish-bar risk (no overlap, no stuck vehicles), so it gets its own step and checks.
- **A real yard behind it.** Slow loads come from what's actually in Block A (buried boxes, a busy reach stacker), not a scripted event. Your yard-stint choices start to matter to the ship.
- **Real ship geometry.** Bays with deck / hatch cover / hold work in the right order (REAL, domain §6.2). The hatch cover is landed on the quay and takes apron space. A restow is real moves.
- **Integrated with the rest.** The terminal bar's Ship tile shows each crane, and the radio panel and map signals work as they do today.

## 4. Build steps (each one playtestable)
**2a. Several cranes in the sim (no new stint yet).**
- `sim.crane` becomes `cranes[]` on one rail. Each crane has a queue of bays, keeps the gap from its neighbours and never passes them (REAL).
- Bays carry the deck / hatch / hold task order. An NPC planner makes the split: an even number of bays per crane, so not even work, imperfect on purpose.
- Tractors are routed to several cranes on the crane lane. This is the riskiest part: it gets geometry checks, a soak and a stuck-vehicle test.
- You can watch a two- or three-crane ship being worked by NPCs. Today's one-crane scenarios keep working.

**2b. Quay operations stint ("Night shift, berth 1").**
- Crane lanes in the role panel, wired through named actions to new sim commands: place a bay, feed first, call a crane, answer a restow, short-ship.
- Calls come through the radio, with cards and pause-on-call.
- About 8 game hours with fast-forward, played in roughly 10–15 minutes at the top speed.

**2c. Debrief, grades and personal bests**, using the existing stint framework. Causal traces work like the yard stint's ("STS2 waited 18 min for tractors at bay 18 ← you moved bay 18 to STS2 at 01:10").

**2d. Later, only if playtests ask for it:**
- unlock more dispatcher settings (gang sizes per crane);
- double cycling;
- the crane driver's view of one bay as a short lesson in the codex rather than a stint.

## 5. §7 checklist
1. **Pillars**:
   - P1: the cranes must not wait.
   - P3: you can see a starving or blocked crane.
   - P6: trade-offs (feed the long crane or the others; restow money or time; wait for the reefer or short-ship it).
   - P8: calm, then disruption.
   - P10: teaches the long crane, rail interference and deck/hold order.
   - P12: sailing on time keeps the service.
2. **Decisions and trade-offs**: the split, queue order, feed first, accepting the restow, the late box, calling STS3 (overtime cost and diluted tractors). The demo bots show more than one decent line through a night.
3. **On the map**: the lanes are a timeline control, not a form. Bays on the ship strip and on the map are tappable and highlight their crane. Calls are pinned to their bay.
4. **Soft information**:
   - The yard's and the engineer's estimates are guesses: the cards show the guess, never the truth.
   - "Fenmoor usually run late."
   - A slow crane driver is mentioned on the radio, not shown as a number.
   - Conflicting goals: schedule against cost against customers.
5. **Seeing it go wrong**: the lane forecasts against the window line, the crane status words, hatched unavailable time, and the header's ship forecast.
6. **Tracing it back**: the debrief lists where the time went by crane, bay and cause, with the decision behind it.
7. **Automation**: the dispatcher follows a stated rule (an even share, with feed first), is imperfect in a learnable way (far bays starve), and you can override it.
8. **Decision density**: roughly 6–12 real decisions a night plus continuous re-planning; quiet stretches fast-forward. Calls arrive between about 22:20 and 00:10, then the long crane plays out.
9. **Calm to pressure**: a quiet start, then the calls stack up (the demo's two-hour arc).
10. **Realism**: see §6.
11. **Polish**: the multi-crane traffic in 2a is the gate; no stint is built on it until it runs clean.

## 6. Realism flags (to source or tag before building)
- **Who re-splits live:** in the demo the player is called "quay supervisor". The actual title varies by terminal (vessel supervisor, ship foreman, operations controller); **unverified**. The mechanic of adjusting the crane split during operations to recover the schedule is REAL in principle (domain §6.4, ref 15). How freely a real supervisor can re-split without the vessel planner is **unverified**: tag SIMPLIFIED.
- **Gap between working cranes:** one bay, **unverified** (already flagged).
- **Tractors per crane** (4–6 is commonly quoted): **unverified**.
- **Number of cranes on a 10-bay feeder:** 2, plus a third on call; **unverified**.
- **Gang hours as the cost measure:** SIMPLIFIED.
- **All timings:** INVENTED, logged in `ASSUMPTIONS.md`.

## 7. Owner decisions
- **Q1** Ship size: **answered** (owner: "not sure we need to be rigid, different ships can vary"). The sim takes any number of bays and cranes per ship call; scenarios pick them. The first scenario keeps the demo's 10 bays, two cranes and STS3 on call. The map still needs a longer berth for it (today's feeder: 7 bays, 132 m; this ship about 170 m).
- **Q2** Lanes in the role panel, map beside them; on a phone lanes, map, cards: **yes** (owner).
- **Q3** Build order: **reworded** (owner: "if NPCs run the cranes what does the player do?"). "NPC cranes" only meant that the cranes drive themselves, as in the demo: the player is the quay supervisor, who splits and orders the bays, sizes the tractor gangs and answers the calls. Step 2a was a watch-only checkpoint (several cranes and their traffic on the real map, before any controls). Proposal now: fold 2a into 2b, so the first build you play already has the lanes and the calls. Waiting for the owner.
- **Q4** Old stints (crane driver, tractor dispatcher): **kept for now** (owner: "don't drop them yet"). Two demos explore them, each with the questions it should answer (on its brief and debrief):
  - `demos/bay/` **crane seat**: STS1's cab on bay 10. The crane drives itself; the seat's calls are the restow route, the hatch cover, the late box and dual cycling, against the supervisor's target time. Answers: is it a stint, the opening of the quay stint, or a codex lesson? Which calls are real choices? Should they reach the supervisor as cards?
  - `demos/quay/` **tractor gangs**: a Computer / Gangs switch. Gangs: each crane has a fixed gang sized with − and +, which only serves its own crane. Answers: is sizing gangs a choice or a chore? Is it the supervisor's control or a dispatcher stint? Gangs first and pooling earned later, or the reverse? Is hand dispatch missed?
