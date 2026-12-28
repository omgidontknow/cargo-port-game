/**
 * Step D, D4: the berth schedule as a time strip (one row per berth, ships as bars; §7 Q3: not a table) and the
 * anchorage chip on the map. Read-only HTML over sim state; no actions.
 */
import type { Sim } from '../sim/sim';
import { hhmm } from '../sim/quay/supervisor';
import { lastBox } from '../sim/quay/forecast';
import { term } from './fmt';
import { plansNow } from './lanes';
import { TIDE_OPEN } from '../sim/quay/tide';

/** A ship's name on the map: name, voyage, and her window's end when she has one (D4). */
export function shipTitle(c: Sim['calls'][number]): string {
  return `${c.name}  ${c.voyage}${c.sailBy >= 0 ? `  · ${c.tide ? 'tide' : 'window till'} ${hhmm(c.sailBy)}` : ''}`;
}

/** Shown on a terminal with more than one berth, or with ships on a schedule. */
export function scheduleWanted(sim: Sim): boolean {
  const st = sim.scenario.stint;
  if (st && st.role !== 'quay') return false;
  return sim.berths.length > 1 || !!sim.scenario.schedule;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const mins = (s: number) => `${Math.round(s / 60)} min`;

/**
 * How far the schedule strip wants to reach (BACKLOG #80): the windows of the ships alongside or at anchor and the
 * next expected ship's arrival, but no more than 8 h ahead, so the lanes drawn on the same time line keep their room.
 */
export function scheduleNeed(sim: Sim): number {
  const ends: number[] = [sim.t + 3 * 3600];
  for (const c of sim.calls) if (c.status !== 'gone' && c.sailBy >= 0) ends.push(c.sailBy + 15 * 60);
  for (const a of sim.anchorage) ends.push(a.visit.sailBy * 60 + 15 * 60);
  const next = sim.expected[0];
  if (next) ends.push(next.visit.eta * 60 + 3600);
  return Math.min(sim.t + 8 * 3600, Math.max(...ends));
}

/**
 * The strip. `frame`: the time line shared with the crane lanes below it (BACKLOG #80, owner: every strip's window
 * and shift lines move together, at one scale). On its own: half an hour back, sliding with time, to its need.
 */
export function scheduleHtml(sim: Sim, frame?: { T0: number; T1: number }): string {
  const T0 = frame ? frame.T0 : sim.t - 1800, T1 = frame ? frame.T1 : T0 + Math.ceil((scheduleNeed(sim) - T0) / 3600) * 3600;
  const step = T1 - T0 > 7 * 3600 ? 7200 : 3600;
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - T0) / (T1 - T0)) * 100));
  // A bar that starts at the strip's left edge keeps its name clear of the berth label there (BACKLOG #80).
  const span = (a: number, b: number) => `left:${pct(a).toFixed(2)}%;width:${Math.max(0.6, pct(b) - pct(a)).toFixed(2)}%${pct(a) < 3 ? ';--padl:24px' : ''}`;
  let h = `<h3 class="sch-h">${term('BerthSchedule', 'Berth schedule')}<span class="grow"></span><span class="dim">${hhmm(T0)}–${hhmm(T1)}</span></h3><div class="sch">`;
  h += '<div class="sch-axis">';
  for (let t = Math.ceil((T0 + 0.04 * (T1 - T0)) / step) * step; t < T1 - 0.04 * (T1 - T0); t += step) h += `<span style="left:${pct(t)}%">${hhmm(t)}</span>`;
  h += '</div>';
  for (const b of sim.berths) {
    h += `<div class="sch-row"><b class="sch-b">${esc(b.name.replace(/^Berth /, 'B'))}</b><div class="sch-track">`;
    let busyTill = -Infinity; // when this berth's last ship drawn is due away
    for (const c of sim.calls) {
      if (c.berth !== b.id) continue;
      const gone = c.status === 'gone';
      const end = gone ? (c.tLetGo >= 0 ? c.tLetGo : c.statusSince) : Math.max(sim.t + 600, c.sailBy >= 0 ? c.sailBy : sim.t + 600);
      busyTill = Math.max(busyTill, end);
      if (end < T0 || c.tApproach > T1) continue;
      // Her last box as the planner forecasts it (her own berth's forecast); against the window.
      let fc = -1;
      if (c.status === 'working' && c.id === b.call) fc = sim.inBerth(b.id, () => lastBox(plansNow(sim)));
      const late = c.deadline > 0 && Number.isFinite(fc) && fc > c.deadline;
      const st = gone ? 'gone' : c.status === 'working' ? 'work' : 'in';
      const tip = `${c.name} ${c.voyage} (${c.line}), ${b.name.toLowerCase()}: ${gone ? `sailed ${hhmm(end)}` : c.status}`
        + `${c.sailBy >= 0 ? `; window till ${hhmm(c.sailBy)}` : ''}${c.deadline > 0 ? `, last box by ${hhmm(c.deadline)}` : ''}`
        + `${fc >= 0 && Number.isFinite(fc) ? `; forecast last box ${hhmm(fc)}` : ''}${c.tApproach > c.tArrived + 60 ? `; waited ${mins(c.tApproach - c.tArrived)} at anchor` : ''}`;
      if (c.tApproach > c.tArrived + 60) h += `<i class="sch-bar anc" style="${span(c.tArrived, c.tApproach)}" title="${esc(`${c.name} at anchor ${hhmm(c.tArrived)}–${hhmm(c.tApproach)}`)}"></i>`;
      h += `<i class="sch-bar ${st}${late ? ' late' : ''}" style="${span(c.tApproach, end)}" title="${esc(tip)}"><span>${esc(c.name.replace(/^MV /, ''))}</span></i>`;
      if (!gone && c.tide && c.sailBy >= T0 && c.sailBy - TIDE_OPEN <= T1) h += `<i class="sch-tide" style="${span(c.sailBy - TIDE_OPEN, c.sailBy)}" title="${esc(`${c.name}: tide-bound, she can sail ${hhmm(c.sailBy - TIDE_OPEN)}–${hhmm(c.sailBy)}${c.tide.misses ? ` (missed ${c.tide.misses} tide${c.tide.misses > 1 ? 's' : ''})` : ''}`)}"></i>`;
      if (!gone && c.sailBy >= 0 && c.sailBy >= T0 && c.sailBy <= T1) h += `<i class="sch-win" style="left:${pct(c.sailBy)}%" title="${esc(`${c.name}: window till ${hhmm(c.sailBy)}`)}"></i>`;
      if (fc >= 0 && Number.isFinite(fc) && fc <= T1) h += `<i class="sch-fc${late ? ' late' : ''}" style="left:${pct(fc)}%" title="${esc(`${c.name}: forecast last box ${hhmm(fc)}${c.deadline > 0 ? `, due by ${hhmm(c.deadline)}` : ''}`)}"></i>`;
    }
    // Ships waiting at anchor for this berth, and ships expected (planned arrival to window end).
    for (const a of sim.anchorage) if ((a.visit.berth ?? 0) === b.id) {
      h += `<i class="sch-bar anc now" style="${span(a.arrived, sim.t)}" title="${esc(`${a.visit.name} at anchor since ${hhmm(a.arrived)} (${mins(sim.t - a.arrived)}), waiting for ${b.name.toLowerCase()}; window till ${hhmm(a.visit.sailBy * 60)}`)}"><span>⚓ ${esc(a.visit.name.replace(/^MV /, ''))}</span></i>`;
      // Then her stay, once the berth should be free (as for an expected ship).
      const from = Math.max(busyTill, sim.t), sail = a.visit.sailBy * 60;
      h += `<i class="sch-bar exp" style="${span(from, Math.max(sail, from + 1800))}" title="${esc(`${a.visit.name}: in once ${b.name.toLowerCase()} is free, about ${hhmm(from)}; window till ${hhmm(sail)}`)}"><span>${esc(a.visit.name.replace(/^MV /, ''))}</span></i>`;
      busyTill = Math.max(sail, from + 1800);
    }
    // Expected ships, one after another: each from her ETA, or from when the berth should be free (the stretch
    // before that, hatched: she'd wait at anchor).
    if (sim.anchorage.some((a) => (a.visit.berth ?? 0) === b.id)) busyTill = Math.max(busyTill, sim.t + 1800);
    for (const e of sim.expected) if ((e.visit.berth ?? 0) === b.id && e.visit.eta * 60 <= T1) {
      const eta = e.visit.eta * 60, sail = e.visit.sailBy * 60, from = Math.max(eta, busyTill);
      const tip = `${e.visit.name} expected: ETA ${hhmm(eta)}, window till ${hhmm(sail)}${from > eta ? `; ${b.name.toLowerCase()} busy till about ${hhmm(from)}: she would wait at anchor` : ''}`;
      if (from > eta) h += `<i class="sch-bar anc exp-w" style="${span(eta, from)}" title="${esc(tip)}"></i>`;
      h += `<i class="sch-bar exp" style="${span(from, Math.max(sail, from + 1800))}" title="${esc(tip)}"><span>${esc(e.visit.name.replace(/^MV /, ''))}</span></i>`;
      busyTill = Math.max(sail, from + 1800);
    }
    h += `<i class="sch-now" style="left:${pct(sim.t)}%"></i></div></div>`;
  }
  return h + '</div>';
}

/** The anchorage chip on the map: ships waiting off the port, and the next one due. Empty when there's nothing to say. */
export function anchorageHtml(sim: Sim): string {
  if (!sim.scenario.schedule) return '';
  const rows = sim.anchorage.map((a) => `<div><b>${esc(a.visit.name)}</b> <span class="dim">for ${esc(sim.berths[a.visit.berth ?? 0]?.name.toLowerCase() ?? 'berth 1')}, ${mins(sim.t - a.arrived)}</span></div>`);
  const next = sim.expected[0];
  if (next) rows.push(`<div class="dim">next due: ${esc(next.visit.name)}, ETA ${hhmm(next.visit.eta * 60)}</div>`);
  if (!rows.length) return '';
  return `<div class="anc-h">⚓ ${term('Anchorage', sim.anchorage.length ? `At anchor (${sim.anchorage.length})` : 'Anchorage')}</div>${rows.join('')}`;
}
