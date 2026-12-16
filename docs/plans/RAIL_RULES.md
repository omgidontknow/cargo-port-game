# Rail rules: how quay cranes share one rail

> Step R1 of `docs/plans/RAIL_REWORK_PLAN.md`. Owner to read and answer §6 before any code.
> These rules replace everything the sim's rail code does today, and the forecast plays exactly the same rules.

## 1. Words used here
- **Rail**: the crane track along the quay, about 20–395 m. Every crane is a point on it: its centre (`x`).
- **Gap**: 20 m between crane centres, never less (REAL: legs and booms can't overlap; anti-collision systems hold the distance).
- **Position**: one hatch section of the ship: a 40 ft bay, or two 20 ft bays under one hatch cover (e.g. "25·27"). A crane works a position from anywhere inside its few metres.
- **Next position**: the position of the crane's next job in its queue.
- A crane's **state** is exactly one of:
  - **Working**: at a position, with jobs left there. It is lifting, or waiting for a tractor at that position.
  - **Free**: not working a position. It is idle, between positions, or waiting on the rail.
  - **Moving**: gantrying to a spot it has been granted.
  - **Can't move**: broken down, held by you, or not on the quay yet.

## 2. The rules

**Rule 1: Never pass, never too close.**
Cranes keep their order on the rail and never come within the gap of each other. This holds at every moment, mid-move included. The rail code enforces it directly and nothing may override it. (REAL)

**Rule 2: A crane with work asks for its stretch.**
When a crane is free and has a next position, it asks for its stretch: from where it stands to that position. The request carries a time: when it first asked. That time stays fixed until the crane starts working the position. Being moved aside doesn't reset it; neither does a re-split that changes its next position, or any other crane's event. If its queue empties, the request ends.

**Rule 3: Oldest request goes first.**
The oldest request is granted as soon as the cranes in its way are free.
- Cranes in its stretch, and those beyond them on the same side, are told to **move aside** just far enough: a gap apart, towards the rail end.
- Once granted, nobody else may enter that stretch until the crane is working its position.
- Newer requests are granted only if they need nothing the older ones need. They may use the rest of the rail freely.

(SIMPLIFIED: real berths sort this out by radio, the crane supervisor and the terminal system's work sequence. "First come, first served" is a stand-in you can learn and plan around.)

**Rule 4: A working crane finishes its position first.**
A crane in the way that is working its position finishes all its jobs there, then moves aside. Its turn is the position, not one box, so two cranes can't swap after every box. (REAL in spirit: a crane doesn't leave a hatch half done to let a neighbour by, partly because the hatch cover has to be back on.) See §6, question 1.

**Rule 5: A crane that can't move is an obstacle.**
A broken-down, held or not-yet-arrived crane stays where it is.
- A request that needs it to move waits, and says so: "waiting for STS2: broken down".
- A waiting request like that doesn't block anyone else. Other cranes may use any rail it doesn't need.
- When the obstacle clears, that request keeps its original time, so it is usually first.

**Rule 6: Moving aside is not a request.**
A crane moving aside doesn't ask for rail of its own and doesn't hold anyone up. If the request it moved for is granted and that crane starts working, the move-aside ends where it stands. If the moved crane has work, it then asks for its own stretch with the time it first asked (rule 2).

**Rule 7: Convoy (an extra, not a rule others depend on).**
A crane may set off behind a neighbour already moving the same way, held a gap behind it. It closes up only when that neighbour has stopped. Switching convoys off changes timing only, never who gets a turn.

## 3. The promise these rules make
- **Safety:** rule 1 holds every tick, whatever the player does (bays moved anywhere, any order, breakdowns, holds, cranes joining).
- **Everyone gets a turn:** if no crane is broken, held or absent, every request is granted. The wait is at most each older request's work: the positions the cranes in the way are finishing (rule 4) plus the moves aside. No crane can be starved, because its time never resets (rule 2) and older requests always go first (rule 3).
- **Waits are honest:** every wait names its cause, a crane and why, and the forecast plays the same rules, so the lanes show it before it happens.

## 4. The bugs we've had, under these rules
| Soak failure | What happened | Rule that prevents it |
|---|---|---|
| Two cranes waiting on each other after a bay moved (soak-cranes 4) | Each waited for the other to move first | 3: one request is oldest and goes; the other crane moves aside |
| Three-crane inversion (soak-cranes 8) | Outer cranes each needed a bay beyond the middle one | 3 + 4: the oldest goes, the middle one moves aside when free |
| Crane due to break down never moved aside (soak-fixed 10) | It was treated as not free | §1 states: a crane is free until it actually breaks down |
| Pushed aside before it asked, then starved for 3 h (soak-cranes 10) | Its wait time kept resetting; neighbours kept winning | 2: the time is set when it is first in need, and kept |
| Stale move-aside blocked a crane's own request | It kept moving aside for a claim already served | 6: a move-aside ends when the claim is served |
| An idle crane with an old wait time blocked others | Its wait time outlived its work | 2: the request ends when the queue empties |
| False stall: cranes broken or not yet arrived | The check didn't know they can't move | 5: obstacles are real waits; the check uses the same states |

## 5. What the player sees (unchanged, now always true)
- On the quay: cranes moving aside, labelled "moving aside for STS3".
- On the lanes: "waits STSn" blocks, with the reason in the tip.
- In the radio: a crane waiting long on a broken neighbour says so.
- Drag a bay: the preview shows the rail waits that order causes, by these same rules.

## 6. Questions for the owner
1. **How long is a working crane's turn (rule 4)?**
   - (a) Finish the whole position, both 20 ft bays and the hatch cover. This is today's behaviour and the most realistic. One crane can wait up to an hour or so behind a big position.
   - (b) Finish the current 20/40 ft bay only. Shorter waits, but a 20 ft pair can be split between visits.
   - Recommend (a).
2. **Who goes first (rule 3)?**
   - (a) Oldest request.
   - (b) The long crane (the one that sets the ship's finish) always goes first, as a crane supervisor would favour the critical crane.
   - Recommend (a) now and (b) as a supervisor setting in step C. Then "who gets the rail" becomes a decision you can make, not a hidden rule.
3. **How far does a crane move aside (rule 3)?**
   - (a) Just a gap clear of the stretch.
   - (b) Further, e.g. to its own next position if that's on the way.
   - Recommend (a) plus (b) when it's on the way. That's free time saved, and real drivers would do it.
4. **Convoys (rule 7):** keep them as an extra (recommended), or drop them for good?
