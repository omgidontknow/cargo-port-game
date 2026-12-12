# Assumptions log

Every SIMPLIFIED or INVENTED mechanic, plus any REAL claim not covered by `docs/02_DOMAIN_REFERENCE.md`. Format in `docs/06_REALISM_PROTOCOL.md` §2.

## A-001 Reach stacker handling rate
Tag: SIMPLIFIED
Real world: Reach stackers are far slower than STS cranes. A container-handling-equipment planning document gives ~15 moves/h as a target for lift trucks (incl. reach stackers) as the primary system at a small terminal, noting sustained averages of 6–8 moves/h are more common in normal operation. An intermodal study used ~3 min/move (stacking ~15/h, rail ~25/h, truck ~10/h). A comparison deck lists ~20/h. My earlier "15–25/h" guess was at the optimistic end.
Game: rate is not set directly. It emerges from the reach stacker's motions (drive, lift/lower, lock/unlock) in data; tuned so a short-travel tractor-to-stack move takes ~2.5–4 min (≈15–24/h peak), with lower sustained rates once travel and digging are included.
Why: one reach stacker cannot keep a 25–35 moves/h STS crane busy; two roughly can. This is the starvation lesson (misconception §13.5).
Source: "Container Lift Trucks" overview (scribd.com/document/276146537); intermodal study figures reported by smartloadinghub.com; equipment comparison deck (slideshare.net/AhmedTohamy16/container-terminal-handling-equipment). All secondary.
Confidence: medium-low (no primary measured study found yet)
Status: needs-review

## A-002 Mobile harbour cranes at small terminals
Tag: REAL (note only; not modelled in Phase 0)
Real world: Small terminals that use reach stackers in the yard often work ships with mobile harbour cranes (MHCs) rather than STS cranes, at lower rates than STS. Manufacturers quote maxima (e.g. Liebherr's LPS 420 E portal crane, a related design, up to 30 cycles/h); typical sustained MHC container rates are lower and operator-dependent.
Game: Coldharbour starts with one STS crane (per build plan). MHCs are a candidate later equipment option with a lower cycle rate.
Source: liebherr.com (LPS 420 E product page; MHC pages). No independent MHC moves/h figure found yet.
Confidence: low (unverified typical rate)
Status: open

## A-003 Storage vs demurrage
Tag: REAL
Real world: After free time the terminal charges storage; demurrage is the shipping line's charge for its container (in terminal), detention the line's charge outside. Some US terminals call their storage charge "demurrage".
Game: the economy pays the player storage only. Codex explains all three terms and the US usage.
Source: domain §8.4; [32], [35]
Confidence: high
Status: verified

## A-004 Secondary-source claims from Marine Insight [18]
Tag: REAL (secondary source, verify)
Real world: 2008 rehandle simulation (~2 extra moves per pick from a full 21-box bay); Long Beach free-time cut (2005); DG location/quantity records.
Game: used only as tuning context and codex notes.
Source: [18]; originals found for Long Beach [35]; candidates for the others [36], [37], not yet confirmed.
Confidence: medium
Status: needs-review
