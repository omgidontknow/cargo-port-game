# Platforms

| | Desktop | Phone |
|---|---|---|
| Role | **The full game.** | Full support for the hands-on rungs; a "check in" mode for the management layers. |
| Input | Mouse, keyboard shortcuts, hover tooltips | Tap, drag to pan, pinch to zoom; tap replaces hover for terms |
| View | Large world view plus side panels (target 1920×1080) | World on top, panel below (portrait); large touch targets |
| Hands-on rungs (STS driver, RTG / reach stacker, gate) | Full | **Full**: playable start to finish |
| Management layers (dispatch, planning, control room, building, business) | Full | **Check in only**: view, pause, adjust plans. Not full parity. |

Rules
- Every screen must at least load and be usable on a phone, for testing.
- All input goes through the action layer (`src/input`), so a control works the same way on any device. A feature needing hover must offer a tap equivalent.
- Browser smoke tests cover desktop (1920×1080) and a phone (iPhone 13 emulation) before merging UI changes.

Note: this replaces the brief's "phone-friendly is a bonus" line (`01_GAME_DESIGN_BRIEF.md` §10). See `decisions.md`, 2026-12-12.
