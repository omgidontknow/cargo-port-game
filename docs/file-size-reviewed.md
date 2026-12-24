# Files over 500 lines, reviewed

`npm run check` prints a review prompt (it never fails) for any file in `src` over 500 lines that isn't listed here, or that has grown more than 20% since the line count below. A listed file has been looked at and kept whole for the reason given. Update the count when you review it again.

| File | Lines at review | Kept because |
|---|---|---|
| `src/sim/landside.ts` | 594 | One system (trucks, gate, out-gate) with one state machine; splitting would scatter it. Review when the gate grows. |
| `src/sim/sim.ts` | 1060 | Split overnight 2026-12-18: what's left is the core (setup, commands, the step, calls, fingerprint). Reviewed 2026-12-23 (C6) and 2026-12-24 (D3: the berth pointer, its getters, two-berth setup and hand-overs). Next split, before D5: the per-berth state and getters (`BerthSup`, `inBerth`) into `sim/berths.ts`, and the step C event state and its commands into their own file. |
| `src/sim/systems/tractors.ts` | 503 | Reviewed 2026-12-24 (D3): one system (dispatch, pooled and fixed, the yard queue), split per berth into dispatchStopped / dispatchAssign; cohesive. Split the fixed-mode plan out if it grows. |
| `src/view/world.ts` | 711 | The map renderer; layers drawn in order. Split by layer when it next grows. |
| `src/view/main.ts` | 763 | Split 2026-12-21 (C3): consoles into `gate.ts` / `yard.ts` / `fmt.ts`; panel tables, safe DOM writes, dev menu and sheets into their own files. What's left is the page wiring (actions, lifecycle, the panel's render). |
| `src/sim/quay/cards.ts` | 511 | The supervisor's calls: one raise/stale/apply set per kind, read side by side. Split by kind when it next grows. |
| `src/sim/quay/forecast.ts` | 523 | One stepping forecast loop (rail, yard feed, holds); splitting the loop would hide the order it steps in. |
| `src/sim/systems/shipPlan.ts` | 579 | The ship's work plan and its events (splits, late box, restow, lashing hold). Split the events out when the next one is added. |
