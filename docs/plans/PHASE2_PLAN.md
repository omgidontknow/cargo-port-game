# Phase 2 plan: ship crane and tractors

> Status: **draft for the owner** (2026-12-15). Nothing here is built. Owner decisions are marked **Q1–Q6**.
> Demo: `demos/quay/`, the quay supervisor (branch preview, see decisions 2026-12-15). The earlier `demos/crane/` was binned.
> Sources: `05_BUILD_PLAN` Phase 2, brief §"the seat widens", pillars §4/§5/§9, domain §4, §6, §13 (2, 3, 5).

## 0. The idea in one line
You become the person who keeps the ship cranes fed: first for one crane (seeing why the crane is king), then for a three-crane ship where you choose how to share the tractors between cranes, and the slowest ("long") crane decides when the ship sails.

The pillars flag "work one bay as STS driver" as a driving-skill risk (§8, §9). So no driving: the crane stint is about **sequence and pressure**, with real choices a crane driver and foreman make.

## 1. What gets built (in this order, each one playtestable)

### 2a. Multi-crane sim (no new stint yet)
- `sim.crane` becomes `sim.cranes[]`, each with its own work list (its bays), position on the shared rail and its own stop on the crane lane. **REAL**: cranes share one rail, can't pass, keep a gap (domain §4, §6.4).
- Crane split: an NPC planner assigns bays to cranes (contiguous runs, roughly equal moves). The player can't change it yet (planner role, Phase 5).
- Gantry between bays: a crane moving along the rail stops if the next crane is within the safety gap; it waits for it.
- Traffic: tractors for a far crane must get past tractors standing under a near crane. Plan: each crane gets a short **bay** on the crane lane; tractors bound for another crane use the through lane and cut in just before their crane. This is the riskiest part (polish bar: no overlaps, no stuck vehicles). It gets its own geometry checks and soak, and the default scenario must still run clean with one crane.
- Bigger ship for the three-crane stint (**Q1**).
- Existing one-crane scenarios keep working (one crane in the list).

### 2b. Stint: crane driver ("Work bay 10", ~20 game min, short)
You're in the cab's seat, but you call the work, not the joystick. The sequence (deck off, hatch off, hold out, hold in, hatch on, deck on) is shown as a bay cross-section you can see emptying and filling. Decisions:
1. **Where the hatch cover goes** (REAL: "on the apron or a nearby slot", domain §6.2): on the apron (blocks a tractor lane under the crane for the whole hold phase) or on the next bay's closed hatch (free, but that bay's hold can't open until it's moved: an extra move later). Trade-off: lane space now vs a move later.
2. **A load box is late or buried**: wait for it, or take the next slot whose box is ready (same weight class: fine; a different class breaks heavy-low, so the planner must agree: they may say no). Trade-off: crane moving vs plan quality (stability margin shown as a small gauge). Domain §4 "edit the load sequence".
3. **A restow**: a box for a later port is on top of one for this port. Shift it to another cell on board (1 move, needs a free cell) or land it on the quay and reload it (2 moves, needs quay space). REAL (domain §6.3).
- Calm to pressure: discharge is calm; loading brings late boxes and one restow.
- Teaches: bay-row-tier, hatch covers, deck/hold order, POD, why the crane waiting costs (P10).
- Density check: ~3 decisions in 20 min plus the tractor arrivals you watch. Low, by design: it's the short "why" stint. **Q2** below asks whether to fold it into 2c instead.

### 2c. Stint: tractor dispatcher ("Feed the ship", ~60 game min)
Three cranes on one ship, ~12 tractors (**Q3**), one yard with two reach stackers (NPC).
- **Gangs on the map** (REAL: dedicated gangs vs pooling, domain §4 table, systems spec §6 ladder rung 1–2): tap a tractor, then tap a crane, to put it in that crane's gang. Within a gang, each driver takes their crane's next job (REAL practice for dedicated gangs). You rebalance as workloads shift.
- **Per-move interrupt**: tap a tractor, then a job (or a crane's next box) to send it now, e.g. lend one to the long crane for a burst.
- **The long crane** (REAL, domain §6.4): the ship sails when its slowest crane finishes. Each crane shows moves left and a finish-time forecast; the long crane is marked. Starving a short crane to feed the long one is often right.
- **Soft information** (§3.3): drivers have names and habits (one is quick, one stops for a tea break). Crane drivers differ in rate. A reach stacker that's slow today. (INVENTED people; the habits are the learnable part.)
- **Conflicting goals**: the ship's departure (berth window) vs the trucks waiting in the yard for the same reach stackers (the yard's turn time). Two cranes pulling from the same block slow each other (REAL, domain §6.4 yard congestion).
- **Calm to chaos**: starts with one crane working; the second and third start a few minutes apart; a reach stacker breakdown or a late box mid-stint (P8).
- **Unlock (P5)**: after the stint, "pool" mode: the TOS dispatches each move, you set gang sizes and priorities, it makes greedy mistakes you can override (§3.6).

### 2d. Debrief and scores
Grades: ship time vs berth window, crane productivity (GCR per crane, BMPH), crane waiting, tractor travel empty. Causal traces: "STS2 waited 4 min ← its gang was 3 tractors ← you moved T7 to STS1 at 10:14". Personal bests per stint.

## 2. What doesn't change
Gate, yard stints, map views, terminal bar (it gains a tile per crane inside the Ship tile, and BMPH returns).

## 3. §7 checklist
1. **Pillars**: P1 (cranes can't wait), P3 (starving crane visible), P6 (gangs vs lending, long crane vs the rest), P8 (breakdown, late box), P10 (bay order, long crane, interference), P11 (a crane that never waits), P12 (sail on time to keep the service).
2. **Decisions and trade-offs**: hatch cover place (lane now vs move later); wait vs re-sequence (crane time vs plan quality); restow route (moves vs space); gang sizes and lending (fair share vs feeding the long crane); yard vs ship priority. None has an always-right answer.
3. **On the map**: tap tractor → tap crane / job (phone: same two taps, large targets); hatch cover: tap cover → tap the apron spot or hatch. The bay cross-section is a view, not a form.
4. **Soft info / conflicting goals**: named drivers and habits; forecasts as ranges; berth window vs truck turn time.
5. **See it going wrong**: crane wait timers (built), per-crane finish forecast with the long crane marked, gang sizes drawn as coloured tractor tags.
6. **Trace back**: traces name the gang change or the hatch-cover choice that cost time.
7. **Automation**: in-gang dispatch is a rule ("my crane's next job"); pool mode is unlocked later, greedy and overridable.
8. **Density**: 2c ~1–2 decisions a minute at peak; quiet starts get fast-forward. 2b is low (see Q2).
9. **Calm → chaos**: cranes start in turn; disruption mid-stint.
10. **Realism**: see §4.
11. **Polish**: multi-crane traffic is the main risk; geometry checks, soak and a stuck-vehicle test before any stint is built on it.

## 4. Realism flags (to source or tag before building)
- Crane gap on the rail: domain says "roughly one bay (approx.)". Crane physical width vs bay pitch (13.6 m in our feeder) is **unverified**; it decides how close cranes can work.
- Tractors per crane in a dedicated gang: commonly quoted 4–6 per STS, **unverified** in our sources.
- How many cranes work a feeder: depends on ship size; **unverified**. Three cranes on our 7-bay, 132 m feeder may be unrealistic (Q1).
- Planner approval for out-of-class loading: INVENTED mechanic over a REAL constraint.
- Hatch cover on another hatch: REAL per domain §6.2 ("nearby slot"); the rule that the covered bay can't open is a REAL consequence.
- Named drivers and habits: INVENTED.

## 5. Owner decisions
- **Q1** Ship for the three-crane stint: a bigger feeder (~170 m, ~10 bays: room for three cranes with gaps) or keep the 132 m feeder with two cranes? Proposal: bigger ship, three cranes.
- **Q2** Crane driver stint (2b): keep it as a short separate stint, or make it the first 15 minutes of the dispatcher stint (you run one crane's bay, then the seat widens to three cranes)? Proposal: fold it in (fewer dead minutes, and it matches "the seat widens").
- **Q3** Tractor count for 3 cranes: 12 (4 each, tight, decisions matter) or 15 (5 each, comfortable)? Proposal: 12.
- **Q4** Dispatch unit: gangs plus interrupts (proposed), or every move by hand (systems spec rung 1; very busy at 3 cranes)?
- **Q5** Tap a tractor, then a crane: OK as the main gesture? Drag also works on desktop.
- **Q6** Build order: 2a alone first (you playtest three cranes run by NPCs), then 2b/2c? Proposal: yes.
