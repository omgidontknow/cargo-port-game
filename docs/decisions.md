# Decisions

Append-only. Newest at the bottom. Format: date · decision · why · alternatives considered.

## 2026-12-10 · Traffic by block-signalling space reservation
- **Why**: no overlaps or gridlock by construction (docs/07 §1). Junction boxes are reserved through, with FIFO queues.
- **Alternatives**: steering / collision avoidance (can ghost or jam); a central scheduler (complex, brittle).

## 2026-12-10 · Holding area (pool) releases tractors strictly in crane order
- **Why**: the crane needs boxes in sequence. The decision is made at the pool's first diverge and the release at its last merge, so there are no queue jumps.
- **Alternatives**: flexible sequencing within a category (backlog #2, later).

## 2026-12-10 · Canvas 2D debug view before PixiJS
- **Why**: Phase 0 is about sim correctness. A style frame and PixiJS come before Phase 3 (backlog #6).
- **Alternatives**: start in PixiJS now (slower to iterate on).

## 2026-12-10 · Default scenario: two reach stackers, plus a one-machine starvation scenario
- **Why**: one machine starves the crane (~18 GCR); two gives a realistic ~25 GCR. Source in A-001.

## 2026-12-12 · Saves are replay-based (scenario + seed + command log + tick), schema-versioned
- **Why**: tiny, exact, deterministic, and doubles as a bug repro.
- **Caveat**: replay depends on sim code, so old saves diverge after sim changes. Load time grows with the tick count (fine for stints of hours).
- **Alternatives**: full state snapshots (large; every sim class needs serialisation). Revisit when long careers exist; add snapshot plus replay-tail saves then.

## 2026-12-12 · Input → action → command layering
- **Why**: mouse, keyboard and touch trigger the same named actions. Actions are logged and testable without a DOM.
- **Alternatives**: per-widget handlers (duplicated logic, phone drift).

## 2026-12-12 · Two test tiers: `check` (8 h × 3 seeds × 3 scenarios) before every merge; `soak` (20 seeds × 7 days) for sim changes
- **Why**: the soak takes ~8 min, too slow for every commit. The harness catches most regressions in ~20 s.
- **Alternatives**: the full soak on every merge (slow), or CI-only soak (results arrive after the merge).

## 2026-12-12 · Branch previews on GitHub Pages under `/preview/<slug>/`
- **Why**: playtest a branch on the phone before it reaches `main`. One Pages site holds main plus all branch builds. The deploy runs via `workflow_run`, so it runs in main's context, which the github-pages environment allows.
- **Alternatives**: separate repos or gh-pages branch folders; Netlify/Vercel previews (extra service).

## 2026-12-12 · Phone is a supported platform
- **Why**: the owner playtests on a phone. Hands-on rungs get full phone support; management layers get a check-in mode (see platforms.md).
- **Supersedes**: brief §10 "phone-friendly is a bonus".

## 2026-12-12 · Dev time controls 1/4/16× alongside the game's ×1/×5/×30/×300
- **Why**: the owner asked for 1/4/16× in the dev menu. The brief's speeds stay in the game bar.

## 2026-12-12 · Phase 1 keeps the Canvas debug look
- **Why**: owner's choice. The art pass (PixiJS + style frame, backlog #6) stays before Phase 3, as in the build plan.
- **Alternatives**: style frame before Phase 1 (delays the first stints).

## 2026-12-12 · Playtest tags point at `main` as playtested
- **Why**: `v0.1-playtest` = Phase 0 + testing foundations, the build the owner actually plays. Tags are created by the owner in GitHub Releases (the session proxy blocks tag pushes).
