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
| 22 | Yard | Rethink showing heavy/medium/light (H/M/L) for ship loads: heavy-first only holds within a bay, so the classes alone may not help the player. Note: the "Crane's next loads" strip already follows the crane's real sequence, bay by bay (heavier boxes low in each bay, so the classes restart within each bay); the question is whether the classes are worth showing at all, and how (e.g. per bay). |
| 23 | UI | Move the terminal health strip into the terminal (map) display; today it sits low in the role panel and is often out of view. |

## Closed (most recent first)
