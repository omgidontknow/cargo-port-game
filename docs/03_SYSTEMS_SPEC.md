# 03 — Systems Specification

How the simulation is modelled. This is a design spec, not code; names are suggestions.

## 1. Simulation principles
- **Discrete-event simulation** with a fixed-step clock for movement (e.g. 1 s game-time ticks) and an **event queue** for scheduled things (ship arrivals, shift changes, truck arrivals, breakdowns).
- **Deterministic**: seeded RNG; same seed + same player inputs = same outcome. Enables replays, tests and bug reports.
- **Headless**: the sim runs without any rendering. All views read sim state; the player acts only through **commands** (e.g. `AssignTractor(tractorId, craneId)`), which are logged.
- **Data-driven**: equipment specs, ship classes, services, tariffs, codex entries live in data files, not code.

## 2. Core entities

| Entity | Key state |
|---|---|
| `Container` | id (ISO 6346 with valid check digit), isoType, length, height, reefer/DG/OOG flags, full/empty, gross weight + weight class, VGM status, line, POL/POD, flow (IMP/EXP/TS/EMPTY), vessel visit, holds[], location, timestamps (arrival, LFD, cut-off). |
| `Vessel` | class (TEU, LOA, draft, bays, rows, tiers, hatch layout, reefer slots), service, ETA/ATA/ETD, bay plan (slot → container), stability margin (abstracted). |
| `VesselVisit` | discharge list, load list, restows, berth position, crane allocation, crane split, sequences, status. |
| `Berth` / `Quay` | length, depth, bollard positions, crane rail. |
| `STSCrane` | position on rail, spreader modes (single/twin/tandem), cycle times (hoist, trolley, gantry), status, operator. |
| `YardBlock` | geometry (bays × rows × tiers), equipment type, reefer plugs, DG zone class, interchange points. |
| `YardCrane` (RTG/RMG/straddle/reach stacker) | position, speed, cycle times, assignment, status. |
| `Tractor` (ITV/AGV) | position, load, assignment (dedicated/pooled), route. |
| `Truck` | booking/appointment, transactions (drop/pick, dual), patience, arrival time, trouble status. |
| `Gate` | lanes (in/out), OCR yes/no, trouble window capacity. |
| `WorkInstruction` (WI) | a single move: container, from, to, equipment, priority, status. The atom of all work. |
| `Shift` / `Gang` | labour ordered, manning per crane, start/end. |
| `Contract` / `Service` | line, weekly window, volume, productivity promise, tariff. |
| `EDIMessage` | type (BAPLIE, COPRAR, COARRI, CODECO, COPARN, COREOR, COPINO, MOVINS), payload, timestamp, validity. |

## 3. Movement & cycle model
- Equipment cycles are composed of **real motions** with speeds from spec data (gantry, trolley, hoist, lock/unlock, settle). Use simple kinematics with acceleration caps, not physics.
- STS cycle ≈ trolley out + hoist down + lock + hoist up + trolley in + lower + unlock + return, with spread for operator skill. Tune so typical GCR lands in 25–35 moves/hour (see domain ref §4).
- Cranes on one rail are **ordered**; enforce minimum separation; a crane moving to a new bay may need to wait for its neighbour.
- Tractor travel uses a **lane graph** (one-way loops in the yard, quay lanes). Congestion = queueing at nodes. No free-roaming pathfinding needed.
- Yard crane must physically be at the right bay; long gantry moves and cross-block moves are slow and visible.

## 4. Rules engines
- **Stack rules**: physical (can't take a box from under another; size compatibility — 40' on 40' only, 20' under 40' not allowed etc.), height limits, weight-class preferences, reefer plug only in reefer rows, DG segregation by zone.
- **Ship rules**: hatch cover order, deck/hold sequencing, POD accessibility (restows if violated), stack weight limits, heavy-over-light warnings, reefer slots, DG segregation (simplified to compatibility groups), stability margin must stay ≥ 0 at every step (abstracted as a single number from weight distribution — tagged SIMPLIFIED).
- **Release rules**: import may gate out only with customs + line + terminal release; exports may gate in only within ERD..cut-off with a booking; VGM required before load.
- **Gate rules**: check digit validation, booking match, seal check; failures → trouble window.

## 5. External actor models
- **Shipping lines**: weekly services with proforma windows; ETA noise (configurable distribution); load/discharge volumes with seasonality; send EDI with occasional errors/late updates; react to performance (reputation).
- **Central planner**: produces a pre-stow per call that is *mostly* good, occasionally containing problems (POD access conflicts, heavy-over-light) that the player's vessel planner must catch or pay for.
- **Truckers**: arrival processes per hour of day (peaks), appointment adherence, patience; prefer dual transactions.
- **Customs**: random holds and exam selections at a configurable rate; exams require moving the box to the inspection area and back.
- **Port authority**: pilot/tug availability, tide windows for deep-draft ships, wind events closing arrivals or stopping cranes.

## 6. Automation ladders (manual → automated)

| Subsystem | Tier 0 (manual) | Tier 1 | Tier 2 | Tier 3 |
|---|---|---|---|---|
| Horizontal transport | Player assigns each tractor move | Dedicated gangs (N tractors per crane) | Pooling optimiser (TOS dispatch) | AGVs / AutoStrads |
| Yard crane dispatch | Player picks next WI per crane | Priority rules (vessel > gate > housekeeping) | Yard crane balancer | Automated stacking cranes (block-end interchange) |
| Yard allocation | Player chooses slot per arrival | Rule-based yard plan (ranges by vessel/POD/weight) | Optimiser using dwell prediction | Predictive housekeeping |
| Vessel planning | Player sequences each bay | Auto-sequence from pre-stow; player fixes conflicts | Crane split optimiser | Integrated plan with yard |
| Berth planning | Player drags ships on Gantt | Window templates from contracts | Optimiser (lateness & cost) | — |
| Gate | Clerk checks everything | OCR portals | VBS appointments | Automated gate, trouble window only |
| Reefers | Manual plug/unplug & checks | Scheduled monitoring rounds | Remote reefer monitoring | — |
| STS | Manned crane | Semi-automated (auto trolley, operator does pick/place) | Remote operated | — |

Each tier: unlock cost, configurable parameters, a failure mode (e.g. pooling optimiser chooses bad routes under congestion), and an override.

## 7. Player verbs (what the player can actually do)

**Live ops**: assign/reassign equipment; reprioritise WI queues; reroute tractors; open/close gate lanes; send trucks to trouble window; order a housekeeping job; swap cranes between ships; authorise overtime; respond to exceptions (wind stop, breakdown). _("Hold/release a crane" removed 2026-12-18 by the owner: no requirement behind it; see `decisions.md`.)_
**Planning**: place ships on berth Gantt; set crane allocation and split; edit load sequence; define yard plan ranges; schedule housekeeping; set ERD/cut-offs; order gangs per shift; set VBS slot capacity.
**Building**: place blocks, reefer racks, DG zones, lanes, gate lanes, berths (expensive, long lead); buy/retire equipment.
**Business**: bid for services, set tariffs, negotiate productivity guarantees, choose investments, set free-time policy.

## 8. UI surfaces (the "TOS")
1. **World view** (pan/zoom; colour modes).
2. **Berth Gantt** (time × quay metres; ships as blocks; cranes as lanes).
3. **Bay plan view** (ship cross-sections per bay; slot colours by POD/weight; sequence numbers).
4. **Yard view** (block plans + bay cross-sections; heatmaps for utilisation, dwell, rehandle risk).
5. **Work queues / job strips** per piece of equipment (ATC-strip analogue: drag to reorder, colour by priority, alarm on overdue).
6. **Gate monitor** (lanes, queue length, turn time, trouble tickets).
7. **EDI inbox** (diegetic messages with plain-English translation).
8. **KPI dashboard** + **shift debrief**.
9. **Codex** and contextual term popups.

## 9. Economy (first pass, all tunable, tagged SIMPLIFIED)
- Income: per-move handling (by type, surcharges for reefer/DG/OOG/restow/hatch cover), **storage** after free time (terminal's charge; demurrage and detention are the line's charges, not terminal income), reefer power/day, VBS/gate fees.
- Costs: labour per shift-gang (paid full shift), equipment capex (with delivery lead time) and opex, energy, maintenance, fines (truck idle, late departure penalties per contract), claims (reefer, damage).
- Reputation per line: driven by berth reliability, BMPH vs promise, roll-overs, claims.

## 10. Save, replay & debug
- Save = seed + initial scenario + command log + periodic snapshots.
- Replay any shift at speed; jump to an event.
- Developer overlay: WI graph, queue lengths, utilisation, event log.

## 11. KPIs computed by the sim
GCR, NCR, BMPH, crane intensity, vessel port stay & waiting time, berth reliability, truck turn time (mean, % < 30/60 min), gate queue length, yard utilisation, rehandle ratio, dwell by flow, roll-overs, reefer exposure (minutes unplugged), cost per move, revenue per move. Definitions must match the codex.
