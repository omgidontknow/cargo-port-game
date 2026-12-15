/**
 * Crane-seat demo: page, drawing and input. The sim (sim.ts) is headless; this file only reads it and sends
 * commands. Branch preview only.
 */
import { BaySim, cellPt, clockB, DECK_ROWS, HOLD_ROWS, DECK_TIERS, HOLD_TIERS, LANES, APRON_X, Z_SAFE, HOIST, TROLLEY, TARGET, START, REALISM, type Box, type Target, type Cmd } from './sim';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), g = cv.getContext('2d')!;
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1 + Math.floor(Math.random() * 9999);
let sim = new BaySim(seed);
let speed = 25, paused = true, autoPause = true, started = false, callPause = false, acc = 0, ended = false;
let hadPrompt = false;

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
function put(el: HTMLElement, html: string): void { const e = el as HTMLElement & { _h?: string }; if (e._h !== html && !held(el)) { el.innerHTML = html; e._h = html; } }

// ------------------------------------------------------------------ commands
let toastT = 0;
function toast(text: string): void { if (!text) return; $('toast').textContent = text; toastT = performance.now() + 2600; }
function send(cmd: Cmd): void {
  const msg = sim.command(cmd);
  toast(msg);
  // Answering the call carries on a game the call paused.
  if (cmd.c === 'choose' && msg && callPause && paused && !sim.prompt) { paused = false; callPause = false; }
  refresh(true);
}

// ------------------------------------------------------------------ view
let view = { s: 1, ox: 0, oy: 0 };
function fit(): void {
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); g.setTransform(d, 0, 0, d, 0, 0);
  const W = r.width, H = r.height;
  const [x0, x1, z0, z1] = [-1, 57, -15, 34]; // world: metres across the quay (x) and height (z, up)
  const s = Math.min(W / (x1 - x0), H / (z1 - z0));
  view = { s, ox: (W - s * (x1 - x0)) / 2 - x0 * s, oy: (H - s * (z1 - z0)) / 2 + z1 * s };
}
addEventListener('resize', () => { fit(); refresh(true); });
const X = (x: number) => view.ox + x * view.s;
const Z = (z: number) => view.oy - z * view.s;
function rr(x: number, y: number, w: number, h: number, r: number): void { g.beginPath(); g.roundRect(x, y, w, h, r); }

function targetRect(tg: Target): { x: number; y: number; w: number; h: number } | null {
  const s = view.s;
  if (tg.k === 'cell') { const p = cellPt(tg.s); return { x: X(p.x - 1.25), y: Z(p.z + 2.5), w: 2.5 * s, h: 2.5 * s }; }
  if (tg.k === 'apron') return { x: X(APRON_X - 3), y: Z(3.2), w: 6 * s, h: 3.2 * s };
  if (tg.k === 'bay12') return { x: X(0.5), y: Z(32), w: 15 * s, h: 5 * s };
  if (tg.k === 'wait') return { x: X(38), y: Z(14.5), w: 16 * s, h: 3.4 * s };
  if (tg.k === 'tractor') { const t = sim.tractors[tg.id]; return t.lane < 0 ? null : { x: X(LANES[t.lane] - 2), y: Z(5.5), w: 4 * s, h: 5.5 * s }; }
  return null;
}
cv.addEventListener('click', (e) => {
  if (!sim.prompt) return;
  const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  for (const tg of sim.prompt.targets) {
    const b = targetRect(tg);
    if (b && px >= b.x - 6 && px <= b.x + b.w + 6 && py >= b.y - 6 && py <= b.y + b.h + 6) { send({ c: 'choose', tg }); return; }
  }
});

function drawBox(x: number, z: number, box: Box, hi = false): void {
  const k = view.s;
  const col = box.pod === 'SAL' ? '#cc79a7' : box.out ? '#3d8fc4' : box === sim.lateBox ? '#e0603a' : '#d18a12';
  g.fillStyle = col; g.fillRect(X(x - 1.2), Z(z + 2.45), 2.4 * k, 2.4 * k);
  g.strokeStyle = hi ? '#f0e442' : 'rgba(0,0,0,.35)'; g.lineWidth = hi ? 2 : 1; g.strokeRect(X(x - 1.2), Z(z + 2.45), 2.4 * k, 2.4 * k);
  if (k > 6) { g.fillStyle = 'rgba(0,0,0,.72)'; g.font = `bold ${Math.max(8, 0.85 * k)}px system-ui`; g.textAlign = 'center'; g.fillText(box.pod === 'SAL' ? 'SAL' : box.out ? '' : box.id, X(x), Z(z + 0.95)); }
}
/** Where the spreader is: empty leg (up, across, down), lock, up, (gantry), across, down, unlock. */
function spreader(): { x: number; z: number; gantry: boolean; loaded: boolean } {
  const m = sim.move;
  if (!m) return { ...sim.sp, gantry: false, loaded: false };
  let t = m.t;
  const seg = (d: number) => { const k = Math.min(1, t / Math.max(0.01, d)); t -= d; return k; };
  const up0 = (Z_SAFE - m.pre.z) / HOIST, ac0 = Math.abs(m.from.x - m.pre.x) / TROLLEY, dn0 = (Z_SAFE - m.from.z) / HOIST;
  let k = seg(up0); if (t < 0) return { x: m.pre.x, z: m.pre.z + (Z_SAFE - m.pre.z) * k, gantry: false, loaded: false };
  k = seg(ac0); if (t < 0) return { x: m.pre.x + (m.from.x - m.pre.x) * k, z: Z_SAFE, gantry: false, loaded: false };
  k = seg(dn0); if (t < 0) return { x: m.from.x, z: Z_SAFE - (Z_SAFE - m.from.z) * k, gantry: false, loaded: false };
  seg(m.lock); if (t < 0) return { x: m.from.x, z: m.from.z, gantry: false, loaded: true };
  k = seg(dn0); if (t < 0) return { x: m.from.x, z: m.from.z + (Z_SAFE - m.from.z) * k, gantry: false, loaded: true };
  seg(m.gantry); if (t < 0) return { x: m.from.x, z: Z_SAFE, gantry: true, loaded: true };
  k = seg(Math.abs(m.to.x - m.from.x) / TROLLEY); if (t < 0) return { x: m.from.x + (m.to.x - m.from.x) * k, z: Z_SAFE, gantry: false, loaded: true };
  k = seg((Z_SAFE - m.to.z) / HOIST); if (t < 0) return { x: m.to.x, z: Z_SAFE - (Z_SAFE - m.to.z) * k, gantry: false, loaded: true };
  return { x: m.to.x, z: m.to.z, gantry: false, loaded: true };
}

function draw(now: number): void {
  const W = cv.clientWidth, H = cv.clientHeight, k = view.s, b = sim;
  const sky = g.createLinearGradient(0, 0, 0, Z(0)); sky.addColorStop(0, '#0e1820'); sky.addColorStop(1, '#1a2832');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.fillStyle = '#123247'; g.fillRect(0, Z(-1), X(31), H); // water
  g.fillStyle = '#3a4248'; g.fillRect(X(31), Z(0), W, H); // quay
  g.fillStyle = '#4a535a'; g.fillRect(X(31), Z(0), W, 2);
  // Hull, seen end-on.
  g.fillStyle = '#6b2d2a'; g.beginPath();
  g.moveTo(X(9.2), Z(0.4)); g.lineTo(X(9.2), Z(-9)); g.quadraticCurveTo(X(10), Z(-13.4), X(14), Z(-13.4)); g.lineTo(X(26), Z(-13.4));
  g.quadraticCurveTo(X(30), Z(-13.4), X(30.8), Z(-9)); g.lineTo(X(30.8), Z(0.4)); g.closePath(); g.fill();
  g.fillStyle = '#1d2226'; g.fillRect(X(11.9), Z(-0.2), 16.2 * k, 10.6 * k); // hold
  if (b.hatch === 'closed') { g.fillStyle = '#59636a'; g.fillRect(X(11.4), Z(0.8), 17.2 * k, 1 * k); }
  const lb = b.lateBox && !b.lateBox.out ? b.lateBox : null;
  const cell = (kk: 'deck' | 'hold', r: number, t: number, box: Box | null) => {
    const p = cellPt({ k: kk, r, t });
    const plan = b.plan.get(`${kk}:${r}:${t}`);
    if (box) { drawBox(p.x, p.z, box); return; }
    if (!plan) return;
    g.strokeStyle = 'rgba(209,138,18,.4)'; g.lineWidth = 1; g.setLineDash([3, 3]); g.strokeRect(X(p.x - 1.2), Z(p.z + 2.45), 2.4 * k, 2.45 * k); g.setLineDash([]);
    g.fillStyle = 'rgba(209,138,18,.6)'; g.font = `${Math.max(8, 1.0 * k)}px system-ui`; g.textAlign = 'center'; g.fillText(plan, X(p.x), Z(p.z + 0.9));
  };
  for (let r = 0; r < HOLD_ROWS; r++) for (let t = 0; t < HOLD_TIERS; t++) cell('hold', r, t, b.hold[r][t]);
  for (let r = 0; r < DECK_ROWS; r++) for (let t = 0; t < DECK_TIERS; t++) cell('deck', r, t, b.deck[r][t]);
  // Apron and lanes.
  g.fillStyle = '#2f363b'; g.fillRect(X(APRON_X - 3), Z(0.4), 6 * k, 0.4 * k);
  if (b.apron === 'HATCH') { g.fillStyle = '#59636a'; g.fillRect(X(APRON_X - 3.4), Z(1.2), 6.8 * k, 1 * k); }
  else if (b.apron) drawBox(APRON_X, 0.4, b.apron);
  const fs = Math.max(10, 1.1 * k), short = k < 11;
  g.fillStyle = 'rgba(255,255,255,.6)'; g.font = `${fs}px system-ui`; g.textAlign = 'center';
  g.fillText('apron', X(APRON_X), Z(-1.8));
  LANES.forEach((lx, i) => { g.fillStyle = b.laneClosed(i) ? '#e0603a' : 'rgba(255,255,255,.6)'; g.fillText(b.laneClosed(i) ? (short ? '3 shut' : 'lane 3 shut') : short ? `${i + 1}` : `lane ${i + 1}`, X(lx), Z(-1.8)); });
  // Tractors under the crane (side view).
  const sp = spreader();
  for (const t of b.tractors) {
    if (t.at !== 'lane') continue;
    const lx = LANES[t.lane];
    g.fillStyle = '#20262a'; g.fillRect(X(lx - 1.8), Z(1.6), 3.6 * k, 0.6 * k);
    g.fillStyle = '#e7d36a'; g.fillRect(X(lx + 1.2), Z(2.9), 0.9 * k, 1.9 * k);
    g.fillStyle = '#111'; for (const wx of [lx - 1.2, lx + 1.4]) { g.beginPath(); g.arc(X(wx), Z(0.5), 0.45 * k, 0, 7); g.fill(); }
    const onSpreader = b.move && b.move.box === t.box && sp.loaded;
    if (t.box && !onSpreader) drawBox(lx, 1.6, t.box);
    g.fillStyle = 'rgba(255,255,255,.88)'; g.font = `bold ${fs}px system-ui`; g.textAlign = 'center'; g.fillText(t.name, X(lx), Z(-3.4));
  }
  const queued = b.tractors.filter((t) => t.at === 'queue');
  g.textAlign = 'right'; g.font = `${fs}px system-ui`;
  if (queued.length) { g.fillStyle = '#f0b84a'; g.fillText(`${queued.map((t) => t.name).join(', ')} waiting for a lane →`, X(56.5), Z(-5.2)); }
  const away = b.tractors.filter((t) => t.at === 'away');
  if (away.length) { g.fillStyle = 'rgba(255,255,255,.5)'; g.fillText(`to/from the yard: ${away.map((t) => `${t.name}${t.box && !t.box.out ? ` (${t.box.id})` : ''}`).join(', ')}`, X(56.5), Z(-7)); }
  // Crane: legs on the quay, boom out over the ship.
  g.fillStyle = '#56b4e9';
  g.fillRect(X(33), Z(30), 0.9 * k, 30 * k); g.fillRect(X(53), Z(30), 0.9 * k, 30 * k);
  g.fillRect(X(-0.5), Z(31), 58 * k, 1.2 * k);
  g.fillStyle = '#9ad0f0'; g.font = `bold ${fs}px system-ui`; g.textAlign = 'left'; g.fillText('STS1', X(54.4), Z(28));
  g.strokeStyle = '#cfd6db'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(sp.x), Z(30.4)); g.lineTo(X(sp.x), Z(sp.z + 2.7)); g.stroke();
  g.fillStyle = '#eee'; g.fillRect(X(sp.x - 1.6), Z(31.3), 3.2 * k, 1 * k);
  if (b.move && sp.loaded) {
    if (b.move.box === 'HATCH') { g.fillStyle = '#59636a'; g.fillRect(X(sp.x - 8.5), Z(sp.z + 1), 17 * k, 1 * k); }
    else if (b.move.box) drawBox(sp.x, sp.z, b.move.box);
  }
  g.fillStyle = '#f0e442'; g.fillRect(X(sp.x - 1.3), Z(sp.z + 2.75), 2.6 * k, 0.3 * k);
  if (b.move?.dual && sp.loaded) { g.fillStyle = '#6fd39a'; g.font = `bold ${fs}px system-ui`; g.textAlign = 'center'; g.fillText('dual', X(sp.x), Z(sp.z + 4)); }
  if (b.move && b.move.gantry && sp.gantry) badge(X(20), Z(22), b.move.label.includes('back') ? 'gantrying back from bay 12…' : 'gantrying to bay 12…');
  g.fillStyle = 'rgba(255,255,255,.55)'; g.font = `${fs}px system-ui`; g.textAlign = 'center';
  g.fillText('deck', X(8), Z(2)); g.fillText('hold', X(10.4), Z(-6.5));
  g.fillText('← sea', X(4), Z(-9)); g.fillText('yard →', X(52), Z(-9));
  // Bay 12 inset: where the hatch cover can go instead of the apron.
  g.fillStyle = b.hatch === 'bay12' ? '#2c3a44' : 'rgba(255,255,255,.06)'; rr(X(0.5), Z(32), 15 * k, 5 * k, 4); g.fill();
  g.fillStyle = 'rgba(255,255,255,.75)'; g.font = `${fs}px system-ui`; g.textAlign = 'left';
  g.fillText(b.hatch === 'bay12' ? 'Bay 12: our cover on its hatch' : 'Bay 12 (next along): hatch', X(1.2), Z(30.3));
  g.fillStyle = b.hatch === 'bay12' ? '#59636a' : '#454f56'; g.fillRect(X(2), Z(28.6), 12 * k, 0.8 * k);
  // The call's targets, pulsing.
  if (b.prompt) {
    const pulse = 0.55 + 0.45 * Math.sin(now * 5);
    for (const tg of b.prompt.targets) {
      const r = targetRect(tg); if (!r) continue;
      g.strokeStyle = `rgba(240,228,66,${pulse})`; g.lineWidth = 3; rr(r.x - 2, r.y - 2, r.w + 4, r.h + 4, 4); g.stroke();
      if (tg.k === 'wait') {
        g.fillStyle = 'rgba(12,16,19,.92)'; rr(r.x, r.y, r.w, r.h, 6); g.fill();
        g.fillStyle = '#f0e442'; g.font = `bold ${Math.max(11, 1.3 * k)}px system-ui`; g.textAlign = 'center';
        g.fillText(`Wait for ${lb?.id ?? 'it'}`, r.x + r.w / 2, r.y + r.h / 2 + 4);
      }
    }
  }
}
function badge(x: number, y: number, text: string): void {
  g.font = '600 12px system-ui'; const w = g.measureText(text).width + 14;
  g.fillStyle = 'rgba(12,16,19,.9)'; rr(x - w / 2, y - 11, w, 22, 6); g.fill(); g.strokeStyle = '#56b4e9'; g.stroke();
  g.fillStyle = '#cfe9fb'; g.textAlign = 'center'; g.fillText(text, x, y + 4);
}

// ------------------------------------------------------------------ side panel
const PH: [string, string][] = [['deckOut', 'deck off'], ['hatchOff', 'hatch off'], ['holdOut', 'hold out'], ['holdIn', 'hold in'], ['hatchOn', 'hatch on'], ['deckIn', 'deck on']];
function needs(): string {
  const p = sim.prompt;
  let h = '<h3>Needs you</h3>';
  if (!p) return h + '<div class="card sb">Nothing right now. Calls appear here (and on the picture), and the game pauses for them.</div>';
  const btn = (tg: Target, label: string, primary = false) => `<button ${primary ? 'class="primary"' : ''} data-tg='${JSON.stringify(tg)}'>${label}</button>`;
  let row = '';
  if (p.kind === 'restow') {
    const cell = p.targets.find((t) => t.k === 'cell');
    if (cell) row += btn(cell, 'Shift it on board');
    if (p.targets.some((t) => t.k === 'apron')) row += btn({ k: 'apron' }, 'Land it on the apron');
  } else if (p.kind === 'hatch') {
    if (p.targets.some((t) => t.k === 'apron')) row += btn({ k: 'apron' }, 'On the apron');
    row += btn({ k: 'bay12' }, 'On bay 12\'s hatch');
  } else {
    row += btn({ k: 'wait' }, `Wait for ${sim.lateBox?.id}`);
    for (const t of p.targets) if (t.k === 'tractor') { const tr = sim.tractors[t.id]; row += btn(t, `Load ${tr.name}'s ${tr.box?.id}`); }
  }
  const pz = paused && callPause ? '<div class="card paused"><b>Paused for a call.</b> Answer it and the crane carries on.</div>' : '';
  return `${h}${pz}<div class="card ask"><span class="t">${p.title}</span><p>${p.text}</p><div class="row">${row}</div><p class="sb">Or tap a highlighted spot in the picture.${sim.prompt && !paused ? ` The crane is standing while you decide.` : ''}</p></div>`;
}
function bay(): string {
  const cur = PH.findIndex(([k]) => k === sim.phase);
  const steps = PH.map(([k, n], i) => `<span class="${sim.phase === 'done' || i < cur ? 'done' : i === cur ? 'now' : ''}">${n}${k === 'deckOut' ? ` ${sim.disLeft('deck')}` : k === 'holdOut' ? ` ${sim.disLeft('hold')}` : ''}</span>`).join('');
  const sc = sim.score(), fc = sim.forecast(), m = Math.round((TARGET - fc) / 60);
  const dualHelp = sim.phase === 'deckOut' || sim.phase === 'hatchOff' ? 'Takes effect when the hold is open.' : sim.phase === 'holdOut' ? `${sim.dualMoves} dual cycles so far.` : 'Only while the hold is coming out.';
  return `<div class="card"><b>Bay 10</b> · ${sim.moves} moves done · ~${sim.movesLeft()} to go<div class="steps">${steps}</div>
    <div class="kv"><span>Supervisor wants</span><span>off by ${clockB(TARGET)}</span><span>At this pace</span><span style="color:${m >= 0 ? 'var(--ok)' : '#ffb79f'}">done ~${clockB(fc)} (${m >= 0 ? `${m} min spare` : `${-m} min late`})</span>
    <span>Tractor trips</span><span>${sc.trips}</span><span>Crane waiting</span><span>${Math.round((sc.waits.tractor + sc.waits.lanes) / 60)} min for tractors · ${Math.round(sc.waits.late / 60)} late box · ${Math.round(sc.waits.deciding / 60)} deciding</span></div></div>
    <div class="card"><b>Dual cycling</b> <span class="sb">(hold only)</span><p class="sb">On: each tractor brings a hold load and takes a discharge back, so fewer empty trolley runs and trips. But a load can only go into a row that's been emptied, and a load that can't go in yet sits in a lane.</p>
    <div class="row sw"><button data-dual="0" class="${sim.dual ? '' : 'on'}">Off</button><button data-dual="1" class="${sim.dual ? 'on' : ''}">On</button></div><p class="sb">${dualHelp}</p></div>`;
}
document.querySelector('aside')!.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  const t = el.closest<HTMLElement>('[data-tg]'); if (t) { send({ c: 'choose', tg: JSON.parse(t.dataset.tg!) }); return; }
  const d = el.closest<HTMLElement>('[data-dual]'); if (d) send({ c: 'dual', on: d.dataset.dual === '1' });
});
let radioN = -1;
function radio(): void {
  if (sim.notes.length === radioN || held($('radio'))) return;
  radioN = sim.notes.length;
  $('radio').innerHTML = sim.notes.slice(-40).reverse().map((r) => `<div><span class="t">${clockB(r.t)}</span><b>${r.who}</b><span class="${r.lv === 'info' ? '' : r.lv}">${r.msg}</span></div>`).join('');
}
function header(): void {
  put($('clock'), clockB(sim.t));
  const f = sim.forecast(), late = Math.round((f - TARGET) / 60), el = $('fc');
  el.className = `stat ${late > 0 ? 'late' : 'ok'}`;
  put(el, sim.phase === 'done' ? `Done ${clockB(sim.doneAt)}` : `Bay done ~${clockB(f)} <small>${late > 0 ? `${late} min late` : `${-late} min spare`}</small>`);
  $('pause').textContent = paused ? '▶' : '⏸';
}
let lastSlow = 0;
function refresh(all = false): void {
  header();
  const now = performance.now();
  if (all || now - lastSlow > 300) { lastSlow = now; put($('needs'), needs()); put($('bay'), bay()); radio(); }
}

// ------------------------------------------------------------------ loop
let last = performance.now();
const finished = () => sim.phase === 'done';
function frame(nowMs: number): void {
  const dt = Math.min(0.1, (nowMs - last) / 1000); last = nowMs;
  if (!paused && started && !finished()) {
    acc += dt * speed;
    while (acc >= 0.5 && !finished()) {
      acc -= 0.5; sim.step();
      if (sim.prompt && !hadPrompt && autoPause) {
        paused = true; callPause = true; acc = 0; hadPrompt = true;
        toast(innerWidth < 820 ? 'Paused: a call needs you (below)' : 'Paused: a call needs you');
        refresh(true);
        if (innerWidth < 820) $('needs').scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      }
      hadPrompt = !!sim.prompt;
    }
    if (finished() && !ended) { ended = true; setTimeout(debrief, 900); }
  }
  if (toastT && nowMs > toastT) { $('toast').textContent = ''; toastT = 0; }
  const r = cv.getBoundingClientRect();
  if (Math.abs(r.width * (devicePixelRatio || 1) - cv.width) > 2 || Math.abs(r.height * (devicePixelRatio || 1) - cv.height) > 2) fit();
  draw(nowMs / 1000);
  refresh();
  requestAnimationFrame(frame);
}
$('pause').onclick = () => { paused = !paused; callPause = false; refresh(true); };
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.onclick = () => {
  speed = Number(b.dataset.speed); document.querySelectorAll('[data-speed]').forEach((x) => x.classList.toggle('on', x === b));
  if (paused && started) { paused = false; callPause = false; }
});
$('autoP').onclick = () => { autoPause = !autoPause; $('autoP').classList.toggle('on', autoPause); };
$('help').onclick = () => { paused = true; brief(); };
addEventListener('keydown', (e) => { if ($('sheet').hidden && e.key === ' ') { e.preventDefault(); paused = !paused; callPause = false; refresh(true); } });

// ------------------------------------------------------------------ brief and debrief
const QUESTIONS = `<ol class="qs">
  <li><b>Is the crane seat a stint?</b> Did 10–15 minutes here feel like a job worth playing, or a tutorial you'd want once?</li>
  <li><b>Where does it sit?</b> Its own stint early in Act I · the opening of the quay stint (you start in STS1's seat, then the seat widens to the whole ship) · or a codex lesson you can replay.</li>
  <li><b>Which calls are worth keeping?</b> Restow route, hatch cover, late box, dual cycling. Which felt like a real choice, and which had an obvious answer?</li>
  <li><b>Should these calls reach the quay supervisor?</b> E.g. "STS1 asks: cover on bay 12's hatch?" as a card in the quay game, with the cost shown on the lanes.</li>
  <li><b>How hands-on?</b> Here the crane drives itself. Would you want to pick each box's order, or is that the chore the pillars warn about?</li>
</ol>`;
function sheet(html: string): void { $('sheetBox').innerHTML = html; $('sheet').hidden = false; }
$('sheet').addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLElement>('[data-go]');
  if (!a) return;
  if (a.dataset.go === 'start') { $('sheet').hidden = true; started = true; paused = false; last = performance.now(); }
  if (a.dataset.go === 'close') $('sheet').hidden = true;
  if (a.dataset.go === 'replay') restart(seed);
  if (a.dataset.go === 'new') restart(seed + 1);
});
function restart(s: number): void {
  seed = s; sim = new BaySim(seed); radioN = -1; callPause = false; hadPrompt = false; ended = false; started = false; paused = true; acc = 0;
  history.replaceState(null, '', `?seed=${seed}`);
  brief(); refresh(true);
}
function brief(): void {
  const first = !started;
  sheet(`<div class="kick">Phase 2 demo · crane seat · night ${seed}</div><h2>STS1, bay 10</h2>
  <p>You're in STS1's seat. The supervisor wants bay 10 finished by <b>${clockB(TARGET)}</b> so the crane can move to bay 12. The crane works by itself; you make the calls the seat makes:</p>
  <ul>
    <li><b>Restow</b>: a box for Saltholm sits on one for here. Shift it on board, or land it and put it back.</li>
    <li><b>Hatch cover</b>: on the apron (shuts a lane) or on bay 12's hatch (a gantry trip each way).</li>
    <li><b>Late box</b>: wait for it, or load what's here and change the plan.</li>
    <li><b>Dual cycling</b> (any time): load and discharge on the same tractor trip while the hold comes out.</li>
  </ul>
  <p class="small">Scored on time against the target (most), tractor trips, and knock-ons for others (a rolled box, a changed plan, a cover on bay 12).</p>
  <h4>Questions this demo should answer</h4>${QUESTIONS}
  <h4>How real is this?</h4>
  <ul class="small">${REALISM.map(([t, s]) => `<li><span class="tag ${t}">${t}</span>${s}</li>`).join('')}</ul>
  <p class="small">The other Phase 2 demos: <a href="../quay/" style="color:var(--accent)">quay supervisor</a> (now with tractor gangs) and <a href="../berths/" style="color:var(--accent)">shift manager</a> (two ships, one rail of cranes).</p>
  <div class="btns">${first ? '<button class="primary" data-go="start">Start</button>' : '<button class="primary" data-go="close">Back to the bay</button>'}<button data-go="new">Different night</button></div>`);
}
function debrief(): void {
  if (!$('sheet').hidden) return;
  const s = sim.score(), key = `bay.best.${seed}`, best = Number(localStorage.getItem(key) || 0);
  if (s.total > best) localStorage.setItem(key, String(s.total));
  const w = s.waits, mins = (x: number) => Math.round(x / 60);
  sheet(`<div class="kick">Night ${seed} · bay 10 debrief</div>
  <h2>${s.margin >= 0 ? `Done ${clockB(sim.doneAt)}, ${s.margin} min to spare` : `Done ${clockB(sim.doneAt)}, ${-s.margin} min past the supervisor's time`}</h2>
  <div class="big">${s.total}<span class="small"> / 1000 ${s.total > best && best ? '· new best for this night' : best ? `· best ${best}` : ''}</span></div>
  <table class="res">
    <tr><th>Time</th><td>${clockB(sim.doneAt)} against ${clockB(TARGET)} (${mins(sim.doneAt - START)} min for ${s.moves} moves)</td></tr>
    <tr><th>Crane waiting</th><td>${mins(w.tractor + w.lanes)} min for tractors · ${mins(w.late)} min for the late box · ${mins(w.deciding)} min while you decided</td></tr>
    <tr><th>Tractor trips</th><td>${s.trips}${s.dualMoves ? ` (${s.dualMoves} dual cycles)` : ''}</td></tr>
    <tr><th>Your calls</th><td>Restow: ${sim.decided.restow || '–'} · hatch cover: ${sim.decided.hatch || '–'} · late box: ${sim.decided.late || '–'} · dual cycling: ${sim.decided.dual || 'off'}</td></tr>
    <tr><th>Knock-ons</th><td>${sim.extra.length ? sim.extra.map((x) => x.replace(/^rolled: /, '')).join('<br>') : 'None: nobody else pays for bay 10.'}</td></tr>
  </table>
  <p class="small">Same night, same tractors, same late box: replay it with other calls.</p>
  <h4>Questions this demo should answer</h4>${QUESTIONS}
  <div class="btns"><button class="primary" data-go="replay">Replay this night</button><button data-go="new">Next night</button></div>`);
}

$('build').textContent = `build ${BUILD}`;
fit();
history.replaceState(null, '', `?seed=${seed}`);
brief();
refresh(true);
requestAnimationFrame(frame);
// Test hook for the smoke script.
(window as unknown as { __bay: unknown }).__bay = { sim: () => sim, targetAt: (i: number) => { const p = sim.prompt; if (!p) return null; const t = targetRect(p.targets[i]); const r = cv.getBoundingClientRect(); return t ? { x: r.left + t.x + t.w / 2, y: r.top + t.y + t.h / 2 } : null; } };
