/**
 * Yard planner demo: page, drawing and input. The sim (sim.ts) is headless; this file only reads it and sends
 * commands. Branch preview only.
 */
import { YardSim, STACKS, TIERS, PODS, POD_NAME, WEIGHT_NAME, NIGHT_MOVES, N_EXPORTS, REALISM, rank, className, runWith, bestStack, nearestStack, type Box, type Cmd, type LoadEvent } from './sim';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), ctx = cv.getContext('2d')!;
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1 + Math.floor(Math.random() * 9999);
let sim = new YardSim(seed);
let selStack = -1; // night: the stack whose top box is being moved
let anim: LoadEvent | null = null, animT = 0, loadSpeed = 2, loadPaused = false;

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

// ------------------------------------------------------------------ drawing (a side view of block C)
const H = 470, SW = 78, BH = 44, BASE = 380;
let narrow = false, W = 1000, X0 = 150, GROUND_X = X0 + STACKS * SW + 24;
let scale = 1, ox = 0, oy = 0;
const POD_COL: Record<string, string> = { HAM: '#56b4e9', ANR: '#e69f00', RTM: '#a78bfa' };
const COL = { dim: '#8796a3', text: '#d9e2ea', line: '#2a353e', sel: '#f0e442', bad: '#e8643c', ok: '#6fd39a' };
function fit(): void {
  const wrap = cv.parentElement!, r0 = wrap.getBoundingClientRect();
  // Phones: the gate sits above the block, not beside it, so the stacks get the width.
  narrow = r0.width < 700; X0 = narrow ? 8 : 150; GROUND_X = X0 + STACKS * SW + 14; W = narrow ? GROUND_X + 78 : 1000;
  if (narrow) wrap.style.height = `${Math.round(r0.width * (H - 40) / W)}px`; else wrap.style.height = '';
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); ctx.setTransform(d, 0, 0, d, 0, 0);
  scale = Math.min(r.width / W, r.height / H); ox = (r.width - W * scale) / 2; oy = Math.max(0, (r.height - H * scale) / 2);
}
addEventListener('resize', () => { fit(); draw(); });
const sx = (s: number) => s === STACKS ? GROUND_X : X0 + s * SW;

function drawBox(b: Box, x: number, y: number, w: number, hl = false): void {
  const c = b.other ? '#4a5560' : b.dead ? '#5c5c5c' : POD_COL[b.pod];
  const shade = b.other || b.dead ? 1 : b.w === 'H' ? 1 : b.w === 'M' ? 0.75 : 0.5;
  ctx.globalAlpha = shade; ctx.fillStyle = c; ctx.fillRect(x, y, w, BH - 4); ctx.globalAlpha = 1;
  if (b.dead) { ctx.strokeStyle = '#888'; ctx.setLineDash([3, 3]); ctx.strokeRect(x + 1, y + 1, w - 2, BH - 6); ctx.setLineDash([]); }
  ctx.fillStyle = '#0f1418'; ctx.font = 'bold 12px system-ui';
  ctx.fillText(b.other ? 'other ship' : b.dead ? 'rolled' : `${b.pod} ${b.w}`, x + 6, y + 17);
  ctx.font = '10px system-ui'; ctx.fillText(b.other ? 'leaves Thu' : b.no.slice(0, 7), x + 6, y + 31);
  if (hl) { ctx.strokeStyle = COL.sel; ctx.lineWidth = 3; ctx.strokeRect(x - 1, y - 1, w + 2, BH - 2); }
}
function draw(): void {
  const r = cv.getBoundingClientRect();
  ctx.clearRect(0, 0, r.width, r.height);
  ctx.save(); ctx.translate(ox, oy); ctx.scale(scale, scale);
  // Ground, stacks, labels.
  ctx.fillStyle = '#1a242b'; ctx.fillRect(0, BASE, W, 40);
  for (let s = 0; s < STACKS; s++) {
    const x = sx(s);
    ctx.strokeStyle = s === selStack ? COL.sel : COL.line; ctx.lineWidth = s === selStack ? 2 : 1;
    ctx.strokeRect(x + 2, BASE - TIERS * BH - 2, SW - 4, TIERS * BH + 2);
    const bad = sim.badness(s);
    ctx.fillStyle = bad ? COL.bad : COL.dim; ctx.font = 'bold 13px system-ui'; ctx.fillText(`${s + 1}`, x + SW / 2 - 4, BASE + 18);
    if (bad && sim.phase !== 'receive') { ctx.font = '10px system-ui'; ctx.fillText(`${bad} buried`, x + 14, BASE + 32); }
    sim.stacks[s].forEach((id, k) => drawBox(sim.boxes[id], x + 6, BASE - (k + 1) * BH + 2, SW - 12, anim?.box === id));
  }
  // The ground slot (only used when the block is full during digging).
  ctx.fillStyle = COL.dim; ctx.font = '11px system-ui'; ctx.fillText('ground', GROUND_X, BASE - 8 - Math.max(1, sim.stacks[STACKS].length) * (BH - 6) - 4);
  sim.stacks[STACKS].forEach((id, k) => drawBox(sim.boxes[id], GROUND_X, BASE - (k + 1) * (BH - 6), 70, anim?.box === id));
  // Gate (left) with the box waiting, crane (right top) when loading.
  const nb = sim.next, gx = narrow ? X0 : 20, gy = narrow ? 62 : 80;
  if (!narrow || sim.phase === 'receive' || sim.phase === 'night') {
    ctx.fillStyle = COL.text; ctx.font = 'bold 15px system-ui'; ctx.fillText('Gate', gx, gy);
    if (nb && sim.phase === 'receive') {
      const bx = narrow ? gx + 50 : gx, by = narrow ? gy - 22 : gy + 12;
      drawBox(nb, bx, by, 100, true);
      ctx.fillStyle = COL.dim; ctx.font = '13px system-ui';
      if (narrow) ctx.fillText(`${sim.queue.length} to come · tap a stack`, bx + 112, gy); else { ctx.fillText(`${sim.queue.length} to come`, gx, gy + 72); ctx.fillText('tap a stack', gx, gy + 88); }
    } else { ctx.fillStyle = COL.dim; ctx.font = '13px system-ui'; ctx.fillText(sim.phase === 'night' ? 'all in · night shift' : 'closed for the Arno', narrow ? gx + 50 : gx, narrow ? gy : gy + 20); }
  }
  ctx.fillStyle = COL.text; ctx.font = 'bold 13px system-ui'; ctx.fillText('Block C', X0, 30);
  ctx.fillStyle = COL.dim; ctx.font = '11px system-ui'; ctx.fillText(narrow ? 'side view: only the top box of a stack can be lifted' : 'side view: the reach stacker can only take the top box of a stack', X0 + 60, 30);
  if (sim.phase === 'load' || sim.phase === 'done') {
    ctx.fillStyle = COL.text; ctx.font = 'bold 13px system-ui'; ctx.fillText(`Arno · loaded ${sim.loaded}`, X0, 56);
    const need = sim.needNow();
    ctx.fillStyle = need >= 0 ? COL.sel : COL.ok; ctx.font = '12px system-ui'; ctx.fillText(need >= 0 ? `crane wants: ${className(need)}` : 'all loaded', X0 + 150, 56);
    if (narrow) { ctx.restore(); return; }
    ctx.fillStyle = sim.rehandles ? COL.bad : COL.dim; ctx.fillText(`rehandles ${sim.rehandles} · crane waited ${Math.round(sim.craneWait / 60)} min`, X0 + 370, 56);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ input
function stackAt(e: MouseEvent): number {
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left - ox) / scale, y = (e.clientY - r.top - oy) / scale;
  if (y < BASE - TIERS * BH - 30 || y > BASE + 40) return -1;
  const s = Math.floor((x - X0) / SW);
  return s >= 0 && s < STACKS ? s : -1;
}
cv.addEventListener('click', (e) => {
  const s = stackAt(e); if (s < 0) { selStack = -1; refresh(); return; }
  if (sim.phase === 'receive') { send({ c: 'place', stack: s }); return; }
  if (sim.phase === 'night') {
    if (selStack < 0) { if (sim.height(s)) selStack = s; refresh(); return; }
    if (s === selStack) { selStack = -1; refresh(); return; }
    const from = selStack; selStack = -1; send({ c: 'move', from, to: s }); return;
  }
});

// ------------------------------------------------------------------ panels
function orderCard(): string {
  const counts = Array(9).fill(0), here = Array(9).fill(0);
  for (const b of sim.boxes) { const r = rank(b); if (r < 99) { counts[r]++; if (b.at >= 0) here[r]++; } }
  const come = sim.toCome();
  const rows = counts.map((n, r) => `<tr><td>${r + 1}</td><td><i class="dot" style="background:${POD_COL[PODS[Math.floor(r / 3)]]}"></i>${className(r)}</td><td>${n}</td><td>${sim.phase === 'receive' ? `${come[r]} to come` : ''}</td></tr>`).join('');
  return `<div class="card"><b>Load order</b> <span class="sb">(the crane takes any box of the class it needs)</span><table class="ord"><tr><th>#</th><th>Class</th><th>Boxes</th><th></th></tr>${rows}</table>
    <p class="hint">The ship calls Rotterdam, then Antwerp, then Hamburg. Hamburg's boxes go lowest, so they load first; heavy before light.</p></div>`;
}
function actionCard(): string {
  if (sim.phase === 'receive') {
    const b = sim.next!;
    return `<div class="card ask"><div class="t">At the gate: ${b.no}</div><p>For <b>${POD_NAME[b.pod]}</b>, <b>${WEIGHT_NAME[b.w]}</b>: loads ${['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'][rank(b)]} of 9 classes.</p>
      <p>Tap a stack on the block to put it there. ${N_EXPORTS - sim.queue.length}/${N_EXPORTS} in.</p>
      <div class="row"><button data-auto>Auto: nearest stack with room</button></div><p class="hint">Auto is the planner's habit: quick, and it doesn't look at what's underneath.</p></div>`;
  }
  if (sim.phase === 'night') {
    return `<div class="card ask"><div class="t">Night shift: housekeeping</div><p>All ${N_EXPORTS} boxes are in. The reach stacker can spare <b>${sim.nightLeft}</b> of ${NIGHT_MOVES} moves tonight to tidy the block before the Arno berths.</p>
      <p>${selStack >= 0 ? `Moving the top box of stack ${selStack + 1}: tap where it goes.` : 'Tap a stack to lift its top box, then tap where it goes.'}</p>
      <p class="sb">Red stack numbers: a box sits on one the crane needs earlier. ${sim.buried()} buried boxes in the block.</p>
      <div class="row"><button class="primary" data-load>Start loading</button></div></div>`;
  }
  const s = sim.score();
  return `<div class="card"><b>${sim.phase === 'done' ? 'Loading done' : 'Loading'}</b> · ${sim.loaded} loaded · ${sim.rehandles} rehandles · crane waited ${s.waitMin} min
    <div class="row">${sim.phase === 'load' ? `<button data-lp>${loadPaused ? '▶ Resume' : '⏸ Pause'}</button><button data-ls="1" class="${loadSpeed === 1 ? 'on' : ''}">Slow</button><button data-ls="2" class="${loadSpeed === 2 ? 'on' : ''}">Normal</button><button data-ls="6" class="${loadSpeed === 6 ? 'on' : ''}">Fast</button><button data-ls="99">Skip</button>` : `<button class="primary" data-debrief>Debrief</button>`}</div></div>`;
}
function radio(): string { return sim.radio.slice(-20).reverse().map((r) => `<div><b>${r.who}</b> <span class="${r.tone === 'ok' ? 'good' : r.tone}">${r.text}</span></div>`).join(''); }
function kpis(): string {
  const s = sim.score();
  return `<span class="kpi"><small>Phase</small><b>${sim.phase === 'receive' ? 'Boxes arriving' : sim.phase === 'night' ? 'Night before' : sim.phase === 'load' ? 'Loading' : 'Done'}</b></span>
    <span class="kpi ${sim.buried() ? 'warn' : 'ok'}"><small>Boxes buried under later ones</small><b>${sim.buried()}</b></span>
    <span class="kpi ${s.rehandles ? 'bad' : ''}"><small>Rehandles</small><b>${s.rehandles}</b></span>
    <span class="kpi"><small>Free slots</small><b>${STACKS * TIERS - sim.stacks.slice(0, STACKS).reduce((a, x) => a + x.length, 0)}</b></span>`;
}
function refresh(): void {
  put($('kpiBar'), kpis());
  put($('act'), actionCard());
  put($('order'), orderCard());
  put($('radio'), radio());
  draw();
}
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.auto !== undefined) { send({ c: 'auto' }); return; }
  if (d.load !== undefined) { send({ c: 'startLoad' }); return; }
  if (d.lp !== undefined) { loadPaused = !loadPaused; refresh(); return; }
  if (d.ls) { const v = Number(d.ls); if (v === 99) { sim.runLoad(); anim = null; } else { loadSpeed = v; loadPaused = false; } refresh(); return; }
  if (d.debrief !== undefined) { debrief(); return; }
  if (d.again) { restart(Number(d.again)); return; }
  if (d.start !== undefined) { $('sheet').hidden = true; return; }
});

// ------------------------------------------------------------------ the loading animation
let last = performance.now(), tick = 0;
function loop(now: number): void {
  const dt = Math.min(0.25, (now - last) / 1000); last = now;
  // Panels skip a redraw while a press or selection is inside them; catch up once it ends.
  tick += dt; if (tick > 0.25) { tick = 0; refresh(); }
  if (sim.phase === 'load' && !loadPaused) {
    animT += dt * loadSpeed;
    if (animT >= 0.6) { animT = 0; anim = sim.loadStep(); refresh(); if ((sim.phase as string) === 'done') { anim = null; setTimeout(debrief, 900); } }
  }
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------------ brief and debrief
function brief(): void {
  $('sheetBox').innerHTML = `<div class="kick">Demo · yard planner</div><h2>Exports for the Arno</h2>
    <p>${N_EXPORTS} export boxes for the Northline Arno arrive at the gate one by one over the days before she berths. You decide where each goes in <b>block C</b>: 9 stacks, 4 high. Two stacks already hold another ship's boxes.</p>
    <p>At loading the crane takes boxes in <b>stowage order</b>: Hamburg first (they go lowest in the ship), then Antwerp, then Rotterdam; heavy before light within each. The reach stacker can only take the top box of a stack. A box the crane needs that sits under boxes it needs later has to be <b>dug out</b>: every box moved off is a rehandle, and rehandles make the crane wait.</p>
    <p>Boxes don't arrive in load order: light ones tend to come early, heavy ones late. Watch for a weight that changes when the box is weighed (VGM) and bookings rolled to next week's ship.</p>
    <h4>What you can do</h4><ul><li><b>Tap a stack</b> to put the box at the gate on it. <b>Auto</b> does what the planner always does: the nearest stack with room.</li><li>The <b>night before</b> she berths you get ${NIGHT_MOVES} housekeeping moves: tap a stack, then where its top box goes.</li><li>Then watch the loading.</li></ul>
    <p class="small">Seed ${seed}: the same seed gives the same boxes in the same order.</p>
    <div class="btns"><button class="primary" data-start>Start</button></div>`;
  $('sheet').hidden = false;
}
function debrief(): void {
  const s = sim.score(), hab = runWith(seed, (x) => nearestStack(x)).score(), rule = runWith(seed, bestStack).score();
  const row = (n: string, x: { total: number; rehandles: number; waitMin: number }) => `<tr><th>${n}</th><td>${x.total}</td><td>${x.rehandles} rehandles · crane waited ${x.waitMin} min</td></tr>`;
  $('sheetBox').innerHTML = `<div class="kick">Loading done</div><h2>Debrief</h2>
    <div class="big">${s.total}</div><p class="small">out of 1000 · grade <span class="gr g${s.grade}">${s.grade}</span></p>
    <table class="res">${row('You', s)}${row('Planner\'s habit', hab)}${row('Yard rule', rule)}</table>
    <p class="small"><b>Planner's habit</b>: the nearest stack with room. <b>Yard rule</b>: put each box on a stack whose boxes are all needed at the same time or later (closest class first), else an empty stack; never bury a box the crane wants sooner. Real terminals group exports this way (by ship, port, weight class).</p>
    <div class="btns"><button class="primary" data-again="${seed}">Replay these boxes</button><button data-again="0">New boxes</button></div>`;
  $('sheet').hidden = false;
}
function restart(sd: number): void {
  seed = sd || 1 + Math.floor(Math.random() * 9999);
  sim = new YardSim(seed); selStack = -1; anim = null; loadPaused = false;
  history.replaceState(null, '', `?seed=${seed}`);
  brief(); refresh();
}

$('build').textContent = BUILD;
$('help').addEventListener('click', brief);
put($('realList'), REALISM.map(([tag, text]) => `<div><span class="tag ${tag}">${tag}</span>${text}</div>`).join(''));
fit(); refresh(); brief();
requestAnimationFrame(loop);
