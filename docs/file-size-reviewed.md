# Files over 500 lines, reviewed

`npm run check` prints a review prompt (it never fails) for any file in `src` over 500 lines that isn't listed here, or that has grown more than 20% since the line count below. A listed file has been looked at and kept whole for the reason given. Update the count when you review it again.

| File | Lines at review | Kept because |
|---|---|---|
| `src/sim/landside.ts` | 594 | One system (trucks, gate, out-gate) with one state machine; splitting would scatter it. Review when the gate grows. |
| `src/sim/sim.ts` | 639 | Split overnight 2026-12-18: what's left is the core (setup, commands, the step, calls, fingerprint). |
| `src/view/consoles.ts` | 675 | One file per console would be cleaner; no bug pressure. Split when step C adds the supervisor console. |
| `src/view/world.ts` | 711 | The map renderer; layers drawn in order. Split by layer when it next grows. |
| `src/view/main.ts` | 883 | Page wiring for every scenario. Candidate for a split by panel; do it with step C's UI work. |
