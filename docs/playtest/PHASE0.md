# Phase 0 playtest note

**Build:** simulation core + debug view. One feeder call at Coldharbour: one STS crane, 5 tractors, a reach-stacker block.

## How to play
Open the playtest link (or `npm run dev`). Pick a scenario and seed, then Play/Pause (Space), Step (0.5 s), +1 min, and speed ×1/×5/×30/×300. Drag to pan, wheel to zoom. Hover underlined terms for a definition. "reservations" shows the space each vehicle has reserved.

## What to try (15+ min)
1. **Default scenario at ×30.** Watch the ship berth, the lashers' delay, then the crane: deck boxes off, hatch cover onto the apron, hold boxes, loads into the hold, hatch cover back, deck loads. Follow one box in the WI list and the COARRI log.
2. **Pause and step** under the crane: a tractor arrives, the box lands, the tractor leaves for a transfer point (TP), a reach stacker takes it.
3. **Crane starvation:** run "one reach stacker" with the same seed. Compare GCR (≈25 vs ≈18) and "crane waiting for tractor".
4. **Hold the crane** for a few minutes and watch tractors queue in order and wait in the pool.
5. Turn on **reservations** and watch junctions: a tractor only enters a junction when it can clear it.

## Expected numbers (seeds 1–3)
| Scenario | GCR | Crane waiting for tractors |
|---|---|---|
| Crane own cycle (test) | ~28.6 | 0 |
| Two reach stackers | ~24.5–25 | ~30 min |
| One reach stacker | ~18 | ~2 h |

## Realism review
- New tags: A-005 to A-016 in `ASSUMPTIONS.md`.
- Invented placeholders: vessel call timings (A-011), owner codes (A-013), soak transhipment loop (test only, A-016).
- Open questions for you: none blocking. Known simplifications are backlog items 1–5.
