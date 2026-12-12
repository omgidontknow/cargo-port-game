# Changelog

## Unreleased

### Foundations (before Phase 1)
- Game loop with a command log; saves = scenario + seed + commands, replayed. Schema v1 with a migration chain.
- Auto-save to localStorage (every 30 s and on tab hide); JSON export/import; resume on load.
- Input → action layer: buttons, keyboard and touch (drag pan, pinch zoom) trigger the same actions.
- Dev menu (`?dev=1`): jump to rung (stubs), preset fixtures, time 1/4/16× + step, grant stubs, overlays (paths, reservations, vehicle states), copy state. Invariants every tick in dev mode.
- Phone layout (world on top, panel below, large buttons).
- Headless harness: 3 scenarios × 3 seeds × 8 h with invariants every tick, in `npm run check`.
- CI: checks on every push; Pages deploys main plus per-branch previews at `/preview/<slug>/`.
- Docs: CLAUDE.md rewritten (lasting rules); new platforms, testing, decisions and progress docs; brief §10 points to platforms.md.

### Phase 0: simulation core + debug view
- Headless deterministic sim (seeded RNG, 0.5 s fixed tick, commands only): clock, events, ISO 6346 containers with check digits.
- Lane graph with block-signalling space reservation: tractors cannot overlap or gridlock by construction; junctions reserved through; holding area keeps tractors in crane order.
- One berth, STS crane cycle from real motions (gantry, trolley, hoist, spotting, twistlocks), hatch covers to the apron, deck/hold order per bay.
- Reach-stacker block (A-01..16, 3 rows, 4/4/3 tiers), digging/rehandles, two-zone or one-machine yard.
- Feeder call lifecycle: approach, all fast, unlashing, work, lashing, departure; MOVINS/COPRAR and COARRI events.
- KPIs: GCR, BMPH, crane waiting for tractors/yard, rehandles, reach stacker utilisation.
- Debug view: world, WI list, tractors, reach stackers, event log, term hovers, play/pause/step/speeds, hold-crane command.
- Tests: ISO 6346, RNG, traffic stress, crane own cycle 25–35/h, starvation, determinism, fuzz; soak 20 seeds × 7 days + stress, invariants every tick.
- GitHub Pages workflow for playtest builds from `main`.
- Docs: hybrid git workflow (session branch → `main` when checks pass; tag playtest builds).
- Docs: storage (terminal) vs demurrage/detention (line) fixed in domain §8.4 and economy spec.
- Docs: Marine Insight [18] claims tagged "secondary source, verify"; original sources added where found.
- Docs: Phase 0 now uses two reach stackers by default, a one-reach-stacker starvation scenario, and tests the STS cycle with instant supply.
- ASSUMPTIONS: A-001 to A-004 (reach stacker rate, MHCs, storage vs demurrage, secondary sources).
- Project set up: design docs, working agreement, empty assumptions log and backlog.
