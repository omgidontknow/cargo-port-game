import type { Sim } from '../sim/sim';
import type { Level, RadioCall } from '../sim/radio';
import { hhmm } from './consoles';

/**
 * Radio log and map ticker (impact part 2). Pure HTML builders over read-only sim state; taps go through
 * the `radio.go` action. The health gauges moved to the terminal bar (pulse.ts).
 */
const ICON: Record<Level, string> = { good: '✓', info: 'ℹ', warn: '!', bad: '‼' };

function callHtml(c: RadioCall, cls = ''): string {
  const go = c.at ? ` data-action="radio.go:${c.id}" title="Show on the map"` : '';
  return `<div class="rc lv-${c.level}${c.at ? ' go' : ''}${cls}"${go}><span class="ri">${ICON[c.level]}</span><span class="rt">${hhmm(c.t)}</span><b>${c.who}</b> ${c.msg}${c.at ? '<span class="rg">◎</span>' : ''}</div>`;
}

/** Radio log in the panel, newest first. */
export function radioHtml(sim: Sim, n = 10): string {
  const calls = [...sim.radio.calls].reverse().slice(0, n);
  const rows = calls.map((c) => callHtml(c)).join('') || '<div class="dim">Quiet on the radio.</div>';
  return `<h3>Radio <span class="dim">· tap a call to see it on the map</span></h3><div class="radio">${rows}</div>`;
}

/** Map overlay: the newest calls from the last 90 game seconds. */
export function tickerHtml(sim: Sim): string {
  const recent = sim.radio.calls.filter((c) => sim.t - c.t <= 90).slice(-2).reverse();
  return recent.map((c) => callHtml(c)).join('');
}
