/**
 * M7 stations view (owner, 2026-12-30): an optional view for the yard Acts. The terminal as a transit diagram: the
 * crane feed (tractors) is an amber loop, the road trucks a blue line, and the transfer points are the interchanges
 * where the two meet. Each station carries its own figures and controls, so there are no side panels: the TP jobs sit
 * on the TP cards, the block plan, orders and dig-out list in Block A, the holding rule (#107) at Holding.
 * Read-only HTML over sim state; every tap is a named action (the yard console's own, plus hold.rule / hold.call).
 */
import { YARD_QUEUE_CAP, type Sim } from '../sim/sim';
import type { YardPieces, DigItem } from './yard';
import { term, mins } from './fmt';
import { tickerHtml } from './radio';
import { CRANE_TINT } from './cranes';

const HOLD_STATES = new Set(['waitHold', 'toHold', 'atHold']);
const TROUBLE_STATES = new Set(['waitTrouble', 'toTrouble', 'atTrouble']);
const ROAD_STATES = new Set(['outside', 'toGateLine', 'atGateLine']);

/** The whole view: one grid, each card a direct child (so a redraw replaces only the cards that changed). */
export function stationsHtml(sim: Sim, p: YardPieces): string {
  // TP cards left to right in the order the TPs stand along the block (as the caps and the plan show them).
  p = { ...p, tps: [...p.tps].sort((a, b) => sim.layout.net.stands[a.stand].x - sim.layout.net.stands[b.stand].x) };
  const land = sim.landside;
  const hs = sim.radio.health, h = hs[hs.length - 1];
  const win = hs.slice(-15);
  const rate = win.length >= 2 && win[win.length - 1].t > win[0].t ? ((win[win.length - 1].moves - win[0].moves) * 3600) / (win[win.length - 1].t - win[0].t) : -1;
  const waitPct = win.length ? win.reduce((a, x) => a + x.craneWait, 0) / win.length : -1;
  const trucks = land?.trucks ?? [];
  const road = trucks.filter((k) => ROAD_STATES.has(k.state));
  const atGate = trucks.filter((k) => k.state === 'toGate' || k.state === 'atGate');
  const hold = trucks.filter((k) => HOLD_STATES.has(k.state));
  const trouble = trucks.filter((k) => TROUBLE_STATES.has(k.state));
  const outHour = trucks.filter((k) => k.tOut > 0 && sim.t - k.tOut <= 3600).length;
  const holdCap = sim.layout.net.stands.filter((s) => s.kind === 'hold').length;
  const pool = sim.tractors.filter((t) => t.leg === 'inPool' || t.leg === 'toPool');
  const cr = sim.quayCranes.filter((c) => c.seq.length);
  const call = sim.calls[sim.activeCall];
  const shipName = call?.name ?? '';
  const done = cr.reduce((a, c) => a + c.stats.moves, 0), total = cr.reduce((a, c) => a + c.seq.length, 0);
  const lvl = (v: number, warn: number, bad: number) => (v < 0 ? '' : v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok');
  const held = sim.truckRule === 'ship' && sim.heldForShip();
  // Dig-out jobs (housekeeping) sit at the station where the box's truck is now: a TP card, Holding, the trouble
  // window or the gate; booked trucks not here yet at the gate; exports the crane needs on the crane's card.
  const digFor = new Map<number, DigItem[]>();
  const add = (key: number, d: DigItem) => { const a = digFor.get(key) ?? []; a.push(d); digFor.set(key, a); };
  const truckOf = (d: DigItem) => (d.truck >= 0 ? land?.truck(d.truck) : undefined);
  const notHere: DigItem[] = [], forCrane: DigItem[] = [];
  for (const d of p.digs) {
    const k = truckOf(d);
    if (k && k.state !== 'gone' && k.state !== 'leaving') add(k.id, d); else if (d.imp) notHere.push(d); else forCrane.push(d);
  }
  const digBtn = (d: DigItem, why = '') => `<button class="dig ${d.k} ${d.on ? 'on' : ''}" data-action="yard.dig:${d.bay}-${d.row}" title="Dig out ${d.pos}: ${d.label}; ${d.above} box${d.above > 1 ? 'es' : ''} on top. Tap, then tap where the top box goes">⛏ ${d.pos} <span>· under ${d.above}</span>${why ? ` <span class="dim">· ${why}</span>` : ''}</button>${d.state}`;
  const digsOf = (id: number) => (digFor.get(id) ?? []).map((d) => `<div class="sv-dig">${digBtn(d)}</div>`).join('');
  const out: string[] = [];

  // The lines (behind the cards): an amber loop and a blue line open at the bottom (in at the right, out at the left).
  // Every crane move is one tractor trip (a box to or from the yard), so the crane's rate is the loop's.
  out.push(`<div class="sv-line amb" aria-hidden="true"><svg><rect width="100%" height="100%" rx="30" class="body"/><rect width="100%" height="100%" rx="30" class="dash"/></svg>`
    + `<span class="sv-ll" title="The terminal tractors carrying boxes between the ship's crane${cr.length > 1 ? 's' : ''} and the yard, and how many boxes they move an hour">Tractors<span class="wide"> · crane ↔ yard</span> · ${sim.tractors.length - pool.length} working${rate >= 0 ? ` · ${Math.round(rate)} boxes/h` : ''}</span></div>`);
  out.push(`<div class="sv-line blu" aria-hidden="true"><svg><rect width="100%" height="100%" rx="30" class="body"/><rect width="100%" height="100%" rx="30" class="dash"/></svg>`
    + `<span class="sv-ll">Trucks</span></div>`);

  // Ship-to-shore crane: the station everything feeds (pillars: the crane first).
  // Two or more cranes on the ship: one line each (moves done and rate since it started), the total above.
  const perCrane = cr.length > 1 ? `<div class="sv-crl">${cr.map((c) => { const hrs = c.stats.tFirst >= 0 ? (sim.t - c.stats.tFirst) / 3600 : 0; return `<span><i style="background:${CRANE_TINT[c.id % CRANE_TINT.length]}"></i><b>${c.name}</b> ${c.stats.moves}/${c.seq.length}${hrs > 0.2 ? ` · ${Math.round(c.stats.moves / hrs)}/h` : ''}</span>`; }).join('')}</div>` : '';
  out.push(`<div class="sv-card sv-sts hero"><i class="sv-dot bt"></i><div class="sv-hd"><b>${cr.length > 1 ? `${cr.length} cranes` : cr[0]?.name ?? 'STS'}</b><span class="dim">${shipName}${total ? ` · ${done} / ${total}` : ''}</span></div>`
    + `<div class="sv-kp"><b class="big">${rate >= 0 ? Math.round(rate) : '–'}</b><span>moves/h<br><em class="${lvl(waitPct, 10, 25)}">${waitPct >= 0 ? `waited ${Math.round(waitPct)} % (15 min)` : 'no wait figure yet'}</em></span></div>`
    + `${perCrane}${p.loads}${forCrane.length ? `<div class="sv-digs"><span class="lbl">dig out for the crane</span>${forCrane.map((d) => `<div class="sv-dig">${digBtn(d)}</div>`).join('')}</div>` : ''}</div>`);
  out.push(`<div class="sv-card sv-pool"><i class="sv-dot r"></i><div class="sv-hd"><b>${term('Pool', 'Tractor pool')}</b></div><div class="sv-kp sm"><b>${pool.length}</b><span>${pool.length ? pool.map((t) => t.name).join(', ') : 'none parked'}</span></div></div>`);
  out.push(`<div class="sv-card sv-yq"><i class="sv-dot l"></i><div class="sv-hd"><b>${term('YardQueue', 'Yard queue')}</b></div><div class="sv-kp sm"><b class="${sim.yardQueue.length ? 'warn' : ''}">${sim.yardQueue.length}/${YARD_QUEUE_CAP}</b><span>${sim.yardQueue.length ? 'tractors waiting for a TP' : 'none waiting for a TP'}</span></div></div>`);

  // Transfer points: the job cards (the console's own rows and actions) and the interchange capsules on the lines.
  const atTp = (stand: number) => trucks.filter((k) => k.stand === stand && (k.state === 'atTP' || k.state === 'toTP')).map((k) => digsOf(k.id)).join('');
  p.tps.forEach((tp, i) => out.push(`<div class="sv-card sv-tp ${tp.busy ? '' : 'idle'}" style="grid-area:tp${i}"><div class="sv-hd"><b>${tp.name}</b></div><div class="jobs">${tp.html || '<div class="dim">empty</div>'}</div>${atTp(tp.stand)}</div>`));
  // The interchanges sit over the bay each TP stands by, lined up with the block plan's columns below (owner:
  // travel distance informs choices). `--c` = the bay column the TP stands by (the plan's aisle row uses the same rule).
  const zone = sim.rs[sim.scenario.stint?.rs ?? 0]?.zone ?? 0, bays = sim.yard.baysInZone(zone), n = bays.length;
  // The same nearest-bay rule as the plan's aisle row, so the marker and the plan's TP chip share a column.
  const nearBay = (x: number) => bays.reduce((best, b, i) => (Math.abs(sim.yard.bayX(b) - x) < Math.abs(sim.yard.bayX(bays[best]) - x) ? i : best), 0);
  out.push(`<div class="sv-caps" aria-hidden="true" style="--n:${n}">${p.tps.map((tp) => `<i class="cap ${tp.busy ? 'on' : ''}" style="--c:${nearBay(sim.layout.net.stands[tp.stand].x)}"><span>${tp.name}</span></i>`).join('')}</div>`);

  // Block A: the plan you tap, the machines' orders and what to dig out.
  out.push(`<div class="sv-card sv-blk"><div class="sv-hd"><b>Block plan</b><span class="dim">tap a TP job, then a stack · tap a stack to move its top box</span>${p.slotsBtn}</div>`
    + `<div class="sv-planw">${p.plan}${p.legend}<div class="sv-ord">${p.orders}</div></div>`
    + `<h4>What cost you time</h4>${p.traces}</div>`);

  // Landside: holding (the #107 rule), trouble window, in-gate with the queue on the road, out-gate.
  // Call forward only matters under Ship first (under First come every truck already takes the next free TP).
  const parked = hold.filter((k) => k.state === 'atHold').length;
  const holdRows = hold.map((k) => `<div class="sv-trk"><span class="vb trk">${k.plate}</span><span class="dim">${k.state !== 'atHold' ? 'driving in' : k.called ? 'called forward' : held ? 'held for the ship' : 'waiting for a TP'}</span>`
    + (k.called ? '<span class="ok">✓ next free TP</span>' : sim.truckRule === 'ship' ? `<button class="small" data-action="hold.call:${k.id}" title="Send this truck to the next free TP now, whatever the rule">Call forward ▸</button>` : '') + `</div>${digsOf(k.id)}`).join('');
  out.push(`<div class="sv-card sv-hold valve"><i class="sv-dot l"></i><div class="sv-hd"><b>${term('Holding', 'Holding area')}</b><span class="dim">${parked} / ${holdCap}${hold.length > parked ? ` · ${hold.length - parked} driving in` : ''}</span></div>`
    + `<div class="seg" role="group" aria-label="When trucks leave the holding area"><button class="${sim.truckRule === 'ship' ? 'on' : ''}" data-action="hold.rule:ship" aria-pressed="${sim.truckRule === 'ship'}" title="Trucks wait here while the ship's tractors need the free TPs">Ship first</button><button class="${sim.truckRule === 'first' ? 'on' : ''}" data-action="hold.rule:first" aria-pressed="${sim.truckRule === 'first'}" title="Each truck takes the next free TP, first come first served">First come</button></div>`
    + `<div class="note ${held ? 'warn' : ''}">${sim.truckRule === 'ship' ? (held ? `holding trucks: ${sim.tractorsWantingTp()} tractor${sim.tractorsWantingTp() === 1 ? '' : 's'} want the ${sim.freeYardTps()} free TP${sim.freeYardTps() === 1 ? '' : 's'}` : 'trucks may go: a TP is spare') : 'each truck takes the next free TP'}</div>${holdRows}</div>`);
  out.push(`<div class="sv-card sv-trb mini"><i class="sv-dot l"></i><div class="sv-hd"><b>${term('Trouble', 'Trouble window')}</b><span class="dim">${trouble.length}</span></div>${trouble.length ? trouble.map((k) => `<div class="sv-trk"><span class="vb trk">${k.plate}</span><span class="dim">${k.state === 'atTrouble' ? 'at the window' : 'waiting'}</span></div>${digsOf(k.id)}`).join('') : '<div class="note dim">nobody</div>'}</div>`);
  out.push(`<div class="sv-card sv-gate"><i class="sv-dot l"></i><div class="sv-hd"><b>In-gate</b><span class="dim">${atGate.length} at the lanes</span></div><div class="sv-kp sm"><b class="${lvl(road.length, 6, 12)}">${road.length}</b><span>waiting to come in${h && h.outside ? `<br>${h.outside} still on the public road` : ''}</span></div>`
    + [...road, ...atGate].filter((k) => digFor.has(k.id)).map((k) => `<div class="sv-trk"><span class="vb trk">${k.plate}</span><span class="dim">${ROAD_STATES.has(k.state) ? 'queuing' : 'at the gate'}</span></div>${digsOf(k.id)}`).join('')
    + (notHere.length ? `<div class="sv-digs"><span class="lbl">booked, not here yet</span>${notHere.map((d) => `<div class="sv-dig">${digBtn(d, d.label.replace(/^truck /, ''))}</div>`).join('')}</div>` : '')
    + `<div class="sv-road">${road.slice(0, 14).map((k) => `<i class="${k.kind === 'PICK' ? 'pk' : 'dr'}" title="${k.plate}: ${k.kind === 'PICK' ? 'collecting an import' : 'bringing an export'}"></i>`).join('')}${road.length > 14 ? `<span class="dim">+${road.length - 14}</span>` : ''}</div></div>`);
  out.push(`<div class="sv-card sv-out"><i class="sv-dot r"></i><div class="sv-hd"><b>Out-gate</b></div><div class="sv-kp sm"><b>${outHour}</b><span>out in the last hour${h && h.turn >= 0 ? `<br>turn ${mins(h.turn * 60)}` : ''}</span></div></div>`);
  out.push(`<div class="sv-radio">${tickerHtml(sim)}</div>`);
  return out.join('');
}
