# Your demo feedback: what happens to each point in the new build

> Status: **for the owner** (2026-12-15). Companion to `DEMOS_INTO_GAME.md`, whose build steps are:
> - **A**: several cranes on the real map
> - **B**: the split and the forecasts
> - **C**: the quay supervisor stint
> - **D**: a second berth on the map
> - **E**: the shift manager stint
>
> Every comment you made on the demos is listed below.

**Key**
- ✅ **Carries over**: the solution is ported as built.
- 🔁 **Rebuilt**: the idea carries over, rebuilt on the real sim (tractors on roads, a real yard).
- 📏 **Standing rule**: applies everywhere in the game, not just this feature. It's in `CLAUDE.md`, or the step's checks.
- ❓ **Your call**: still open; nothing is built either way until you decide.
- ✗ **Not carried**: dropped, with the reason.

## 1. Whether the demos were fun (they shaped the whole of Phase 2)
| Your comment | What we did | New build |
|---|---|---|
| "It's not fun. I'm just sending tractors to a crane, no meaningful choices" (Feed the crane) | Two more versions tried, then shelved (BACKLOG #19). | ✗ No hand-dispatch stint. Tractors are automatic, with a rule you set (pooled with favour, or gangs: ❓ Q4). |
| "too much to do, too little time and/or meaningful choices"; "many actions … simultaneously" | Led to the pillars doc and its §7 checklist. | 📏 Every stint is planned against §7. Each step's plan shows the checklist. |
| "I wasn't impressed by the crane demo. Does it meet our pillars?" | Binned. The quay supervisor demo replaced it: few, weighty decisions, the computer does the routine, like ATC. | 🔁 This is Phase 2 (step C). |
| "If NPCs run the cranes what does the player do?" (Q3) | Answered: the cranes drive themselves, and you split and order the bays, set tractor priority and answer the calls. | 🔁 Step C. The watch-only step A is still a separate playtest; ❓ Q2 in `DEMOS_INTO_GAME.md`: fold it into C or keep it. |
| "Don't drop them yet. Spin up some demos" (crane driver, dispatcher) | The crane seat and tractor-gangs demos. | Crane seat: its calls become supervisor cards (next row) and real sim mechanics (deck → hatch → hold in step A), plus a codex lesson. Gangs: ❓ Q4. |
| "Show me … the crane cards in the quay supervisor role" | Built: the hatch cover and restow route as cards from "STS1 asks", with each answer's cost per crane and on the ship. | ✅ Card pattern ported. 🔁 Hatch covers and restows become real moves in the sim (step A), so the cards report real costs. |
| "the quay role really works when there are multiple berthed ships competing" | Shift manager demo (two berths, one rail). | 🔁 Steps D and E, after the quay seat. |

## 2. Crane lanes (the main control)
| Your comment | What we did | New build |
|---|---|---|
| "I don't appear to be able to drag bays between cranes" | Drag fixed in the quay demo. The shift manager has no drag: the berth supervisors split automatically. | ❓ **Q1 bay dragging**. Recommended: auto split plus an optional drag override. The pillars say automation should be overridable. |
| "Torn about removing dragging … the bays are not rescheduled despite … it would bring in the finish time" (STS4 broken) | Explained: STS3 can't pass a broken STS4. Now the split re-runs on a breakdown and respects which bays each crane can reach. | ✅ The split with the reach rule is ported (step B). The NPC supervisor re-splits on every event and says so on the radio. |
| "STS strip is a primary control, move it above the map" | Lanes on top; on a phone they come first. | ✅ Phase 2 plan Q2 (answered yes): lanes in the role panel, map beside them. |
| "Chips … should not have gaps unless there is a genuine move-time gap" | Chips abut. Gaps only for real waits (clash, crossing, breakdown). | ✅ Ported. 📏 A gap on a lane always means lost time. |
| "Delay markings should be background for the full strip … rather than a chip" | Full-lane hatched bands. | ✅ Ported. |
| "Text explaining waiting time is often obscured" | Footer labels that don't overlap, and hover tips. | ✅ Ported, plus the tip rule in the next row. |
| "The ⓘ mouseover only flickers" | A hover tip that stays open. | ✅ Ported. 📏 No native `title` tooltips on things that redraw. |
| "Make it 'on S02 · done by ~08:46'" | Done. | ✅ Ported wording. |
| "Bays are even numbers only? confusing" | Explained: 40 ft boxes sit over two 20 ft bay slots, so even numbers are REAL. Options offered. | ✅ Decided: option 3, mixed 20 ft and 40 ft bays with real numbers (step A). |
| "Fixed now line"; crane colours; berth-rate colours; "/h" | Fixed now line at 4%; crane colours that avoid the status colours; rate targets coloured; units shown. | ✅ Ported. 📏 Crane colours never reuse ok/warn/bad/selected colours. |
| "Pink containers" (restows read as a crane colour) | Restows striped white, with a key. | ✅ Ported. 📏 Same colour rule. |

## 3. Calls, cards and pausing
| Your comment | What we did | New build |
|---|---|---|
| "Demo paused … not clear what I'm supposed to do" | Every call that pauses gets a card: what it means, the answers, and "leave it". | ✅ Ported into the game's radio. 📏 No pause without a card. |
| "Demo should unpause once a 'needs you' decision is made" | Resumes when no other call is open. | ✅ Ported. |
| Answer-by calls shouldn't pause | They count down instead, and no answer counts as no. | ✅ Ported. |
| "Give me a dev button to summon the crane calls" | Dev button: a logged command, so replays match. | ✅ Into the dev menu (`?dev=1`) for each stint. |
| "'Cross to berth 2' … not clear what will cross" | Every option names the crane and where it goes. | ✅ Ported. 📏 An option always says who does what, where. |
| Hatch-cover clash (a cover on a neighbour's hatch while that crane works) | Blocked, with the reason shown. | 🔁 Real geometry (step A), so the clash comes from the sim itself rather than a rule. |

## 4. Deadlines, the tide and sailing
| Your comment | What we did | New build |
|---|---|---|
| "Confused between 'ship off', 'window' and 'tide' … deadline for loading needs to be clear" | Everything the cranes control is shown as **last box aboard**. | ✅ Ported. 📏 One deadline per ship. |
| "Keep the tide marker … mark the closed period in blue stripes" | Done. | ✅ Ported. |
| "Do ships need a certain % loaded to sail?" | Answered: no; the line can sail short. | 🔁 Step E, as a line's stated rule. |
| "If the sail-short decision is not the shift manager's, keep it realistic, but include the dynamic if it affects the manager" | The line's rule (every import off, ≤20 exports left) is told on the radio, then forecast on every answer and graded. | ✅ Ported (step E). Lines' rules come from the scenario, and can differ per line (learnable NPCs, pillar P11). |
| "Kestrel will miss the tide despite appearing to complete in time" | Cause: the 20 min between the last box and sailing. Shaded first; then, at your request, simplified so the deadline *is* the cut-off. | ✅ Ported: one deadline, with the 20 min explained in tips only. |
| "If the cut-off … just put the deadline there"; "should the tide not be visible on both berths?" | Tide stripes start at the cut-off, and show on both berths (faint where the tide doesn't bind). | ✅ Ported. The draught rule (who the tide binds) is REAL; the numbers are to be sourced. |
| "Should the port be rewarded for loading a ship early?" | Answered: meeting the cut-off is what's graded. Spare time is valued indirectly: buffer against trouble, a berth free sooner for the next ship (Arno), fewer gang hours. | 🔁 Steps C and E grade it that way. Spare time shows on the KPIs but earns no points of its own. |

## 5. Forecasts, tractors and crane behaviour
| Your comment | What we did | New build |
|---|---|---|
| Forecasts said "will make it", then it missed (implied in several reports) | A 7% allowance for tractors bunching; round-trip what-ifs (a lent crane comes home). | 🔁 Step B: the forecast becomes the planner's estimator, separate from the real sim, with a harness check that keeps its error in a band. |
| "One of my cranes repeatedly says 'boom up'" | Bug: a crane held up mid-crossing raised its boom again. Now once per crossing. | ✅ The rule goes into the real crane state machine, and a test counts booms per crossing. |
| "Favour B2 seems to penalise B1 with no benefit to B2" | Bug: favour reserved tractors a berth couldn't use. Now favour is a priority when tractors are short, never more than a crane can use. | ✅ Into the game's dispatcher from day one (step A). |
| "Pooled, long crane first" (terminology and default) | "Pooled" is the industry word; the long crane gets the bigger share by default; your pick overrides it. | ✅ Ported, ❓ subject to Q4 (pool or gangs). |
| KPIs and the long crane (BMPH, GCR, crane intensity) | KPI bar in the quay demo. | ✅ Ported into the game's terminal bar (the Ship tile), which already has KPIs. |

## 6. Scoring and the debrief
| Your comment | What we did | New build |
|---|---|---|
| "B for customers … not clear what could have been done" | The debrief names the cause of anything short of an A, and the fix. | ✅ Ported. 📏 Every grade below A says why and what would have earned A. The yard stint already does this. |
| "Should the port be rewarded for loading early?" | See §4. | See §4. |

## 7. UI rules from these demos (now apply everywhere)
| Your comment | New build |
|---|---|
| "I can't select text in some places … as a rule I can select text" | 📏 In `CLAUDE.md`. Already done in the main game (live on `main`). |
| "Make text in UI panels selectable" (quay demo) | 📏 Same rule. |
| Taps lost while panels redraw (found while fixing selection) | 📏 Panels never redraw under a press. Already done in the main game. |

## 8. Your answers (2026-12-15)
1. **Bay dragging: yes, with an override button.** The automatic split stays on by default. An override button lets you drag bays yourself; the supervisor then keeps your split until you hand it back.
2. **Bay numbering: option 3, mixed 20 ft and 40 ft bays.** These are real bay numbers: odd for a 20 ft bay, the even number between two for a 40 ft bay (02 covers 01 and 03). A ship carries both, so a plan reads 01, 03, 06, 10, 13… Built in step A from the sim's container sizes. The demos keep their all-40 ft numbering.
3. **Tractors: allow a choice.** Pooled (with favour) or gangs per crane, picked in the stint, as in the quay demo's switch.
4. **Order: yes.** Quay supervisor first (steps A–C), then the shift manager (D–E).
5. **Two berths on the map: yes.** Step D lengthens the quay.
6. **Demos afterwards: keep them as a lab page.**
7. **Merge or bin the demos: leave for now.** They stay on the branch.
