# Build and run plan: your own terminal, week by week

> Status: **proposal for the owner** (2026-12-23). Nothing built. Questions in §9.
> Context: `01_GAME_DESIGN_BRIEF.md` §3 (Acts II–IV), §5 (core loops), §6 (time model); `05_BUILD_PLAN.md` Phases 3–8; `00_AGENCY_AND_FUN.md` §2, §5, §7; `docs/plans/done/STEP_D_PLAN.md` (two berths, layout from data, schedule); the demos `demos/grow` (Grow Coldharbour) and `demos/contracts` (decisions 2026-12-17).

## 0. The goal in one line
You run a terminal of your own over weeks and months, as its controller and manager: ships come on a schedule, your staff (NPCs) work them on the same sim as the Acts, and you run the whole show live, with time always running at the speed you choose, deciding what to build, buy and promise as you go, so the terminal grows (or goes bust).

## 1. Where it sits
- **Acts** are contrived scenarios: one seat, part or all of a port, a set night (owner, 2026-12-23). They teach.
- **Build and run** is the open game: your port, your calendar, your money. It uses the same sim, map, seats and consoles. An Act's seat is one you can drop into during a week.
- It covers parts of several phases in `05_BUILD_PLAN.md`: running live (Phase 3), planning the berth schedule (Phase 5), building and growing (Phase 6), lines and contracts (Phase 7), and later a port from nothing (Phase 8).
- **A gate to be aware of (§9 Q6):** `05_BUILD_PLAN.md` says Phase 3 (the Control Room, live ops) must be "fun on its own" before building and business are added. This plan starts the open game early, but its first slice keeps building and business small so the running part can be judged on its own.

## 2. The three time scales
| Scale | What happens | Your decisions | How it runs |
|---|---|---|---|
| **Shift** (hours) | Ships worked, trucks through the gate, the yard | Any seat's decisions: split, calls, gate, yard (the Acts' consoles) | The full sim, as today, at ×1 to ×300 |
| **Week** | The schedule: ships arrive, wait at anchor, berth, sail | Drop into a shift, or let it run; staff and gangs per shift | The full sim, headless at top speed (in a worker), with the map optional |
| **Month** | Money, orders arriving, lines' demand, tenders | Build, buy, hire, bid for a service, any time | The same running clock (owner, 2026-12-23: continuous time, no turns); a monthly report |

The week runs on the real sim, so what you build changes what happens (a second block shortens tractor trips, a fourth crane changes the split). It is not a separate estimate. Whether a whole week is fast enough headless is measured in R0 (§3); if it isn't, quiet stretches fall back to the honest forecast (step B), checked against the sim like the forecast gate.

## 3. First playable slice (R0–R3): "Small Coldharbour, your first quarter"
- **Start:** a small terminal: one berth, one crane rail with two cranes, one yard block with reach stackers, the gate. One weekly feeder service with a berth window. Money in £ (the ledger exists; rates are placeholders, A-050).
- **Each week:** the service's ships call on schedule (with ETA noise). NPC staff run every seat with the step B–C rules. You watch at speed and drop into any seat (quay controller, yard, gate) when something goes wrong, then hand back.
- **End of week:** a report per ship (BMPH, port stay, waiting at anchor, on time against the window) and per week (moves, truck turn time, money in and out), with "where the time went".
- **Any time** (the clock keeps running; pause or slow it to think): decisions with lead times and costs:
  - buy a crane (long lead time, from the grow demo), tractors, reach stackers;
  - extend or add a yard block (built over weeks, part of the yard out of use meanwhile);
  - hire gangs (labour per shift);
  - a second weekly service offered: say yes now on today's capacity, or wait.
- **Over about 12 weeks** a tender appears for a bigger service with less notice than a new crane needs (the grow demo's tension): buy ahead on a guess, or let it go.
- **No game over in the slice.** Money can go negative with a warning; a line that keeps missing its window threatens to move its service (P12).

Built in this order, each checked before the next:
- **R0. The campaign core (headless).** Calendar, the week runner (the real sim, many ships, both scale steps), money, orders with lead times, demand. Measure: how long a week takes headless. Tests: deterministic from a seed; a week replays the same.
- **R1. The week on the map.** Watch a week at speed, the schedule strip (from step D), drop into a seat and hand back (the seat's NPC takes over again with your changes kept).
- **R2. Build and buy while it runs.** The decisions above, from a panel you open any time (the clock keeps running unless you pause), each previewed with an honest estimate ("a third crane: about −40 min per ship, £… a month"), with the uncertainty shown.
- **R3. Checks and tuning.** Bots: a hands-off player, a "buy against your own forecast" player and a "buy when the tender opens" player (the grow demo's three, which each win in some seeds); soaks of a whole quarter; honesty of the month previews against what the weeks then do.

## 4. Later slices (each its own plan, after the first is played)
- **R4. Lay it out yourself (Phase 6):** place and extend blocks, roads and gate lanes on the map, with checks that the layout works (roads connected, cranes reach, tractors can turn). It uses step D's layout-from-data directly. A new berth is a long project.
- **R5. Lines and contracts (Phase 7):** the contracts demo's negotiation (window, cranes, price, penalties, hidden weights), reputation per line, winning and losing services.
- **R6. Automation unlocks (Phase 4):** pooled tractors, rule-based yard plans and so on, unlocked once doing them by hand has hurt (P5).
- **R7. Start from nothing (Phase 8):** reclaimed land, design the whole terminal, equipment mix, scenarios.

## 5. What it needs from step D
| Step D piece | Needed by |
|---|---|
| D0 several ships at once | R0 (a week has many ships) |
| D1 layout from data | R0 (your terminal is a description), R4 (you change it) |
| D2 ships on a schedule, anchorage, per-ship KPIs | R0, R1 (the week, the report) |
| D3 NPC supervisor per berth | R1 (staff run every berth) |

So step D's D0–D3 come first; R0's calendar and money can be built alongside D2–D3.

## 6. §7 checklist
1. **Pillars:** P12 stakes beyond the shift (the main one: keep and win services); P5 automation as a reward (later slices); P2 your past self (a cramped block bought cheap costs you every week); P6 trade-offs (buy ahead or wait; one more service on today's capacity); P8 things go wrong (ETA noise, breakdowns, a slump the forecast can't see).
2. **Decisions and trade-offs:** monthly build and buy against money and lead times; whether to take a service; when to drop into a shift. The grow demo showed three different strategies each winning on some seeds.
3. **On the map:** the week plays on the map; building (R4) is placing things on the map. Buying and ordering is a panel over the running map, not a separate screen.
4. **Soft information:** demand forecasts, ETA noise, the tender's chances, all shown as estimates.
5. **See it going wrong:** ships waiting at anchor, windows missed, the week report, the line's warnings.
6. **Trace it back:** the week's "where the time went" names the shortage (cranes, tractors, yard), so a bad week points at the build or buy decision behind it.
7. **Automation:** the staff are rule-based NPCs, visible and overridable by dropping into their seat; imperfect in the known ways.
8. **Decision density:** the manager level is "few, large, strategic, fast-forward between" (00 §5); dropping into a shift gives the live density when you want it.
9. **Calm to pressure:** one service, then a second, then the tender.
10. **Realism:** §7.
11. **Polish bar:** a whole week of traffic with no overlaps, stuck or jumping vehicles (the soak).

## 7. Realism flags
- REAL: weekly liner services with berth windows; ships waiting at anchor; cranes with long lead times from order; labour hired by shift; lines moving services after poor performance (`02_DOMAIN_REFERENCE` §2, §6, §11).
- **UNVERIFIED, needs a source or marked INVENTED:** crane, tractor and reach stacker prices and lead times (the grow demo's are compressed and unverified); construction times for blocks and berths; a line's tolerance for missed windows; revenue per move. Each goes to `ASSUMPTIONS.md`.

## 8. Rough size
The first slice (R0–R3): about 6–8 sessions, after step D's D0–D3. It is a **big change** (a new mode on the menu): it stays on its branch until you say "merge it".

## 9. Questions for the owner
Answered 2026-12-23 (owner):
- **Q2 Start small:** yes. Small Coldharbour (one berth) first; "from nothing" later (R7).
- **Q3 Your seat:** "less about performing the individual roles and more about running the whole show". You run the terminal as its controller and manager (the Control Room, Phase 3), not by sitting in each seat. NPC staff do the jobs; you set priorities, answer the calls that come up the chain, and make the build, buy and service decisions. Dropping into a single seat stays possible but isn't the main loop. This changes R1: the week is played from a whole-terminal view, not watched.
- **Q4 Failure:** the terminal can go bust. Rule to propose in R0: cash below an overdraft limit for several weeks running means bankruptcy (INVENTED until sourced); lines can also move their services.
- **Q5 Length:** a quarter (about 12 weeks) with one tender.
- **Q6 Phase 3 gate:** yes, start the open game now, with the first slice's building kept small.

All answered.
1. ~~**Time model**~~ **Answered: A, continuous time with speed control, buying and building any time, weekly reports (no turns).** The question was: does time run continuously, with you speeding it up and slowing it down, and buying or building whenever you like (each thing with its delivery time), like Airport CEO? Or does it stop at the end of each week or month for a decisions screen, as the Grow demo did? My suggestion, given Q3: continuous time with speed control, a weekly report, and buying any time.
