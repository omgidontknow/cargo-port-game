# Phase 1 playtest feedback, round 2 (owner, 2026-12-13)

Build: `main@5356686`. Each item: what you saw → real-world note (if any) → proposal → when.
**Now** = small/clear fix. **Now (choice)** = fix now, but there's a design choice for you. **Discuss** = bigger design, propose first.

## A. Map (world view)
| # | Observation | Proposal | When |
|---|---|---|---|
| A1 | Map is wide; unused space above/below. Owner: the **whole** map should fit the screen too, so you can watch the whole system. | Re-lay the terminal more compactly: road and lane **lengths stay the same** (travel times stay right) but the roads fold, and the gate and landside move **behind the yard (south)** instead of off to the east. That is also more realistic: the gate is usually on the land side, opposite the quay. The map opens fitted to the screen; a "My area" button zooms to the role's area. Layout is sim geometry, so it needs a soak and regenerated fixtures, and old saves stop replaying. | Now |
| A2 | Can't click entities | Tap a vehicle, stack, crane, gate lane or trouble bay → info pop-up (what it is, what it's doing, why it's waiting). | Now |
| A3 | Vehicle labels appear at some zooms; status not visible | Labels shown above a zoom threshold (that's why they appeared). Add status markers on the map: ⏸ waiting (with reason), ⛔ blocked >2 min (red ring). | Now |
| A4 | Trackpad zoom too sensitive; can zoom/scroll far off the map | Gentler wheel/trackpad zoom; + / − / fit buttons on the map; clamp zoom and pan to the terminal area. | Now |
| A5 | Small text, labels hard to read | Raise the minimum text size (UI and map labels) and scale labels with zoom. | Now |

## B. Screen layout
| # | Observation | Proposal | When |
|---|---|---|---|
| B1 | Role UI squeezed; map dominates; "looking out the window" | In a stint, the **role console becomes the main area** (≈60–65% on desktop) and the map becomes a smaller live overview beside it (tap to enlarge). Phone: console first, map as a collapsible strip. | Now |
| B2 | Truck card not distinct from the decisions list | Stronger card (raised panel, border, header band); decisions list visually quieter (no amber that pulls the eye; ✓/✗ icons only). | Now |
| B3 | Can't select/copy text in the card | Cause: the console redraws several times a second. Redraw only the parts that changed (the card stays still while you read). | Now |

## C. Gate card: clarity
| # | Observation | Real-world note | Proposal | When |
|---|---|---|---|---|
| C1 | "OCR read" unclear; what to compare | Real OCR portals read the **container number** and **ISO size/type**, and usually the **truck plate**; seal numbers are often checked by the clerk from the image rather than read by OCR (practice varies; unverified detail). | Group the camera image with everything read from it: **Box number (OCR)**, **Size/type**, **Seal (from image)**, each "camera says / system says". One "Check against the image" step. | Now |
| C2 | Only the box number can be misread | True in the game today (a simplification). | Allow the size/type and plate reads to be wrong too, and make the seal a read from the image. | Now (choice: how many kinds of misread) |
| C3 | "Fix OCR read from image" fixes it for you | Real remote clerks **type the correction** from the image. | Tap the box number to edit it: on-screen keypad, check digit validates as you type. | Now |
| C4 | "Booking" — how is it found? Green info looks like "valid data", not "exists" | The truck's **pre-advice / appointment** carries the booking number and box number; the gate matches them against the line's booking (COPARN). Vessel/POD matter because of **receiving window**: a box is accepted only between the earliest receiving date (ERD) and the **CY cut-off** for its ship. | Rename to **Booking ref**; the ✓ means "booking found for this box". Show vessel/POD as plain info (not green). Later case: "too early / after cut-off" makes that info matter. | Now (rename); cut-off cases: Discuss |
| C5 | "COPARN" meaningless | — | Show plain words first, the term second, with a tap-for-definition: "No booking from the line *(COPARN)*". Every first use of a term in a shift gets a one-line explanation. | Now |
| C6 | "No appointment" presented differently from "no booking" | — | Make it a check line like the others (VBS appointment ✓/✗). | Now |
| C7 | Seal discrepancy offered when there's no booking | Correct: no booking means no booking seal to compare against. | Seal check shows "can't check: no booking". Reason list: discussed in D2. | Now |
| C8 | Review: "Admitted a problem" sounds like a confession ("admitted" itself is fine) | — | Reword to name the truck and the problem: "Admitted a truck with a customs hold". | Now |

## D. Gate flow and difficulty
| # | Observation | Real-world note | Proposal | When |
|---|---|---|---|---|
| D1 | Lane shows "empty" while the decided truck is still in it, blocked | — | Bug. Lane shows the truck until it physically leaves ("admitted, waiting to move"). | Now |
| D2 | No parking between gate and trouble window, or before the yard: trucks block the gate | Real terminals have **trouble-ticket parking** off the gate lanes, and in-gate admission is metered so the yard isn't overloaded. | Add a trouble parking area (more bays plus a buffer) and a holding lane before the yard. Sim/layout change (soak needed). | Now |
| D3 | Actions feel predetermined; not challenging at low speed | Real gate work is hard because of **volume and time pressure**, ambiguous cases, and judgement when the trouble window is full. | Challenge from: peak bunching (waves of trucks), the trouble window filling up (who do you ticket, who do you refuse?), new cases (damaged box, wrong box for the booking, DG placards, reefer), curveballs (OCR outage → type numbers yourself). Fewer "spot the red cross" decisions. | Discuss |
| D4 | No sense of consequence; slow/wrong decisions don't hurt | Real consequences: a held box let out → customs penalty and line claim; a box admitted under a wrong number → "lost" in the yard and dug out later; long queues → trucks backed onto the public road, haulier complaints, missed appointments. | Show consequences as they happen: a live "impact" feed ("TL16 JNP waited 22 min: missed its next job"), queue length to the public road, turn time vs target. Debrief: what each mistake cost. | Discuss |
| D5 | No sense of port health | — | Small always-visible "terminal health" strip: gate queue, turn time, yard fill, crane waiting. Your role's numbers highlighted. | Discuss (pairs with D4) |
| D6 | Jargon overwhelming at first | — | First shift is a gentle **guided shift**: Plain English on, first few trucks introduced one problem at a time, terms explained on first appearance. Later shifts drop the guidance. (Full onboarding stays Phase 9.) | Now (choice: how guided) |

## E. Dev tools
| # | Observation | Proposal | When |
|---|---|---|---|
| E1 | Want specific cases on demand, and bursts of trucks | Dev menu: "Send truck: [case]" and "Send 5 trucks now". Implemented as sim commands, so saves and replays stay deterministic. | Now |

## F. Yard
| # | Observation | Proposal | When |
|---|---|---|---|
| F1 | Doing nothing clearly builds traffic (good) | Keep. | — |
| F2 | Role UI needs more space | Covered by B1. | Now |

## Suggested order
1. **Batch 1 (now):** A1–A5, B1–B3, C1, C4–C8, D1, D2, E1.
2. **Batch 2 (needs your choices):** C2/C3 (typed correction, more kinds of misread), D6 (guided first shift).
3. **Design proposal for you to approve:** D3–D5 (challenge, consequences, port health). This is the "does my role matter" question, and the biggest lever on fun.
