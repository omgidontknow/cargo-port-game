import { ShipSim, Config, Mode, Crane, Tractor, clock, BLOCK_X, XE, XW, YY, SHIP_X0, P, loopPos, L } from './sim';
import { BaySim, Target, cellPt, clockB, DECK_ROWS, HOLD_ROWS, DECK_TIERS, HOLD_TIERS, LANES, APRON_X, Box } from './bay';

/**
 * Phase 2 demo page: "Work bay 10" (crane seat) and "Feed the ship" (tractor dispatcher).
 * Every tap goes through act(), so mouse, touch and keys share one path (as in the game).
 */
const $ = (id: string) => document.getElementById(id)!;
const cv = $('cv') as HTMLCanvasElement;
const g = cv.getContext('2d')!;
const CRANE_C = ['#56b4e9', '#e69f00', '#7bd88f'];
const SPEEDS = [5, 10, 20, 40];

type Setup = { bays: number; cranes: number; tractors: number; mode: Mode; play: 'bay' | 'ship' | 'both' };
const setup: Setup = { bays: 10, cranes: 3, tractors: 12, mode: 'gang', play: 'ship' };
let ship: ShipSim | null = null;
let bay: BaySim | null = null;
let speed = 20, paused = true, sel = -1, toastT = 0, ended = false;
let view = { s: 1, ox: 0, oy: 0 };

// ---------------------------------------------------------------- actions
type Act = { k: 'select'; t: number } | { k: 'order'; c: number } | { k: 'drop'; t: number; c: number } | { k: 'choose'; tg: Target } | { k: 'pause' } | { k: 'speed'; v: number } | { k: 'setup' } | { k: 'clear' };
function act(a: Act): void {
  switch (a.k) {
    case 'select': sel = sel === a.t ? -1 : a.t; break;
    case 'clear': sel = -1; break;
    case 'order': if (ship && sel >= 0) { toast(ship.order(sel, a.c)); sel = -1; } break;
    case 'drop': if (ship) { toast(ship.order(a.t, a.c)); sel = -1; } break;
    case 'choose': if (bay) toast(bay.choose(a.tg)); break;
    case 'pause': if (!ended) paused = !paused; break;
    case 'speed': speed = a.v; break;
    case 'setup': paused = true; showSetup(); break;
  }
  renderSide(true);
}
function toast(msg: string): void { if (!msg) return; $('toast').textContent = msg; toastT = 3.5; }

$('pause').onclick = () => act({ k: 'pause' });
$('setup').onclick = () => act({ k: 'setup' });
$('speeds').innerHTML = SPEEDS.map((v) => `<button data-v="${v}">×${v}</button>`).join('');
$('speeds').onclick = (e) => { const v = Number((e.target as HTMLElement).dataset.v); if (v) act({ k: 'speed', v }); };
window.addEventListener('keydown', (e) => {
  if (e.key === ' ') { e.preventDefault(); act({ k: 'pause' }); }
  else if (e.key === 'Escape') act({ k: 'clear' });
  else if (ship && /^[1-3]$/.test(e.key)) act({ k: 'order', c: Number(e.key) - 1 });
});

// ---------------------------------------------------------------- setup / debrief sheets
function opt(name: keyof Setup, v: string | number, label: string): string {
  return `<button class="${setup[name] === v ? 'on' : ''}" data-set="${name}" data-v="${v}">${label}</button>`;
}
function showSetup(): void {
  $('sheetBox').innerHTML = `
    <div class="kick">Phase 2 demo · branch preview only</div>
    <h2>Ship crane and tractors</h2>
    <p class="small">A throwaway mini-game to answer the Phase 2 questions by playing. Its own tiny model, not the game's. All times INVENTED (tuned for feel); see the notes at the bottom.</p>
    <div class="modes">
      <button class="mode ${setup.play === 'bay' ? 'on' : ''}" data-set="play" data-v="bay"><b>Work bay 10</b><span>The crane seat: one bay end-on. The crane works by itself; you make three calls: a restow, the hatch cover, a late box. ~45 game min.</span></button>
      <button class="mode ${setup.play === 'ship' ? 'on' : ''}" data-set="play" data-v="ship"><b>Feed the ship</b><span>Tractor dispatcher: tap a tractor, then a crane. The ship sails when the slowest crane finishes. ~2.5 game h.</span></button>
      <button class="mode ${setup.play === 'both' ? 'on' : ''}" data-set="play" data-v="both" style="grid-column:1/-1"><b>Both in a row</b><span>The bay as the opening, then the seat widens to the whole ship (Q2's "fold it in" option).</span></button>
    </div>
    <h4>Feed the ship settings</h4>
    <div class="opts"><span class="lbl">Q1 · Ship</span>${opt('bays', 7, '7 bays · 132 m feeder (today\'s ship)')}${opt('bays', 10, '10 bays · ~170 m feeder')}</div>
    <div class="opts"><span class="lbl">Q1 · Cranes</span>${opt('cranes', 2, '2 cranes')}${opt('cranes', 3, '3 cranes')}</div>
    <div class="opts"><span class="lbl">Q3 · Tractors</span>${opt('tractors', 9, '9')}${opt('tractors', 12, '12')}${opt('tractors', 15, '15')}</div>
    <div class="opts"><span class="lbl">Q4 · How you dispatch</span>${opt('mode', 'gang', 'Gangs: each tractor serves one crane; you move them between gangs')}${opt('mode', 'hand', 'Every move by hand')}${opt('mode', 'pool', 'Computer (pooling), you can override')}</div>
    <div class="btns"><button class="primary" id="go">Start</button></div>
    <h4>What each question is about</h4>
    <ul class="qs">
      <li><b>Q1</b> Try 3 cranes on 7 bays, then on 10. Cranes share one rail and must keep about 32 m apart (unverified), so on a short ship they get in each other's way.</li>
      <li><b>Q2</b> Play "Work bay 10", then "Both in a row". Is the crane seat worth its own stint, or better as an opening?</li>
      <li><b>Q3</b> 9, 12 or 15 tractors for 3 cranes: where does it stop being a struggle?</li>
      <li><b>Q4</b> Gangs vs every move by hand vs the computer: which is the fun job?</li>
      <li><b>Q5</b> Tap a tractor, then a crane (on the map or its card). On desktop you can also drag a tractor onto a crane. Keys 1–3 pick a crane.</li>
      <li><b>Q6</b> (build order) isn't something the demo can answer.</li>
    </ul>
    <p class="small">REAL: shared rail, no passing, bay order (deck, hatch, hold), the long crane sets departure, gangs vs pooling, restows, hatch covers on the apron or a nearby hatch. SIMPLIFIED: any load box fits any load slot of its weight class; the crane split is fixed. INVENTED: all times and distances, the berth window, the late box.</p>`;
  $('sheet').hidden = false;
  $('sheetBox').onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button') as HTMLElement | null;
    if (!b) return;
    if (b.id === 'go') { start(); return; }
    const k = b.dataset.set as keyof Setup | undefined;
    if (!k) return;
    const v = b.dataset.v!;
    (setup as Record<string, unknown>)[k] = /^\d+$/.test(v) ? Number(v) : v;
    showSetup();
  };
}

function start(): void {
  $('sheet').hidden = true; ended = false; sel = -1; paused = false;
  if (setup.play === 'ship') { bay = null; startShip(); }
  else { ship = null; bay = new BaySim(1); }
  fit(); renderSide(true);
}
function startShip(): void {
  const cfg: Config = { bays: setup.bays, cranes: setup.cranes, tractors: setup.tractors, mode: setup.mode, seed: 1 };
  ship = new ShipSim(cfg); bay = null; fit();
}

function endBay(b: BaySim): void {
  ended = true; paused = true;
  const rows = [
    ['Finished', clockB(b.t)], ['Crane moves', String(b.moves)], ['Crane waiting', `${Math.round(b.craneWait / 60)} min (of which you were deciding: ${Math.round(b.promptWait)} s)`],
    ['Restow', b.decided.restow || '–'], ['Hatch cover', b.decided.hatch || '–'], ['Late box', b.decided.late || '–'],
  ];
  $('sheetBox').innerHTML = `<div class="kick">Bay 10 done</div><h2>Debrief</h2>
    <table class="res">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
    ${b.extra.length ? `<p><b>Costs that land elsewhere</b></p><ul>${b.extra.map((x) => `<li>${x.replace(/^rolled: /, '')}</li>`).join('')}</ul>` : ''}
    <p class="small">Try the other choices: each run uses the same tractors and the same late box. Q2: did this feel like a stint of its own, or a good 15-minute opening?</p>
    <div class="btns">${setup.play === 'both' ? '<button class="primary" id="next">Now feed the whole ship →</button>' : ''}<button id="again">Play the bay again</button><button id="menu">Setup</button></div>`;
  $('sheet').hidden = false;
  $('sheetBox').onclick = (e) => {
    const id = (e.target as HTMLElement).id;
    if (id === 'next') { $('sheet').hidden = true; ended = false; paused = false; startShip(); renderSide(true); }
    if (id === 'again') { $('sheet').hidden = true; ended = false; paused = false; bay = new BaySim(1); fit(); renderSide(true); }
    if (id === 'menu') showSetup();
  };
}

function endShip(s: ShipSim): void {
  ended = true; paused = true;
  const late = s.t - s.window;
  const crows = s.cranes.map((c) => `<tr><td style="color:${CRANE_C[c.id]}"><b>${c.name}</b></td><td>${c.moves}</td><td>${clock(c.finishedAt)}</td><td>${Math.round(c.wait / 60)} min</td><td>${Math.round(c.blocked / 60)} min</td></tr>`).join('');
  const emptyKm = s.tractors.reduce((a, t) => a + t.emptyM, 0) / 1000;
  const misses = s.tractors.reduce((a, t) => a + t.misses, 0);
  $('sheetBox').innerHTML = `<div class="kick">${setup.bays} bays · ${setup.cranes} cranes · ${setup.tractors} tractors · ${setup.mode === 'gang' ? 'gangs' : setup.mode === 'hand' ? 'by hand' : 'computer'}</div>
    <h2>${late <= 0 ? `Sailed ${Math.round(-late / 60)} min inside the window` : `${Math.round(late / 60)} min late for the window`}</h2>
    <p>Last move ${clock(s.t)} · window ${clock(s.window)}</p>
    <table class="res"><tr><th>Crane</th><th>Moves</th><th>Finished</th><th>Waiting for tractors</th><th>Blocked by a crane</th></tr>${crows}</table>
    <p class="small">Tractors drove ${emptyKm.toFixed(1)} km empty; ${misses} times one found no room under a crane or at a block and went round.</p>
    <p class="small">Change one setting and play again to compare (same ship, same seed).</p>
    <div class="btns"><button class="primary" id="again">Play again</button><button id="menu">Setup</button></div>`;
  $('sheet').hidden = false;
  $('sheetBox').onclick = (e) => {
    const id = (e.target as HTMLElement).id;
    if (id === 'again') { $('sheet').hidden = true; ended = false; paused = false; startShip(); renderSide(true); }
    if (id === 'menu') showSetup();
  };
}

// ---------------------------------------------------------------- side panel
let sideCache = '';
function renderSide(force = false): void {
  let h = '';
  if (ship) {
    const s = ship, long = s.longCrane();
    h += `<h3>Cranes · tap a tractor, then a crane</h3><div id="cranes">${s.cranes.map((c) => craneCard(s, c, long)).join('')}</div>`;
    if (setup.mode === 'hand') {
      const idle = s.tractors.filter((t) => !t.job && t.where === 'pool');
      h += `<div class="card"><b>${idle.length}</b> tractor${idle.length === 1 ? '' : 's'} waiting for orders${idle.length ? `: ${idle.map((t) => t.name).join(', ')}` : ''}</div>`;
    }
    h += radioHtml(s.calls.slice(-12).reverse().map((c) => ({ t: clock(c.t), who: c.who, msg: c.msg, lv: c.lv })));
  } else if (bay) {
    const b = bay, p = b.prompt;
    const PH: Record<string, string> = { deckOut: '1 · deck off', hatchOff: '2 · hatch cover off', holdOut: '3 · hold out', holdIn: '4 · hold in', hatchOn: '5 · hatch cover on', deckIn: '6 · deck on', done: 'done' };
    h += p ? `<div class="card ask"><b>${p.title}</b><p>${p.text}</p><p class="small">The crane is waiting while you decide: ${Math.round(b.promptWait)} s.</p></div>`
      : `<div class="card"><b>Bay 10</b> · ${PH[b.phase]}<p class="small">${b.move ? `Crane: ${b.move.label}` : b.phase === 'done' ? '' : 'Crane waiting for a tractor'}</p></div>`;
    h += `<div class="card kv"><span>Moves</span><span>${b.moves}</span><span>Crane waiting</span><span>${Math.round(b.craneWait / 60)} min</span><span>Restow</span><span>${b.decided.restow || '–'}</span><span>Hatch cover</span><span>${b.decided.hatch || '–'}</span><span>Late box</span><span>${b.decided.late || '–'}</span></div>`;
    h += radioHtml(b.notes.slice(-12).reverse().map((n) => ({ t: clockB(n.t), who: n.who, msg: n.msg, lv: n.lv })));
  }
  if (force || h !== sideCache) { $('side').innerHTML = `<div class="hintline"></div>${h}`; sideCache = h; }
}
function radioHtml(rows: { t: string; who: string; msg: string; lv: string }[]): string {
  return `<h3>Radio</h3><div id="radio">${rows.map((r) => `<div class="${r.lv}"><span class="t">${r.t}</span><b>${r.who}</b>${r.msg}</div>`).join('')}</div>`;
}
function craneCard(s: ShipSim, c: Crane, long: number): string {
  const left = s.movesLeft(c), total = c.moves + left;
  const fc = s.forecast(c), late = fc > s.window;
  const w = s.craneWaiting(c);
  const gang = s.tractors.filter((t) => (setup.mode === 'gang' ? t.gang === c.id : t.job?.crane === c.id));
  const state = c.state === 'done' ? `<span class="ok">finished ${clock(c.finishedAt)}</span>` : c.state === 'blocked' ? '<span class="warn">blocked by the crane next door</span>' : c.yielding ? 'moving aside' : c.state === 'gantry' ? 'moving to its next bay' : w > 0 ? `<span class="warn">waiting for a tractor ${Math.round(w)} s</span>` : 'working';
  return `<button class="crane ${sel >= 0 ? 'target' : ''}" style="--c:${CRANE_C[c.id]}" data-crane="${c.id}">
    <div class="row"><span class="nm">${c.name}</span>${long === c.id ? '<span class="long">LONG CRANE</span>' : ''}<span class="st">bays ${c.bays.map((b) => String(s.bays[b].no).padStart(2, '0')).join(' ')}</span></div>
    <div class="st">${state}</div>
    <div class="row"><span>${left} moves left</span><span class="${c.state === 'done' ? 'ok' : late ? 'late' : 'ok'}">${c.state === 'done' ? '' : `done ~${clock(fc)}`}</span></div>
    <div class="bar"><i style="width:${total ? (100 * c.moves) / total : 0}%"></i></div>
    <div class="gang">${gang.length ? gang.map((t) => `<span>${t.name}</span>`).join('') : '<span>no tractors</span>'}</div></button>`;
}
$('side').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('[data-crane]') as HTMLElement | null;
  if (b && ship) { if (sel >= 0) act({ k: 'order', c: Number(b.dataset.crane) }); else toast('Tap a tractor on the map first.'); }
});

// ---------------------------------------------------------------- view fitting
function fit(): void {
  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = r.width, H = r.height;
  // World bounds: ship mode x -5..XE+5, y -80..YY+58; bay mode x -2..58, z 34..-15 (up is +z).
  const [wx0, wx1, wy0, wy1] = ship ? [-6, XE + 6, -84, YY + 78] : [-2, 58, -22, 35];
  const s = Math.min(W / (wx1 - wx0), H / (wy1 - wy0));
  view = { s, ox: (W - s * (wx1 - wx0)) / 2 - wx0 * s, oy: (H - s * (wy1 - wy0)) / 2 - wy0 * s };
  if (bay) view.oy = (H - s * (wy1 - wy0)) / 2 + wy1 * s; // bay: y = oy - z*s
}
window.addEventListener('resize', fit);
const X = (x: number) => view.ox + x * view.s;
const Y = (y: number) => view.oy + y * view.s;
const BZ = (z: number) => view.oy - z * view.s; // bay mode: height up

// ---------------------------------------------------------------- input (tap, tap; or drag)
let down: { x: number; y: number; t: number } | null = null;
cv.addEventListener('pointerdown', (e) => {
  const p = local(e);
  down = null;
  if (ship) { const t = hitTractor(p.x, p.y); if (t >= 0) down = { x: p.x, y: p.y, t }; }
});
cv.addEventListener('pointerup', (e) => {
  const p = local(e);
  if (bay) { const tg = hitBay(p.x, p.y); if (tg) act({ k: 'choose', tg }); down = null; return; }
  if (!ship) return;
  const c = hitCrane(p.x, p.y);
  if (down && Math.hypot(p.x - down.x, p.y - down.y) > 14) { if (c >= 0) act({ k: 'drop', t: down.t, c }); down = null; return; }
  down = null;
  const t = hitTractor(p.x, p.y);
  if (t >= 0) { act({ k: 'select', t }); return; }
  if (c >= 0 && sel >= 0) { act({ k: 'order', c }); return; }
  if (c >= 0) toast('Tap a tractor first, then a crane.');
  else act({ k: 'clear' });
});
function local(e: PointerEvent): { x: number; y: number } { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
function hitTractor(px: number, py: number): number {
  if (!ship) return -1;
  let best = -1, bd = Math.max(16, 9 * view.s);
  for (const t of ship.tractors) { const p = ship.pos(t); const d = Math.hypot(X(p.x) - px, Y(p.y) - py); if (d < bd) { bd = d; best = t.id; } }
  return best;
}
function hitCrane(px: number, py: number): number {
  if (!ship) return -1;
  for (const c of ship.cranes) if (Math.abs(X(c.x) - px) < Math.max(18, 11 * view.s) && py > Y(-80) && py < Y(12)) return c.id;
  return -1;
}
function hitBay(px: number, py: number): Target | null {
  const b = bay; if (!b?.prompt) return null;
  for (const tg of b.prompt.targets) {
    const r = targetRect(b, tg);
    if (r && px >= r.x - 6 && px <= r.x + r.w + 6 && py >= r.y - 6 && py <= r.y + r.h + 6) return tg;
  }
  return null;
}
function targetRect(b: BaySim, tg: Target): { x: number; y: number; w: number; h: number } | null {
  const s = view.s;
  if (tg.k === 'cell') { const p = cellPt(tg.s); return { x: X(p.x - 1.25), y: BZ(p.z + 2.5), w: 2.5 * s, h: 2.5 * s }; }
  if (tg.k === 'apron') return { x: X(APRON_X - 3), y: BZ(3.2), w: 6 * s, h: 3.2 * s };
  if (tg.k === 'bay14') return { x: X(1), y: BZ(27), w: 15 * s, h: 5 * s };
  if (tg.k === 'wait') return { x: X(40), y: BZ(14.5), w: 15 * s, h: 3.4 * s };
  if (tg.k === 'tractor') { const t = b.tractors[tg.id]; return { x: X(LANES[t.lane] - 2), y: BZ(5.5), w: 4 * s, h: 5.5 * s }; }
  return null;
}

// ---------------------------------------------------------------- drawing: ship mode
function rr(x: number, y: number, w: number, h: number, r: number): void { g.beginPath(); g.roundRect(x, y, w, h, r); }
function drawShip(s: ShipSim, now: number): void {
  const W = cv.clientWidth, H = cv.clientHeight, k = view.s;
  g.fillStyle = '#20282d'; g.fillRect(0, 0, W, H);
  // water
  g.fillStyle = '#123247'; g.fillRect(0, 0, W, Y(-24));
  // quay apron
  g.fillStyle = '#3a4248'; g.fillRect(0, Y(-24), W, (YY + 70) * k);
  g.fillStyle = '#2d3439'; g.fillRect(X(XW + 8), Y(12), (XE - XW - 16) * k, (YY - 24) * k); // infield
  // the rest of the yard (decor: blocks this demo doesn't use)
  for (let bx = 0; bx < 4; bx++) for (let by = 0; by < 2; by++) {
    const x0 = 48 + bx * 56, y0 = 30 + by * 64;
    g.fillStyle = '#323a3f'; g.fillRect(X(x0), Y(y0), 48 * k, 50 * k);
    for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) {
      if ((bx * 13 + by * 7 + r * 5 + c * 3) % 5 === 0) continue;
      g.fillStyle = ['#2c4352', '#4d3d26', '#473a2e', '#30495a'][(r * 3 + c + bx + by) % 4]; g.fillRect(X(x0 + 2 + c * 6.6), Y(y0 + 3 + r * 7.8), 5.8 * k, 6.6 * k);
    }
  }
  // loop road
  g.strokeStyle = '#4b555c'; g.lineWidth = 8 * k; g.lineJoin = 'round';
  g.strokeRect(X(XW), Y(0), (XE - XW) * k, YY * k);
  g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = Math.max(1, 0.3 * k); g.setLineDash([3 * k, 4 * k]);
  g.strokeRect(X(XW), Y(0), (XE - XW) * k, YY * k); g.setLineDash([]);
  // direction arrows
  g.fillStyle = 'rgba(255,255,255,.35)';
  for (let ss = 30; ss < L; ss += 90) { const a = loopPos(ss), b2 = loopPos(ss + 4); arrow(X(a.x), Y(a.y), Math.atan2(b2.y - a.y, b2.x - a.x), 2.4 * k); }
  // crane lane under the portals
  g.fillStyle = '#434c52'; g.fillRect(X(XW + 4), Y(-20), (XE - XW - 8) * k, 17 * k);
  // rails
  g.strokeStyle = '#7b858c'; g.lineWidth = Math.max(1, 0.5 * k);
  for (const y of [-21.5, 5]) { g.beginPath(); g.moveTo(X(4), Y(y)); g.lineTo(X(XE - 4), Y(y)); g.stroke(); }
  // ship
  const sx0 = SHIP_X0, sx1 = SHIP_X0 + 20 + s.bays.length * P;
  g.fillStyle = '#6b2d2a'; g.beginPath();
  g.moveTo(X(sx0 + 8), Y(-30)); g.lineTo(X(sx1), Y(-30)); g.lineTo(X(sx1), Y(-66)); g.lineTo(X(sx0 + 8), Y(-66)); g.quadraticCurveTo(X(sx0 - 6), Y(-48), X(sx0 + 8), Y(-30)); g.fill();
  g.fillStyle = '#2a2f33'; g.fillRect(X(sx0 + 6), Y(-64), (sx1 - sx0 - 6) * k, 32 * k);
  g.fillStyle = '#e8e3d6'; g.fillRect(X(sx1 - 9), Y(-62), 7 * k, 28 * k); // bridge aft
  for (const b of s.bays) {
    const x0 = b.x - P / 2 + 0.8, w = P - 1.6;
    const full = b.deckOn + b.holdOn;
    const done = b.done >= b.tasks.length;
    g.fillStyle = b.hatch === 'off' ? '#1d2226' : '#59636a'; g.fillRect(X(x0), Y(-62), w * k, 28 * k);
    // boxes: rows across the bay, coloured by what's left on board (imports blue until discharged, exports orange)
    const n = Math.min(14, full);
    for (let i = 0; i < n; i++) {
      const col = i % 7, row = Math.floor(i / 7);
      g.fillStyle = b.done < b.tasks.findIndex((t) => t.k === 'load') || b.tasks.findIndex((t) => t.k === 'load') < 0 ? '#3d8fc4' : '#d18a12';
      g.fillRect(X(x0 + 0.6 + row * (w / 2)), Y(-61 + col * 3.9), (w / 2 - 1.2) * k, 3.2 * k);
    }
    if (P * k > 22 || b.i % 2 === 0) { g.fillStyle = done ? '#7bd88f' : 'rgba(255,255,255,.75)'; g.font = `${Math.max(9, 3.2 * k)}px system-ui`; g.textAlign = 'center'; g.fillText(String(b.no).padStart(2, '0'), X(b.x), Y(-69)); }
  }
  // yard blocks
  for (const bl of s.blocks) {
    const x0 = BLOCK_X[bl.id] - 26;
    g.fillStyle = '#30383d'; g.fillRect(X(x0), Y(YY + 6), 52 * k, 50 * k);
    for (let r = 0; r < 5; r++) for (let c = 0; c < 8; c++) {
      const h = ((bl.id * 7 + r * 3 + c * 5) % 4);
      g.fillStyle = h === 0 ? '#3b4348' : ['#3d8fc4', '#d18a12', '#b8733a', '#5b9fd0'][(r + c + bl.id) % 4];
      g.fillRect(X(x0 + 2 + c * 6.2), Y(YY + 22 + r * 6.6), 5.4 * k, 5.6 * k);
    }
    g.fillStyle = '#566069'; g.fillRect(X(x0), Y(YY + 6), 52 * k, 12 * k); // transfer lanes
    g.fillStyle = '#e0c341'; g.fillRect(X(BLOCK_X[bl.id] - 1), Y(YY + 6), 2 * k, 50 * k); // yard crane
    g.fillStyle = 'rgba(255,255,255,.85)'; g.font = `bold ${Math.max(10, 3.6 * k)}px system-ui`; g.textAlign = 'center';
    g.fillText(`Block ${bl.name}`, X(BLOCK_X[bl.id]), Y(YY + 62));
    if (bl.queue.length > 1) badge(X(BLOCK_X[bl.id] + 20), Y(YY + 10), `${bl.queue.length - 1} queuing`, bl.queue.length > 2 ? '#e0603a' : '#f0b84a');
  }
  // pool
  g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(X(XW + 9), Y(18), 26 * k, 66 * k);
  g.fillStyle = 'rgba(255,255,255,.55)'; g.font = `${Math.max(9, 3 * k)}px system-ui`; g.textAlign = 'left';
  g.fillText('Tractor pool', X(XW + 9), Y(16));
  // tractors (under the cranes too)
  for (const t of s.tractors) drawTractor(s, t, now);
  // cranes on top
  for (const c of s.cranes) drawCrane(s, c, now);
  // selected tractor: line to the pointer target hint
  g.textAlign = 'left';
}
function arrow(x: number, y: number, a: number, r: number): void {
  g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(r, 0); g.lineTo(-r, -r * 0.8); g.lineTo(-r, r * 0.8); g.closePath(); g.fill(); g.restore();
}
function badge(x: number, y: number, text: string, col: string): void {
  g.font = 'bold 11px system-ui'; const w = g.measureText(text).width + 10;
  g.fillStyle = 'rgba(12,16,19,.92)'; rr(x - w / 2, y - 9, w, 17, 8); g.fill();
  g.strokeStyle = col; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = col; g.textAlign = 'center'; g.fillText(text, x, y + 4);
}
function drawTractor(s: ShipSim, t: Tractor, now: number): void {
  const p = s.pos(t), k = view.s;
  const col = setup.mode === 'gang' ? CRANE_C[t.gang] : t.job ? CRANE_C[t.job.crane] : '#9aa5ad';
  const len = 11, wid = 3;
  g.save(); g.translate(X(p.x), Y(p.y));
  if (p.vert) g.rotate(Math.PI / 2);
  if (t.where === 'loop' && p.y === 0) g.rotate(Math.PI); // westbound on the quay lane
  if (t.where === 'dock') g.rotate(Math.PI);
  const hl = sel === t.id;
  if (hl) { g.strokeStyle = '#f0e442'; g.lineWidth = 3; rr(-len / 2 * k - 3, -wid / 2 * k - 3, len * k + 6, wid * k + 6, 4); g.stroke(); }
  // chassis
  g.fillStyle = '#20262a'; g.fillRect(-len / 2 * k, -wid / 2 * k, (len - 3) * k, wid * k);
  // box
  const j = t.job;
  if (j && j.laden) { g.fillStyle = j.k === 'dis' ? '#3d8fc4' : '#d18a12'; g.fillRect(-len / 2 * k + 0.3 * k, -wid / 2 * k - 0.2 * k, (len - 3.6) * k, (wid + 0.4) * k); }
  // cab
  g.fillStyle = col; g.fillRect((len / 2 - 3) * k, -wid / 2 * k, 3 * k, wid * k);
  g.restore();
  const waiting = setup.mode === 'hand' && !t.job && t.where === 'pool';
  if (waiting) { g.fillStyle = Math.sin(now * 6) > 0 ? '#f0b84a' : 'rgba(240,184,74,.35)'; g.beginPath(); g.arc(X(p.x), Y(p.y - 7.5), Math.max(3, 1.4 * k), 0, 7); g.fill(); }
  if ((k * 3 > 7 && t.where !== 'pool') || hl) {
    g.font = `${hl ? 'bold ' : ''}${Math.max(9, Math.min(12, 2.6 * k))}px system-ui`; g.textAlign = 'center';
    g.fillStyle = hl ? '#f0e442' : 'rgba(255,255,255,.8)';
    g.fillText(t.name, X(p.x) + (p.vert ? 4.5 * k + 6 : 0), Y(p.y) + (p.vert ? 3 : -2.6 * k - 2));
  }
}
function drawCrane(s: ShipSim, c: Crane, now: number): void {
  const k = view.s, x = c.x, col = CRANE_C[c.id];
  const long = s.longCrane() === c.id;
  g.globalAlpha = 0.95;
  // legs and portal
  g.fillStyle = 'rgba(30,36,40,.55)'; g.fillRect(X(x - 9), Y(-22), 18 * k, 28 * k);
  g.strokeStyle = col; g.lineWidth = Math.max(2, 1.1 * k);
  g.strokeRect(X(x - 9), Y(-22), 18 * k, 28 * k);
  // boom out over the ship
  g.fillStyle = col; g.fillRect(X(x - 1.6), Y(-80), 3.2 * k, 60 * k);
  // trolley position: over the ship while lifting/placing, over the lane while handing over
  const ty = c.phase === 'hand' ? -8 : c.phase === 'lift' || c.phase === 'place' ? -48 : -30;
  g.fillStyle = '#f4f4f4'; g.fillRect(X(x - 3), Y(ty - 2), 6 * k, 4 * k);
  if (c.holding || c.phase === 'place') { g.fillStyle = c.phase === 'place' ? '#d18a12' : '#3d8fc4'; g.fillRect(X(x - 2.4), Y(ty - 1.2), 4.8 * k, 2.4 * k); }
  g.globalAlpha = 1;
  if (sel >= 0) { g.strokeStyle = '#f0e442'; g.lineWidth = 2; g.setLineDash([5, 4]); g.strokeRect(X(x - 11), Y(-82), 22 * k, 92 * k); g.setLineDash([]); }
  g.font = `bold ${Math.max(10, 3.4 * k)}px system-ui`; g.textAlign = 'center'; g.fillStyle = col;
  g.fillText(c.name, X(x), Y(12) + 12);
  const w = s.craneWaiting(c);
  if (w > 10) badge(X(x), Y(-74), `⏱ ${Math.floor(w / 60)}:${String(Math.floor(w % 60)).padStart(2, '0')}`, w > 120 ? '#e0603a' : '#f0b84a');
  else if (c.state === 'blocked') badge(X(x), Y(-74), 'blocked', '#f0b84a');
  else if (long && c.state !== 'done') badge(X(x), Y(-74), 'long crane', '#f0b84a');
  void now;
}

// ---------------------------------------------------------------- drawing: bay mode
function drawBay(b: BaySim, now: number): void {
  const W = cv.clientWidth, H = cv.clientHeight, k = view.s;
  g.fillStyle = '#18242d'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#123247'; g.fillRect(0, BZ(-1), X(31), H); // water
  g.fillStyle = '#3a4248'; g.fillRect(X(31), BZ(0), W, H); // quay
  // hull
  g.fillStyle = '#6b2d2a'; g.beginPath();
  g.moveTo(X(9.2), BZ(0.4)); g.lineTo(X(9.2), BZ(-9)); g.quadraticCurveTo(X(10), BZ(-13.2), X(14), BZ(-13.2)); g.lineTo(X(26), BZ(-13.2));
  g.quadraticCurveTo(X(30), BZ(-13.2), X(30.8), BZ(-9)); g.lineTo(X(30.8), BZ(0.4)); g.closePath(); g.fill();
  g.fillStyle = '#1d2226'; g.fillRect(X(13.3), BZ(-0.2), 13.4 * k, 11 * k); // hold
  // hatch cover
  if (b.hatch === 'closed') { g.fillStyle = '#59636a'; g.fillRect(X(12.8), BZ(0.8), 14.4 * k, 1 * k); }
  // cells
  const cell = (k2: 'deck' | 'hold', r: number, t: number, box: Box | null) => {
    const p = cellPt({ k: k2, r, t });
    const plan = b.plan.get(`${k2}:${r}:${t}`);
    if (!box) {
      if (plan) { g.strokeStyle = 'rgba(209,138,18,.35)'; g.lineWidth = 1; g.setLineDash([3, 3]); g.strokeRect(X(p.x - 1.2), BZ(p.z + 2.45), 2.4 * k, 2.45 * k); g.setLineDash([]);
        g.fillStyle = 'rgba(209,138,18,.55)'; g.font = `${Math.max(8, 1.1 * k)}px system-ui`; g.textAlign = 'center'; g.fillText(plan, X(p.x), BZ(p.z + 0.9)); }
      return;
    }
    drawBox(p.x, p.z, box);
  };
  for (let r = 0; r < HOLD_ROWS; r++) for (let t = 0; t < HOLD_TIERS; t++) cell('hold', r, t, b.hold[r][t]);
  for (let r = 0; r < DECK_ROWS; r++) for (let t = 0; t < DECK_TIERS; t++) cell('deck', r, t, b.deck[r][t]);
  // apron
  g.fillStyle = '#2f363b'; g.fillRect(X(APRON_X - 3), BZ(0.4), 6 * k, 0.4 * k);
  if (b.apron === 'HATCH') { g.fillStyle = '#59636a'; g.fillRect(X(APRON_X - 3), BZ(1.2), 6 * k, 1 * k); }
  else if (b.apron) drawBox(APRON_X, 0.4, b.apron);
  g.fillStyle = 'rgba(255,255,255,.6)'; g.font = `${Math.max(9, 1.1 * k)}px system-ui`; g.textAlign = 'center';
  g.fillText('apron', X(APRON_X), BZ(-1.6));
  const short = k < 11;
  LANES.forEach((lx, i) => { g.fillStyle = b.laneClosed(i) ? '#e0603a' : 'rgba(255,255,255,.6)'; g.fillText(b.laneClosed(i) ? (short ? '3 shut' : 'lane 3 shut') : short ? `${i + 1}` : `lane ${i + 1}`, X(lx), BZ(-1.6)); });
  // tractors in lanes (side view)
  for (const t of b.tractors) {
    if (t.at !== 'lane') continue;
    const lx = LANES[t.lane];
    g.fillStyle = '#20262a'; g.fillRect(X(lx - 1.8), BZ(1.6), 3.6 * k, 0.6 * k);
    g.fillStyle = '#cfd6db'; g.fillRect(X(lx + 1.2), BZ(2.9), 0.9 * k, 1.9 * k); // cab
    g.fillStyle = '#111'; for (const wx of [lx - 1.2, lx + 1.4]) { g.beginPath(); g.arc(X(wx), BZ(0.5), 0.45 * k, 0, 7); g.fill(); }
    const onSpreader = b.move && b.move.box === t.box;
    if (t.box && !onSpreader) drawBox(lx, 1.6, t.box);
    g.fillStyle = 'rgba(255,255,255,.85)'; g.font = `bold ${Math.max(9, 1.1 * k)}px system-ui`; g.textAlign = 'center'; g.fillText(t.name, X(lx), BZ(-3));
  }
  const queued = b.tractors.filter((t) => t.at === 'queue');
  if (queued.length) { g.fillStyle = '#f0b84a'; g.font = `${Math.max(9, 1.1 * k)}px system-ui`; g.textAlign = 'right'; g.fillText(`${queued.map((t) => t.name).join(', ')} waiting for a lane →`, X(57.5), BZ(-4.6)); }
  // crane
  const col = '#56b4e9';
  g.fillStyle = col;
  g.fillRect(X(33), BZ(30), 0.9 * k, 30 * k); g.fillRect(X(53), BZ(30), 0.9 * k, 30 * k);
  g.fillRect(X(-1), BZ(31), 59 * k, 1.2 * k);
  // spreader
  const sp = spreader(b);
  g.strokeStyle = '#cfd6db'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(sp.x), BZ(30.4)); g.lineTo(X(sp.x), BZ(sp.z + 2.7)); g.stroke();
  g.fillStyle = '#eee'; g.fillRect(X(sp.x - 1.6), BZ(31.3), 3.2 * k, 1 * k); // trolley
  if (b.move?.box === 'HATCH') { g.fillStyle = '#59636a'; g.fillRect(X(sp.x - 7), BZ(sp.z + 1), 14 * k, 1 * k); }
  else if (b.move?.box) drawBox(sp.x, sp.z, b.move.box);
  g.fillStyle = '#f0e442'; g.fillRect(X(sp.x - 1.3), BZ(sp.z + 2.75), 2.6 * k, 0.3 * k);
  if (b.move && b.move.gantry && sp.gantry) { badge(X(20), BZ(22), b.move.label.includes('back') ? 'gantrying back from bay 14…' : 'gantrying to bay 14…', '#56b4e9'); }
  // labels
  g.fillStyle = 'rgba(255,255,255,.55)'; g.font = `${Math.max(9, 1.15 * k)}px system-ui`; g.textAlign = 'center';
  g.fillText('deck', X(8), BZ(2)); g.fillText('hold', X(11.6), BZ(-7));
  g.fillText('← seaside', X(4.5), BZ(-6)); g.fillText('landside →', X(51), BZ(-6.5));
  // bay 14 inset (target for the hatch cover)
  g.fillStyle = b.hatch === 'bay14' ? '#2c3a44' : 'rgba(255,255,255,.06)'; rr(X(1), BZ(27), 15 * k, 5 * k, 4); g.fill();
  g.fillStyle = 'rgba(255,255,255,.75)'; g.font = `${Math.max(9, 1.1 * k)}px system-ui`; g.textAlign = 'left';
  g.fillText(b.hatch === 'bay14' ? 'Bay 14: our cover on its hatch' : 'Bay 14 (next bay along): hatch', X(1.8), BZ(25.4));
  g.fillStyle = b.hatch === 'bay14' ? '#59636a' : '#454f56'; g.fillRect(X(2.5), BZ(23.6), 12 * k, 0.8 * k);
  // targets
  if (b.prompt) {
    const pulse = 0.55 + 0.45 * Math.sin(now * 5);
    for (const tg of b.prompt.targets) {
      const r = targetRect(b, tg)!;
      g.strokeStyle = `rgba(240,228,66,${pulse})`; g.lineWidth = 3; rr(r.x - 2, r.y - 2, r.w + 4, r.h + 4, 4); g.stroke();
      if (tg.k === 'wait') {
        g.fillStyle = 'rgba(12,16,19,.92)'; rr(r.x, r.y, r.w, r.h, 6); g.fill();
        g.fillStyle = '#f0e442'; g.font = `bold ${Math.max(10, 1.3 * k)}px system-ui`; g.textAlign = 'center';
        g.fillText(`Wait for ${b.lateBox?.id ?? 'it'}`, r.x + r.w / 2, r.y + r.h / 2 + 4);
      }
    }
  }
}
function drawBox(x: number, z: number, box: Box): void {
  const k = view.s;
  const col = box.pod === 'SAL' ? '#cc79a7' : box.out ? '#3d8fc4' : '#d18a12';
  g.fillStyle = col; g.fillRect(X(x - 1.2), BZ(z + 2.45), 2.4 * k, 2.4 * k);
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1; g.strokeRect(X(x - 1.2), BZ(z + 2.45), 2.4 * k, 2.4 * k);
  if (k > 5) { g.fillStyle = 'rgba(0,0,0,.7)'; g.font = `bold ${Math.max(8, 0.85 * k)}px system-ui`; g.textAlign = 'center'; g.fillText(box.pod === 'SAL' ? 'SAL' : box.cls ?? '', X(x), BZ(z + 0.95)); }
}
/** Where the spreader is: lock, hoist up, (gantry), trolley across, hoist down, unlock. */
function spreader(b: BaySim): { x: number; z: number; gantry: boolean } {
  const m = b.move;
  if (!m) return { x: 34.5, z: 17, gantry: false };
  const up = (17 - m.from.z) / 1.5, across = Math.abs(m.to.x - m.from.x) / 3, dn = (17 - m.to.z) / 1.5;
  let t = m.t;
  if (t < 6) return { x: m.from.x, z: m.from.z, gantry: false }; t -= 6;
  if (t < up) return { x: m.from.x, z: m.from.z + t * 1.5, gantry: false }; t -= up;
  if (t < m.gantry) return { x: m.from.x, z: 17, gantry: true }; t -= m.gantry;
  if (t < across) return { x: m.from.x + Math.sign(m.to.x - m.from.x) * t * 3, z: 17, gantry: false }; t -= across;
  if (t < dn) return { x: m.to.x, z: 17 - t * 1.5, gantry: false };
  return { x: m.to.x, z: m.to.z, gantry: false };
}

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(nowMs: number): void {
  const dt = Math.min(0.1, (nowMs - last) / 1000); last = nowMs;
  const now = nowMs / 1000;
  if (!paused && !ended) {
    let game = dt * speed;
    while (game > 0) { const step = Math.min(0.5, game); if (ship) ship.step(step); else if (bay) bay.step(step); game -= step; }
  }
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').textContent = ''; }
  const r = cv.getBoundingClientRect();
  if (Math.abs(r.width * (window.devicePixelRatio || 1) - cv.width) > 2 || Math.abs(r.height * (window.devicePixelRatio || 1) - cv.height) > 2) fit();
  if (ship) drawShip(ship, now); else if (bay) drawBay(bay, now);
  // header
  $('pause').textContent = paused ? '▶ Play' : '⏸';
  for (const b of $('speeds').querySelectorAll('button')) b.classList.toggle('on', Number((b as HTMLElement).dataset.v) === speed);
  if (ship) { $('clock').textContent = clock(ship.t); $('goal').textContent = `Sail by ${clock(ship.window)}`; }
  else if (bay) { $('clock').textContent = clockB(bay.t); $('goal').textContent = 'Bay 10'; }
  const hint = ship
    ? sel >= 0 ? `${ship.tractors[sel].name} selected: tap a crane (or its card) to send it there.` : setup.mode === 'gang' ? 'Tractors are coloured by gang. Tap one, then a crane, to move it to that crane\'s gang.' : setup.mode === 'hand' ? 'Tractors with a pulsing amber dot wait for orders: tap one, then a crane.' : 'The computer dispatches. Tap a tractor, then a crane, to override its next job.'
    : bay?.prompt ? 'Tap a highlighted spot on the picture.' : '';
  if ($('hint').textContent !== hint) $('hint').textContent = hint;
  const hl = document.querySelector('.hintline'); if (hl && hl.textContent !== hint) hl.textContent = hint;
  renderSide();
  if (ship?.done && !ended) endShip(ship);
  if (bay && bay.phase === 'done' && !ended) endBay(bay);
  requestAnimationFrame(frame);
}
showSetup();
fit();
requestAnimationFrame(frame);
// Test hook for the smoke script: where things are on screen.
(window as unknown as { __demo: unknown }).__demo = {
  tractorAt: (i: number) => { if (!ship) return null; const p = ship.pos(ship.tractors[i]); const r = cv.getBoundingClientRect(); return { x: r.left + X(p.x), y: r.top + Y(p.y) }; },
  craneAt: (i: number) => { if (!ship) return null; const r = cv.getBoundingClientRect(); return { x: r.left + X(ship.cranes[i].x), y: r.top + Y(-40) }; },
  targetAt: (i: number) => { if (!bay?.prompt) return null; const t = targetRect(bay, bay.prompt.targets[i]); const r = cv.getBoundingClientRect(); return t ? { x: r.left + t.x + t.w / 2, y: r.top + t.y + t.h / 2 } : null; },
  state: () => ship ? { t: ship.t, gangs: ship.tractors.map((t) => t.gang), jobs: ship.tractors.map((t) => t.job?.crane ?? -1), done: ship.done } : bay ? { t: bay.t, phase: bay.phase, prompt: bay.prompt?.kind ?? null, decided: bay.decided } : null,
};
