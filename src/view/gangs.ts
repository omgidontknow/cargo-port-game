/**
 * Step E, E3: the shift manager's strip (STEP_E_PLAN §3 E3). One row of gangs (who has one, who's walking, who is
 * coming on overtime), then each berth's header: her ship against her window or tide, step in / hand back, and the
 * berth's tractors. Read-only HTML over sim state; its buttons are named actions (main.ts sends the commands).
 */
import type { Sim, Crane } from '../sim/sim';
import { hhmm } from '../sim/quay/supervisor';
import { lastBox } from '../sim/quay/forecast';
import { CALLOUT_MIN, CALLOUT_TRAVEL, freeGangs, gangsFor, gangsOn, holds, taken } from '../sim/quay/gangs';
import { tideOutcome, tideText } from '../sim/quay/tide';
import { nextShiftChange, shiftIndex } from '../data/shifts';
import { OVERTIME_HOUR_GBP } from '../data/costs';
import { term } from './fmt';
import { plansNow } from './lanes';

export interface MgrUi { sel: number | null }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** Shown in the manager's seat (with a gang pool, or two berths). */
export function mgrWanted(sim: Sim): boolean { return sim.manager; }

function state(sim: Sim, cr: Crane): { cls: string; text: string; tip: string } {
  const down = cr.downUntil >= 0 && sim.t < cr.downUntil;
  const co = sim.pool?.callouts.find((c) => c.crane === cr.id && sim.t < c.until);
  const berth = sim.berths[cr.berth].name.toLowerCase();
  if (cr.active && cr.gangTo !== undefined && cr.gangTo >= 0) return { cls: 'g-leave', text: `${cr.name} → ${sim.cranes[cr.gangTo].name}`, tip: `${cr.name}'s gang goes to ${sim.cranes[cr.gangTo].name} after its bay in hand` };
  if (cr.active && cr.gangTo === -2) return { cls: 'g-leave', text: `${cr.name} stops`, tip: `no gang for ${cr.name} this shift: it stops after its bay in hand` };
  if (cr.active) return { cls: down ? 'g-on g-down' : 'g-on', text: `${cr.name}${down ? ' ⚠' : ''}`, tip: `${cr.name}, ${berth}: gang working${co ? ' (call-out, on overtime)' : ''}${down ? '; crane broken down' : ''}` };
  if (cr.joinAt >= 0) return { cls: 'g-come', text: `${cr.name} ◔ ${hhmm(cr.joinAt)}`, tip: `${cr.name}, ${berth}: ${co ? 'call-out gang' : 'a gang'} on its way, on at ~${hhmm(cr.joinAt)}` };
  return { cls: 'g-off', text: cr.name, tip: `${cr.name}, ${berth}: parked, no gang` };
}

/** The gang row and the selected crane's choices. */
function gangRow(sim: Sim, ui: MgrUi): string {
  const p = sim.pool;
  if (!p) return '';
  const sh = shiftIndex(sim.t), on = gangsOn(sim), free = freeGangs(sim);
  const cos = p.callouts.filter((c) => sim.t < c.until).length;
  const next = nextShiftChange(sim.t), nextN = gangsFor(sim, sh + 1);
  let h = `<div class="g-head"><span class="title">${term('Gang', 'Gangs')}</span> <b>${on}</b> on${cos ? ` (${p.size} + ${cos} call-out${cos > 1 ? 's' : ''})` : ''}`
    + ` · <b class="${free ? 'g-free' : ''}">${free}</b> free · ${hhmm(next)} shift: ${nextN}</div><div class="g-row">`;
  for (const cr of sim.cranes) {
    const s = state(sim, cr);
    h += `<button class="g-chip ${s.cls}${ui.sel === cr.id ? ' sel' : ''}" data-action="mgr.crane:${cr.id}" title="${esc(s.tip)}">${esc(s.text)}</button>`;
  }
  h += '</div>';
  const cr = ui.sel !== null ? sim.cranes[ui.sel] : null;
  if (!cr) return h;
  const acts: string[] = [];
  if (cr.active && !(cr.gangTo !== undefined && cr.gangTo !== -1)) {
    for (const o of sim.cranes) if (o !== cr && !taken(sim, o) && !(o.handTo !== undefined && o.handTo >= 0)) acts.push(`<button class="small" data-action="mgr.gangTo:${o.id}" title="${esc(`${cr.name} finishes its bay in hand; its other bays go to its mates; the gang walks to ${o.name}`)}">Its gang to ${o.name}</button>`);
  } else if (!taken(sim, cr)) {
    if (free > 0) acts.push(`<button class="small" data-action="mgr.free" title="A gang already paid for this shift walks over (~15 min)">Free gang here</button>`);
    const at = sim.t + CALLOUT_TRAVEL;
    if (at < next) acts.push(`<button class="small" data-action="mgr.callout" title="${esc(`In at ~${hhmm(at)}; paid at least ${CALLOUT_MIN / 3600} h at the overtime rate; home at ${hhmm(next)}`)}">Call out (~£${Math.round(OVERTIME_HOUR_GBP * CALLOUT_MIN / 3600).toLocaleString('en-GB')}, in ~${hhmm(at)})</button>`);
  }
  // The end crane facing the other berth can go there.
  for (const b of sim.berths) {
    if (Math.abs(b.id - cr.berth) !== 1) continue;
    const own = sim.berths[cr.berth].cranes;
    const end: Crane = b.id > cr.berth ? own[own.length - 1] : own[0];
    if (end === cr && own.length > 1 && !(cr.handTo !== undefined && cr.handTo >= 0)) acts.push(`<button class="small" data-action="mgr.hand:${b.id}" title="${esc(`${cr.name} finishes its bay in hand, then goes to ${b.name.toLowerCase()} with its gang and a share of the tractors`)}">Hand ${cr.name} to ${b.name.toLowerCase()}</button>`);
  }
  if (!acts.length) acts.push(`<span class="dim">${holds(cr) && !cr.active ? `${cr.name}'s gang is on its way` : 'nothing to do with it now'}</span>`);
  return h + `<div class="g-acts"><b>${cr.name}</b> ${acts.join(' ')} <button class="small" data-action="mgr.crane:${cr.id}">✕</button></div>`;
}

/** A berth's header: her ship, forecast against her window or tide, step in / hand back, her tractors. */
export function berthHead(sim: Sim, b: number): string {
  const berth = sim.berths[b], call = sim.calls[berth.call];
  const mine = sim.steppedIn.has(b);
  const fleet = sim.tractors.filter((t) => t.berth === b).length;
  let ship = '<span class="dim">no ship working</span>';
  if (call && call.status === 'working') {
    const plans = sim.inBerth(b, () => plansNow(sim));
    const fc = lastBox(plans);
    const late = call.deadline > 0 && Number.isFinite(fc) && fc > call.deadline;
    const tide = call.tide ? sim.inBerth(b, () => tideText(tideOutcome(sim, call, plans), call)) : '';
    ship = `${esc(call.name)} · forecast <b class="${late ? 'bad' : 'ok'}">~${Number.isFinite(fc) ? hhmm(fc) : '?'}</b>${call.deadline > 0 ? ` · due ${hhmm(call.deadline)}` : ''}`
      + `${call.tide ? ` · ${term('Tide', 'tide')} ${hhmm(call.sailBy)}${tide ? `: <b class="${/makes/.test(tide) ? 'ok' : 'bad'}">${esc(tide)}</b>` : ''}` : ''}`;
  }
  const other = sim.berths.find((o) => Math.abs(o.id - b) === 1);
  const lend = other ? `<button class="small" data-action="mgr.lend:${b}" title="${esc(`Two of ${berth.name.toLowerCase()}'s tractors join ${other.name.toLowerCase()}'s fleet, each once its trip is done`)}">Lend 2 tractors →${other.name.replace(/^Berth /, 'B')}</button>` : '';
  return `<div class="b-head${mine ? ' mine' : ''}"><b>${esc(berth.name)}</b> ${ship}<span class="grow"></span><span class="dim" title="tractors in its fleet">${fleet} tractors</span> ${lend}`
    + ` <button class="small${mine ? '' : ' primary'}" data-action="${mine ? 'mgr.handBack' : 'mgr.stepIn'}:${b}" title="${mine ? 'Its supervisor runs it again and answers its open calls' : 'Its calls and split come to you'}">${mine ? 'Hand back' : 'Step in'}</button></div>`;
}

/** The manager's strip: the gangs row (a gang pool only). */
export function mgrHtml(sim: Sim, ui: MgrUi): string {
  const g = gangRow(sim, ui);
  return g ? `<div class="mgr">${g}</div>` : '';
}
