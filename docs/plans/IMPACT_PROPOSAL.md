# Proposal: challenge and impact for the Act I stints (v2)

**Status: part 1 (yard) built 2026-12-14; parts 2–4 not yet.**
v2 (2026-12-14) is rewritten against `docs/00_AGENCY_AND_FUN.md` (the pillars, P1–P9, plus proposed P10–P12). v1 (a text impact feed and more gate checks) is in git history.
Source: playtest feedback round 2 (D3–D5 in `docs/playtest/PHASE1_FEEDBACK.md`). Grounding: domain §8 (gate), §11 (disruptions); systems spec §5 (gate monitor), §6 (KPIs, fines).

## The problem in one line
The gate stint is "spot the red cross, press the matching button": a form with right answers (pillars §1 risk 2, §3.1). The yard stint has real decisions, but their payoff (rehandles at loading) mostly lands after the shift, so you can't feel it. And in both, you can't see the port reacting to you.

## Design goal
Your seat has **visible, felt consequences on the map**. Difficulty comes from **the real pressures of the job**: volume, limited capacity, trade-offs, things breaking. It never comes from deciphering the screen or ticking a checklist.

## What changes from v1
| v1 | v2 | Why (pillars) |
|---|---|---|
| Text "impact feed" in the console | Radio calls + map signals + causal traces | §3.5, §6: calls point at the map; traces close cause and effect |
| More gate checks (DG, reefer, wrong box…) | Clean trucks auto-admitted; the clerk manages flow and judgement cases | §3.1, P5, P6: no right-answer forms |
| One score | An overall total plus a grade per dimension, each with a personal best | P7 (owner decision 2026-12-14) |
| Yard last | Yard first | P2 is the core loop; the yard stint already has map decisions |

---

## 1. Yard operator first

The yard stint already works on the map (tap a job, tap a stack). It needs the information to judge by eye, and the payoff inside the shift.

### 1a. Read the yard at a glance (§3.1, P10)
- Each box shows **port of discharge** (colour), **weight class** (shade or bar), import/export (shape or edge) and **dwell time** (fades as it ages). A legend and codex entries teach the real terms.
- Tapping a job highlights good slots softly (green: no future rehandle expected; amber: likely one). It's a hint, not the answer: on by default in the first yard shift, off after that (switchable either way), and unavailable at higher difficulty. *(INVENTED aid.)*
- Phone: tap-then-tap with big targets, as now.

### 1b. Your past self is your opponent, within one shift (P2, §6)
- Scenario built so **exports you receive early in the shift are loaded onto a ship later in the same shift**. *(SIMPLIFIED: real receiving windows run days; logged as a time compression in ASSUMPTIONS.)*
- When a box you buried is needed, the stack lights up and a **causal trace** appears:
  `STS1 waited 4 min ← box NWLU 100045 6 under 2 others ← you placed it at 14:02`. Tap the trace to jump there.

### 1c. Pressure and trade-offs (P1, P4, P6)
- **Waves**: a crane discharge plus a truck peak arrive together. Do you serve the waiting trucks (truck turn time) or the crane (moves/h)? Both are fair answers; each costs on a different grade.
- **Housekeeping in quiet spells**: tidy a messy stack now (machine busy if a wave lands) or leave it.
- Calm, then chaos: the shift opens readable and builds.

## 2. Make consequences visible, for every seat

### 2a. Radio calls (§3.5, proposed "attention is scarce")
Short in-world calls that are atmosphere **and** information; each has a "go there" tap:
- Crane driver: "STS1, waiting on boxes at TP3."
- Gate: "Queue's back to the roundabout." *(REAL: gate queues spill onto public roads; domain §8.1, §11.)*
- Haulier: "Been sat here 35 minutes, mate." *(REAL: idle-time limits exist, e.g. California fines for trucks idling >30 min, domain §8.1 [26]; Coldharbour's equivalent penalty is INVENTED.)*
- Planner: "Ship's early, her exports need to be on top."

### 2b. Map signals (P3)
Live on the map, not in a panel: queue length with a red mark where it reaches the public road, wait timers over waiting cranes, trucks and machines, the trouble window's bays filling up. A small health strip (gate queue, truck turn time, crane waiting, yard fill) with sparklines sits in the console, with your role's gauges highlighted.

### 2c. Story debrief (P7, P8, §6)
- A timeline: queue and turn time over the shift, your decisions and the radio calls marked on it.
- The three biggest time losses, each with its causal trace.
- **A grade per dimension** (e.g. yard: crane moves/h, rehandles, truck turn time; gate: queue, turn time, mistakes that left the terminal), plus an **overall total**; each has a personal best per scenario. *(Owner decision 2026-12-14.)* The breakdown shows where the total came from, so one number never hides the trade-offs.
- Real-world ranges for comparison (e.g. "real automated gates: a few minutes at the gate itself", domain [24]).

## 3. Gate clerk: from form to flow

### 3a. Clean trucks admit themselves (P5, REAL)
Trucks whose OCR read, booking and appointment all match pass the gate automatically, as at real automated gates (domain §8.1 [24]). The first shift is still by hand, to teach the checks; auto-admit is the reward once you've done it.

### 3b. The clerk's real job: flow and judgement (P1, P6)
- **The trouble window is a limited resource** (REAL): four bays. When it's full, ticket (it blocks a lane), refuse (the haulier is unhappy and the box may miss its ship), or hold briefly while you serve the other lane. No single right button; the grades judge the outcome.
- **Metering** (REAL): when the yard line is full, stop admitting for a while. The queue grows outside; the yard recovers.
- **Late box after the CY cut-off** (REAL type, domain §8): accept it (the yard and ship planner have to squeeze it in) or refuse (the customer misses the ship). One sourced case first; more only with sources.
- Soft information (§3.3): learnable hauliers ("Ostley's always early; Fenmoor's paperwork is often wrong"). *(INVENTED firms.)*

### 3c. One curveball per shift (P8)
- **OCR outage**: 10 minutes of typing every number (pairs with typed correction, C3).
- Later: a customs exam call for a box you just admitted; yard congestion forcing metering.

## 4. Build order (if you approve)
1. **Yard**: at-a-glance box cues, same-shift loading with causal traces, per-dimension grades and personal bests in the debrief.
2. **Radio calls + map signals + health strip** (all seats), then waves.
3. **Gate**: auto-admit clean trucks after the first shift, trouble-window pressure and metering on the map, the late-box case, the OCR outage.
4. Later, with Phase 3+ automation: the computer suggests slots (§3.6), imperfect in learnable ways.

## 5. Pillars checklist (§7), short form
| # | Yard (1) | Gate (3) |
|---|---|---|
| 1 Pillars | P2, P3, P6, P10 | P1, P5, P6, P8 |
| 2 Trade-off | crane vs trucks; density vs access | queue vs customer; lane vs window |
| 3 On the map | yes | yes (lanes, window, holding) |
| 4 Soft info | dwell, early ship | haulier habits |
| 5 See it going wrong | timers, calls | queue mark, calls |
| 6 Trace | causal trace | debrief traces |
| 7 Automation | slot hints, switchable | auto-admit, overridable |
| 8 Density | waves, housekeeping | judgement cases, metering |
| 9 Calm → chaos | yes | yes |
| 10 Realism | compression tagged SIMPLIFIED | penalties INVENTED |
| 11 Polish | no new vehicle rules | holding flow already tested |
| 12 Phone | tap-then-tap | tap-then-tap |
| 13 Attention | calls with "go there" | calls with "go there" |

## 6. Realism tags and open questions
- Penalty amounts, complaint mechanics, the Coldharbour idle-limit rule, the hauliers: **INVENTED** (logged in ASSUMPTIONS when built).
- Same-shift loading of exports received that shift: **SIMPLIFIED** time compression.
- Damage acceptance practice varies by terminal and line: not in this proposal until sourced.
- **Owner decisions (2026-12-14):**
  1. Debrief: overall total **and** per-dimension grades, each with a personal best.
  2. Mistakes never end a shift early: always recoverable (brief §9).
  3. Yard slot hints: on for the first shift, then off.
