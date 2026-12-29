# Plan: tractor queue between the quay crane and the yard (owner idea, 2026-12-14)

> Archived 2026-12-29: built. Kept for history; the status line below is as it was when last edited.

**Status: built (owner said go, 2026-12-14).** As built, the queue sits at the east end of the crane lane, not on the yard road: the yard road has only 17 m before TP1. The crane lane is used only by crane-bound tractors, so queuing there doesn't block other traffic.

## Today
Discharge: the crane holds the box over the tractor until a transfer point (TP) in the yard is free ("waiting for yard (no free transfer point)"). A busy yard stops the crane at once.

## Realism (A-033, SIMPLIFIED)
- Real terminals don't make the quay crane wait for a specific yard slot. The terminal operating system (TOS) gives the box a yard position, and the tractor drives off and queues at the block. Queuing tractors is normal.
- Research models of the quay–yard interface give both the stack and the quay crane buffer lanes where vehicles wait. A buffer between quay and yard is described as decoupling the two. These are search leads, not yet read in full, so treat them as unverified: [core.ac.uk 48624641](https://core.ac.uk/download/48624641.pdf) and [US patent 6652211](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/6652211).
- The size and position of the queue at Coldharbour are INVENTED. That the crane waits once the queue is full is SIMPLIFIED: in reality it waits once tractors run out.

## Design
- **Layout:** a yard queue of 4 tractor stands on the yard road, just before block A's TPs (after the east connector). It is drawn in the site plan and in the schematic, with true lengths.
- **Sim:**
  - When the crane lands a box, the tractor needs either a free TP or a free queue stand. The crane waits only when both are full ("yard queue full").
  - Tractors in the queue move up in arrival order. Each takes the first TP that frees in its zone, and the RS can't serve a tractor until it reaches a TP.
- **Yard console:** queued tractors are listed under the jobs as "in the yard queue (2nd)". A job can't be picked until its tractor reaches a TP.
- **Signals:**
  - a map badge on the queue (count, amber at 3, red when full);
  - a radio call when the queue fills;
  - a health strip line for the queue length.

## §7 checklist
1. **Pillars:** consequences you can see; calm to pressure; real operations.
2. **Decision:**
   - The yard player still picks the order. Clearing TPs fast now drains a visible queue instead of saving the crane straight away.
   - Housekeeping now has a real cost: the queue grows while you dig.
   - There is more than one good answer: dig now while the queue is short, or serve vehicles first.
3. **On the map:** the queue is a place on the map, with a badge. Taps work as for other vehicles.
4. **Soft information:** how long the queue will last depends on the crane's next moves, which the next-loads strip shows.
5. **Seeing it go wrong:** the queue grows (badge, radio), then the crane stops (existing signal).
6. **Tracing it back:** a crane stop caused by a full queue is traced as "yard queue full" in the debrief's time losses. Queue time is listed per tractor.
7. **Automation:** none new. Tractors queue in order, as now.
8. **Decision density:** the yard player stays busy for longer at a steadier rate. The crane no longer drops to zero at the first full TP.
9. **Calm to pressure:** the queue builds slowly, and the wave makes it peak.
10. **Realistic:** yes, as above. The size and position are invented.
11. **Polish:**
    - The queue stands must never block the through road.
    - Tractors move up without overlapping.
    - The soak runs (20 seeds × 7 days) and the stuck/deadlock checks must stay clean.
    - The schematic length test must be updated.

## Risk
- This is a traffic change, so a deadlock is possible: a full queue plus a tractor that needs to pass through it to reach the pool. The queue stands sit beside the road, not on it, so tractors can pass.
- Bots and fixtures are retuned, and the scores move.
