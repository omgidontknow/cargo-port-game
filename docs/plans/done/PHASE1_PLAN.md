# Phase 1 plan: Act I stints (Gate clerk, Yard operator)

> Archived 2026-12-29: built. Kept for history; the status line below is as it was when last edited.

Source: `05_BUILD_PLAN.md` Phase 1, brief §3 Act I, domain §7–8. **Status: built (2026-12-12), awaiting playtest.**

## Scope IN
**Shared sim (headless, deterministic, tested)**
- External trucks with seeded arrivals from VBS slot windows. The mix includes export drop-offs (with a booking) and import pick-ups (with release status). REAL / SIMPLIFIED.
- Road layout: gate lanes → in-gate → trouble window parking → road to the block's truck interchange → out-gate. Trucks use the same reservation traffic, so there is no overlap by construction.
- Gate transactions:
  - OCR read, which is sometimes wrong (INVENTED rate, logged);
  - check digit;
  - seal vs booking;
  - booking present, ERD and cut-off;
  - import release: customs, line and terminal holds;
  - CODECO events.
- Trouble window: a ticket adds delay, and the truck rejoins or is turned away.
- The block is served from the landside by a reach stacker. Rehandles are counted.

**Gate clerk stint (~12 min)**
- For each truck: compare the OCR read, booking and seal, and see release flags. Then **Accept**, **Fix OCR read**, or **Trouble ticket (reason)**.
- Score: truck turn time, wrong admits (heavy penalty), needless tickets, queue length.

**Yard operator stint (~12 min)**
- Block view by bay / row / tier, showing each box's group (vessel/POD, weight class, import/export).
- Serve a queue of trucks (and some tractors): tap a box to pick it, tap a slot to land it. You choose the order and the landing slot. The machine moves itself.
- Score: moves/h, rehandles per move, truck wait, stacking quality for the next ship.

**Around it**
- Stint start brief, pause, and a debrief with real KPI names (truck turn time, trouble ticket %, rehandles, moves/h).
- Codex v1: ~25 terms with tap/hover and a codex screen.
- Both stints fully playable on a phone (platforms.md).
- Dev menu rungs go live; fixtures for each stint (mid-stint, trouble-heavy, full block).
- The harness runs both stints with a deterministic "bot player" for 8 h × seeds. All mechanics tagged in ASSUMPTIONS.

## Scope OUT (later or backlog)
- RTG (Coldharbour runs reach stackers; RTGs come with expansion). Joystick-style manual driving.
- Dual moves, reefers, DG, empties depot, damage inspection, OCR camera visuals.
- Money and storage billing (Phases 6–7). The STS driver stint (Phase 2 per build plan).
- PixiJS art pass (backlog #6). Unless you choose otherwise, see the question below.

## Playtest checklist: "done" means
- [ ] Gate stint plays start → debrief on desktop **and** phone, 10–15 min.
- [ ] A misread OCR, a bad check digit, a seal mismatch, a missing booking and each hold type all appear, and each can be caught.
- [ ] Wrongly admitting a held box is penalised and explained in the debrief.
- [ ] Yard stint: picking a buried box costs visible rehandles, and good slot choices visibly reduce them.
- [ ] Trucks queue at the gate, interchange and trouble window without overlapping, ghosting or getting stuck.
- [ ] Debrief shows real KPIs, each with a codex link. The codex has ~25 terms.
- [ ] Dev menu: both rungs and their fixtures load. Save / resume works mid-stint.
- [ ] `npm run check` + soak are green. Every new mechanic is tagged.

## Question for you
The polish bar says "must look fantastic", but the build plan does the art pass (PixiJS + style frame) before Phase 3. Phase 1 stints would be your first "game" screens. Options: (a) keep the clean debug look for now, as the plan says; (b) do the style frame first, adding about one step.
