# Style guide v0 (BACKLOG #6, docs/07 §5)

Draft that goes with the style frame (`demos/styleframe/`). Once the owner approves the frame, the PixiJS renderer
port follows this guide, and every later art change is checked against it.

## View
- **Top-down plan**, north up: the sea at the top, then the quay, the apron, the yard, the gate. World units are metres; the camera only scales and pans (no perspective, no tilt). Same layout as the Canvas site plan today, so nothing in play moves.
- **Height reads by shadow, not projection.** Sun from the north-west, high. Shadow offset = height × (0.32, 0.38): a 2-high stack throws ~2 m, a loaded tractor ~1 m. Cranes throw a fainter, softer shadow (its own layer, 20 % instead of 42 %) so a 50 m crane doesn't black out the lanes under it.

## Palette
| Role | Colour | Note |
|---|---|---|
| Import / export / transhipment / rolled | `#56b4e9` / `#e69f00` / `#cc79a7` / `#7d8a94` | Okabe-Ito, unchanged from the rest of the game (colour-blind safe). Only boxes use them. |
| Hatch covers | `#3c6e47` | Green, never a status colour. |
| Water | `#0d2a3c` → `#174257` near the quay | Two drifting ripple layers. |
| Concrete apron / yard | `#4a5056`, joints every 6 m | Speckle texture, faint stains. |
| Asphalt lanes | `#23282c`, tyre polish `#2d3338` | White edge lines, arrows at 50 %. |
| Markings | White `#e8eae4`; yellow `#f0c83c` for safety lines (hatch-cover landing, zone lines) | |
| STS cranes | Blue `#2f6f9f` (dark `#1d4566`), white machinery house | Each crane keeps its tint band (`CRANE_TINT`) on the house and the boom tip, as on the lanes. |
| Tractors / trucks / reach stackers | Yellow `#f0e442` / white or haulier colour / orange `#d55e00` | As today. |
| Ship | Navy hull `#1f2d3d`, grey deck, white accommodation, red funnel | Funnel colour can become the line's later. |

## Shapes
- Boxes: flat roof, corrugation every 0.55 m, lit north-west edge, dark south-east edge, corner castings. A higher stack is a little brighter.
- Cranes: portal legs and sill beams on the rails with bogies, diagonal bracing, boom as two chords with trolley rails and lattice between (the ground shows through), apex over the portal, machinery house on the backreach, trolley and spreader; a hoisted box draws slightly larger.
- Ship: rounded bow, square transom, forecastle with breakwater, coamings, lashing bridges, accommodation aft.

## Light
- Three states: **Day**, **Dusk** (purple tint 30 %), **Night** (navy tint 62 %). A light pool is an additive soft sprite: masts every 60 m beside the crane rail and the yard, a crane's apron and trolley floods, red aviation lamps on the boom tips, tractor headlights, deck lights aft.
- Later (with the renderer port): the light follows the sim clock (dusk around shift change), not a button.

## Type
- Map labels: Inter/system sans, bold, white with a soft dark halo; they sit above the night tint so they stay readable. Sizes in world metres (3 m), hidden when zoomed far out.

## Motion
- Water drifts all the time, also when paused. Vehicles and cranes move only as the sim does (no extra animation that could lie about state).

## Open questions for the owner
- Crane colour: blue (here) or the light grey of the current map?
- Is night too dark for long play? The tint can be lighter, or only on a toggle.
