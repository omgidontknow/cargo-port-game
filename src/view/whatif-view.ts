/** The debrief's "what if you hadn't?" replays (C5), run in slices so the page stays responsive. Moved out of main.ts (tidy 2026-12-29), unchanged. */
import { quayOutcome, stintReport } from '../sim/stint';
import { whatIf, type WhatIfResult } from '../game/whatif';
import { hhmm } from './fmt';
import { game } from './state';

/**
 * C5 "what if you hadn't?": replay the night without one decision, in slices so the page stays responsive. Only its
 * own result span is written to (text elsewhere stays selectable). One replay at a time; a new game cancels it.
 */
let wifRun = 0;
export function runWhatIf(idx: number): void {
  const r = stintReport(game.sim);
  const d = r?.decisions?.find((x) => x.idx === idx && x.whatIf);
  const out = document.getElementById(`wif-${idx}`);
  if (!r || !d || !out) return;
  const run = ++wifRun, g0 = game;
  const now = quayOutcome(game.sim);
  const it = whatIf(game.scenarioId, game.seed, game.log, game.sim, idx, d.whatIf!);
  out.textContent = 'replaying… 0%';
  const tick = () => {
    if (run !== wifRun || g0 !== game) { out.textContent = ''; return; }
    const t0 = performance.now();
    for (;;) {
      const s = it.next();
      if (s.done) { out.innerHTML = whatIfText(s.value, now, d.whatIf === 'split' ? 'With the even split' : 'Without it'); return; }
      out.textContent = `replaying… ${Math.round(s.value * 100)}%`;
      if (performance.now() - t0 > 30) break;
    }
    setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
}
function whatIfText(w: WhatIfResult, now: WhatIfResult, head: string): string {
  const diff = (a: number, b: number, unit: string, f = (x: number) => String(Math.round(x))) => Math.abs(a - b) < 0.5 ? '<span class="dim">same</span>' : `<b class="${a > b ? 'bad' : 'ok'}">${a > b ? '+' : '−'}${f(Math.abs(a - b))}${unit}</b>`;
  // E4, the shift manager: every ship's minutes late, summed (and the night's last box).
  const last = w.late !== undefined && now.late !== undefined
    ? `ships late ${Math.round(w.late / 60)} min in all (${diff(w.late / 60, now.late / 60, ' min')}), last box ${Number.isFinite(w.last) ? hhmm(w.last) : '-'}`
    : Number.isFinite(w.last) ? `last box ${hhmm(w.last)} (${diff(w.last / 60, now.last / 60, ' min')})` : 'last box: not done';
  const short = w.short !== now.short ? `, ${w.short} box${w.short === 1 ? '' : 'es'} short-shipped (you: ${now.short})` : '';
  return `→ ${head}: ${last}, labour ${Math.round(w.labour)} gang-h (${diff(w.labour, now.labour, ' gang-h')}), cost £${Math.round(w.cost).toLocaleString('en-GB')} (${diff(w.cost, now.cost, '', (x) => `£${Math.round(x).toLocaleString('en-GB')}`)})${short}.`;
}

