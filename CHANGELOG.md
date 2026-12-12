# Changelog

## Unreleased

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
