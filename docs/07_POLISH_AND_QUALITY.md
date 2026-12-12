# 07 — Polish & Quality Bar

The game must **look fantastic** and **never visibly break**: no vehicles driving through each other, no gridlock, no stuck agents, no teleporting boxes. This document changes how the game is built, not just how it's finished. It overrides anything looser elsewhere in the pack.

## 1. Lessons from the earlier prototype (Stack-Overflow-Game repo)
The earlier build used free-driving vehicles (car-following, merging, overtaking) with a fallback that lets a vehicle stuck for ~25 minutes become a "ghost" and pass through others, plus a gridlock watchdog. Its own test kit measured a steady low rate of overlapping vehicle pairs. **That approach can't reach the quality bar:** when agents negotiate space locally, rare deadlocks are inevitable, and every fallback is a visible bug.

Keep from it: the harbour/tug/VTS rules in its `DECISIONS.md` (they're carefully researched), the headless multi-seed test kit idea, and the yard-planning lessons.

## 2. Traffic: correct by construction, not by recovery
Real automated terminals don't let AGVs "drive and hope"; their traffic control **reserves space ahead of each vehicle**. Do the same for every vehicle, manned or not — it's realistic *and* bug-proof.

1. **Lane graph only.** Vehicles never leave the graph. Lanes are directed; junctions are explicit nodes. No free steering.
2. **Segment/zone reservation (block signalling).** The network is cut into cells (lane segments, junction boxes, interchange slots, crane-lane spots). A vehicle may only enter a cell it has reserved; it reserves the next cells before moving and releases them behind it. Two vehicles can never occupy one cell, so **overlap is impossible**, not merely unlikely.
3. **Deadlock prevention, not detection.**
   - Junctions are reserved *through* (entry + exit cell together) — the "yellow box" rule, enforced.
   - Lay out one-way loops so the wait-for graph can't form cycles; where cycles are possible (e.g. bidirectional block lanes), use **capacity limits** (a zone admits at most N−1 vehicles for N cells) or a banker's-style admission check.
   - Every destination (crane spot, block interchange) has a **holding area** upstream; vehicles wait there, not in the through-lane.
   - Dispatch only sends a vehicle when its destination can accept it (or a holding slot is free).
4. **No ghosting, no teleporting, no watchdogs that cheat.** A watchdog may *detect and log* a deadlock in development and fail the test; it may never resolve it by breaking physics.
5. **Smooth motion is a view concern.** The sim moves vehicles along centre-lines with simple speed/acceleration; the renderer interpolates between ticks and draws vehicles following splined lane geometry, with turn rates and body orientation that look right.

Same principle for cranes (rail positions reserved, minimum separation enforced in the sim), ships and tugs (channel/basin as reserved zones — the old one-movement-at-a-time rule is a valid version of this).

## 3. Invariants (checked every tick in tests, and in dev builds)
- No two vehicles share a cell; no two bodies' footprints overlap (geometric double-check).
- Every container exists in exactly one place (slot, spreader, chassis, ship slot). Count is conserved.
- No stack violates physical rules (size compatibility, height, floating boxes).
- Every agent with work makes progress within a bound (e.g. no tractor waits > X min without a logged reason that is a real-world reason: crane busy, hold, wind stop).
- No negative money, no NaN positions, no entity outside the world.
A violated invariant **fails the build**.

## 4. Test regime
- **Soak**: 20+ seeds × 7 game-days headless on every significant change; zero invariant violations, zero deadlocks.
- **Stress**: peak scenarios (bunching ships, gate rush, full yard 90%, breakdowns) — the system may get slow and congested (realistic!) but never broken.
- **Fuzz**: random legal player commands at high rate.
- **Visual regression**: Playwright screenshots of fixed seeds/times compared against approved images.
- **Performance budget**: 60 fps at 1920×1080 with the busiest scenario on a mid-range laptop; sim ×300 headless.
- **Bug bar**: no phase is "done" with a known visible glitch. Fix or cut the feature.

## 5. Visual quality
- **Art direction first.** Before Phase 3, produce a *style frame*: one fully polished screenshot-quality scene (a berth with a ship being worked, part of the yard, a few trucks) and a matching TOS panel. Agree it with me; everything after must match it.
- A written **style guide**: palette (with status colours that pass colour-blind checks), line weights, shadow direction, scale (metres → pixels per zoom level), typography, icon set, animation timings.
- **Renderer**: move to WebGL via **PixiJS** (or equivalent) for the world view: batched sprites, smooth zoom, soft shadows, day/night and weather lighting, water and wake effects. DOM for TOS panels.
- **Assets**: consistent vector-drawn sprites (SVG → texture atlas) at several zoom-level details (LOD): at close zoom, twistlocks, spreaders, lashing; at far zoom, clean blocks and flow lines.
- **Motion polish**: eased crane trolley/hoist moves with slight sway settle, spreader landing, container corrugation and livery by line, truck indicators at turns, headlights at night.
- **Juice with restraint**: subtle UI transitions, satisfying sounds for twistlock/landing, KPI ticks — never noise that hides information.

## 6. Process changes
- **Vertical slice** at Phase 3: one small terminal at near-final visual and execution quality *before* widening scope. Later phases add breadth at the same quality.
- Each phase's definition of done adds: invariant suite green, soak green, visual review against the style frame, performance budget met.
- Use **TypeScript** — the type checker catches a class of bugs that plain JS lets through at this size.
