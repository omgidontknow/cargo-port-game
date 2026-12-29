# Impact proposal part 2: radio, map signals, health strip, waves

> Archived 2026-12-29: built. Kept for history; the status line below is as it was when last edited.

> Status: built (owner said "go", 2026-12-14). Parent: `IMPACT_PROPOSAL.md` §1c, §2a, §2b.
> Lesson from the shelved crane demo (decisions 2026-12-14): being busy isn't fun by itself. Every call and signal must point at a decision the player can make.

## What gets built
1. **Radio calls** (sim, headless, deterministic). Short in-world calls with a speaker, a level (good / info / warn / bad) and a place on the map. Each has a "go there" tap that pans the map to it.
   - Crane waiting 45 s ("STS1: stood here waiting on a tractor"); 3 min (bad).
   - Rhythm: 10 / 20 / 30 crane moves in a row without a real wait ("good"). Pillar P11.
   - Vehicle waiting at a transfer point for the reach stacker: tractor 90 s; truck 4 min / 10 min (haulier voice). In the yard stint, calls about the player's zone say so.
   - Gate queue spilling onto the public road, and backing up badly.
   - Trouble window full with trucks waiting.
   - A truck 35 min on the terminal (haulier).
   - Planner heads-up 5 min before a truck wave.
   - Each call has a cooldown, so the radio never spams.
2. **Map signals** (both views, screen-sized badges): wait timer over a waiting crane; timer over a vehicle waiting at a transfer point; "N outside" at the public road when the queue spills; "full, N waiting" at the trouble window. Amber, then red.
3. **Health strip** (console): gate queue, truck turn time, crane waiting, vehicles waiting at transfer points, yard fill. Each with a number and a sparkline of the last 30 game minutes, sampled each game minute by the sim. The role's own gauges are highlighted.
4. **Waves** (yard stint): a truck peak (×2.2 arrivals for 15 min) lands while the crane works. Serve the crane's tractors (moves/h) or the trucks (turn time)? Both are fair; each costs a different grade. The planner calls it 5 min ahead.

## Not in this part
Story debrief timeline (2c), gate as flow (part 3), sound (P11; later with the renderer work).

## §7 checklist
1. Pillars: P1 (the system can't wait), P3 (see the bottleneck), P4 (calm then chaos: the wave), P8 (stories), P11 (rhythm calls), "attention is the scarce resource".
2. Decisions: which waiting client the reach stacker serves first (crane tractors vs trucks during the wave); what to tidy before the wave. More than one good answer: each choice costs a different grade.
3. On the map: signals are on the map; radio "go there" jumps the map. The radio panel is a list, but as a pointer to the map, not the place you play.
4. Soft information: the planner's heads-up is a forecast (the wave's size is approximate).
5. See it going wrong: timers turn amber then red; the health strip trends.
6. Trace back: the yard's causal traces (part 1) stay; radio calls are timestamped.
7. Automation: none added.
8. Decision density: the wave raises it mid-stint; before it, the quiet spell is the time to tidy.
9. Calm to pressure: the wave comes about 20 min into the 60 min stint.
10. Realism: truck appointment slots are REAL (VBS, domain §8.1 [21]), so a planner can see a peak coming. Tidying in quiet periods is REAL (housekeeping, domain [19]). Yard congestion → gate queues → idle-truck fines is REAL as a chain (domain §11). Gate queues spilling onto public roads: widely reported, but not sourced in our docs: **unverified**. Thresholds, wording, the wave's size and timing are INVENTED (A-031).
11. Polish: badges are screen-sized and drawn after vehicles; nothing moves vehicles.
