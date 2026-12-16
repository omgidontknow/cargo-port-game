# Backlog

Numbered. "backlog: …" adds an item; "do N" builds item N.

## Open

| # | Area | Item |
|---|---|---|
| 1 | Quay | Several tractor lanes under the STS portal; crane picks the lane with the right box (A-010). |
| 2 | Quay | Flexible sequence: swap within a category when a tractor is late (A-010). |
| 3 | STS | Combined trolley/hoist motion and sway settle (A-007). |
| 4 | Boxes | 20' boxes, 20' bays, twin lifts, high-cube heights (A-012). |
| 5 | Ship | Lashing/unlashing and cone handling as visible work (A-008, A-011). |
| 6 | View | PixiJS world renderer + style frame (docs/07 §5) before Phase 3. Site plan (aerial) and schematic views exist (Canvas 2D); keep both when moving renderer. |
| 7 | Balance | Default scenario: crane waits ~30 min/call for tractors with 5 tractors; review tractor count once dispatch is manual (Phase 2). |
| 8 | Saves | Snapshot + replay-tail saves when careers get long or sim changes break old saves (decisions 2026-12-12). |
| 9 | Phone | Phone camera: sensible default zoom/follow on small screens (with backlog #6). |
| 10 | Yard | Dual moves: drop an export and collect an import on one truck visit. |
| 11 | Yard | Reefers (plugs) and dangerous goods (IMDG segregation) in the block. |
| 12 | Gate | More out-gate lanes; gate opening hours and time-of-day truck peaks (A-017, A-018). |
| 13 | Gate | Terminal hold realism: storage charges past free time, paid online before the visit (A-018). |
| 14 | Gate | Imports become available the shift after discharge, not at once (A-018). |
| 15 | Yard | Housekeeping (pre-marshalling) moves planned between peaks. |
| 16 | Release | Before v1.0: hide or remove the dev menu (on by default for playtesting). |
| 17 | Gate | Show the OCR's overall confidence on the card (e.g. "OCR confidence 62%") from the simulated per-character scores (A-028); later, as earned automation, highlight the low-confidence characters in the image. |
| 18 | Gate | More photo-realistic camera photos: composite free-licence (CC0) textures (corrugated steel, rust, grime) into the drawn door, no real-company logos; number and lock-bar positions stay from the sim so misreads still match. Needs one image host (e.g. ambientcg.com) allowed in the environment network settings, or owner-supplied text-free images. |
| 19 | Fun | Revisit the "Feed the crane" demo (shelved 2026-12-14, not fun yet). Restore with `git checkout ff2633f -- demos tests/demo-feed.test.ts` plus its vite/tsconfig entries. Tried: v1 free tractors (no real choices), v2 tractor shortage + dual cycling + long crane (waiting, boring), v3 8 tractors waiting on orders + import block choice + medals (busy, still not fun). Next ideas to test: fewer, bigger decisions under pressure; mix in other jobs competing for attention (gate, yard faults); direct control of one machine. See decisions 2026-12-14. |
| 20 | Gate | C2 (parked 2026-12-14, owner: close to "not fun"): more kinds of OCR misread (size/type, plate, seal read from the photo). Today only the box number can be misread. |
| 21 | Yard | Drag queued reach stacker orders to reorder them (mouse and touch, same action), instead of ▲▼ one step at a time. |
| 22 | Yard | ✅ Built 2026-12-16: a line under the next loads ("any box of its class for this ship: H 8 on top · 5 buried") and, on a picked export collect, "Why this box?" (any box of the class until the tractor is sent, then the booked one). Green edge on the block plan removed (owner: too much noise). Was: Loads ahead: make it plain that the "Crane's next loads" strip asks for any eligible box (right weight class, ship and port), not one named box. Owner (2026-12-16): the strip isn't useless after all, "I hadn't realised the load queue would accept any eligible box"; earlier: "basically useless". So keep the strip and teach the rule instead: e.g. a line on the strip ("any H for Rotterdam will do"), and on the block plan mark the boxes that would serve the next loads now (on top first), red when every eligible box is buried. Dropping the strip is off. Open: does a real terminal pre-plan a specific box per slot or pick any of the class at dispatch? The sim does the latter (#25). |
| 23 | UI | ✅ Built 2026-12-15: terminal bar over the map (health, KPIs and Vessel merged). Was: move the terminal health strip into the terminal (map) display; today it sits low in the role panel and is often out of view. |
| 24 | Yard | ✅ Built 2026-12-16: DROP / COLLECT tags (green / yellow), 🚜 for terminal tractors, flow as a small square. Was: TP jobs: make drop vs collect readable at a glance. Style drop-offs alike (imports and exports) and collects alike, instead of the current import/export colouring; flow stays as secondary detail (owner, 2026-12-15). Also give terminal tractors an icon, as road trucks have 🚚 (owner). |
| 25 | Yard | Export collects: let the yard give any box of the load's weight class (and ship/port), not only the one the computer named, e.g. an H already on top instead of a buried H. Real terminals do this as a planner's swap within the category, not the machine driver's free choice (unverified detail): tag SIMPLIFIED. Links with #22 (owner, 2026-12-15). |
| 26 | Quay | ⏸ Built 2026-12-16 but switched off (`CONVOY = false` in sim.ts, owner: option B) until the forecast models the yard feed limit (#37); with it on, the honesty gate failed (end-of-ship timing moved onto the yard bottleneck). Built: a crane may follow a neighbour on its way to a bay in the same direction, held back a gap behind it (Sim.canFollow). Was: Cranes travel in convoy: a crane may follow a neighbour moving the same way, keeping the gap as they go (REAL: anti-collision sensors keep the distance), instead of waiting until the neighbour's whole trip is over. Today each move books its whole stretch of rail first, so a crane following another sets off only when the first has arrived (SIMPLIFIED, A-035; owner noticed in the soak scenarios, 2026-12-16). Touches crane movement: needs a full soak. |
| 27 | Quay | ✅ Superseded 2026-12-16 by "move wherever": any untouched bay goes to any crane, at any point in its order (or reordered in its own lane); the lanes show the waits and the cost. Moving a whole block at once is no longer needed. |
| 28 | Quay | Crane lanes: drag a started bay (owner: yes, with its time cost shown). Its remaining moves go to the neighbour once the current lift ends; the handover costs time (the crane in hand finishes its lift, the other gantries in, hatch/lashing state carried over), shown in the drag preview. Sim + soak; source how terminals split a bay (e.g. deck by one crane, hold by another). |
| 29 | Quay | Crane lanes: let the player plan the bays a joining crane takes (today the supervisor's dotted plan). |
| 30 | Quay | Gang shifts, calls and cost: "STS2 runs ~25 min into next shift, gang orders close 20:00" (order a gang / overtime if the port allows / move bays), each option previewed; a Labour tile (gang shifts, idle gang hours); a debrief line. Numbers to source (A-037). |
| 31 | Quay | Pooled labour gangs (shift manager stage): one gang row for the quay ("gangs working 3 → 2 → 1", "after 22:00: 1 gang needed"), free gangs move to another crane or ship. Source whether gangs move between cranes mid-shift. |
| 32 | Words | ✅ Built 2026-12-16: the tractor dispatch mode is called "fixed tractors" in the game (code renamed too: `fixed`). |
| 33 | View | ✅ Built 2026-12-16: Watch view (Menu, or `?watch=1`): crane lanes read only and any reach stacker's yard panel (tabs RS1–RS4), live. |
| 34 | Quay | ✅ Superseded 2026-12-16: bays next to the working bay can move; the cranes wait on the rail and the lanes show the wait. |
| 35 | Quay | ✅ Built 2026-12-16: the split tries each cut one bay either way and each crane east to west, and keeps the best forecast (rail waits counted) if it saves 5 min. Was: The berth supervisor's split ignores rail waits: on Three-crane it can leave a crane waiting ~1.5 h for its neighbour (STS2 behind STS3 on bays next to each other). The forecast already counts the wait; make the split engine count it too (or order each crane's bays to avoid it). Found 2026-12-16. |
| 36 | Quay | ✅ Built 2026-12-16: the joining crane takes its share; your split otherwise stays; the radio says so. Was: With your split (after you move a bay), a crane that joins later gets no bays until you give it some or hand back; the supervisor only suggests. Consider: the supervisor hands the joining crane its share anyway and says so, or a radio call asks you. Found 2026-12-16. |
| 37 | Quay | Forecast knows the yard feed limit (option A, owner 2026-12-16): near the end of a ship the remaining exports can all sit in one yard zone with one transfer point, so cranes crawl at the yard's pace; the forecast doesn't see it (20–35 min out on those runs). Teach it (and say so on the lanes: "remaining H loads all from block A, one TP"), then switch back on convoys (#26) and the fixed-tractor fairness fix (`FAIR_FIXED`: serve the crane with fewest tractors on its work first; without it the end crane starved 22 min on a shared TP). Both are built, off until then. |
| 38 | Yard | Move "Why this box?" from a per-job explanation to a rule stated once, next to / below the next-loads strip (owner, 2026-12-16): say when in the logic the individual box gets chosen, e.g. "Any box of the class will do until a tractor is sent; then the yard system books one box to it (fewest on top, nearest free TP, least busy machine), and only that box will do." Drop the note under a picked job. |

## Closed (most recent first)
