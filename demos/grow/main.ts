/**
 * Grow Coldharbour demo: page, chart and input. The sim (sim.ts) is headless; this file only reads it and sends
 * commands. Branch preview only.
 */
import { type Limit, type Month, type Played, type Frame, playWeek, GrowSim, CATALOGUE, DEPOSIT, MONTHS, REALISM, PRICE, maxCranes, cranesFor, runHandsOff, runPlanner, GROWTH, B2_LOA, BUSY, LOAN, REEFER, DEAL_FUND, plugsOf, type Cmd, type Kind, type Need, type Week, type Kit, type Level } from './sim';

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
function send(cmd: Cmd, at?: HTMLElement): void { const err = sim.command(cmd); if (err) { if (at) bubble(at, err); else toast(err, true); } refresh(); }
/** A refusal shown where you clicked, big and red, not a toast at the bottom (owner: "too small and down the bottom"). */
let bubbleT = 0;
function bubble(at: HTMLElement, text: string): void {
  const b = $('bubble'), r = at.getBoundingClientRect();
  tipEl.hidden = true; $('toast').textContent = '';
  b.textContent = text; b.hidden = false;
  const w = Math.min(340, innerWidth - 16); b.style.width = `${w}px`;
  b.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w))}px`;
  const h = b.offsetHeight, above = r.top - h - 10 > 8;
  b.style.top = `${above ? r.top - h - 10 : r.bottom + 10}px`; b.classList.toggle('below', !above);
  clearTimeout(bubbleT); bubbleT = window.setTimeout(() => { b.hidden = true; }, 6000);
}
document.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('#bubble')) $('bubble').hidden = true; }, true);
let toastT = 0;
function toast(text: string, err = false): void { const t = $('toast'); t.textContent = text; t.className = err ? 'err' : ''; clearTimeout(toastT); toastT = window.setTimeout(() => { t.textContent = ''; }, 3200); }
const gbp = (x: number) => `${x < 0 ? '−' : ''}£${Math.abs(x).toFixed(1)}m`;

// ------------------------------------------------------------------ the chart: how busy quay, yard and gate are, month by month
const COL = { quay: '#56b4e9', yard: '#e69f00', gate: '#a78bfa', dim: '#8796a3', line: '#2a353e', text: '#d9e2ea', bad: '#e8643c', warn: '#f0b84a', ok: '#6fd39a', cash: '#6fd39a' };
let W = 0, H = 0;
function fit(): void {
  // The canvas fills its box (absolutely positioned), and its pixels are sized to that box, so nothing is stretched.
  const r = cv.parentElement!.getBoundingClientRect(), d = devicePixelRatio || 1;
  W = r.width; H = r.height;
  cv.width = Math.round(W * d); cv.height = Math.round(H * d); ctx.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener('resize', () => { fit(); draw(); });
// The chart's box changes size when the week strip or the radio does: refit then.
new ResizeObserver(() => { fit(); draw(); }).observe(cv.parentElement!);
/** The three chart headers: selectable text laid over the canvas, one style, one left edge (owner: "the titles don't even align"). */
const sw = (col: string, dash = false, bar = false) => `<i class="sw${dash ? ' d' : ''}${bar ? ' b' : ''}" style="--c:${col}"></i>`;
function chartHeads(): void {
  const lg = (s: string, t: string, tp = '') => `<span class="lg"${tp ? ` data-tip="${tp}"` : ''}>${s}${t}</span>`;
  put($('demLbl'), `<b>Demand</b><span class="sb">% of capacity</span><span class="lgs">${lg(sw(COL.quay), 'Quay', 'Berth and crane hours needed ÷ available')}${lg(sw(COL.yard), 'Yard', 'Boxes ÷ space')}${lg(sw(COL.gate), 'Gate', 'Trucks ÷ lane capacity')}${lg(sw(COL.dim, true), 'forecast')}${tip('Solid: what happened. Dashed: the forecast from trend growth, your orders and the tenders you are bidding for. ◆ a service starts, ▲ kit arrives. Green band: comfortable. Amber: waits build. Red, above 100%: demand you cannot serve.')}</span>`);
  put($('monLbl'), `<b>Revenue vs costs</b><span class="sb">each month</span><span class="lgs">${lg(sw(COL.ok), 'Revenue')}${lg(sw(COL.bad), 'Costs', 'Labour, running costs, kit upkeep, interest and events')}${lg(sw(COL.dim, true), 'forecast')}${tip('The shading between the lines is the month\'s profit (green) or loss (red). The forecast assumes every bid wins and nothing happens.')}</span>`);
  put($('cashLbl'), `<b>Cash</b><span class="sb">at month end</span><span class="lgs">${lg(sw('#3f9c6d', false, true), 'Balance')}${lg(sw(COL.cash, true), 'forecast')}${lg(sw(COL.bad, true), 'overdraft limit')}${tip('Red below £0: kit balances due on delivery. The forecast assumes every bid wins and nothing happens.')}</span>`);
}
/** A rounded label with a dark backing so it never fights the lines under it. */
function pill(t: string, x: number, y: number, col: string, align: 'l' | 'r' = 'l'): void {
  const w = ctx.measureText(t).width + 10, h = 16, x0 = align === 'r' ? x - w : x;
  ctx.fillStyle = '#0d1820e6'; ctx.beginPath(); ctx.roundRect(x0, y - h / 2, w, h, 8); ctx.fill();
  ctx.strokeStyle = col + '66'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = col; ctx.fillText(t, x0 + 5, y + 4);
}
function draw(): void {
  ctx.clearRect(0, 0, W, H);
  const narrow = W < 600, O = 4, GAP = 8, HEAD = 24, L = narrow ? 44 : 54, R = 14;
  const avail = Math.max(150, H - 164); // what's left after the headers, axis, gaps and padding
  const chartH = avail * 0.47, monH = avail * 0.23;
  // Three panels, each a card with its header on top; they share the month axis.
  const p1 = O, T = p1 + HEAD + 8, b1 = T + chartH + 22;
  const p2 = b1 + GAP, monT = p2 + HEAD + 8, b2 = monT + monH + 8;
  const p3 = b2 + GAP, cashT = p3 + HEAD + 10, b3 = H - O, cashH = Math.max(30, b3 - 10 - cashT);
  const x = (m: number) => L + (m / MONTHS) * (W - L - R);
  const y = (v: number) => T + chartH - Math.min(1.3, v) / 1.3 * chartH;
  const card = (top: number, bot: number) => { ctx.fillStyle = '#152430'; ctx.strokeStyle = '#22384a'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(O + 0.5, top + 0.5, W - 2 * O - 1, bot - top - 1, 8); ctx.fill(); ctx.stroke(); };
  card(p1, b1); card(p2, b2); card(p3, b3);
  for (const [id, top] of [['demLbl', p1], ['monLbl', p2], ['cashLbl', p3]] as const) $(id).style.top = `${top + 4}px`;
  ctx.font = `${narrow ? 10 : 11}px system-ui`; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const yl = (t: string, yy: number) => { ctx.fillStyle = COL.dim; ctx.fillText(t, L - 6 - ctx.measureText(t).width, yy + 4); };
  // Shared month grid: faint verticals every 6 months through all three plots.
  ctx.strokeStyle = '#ffffff0d';
  for (let m = 0; m <= MONTHS; m += 6) for (const [a, b] of [[T, T + chartH], [monT, monT + monH], [cashT, cashT + cashH]]) { ctx.beginPath(); ctx.moveTo(x(m), a); ctx.lineTo(x(m), b); ctx.stroke(); }
  // ---- Demand.
  const band = (lo: number, hi: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(L, y(hi), W - L - R, y(lo) - y(hi)); };
  band(0, 0.7, '#1a2d24'); band(0.7, 1, '#2c2817'); band(1, 1.3, '#2f1b17');
  for (const v of [0, 0.35, 0.7, 1, 1.3]) { yl(`${Math.round(v * 100)}%`, y(v)); ctx.strokeStyle = '#ffffff14'; ctx.beginPath(); ctx.moveTo(L, y(v)); ctx.lineTo(W - R, y(v)); ctx.stroke(); }
  ctx.fillStyle = COL.dim;
  for (let m = 0; m <= MONTHS; m += 6) { const t = W < 700 ? `m${m}` : `month ${m}`, w = ctx.measureText(t).width; ctx.fillText(t, Math.min(W - R - w, Math.max(L, x(m) - w / 2)), T + chartH + 15); }
  ctx.font = `${narrow ? 10 : 11}px system-ui`;
  pill(narrow ? '100%: full' : '100%: all the capacity there is', W - R - 4, y(1), COL.bad, 'r');
  pill(`${Math.round(BUSY * 100)}%: waits build`, W - R - 4, y(BUSY), COL.warn, 'r');
  for (const o of sim.orders) { ctx.fillStyle = COL.ok; ctx.beginPath(); ctx.moveTo(x(o.arrives), T + chartH - 3); ctx.lineTo(x(o.arrives) - 5, T + chartH + 5); ctx.lineTo(x(o.arrives) + 5, T + chartH + 5); ctx.fill(); }
  for (const t of sim.tenders) if (t.result === 'won' || (t.bid && !t.result)) { const m = t.closes + t.startsIn; ctx.strokeStyle = '#ffffff33'; ctx.beginPath(); ctx.moveTo(x(m), T); ctx.lineTo(x(m), T + chartH); ctx.stroke(); ctx.fillStyle = t.result === 'won' ? COL.text : COL.dim; ctx.fillText(t.result === 'won' ? `◆ ${t.name}` : `◇ ${t.name}?`, x(m) + 4, T + 12 + (t.id % 2) * 13); }
  const fc = sim.done ? [] : sim.forecast(true);
  for (const key of ['quay', 'yard', 'gate'] as const) {
    const steps = (pts: Pick<Month, 'm' | 'quay' | 'yard' | 'gate'>[]) => { ctx.beginPath(); pts.forEach((h, i) => { if (!i) ctx.moveTo(x(h.m), y(h[key])); else { ctx.lineTo(x(h.m), y(pts[i - 1][key])); ctx.lineTo(x(h.m), y(h[key])); } }); ctx.stroke(); };
    ctx.strokeStyle = COL[key]; ctx.lineWidth = 1.6; ctx.globalAlpha = 0.75; ctx.setLineDash([5, 4]); steps(fc);
    ctx.globalAlpha = 1; ctx.setLineDash([]); ctx.lineWidth = 2.5; ctx.shadowColor = COL[key]; ctx.shadowBlur = 6; steps(sim.history); ctx.shadowBlur = 0;
    const last = sim.history[sim.history.length - 1]; ctx.fillStyle = COL[key]; ctx.beginPath(); ctx.arc(x(last.m), y(last[key]), 3.5, 0, 7); ctx.fill();
  }
  ctx.lineWidth = 1;
  // ---- Revenue vs costs, stepped like the demand, profit shaded between.
  const mf = sim.done ? [] : sim.moneyForecast(true);
  const past = sim.history.slice(1).map((h) => { const r = h.money!.rev.reduce((a, q) => a + q.amount, 0); return { m: h.m - 1, rev: r, cost: r - h.profit }; });
  const fut = mf.slice(1).map((f) => ({ m: f.m - 1, rev: f.rev, cost: f.cost }));
  const top = Math.max(0.5, ...past.map((p) => Math.max(p.rev, p.cost)), ...fut.map((p) => Math.max(p.rev, p.cost)));
  const nice = top <= 1 ? Math.ceil(top * 4) / 4 : top <= 3 ? Math.ceil(top * 2) / 2 : Math.ceil(top);
  const my = (v: number) => monT + monH - (v / nice) * monH;
  for (const v of [0, nice / 2, nice]) { ctx.strokeStyle = '#ffffff14'; ctx.beginPath(); ctx.moveTo(L, my(v)); ctx.lineTo(W - R, my(v)); ctx.stroke(); yl(v ? `£${v.toFixed(nice < 2 ? 2 : 1).replace(/0$/, '')}m` : '£0', my(v)); }
  const shade = (pts: { m: number; rev: number; cost: number }[], a: string) => { for (const p of pts) { ctx.fillStyle = (p.rev >= p.cost ? COL.ok : COL.bad) + a; const y0 = my(Math.max(p.rev, p.cost)), y1 = my(Math.min(p.rev, p.cost)); ctx.fillRect(x(p.m), y0, x(p.m + 1) - x(p.m), y1 - y0); } };
  shade(past, '33'); shade(fut, '14');
  const stepLine = (pts: { m: number; v: number }[], col: string, dash: boolean) => {
    if (!pts.length) return;
    ctx.strokeStyle = col; ctx.lineWidth = dash ? 1.6 : 2.5; ctx.setLineDash(dash ? [5, 4] : []); ctx.globalAlpha = dash ? 0.75 : 1;
    if (!dash) { ctx.shadowColor = col; ctx.shadowBlur = 6; }
    ctx.beginPath(); pts.forEach((p, i) => { if (!i) ctx.moveTo(x(p.m), my(p.v)); else { ctx.lineTo(x(p.m), my(pts[i - 1].v)); ctx.lineTo(x(p.m), my(p.v)); } ctx.lineTo(x(p.m + 1), my(p.v)); }); ctx.stroke();
    ctx.setLineDash([]); ctx.lineWidth = 1; ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  };
  stepLine(fut.map((p) => ({ m: p.m, v: p.rev })), COL.ok, true); stepLine(fut.map((p) => ({ m: p.m, v: p.cost })), COL.bad, true);
  stepLine(past.map((p) => ({ m: p.m, v: p.rev })), COL.ok, false); stepLine(past.map((p) => ({ m: p.m, v: p.cost })), COL.bad, false);
  const lastP = past[past.length - 1];
  if (lastP) {
    const xr = x(lastP.m + 1) + 6, up = lastP.rev >= lastP.cost;
    pill(`£${lastP.rev.toFixed(2)}m`, xr, Math.max(monT + 8, my(lastP.rev) - (up ? 8 : -8)), COL.ok);
    pill(`£${lastP.cost.toFixed(2)}m`, xr, Math.min(monT + monH - 6, my(lastP.cost) + (up ? 8 : -8)), COL.bad);
  }
  // ---- Cash: bars for what happened, a dashed line for the forecast.
  const cvals = [...sim.history.map((h) => h.cash), ...mf.map((f) => f.cash)];
  const cmin = Math.min(-sim.overdraft() - 1, ...cvals), cmax = Math.max(8, ...cvals) * 1.08;
  const cy = (v: number) => cashT + cashH - ((v - cmin) / (cmax - cmin)) * cashH;
  ctx.strokeStyle = '#ffffff22'; ctx.beginPath(); ctx.moveTo(L, cy(0)); ctx.lineTo(W - R, cy(0)); ctx.stroke(); yl('£0', cy(0));
  const step = cmax > 40 ? 20 : cmax > 16 ? 10 : 5;
  for (let v = step; v < cmax; v += step) { ctx.strokeStyle = '#ffffff0f'; ctx.beginPath(); ctx.moveTo(L, cy(v)); ctx.lineTo(W - R, cy(v)); ctx.stroke(); yl(`£${v}m`, cy(v)); }
  ctx.strokeStyle = COL.bad; ctx.globalAlpha = 0.7; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(L, cy(-sim.overdraft())); ctx.lineTo(W - R, cy(-sim.overdraft())); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  const bw = Math.max(2, (W - L - R) / MONTHS - 3);
  const g = ctx.createLinearGradient(0, cy(cmax), 0, cy(0)); g.addColorStop(0, '#5fd39a'); g.addColorStop(1, '#2a6e4e');
  for (const h of sim.history) { const y0 = cy(0), y1 = cy(h.cash); ctx.fillStyle = h.cash >= 0 ? g : COL.bad; ctx.beginPath(); ctx.roundRect(x(h.m) - bw / 2, Math.min(y0, y1), bw, Math.max(1, Math.abs(y1 - y0)), h.cash >= 0 ? [2, 2, 0, 0] : [0, 0, 2, 2]); ctx.fill(); }
  for (const o of sim.orders) { ctx.fillStyle = '#e8643c88'; ctx.fillRect(x(o.arrives) - bw / 2, cy(0), bw, Math.max(1, cy(-o.balance) - cy(0))); }
  if (mf.length > 1) { ctx.strokeStyle = COL.cash; ctx.globalAlpha = 0.8; ctx.lineWidth = 1.8; ctx.setLineDash([5, 4]); ctx.beginPath(); mf.forEach((f, i) => (i ? ctx.lineTo(x(f.m), cy(f.cash)) : ctx.moveTo(x(f.m), cy(f.cash)))); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1; ctx.globalAlpha = 1; }
  const lastH = sim.history[sim.history.length - 1];
  pill(gbp(lastH.cash), x(lastH.m) + bw / 2 + 6, Math.max(cashT + 8, Math.min(cy(lastH.cash), cy(0) - 8)), COL.text);
  if (mf.length > 1) { const e = mf[mf.length - 1]; pill(`${gbp(e.cash)} at m${e.m}`, W - R - 2, Math.max(cashT + 8, Math.min(cashT + cashH - 8, cy(e.cash) - 10)), e.cash < -sim.overdraft() ? COL.bad : COL.cash, 'r'); }
  // ---- Now: one line through all three, with a tag.
  ctx.strokeStyle = '#ffffff66'; ctx.setLineDash([2, 3]);
  for (const [a, b] of [[T, T + chartH], [monT, monT + monH], [cashT, cashT + cashH]]) { ctx.beginPath(); ctx.moveTo(x(sim.m), a); ctx.lineTo(x(sim.m), b); ctx.stroke(); }
  ctx.setLineDash([]);
}

// ------------------------------------------------------------------ panels
// Desktop: three columns that fit one screen (owner: "all the content visible without scrolling"). Long explanations sit
// in ⓘ hover tips (they stay open while hovered; tap on touch); the brief (?) has the full story.
const ago = (m: number) => (m === sim.m ? 'now' : `m${m}`);
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const tip = (t: string) => `<span class="ti" data-tip="${esc(t)}">ⓘ</span>`;
function kpis(): string {
  const h = sim.history[sim.history.length - 1], l = sim.load();
  return `<span class="kpi"><small>Month</small><b>${sim.m} / ${MONTHS}</b></span>
    <span class="kpi ${sim.cash < 0 ? 'bad' : ''}"><small>Cash</small><b>${gbp(sim.cash)}</b></span>
    ${sim.debt() > 0 ? `<span class="kpi"><small>Loans owed</small><b>${gbp(sim.debt())}</b></span>` : ''}
    <span class="kpi ${h.profit < 0 ? 'bad' : ''}"><small>Last month</small><b>${h.profit >= 0 ? '+' : ''}${gbp(h.profit)}</b></span>
    <span class="kpi" data-tip="Weekly services calling: one ship a week each. A line (shipping company) can run several."><small>Services</small><b>${sim.active().length}</b></span>
    <span class="kpi ${l.wait > 12 ? 'bad' : l.wait > 6 ? 'warn' : 'ok'}"><small>Ships wait</small><b>${Math.round(l.wait)} h</b></span>
    <span class="kpi wide ${l.turn > 60 ? 'warn' : ''}"><small>Truck turn</small><b>${Math.round(l.turn)} min</b></span>
    <span class="kpi ${sim.reputation() < 45 ? 'bad' : sim.reputation() < 70 ? 'warn' : 'ok'}" data-tip="How happy your lines are, 0–100: 70+ good, 45–70 at risk, under 45 they may leave."><small>Rating</small><b>${Math.round(sim.reputation())}</b></span>`;
}
function tendersCard(): string {
  const open = sim.tenders.filter((t) => sim.m >= t.opens && sim.m < t.closes && !t.result);
  const counters = sim.tenders.filter((t) => t.counter && t.counter.m === sim.m && !t.result && !sim.done);
  const k = sim.kit(MONTHS), have = k.cranes + k.used;
  const cards = open.map((t) => {
    const terms = t.bid ? `<div class="row"><span class="lbl">Promise ${tip(`Promise more moves an hour and you win more often, but her ships need ${cranesFor({ loa: t.loa, promise: t.promise + 10 })} cranes for ${t.promise + 10} an hour, and falling short costs rating every month. Promise less: ${cranesFor({ loa: t.loa, promise: t.promise - 10 })} cranes, a weaker bid.`)}</span>${([-10, 0, 10] as const).map((o) => `<button data-offer="${t.id}" data-o="${o}" class="${t.offer === o ? 'on' : ''}">${t.promise + o}/h${o ? '' : ' asked'}</button>`).join('')}
        <button data-deal="${t.id}" class="${t.deal ? 'on' : ''}">${t.deal ? '✓ ' : ''}Crane deal</button>${tip(`${t.line} pays £${DEAL_FUND}m toward a new quay crane, ordered when you sign (£${CATALOGUE.crane.cost}m, £${(CATALOGUE.crane.cost * DEPOSIT).toFixed(1)}m deposit, ${CATALOGUE.crane.lead} months). In return her ships get their cranes first: when ships overlap, the others share what's left. A stronger bid.`)}</div>
      <p class="sb">Chance this bid wins: about <b class="hl">${Math.round(sim.winChance(t) * 100)}%</b> ${tip(`From the price, your lines' rating (${Math.round(sim.reputation())}), the promise and the crane deal. A near miss may bring a counter-offer.`)}</p>` : `<p class="sb">Pick a price; then the promise and a crane deal.</p>`;
    return `<div class="card ask"><div class="t">Tender: ${t.name} <span class="sb">(${t.line}) · bids close m${t.closes}</span></div>
      <p class="sb">${t.moves} moves a week · ${t.loa} m, ${t.draught} m draught · ${Math.round(t.reefer * 100)}% reefers · asks <b>${t.promise}/h</b> (${cranesFor(t)} cranes, takes ${maxCranes(t.loa)}) · first call ${t.startsIn} months after the award · you'll have ${have} cranes${t.draught > k.depth - 0.5 ? ' · <span class="badt">B1 too shallow for her loaded</span>' : ''}</p>
      <div class="row"><span class="lbl">Price</span>${(['low', 'fair', 'high'] as const).map((b) => `<button data-bid="${t.id}" data-lvl="${b}" class="${t.bid === b ? 'on' : ''}">£${PRICE[b]}</button>`).join('')}<button data-bid="${t.id}" data-lvl="none" class="${t.bid === null ? 'on' : ''}">No bid</button></div>
      ${terms}</div>`;
  });
  for (const t of counters) {
    const c = t.counter!;
    const ask = c.kind === 'price' ? `£${PRICE[(t.bid === 'high' ? 'fair' : 'low') as Level]} a move instead of £${PRICE[t.bid!]}` : `${t.promise + t.offer + 10} moves an hour instead of ${t.promise + t.offer}`;
    cards.unshift(`<div class="card ask"><div class="t">Counter-offer: ${t.name} <span class="sb">(${t.line})</span></div>
      <p class="sb">Your bid came close. They'd sign at <b>${ask}</b>, the rest as you bid. Answer this month or it lapses.</p>
      <div class="row"><button data-counter="${t.id}" data-acc="1" class="primary">Sign</button><button data-counter="${t.id}" data-acc="0">Turn it down</button></div></div>`);
  }
  return cards.join('');
}
/** This month's event card: the options and what each costs. No answer by Next month: the default applies. */
function eventCard(): string {
  const e = sim.openEvent();
  if (!e) return '';
  const i = sim.events.indexOf(e), def = e.opts.find((o) => o.key === e.def)!;
  return `<div class="card ask"><div class="t">${e.who}: ${e.title}</div><p class="sb">${e.text}</p>
    ${e.opts.map((o) => `<button class="opt ${e.answer === o.key ? 'on' : ''}" data-ans="${i}" data-key="${o.key}"><span>${e.answer === o.key ? '✓ ' : ''}<b>${o.label}</b> <small>${o.detail}</small></span></button>`).join('')}
    <p class="sb">${e.answer ? 'Takes effect at Next month.' : `Left alone, at Next month: <b>${def.label}</b>.`}</p></div>`;
}
/** The bank: a term loan against each signed service, and what's owed. */
function bankCard(): string {
  if (sim.done) return '';
  const can = sim.tenders.filter((t) => sim.loanLimit(t) > 0);
  const offers = can.map((t) => {
    const lim = sim.loanLimit(t), half = Math.floor(lim) / 2;
    const btn = (a: number) => `<button data-loan="${t.id}" data-amt="${a}" data-tip="£${GrowSim.payment(a).toFixed(2)}m a month for ${LOAN.years} years">Borrow £${a.toFixed(1)}m</button>`;
    return `<div class="row"><span class="lbl">Against <b>${t.name}</b></span>${btn(lim)}${half >= 0.5 && half < lim ? btn(half) : ''}</div>`;
  }).join('');
  const open = sim.tenders.filter((t) => !t.result && sim.m >= t.opens && sim.m <= t.closes);
  const could = !offers ? `<div class="sb bk">${open.length ? open.map((t) => `Win <b>${t.name}</b> and you can borrow up to about <b>£${sim.loanIfWon(t).toFixed(1)}m</b> against it.`).join(' ') : 'No tender is open. Win one and you can borrow against it here.'}</div>` : '';
  const used = Math.max(0, -sim.cash), od = sim.overdraft();
  const bar = `<div class="od"><span>Overdraft</span><div class="odb"><i style="width:${Math.min(100, (used / od) * 100)}%;background:${used / od > 0.75 ? COL.bad : used > 0 ? COL.warn : COL.ok}"></i></div><span class="sb">${used > 0 ? `${gbp(used)} of ${gbp(od)} used` : `${gbp(od)} free`} · 1.5% a month</span></div>`;
  const owed = sim.loans.map((l) => `<tr><td>${l.name}<span class="sb"> · £${l.payment.toFixed(2)}m a month</span></td><td class="n">${gbp(l.balance)} owed</td></tr>`).join('');
  return `<div class="card"><b>Bank</b> <span class="sb">term loans: ${LOAN.years} years at ${(LOAN.rate * 100).toFixed(0)}%</span> ${tip(`Term loans: the bank lends once against each service you've won (contracted volume), up to ${LOAN.cover} years of what she earns after labour. Repaid monthly. Cheaper than the overdraft (1.5% a month, about 20% a year). What's still owed at the end comes off the terminal's value.`)}
    ${bar}${offers}${could}${owed ? `<table class="cat">${owed}</table>` : ''}</div>`;
}
const day = (h: number) => `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][Math.floor((((h % 168) + 168) % 168) / 24)]} ${String(Math.floor(((h % 24) + 24) % 24)).padStart(2, '0')}:00`;
/** Kit: what the ships due need, what you have, when you run short, and the order buttons, one compact row each. */
function orderCard(): string {
  type K = Kit;
  const groups: { label: string; key: keyof Need; have: (k: K) => number; unit?: string; how: string; buy: Kind[] }[] = [
    { label: 'Quay cranes', key: 'cranes', have: (k) => k.cranes + k.used, how: 'For the busiest overlap in the week (see the berth windows).', buy: ['crane', 'usedCrane'] },
    { label: 'Tractors', key: 'tractors', have: (k) => k.tractors, how: 'About 5 per crane working.', buy: ['tractor'] },
    { label: 'Yard blocks', key: 'blocks', have: (k) => k.blocks, how: `Boxes × 1.6 TEU × 5 days in the yard, kept under ${Math.round(BUSY * 100)}% full.`, buy: ['block'] },
    { label: 'Reach stackers', key: 'rs', have: (k) => k.rs, how: 'One per yard block.', buy: ['rs'] },
    { label: 'Gate lanes', key: 'lanes', have: (k) => k.lanes, how: '65% of boxes come or go by truck; kept under 75% busy.', buy: ['lane'] },
    { label: 'B1 depth', key: 'depth', have: (k) => k.depth, unit: ' m', how: `16 m for loaded ships over 14.5 m draught. B1 is 400 m long; B2 is 260 m and takes ships up to ${B2_LOA} m.`, buy: ['dredge'] },
    { label: 'Reefer plugs', key: 'plugs', have: (k) => plugsOf(k), how: `Reefer boxes a week × ${REEFER.dwell} days plugged in, with 15% spare; ${REEFER.rackPlugs} a rack; more than ${REEFER.racksNoPower} racks need the substation upgrade. Short: reefers are turned away and lines are unhappy.`, buy: ['reefer', 'power'] },
  ];
  const short: Record<Kind, string> = { crane: 'New crane', usedCrane: 'Used crane', tractor: '2 tractors', block: 'Block', rs: 'Stacker', lane: 'Lane', dredge: 'Dredge', reefer: 'Rack', power: 'Substation' };
  const now = sim.needs(sim.m), kNow = sim.kit(), kEnd = sim.kit(MONTHS);
  const ahead: { m: number; n: Need; k: K }[] = [];
  if (!sim.done) for (let m = sim.m + 1; m <= MONTHS; m++) ahead.push({ m, n: sim.needs(m), k: sim.kit(m) });
  const rows = groups.map((g) => {
    const u = g.unit ?? '', n = now[g.key], h = g.have(kNow), hEnd = g.have(kEnd), isShort = n > h;
    const first = ahead.find((a) => a.n[g.key] > g.have(a.k));
    const peak = Math.max(n, ...ahead.map((a) => a.n[g.key]));
    const status = isShort ? '<span class="badt">short now</span>' : first ? `<span class="warnt">short m${first.m}</span>` : '<span class="okt">enough</span>';
    const buys = g.buy.map((kind) => {
      const it = CATALOGUE[kind];
      const why = sim.done ? null : sim.orderBlock(kind);
      return `<button data-order="${kind}" class="${why ? 'no' : ''}" ${sim.done ? 'disabled' : ''} data-tip="${esc(`${why ? `Can't order now. ${why} ` : ''}${it.name}: £${it.cost}m (£${(it.cost * DEPOSIT).toFixed(1)}m now, the rest on delivery), ${it.lead} months, arrives month ${sim.m + it.lead}. ${it.what}`)}">${short[kind]} <small>£${it.cost}m·${it.lead}mo</small></button>`;
    }).join('');
    return `<tr><td class="kl"><b>${g.label}</b>${tip(`${g.how} Most needed to month ${MONTHS}: ${peak}${u}.${first && !isShort ? ` Short from month ${first.m}: needs ${first.n[g.key]}${u}, will have ${g.have(first.k)}${u}.` : ''}`)}</td>
      <td class="n"><b class="${isShort ? 'badt' : ''}">${n}${u}</b></td><td class="n">${h}${u}${hEnd !== h ? `<span class="sb">→${hEnd}</span>` : ''}</td><td class="n sb">${status}</td><td class="buys">${buys}</td></tr>`;
  }).join('');
  return `<div class="card"><b>Kit</b> <span class="sb">for the ships due, with tenders you bid for</span> ${tip(`Needs count the ships due, the tenders you're bidding for, and your orders. ${Math.round(DEPOSIT * 100)}% deposit now, the rest on delivery. Overdraft to ${gbp(-sim.overdraft())} at 1.5% a month; for big kit, see the bank.`)}
    ${(() => { const poor = (Object.keys(CATALOGUE) as Kind[]).filter((k) => sim.orderBlock(k)?.startsWith('Not enough cash')); return sim.done ? '' : `<div class="spend${poor.length ? ' low' : ''}">You can spend <b>${gbp(Math.max(0, sim.spendable()))}</b> this month <span class="sb">(cash plus the ${gbp(sim.overdraft())} overdraft)</span>${poor.length ? `. <b>Red buttons</b> need a bigger deposit than that: <span class="sb">win a service and borrow against it at the bank, or wait for cash to build.</span>` : ''}</div>`; })()}
    <table class="cat kit"><tr><th></th><th>Need</th><th>Have</th><th></th><th class="r">Order (${Math.round(DEPOSIT * 100)}% now)</th></tr>${rows}</table></div>`;
}
function ordersCard(): string {
  if (!sim.orders.length) return '';
  return `<div class="card"><b>On order</b>${sim.orders.map((o, i) => `<div class="orow"><span>${CATALOGUE[o.kind].name}<span class="sb"> · m${o.arrives} · ${gbp(o.balance)} due then</span></span>${o.arrives - sim.m > 1 ? `<button data-cancel="${i}" data-tip="Cancel: the deposit is lost">Cancel</button>` : ''}</div>`).join('')}</div>`;
}
/** Last month's money, one line per item. */
function moneyCard(): string {
  const h = sim.history[sim.history.length - 1], mo = h.money;
  if (!mo) return `<div class="card"><b>Money</b> <span class="sb">shown after the first month</span> ${tip(`Lines pay a price per box moved, and £${REEFER.perDay} a day for each reefer plugged in. You pay labour per move, £0.15m a month fixed, upkeep on kit, and interest. Kit and loan repayments are paid apart from profit.`)}</div>`;
  const f = (x: number) => `£${x.toFixed(2)}m`;
  const rev = mo.rev.reduce((a, r) => a + r.amount, 0), moves = mo.rev.filter((r) => r.unit === 'moves').reduce((a, r) => a + r.moves, 0);
  const line = (a: string, b: string, c: string, cls = '') => `<tr class="${cls}"><td>${a}</td><td class="sb">${b}</td><td class="n">${c}</td></tr>`;
  return `<div class="card"><b>Money, month ${h.m - 1}</b>${mo.strike ? ' <span class="badt">· strike week</span>' : ''}
    <table class="cat money">${mo.rev.map((r) => line(r.name, `${Math.round(r.moves).toLocaleString()} ${r.unit === 'moves' ? '' : r.unit + ' '}× £${r.price}`, f(r.amount))).join('')}
    ${line('<b>Revenue</b>', '', `<b>${f(rev)}</b>`, 'sum')}
    ${line('Labour', `${Math.round(moves).toLocaleString()} × £${(mo.labour * 1e6 / Math.max(1, moves)).toFixed(1)}`, `−${f(mo.labour)}`)}
    ${line('Fixed and upkeep', 'running costs, kit upkeep', `−${f(mo.fixed + mo.upkeep)}`)}
    ${mo.interest || mo.loanInterest ? line('Interest', [mo.interest ? 'overdraft' : '', mo.loanInterest ? 'loans' : ''].filter(Boolean).join(', '), `−${f(mo.interest + mo.loanInterest)}`) : ''}
    ${mo.events ? line('Events', 'overtime, repairs', `−${f(mo.events)}`) : ''}
    ${line('<b>Profit</b>', '', `<b class="${h.profit < 0 ? 'badt' : ''}">${f(h.profit)}</b>`, 'sum')}
    ${line('<span class="sb">Paid apart</span>', `kit ${f(mo.capex)}${mo.repaid ? ` · loans ${f(mo.repaid)}` : ''}`, '')}</table></div>`;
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
  const lane = new Map<number, number>();
  for (const berth of [0, 1]) {
    const on = w.windows.map((x, i) => ({ x, i })).filter(({ x }) => x.berth === berth).sort((a, b) => a.x.start - b.x.start);
    const ends: number[] = [];
    for (const { x, i } of on) { let l = ends.findIndex((e) => e <= x.start); if (l < 0) { l = ends.length; ends.push(0); } ends[l] = x.start + x.dur; lane.set(i, Math.min(l, 1)); }
  }
  const blocks = (berth: 0 | 1) => w.windows.map((x, i) => ({ x, i })).filter(({ x }) => x.berth === berth).map(({ x, i }) => {
    const parts: [number, number][] = x.start + x.dur > 168 ? [[x.start, 168 - x.start], [0, x.start + x.dur - 168]] : [[x.start, x.dur]];
    const short = x.granted < x.cranes - 0.05, tag = `${x.name.split(' ').map((p) => p[0]).join('')}`;
    const tp = `${x.name}: ${day(x.start)} for ${Math.round(x.dur)} h · ${x.cranes} cranes${short ? `, gets ${x.granted.toFixed(1)} on average (cranes shared)` : ''}${x.clash ? ` · clashes ${Math.round(x.clash)} h with another ship` : ''}`;
    const two = w.windows.some((y) => y.berth === berth && y.clash > 0), half = two ? (lane.get(i) ? 'lo' : 'hi') : '';
    return parts.map(([a, d]) => `<div class="win c${i % 6} ${half} ${short ? 'shortw' : ''} ${x.clash ? 'clash' : ''}" style="left:${pct(a)};width:${pct(d)}" data-tip="${esc(tp)}"><span>${tag} ×${x.cranes}</span></div>`).join('');
  }).join('');
  const maxD = Math.max(w.have, ...w.demand, 1), bars: string[] = [];
  for (let h = 0; h < 168; h += 2) { const d = Math.max(w.demand[h], w.demand[h + 1]); if (d) bars.push(`<i class="${d > w.have ? 'over' : ''}" style="left:${pct(h)};height:${(d / maxD) * 100}%"></i>`); }
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => `<span style="left:${pct(i * 24)}">${d}</span>`).join('');
  const over = w.peak > w.have;
  return `<div class="whead"><b>Berth windows, a typical week</b> <span class="sb">${m === sim.m ? 'this month' : `month ${m} (forecast)`} · <span class="${over ? 'badt' : ''}">peak ${w.peak} cranes wanted (${day(w.peakAt)}), ${w.have} on the quay</span></span>
      ${tip('Each block is a ship\'s window: 6 h for mooring and lashing plus working time; letters are the service, ×n the cranes she gets. Hatched: two ships want the same berth at once, so one waits. Red outline: she gets fewer cranes than she needs. The bars show cranes wanted against cranes on the quay; where they overlap past it, ships share and work slower (priority ships first).')}
      <span class="seg"><button data-week="now" class="${weekMode === 'now' ? 'on' : ''}">Now</button><button data-week="worst" class="${weekMode === 'worst' ? 'on' : ''}" ${sim.done ? 'disabled' : ''}>Busiest ahead</button></span></div>
    <div class="wgrid"><div class="wlab">B1<small>400 m</small></div><div class="wrow">${blocks(0)}</div>
      <div class="wlab">B2<small>${B2_LOA} m</small></div><div class="wrow">${blocks(1)}</div>
      <div class="wlab">Cranes</div><div class="wrow cr">${bars.join('')}<b class="have" style="bottom:${(w.have / maxD) * 100}%"><span>${w.have}</span></b></div>
      <div></div><div class="wdays">${days}</div></div>`;
}
/** Plain words for why a ship's moves an hour are what they are (largest loss first). */
function whyText(w: Limit, mph: number, promise: number): string {
  const parts: [number, string][] = [];
  if (w.granted < w.needs - 0.05) {
    const why = w.onQuay < w.needs ? `${w.onQuay} on the quay` : w.granted < Math.min(w.canTake, w.onQuay) - 0.05 ? 'shared with a ship alongside' : `${w.canTake} fit along her`;
    parts.push([1 - w.granted / w.needs, `${+w.granted.toFixed(1)} of ${w.needs} cranes (${why})`]);
  }
  if (w.craneRate < 24.9) parts.push([1 - w.craneRate / 25, `used cranes ${w.craneRate.toFixed(0)}/h`]);
  const slow = Math.min(w.tractor, w.yard, w.rs);
  if (slow < 0.995) {
    const f = slow === w.tractor ? 'tractors' : slow === w.yard ? `yard ${Math.round(w.yardFull * 100)}% full` : 'stackers';
    parts.push([1 - slow, `${f} −${Math.round((1 - slow) * 100)}%`]);
  }
  if (w.deep < 1) parts.push([0.2, 'B1 too shallow −20%']);
  parts.sort((a, b) => b[0] - a[0]);
  return parts.length ? parts.map((p) => p[1]).join(', ') : mph < promise ? 'needs more cranes than fit along her' : '';
}
/** Services: every ship calling, signed or bid for, with her terms, moves an hour against the promise, and her line's rating. */
function servicesCard(): string {
  const act = sim.active(), l = sim.load(), up = sim.upsizeKnown(), vfNow = sim.volumeFactor();
  const rows = sim.services.filter((s) => s.leaving !== -2).map((s) => {
    const i = act.indexOf(s), mph = i >= 0 ? Math.round(l.mph[i]) : null;
    const notes: string[] = [];
    if (i >= 0 && mph! < s.promise) notes.push(`<span class="badt" data-tip="What holds her moves an hour down, biggest first. Cranes: how many she gets against what her promise needs. Tractors, yard and stackers slow every crane; a ship too deep for B1 is lightened or waits for the tide.">${s.promise - mph!} under</span>: ${whyText(l.why[i], l.mph[i], s.promise)}`);
    if (i >= 0 && s.reefer > 0 && l.reeferShort > 0.02) notes.push(`${Math.round(l.reeferShort * 100)}% of reefers turned away`);
    if (up > sim.m && s.name === 'North Sea Express') notes.push(`<span class="warnt">from m${up}: 366 m, 15.8 m, +35% boxes, 85/h (4 cranes)</span>`);
    const tag = (s.joined > sim.m ? `<span class="tagx">from m${s.joined}</span>` : s.leaving >= 0 ? `<span class="tagx bad">leaving m${s.leaving + 1}</span>` : '') + (s.priority ? ' <span class="tagx" data-tip="Co-funded a crane: her ships get their cranes first">priority</span>' : '');
    return `<tr><td><b>${s.name}</b> ${tag}<div class="sb">${s.line} · ${s.loa} m · ${s.draught} m · ${Math.round(s.moves * vfNow)}/call · £${s.price}${s.reefer ? ` · ${Math.round(s.reefer * 100)}% reefer` : ''}</div>${notes.length ? `<div class="sb whyl">${notes.join(' · ')}</div>` : ''}</td>
      <td class="n ${mph !== null && mph < s.promise ? 'badt' : ''}">${mph ?? '–'}<span class="sb">/${s.promise}</span><div class="sb">${cranesFor(s)} cranes</div></td>
      <td><div class="bar"><i style="width:${s.sat}%;background:${s.sat < 30 ? '#e8643c' : s.sat < 45 ? '#f0b84a' : '#6fd39a'}"></i></div><div class="sb">${Math.round(s.sat)}</div></td></tr>`;
  });
  for (const t of sim.tenders.filter((x) => !x.result && x.bid && sim.m >= x.opens)) {
    rows.push(`<tr class="dimrow"><td><b>${t.name}?</b> <span class="tagx">bid</span><div class="sb">${t.line} · ${t.loa} m · ${t.draught} m · ${t.moves}/call · £${PRICE[t.bid!]} · decided m${t.closes}</div></td><td class="n">–<span class="sb">/${t.promise + t.offer}</span><div class="sb">${cranesFor({ loa: t.loa, promise: t.promise + t.offer })} cranes</div></td><td></td></tr>`);
  }
  return `<div class="card"><b>Services</b> <span class="sb">moves/h vs promise · rating</span> ${tip(`New services come only by tender: lines announce one every 6–8 months; win by price, your rating and your terms. Good service (short waits, the moves an hour you promised, slow trucks avoided, reefers plugged in) keeps lines and wins tenders; spare kit alone brings no ships. Boxes a call grow about ${(GROWTH * 1200).toFixed(1)}% a year. Cranes: what her promise needs at 25 an hour each, up to what fits along her (2 under 200 m, 3 under 300 m, 4 above).`)}
    <table class="cat svc">${rows.join('')}</table>${sim.lost.length ? `<p class="sb">Gone: ${sim.lost.join(', ')}</p>` : ''}</div>`;
}
function radio(): string { return sim.radio.slice(-30).reverse().map((r) => `<div><span class="t">${ago(r.m)}</span><b>${r.who}</b> <span class="${r.tone === 'ok' ? 'good' : r.tone}">${r.text}</span></div>`).join(''); }
function refresh(): void {
  if (playing) return; // the panels wait for the month report, so the week isn't given away
  put($('kpiBar'), kpis());
  chartHeads();
  put($('event'), eventCard());
  put($('tenders'), tendersCard());
  put($('bank'), bankCard());
  put($('week'), weekStrip());
  put($('lines'), servicesCard());
  put($('orders'), ordersCard());
  put($('order'), orderCard());
  put($('money'), moneyCard());
  put($('radio'), radio());
  const nb = $<HTMLButtonElement>('next'); nb.disabled = sim.done && !reportOpen; nb.textContent = sim.done ? 'Done' : `Next month ▶`;
  balance();
  draw();
}
/** Wide screens: the event card sits in the middle column, unless that column would overflow and the right one has room. */
function balance(): void {
  const ev = $('event'), b = $('colB'), c = $('colC');
  if (getComputedStyle(b).display === 'contents') { if (ev.parentElement !== b) b.prepend(ev); return; }
  if (ev.parentElement !== b) b.prepend(ev);
  if (!ev.innerHTML || b.scrollHeight <= b.clientHeight) return;
  const h = ev.offsetHeight + 6;
  if (c.clientHeight - c.scrollHeight >= h) c.prepend(ev);
}
// Hover tips that stay open while hovered (owner rule: no native title tips on things that redraw); tap toggles on touch.
const tipEl = $('tip');
function showTip(el: HTMLElement): void {
  if (!$('bubble').hidden) return; // a refusal is showing: don't repeat it in a tip
  tipEl.textContent = el.dataset.tip!; tipEl.hidden = false;
  const r = el.getBoundingClientRect(), t = tipEl.getBoundingClientRect();
  const x = Math.min(innerWidth - t.width - 8, Math.max(8, r.left + r.width / 2 - t.width / 2));
  const y = r.bottom + 6 + t.height > innerHeight ? r.top - t.height - 6 : r.bottom + 6;
  tipEl.style.left = `${x}px`; tipEl.style.top = `${y}px`;
}
document.addEventListener('mouseover', (e) => { const el = (e.target as HTMLElement).closest('[data-tip]') as HTMLElement | null; if (el) showTip(el); else tipEl.hidden = true; });
document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; const el = (e.target as HTMLElement).closest('.ti') as HTMLElement | null; if (el) showTip(el); else tipEl.hidden = true; });
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (b.id === 'next') { nextMonth(); return; }
  if (d.speed) { speed = Number(d.speed); put($('phead'), playHead()); return; }
  if (d.skip !== undefined) { playH = 167.999; return; }
  if (d.close !== undefined) { closeReport(); return; }
  if (b.id === 'help') { brief(); return; }
  if (d.order) { const k = d.order as Kind; const before = sim.orders.length; send({ c: 'order', kind: k }, b); if (sim.orders.length > before) toast(`${CATALOGUE[k].name} ordered: arrives month ${sim.m + CATALOGUE[k].lead}`); return; }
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
addEventListener('keydown', (e) => { if (e.key === 'n' && $('sheet').hidden && !(e.target as HTMLElement).closest('input,textarea')) nextMonth(); });
/** Next month: play the month that ends; pressed during the playback it skips to the report; on the report it goes on. */
function nextMonth(): void {
  if (playing) { playH = 167.999; return; }
  if (reportOpen) { closeReport(); return; } // Done: back to the terminal to decide; the next month waits for you
  if (sim.done) return;
  const err = sim.command({ c: 'next' });
  if (err) { toast(err, true); return; }
  startPlay(sim.played!);
}

// ------------------------------------------------------------------ the month playback (owner: "a play period after Next month")
// After Next month a typical week of the month just played runs on the left: ships arrive in their windows, wait at
// anchor while their berth is taken, are worked by the cranes there are, and sail. It draws only what the sim worked
// out (playWeek in sim.ts). Then a short month report. The side panels update when the report appears.
const pcv = $<HTMLCanvasElement>('pcv'), pctx = pcv.getContext('2d')!;
const SHIP_COL = ['#56b4e9', '#e69f00', '#a78bfa', '#6fd39a', '#e48bd6', '#f0e442'];
let playing = false, reportOpen = false, playH = 0, speed = 1, frames: Frame[] = [], played: Played | null = null, lastT = 0, banners: { at: number; text: string; tone: string }[] = [];
const H_PER_S = 12; // hours of the week a second at 1×: the week takes 14 s
function startPlay(p: Played): void {
  played = p; frames = playWeek(p); playH = 0; playing = true; reportOpen = false; lastT = performance.now();
  banners = [];
  if (p.strike) banners.push({ at: 2, text: 'Strike this month: a week of no work; a quarter of the month\'s moves lost (not shown in this typical week).', tone: 'bad' });
  if (p.event) {
    const e = p.event;
    const at = e.kind === 'storm' ? 80 : 30;
    const text = e.kind === 'storm' ? (e.answer === 'stop' ? 'Gale on Thursday: cranes stopped and tied down for 12 h.' : e.damage ? 'Gale on Thursday: worked on to the limit, and a gust damaged a crane: one fewer from now.' : 'Gale on Thursday: worked on to the limit. It held.')
      : e.kind === 'breakdown' ? (e.answer === 'express' ? 'Crane gearbox: parts flown in, back in days.' : 'Crane gearbox: one crane out all month (normal parts).')
      : `${e.title}: ${e.label}.`;
    banners.push({ at, text, tone: e.damage || (e.kind === 'breakdown' && e.answer !== 'express') ? 'bad' : 'warn' });
  }
  $('playModal').hidden = false; $('preport').hidden = true; lock(true);
  put($('phead'), playHead());
  fitPlay(); requestAnimationFrame(tick);
}
function playHead(): string {
  return `<b>Month ${played!.m}: a typical week</b> <span class="sb">as the sim worked it out</span>
    <span class="seg">${[1, 3].map((v) => `<button data-speed="${v}" class="${speed === v ? 'on' : ''}">${v}×</button>`).join('')}<button data-skip>Skip ▶▶</button></span>`;
}
function fitPlay(): void {
  const r = pcv.getBoundingClientRect(), d = devicePixelRatio || 1;
  pcv.width = Math.round(r.width * d); pcv.height = Math.round(r.height * d); pctx.setTransform(d, 0, 0, d, 0, 0);
}
new ResizeObserver(() => { if (playing) { fitPlay(); drawPlay(); } }).observe(pcv);
function tick(t: number): void {
  if (!playing) return;
  playH = Math.min(167.999, playH + Math.max(0, (t - lastT) / 1000) * H_PER_S * speed); lastT = t;
  drawPlay();
  if (playH >= 167.999) { endPlay(); return; }
  requestAnimationFrame(tick);
}
function endPlay(): void {
  playing = false; reportOpen = true;
  $('wkCur').hidden = true; $('pbanner').innerHTML = '';
  drawPlay();
  refresh();
  put($('preport'), reportHtml()); $('preport').hidden = false;
}
/** While a month plays, the rest of the page is locked: no clicks, no keyboard focus (owner). */
function lock(on: boolean): void { for (const el of [document.querySelector('header'), document.querySelector('main')]) if (el) (el as HTMLElement).inert = on; }
function closeReport(): void {
  reportOpen = false; $('playModal').hidden = true; $('preport').hidden = true; lock(false);
  if (sim.done) debrief();
}
function reportHtml(): string {
  const p = played!, f = (x: number) => `£${x.toFixed(2)}m`;
  const lines = p.sat.map((x) => { const d = Math.round(x.after) - Math.round(x.before); return `<tr><td>${x.name}<span class="sb"> · ${x.line}</span></td><td class="n">${Math.round(x.after)} <span class="${d < 0 ? 'badt' : d > 0 ? 'okt' : 'sb'}">${d > 0 ? '+' : ''}${d}</span></td></tr>`; }).join('');
  const waits = new Map<string, number>();
  for (const fr of frames) for (const x of fr.ships) waits.set(p.ships[x.i].name, Math.max(waits.get(p.ships[x.i].name) ?? 0, x.waited));
  const waited = [...waits].filter(([, w]) => w > 0).map(([n, w]) => `${n} ${w} h`).join(', ');
  const under = p.ships.filter((s) => s.mph < s.promise - 0.5).map((s) => `${s.name} ${Math.round(s.mph)}/${s.promise}`).join(', ');
  const news = [...p.news].sort((a, b) => ({ bad: 0, warn: 1, ok: 2, info: 3 }[a.tone] - { bad: 0, warn: 1, ok: 2, info: 3 }[b.tone])).slice(0, 4);
  return `<div class="t">Month ${p.m} done</div>
    <div class="nums"><span>Revenue <b class="okt">${f(p.rev)}</b></span><span>Costs <b class="badt">${f(p.cost)}</b></span><span>Profit <b class="${p.profit < 0 ? 'badt' : 'okt'}">${f(p.profit)}</b></span></div>
    <p class="sb">${waited ? `Waited at anchor: ${waited}.` : 'No ship waited at anchor.'} ${under ? `<span class="badt">Under their promise (moves an hour): ${under}.</span>` : 'Every ship got the moves an hour she was promised.'}${p.plugsShort > 0.02 ? ` <span class="badt">${Math.round(p.plugsShort * 100)}% of reefers turned away.</span>` : ''}</p>
    <table class="cat">${lines}</table>
    ${news.length ? `<div class="news">${news.map((r) => `<div><b>${r.who}</b> <span class="${r.tone === 'ok' ? 'okt' : r.tone === 'bad' ? 'badt' : r.tone === 'warn' ? 'warnt' : ''}">${r.text}</span></div>`).join('')}</div>` : ''}
    <div class="row"><button class="primary" data-close>Done</button></div>`;
}
function drawPlay(): void {
  const r = pcv.getBoundingClientRect(), W2 = r.width, H2 = r.height, c = pctx, p = played!;
  if (!W2 || !p) return;
  const fr = frames[Math.max(0, Math.min(167, Math.floor(playH)))], frac = playH - Math.floor(playH);
  c.clearRect(0, 0, W2, H2);
  const pad = 14, quayY = Math.round(H2 * 0.6), scale = (W2 - pad * 2 - 24) / 660, b1x = pad, b2x = pad + 400 * scale + 24;
  // Water, anchorage, quay and land.
  c.fillStyle = '#10283a'; c.fillRect(0, 0, W2, quayY);
  c.fillStyle = '#0d2233'; c.fillRect(W2 * 0.45, 8, W2 * 0.55 - 8, H2 * 0.22);
  c.font = '11px system-ui'; c.fillStyle = '#6f8da3'; c.fillText('Anchorage', W2 * 0.45 + 6, 22);
  c.fillStyle = '#26323b'; c.fillRect(0, quayY, W2, H2 - quayY);
  c.fillStyle = '#4a5864'; c.fillRect(0, quayY, W2, 4);
  c.fillStyle = '#8796a3'; c.font = '12px system-ui';
  c.fillText(`B1 · 400 m`, b1x, quayY + 18); c.fillText(`B2 · ${B2_LOA} m`, b2x, quayY + 18);
  c.fillStyle = '#ffffff22'; c.fillRect(b1x, quayY - 2, 400 * scale, 2); c.fillRect(b2x, quayY - 2, B2_LOA * scale, 2);
  // Storm wash.
  if (fr.storm) { c.fillStyle = '#9fb7c822'; c.fillRect(0, 0, W2, quayY); c.fillStyle = '#cfe0ee'; c.font = 'bold 13px system-ui'; c.fillText('Gale: cranes tied down', pad, 44); }
  // Ships.
  let anchorN = 0;
  const hullH = Math.max(14, Math.min(24, H2 * 0.06));
  for (const x of fr.ships) {
    const s = p.ships[x.i], len = s.loa * scale, col = SHIP_COL[x.i % 6], tag = s.name.split(' ').map((w) => w[0]).join('');
    let sx: number, sy: number;
    const bx = s.berth === 0 ? b1x : b2x;
    if (x.phase === 'sea') { const until = (s.start - (fr.h + frac) + 168) % 168, t = Math.max(0, Math.min(1, 1 - until / 4)); /* sails in over 4 h */ sx = W2 + 10 - t * (W2 * 0.3); sy = H2 * 0.12; }
    else if (x.phase === 'anchor') { sx = W2 * 0.47 + (anchorN % 3) * (W2 * 0.17); sy = 30 + Math.floor(anchorN / 3) * (hullH + 16); anchorN++; }
    else { sx = bx + (s.berth === 0 ? 0 : 0); sy = quayY - hullH - 4; }
    const L2 = x.phase === 'sea' || x.phase === 'anchor' ? Math.min(len, W2 * 0.15) : len;
    // Hull.
    c.fillStyle = col; c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + L2 - hullH * 0.6, sy); c.lineTo(sx + L2, sy + hullH / 2); c.lineTo(sx + L2 - hullH * 0.6, sy + hullH); c.lineTo(sx, sy + hullH); c.closePath(); c.fill();
    c.fillStyle = '#0f1418'; c.font = `bold ${hullH > 18 ? 12 : 11}px system-ui`;
    const label = x.phase === 'work' ? `${tag} ×${+x.cranes.toFixed(1)}` : x.phase === 'moor' ? `${tag} mooring` : x.phase === 'unmoor' ? `${tag} leaving` : tag;
    c.fillText(label, sx + 4, sy + hullH / 2 + 4);
    if (x.phase === 'anchor') { c.fillStyle = '#ffb79f'; c.font = '11px system-ui'; c.fillText(`waits ${x.waited} h: B${s.berth + 1} busy`, sx, sy + hullH + 12); }
    if (x.phase === 'work' || x.phase === 'moor' || x.phase === 'unmoor') {
      // Cranes over her, as many as she has this hour (a part crane drawn faint).
      const n = Math.ceil(x.cranes - 1e-6), gap = len / (Math.max(1, n) + 1);
      for (let k = 0; k < n; k++) {
        const cx = sx + gap * (k + 1), part = Math.min(1, x.cranes - k);
        c.globalAlpha = 0.35 + 0.65 * part; c.strokeStyle = '#e6edf3'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(cx - 5, quayY + 2); c.lineTo(cx - 5, sy - 26); c.moveTo(cx + 5, quayY + 2); c.lineTo(cx + 5, sy - 26);
        c.moveTo(cx - 9, sy - 26); c.lineTo(cx + 9, sy - 26); c.moveTo(cx, sy - 26); c.lineTo(cx, sy - 26 - (H2 * 0.04)); c.moveTo(cx - 9, sy - 26); c.lineTo(cx + 10, sy - 26 - H2 * 0.04); c.stroke();
        // A box on the move.
        if (x.phase === 'work' && !fr.storm) { const ph = ((playH * 6 + k * 0.37) % 1), by = sy - 22 + Math.abs(Math.sin(ph * Math.PI)) * -14; c.fillStyle = '#e8643c'; c.fillRect(cx - 4, by, 8, 5); }
        c.globalAlpha = 1; c.lineWidth = 1;
      }
      // Progress and rate.
      const done = 1 - x.left / s.moves;
      c.fillStyle = '#ffffff22'; c.fillRect(sx, quayY + 26, len, 4); c.fillStyle = col; c.fillRect(sx, quayY + 26, len * done, 4);
      c.font = '11px system-ui'; c.fillStyle = s.mph < s.promise - 0.5 ? '#ffb79f' : '#b9c6d0';
      const rateTxt = x.phase === 'work' ? `${Math.round(x.cranes * s.perCrane)}/h now · ${Math.round(s.mph)}/h this month, promised ${s.promise}` : `${Math.round(done * 100)}% done`;
      c.fillText(rateTxt, sx, quayY + 42);
      c.fillStyle = '#8796a3'; c.fillText(`${Math.round(s.moves - x.left)} of ${Math.round(s.moves)} moves`, sx, quayY + 56);
    }
  }
  // Land: crane pool, yard and gate.
  const busy = fr.ships.reduce((a, x) => a + x.cranes, 0), haveNow = fr.storm ? 0 : p.have;
  const gy = H2 - 30, gw = Math.min(160, (W2 - pad * 4) / 3);
  const gauge = (gx: number, label: string, v: number, txt: string) => {
    c.fillStyle = '#8796a3'; c.font = '11px system-ui'; c.fillText(label, gx, gy - 4);
    c.fillStyle = '#1b252c'; c.fillRect(gx, gy, gw, 8); c.fillStyle = v > 1 ? '#e8643c' : v > BUSY ? '#f0b84a' : '#6fd39a'; c.fillRect(gx, gy, gw * Math.min(1, v), 8);
    c.fillStyle = '#d9e2ea'; c.fillText(txt, gx, gy + 20);
  };
  gauge(pad, 'Cranes working', haveNow ? busy / haveNow : 0, `${+busy.toFixed(1)} of ${p.have}${fr.storm ? ' (stopped)' : ''}`);
  gauge(pad * 2 + gw, 'Yard', p.yard, `${Math.round(p.yard * 100)}% full`);
  gauge(pad * 3 + gw * 2, 'Gate', p.gate, `trucks take ${Math.round(p.turn)} min`);
  // Clock and week cursor.
  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  c.fillStyle = '#d9e2ea'; c.font = 'bold 14px system-ui'; c.fillText(`${dayNames[Math.floor(playH / 24)]} ${String(Math.floor(playH % 24)).padStart(2, '0')}:00`, pad, 22);
  const row = document.querySelector('#week .wrow') as HTMLElement | null, cur = $('wkCur');
  if (row && playing) { const rr = row.getBoundingClientRect(), days = document.querySelector('#week .wdays') as HTMLElement; cur.style.left = `${rr.left + (playH / 168) * rr.width}px`; cur.style.top = `${rr.top}px`; cur.style.height = `${(days ? days.getBoundingClientRect().top : rr.bottom) - rr.top}px`; }
  // Banners.
  const live = banners.filter((b) => playH >= b.at && playH < b.at + 40 && playing);
  put($('pbanner'), live.map((b) => `<div class="${b.tone}">${b.text}</div>`).join(''));
}

// ------------------------------------------------------------------ brief and debrief
// The intro's illustration: Coldharbour side-on. A ship alongside, two quay cranes (one lifting), the yard and the gate.
function heroSvg(): string {
  const box = ['#56b4e9', '#e69f00', '#a78bfa', '#6fd39a', '#e48bd6', '#c9a227', '#3d8fc4', '#d0603a'];
  let k = 7; const pick = () => box[(k = (k * 37 + 11) % 97) % box.length];
  let deck = '';
  for (let col = 0; col < 11; col++) { const h = 2 + ((col * 5 + 3) % 3); for (let r = 0; r < h; r++) deck += `<rect x="${78 + col * 19}" y="${80 - r * 11}" width="18" height="10" rx="1" fill="${pick()}"/>`; }
  let yard = '';
  for (let col = 0; col < 7; col++) { const h = 1 + ((col * 3 + 1) % 4); for (let r = 0; r < h; r++) yard += `<rect x="${478 + col * 15}" y="${89 - r * 11}" width="14" height="10" rx="1" fill="${pick()}" opacity=".9"/>`; }
  const crane = (x: number, reach: number, cls: string) => `<g class="${cls}">
      <path d="M${x} 100 L${x + 6} 34 M${x + 40} 100 L${x + 34} 34 M${x} 70 H${x + 40} M${x + 3} 34 H${x + 37}" stroke="#c9d4dd" stroke-width="3" fill="none"/>
      <path d="M${reach} 34 H${x + 70} M${x + 20} 34 L${x + 20} 14 L${reach + 40} 34 M${x + 20} 14 L${x + 70} 34" stroke="#c9d4dd" stroke-width="2" fill="none"/>
      <rect x="${x + 14}" y="38" width="16" height="9" fill="#e8643c"/>
      <g class="trolley"><rect x="${reach + 30}" y="35" width="10" height="5" fill="#d9e2ea"/><line x1="${reach + 35}" y1="40" x2="${reach + 35}" y2="60" stroke="#8796a3" stroke-width="1" class="rope"/><rect x="${reach + 26}" y="60" width="18" height="10" rx="1" fill="#f0e442" class="lift"/></g></g>`;
  return `<svg class="hero" viewBox="0 0 640 150" role="img" aria-label="Coldharbour: a ship alongside, quay cranes working, the yard and the gate">
    <defs><linearGradient id="hs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1a24"/><stop offset="1" stop-color="#1a3346"/></linearGradient>
      <linearGradient id="hw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16405c"/><stop offset="1" stop-color="#0b2233"/></linearGradient></defs>
    <rect width="640" height="150" fill="url(#hs)"/>
    <circle cx="590" cy="26" r="9" fill="#f0e44233"/><circle cx="590" cy="26" r="5" fill="#f0e442aa"/>
    <rect y="104" width="640" height="46" fill="url(#hw)"/>
    <path d="M0 116 Q 40 112 80 116 T 160 116 T 240 116 T 320 116" stroke="#56b4e933" fill="none" class="wave"/>
    <rect x="300" y="100" width="340" height="50" fill="#26323b"/><rect x="300" y="100" width="340" height="3" fill="#4a5864"/>
    <path d="M16 92 H296 L284 118 H36 Z" fill="#2b5f86"/><path d="M16 92 H296 L293 99 H19 Z" fill="#e8643c" opacity=".85"/>
    <rect x="28" y="52" width="40" height="40" fill="#d9e2ea"/><rect x="32" y="56" width="32" height="5" fill="#10283a"/><rect x="44" y="40" width="8" height="12" fill="#8796a3"/>
    ${deck}
    ${crane(318, 140, 'c1')}${crane(392, 210, 'c2')}
    ${yard}
    <rect x="590" y="78" width="28" height="12" fill="#56b4e9"/><rect x="619" y="81" width="12" height="9" fill="#d9e2ea"/><circle cx="598" cy="92" r="3" fill="#0b1218"/><circle cx="625" cy="92" r="3" fill="#0b1218"/>
    <text x="304" y="128" fill="#8796a3" font-size="10" font-family="system-ui">QUAY</text><text x="478" y="128" fill="#8796a3" font-size="10" font-family="system-ui">YARD</text><text x="590" y="128" fill="#8796a3" font-size="10" font-family="system-ui">GATE</text>
  </svg>`;
}
const ICON: Record<string, string> = {
  order: '<path d="M4 20V9l8-5 8 5v11M9 20v-6h6v6" />',
  tender: '<path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7M14 3v5h5" />',
  card: '<path d="M12 3l9 16H3zM12 10v4M12 17v.5" />',
  play: '<path d="M7 4l12 8-12 8z" />',
};
const icon = (k: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${ICON[k]}</svg>`;
function brief(): void {
  const chip = (n: string, t: string) => `<div class="chip2"><b>${n}</b><span>${t}</span></div>`;
  const step = (n: number, ic: string, t: string, d: string) => `<div class="step"><i>${n}</i><div><b>${icon(ic)}${t}</b><span>${d}</span></div></div>`;
  $('sheetBox').innerHTML = `${heroSvg()}<div class="kick">Demo · terminal manager</div><h2>Grow Coldharbour</h2>
    <p class="lead">You run a small container terminal for <b>three years</b>, one month a turn. Grow it, keep your shipping lines happy, and don't run out of cash.</p>
    <div class="chips">${chip('2', 'berths')}${chip('2', 'quay cranes')}${chip('4', 'yard blocks')}${chip('2', 'gate lanes')}${chip('3', 'weekly services')}${chip(gbp(sim.cash), 'cash')}</div>
    <h4>Each month</h4>
    <div class="steps">
      ${step(1, 'order', 'Order kit', 'cranes, yard, gate, reefer plugs. 30% now, the rest on delivery.')}
      ${step(2, 'tender', 'Bid for tenders', 'new services only come this way. Price, promise, crane deal.')}
      ${step(3, 'card', 'Answer the card', 'a gale, a pay claim, a rival… every choice costs something.')}
      ${step(4, 'play', 'Next month', 'watch the week play out, then read the report. Key: N.')}
    </div>
    <h4>The catch: kit is slow</h4>
    <div class="catch">
      <div class="lt">${[['New crane', 14], ['Used crane', 5], ['Yard block', 6], ['Gate lane', 3]].map(([n, m]) => `<div><span>${n}</span><i style="width:${(m as number) / 14 * 100}%"></i><b>${m} mo</b></div>`).join('')}</div>
      <div class="two"><div class="bad"><b>Too late</b>ships wait, lines leave, tenders lost</div><div class="warn"><b>Too early</b>idle kit, paid for on an overdraft</div></div>
    </div>
    <p class="small">The chart's dashed lines are your forecast: demand against what you'll have, and money. <b>Score</b>: what the terminal is worth at the end.</p>
    <details class="small"><summary>Full rules</summary>
      <h4>Where ships come from</h4><p>Each service is one ship a week, in its own berth window. New services come <b>only by tender</b>: a line announces one, you bid, and the cheaper bid and the better your lines' rating, the likelier you win. Building more doesn't bring ships by itself; it keeps your lines happy (short waits, the moves an hour you promised) and that wins tenders. Boxes per call grow slowly on every service.</p>
      <h4>What you need</h4><p><b>Services</b> lists every ship due. <b>Kit</b> works out the cranes (for the busiest overlap in the week), tractors, yard, gate, depth and reefer plugs the ships need, what you have, and lets you order. The <b>berth windows</b> under the chart show the week.</p>
      <h4>Things happen</h4><p>Every few months a card asks you to decide: two late ships arriving together, a crane breakdown, a gale, a rival undercutting you, an alliance asking for better terms, a pay claim. Leave a card and the default (shown on it) applies at Next month. Apart from these, kit always works.</p>
      <h4>Money</h4><p>Lines pay a price per box moved, and £${REEFER.perDay} a day for each reefer box plugged in. You pay labour per move, fixed running costs, upkeep on kit, and interest. For big kit, the <b>bank</b> lends long-term (${LOAN.years} years at ${(LOAN.rate * 100).toFixed(0)}%), but only against a service you've signed. The overdraft is there for short gaps, at about 20% a year.</p>
      <h4>Tenders</h4><p>Pick the price, the moves an hour you promise, and whether the line co-funds a crane for priority. The card shows your chance; a near miss may bring a counter-offer.</p>
      <h4>Score</h4><p>Cash, kit at 60% of what you paid, and three years of the last quarter's profit, less any loans still owed.</p>
      <h4>How real is this?</h4>${REALISM.map(([tag, text]) => `<div><span class="tag ${tag}">${tag}</span>${text}</div>`).join('')}
    </details>
    <div class="btns"><button class="primary" data-start>Start</button><span class="small">Seed ${seed}: the same seed gives the same tenders, market and luck.</span></div>`;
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
fit(); refresh(); brief();
