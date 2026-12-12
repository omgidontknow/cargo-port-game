# 05 — Build Plan (playtestable phases)

Each phase ends with a build you can play for 15+ minutes, a "what to try" note, updated `ASSUMPTIONS.md`, and scenario tests. Scope is deliberately small per phase; resist adding systems early.

## Phase 0 — Simulation core + debug view
**Build:** clock, RNG, event queue, containers (valid ISO numbers), one berth, one STS crane, one yard block worked by **two reach stackers** (default scenario), tractors on a lane graph with space reservation, work instructions, a single ship call with a small discharge/load list. A second scenario with **one reach stacker** shows crane starvation. Debug view: boxes and rectangles, an event log, live KPIs (GCR, rehandles).
**Play:** watch a ship get worked; pause, step, change speed; see a WI list; compare the one- and two-reach-stacker scenarios.
**Accept:** deterministic replay from seed; the STS crane's **own cycle** gives 25–35 moves/h in a test where boxes are supplied and taken away instantly (GCR in the full scenarios is emergent and may be lower); headless invariant + soak tests pass.

## Phase 1 — Act I stints: Yard operator & Gate clerk
**Build:** block bay/row/tier view; manual slot choice; rehandle counting; trucks with bookings; gate checks (check digit, seal, booking); trouble window; import releases (customs/line/terminal holds).
**Play:** two 10–15 min stints with scoring and a debrief using real KPI names.
**Accept:** codex v1 (~25 terms); every new mechanic tagged.

## Phase 2 — Act I stints: STS driver & Tractor dispatcher
**Build:** ship bay geometry, hatch covers, deck/hold sequence, POD and restows; multiple STS cranes with rail ordering and separation; tractor assignment by hand; crane starvation visible.
**Play:** work one bay as STS driver; then run tractors for a 3-crane ship.
**Accept:** misconception checks 2, 3, 5 (domain §13) demonstrably modelled.

## Phase 3 — Act II: Control Room (the core game)
**Build:** full live ops for a small terminal (1–2 berths, 3–4 cranes, RTG blocks, gate with VBS): job strips, exception feed, auto-slow, shift changes, labour gangs, breakdowns, wind stops, reefers. NPC planners provide (imperfect) plans.
**Play:** a full 8-hour shift with a ship call and gate peak; debrief.
**Accept:** this phase should be *fun on its own*. Playtest gate: if it isn't, iterate here before moving on.

## Phase 4 — Automation tier 1–2
**Build:** dedicated/pooled transport, yard crane priority rules, rule-based yard plan, OCR gate; unlock flow tied to pain (e.g. pooling unlocks after the player has hand-dispatched N ship calls).
**Accept:** each tier has parameters, a failure mode and an override.

## Phase 5 — Planning roles (Act III part 1)
**Build:** berth Gantt with weekly services and ETA noise; crane split; load sequence editing from a central-planner pre-stow (with occasional errors to catch); housekeeping scheduling; ERD/cut-offs.
**Accept:** a "bad plan" scenario where good planning measurably beats NPC planning.

## Phase 6 — Building & growth (Act III part 2)
**Build:** place blocks, reefer racks, DG zone, gate lanes; buy equipment with lead times; second berth; money flows; growth from small Coldharbour.
**Accept:** a 10-week campaign arc playable at high speed with weekly decisions.

## Phase 7 — Business layer (Act IV)
**Build:** shipping-line contracts (windows, volumes, productivity promises, tariffs), reputation per line, labour agreements, free-time policy, investments.
**Accept:** winning/losing a service is a clear consequence of operational KPIs.

## Phase 8 — Greenfield terminal & sandbox
**Build:** empty reclaimed land; design quay, yard, gate, equipment mix (RTG vs straddle vs ASC); automation strategy; scenarios ("Peak bunching", "Wind week", "Customs crackdown", "Automation go-live").
**Accept:** start-from-nothing sandbox with all systems.

## Phase 9 — Polish
Art pass for the illustrated world view, sound, onboarding flow, accessibility (colour-blind modes), balancing via headless runs, save/load robustness.

## Optional later
On-dock rail with RMGs; transhipment hub scenario; remote-operated cranes; empty depot logistics.
