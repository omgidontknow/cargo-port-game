/**
 * Berth planner demo: page, chart and input. The sim (sim.ts) is headless; this file only reads it and sends commands.
 * Branch preview only.
 */
import { BerthSim, BERTHS, CRANES, WEEK, REALISM, STEP, fits, dayClock, hrs, runHandsOff, runGreedy, type Cmd, type Call, type Ship } from './sim';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), ctx = cv.getContext('2d')!;
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1 + Math.floor(Math.random() * 9999);
let sim = new BerthSim(seed);
let speed = 120, paused = true, acc = 0, started = false, ended = false, seenCalls = 0;
let sel = -1;
/** A plan change being dragged on the chart (mouse only): previewed, sent on release. */
let drag: { ship: number; x0: number; t0: number; berth: number; earliest: number; moved: boolean } | null = null;

// ------------------------------------------------------------------ selectable text (owner rule)
let pressed: HTMLElement | null = null;
addEventListener('pointerdown', (e) => { pressed = e.target as HTMLElement; }, true);
addEventListener('pointerup', () => { setTimeout(() => { pressed = null; }, 0); }, true);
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

function send(cmd: Cmd): void { const err = sim.command(cmd); if (err) toast(err, true); fcKey = ''; refresh(); }
let toastT = 0;
function toast(text: string, err = false): void { const t = $('toast'); t.textContent = text; t.className = err ? 'err' : ''; clearTimeout(toastT); toastT = window.setTimeout(() => { t.textContent = ''; }, 3600); }

// ------------------------------------------------------------------ forecast (cached per time, plan and drag)
let fcKey = '', fc: ReturnType<BerthSim['forecast']> = sim.forecast();
function forecast(): ReturnType<BerthSim['forecast']> {
  const k = `${sim.t}|${sim.log.length}|${drag ? `${drag.ship},${drag.berth},${drag.earliest}` : ''}`;
  if (k !== fcKey) {
    const s = drag ? sim.ships[drag.ship] : null;
    fc = sim.forecast(s && drag ? { ship: s.id, berth: drag.berth, earliest: drag.earliest, cranes: s.cranes } : undefined);
    fcKey = k;
  }
  return fc;
}

// ------------------------------------------------------------------ the chart
const LABEL = 54, HEAD = 28, ROW = 78, ANCH = 64, CR = 52;
let PXH = 10;
const rowY = (b: number) => HEAD + b * ROW;
const ANCH_Y = HEAD + 2 * ROW, CR_Y = ANCH_Y + ANCH + 6, CH = CR_Y + CR + 18;
const x = (m: number) => LABEL + (m / 60) * PXH;
const LINE_COL: Record<string, string> = { Northline: '#56b4e9', Kestrel: '#e69f00', Fenwick: '#a78bfa', 'Baltic Feeders': '#6fd39a', Skerry: '#e48bd6', Corran: '#f0e442', Atlas: '#ff8a65' };
const COL = { bad: '#e8643c', warn: '#f0b84a', ok: '#6fd39a', dim: '#8796a3', line: '#2a353e', text: '#d9e2ea', sel: '#f0e442' };
let narrow = false;

function fit(): void {
  narrow = $('chartWrap').getBoundingClientRect().width < 700;
  PXH = narrow ? 7 : 10;
  const W = LABEL + ((WEEK + 24 * 60) / 60) * PXH, d = devicePixelRatio || 1;
  cv.style.width = `${W}px`; cv.style.height = `${CH}px`;
  cv.width = Math.round(W * d); cv.height = Math.round(CH * d);
  ctx.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener('resize', () => { fit(); draw(); });

/** Where each ship's block sits (for tapping and dragging). */
let blocks: { id: number; x0: number; x1: number; y0: number; y1: number }[] = [];

function hatch(x0: number, y0: number, w: number, h: number, col: string): void {
  ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip();
  ctx.strokeStyle = col; ctx.lineWidth = 1.5;
  for (let k = -h; k < w; k += 7) { ctx.beginPath(); ctx.moveTo(x0 + k, y0 + h); ctx.lineTo(x0 + k + h, y0); ctx.stroke(); }
  ctx.restore();
}

function draw(): void {
  const { ships, hist } = forecast();
  const W = cv.width / (devicePixelRatio || 1);
  ctx.clearRect(0, 0, W, CH);
  // Day header and grid.
  ctx.font = '11px system-ui'; ctx.textBaseline = 'middle';
  for (let h = 0; h <= WEEK / 60 + 24; h += 6) {
    const xx = x(h * 60);
    ctx.strokeStyle = h % 24 === 0 ? '#34424d' : '#1d272e'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(xx, HEAD - 6); ctx.lineTo(xx, CR_Y + CR); ctx.stroke();
    if (h % 24 === 0) { ctx.fillStyle = COL.text; ctx.fillText(dayClock(h * 60).slice(0, 3), xx + 4, 12); }
    else if (!narrow || h % 12 === 0) { ctx.fillStyle = COL.dim; ctx.fillText(`${String(h % 24).padStart(2, '0')}`, xx + 2, 22); }
  }
  // Rows.
  BERTHS.forEach((_, i) => { ctx.fillStyle = i % 2 ? '#141c22' : '#17212a'; ctx.fillRect(LABEL, rowY(i), W - LABEL, ROW); });
  ctx.fillStyle = '#0f1820'; ctx.fillRect(LABEL, ANCH_Y, W - LABEL, ANCH);
  // Windows: a bracket on the ship's planned berth.
  blocks = [];
  for (const s of ships) {
    const y = rowY(s.berth), c = LINE_COL[s.line] ?? COL.dim;
    ctx.fillStyle = c; ctx.globalAlpha = 0.5; ctx.fillRect(x(s.window), y + 3, (4 * 60 / 60) * PXH, 3); ctx.globalAlpha = 1;
  }
  // Ships alongside (forecast for the future, as happened for the past).
  for (const s of ships) {
    if (s.tBerth < 0) continue;
    const real = sim.ships[s.id];
    const y = rowY(s.berth) + 10, h = ROW - 20, c = LINE_COL[s.line] ?? COL.dim;
    const end = s.tGone >= 0 ? s.tGone : sim.t;
    const x0 = x(s.tBerth), x1 = Math.max(x0 + 4, x(end));
    ctx.fillStyle = c; ctx.globalAlpha = real.phase === 'gone' ? 0.45 : 0.85; ctx.fillRect(x0, y, x1 - x0, h); ctx.globalAlpha = 1;
    // Mooring and sailing hours lighter.
    ctx.fillStyle = 'rgba(15,20,24,.35)'; ctx.fillRect(x0, y, Math.min(x1 - x0, PXH), h); ctx.fillRect(Math.max(x0, x1 - PXH), y, Math.min(x1 - x0, PXH), h);
    // Past the promise: red tail.
    const pr = sim.promised(s);
    if (end > pr) { ctx.fillStyle = COL.bad; ctx.fillRect(Math.max(x0, x(pr)), y + h - 6, x1 - Math.max(x0, x(pr)), 6); }
    if (s.id === sel || drag?.ship === s.id) { ctx.strokeStyle = COL.sel; ctx.lineWidth = 2; ctx.strokeRect(x0 - 1, y - 1, x1 - x0 + 2, h + 2); }
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y, x1 - x0, h); ctx.clip();
    ctx.fillStyle = '#0f1418'; ctx.font = 'bold 11px system-ui'; ctx.fillText(s.name, x0 + 4, y + 13);
    ctx.font = '10px system-ui'; ctx.fillText(`${s.moves} moves · ${s.cranes} cr${s.cranes > 1 ? 'anes' : 'ane'}`, x0 + 4, y + 27);
    ctx.fillText(`sails ${dayClock(end).slice(4)}`, x0 + 4, y + 41);
    ctx.restore();
    blocks.push({ id: s.id, x0, x1, y0: y, y1: y + h });
  }
  // Anchorage: waits, stacked so they never overlap; ETAs of ships still at sea.
  const lanes: number[] = [];
  const order = [...ships].sort((a, b) => (a.tArrive >= 0 ? a.tArrive : a.eta) - (b.tArrive >= 0 ? b.tArrive : b.eta));
  for (const s of order) {
    const a = s.tArrive >= 0 ? s.tArrive : s.eta, bt = s.tBerth >= 0 ? s.tBerth : sim.t;
    let k = lanes.findIndex((end) => end <= a); if (k < 0) { k = lanes.length; lanes.push(0); }
    if (k > 3) k = 3;
    lanes[k] = Math.max(bt, a + 6 * 60);
    const y = ANCH_Y + 6 + k * 14, c = LINE_COL[s.line] ?? COL.dim;
    if (bt > a) {
      const fault = sim.waitFault(s, bt) > 0;
      hatch(x(a), y, x(bt) - x(a), 10, fault ? COL.bad : c);
      ctx.strokeStyle = fault ? COL.bad : c; ctx.lineWidth = 1; ctx.strokeRect(x(a), y, x(bt) - x(a), 10);
    }
    // Arrival mark: a triangle (solid once arrived; open while it's an ETA).
    ctx.fillStyle = c; ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(x(a), y); ctx.lineTo(x(a) - 5, y + 10); ctx.lineTo(x(a) + 5, y + 10); ctx.closePath();
    if (sim.ships[s.id].phase === 'sea') ctx.stroke(); else ctx.fill();
  }
  // Cranes in use (and wanted, when more than the pool).
  const bw = (STEP / 60) * PXH, ch = (CR - 10) / CRANES;
  for (const hh of [...sim.hist, ...hist]) {
    const xx = x(hh.t - STEP);
    ctx.fillStyle = '#3b5566'; ctx.fillRect(xx, CR_Y + CR - hh.use * ch, bw, hh.use * ch);
    if (hh.want > hh.pool) { ctx.fillStyle = COL.bad; ctx.fillRect(xx, CR_Y + CR - hh.pool * ch - 3, bw, 3); }
    if (hh.pool < CRANES) { ctx.fillStyle = 'rgba(232,100,60,.25)'; ctx.fillRect(xx, CR_Y + CR - CRANES * ch, bw, (CRANES - hh.pool) * ch); }
  }
  ctx.strokeStyle = COL.line; ctx.strokeRect(LABEL, CR_Y + CR - CRANES * ch, W - LABEL, CRANES * ch);
  // The past is dimmed; now is a line.
  ctx.fillStyle = 'rgba(8,12,15,.45)'; ctx.fillRect(LABEL, HEAD - 6, x(sim.t) - LABEL, CR_Y + CR - HEAD + 6);
  ctx.strokeStyle = COL.sel; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x(sim.t), HEAD - 8); ctx.lineTo(x(sim.t), CR_Y + CR + 4); ctx.stroke();
  ctx.fillStyle = COL.sel; ctx.font = 'bold 10px system-ui'; ctx.fillText('now', x(sim.t) + 3, CR_Y + CR + 11);
  // Row labels stay put at the left edge as the chart scrolls.
  const sl = $('chartWrap').scrollLeft;
  ctx.fillStyle = '#12202b'; ctx.fillRect(sl, HEAD - 6, LABEL - 2, CH - HEAD + 6);
  BERTHS.forEach((b, i) => {
    ctx.fillStyle = COL.text; ctx.font = 'bold 13px system-ui'; ctx.fillText(b.name, sl + 8, rowY(i) + 18);
    ctx.font = '10px system-ui'; ctx.fillStyle = COL.dim; ctx.fillText(`${b.len} m`, sl + 8, rowY(i) + 34); ctx.fillText(`${b.depth} m deep`, sl + 8, rowY(i) + 47);
  });
  ctx.fillStyle = COL.text; ctx.font = 'bold 12px system-ui'; ctx.fillText('Anchor', sl + 6, ANCH_Y + 16);
  ctx.font = '10px system-ui'; ctx.fillStyle = COL.dim; ctx.fillText('waiting', sl + 6, ANCH_Y + 30);
  ctx.fillStyle = COL.text; ctx.font = 'bold 12px system-ui'; ctx.fillText('Cranes', sl + 6, CR_Y + 16);
  ctx.font = '10px system-ui'; ctx.fillStyle = COL.dim; ctx.fillText(`of ${CRANES}`, sl + 6, CR_Y + 30);
  ctx.textBaseline = 'alphabetic';
}

// ------------------------------------------------------------------ chart input: tap selects; mouse drag moves (berth, earliest)
function at(e: PointerEvent): [number, number] { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
const canPlan = (s: Ship) => s.phase === 'sea' || s.phase === 'anchor';
cv.addEventListener('pointerdown', (e) => {
  const [px, py] = at(e);
  const b = blocks.find((k) => px >= k.x0 && px <= k.x1 && py >= k.y0 && py <= k.y1);
  if (!b) { if (py < CR_Y) { sel = -1; refresh(); } return; }
  sel = b.id;
  const s = sim.ships[b.id];
  if (e.pointerType === 'mouse' && canPlan(s)) {
    drag = { ship: s.id, x0: px, t0: forecast().ships[s.id].tBerth, berth: s.berth, earliest: s.earliest, moved: false };
    cv.setPointerCapture(e.pointerId);
  }
  refresh();
});
cv.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const [px, py] = at(e);
  const s = sim.ships[drag.ship];
  if (Math.abs(px - drag.x0) > 4) drag.moved = true;
  if (!drag.moved) return;
  const tNew = Math.max(0, Math.round((drag.t0 + ((px - drag.x0) / PXH) * 60) / 60) * 60);
  const arr = s.tArrive >= 0 ? s.tArrive : s.eta;
  drag.earliest = tNew <= arr ? -1 : tNew;
  const row = Math.floor((py - HEAD) / ROW);
  if (row >= 0 && row < BERTHS.length && fits(s, row)) drag.berth = row;
  draw(); renderSide();
});
function endDrag(): void {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.moved) send({ c: 'plan', ship: d.ship, berth: d.berth, earliest: d.earliest });
  else refresh();
}
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', () => { drag = null; refresh(); });

// ------------------------------------------------------------------ panels
function kpis(): string {
  const { ships } = forecast();
  const wait = ships.reduce((a, s) => a + sim.waitFault(s, s.tBerth), 0);
  const late = ships.reduce((a, s) => a + Math.max(0, (s.tGone >= 0 ? s.tGone : sim.t) - sim.promised(s)), 0);
  const kept = ships.filter((s) => s.tBerth >= 0 && sim.waitFault(s, s.tBerth) <= 60).length;
  const now = sim.hist[sim.hist.length - 1];
  return `<span class="kpi"><small>Now</small><b>${dayClock(sim.t)}</b></span>
    <span class="kpi ${kept < ships.length ? 'warn' : 'ok'}"><small>Berthed in window (forecast)</small><b>${kept}/${ships.length}</b></span>
    <span class="kpi ${wait > 600 ? 'bad' : wait > 0 ? 'warn' : 'ok'}"><small>Waiting in window</small><b>${hrs(wait)}</b></span>
    <span class="kpi ${late > 1200 ? 'bad' : late > 0 ? 'warn' : 'ok'}"><small>Sailing after promise</small><b>${hrs(late)}</b></span>
    <span class="kpi ${sim.pool < CRANES ? 'bad' : ''}"><small>Cranes working</small><b>${now ? now.use : 0}/${sim.pool}</b></span>`;
}
function callCard(c: Call): string {
  return `<div class="card ask" data-card="${c.id}"><div class="t">${c.title}</div><p>${c.text}</p>
    <div class="row" style="flex-direction:column;align-items:stretch">${c.options.map((o) => `<button class="opt" data-ans="${c.id}" data-opt="${o.id}">${o.label}${o.hint ? `<small>${o.hint}</small>` : ''}</button>`).join('')}</div>
    <div class="hint">${dayClock(c.t)}</div></div>`;
}
function shipCard(): string {
  if (sel < 0) return `<div class="card"><b>Tap a ship</b><p class="hint">On the chart or in the list. Then change its berth, its cranes, or hold it until later. With a mouse you can also drag it: sideways to hold it back, up or down to the other berth. The chart redraws the whole week as you go.</p></div>`;
  const s = sim.ships[sel], f = forecast().ships[sel];
  const plan = canPlan(s);
  const arr = s.tArrive >= 0 ? `arrived ${dayClock(s.tArrive)}` : `ETA ${dayClock(s.eta)}${s.eta === s.window ? ' (proforma)' : ''}`;
  const wait = sim.waitFault(f, f.tBerth);
  return `<div class="card"><b>${s.name}</b> · ${s.line}${s.adhoc ? ' · extra call' : ''}
    <p>${s.loa} m, draught ${s.draught} m · ${s.moves} moves · up to ${s.maxCranes} cranes<br>Window ${dayClock(s.window)} (+4 h) · ${arr}<br>
    Forecast: berths ${dayClock(f.tBerth)}${wait ? ` <span class="bad">after ${hrs(wait)} waiting in its window</span>` : ''} · sails ${dayClock(f.tGone)}${f.tGone > sim.promised(f) ? ` <span class="bad">${hrs(f.tGone - sim.promised(f))} after promise</span>` : ''}<br>
    <span class="sb">Promise: ${s.promise} moves/h at berth, so sail by ${dayClock(sim.promised(f))}.</span></p>
    <div class="row"><span class="lbl">Berth</span>${BERTHS.map((b, i) => `<button data-berth="${i}" class="${s.berth === i ? 'on' : ''}" ${!plan || !fits(s, i) ? 'disabled' : ''} title="${fits(s, i) ? '' : 'too long or too deep for this berth'}">${b.name}</button>`).join('')}</div>
    <div class="row"><span class="lbl">Cranes</span><button data-cr="-1" ${s.cranes <= 1 ? 'disabled' : ''}>−</button><b>${s.cranes}</b><button data-cr="1" ${s.cranes >= s.maxCranes ? 'disabled' : ''}>+</button><span class="sb">${s.phase === 'work' ? `working with ${s.craneNow}` : ''}</span></div>
    <div class="row"><span class="lbl">Berth at</span>${plan ? `<button data-hold="-60">−1 h</button><button data-hold="60">+1 h</button><button data-hold="360">+6 h</button><button data-hold="0" class="${s.earliest < 0 ? 'on' : ''}">On arrival</button>` : '<span class="sb">alongside</span>'}</div>
    ${plan && s.earliest >= 0 ? `<p class="hint">Held: not before ${dayClock(s.earliest)}.</p>` : ''}</div>`;
}
function issues(): string {
  const { ships, hist } = forecast();
  const out: string[] = [];
  for (const s of ships) {
    const w = sim.waitFault(s, s.tBerth);
    if (w >= 60) out.push(`<li data-ship="${s.id}"><b>${s.name}</b> waits ${hrs(w)} at anchor in its window</li>`);
    const l = (s.tGone >= 0 ? s.tGone : sim.t) - sim.promised(s);
    if (l >= 60 && sim.ships[s.id].phase !== 'gone') out.push(`<li data-ship="${s.id}"><b>${s.name}</b> sails ${hrs(l)} after promise</li>`);
  }
  // Crane shortages, as spans.
  let from = -1;
  for (let i = 0; i <= hist.length; i++) {
    const short = i < hist.length && hist[i].want > hist[i].pool;
    if (short && from < 0) from = i;
    if (!short && from >= 0) { if (i - from >= 4) out.push(`<li>Cranes short ${dayClock(hist[from].t - STEP)}–${dayClock(hist[i - 1].t).slice(4)}: ships want ${Math.max(...hist.slice(from, i).map((h) => h.want))}, there are ${hist[from].pool}</li>`); from = -1; }
  }
  return out.length ? `<div class="card"><b>Plan check</b><ul class="iss">${out.slice(0, 10).join('')}</ul><p class="hint">Tap a line to select the ship.</p></div>` : '<div class="card"><b>Plan check</b><p class="good">Every ship berths in its window and sails on promise.</p></div>';
}
function list(): string {
  const { ships } = forecast();
  const rows = [...ships].sort((a, b) => a.window - b.window).map((f) => {
    const s = sim.ships[f.id], w = sim.waitFault(f, f.tBerth), l = (f.tGone >= 0 ? f.tGone : sim.t) - sim.promised(f);
    const st = s.phase === 'sea' ? `ETA ${dayClock(s.eta)}` : s.phase === 'anchor' ? 'at anchor' : s.phase === 'gone' ? 'sailed' : 'alongside';
    return `<tr data-ship="${f.id}" class="${f.id === sel ? 'sel' : ''}"><td><i class="dot" style="background:${LINE_COL[f.line]}"></i>${f.name}</td><td>${dayClock(f.window)}</td><td>${st}</td><td>${BERTHS[f.berth].name} · ${f.cranes}</td><td>${dayClock(f.tBerth)}${w ? ` <span class="bad">+${hrs(w)}</span>` : ''}</td><td>${dayClock(f.tGone)}${l > 0 ? ` <span class="bad">+${hrs(l)}</span>` : ''}</td></tr>`;
  }).join('');
  return `<table class="ships"><thead><tr><th>Ship</th><th>Window</th><th>Now</th><th>Berth · cranes</th><th>Berths</th><th>Sails</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function radio(): string {
  return sim.radio.slice(-30).reverse().map((r) => `<div><span class="t">${dayClock(r.t)}</span><b>${r.who}</b> <span class="${r.tone === 'ok' ? 'good' : r.tone}">${r.text}</span></div>`).join('');
}
function renderSide(): void {
  put($('kpiBar'), kpis());
  const open = sim.calls.filter((c) => !c.answered);
  put($('needs'), open.length ? `<h3>Needs you</h3>${open.map(callCard).join('')}` : '');
  put($('sel'), shipCard());
  put($('issues'), issues());
  put($('list'), list());
  put($('radio'), radio());
}
function refresh(): void { $('clock').textContent = dayClock(sim.t); renderSide(); draw(); }

document.addEventListener('click', (e) => {
  const tr = (e.target as HTMLElement).closest('[data-ship]') as HTMLElement | null;
  if (tr && !(e.target as HTMLElement).closest('button')) { sel = Number(tr.dataset.ship); refresh(); scrollToShip(sel); return; }
  const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.ans) { send({ c: 'answer', call: d.ans, option: d.opt! }); return; }
  if (sel >= 0) {
    const s = sim.ships[sel];
    if (d.berth) { send({ c: 'plan', ship: sel, berth: Number(d.berth) }); return; }
    if (d.cr) { send({ c: 'plan', ship: sel, cranes: s.cranes + Number(d.cr) }); return; }
    if (d.hold !== undefined) {
      const v = Number(d.hold);
      if (v === 0) { send({ c: 'plan', ship: sel, earliest: -1 }); return; }
      const base = s.earliest >= 0 ? s.earliest : forecast().ships[sel].tBerth;
      const arr = s.tArrive >= 0 ? s.tArrive : s.eta;
      const n = Math.max(0, base + v);
      send({ c: 'plan', ship: sel, earliest: n <= arr ? -1 : n }); return;
    }
  }
  if (d.again) { restart(Number(d.again)); return; }
  if (d.start !== undefined) { $('sheet').hidden = true; started = true; paused = false; syncSpeed(); return; }
});
function scrollToShip(id: number): void {
  const f = forecast().ships[id]; const t = f.tBerth >= 0 ? f.tBerth : f.eta;
  const w = $('chartWrap'); const px = x(t);
  if (px < w.scrollLeft + 40 || px > w.scrollLeft + w.clientWidth - 120) w.scrollTo({ left: Math.max(0, px - 80), behavior: 'smooth' });
}

// ------------------------------------------------------------------ speed and the loop (minutes of sim per real second)
function syncSpeed(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.classList.toggle('on', !paused && Number(b.dataset.speed) === speed));
  $('pause').textContent = paused ? '▶' : '⏸';
}
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.addEventListener('click', () => { speed = Number(b.dataset.speed); paused = false; started = true; syncSpeed(); }));
$('pause').addEventListener('click', () => { paused = !paused; started = true; syncSpeed(); });
$('help').addEventListener('click', () => brief());
addEventListener('keydown', (e) => { if (e.code === 'Space' && !(e.target as HTMLElement).closest('input,textarea')) { e.preventDefault(); paused = !paused; syncSpeed(); } });

let last = performance.now();
let follow = true;
$('chartWrap').addEventListener('scroll', () => { if (!autoScroll) follow = false; autoScroll = false; draw(); }, { passive: true });
let autoScroll = false;
function loop(now: number): void {
  const dt = Math.min(0.25, (now - last) / 1000); last = now;
  if (!paused && started && !ended && !drag) {
    acc += dt * speed;
    while (acc >= STEP && !sim.done) {
      sim.step(); acc -= STEP;
      if (sim.calls.length > seenCalls) {
        const fresh = sim.calls.slice(seenCalls); seenCalls = sim.calls.length;
        if (fresh.some((c) => c.weighty && !c.answered)) { paused = true; acc = 0; toast('Paused: something needs you.'); syncSpeed(); break; }
      }
    }
    if (follow) { const w = $('chartWrap'); const px = x(sim.t); if (px > w.scrollLeft + w.clientWidth * 0.7) { autoScroll = true; w.scrollLeft = px - w.clientWidth * 0.3; } }
    if (sim.done) { ended = true; debrief(); }
  }
  if (now - lastRefresh > 150) { lastRefresh = now; refresh(); }
  requestAnimationFrame(loop);
}
let lastRefresh = 0;

// ------------------------------------------------------------------ brief and debrief
function brief(): void {
  $('sheetBox').innerHTML = `<div class="kick">Demo · berth planner</div><h2>A week at Coldharbour</h2>
    <p>Two berths (<b>B1</b> 400 m, 15 m deep; <b>B2</b> 260 m, 12 m deep) and <b>${CRANES} quay cranes</b> shared between them. ${sim.ships.length} ship calls this week, each with a <b>berth window</b> agreed with its line: arrive in it and the terminal promises to berth you on arrival and to work you at an agreed rate.</p>
    <p>ETAs move as the week goes on; ships more than 4 days out show their proforma time. The planner's first plan: every ship to the first berth it fits, as many cranes as it can take, in order of arrival. Big ships take 4 cranes and leave the other berth with 1.</p>
    <h4>What you can do</h4><ul>
      <li><b>Tap a ship</b> (on the chart or in the list): change its berth, its cranes, or hold it until later.</li>
      <li><b>Drag a ship</b> with a mouse: sideways to hold it back, up or down to the other berth. The chart redraws the whole week as you drag.</li>
      <li>Red hatching at anchor: a ship waiting in its window (your fault). A red tail: sailing after the promise. A red tick on the crane strip: ships want more cranes than there are.</li></ul>
    <p class="small">Lines may ask for favours; a crane can break. Decisions pause the game. Seed ${seed}: the same seed replays the same week.</p>
    <div class="btns"><button class="primary" data-start>Start the week</button></div>`;
  $('sheet').hidden = false;
}
function debrief(): void {
  const s = sim.score(), off = runHandsOff(seed).score(), rule = runGreedy(seed).score();
  const g = (v: string) => `<span class="gr g${v}">${v}</span>`;
  const row = (name: string, x: ReturnType<BerthSim['score']>) => `<tr><th>${name}</th><td>${x.total}</td><td>${x.onWindow}/${x.calls} in window · ${x.waitH} h waiting · ${x.lateH} h late</td></tr>`;
  $('sheetBox').innerHTML = `<div class="kick">Week over · ${dayClock(sim.t)}</div><h2>Debrief</h2>
    <div class="big">${s.total}</div><p class="small">out of 1000</p>
    <table class="res">
      <tr><th>Lines</th><td>${g(s.grades.lines)}</td><td>${s.onWindow}/${s.calls} ships berthed in their window · ${s.waitH} h waiting at anchor in window</td></tr>
      <tr><th>Promises</th><td>${g(s.grades.promises)}</td><td>${s.lateH} h of sailing after the promise, all ships together</td></tr>
      <tr><th>Favours</th><td></td><td>${sim.bonus ? `+${sim.bonus} for the lines' requests you took` : 'none taken'}</td></tr>
    </table>
    <h4>The same week, planned two other ways</h4>
    <table class="res">${row('You', s)}${row('Hands off', off)}${row('Planner\'s rule', rule)}</table>
    <p class="small">Planner's rule: every 6 h, try each ship not yet alongside on the other berth and with one crane fewer or more; keep a change if the forecast gets better. It refuses the lines' favours.</p>
    <h4>Your decisions</h4><ul class="small">${sim.decisions.map((d) => `<li>${dayClock(d.t)} ${d.text}</li>`).join('') || '<li>None: the first plan ran as it was.</li>'}</ul>
    <div class="btns"><button class="primary" data-again="${seed}">Replay this week</button><button data-again="0">New week</button></div>`;
  $('sheet').hidden = false;
}
function restart(sd: number): void {
  seed = sd || 1 + Math.floor(Math.random() * 9999);
  sim = new BerthSim(seed); seenCalls = 0; sel = -1; ended = false; started = false; paused = true; speed = 120; acc = 0; fcKey = ''; follow = true;
  history.replaceState(null, '', `?seed=${seed}`);
  $('chartWrap').scrollLeft = 0;
  syncSpeed(); brief(); refresh();
}

$('build').textContent = BUILD;
put($('realList'), REALISM.map(([tag, text]) => `<div><span class="tag ${tag}">${tag}</span>${text}</div>`).join(''));
fit(); syncSpeed(); refresh(); brief();
requestAnimationFrame(loop);
