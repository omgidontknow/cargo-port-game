# 02 — Domain Reference: How a Real Container Terminal Works

This is the realism bible. Every mechanic should be traceable to a section here. Figures are **typical ranges for tuning**, not laws; real terminals vary a lot. Where a figure is from a cited source it's marked with [n] (see Sources at the end). Figures marked *(approx.)* are common industry rules of thumb that should be treated as tunable and, ideally, verified.

---

## 1. The big picture

A container terminal is a **buffer between two transport modes running on different clocks**:

- **Seaside:** big ships that arrive on a weekly schedule (a "service" or "loop"), stay for hours to a day or two, and must leave on time.
- **Landside:** a steady trickle of trucks (and sometimes trains or barges) that arrive whenever their customers need them.

The **yard** (stacks of containers) absorbs the mismatch. Almost every hard problem in a terminal comes from this: containers arrive in one order and must leave in a different one.

Three flows go through every terminal:

| Flow | Path | Notes |
|---|---|---|
| **Import** | Ship → quay → yard → gate → truck/train | Waits in yard for customs + shipping-line release and a truck. |
| **Export** | Truck/train → gate → yard → quay → ship | Arrives over days before the ship; must be loaded in a specific sequence. |
| **Transhipment** | Ship → yard → ship | Never leaves the terminal. Huge at hub ports (e.g. Singapore). |
| **Empties** | Various | Lines reposition empties; terminals store them, often in separate high stacks. |

Typical dwell times differ sharply by direction. Port Houston reports export dwell around 9 days and import dwell around 3.5 days on a rolling 12-week basis [1]. A 2021 dataset put Rotterdam at about 6.8 days export and 2.9 days import [2]. UNCTAD's 2025 Review of Maritime Transport gives a median of 3.1 days across 76 ports for 2024 [3]. **Design implication:** exports pile up in the yard for days before their ship — this is what makes export stacking hard and interesting.

---

## 2. Actors (who does what)

Getting *who decides what* right is the single most important realism point.

| Actor | Role | In the game |
|---|---|---|
| **Terminal operator** (stevedore) | Runs the quay, yard, gate and equipment. Sells handling services to shipping lines. | **The player.** |
| **Shipping line** (carrier) | Owns/charters ships, sells container slots, owns most containers. The terminal's main customer. | External customer; source of contracts, schedules, EDI. |
| **Central planner** (works for the line) | Makes the **pre-stow plan** for the whole voyage, considering the vessel's stability, all ports of call, etc. [4] | External. Sends the plan; the terminal refines it. |
| **Ship's master / chief officer** | Checks the stow plan for stability, lashing, dangerous goods. Final responsibility for DG stowage lies with the Master [5]. | External. Can reject/ask for changes. |
| **Terminal vessel planner** | Turns the pre-stow into an executable **load sequence** using what's actually in the yard; plans the **crane split**. | Player role. |
| **Berth planner** | Allocates quay position, time window and number of cranes per ship [6]. | Player role. |
| **Yard planner** | Decides where arriving containers are stacked (the "yard plan"/stacking strategy). | Player role. |
| **Shift / operations controller** (control room) | Runs the live operation: dispatches equipment, handles exceptions. | **Player's core live role.** |
| **Equipment operators** | STS crane drivers, RTG/RMG drivers, straddle drivers, tractor (ITV) drivers. | Player in the prologue; NPCs afterwards. |
| **Lashers / gangs** | Dockworkers who lash/unlash containers on deck, handle twistlocks (cones). Hired per shift. | NPC labour pool. |
| **Gate clerks / checkers** | Process trucks, check seals and damage, issue trouble tickets. | Player in prologue; automated later (OCR). |
| **Customs / border agency** | Can place holds, select containers for scanning or physical exam. | External, stochastic. |
| **Hauliers / truckers** (draymen) | Collect and deliver boxes; book slots in the vehicle booking system. | External, with their own behaviour and patience. |
| **Port authority / harbour master** | Pilots, tugs, channel traffic, tide windows. | External constraint layer (not run by player). |

**Common mistake to avoid:** the terminal does **not** decide what goes on a ship or where it goes on board from scratch. The line's central planner does the pre-stow; the terminal executes and optimises sequence within it [4].

---

## 3. Physical layout

From sea to land:

1. **Channel / turning basin / anchorage** — ships wait at anchor if no berth is free.
2. **Quay (berth)** — straight wall with crane rails. Berth length and **water depth (draft)** limit which ships fit. Working draft is less than design draft; one capacity rule of thumb subtracts a safety margin [7].
3. **Apron** — strip under the cranes where containers are set down/picked up (with hatch covers often laid here too).
4. **Transfer / horizontal transport lanes** — tractors (ITVs), straddle carriers or AGVs shuttle between quay and yard.
5. **Container yard (CY)** — organised into **blocks**. Each block has **bays** (along its length), **rows** (across) and **tiers** (height).
   - Special areas: **reefer** rows with power plugs; **IMDG / dangerous goods** area with segregation; **OOG** (out-of-gauge) area for flat racks/open tops; **empty** stacks; **customs inspection** area.
6. **Landside interchange** — where trucks are served at the yard (block ends in automated terminals, or in-block truck lanes for RTGs).
7. **Gate complex** — in-gate and out-gate lanes, OCR portals, a **trouble window** for problem transactions, truck parking/queue.
8. **On-dock rail** *(optional, later)* — rail-mounted gantries loading trains.
9. **Support** — control tower/room, maintenance & repair (M&R) shop, empty depot, admin.

---

## 4. Equipment

| Equipment | What it does | Key behaviour for the sim |
|---|---|---|
| **STS crane** (ship-to-shore, quay crane, QC, gantry crane) | Lifts boxes between ship and apron. | All cranes on a berth share **one rail** — they **can't pass each other** and need a safety gap of roughly one bay *(approx.)*. Rated typically 40–50 t single lift, 65 t twin [8]; tandem configurations reach 100 t [9]. Outreach classed by how many containers across the deck it can reach (e.g. up to 13, 16, 19 or 20+) [9]. |
| **Spreader** | The frame that locks onto the container's corner castings. | **Single** (one 20' or 40'), **twin** (two 20's end-to-end), **tandem** (two 40's side by side), even quad lifts at some terminals [10]. Twin/tandem need suitable stowage and yard support. |
| **RTG** (rubber-tyred gantry) | Yard crane spanning a block; stacks/retrieves boxes, serves trucks in a lane inside the span. | Moves along the block slowly; changing blocks requires a slow **gantry turn** ("cross-block" move). Typical stacking "1-over-4" or "1-over-5" with ~6 rows + a truck lane *(approx.)*. |
| **RMG / ASC** (rail-mounted / automated stacking crane) | Yard crane on rails, often automated, serving block ends. | Can't leave its block. Often two per block that can't pass each other. |
| **Straddle carrier** | Drives over a row of containers, carrying one; can stack 1-over-2/3. | Both transport and stacking; low density, flexible. |
| **Terminal tractor + chassis** (ITV, yard truck, prime mover) | Shuttles boxes between quay and yard. | Needs a crane at both ends. The quay crane's rate is often limited by tractor supply. |
| **AGV / AutoStrad** | Automated horizontal transport. | Late-game automation unlock. |
| **Reach stacker / empty handler / top-pick** | Mobile lifters, used for empties and small terminals. | Great for early game (cheap, flexible, slow, low density). Rate far below an STS crane: planning figures of ~15 moves/h as the primary system, sustained often lower (see `ASSUMPTIONS.md` A-001). |
| **Mobile harbour crane (MHC)** | Rubber-tyred slewing crane on the quay, common at small multipurpose/container terminals instead of STS cranes. | Lower rates than STS (see A-002). Coldharbour starts with an STS crane; MHCs are a possible later option. |

**Productivity references.**
- Quay crane gross rates commonly quoted around **25–35 moves per hour**. A US DOT capacity rule of thumb uses a maximum crane productivity of 35 containers/hour and a sustainable rate of 80% of that [7].
- Measured per ship, Australian data showed crane lifts per hour in berth over 50 at Melbourne versus 25–36 at Fremantle, Sydney and Adelaide (2008–2012) [11]. Note how *metric definitions differ*: "moves" may include hatch covers and restows, and "hours" may or may not exclude breaks and delays [12]. **The game should define each KPI precisely in its codex.**
- Average container ≈ 1.5 TEU (one US DOT example uses 1.54 TEU/container) [7].
- Sustainable capacity is usually taken as ~80% of theoretical maximum [7]. Above that, performance collapses non-linearly — a core mechanic.

---

## 5. The container itself

- **ISO 6346 container number**: 4 letters (owner code + equipment category, usually `U`), 6 digits, 1 **check digit** (e.g. `MSCU 123456 7`). The check digit is computable — the gate can catch mis-keyed numbers.
- **ISO size/type code**: e.g. `22G1` (20' general), `42G1`/`45G1` (40' standard / 40' high-cube), `45R1` (40' HC reefer), `22T6` (tank), `42P1` (flat rack). 
- **Status**: full/empty; import/export/transhipment.
- **Weight**: tare + cargo = gross. Since SOLAS 2016, export containers need a **VGM** (verified gross mass) before loading. Yard plans group exports by **weight class**.
- **Special handling**: **reefer** (needs power and monitoring; temperature set point), **IMDG / DG** (dangerous goods class, segregation rules on ship and in yard), **OOG** (over-height/width/length, needs special gear and slots), **flat racks**, **tanks**.
- **Seal number**, damage status, holds.

---

## 6. Ship-side operations

### 6.1 Vessel call lifecycle
1. **Proforma schedule**: a liner service calls on a fixed day each week ("berth window" agreed in a contract).
2. **ETA updates** as the ship approaches (it may be late from a previous port or weather).
3. **Pre-arrival EDI**: discharge list and load list (**COPRAR**), the inbound **BAPLIE** (bay plan of what's on board), **MOVINS** (stowage instructions) [13][14].
4. **Pilotage and towage**: pilot boards, tugs assist; **tide** and **wind** can restrict arrival. (External constraint.)
5. **All fast** → gangway → lashers start **unlashing**.
6. **Operations**: discharge and load, bay by bay, crane by crane.
7. **Lashing**, hatch covers on, **final BAPLIE** sent, **COARRI** reports of each load/discharge [14].
8. **Departure**; next port receives the bay plan.

### 6.2 Ship geometry
- Positions are **bay–row–tier** (`BBRRTT`). Odd bays = 20' slots, even bay numbers = 40' slots spanning two 20' bays. Rows numbered out from centreline (odd starboard, even port). Tiers: below deck low numbers (02, 04…), on deck from 82 upward.
- **Hatch covers** separate below-deck and on-deck. To reach below-deck boxes, everything on deck in that bay (over that hatch) must come off first, and the hatch cover lifted off and set down on the apron or a nearby slot.

### 6.3 The order of work in a bay (critical realism)
Typical sequence for one bay *(approx., variations exist)*:
1. Discharge deck containers
2. Remove hatch cover
3. Discharge below-deck
4. Load below-deck
5. Replace hatch cover
6. Load deck

**Restows / shifts**: boxes for a later port that are blocking access must be moved (to another slot on board, or landed on the quay and re-loaded). They cost moves and money.

**Double cycling**: a crane discharges one box and loads another on the same cycle (e.g. discharge from one stack, load into an emptied one) — fewer empty trolley trips. A real technique and a great unlockable skill.

### 6.4 Crane split and sequencing
Given the ship's workload per bay and the number of cranes allocated, the **crane split** assigns bays to cranes; sequencing sets the order of jobs, aiming to minimise the time to finish the ship (makespan) [15]. Constraints:
- cranes can't cross; minimum separation;
- the **"long crane"** (crane with the most work) determines departure time;
- yard congestion: two cranes shouldn't be pulling from the same yard block at the same time [15].

### 6.5 Stability and stow rules (simplify, but respect)
- Heavy boxes low, light high; avoid **heavy-over-light** in a stack [4].
- Stack weight limits per stack, on deck and below.
- **Port of discharge (POD)** order: boxes for earlier ports must be accessible (on top / not under later-port boxes) — otherwise restows.
- Reefers only in reefer-plug slots. DG segregation on board.
- Trim, list (heel) and bending/shear limits — the sim can abstract to "stability margin" but must not ignore it.

---

## 7. Yard operations

### 7.1 Stacking strategy (the yard plan)
Rather than placing boxes randomly, terminals group them by vessel, destination, import/export status, size, weight, hazard class, reefer needs and expected dwell time [16]. A real-time allocation approach puts an arriving export into a partly-filled stack that matches its length, height, weight class and liner service [17].

- **Exports**: grouped by vessel → POD → size/type → weight class, so the load sequence can pull the right boxes without digging. Heaviest usually loaded first/low on the ship, so exports want heavy boxes **on top** in the yard at load time — the opposite of how they naturally arrive.
- **Imports**: arrival order is known, but pickup order is random (depends on customers). Often stacked by vessel and grouped loosely; dwell-time prediction helps.
- **Empties**: by line and type, high stacks, often off-terminal depots.
- **Mixed vs non-mixed storage**: mixing different groups in a stack increases density but causes more rehandling; segregating does the reverse. Space-constrained terminals typically mix [18].

### 7.2 Rehandles (reshuffles, digging, unproductive moves)
To get a box that's under others, the ones on top must be moved first. A 2008 simulation found that collecting one container from a full 21-container bay takes about two extra moves on average [18] *(secondary source, verify; the original is probably Zhao & Goodchild's truck-arrival/rehandling work [36], not yet confirmed)*. A 2026 single-terminal study classed up to 75% of moves as unproductive, with containers needing pre-clearance services accounting for about half of those [18]. **Rehandles are the yard's core cost and the game's core yard puzzle.**

### 7.3 Housekeeping (pre-marshalling)
Rearranging stacks during quiet periods (often at night) so that upcoming vessel loads and gate deliveries can be served without digging. Research shows housekeeping in non-peak hours improves stacking performance [19]; commercial TOS products now do "predictive housekeeping" using idle time [20].

### 7.4 Yard utilisation
Yard productivity falls as the yard fills; terminals typically run at around 60–80% effective utilisation (Port Houston reports in that range) [1]. Pushing toward full causes digging, blocked lanes, and gate slowdowns — a non-linear collapse that the sim should model.

### 7.5 Reefers
Need a plug point; must be plugged in shortly after landing; **monitored** (temperature checks, alarms); unplugged before moving. A reefer left unplugged too long = cargo claim. Reefer capacity (plugs) is a hard constraint and an investment.

### 7.6 Dangerous goods (IMDG)
Stacked in designated areas with **segregation distances** by class (e.g. some classes "away from", "separated from"). Some DG (e.g. explosives) may be "direct delivery only" — not allowed to dwell. Ports keep records of DG type, quantity and location for emergencies [18] *(secondary source, verify; the underlying recommendation is IMO MSC.1/Circ.1216, Revised Recommendations on the Safe Transport of Dangerous Cargoes in Port Areas [37], exact clause not yet checked)*.

---

## 8. Landside / gate operations

### 8.1 Truck visit flow
1. Trucker books a **slot** in the **vehicle booking system (VBS)** / truck appointment system, often in windows (Auckland's early VBS used 90-minute windows for local carriers and 150 minutes for long-distance) [21].
2. Arrives at **in-gate**: OCR reads container and truck plates; checks booking, documents, seal, damage.
3. Problems → **trouble window** / trouble ticket. About 5% of transactions become trouble tickets, each adding roughly an hour to the turn time [22].
4. Drives to the yard block's **interchange**, waits for the yard crane.
5. Drop (export/empty return) and/or pick (import/empty), possibly both — truckers prefer **double (dual) moves** to save trips [23].
6. **Out-gate**: checks, **CODECO** gate message to the line [14].

**Truck turn time** (gate-in to gate-out) is the landside KPI. With modern automated gates, time at the gate itself is only a few minutes; truckers' total times often include 20–30 minutes of queuing outside [24]. Some US terminals publish the share of visits under 30 and 60 minutes [25]. In California, terminals have faced fines for trucks idling more than 30 minutes [26].

### 8.2 Export receival rules
- **Earliest receiving date (ERD)**: exports can only arrive a few days before their ship (yard space management). APM Terminals Maasvlakte reduced export dwell from 6.2 to 5.3 days by adjusting the yard opening time for exports [27].
- **Cut-offs**: CY cut-off (last time a box can arrive), VGM cut-off, documentation cut-off, DG cut-off. Late boxes = **rolled** (left behind for the next ship).
- **Booking** (COPARN) must exist — the line tells the terminal to expect it [14].

### 8.3 Import release rules (realism trap!)
A container can leave only when **all** of these are true [28]:
- **Customs release** (no customs hold, not selected for scan/exam — or exam done);
- **Carrier (line) release** — freight paid, bill of lading surrendered/released; often a "line hold" otherwise [29];
- **Terminal release** — terminal fees/storage paid; physically accessible.
Other holds exist (e.g. fees, agricultural inspection, "no genset" for reefers) [30]. Customs may select containers for scanning or physical verification [31].

### 8.4 Free time, storage, demurrage
- After discharge, an import gets a number of **free days**; after the **last free day (LFD)** the **terminal charges storage**. Terminals push dwell down by cutting free time and raising fees; Long Beach cut import free time from five to four business days (and export from seven to six) effective July 2005 [35] *(originally reported via [18])*.
- **Storage** (terminal charge): what the terminal bills for a box sitting in its yard past free time. **This is the terminal's income, and the only one of these the player earns.**
- **Demurrage** (shipping-line charge): what the **line** bills the cargo owner for using the line's container beyond the line's free time while it is still inside the terminal. Not terminal revenue.
- **Detention** (shipping-line charge): the line's charge for its container kept outside the terminal beyond free time.
- The customer pays even when a customs hold causes the delay [32].
- **Terminology trap:** some US terminals call their own storage charges "demurrage". The codex should mention this; the game uses "storage" for the terminal's charge.
- **Design use:** storage revenue is real terminal income, but long dwell clogs the yard — a genuine tension.

---

## 9. Information systems

### 9.1 TOS (Terminal Operating System)
The software brain (real examples: Navis N4, CATOS, OPUS). Modules: berth planning, vessel planning, yard planning, equipment control (dispatch of **work instructions** to machines), gate, billing, EDI. **In the game, the player's control screens are the TOS.** Automation unlocks = TOS modules/optimisers.

### 9.2 EDI messages (UN/EDIFACT, maintained for shipping by SMDG)
| Message | Meaning | Direction |
|---|---|---|
| **BAPLIE** | Bay plan: what's where on the ship | Line/ship ↔ terminal [13] |
| **MOVINS** | Stowage instructions for the terminal | Line → terminal [13] |
| **COPRAR** | Discharge/load orders (lists) | Line → terminal [14] |
| **COARRI** | Discharge/load confirmations | Terminal → line [14] |
| **COPARN** | Booking (export) / empty release | Line → terminal [14] |
| **COREOR** | Release order (import) | Line → terminal [14] |
| **COPINO** | Pre-arrival notice for a truck/train/barge pickup or drop | Line/forwarder → terminal [14] |
| **CODECO** | Gate-in / gate-out report | Terminal → line [14] |

**Design use:** an "EDI inbox" is a lovely diegetic teaching device; malformed or late messages are realistic exceptions.

---

## 10. People, shifts and costs

- Dockworkers are typically called per **shift** and paid for the full shift, so terminals avoid ordering labour for partial shifts [33]. **Gang ordering** (how many crane gangs per shift, ordered in advance) is a real, interesting decision.
- Shifts (e.g. 3 × 8h) with **shift changes** that cause brief productivity dips.
- Equipment: capital cost, maintenance, breakdowns, fuel/electricity. Cranes are long-lead investments (months to years to deliver and commission).
- Revenue: per-move handling charges to lines (often per box, with surcharges for reefers, OOG, DG, restows), storage, reefer power/monitoring fees, gate/VBS fees.

---

## 11. Disruptions (realistic exception catalogue)

- Ship **late** / early / "bunching" (two ships of different services arrive together); berth conflict.
- **Wind stop**: cranes stop above a wind speed limit; port access closures due to wind can cost hours [34].
- **Equipment breakdown** (crane, spreader, RTG).
- **Mis-declared weight** / VGM missing; **wrong container** at gate; damaged container; seal mismatch.
- **Customs exam** selection after the box is buried.
- **Reefer alarm** / power failure.
- **Roll-over**: export not loaded (late arrival, no space, cut-off missed).
- Labour shortage; shift not fully manned.
- Yard congestion → gate queues → idle-truck fines.
- **Restow surprises**: the pre-stow didn't account for something; the Master rejects part of the plan.

---

## 12. KPIs (use real names, define precisely in the codex)

| KPI | Definition (game) |
|---|---|
| **GCR — gross crane rate** (crane moves per hour, CMPH) | Moves by one crane ÷ time from first to last move, including delays. |
| **NCR — net crane rate** | As GCR but excluding non-crane delays (breaks, waits). |
| **BMPH — berth moves per hour** | All moves on a ship ÷ time at berth (or ops time). APM Terminals treats CMPH and BMPH as key metrics [10]. |
| **Crane intensity** | Average cranes working the ship. |
| **Vessel turnaround / port stay** | Arrival to departure; waiting at anchor reported separately. |
| **Berth schedule reliability** | % of ships berthed within their window. |
| **Truck turn time** | Gate-in to gate-out; % under 30/60 min. |
| **Yard utilisation** | Occupied slots ÷ usable capacity. |
| **Rehandle ratio** | Unproductive moves ÷ productive moves. |
| **Dwell time** | By import/export/empty. |
| **Roll-over count** | Exports not loaded on their planned ship. |
| **Moves per labour hour**, **cost per move** | Business-level. |

---

## 13. Common misconceptions — check every design against these

1. *"The terminal decides what goes on the ship."* — No: the line's central planner pre-stows; the terminal sequences and refines.
2. *"Cranes can work any bay, anytime."* — No: they share a rail, can't cross, need clearance; hatch covers and deck/hold order constrain the sequence.
3. *"FIFO works in the yard."* — Imports leave in random order; exports must leave in ship sequence; stacking is about *future* order.
4. *"Once a ship's unloaded, the import can go."* — No: customs, carrier and terminal releases are separate, plus booking a truck.
5. *"More cranes = faster forever."* — Crane interference, tractor supply and yard crane capacity cap the rate; the long crane sets departure.
6. *"A full yard is an efficient yard."* — Productivity collapses well before 100%.
7. *"Trucks just show up."* — Most busy terminals use appointment systems; trucks have patience and costs.
8. *"Ship arrives, ship leaves."* — Pilots, tugs, tide, wind, lashing, hatch covers, restows all take time.
9. *"Containers are interchangeable."* — Size, type, weight class, POD, line, reefer, DG, OOG, holds all matter.
10. *"Automation is all-or-nothing."* — Real terminals mix: semi-automated cranes with remote operators, automated gates with human trouble windows, optimisers that planners override.

---

## 14. Glossary (starter — extend in the game's codex)

Apron · ASC · AGV · BAPLIE · Bay/Row/Tier · Berth window · BMPH · Bill of lading · Booking · Carrier release · Central planner · Chassis · COARRI · CODECO · COPARN · COPRAR · Crane split · Crane intensity · CY cut-off · Demurrage · Detention · Double cycling · Draft · Dwell time · EDI · ERD · Feeder · Free time · Gang · GCR · Hatch cover · Housekeeping · Hold (customs/line) · IMDG · Import/Export/Transhipment · ITV · Lashing · LFD · Long crane · MOVINS · OCR gate · OOG · POD/POL · Pre-stow · Reefer · Rehandle/Reshuffle · Restow · Roll-over · RTG · RMG · Seal · Service/loop · Spreader · Straddle carrier · STS · Tandem lift · TEU/FEU · TOS · Trouble ticket · Truck turn time · Twin lift · Twistlock/cone · VBS · VGM · Weight class · Work instruction · Yard plan.

---

## Sources

1. Port Houston, Terminal Status Report (Nov 2025) — dwell, yard utilisation. porthouston.com
2. Seatrade Maritime citing project44 (2021) — export/import dwell for Rotterdam, LA/LB. seatrade-maritime.com
3. UNCTAD Review of Maritime Transport 2025, reported by Marine Insight. marineinsight.com
4. North P&I Club, "Teamwork makes the dream work" guidance on container stow planning (2020). safety4sea.com
5. Reefer/DG stowage note (blog citing standard practice). dhilreefer.blogspot.com
6. Ding et al., "SGICT Builds an Optimization-Based System for Daily Berth Planning", *Interfaces* 46(4), 2016.
7. US BTS, Port Performance — capacity assumptions slide. bts.gov
8. Liebherr STS technical description. liebherr.com
9. Liebherr STS product pages. liebherr.com
10. Hellenic Shipping News, APM Terminals Lázaro Cárdenas quad lifts. hellenicshippingnews.com
11. BITRE Waterline 51 (Australia). bitre.gov.au
12. US BTS, "Crane Moves per Hour" slide. bts.gov
13. SMDG recommendation on terminal–carrier messages; SMDG MOVINS MIG. smdg.org
14. SMDG Container Messages working group; TIC4.0 EDI whitepaper. smdg.org, tic40.atlassian.net
15. Choo, "The crane split and sequencing problem with clearance and yard congestion constraints", MIT. dspace.mit.edu
16. Identec Solutions, Yard operations knowledge hub. identecsolutions.com
17. Griffith University research on real-time export storage allocation. research-repository.griffith.edu.au
18. Marine Insight, "Why were up to 75% of container moves at one terminal classed as unproductive" (2026). marineinsight.com — **secondary source**: it reports the 2008 simulation, the Long Beach free-time change and the DG records recommendation. Those claims are tagged "secondary source, verify"; originals in [35]–[37].
19. TU Delft thesis on import stacking with housekeeping. repository.tudelft.nl
20. Kaleris, RTG Optimization / Predictive Housekeeping. kaleris.com
21. NZ Herald on Ports of Auckland VBS trial. nzherald.co.nz
22. TRB/NAP Truck Drayage Productivity Guide, ch. 8. nap.nationalacademies.org
23. TRB/NAP Truck Drayage Productivity Guide, ch. 5–6. nap.edu
24. TRB/NAP Truck Drayage Productivity Guide, ch. 5. nap.edu
25. APM Terminals Moín, truck turn time transparency. apmterminals.com
26. US DOT ROSA P, methodologies for reducing truck turn time. rosap.ntl.bts.gov
27. APM Terminals Maasvlakte II yard update (2022). apmterminals.com
28. SeaRates, customs release vs carrier release. searates.com
29. Terminal49 API docs, holds and fees. terminal49.com
30. APM Terminals Miami FAQ (holds, first available date). apmterminals.com
31. Maersk, Belgian customs changes (2020). maersk.com
32. Precision (drayage), customs holds and demurrage. precisioninc.com
33. TRB/NAP Truck Drayage Productivity Guide, ch. 10. nap.nationalacademies.org
34. Western Cape congestion study (2023) — wind delays. westerncape.gov.za
35. AJOT, "Port of Long Beach commission votes to reduce free time" (June 2005); FleetOwner, "Long Beach port cuts container free time" (2005). ajot.com, fleetowner.com
36. Zhao, W. & Goodchild, A. V., "The impact of truck arrival information on container terminal rehandling", *Transportation Research Part E* 46(3), 2010, 327–343. (Candidate original for the 2008 figure; unconfirmed.)
37. IMO MSC.1/Circ.1216, Revised Recommendations on the Safe Transport of Dangerous Cargoes and Related Activities in Port Areas (2007).
