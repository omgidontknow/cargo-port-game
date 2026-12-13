# Proposal: challenge and impact for the Act I stints

**Status: for the owner to read. Nothing here is built yet.**
Source: playtest feedback round 2 (D3–D5 in `docs/playtest/PHASE1_FEEDBACK.md`). Grounding: domain §8 (gate), §11 (disruptions); systems spec §5 (gate monitor), §6 (KPIs, fines).

## The problem in one line
Right now the gate stint is "spot the red cross, press the matching button". The system has done the thinking, mistakes cost points but nothing visible happens, and you can't feel the port around you.

## Design goal
Your seat should have **visible, felt consequences in the live terminal**. Difficulty should come from **the real pressures of the job**: volume, limited capacity, judgement calls, things breaking. It should not come from deciphering the screen.

---

## 1. Make consequences visible (impact)

### 1a. A live "impact feed" in your console (REAL causes, SIMPLIFIED numbers)
Short lines that appear when something you did (or didn't do) has an effect:
- "Queue reached the public road: 9 trucks waiting outside (council complaint risk)." *(REAL: gate queues spill onto public roads; domain §8.1, §11.)*
- "TL16 JNP waited 34 min: over the 30-min idle limit." *(REAL: California terminals have been fined for trucks idling more than 30 min, domain §8.1 [26]. Coldharbour gets an INVENTED equivalent penalty.)*
- "You admitted NWLU 100045 6 with a customs hold. It left the terminal: customs penalty and the line is asking questions." *(REAL consequence type; amount INVENTED.)*
- "Box admitted under the wrong number: the yard can't find it. A reach stacker will spend 12 min searching tomorrow." *(REAL failure mode; time INVENTED.)*
- "Needless trouble ticket: KP53 FVW lost 18 min; the haulier logs a complaint."

### 1b. A "terminal health" strip (always visible, all roles)
Four or five live gauges, with your role's gauges highlighted:
- **Gate queue** (trucks waiting outside), with a red line where it reaches the public road.
- **Truck turn time**: average, and the share of visits under 30 min. *(REAL KPI, domain §8.1 [25].)*
- **Trouble window**: bays used out of the total.
- **Yard fill %** and **crane waiting** *(so the gate clerk sees the yard, and vice versa)*.

A sparkline for each shows the trend over the last 30 min, so you can see your own effect ("the queue grew while I was slow").

### 1c. Debrief tells the story, not just the score
- A timeline of the shift: queue length and turn time over time, with your mistakes marked on it.
- "What it cost": idle-limit breaches, complaints, penalties (in Coldharbour's INVENTED currency until the economy exists in Phase 6).
- Real-world ranges for comparison (e.g. "real automated gates: a few minutes at the gate itself" [24]).

## 2. Make the job challenging (challenge)

### 2a. Volume and waves (REAL)
Trucks arrive in **waves** (appointment-slot peaks, a ship's imports released at once), not at a steady rate. A wave arriving while the trouble window is full is the core pressure. *(Domain §8.1: slot windows; §11: bunching.)*

### 2b. The trouble window is a limited resource (REAL)
Four bays. When it's full, each ticket means a truck waits in the lanes, which blocks the gate. Now there's a real judgement call:
- ticket it (it'll probably be fixed, but it blocks a lane if the window is full);
- refuse it (the queue keeps moving, but you send a fixable truck away: the haulier is unhappy, and the box misses its ship);
- or hold it briefly in the lane while you serve the other lane.

There's no single right button; the score judges the outcome.

### 2c. More kinds of case, some needing judgement (REAL catalogue, domain §8, §11)
- **Too early / after cut-off**: the export arrived before its ship's receiving window opened, or after the CY cut-off. This makes the vessel/POD line on the card matter.
- **Wrong container for the booking**: a booking exists, but for a different box.
- **Damage**: the camera image shows a dent or hole. Accept with a damage note on the EIR, or refuse?
- **Dangerous goods**: a DG placard is visible on the image, but the booking doesn't declare DG (refuse/ticket), or does (check the DG cut-off).
- **Reefer**: set temperature on the booking vs the unit's display.
- **Ambiguous reads**: dirt or a damaged digit, where you must type what you see (pairs with the typed-correction change, C3).

### 2d. Curveballs mid-shift (REAL disruptions, domain §11)
- **OCR outage**: for 10 minutes you type every number yourself.
- **Customs exam call**: a box you just admitted is selected for scanning; you must stop it at the out-gate.
- **Yard congestion**: the yard line is full, so stop admitting for a bit (metering).
- Each shift gets one or two, scaled to difficulty.

### 2e. Speed matters, but fairly
- The score values **throughput and accuracy together**: getting it right but slowly still lets the queue grow, and you see that happen in 1a/1b.
- Speed ×1 is the default for the first shift; later shifts run at ×5 with waves.

## 3. Yard stint: the same ideas
- Impact feed: "Crane STS1 waited 4 min for a tractor at TP3", "HK54 HNS waited 25 min at TP4", "You buried 3 exports for tomorrow's ship: expect about 6 rehandles at loading."
- Health strip: crane waiting, truck waits at TPs, blocked boxes.
- Challenge: waves (crane discharging plus a truck peak), "ship arriving early, its exports needed on top", a reach stacker breakdown in the other zone (you cover two zones).

## 4. What I'd build first (if you approve)
1. Health strip + impact feed + story debrief (1a–1c): biggest gain in "my role matters".
2. Waves + trouble-window pressure (2a, 2b) + metering.
3. Two new judgement cases: too early / after cut-off, and damage (2c).
4. One curveball: OCR outage (2d), with typed correction (C3).
5. Then the yard versions (3).

## 5. Realism tags and open questions
- Penalty amounts, complaint mechanics, the idle-limit rule at Coldharbour: **INVENTED** (logged in ASSUMPTIONS when built).
- Damage acceptance practice (accept with notation vs refuse) varies by terminal and line: I need a source before building it, or we tag it SIMPLIFIED.
- **Your call:** should mistakes ever end a shift early (e.g. three wrong admits of held boxes = sent home)? I'd suggest no: keep it recoverable, as the brief says (§9).
