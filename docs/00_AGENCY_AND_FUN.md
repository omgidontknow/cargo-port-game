# Design Pillars: Agency & Fun

> Status: guiding design document. Read this before planning or building any phase.
> Where an existing phase spec conflicts with these pillars, flag the conflict and propose a change. Don't silently follow either one.

> Owner's document (2026-12-14). Blocks marked **Proposed addition** were suggested by Claude in review and are waiting for the owner to accept or cut them. Until accepted, treat them as suggestions, not rules.

## 1. The core problem this document solves

Port operations are highly structured, and individual tasks (a crane move, an RTG lift, a truck trip) take roughly fixed times. That creates two risks:

1. **Low agency.** The player can't make a task faster, so it can feel like they have no impact.
2. **"A computer should do this."** Many port decisions look like optimisation problems with a right answer. Shown as lists or forms, they feel like a spreadsheet's job, not a human's.

ATC games avoid both, even though ATC is just as systemic. Underneath, ATC decisions are mostly **ordering and spacing**, and they *feel* analogue because they are **spatial, real-time, fuzzy and voiced**. This game must do the same for the port.

**Guiding statement:** *Fixed task times aren't a limitation, because they make ordering, placement and timing the only things that matter. The player's impact comes from what happens, in what order, where and when, judged by eye and under pressure.*

---

## 2. Fun pillars

Every feature should serve at least one pillar. Use these as a checklist (see §7).

| # | Pillar | What it means here |
|---|--------|--------------------|
| P1 | **The system can't wait** | Ships have berth windows and cranes must be kept fed. Pressure comes from the operation itself, never from arbitrary timers. STS moves/hour is the heartbeat KPI. |
| P2 | **Your past self is your opponent** | Bad decisions come back later. Above all, poor yard placement causes rehandles at load time. |
| P3 | **You can see the bottleneck** | Queues, idle machines and waiting cranes are visible on the map, so players can always see *why* things are slow. |
| P4 | **Calm, then chaos** | Each scenario starts readable and builds in pressure. Never long stretches with nothing happening (a known failure in other port games). |
| P5 | **Automation as a reward** | Do it by hand first. Automate only once doing it by hand has become tedious and the player understands the problem. |
| P6 | **More than one good answer** | Decisions are trade-offs (density vs access, speed vs safety margin, customer A vs customer B). If one option is always best, it isn't a decision. |
| P7 | **Scores worth chasing** | Clear end-of-shift / end-of-vessel metrics: moves/hr, rehandles, truck turn time, berth-window adherence. Keep a personal best per scenario. |
| P8 | **Things go wrong, and it makes stories** | Breakdowns, late or early ships, weather, wrong data. Disruptions test how well the player recovers. |
| P9 | **Satisfying to watch** | A smoothly running port must look and feel good. Polish is part of the reward: no traffic overlapping, no stuck vehicles. |

> **Proposed addition: more pillars**
>
> | # | Pillar | What it means here |
> |---|--------|--------------------|
> | P10 | **Real knowledge pays** | Knowing how real terminals work gives the player an edge in play (e.g. grouping exports by port of discharge and weight, keeping cranes fed before tidying the yard). Learning the real job is part of the reward, which is why realism (`06_REALISM_PROTOCOL`) and the codex matter. Realism is a source of fun, not just a constraint. |
> | P11 | **Rhythm and flow** | The best moment is when the operation hums: the crane in a steady cycle, tractors arriving just in time, the gate queue steady. Reward that state so players notice it: sound, a "crane never waited" streak, a satisfying box landing. Extends P9 from "looks good" to "feels good". |
> | P12 | **Stakes beyond the shift** | Short-term play links to a long-term purpose: Coldharbour's future, keeping or losing a shipping service, winning a new one. The acts in the design brief carry this; each stint should say what it means for the terminal. |
>
> **P7 and §3.4 pull apart** ("scores worth chasing" vs "no single score"). Suggested resolution: a grade per dimension (crane productivity, rehandles, truck turn time, schedule), each with its own personal best, and no combined total.
>
> **Owner decision (2026-12-14):** keep an overall total, shown alongside the per-dimension grades, each with a personal best. §3.4 still applies to the design: no single number may be maximisable in a way that plays the game for you.

---

## 3. Making decisions feel analogue, not computable

Apply these rules to every player-facing decision.

### 3.1 Spatial, not list-based
- Decisions happen **on the map** wherever possible: drag a box to a slot, click a tractor and then a crane, draw or drag a priority.
- The yard must show the information needed to judge by eye: stack height, port of discharge, weight class, reefer/hazardous status, and how long each box has been in the yard. Colour, shape and pattern carry this, so players don't have to open a table.
- Avoid flows where the player picks from a list as the main interaction. Lists are fine for detail and confirmation, not for primary play.

> **Proposed addition: phone version of "spatial".** Dragging to a small target is fiddly on a phone. Every map interaction must also work as **tap the thing, then tap the target**, with large tap targets and a confirm step for costly moves. Same named action on mouse, keyboard and touch (`src/input/actions.ts`).

### 3.2 Real time, with pressure
- Main play runs in real time (with pause/speed controls tuned per role; see §5).
- A slightly imperfect decision made quickly should usually beat a perfect decision made late. A waiting crane costs money every second.

> **Proposed addition: attention is the scarce resource.** As in ATC, much of the skill is knowing where to look next. A port has many places needing attention at once, so the game should steer attention, not just display state: radio calls and map signals that pull the eye, a one-tap jump to the trouble spot, and rising urgency that is visible at a glance. Design each role's screen around "what needs me now?".

### 3.3 Soft, messy information
The simulation must include information that is uncertain or qualitative, where human judgement has an edge:
- ETAs as ranges or confidence levels ("probably 14:00"), which can slip.
- Hauliers or trucks with reliability reputations (one carrier is often late).
- Equipment with quirks (e.g. an RTG that faults more often, a slower night shift).
- Data that can be wrong (e.g. a declared weight that's incorrect, flagged by a planner's note).
- Load plans / stowage info that arrives late or changes.

> **Proposed addition: learnable people.** Give the soft information names and habits: crane drivers, gate staff, hauliers ("Ostley's trucks are always early; Fenmoor's paperwork is often wrong"). Cheap to build, characterful, and it rewards players who pay attention (P10).

### 3.4 Conflicting goals, no single score
- At planner level and above, the player balances goals that compete with each other: customer relationships, berth windows, labour/overtime limits, equipment wear, cost.
- There should be no single number that, maximised, plays the game for you.

### 3.5 Voice and people
- A radio / message log with short in-world calls: crane drivers ("Crane 2, waiting on trucks"), the gate ("queue's back to the roundabout"), vessel planners, shipping lines.
- Calls are both atmosphere **and** information. They point players to problems.

### 3.6 The computer is a character, and it's sometimes wrong
- When automation (e.g. the yard optimiser, dispatcher, terminal operating system) is unlocked, it **suggests**, and the player can accept or override.
- It's deliberately imperfect in **realistic, learnable ways**: greedy / short-sighted, and blind to soft information (doesn't know a ship is running late, doesn't know a machine is flaky, trusts wrong data).
- A large part of the player's skill at higher levels is spotting when the computer is about to make a bad call. This matches how real terminal planners work.

> **Proposed addition: rules as a toy.** At planner level, writing a stacking or dispatch rule and watching it play out (and fail) is fun in itself, not only a way to remove tedium. Make rules quick to try and easy to compare: run the same shift with two rules, see the difference.

---

## 4. Decision inventory

The real decisions available in a container terminal. Phases should introduce them gradually. Use this list to check that each role has enough meaningful decisions.

| Area | Decision | Key trade-off |
|------|----------|---------------|
| Yard placement | Which block/row/tier for each arriving box | Fast placement now vs rehandles later; density vs access |
| Dispatch | Which tractor serves which crane; which RTG job next | Keep cranes fed vs travel distance |
| Tractor model | Tractors dedicated to one crane vs pooled across cranes | Simplicity/predictability vs efficiency |
| Crane split | How many STS cranes per ship, which bays, when to move a crane between ships | Ship finishes when its slowest crane finishes; balancing the work |
| Productivity techniques | Dual cycling, twin-lift | Big throughput gain vs setup needed in yard and sequence |
| Equipment moves | Move an RTG to another block (takes 10–15 min, tunable) | Cover a busy block vs leave the current one uncovered |
| Idle time | Pre-marshalling / housekeeping in quiet periods | Do work early vs keep machines free in case something comes up |
| Gate | Hold or admit trucks; accept late (after cut-off) boxes; appointment capacity | Yard congestion vs customer service |
| Commercial | Accept a late ship that bumps another; take on contracts | Revenue/reputation vs schedule risk |
| Labour & equipment | Call an extra crew on overtime; push equipment due for maintenance | Cost / breakdown risk vs throughput |
| Constraints | Reefer plugs, hazardous segregation, weight classes, port of discharge grouping | Limits that turn placement into a puzzle |

> **Proposed addition: missing decisions.**
>
> | Area | Decision | Key trade-off |
> |------|----------|---------------|
> | Ship | Restows: move a box on board now, or leave it and pay at the next port | Crane time now vs cost/relationship later |
> | Ship | Edit the load sequence when a box is late or buried | Keep the plan vs keep the crane moving |
> | Empties | Where to stack empties; when to release them to lines | Yard space vs line service |
> | Rail (later) | Train load order and cut-off | Rail window vs yard workload |

---

## 5. Role progression and decision density

The career ladder is a story of **handing the computable work to the computer and keeping the judgement for yourself.**

| Role level | Kind of decision | Example decisions | Pace |
|------------|------------------|-------------------|------|
| Operator (STS / RTG / gate) | Many small, fast, hands-on | Place this box; serve this truck; take this job next | Real time, high decisions per minute |
| Planner | Fewer, medium, write rules + override | Write the stacking policy; plan the crane split; approve or override optimiser suggestions | Real time with speed control |
| Manager / owner | Few, large, strategic | Accept contracts; berth windows; buy equipment/automation within remit; labour policy | Fast-forward between decision points |

**Rules:**
- **Unlock automation at the "a computer should do this" moment.** When a manual task has become repetitive and the player understands it, offer automation for it. Automation should be configurable rules the player writes (e.g. "group by port of discharge, then weight", "nearest idle RTG", "spread vs pack"), never a black box.
- **Check decision density for every role.** Each role must offer meaningful decisions at a steady rate. If a stretch has nothing to decide, add disruptions or offer fast-forward. Never just make the player watch.
- **Interrupts are always available.** Even when automated, the player can flag priorities, swap jobs, hold a box, or reassign equipment.

---

## 6. Feedback and traceability

The weakness of port time horizons is that cause and effect drift too far apart for the player to feel. The game must close that gap.

- **Causal trace for costly events.** When a delay or rehandle happens, show the chain back to the decision that caused it, e.g.
  `Crane 2 waited 6 min ← box 4417 was under 2 others ← placed at gate-in, Tue 14:02`.
- **Live bottleneck signals** on the map: queue lengths, idle/waiting states on machines, crane wait timers.
- **End-of-period debrief:** KPIs, the biggest time-losses with their causes, and comparison with personal best.
- **Time compression** so a decision and its consequence fall within one play session.

> **Proposed addition: time compression is a design job, and a realism flag.** Real placement mistakes often show days later (when the ship loads). Bringing cause and effect into one session needs scenarios built for it (e.g. an export receiving window that ends with its ship's call in the same shift), plus fast-forward through quiet stretches. Tag each compression SIMPLIFIED in `ASSUMPTIONS.md`; never silently shrink real durations.

> **Proposed addition: seeded challenges and replays.** The sim is deterministic from a seed, so a shared seeded shift (daily or weekly) costs little: everyone plays the same ships, trucks and breakdowns, so scores and personal bests are directly comparable. Replays of a shift (already a command log) can show where the player lost time. Disruption scenarios can be framed as rescues ("the night shift left the yard a mess; the ship berths at 06:00").

---

## 7. Feature checklist (apply to every feature/phase)

Before implementing a feature, answer these questions in the plan. If an answer is "no", either justify it or adjust the design.

1. Which pillar(s) in §2 does this serve?
2. What decision(s) does the player make, and what's the trade-off? (Is there more than one good answer?)
3. Is the main interaction **on the map** rather than in a list or form?
4. Does it include soft/uncertain information, or conflicting goals, where relevant?
5. Can the player **see** when it's going wrong?
6. Can the player trace a bad outcome back to the decision that caused it?
7. If automated: is it rule-based, configurable, overridable, and imperfect in a realistic, learnable way?
8. What's the decision density for the target role? Any dead time?
9. Does it build from calm to pressure?
10. Is it realistic? (Flag any assumption about port operations that may be unrealistic.)
11. Does it meet the polish bar (no overlapping or stuck traffic, readable visuals)?

> **Proposed addition: two more checks.**
> 12. Does it work on a phone (tap-then-tap, large targets)?
> 13. Does it steer the player's attention to where it's needed, or does the player have to hunt?

---

## 8. Out of scope / anti-patterns

- Arbitrary countdown timers that don't come from the operation.
- Main gameplay done through tables, lists or forms.
- Automation that is a black box, or that's perfect (it removes the player's role).
- A single score that, maximised, plays the game.
- Long stretches of watching with no decisions and no fast-forward.
- Hands-on machine-handling skill as a core challenge. The game is about systems and flows, not driving technique (STS operator stints exist to teach *why* serving the crane matters).

---

## 9. Known conflicts with existing specs (flagged 2026-12-14)

- **Phase 1 gate clerk (built):** the gate card is a form with right-answer checks, against §3.1 and §1 risk 2. Proposed direction: auto-admit clean trucks early (P5; real gates do this), and make the clerk's job flow management on the map (lanes, holding trucks when the yard is jammed, trouble-window capacity, late-box judgement). See `docs/plans/IMPACT_PROPOSAL.md` (to be revised against this document).
- **Phase 2 "STS driver: work one bay" (`05_BUILD_PLAN`):** risks the §8 machine-handling anti-pattern. Keep it only as a sequence-and-pressure lesson (deck/hold order, hatch covers, keeping the crane fed), not driving.
- **Impact proposal (not built):** the health strip, waves, trouble-window pressure and curveballs fit; the extra right-answer gate checks and the text-only impact feed do not. Replace the feed with radio calls, map signals and causal traces (§3.5, §6); put the yard first.
