/**
 * Grow Coldharbour demo: page, chart and input. The sim (sim.ts) is headless; this file only reads it and sends
 * commands. Branch preview only.
 */
import { type Limit, type Month, GrowSim, CATALOGUE, DEPOSIT, MONTHS, REALISM, PRICE, maxCranes, cranesFor, runHandsOff, runPlanner, GROWTH, B2_LOA, BUSY, LOAN, REEFER, DEAL_FUND, plugsOf, type Cmd, type Kind, type Need, type Week, type Kit, type Level } from './sim';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), ctx = cv.getContext('2d')!;
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1 + Math.floor(Math.random() * 9999);
let sim = new GrowSim(seed);

// ------------------------------------------------------------------ selectable text (owner rule)
let pressed: HTMLElement | null = null;
addEventListener('pointerdown', (e) => { pressed = e.target as HTMLElement; }, true);
addEventListener('pointerup', () => { setTimeout(() => { pressed = null; refresh(); }, 0); }, true);
addEventListener('pointercancel', () => { pressed = null; }, true);
addEventListener('click', (e) => {
  const s = getSelection();
  if (s && !s.isCollapsed && s.toString().trim() && !(e.target as HTMLElement).closest('button')) e.stopPropagation();
}, true);
function held(el: HTMLElement): boolean {
  if (pressed && el.contains(pressed)) return true;
  const s = getSelection();
  return !!s && !s.isCollapsed && ((!!s.anchorNode && el.contains(s.anchorNode)) || (!!s.focusNode && el.contains(s.focusNode)));
}
function put(el: HTMLElement, html: string): void { const e = el as HTMLElement & { _h?: string }; if (e._h !== html && !held(el)) { el.innerHTML = html; e._h = html; } }
function send(cmd: Cmd): void { const err = sim.command(cmd); if (err) toast(err, true); refresh(); }
let toastT = 0;
function toast(text: string, err = false): void { const t = $('toast'); t.textContent = text; t.className = err ? 'err' : ''; clearTimeout(toastT); toastT = window.setTimeout(() => { t.textContent = ''; }, 3200); }
const gbp = (x: number) => `${x < 0 ? '−' : ''}£${Math.abs(x).toFixed(1)}m`;

// ------------------------------------------------------------------ the chart: how busy quay, yard and gate are, month by month
const COL = { quay: '#56b4e9', yard: '#e69f00', gate: '#a78bfa', dim: '#8796a3', line: '#2a353e', text: '#d9e2ea', bad: '#e8643c', warn: '#f0b84a', ok: '#6fd39a', cash: '#6fd39a' };
let W = 0, H = 0;
function fit(): void {
  const wrap = cv.parentElement!, r0 = wrap.getBoundingClientRect();
  if (r0.width < 700) wrap.style.height = `${Math.round(Math.max(300, r0.width * 0.85))}px`; else wrap.style.height = '';
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  W = r.width; H = r.height;
  cv.width = Math.round(W * d); cv.height = Math.round(H * d); ctx.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener('resize', () => { fit(); draw(); });
function draw(): void {
  ctx.clearRect(0, 0, W, H);
  const narrow = W < 600, L = narrow ? 34 : 46, R = 12, T = 26, chartH = (H - T - 30) * 0.64, cashT = T + chartH + 34, cashH = H - cashT - 22;
  const x = (m: number) => L + (m / MONTHS) * (W - L - R);
  const y = (v: number) => T + chartH - Math.min(1.3, v) / 1.3 * chartH;
  ctx.font = `${narrow ? 11 : 12}px system-ui`;
  // Bands: comfortable, busy, over.
  ctx.fillStyle = '#1b2a1f'; ctx.fillRect(L, y(0.7), W - L - R, y(0) - y(0.7));
  ctx.fillStyle = '#2b2614'; ctx.fillRect(L, y(1), W - L - R, y(0.7) - y(1));
  ctx.fillStyle = '#2d1914'; ctx.fillRect(L, y(1.3), W - L - R, y(1) - y(1.3));
  ctx.fillStyle = COL.dim;
  for (const v of [0, 0.35, 0.7, 1, 1.3]) { ctx.fillText(`${Math.round(v * 100)}%`, 4, y(v) + 4); ctx.strokeStyle = COL.line; ctx.beginPath(); ctx.moveTo(L, y(v)); ctx.lineTo(W - R, y(v)); ctx.stroke(); }
  for (let m = 0; m <= MONTHS; m += 6) { const t = `month ${m}`, w = ctx.measureText(t).width; ctx.fillText(t, Math.min(W - R - w, Math.max(L, x(m) - w / 2)), T + chartH + 14); }
  const title = 'Demand, as % of capacity';
  ctx.fillStyle = COL.text; ctx.font = `bold ${narrow ? 12 : 13}px system-ui`; ctx.fillText(title, L, 16);
  const sx = L + ctx.measureText(title).width + 12;
  ctx.font = `${narrow ? 10 : 11}px system-ui`; ctx.fillStyle = COL.dim;
  const subLong = 'solid: what happened · dashed: forecast (trend growth, your orders, the tenders you\'re bidding for)';
  ctx.fillText(ctx.measureText(subLong).width <= W - R - sx ? subLong : 'solid: past · dashed: forecast', sx, 16);
  const right = (t: string, yy: number) => ctx.fillText(t, W - R - 4 - ctx.measureText(t).width, yy);
  ctx.fillStyle = COL.warn; right(`${Math.round(BUSY * 100)}%: waits start to build`, y(BUSY) - 4);
  // Above 100% is demand, not use: no port runs past full; the excess is ships waiting and an overflowing yard.
  ctx.fillStyle = COL.bad; right(narrow ? '100%: all there is · above: unserved' : '100%: all the capacity there is · above: demand you can\'t serve', y(1) - 4);
  // Now.
  ctx.strokeStyle = '#ffffff55'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x(sim.m), T); ctx.lineTo(x(sim.m), H - 20); ctx.stroke(); ctx.setLineDash([]);
  // Deliveries due and tender starts.
  for (const o of sim.orders) { ctx.fillStyle = COL.ok; ctx.beginPath(); ctx.moveTo(x(o.arrives), T + chartH - 2); ctx.lineTo(x(o.arrives) - 5, T + chartH + 6); ctx.lineTo(x(o.arrives) + 5, T + chartH + 6); ctx.fill(); }
  for (const t of sim.tenders) if (t.result === 'won' || (t.bid && !t.result)) { const m = t.closes + t.startsIn; ctx.fillStyle = t.result === 'won' ? COL.text : COL.dim; ctx.fillText(t.result === 'won' ? `◆ ${t.name}` : `◇ ${t.name}?`, x(m) + 3, T + 12 + (t.id % 2) * 12); ctx.strokeStyle = '#ffffff33'; ctx.beginPath(); ctx.moveTo(x(m), T); ctx.lineTo(x(m), T + chartH); ctx.stroke(); }
  // Lines.
  const fc = sim.done ? [] : sim.forecast(true);
  for (const key of ['quay', 'yard', 'gate'] as const) {
    ctx.strokeStyle = COL[key]; ctx.lineWidth = 2.5;
    // Stepped: a month's value holds until the next month starts, so a new service lifts the line at its own month,
    // not on a slope through the month before.
    const steps = (pts: Pick<Month, 'm' | 'quay' | 'yard' | 'gate'>[]) => { ctx.beginPath(); pts.forEach((h, i) => { if (!i) ctx.moveTo(x(h.m), y(h[key])); else { ctx.lineTo(x(h.m), y(pts[i - 1][key])); ctx.lineTo(x(h.m), y(h[key])); } }); ctx.stroke(); };
    steps(sim.history);
    ctx.setLineDash([5, 4]); ctx.lineWidth = 1.8;
    steps(fc);
    ctx.setLineDash([]); ctx.lineWidth = 1;
  }
  // Legend.
  const lg = [['quay', 'Quay: berth and crane hours needed ÷ available'], ['yard', 'Yard: boxes ÷ space'], ['gate', 'Gate: trucks ÷ lane capacity']] as const;
  let lx = L + 6;
  for (const [k, n] of lg) { ctx.fillStyle = COL[k]; ctx.fillRect(lx, T + chartH - 14, 12, 3); ctx.fillStyle = COL.text; ctx.fillText(narrow ? k : n, lx + 16, T + chartH - 9); lx += ctx.measureText(narrow ? k : n).width + 32; }
  // Cash, below.
  const cmin = Math.min(-sim.overdraft() - 2, ...sim.history.map((h) => h.cash)), cmax = Math.max(10, ...sim.history.map((h) => h.cash));
  const cy = (v: number) => cashT + cashH - ((v - cmin) / (cmax - cmin)) * cashH;
  ctx.fillStyle = COL.text; ctx.font = `bold ${narrow ? 12 : 13}px system-ui`; ctx.fillText('Cash', L, cashT - 8);
  ctx.font = `${narrow ? 10 : 11}px system-ui`;
  ctx.strokeStyle = COL.line; ctx.beginPath(); ctx.moveTo(L, cy(0)); ctx.lineTo(W - R, cy(0)); ctx.stroke();
  ctx.strokeStyle = COL.bad; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(L, cy(-sim.overdraft())); ctx.lineTo(W - R, cy(-sim.overdraft())); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = COL.bad; ctx.fillText('overdraft limit', W - R - 80, cy(-sim.overdraft()) + 12);
  ctx.fillStyle = COL.dim; ctx.fillText('£0', 4, cy(0) + 4);
  const bw = Math.max(2, (W - L - R) / MONTHS - 2);
  for (const h of sim.history) { ctx.fillStyle = h.cash >= 0 ? '#2f7a55' : COL.bad; const y0 = cy(0), y1 = cy(h.cash); ctx.fillRect(x(h.m) - bw / 2, Math.min(y0, y1), bw, Math.max(1, Math.abs(y1 - y0))); }
  const lastH = sim.history[sim.history.length - 1];
  ctx.fillStyle = COL.text; ctx.fillText(gbp(lastH.cash), x(lastH.m) + bw / 2 + 4, Math.min(cy(lastH.cash), cy(0)) + 10);
  // Balances due on delivery, as red ticks below the axis.
  for (const o of sim.orders) { ctx.fillStyle = '#e8643c99'; ctx.fillRect(x(o.arrives) - bw / 2, cy(0), bw, Math.max(1, cy(-o.balance) - cy(0))); }
}

// ------------------------------------------------------------------ panels
const ago = (m: number) => (m === sim.m ? 'this month' : `month ${m}`);
function kpis(): string {
  const h = sim.history[sim.history.length - 1], l = sim.load();
  return `<span class="kpi"><small>Month</small><b>${sim.m} / ${MONTHS}</b></span>
    <span class="kpi ${sim.cash < 0 ? 'bad' : ''}"><small>Cash</small><b>${gbp(sim.cash)}</b></span>
    ${sim.debt() > 0 ? `<span class="kpi" title="Term loans still owed"><small>Loans owed</small><b>${gbp(sim.debt())}</b></span>` : ''}
    <span class="kpi ${h.profit < 0 ? 'bad' : ''}"><small>Last month</small><b>${h.profit >= 0 ? '+' : ''}${gbp(h.profit)}</b></span>
    <span class="kpi" title="Weekly services calling: one ship a week each. A line (shipping company) can run several."><small>Weekly services</small><b>${sim.active().length}</b></span>
    <span class="kpi ${l.wait > 12 ? 'bad' : l.wait > 6 ? 'warn' : 'ok'}"><small>Ships wait</small><b>${Math.round(l.wait)} h</b></span>
    <span class="kpi wide ${l.turn > 60 ? 'warn' : ''}"><small>Truck turn</small><b>${Math.round(l.turn)} min</b></span>
    <span class="kpi ${sim.reputation() < 45 ? 'bad' : sim.reputation() < 70 ? 'warn' : 'ok'}" title="How happy your lines are, 0–100: 70+ good, 45–70 at risk, under 45 they may leave"><small>Lines' rating</small><b>${Math.round(sim.reputation())}</b></span>`;
}
function tendersCard(): string {
  const open = sim.tenders.filter((t) => sim.m >= t.opens && sim.m < t.closes && !t.result);
  const counters = sim.tenders.filter((t) => t.counter && t.counter.m === sim.m && !t.result && !sim.done);
  const k = sim.kit(MONTHS);
  const cards = open.map((t) => {
    const need = maxCranes(t.loa), have = k.cranes + k.used;
    const terms = t.bid ? `<div class="row"><span class="lbl">Promise</span>${([-10, 0, 10] as const).map((o) => `<button data-offer="${t.id}" data-o="${o}" class="${t.offer === o ? 'on' : ''}">${t.promise + o} an hour${o ? '' : ' (asked)'}</button>`).join('')}</div>
      <p class="sb">Promise more and you win more often, but her ships need ${cranesFor({ loa: t.loa, promise: t.promise + 10 })} cranes for ${t.promise + 10} an hour, and falling short costs rating every month. Promise less: ${cranesFor({ loa: t.loa, promise: t.promise - 10 })} cranes, a weaker bid.</p>
      <div class="row"><span class="lbl">Crane deal</span><button data-deal="${t.id}" class="${t.deal ? 'on' : ''}">${t.deal ? '✓ ' : ''}${t.line} co-funds a crane</button></div>
      <p class="sb">${t.line} pays £${DEAL_FUND}m toward a new quay crane, ordered when you sign (£${CATALOGUE.crane.cost}m, £${(CATALOGUE.crane.cost * DEPOSIT).toFixed(1)}m deposit, ${CATALOGUE.crane.lead} months). In return her ships get their cranes first: when ships overlap, the others share what's left. A stronger bid.</p>
      <p class="hint">Chance this bid wins: about <b>${Math.round(sim.winChance(t) * 100)}%</b> (price, your lines' rating ${Math.round(sim.reputation())}, the promise, the deal). A near miss may bring a counter-offer.</p>` : `<p class="hint">Pick a price to bid; then set the moves an hour you promise and whether ${t.line} co-funds a crane.</p>`;
    return `<div class="card ask"><div class="t">Tender: ${t.name} (${t.line})</div>
      <p>${t.moves} moves a week, ships up to ${t.loa} m and ${t.draught} m draught, ${Math.round(t.reefer * 100)}% reefers. Asks <b>${t.promise} moves an hour</b> (${cranesFor(t)} cranes on her; she takes up to ${need}). First call ${t.startsIn} months after the award. Bids close month ${t.closes}.</p>
      <p class="sb">You'll have ${have} cranes${have > sim.allCranes ? ' once orders arrive' : ''}. ${t.draught > sim.kit(MONTHS).depth - 0.5 ? 'B1 is too shallow for her loaded.' : ''}</p>
      <div class="row"><span class="lbl">Price</span>${(['low', 'fair', 'high'] as const).map((b) => `<button data-bid="${t.id}" data-lvl="${b}" class="${t.bid === b ? 'on' : ''}">£${PRICE[b]} a move</button>`).join('')}<button data-bid="${t.id}" data-lvl="none" class="${t.bid === null ? 'on' : ''}">No bid</button></div>
      ${terms}</div>`;
  });
  for (const t of counters) {
    const c = t.counter!;
    const ask = c.kind === 'price' ? `£${PRICE[(t.bid === 'high' ? 'fair' : 'low') as Level]} a move instead of £${PRICE[t.bid!]}` : `${t.promise + t.offer + 10} moves an hour instead of ${t.promise + t.offer}`;
    cards.unshift(`<div class="card ask"><div class="t">Counter-offer: ${t.name} (${t.line})</div>
      <p>Your bid came close. ${t.line} would sign at <b>${ask}</b>, everything else as you bid. First call ${t.startsIn} months from now.</p>
      <div class="row"><button data-counter="${t.id}" data-acc="1" class="primary">Sign at those terms</button><button data-counter="${t.id}" data-acc="0">Turn it down</button></div>
      <p class="hint">Answer this month: at Next month an unanswered offer lapses and the service goes to a rival.</p></div>`);
  }
  return cards.join('');
}
/** This month's event card: the options and what each costs. No answer by Next month: the default applies. */
function eventCard(): string {
  const e = sim.openEvent();
  if (!e) return '';
  const i = sim.events.indexOf(e), def = e.opts.find((o) => o.key === e.def)!;
  return `<div class="card ask"><div class="t">${e.who}: ${e.title}</div><p>${e.text}</p>
    ${e.opts.map((o) => `<button class="opt ${e.answer === o.key ? 'on' : ''}" data-ans="${i}" data-key="${o.key}"><span>${e.answer === o.key ? '✓ ' : ''}<b>${o.label}</b></span><small>${o.detail}</small></button>`).join('<div style="height:4px"></div>')}
    <p class="hint">Takes effect at Next month. ${e.answer ? 'You can still change your mind.' : `Leave it and the default applies: <b>${def.label}</b>.`}</p></div>`;
}
/** The bank: a term loan against each signed service, and what's owed. */
function bankCard(): string {
  const can = sim.tenders.filter((t) => sim.loanLimit(t) > 0 && !sim.done);
  if (!can.length && !sim.loans.length) return '';
  const offers = can.map((t) => {
    const lim = sim.loanLimit(t), half = Math.floor(lim) / 2 >= 0.5 ? Math.floor(lim) / 2 : 0;
    const btn = (a: number) => `<button data-loan="${t.id}" data-amt="${a}">Borrow £${a.toFixed(1)}m<small> · £${GrowSim.payment(a).toFixed(2)}m a month</small></button>`;
    return `<div class="orow"><span>Against <b>${t.name}</b><div class="sb">up to £${lim.toFixed(1)}m: ${LOAN.cover} years of what she earns after labour</div></span></div><div class="row">${btn(lim)}${half && half < lim ? btn(half) : ''}</div>`;
  }).join('');
  const owed = sim.loans.map((l) => `<div class="orow"><span>${l.name}<span class="sb"> · borrowed £${l.principal.toFixed(1)}m in month ${l.from} · £${l.payment.toFixed(2)}m a month</span></span><b>${gbp(l.balance)}</b></div>`).join('');
  return `<div class="card"><b>Bank: term loans</b> <span class="sb">${LOAN.years} years at ${(LOAN.rate * 100).toFixed(0)}% a year, repaid monthly. The bank lends once against each service you've signed (contracted volume), not against hopes. Cheaper than the overdraft (about 20% a year); what's still owed at the end comes off the terminal's value.</span>${offers}${owed ? `<div class="sb" style="margin-top:6px">Owed</div>${owed}` : ''}</div>`;
}
function ordersCard(): string {
  if (!sim.orders.length) return '';
  return `<div class="card"><b>On order</b>${sim.orders.map((o, i) => `<div class="orow"><span>${CATALOGUE[o.kind].name}<span class="sb"> · month ${o.arrives} · ${gbp(o.balance)} due then</span></span>${o.arrives - sim.m > 1 ? `<button data-cancel="${i}" title="Cancel: the deposit is lost">Cancel</button>` : ''}</div>`).join('')}</div>`;
}
const day = (h: number) => `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][Math.floor((((h % 168) + 168) % 168) / 24)]} ${String(Math.floor(((h % 24) + 24) % 24)).padStart(2, '0')}:00`;
/** Ships due: every service calling or signed, the tenders you're bidding for, and announced changes. */
function shipsCard(): string {
  const vfNow = sim.volumeFactor(), vfEnd = sim.planVolume(MONTHS);
  const rows: string[] = [];
  const up = sim.upsizeKnown();
  for (const s of sim.services.filter((x) => x.leaving !== -2)) {
    const when = s.joined > sim.m ? `from month ${s.joined}` : s.leaving >= 0 ? `<span class="badt">leaving month ${s.leaving + 1}</span>` : 'calling';
    const bigger = up > sim.m && s.name === 'North Sea Express' ? `<div class="sb warn">From month ${up}: 366 m, 15.8 m draught, +35% boxes, wants 85 moves/h (4 cranes)</div>` : '';
    rows.push(`<tr><td><b>${s.name}</b><div class="sb">${s.line} · ${when}</div>${bigger}</td><td class="n">${s.loa} m<div class="sb">${s.draught} m</div></td>
      <td class="n">${Math.round(s.moves * vfNow)}<div class="sb">→${Math.round(s.moves * vfEnd)} by m${MONTHS}</div></td><td class="n">${cranesFor(s)}<div class="sb">takes ${maxCranes(s.loa)}</div></td><td class="n">£${s.price}</td></tr>`);
  }
  for (const t of sim.tenders.filter((x) => !x.result && x.bid && sim.m >= x.opens)) {
    rows.push(`<tr class="dimrow"><td><b>${t.name}?</b><div class="sb">${t.line} · tender, decided month ${t.closes}; from month ${t.closes + t.startsIn} if you win</div></td><td class="n">${t.loa} m<div class="sb">${t.draught} m</div></td><td class="n">${t.moves}</td><td class="n">${cranesFor(t)}<div class="sb">takes ${maxCranes(t.loa)}</div></td><td class="n">£${PRICE[t.bid!]}</td></tr>`);
  }
  return `<div class="card"><b>Ships due</b> <span class="sb">Each service: one ship a week, on its berth window.</span>
    <p class="sb"><b>Your quay:</b> B1 400 m long, ${sim.kit().depth} m deep alongside${sim.kit().depth < 16 ? ' (dredge to 16 m in Kit)' : ''}; B2 260 m long, takes ships up to ${B2_LOA} m. Ships need water deeper than their draught (shown in each row).</p>
    <table class="cat"><tr><th>Service</th><th>Ship</th><th>Moves a call</th><th>Cranes</th><th>£ a move</th></tr>${rows.join('')}</table>
    <p class="sb"><b>Where more ships come from:</b> only tenders. Lines announce new services every 6–8 months or so; win them by price and by your rating. Spare kit on its own brings no ships, but good service keeps your lines and wins tenders. Boxes a call grow about ${(GROWTH * 1200).toFixed(1)}% a year on every service. <b>Cranes</b>: what her promised moves an hour need (25 an hour per crane); <i>takes</i>: most that fit along her (2 under 200 m, 3 under 300 m, 4 above).</p></div>`;
}
/** Kit: what the ships due need, what you have, when you run short, and the order buttons, in one panel. */
function orderCard(): string {
  type K = Kit;
  const groups: { label: string; key: keyof Need; have: (k: K) => number; unit?: string; how: string; buy: Kind[] }[] = [
    { label: 'Quay cranes', key: 'cranes', have: (k) => k.cranes + k.used, how: 'for the busiest overlap in the week (see the berth windows)', buy: ['crane', 'usedCrane'] },
    { label: 'Tractors', key: 'tractors', have: (k) => k.tractors, how: 'about 5 per crane working', buy: ['tractor'] },
    { label: 'Yard blocks', key: 'blocks', have: (k) => k.blocks, how: `boxes × 1.6 TEU × 5 days in the yard, kept under ${Math.round(BUSY * 100)}% full`, buy: ['block'] },
    { label: 'Reach stackers', key: 'rs', have: (k) => k.rs, how: 'one per block', buy: ['rs'] },
    { label: 'Gate lanes', key: 'lanes', have: (k) => k.lanes, how: '65% of boxes come or go by truck; kept under 75% busy', buy: ['lane'] },
    { label: 'B1 depth', key: 'depth', have: (k) => k.depth, unit: ' m', how: '16 m for loaded ships over 14.5 m draught', buy: ['dredge'] },
    { label: 'Reefer plugs', key: 'plugs', have: (k) => plugsOf(k), how: `reefer boxes a week × ${REEFER.dwell} days plugged in, with 15% spare; ${REEFER.rackPlugs} a rack, more than ${REEFER.racksNoPower} racks need the substation upgrade. Short: reefers turned away, lines unhappy`, buy: ['reefer', 'power'] },
  ];
  const now = sim.needs(sim.m), kNow = sim.kit(), kEnd = sim.kit(MONTHS);
  const ahead: { m: number; n: Need; k: K }[] = [];
  if (!sim.done) for (let m = sim.m + 1; m <= MONTHS; m++) ahead.push({ m, n: sim.needs(m), k: sim.kit(m) });
  const body = groups.map((g) => {
    const u = g.unit ?? '', n = now[g.key], h = g.have(kNow), hEnd = g.have(kEnd), short = n > h;
    const first = ahead.find((a) => a.n[g.key] > g.have(a.k));
    const peak = Math.max(n, ...ahead.map((a) => a.n[g.key]));
    const status = short ? '<span class="badt">short now</span>' : first ? `<span class="warnt">short from month ${first.m}</span> <span class="sb">(needs ${first.n[g.key]}${u}, will have ${g.have(first.k)}${u})</span>` : '<span class="okt">enough to month ' + MONTHS + '</span>';
    const buys = g.buy.map((kind) => {
      const it = CATALOGUE[kind];
      return `<div class="buy"><span><b>${it.name}</b> · £${it.cost}m (£${(it.cost * DEPOSIT).toFixed(1)}m now) · ${it.lead} months, arrives month ${sim.m + it.lead}<div class="sb">${it.what}</div></span><button data-order="${kind}" ${sim.done ? 'disabled' : ''}>Order</button></div>`;
    }).join('');
    return `<div class="kitrow"><div class="kithead"><b>${g.label}</b><span class="nums">need <b class="${short ? 'badt' : ''}">${n}${u}</b> · have <b>${h}${u}</b>${hEnd !== h ? ` → ${hEnd}${u} on order` : ''}</span></div>
      <div class="sb">${status} · most needed: ${peak}${u} · ${g.how}</div>${buys}</div>`;
  }).join('');
  return `<div class="card"><b>Kit: needed, have, order</b> <span class="sb">Needs are for the ships due, including tenders you're bidding for, with your orders counted. ${Math.round(DEPOSIT * 100)}% deposit now, the rest on delivery. Overdraft to ${gbp(-sim.overdraft())} at 1.5% a month; for big kit, see the bank's term loans.</span>${body}</div>`;
}
/** Last month's money, line by line. */
function moneyCard(): string {
  const h = sim.history[sim.history.length - 1], mo = h.money;
  if (!mo) return `<div class="card"><b>Money</b> <p class="sb">Shown after the first month. Lines pay a price per box moved (their contract), and £${REEFER.perDay} a day for each reefer plugged in; you pay labour of £${sim.labourPerMove.toFixed(1)} a move, a fixed £0.15m a month, upkeep on every piece of kit, and 1.5% a month on any overdraft. Kit you buy is paid separately (deposit, then balance on delivery), as are loan repayments.</p></div>`;
  const f = (x: number) => `£${x.toFixed(2)}m`;
  const rev = mo.rev.reduce((a, r) => a + r.amount, 0), moves = mo.rev.filter((r) => r.unit === 'moves').reduce((a, r) => a + r.moves, 0);
  return `<div class="card"><b>Money, month ${h.m - 1}</b>${mo.strike ? ' <span class="badt">· strike week: a quarter of the moves lost</span>' : ''}
    <table class="cat">${mo.rev.map((r) => `<tr><td>${r.name}<div class="sb">${Math.round(r.moves).toLocaleString()} ${r.unit} × £${r.price}</div></td><td class="n">${f(r.amount)}</td></tr>`).join('')}
    <tr><td><b>Revenue</b></td><td class="n"><b>${f(rev)}</b></td></tr>
    <tr><td>Labour<div class="sb">${Math.round(moves).toLocaleString()} moves × £${(mo.labour * 1e6 / Math.max(1, moves)).toFixed(1)}</div></td><td class="n">−${f(mo.labour)}</td></tr>
    <tr><td>Fixed running costs<div class="sb">management, IT, power, insurance</div></td><td class="n">−${f(mo.fixed)}</td></tr>
    <tr><td>Kit upkeep<div class="sb">every crane, stacker, tractor, block and lane</div></td><td class="n">−${f(mo.upkeep)}</td></tr>
    ${mo.interest ? `<tr><td>Overdraft interest</td><td class="n">−${f(mo.interest)}</td></tr>` : ''}
    ${mo.loanInterest ? `<tr><td>Loan interest</td><td class="n">−${f(mo.loanInterest)}</td></tr>` : ''}
    ${mo.events ? `<tr><td>Events<div class="sb">overtime, repairs, a lost half day</div></td><td class="n">−${f(mo.events)}</td></tr>` : ''}
    <tr><td><b>Profit</b></td><td class="n ${h.profit < 0 ? 'badt' : ''}"><b>${f(h.profit)}</b></td></tr>
    <tr><td class="sb">Paid for kit (not in profit): deposits and balances</td><td class="n sb">${f(mo.capex)}</td></tr>
    ${mo.repaid ? `<tr><td class="sb">Loan repaid (not in profit)</td><td class="n sb">${f(mo.repaid)}</td></tr>` : ''}</table></div>`;
}
/** The berth-window strip: a typical week, two berths, and cranes wanted against cranes there are. */
let weekMode: 'now' | 'worst' = 'now';
function worstMonth(): number {
  let best = sim.m, bv = -1;
  for (let m = sim.m; m <= MONTHS; m++) { const w = sim.weekAt(m); const v = w.peak - w.have + w.windows.reduce((a, x) => a + x.clash, 0) / 10; if (v > bv) { bv = v; best = m; } }
  return best;
}
function weekStrip(): string {
  const m = weekMode === 'now' || sim.done ? sim.m : worstMonth();
  const w: Week = sim.weekAt(m);
  const pct = (h: number) => `${((h / 168) * 100).toFixed(3)}%`;
  // Where two windows overlap on a berth, draw them in two lanes so both stay visible (one of the ships waits).
  const lane = new Map<number, number>();
  for (const berth of [0, 1]) {
    const on = w.windows.map((x, i) => ({ x, i })).filter(({ x }) => x.berth === berth).sort((a, b) => a.x.start - b.x.start);
    const ends: number[] = [];
    for (const { x, i } of on) { let l = ends.findIndex((e) => e <= x.start); if (l < 0) { l = ends.length; ends.push(0); } ends[l] = x.start + x.dur; lane.set(i, Math.min(l, 1)); }
  }
  const blocks = (berth: 0 | 1) => w.windows.map((x, i) => ({ x, i })).filter(({ x }) => x.berth === berth).map(({ x, i }) => {
    const parts: [number, number][] = x.start + x.dur > 168 ? [[x.start, 168 - x.start], [0, x.start + x.dur - 168]] : [[x.start, x.dur]];
    const short = x.granted < x.cranes - 0.05, tag = `${x.name.split(' ').map((p) => p[0]).join('')}`;
    const tip = `${x.name}: ${day(x.start)} for ${Math.round(x.dur)} h · ${x.cranes} cranes${short ? `, gets ${x.granted.toFixed(1)} on average (cranes shared)` : ''}${x.clash ? ` · clashes ${Math.round(x.clash)} h with another ship` : ''}`;
    const two = w.windows.some((y, j) => y.berth === berth && y.clash > 0 && j >= 0), half = two ? (lane.get(i) ? 'lo' : 'hi') : '';
    return parts.map(([a, d]) => `<div class="win c${i % 6} ${half} ${short ? 'shortw' : ''} ${x.clash ? 'clash' : ''}" style="left:${pct(a)};width:${pct(d)}" title="${tip}"><span>${tag} ×${x.cranes}</span></div>`).join('');
  }).join('');
  const maxD = Math.max(w.have, ...w.demand, 1), bars: string[] = [];
  for (let h = 0; h < 168; h += 2) { const d = Math.max(w.demand[h], w.demand[h + 1]); if (d) bars.push(`<i class="${d > w.have ? 'over' : ''}" style="left:${pct(h)};height:${(d / maxD) * 100}%"></i>`); }
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => `<span style="left:${pct(i * 24)}">${d}</span>`).join('');
  const over = w.peak > w.have;
  return `<div class="whead"><b>Berth windows, a typical week</b> <span class="sb">${m === sim.m ? 'this month' : `month ${m} (forecast)`}</span>
      <span class="seg"><button data-week="now" class="${weekMode === 'now' ? 'on' : ''}">Now</button><button data-week="worst" class="${weekMode === 'worst' ? 'on' : ''}" ${sim.done ? 'disabled' : ''}>Busiest month ahead</button></span></div>
    <div class="wgrid"><div class="wlab">B1<small>400 m</small></div><div class="wrow">${blocks(0)}</div>
      <div class="wlab">B2<small>${B2_LOA} m</small></div><div class="wrow">${blocks(1)}</div>
      <div class="wlab">Cranes<small>wanted</small></div><div class="wrow cr">${bars.join('')}<b class="have" style="bottom:${(w.have / maxD) * 100}%"><span>${w.have} cranes</span></b></div>
      <div></div><div class="wdays">${days}</div></div>
    <p class="sb ${over ? 'badt' : ''}">${over ? `Peak ${w.peak} cranes wanted (${day(w.peakAt)}), ${w.have} on the quay: overlapping ships share and work slower.` : `Peak ${w.peak} cranes wanted (${day(w.peakAt)}); ${w.have} on the quay.`} Each block: a ship's window (6 h for mooring and lashing plus working time); letters are the service, ×n the cranes she gets. Hatched: two ships want the same berth at once, so one waits. Red outline: she gets fewer cranes than she needs.</p>`;
}
/** Plain words for why a ship's moves an hour are what they are (largest loss first). */
function whyText(w: Limit, mph: number, promise: number): string {
  const parts: [number, string][] = [];
  if (w.granted < w.needs - 0.05) {
    const why = w.onQuay < w.needs ? `only ${w.onQuay} on the quay` : w.granted < Math.min(w.canTake, w.onQuay) - 0.05 ? (w.priority ? 'sharing with another priority ship' : 'sharing cranes with a ship alongside at the same time (see berth windows; priority ships are served first)') : `${w.canTake} is the most that fit along her`;
    parts.push([1 - w.granted / w.needs, `${w.granted.toFixed(1)} of the ${w.needs} cranes she needs: ${why}`]);
  }
  if (w.craneRate < 24.9) parts.push([1 - w.craneRate / 25, `used cranes are slower (${w.craneRate.toFixed(0)} an hour each on average)`]);
  const slow = Math.min(w.tractor, w.yard, w.rs);
  if (slow < 0.995) {
    const f = slow === w.tractor ? 'too few tractors (about 5 a crane)' : slow === w.yard ? `yard ${Math.round(w.yardFull * 100)}% full: boxes take longer to find and dig` : 'fewer reach stackers than yard blocks';
    parts.push([1 - slow, `${f}: −${Math.round((1 - slow) * 100)}%`]);
  }
  if (w.deep < 1) parts.push([0.2, 'B1 too shallow for her loaded: −20%']);
  parts.sort((a, b) => b[0] - a[0]);
  const head = mph < promise ? `<span class="badt">${Math.round(promise - mph)} under her promise.</span> ` : '';
  return parts.length ? `${head}${parts.map((p) => p[1]).join('; ')}.` : mph < promise ? `${head}Her promise needs more cranes than she can take.` : '';
}
function linesCard(): string {
  const act = sim.active(), l = sim.load(), up = sim.upsizeKnown();
  const rows = sim.services.filter((s) => s.leaving !== -2).map((s) => {
    const i = act.indexOf(s), mph = i >= 0 ? Math.round(l.mph[i]) : null;
    const why = i >= 0 ? whyText(l.why[i], l.mph[i], s.promise) : '';
    const more = up > sim.m && s.name === 'North Sea Express' ? `<div class="sb warn">From month ${up}: bigger ships, promise rises to 85 an hour, needs 4 cranes</div>` : '';
    const tag = (s.joined > sim.m ? `<span class="tagx">from m${s.joined}</span>` : s.leaving >= 0 ? `<span class="tagx bad">leaving m${s.leaving + 1}</span>` : '') + (s.priority ? ' <span class="tagx" title="Co-funded a crane: her ships get their cranes first">priority</span>' : '');
    const reef = s.reefer > 0 && l.reeferShort > 0.02 && i >= 0 ? `<div class="sb whyl">${Math.round(l.reeferShort * 100)}% of reefers turned away: too few plugs.</div>` : '';
    return `<tr><td><b>${s.name}</b> ${tag}<div class="sb">${s.line} · ${s.loa} m · needs ${cranesFor(s)} cranes for ${s.promise} an hour</div>${why ? `<div class="sb whyl">${why}</div>` : ''}${reef}${more}</td>
      <td class="n ${mph !== null && mph < s.promise ? 'badt' : ''}">${mph ?? '–'}<div class="sb">of ${s.promise}</div></td>
      <td><div class="bar"><i style="width:${s.sat}%;background:${s.sat < 30 ? '#e8643c' : s.sat < 45 ? '#f0b84a' : '#6fd39a'}"></i></div><div class="sb">${Math.round(s.sat)}</div></td></tr>`;
  }).join('');
  return `<div class="card"><b>Lines</b> <span class="sb">Moves an hour on their ships against what you promised (25 an hour per crane, less when slowed), and how happy they are. Below the promise, waits for a berth and slow trucks all lower the rating.</span><table class="cat"><tr><th>Service</th><th>Moves/h</th><th>Rating</th></tr>${rows}</table>
    ${sim.lost.length ? `<p class="sb">Gone: ${sim.lost.join(', ')}</p>` : ''}</div>`;
}
function radio(): string { return sim.radio.slice(-24).reverse().map((r) => `<div><span class="sb">${ago(r.m)}</span> <b>${r.who}</b> <span class="${r.tone === 'ok' ? 'good' : r.tone}">${r.text}</span></div>`).join(''); }
function refresh(): void {
  put($('kpiBar'), kpis());
  put($('event'), eventCard());
  put($('tenders'), tendersCard());
  put($('bank'), bankCard());
  put($('ships'), shipsCard());
  put($('money'), moneyCard());
  put($('week'), weekStrip());
  put($('lines'), linesCard());
  put($('orders'), ordersCard());
  put($('order'), orderCard());
  put($('radio'), radio());
  const nb = $<HTMLButtonElement>('next'); nb.disabled = sim.done; nb.textContent = sim.done ? 'Done' : `Next month ▶`;
  draw();
}
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (b.id === 'next') { send({ c: 'next' }); if (sim.done) setTimeout(debrief, 500); return; }
  if (b.id === 'help') { brief(); return; }
  if (d.order) { const k = d.order as Kind; const before = sim.orders.length; send({ c: 'order', kind: k }); if (sim.orders.length > before) toast(`${CATALOGUE[k].name} ordered: arrives month ${sim.m + CATALOGUE[k].lead}`); return; }
  if (d.week) { weekMode = d.week as 'now' | 'worst'; refresh(); return; }
  if (d.cancel) { send({ c: 'cancel', i: Number(d.cancel) }); return; }
  if (d.bid) { send({ c: 'bid', tender: Number(d.bid), level: d.lvl as Level | 'none' }); return; }
  if (d.offer) { const t = sim.tenders[Number(d.offer)]; send({ c: 'bid', tender: t.id, level: t.bid ?? 'fair', offer: Number(d.o) as -10 | 0 | 10 }); return; }
  if (d.deal) { const t = sim.tenders[Number(d.deal)]; send({ c: 'bid', tender: t.id, level: t.bid ?? 'fair', deal: !t.deal }); return; }
  if (d.counter) { send({ c: 'counter', tender: Number(d.counter), accept: d.acc === '1' }); return; }
  if (d.loan) { const before = sim.loans.length; send({ c: 'loan', tender: Number(d.loan), amount: Number(d.amt) }); if (sim.loans.length > before) toast(`£${Number(d.amt).toFixed(1)}m borrowed`); return; }
  if (d.ans) { send({ c: 'answer', event: Number(d.ans), key: d.key! }); return; }
  if (d.debrief !== undefined) { debrief(); return; }
  if (d.again) { restart(Number(d.again)); return; }
  if (d.start !== undefined) { $('sheet').hidden = true; return; }
});
addEventListener('keydown', (e) => { if (e.key === 'n' && $('sheet').hidden && !(e.target as HTMLElement).closest('input,textarea')) send({ c: 'next' }); });

// ------------------------------------------------------------------ brief and debrief
function brief(): void {
  $('sheetBox').innerHTML = `<div class="kick">Demo · terminal manager</div><h2>Grow Coldharbour</h2>
    <p>Three years, one month a turn. Coldharbour has two berths, two quay cranes, four yard blocks and two gate lanes, and three weekly services. It makes a little money. Lines will offer new services by tender, and one will bring bigger ships.</p>
    <p>Everything you can buy takes time to arrive: a new quay crane over a year, a used one from a sister terminal five months, a yard block six, a gate lane three. Buy too late and the quay, yard or gate fills, ships wait, and lines leave. Buy too early and you pay for kit that stands idle, on an overdraft.</p>
    <h4>Where ships come from</h4><p>Each service is one ship a week, in its own berth window. New services come <b>only by tender</b>: a line announces one, you bid, and the cheaper bid and the better your lines' rating, the likelier you win. Building more doesn't bring ships by itself; it keeps your lines happy (short waits, the moves an hour you promised) and that wins tenders. Boxes per call grow slowly on every service.</p>
    <h4>What you need</h4><p><b>Ships due</b> lists every service and its ship. <b>Kit</b> works out the cranes (for the busiest overlap in the week), tractors, yard, gate and depth the ships need, what you have, the month you run short, and lets you order. The <b>berth windows</b> under the chart show the week.</p>
    <h4>Things happen</h4><p>Every few months a card asks you to decide: two late ships arriving together, a crane breakdown, a gale, a rival undercutting you, an alliance asking for better terms, a pay claim. Each answer costs something. Leave a card and the default (shown on it) applies at Next month. Apart from these, kit always works.</p>
    <h4>Money</h4><p>Lines pay a price per box moved, and £${REEFER.perDay} a day for each reefer box plugged in (build racks to take more). You pay labour per move, fixed running costs, upkeep on kit, and interest. Kit is paid 30% when ordered and the rest on delivery. For big kit, the <b>bank</b> lends long-term (${LOAN.years} years at ${(LOAN.rate * 100).toFixed(0)}%), but only against a service you've signed. The overdraft is there for short gaps, at about 20% a year.</p>
    <h4>What you can do each month</h4><ul><li><b>Order</b> kit (30% deposit now, the rest on delivery). The chart's dashed lines show the demand forecast against what you'll have.</li><li><b>Negotiate</b> tenders: the price, the moves an hour you promise, and whether the line co-funds a crane for priority. The card shows your chance; a near miss may bring a counter-offer.</li><li><b>Borrow</b> against a signed service; <b>answer</b> the month's card.</li><li>Then <b>Next month</b> (or press N).</li></ul>
    <p>Score: what the terminal is worth at the end: cash, kit at 60% of what you paid, and three years of the last quarter's profit, less any loans still owed.</p>
    <p class="small">Seed ${seed}: the same seed gives the same tenders, market and luck.</p>
    <div class="btns"><button class="primary" data-start>Start</button></div>`;
  $('sheet').hidden = false;
}
function debrief(): void {
  const s = sim.score(), a = runHandsOff(seed).score(), p = runPlanner(seed).score();
  const row = (n: string, x: typeof s) => `<tr><th>${n}</th><td>${gbp(x.total)}</td><td>cash ${gbp(x.cash)} · kit ${gbp(x.kit)} · profit ${gbp(x.run)} a year now${x.debt ? ` · loans owed ${gbp(x.debt)}` : ''} · ${x.lost} services lost</td></tr>`;
  $('sheetBox').innerHTML = `<div class="kick">Three years done</div><h2>Debrief</h2>
    <div class="big">${gbp(s.total)}</div><p class="small">terminal value · grade <span class="gr g${s.grade}">${s.grade}</span></p>
    <table class="res">${row('You', s)}${row('Hands off', a)}${row('Simple planner', p)}</table>
    <p class="small"><b>Hands off</b> buys nothing, bids the fair price on every tender as asked, and leaves every card to its default. <b>Simple planner</b> buys whatever takes most load off its forecast per pound, but only reacts to what it can see: it never buys ahead of a tender. It answers each card the careful way (overtime, flown-in parts, meet a rival halfway) and borrows against a signed service when cash runs low.</p>
    <div class="btns"><button class="primary" data-again="${seed}">Replay these three years</button><button data-again="0">New seed</button></div>`;
  $('sheet').hidden = false;
}
function restart(sd: number): void {
  seed = sd || 1 + Math.floor(Math.random() * 9999);
  sim = new GrowSim(seed);
  history.replaceState(null, '', `?seed=${seed}`);
  brief(); refresh();
}

$('build').textContent = BUILD;
put($('realList'), REALISM.map(([tag, text]) => `<div><span class="tag ${tag}">${tag}</span>${text}</div>`).join(''));
fit(); refresh(); brief();
