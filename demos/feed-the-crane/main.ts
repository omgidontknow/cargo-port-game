import { Demo, TUNE, BLOCK_NAMES, LOOP_Y0, LOOP_Y1, LOOP_X0, LOOP_X1, poseOf, smartDispatch, type Tractor, type Vec } from './sim';

const W = 320, H = 252;
const $ = (id: string) => document.getElementById(id)!;
const canvas = $('c') as HTMLCanvasElement, g = canvas.getContext('2d')!;
const C = { water: '#123047', quay: '#394047', yard: '#2b3136', road: '#3d454c', roadEdge: '#4d575f', lane: '#4a535b', tractor: '#f0e442', imp: '#56b4e9', exp: '#e69f00', rs: '#d55e00', crane: '#c8d1d8', craneDark: '#6c7a85', text: '#d9e2ea', dim: '#8796a3' };

let seed = 1;
let d = new Demo(seed);
let sel = -1;
let speed = 1, paused = true, auto = false, acc = 0, last = performance.now();
const turbo = Number(new URLSearchParams(location.search).get('turbo')) || 1; // test hook: ?turbo=20
let scale = 1, flash: { t: number; msg: string } | null = null;

// ------------------------------------------------------------------ layout
function resize(): void {
  const w = canvas.parentElement!.clientWidth;
  const h = Math.min(w * (H / W), window.innerHeight * (window.innerWidth < 640 ? 0.42 : 0.62));
  const dpr = window.devicePixelRatio || 1;
  canvas.style.height = `${h}px`;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  scale = Math.min(w / W, h / H) * dpr;
}
window.addEventListener('resize', resize);

function toWorld(e: PointerEvent): Vec {
  const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  const ox = (canvas.width - W * scale) / 2, oy = (canvas.height - H * scale) / 2;
  return { x: ((e.clientX - r.left) * dpr - ox) / scale, y: ((e.clientY - r.top) * dpr - oy) / scale };
}

// ------------------------------------------------------------------ input
canvas.addEventListener('pointerdown', (e) => {
  const p = toWorld(e);
  // Tractor under the finger (generous: about a body length).
  let best = -1, bd = 14;
  for (const tr of d.tractors) {
    const q = poseOf(d, tr), cx = q.p.x - Math.cos(q.h) * 6, cy = q.p.y - Math.sin(q.h) * 6;
    const dd = Math.hypot(cx - p.x, cy - p.y);
    if (dd < bd) { bd = dd; best = tr.id; }
  }
  if (best >= 0) { select(best); return; }
  for (const c of d.cranes) if (Math.abs(p.x - c.x) < 22 && p.y < LOOP_Y0 - 4) { tapCrane(c.id); return; }
  if (p.y > LOOP_Y1 + 6) { for (const b of d.blocks) if (Math.abs(p.x - b.x) < 42) { tapBlock(b.id); return; } }
  if (p.x < LOOP_X0 - 4 && p.y > LOOP_Y0) { tapPool(); return; }
  sel = -1; ui();
});
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (e.key >= '1' && e.key <= '9') { if (Number(e.key) <= d.tractors.length) select(Number(e.key) - 1); }
  else if (k === 'q') tapCrane(0);
  else if (k === 'w') tapCrane(1);
  else if (k === 'a') tapBlock(0);
  else if (k === 's') tapBlock(1);
  else if (k === 'd') tapBlock(2);
  else if (k === 'p') tapPool();
  else if (e.key === ' ') { e.preventDefault(); togglePause(); }
  else if (e.key === 'Escape') { sel = -1; ui(); }
});
function select(id: number): void { sel = sel === id ? -1 : id; ui(); }
/** After an order, pick the tractor that has waited longest for one, so the next order is one tap. */
function afterOrder(): void {
  const w = d.tractors.filter((t) => d.waiting(t) && t.idleSince >= 0).sort((a, b) => a.idleSince - b.idleSince);
  sel = w.length ? w[0].id : -1; ui();
}
function tapCrane(cid: number): void {
  if (sel < 0) { toast('Pick a tractor first (tap it, or its button below).'); return; }
  const tr = d.tractors[sel];
  if (tr.job && tr.next === cid) { d.cancelNext(tr.id); toast(`${tr.name}: next job cancelled.`); sel = -1; ui(); return; }
  const busy = !!tr.job;
  const err = d.assign(sel, cid);
  if (err) { toast(err); ui(); return; }
  toast(busy ? `${tr.name} will go to ${d.cranes[cid].name} when it's free.` : `${tr.name} → ${d.cranes[cid].name}`);
  afterOrder();
}
function tapBlock(b: number): void {
  if (sel < 0) { toast('Pick a tractor with an import first.'); return; }
  const tr = d.tractors[sel], err = d.sendTo(sel, b);
  if (err) { toast(err); ui(); return; }
  toast(`${tr.name}: import → Block ${BLOCK_NAMES[b]}`);
  afterOrder();
}
function tapPool(): void {
  if (sel < 0) { toast('Pick a tractor first.'); return; }
  const tr = d.tractors[sel], err = d.park(sel);
  if (err) { toast(err); ui(); return; }
  toast(`${tr.name} → pool`);
  afterOrder();
}
function toast(msg: string): void { flash = { t: performance.now(), msg }; }
function togglePause(): void { if (d.over) return; paused = !paused; ui(); }
$('pause').onclick = togglePause;
$('speed').onclick = () => { speed = speed === 1 ? 2 : 1; ui(); };

// ------------------------------------------------------------------ text helpers
const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
function doing(tr: Tractor): string {
  const j = tr.job;
  const w = tr.idleSince >= 0 ? ` ${Math.floor(d.t - tr.idleSince)} s` : '';
  if (d.needsBlock(tr)) return `<b class="late">import: which block?${w}</b>`;
  if (!j) {
    if (tr.stand?.k === 'pool' && tr.mode === 'bay') return 'in the pool';
    if (tr.target?.k === 'pool') return '→ pool';
    const at = tr.stand?.k === 'crane' ? d.cranes[tr.stand.i].name : tr.stand ? `Block ${BLOCK_NAMES[tr.stand.i]}` : '';
    return `<b class="late">needs orders · ${at}${w}</b>`;
  }
  const c = d.cranes[j.crane].name, b = BLOCK_NAMES[j.block];
  if (j.kind === 'DSCH') return j.leg === 0 ? `→ ${c} for a box` : `box → Block ${b}`;
  return j.leg === 0 ? `→ Block ${b} for ${c}'s box` : `box → ${c}`;
}

// ------------------------------------------------------------------ panels
let lastPanel = '';
function ui(): void {
  $('pause').textContent = paused ? '▶ Play' : 'Pause';
  $('speed').textContent = `×${speed}`;
  const chips = d.tractors.map((tr) => {
    const nx = tr.next >= 0 ? `<span class="nx">next: ${d.cranes[tr.next].name}${d.dualAt(tr, d.cranes[tr.next]) ? ' ↻' : ''}</span>` : '';
    return `<button class="chip ${sel === tr.id ? 'sel' : ''} ${d.waiting(tr) ? 'idle' : ''}" data-tr="${tr.id}"><span class="nm">${tr.name}</span><span class="st">${doing(tr)}</span>${nx}</button>`;
  }).join('');
  const sp0 = sel >= 0 ? d.tractors[sel] : null, long = d.longCrane();
  const cranes = d.cranes.map((c) => {
    const done = c.moves.filter((m) => m.done).length;
    const coming = d.tractors.filter((t) => (t.job?.crane === c.id && d.unservedPub(c, t)) || t.next === c.id).length;
    const sl = Math.round(d.slack(c));
    const left = c.moves.length - done;
    const slack = d.over && c.phase !== 'done' ? `<span class="late">sailed ${left} short</span>` : c.phase === 'done' ? `<span class="ok">done ✓ ${sl} s early</span>` : sl >= 0 ? `<span class="${sl < 20 ? 'tight' : 'ok'}">${sl} s spare</span>` : `<span class="late">${-sl} s late</span>`;
    const wait = c.phase === 'ready' && c.waitNow > 1 ? ` · <b class="late">waiting ${Math.floor(c.waitNow)} s</b>` : c.phase === 'off' ? ` · starts in ${Math.ceil(c.startAt - d.t)} s` : '';
    // The crane's next moves: D = needs an empty tractor, A/B/C = needs an export from that block. Taken ones dimmed.
    const seq = c.moves.slice(c.k, c.k + 6).map((x) => `<i class="mv ${x.kind === 'DSCH' ? 'd' : 'l'} ${x.tractor >= 0 ? 'taken' : ''}">${x.kind === 'DSCH' ? '▲' : BLOCK_NAMES[x.block]}</i>`).join('');
    const dual = sp0 && c.phase !== 'done' ? d.dualAt(sp0, c) : null;
    const hint = sp0 && c.phase !== 'done' && !d.needsBlock(sp0) ? `<div class="hint ${dual ? 'dual' : ''}">${dual === 'block' ? `↻ its export is right there: no empty run` : dual === 'crane' ? `↻ takes an import straight back: no empty run` : 'one leg empty'}</div>` : '';
    return `<button class="crane ${c.phase === 'ready' && c.waitNow > 1 ? 'waiting' : ''} ${sel >= 0 ? 'target' : ''} ${dual ? 'dualok' : ''}" data-cr="${c.id}"><span class="nm">${c.name}</span>${long === c && c.phase !== 'done' ? ' <span class="long">⚑ long crane</span>' : ''} <span class="st">${done}/${c.moves.length} · ${slack} · ${coming} coming${wait}</span><div class="seq">${seq}</div>${hint}<div class="bar"><i style="width:${(100 * done) / c.moves.length}%"></i></div></button>`;
  }).join('');
  const radio = d.radio.slice(-4).reverse().map((r) => `<div class="${r.level}"><span class="t">${mmss(r.t)}</span><span class="who">${r.who}</span>${r.msg}</div>`).join('');
  const nb = sp0 ? d.needsBlock(sp0) : false;
  const blocks = [...d.blocks].sort((a, b) => a.x - b.x).map((b) => {
    const q = b.lane.filter((x) => x >= 0).length, ex = d.exportsAt(b.id), br = d.broken(b);
    return `<button class="blk ${nb ? 'target' : ''} ${nb && ex > 0 && !br ? 'dualok' : ''}" data-bl="${b.id}"><span class="nm">Block ${BLOCK_NAMES[b.id]}</span><span class="st">${br ? '<b class="late">machine down</b>' : `lane ${q}/3`}${ex ? ` · ${ex} exp${nb && !br ? ' ↻' : ''}` : ''}</span></button>`;
  }).join('') + `<button class="blk pool ${sp0 && !sp0.job && sp0.stand?.k !== 'pool' ? 'target' : ''}" data-pool="1"><span class="nm">Pool</span><span class="st">park</span></button>`;
  // Patch buttons in place: rebuilding them mid-tap would swallow the click.
  patch($('chips'), chips); patch($('cranes'), cranes); patch($('blocks'), blocks);
  if (radio !== lastPanel) { lastPanel = radio; $('radio').innerHTML = radio; }
  $('clock').textContent = mmss(TUNE.length - d.t);
  $('moves').textContent = `${d.movesDone()}/${d.movesTotal()}`;
  const sp = sel >= 0 ? d.tractors[sel] : null;
  const fl = flash && performance.now() - flash.t < 2600 ? flash.msg : '';
  $('prompt').textContent = sp ? (d.needsBlock(sp) ? `${sp.name} has an import: tap a block` : sp.job ? `${sp.name} is busy: tap a crane for its next job` : `${sp.name}: tap a crane (or the pool)`) : fl;
}
$('chips').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('[data-tr]') as HTMLElement | null; if (b) select(Number(b.dataset.tr)); });
$('blocks').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('[data-bl],[data-pool]') as HTMLElement | null; if (!b) return; if (b.dataset.pool) tapPool(); else tapBlock(Number(b.dataset.bl)); });
$('cranes').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('[data-cr]') as HTMLElement | null; if (b) tapCrane(Number(b.dataset.cr)); });

const tmpl = document.createElement('div');
function patch(host: HTMLElement, html: string): void {
  tmpl.innerHTML = html;
  const want = [...tmpl.children] as HTMLElement[];
  if (host.children.length !== want.length) { host.innerHTML = html; return; }
  want.forEach((w, i) => {
    const el = host.children[i] as HTMLElement;
    if (el.className !== w.className) el.className = w.className;
    if (el.innerHTML !== w.innerHTML) el.innerHTML = w.innerHTML;
  });
}

// ------------------------------------------------------------------ drawing
function draw(): void {
  const dpr = window.devicePixelRatio || 1;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#20262a'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.setTransform(scale, 0, 0, scale, (canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2);
  const now = d.t;
  // ground
  g.fillStyle = C.water; g.fillRect(-40, -40, W + 80, 60);
  g.fillStyle = C.quay; g.fillRect(-40, 20, W + 80, LOOP_Y0 + 12 - 20);
  g.fillStyle = C.yard; g.fillRect(-40, LOOP_Y0 + 12, W + 80, H);
  g.fillStyle = '#8a9299'; g.fillRect(-40, 19.4, W + 80, 1.2); // quay edge
  // ship
  g.fillStyle = '#5b2f2f'; roundRect(55, 2, 225, 16, 3); g.fill();
  g.fillStyle = '#ece6da'; g.fillRect(262, 4, 12, 12);
  for (const c of d.cranes) {
    const dsLeft = c.moves.filter((m) => m.kind === 'DSCH' && !m.done).length, ld = c.moves.filter((m) => m.kind === 'LOAD' && m.done).length;
    const n = c.moves.length, cols = Math.ceil(n / 2), w = 44 / cols;
    for (let i = 0; i < n; i++) {
      const col = i < dsLeft ? C.imp : i < dsLeft + ld ? C.exp : null;
      if (!col) continue;
      g.fillStyle = col; g.fillRect(c.x - 22 + (i % cols) * w, 4 + Math.floor(i / cols) * 6.5, w - 1, 5.5);
    }
  }
  // crane rails
  g.fillStyle = '#596670'; g.fillRect(-40, 24, W + 80, 0.8); g.fillRect(-40, 54, W + 80, 0.8);
  drawRoad();
  drawBlocks();
  // tractors (under the cranes)
  for (const tr of d.tractors) drawTractor(tr);
  for (const c of d.cranes) drawCrane(c, now);
  // labels
  g.fillStyle = C.dim; g.font = '5px system-ui'; g.textAlign = 'center';
  g.fillText('POOL', LOOP_X0 - 24, LOOP_Y1 - 150);
  drawLegend();
  void dpr;
}

function drawLegend(): void {
  const cx = (LOOP_X0 + LOOP_X1) / 2, cy = (LOOP_Y0 + LOOP_Y1) / 2;
  g.textAlign = 'center';
  g.fillStyle = 'rgba(217,226,234,0.16)'; g.font = 'bold 11px system-ui'; g.fillText('COLDHARBOUR', cx, cy - 14);
  g.font = '5.5px system-ui'; g.fillStyle = 'rgba(217,226,234,0.45)'; g.fillText('one-way loop · clockwise', cx, cy - 5);
  const items: [string, string][] = [[C.imp, 'import box (ship → yard)'], [C.exp, 'export box (yard → ship)']];
  items.forEach(([col, txt], i) => {
    const y = cy + 6 + i * 9;
    g.fillStyle = col; g.fillRect(cx - 42, y - 3.5, 8, 4.5);
    g.fillStyle = 'rgba(217,226,234,0.6)'; g.textAlign = 'left'; g.fillText(txt, cx - 31, y + 0.5); g.textAlign = 'center';
  });
}

function roundRect(x: number, y: number, w: number, h: number, r: number): void { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

function drawRoad(): void {
  const P = d.path;
  g.lineJoin = 'round';
  g.strokeStyle = C.roadEdge; g.lineWidth = 11; g.beginPath(); P.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
  g.strokeStyle = C.road; g.lineWidth = 9.6; g.stroke();
  // direction arrows
  g.fillStyle = 'rgba(255,255,255,0.18)';
  for (let s = 20; s < P.L; s += 55) {
    const a = P.at(s); g.save(); g.translate(a.p.x, a.p.y); g.rotate(a.h);
    g.beginPath(); g.moveTo(3, 0); g.lineTo(-2, -2.2); g.lineTo(-2, 2.2); g.closePath(); g.fill(); g.restore();
  }
  // lanes and ramps
  for (const st of d.allStands()) {
    const a = P.at(st.entryS).p, b = P.at(st.exitS).p;
    g.strokeStyle = C.lane; g.lineWidth = 6;
    if (st.ref.k === 'pool') {
      const q = st.slots[0];
      g.lineWidth = 4.5; g.strokeStyle = 'rgba(74,83,91,0.75)';
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(q.x + 2, q.y); g.lineTo(b.x, b.y); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 0.4; g.strokeRect(q.x - 14, q.y - 3.2, 15, 6.4);
      continue;
    }
    const first = st.slots[st.slots.length - 1], front = st.slots[0];
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(first.x, first.y); g.lineTo(front.x, front.y); g.lineTo(b.x, b.y); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 0.4;
    for (const q of st.slots) g.strokeRect(Math.min(q.x, q.x + Math.cos(st.h) * -13) - 0.5, q.y - 3.2, 14, 6.4);
  }
}

function drawBlocks(): void {
  for (const b of d.blocks) {
    const x0 = b.x - 38, y0 = LOOP_Y1 + 26;
    // stacks of containers
    const n = 16;
    for (let i = 0; i < n; i++) for (let r = 0; r < 3; r++) {
      const full = ((i * 7 + r * 3 + b.id * 5) % 10) / 10 < b.fill;
      g.fillStyle = full ? ((i + r + b.id) % 3 === 0 ? C.exp : (i + r) % 4 === 0 ? '#c9a227' : C.imp) : 'rgba(255,255,255,0.06)';
      g.fillRect(x0 + i * 4.8, y0 + r * 6.5, 4.3, 5.8);
    }
    const broken = d.broken(b);
    // reach stacker / RTG at the front of the lane
    const mx = b.x - 17, my = LOOP_Y1 + 24;
    g.fillStyle = broken ? '#7a2b20' : C.rs; g.fillRect(mx - 4, my - 2, 8, 6);
    g.strokeStyle = broken ? '#e0603a' : '#f08a40'; g.lineWidth = 1; g.beginPath(); g.moveTo(mx, my + 1); g.lineTo(mx + (b.serving >= 0 ? -1 : 3), my - 8); g.stroke();
    g.fillStyle = C.text; g.font = 'bold 6px system-ui'; g.textAlign = 'center';
    g.fillText(b.name, b.x, y0 + 26);
    if (broken) {
      const left = Math.ceil(TUNE.breakTo - d.t);
      g.fillStyle = '#e0603a'; g.font = 'bold 5.5px system-ui'; g.fillText(`FAULT · ${left}s`, b.x + 14, my - 6);
    } else if (b.serving >= 0) {
      const f = 1 - b.busy / (d.tractors[b.serving].load ? TUNE.blockDrop : TUNE.blockPick);
      g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(mx - 6, my + 5.5, 12, 1.4);
      g.fillStyle = C.rs; g.fillRect(mx - 6, my + 5.5, 12 * Math.max(0, Math.min(1, f)), 1.4);
    }
  }
}

function drawCrane(c: typeof d.cranes[number], now: number): void {
  const x = c.x;
  // trolley: over the ship while getting the next box, over the lane when ready, lowering on handover
  let ty = 46;
  if (c.phase === 'prep') { const f = 1 - c.t / TUNE.cranePrep; ty = 10 + 36 * (f < 0.5 ? 0 : (f - 0.5) * 2); }
  else if (c.phase === 'off' || c.phase === 'done') ty = 30;
  const m = c.moves[c.k];
  // portal
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - 11 + 2, 24 + 2, 22, 31);
  g.fillStyle = C.craneDark; g.fillRect(x - 11, 23, 22, 2); g.fillRect(x - 11, 53, 22, 2); g.fillRect(x - 11, 23, 2, 32); g.fillRect(x + 9, 23, 2, 32);
  // boom over the water
  g.fillStyle = C.crane; g.fillRect(x - 1.6, -40, 3.2, 96);
  // trolley + spreader (+ box)
  g.fillStyle = '#2a3238'; g.fillRect(x - 3.5, ty - 2.5, 7, 5);
  const carrying = (m && m.kind === 'DSCH' && (c.phase === 'ready' || (c.phase === 'prep' && ty > 12))) || (c.phase === 'hand' && m?.kind === 'DSCH');
  if (carrying) { g.fillStyle = C.imp; g.fillRect(x - 6, ty - 1.4, 12, 2.8); }
  // wait warning
  const waiting = c.phase === 'ready' && c.waitNow > 1;
  if (waiting) {
    const pulse = 0.5 + 0.5 * Math.sin(now * 6);
    g.strokeStyle = `rgba(224,96,58,${0.5 + 0.5 * pulse})`; g.lineWidth = 1.4;
    g.beginPath(); g.arc(x, 39, 17 + pulse * 1.5, 0, Math.PI * 2); g.stroke();
  }
  g.font = 'bold 6px system-ui'; g.textAlign = 'center';
  g.fillStyle = 'rgba(15,20,24,0.8)'; g.fillRect(x - 15, 56, 30, 8);
  g.fillStyle = waiting ? '#ff9a7a' : C.text;
  g.fillText(waiting ? `${c.name} · ${Math.floor(c.waitNow)}s` : c.name, x, 62);
  const dual = sel >= 0 && c.phase !== 'done' && d.dualAt(d.tractors[sel], c);
  if (sel >= 0 && !d.over) { g.strokeStyle = dual ? 'rgba(123,216,143,0.95)' : 'rgba(240,228,66,0.7)'; g.lineWidth = 0.8; g.setLineDash([2, 1.5]); g.strokeRect(x - 20, 21, 40, 36); g.setLineDash([]); }
}

function drawTractor(tr: Tractor): void {
  // Body points along the road (the original game's look): front, mid, back.
  let pts: Vec[];
  if (tr.mode === 'loop') pts = [0, 6.5, 13].map((k) => d.path.at(tr.s - k).p);
  else { const q = poseOf(d, tr), c = Math.cos(q.h), s = Math.sin(q.h); pts = [0, 6.5, 13].map((k) => ({ x: q.p.x - c * k, y: q.p.y - s * k })); }
  const [f, mid, b] = pts;
  if (sel === tr.id) { g.strokeStyle = 'rgba(240,228,66,0.55)'; g.lineWidth = 8; g.lineCap = 'round'; poly([b, mid, f]); g.stroke(); g.lineCap = 'butt'; }
  g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 4.6; g.save(); g.translate(0.6, 0.6); poly([b, mid, f]); g.stroke(); g.restore();
  g.strokeStyle = '#9aa5ad'; g.lineWidth = 4.2; poly([b, mid, f]); g.stroke();
  g.strokeStyle = '#6b767e'; g.lineWidth = 2.6; poly([b, mid, f]); g.stroke();
  if (tr.load) { g.strokeStyle = tr.load.kind === 'DSCH' ? C.imp : C.exp; g.lineWidth = 4.2; poly([b, d2(mid, f, 0.5)]); g.stroke(); }
  const h = Math.atan2(f.y - mid.y, f.x - mid.x);
  g.save(); g.translate(f.x, f.y); g.rotate(h);
  g.fillStyle = C.tractor; g.fillRect(-4, -2.5, 4.2, 5);
  g.fillStyle = '#222'; g.fillRect(-1.2, -1.9, 0.8, 3.8);
  g.restore();
  g.fillStyle = sel === tr.id ? '#f0e442' : '#fff'; g.font = 'bold 5px system-ui'; g.textAlign = 'center';
  g.fillText(tr.name + (tr.next >= 0 ? '+' : ''), mid.x, mid.y - 4.5);
  if (d.waiting(tr) && tr.idleSince >= 0 && !d.over) {
    // Waiting for orders: a pulsing red badge that grows more urgent with time.
    const w = d.t - tr.idleSince, pulse = 0.5 + 0.5 * Math.sin(d.t * (w > 4 ? 10 : 5));
    g.fillStyle = `rgba(224,72,50,${0.65 + 0.35 * pulse})`;
    g.beginPath(); g.arc(mid.x + 7, mid.y - 7, 3.6 + pulse * 0.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 5px system-ui'; g.fillText(d.needsBlock(tr) ? '?' : '!', mid.x + 7, mid.y - 5.3);
  }
}
function d2(a: Vec, b: Vec, f: number): Vec { return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }; }
function poly(p: Vec[]): void { g.beginPath(); g.moveTo(p[0].x, p[0].y); for (let i = 1; i < p.length; i++) g.lineTo(p[i].x, p[i].y); }

// ------------------------------------------------------------------ sheets
const sheet = $('sheet'), card = $('card');
function brief(): void {
  card.innerHTML = `<div class="kick">Stack Overflow · fun test v3</div><h2>Feed the crane</h2>
    <p>Two quay cranes are working a ship and ${TUNE.tractors} tractors are waiting on <b>you</b>. Every tractor stops when its job's done and waits for orders, right where it is. The ship sails at ${mmss(TUNE.length)}.</p>
    <ul>
      <li><b>Tap a tractor, then where it goes.</b> After each order the next tractor that's waiting is picked for you.</li>
      <li><b>Empty tractor → a crane.</b> ▲ on a crane means it needs an empty tractor for an import. A/B/C means it needs an export, fetched from that block.</li>
      <li><b>Import on → a block.</b> Until you choose, it sits under the crane and the crane can't lift the next box.</li>
      <li>A tractor waiting in a lane <b>blocks everyone behind it</b>. If there's nothing for it to do, send it to the <b>pool</b>.</li>
      <li><b>↻ Dual cycle</b>: drop an import where an export is waiting, then send that tractor to the crane that wants it. No empty run.</li>
    </ul>
    <p>🥇 by ${mmss(TUNE.gold)} · 🥈 by ${mmss(TUNE.silver)} · 🥉 before it sails.</p>
    <p class="small">Keys: 1–${TUNE.tractors} tractors, Q/W cranes, A/S/D blocks A/B/C, P pool, Space pause.</p>
    <div class="btns"><button class="primary" id="go">Start</button></div>`;
  sheet.hidden = false;
  $('go').onclick = () => { sheet.hidden = true; paused = false; ui(); };
}
const BEST_KEY = 'so.demo.feed.best';
function results(): void {
  paused = true;
  const finished = d.cranes.every((c) => c.phase === 'done');
  const fin = finished ? Math.max(...d.cranes.map((c) => c.doneAt)) : -1;
  const medal = !finished ? '' : fin <= TUNE.gold ? '🥇' : fin <= TUNE.silver ? '🥈' : '🥉';
  const idle = d.tractors.reduce((s, t) => s + t.idleTotal + (t.idleSince >= 0 && t.stand?.k !== 'pool' ? d.t - t.idleSince : 0), 0);
  const worst = [...d.tractors].sort((a, b) => b.idleTotal - a.idleTotal)[0];
  let best = Number(localStorage.getItem(BEST_KEY) || 0) || 0, nb = false;
  if (!auto && finished && (!best || fin < best)) { best = fin; nb = true; localStorage.setItem(BEST_KEY, String(fin)); }
  card.innerHTML = `<div class="kick">${auto ? 'Robot run (instant reactions)' : 'Shift over'}</div><h2>${finished ? `${medal} Ship finished at ${mmss(fin)}` : `The ship sailed ${d.movesTotal() - d.movesDone()} moves short`}</h2>
    <table class="res">
      <tr><th>Moves</th><td>${d.movesDone()}/${d.movesTotal()}</td></tr>
      <tr><th>Crane idle (STS1 · STS2)</th><td>${d.cranes.map((c) => `${Math.round(c.waitTotal)} s`).join(' · ')}</td></tr>
      <tr><th>Tractors waiting for orders</th><td>${Math.round(idle)} s in total${worst && worst.idleTotal > 5 ? ` (most: ${worst.name}, ${Math.round(worst.idleTotal)} s)` : ''}</td></tr>
      <tr><th>Dual cycles</th><td>${d.tractors.reduce((s, t) => s + t.duals, 0)}</td></tr>
      <tr><th>Medals</th><td>🥇 ${mmss(TUNE.gold)} · 🥈 ${mmss(TUNE.silver)} · 🥉 ${mmss(TUNE.length)}</td></tr>
      ${best ? `<tr><th>Your best</th><td>${mmss(best)}${nb ? ' · new best!' : ''}</td></tr>` : ''}
    </table>
    <div class="btns"><button class="primary" id="again">Try again (same shift)</button><button id="newshift">New shift</button><button id="watch">Watch a robot play</button></div>`;
  sheet.hidden = false;
  $('again').onclick = () => restart(seed, false);
  $('newshift').onclick = () => restart(seed + 1, false);
  $('watch').onclick = () => restart(seed, true);
}
function restart(s: number, watch: boolean): void {
  seed = s; d = new Demo(seed); sel = -1; auto = watch; lastPanel = ''; sheet.hidden = true; paused = false; speed = watch ? 2 : 1; ui();
}

// ------------------------------------------------------------------ loop
let shownEnd = false;
function frame(nowMs: number): void {
  const dt = Math.min(0.1, (nowMs - last) / 1000); last = nowMs;
  if (!paused && !d.over) {
    acc += dt * speed * turbo;
    while (acc >= TUNE.dt) { if (auto) smartDispatch(d); d.step(); acc -= TUNE.dt; if (d.over) break; }
    shownEnd = false;
  }
  if (d.over && !shownEnd) { shownEnd = true; ui(); results(); }
  draw();
  ui();
  requestAnimationFrame(frame);
}
resize();
ui();
brief();
requestAnimationFrame(frame);
