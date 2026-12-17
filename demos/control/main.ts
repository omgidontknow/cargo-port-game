/**
 * Control room demo: page, drawing and input. The sim (sim.ts) is headless; this file only reads it and sends
 * commands. Branch preview only.
 */
import { ControlSim, BLOCK_NAME, START, WINDOW_END, REALISM, CAUSE_TEXT, CLERK_COST, N_TRACTORS, TROUBLE_BAYS, clock, type Cmd, type Pin, type Call } from './sim';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), ctx = cv.getContext('2d')!;
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1 + Math.floor(Math.random() * 9999);
let sim = new ControlSim(seed);
let speed = 60, paused = true, slowOnCalls = true, acc = 0, started = false, ended = false;
let seenCalls = 0;
/** What the player has tapped on the map: the panel shows its controls. A tapped machine waits for a block. */
let sel: Pin | null = null;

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

// ------------------------------------------------------------------ commands
function send(cmd: Cmd): void {
  const err = sim.command(cmd);
  if (err) toast(err, true);
  refresh();
}
let toastT = 0;
function toast(text: string, err = false): void { const t = $('toast'); t.textContent = text; t.className = err ? 'err' : ''; clearTimeout(toastT); toastT = window.setTimeout(() => { t.textContent = ''; }, 3200); }

// ------------------------------------------------------------------ the map (a fixed schematic, 1000 × 640)
// Two layouts of the same schematic: wide (desktop) and narrow (phone), picked by the map's shape.
const WIDE = { W: 1000, H: 640, ship: [220, 800], CRANE_X: [360, 640], BLOCK: [{ x: 190, y: 250, w: 280, h: 140 }, { x: 530, y: 250, w: 280, h: 140 }], GATE: { x: 440, y: 500, w: 120, h: 50 }, TROUBLE: { x: 640, y: 500, w: 120, h: 50 } };
const NARROW = { W: 600, H: 640, ship: [40, 540], CRANE_X: [170, 430], BLOCK: [{ x: 16, y: 250, w: 276, h: 140 }, { x: 308, y: 250, w: 276, h: 140 }], GATE: { x: 250, y: 500, w: 120, h: 50 }, TROUBLE: { x: 440, y: 500, w: 120, h: 50 } };
let L = WIDE;
let W = L.W, H = L.H, CRANE_X = L.CRANE_X, BLOCK = L.BLOCK, GATE = L.GATE, TROUBLE = L.TROUBLE;
let scale = 1, ox = 0, oy = 0;
const sx = (x: number) => ox + x * scale, sy = (y: number) => oy + y * scale;

function fit(): void {
  L = cv.parentElement!.getBoundingClientRect().width < 700 ? NARROW : WIDE;
  ({ W, H, CRANE_X, BLOCK, GATE, TROUBLE } = L);
  if (L === NARROW) (cv.parentElement as HTMLElement).style.height = `${Math.round(cv.parentElement!.getBoundingClientRect().width * H / W)}px`;
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  scale = Math.min(r.width / W, r.height / H); ox = (r.width - W * scale) / 2; oy = (r.height - H * scale) / 2;
}
addEventListener('resize', () => { fit(); draw(); });

function pinXY(p: Pin): [number, number] {
  if (p.k === 'crane') return [CRANE_X[p.i], 70];
  if (p.k === 'block') return [BLOCK[p.i].x + BLOCK[p.i].w - 14, BLOCK[p.i].y + 14];
  if (p.k === 'machine') { const [x, y] = machineXY(p.i); return [x, y - 22]; }
  return [GATE.x + GATE.w + 14, GATE.y + 4];
}
function machineXY(i: number): [number, number] {
  const m = sim.machines[i];
  const inBlock = (b: number) => { const k = sim.machines.filter((x) => x.block === b && x.movingTo < 0).findIndex((x) => x.id === i); const B = BLOCK[b]; return [B.x + 46 + k * (B.w / 3), B.y + B.h - 30] as [number, number]; };
  if (m.movingTo >= 0) {
    const f = Math.max(0, Math.min(1, 1 - (m.busy - sim.t) / (12 * 60)));
    const a = [BLOCK[m.block].x + BLOCK[m.block].w / 2, BLOCK[0].y + BLOCK[0].h + 22], b = [BLOCK[m.movingTo].x + BLOCK[m.movingTo].w / 2, a[1]];
    return [a[0] + (b[0] - a[0]) * f, a[1]];
  }
  return inBlock(m.block);
}
const COL = { ok: '#6fd39a', warn: '#f0b84a', bad: '#e8643c', dim: '#8796a3', line: '#2a353e', text: '#d9e2ea', sel: '#f0e442', tractor: '#56b4e9', truck: '#c7a46b' };

function draw(): void {
  const r = cv.getBoundingClientRect();
  ctx.clearRect(0, 0, r.width, r.height);
  ctx.save(); ctx.translate(ox, oy); ctx.scale(scale, scale);
  // Water, ship, quay.
  ctx.fillStyle = '#0d2233'; ctx.fillRect(0, 0, W, 60);
  ctx.fillStyle = '#1e2c36'; const [s0, s1] = L.ship; ctx.beginPath(); ctx.moveTo(s0, 14); ctx.lineTo(s1, 14); ctx.lineTo(s1 + 30, 37); ctx.lineTo(s1, 58); ctx.lineTo(s0, 58); ctx.closePath(); ctx.fill();
  ctx.fillStyle = COL.dim; ctx.font = '12px system-ui'; ctx.fillText('Northline Arno', s0 + 10, 30);
  ctx.fillStyle = '#26323b'; ctx.fillRect(0, 60, W, 90);
  ctx.fillStyle = '#1a242b'; ctx.fillRect(0, 160, W, 40); // tractor road
  ctx.fillStyle = COL.dim; ctx.fillText('tractor road', 14, 184);
  // Cranes.
  sim.cranes.forEach((c, k) => {
    const x = CRANE_X[k];
    const col = c.state === 'work' ? COL.ok : c.state === 'done' ? COL.dim : c.state === 'down' ? COL.bad : COL.warn;
    ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x - 30, 150); ctx.lineTo(x - 30, 8); ctx.moveTo(x + 30, 150); ctx.lineTo(x + 30, 8); ctx.moveTo(x - 40, 20); ctx.lineTo(x + 40, 20); ctx.stroke();
    if (sel?.k === 'crane' && sel.i === k) { ctx.strokeStyle = COL.sel; ctx.lineWidth = 2; ctx.strokeRect(x - 46, 2, 92, 152); }
    ctx.fillStyle = COL.text; ctx.font = 'bold 13px system-ui'; ctx.fillText(c.name, x - 18, 98);
    ctx.font = '11px system-ui'; ctx.fillStyle = col; ctx.fillText(c.state === 'done' ? 'done' : c.state === 'work' ? 'working' : c.state === 'down' ? 'fault' : 'waiting', x - 18, 112);
    ctx.fillStyle = COL.dim; ctx.fillText(`${c.done}/${c.jobs.length}`, x - 18, 126);
  });
  // Yard blocks.
  BLOCK.forEach((B, b) => {
    ctx.fillStyle = '#18222a'; ctx.fillRect(B.x, B.y, B.w, B.h);
    ctx.strokeStyle = sel?.k === 'block' && sel.i === b ? COL.sel : COL.line; ctx.lineWidth = sel?.k === 'block' && sel.i === b ? 2 : 1; ctx.strokeRect(B.x, B.y, B.w, B.h);
    const pitch = (B.w - 24) / 12; for (let row = 0; row < 4; row++) for (let bay = 0; bay < 12; bay++) { const h = ((row * 7 + bay * 3 + b * 5) % 4) + 1; ctx.fillStyle = `rgba(120,150,170,${0.12 + h * 0.07})`; ctx.fillRect(B.x + 12 + bay * pitch, B.y + 24 + row * 16, pitch - 3, 13); }
    ctx.fillStyle = COL.text; ctx.font = 'bold 13px system-ui'; ctx.fillText(`Block ${BLOCK_NAME[b]}`, B.x + 8, B.y + 16);
    ctx.font = '11px system-ui'; ctx.fillStyle = COL.dim;
    const p = sim.prio[b]; ctx.fillText(p === 'quay' ? 'quay first' : p === 'gate' ? 'trucks first' : 'first come', B.x + 74, B.y + 16);
    const q = sim.yardQ[b]; const qt = q.filter((x) => x.k === 'tractor').length, qk = q.length - qt;
    ctx.fillStyle = q.length > 5 ? COL.bad : q.length > 2 ? COL.warn : COL.dim; ctx.fillText(`${qt} 🚜 ${qk} 🚚 waiting`, B.x + B.w - 112, B.y + 16);
  });
  // Machines.
  sim.machines.forEach((m, i) => {
    const [x, y] = machineXY(i);
    const down = m.downUntil > sim.t;
    ctx.fillStyle = down ? COL.bad : m.movingTo >= 0 ? COL.warn : m.serving ? COL.ok : '#5c6b76';
    ctx.beginPath(); ctx.roundRect(x - 20, y - 11, 40, 22, 5); ctx.fill();
    if (sel?.k === 'machine' && sel.i === i) { ctx.strokeStyle = COL.sel; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.fillStyle = '#0f1418'; ctx.font = 'bold 11px system-ui'; ctx.fillText(m.name, x - 12, y + 4);
  });
  // Tractors: under cranes, at blocks, or on a leg between (spaced so they never sit on top of each other).
  const slots = new Map<string, number>();
  const slot = (k: string) => { const n = slots.get(k) ?? 0; slots.set(k, n + 1); return n; };
  const legs = new Map<string, { id: number; f: number }[]>();
  for (const tr of sim.tractors) {
    if (tr.state === 'toCrane' || tr.state === 'toBlock') {
      const key = `${tr.crane}|${tr.block}|${tr.state}`;
      const f = Math.max(0, Math.min(1, (sim.t - tr.t0) / Math.max(1, tr.t1 - tr.t0)));
      if (!legs.has(key)) legs.set(key, []);
      legs.get(key)!.push({ id: tr.id, f });
    }
  }
  const pos = new Map<number, [number, number]>();
  for (const [key, list] of legs) {
    const [c, b, st] = key.split('|');
    const up = st === 'toCrane';
    const a: [number, number] = [BLOCK[+b].x + BLOCK[+b].w / 2 + (up ? -10 : 10), BLOCK[+b].y - 6], z: [number, number] = [CRANE_X[+c] + (up ? -10 : 10), 150];
    const from = up ? a : z, to = up ? z : a;
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]), gap = 16 / Math.max(1, len);
    list.sort((p, q) => q.f - p.f);
    for (let k = 1; k < list.length; k++) list[k].f = Math.min(list[k].f, list[k - 1].f - gap);
    for (const it of list) { const f = Math.max(0, it.f); pos.set(it.id, [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f]); }
  }
  for (const tr of sim.tractors) {
    let p = pos.get(tr.id);
    if (!p) {
      if (tr.state === 'atCrane') { const k = slot(`c${tr.crane}`); p = [CRANE_X[tr.crane] - 22 + k * 15, 140 - (k % 2) * 0]; }
      else if (tr.state === 'atBlock') { const k = slot(`b${tr.block}`); p = [BLOCK[tr.block].x + 14 + k * 15, BLOCK[tr.block].y - 10]; }
      else { const k = slot(`i${tr.crane}`); p = [CRANE_X[tr.crane] - 60 - k * 15, 180]; }
    }
    ctx.fillStyle = tr.crane === 0 ? '#56b4e9' : '#a78bfa';
    ctx.beginPath(); ctx.roundRect(p[0] - 6, p[1] - 4, 12, 8, 2); ctx.fill();
    if (tr.loaded) { ctx.fillStyle = '#c7a46b'; ctx.fillRect(p[0] - 5, p[1] - 3, 10, 3); }
  }
  // Gate, its queue and the trouble area.
  ctx.fillStyle = '#1a242b'; ctx.fillRect(0, 560, W, 30);
  ctx.fillStyle = COL.dim; ctx.font = '11px system-ui'; ctx.fillText('road in', 14, 580);
  ctx.strokeStyle = sel?.k === 'gate' ? COL.sel : COL.line; ctx.lineWidth = sel?.k === 'gate' ? 2 : 1; ctx.strokeRect(GATE.x, GATE.y, GATE.w, GATE.h);
  ctx.fillStyle = COL.text; ctx.font = 'bold 13px system-ui'; ctx.fillText('Gate', GATE.x, GATE.y - 6);
  sim.lanes.forEach((l, i) => {
    const x = GATE.x + 10 + i * 38;
    ctx.fillStyle = l.open ? '#22333d' : '#151b20'; ctx.fillRect(x, GATE.y + 4, 28, GATE.h - 8);
    ctx.fillStyle = l.open ? COL.dim : '#3a464f'; ctx.font = '10px system-ui'; ctx.fillText(l.open ? `L${i + 1}` : 'shut', x + 3, GATE.y + 16);
    if (l.truck >= 0) { const tk = sim.trucks[l.truck]; ctx.fillStyle = tk.trouble && tk.fixed ? COL.bad : COL.truck; ctx.fillRect(x + 6, GATE.y + 22, 16, 22); }
  });
  ctx.strokeStyle = COL.line; ctx.lineWidth = 1; ctx.strokeRect(TROUBLE.x, TROUBLE.y, TROUBLE.w, TROUBLE.h);
  const tro = sim.trucks.filter((k) => k.state === 'trouble');
  ctx.fillStyle = tro.length >= TROUBLE_BAYS ? COL.bad : COL.dim; ctx.font = '11px system-ui'; ctx.fillText(`trouble area ${tro.length}/${TROUBLE_BAYS}`, TROUBLE.x + 4, TROUBLE.y - 5);
  for (let i = 0; i < TROUBLE_BAYS; i++) { ctx.strokeStyle = '#3a464f'; ctx.strokeRect(TROUBLE.x + 8 + i * 36, TROUBLE.y + 12, 26, 28); }
  tro.slice(0, TROUBLE_BAYS).forEach((_, i) => { ctx.fillStyle = COL.bad; ctx.fillRect(TROUBLE.x + 13 + i * 36, TROUBLE.y + 15, 16, 22); });
  const gq = sim.trucks.filter((k) => k.state === 'gateQ');
  gq.forEach((_, i) => { const x = GATE.x - 26 - i * 24; if (x < 4) return; ctx.fillStyle = COL.truck; ctx.fillRect(x, 566, 20, 16); });
  if (gq.length * 24 > GATE.x - 30) { ctx.fillStyle = COL.bad; ctx.font = 'bold 12px system-ui'; ctx.fillText(`+${gq.length - Math.floor((GATE.x - 30) / 24)} more`, 8, 556); }
  // Trucks in the yard, waiting at their block.
  for (let b = 0; b < 2; b++) {
    const list = sim.trucks.filter((k) => (k.state === 'yardQ' || k.state === 'toBlock') && k.block === b);
    list.forEach((k, i) => { const x = BLOCK[b].x + 10 + i * 22; if (x > BLOCK[b].x + BLOCK[b].w - 20) return; ctx.fillStyle = k.state === 'toBlock' ? '#8a7650' : COL.truck; ctx.fillRect(x, BLOCK[b].y + BLOCK[b].h + 34, 18, 14); });
    if (list.length > 12) { ctx.fillStyle = COL.warn; ctx.font = '11px system-ui'; ctx.fillText(`${list.length} trucks`, BLOCK[b].x + BLOCK[b].w - 60, BLOCK[b].y + BLOCK[b].h + 62); }
  }
  ctx.restore();
  drawMarks();
}

/** Call pins on the map: one per place with an open call, tap to jump to its card. */
function drawMarks(): void {
  const open = sim.calls.filter((c) => !c.answered);
  const seen = new Set<string>();
  const html = open.filter((c) => { const k = `${c.at.k}${c.at.i}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((c) => { const [x, y] = pinXY(c.at); return `<button class="mk${c.weighty ? ' bad' : ''}" data-call="${c.id}" style="left:${sx(x)}px;top:${sy(y)}px" title="${c.title}">!</button>`; }).join('');
  put($('marks'), html);
}

// ------------------------------------------------------------------ hit-testing the map (tap = select; machine then block = move)
function hit(x: number, y: number): Pin | null {
  for (let i = 0; i < sim.machines.length; i++) { const [mx, my] = machineXY(i); if (Math.abs(x - mx) < 26 && Math.abs(y - my) < 16) return { k: 'machine', i }; }
  for (let k = 0; k < 2; k++) if (Math.abs(x - CRANE_X[k]) < 50 && y < 156) return { k: 'crane', i: k };
  for (let b = 0; b < 2; b++) { const B = BLOCK[b]; if (x >= B.x && x <= B.x + B.w && y >= B.y - 20 && y <= B.y + B.h + 60) return { k: 'block', i: b }; }
  if (x >= GATE.x - 10 && x <= GATE.x + GATE.w + 10 && y >= GATE.y - 20 && y <= GATE.y + GATE.h + 10) return { k: 'gate', i: 0 };
  return null;
}
cv.addEventListener('click', (e) => {
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left - ox) / scale, y = (e.clientY - r.top - oy) / scale;
  const h = hit(x, y);
  if (sel?.k === 'machine' && h?.k === 'block') { send({ c: 'moveMachine', m: sel.i, block: h.i }); sel = null; refresh(); return; }
  sel = h && !(sel && h.k === sel.k && h.i === sel.i) ? h : null;
  refresh();
});
$('marks').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('[data-call]') as HTMLElement | null; if (!b) return;
  const card = document.querySelector(`[data-card="${b.dataset.call}"]`); card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

// ------------------------------------------------------------------ panels
function kpis(): string {
  const fc = sim.lastBox >= 0 ? sim.lastBox : sim.forecast();
  const late = Math.round((fc - WINDOW_END) / 60);
  const tt = sim.turnTimes().slice(-15);
  const turn = tt.length ? Math.round(tt.reduce((a, b) => a + b, 0) / tt.length) : 0;
  const q = sim.gateQueue();
  return [
    `<span class="kpi ${late > 10 ? 'bad' : late > 0 ? 'warn' : 'ok'}"><small>${sim.lastBox >= 0 ? 'Last box' : 'Last box (planner\'s guess)'}</small><b>${clock(fc)} ${late > 0 ? `+${late} min` : '✓'} · by ${clock(WINDOW_END)}</b></span>`,
    `<span class="kpi"><small>Crane moves/h (each)</small><b>${(sim.movesPerHour() / 2).toFixed(1)}</b></span>`,
    `<span class="kpi ${q >= 12 ? 'bad' : q >= 6 ? 'warn' : ''}"><small>Gate queue</small><b>${q} 🚚</b></span>`,
    `<span class="kpi ${turn > 40 ? 'bad' : turn > 30 ? 'warn' : ''}"><small>Truck turn (last 15)</small><b>${turn} min</b></span>`,
    `<span class="kpi wide"><small>Overtime</small><b>£${sim.overtime}</b></span>`,
  ].join('');
}

function callCard(c: Call): string {
  return `<div class="card ask" data-card="${c.id}"><div class="t">${c.title}</div><p>${c.text}</p>
    <div class="row" style="flex-direction:column;align-items:stretch">${c.options.map((o) => `<button class="opt" data-ans="${c.id}" data-opt="${o.id}">${o.label}${o.hint ? `<small>${o.hint}</small>` : ''}</button>`).join('')}</div>
    <div class="hint">${clock(c.t)} · pinned on the map</div></div>`;
}

function selCard(): string {
  if (!sel) return '<div class="card"><b>Tap the map</b><p class="hint">A crane: share the tractors. A block: who it serves first, where imports go. A reach stacker, then a block: move it there. The gate: lanes and clerks.</p></div>';
  if (sel.k === 'crane') {
    const c = sim.cranes[sel.i], o = sim.cranes[1 - sel.i];
    const why = c.state === 'wait' && c.cause ? CAUSE_TEXT[c.cause] : c.state;
    return `<div class="card"><b>${c.name}</b> · ${c.done}/${c.jobs.length} moves · ${why}
      <div class="row"><span class="lbl">Tractors</span><button data-tr="-1" ${c.tractors <= 0 ? 'disabled' : ''}>−</button><b>${c.tractors}</b><button data-tr="1" ${c.tractors >= N_TRACTORS || c.state === 'done' ? 'disabled' : ''}>+</button><span class="sb">${o.name} gets ${o.tractors}</span></div>
      <p class="hint">A tractor moves over when it next comes free.</p></div>`;
  }
  if (sel.k === 'block') {
    const b = sel.i, here = sim.machines.filter((m) => m.block === b && m.movingTo < 0);
    const p = sim.prio[b];
    return `<div class="card"><b>Block ${BLOCK_NAME[b]}</b> · ${here.map((m) => m.name + (m.downUntil > sim.t ? ' (down)' : '')).join(', ') || 'no machine'}
      <div class="row"><span class="lbl">Serves</span><span class="seg"><button data-prio="quay" class="${p === 'quay' ? 'on' : ''}">Quay first</button><button data-prio="fifo" class="${p === 'fifo' ? 'on' : ''}">First come</button><button data-prio="gate" class="${p === 'gate' ? 'on' : ''}">Trucks first</button></span></div>
      <div class="row"><span class="lbl">Imports</span>${sim.importsTo === b ? '<span class="sb">ship\'s imports come here</span>' : `<button data-imp="${b}">Send the ship's imports here</button>`}</div>
      <p class="hint">Waiting now: ${sim.yardQ[b].filter((x) => x.k === 'tractor').length} tractors, ${sim.yardQ[b].filter((x) => x.k === 'truck').length} trucks.</p></div>`;
  }
  if (sel.k === 'machine') {
    const m = sim.machines[sel.i];
    return `<div class="card"><b>${m.name}</b> · block ${BLOCK_NAME[m.block]}${m.movingTo >= 0 ? ` → ${BLOCK_NAME[m.movingTo]}` : ''}${m.downUntil > sim.t ? ` · broken down, engineer says ~${clock(m.downGuess)}` : ''}
      <div class="row">${[0, 1].filter((b) => b !== m.block).map((b) => `<button data-mv="${b}">Move to block ${BLOCK_NAME[b]} (~12 min)</button>`).join('')}</div>
      <p class="hint">Or tap a block on the map.</p></div>`;
  }
  const open = sim.lanes.filter((l) => l.open).length;
  return `<div class="card"><b>Gate</b> · ${sim.clerks} clerks · ${open} lanes open · ${sim.gateQueue()} queued
    <div class="row">${sim.lanes.map((l, i) => `<button data-lane="${i}" class="${l.open ? 'on' : ''}">Lane ${i + 1}: ${l.open ? 'open' : 'shut'}</button>`).join('')}</div>
    <div class="row">${sim.clerks >= 3 ? '<span class="sb">Third clerk on shift</span>' : sim.clerkComing >= 0 ? `<span class="sb">Clerk arriving ~${clock(sim.clerkComing)}</span>` : `<button data-clerk>Call a clerk in on overtime (£${CLERK_COST})</button>`}</div></div>`;
}

function planCard(): string {
  if (sim.t > START + 45 * 60) return '';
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
  if (d.tr && sel?.k === 'crane') { send({ c: 'tractors', crane: sel.i, n: sim.cranes[sel.i].tractors + Number(d.tr) }); return; }
  if (d.prio && sel?.k === 'block') { send({ c: 'prio', block: sel.i, prio: d.prio as 'quay' | 'gate' | 'fifo' }); return; }
  if (d.imp) { send({ c: 'imports', block: Number(d.imp) }); return; }
  if (d.mv && sel?.k === 'machine') { send({ c: 'moveMachine', m: sel.i, block: Number(d.mv) }); return; }
  if (d.lane) { const l = sim.lanes[Number(d.lane)]; send({ c: 'lane', lane: Number(d.lane), open: !l.open }); return; }
  if (d.clerk !== undefined) { send({ c: 'callClerk' }); return; }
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
    if (sim.done) { ended = true; debrief(); }
  }
  refreshThrottled(now);
  requestAnimationFrame(loop);
}
let lastRefresh = 0;
function refreshThrottled(now: number): void { if (now - lastRefresh > 120) { lastRefresh = now; refresh(); } else draw(); }

// ------------------------------------------------------------------ brief and debrief
function brief(): void {
  $('sheetBox').innerHTML = `<div class="kick">Demo · control room</div><h2>Day shift, Coldharbour</h2>
    <p>You're the <b>shift controller</b> from 06:00 to 14:00. The Northline Arno is on berth 1 with STS1 and STS2: its last box is due by <b>${clock(WINDOW_END)}</b>. The gate's morning peak runs 07:00–10:00. Ten tractors, three reach stackers in two blocks, two gate clerks.</p>
    <p>The planner's plan is on the right. It has flaws. Watch the map: <b>amber</b> means waiting, <b>red</b> means stopped. Problems come in as calls, pinned on the map with <b>!</b>.</p>
    <h4>What you can do</h4><ul>
      <li><b>Tap a crane</b>: shift tractors between STS1 and STS2.</li>
      <li><b>Tap a block</b>: quay first / first come / trucks first; where the ship's imports go.</li>
      <li><b>Tap a reach stacker, then a block</b>: move it there (~12 min out of work).</li>
      <li><b>Tap the gate</b>: open lanes, call a clerk in on overtime.</li></ul>
    <p class="small">Breakdowns pause the game; other calls slow it to 1× ("Slow on calls" in the bar turns that off). Seed ${seed}: the same seed replays the same shift.</p>
    <div class="btns"><button class="primary" data-start>Start the shift</button></div>`;
  $('sheet').hidden = false;
}
function debrief(): void {
  const s = sim.score();
  const g = (x: string) => `<span class="gr g${x}">${x}</span>`;
  $('sheetBox').innerHTML = `<div class="kick">Shift over · ${clock(sim.t)}</div><h2>Debrief</h2>
    <div class="big">${s.total}</div><p class="small">out of 1000</p>
    <table class="res">
      <tr><th>Ship</th><td>${g(s.grades.ship)}</td><td>Last box ${sim.lastBox >= 0 ? clock(sim.lastBox) : 'not done'}, ${s.late > 0 ? `${s.late} min late` : 'inside the window'} · ${s.mph} moves/h per crane</td></tr>
      <tr><th>Trucks</th><td>${g(s.grades.trucks)}</td><td>Average turn ${s.avgTurn} min${s.unserved ? ` · ${s.unserved} still in the terminal at 14:00` : ''}</td></tr>
      <tr><th>Cost</th><td>${g(s.grades.cost)}</td><td>Overtime £${s.overtime}</td></tr>
      <tr><th>Customers</th><td>${g(s.grades.customers)}</td><td>${[s.refused ? `${s.refused} late export refused` : '', s.complaints ? `${s.complaints} truck${s.complaints > 1 ? 's' : ''} turned away with a fixable problem` : ''].filter(Boolean).join(' · ') || 'No complaints'}</td></tr>
    </table>
    <h4>Where the cranes lost time</h4>
    <ul>${s.losses.map((l) => `<li><b>${sim.cranes[l.crane].name}</b> ${l.min} min ${CAUSE_TEXT[l.cause]}${l.block >= 0 ? ` (block ${BLOCK_NAME[l.block]})` : ''} ← ${l.decision}</li>`).join('') || '<li>Hardly any: well run.</li>'}</ul>
    <h4>Your decisions</h4><ul class="small">${sim.decisions.map((d) => `<li>${clock(d.t)} ${d.text}</li>`).join('') || '<li>None: the planner\'s plan ran as it was.</li>'}</ul>
    <div class="btns"><button class="primary" data-again="${seed}">Replay this shift</button><button data-again="0">New shift</button></div>`;
  $('sheet').hidden = false;
}
function restart(s: number): void {
  seed = s || 1 + Math.floor(Math.random() * 9999);
  sim = new ControlSim(seed); seenCalls = 0; sel = null; ended = false; started = false; paused = true; speed = 60;
  history.replaceState(null, '', `?seed=${seed}`);
  syncSpeed(); brief(); refresh();
}

$('build').textContent = BUILD;
put($('realList'), REALISM.map(([tag, text]) => `<div><span class="tag ${tag}">${tag}</span>${text}</div>`).join(''));
fit(); syncSpeed(); refresh(); brief();
requestAnimationFrame(loop);
