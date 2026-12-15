/**
 * Quay supervisor demo: page, drawing and input. The sim (sim.ts) is headless; this file only reads it and sends
 * commands. Branch preview only.
 */
import { QuaySim, BAY_LABEL, N_BAYS, YARD_X, WINDOW_END, START, GAP, REALISM, CAUSE_TEXT, clock, type Crane, type Cmd, type Task, type DevCall } from './sim';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), ctx = cv.getContext('2d')!;
// Crane colours stay clear of the status colours (green ok, amber warning, red problem, yellow selected).
const CRANE_COL = ['#56b4e9', '#a78bfa', '#e48bd6'];
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1 + Math.floor(Math.random() * 9999);
let sim = new QuaySim(seed);
let speed = 90, paused = true, autoPause = true, acc = 0;
let selBay = -1;
let seenRadio = 0;
let started = false;
/** Lane status words short enough for a phone's lane label (full text on hover and in the radio). */
const SHORT_CAUSE: Record<string, string> = { tractor: 'no tractors', yard: 'slow yard', late: 'late box', blocked: 'blocked', down: 'broken down', cover: 'no room: cover' };
/** A call option under the pointer: extra seconds per bay, previewed on the lanes and in the KPI bar. */
let pv: Record<number, number> | null = null;
const mins = (s: number) => Math.round(s / 60);
const sign = (m: number) => (m > 0 ? `+${m}` : m < 0 ? `${m}` : '±0');
/** Paused by a call (not by the player): the Needs-you list says so and offers Carry on. */
let callPause = false;
/** Calls answered without changing anything ("leave it"), so their cards close. */
const acked = new Set<string>();
/** Open calls still waiting for an answer (counted while Needs you is drawn). */
let openAsks = 0;
let slowAck = -1; // the slow-yard call the player has answered (by its start time)

/** Text selected inside this element (the player is copying): leave it alone until they're done. */
/** Replace an element's HTML only when it changed and isn't holding a text selection. */
/**
 * Text in the UI is always selectable (owner rule). Panels re-render often, so nothing is redrawn while the pointer
 * is pressed on it or while a selection sits in it, and a click that ends a text selection doesn't also act.
 */
let pressed: HTMLElement | null = null;
addEventListener('pointerdown', (e) => { pressed = e.target as HTMLElement; }, true);
addEventListener('pointerup', () => { setTimeout(() => { pressed = null; }, 0); }, true);
addEventListener('pointercancel', () => { pressed = null; }, true);
addEventListener('click', (e) => {
  const sel = getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim() && !(e.target as HTMLElement).closest('button')) e.stopPropagation();
}, true);
function held(el: HTMLElement): boolean {
  if (pressed && el.contains(pressed)) return true;
  const s = getSelection();
  return !!s && !s.isCollapsed && ((!!s.anchorNode && el.contains(s.anchorNode)) || (!!s.focusNode && el.contains(s.focusNode)));
}
function put(el: HTMLElement, html: string): void { if (el.innerHTML !== html && !held(el) && (el as HTMLElement & { _h?: string })._h !== html) { el.innerHTML = html; (el as HTMLElement & { _h?: string })._h = html; } }

// ------------------------------------------------------------------ commands
function send(cmd: Cmd): void {
  const err = sim.command(cmd);
  seenRadio = sim.radio.length; // replies to your own answer never pause the game
  if (err) toast(err, true);
  refresh(true);
}
let toastT = 0;
function toast(text: string, err = false, ms = 2600): void {
  const el = $('toast'); el.textContent = text; el.className = err ? 'err' : ''; toastT = performance.now() + ms;
}

/** A bay given to STS3 before it's called calls it over (booked for 23:30 if it's still busy on berth 2). */
function callIfAway(c: Crane): string {
  if (c.state !== 'away' || sim.sts3Called) return '';
  sim.command({ c: 'callSTS3' });
  return ` · ${c.name} called over, here ~${clock(c.arriveAt)}`;
}
/** "Next" for a crane: after the bay it's on now, or first if it isn't working one. */
function nextIndex(c: Crane): number { return c.queue.length && (c.work || Math.abs(c.pos - c.queue[0]) < 0.01) ? 1 : 0; }
const present = (c: Crane) => c.state !== 'away';
const ownerOf = (bay: number) => sim.cranes.find((c) => c.queue.includes(bay));

// ------------------------------------------------------------------ ship strip (canvas)
let W = 0, H = 0, P = 0;
const bx = (i: number) => (i + 2.7) * P; // bay index → x (yard at YARD_X sits at the left)
const Y = { hullTop: 0, hullBot: 0, rail: 0, lane0: 0, laneGap: 0, deck: 0 };
function resize(): void {
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  W = r.width; H = r.height; cv.width = Math.round(W * d); cv.height = Math.round(H * d); ctx.setTransform(d, 0, 0, d, 0, 0);
  P = W / (N_BAYS + 4.6);
  Y.hullTop = H * 0.1; Y.hullBot = H * 0.56; Y.deck = Y.hullTop + (Y.hullBot - Y.hullTop) * 0.42;
  Y.rail = H * 0.62; Y.lane0 = H * 0.7; Y.laneGap = Math.max(7, H * 0.055);
}
addEventListener('resize', () => { resize(); refresh(true); });
$('marks').addEventListener('click', (e) => { const m = (e.target as HTMLElement).closest<HTMLElement>('.mk'); if (m) select(Number(m.dataset.bay)); });

function rr(x: number, y: number, w: number, h: number, r: number): void { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
const left = (tk: Task[], pred: (t: Task) => boolean) => tk.filter(pred).reduce((a, t) => a + t.n, 0);

function draw(): void {
  ctx.clearRect(0, 0, W, H);
  // Water and quay.
  const g = ctx.createLinearGradient(0, 0, 0, Y.rail);
  g.addColorStop(0, '#0d2333'); g.addColorStop(1, '#123247');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, Y.rail - 6);
  ctx.fillStyle = '#2a3136'; ctx.fillRect(0, Y.rail - 6, W, H - Y.rail + 6);
  ctx.fillStyle = '#353d43'; ctx.fillRect(0, Y.rail - 6, W, 3);
  ctx.strokeStyle = '#4b555c'; ctx.lineWidth = 1;
  for (const y of [Y.rail - 1, Y.rail + 9]) { ctx.beginPath(); ctx.moveTo(P * 1.9, y); ctx.lineTo(W, y); ctx.stroke(); }
  // Yard at the west end.
  const yx = bx(YARD_X);
  ctx.fillStyle = '#1e2529'; ctx.fillRect(0, Y.rail - 6, P * 1.85, H);
  for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) {
    ctx.fillStyle = ['#7f5a3a', '#3f6b8a', '#6b7a3a', '#8a4a4a'][(r + k) % 4];
    ctx.fillRect(yx - P * 0.62 + k * P * 0.42, Y.lane0 - 4 + r * Y.laneGap * 0.9, P * 0.36, Y.laneGap * 0.7);
  }
  ctx.fillStyle = '#9aa8b3'; ctx.font = '600 11px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('YARD', yx, H - 6);
  if (sim.slowYard) { ctx.fillStyle = '#f0b84a'; ctx.fillText('digging', yx, Y.rail + 4); }
  // Hull.
  const x0 = bx(-0.75), x1 = bx(N_BAYS - 0.25);
  ctx.fillStyle = '#1c2a33'; ctx.strokeStyle = '#4f6270'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x0 - P * 0.5, Y.hullTop + 10); ctx.quadraticCurveTo(x0 - P * 0.6, Y.hullTop, x0, Y.hullTop);
  ctx.lineTo(x1 + P * 0.2, Y.hullTop); ctx.quadraticCurveTo(x1 + P * 1.3, (Y.hullTop + Y.hullBot) / 2, x1 + P * 0.2, Y.hullBot);
  ctx.lineTo(x0, Y.hullBot); ctx.quadraticCurveTo(x0 - P * 0.6, Y.hullBot, x0 - P * 0.5, Y.hullBot - 10); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#c9d4dc'; ctx.font = '600 10px system-ui'; ctx.textAlign = 'right';
  ctx.fillText('MV COLDHARBOUR STAR', x1 + P * 0.2, Y.hullTop - 4);
  // Bays: what's left to come off (blue) and to go on (amber), deck above the hatch line, hold below.
  const maxDeck = 12, maxHold = 14;
  for (const b of sim.bays) {
    const cx = bx(b.i), w = P * 0.8, hx = cx - w / 2;
    const sel = b.i === selBay, own = ownerOf(b.i);
    ctx.fillStyle = sel ? '#2c3d2c' : '#22323c'; rr(hx, Y.hullTop + 4, w, Y.hullBot - Y.hullTop - 8, 3); ctx.fill();
    if (sel) { ctx.strokeStyle = '#f0e442'; ctx.lineWidth = 2; ctx.stroke(); }
    const deckH = Y.deck - Y.hullTop - 10, holdH = Y.hullBot - Y.deck - 10;
    const dOff = left(b.tasks, (t) => t.k === 'dis' && t.deck), dOn = left(b.tasks, (t) => t.k === 'load' && t.deck);
    const hOff = left(b.tasks, (t) => t.k === 'dis' && !t.deck), hOn = left(b.tasks, (t) => t.k === 'load' && !t.deck);
    const rs = left(b.tasks, (t) => t.k === 'restow');
    const bar = (x: number, base: number, room: number, n: number, max: number, col: string) => {
      if (n <= 0) return; const h = Math.max(2, (Math.min(n, max) / max) * room);
      ctx.fillStyle = col; rr(x, base - h, w * 0.4 - 2, h, 2); ctx.fill();
    };
    bar(hx + 2, Y.deck - 4, deckH, dOff + rs, maxDeck, '#4f9fd6');
    if (rs > 0) { // restows: the top of the deck 'off' bar, striped so it never reads as a crane colour
      const tot = Math.max(2, (Math.min(dOff + rs, maxDeck) / maxDeck) * deckH), hr = Math.min(tot, (rs / maxDeck) * deckH), bw = w * 0.4 - 2, y0 = Y.deck - 4 - tot;
      ctx.save(); rr(hx + 2, y0, bw, hr, 2); ctx.clip(); ctx.fillStyle = '#dfe6ea'; ctx.fillRect(hx + 2, y0, bw, hr);
      ctx.strokeStyle = '#4f9fd6'; ctx.lineWidth = 2; ctx.beginPath();
      for (let k = -hr; k < bw; k += 5) { ctx.moveTo(hx + 2 + k, y0 + hr); ctx.lineTo(hx + 2 + k + hr, y0); }
      ctx.stroke(); ctx.restore();
    }
    bar(hx + w * 0.5 + 1, Y.deck - 4, deckH, dOn, maxDeck, '#e0a73c');
    bar(hx + 2, Y.hullBot - 6, holdH, hOff, maxHold, '#3c7eaa');
    bar(hx + w * 0.5 + 1, Y.hullBot - 6, holdH, hOn, maxHold, '#b9862e');
    // Hatch cover: on (a slab across the bay) or landed on the quay.
    if (b.hatch === 'on') { ctx.fillStyle = '#8d9aa3'; ctx.fillRect(hx - 1, Y.deck - 2, w + 2, 4); }
    else if (b.hatch === 'off') { ctx.fillStyle = '#6d7a83'; ctx.fillRect(hx + 2, Y.rail + 13, w - 4, 4); ctx.strokeStyle = '#6d7a8388'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(hx, Y.deck); ctx.lineTo(hx + w, Y.deck); ctx.stroke(); ctx.setLineDash([]); }
    // Label + moves left; owner colour underline.
    const rem = sim.remaining(b.i);
    ctx.textAlign = 'center'; ctx.font = '700 12px system-ui'; ctx.fillStyle = rem ? '#e8edf1' : '#6f7d88';
    ctx.fillText(BAY_LABEL(b.i), cx, Y.hullBot + 14);
    ctx.font = '11px system-ui'; ctx.fillStyle = '#9fb0bc';
    if (!rem) { ctx.fillStyle = '#6fd39a'; ctx.font = '700 14px system-ui'; ctx.fillText('✓', cx, Y.deck + 5); }
    if (own && rem) { ctx.fillStyle = CRANE_COL[own.id]; ctx.fillRect(hx + 2, Y.hullBot + 18, w - 4, 3); }
  }
  // Tractors: four lanes (two out, two back); laden ones carry a box.
  const atBay = new Map<number, number>();
  for (const tr of sim.tractors) {
    let x = sim.tractorX(tr), lane: number;
    if (tr.state === 'atCrane') { const k = atBay.get(tr.bay) ?? 0; atBay.set(tr.bay, k + 1); lane = 0; x = tr.bay + (k - 0.5) * 0.36; }
    else if (tr.state === 'toCrane') lane = 1 + (tr.id % 2) * 0;
    else if (tr.state === 'toYard') lane = 2 + (tr.id % 2);
    else { lane = (tr.id % 4); x = YARD_X + 0.55 + ((tr.id / 4) | 0) * 0.32; }
    const px = bx(x), py = Y.lane0 + lane * Y.laneGap + (tr.state === 'toCrane' ? (tr.id % 2) * Y.laneGap * 0.45 : 0);
    const tw = Math.min(20, P * 0.5), th = Math.max(5, Y.laneGap * 0.55);
    ctx.fillStyle = sim.gangs ? (tr.gang >= 0 ? CRANE_COL[tr.gang] : '#8a949b') : '#e7d36a'; rr(px - tw / 2, py, tw * 0.32, th, 1.5); ctx.fill();
    ctx.fillStyle = '#4b5359'; ctx.fillRect(px - tw / 2 + tw * 0.34, py + th * 0.35, tw * 0.66, th * 0.4);
    if (tr.laden) { ctx.fillStyle = tr.kind === 'dis' ? '#4f9fd6' : '#e0a73c'; ctx.fillRect(px - tw / 2 + tw * 0.34, py - 1, tw * 0.66, th * 0.8); }
  }
  // Cranes: legs on the rail, boom out over the ship, trolley moving when working.
  for (const c of sim.cranes) {
    if (!present(c)) continue;
    const cx = bx(c.pos), col = CRANE_COL[c.id], lw = P * 0.46;
    ctx.globalAlpha = 0.18; ctx.fillStyle = col; ctx.fillRect(cx - lw, Y.hullTop - 2, lw * 2, Y.rail - Y.hullTop + 8); ctx.globalAlpha = 1;
    ctx.strokeStyle = col; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx - lw, Y.rail + 8); ctx.lineTo(cx - lw, Y.hullTop - 6); ctx.moveTo(cx + lw, Y.rail + 8); ctx.lineTo(cx + lw, Y.hullTop - 6); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx - lw, Y.hullTop - 6); ctx.lineTo(cx + lw, Y.hullTop - 6); ctx.moveTo(cx - lw, Y.rail - 14); ctx.lineTo(cx + lw, Y.rail - 14); ctx.stroke();
    let ty = Y.rail - 20;
    if (c.state === 'work') { const ph = (c.timer % 110) / 110; ty = Y.deck + (Y.rail - 20 - Y.deck) * (0.5 + 0.5 * Math.cos(ph * Math.PI * 2)); }
    ctx.fillStyle = '#f3f6f8'; ctx.fillRect(cx - lw * 0.55, ty - 3, lw * 1.1, 6);
    // Name + state tag under the rail.
    const tag = c.state === 'down' ? 'DOWN' : c.state === 'wait' ? (c.cause === 'tractor' ? 'no tractor' : c.cause === 'yard' ? 'slow yard' : c.cause === 'late' ? 'late box' : c.cause === 'blocked' ? 'blocked' : '') : c.state === 'gantry' ? 'moving' : '';
    ctx.font = '700 11px system-ui'; ctx.textAlign = 'center';
    const tw = Math.max(ctx.measureText(c.name).width, tag ? ctx.measureText(tag).width : 0) + 10;
    ctx.fillStyle = 'rgba(10,14,17,.88)'; rr(cx - tw / 2, Y.rail + 12, tw, tag ? 28 : 16, 4); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = col; ctx.fillText(c.name, cx, Y.rail + 24);
    if (tag) { ctx.fillStyle = c.state === 'down' ? '#ff8a66' : '#f0b84a'; ctx.font = '600 10px system-ui'; ctx.fillText(tag, cx, Y.rail + 36); }
  }
  // STS3 coming: an arrow at the east end.
  const s3 = sim.cranes[2];
  if (s3.state === 'away' && sim.sts3Called) {
    ctx.fillStyle = CRANE_COL[2]; ctx.font = '600 11px system-ui'; ctx.textAlign = 'right';
    ctx.fillText(`STS3 → here ${clock(s3.arriveAt)}`, W - 6, H - 8);
  }  // Key for the bay bars: bottom left, beside the yard (the bottom right is STS3's arrow).
  { const items = [['#4f9fd6', 'to come off'], ['#e0a73c', 'to go on'], ['#dfe6ea', 'restow']] as const;
    ctx.font = '10px system-ui'; ctx.textAlign = 'left';
    const tw = items.reduce((a, [, t]) => a + 11 + ctx.measureText(t).width + 10, 0) + 4;
    let kx = P * 1.85 + 8; const ky = H - 8;
    ctx.fillStyle = '#1b2125cc'; rr(kx - 4, ky - 11, tw + 4, 15, 3); ctx.fill();
    for (const [col, txt] of items) {
      ctx.fillStyle = col; ctx.fillRect(kx, ky - 8, 8, 8);
      if (txt === 'restow') { ctx.strokeStyle = '#4f9fd6'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(kx + 8, ky - 8); ctx.stroke(); }
      ctx.fillStyle = '#9fb0bc'; ctx.fillText(txt, kx + 11, ky); kx += 11 + ctx.measureText(txt).width + 10;
    } }
}

// Markers over the strip: things that need a decision, pinned to their bay.
let marksKey = '';
function marks(): void {
  const items: { bay: number; cls: string; icon: string; tip: string }[] = [];
  for (const b of sim.bays) {
    if (b.late && !b.late.arrived && !b.late.dropped) items.push({ bay: b.i, cls: 'bad', icon: '⏱', tip: `Late box, ETA ${clock(b.late.eta)}` });
    if (b.restow?.state === 'asked') items.push({ bay: b.i, cls: '', icon: '↺', tip: `Restow request, answer by ${clock(b.restow.until)}` });
    if (sim.slowYard?.bays.includes(b.i)) items.push({ bay: b.i, cls: 'info', icon: '⛏', tip: 'Slow loads: the yard is digging' });
  }
  const n = new Map<number, number>();
  const key = `${W}|` + items.map((m) => `${m.bay}${m.icon}`).join('|');
  if (key === marksKey) return; marksKey = key;
  $('marks').innerHTML = items.map((m) => {
    const k = n.get(m.bay) ?? 0; n.set(m.bay, k + 1);
    return `<button class="mk ${m.cls}" data-bay="${m.bay}" title="${m.tip}" style="left:${bx(m.bay)}px;top:${Y.hullTop + 1 + k * 26}px">${m.icon}</button>`;
  }).join('');
}

// Canvas tap: select a bay (or a crane's current bay).
cv.addEventListener('click', (e) => {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const i = Math.round(x / P - 2.7);
  if (y < Y.hullBot + 24 && i >= 0 && i < N_BAYS) select(i);
  else if (y >= Y.rail) {
    const c = sim.cranes.filter(present).sort((a, b) => Math.abs(bx(a.pos) - x) - Math.abs(bx(b.pos) - x))[0];
    if (c && Math.abs(bx(c.pos) - x) < P && c.queue.length) select(c.queue[0]);
  } else select(-1);
});
function select(i: number): void { selBay = i === selBay ? -1 : i; refresh(true); }

// ------------------------------------------------------------------ crane lanes (Gantt)
let T0 = START, T1 = START + 9 * 3600;
const NOW_AT = 0.04; // where 'now' sits on the crane strips, as a fraction of their width
const lanesEl = $('lanes');

// Hover tips for delay bands: a tip of our own that stays put while the mouse rests on the band. The lanes redraw
// several times a second, which kept closing the browser's title tooltip before it could be read. Touch uses tap-to-toast.
const hovTip = document.createElement('div'); hovTip.className = 'hovtip'; hovTip.hidden = true; document.body.append(hovTip);
lanesEl.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
  if (!t) { hovTip.hidden = true; return; }
  if (hovTip.textContent !== t.dataset.tip) hovTip.textContent = t.dataset.tip!;
  hovTip.hidden = false;
  const w = hovTip.offsetWidth, h = hovTip.offsetHeight;
  hovTip.style.left = `${Math.max(6, Math.min(innerWidth - w - 6, e.clientX + 12))}px`;
  hovTip.style.top = `${e.clientY + 18 + h > innerHeight - 6 ? e.clientY - h - 10 : e.clientY + 18}px`;
});
lanesEl.addEventListener('pointerleave', () => { hovTip.hidden = true; });
let drag: { bay: number; from: number; x0: number; y0: number; on: boolean; ghost: HTMLElement | null; el: HTMLElement } | null = null;
/** The longest label that fits a band this wide: full, short, or a dot (tap it to read). ~6.2 px a character at 10–11 px. */
function fitLabel(w: number, ...opts: string[]): string {
  for (const o of opts) if (w - 10 >= o.length * 6.2) return o;
  return w >= 12 ? 'ⓘ' : '';
}
function pct(t: number): number { return Math.max(0, Math.min(100, ((t - T0) / (T1 - T0)) * 100)); }
/** Berth moves per hour over the 30 min before `at`. */
function rateAt(at: number): number { const from = Math.max(START, at - 1800), span = Math.max(600, at - from); return Math.round((sim.moveLog.filter((m) => m.t > from && m.t <= at).length * 3600) / span); }
/** A thin sparkline, as on the main game's terminal bar; `need` draws the dashed target line. */
function spark(vals: number[], top: number, need: number): string {
  const W = 84, H = 20, n = 30, max = Math.max(top, ...vals) * 1.1;
  const pts = vals.map((v, i) => (v < 0 ? '' : `${((W * i) / (n - 1)).toFixed(1)},${(H - 1 - ((H - 2) * v) / max).toFixed(1)}`)).filter(Boolean);
  const ny = (H - 1 - ((H - 2) * need) / max).toFixed(1);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${ny}" y2="${ny}" class="sw"/>${pts.length > 1 ? `<polyline points="${pts.join(' ')}"/>` : ''}</svg>`;
}
/** The berth at a glance: when the ship is done, which crane sets that, and how the berth is working. */
function kpis(long: Crane): string {
  const ex = pv ?? undefined, f = sim.shipForecast(ex), late = mins(f - WINDOW_END), d = pv ? mins(f - sim.shipForecast()) : 0;
  const ci = sim.intensity(), here = sim.cranes.filter((c) => c.state !== 'away');
  // Rates against what's needed to make the window: green at or above it, amber within 15 %, red below.
  const toWin = Math.max(600, WINDOW_END - sim.t) / 3600;
  const lv = (rate: number, need: number) => (need <= 0 || rate >= need ? 'ok' : rate >= need * 0.85 ? 'warn' : 'bad');
  const needB = Math.ceil(sim.movesLeft() / toWin), rB = sim.rate(), lvB = sim.t - START < 1200 ? '' : lv(rB, needB);
  const craneLeft = (c: Crane) => c.queue.reduce((a, b) => a + sim.bays[b].tasks.filter((x) => x.k === 'dis' || x.k === 'load').reduce((q, x) => q + x.n, 0), 0);
  const gcr = here.map((c) => { const need = Math.ceil(craneLeft(c) / Math.max(600, WINDOW_END - Math.max(sim.t, sim.freeAt(c))) * 3600), r = sim.rate(c.id); return `<span style="color:${CRANE_COL[c.id]}">${c.name}</span> <span class="${sim.t - START < 1200 || !c.queue.length ? '' : lv(r, need)}" title="${c.name}: ${r}/h now, needs ${need}/h for the window">${r}/h</span>`; }).join(' · ');
  // Sparkline: the berth rate every 5 min over the last 2½ h, the rate needed now as the dashed line.
  const hist: number[] = [];
  for (let i = 29; i >= 0; i--) { const at = sim.t - i * 300; hist.push(at - START < 900 ? -1 : rateAt(at)); }
  const k = (lab: string, val: string, tip: string, cls = '') => `<div class="kpi ${cls}" title="${tip}"><small>${lab}</small><b>${val}</b></div>`;
  return `<div class="kpis">${k('Ship done', `~${clock(f)}${d ? ` <span class="dl">${sign(d)} min</span>` : ''}`, 'Forecast: when the last crane finishes', late > 0 ? 'bad' : 'ok')}${k(late > 0 ? 'Past window' : 'Spare', `${Math.abs(late)} min`, `Window closes ${clock(WINDOW_END)}`, late > 0 ? 'bad' : 'ok')}${k('Long crane', sim.done ? '–' : `<span style="color:${CRANE_COL[long.id]}">${long.name}</span>`, 'The crane that finishes last sets when the ship sails. Take work off it to bring the ship forward.')}${k('Moves left', String(sim.movesLeft()), 'Discharges and loads still to do')}<div class="kpi rate ${lvB}" title="Berth rate: moves per hour, all cranes, last 30 min (BMPH). Needed to make ${clock(WINDOW_END)}: ${needB}/h (dashed line)."><small>Berth rate · need ${needB}/h</small><span class="rv"><b>${rB}/h</b>${spark(hist, Math.max(needB, 40), needB)}</span></div><div class="kpi wide" title="Gross crane rate: moves per hour per crane, last 30 min (GCR)"><small>Crane rates</small><b>${gcr}</b></div>${k('Crane intensity', ci ? ci.toFixed(1) : '–', 'Crane-hours of work left ÷ the long crane\'s hours left. Near the number of cranes = a well balanced split.')}</div>`;
}
function lanes(): void {
  if (drag?.on) return;
  const head = innerWidth < 820 ? (sim.gangs ? 126 : 98) : 150; // gang − n + needs a little more room on a phone
  lanesEl.style.setProperty('--head', `${head}px`);
  // The axis rolls with the night: from just before now to past the window (or the latest forecast).
  // "Now" sits at a fixed place on the strip (NOW_AT of the width): the schedule slides towards it. The span only
  // zooms to keep the window and the forecast finish in view, which never moves the now line.
  const ahead = Math.max(WINDOW_END + 45 * 60, sim.shipForecast(pv ?? undefined) + 25 * 60, sim.t + 4 * 3600) - sim.t;
  const span = ahead / (1 - NOW_AT);
  T0 = sim.t - NOW_AT * span; T1 = sim.t + ahead;
  const step = (T1 - T0) / 3600 > 7 && innerWidth < 820 ? 7200 : 3600;
  const long = sim.longCrane(pv ?? undefined);
  const waitsTxt: string[] = [];
  let h = kpis(long) + '<div class="axis">';
  const tw = Math.max(100, lanesEl.clientWidth - 16 - head), gap = ((T1 - T0) / 60) * (105 / tw); // minutes of axis the window label needs
  const shipF = sim.shipForecast(pv ?? undefined), showDone = !sim.done && sim.movesLeft() > 0, late = shipF > WINDOW_END;
  for (let t = Math.ceil(T0 / step) * step; t <= T1; t += step) if (Math.abs(t - WINDOW_END) / 60 > gap) h += `<span style="left:${pct(t)}%">${clock(t)}</span>`;
  h += `<span class="win" style="left:${pct(WINDOW_END)}%;color:#ffb79f">${innerWidth < 820 ? 'window ' : ''}${clock(WINDOW_END)}${innerWidth < 820 ? '' : ' window'}</span>`;
  h += '</div>';
  for (const c of sim.cranes) {
    const away = c.state === 'away';
    const ex = pv ?? undefined, plan = sim.plan(c, ex), fc = sim.forecast(c, ex), d = pv ? mins(fc - sim.forecast(c)) : 0;
    const isLong = c === long && plan.length > 0 && !sim.done;
    const st = away ? (sim.sts3Called ? `arrives ${clock(c.arriveAt)}` : 'on berth 2') :
      c.state === 'down' ? 'broken down' : c.state === 'wait' ? SHORT_CAUSE[c.cause!] : c.state === 'gantry' ? 'moving' : c.state === 'work' ? `working ${BAY_LABEL(c.work!.bay)}` : c.queue.length ? 'lining up' : 'idle';
    const cls = c.state === 'down' ? 'b' : c.state === 'wait' ? 'w' : '';
    // Always three lines (name, status, forecast), each one line: the lanes never change height.
    const fcTxt = plan.length ? `${isLong ? '<b class="lc">LONG</b> ' : ''}~${clock(fc)}${d ? ` <b class="dl">${sign(d)} min</b>` : ''}` : away && !sim.sts3Called ? (sim.t < START + 90 * 60 ? 'free 23:30' : 'on call') : 'no bays';
    const btn = away && !sim.sts3Called ? `<button data-act="call3" title="Bring STS3 over: ~30 min, overtime gang">Call over</button>` :
      sim.gangs ? `<span class="gang" title="Tractors in ${c.name}'s gang"><button data-act="gang:${c.id}:-1" aria-label="One tractor less">−</button><b>${sim.gangs[c.id]}</b><button data-act="gang:${c.id}:1" aria-label="One tractor more">+</button></span>` :
      away ? '' : (() => { const fed = sim.fedId() === c.id, auto = fed && !c.feedFirst;
        return `<button data-act="feed:${c.id}" class="${c.feedFirst ? 'on' : auto ? 'auto' : ''}" title="${c.feedFirst ? 'You picked this crane to get more tractors. Tap again to hand back to dispatch.' : auto ? 'Dispatch is feeding this crane first: it\'s the long crane. Tap to pick it yourself.' : 'Send this crane more tractors (overrides dispatch)'}">${auto ? 'Fed<span class="lg"> · auto</span>' : 'Feed<span class="lg"> first</span>'}</button>`; })();
    h += `<div class="lane${isLong ? ' long' : ''}" style="--c:${CRANE_COL[c.id]}"><div class="lhead"><span class="nm">${c.name} ${btn}</span><span class="st ${cls}" title="${c.state === 'wait' ? CAUSE_TEXT[c.cause!] : st}">${st}</span><span class="st ${fc > WINDOW_END ? 'b' : ''}" title="${isLong ? 'Long crane: it finishes last, so it sets when the ship can sail' : 'Forecast finish'}">${fcTxt}</span></div>`;
    h += `<div class="track" data-crane="${c.id}">`;
    // Chips sit at their forecast times but never overlap: a short bay still gets a tappable chip.
    const trackW = Math.max(100, lanesEl.clientWidth - 16 - head);
    // The time the crane can't work: away on berth 2, on its way, or being fixed. Bays dropped here start after it.
    let right = 0;
    if (away || c.state === 'down') {
      const from = (pct(sim.t) / 100) * trackW, to = Math.max(from + 40, (pct(sim.freeAt(c)) / 100) * trackW);
      const lab = c.state === 'down' ? 'being fixed · eng. 20–40 min' : sim.sts3Called ? (sim.t < START + 90 * 60 ? `on berth 2 till 23:30 · here ${clock(c.arriveAt)}` : `on its way · here ${clock(c.arriveAt)}`) : sim.t < START + 90 * 60 ? 'on berth 2 till 23:30 · then 30 min here' : 'on berth 2 · 30 min once called';
      const full = `${c.name}: ${c.state === 'down' ? `being fixed, engineer says 20–40 min (free ~${clock(sim.freeAt(c))})` : lab}. Bays dropped here start after it.`;
      const short = c.state === 'down' ? 'fixing' : `here ${clock(sim.freeAt(c))}`;
      h += `<div class="band" style="left:${from}px;width:${to - from}px" data-tip="${full}"><span>${fitLabel(to - from, lab, short, c.state === 'down' ? '' : clock(sim.freeAt(c)))}</span></div>`;
      right = to;
    }
    plan.filter((p) => sim.remaining(p.bay) > 0).forEach((p, k) => {
      const b = sim.bays[p.bay], ev = (b.restow?.state === 'asked') || (b.late && !b.late.arrived && !b.late.dropped) || sim.slowYard?.bays.includes(p.bay);
      // A bay that would bring two cranes too close waits for the other: shown as a red band before it.
      if (p.wait && p.clash && p.wait > 60) {
        waitsTxt.push(`<span style="color:${CRANE_COL[c.id]}">${c.name}</span> ~${mins(p.wait)} min before ${BAY_LABEL(p.bay)} (${sim.cranes[p.clash.crane].name} on ${BAY_LABEL(p.clash.bay)})`);
        const wl = Math.max(right, (pct(p.start - p.wait) / 100) * trackW), wr = (pct(p.start) / 100) * trackW;
        if (wr - wl > 6) { const o = sim.cranes[p.clash.crane]; const tip = `${c.name} waits ~${mins(p.wait)} min before bay ${BAY_LABEL(p.bay)}: it's too close to ${o.name} on bay ${BAY_LABEL(p.clash.bay)}. Cranes keep one empty bay apart. Move a bay to avoid it.`;
          h += `<div class="cw" style="left:${wl}px;width:${wr - wl}px" data-tip="${tip}"><span>${fitLabel(wr - wl - 2, `waits ${mins(p.wait)}m · ${o.name}`, `waits ${mins(p.wait)}m`, `${mins(p.wait)}m`)}</span></div>`; right = wr; }
      }
      const l = Math.max((pct(p.start) / 100) * trackW, right), r = Math.max((pct(p.end) / 100) * trackW, l + 32);
      right = r;
      const add = pv?.[p.bay] ?? 0, aw = add ? Math.min(r - l - 4, (add / (T1 - T0)) * trackW) : 0;
      h += `<div class="chip${p.clash ? ' clash' : ''}${add ? ' pv' : ''}${k === 0 && !away && c.state !== 'down' ? ' cur' : ''}${p.bay === selBay ? ' sel' : ''}${ev ? ' ev' : ''}" data-bay="${p.bay}" style="left:${l}px;width:${r - l}px"><b>${BAY_LABEL(p.bay)}</b><small>${sim.remaining(p.bay)}</small>${aw > 0 ? `<i class="add" style="width:${aw}px" title="+${mins(add)} min"></i>` : ''}</div>`;
    });
    if (showDone) h += `<div class="vline done ${late ? 'bad' : 'ok'}" style="left:${pct(shipF)}%" title="Ship done ~${clock(shipF)}"></div>`;
    h += `<div class="vline now" style="left:${pct(sim.t)}%"></div><div class="vline" style="left:${pct(WINDOW_END)}%"></div>`;
    h += '</div></div>';
  }
  const spare = sim.gangs ? sim.nTractors - sim.gangs.reduce((a, x) => a + x, 0) : 0;
  // Ship done: a line through the lanes, labelled underneath (clear of the window label on the axis above).
  if (showDone) h += `<div class="axis foot"><span class="done ${late ? 'bad' : 'ok'}" style="left:${pct(shipF)}%;transform:translateX(${pct(shipF) > 80 ? '-90%' : '-50%'})" title="Ship done: forecast for the last crane">ship done ${clock(shipF)}${late ? ` · ${mins(shipF - WINDOW_END)} min late` : ''}</span></div>`;
  if (waitsTxt.length) h += `<div class="waits"><b>Clash waits</b> ${waitsTxt.join(' · ')} <span class="sb">(cranes keep one empty bay apart: move a bay to avoid them)</span></div>`;
  h += `<div class="tmode">Tractors <span class="sw"><button data-act="gangs:0" class="${sim.gangs ? '' : 'on'}" title="Pooled: dispatch sends each tractor to whichever crane needs one next">Pooled</button><button data-act="gangs:1" class="${sim.gangs ? 'on' : ''}" title="Fixed gangs: each tractor serves one crane; you size the gangs">Gangs</button></span>${sim.gangs ? `<span class="sb">${spare ? `${spare} spare in the yard` : 'none spare'} · − + on each crane</span>` : `<button data-act="autoLong:${sim.autoLong ? 0 : 1}" class="${sim.autoLong ? 'on' : ''}" title="Dispatch feeds the long crane first (it sets when the ship sails). A crane's Feed button overrides it.">Long crane first</button>${sim.cranes.some((c) => c.feedFirst) ? '<span class="sb">overridden</span>' : ''}`}</div>`;
  h += `<div class="lanehint">Drag a bay to another crane or place in line · tap a bay for options${innerWidth >= 820 ? ' · keys 1 2 3 send the selected bay next to that crane' : ''}</div>`;
  put(lanesEl, h);
}
lanesEl.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (a) { act(a.dataset.act!); return; }
  // Tap a shaded delay to read why (the label may be cut short).
  const tipEl = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
  if (tipEl) toast(tipEl.dataset.tip!, false, 7000);
});
lanesEl.addEventListener('pointerdown', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('.chip');
  if (!el) return;
  e.preventDefault();
  drag = { bay: Number(el.dataset.bay), from: Number(el.closest<HTMLElement>('.track')!.dataset.crane), x0: e.clientX, y0: e.clientY, on: false, ghost: null, el };
  el.setPointerCapture(e.pointerId);
});
lanesEl.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.on && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 7) return;
  if (!drag.on) {
    drag.on = true;
    const g = drag.el.cloneNode(true) as HTMLElement; g.classList.add('ghost'); g.style.width = '64px'; g.style.left = '0'; g.style.setProperty('--c', getComputedStyle(drag.el).getPropertyValue('--c'));
    document.body.appendChild(g); drag.ghost = g; drag.el.style.opacity = '.3';
  }
  drag.ghost!.style.left = `${e.clientX - 32}px`; drag.ghost!.style.top = `${e.clientY - 19}px`;
  const t = dropTarget(e.clientX, e.clientY, drag.bay);
  lanesEl.querySelectorAll('.track.drop').forEach((x) => x.classList.remove('drop'));
  lanesEl.querySelectorAll('.caret').forEach((x) => x.remove());
  if (t) {
    t.track.classList.add('drop');
    const car = document.createElement('div'); car.className = 'caret'; car.style.left = `${t.caretX}px`; t.track.appendChild(car);
  }
});
function dropTarget(x: number, y: number, bay: number): { track: HTMLElement; crane: number; index: number; caretX: number } | null {
  const tracks = [...lanesEl.querySelectorAll<HTMLElement>('.track[data-crane]')];
  const track = tracks.find((t) => { const r = t.getBoundingClientRect(); return y >= r.top - 6 && y <= r.bottom + 6; });
  if (!track) return null;
  const crane = Number(track.dataset.crane), tr = track.getBoundingClientRect();
  const chips = [...track.querySelectorAll<HTMLElement>('.chip')].filter((c) => Number(c.dataset.bay) !== bay);
  let index = 0, caretX = 2;
  for (const c of chips) { const r = c.getBoundingClientRect(); if (x > r.left + r.width / 2) { index++; caretX = r.right - tr.left + 1; } }
  return { track, crane, index, caretX };
}
lanesEl.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const d = drag; drag = null;
  d.ghost?.remove();
  if (!d.on) { select(d.bay); return; }
  const t = dropTarget(e.clientX, e.clientY, d.bay);
  if (t) {
    const c = sim.cranes[t.crane];
    const called = callIfAway(c);
    send({ c: 'place', crane: t.crane, bay: d.bay, index: t.index });
    toast(`Bay ${BAY_LABEL(d.bay)} → ${c.name}, ${t.index === 0 ? (c.state === 'away' ? 'first' : 'now') : `#${t.index + 1} in line`}${called}`);
  }
  refresh(true);
});
lanesEl.addEventListener('pointercancel', () => { drag?.ghost?.remove(); drag = null; refresh(true); });

// ------------------------------------------------------------------ side panel: needs-you, selected bay, radio
/** Answers to a call: once every open call has one, a game paused for calls carries on by itself. */
const ANSWERS = new Set(['call3', 'rsY', 'rsB', 'rsQ', 'cov', 'rsN', 'short', 'slowOk', 'slowLater', 'give', 'ack', 'mv']);
function act(a: string): void {
  actInner(a);
  const k = a.split(':')[0];
  if (ANSWERS.has(k) && callPause && paused) {
    needs(); // recount open calls now, not at the next redraw
    if (openAsks === 0) { paused = false; callPause = false; toast('Carrying on'); }
    refresh(true);
  }
}
function actInner(a: string): void {
  pv = null;
  const [k, v] = a.split(':');
  if (k === 'ack') { acked.add(a.slice(4)); refresh(true); return; }
  if (k === 'feed') send({ c: 'feed', crane: Number(v) });
  else if (k === 'autoLong') send({ c: 'autoLong', on: v === '1' });
  else if (k === 'gangs') send({ c: 'gangs', on: v === '1' });
  else if (k === 'gang') send({ c: 'gang', crane: Number(v), d: Number(a.split(':')[2]) as 1 | -1 });
  else if (k === 'mv') { const [f, to] = v.split('/').map(Number); sim.command({ c: 'gang', crane: f, d: -1 }); send({ c: 'gang', crane: to, d: 1 }); toast(`One tractor ${sim.cranes[f].name} → ${sim.cranes[to].name}`); }
  else if (k === 'call3') send({ c: 'callSTS3' });
  else if (k === 'rsY' || k === 'rsB' || k === 'rsQ') send({ c: 'restow', bay: Number(v), accept: true, route: k === 'rsB' ? 'board' : 'quay' });
  else if (k === 'cov') send({ c: 'cover', to: Number(v) });
  else if (k === 'rsN') send({ c: 'restow', bay: Number(v), accept: false });
  else if (k === 'short') send({ c: 'shortShip', bay: Number(v) });
  else if (k === 'sel') select(Number(v));
  else if (k === 'go') { paused = false; callPause = false; refresh(true); }
  else if (k === 'slowOk') { slowAck = sim.slowYard?.until ?? -1; refresh(true); }
  else if (k === 'slowLater') {
    // Work the slow bays later: each goes to the back of its crane's line.
    for (const bay of sim.slowYard?.bays ?? []) { const c = ownerOf(bay); if (c) sim.command({ c: 'place', crane: c.id, bay, index: c.queue.length }); }
    slowAck = sim.slowYard?.until ?? -1; toast('Slow bays moved to the back of their lines'); refresh(true);
  }
  else if (k === 'give') { const [bs, cs] = v.split('/'); const c = sim.cranes[Number(cs)]; send({ c: 'place', crane: c.id, bay: Number(bs), index: c.queue.length }); toast(`Bay ${BAY_LABEL(Number(bs))} → ${c.name}, last`); }
  else if (k === 'now' || k === 'next' || k === 'last') {
    const [cs, bs] = v.split('/'); const c = sim.cranes[Number(cs)], bay = Number(bs);
    const called = callIfAway(c);
    const others = c.queue.filter((b) => b !== bay);
    const idx = k === 'now' ? 0 : k === 'next' ? Math.min(nextIndex(c), others.length) : others.length;
    send({ c: 'place', crane: c.id, bay, index: idx });
    toast(`Bay ${BAY_LABEL(bay)} → ${c.name}, ${k}${called}`);
  }
}
// Preview an answer on the lanes while it's under the pointer (hover, or a finger held on it).
const aside = document.querySelector('aside')!;
aside.addEventListener('pointerover', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pv]'); const n = b ? JSON.parse(b.dataset.pv!) : null; if (JSON.stringify(n) !== JSON.stringify(pv)) { pv = n; lanes(); header(); } });
aside.addEventListener('pointerout', (e) => { if (!(e.relatedTarget as HTMLElement | null)?.closest?.('[data-pv]') && pv) { pv = null; lanes(); header(); } });
document.querySelector('aside')!.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (a) act(a.dataset.act!);
});

/** An answer button that previews its cost: which cranes it slows, and whether the ship's finish moves. */
function opt(act: string, label: string, cost: Record<number, number>, note: string): string {
  const per = sim.cranes.map((c) => ({ c, d: mins(sim.forecast(c, cost) - sim.forecast(c)) })).filter((x) => x.d !== 0);
  const ship = mins(sim.shipForecast(cost) - sim.shipForecast());
  const by = (m: number) => `${Math.abs(m)} min ${m > 0 ? 'later' : 'sooner'}`;
  const eff = `${per.map((x) => `${x.c.name} finishes ${by(x.d)}`).join(' · ') || 'no crane\'s finish changes'}<br><b class="${ship > 0 ? 'bad' : 'ok'}">${ship ? `Ship done ${by(ship)}` : 'Ship done time: no change'}</b>`;
  return `<button class="opt" data-act="${act}" data-pv='${JSON.stringify(cost)}'><span>${label}</span><small>${eff}</small><small class="nt">${note}</small></button>`;
}
function needs(): string {
  let h = '';
  openAsks = 0;
  const ask = (html: string) => { openAsks++; h += html; };
  // A slow yard: loads for two bays come slowly, so the crane on them will wait for tractors.
  const sy = sim.slowYard;
  if (sy && slowAck !== sy.until) {
    const bays = sy.bays.map(BAY_LABEL).join(' and '), owners = [...new Set(sy.bays.map((b) => ownerOf(b)?.name).filter(Boolean))].join('/');
    const onNow = sy.bays.find((b) => sim.cranes.some((c) => c.work?.bay === b || (c.queue[0] === b && Math.abs(c.pos - b) < 0.01)));
    ask(`<div class="card ask"><span class="t">Slow yard · bays ${bays}</span><p>The yard is digging boxes out of block C. Until about ${clock(sy.said)} (the yard's guess), every load for bays ${bays} takes ~3 min longer to reach the quay, so ${owners || 'their crane'} will stand waiting there once it gets to their loads (discharges aren't affected).</p>
      <p class="sb">Your call: move those bays to the back of their crane's line, so it works others while the yard digs${onNow !== undefined ? ` (it's on ${BAY_LABEL(onNow)} now: leaving costs a gantry move and leaves the bay half done)` : ''}. Or carry on: they may only reach the loads after the digging is over.</p>
      <div class="row"><button class="primary" data-act="slowLater">Work them later</button><button data-act="slowOk">Leave the plan</button><button data-act="sel:${sy.bays[0]}">Show bay</button></div></div>`);
  }
  // A crane's own call, passed up to the supervisor: where its hatch cover goes.
  const cc = sim.coverCall;
  if (cc) {
    const c = sim.cranes[cc.crane], ab = sim.apronBusy;
    ask(`<div class="card ask"><span class="t">${c.name} asks · hatch cover, bay ${BAY_LABEL(cc.bay)}</span><p>The lashing gang's cages fill ${c.name}'s apron, so the cover from bay ${BAY_LABEL(cc.bay)} has nowhere to land. Gang's guess: clear by ${clock(ab?.said ?? sim.t)}. A finished bay's hatch costs only the gantry trips; a bay still to be worked must lift it off and back first.</p>
      <div class="row">${sim.coverOptions().map((o) => o.blocked ? `<button class="opt" disabled title="Cranes keep ${GAP} bays apart"><span>${o.label}</span><small>Blocked: ${o.blocked}</small></button>` : opt(`cov:${o.to}`, o.label, o.cost, o.to < 0 ? 'crane stands till the cages go' : o.cost[o.to] ? `bay ${BAY_LABEL(o.to)} lifts it off and back` : 'gantry there and back')).join('')}<button data-act="sel:${cc.bay}">Show bay</button></div><p class="sb">Under each answer: how much later (or sooner) each crane and the ship finish. Hover or hold an answer to see it on the crane lanes. Only the long crane's minutes move the ship.</p></div>`);
  }
  // A crane blocked by its neighbour for 3 min+.
  for (const c of sim.cranes) if (c.blockedBy >= 0 && sim.t - c.blockedSince >= 180 && c.queue.length && !acked.has(`block:${c.id}:${c.queue[0]}`)) {
    const by = sim.cranes[c.blockedBy], bay = c.queue[0];
    ask(`<div class="card ask"><span class="t">${c.name} blocked · bay ${BAY_LABEL(bay)}</span><p>${c.name} can't reach bay ${BAY_LABEL(bay)}: ${by.name} is in the way${by.work ? ` working ${BAY_LABEL(by.work.bay)}` : ''}. Cranes can't pass and keep a bay apart.</p><div class="row"><button class="primary" data-act="give:${bay}/${by.id}">Give ${BAY_LABEL(bay)} to ${by.name}</button><button data-act="ack:block:${c.id}:${bay}">Let it wait</button><button data-act="sel:${bay}">Show bay</button></div></div>`);
  }
  for (const b of sim.bays) {
    // Answer-by calls keep the game running, so they don't hold a paused game either.
    if (b.restow?.state === 'asked') h += (`<div class="card ask"><span class="t">Restow request · bay ${BAY_LABEL(b.i)}</span><p>Northline want ${b.restow.n} boxes moved in bay ${BAY_LABEL(b.i)} before its deck is loaded. About ${Math.round(b.restow.n * 2.5 * sim.cranes[0].factor)} min of crane time; they pay per move. <b class="due">Answer by ${clock(b.restow.until)} · ${Math.max(0, Math.ceil((b.restow.until - sim.t) / 60))} min left</b> (the game keeps running; no answer counts as a no).</p><div class="row">${sim.restowOptions(b.i).map((o) => opt(`rs${o.route === 'board' ? 'B' : 'Q'}:${b.i}`, o.route === 'board' ? 'Accept · shift on board' : 'Accept · via the quay', o.cost, o.route === 'board' ? `${b.restow!.n > 1 ? `${b.restow!.n} exports roll` : 'an export rolls'} to the next call: those shippers won't be pleased` : 'lands them on the apron and back')).join('')}<button data-act="rsN:${b.i}">Decline</button><button data-act="sel:${b.i}">Show bay</button></div><p class="sb">Under each answer: how much later (or sooner) each crane and the ship finish. Hover or hold an answer to see it on the crane lanes.</p></div>`);
    if (b.late && !b.late.arrived && !b.late.dropped && !acked.has(`late:${b.i}`)) ask(`<div class="card ask"><span class="t">Late box · bay ${BAY_LABEL(b.i)}</span><p>Fenmoor's reefer is the last deck load in bay ${BAY_LABEL(b.i)}. ETA ${clock(b.late.eta)} (they usually run late). Wait for it, work other bays meanwhile, or sail without it.</p><div class="row"><button data-act="ack:late:${b.i}">Wait for it</button><button data-act="short:${b.i}">Sail without it</button><button data-act="sel:${b.i}">Show bay</button></div></div>`);
  }
  const s3 = sim.cranes[2];
  for (const cd of sim.cranes) if (cd.state === 'down' && !sim.sts3Called && cd.id !== 2 && !acked.has('down')) ask(`<div class="card ask"><span class="t">${cd.name} broken down</span><p>Engineer says 20 to 40 minutes. STS3 can come over from berth 2: about 30 min, with an overtime gang. More cranes also share the same tractors.</p><div class="row"><button class="primary" data-act="call3">Call STS3</button><button data-act="ack:down">Do without it</button></div></div>`);
  const g = sim.gangs;
  if (g && s3.state !== 'away' && !g[2] && s3.queue.length && !acked.has('s3gang')) {
    const from = sim.cranes.filter((c) => c.id !== 2 && g[c.id] > 0);
    ask(`<div class="card ask"><span class="t">STS3 has no tractors</span><p>Tractors are in gangs, and STS3's gang is empty, so it will stand at bay ${BAY_LABEL(s3.queue[0])}. Move some over from another gang (that crane slows), or use − + on the lanes.</p><div class="row">${from.map((c) => `<button data-act="mv:${c.id}/2">One from ${c.name} (${g[c.id]})</button>`).join('')}<button data-act="ack:s3gang">Let it stand</button></div></div>`);
  }
  if (s3.state === 'idle' && !s3.queue.length && !sim.done) h += `<div class="card ask"><span class="t">STS3 has no bays</span><p>It's on the berth with a paid gang. Drag a bay onto its lane, or pick a bay and send it.</p></div>`;
  if (paused && callPause && started && !sim.done) h = `<div class="card paused"><b>Paused for a call.</b> Answer below and it carries on, or let it run as it is. <div class="row"><button class="primary" data-act="go">▶ Carry on</button></div></div>` + h;
  return `<h3>Needs you</h3>${h || '<div class="card sb">Nothing right now. Calls that need a decision appear here, and the game pauses for them.</div>'}`;
}
function bayCard(): string {
  if (selBay < 0) return `<div class="card sb">Tap a bay (on the ship or in a crane lane) to see what's left in it and move it between cranes.</div>`;
  const b = sim.bays[selBay], rem = sim.remaining(selBay), own = ownerOf(selBay);
  const name: Record<string, string> = { dis: 'off', load: 'on', hatchOff: 'hatch off', hatchOn: 'hatch on', restow: 'restow' };
  const cur = sim.task(selBay);
  const tasks = b.tasks.filter((t) => t.n0 > 0).map((t) => `<span class="${t.n === 0 ? 'done' : t === cur ? 'now' : ''}">${t.k === 'dis' || t.k === 'load' ? `${t.deck ? 'deck' : 'hold'} ${name[t.k]} ${t.n}` : t.k === 'extra' ? t.what : name[t.k]}</span>`).join('');
  const p = own ? sim.plan(own).find((x) => x.bay === selBay) : null;
  let h = `<div class="card"><b>Bay ${BAY_LABEL(selBay)}</b> · ${rem ? `${rem} jobs left` : 'finished'}${own ? ` · <span style="color:${CRANE_COL[own.id]}">${own.name}</span> #${own.queue.indexOf(selBay) + 1}${p ? `, ~${clock(p.start)}–${clock(p.end)}` : ''}` : ''}<div class="tasks">${tasks}</div>`;
  if (rem) for (const c of sim.cranes) {
    const away = !present(c), note = away ? `<span class="sb">${sim.sts3Called ? `here ${clock(c.arriveAt)}` : 'calls it over'}</span>` : '';
    h += `<div class="row"><span class="lbl" style="color:${CRANE_COL[c.id]}">${c.name}</span>${away ? '' : `<button data-act="now:${c.id}/${selBay}" title="Leave its current bay after this move and go">Now</button>`}<button data-act="next:${c.id}/${selBay}">${away ? 'First' : 'Next'}</button><button data-act="last:${c.id}/${selBay}">Last</button>${note}</div>`;
  }
  return h + '</div>';
}
let radioN = -1;
function radio(): void {
  if (sim.radio.length === radioN || held($('radio'))) return;
  const fresh = sim.radio.length - Math.max(0, radioN);
  radioN = sim.radio.length;
  $('radio').innerHTML = sim.radio.slice(-40).reverse().map((r, k) => `<div class="${k < fresh && radioN > 3 ? 'fresh' : ''}"><span class="t">${clock(r.t)}</span><b>${r.who}</b><span class="${r.tone === 'info' ? '' : r.tone}">${r.text}</span></div>`).join('');
}

// ------------------------------------------------------------------ header + loop
function header(): void {
  put($('clock'), clock(sim.t));
  const f = sim.shipForecast(), late = Math.round((f - WINDOW_END) / 60), el = $('fc');
  el.className = `stat ${late > 0 ? 'late' : 'ok'}`;
  const ph = innerWidth < 820;
  put(el, sim.done ? `Sailed ${clock(sim.sailed)}` : `${ph ? 'Done' : 'Ship done'} ~${clock(f)} <small>${late > 0 ? `${late} min late` : `${-late} min spare`}</small>`);
  $('pause').textContent = paused ? '▶' : '⏸';
}
let lastSlow = 0;
function refresh(all = false): void {
  header(); draw(); marks();
  const now = performance.now();
  if (all || now - lastSlow > 300) {
    lastSlow = now; lanes();
    put($('needs'), needs()); put($('bayCard'), bayCard()); radio();
  }
}
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!paused && !sim.done && started) {
    acc += dt * speed;
    let n = Math.floor(acc); acc -= n;
    while (n-- > 0 && !sim.done) {
      sim.step();
      if (autoPause && sim.radio.length > seenRadio && sim.radio.slice(seenRadio).some((r) => (r.tone === 'warn' || r.tone === 'bad') && !r.by && !r.fyi)) {
        seenRadio = sim.radio.length; paused = true; callPause = true; acc = 0;
        toast(innerWidth < 820 ? 'Paused: a call needs you (see below the ship)' : 'Paused: a call needs you (see Needs you, right)');
        refresh(true); // the call's card shows with the pause, not a redraw later
        if (innerWidth < 820) $('needs').scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      }
      seenRadio = sim.radio.length;
    }
    if (sim.done) setTimeout(debrief, 900);
  }
  if (toastT && now > toastT) { $('toast').textContent = ''; toastT = 0; }
  refresh();
  requestAnimationFrame(frame);
}

$('pause').onclick = () => { paused = !paused; callPause = false; refresh(true); };
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.onclick = () => {
  speed = Number(b.dataset.speed); document.querySelectorAll('[data-speed]').forEach((x) => x.classList.toggle('on', x === b));
  if (paused) { paused = false; callPause = false; }
});
$('autoP').onclick = () => { autoPause = !autoPause; $('autoP').classList.toggle('on', autoPause); };
$('help').onclick = () => { paused = true; brief(); };
// Dev menu: summon any of the night's calls now (it goes through the command log, so a replay matches).
const DEV: [DevCall, string, string][] = [
  ['cover', 'Hatch cover call', 'Cages on a crane\'s apron; it asks when it next lifts a cover (now, if it\'s at one)'],
  ['restow', 'Restow request', 'A line asks for 3 restows in a bay with deck loads to come'],
  ['late', 'Late box', 'The last reefer for a bay is stuck on the bypass'],
  ['slow', 'Slow yard', 'Loads for two front bays come slowly'],
  ['down', 'Crane breakdown', 'The long crane\'s spreader fails'],
];
let devUsed = 0;
$('devB').onclick = () => {
  const d = $('dev');
  d.innerHTML = `<b>Summon a call now</b>${DEV.map(([k, n, h]) => `<button data-dev="${k}">${n}<small>${h}</small></button>`).join('')}<span class="sb">Blocked cranes come from the split: put two cranes' bays close together.</span>`;
  d.hidden = !d.hidden;
};
$('dev').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-dev]'); if (!b) return;
  const err = sim.command({ c: 'dev', ev: b.dataset.dev as DevCall });
  if (err) toast(err, true); else { devUsed++; toast(`Dev: ${b.firstChild?.textContent} summoned`); $('dev').hidden = true; if (!started) return; if (paused && !callPause) { paused = false; } }
  refresh(true);
});
addEventListener('keydown', (e) => {
  if (!$('sheet').hidden) return;
  if (e.key === ' ') { e.preventDefault(); paused = !paused; callPause = false; refresh(true); }
  else if (e.key === 'Escape') select(-1);
  else if (/^[123]$/.test(e.key) && selBay >= 0) {
    const c = sim.cranes[Number(e.key) - 1];
    act(`${e.shiftKey && present(c) ? 'now' : 'next'}:${c.id}/${selBay}`);
  }
});

// ------------------------------------------------------------------ brief and debrief
function sheet(html: string): void { $('sheetBox').innerHTML = html; $('sheet').hidden = false; }
$('sheet').addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLElement>('[data-go]');
  if (!a) return;
  if (a.dataset.go === 'start') { $('sheet').hidden = true; started = true; paused = false; last = performance.now(); }
  if (a.dataset.go === 'replay') restart(seed);
  if (a.dataset.go === 'new') restart(seed + 1);
  if (a.dataset.go === 'close') $('sheet').hidden = true;
});
function restart(s: number): void {
  seed = s; sim = new QuaySim(seed); devUsed = 0; selBay = -1; radioN = -1; seenRadio = 0; callPause = false; slowAck = -1; acked.clear(); marksKey = ''; started = false; paused = true;
  history.replaceState(null, '', `?seed=${seed}`);
  brief();
}
const QUESTIONS = `<ol class="qs">
  <li><b>Tractors: a choice or a chore?</b> Play a night Pooled, then replay it on Gangs. Did sizing gangs give you a real decision (which crane is starving, what a breakdown frees up), or just more buttons?</li>
  <li><b>Whose job is it?</b> Should tractor gangs be the quay supervisor's control (the seat widens), or a separate dispatcher stint before it?</li>
  <li><b>Earned automation?</b> Start with gangs and earn pooling later, or the other way round?</li>
  <li><b>Hand dispatch</b> (tap a tractor, tap a crane) is left out here on purpose: is anything lost?</li>
</ol>`;
function brief(): void {
  const first = !started;
  sheet(`<div class="kick">Phase 2 demo · night ${seed}</div><h2>Quay supervisor, berth 1</h2>
  <p>MV Coldharbour Star is alongside with about ${sim.bays.reduce((a, b) => a + b.total, 0)} boxes to work. She must sail by <b>${clock(WINDOW_END)}</b>. You don't drive the cranes: you <b>run</b> them.</p>
  <ul>
    <li><b>Split and order the bays.</b> The ship is finished only when the slowest crane is. The system's split is five bays each, which isn't even work. Drag bays between the crane lanes, or tap a bay and use Now / Next / Last.</li>
    <li><b>Cranes can't pass</b> on the rail and keep a bay apart. A bad split leaves one blocked.</li>
    <li><b>Feed first</b> gives one crane more of the tractors. Far bays need more tractors.</li>
    <li><b>Tractors</b> (try both): <b>Pooled</b>: dispatch sends each one where it's needed next, feeding the long crane first (switch it off, or pick a crane with its Feed button). <b>Gangs</b> gives each crane a fixed gang you size with − and +: a gang only serves its own crane, so a crane that stops leaves its gang standing.</li>
    <li><b>Calls come in</b>: a late box, a restow request, a slow yard, a breakdown. The game pauses so you can decide.</li>
  </ul>
  <p class="small">Graded on: ship sailed on time (most), gang hours paid (cost), and customers (no short-shipping, the line's request).</p>
  <h4>Questions this demo should answer</h4>${QUESTIONS}
  <h4>How real is this?</h4>
  <ul class="small">${REALISM.map(([t, s]) => `<li><span class="tag ${t}">${t}</span>${s}</li>`).join('')}</ul>
  <p class="small">The other Phase 2 demos: <a href="../bay/" style="color:var(--accent)">crane seat</a> (one bay, from STS1's cab) and <a href="../berths/" style="color:var(--accent)">shift manager</a> (two ships, one rail of cranes).</p>
  <div class="btns">${first ? '<button class="primary" data-go="start">Start the night</button>' : '<button class="primary" data-go="close">Back to the night</button>'}<button data-go="new">Different night</button></div>`);
}
/** The customers grade, explained: what happened and, short of an A, what would have earned it. */
function custWhy(s: ReturnType<QuaySim['score']>): string {
  const bits = [s.shortShipped ? 'Fenmoor\'s reefer short-shipped.' : 'Nothing left behind.'];
  const r = s.restows, many = r.done + r.declined + r.missed > 1;
  const parts = [r.done ? `${many ? `${r.done} ` : ''}done` : '', r.declined ? `${many ? `${r.declined} ` : ''}declined` : '', r.missed ? `${many ? `${r.missed} ` : ''}not answered in time` : ''].filter(Boolean);
  if (parts.length) bits.push(`Northline's restow${many ? ' requests' : 's'}: ${parts.join(', ')}.`);
  if (s.rolled) bits.push(`Shifting restows on board took the slots of ${s.rolled} export${s.rolled > 1 ? 's' : ''}: rolled to the next call, so those shippers miss this ship.`);
  if (s.grades.customers !== 'A') {
    const need = [s.shortShipped ? 'load every box (wait for a late one)' : '', r.declined + r.missed ? 'accept every restow request' : '', s.rolled ? 'restow via the quay instead of on board (slower, but nothing rolls)' : ''].filter(Boolean);
    bits.push(`<br><span class="sb">For an A: ${need.join(', ')}.</span>`);
  }
  return bits.join(' ');
}
function debrief(): void {
  if (!$('sheet').hidden) return;
  const s = sim.score(), key = `quay.best.${seed}`, best = Number(localStorage.getItem(key) || 0);
  if (s.total > best) localStorage.setItem(key, String(s.total));
  const g = (x: string) => `<span class="gr g${x}">${x}</span>`;
  const loss = s.losses.filter((l) => l.s >= 120).map((l) => `<li><b style="color:${CRANE_COL[l.crane]}">${sim.cranes[l.crane].name}</b> ${CAUSE_TEXT[l.cause]} at bay ${BAY_LABEL(l.bay)}: <b>${Math.round(l.s / 60)} min</b></li>`).join('');
  const calls = sim.log.length;
  sheet(`<div class="kick">Night ${seed} · debrief</div>
  <h2>${s.late <= 0 ? `Sailed ${clock(sim.sailed)}, ${-s.late} min inside the window` : `Sailed ${clock(sim.sailed)}, ${s.late} min late`}</h2>
  <div class="big">${s.total}<span class="small"> / 1000 ${s.total > best ? (best ? '· new best for this night' : '') : `· best ${best}`}</span></div>
  <table class="res">
    <tr><th>Schedule</th><td>${g(s.grades.schedule)}</td><td>${s.late <= 0 ? 'On time.' : `${s.late} min past ${clock(WINDOW_END)}.`} A: on time · B: ≤20 min · C: ≤45 min.</td></tr>
    <tr><th>Cost</th><td>${g(s.grades.cost)}</td><td>${s.gangH.toFixed(1)} gang hours paid (a crane with work keeps its gang, waiting or not).</td></tr>
    <tr><th>Customers</th><td>${g(s.grades.customers)}</td><td>${custWhy(s)}</td></tr>
  </table>
  <h4>Where the time went</h4>
  <ul>${loss || '<li>No crane waited more than 2 minutes in one place. Tidy.</li>'}</ul>
  ${devUsed ? `<p class="small">Dev menu used ${devUsed} time${devUsed === 1 ? '' : 's'} this night.</p>` : ''}
  <p class="small">Tractors: ${sim.gangs ? `gangs (you moved tractors ${sim.gangMoves} time${sim.gangMoves === 1 ? '' : 's'})` : `pooled${sim.autoLong ? ', long crane fed first' : ''}`}. Tractors stood in the yard while a crane waited for one: ${Math.round(sim.idleStarved / 60)} tractor-min.</p>
  <p class="small">Cranes waited ${s.waitMin} min in all (breakdowns not counted). ${calls} decision${calls === 1 ? '' : 's'} made. Same night, same events: replay to try a different split.</p>
  <h4>Questions this demo should answer</h4>${QUESTIONS}
  <div class="btns"><button class="primary" data-go="replay">Replay this night</button><button data-go="new">Next night</button></div>`);
}

$('build').textContent = `build ${BUILD}`;
resize();
history.replaceState(null, '', `?seed=${seed}`);
brief();
refresh(true);
requestAnimationFrame(frame);
// Test hook for the smoke scripts (read-only).
(window as unknown as { __quay: unknown }).__quay = { sim: () => sim, debrief: () => debrief() };
