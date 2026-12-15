# Step A plan: several cranes on the real map

> Status: **agreed** (2026-12-15). Owner answers: Q1 watch-only playtest on `main` first; Q2 yes (170 m, two cranes + STS3 at 23:00); Q3 no twin carry in step A.
> Context:
> - `DEMOS_INTO_GAME.md` §5.2: the build steps are A cranes, B split and forecasts, C quay supervisor stint, D second berth, E shift manager.
> - `DEMO_FEEDBACK_MAP.md` §8: your answers. Option 3 bay numbering; a choice between pooled tractors and gangs; quay seat first.
>
> Sources: pillars (00) §2 and §7; domain (02) §6.2, §6.4 and §13 (the STS row: one rail, no passing, about a one-bay gap); build plan (05) Phase 2; `PHASE2_PLAN.md` §4 (2a).
> Today the game has one crane (`sim.crane`, STS1), one service lane under it, a 7-bay all-40 ft feeder, strict crane-order release from the holding area, and the yard queue on the crane lane (A-033).

## 0. The goal in one line
A ship worked by **two or three cranes at once on the real map**: tractors driving the real roads to several cranes, never overlapping or getting stuck. The ship carries **mixed 20 ft and 40 ft bays with real numbers**. Everything that comes later stands on this step.

## 1. What you'll be able to playtest
- A new scenario, **"Three-crane feeder"**: a ~170 m ship with 10 bay positions, mixed 20 ft and 40 ft. STS1 and STS2 work her from the start, and STS3 joins at 23:00. NPCs run everything: the cranes follow a fixed even split, and the tractors follow the dispatcher rule.
- On the map:
  - three cranes gantrying along the rail, keeping their gap, never passing;
  - hatch covers landed on the apron beside each crane;
  - tractors weaving to their own crane;
  - the yard feeding all three.
- In the dev menu (`?dev=1`):
  - switch tractors between **Pooled** (with favour) and **Gangs** (a fixed number per crane);
  - break a crane down;
  - call STS3 early;
  - move a bay from one crane to another. This is a dev tool for testing, not the player's control yet; that comes in step C.
- On the terminal bar's Ship tile: each crane's moves, its rate, and what it's waiting for.
- All of today's scenarios (gate, yard, Phase 0) still play exactly as now, on the one-crane path.

The quay supervisor's controls, calls and lanes are steps B and C. Step A is **watch and poke**: it proves the machine works before anyone has to play it.

## 2. Build pieces (in order, each one checked before the next)
### A1. Ships with mixed 20 ft and 40 ft bays (REAL notation)
- A new vessel class: "Feeder 700", ~170 m, 10 bay positions (INVENTED size, unverified as a real class).
- Each position is stowed either as one 40 ft bay (even number, e.g. 06) or as two 20 ft bays (odd, e.g. 01 and 03). The mix comes from the seed. A plan reads 01 03 06 10 13 15 18 …
- Containers get a real size: `22G1` (20 ft) as well as today's `42G1`, with weights to match. The work instruction says which bay number it's for.
- **SIMPLIFIED:**
  - A position is all-20 or all-40, hold and deck alike. Real ships mix them within a position, e.g. 40s on deck over 20s in the hold.
  - A tractor carries one box per trip. Real tractors can carry two 20s (twin carry); see Q3.
  - In the yard, a 20 ft box takes a whole 40 ft ground slot. Real yards pair 20s in one slot.
- Today's Feeder 500 keeps its all-40 numbering (02, 06 …), so old scenarios don't change.

### A2. Cranes as a list on one rail (REAL: shared rail, no passing, a gap)
- `sim.crane` becomes `sim.cranes[]`. STS1 keeps id 0, so every one-crane scenario behaves exactly as today. The harness checks that a one-crane run gives identical results (§4).
- Each crane has its own work queue: an ordered list of bays, with its work instructions in bay order.
- **Bay order within a crane** (REAL): hatch cover off, discharge deck then hold, load hold then deck, cover back on. This is today's `bayWorkSequence`, now per crane.
- **Gantry:**
  - A crane moves to its next bay at a gantry speed (INVENTED, ~45 m/min, to source).
  - It stops working while it moves.
  - Its boom stays down: the boom only goes up to cross another ship's berth, in step E.
- **Gap rule:**
  - Two cranes never come within **one bay position** of each other (the domain's "about one bay", unverified), and never pass.
  - A crane whose next bay would break the gap waits, with the reason "waiting for STS2 to clear bay 10". This is the demo's clash wait, now in the real sim.
- **Hatch covers:** each crane lands its cover on the apron strip between its own legs. A cover that wouldn't fit there (a neighbour's cover already lies in that stretch) is a wait with a reason, never an overlap.
- **Breakdown** (dev for now): the crane stops where it is, its tractors are released, and it holds its position on the rail, so neighbours can't pass it. This is the reach rule found in your STS4 screenshot. Repairs come from the seeded RNG, with the engineer's guess separate from the truth.

### A3. Lanes under the cranes (the risky part)
Today there is one service lane where crane-bound tractors queue in strict crane order. With several cranes, a tractor bound for STS3 must not sit stuck behind one being served by STS1.
- **Lanes (REAL in principle):** the apron between the crane legs has several lanes (a cover/hatch lane, working lanes and a through lane). How many varies by terminal (unverified for Coldharbour).
  - Plan: keep the **through lane** (y=25) as the bypass.
  - Add **short pull-in bays under each crane** off it: each crane gets a stop on the service lane, with a merge in and out of the through lane before and after it.
  - A tractor drives the through lane to its crane, pulls in, is served, and pulls back out ahead.
- **Order per crane, not overall:** the strict order rule (which keeps the crane queue deadlock-free) becomes per crane.
  - Each crane releases its own tractors in its own WI order from the holding area.
  - Tractors for different cranes may overtake each other on the through lane, never inside a pull-in.
- **Yard queue (A-033):** the queue on the crane lane serves all cranes. A tractor with a discharged box and no transfer point waits there in arrival order, not crane order.
- **The geometry moves with the crane:**
  - A crane's pull-in is wherever the crane stands, so it moves as the crane gantries.
  - Today's lane graph is fixed. So each bay position gets **its own pull-in stand** under it, used only while a crane works that bay.
  - The network stays static, which the reservation traffic needs; a crane "opens" the stand under it.
- **Deadlock guard:**
  - A tractor only enters a pull-in when its crane is at that bay, or is gantrying to it with nothing in the way.
  - A tractor never waits in the through lane. If its crane isn't ready, it waits in the holding area or on its crane's queue stands.
  - The soak hunts for the cases this misses (§4).

### A4. Tractor dispatch with your choice (owner: "allow a choice")
- **Pooled:**
  - Any free tractor goes to the working crane furthest below its share.
  - Each crane's share is weighted: **favour** gives a crane 1.6×, and by default the long crane (the one that finishes last) gets it.
  - **Capped at need:** a crane never holds more tractors than its round trip needs, plus one. The spare goes to the others. This is the fix from your "Favour B2" report, in the game from day one.
- **Gangs:**
  - A fixed number of tractors per crane, which only serve their own crane.
  - Changing a gang's size takes effect once a tractor finishes its trip: no teleporting.
- Both modes are **one rule each, stated in the codex**:
  - It's imperfect in a learnable way: far bays starve in Pooled, and a gang idles when its crane waits.
  - It's configurable: the mode, the favoured crane and the gang sizes.
  - It's overridable: the dev menu now, the player's controls in step C.
- REAL: pooling and gangs are both used in practice; the names are industry terms. INVENTED: the 1.6× weight.

### A5. The map and the terminal bar
- **Map:**
  - Three cranes drawn on the rail, each with its own colour (never the status colours).
  - Its current bay is marked on the ship; a status mark shows over it (working, gantry, waiting for tractors, waiting for the gap, broken).
  - Pull-ins under each crane.
  - Bay numbers on the ship read 01 03 06 …
- **Site plan and schematic:** both show it. The schematic keeps true road lengths: the berth lane gets longer, so the L/flow shapes are re-fitted. Screenshots on desktop and phone.
- **Ship tile:**
  - Per crane: moves done/left, gross crane rate (GCR), and its wait reason in words.
  - The long crane is marked: the crane with the most work left sets when the ship finishes (REAL, misconception check 5).
- **Inspector:** tapping a crane shows its queue of bays, the next bay and why it's waiting.

### A6. The scenario and the bots
- "Three-crane feeder" (§1), plus two test-only scenarios:
  - "Crowded rail": three cranes on 7 bay positions. Cranes wait on each other a lot, which is the point of misconception check 2.
  - "Breakdown": STS2 breaks at 00:30.
- No player decisions yet, so no bots are needed for play. The harness uses the dev commands to stress each case.

## 3. What does NOT change in step A
- The gate and yard stints, the radio, the debrief framework and saves (old autosaves start fresh, as today after sim changes).
- No crane lanes, call cards or forecasts in the role panel: those are steps B and C.
- One berth, one ship at a time.

## 4. Checks (the gate before step B)
- **Polish bar:**
  - **Invariants every tick:**
    - no two vehicles overlap;
    - cranes keep their gap and order on the rail;
    - every box is in exactly one place;
    - a pull-in holds only its own crane's tractor;
    - no cover lands on another cover or a box.
  - **Stuck detector:** no vehicle and no crane waits more than N minutes without a stated reason that is true at that moment (a waiting crane really has no tractor; a gap wait really has a crane in the way). **Never a watchdog that teleports.**
- **Soak:** 20 seeds × 7 days on "Three-crane feeder", "Crowded rail" and "Breakdown", in both Pooled and Gangs. The current soak keeps running too.
- **One-crane identity:** today's scenarios give the same results (KPIs and checksums within tolerance) as before step A. If they can't be exactly identical (the RNG order changes), the decision is logged and the harness bands are re-set once, with the numbers shown to you.
- **Misconception checks** (domain §13):
  - **2:** "Crowded rail" shows cranes losing time to each other.
  - **5:** adding STS3 stops helping past a point, and the long crane sets the finish. Measured over seeds and written up in the step's summary.
- **Performance:** 3 cranes and 15 tractors at ×300 on a phone-class CPU (the browser smoke measures frame time).
- **Browser smoke:** desktop and phone, site plan and schematic, with screenshots. All text selectable (the standing rule).

## 5. Risks and how they're handled
| Risk | Handling |
|---|---|
| Tractors deadlocking under several cranes (pull-ins, the yard queue, strict order) | A3's rules; the soak and stuck detector as a hard gate. Built first, before any UI (A3 comes before A5's polish). |
| The schematic no longer fits with a longer berth | Re-fit early in A5. If the L can't hold true lengths at this size, flag it to you before choosing (no broken roads, per your earlier ruling). |
| Today's scenarios shift | One-crane identity check (§4). |
| 20 ft boxes ripple into the yard and gate (slots, trucks, the camera) | SIMPLIFIED in A1: a 20 takes a whole slot, and trucks already carry one box. The gate camera's size/type code already reads `22G1`. Twin carry is out (Q3). |
| Scope creep into step B (forecasts) | Step A has no forecasts. The Ship tile shows only what is happening now. |

## 6. §7 checklist
Step A is mostly machinery, so some answers are "not yet: step B/C" by design.
1. **Pillars:** P1 (the cranes must not wait: now visible per crane), P3 (see a starving or blocked crane), P10 (teaches the long crane, rail interference, real bay numbers).
2. **Decisions and trade-offs:** none for the player yet; this is watch and poke. The dev commands are there to prove the trade-offs exist before step C hands them over: favour one crane and the others starve; Gangs against Pooled; calling STS3 helps less than you'd think.
3. **On the map:** yes. Everything shows on the map and the Ship tile; tap a crane to inspect it.
4. **Soft information:** the engineer's guess for a breakdown (not the truth); the rest arrives in steps B and C.
5. **Seeing it go wrong:** crane status marks and wait reasons in words; the long crane marked.
6. **Tracing it back:** wait reasons are logged per crane with the cause (tractor, gap, cover, breakdown), ready for step C's debrief.
7. **Automation:**
   - Rule-based: an even split; Pooled or Gangs.
   - Configurable: the mode, favour, gang sizes.
   - Overridable: dev now, the player in step C.
   - Imperfect in a learnable way: the even split isn't even work; far bays starve.
8. **Decision density:** n/a (no player role in step A).
9. **Calm to pressure:** the scenario builds from two cranes to three at 23:00, and the breakdown scenario adds a disruption.
10. **Realism:** §7.
11. **Polish:** §4 is the gate. Nothing in step B starts until it's clean.

## 7. Realism flags
| Item | Tag |
|---|---|
| Cranes share one rail, can't pass, keep a gap | REAL; gap "about one bay" approx. (domain STS row). |
| 20 ft odd / 40 ft even bay numbers | REAL (domain §6.2). |
| A position all-20 or all-40, hold and deck alike | SIMPLIFIED. |
| Deck/hatch/hold order within a bay | REAL (domain §6.2). |
| Lanes under the crane; pull-in per bay | REAL in principle; the number and layout of lanes are unverified, so the pull-in design is SIMPLIFIED. |
| Pooled vs gangs | REAL. 1.6× favour and capped share: INVENTED rule. |
| Gantry speed, gap in metres, repair times | INVENTED, to source. |
| One box per tractor trip | SIMPLIFIED (twin carry is real). |
| 20 ft box takes a whole yard slot | SIMPLIFIED. |
| Feeder 700 dimensions and bay count | INVENTED. |
Each goes into `ASSUMPTIONS.md` as a new entry (A-035) when built.

## 8. Questions for you
- **Q1 Playtest shape.** Step A has no player controls (watch and poke in the dev menu). Do you want it on `main` as its own playtest, or kept on its branch and merged together with step B/C, so the first thing you play on `main` has controls? I recommend merging A on its own: `main` stays playable either way, and you get to judge the traffic before anything is built on it.
- **Q2 Three cranes.** The first scenario is a ~170 m feeder with two cranes plus a third at 23:00, as in the quay demo. OK, or a different size?
- **Q3 Twin carry.** Real tractors can carry two 20s at once. Leave it out of step A (simpler, and each trip is one box)? It could come later as a dispatcher setting.

## 9. Rough size
Step A is the biggest single build so far, because A3 touches the traffic core. Expect several sessions, with a playable checkpoint after A2 + A3 (cranes and traffic on the map, before the polish of A5).
