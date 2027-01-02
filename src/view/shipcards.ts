// #116 ship targets (owner 2027-01-02, mockup M12): what the This ship and Next ship cards say about each ship's
// targets, the phase line for the start and end of a call, and the sail-away and first-move moments. Read-only HTML
// over sim state; the one control (Skip) is a named action. The window and target rate are INVENTED (A-078).
import type { Sim } from '../sim/sim';
import type { VesselCall } from '../sim/types';
import { shipRate } from '../sim/systems/constants';
import { lastBox } from '../sim/quay/forecast';
import { plansNow } from './lanes';
import { hhmm } from './fmt';

const LASH = 20 * 60, OFF = 12 * 60, IN = 15 * 60, UNLASH = 10 * 60;
const min = (s: number) => Math.round(s / 60);
export const inMin = (s: number) => { const m = Math.max(0, min(s)); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };
/** "8 min early", "on time", "11 min late" with its colour. */
export function delta(late: number): { txt: string; cls: string } {
  const m = min(late);
  return m === 0 ? { txt: 'on time', cls: 'ok' } : m < 0 ? { txt: `${-m} min early`, cls: 'ok' } : { txt: `${m} min late`, cls: 'warn' };
}
const short = (n: string) => n.replace(/^MV /, '');

/** Her last box: done, or the crane forecast while she works (NaN before work starts). */
export function lastBoxOf(sim: Sim, call: VesselCall): number {
  if (call.status === 'working') return lastBox(plansNow(sim));
  return call.tLastMove >= 0 ? call.tLastMove : NaN;
}
/** Crane moves an hour since her first move (-1 too early to say). */
export function rateOf(sim: Sim, call: VesselCall): number {
  if (call.tFirstMove < 0) return -1;
  const hrs = ((call.tLastMove >= 0 && call.status !== 'working' ? call.tLastMove : sim.t) - call.tFirstMove) / 3600;
  return hrs > 0.15 ? call.moves / hrs : -1;
}

/** The phase line: steps, the current one ringed with its countdown. */
function phases(steps: string[], at: number, left: string): string {
  return `<div class="sv-ph">${steps.map((s, i) => `<span class="${i < at ? 'd' : i === at ? 'c' : ''}">${s}${i === at && left ? `<br><b>${left}</b>` : ''}</span>`).join('')}</div>`;
}
const SKIP = '<button class="sv-skip" data-action="time.skip" title="Run at ×30 until the ship’s next stage starts (any call still stops it)">Skip ▸▸</button>';

export interface ThisShip { html: string; late: boolean; stat: string }
/**
 * The This ship figures (left of the berth picture). Each state keeps to the same lines, and the card's height is
 * fixed in CSS (owner: the card must not change height as she goes through her stages).
 */
export function thisShipFigures(sim: Sim, o: { done: number; total: number; restows: number; boxes: string; nextName: string; nextAt: number; nextBuried: number; more: boolean; bst: string; noSkip?: boolean }): ThisShip {
  // Two berths (Act I · 3d): no Skip, the other ship is working.
  const skip = o.noSkip ? '' : SKIP;
  const call = sim.calls[sim.activeCall];
  const nextHint = o.more ? `<div class="sv-hint">Next: <b>${o.nextName}</b>${o.nextAt >= 0 ? ` ~${hhmm(o.nextAt)}` : ''}. ${o.nextBuried ? `Her boxes: <b>${o.nextBuried} to dig out</b>.` : 'Her boxes are all on top.'}${skip}</div>` : '<div class="sv-hint">No more ships this shift.</div>';
  if (!call || call.status === 'gone') return { html: `<div class="dim sv-none">No ship alongside</div>${nextHint}`, late: false, stat: 'berth empty' };
  const name = `<div class="sv-shn">${call.name}</div>${o.bst ? `<div class="sv-bst dim">${o.bst}</div>` : ''}`;
  const hasWin = call.deadline >= 0;
  if (call.status === 'approaching' || call.status === 'alongside') {
    const a = call.status === 'approaching';
    const first = call.statusSince + (a ? IN + UNLASH : UNLASH);
    const buried = sim.buriedFor(call.id).buried;
    const name = `<div class="sv-shn">${call.name}</div><div class="sv-bst dim">${a ? 'tugs bringing her in' : 'all fast · lashers at work'}</div>`;
    return {
      stat: 'coming in', late: false,
      html: `${name}${phases(['pilot on board', 'all fast', 'lashers', 'first move'], a ? 1 : 2, inMin((a ? call.statusSince + IN : first) - sim.t))}`
        + `<div class="sv-shr"><span>first move</span><b>~${hhmm(first)}</b></div>`
        + `<div class="sv-hint">${buried ? `Use the time: <b>${buried} of her boxes</b> are buried. Dig them out now.` : 'Her boxes are all on top: use the time to tidy the yard for the next ship.'}${skip}</div>`,
    };
  }
  if (call.status === 'finishing' || call.status === 'departing') {
    const f = call.status === 'finishing';
    const d = hasWin ? delta(call.tLastMove - call.deadline) : null;
    return {
      stat: f ? 'finishing' : 'sailing', late: false,
      html: `${name}${phases([`last box<br>${hhmm(call.tLastMove)}`, 'lashing checked', 'let go', 'clear'], f ? 1 : 3, inMin(call.statusSince + (f ? LASH : OFF) - sim.t))}`
        + (d ? `<div class="sv-shr"><span>last box</span><b><em class="${d.cls}">${d.cls === 'ok' ? '✓' : '✗'} ${d.txt}</em></b></div>` : `<div class="sv-shr"><span>moves</span><b>${call.moves}</b></div>`)
        + nextHint,
    };
  }
  // Working: her targets against the forecast.
  const lb = lastBoxOf(sim, call), rate = rateOf(sim, call), target = shipRate(sim.scenario);
  const d = hasWin && Number.isFinite(lb) ? delta(lb - call.deadline) : null;
  const wait = min(call.waitYard ?? 0);
  const span = call.deadline - call.tFirstMove;
  const plan = hasWin && call.tFirstMove >= 0 && span > 0 ? o.total * Math.min(1, Math.max(0, (sim.t - call.tFirstMove) / span)) : -1;
  const ahead = plan >= 0 ? Math.round(o.done - plan) : 0;
  const pct = o.total ? (100 * o.done) / o.total : 0;
  const rows = hasWin
    ? `<div class="sv-shr" title="When she sails on the crane forecast: her last box, then ${min(LASH)} min of lashing checks and let-go. Target: her berth window's last box, plus the same."><span>sails</span><b>${d ? `~${hhmm(lb + LASH)} <i>target ${hhmm(call.deadline + LASH)}</i> <em class="${d.cls}">${d.txt}</em>` : '–'}</b></div>`
      + `<div class="sv-shr" title="Crane moves an hour since her first move; her window assumes ${target}/h"><span>crane rate</span><b>${rate >= 0 ? `${Math.round(rate)}/h` : '–'} <i>target ${target}</i></b></div>`
      + `<div class="sv-shr" title="Minutes her crane stood waiting for the yard: a tractor with no TP, or waiting for the hand-over"><span>crane waited for yard</span><b class="${wait === 0 ? 'ok' : wait < 5 ? 'warn' : 'bad'}">${wait} min</b></div>`
      + `<div class="sv-prog" title="Moves done; the white tick is where she should be by now to make her window"><i style="width:${pct.toFixed(1)}%"></i>${plan >= 0 ? `<b style="left:${((100 * plan) / Math.max(1, o.total)).toFixed(1)}%"></b>` : ''}</div>`
      + `<div class="sv-progl"><span>${o.done} / ${o.total} moves${o.restows ? ` · ${o.restows} restow${o.restows > 1 ? 's' : ''}` : ''}</span><span class="${ahead >= 0 ? 'ok' : 'warn'}">${plan < 0 ? '' : ahead === 0 ? 'on plan' : `${Math.abs(ahead)} move${Math.abs(ahead) > 1 ? 's' : ''} ${ahead > 0 ? 'ahead' : 'behind'}`}</span></div>`
    : `<div class="sv-shr"><span>moves</span><b>${o.done} / ${o.total}</b></div>${o.restows ? `<div class="sv-shr"><span>restow moves left</span><b>${o.restows}</b></div>` : ''}`;
  // Amber only once the forecast is clearly late (3 min+): the forecast moves a minute or two with every odd move.
  const late = !!d && Number.isFinite(lb) && lb - call.deadline >= 3 * 60;
  return { stat: late ? 'going late' : 'working', late, html: `${name}${rows}${o.boxes}` };
}

/** Ships that sailed this shift against their windows, newest last (the Next ship card's chips). */
export function pastChips(sim: Sim): string {
  const done = sim.calls.filter((c) => c.deadline >= 0 && c.tLastMove >= 0 && c.status !== 'working').slice(-3);
  if (!done.length) return '';
  return `<div class="sv-past"><span class="dim">sailed</span>${done.map((c) => { const m = min(c.tLastMove - c.deadline); return `<span class="chip ${m > 0 ? 'bad' : 'ok'}" title="${c.name}: last box ${hhmm(c.tLastMove)}, window ${hhmm(c.deadline)}">${short(c.name)} · ${m === 0 ? 'on time' : m < 0 ? `${-m} early` : `${m} late`}</span>`; }).join('')}</div>`;
}

// The moments (view only): a sail-away banner and the first-move check, each shown for a few seconds of wall time
// when it happens. Remembered per ship so a redraw never shows one twice; an old ship (a loaded save) never shows.
const seen = new Map<string, number>();
const SHOW_MS = 7000;
function fresh(key: string, happenedAt: number, sim: Sim): boolean {
  // A few seconds of wall time, and never more than 15 game minutes (at ×300 seconds are long).
  if (sim.t - happenedAt > 15 * 60 || sim.t < happenedAt) return false;
  const now = performance.now();
  if (!seen.has(key)) seen.set(key, now);
  return now - seen.get(key)! < SHOW_MS;
}
export function momentsHtml(sim: Sim): string {
  const out: string[] = [];
  const target = shipRate(sim.scenario);
  for (const c of sim.calls) {
    if (c.deadline < 0 || c.tLetGo < 0 || !fresh(`sail${c.id}`, c.tLetGo, sim)) continue;
    const late = c.tLastMove - c.deadline, d = delta(late), rate = rateOf(sim, c), wy = min(c.waitYard ?? 0);
    const ok = (b: boolean, t: string) => `<span class="${b ? 'y' : 'n'}">${b ? '✓' : '✗'} ${t}</span>`;
    out.push(`<div class="sv-banner ${late > 0 ? 'miss' : ''}" role="status"><b class="big">${c.name} sailed</b><span class="t">${hhmm(c.tLetGo)} · ${c.moves} moves</span><span class="res">${ok(late <= 0, `last box ${d.txt}`)}${ok(rate >= target, `crane ${Math.round(rate)}/h (target ${target})`)}${ok(wy < 1, `crane waited for yard ${wy} min`)}</span></div>`);
  }
  for (const x of sim.seriesLog) {
    if (x.call === 0 || !fresh(`first${x.call}`, x.t, sim)) continue;
    const c = sim.calls[x.call];
    out.push(`<div class="sv-banner toast ${x.buried ? 'miss' : ''}" role="status"><b>${c?.name ?? 'Ship'}: work started</b><span class="res">${x.buried ? `<span class="n">✗ ${x.buried} of ${x.total} of her boxes buried</span><span class="dim">each costs the crane a wait</span>` : `<span class="y">✓ all ${x.total} of her boxes on top</span>`}</span></div>`);
  }
  return out.length ? `<div class="sv-moments">${out.join('')}</div>` : '';
}
