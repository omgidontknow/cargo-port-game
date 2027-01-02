/**
 * M7 stations view (owner, 2026-12-30): an optional view for the yard Acts. The terminal as a transit diagram: the
 * crane feed (tractors) is an amber loop, the road trucks a blue line, and the transfer points are the interchanges
 * where the two meet. Each station carries its own figures and controls, so there are no side panels: the TP jobs sit
 * on the TP cards, the block plan, orders and dig-out list in Block A, the holding rule (#107) at Holding.
 * Read-only HTML over sim state; every tap is a named action (the yard console's own, plus hold.rule / hold.call).
 */
import { spark, rateAt } from './pulse';
import { YARD_QUEUE_CAP, VESSEL_NAMES, type Sim } from '../sim/sim';
import type { YardPieces, DigItem } from './yard';
import { term, mins, hhmm } from './fmt';
import { nextShip, plansNow } from './lanes';
import { lastBox } from '../sim/quay/forecast';
import { truckCastHtml } from './truckcast';
import { berthStatus, berthViewBox } from './berth';
import { CRANE_TINT } from './cranes';
import { thisShipFigures, pastChips, momentsHtml, inMin } from './shipcards';

// Owner: only trucks parked in the holding area are listed there (they are the ones a call forward can move); a truck
// waiting at the gate for room in holding is listed at the gate, one driving across is counted as driving in.
const HOLD_STATES = new Set(['toHold', 'atHold']);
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
  // Trucks out of the gate move to land.done when they leave the site, so count there (and any still on the road out).
  const outHour = [...(land?.done ?? []), ...trucks].filter((k) => k.tOut > 0 && sim.t - k.tOut <= 3600).length;
  const holdCap = sim.layout.net.stands.filter((s) => s.kind === 'hold').length;
  const pool = sim.tractors.filter((t) => t.leg === 'inPool' || t.leg === 'toPool');
  const multi = (sim.scenario.callBerths?.length ?? 0) > 0;
  const cr = (multi ? sim.cranes : sim.quayCranes).filter((c) => c.seq.length);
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
  // One control per dig-out (owner): what is needed and how far it has got, in the same button.
  const digTxt = (d: DigItem): [string, string, string] => {
    if (d.st === 'now') return ['▶', d.left > 0 ? `digging · ${d.left} more` : 'digging', 'digging now; tap to order another move'];
    if (d.st === 'done') return ['✓', 'ordered', 'every move it needs is ordered: on top once they are done'];
    if (d.st === 'part') return ['◐', `${d.queued} ordered · ${d.left} more`, `${d.queued} move${d.queued > 1 ? 's' : ''} ordered, ${d.left} more needed: tap, then tap where the top box goes`];
    if (d.st === 'warn') return ['⚠', 'a box lands on it', 'a queued move puts a box on top of it'];
    return ['', `under ${d.above}`, `${d.above} box${d.above > 1 ? 'es' : ''} on top: tap, then tap where the top box goes`];
  };
  const digBtn = (d: DigItem, why = '') => { const [ic, txt, tip] = digTxt(d); return `<button class="dig ${d.k} st-${d.st} ${d.on ? 'on' : ''}" data-action="yard.dig:${d.bay}-${d.row}" title="Dig out ${d.pos} (${d.label}): ${tip}">${ic ? `${ic} ` : ''}${d.pos} <span>· ${txt}</span>${why ? ` <span class="dim">· ${why}</span>` : ''}</button>`; };
  const digsOf = (id: number) => (digFor.get(id) ?? []).map((d) => `<div class="sv-dig">${digBtn(d)}</div>`).join('');
  /** A truck's dig-outs inside its own row (one line on a desktop). */
  const digsIn = (id: number) => (digFor.get(id) ?? []).map((d) => `<span class="sv-dig in">${digBtn(d)}</span>`).join('');
  const out: string[] = [];
  // Sparklines (owner): the last 30 one-minute health samples, as on the KPI tiles (same scales and amber lines).
  const last = hs.slice(-30), off = hs.length - last.length;
  const sp = (svg: string, tip: string) => `<div class="sv-sp" title="${tip}">${svg}</div>`;
  // Owner: the dots run at the line's flow rate (crane moves an hour; trucks out an hour) and stop when nothing moves.
  // The rate is rounded to steps so the line is not redrawn (and its dots restarted) on every small change.
  const flow = (perH: number, ref: number, base: number) => {
    if (perH <= 0) return 'style="--dur:0s" data-flow="0"';
    const step = Math.max(1, Math.round(perH / 5) * 5);
    return `style="--dur:${Math.min(12, Math.max(0.5, (base * ref) / step)).toFixed(2)}s" data-flow="${step}"`;
  };

  // The lines (behind the cards): an amber loop and a blue line open at the bottom (in at the right, out at the left).
  // Every crane move is one tractor trip (a box to or from the yard), so the crane's rate is the loop's.
  out.push(`<div class="sv-line amb" aria-hidden="true" ${flow(rate, 30, 1.6)}><svg><rect width="100%" height="100%" rx="30" class="body"/><rect width="100%" height="100%" rx="30" class="dash"/></svg></div>`);
  // Owner: the dots must flow, not jump back. The label lives in its own element (same place as the line), so a new
  // figure in it does not redraw the line and restart its dots; main.ts also starts new dots in phase (#stations).
  out.push(`<div class="sv-line amb lbl" aria-hidden="true"><span class="sv-ll" title="The terminal tractors carrying boxes between the ship's crane${cr.length > 1 ? 's' : ''} and the yard, and how many boxes they move an hour">Tractors<span class="wide"> · crane ↔ yard</span> · ${sim.tractors.length - pool.length} working${rate >= 0 ? ` · ${Math.round(rate)} boxes/h` : ''}</span></div>`);
  out.push(`<div class="sv-line blu" aria-hidden="true" ${flow(outHour, 20, 2.6)}><svg><rect width="100%" height="100%" rx="30" class="body"/><rect width="100%" height="100%" rx="30" class="dash"/></svg></div>`);
  out.push(`<div class="sv-line blu lbl" aria-hidden="true"><span class="sv-ll" title="Road trucks through the terminal, and how many left in the last hour">Trucks · ${outHour}/h</span></div>`);

  // Ship-to-shore crane: the station everything feeds (pillars: the crane first).
  // Two or more cranes on the ship: one line each (moves done and rate since it started), the total above.
  const perCrane = cr.length > 1 ? `<div class="sv-crl">${cr.map((c) => { const hrs = c.stats.tFirst >= 0 ? (sim.t - c.stats.tFirst) / 3600 : 0; return `<span><i style="background:${CRANE_TINT[c.id % CRANE_TINT.length]}"></i><b>${c.name}</b> ${c.stats.moves}/${c.seq.length}${hrs > 0.2 ? ` · ${Math.round(c.stats.moves / hrs)}/h` : ''}</span>`; }).join('')}</div>` : '';
  const topAt = out.length;
  out.push(`<div class="sv-card sv-sts hero"><i class="sv-dot bt"></i><div class="sv-kp"><b class="nm">${cr.length > 1 ? `${cr.length} cranes` : cr[0]?.name ?? 'STS'}</b><b class="big">${rate >= 0 ? Math.round(rate) : '–'}</b><span>moves/h<br><em class="${lvl(waitPct, 10, 25)}">${waitPct >= 0 ? `waited ${Math.round(waitPct)} % (15 min)` : 'no wait figure yet'}</em></span>`
    + '</div>'
    + sp(spark(last.map((_, i) => rateAt(hs, off + i)), 30), 'Crane moves an hour, last 30 minutes') + `${perCrane}${p.loads}<div class="sv-digs crane" title="Boxes the crane needs soon that are buried: dig them out before it asks">${forCrane.length ? `<div class="sv-dig">${digBtn(forCrane[0])}${forCrane.length > 1 ? `<span class="dim">+${forCrane.length - 1} more</span>` : ''}</div>` : '<div class="dim sv-none">Nothing the crane needs is buried</div>'}</div></div>`);
  // Act I · 3d (owner 2027-01-02): a yard fed from two berths shows a ship card per berth. Each card is drawn with the
  // sim's berth context set to its berth (inBerth sets it and puts it back; nothing in the sim changes).
  const berthCards = (nid = -1): { ship: string; next: string; nextHd: string; estAt: number; nxName: string } => {
    const cr = sim.quayCranes.filter((c) => c.seq.length);
    const call = sim.calls[sim.activeCall];
    const shipIn = !!call && call.status !== 'gone' && call.status !== 'departing';
    const nx = nextShip(sim), pend = sim.berths[call?.berth ?? sim.cur]?.pending;
    const nextAt = nx ? nx.at : pend ? pend.arriveAt : -1;
    const done = call?.moves ?? 0, total = cr.reduce((a, c) => a + c.seq.filter((id) => sim.wis[id].order >= 0).length, 0);
    const restows = cr.reduce((a, c) => a + c.seq.filter((id) => sim.wis[id].kind.startsWith('RESTOW') && sim.wis[id].status !== 'DONE').length, 0);
    // Owner (2027-01-01): the ships in their own card. This ship: where she is and how far her work has got; the
    // next: when she comes, and how many of her export boxes are in the yard and how many have another box on top.
    const sc = sim.scenario, nextId = pend && pend.id >= 0 ? pend.id : nid >= 0 ? nid : sim.calls.length;
    const more = !!nx || !!pend || sim.calls.length < sc.calls;
    const nxName = (nx?.name ?? (sim.calls[nextId]?.name || VESSEL_NAMES[nextId % VESSEL_NAMES.length]));
    const nxLoad = sc.yardSeries?.sizes?.[nextId]?.[1] ?? sc.load;
    const mine = (id: number) => sim.buriedFor(id);
    // Owner (2027-01-01): one line: how many of her boxes are in the yard, and how many of those have a box on top.
    const boxes = (id: number, of: number) => { const b = mine(id); return `<div class="sv-shr" title="Her export boxes in the yard; in brackets, how many of them have another box on top (a dig-out before she can load them)"><span>her boxes in yard (buried)</span><b>${b.total}${of > 0 ? ` / ${of}` : ''} <em class="${b.buried ? 'warn' : 'ok'}">(${b.buried})</em></b></div>`; };
    // Expected arrival of the next ship when she comes in after this one sails (the Act's back-to-back calls): the
    // crane forecast's last box, then the 20 min lashing and let-go, 12 min off the berth, and the Act's gap (shipPlan.ts).
    const GO = 20 * 60, OFF = 12 * 60, gap = sc.callGapMinutes * 60;
    const estAt = nextAt >= 0 || !more || !call ? nextAt
      : call.status === 'departing' ? call.statusSince + OFF + gap
      : call.status === 'finishing' ? call.statusSince + GO + OFF + gap
      : (() => { const l = lastBox(plansNow(sim)); return Number.isFinite(l) ? Math.max(sim.t, l) + GO + OFF + gap : -1; })();
    // #116 (owner 2027-01-02, M12): this ship's targets, or her stage's phase line; the card keeps one height.
    const FIRST = 25 * 60;
    const nxBuried = more ? mine(nextId).buried : 0;
    const ts = thisShipFigures(sim, { done, total, restows, boxes: call ? boxes(call.id, 0) : '', nextName: nxName, nextAt: estAt, nextBuried: nxBuried, more, bst: shipIn ? berthStatus(sim) : '', noSkip: multi });
    // Owner (2027-01-01): this ship's figures and the live side-on picture in one card (berth.ts draws the svg every
    // frame from main.ts). The picture is as wide as the ship needs at the card's height: no empty quay either side.
    const vb = berthViewBox(sim), [, , vbW, vbH] = vb.split(' ').map(Number);
    const shipCard = `<div class="sv-card sv-ship cur sv-berth b${sim.cur + 1}${ts.late ? ' late' : ''}"><div class="sv-shc"><div class="sv-hd"><b>${multi ? sim.berths[sim.cur].name : 'This ship'}</b><span class="dim ${ts.late ? 'warn' : ''}">${ts.stat}</span></div>`
      + ts.html
      + `</div><div class="bvw" style="aspect-ratio:${vbW} / ${vbH}"><svg class="bv" data-berth="${sim.cur}" viewBox="${vb}" preserveAspectRatio="xMidYMax meet" role="img" aria-label="The ship at the berth, side on: her bays, the cranes and what they carry"></svg></div></div>`;
    const firstAt = nx?.anchored ? -1 : estAt >= 0 ? estAt + FIRST : -1;
    const nextHd = `<b>Next ship</b><span class="dim ${nextAt >= 0 && nextAt - sim.t < 15 * 60 ? 'warn' : ''}">${!more ? 'none this shift' : nx?.anchored ? 'at anchor' : nextAt >= 0 ? `due ${hhmm(nextAt)}` : 'after this one'}</span>`;
    const next = (more ? `<div class="sv-shn">${nxName}</div>` : '')
      + (more && !nx?.anchored && estAt >= 0 ? `<div class="sv-shr sv-eta" title="${nextAt >= 0 ? 'Her booked arrival at the berth' : 'Estimate: when the crane forecast says this ship’s last box goes, plus lashing, let-go and the time to clear the berth'}"><span>${nextAt >= 0 ? 'arrives' : 'expected'}</span><b>${nextAt >= 0 ? '' : '~'}${hhmm(estAt)}</b></div>` : '')
      + (more && firstAt >= 0 ? `<div class="sv-shr" title="Her first move: ${mins(FIRST)} after she arrives (tugs and mooring, then the lashers). Her boxes should be on top by then."><span>her first move</span><b>~${hhmm(firstAt)} <i>in ${inMin(firstAt - sim.t)}</i></b></div>` : '')
      + (more ? `${boxes(nextId, nxLoad)}<div class="sv-shr" title="Her boxes with another box on top: each one is a dig-out, and a wait for the crane if it is not done before her first move"><span>ready by her first move</span><b class="${nxBuried ? 'warn' : 'ok'}">${nxBuried ? `${nxBuried} to dig out` : '✓ all on top'}</b></div>` : '<div class="dim sv-none">No more ships this shift</div>');
    return { ship: shipCard, next, nextHd, estAt, nxName };
    };

  const bs = multi ? sim.berths.filter((x) => x.cranes.length).map((x) => x.id) : [sim.cur];
  // Two berths: the next new ship id goes to whichever berth frees first (the sim numbers ships as they arrive), so
  // each berth's next ship is told apart by the order of their expected arrivals.
  let cards = bs.map((b) => sim.inBerth(b, () => berthCards()));
  if (multi) {
    const waiting = bs.map((b, i) => ({ i, at: cards[i].estAt, pend: sim.berths[b].pending })).filter((x) => !(x.pend && x.pend.id >= 0))
      .sort((a, b) => (a.at < 0 ? Infinity : a.at) - (b.at < 0 ? Infinity : b.at));
    const ids = new Map(waiting.map((x, k) => [x.i, sim.calls.length + k]));
    cards = bs.map((b, i) => sim.inBerth(b, () => berthCards(ids.get(i) ?? -1)));
  }
  const shipCard = cards.map((c) => c.ship).join('');
  out.push(`<div class="sv-card sv-ship nx${multi ? ' multi' : ''}"><div class="sv-shc">${multi
    ? `<div class="sv-hd"><b>Next ships</b></div>${cards.map((c, i) => `<div class="sv-nxb"><div class="sv-hd sm"><b>${sim.berths[bs[i]].name}</b>${c.nextHd.replace('<b>Next ship</b>', '')}</div>${c.next}</div>`).join('')}`
    : `<div class="sv-hd">${cards[0].nextHd}</div>${cards[0].next}`}`
    + pastChips(sim)
    + '</div></div>');
  // Owner (2027-01-01): the top row in one strip: this ship, the ship at the berth (live, side on), the crane, the
  // next ship. The berth picture is drawn every frame by main.ts (berth.ts); it fills the row's height, never more.
  out.push(`<div class="sv-top${multi ? ' multi' : ''}">${momentsHtml(sim)}${shipCard}${out.splice(topAt).join('')}</div>`);
  out.push(`<div class="sv-card sv-pool"><i class="sv-dot r"></i><div class="sv-hd"><b>${term('Pool', 'Tractor pool')}</b></div><div class="sv-kp sm"><b>${pool.length}</b><span>${pool.length ? pool.map((t) => t.name).join(', ') : 'none parked'}</span></div></div>`);
  // Expected at the yard: tractors heading there from the crane (laden to a booked TP, laden with none yet, or empty for a box).
  const toYard = sim.tractors.filter((t) => t.leg === 'toQueue' || t.leg === 'toYard' || (t.leg === 'toDrop' && t.stand >= 0 && sim.layout.net.stands[t.stand].kind === 'yard'));
  const noTp = toYard.filter((t) => !(t.stand >= 0 && sim.layout.net.stands[t.stand].kind === 'yard')).length;
  out.push(`<div class="sv-card sv-yq"><i class="sv-dot l"></i><div class="sv-hd"><b>${term('YardQueue', 'Yard queue')}</b></div><div class="sv-kp sm"><b class="${sim.yardQueue.length ? 'warn' : ''}">${sim.yardQueue.length}/${YARD_QUEUE_CAP}</b><span>${sim.yardQueue.length ? 'tractors waiting for a TP' : 'none waiting for a TP'}</span></div>`
    + `<div class="sv-exp" title="Tractors on their way from the crane to the yard: with a box and a TP booked, with a box and no TP yet (they will queue here unless one frees), or empty and sent for a box">`
    + `<b>${toYard.length}</b> on the way from the crane${toYard.length ? ` · <span class="${noTp ? 'warn' : ''}">${noTp} without a TP</span>` : ''}</div></div>`);

  // Transfer points: the job cards (the console's own rows and actions) and the interchange capsules on the lines.
  // A truck at a TP whose box is buried: its dig-out takes the place of the job's "under N box" status (owner: the
  // two said the same thing). The dig button sits inside the job row; a tap on it digs, a tap elsewhere picks the job.
  const tpCard = (tp: YardPieces['tps'][number]) => {
    const ds = trucks.filter((k) => k.stand === tp.stand && (k.state === 'atTP' || k.state === 'toTP')).flatMap((k) => digFor.get(k.id) ?? []);
    // "import: no truck booked yet": the box kind reads as the label of the status after it (owner).
    let html = (tp.html || '<div class="dim">empty</div>').replace(/(<span class="jb"><i [^>]*><\/i>[^<]+)<\/span>/g, '$1:</span>')
      // The tag at the top right says only who (✓ RS1, ▶ RS2): "has it" / "on it" is in its hover text.
      .replace(/(<span class="jobst[^"]*"[^>]*>)([✓▶] RS\d+) (?:has it|on it)</g, '$1$2<');
    if (ds.length) {
      const swapped = html.replace(/<span class="js[^"]*" title="under [^"]*">under [^<]*<\/span>/, `<span class="js jdig">${digBtn(ds[0])}</span>`);
      return { html: swapped, rest: (swapped === html ? ds : ds.slice(1)).map((d) => `<div class="sv-dig">${digBtn(d)}</div>`).join('') };
    }
    return { html, rest: '' };
  };
  p.tps.forEach((tp, i) => { const c = tpCard(tp); out.push(`<div class="sv-card sv-tp ${tp.busy ? '' : 'idle'}${p.tps.length > 4 ? ' x8' : ''}" style="grid-area:tp${i}"><div class="sv-hd"><b>${tp.name}</b></div><div class="jobs">${c.html}</div>${c.rest}</div>`); });
  // The interchanges sit over the bay each TP stands by, lined up with the block plan's columns below (owner:
  // travel distance informs choices). `--c` = the bay column the TP stands by (the same rule as the reach stackers in the plan's aisle row).
  const zone = sim.rs[sim.scenario.stint?.rs ?? 0]?.zone ?? 0, bays = p.bays, n = bays.length;
  // Nearest bay, the same rule the aisle row uses for the reach stackers.
  const nearBay = (x: number) => bays.reduce((best, b, i) => (Math.abs(sim.yard.bayX(b) - x) < Math.abs(sim.yard.bayX(bays[best]) - x) ? i : best), 0);
  out.push(`<div class="sv-caps" aria-hidden="true" style="--n:${n}">${p.tps.map((tp) => `<i class="cap ${tp.busy ? 'on' : ''}" data-col="${nearBay(sim.layout.net.stands[tp.stand].x)}" style="--c:${nearBay(sim.layout.net.stands[tp.stand].x)}"><span>${tp.name}</span></i>`).join('')}</div>`);

  // Block A: the plan you tap, the machines' orders and what to dig out.
  // Owner: the reach stackers' order queues first, then the block plan under them.
  // Owner: each reach stacker's queue spans the gap between its pair of TP markers (RS2 between TP4 and TP3, RS1
  // between TP2 and TP1), so the queue sits over the TPs it serves. Only for the two-machine, four-TP layout.
  const capCols = p.tps.map((tp) => nearBay(sim.layout.net.stands[tp.stand].x)).sort((a, b) => a - b);
  const fit = !p.whole && sim.rs.filter((r) => r.zone === zone).length === 2 && capCols.length === 4;
  const ordStyle = fit ? ` style="--n:${n};--a0:${capCols[0]};--b0:${capCols[1]};--a1:${capCols[2]};--b1:${capCols[3]}"` : '';
  out.push(`<div class="sv-card sv-blk"><div class="sv-ord ${fit ? 'fit' : ''}"${ordStyle}>${p.orders}</div><div class="sv-hd"><b>Block plan</b></div>`
    + `<div class="sv-planw">${p.plan}${p.legend}</div>`
    + `<h4>What cost you time</h4>${p.traces}</div>`);

  // Landside: holding (the #107 rule), trouble window, in-gate with the queue on the road, out-gate.
  // Owner (2027-01-01): every truck at the gate lanes is listed (it was counted but only listed with a dig-out).
  // Call forward only matters under Ship first (under First come every truck already leaves as soon as its TP is free).
  const parked = hold.filter((k) => k.state === 'atHold').length;
  // A parked truck's state is the rule's (the note above says it), so a row is only: plate, its dig-out, its call.
  // Owner (2027-01-01): trucks driving in from the gate are listed too (under the parked ones), so no truck in the
  // terminal is missing from the view.
  const drivingIn = hold.filter((k) => k.state === 'toHold').map((k) => `<div class="sv-trk"><span class="vb trk">${k.plate}</span><span class="dim">driving in</span>${digsIn(k.id)}</div>`).join('');
  // Owner (2027-01-01): a pick-up whose box needs no digging says so ("box on top"); a buried one shows its dig-out.
  const onTop = (k: (typeof hold)[number]) => {
    if (k.kind !== 'PICK' || digFor.has(k.id)) return false;
    const c = sim.containers.get(k.box);
    return !!c && c.loc.k === 'yard' && c.loc.tier === sim.yard.stacks[c.loc.bay][c.loc.row].length - 1;
  };
  const holdRows = hold.filter((k) => k.state === 'atHold').map((k) => `<div class="sv-trk"><span class="vb trk">${k.plate}</span>${onTop(k) ? '<span class="ok" title="Its box is on top of its stack: no digging needed">box on top</span>' : ''}${digsIn(k.id)}`
    + (k.called ? '<span class="ok end" title="Called forward: it goes as soon as its TP is free, whatever the rule">✓ called</span>' : sim.truckRule === 'ship' ? `<button class="small end" data-action="hold.call:${k.id}" title="Send this truck as soon as its TP is free, whatever the rule">Call ▸</button>` : '') + '</div>').join('');
  out.push(`<div class="sv-card sv-hold valve"><i class="sv-dot l"></i><div class="sv-hd"><b>${term('Holding', 'Holding area')}</b><span class="dim">${parked} / ${holdCap}${hold.length > parked ? ` · ${hold.length - parked} driving in` : ''}</span></div>`
    + `<div class="seg" role="group" aria-label="When trucks leave the holding area"><button class="${sim.truckRule === 'ship' ? 'on' : ''}" data-action="hold.rule:ship" aria-pressed="${sim.truckRule === 'ship'}" title="Trucks wait here while the ship's tractors need the free TPs">Ship first</button><button class="${sim.truckRule === 'first' ? 'on' : ''}" data-action="hold.rule:first" aria-pressed="${sim.truckRule === 'first'}" title="Each truck goes as soon as its TP is free: a pick-up to the TP by its box, a drop-off to the block with room and the least work. A truck whose TP is free can go ahead of one that came earlier.">First come</button></div>`
    + `<div class="note ${held ? 'warn' : ''}">${sim.truckRule === 'ship' ? (held ? `holding trucks: ${sim.tractorsWantingTp()} tractor${sim.tractorsWantingTp() === 1 ? '' : 's'} want the ${sim.freeYardTps()} free TP${sim.freeYardTps() === 1 ? '' : 's'}` : 'trucks may go: a TP is spare') : 'Each truck goes when its TP is free'}</div>${holdRows}${drivingIn}</div>`);
  out.push(`<div class="sv-card sv-trb mini"><i class="sv-dot l"></i><div class="sv-hd"><b>${term('Trouble', 'Trouble window')}</b><span class="dim">${trouble.length}</span></div>${trouble.length ? trouble.map((k) => `<div class="sv-trk"><span class="vb trk">${k.plate}</span><span class="dim">${k.state === 'atTrouble' ? 'at the window' : 'waiting'}</span></div>${digsOf(k.id)}`).join('') : '<div class="note dim">nobody</div>'}</div>`);
  out.push(`<div class="sv-card sv-gate"><i class="sv-dot l"></i><div class="sv-hd"><b>In-gate</b><span class="dim">${atGate.length} at the lanes</span></div><div class="sv-kp sm"><b class="${lvl(road.length, 6, 12)}">${road.length}</b><span>waiting to come in${h && h.outside ? `<br>${h.outside} still on the public road` : ''}</span></div>${sp(spark(last.map((x) => x.queue), 8, 3), 'Trucks waiting to come in, last 30 minutes')}`
    + trucks.filter((k) => k.state === 'waitHold' || k.state === 'toGate' || k.state === 'atGate' || (ROAD_STATES.has(k.state) && digFor.has(k.id)))
      .map((k) => `<div class="sv-trk"><span class="vb trk">${k.plate}</span><span class="dim">${k.state === 'waitHold' ? 'no room in holding' : ROAD_STATES.has(k.state) ? 'queuing' : 'at the gate'}</span>${digsIn(k.id)}</div>`).join('')
    + (notHere.length ? `<div class="sv-digs"><span class="lbl">booked, not here yet</span>${notHere.map((d) => `<div class="sv-dig">${digBtn(d, d.label.replace(/^truck /, ''))}</div>`).join('')}</div>` : '')
    + `<div class="sv-road">${road.slice(0, 14).map((k) => `<i class="${k.kind === 'PICK' ? 'pk' : 'dr'}" title="${k.plate}: ${k.kind === 'PICK' ? 'collecting an import' : 'bringing an export'}"></i>`).join('')}${road.length > 14 ? `<span class="dim">+${road.length - 14}</span>` : ''}</div>${truckCastHtml(sim, hhmm, cards[0].estAt, cards[0].nxName)}</div>`);
  out.push(`<div class="sv-card sv-out"><i class="sv-dot r"></i><div class="sv-hd"><b>Out-gate</b></div><div class="sv-kp sm"><b>${outHour}</b><span>out in the last hour${h && h.turn >= 0 ? `<br>turn time ${mins(h.turn * 60)}` : ''}</span></div>${sp(spark(last.map((x) => x.turn), 60, 30), 'Turn time (in-gate to out-gate), minutes, last 30 minutes')}`
    + trucks.filter((k) => k.state === 'toOutGate' || k.state === 'atOutGate').map((k) => `<div class="sv-trk"><span class="vb trk">${k.plate}</span><span class="dim">${k.state === 'atOutGate' ? 'at the out-gate' : 'driving out'}</span></div>`).join('') + '</div>');
  return out.join('');
}
