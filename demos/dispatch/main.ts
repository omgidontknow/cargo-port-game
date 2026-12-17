/**
 * Tractor dispatcher demo: page, drawing and input. The sim (sim.ts) is headless; this file only reads it and sends
 * commands. Branch preview only.
 */
import { DispatchSim, BLOCK_NAME, START, DEADLINE, REALISM, N_TRACTORS, CRANE_PT, BLOCK_PT, PARK_PT, clock, runHandsOff, runLongCraneRule, type Cmd, type Call, type Tractor, type Node } from './sim';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), ctx = cv.getContext('2d')!;
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1 + Math.floor(Math.random() * 9999);
let sim = new DispatchSim(seed);
let speed = 60, paused = true, slowOnCalls = true, acc = 0, started = false, ended = false;
let seenCalls = 0;
type Sel = { k: 'crane' | 'block' | 'tractor' | 'park'; i: number };
let sel: Sel | null = null;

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

function send(cmd: Cmd): void { const err = sim.command(cmd); if (err) toast(err, true); refresh(); }
let toastT = 0;
function toast(text: string, err = false): void { const t = $('toast'); t.textContent = text; t.className = err ? 'err' : ''; clearTimeout(toastT); toastT = window.setTimeout(() => { t.textContent = ''; }, 3200); }

// ------------------------------------------------------------------ the map: sim metres → schematic pixels
const WIDE = { W: 1000, H: 600, x0: 110, kx: 1.25, quayY: 60, roadY: 300, blockY: 360, blockW: 190, blockH: 150 };
const NARROW = { W: 470, H: 530, x0: 44, kx: 0.63, quayY: 60, roadY: 300, blockY: 360, blockW: 104, blockH: 150 };
let L = WIDE;
let scale = 1, ox = 0, oy = 0;
const sx = (x: number) => ox + x * scale, sy = (y: number) => oy + y * scale;
const mx = (m: number) => L.x0 + m * L.kx;
const CCOL = ['#56b4e9', '#a78bfa', '#e48bd6'], FREE = '#7d8a94';
const COL = { ok: '#6fd39a', warn: '#f0b84a', bad: '#e8643c', dim: '#8796a3', line: '#2a353e', text: '#d9e2ea', sel: '#f0e442', box: '#c7a46b' };

function fit(): void {
  L = cv.parentElement!.getBoundingClientRect().width < 700 ? NARROW : WIDE;
  if (L === NARROW) (cv.parentElement as HTMLElement).style.height = `${Math.round(cv.parentElement!.getBoundingClientRect().width * L.H / L.W)}px`;
  else (cv.parentElement as HTMLElement).style.height = '';
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  scale = Math.min(r.width / L.W, r.height / L.H); ox = (r.width - L.W * scale) / 2; oy = Math.min(8, (r.height - L.H * scale) / 2); // top-aligned
}
addEventListener('resize', () => { fit(); draw(); });

const craneX = (k: number) => mx(CRANE_PT[k][0]);
const blockR = (b: number) => ({ x: mx(BLOCK_PT[b][0]) - L.blockW / 2, y: L.blockY, w: L.blockW, h: L.blockH });
const parkR = () => ({ x: 8, y: L.roadY - 70, w: mx(PARK_PT[0]) + 40, h: 56 });
/** Where a tractor pulls in at a place, coming (up = towards the quay) from a leg. */
function anchor(n: Node, up: boolean): [number, number] {
  if (n.k === 'crane') return [craneX(n.i) + (up ? -9 : 9), 196];
  if (n.k === 'block') { const B = blockR(n.i); return [B.x + B.w / 2 + (up ? -9 : 9), B.y - 14]; }
  const P = parkR(); return [P.x + P.w - 10, P.y + P.h / 2 + (up ? -8 : 8)];
}
const isUp = (to: Node, from: Node) => to.k === 'crane' || (to.k === 'park' && from.k === 'block');

/** Tractor positions, worked out once per frame (the view's own state, also used for tapping). */
let tpos = new Map<number, [number, number]>();
function layoutTractors(): void {
  tpos = new Map();
  const legs = new Map<string, { id: number; f: number }[]>();
  for (const tr of sim.tractors) if (tr.state === 'drive') {
    const key = `${tr.at.k}${tr.at.i}>${tr.to.k}${tr.to.i}`;
    const f = Math.max(0, Math.min(1, (sim.t - tr.t0 + acc) / Math.max(1, tr.t1 - tr.t0)));
    if (!legs.has(key)) legs.set(key, []);
    legs.get(key)!.push({ id: tr.id, f });
  }
  for (const list of legs.values()) {
    const tr = sim.tractors[list[0].id];
    const up = isUp(tr.to, tr.at);
    const a = anchor(tr.at, up), z = anchor(tr.to, up);
    // Drive along the road: out to the road, along it, in to the place (three straight pieces).
    const pts: [number, number][] = [a, [a[0], L.roadY + (up ? -8 : 8)], [z[0], L.roadY + (up ? -8 : 8)], z];
    const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
    const len = seg.reduce((s, x) => s + x, 0) || 1, gap = 18 / len;
    list.sort((p, q) => q.f - p.f);
    for (let k = 1; k < list.length; k++) list[k].f = Math.min(list[k].f, list[k - 1].f - gap);
    for (const it of list) {
      let d = Math.max(0, it.f) * len, i = 0;
      while (i < seg.length - 1 && d > seg[i]) { d -= seg[i]; i++; }
      const u = seg[i] ? Math.min(1, d / seg[i]) : 0;
      tpos.set(it.id, [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u]);
    }
  }
  const slots = new Map<string, number>();
  const slot = (k: string) => { const n = slots.get(k) ?? 0; slots.set(k, n + 1); return n; };
  for (const tr of sim.tractors) {
    if (tpos.has(tr.id)) continue;
    let p: [number, number];
    if (tr.state === 'underCrane') p = [craneX(tr.at.i), 150];
    else if (tr.state === 'craneQ') { const k = slot(`c${tr.at.i}`); p = [craneX(tr.at.i) - 36 + (k % 5) * 18, 180 + Math.floor(k / 5) * 13]; }
    else if (tr.state === 'rs') { const B = blockR(tr.at.i); p = [B.x + B.w - 20, B.y + 18]; }
    else if (tr.state === 'blockQ') { const B = blockR(tr.at.i); const k = slot(`b${tr.at.i}`); p = [B.x + 10 + (k % 5) * 18, B.y - 14 - Math.floor(k / 5) * 13]; }
    else { const P = parkR(); const k = slot('park'); p = [P.x + 14 + (k % 6) * 16, P.y + 16 + Math.floor(k / 6) * 16]; }
    tpos.set(tr.id, p);
  }
}

function draw(): void {
  const r = cv.getBoundingClientRect();
  ctx.clearRect(0, 0, r.width, r.height);
  ctx.save(); ctx.translate(ox, oy); ctx.scale(scale, scale);
  const W = L.W;
  // Water, ship, quay apron, road.
  ctx.fillStyle = '#0d2233'; ctx.fillRect(0, 0, W, L.quayY);
  const s0 = craneX(0) - 70, s1 = craneX(2) + 70;
  ctx.fillStyle = '#1e2c36'; ctx.beginPath(); ctx.moveTo(s0, 12); ctx.lineTo(s1, 12); ctx.lineTo(s1 + 30, 34); ctx.lineTo(s1, 56); ctx.lineTo(s0, 56); ctx.closePath(); ctx.fill();
  ctx.fillStyle = COL.dim; ctx.font = '12px system-ui'; ctx.fillText('Kestrel Bay', 6, 38);
  ctx.fillStyle = '#26323b'; ctx.fillRect(0, L.quayY, W, 150);
  ctx.fillStyle = '#1a242b'; ctx.fillRect(0, L.roadY - 20, W, 40);
  ctx.fillStyle = COL.dim; ctx.font = '11px system-ui'; ctx.fillText('terminal road', W - 92, L.roadY + 4);
  // Park.
  const P = parkR();
  ctx.strokeStyle = sel?.k === 'park' ? COL.sel : COL.line; ctx.lineWidth = sel?.k === 'park' ? 2 : 1; ctx.setLineDash([4, 3]); ctx.strokeRect(P.x, P.y, P.w, P.h); ctx.setLineDash([]);
  ctx.fillStyle = COL.dim; ctx.fillText('tractor park', P.x + 4, P.y - 5);
  // Cranes, with their state and tractors vs need.
  sim.cranes.forEach((c, k) => {
    const x = craneX(k);
    const col = c.state === 'work' ? COL.ok : c.state === 'done' ? COL.dim : c.state === 'down' ? COL.bad : COL.warn;
    ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x - 30, 170); ctx.lineTo(x - 30, 6); ctx.moveTo(x + 30, 170); ctx.lineTo(x + 30, 6); ctx.moveTo(x - 42, 18); ctx.lineTo(x + 42, 18); ctx.stroke();
    ctx.fillStyle = CCOL[k]; ctx.fillRect(x - 42, 22, 84, 3);
    if (sel?.k === 'crane' && sel.i === k) { ctx.strokeStyle = COL.sel; ctx.lineWidth = 2; ctx.strokeRect(x - 48, 2, 96, 206); }
    ctx.fillStyle = COL.text; ctx.font = 'bold 13px system-ui'; ctx.fillText(c.name, x - 20, 82);
    ctx.font = '11px system-ui'; ctx.fillStyle = col;
    const st = c.state === 'done' ? 'done' : c.state === 'work' ? 'working' : c.state === 'down' ? 'fault' : c.state === 'lid' ? 'hatch lid' : 'waiting';
    ctx.fillText(st, x - 20, 96);
    ctx.fillStyle = COL.dim; ctx.fillText(`${c.jobs.length - c.done} left`, x - 20, 110);
    if (c.state !== 'done') { const n = sim.assigned(k).length, need = sim.need(k); ctx.fillStyle = n < need ? COL.warn : COL.dim; ctx.fillText(`🚜 ${n}/${need}`, x - 20, 124); }
  });
  // Blocks.
  for (let b = 0; b < 3; b++) {
    const B = blockR(b), rs = sim.rs[b];
    ctx.fillStyle = '#18222a'; ctx.fillRect(B.x, B.y, B.w, B.h);
    ctx.strokeStyle = sel?.k === 'block' && sel.i === b ? COL.sel : COL.line; ctx.lineWidth = sel?.k === 'block' && sel.i === b ? 2 : 1; ctx.strokeRect(B.x, B.y, B.w, B.h);
    const pitch = (B.w - 20) / 9; for (let row = 0; row < 4; row++) for (let bay = 0; bay < 9; bay++) { const h = ((row * 7 + bay * 3 + b * 5) % 4) + 1; ctx.fillStyle = `rgba(120,150,170,${0.12 + h * 0.07})`; ctx.fillRect(B.x + 10 + bay * pitch, B.y + 40 + row * 18, pitch - 3, 14); }
    ctx.fillStyle = COL.text; ctx.font = 'bold 13px system-ui'; ctx.fillText(`Block ${BLOCK_NAME[b]}`, B.x + 8, B.y + 18);
    const down = rs.downUntil > sim.t;
    ctx.fillStyle = down ? COL.bad : rs.serving >= 0 ? COL.ok : '#5c6b76'; ctx.beginPath(); ctx.roundRect(B.x + B.w - 36, B.y + 6, 30, 20, 5); ctx.fill();
    ctx.fillStyle = '#0f1418'; ctx.font = 'bold 10px system-ui'; ctx.fillText(down ? 'RS✕' : 'RS', B.x + B.w - 29, B.y + 20);
    const q = rs.q.length; if (q > 2) { ctx.fillStyle = q > 4 ? COL.bad : COL.warn; ctx.font = '11px system-ui'; ctx.fillText(`${q} queuing`, B.x + 8, B.y + B.h - 8); }
  }
  // Tractors.
  layoutTractors();
  for (const tr of sim.tractors) drawTractor(tr, tpos.get(tr.id)!);
  ctx.restore();
  drawMarks();
}
function drawTractor(tr: Tractor, p: [number, number]): void {
  const col = tr.state === 'down' ? COL.bad : tr.crane >= 0 ? CCOL[tr.crane] : FREE;
  ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(p[0] - 7, p[1] - 5, 14, 10, 2); ctx.fill();
  if (tr.loaded) { ctx.fillStyle = tr.job ? '#4fc1b0' : COL.box; ctx.fillRect(p[0] - 6, p[1] - 6, 12, 5); }
  if (tr.next !== -2) { ctx.strokeStyle = tr.next >= 0 ? CCOL[tr.next] : FREE; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p[0], p[1], 9, 0, Math.PI * 2); ctx.stroke(); }
  if (sel?.k === 'tractor' && sel.i === tr.id) { ctx.strokeStyle = COL.sel; ctx.lineWidth = 2; ctx.strokeRect(p[0] - 10, p[1] - 8, 20, 17); ctx.fillStyle = COL.sel; ctx.font = 'bold 11px system-ui'; ctx.fillText(tr.name, p[0] - 8, p[1] - 11); }
}

/** Call pins on the map: one per place with an open call, tap to jump to its card. */
function pinXY(c: Call): [number, number] {
  if (c.at.k === 'crane') return [craneX(c.at.i) + 40, 44];
  if (c.at.k === 'block') { const B = blockR(c.at.i); return [B.x + B.w - 10, B.y + 40]; }
  const P = parkR(); return [P.x + P.w, P.y];
}
function drawMarks(): void {
  const seen = new Set<string>();
  const html = sim.calls.filter((c) => !c.answered).filter((c) => { const k = `${c.at.k}${c.at.i}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((c) => { const [x, y] = pinXY(c); return `<button class="mk${c.weighty ? ' bad' : ''}" data-call="${c.id}" style="left:${sx(x)}px;top:${sy(y)}px" title="${c.title}">!</button>`; }).join('');
  put($('marks'), html);
}

// ------------------------------------------------------------------ tapping the map (tractor, then crane = assign)
function hit(x: number, y: number): Sel | null {
  let best: Sel | null = null, bd = 13;
  for (const [id, p] of tpos) { const d = Math.hypot(x - p[0], y - p[1]); if (d < bd) { bd = d; best = { k: 'tractor', i: id }; } }
  if (best) return best;
  for (let k = 0; k < 3; k++) if (Math.abs(x - craneX(k)) < 50 && y < 210) return { k: 'crane', i: k };
  for (let b = 0; b < 3; b++) { const B = blockR(b); if (x >= B.x && x <= B.x + B.w && y >= B.y - 24 && y <= B.y + B.h) return { k: 'block', i: b }; }
  const P = parkR(); if (x >= P.x && x <= P.x + P.w && y >= P.y && y <= P.y + P.h) return { k: 'park', i: 0 };
  return null;
}
cv.addEventListener('click', (e) => {
  const r = cv.getBoundingClientRect();
  const h = hit((e.clientX - r.left - ox) / scale, (e.clientY - r.top - oy) / scale);
  if (sel?.k === 'tractor' && (h?.k === 'crane' || h?.k === 'park')) { send({ c: 'assign', tr: sel.i, crane: h.k === 'park' ? -1 : h.i }); sel = null; refresh(); return; }
  sel = h && !(sel && h.k === sel.k && h.i === sel.i) ? h : null;
  refresh();
});
$('marks').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('[data-call]') as HTMLElement | null; if (!b) return;
  document.querySelector(`[data-card="${b.dataset.call}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

// ------------------------------------------------------------------ panels
function kpis(): string {
  const fc = sim.done && sim.lastBox >= 0 ? sim.lastBox : sim.shipForecast();
  const late = Math.round((fc - DEADLINE) / 60);
  const lc = sim.longCrane();
  const chips = sim.cranes.map((c, k) => {
    if (c.state === 'done') return `<span class="kpi"><small>${c.name}</small><b class="dim">done ${clock(c.lastBox)}</b></span>`;
    const n = sim.assigned(k).length, need = sim.need(k), f = sim.forecast(k);
    return `<span class="kpi${k === lc ? ' long' : ''}" title="${k === lc ? 'Long crane: forecast to finish last' : ''}"><small><i class="dot" style="background:${CCOL[k]}"></i>${c.name}${k === lc ? ' · long crane' : ''}</small><b>🚜 ${n}/${need} · ${clock(f)}</b></span>`;
  }).join('');
  const parked = sim.tractors.filter((t) => t.crane === -1 && t.state !== 'down').length;
  return `<span class="kpi ${late > 10 ? 'bad' : late > 0 ? 'warn' : 'ok'}"><small>${sim.done ? 'Last box' : 'Last box (forecast)'}</small><b>${clock(fc)} ${late > 0 ? `+${late} min` : '✓'} · tide ${clock(DEADLINE)}</b></span>${chips}${parked ? `<span class="kpi warn"><small>Unassigned</small><b>${parked} in the park</b></span>` : ''}`;
}
function callCard(c: Call): string {
  return `<div class="card ask" data-card="${c.id}"><div class="t">${c.title}</div><p>${c.text}</p>
    <div class="row" style="flex-direction:column;align-items:stretch">${c.options.map((o) => `<button class="opt" data-ans="${c.id}" data-opt="${o.id}">${o.label}${o.hint ? `<small>${o.hint}</small>` : ''}</button>`).join('')}</div>
    <div class="hint">${clock(c.t)} · pinned on the map</div></div>`;
}
function doing(tr: Tractor): string {
  const where = (n: Node) => n.k === 'crane' ? sim.cranes[n.i].name : n.k === 'block' ? `block ${BLOCK_NAME[n.i]}` : 'the park';
  switch (tr.state) {
    case 'down': return 'broken down';
    case 'park': return tr.crane >= 0 ? `parked: nothing to fetch for ${sim.cranes[tr.crane].name} yet` : 'parked, unassigned';
    case 'drive': return tr.loaded ? `carrying a ${tr.job ? 'load' : 'discharged'} box to ${where(tr.to)}` : `driving empty to ${where(tr.to)}${tr.job ? ' to fetch a load' : ''}`;
    case 'craneQ': return `waiting under ${where(tr.at)}${tr.loaded ? ' with a load (in stowage order)' : ' for a discharge box'}`;
    case 'underCrane': return `being worked by ${where(tr.at)}`;
    case 'blockQ': return `queuing for the reach stacker in ${where(tr.at)}`;
    case 'rs': return `with the reach stacker in ${where(tr.at)}`;
  }
}
function selCard(): string {
  if (!sel) return `<div class="card"><b>Tap the map</b><p class="hint">A tractor, then a crane (or the park): it changes over at its next stop once it's empty. A crane: its tractors and need, take one from another crane.</p></div>`;
  if (sel.k === 'tractor') {
    const tr = sim.tractors[sel.i];
    const btn = (k: number, label: string) => `<button data-as="${k}" class="${(tr.next === -2 ? tr.crane : tr.next) === k ? 'on' : ''}" ${tr.state === 'down' || (k >= 0 && sim.cranes[k].state === 'done') ? 'disabled' : ''}>${label}</button>`;
    return `<div class="card"><b>${tr.name}</b> · ${tr.crane >= 0 ? `works for ${sim.cranes[tr.crane].name}` : 'unassigned'}${tr.next !== -2 ? ` → ${tr.next >= 0 ? sim.cranes[tr.next].name : 'park'} at its next stop` : ''}
      <p>${doing(tr)}</p>
      <div class="row">${sim.cranes.map((c, k) => btn(k, c.name)).join('')}${btn(-1, 'Park')}</div>
      <p class="hint">Or tap a crane on the map. Empty tractors change at once if they are waiting; otherwise at their next stop.</p></div>`;
  }
  if (sel.k === 'crane') {
    const k = sel.i, c = sim.cranes[k];
    if (c.state === 'done') return `<div class="card"><b>${c.name}</b> · finished at ${clock(c.lastBox)}</div>`;
    const n = sim.assigned(k).length, need = sim.need(k), phase = c.jobs[c.done].kind === 'dsch' ? 'discharging' : 'loading';
    const others = sim.cranes.filter((o) => o.id !== k && o.state !== 'done');
    const parked = sim.tractors.filter((t) => t.crane === -1 && t.state !== 'down').length;
    return `<div class="card"><b>${c.name}</b> · ${phase} · ${c.jobs.length - c.done} moves left · ${c.state === 'down' ? `fault, back ~${clock(c.downGuess)}` : c.state === 'work' ? 'working' : c.state === 'lid' ? 'hatch lid' : 'waiting'}
      <p>Tractors <b>${n}</b>, needs about <b>${need}</b> to never wait (round trip ${Math.round(sim.tripS(k) / 60)} min ÷ a move). Forecast last box <b>${clock(sim.forecast(k))}</b>. Waited ${Math.round(c.waitS / 60)} min so far.</p>
      <div class="row">${parked ? `<button data-take="-1">Take one from the park</button>` : ''}${others.map((o) => `<button data-take="${o.id}">Take one from ${o.name}</button>`).join('')}</div>
      <div class="row">${others.map((o) => `<button data-give="${o.id}">Give one to ${o.name}</button>`).join('')}</div>
      <p class="hint">${phase === 'loading' ? 'Loading: each tractor fetches a box from the yard first, so trips are longer.' : 'Discharging: any empty tractor will do.'}</p></div>`;
  }
  if (sel.k === 'block') {
    const r = sim.rs[sel.i];
    return `<div class="card"><b>Block ${BLOCK_NAME[sel.i]}</b> · reach stacker ${r.downUntil > sim.t ? `down, back ~${clock(r.downGuess)}` : r.serving >= 0 ? 'working' : 'free'} · ${r.q.length} tractors queuing
      <p class="hint">Cranes' boxes: ${sim.cranes.map((c) => `${c.name} ${c.jobs.slice(c.done).filter((j) => j.block === sel!.i).length}`).join(', ')} still to go through here.</p></div>`;
  }
  const idle = sim.tractors.filter((t) => t.crane === -1 && t.state !== 'down');
  return `<div class="card"><b>Tractor park</b> · ${idle.length} unassigned${sim.tractors.some((t) => t.state === 'down') ? ` · ${sim.tractors.filter((t) => t.state === 'down').map((t) => t.name).join(', ')} broken down` : ''}
    <div class="row">${sim.cranes.filter((c) => c.state !== 'done').map((c) => `<button data-park="${c.id}" ${idle.length ? '' : 'disabled'}>Send one to ${c.name}</button>`).join('')}</div></div>`;
}
function planCard(): string {
  if (sim.t > START + 30 * 60) return '';
  return `<div class="card"><b>The planner's plan</b><ul class="plan">${sim.plan.map((p) => `<li>${p}</li>`).join('')}</ul><p class="hint">Plans are a starting point. Planners can be wrong.</p></div>`;
}
function radio(): string {
  return sim.radio.slice(-30).reverse().map((r) => `<div><span class="t">${clock(r.t)}</span><b>${r.who}</b> <span class="${r.tone === 'ok' ? 'good' : r.tone}">${r.text}</span></div>`).join('');
}
function refresh(): void {
  $('clock').textContent = clock(sim.t);
  put($('kpiBar'), kpis());
  const open = sim.calls.filter((c) => !c.answered);
  put($('needs'), open.length ? `<h3>Needs you</h3>${open.map(callCard).join('')}` : '');
  put($('sel'), selCard());
  put($('planCard'), planCard());
  put($('radio'), radio());
  draw();
}

document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.ans) { send({ c: 'answer', call: d.ans, option: d.opt! }); return; }
  if (d.as && sel?.k === 'tractor') { send({ c: 'assign', tr: sel.i, crane: Number(d.as) }); return; }
  if (d.take && sel?.k === 'crane') { send({ c: 'shift', from: Number(d.take), to: sel.i }); return; }
  if (d.give && sel?.k === 'crane') { send({ c: 'shift', from: sel.i, to: Number(d.give) }); return; }
  if (d.park) { send({ c: 'shift', from: -1, to: Number(d.park) }); return; }
  if (d.again) { restart(Number(d.again)); return; }
  if (d.start !== undefined) { $('sheet').hidden = true; started = true; paused = false; syncSpeed(); return; }
});

// ------------------------------------------------------------------ speed and the loop
function syncSpeed(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.classList.toggle('on', !paused && Number(b.dataset.speed) === speed));
  $('pause').textContent = paused ? '▶' : '⏸';
  $('autoP').classList.toggle('on', slowOnCalls);
}
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.addEventListener('click', () => { speed = Number(b.dataset.speed); paused = false; started = true; syncSpeed(); }));
$('pause').addEventListener('click', () => { paused = !paused; started = true; syncSpeed(); });
$('autoP').addEventListener('click', () => { slowOnCalls = !slowOnCalls; syncSpeed(); });
$('help').addEventListener('click', () => brief());
addEventListener('keydown', (e) => { if (e.code === 'Space' && !(e.target as HTMLElement).closest('input,textarea')) { e.preventDefault(); paused = !paused; syncSpeed(); } });

let last = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.25, (now - last) / 1000); last = now;
  if (!paused && started && !ended) {
    acc += dt * speed;
    while (acc >= 1 && !sim.done) {
      sim.step(); acc -= 1;
      if (sim.calls.length > seenCalls) {
        const fresh = sim.calls.slice(seenCalls); seenCalls = sim.calls.length;
        if (slowOnCalls && fresh.some((c) => !c.answered)) {
          if (fresh.some((c) => c.weighty)) { paused = true; acc = 0; toast('Paused: something needs you.'); }
          else if (speed > 10) { speed = 10; toast('Slowed to 1×: a call needs you.'); }
          syncSpeed(); break;
        }
      }
    }
    if (sim.done) { ended = true; acc = 0; debrief(); }
  }
  if (paused || ended) acc = Math.min(acc, 0.999);
  refreshThrottled(now);
  requestAnimationFrame(loop);
}
let lastRefresh = 0;
function refreshThrottled(now: number): void { if (now - lastRefresh > 120) { lastRefresh = now; refresh(); } else draw(); }

// ------------------------------------------------------------------ brief and debrief
function brief(): void {
  $('sheetBox').innerHTML = `<div class="kick">Demo · tractor dispatcher</div><h2>Three cranes, ${N_TRACTORS} tractors</h2>
    <p>The Kestrel Bay is alongside with <b>STS1, STS2 and STS3</b>. She must finish by <b>${clock(DEADLINE)}</b> to sail on the tide. You have ${N_TRACTORS} tractors: not enough to keep three cranes busy all the time. You decide which crane each one works for.</p>
    <p>A crane with no tractor under it stops. The crane that will finish last (the <b>long crane</b>) sets when the ship sails, so a minute lost there is a minute on the ship; a minute lost on a crane that will finish early may cost nothing.</p>
    <h4>What you can do</h4><ul>
      <li><b>Tap a tractor, then a crane</b> (or the park): it changes over at its next stop once it's empty.</li>
      <li><b>Tap a crane</b>: see its tractors against what it needs; take one from another crane or give one away.</li>
      <li>The bar at the top shows each crane's tractors / need and its forecast last box. The long crane is marked.</li></ul>
    <p class="small">Loading takes more tractors than discharge: each one must fetch its box from the yard first, and loads go in the stowage plan's order. Watch for STS1's and STS3's exports, which are in the far blocks. Breakdowns pause the game; other calls slow it to 1×. Seed ${seed}: the same seed replays the same ship.</p>
    <div class="btns"><button class="primary" data-start>Start</button></div>`;
  $('sheet').hidden = false;
}
function debrief(): void {
  const s = sim.score();
  const off = runHandsOff(seed), rule = runLongCraneRule(seed);
  const late = (x: DispatchSim) => { const m = Math.round((x.lastBox - DEADLINE) / 60); return x.lastBox < 0 ? 'not finished' : `${clock(x.lastBox)} (${m > 0 ? `${m} min late` : `${-m} min to spare`})`; };
  $('sheetBox').innerHTML = `<div class="kick">Ship done · ${clock(sim.t)}</div><h2>Debrief</h2>
    <div class="big">${s.total}</div><p class="small">out of 1000 · grade <span class="gr g${s.grade}">${s.grade}</span></p>
    <table class="res">
      <tr><th>Last box</th><td>${late(sim)}</td></tr>
      ${sim.cranes.map((c, k) => `<tr><th><i class="dot" style="background:${CCOL[k]}"></i>${c.name}</th><td>finished ${clock(c.lastBox)} · waited ${s.waitMin[k]} min for tractors</td></tr>`).join('')}
      <tr><th>Tractors</th><td>${s.emptyPct}% of driving was empty${s.wastedMin ? ` · cranes waited ${s.wastedMin} min while a tractor sat unassigned in the park` : ''}</td></tr>
    </table>
    <h4>The same ship, played two other ways</h4>
    <table class="res">
      <tr><th>You</th><td>${late(sim)} · ${sim.decisions.length} moves</td></tr>
      <tr><th>Hands off</th><td>${late(off)} · the planner's ${'4/3/3'} split, never changed</td></tr>
      <tr><th>Long-crane rule</th><td>${late(rule)} · every 5 min, move a tractor from the crane due to finish first to the one due last, if it brings the ship forward</td></tr>
    </table>
    <h4>Your decisions</h4><ul class="small">${sim.decisions.map((d) => `<li>${clock(d.t)} ${d.text}</li>`).join('') || '<li>None: the planner\'s split ran as it was.</li>'}</ul>
    <div class="btns"><button class="primary" data-again="${seed}">Replay this ship</button><button data-again="0">New ship</button></div>`;
  $('sheet').hidden = false;
}
function restart(s: number): void {
  seed = s || 1 + Math.floor(Math.random() * 9999);
  sim = new DispatchSim(seed); seenCalls = 0; sel = null; ended = false; started = false; paused = true; speed = 60; acc = 0;
  history.replaceState(null, '', `?seed=${seed}`);
  syncSpeed(); brief(); refresh();
}

$('build').textContent = BUILD;
put($('realList'), REALISM.map(([tag, text]) => `<div><span class="tag ${tag}">${tag}</span>${text}</div>`).join(''));
fit(); syncSpeed(); refresh(); brief();
requestAnimationFrame(loop);
