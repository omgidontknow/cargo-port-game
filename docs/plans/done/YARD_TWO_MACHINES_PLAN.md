# Two reach stackers in one block (BACKLOG #88), then several blocks (#90)

> Archived 2026-12-29: built. Kept for history; the status line below is as it was when last edited.

Owner, 2026-12-28: "Agreed" to the proposal. Reach stackers (not RTGs); #88 first, then #90.
Status: **built 2026-12-28 on the session branch** (owner: "Approve YM1 to YM4, build #88"). The rules are in `YARD_RULES.md` §YM, with tests. The earned auto-assign switch and dragging orders (#87) are not built yet.

## 1. What the player gets (Act I · 3b, "Yard operator: two reach stackers")
- Block A, bays 01–16, is **one zone with both machines**, RS1 and RS2, and its four transfer points (TPs). You drive both.
- Every vehicle at a TP is a job either machine can do. **You choose who does it**: tap the job, then RS1 or RS2 (or tap the machine on the map); drag a job in a machine's order list to reorder it (this builds #87).
- The machines get in each other's way: they can't work the same bay or the bays next to each other at the same time (§2, YM2). A job that needs the other machine's spot waits, and both the job and the map say so ("waits for RS2").
- The Act: a quiet start, a feeder being worked (the crane is king), then a truck wave. The radio warns before the wave, as in Act I · 3.
- Debrief: crane waits (the #66 tile, by cause), truck turn times, rehandles, each machine's busy and idle time, and the minutes lost to "in the way".
- Earned later: an **auto-assign** switch (the rule in YM3), on per machine, overridable job by job.

## 2. Rule changes (for the owner to approve)
Replaces **Y2.1** ("one reach stacker per zone") for zones set up with two machines. Every other rule stays (Y2.2's order key, Y2.3's take/give/shift, Y2.4's stack choice, Y3, Y4, Y5).

- **YM1 A zone can have two reach stackers.** Both work all its bays and all its TPs. A job at a TP belongs to the zone, not to a machine, until a machine is given it. SIMPLIFIED.
- **YM2 In the way.** Two machines never work the same bay or neighbouring bays at the same time. The one that arrives second waits (or, if idle, backs off to its side). INVENTED (the 1-bay gap; real reach stackers drive round each other but need clear space to lift, so some separation is real; the exact rule is ours).
- **YM3 Automatic assignment** (the other scenarios, and the earned auto-assign switch): when a machine is free, it takes the next job by Y2.2's key among the jobs not yet given to a machine; on a tie, the job nearer to it. It never takes a job the player gave the other machine. SIMPLIFIED.
- **YM4 Orders stay with the machine they were given to** (until you move them or cancel them). Y2.5's checks run per machine.

Tests as for the frozen rules: each of YM1–YM4 gets a test in `tests/yard-rules.test.ts` with a check that must fail if the rule is broken.

## 3. The §7 checklist (00_AGENCY_AND_FUN)
1. **Pillars:** flow under pressure and the crane is king; the player's choices visibly change it.
2. **Decisions and trade-offs:** which machine takes which job (the nearer one, or keep one free for the crane's next box?); which job first (crane or truck); when to tidy up with one machine while the other serves. More than one good answer.
3. **On the map:** tap a TP or vehicle, then a machine, on the map; the console mirrors it.
4. **Soft information:** the wave forecast is a guess; the crane's next loads come from the planner's forecast.
5. **Seeing it go wrong:** crane waits tile, "waits for RS2" on the map and in the job list, a growing gate queue.
6. **Tracing:** the debrief names the jobs that waited longest and why (in the way, the other machine busy, a buried box).
7. **Automation:** YM3 is rule-based, can be switched per machine, overridden per job, and is imperfect (it doesn't look ahead to the wave).
8. **Decision density:** two machines roughly double it compared with Act I · 3; fast-forward stays for the quiet start.
9. **Calm to pressure:** quiet, then the ship, then the wave.
10. **Realism:** two reach stackers sharing a block: plausible at small terminals (unverified; flagged in ASSUMPTIONS). YM2 is INVENTED.
11. **Polish:** the machines must never overlap or drive through each other; YM2 also covers their driving, not only their lifting.

## 4. Build steps
- **B1 Sim:** a layout option for a zone with two machines; both machines bounded by the whole zone; YM2 in the machines' movement and lifts; YM3 for the automatic machine; orders and checks per machine (YM4). Invariant: two machines never within the gap.
- **B2 Console:** one job list for the zone, each job with RS1 / RS2 buttons and "waits for …"; both machines' order lists, drag to reorder (#87); tap on the map.
- **B3 Act I · 3b:** scenario, brief, debrief lines, radio wave warning.
- **B4 Checks:** the YM tests (with must-fail checks), invariants, a soak scenario with two machines per zone under the fuzzing bot, browser smoke on desktop and phone.

Then **#90**: the same rules over two blocks on the two-berth Coldharbour, the computer driving the machines, the player as yard supervisor (which block a ship's boxes go to; moving a machine across). Its own plan, after #88 is played.
