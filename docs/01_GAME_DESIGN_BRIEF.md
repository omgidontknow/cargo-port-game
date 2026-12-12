# 01 — Game Design Brief

Working title: **Stack Overflow** (rename freely). Home terminal: **Coldharbour Container Terminal** (a fictional, mid-sized European terminal; fictional names everywhere — no real companies).

## 1. One-line pitch
*Air-traffic-control intensity meets Airport CEO growth, set in the hidden world of a container terminal — where you learn the real jobs, the real jargon and the real systems by doing them, then earn the right to automate them.*

## 2. Pillars
1. **Real systems, honestly simplified.** If a real terminal wouldn't do it, we don't — or we flag it.
2. **Feel the problem before you get the tool.** Manual first; automation is a reward that solves a pain you've lived through.
3. **Live operations are the heart.** The best moments are ATC-like: many moving parts, you're the one making calls, and the consequences arrive minutes later.
4. **Two ways of seeing.** The *world view* (cranes, ships, stacks, trucks) and the *control view* (TOS screens: berth Gantt, bay plans, yard maps, work queues, KPIs) — same state, toggle or split screen.
5. **Growth you can see.** From a few stacks and a reach stacker to a multi-berth terminal, then a new terminal on reclaimed land.

## 3. Player journey (hybrid: career prologue → run → own & build)

### Act I — "Shift Work" (prologue, ~1–2 hours total)
Short, hands-on stints in real jobs at small Coldharbour. Each teaches one subsystem, using the same simulation as the rest of the game — just with the player in a single seat.

| Stint | Player does | Learns |
|---|---|---|
| Gate clerk | Process trucks: check container number (check digit!), seal, booking; raise trouble tickets. | Bookings, releases, holds, OCR, truck turn time. |
| Yard (RTG/reach stacker) operator | Serve trucks and tractors from a block; choose where to land boxes. | Bays/rows/tiers, rehandles, why stacking order matters. |
| STS crane driver (short) | Work a bay: deck discharge → hatch cover → hold → load. | Ship geometry, hatch covers, POD, why the crane is king. |
| Tractor dispatcher | Assign tractors to cranes and yard blocks. | Crane starvation, pooling vs dedicated gangs. |

Rule: these are **not** dexterity games. Controls are point-and-select decisions ("pick up 3-04-2, set down 3-05-1"), with animation showing the result. The focus is systems and flows.

### Bridging the career and the full terminal (one game, widening seat)
The career and the "run the whole terminal" game must not feel like two genres. Rules:
- **One terminal, one simulation, one map, always.** A stint is a *seat* inside the live Coldharbour sim, not a separate minigame. Everything else keeps running around you (NPCs doing the other jobs), visible in the background.
- **The seat widens, it never swaps.** Each promotion adds scope on top of the last: crane driver → crane driver who also calls tractors → controller of one ship → controller of the shift. The previous seat's controls stay (handled by an NPC) and you can drop back into any seat at any time ("cover a shortage" events do this on purpose).
- **Same UI vocabulary.** The job strip you *received* as a crane driver is the strip you *dispatch* as controller. Every role screen is a subset of the full TOS.
- **Pace changes gradually.** Doing → directing is the risky moment. Use an "acting up" stint between Acts I and II: you run one ship call with two cranes while the real controller handles the gate.
- **The career story is the progression system, not a separate mode.** Promotions = unlocks; spending remit grows with role.
- **Skippable.** Experienced players can start straight in Act II; Act I seats remain available from the menu.

### Act II — "Control Room" (core game starts)
Promoted to **shift controller** of the whole (still small) terminal. Real-time operations with pause and speed control. You dispatch, prioritise, firefight. Planning is mostly handed to you by NPC planners whose plans are sometimes bad — you feel the consequences.

### Act III — "Planner & Manager"
Unlock the planning roles one at a time (berth → yard → vessel planning), plus **building**: add yard blocks, reefer plugs, gate lanes, a second berth, new cranes (with delivery lead times). Automation modules unlock as pains appear.

### Act IV — "Terminal Director" (business & beyond)
Negotiate services with shipping lines (berth windows, productivity guarantees, prices), manage labour agreements and capex, and finally **develop a greenfield terminal** on empty reclaimed land — the "build from nothing" sandbox, with everything you've learned.

### Sandbox / scenarios
After Act II, free-play sandbox and stand-alone scenarios (e.g. "Peak season bunching", "Wind week", "Customs crackdown", "Automation go-live goes wrong").

## 4. Play priorities (where design effort goes)
1. **Live dispatching** — the moment-to-moment loop.
2. **Planning puzzles** — berth plan, yard plan, crane split, load sequence, housekeeping.
3. **Building & layout** — blocks, lanes, berths, gates, equipment purchase.
4. **Business & contracts** — customers, pricing, reputation, investment.

## 5. Core loops

**Minute-to-minute (live ops):** watch the work queues → spot the bottleneck (crane waiting for tractor, truck queue growing, reefer alarm) → reassign / reprioritise / authorise exception → see KPIs move.

**Hour-to-day (planning):** next ship's EDI arrives → set berth & cranes → yard pre-positioning (housekeeping) → order labour gangs for shifts → run the call live → debrief.

**Week-to-month (management):** weekly service schedule → KPI trends vs contract promises → invest (equipment, land, automation) → win/lose services → grow.

## 6. Time model
- Simulation time with **pause** and speeds (e.g. ×1, ×5, ×30, ×300). At ×1 one game second = one real second for tense live moments; compress quiet periods.
- **Auto-slow** (optional): the game drops to a slower speed when a significant exception arrives — like a sim pausing on conflict alerts.
- Planning screens can be used while paused.

## 7. Automation as progression
Each subsystem has a ladder from manual to automated (see `03_SYSTEMS_SPEC.md` §6). Example — horizontal transport: *you assign each tractor* → *dedicated tractor gangs per crane* → *pooling optimiser* → *AGVs*. Automation always:
- costs money and/or reputation to unlock;
- has parameters the player tunes (rules, priorities, weights);
- is imperfect and can be overridden;
- frees attention for the next layer up.

## 8. Teaching layer
- Real terms appear where a real operator sees them. Hover/tap any term → short definition; "More" → codex entry with a real-world note.
- **Codex** fills in as terms are encountered. Each entry: plain-English definition, why it matters, how the game models it, realism tag (REAL / SIMPLIFIED / INVENTED).
- **Shift debrief**: after each shift/ship, real KPI names, your numbers, what drove them ("The long crane had 40% more work than the others"), and a typical real-world range for comparison.
- **"Ask the old hand"**: an NPC mentor for optional hints, written in the voice of an experienced controller.

## 9. Failure, pressure and stakes
- Missed berth windows, late departures, roll-overs, truck turn time fines, reefer claims → money and reputation loss.
- Reputation gates contracts; money gates investment. Bankruptcy/firing is possible but rare; prefer recoverable spirals (congestion that you must dig out of).
- Difficulty dials: arrival variability, breakdown rate, customs strictness, labour availability.

## 10. Visual & UI direction
- **Desktop-first** (1920×1080 target), mouse + keyboard shortcuts, and the full game. **Phone**: hands-on rungs fully supported; management layers get a check-in mode; every screen must load and be usable on a phone. See `docs/platforms.md`.
- World view: clean, readable **illustrated top-down/isometric** style; colour-coded containers by status (import/export/empty/reefer/DG) togglable to a "data colouring" mode (by POD, weight class, line, dwell).
- Control view: TOS-like panels — berth Gantt, bay plan grid, yard block cross-sections, work queues as **"job strips"** (ATC flight-strip analogue), EDI inbox, KPI dashboard.
- Visual style shifts with role: illustrated and close-up in Act I, increasingly abstract and data-dense higher up, connected by zoom and a shared visual vocabulary.

## 11. Out of scope
Non-container cargo; manual crane joystick dexterity; multiplayer; real company brands; realistic 3D. Pilots, tugs, customs and shipping lines are modelled as external actors only.

## 12. Inspirations to borrow from (mechanically)
- **ATC sims**: strips, conflict alerts, handoffs, workload ramps.
- **Airport CEO**: building + operations + contracts loop; growth from small.
- **Turmoil**: readable economy, satisfying short sessions, simple charm.
- **Factorio / Mini Metro**: flow visualisation, bottleneck feedback, clean abstraction.
