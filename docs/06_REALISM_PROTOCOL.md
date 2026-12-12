# 06 — Realism Protocol

Purpose: stop the game from quietly drifting into "how I imagine ports work". Applies to every mechanic, number, UI label and codex entry.

## 1. Tag everything
| Tag | Meaning | Player-facing? |
|---|---|---|
| **REAL** | Matches how real terminals work, at the level of detail shown. Traceable to `02_DOMAIN_REFERENCE.md` or a cited source. | Codex says "This is how real terminals do it." |
| **SIMPLIFIED** | Real concept, reduced detail (e.g. ship stability as one margin number). | Codex says what's simplified. |
| **INVENTED** | A gameplay device with no real counterpart (e.g. a combo bonus). Keep few. | Never presented as real; codex marks it "game mechanic". |

## 2. `ASSUMPTIONS.md` format
```
## A-012 Stability margin
Tag: SIMPLIFIED
Real world: Loading computer checks GM, trim, heel, bending and shear at each stage (domain §6.5).
Game: single 0–100 margin from vertical/longitudinal weight distribution; must stay ≥ 0.
Why: keeps the stow puzzle readable.
Source: domain §6.5; [4]
Confidence: high | medium | low (unverified)
Status: open | verified | needs-review
```

## 3. Before building any mechanic, answer
1. Who does this in a real terminal (domain §2)? Is the player in that seat now?
2. What triggers it, and what information would the real person have?
3. What constraints apply (physical, contractual, regulatory)?
4. What's the real failure mode and its cost?
5. Which misconception from domain §13 could this accidentally teach?

## 4. Numbers
- Every tunable number lives in data with `tag` and `src`.
- Use domain-reference ranges as **targets for emergent outcomes** (e.g. GCR emerges from cycle times; don't hard-code GCR).
- Game time compression is fine; **ratios** should stay realistic (e.g. export dwell several times import dwell; yard crane slower than STS; gate transaction minutes, not seconds).

## 5. Verification loop
- If uncertain and web search is available: search, prefer primary sources (terminal operators, port authorities, SMDG, UNCTAD, equipment makers, academic papers), cite in `ASSUMPTIONS.md`.
- If no search: mark `Confidence: low (unverified)` and list it in the phase notes for me.
- Each phase: a short **realism review** section — new tags, any changes from REAL to SIMPLIFIED, open questions.

## 6. Realism vs fun — resolution order
1. Can we keep it real and make it fun through **UI, feedback or pacing**? (Usually yes.)
2. Can we **simplify** while keeping the real cause-and-effect?
3. Only then **invent**, and tell me.

## 7. Red flags (stop and ask me)
- A mechanic gives the terminal powers it doesn't have (e.g. choosing ship cargo, overriding customs).
- A shortcut makes a known real constraint disappear (crane crossing, hatch covers, releases).
- A number is off by an order of magnitude from domain ranges.
- An "efficient" strategy in the game would be absurd in reality.
