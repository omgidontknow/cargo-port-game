# Step C playtest (C1–C6), before step D

Refreshed 2026-12-23. Everything in step C is built: your crane split, the supervisor's calls, the two quay Acts, the debrief with "Where the time went" and "What if you hadn't?", and bots in the soak. This playtest is the gate before step D (`docs/plans/done/STEP_D_PLAN.md`).

About 30 min in all. Phone or desktop; try at least one Act on each.

## 1. Act I · 4, Quay controller: first split (about 5–10 min)
Menu → Act I · 4. The MV Wren: 16 boxes off, 16 on, two cranes.
1. **Plan the split.** Drag the seven bays onto STS1 and STS2. While you drag, the drop text shows what each choice does to her last box. Her west end is heavier in the hold. Send the split; the clock waits until you do.
2. **About 00:45, a late export box** for one bay: wait for it, short-ship it, or work that bay last.
3. **About 00:50, the lashers hold a bay** (damaged lashing gear, about 35 min, and their guess can be off by a third): wait, work it last, or give it to the other crane.
   - New since C6: if you wait, the crane moves over to the held bay and stands by there, under the dashed amber outline. Its neighbour can't pass it while it waits.
4. **The debrief** at her last box:
   - **Where the time went:** the biggest crane waits, each tied to the decision before it. Does it explain the night?
   - **What if you hadn't?:** press "Replay with the even split" and "Replay without it" on a call. Each replays the night from the same start (a few seconds, with a %). Is the result believable? Is it useful?
5. **Try again** a couple of times with a different split. Does a better split show up in the grade?

## 2. Act I · 5, Quay controller: night shift (about 15–20 min)
Menu → Act I · 5. The MV Ardent Tern: 90 off, 90 on, STS1 and STS2 from the start, STS3 from about 02:25 (it is finishing the MV Kestrel Bay at berth 2).
1. **Plan the split**, thinking about STS3: its gang is paid with or without bays. Play at ×30 (×300 between calls). A call slows the game to ×1.
2. **A restow:** the lashers find two boxes for a later port on top of a bay. They come off to the quay and go back on (4 extra moves, a pink box on the quay on the map). Shift them now, work the bay last, or give the bay to the neighbour.
3. **About 01:38, STS1 breaks down** for about 50 min. No call: the supervisor reports it. Its bays wait unless you move them on the lanes, or call STS3 early.
4. **About 02:05, a late export box.** Wait, short-ship it, or work its bay last.
5. **About 02:30, gangs past 04:00.** Order gangs (whole 8 h shifts), overtime (cheaper, capped), or give a bay away.
   - New since C6: "Give bay N to STSx" now does exactly what it shows. If that bay starts first, the answer disappears and the call stays open for the shift question.
6. **Any time:** drag bays between cranes, Feed first, call or release STS3, pooled or fixed tractors.
7. **The debrief:** four grades (time, labour, service, calls), then "Where the time went" and "What if you hadn't?".

## 3. What I'd like to hear
- **Calls a night (BACKLOG #65).** The bots see 2–4 calls in Act I · 4 and 3–7 in Act I · 5, plus the split. Too few, about right, or too many? Is there dead time where you only watch?
- **The calls themselves:** did each one have more than one sensible answer? Did the previews match what happened?
- **The held crane:** does it read right when a crane moves to a held bay and waits?
- **The debrief:** does "Where the time went" point at the right decision? Is "What if" worth the wait?
- **Act I · 5's numbers:** is the berth window too tight or too loose? Is the 40 gang-h labour budget fair? Does ×1 on a call feel right?
- **Phone:** anything cramped, cut off or hard to tap?
- **Anything that looked wrong on the map**: cranes, tractors or trucks overlapping, stuck or jumping (blocking bugs).

## 4. Known, not to report
- Forecasts made 2–4 h before the end lean pessimistic, about 14 min on average (BACKLOG #64), and about 20 min for an hour after a breakdown (BACKLOG #62). Those made within 90 min of the end are honest (C6 gate: median 2.8 min off).
- The sandboxes (Sandbox: three-crane, breakdown, uneven ship) are free play with every control and no score.

## 5. What the checks already cover (C6)
Bots play every quay scenario in CI, pooled and fixed: one answers at random, one takes the best preview, one leaves every call to the supervisor. Every tick checks rail, traffic, boxes and the calls (every call answerable, every answer applied, none open past its bay). The best-preview bot beats "leave it" (Act I · 5: 6 min sooner on average, score 68 against 46). Details: `docs/decisions.md`, 2026-12-23.
