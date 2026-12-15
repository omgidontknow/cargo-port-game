/**
 * Shift manager demo: page, drawing and input. The sim (sim.ts) is headless; this file only reads it and sends
 * commands. Branch preview only.
 */
import { BerthSim, START, SAIL_PREP_S, NEXT_TIDE_S, SHORT_MAX, RAIL_W, RAIL_E, OT_ARRIVE_S, GANG_WALK_S, OT_MIN_H, REALISM, CAUSE_TEXT, bayLabel, clock, dur, type Crane, type Cmd, type DevCall, type Ship } from './sim';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), ctx = cv.getContext('2d')!;
// Crane colours stay clear of the status colours (green ok, amber warning, red problem, yellow selected).
const CRANE_COL = ['#56b4e9', '#a78bfa', '#e48bd6', '#7fd0c6'];
const SHIP_COL = ['#c9d4dc', '#d9c9a8'];
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1 + Math.floor(Math.random() * 9999);
let sim = new BerthSim(seed);
let speed = 90, paused = true, autoPause = true, acc = 0;
let selCrane = -1;
let seenRadio = 0;
let started = false;
let callPause = false;
const acked = new Set<string>();
let openAsks = 0;
/** An option under the pointer: its forecast for both ships, shown in the KPI bar. */
type Left = { dis: number; load: number };
let pv: { star: number; kes: number; kesLeft?: Left; label: string } | null = null;
const mins = (s: number) => Math.round(s / 60);
// The deadline the cranes work to is the LAST BOX aboard: after it, ~20 min of lashing checks, pilot aboard and lines off
// before she sails (the Star, Northline's window) or is off the berth (Kestrel, the tide). Forecasts arrive as sailing times.
const lastBy = (s: Ship) => s.deadline - SAIL_PREP_S;
const lb = (sail: number) => sail - SAIL_PREP_S;
const prepM = SAIL_PREP_S / 60;
const sailWhy = (s: Ship) => (s.kind === 'tide' ? `off the berth ${clock(s.deadline)} for the tide` : `sails ${clock(s.deadline)}, ${s.line}'s window`);
const SHORT: Record<string, string> = { tractor: 'no tractors', blocked: 'blocked', down: 'broken down' };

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
function send(...cmds: Cmd[]): boolean {
  for (const cmd of cmds) {
    const err = sim.command(cmd);
    if (err) { toast(err, true); seenRadio = sim.radio.length; refresh(true); return false; }
  }
  seenRadio = sim.radio.length; // replies to your own decisions never pause the game
  refresh(true);
  return true;
}
let toastT = 0;
function toast(text: string, err = false, ms = 2600): void { const el = $('toast'); el.textContent = text; el.className = err ? 'err' : ''; toastT = performance.now() + ms; }

// ------------------------------------------------------------------ the decisions on offer, each with its forecast
interface Opt { act: string; label: string; note: string; cmds: Cmd[]; star: number; kes: number; kesLeft?: Left; why?: string }
const other = (b: number) => (b === 1 ? 2 : 1);
/** Everything the manager could do with this crane now (blocked ones carry the reason). */
function craneOpts(c: Crane): Opt[] {
  const out: Opt[] = [];
  const shipName = (b: number) => (b === 1 ? 'the Star' : 'Kestrel');
  const mk = (act: string, label: string, note: string, cmds: Cmd[], change: Parameters<BerthSim['whatIf']>[0], why = ''): Opt => {
    const w = why ? { star: 0, kes: 0, kesLeft: undefined } : sim.whatIf(change);
    return { act, label, note, cmds, star: w.star, kes: w.kes, kesLeft: w.kesLeft, why };
  };
  if (c.berth) {
    const to = other(c.berth);
    out.push(mk(`move:${c.id}`, `Move ${c.name} across to berth ${to} (${shipName(to)})`, `${to === 2 && !sim.ships[1].doneAt && !sim.ships[0].doneAt ? 'forecast assumes it comes back when Kestrel is done · ' : ''}boom up, gantry, boom down: ~${Math.round((480 + Math.abs(c.pos - (to === 2 ? 11 : 7)) * 25) / 60)} min without moves`, [{ c: 'move', crane: c.id }], [{ crane: c.id, berth: to, back: to === 2 }], sim.canMove(c)));
    out.push(mk(`park:${c.id}`, `Park ${c.name} (off ${shipName(c.berth)})`, 'frees its gang (to man another crane, or to send the overtime gang home)', [{ c: 'standDown', crane: c.id }], [{ crane: c.id, berth: 0 }], sim.canStandDown(c)));
  } else {
    const to = c.parkWest ? 1 : 2;
    const why = sim.canMan(c);
    if (!why) out.push(mk(`man:${c.id}`, `Man ${c.name} on berth ${to} (${shipName(to)})`, `a free gang walks over: ~${GANG_WALK_S / 60} min`, [{ c: 'man', crane: c.id }], [{ crane: c.id, berth: to, avail: sim.t + GANG_WALK_S }]));
    else if (sim.freeGangs() <= 0 && !sim.ot.called) out.push(mk(`ot:${c.id}`, `Call the overtime gang to man ${c.name} on berth ${to} (${shipName(to)})`, `in ~${OT_ARRIVE_S / 60} min; at least ${OT_MIN_H} h paid`, [{ c: 'callOT' }, { c: 'man', crane: c.id }], [{ crane: c.id, berth: to, avail: sim.t + OT_ARRIVE_S }], to === 2 && sim.ships[1].doneAt ? 'Kestrel is finished: nothing to work on berth 2.' : ''));
    else out.push(mk(`man:${c.id}`, `Man ${c.name} on berth ${to} (${shipName(to)})`, '', [], [], why));
  }
  return out;
}
/** Kestrel past her last-box time: the line sails short (exports left behind) or she waits for the next tide. */
function kesFate(sail: number, left?: Left): { cls: string; short: string; long: string } {
  const n = sim.shortFor(sail, left);
  return n !== null ? { cls: 'warn', short: `sails short ~${n}`, long: `sails short, ~${n} export${n === 1 ? '' : 's'} left behind` } : { cls: 'bad', short: 'misses the tide', long: 'misses the tide' };
}
/** The forecast line under an option: both ships, against their deadlines, with the change from now. */
function effect(o: Opt): string {
  const [star, kes] = sim.ships, now = { star: sim.sailAt(0), kes: sim.sailAt(1) };
  const d = (a: number, b: number) => { if (!isFinite(a) || !isFinite(b)) return ''; const m = mins(a - b); return m ? ` <span class="${m > 0 ? 'bad' : 'ok'}">${m > 0 ? '+' : '−'}${Math.abs(m)}</span>` : ''; };
  const s = (sh: Ship, v: number, base: number) => sh.sailed ? `${sh.short === 'S' ? 'Star' : 'Kestrel'} gone` : !isFinite(v) ? `<span class="bad">${sh.short === 'S' ? 'Star' : 'Kestrel'}: no crane</span>` : sh.kind === 'tide' && v > sh.deadline ? `<span class="${kesFate(v, o.kesLeft).cls}">Kestrel ${kesFate(v, o.kesLeft).short}</span>` : `<span class="${v > sh.deadline ? 'bad' : 'ok'}">${sh.short === 'S' ? 'Star' : 'Kestrel'} ~${clock(lb(v))}</span>${d(v, base)}`;
  return `${s(star, o.star, now.star)} · ${s(kes, o.kes, now.kes)}`;
}
function optBtn(o: Opt, primary = false): string {
  if (o.why) return `<button class="opt" disabled><span>${o.label}</span><small>${o.why}</small></button>`;
  return `<button class="opt${primary ? ' primary' : ''}" data-act="${o.act}" data-pv='${JSON.stringify({ star: o.star, kes: o.kes, kesLeft: o.kesLeft, label: o.label })}'><span>${o.label}</span><small>${effect(o)}</small>${o.note ? `<small class="nt">${o.note}</small>` : ''}</button>`;
}
/** Options from every crane that change something (not blocked), best for the ships first. */
function bestOpts(filter: (o: Opt) => boolean): Opt[] {
  return sim.cranes.flatMap(craneOpts).filter((o) => !o.why && filter(o));
}
function prioOpts(): Opt[] {
  return ([1, 0, 2] as const).filter((b) => b !== sim.priority).map((b) => { const w = sim.whatIf([], b); return { act: `prio:${b}`, label: b ? `Tractors favour berth ${b}` : 'Tractors even', note: b ? `${b === 1 ? 'Star' : 'Kestrel'}'s cranes get a bigger share; the other berth's cranes wait more` : 'each working crane an even share', cmds: [{ c: 'priority', berth: b }], star: w.star, kes: w.kes, kesLeft: w.kesLeft }; });
}

// ------------------------------------------------------------------ the quay (canvas)
let W = 0, H = 0, P = 0;
const bx = (pos: number) => (pos - RAIL_W + 0.5) * P;
const Y = { hullTop: 0, hullBot: 0, deck: 0, rail: 0, lane0: 0, laneGap: 0, yard: 0 };
function resize(): void {
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  W = r.width; H = r.height; cv.width = Math.round(W * d); cv.height = Math.round(H * d); ctx.setTransform(d, 0, 0, d, 0, 0);
  P = W / (RAIL_E - RAIL_W + 1);
  Y.hullTop = H * 0.12; Y.hullBot = H * 0.5; Y.deck = Y.hullTop + (Y.hullBot - Y.hullTop) * 0.45;
  Y.rail = H * 0.57; Y.lane0 = H * 0.7; Y.laneGap = Math.max(6, H * 0.045); Y.yard = H * 0.86;
}
addEventListener('resize', () => { resize(); refresh(true); });
// The lanes above the quay grow and shrink with the night: keep the canvas at its real size.
new ResizeObserver(() => { const r = cv.getBoundingClientRect(); if (Math.abs(r.width - W) > 0.5 || Math.abs(r.height - H) > 0.5) { resize(); draw(); } }).observe(cv);
function rr(x: number, y: number, w: number, h: number, r: number): void { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

function draw(): void {
  ctx.clearRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, 0, Y.rail);
  g.addColorStop(0, '#0d2333'); g.addColorStop(1, '#123247');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, Y.rail - 6);
  ctx.fillStyle = '#2a3136'; ctx.fillRect(0, Y.rail - 6, W, H - Y.rail + 6);
  ctx.fillStyle = '#353d43'; ctx.fillRect(0, Y.rail - 6, W, 3);
  ctx.strokeStyle = '#4b555c'; ctx.lineWidth = 1;
  for (const y of [Y.rail - 1, Y.rail + 9]) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  // Berth marks on the quay edge.
  ctx.font = '600 10px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#7d8a94';
  for (const s of sim.ships) {
    const a = bx(sim.bays[s.bays[0]].pos - 0.7), b = bx(sim.bays[s.bays[s.bays.length - 1]].pos + 0.7);
    ctx.fillRect(a, Y.rail - 6, 2, 6); ctx.fillRect(b, Y.rail - 6, 2, 6);
    ctx.fillText(`BERTH ${s.berth}`, (a + b) / 2, Y.rail + 4 + 16 * 0 - 8 + 10);
  }
  // Yard blocks behind each berth: its ship's boxes.
  for (const s of sim.ships) {
    const cx = bx(s.yardX);
    for (let r = 0; r < 2; r++) for (let k = -4; k <= 4; k++) {
      ctx.fillStyle = s.id ? ['#6b5a3a', '#4f6b5a', '#7a5a4a'][(r + k + 9) % 3] : ['#7f5a3a', '#3f6b8a', '#6b7a3a', '#8a4a4a'][(r + k + 8) % 4];
      ctx.fillRect(cx + k * P * 0.55 - P * 0.24, Y.yard + r * (Y.laneGap * 0.95), P * 0.48, Y.laneGap * 0.75);
    }
    ctx.fillStyle = '#9aa8b3'; ctx.font = '600 10px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(`YARD · ${s.short === 'S' ? 'STAR' : 'KESTREL'}`, cx, H - 3);
  }
  // Ships: hulls, bay bars (blue to come off, amber to go on), name and deadline.
  const maxB = 22;
  for (const s of sim.ships) {
    if (s.sailed) {
      const x0 = bx(sim.bays[s.bays[0]].pos - 0.6), x1 = bx(sim.bays[s.bays[s.bays.length - 1]].pos + 0.6);
      ctx.fillStyle = '#6f7d88'; ctx.font = '600 11px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(`${s.name} sailed ${clock(s.sailed)}`, (x0 + x1) / 2, (Y.hullTop + Y.hullBot) / 2);
      continue;
    }
    const x0 = bx(sim.bays[s.bays[0]].pos - 0.6), x1 = bx(sim.bays[s.bays[s.bays.length - 1]].pos + 0.45);
    ctx.fillStyle = '#1c2a33'; ctx.strokeStyle = '#4f6270'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x0, Y.hullTop); ctx.lineTo(x1, Y.hullTop); ctx.quadraticCurveTo(x1 + P * 1.1, (Y.hullTop + Y.hullBot) / 2, x1, Y.hullBot); ctx.lineTo(x0, Y.hullBot); ctx.quadraticCurveTo(x0 - P * 0.45, (Y.hullTop + Y.hullBot) / 2, x0, Y.hullTop); ctx.closePath(); ctx.fill(); ctx.stroke();
    const fc = sim.sailAt(s.id), late = fc > s.deadline;
    ctx.font = '600 10px system-ui'; ctx.textAlign = 'left'; ctx.fillStyle = SHIP_COL[s.id];
    const nm = P < 22 ? s.name.replace('MV ', '').replace('Coldharbour ', '') : s.name;
    ctx.fillText(nm, x0, Y.hullTop - 4);
    ctx.textAlign = 'right'; ctx.fillStyle = late ? '#ffb79f' : '#8fd3ae';
    ctx.fillText(`last box by ${clock(lastBy(s))} · ${s.kind === 'tide' ? 'tide' : 'sails'} ${clock(s.deadline)}`, x1 + P * 0.6, Y.hullTop - 4);
    for (const i of s.bays) {
      const b = sim.bays[i], cx = bx(b.pos), w = P * 0.8, hx = cx - w / 2;
      ctx.fillStyle = '#22323c'; rr(hx, Y.hullTop + 4, w, Y.hullBot - Y.hullTop - 8, 2); ctx.fill();
      const room = Y.hullBot - Y.hullTop - 14;
      const bar = (x: number, n: number, col: string) => { if (n <= 0) return; const h = Math.max(2, (Math.min(n, maxB) / maxB) * room); ctx.fillStyle = col; rr(x, Y.hullBot - 6 - h, w * 0.4 - 1, h, 1.5); ctx.fill(); };
      bar(hx + 1, b.dis, '#4f9fd6'); bar(hx + w * 0.5, b.load, '#e0a73c');
      const rem = b.dis + b.load;
      ctx.textAlign = 'center'; ctx.font = `700 ${P < 20 ? 9 : 11}px system-ui`; ctx.fillStyle = rem ? '#e8edf1' : '#6f7d88';
      ctx.fillText(rem ? String(b.num).padStart(2, '0') : '✓', cx, Y.hullBot + 12);
      const own = sim.cranes.find((c) => c.queue.includes(i));
      if (own && rem) { ctx.fillStyle = CRANE_COL[own.id]; ctx.fillRect(hx + 1, Y.hullBot + 15, w - 2, 3); }
    }
  }
  // Arno: at the pilot station or at anchor, off the east end.
  if (sim.arno.told && !sim.ships[1].sailed) {
    const atAnchor = sim.t >= sim.arno.arrive;
    ctx.textAlign = 'right'; ctx.font = '600 10px system-ui'; ctx.fillStyle = atAnchor ? '#f0b84a' : '#9fb0bc';
    ctx.fillText(atAnchor ? '⚓ MV Arno at anchor' : `MV Arno · ETA ${clock(sim.arno.eta)}`, W - 4, 12);
  }
  // Tractors: out lanes, back lanes, under the cranes, in the yard.
  const atBay = new Map<number, number>();
  for (const tr of sim.tractors) {
    let x = sim.tractorX(tr), y: number;
    if (tr.state === 'atCrane') { const k = atBay.get(tr.bay) ?? 0; atBay.set(tr.bay, k + 1); x = sim.bays[tr.bay].pos + (k - 0.5) * 0.36; y = Y.lane0 - Y.laneGap * 0.9; }
    else if (tr.state === 'toCrane' || tr.state === 'toPick') y = Y.lane0 + (tr.id % 2) * Y.laneGap * 0.5;
    else if (tr.state === 'toDrop' || tr.state === 'back') y = Y.lane0 + Y.laneGap * 1.2 + (tr.id % 2) * Y.laneGap * 0.5;
    else { // free, pick, drop: in a slot at its yard block
      const yb = Math.abs(tr.x1 - sim.ships[0].yardX) < Math.abs(tr.x1 - sim.ships[1].yardX) ? 0 : 1, slot = sim.tractors.filter((o) => o.id < tr.id && (o.state === 'free' || o.state === 'pick' || o.state === 'drop') && (Math.abs(o.x1 - sim.ships[0].yardX) < Math.abs(o.x1 - sim.ships[1].yardX) ? 0 : 1) === yb).length;
      x = sim.ships[yb].yardX - 2.6 + (slot % 6) * 0.42; y = Y.yard - Y.laneGap * 1.3 - Math.floor(slot / 6) * Y.laneGap * 0.6;
    }
    const tw = Math.min(18, P * 0.55), th = Math.max(5, Y.laneGap * 0.5), px = bx(x);
    ctx.fillStyle = '#e7d36a'; rr(px - tw / 2, y, tw * 0.32, th, 1.5); ctx.fill();
    ctx.fillStyle = '#4b5359'; ctx.fillRect(px - tw / 2 + tw * 0.34, y + th * 0.35, tw * 0.66, th * 0.4);
    if (tr.laden) { ctx.fillStyle = tr.kind === 'dis' ? '#4f9fd6' : '#e0a73c'; ctx.fillRect(px - tw / 2 + tw * 0.34, y - 1, tw * 0.66, th * 0.8); }
  }
  // Cranes: legs on the rail, boom over the ship (raised while crossing), trolley moving when working.
  for (const c of sim.cranes) {
    const cx = bx(c.pos), col = CRANE_COL[c.id], lw = P * 0.42, sel = c.id === selCrane;
    const up = c.state === 'boom' || (c.crossing && (c.boomUp || c.state === 'gantry' || c.state === 'settle')) || c.state === 'parked' || c.state === 'parking' || c.state === 'manning';
    ctx.globalAlpha = c.state === 'parked' ? 0.08 : 0.16; ctx.fillStyle = col; ctx.fillRect(cx - lw, (up ? Y.deck : Y.hullTop) - 2, lw * 2, Y.rail - (up ? Y.deck : Y.hullTop) + 8); ctx.globalAlpha = 1;
    ctx.strokeStyle = c.state === 'parked' ? '#5d6a73' : col; ctx.lineWidth = 3;
    const top = up ? Y.deck : Y.hullTop - 6;
    ctx.beginPath(); ctx.moveTo(cx - lw, Y.rail + 8); ctx.lineTo(cx - lw, top); ctx.moveTo(cx + lw, Y.rail + 8); ctx.lineTo(cx + lw, top); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx - lw, top); ctx.lineTo(cx + lw, top); ctx.moveTo(cx - lw, Y.rail - 14); ctx.lineTo(cx + lw, Y.rail - 14); ctx.stroke();
    if (up && c.state !== 'parked') { ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx, top - (Y.deck - Y.hullTop) * 0.9); ctx.stroke(); }
    let ty = Y.rail - 20;
    if (c.state === 'work') { const ph = (c.timer % 110) / 110; ty = Y.deck + (Y.rail - 20 - Y.deck) * (0.5 + 0.5 * Math.cos(ph * Math.PI * 2)); }
    if (c.state !== 'parked') { ctx.fillStyle = '#f3f6f8'; ctx.fillRect(cx - lw * 0.55, ty - 3, lw * 1.1, 6); }
    const tag = c.state === 'down' ? 'DOWN' : c.state === 'parked' ? 'no gang' : c.state === 'manning' ? `gang ${clock(c.manAt)}` : c.state === 'parking' ? 'parking' : c.state === 'boom' ? 'boom up' : c.crossing ? 'crossing' : c.state === 'wait' ? SHORT[c.cause!] : c.state === 'gantry' ? 'moving' : c.berth && !c.queue.length && !c.work ? 'no work' : '';
    ctx.font = '700 11px system-ui'; ctx.textAlign = 'center';
    const tw = Math.max(ctx.measureText(c.name).width, tag ? ctx.measureText(tag).width : 0) + 10;
    ctx.fillStyle = 'rgba(10,14,17,.9)'; rr(cx - tw / 2, Y.rail + 12, tw, tag ? 28 : 16, 4); ctx.fill();
    ctx.strokeStyle = sel ? '#f0e442' : col; ctx.lineWidth = sel ? 2 : 1; ctx.stroke();
    ctx.fillStyle = col; ctx.fillText(c.name, cx, Y.rail + 24);
    if (tag) { ctx.fillStyle = c.state === 'down' ? '#ff8a66' : c.state === 'wait' || tag === 'no work' ? '#f0b84a' : '#9fb0bc'; ctx.font = '600 10px system-ui'; ctx.fillText(tag, cx, Y.rail + 36); }
  }
}
cv.addEventListener('click', (e) => {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left;
  const c = [...sim.cranes].sort((a, b) => Math.abs(bx(a.pos) - x) - Math.abs(bx(b.pos) - x))[0];
  selCrane = c && Math.abs(bx(c.pos) - x) < Math.max(P, 22) && c.id !== selCrane ? c.id : -1;
  refresh(true);
});

// ------------------------------------------------------------------ crane lanes, grouped by berth
const NOW_AT = 0.04;
let T0 = START, T1 = START + 9 * 3600;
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
function pct(t: number): number { return Math.max(0, Math.min(100, ((t - T0) / (T1 - T0)) * 100)); }
function fitLabel(w: number, ...opts: string[]): string { for (const o of opts) if (w - 10 >= o.length * 6.2) return o; return w >= 12 ? 'ⓘ' : ''; }
function kpis(): string {
  const [star, kes] = sim.ships;
  const k = (lab: string, val: string, tip: string, cls = '') => `<div class="kpi ${cls}" title="${tip}"><small>${lab}</small><b>${val}</b></div>`;
  const sv = (s: Ship, v: number) => s.sailed ? `${s.missedTide ? 'missed tide' : 'sailed'} ${clock(s.sailed)}` : isFinite(v) ? `~${clock(lb(v))}` : 'no crane';
  const fS = pv ? pv.star : sim.sailAt(0), fK = pv ? pv.kes : sim.sailAt(1);
  const spare = (s: Ship, v: number) => (isFinite(v) ? mins(s.deadline - v) : -999);
  const sS = spare(star, fS), sK = spare(kes, fK);
  const arno = sim.arno.told ? Math.max(0, mins(sim.offBerth(fK, pv?.kesLeft) + 1800 - sim.arno.eta)) : 0; // from the agent's ETA, not the true arrival
  const gangsUsed = sim.cranes.filter((c) => c.berth).length;
  const pvTag = pv ? ` <span class="dl">if: ${pv.label}</span>` : '';
  return `<div class="kpis">${k('Star last box', `${sv(star, fS)} <span class="sb">${star.sailed ? '' : sS >= 0 ? `${dur(sS)} spare` : `${dur(-sS)} late`}</span>`, `The Star's last box must be aboard by ${clock(lastBy(star))}: she ${sailWhy(star)}, and needs ${prepM} min after the last box for lashing checks, pilot and lines off. Forecast: when her last crane finishes.`, star.sailed ? '' : sS >= 0 ? 'ok' : 'bad')}${k('Kestrel last box', `${sv(kes, fK)} <span class="sb">${kes.sailed ? (kes.shortShipped ? `short ${kes.shortShipped}` : '') : sK >= 0 ? `${dur(sK)} spare` : kesFate(fK, pv?.kesLeft).short}</span>`, `Kestrel's last box must be aboard by ${clock(lastBy(kes))}: she must be ${sailWhy(kes)} (${prepM} min after the last box for lashing checks, pilot and lines off). If she isn't finished, Skerry sail short when every import is off and ${SHORT_MAX} exports or fewer are left; otherwise she waits ~12½ h for the next tide.`, kes.sailed ? (kes.missedTide ? 'bad' : kes.shortShipped ? 'warn' : '') : sK >= 0 ? 'ok' : kesFate(fK, pv?.kesLeft).cls)}${sim.arno.told ? k('Arno', arno ? `anchors ~${dur(arno)}` : `berths ${clock(Math.max(sim.arno.eta, sim.offBerth(fK, pv?.kesLeft) + 1800))}`, `MV Arno, ETA ${clock(sim.arno.eta)} (the agent's word). She can berth 30 min after Kestrel is off.`, arno ? 'arno warn' : 'ok') : ''}${k('Gangs', `${gangsUsed}/${sim.gangs()}${sim.ot.called && !sim.ot.released ? ' <span class="sb">incl. overtime</span>' : ''}`, 'Gangs on cranes / gangs on shift. A crane needs a gang to work.')}${sim.ot.called ? k('Overtime', `${sim.otHours().toFixed(1)} h`, `Overtime gang hours paid (at least ${OT_MIN_H})`) : ''}${pvTag ? `<div class="kpi" style="border-color:var(--warn)"><small>Preview</small><b class="dl" style="font-size:12px">${pv!.label}</b></div>` : ''}</div>`;
}
function lanes(): void {
  const head = innerWidth < 820 ? 104 : 188;
  lanesEl.style.setProperty('--head', `${head}px`);
  const latest = Math.max(...sim.ships.map((s) => (s.sailed ? s.sailed : isFinite(sim.sailAt(s.id)) ? sim.sailAt(s.id) : s.deadline)), sim.ships[0].deadline);
  const ahead = Math.max(latest + 30 * 60, sim.t + 4 * 3600) - sim.t, span = ahead / (1 - NOW_AT);
  T0 = sim.t - NOW_AT * span; T1 = sim.t + ahead;
  const step = (T1 - T0) / 3600 > 7 && innerWidth < 820 ? 7200 : 3600;
  let h = kpis() + '<div class="axis">';
  for (let t = Math.ceil(T0 / step) * step; t <= T1; t += step) h += `<span style="left:${pct(t)}%">${clock(t)}</span>`;
  h += '</div>';
  const trackW = Math.max(100, lanesEl.clientWidth - 16 - head);
  const group = (berth: 0 | 1 | 2) => sim.cranes.filter((c) => (berth ? c.berth === berth : !c.berth));
  for (const berth of [1, 2, 0] as const) {
    const cs = group(berth);
    const ship = berth ? sim.ships.find((s) => s.berth === berth)! : null;
    if (!berth && !cs.length) continue;
    if (ship) {
      const fc = sim.sailAt(ship.id), sp = isFinite(fc) ? mins(ship.deadline - fc) : -999;
      const state = ship.sailed ? `<span class="${ship.missedTide ? 'bad' : 'ok'}">${ship.missedTide ? `missed the tide · sails ${clock(ship.sailed)}` : `sailed ${clock(ship.sailed)}${ship.shortShipped ? `, ${ship.shortShipped} exports short` : ''}`}</span>` : ship.shortShipped ? `<span class="warn">sailing short on the tide · ${ship.shortShipped} exports left behind</span>` : ship.doneAt ? `<span class="ok">last box aboard ${clock(ship.doneAt)} · ${ship.kind === 'tide' ? 'off' : 'sails'} ~${clock(fc)}</span>` : !cs.length ? '<span class="bad">no crane</span>' : `forecast ~${clock(lb(fc))} <span class="${sp >= 0 ? 'ok' : 'bad'}">${sp >= 0 ? `${dur(sp)} spare` : ship.kind === 'tide' ? kesFate(fc).long : `${dur(-sp)} late`}</span>`;
      h += `<div class="bh"><b style="color:${SHIP_COL[ship.id]}">Berth ${berth} · ${ship.name}</b><span class="tag2">${ship.line}</span><span class="dlx">last box by <b>${clock(lastBy(ship))}</b></span><span class="sb" title="${prepM} min after the last box: lashing checks, pilot aboard, lines off">${sailWhy(ship)}</span>${state}<span class="sb">${sim.movesLeft(ship.id)} moves left</span></div>`;
    } else h += `<div class="bh"><b>Parked</b><span class="sb">no gang</span></div>`;
    for (const c of cs) {
      const plan = sim.plan(c), fc = plan.length ? plan[plan.length - 1].end : 0;
      const st = c.state === 'parked' ? 'no gang' : c.state === 'manning' ? `gang at ${clock(c.manAt)}` : c.state === 'parking' ? 'parking' : c.state === 'down' ? 'broken down' : c.state === 'boom' || c.crossing ? 'crossing' : c.state === 'wait' ? SHORT[c.cause!] : c.state === 'gantry' ? 'moving' : c.state === 'work' && c.work ? `on ${bayLabel(sim.bays[c.work.bay], sim.ships)}` : c.queue.length ? 'lining up' : 'no work';
      const cls = c.state === 'down' ? 'b' : c.state === 'wait' || st === 'no work' ? 'w' : '';
      const mv = c.berth ? (sim.canMove(c) ? '' : `<button data-act="sel:${c.id}" title="Move ${c.name} across to berth ${other(c.berth)}">→ B${other(c.berth)}</button>`) : '';
      const btn = mv || `<button data-act="sel:${c.id}" title="What ${c.name} could do">⋯</button>`;
      h += `<div class="lane${c.berth ? '' : ' parked'}${c.id === selCrane ? ' sel' : ''}" style="--c:${CRANE_COL[c.id]}"><div class="lhead" data-act="sel:${c.id}"><span class="nm">${c.name} ${btn}</span><span class="st"><span class="${cls}" title="${c.state === 'wait' ? CAUSE_TEXT[c.cause!] : st}">${st}</span>${plan.length ? ` · done by ~${clock(fc)}` : c.berth ? '' : ' · tap to man it'}</span></div><div class="track" data-crane="${c.id}">`;
      let right = 0;
      const from = (pct(sim.t) / 100) * trackW, free = sim.freeAt(c);
      if (c.state === 'down' || c.state === 'manning' || c.state === 'boom' || c.crossing) {
        const to = Math.max(from + 30, (pct(free) / 100) * trackW);
        const lab = c.state === 'down' ? `being fixed · eng. says ~${clock(c.downGuess)}` : c.state === 'manning' ? `gang on its way · ${clock(c.manAt)}` : `crossing · ~${clock(free)}`;
        h += `<div class="band" style="left:${from}px;width:${to - from}px" data-tip="${c.name}: ${lab}"><span>${fitLabel(to - from, lab, clock(free))}</span></div>`;
        right = to;
      }
      plan.forEach((p, k) => {
        const l = Math.max((pct(p.start) / 100) * trackW, right), r = Math.max((pct(p.end) / 100) * trackW, l + 28);
        right = r;
        const b = sim.bays[p.bay];
        h += `<div title="${bayLabel(b, sim.ships)}: ${b.dis} off, ${b.load} on" class="chip${k === 0 && c.state !== 'down' && !c.crossing ? ' cur' : ''}" data-act="sel:${c.id}" style="left:${l}px;width:${r - l}px;--c:${CRANE_COL[c.id]}"><b>${innerWidth < 820 || r - l < 42 ? String(b.num).padStart(2, '0') : bayLabel(b, sim.ships)}</b><small>${b.dis + b.load}</small></div>`;
      });
      if (ship && !ship.sailed) {
        const f = sim.sailAt(ship.id);
        if (isFinite(f)) h += `<div class="vline done ${f > ship.deadline ? 'bad' : 'ok'}" style="left:${pct(lb(f))}%" title="${ship.name}: last box forecast ~${clock(lb(f))}"></div>`;
        h += `<div class="vline" style="left:${pct(lastBy(ship))}%" title="${ship.name}: last box by ${clock(lastBy(ship))} (${sailWhy(ship)})"></div>`;
      }
      // The ~20 min between the last box and sailing (lashing checks, pilot, lines off): no crane work fits here.
      if (ship && !ship.sailed && pct(lastBy(ship)) < 100) {
        const tip = `${prepM} min before ${ship.name} ${ship.kind === 'tide' ? 'is off the berth for the tide' : 'sails'} (${clock(ship.deadline)}): lashing checks, pilot aboard, lines off. Her cranes must be finished by ${clock(lastBy(ship))}, before this starts.`;
        h += `<div class="prepzone" style="left:${pct(lastBy(ship))}%;width:${Math.max(0, pct(ship.deadline) - pct(lastBy(ship)))}%" data-tip="${tip}"></div>`;
      }
      // Tide-bound: once the tide has gone, no sailing until the next one (~12½ h). The closed period is striped blue.
      if (ship && ship.kind === 'tide' && !ship.sailed && pct(ship.deadline) < 100) {
        const next = ship.deadline + NEXT_TIDE_S, tip = `Tide gone at ${clock(ship.deadline)}: ${ship.name} can't sail until the next tide, about ${clock(next)} (~12½ h). Her last box must be aboard by ${clock(lastBy(ship))} to make this one.`;
        h += `<div class="tidegone" style="left:${pct(ship.deadline)}%" data-tip="${tip}"></div>`;
      }
      h += `<div class="vline now" style="left:${pct(sim.t)}%"></div></div></div>`;
    }
    if (ship && !ship.sailed && !ship.doneAt) {
      const f = sim.sailAt(ship.id);
      if (isFinite(f)) {
        const nm = ship.short === 'S' ? 'Star' : 'Kestrel', cls = f > ship.deadline ? 'bad' : 'ok';
        const tide = ship.kind === 'tide' ? ` <em class="tl">· tide ${clock(ship.deadline)}</em>` : '';
        const dl = `last box by ${clock(lastBy(ship))}${tide}`;
        const edge = (p: number) => `left:${p}%;transform:translateX(-${p}%)`; // anchored so it never runs off either end
        const pf = pct(lb(f)), pd = pct(lastBy(ship));
        const gapPx = (Math.abs(pd - pf) / 100) * trackW, need = (`${nm} last box ~00:00 last box by 00:00 · tide 00:00`.length) * 3.6 + 16;
        h += gapPx < need
          ? `<div class="axis foot"><span class="done ${cls}" style="${edge(pf)}">${nm} ${tide ? '' : 'last box '}~${clock(lb(f))} <em style="color:#ffb79f;font-weight:400;font-style:normal">· by ${clock(lastBy(ship))}</em>${tide}</span></div>`
          : `<div class="axis foot"><span class="done ${cls}" style="${edge(pf)}">${nm} last box ~${clock(lb(f))}</span><span class="win" style="color:#ffb79f;${edge(pd)}">${dl}</span></div>`;
      }
    }
  }
  h += `<div class="tmode">Tractors <span class="sw prio">${([1, 0, 2] as const).map((b) => `<button data-act="prio:${b}" class="${sim.priority === b ? 'on' : ''}" title="${b ? `Berth ${b}'s cranes get a bigger share of the ${sim.nTractors} pooled tractors` : 'An even share for each working crane'}">${b ? `Favour B${b}` : 'Even'}</button>`).join('')}</span><span class="sb">${sim.nTractors} pooled across both berths</span></div>`;
  h += `<div class="lanehint">Tap a crane (on the quay or its lane) to cross it, park it or man it · the berth supervisors split the bays</div>`;
  put(lanesEl, h);
}
lanesEl.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (a) { act(a.dataset.act!); return; }
  const tipEl = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
  if (tipEl) toast(tipEl.dataset.tip!, false, 7000);
});

// ------------------------------------------------------------------ actions
function act(a: string): void {
  const [k, v] = a.split(':');
  const n = Number(v);
  pv = null;
  if (k === 'sel') { selCrane = selCrane === n ? -1 : n; if (selCrane >= 0 && innerWidth < 820) setTimeout(() => $('craneCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50); refresh(true); return; }
  if (k === 'ack') { acked.add(a.slice(4)); refresh(true); return; }
  if (k === 'go') { paused = false; callPause = false; refresh(true); return; }
  if (k === 'prio') { send({ c: 'priority', berth: n as 0 | 1 | 2 }); toast(n ? `Tractors favour berth ${n}` : 'Tractors shared evenly'); return; }
  if (k === 'releaseOT') { send({ c: 'releaseOT' }); return; }
  if (k === 'move' || k === 'park' || k === 'man' || k === 'ot') {
    const c = sim.cranes[n], o = craneOpts(c).find((x) => x.act === a);
    if (!o || o.why) { toast(o?.why || 'Not possible now', true); return; }
    if (send(...o.cmds)) toast(o.label);
    afterAnswer();
  }
}
/** Answering the open calls resumes a game the calls paused. */
function afterAnswer(): void { refresh(true); if (callPause && openAsks === 0) { paused = false; callPause = false; toast('Carrying on'); } }
const aside = document.querySelector('aside')!;
aside.addEventListener('pointerover', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pv]'); const n = b ? JSON.parse(b.dataset.pv!) : null; if (JSON.stringify(n) !== JSON.stringify(pv)) { pv = n; lanes(); } });
aside.addEventListener('pointerout', (e) => { if (!(e.relatedTarget as HTMLElement | null)?.closest?.('[data-pv]') && pv) { pv = null; lanes(); } });
aside.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (a) { if (a.dataset.act!.startsWith('ack:')) { act(a.dataset.act!); afterAnswer(); } else act(a.dataset.act!); }
});

// ------------------------------------------------------------------ Needs you
function needs(): string {
  let h = '';
  openAsks = 0;
  const ask = (key: string, html: string) => { if (acked.has(key)) return; openAsks++; h += html; };
  const [star, kes] = sim.ships;
  const fS = sim.sailAt(0), fK = sim.sailAt(1);
  // Kestrel heading past her tide.
  if (!kes.doneAt && fK > kes.deadline && sim.t > START + 60) {
    const fate = (o: Opt) => (o.kes <= kes.deadline ? 0 : sim.shortFor(o.kes, o.kesLeft) !== null ? 1 + (sim.shortFor(o.kes, o.kesLeft)! / 100) : 9);
    const opts = bestOpts((o) => o.kes < fK - 60).sort((a, b) => fate(a) - fate(b) || a.star - b.star).slice(0, 3);
    const n = sim.shortFor(fK), rule = `Skerry's rule: if she isn't finished by then, they sail short on the tide as long as every import is off and ${SHORT_MAX} exports or fewer are left; any more and she waits ~12½ h for the next tide, and Arno anchors behind her.`;
    const key = `kes:${kes.deadline}:${n !== null ? 's' : 'm'}`;
    ask(key, `<div class="card ask"><span class="t">${n !== null ? `Kestrel will sail short: ~${n} exports left behind` : 'Kestrel will miss the tide'}</span><p>Her last box is forecast aboard ~${isFinite(fK) ? clock(lb(fK)) : 'never'}. It must be aboard by <b>${clock(lastBy(kes))}</b> for her to be off the berth by ${clock(kes.deadline)}, when the pilot takes her out on the tide.</p><p class="sb">${rule}${n !== null ? ' Sailing short is the line\'s call, but those shippers\' boxes miss the ship.' : ''}</p><div class="acts">${opts.map((o, i) => optBtn(o, i === 0)).join('') || '<span class="sb">No crane move helps on its own now.</span>'}${prioOpts().filter((o) => o.act === 'prio:2').map((o) => optBtn(o)).join('')}<button data-act="ack:${key}">Leave it</button></div><p class="sb">Under each answer: when each ship's last box would be aboard. Hover or hold one to see it in the bar above the lanes.</p></div>`);
  }
  // The Star heading past her window.
  if (!star.doneAt && fS > star.deadline && sim.t > START + 60) {
    const opts = bestOpts((o) => o.star < fS - 60).sort((a, b) => a.star - b.star).slice(0, 3);
    ask(`star:${Math.floor(fS / 900)}`, `<div class="card ask"><span class="t">The Star will be late</span><p>Her last box is forecast aboard ~${isFinite(fS) ? clock(lb(fS)) : 'never'}, past <b>${clock(lastBy(star))}</b>: she'd miss her ${clock(star.deadline)} sailing (Northline's window).</p><div class="acts">${opts.map((o, i) => optBtn(o, i === 0)).join('') || '<span class="sb">No crane move helps on its own now.</span>'}${prioOpts().filter((o) => o.act === 'prio:1').map((o) => optBtn(o)).join('')}<button data-act="ack:star:${Math.floor(fS / 900)}">Leave it</button></div></div>`);
  }
  // A breakdown.
  for (const c of sim.cranes) if (c.state === 'down') {
    const ship = sim.ships.find((s) => s.berth === c.berth)!;
    ask(`down:${c.id}:${c.downUntil}`, `<div class="card ask"><span class="t">${c.name} broken down · ${ship.name}</span><p>Engineer says 20 to 40 minutes. ${c.name} keeps its bays (the supervisor waits for the engineer) and stays where it is on the rail.</p><div class="acts">${bestOpts((o) => o.act !== `park:${c.id}` && (ship.id ? o.kes : o.star) < sim.sailAt(ship.id) - 60).slice(0, 2).map((o) => optBtn(o)).join('')}<button data-act="ack:down:${c.id}:${c.downUntil}">Wait for the engineer</button></div></div>`);
  }
  // Kestrel finished or gone: berth 2's cranes are free.
  const idle = sim.cranes.filter((c) => c.berth && !c.queue.length && !c.work && c.state !== 'manning' && c.state !== 'down');
  if (idle.length && !sim.done) {
    const opts = idle.flatMap(craneOpts).filter((o) => !o.why);
    ask(`idle:${idle.map((c) => c.id).join(',')}:${sim.ships.filter((s) => s.doneAt).length}`, `<div class="card ask"><span class="t">${idle.map((c) => c.name).join(', ')} ${idle.length > 1 ? 'have' : 'has'} no work</span><p>A gang on a crane with nothing to do. Cross it to the other ship, or park it (and send the overtime gang home if it's on).</p><div class="acts">${opts.map((o) => optBtn(o)).join('')}${sim.ot.called && !sim.ot.released && sim.freeGangs() > 0 ? '<button data-act="releaseOT">Send the overtime gang home</button>' : ''}<button data-act="ack:idle:${idle.map((c) => c.id).join(',')}:${sim.ships.filter((s) => s.doneAt).length}">Leave them</button></div></div>`);
  }
  if (sim.ot.called && !sim.ot.released && sim.freeGangs() > 0 && !idle.length && !sim.done) h += `<div class="card"><b>A gang is free</b> and the overtime gang is on. <div class="row"><button data-act="releaseOT">Send the overtime gang home</button></div></div>`;
  if (paused && callPause && started && !sim.done) h = `<div class="card paused"><b>Paused for a call.</b> Answer below and it carries on, or let it run as it is. <div class="row"><button class="primary" data-act="go">▶ Carry on</button></div></div>` + h;
  return `<h3>Needs you</h3>${h || '<div class="card sb">Nothing right now. Calls that need a decision appear here, and the game pauses for them.</div>'}`;
}
function craneCard(): string {
  if (selCrane < 0) return `<div class="card sb">Tap a crane on the quay or its lane to see what it could do: cross to the other berth, park it, or man it. Each answer shows when each ship's last box would be aboard.</div>`;
  const c = sim.cranes[selCrane];
  const plan = sim.plan(c);
  const info = c.berth ? `berth ${c.berth} · ${plan.length ? `${plan.map((p) => bayLabel(sim.bays[p.bay], sim.ships)).join(', ')} · done by ~${clock(plan[plan.length - 1].end)}` : 'no work'}` : 'parked, no gang';
  return `<div class="card"><b style="color:${CRANE_COL[c.id]}">${c.name}</b> · ${info}<div class="acts">${craneOpts(c).map((o) => optBtn(o)).join('')}</div><p class="sb">Cranes can't pass: only the crane at the end of a berth's line, next to the other berth, can cross. Only the crane at either end of the line can park.</p></div>`;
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
  const ph = innerWidth < 820;
  for (const s of sim.ships) {
    const el = $(s.id ? 'fcK' : 'fcS'), f = sim.sailAt(s.id), late = !isFinite(f) || f > s.deadline;
    el.className = `stat ${s.sailed ? (s.missedTide ? 'late' : s.shortShipped ? 'warn' : '') : late ? (s.kind === 'tide' && isFinite(f) && sim.shortFor(f) !== null ? 'warn' : 'late') : 'ok'}`;
    const nm = s.id ? 'Kestrel' : 'Star';
    put(el, s.sailed ? `${nm} ${s.missedTide ? 'missed tide' : `sailed ${clock(s.sailed)}${s.shortShipped ? ' short' : ''}`}` : s.kind === 'tide' && isFinite(f) && f > s.deadline ? `${nm} ${kesFate(f).short}` : `${nm} last box ~${isFinite(f) ? clock(lb(f)) : '--:--'}${ph ? '' : ` <small>by ${clock(lastBy(s))}</small>`}`);
  }
  $('pause').textContent = paused ? '▶' : '⏸';
}
let lastSlow = 0;
function refresh(all = false): void {
  header(); draw();
  const now = performance.now();
  if (all || now - lastSlow > 300) { lastSlow = now; lanes(); put($('needs'), needs()); put($('craneCard'), craneCard()); radio(); }
}
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!paused && !sim.done && started) {
    acc += dt * speed;
    let n = Math.floor(acc); acc -= n;
    while (n-- > 0 && !sim.done) {
      sim.step();
      if (autoPause && sim.radio.length > seenRadio && sim.radio.slice(seenRadio).some((r) => (r.tone === 'warn' || r.tone === 'bad') && !r.fyi)) {
        seenRadio = sim.radio.length; paused = true; callPause = true; acc = 0;
        toast(innerWidth < 820 ? 'Paused: a call needs you (see below the quay)' : 'Paused: a call needs you (see Needs you, right)');
        refresh(true);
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
const DEV: [DevCall, string, string][] = [
  ['tide', 'Tide earlier', 'The pilot brings Kestrel\'s tide forward 20 min'],
  ['down', 'Crane breakdown', 'A working crane\'s hoist fails (20–50 min)'],
  ['arno', 'Arno\'s ETA', 'Arno\'s agent calls now (ETA in 3 h)'],
];
let devUsed = 0;
$('devB').onclick = () => { const d = $('dev'); d.innerHTML = `<b>Summon a call now</b>${DEV.map(([k, n, h]) => `<button data-dev="${k}">${n}<small>${h}</small></button>`).join('')}`; d.hidden = !d.hidden; };
$('dev').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-dev]'); if (!b) return;
  const err = sim.command({ c: 'dev', ev: b.dataset.dev as DevCall });
  if (err) toast(err, true); else { devUsed++; toast(`Dev: ${b.firstChild?.textContent} summoned`); $('dev').hidden = true; }
  refresh(true);
});
addEventListener('keydown', (e) => {
  if (!$('sheet').hidden) return;
  if (e.key === ' ') { e.preventDefault(); paused = !paused; callPause = false; refresh(true); }
  else if (e.key === 'Escape') { selCrane = -1; refresh(true); }
  else if (/^[1-4]$/.test(e.key)) act(`sel:${Number(e.key) - 1}`);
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
  seed = s; sim = new BerthSim(seed); devUsed = 0; selCrane = -1; radioN = -1; seenRadio = 0; callPause = false; acked.clear(); started = false; paused = true; pv = null;
  history.replaceState(null, '', `?seed=${seed}`);
  brief();
}
const QUESTIONS = `<ol class="qs">
  <li><b>Is this the next seat up?</b> Shift manager (cranes, gangs, tractors across berths) above the quay supervisor (bays on one ship). Does it feel like a promotion, or a different game?</li>
  <li><b>Right level of control?</b> Here the berth supervisors split the bays for you. Do you miss dragging bays, or is crane-level enough at this seat?</li>
  <li><b>Is crossing a crane a real decision?</b> Early (Kestrel safe, Star tight) or late (Star safe, Kestrel at risk), or the overtime gang (both safe, costs money)?</li>
  <li><b>Soft information:</b> the tide moves, Arno's ETA firms up, the engineer guesses. Is the uncertainty fun, or just noise?</li>
  <li><b>Tractor priority</b> (favour a berth): a lever you used, or one you ignored?</li>
</ol>`;
function brief(): void {
  const first = !started, [star, kes] = sim.ships;
  sheet(`<div class="kick">Phase 2 demo · night ${seed}</div><h2>Shift manager, two berths</h2>
  <p>Two ships alongside tonight, one rail of four cranes, three gangs, ${sim.nTractors} tractors. You don't split the bays (each berth's supervisor does that): you decide <b>which ship gets which crane</b>.</p>
  <ul>
    <li><b>Deadlines are for the last box aboard.</b> After it, a ship needs ~${prepM} min (lashing checks, pilot aboard, lines off) before she sails. The lanes show each crane's bays against that last-box line.</li>
    <li><b>Berth 1: ${star.name}</b> (${star.line}), ${sim.movesLeft(0)} moves, last box aboard by <b>${clock(lastBy(star))}</b> (she ${sailWhy(star)}). STS1 and STS2 on her.</li>
    <li><b>Berth 2: ${kes.name}</b> (${kes.line}), ${sim.movesLeft(1)} moves, last box aboard by <b>${clock(lastBy(kes))}</b> (she must be ${sailWhy(kes)}). Only STS3 on her, with a trainee. Miss the tide and she waits ~12½ h, and the next ship (Arno) anchors behind her.</li>
    <li><b>Cross a crane</b> between berths: only the end crane next to the other berth can (cranes can't pass). Boom up, gantry, boom down: ~10 min with no moves.</li>
    <li><b>Gangs:</b> STS4 is parked with no gang. Park a crane to free its gang, or call the <b>overtime gang</b> (~45 min to get in, ${OT_MIN_H} h minimum).</li>
    <li><b>If Kestrel isn't finished</b> by her last-box time, it's the line's call, not yours: Skerry Feeders sail short on the tide if every import is off and ${SHORT_MAX} exports or fewer are left behind. Any more and she waits for the next tide.</li>
    <li><b>Tractors</b> are pooled: favour one berth to give its cranes a bigger share.</li>
    <li><b>Calls come in</b>: the pilot's tide call, Arno's ETA, a breakdown. The game pauses; each answer shows when each ship's last box would be aboard.</li>
  </ul>
  <p class="small">Graded on: the Star's window, Kestrel's tide, Arno's wait at anchor, and overtime paid.</p>
  <h4>Questions this demo should answer</h4>${QUESTIONS}
  <h4>How real is this?</h4>
  <ul class="small">${REALISM.map(([t, s]) => `<li><span class="tag ${t}">${t}</span>${s}</li>`).join('')}</ul>
  <p class="small">The other Phase 2 demos: <a href="../quay/" style="color:var(--accent)">quay supervisor</a> (one ship, you split the bays) and <a href="../bay/" style="color:var(--accent)">crane seat</a> (one bay).</p>
  <div class="btns">${first ? '<button class="primary" data-go="start">Start the night</button>' : '<button class="primary" data-go="close">Back to the night</button>'}<button data-go="new">Different night</button></div>`);
}
function debrief(): void {
  if (!$('sheet').hidden) return;
  const s = sim.score(), key = `berths.best.${seed}`, best = Number(localStorage.getItem(key) || 0);
  if (s.total > best) localStorage.setItem(key, String(s.total));
  const g = (x: string) => `<span class="gr g${x}">${x}</span>`;
  const [star, kes] = sim.ships;
  const loss = s.losses.map((l) => `<li><b style="color:${CRANE_COL[l.crane]}">${sim.cranes[l.crane].name}</b> ${CAUSE_TEXT[l.cause]} on the ${l.ship ? 'Kestrel' : 'Star'}: <b>${Math.round(l.s / 60)} min</b></li>`).join('');
  const why = (grade: string, ok: string, fix: string) => (grade === 'A' ? ok : `${ok}<br><span class="sb">For an A: ${fix}.</span>`);
  sheet(`<div class="kick">Night ${seed} · debrief</div>
  <h2>Star ${s.starLate <= 0 ? `sailed ${clock(star.sailed)}, on time` : `sailed ${clock(star.sailed)}, ${s.starLate} min late`} · Kestrel ${s.missedTide ? 'missed the tide' : s.shortShipped ? `sailed short, ${s.shortShipped} exports left` : `off ${clock(kes.sailed)}`}</h2>
  <div class="big">${s.total}<span class="small"> / 1000 ${s.total > best ? (best ? '· new best for this night' : '') : `· best ${best}`}</span></div>
  <table class="res">
    <tr><th>Star</th><td>${g(s.grades.star)}</td><td>${why(s.grades.star, `Last box aboard ${clock(star.doneAt)} (by ${clock(lastBy(star))}), sailed ${clock(star.sailed)}: ${s.starLate <= 0 ? `on time, ${-s.starLate} min to spare` : `${s.starLate} min past her ${clock(star.deadline)} window`}.`, 'give the Star her cranes back sooner, or add one (the overtime gang)')}</td></tr>
    <tr><th>Kestrel</th><td>${g(s.grades.kestrel)}</td><td>${why(s.grades.kestrel, s.missedTide ? `Last box aboard ${kes.doneAt ? clock(kes.doneAt) : 'never'}, after ${clock(lastBy(kes))}: too much left to sail short, so she missed the ${clock(kes.deadline)} tide and sat on berth 2 for the next one.` : s.shortShipped ? `Not finished by ${clock(lastBy(kes))}: Skerry sailed short on the ${clock(kes.deadline)} tide, leaving ${s.shortShipped} export${s.shortShipped === 1 ? '' : 's'} for the next call. Their shippers' boxes missed the ship.` : `Last box aboard ${clock(kes.doneAt)} (by ${clock(lastBy(kes))}), off the berth ${s.kesSpare} min before the tide.`, 'get a second crane on her early enough (cross STS2, or man STS4)')}</td></tr>
    <tr><th>Arno</th><td>${g(s.grades.arno)}</td><td>${why(s.grades.arno, s.arnoWait ? `Anchored ${dur(s.arnoWait)} waiting for berth 2.` : 'Berthed without waiting.', 'have Kestrel off at least 30 min before Arno arrives')}</td></tr>
    <tr><th>Overtime</th><td>${g(s.grades.cost)}</td><td>${why(s.grades.cost, s.otH ? `${s.otH.toFixed(1)} h of overtime gang paid (${OT_MIN_H} h minimum).` : 'No overtime.', s.otH > OT_MIN_H ? 'send the overtime gang home as soon as a gang is free' : 'manage with the three shift gangs')}</td></tr>
  </table>
  <h4>Where the time went</h4>
  <ul>${loss || '<li>No crane waited more than 2 minutes in one place.</li>'}</ul>
  <p class="small">${s.crossings} crane crossing${s.crossings === 1 ? '' : 's'}. ${sim.log.length} decision${sim.log.length === 1 ? '' : 's'} made.${devUsed ? ` Dev menu used ${devUsed} time${devUsed === 1 ? '' : 's'}.` : ''} Same night, same events: replay to try another plan.</p>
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
(window as unknown as { __berths: unknown }).__berths = { sim: () => sim, debrief: () => debrief() };
