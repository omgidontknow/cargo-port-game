import { SCENARIOS, SCENARIO_GROUPS } from '../sim/scenarios';
import { checkInvariants } from '../sim/invariants';
import { formatContainerNumber, isValidContainerNumber } from '../sim/iso6346';
import { TERMS, TERM_CATS } from '../data/terms';
import { stintReport } from '../sim/stint';
import { makeBot, Bot } from '../game/bots';
import type { ActionId } from '../input/actions';
import { snapshotElement } from './snapshot';
import { cardProblems, gateConsoleHtml, gateSelect, GateUi, decisionReviewHtml, CardShots, yardConsoleHtml, yardTapStack, YardUi, traceText, hhmm } from './consoles';
import type { GateCase, GateReason } from '../sim/types';
import { FIXTURES } from '../data/fixtures';
import { GameLoop } from '../game/loop';
import { autosave, BUILD, loadSave, makeSave, parseSave, readAutosave, sameSim, Save, SaveError } from '../game/save';
import { Actions } from '../input/actions';
import { bindDom } from '../input/bindings';
import { COLORS, VehPose, WorldRenderer } from './world';
import { inspectHtml, Pick, pickAt } from './inspect';
import { radioHtml, tickerHtml } from './radio';
import { pulseHtml } from './pulse';
import { dropAt, lanesHtml, lanesWanted, LaneUi } from './lanes';
import { buriedDue } from '../sim/due';
import { craneStatus } from './cranes';
import { posLabel } from '../sim/vessel';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('world');
const panel = $('panel');
const renderer = new WorldRenderer(canvas);
renderer.mode = (() => { try { return localStorage.getItem('so.mapMode') === 'plan' ? 'plan' : 'schematic'; } catch { return 'schematic'; } })();
const params = new URLSearchParams(location.search);
/** Dev mode: ?dev=1 (or the Vite dev server). Turns on the dev menu and per-tick invariant checks. */
// On by default until v1.0 (owner's request); ?dev=0 hides it. Per-tick invariant checks only with ?dev=1 or the dev server.
const DEV_MENU = params.get('dev') !== '0';
const CHECK_INVARIANTS = params.get('dev') === '1' || import.meta.env.DEV;

let game = undefined as unknown as GameLoop;
let prev = new Map<number, VehPose>();
let prevRs = new Map<number, number>();
let prevCrane: { x: number; y: number; z: number }[] = [];
let violation: string | null = null;
// View-only UI state (selections). Never part of the simulation.
const PLAIN_KEY = 'stack-overflow/plain';
const plainPref = () => params.get('plain') === '1' || (() => { try { return localStorage.getItem(PLAIN_KEY) === '1'; } catch { return false; } })();
const plainStart = plainPref();
const gateUi: GateUi = { sel: null, plain: plainStart, answer: null, fixing: null, seen: new Set() };
const YARD_SHIFTS_KEY = 'so.yardShifts';
const yardShiftsDone = () => { try { return Number(localStorage.getItem(YARD_SHIFTS_KEY) ?? '0') || 0; } catch { return 0; } };
// Slot hints: on for the first yard shift, then off (owner decision 2026-12-14); the button switches them either way.
const yardUi: YardUi = { qsel: null, job: null, src: null, hint: false, plain: plainStart, slots: yardShiftsDone() === 0, focus: null };
let debriefShown = false;
let lastRejectT = -1;
let autoplay: Bot | null = null;
// Gate: frozen screenshots of the clerk's card (view memory only, this session) and the card-switch guard.
const shots = new Map<number, CardShots>();
let cardTruck: number | null = null;
let cardSwitchAt = 0;
let cardLock = 1000;
let cardLockMs = 1000; // after the card changes by itself; shorter when the player picked the lane

// ---- preview builds (branch deploys live under /preview/<branch>/)
const pm = location.pathname.match(/\/preview\/([^/]+)\//);
$('build').textContent = `build ${BUILD}`;
const syncPlainBtn = () => { const b = $('plainBtn'); b.textContent = `Plain English${gateUi.plain ? ' ✓' : ''}`; b.classList.toggle('on', gateUi.plain); };
syncPlainBtn();
if (pm) { const el = $('preview'); el.textContent = `PREVIEW: ${decodeURIComponent(pm[1])} · ${BUILD}`; el.hidden = false; }

// ---- actions: every input (mouse, keyboard, touch) goes through here
const actions = new Actions();
const SPEEDS = [1, 5, 30, 300];
const toast = (msg: string) => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout((toast as unknown as { h: number }).h); (toast as unknown as { h: number }).h = window.setTimeout(() => { t.hidden = true; }, 2500); };

actions.on('time.togglePause', () => { game.paused = !game.paused; syncButtons(); });
actions.on('time.speed', (a) => { game.speed = a.n ?? 5; game.paused = false; syncButtons(); });
actions.on('time.step', () => { game.paused = true; syncButtons(); stepSim(1); renderPanel(); });
actions.on('time.minute', () => { game.paused = true; syncButtons(); stepSim(Math.round(60 / game.sim.dt)); renderPanel(); });
actions.on('view.zoom', (a) => renderer.zoomAt(a.n ?? 1, a.x, a.y));
actions.on('view.pan', (a) => { if (a.s === 'px') renderer.panPx(a.n ?? 0, a.m ?? 0); else renderer.cam.x += a.n ?? 0; });
actions.on('view.fit', () => renderer.fit());
actions.on('ui.menu', () => { const on = document.body.classList.toggle('menuOpen'); $('menuBtn').textContent = on ? 'Menu ▴' : 'Menu ▾'; });
actions.on('ui.map', () => {
  const off = document.body.classList.toggle('mapOff');
  $('mapBtn').textContent = `Map: ${off ? 'off' : 'on'}`;
  if (!off) requestAnimationFrame(() => renderer.clamp());
});
// Terminal bar over the map: open on desktop, folded to chips on a phone until tapped.
let pulseOpen = !window.matchMedia('(max-width: 900px)').matches;
let pulseCache = '';
// ---- crane lanes (step B): drag or tap a bay to the next crane; hand the split back.
const laneUi: LaneUi = { open: matchMedia('(min-width: 901px)').matches, sel: null, drag: null };
// ---- watch view (#33): crane lanes and a reach stacker's yard panel, live and read only (not in a stint).
const watch = { on: params.get('watch') === '1', rs: 0 };
const watchUi: YardUi = { job: null, src: null, hint: false, plain: false, slots: false, focus: null };
actions.on('view.watch', () => { watch.on = !watch.on; syncWatch(); renderPanel(true); });
actions.on('view.watchRs', (a) => { watch.rs = a.n ?? 0; renderPanel(true); });
function syncWatch(): void {
  const can = !!game && !game.sim.scenario.stint;
  $('watchBtn').hidden = !can;
  $('watchBtn').textContent = `Watch view: ${watch.on && can ? 'on' : 'off'}`;
  laneUi.watch = watch.on && can;
  if (laneUi.watch) { laneUi.sel = null; laneUi.drag = null; renderer.hl.ship = undefined; }
  document.getElementById('lanes')?.classList.toggle('watch', !!laneUi.watch);
}
actions.on('quay.lanes', () => { laneUi.open = !laneUi.open; renderLanes(true); });
actions.on('quay.selectBay', (a) => {
  laneUi.sel = a.n === undefined || laneUi.sel === a.n ? null : a.n;
  renderer.hl.ship = laneUi.sel ?? undefined;
  renderLanes(true);
});
actions.on('quay.moveBay', (a) => moveBay(a.m ?? laneUi.sel, a.n, a.x));
/** The selected bay, next in its own crane's order. */
actions.on('quay.nextBay', (a) => moveBay(laneUi.sel, a.n, 0));
function moveBay(pos: number | null, crane: number | undefined, at: number | undefined): void {
  if (pos === null || crane === undefined) return;
  laneUi.sel = null; laneUi.drag = null; renderer.hl.ship = undefined;
  const before = game.sim.lastReject;
  send(at === undefined ? { type: 'MOVE_POS', pos, crane } : { type: 'MOVE_POS', pos, crane, at });
  const r = game.sim.lastReject;
  if (r && r !== before) toast(`Not possible: ${r.msg}`);
  renderLanes(true);
}
actions.on('quay.handBack', () => { send({ type: 'SPLIT_AUTO' }); renderLanes(true); });
/** Step C, C1: the player's crane and tractor controls on the lanes. */
function sendChecked(c: Parameters<typeof send>[0]): void {
  const before = game.sim.lastReject;
  send(c);
  const r = game.sim.lastReject;
  if (r && r !== before) toast(`Not possible: ${r.msg}`);
  renderLanes(true);
}
actions.on('quay.feedFirst', (a) => sendChecked({ type: 'FEED_FIRST', crane: a.n ?? -1 }));
actions.on('quay.callCrane', (a) => { if (a.n !== undefined) sendChecked({ type: 'CALL_CRANE', crane: a.n }); });
actions.on('quay.releaseCrane', (a) => { if (a.n !== undefined) sendChecked({ type: 'RELEASE_CRANE', crane: a.n }); });
actions.on('quay.tractorMode', (a) => sendChecked({ type: 'TRACTOR_MODE', mode: a.s === 'fixed' ? 'fixed' : 'pooled' }));
actions.on('quay.tractors', (a) => {
  const sim = game.sim, i = a.n;
  const want = sim.fixedWant();
  if (i === undefined || !want) return;
  const sizes = want.slice(), live = sim.cranes.filter((c) => c.active && c.id !== i);
  if (a.s === 'plus') {
    const from = live.filter((c) => sizes[c.id] > 1).sort((x, y) => sizes[y.id] - sizes[x.id] || x.id - y.id)[0];
    if (!from) { toast('Not possible: every other crane is down to one tractor'); return; }
    sizes[from.id]--; sizes[i]++;
  } else {
    if (sizes[i] <= 1) { toast('Not possible: a working crane keeps at least one tractor'); return; }
    const long = sim.longestWorking();
    const to = long && long.id !== i ? long : live.sort((x, y) => sizes[x.id] - sizes[y.id] || x.id - y.id)[0];
    if (!to) return;
    sizes[i]--; sizes[to.id]++;
  }
  sendChecked({ type: 'TRACTOR_MODE', mode: 'fixed', sizes });
});
actions.on('ui.pulse', () => { pulseOpen = !pulseOpen; renderPanel(); requestAnimationFrame(() => renderer.clamp()); });
actions.on('ui.bigMap', () => {
  const on = document.body.classList.toggle('bigMap');
  $('bigMapBtn').textContent = on ? '⤡ Back to the console' : '⤢ Big map';
  requestAnimationFrame(() => renderer.fitAll());
});
actions.on('view.all', () => renderer.fitAll());
// Radio "go there": show the map (if hidden), centre on the call's place and ring it.
actions.on('radio.go', (a) => {
  const c = game.sim.radio.calls.find((x) => x.id === a.n);
  if (!c?.at) return;
  if (document.body.classList.contains('mapOff')) actions.trigger('ui.map');
  const at = c.at;
  requestAnimationFrame(() => { renderer.centreOn(at); renderer.ping = { p: at, until: performance.now() + 2200 }; });
  if (window.matchMedia('(max-width: 900px)').matches) $('worldWrap').scrollIntoView({ block: 'start', behavior: 'smooth' });
});
// Site plan (to scale) or schematic (not to scale): the player's choice, remembered.
const MAP_MODE_KEY = 'so.mapMode';
function syncMapMode(): void {
  const plan = renderer.mode === 'plan';
  $('viewChip').innerHTML = plan
    ? '<b>Site plan</b> <span class="dim">· to scale</span> <span class="sw">⇄<span class="swt"> Schematic</span></span>'
    : '<b>Schematic</b> <span class="dim">· true lengths</span> <span class="sw">⇄<span class="swt"> Site plan</span></span>';
  $('viewChip').title = plan ? 'Switch to the schematic: the same roads rearranged to fit the screen, each at its real length (V)' : 'Switch to the site plan: the terminal drawn to scale (V)';
  document.body.classList.toggle('schem', !plan);
  legend();
}
actions.on('view.mode', () => {
  renderer.setMode(renderer.mode === 'plan' ? 'schematic' : 'plan');
  try { localStorage.setItem(MAP_MODE_KEY, renderer.mode); } catch { /* blocked */ }
  syncMapMode();
});
// Tap on the map: what is this? (A tap in the yard stint's block view still works through the console.)
let info: Pick | null = null;
actions.on('view.tap', (a) => {
  const w = renderer.screenToWorld(a.x ?? 0, a.y ?? 0);
  info = pickAt(game.sim, w.x, w.y, renderer.tapTol());
  renderInfo();
});
actions.on('view.infoClose', () => { info = null; renderInfo(); });
actions.on('game.new', () => newGame(scenarioSel.value, Number($<HTMLInputElement>('seed').value) || 1));
actions.on('game.restart', () => newGame(game.scenarioId, game.seed));
actions.on('save.export', () => {
  const s = makeSave(game);
  const blob = new Blob([JSON.stringify(s, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `stack-overflow-${s.scenario}-seed${s.seed}-${Math.floor(game.sim.t / 60)}min.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
actions.on('save.import', () => $<HTMLInputElement>('importFile').click());
$<HTMLInputElement>('importFile').addEventListener('change', async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!f) return;
  try { startFromSave(parseSave(await f.text())); toast('Save loaded'); }
  catch (err) { toast(err instanceof SaveError ? err.message : 'Could not load that file.'); }
});
actions.on('overlay.toggle', (a) => { const o = a.s!; if (renderer.overlays.has(o)) renderer.overlays.delete(o); else renderer.overlays.add(o); renderDev(); });
actions.on('dev.toggleMenu', () => { if (!DEV_MENU) return; $('dev').hidden = !$('dev').hidden; renderDev(); });
actions.on('dev.loadFixture', (a) => { const f = FIXTURES.find((x) => x.id === a.s); if (f) { startFromSave(f.save); toast(`Fixture: ${f.name}`); } });
actions.on('dev.grant', () => toast('No economy yet: cash and reputation arrive with Phases 6–7.'));
actions.on('dev.plain', () => {
  gateUi.plain = yardUi.plain = !gateUi.plain;
  try { localStorage.setItem(PLAIN_KEY, gateUi.plain ? '1' : '0'); } catch { /* private mode */ }
  toast(gateUi.plain ? 'Plain-English helper on' : 'Plain-English helper off'); syncPlainBtn(); renderDev(); renderPanel(true);
});
actions.on('gate.answer', () => { const k = gateTruck(); gateUi.answer = k && gateUi.answer !== k.id ? k.id : null; renderPanel(true); });
const DEV_CASES: [string, string][] = [
  ['CLEAN', 'clean'], ['OCR_MISREAD', 'OCR misread'], ['SEAL_MISMATCH', 'seal differs'], ['NO_BOOKING', 'no booking'], ['NO_VGM', 'no VGM'],
  ['NO_APPOINTMENT', 'no appointment'], ['CUSTOMS_HOLD', 'customs hold'], ['LINE_HOLD', 'line hold'], ['TERMINAL_HOLD', 'storage unpaid'], ['NOT_AVAILABLE', 'box not here'],
];
actions.on('dev.trucks', (a) => {
  const misread = !!a.s?.startsWith('M_');
  const c = misread ? a.s!.slice(2) : a.s;
  send({ type: 'DEV_TRUCKS', n: a.n ?? 1, gcase: c === 'any' ? undefined : (c as GateCase), misread: misread || undefined });
  toast(`Sent ${a.n ?? 1} truck${(a.n ?? 1) > 1 ? 's' : ''}${c === 'any' ? '' : `: ${misread ? 'OCR misread + ' : ''}${DEV_CASES.find((x) => x[0] === c)?.[1]}`}`);
});
// Step A (watch and poke): crane and tractor-dispatch commands. Sim commands, so saves replay them.
actions.on('dev.crane', (a) => {
  const [k, x, y] = (a.s ?? '').split('/');
  if (k === 'break') send({ type: 'DEV_BREAK', crane: Number(x), minutes: Number(y) });
  if (k === 'call') send({ type: 'DEV_CALL_CRANE', crane: Number(x) });
  if (k === 'move') send({ type: 'DEV_MOVE_POS', pos: Number(x), crane: Number(y) });
  if (k === 'pooled') send({ type: 'TRACTOR_MODE', mode: 'pooled', favour: Number(x) });
  if (k === 'fixed') send({ type: 'TRACTOR_MODE', mode: 'fixed', sizes: [] });
  if (k === 'sup') send({ type: 'DEV_SUPERVISOR', on: x === '1' });
  setTimeout(renderDev, 50);
});
actions.on('dev.autoplay', () => { autoplay = autoplay ? null : makeBot('good', game.seed); toast(autoplay ? 'Autoplay on: a bot makes your decisions' : 'Autoplay off'); renderDev(); });

// ---- stints (brief, debrief) and the codex
actions.on('stint.begin', () => { closeModal(); game.paused = false; syncButtons(); });
actions.on('stint.continue', () => { closeModal(); game.paused = false; syncButtons(); });
actions.on('stint.again', () => { closeModal(); newGame(game.scenarioId, game.seed + 1); });
actions.on('stint.debrief', () => showDebrief());
actions.on('codex.open', (a) => {
  // Opened from a mid-shift debrief: closing the codex should go back to work, as "Back to work" would.
  if (!modal.hidden && modalDismiss === 'stint.continue' && !game.sim.stintEnded) resumeAfterReview = true;
  showCodex(a.s);
});
actions.on('codex.close', () => actions.trigger('gate.reviewClose'));

// ---- gate clerk
const send = (cmd: Parameters<GameLoop['command']>[0]) => { game.command(cmd); if (game.paused) stepSim(1); renderPanel(true); };
actions.on('gate.select', (a) => { gateUi.sel = a.n ?? null; cardLockMs = 300; renderPanel(true); cardLockMs = 1000; });
const gateTruck = () => (game.sim.landside ? gateSelect(game.sim, gateUi) : null);
/** The truck on the card, if it has been on screen long enough to have been read (stops a double tap deciding the next truck). */
function decidable(fix = false): ReturnType<typeof gateTruck> {
  const k = gateTruck();
  if (!k) return null;
  if (!fix && gateUi.fixing === k.id) { toast('Finish correcting the box number first: Use this number, or Cancel.'); return null; }
  if (k.id !== cardTruck || performance.now() - cardSwitchAt < cardLock) { toast(`New truck on the card: ${k.plate}. Check it first.`); return null; }
  return k;
}
function captureCard(kind: 'first' | 'decided'): void {
  const el = document.getElementById('gatecard');
  if (!el) return;
  const id = Number(el.dataset.truck);
  const s = shots.get(id) ?? {};
  if (kind === 'first' && s.first) return;
  const shot = snapshotElement(el);
  if (!shot) return;
  s[kind] = { url: shot.url, t: game.sim.t };
  shots.set(id, s);
  if (shots.size > 80) shots.delete(shots.keys().next().value as number);
}
// Correcting the box number (C3): the clerk types what they read off the image; the check digit is checked as they type.
actions.on('gate.fix', () => {
  const k = gateTruck();
  if (!k || k.kind !== 'DROP') return;
  gateUi.fixing = k.id; renderPanel(true);
  const inp = document.getElementById('fixIn') as HTMLInputElement | null;
  if (inp) { inp.focus(); inp.select(); fixFeedback(); }
});
actions.on('gate.fixCancel', () => { gateUi.fixing = null; renderPanel(true); });
actions.on('gate.fixApply', () => {
  const k = decidable(true); const inp = document.getElementById('fixIn') as HTMLInputElement | null;
  if (!k || !inp || gateUi.fixing !== k.id) return;
  const v = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z]{4}\d{7}$/.test(v)) { fixFeedback('A box number is 4 letters and 7 digits (the last is the check digit).'); return; }
  gateUi.fixing = null;
  send({ type: 'GATE', truck: k.id, action: 'FIX', value: v });
});
function fixFeedback(msg?: string): void {
  const inp = document.getElementById('fixIn') as HTMLInputElement | null, out = document.getElementById('fixCd');
  if (!inp || !out) return;
  const v = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (msg) { out.className = 'bad'; out.textContent = msg; return; }
  if (v.length < 11) { out.className = 'dim'; out.textContent = `${v.length} of 11 characters: 4 letters, 6 digits, then the check digit.`; return; }
  if (!/^[A-Z]{4}\d{7}$/.test(v)) { out.className = 'bad'; out.textContent = 'Format: 4 letters, then 7 digits.'; return; }
  const ok = isValidContainerNumber(v);
  out.className = ok ? 'ok' : 'bad';
  out.textContent = ok ? '✓ Check digit adds up.' : '✗ Check digit does not add up: compare again with the image.';
}
document.addEventListener('pointerdown', (e) => {
  const t = e.target as HTMLElement;
  if (!$('dev').hidden && !t.closest('#dev') && !t.closest('#devBtn')) { $('dev').hidden = true; }
  if (!$('info').hidden && !t.closest('#info') && t.id !== 'world') { info = null; renderInfo(); }
  if (document.body.classList.contains('menuOpen') && !t.closest('#bar')) actions.trigger('ui.menu');
}, true);
panel.addEventListener('input', (e) => { if ((e.target as HTMLElement).id === 'fixIn') fixFeedback(); });
panel.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).id !== 'fixIn') return;
  if (e.key === 'Enter') { e.preventDefault(); actions.trigger('gate.fixApply', {}, 'keyboard'); }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); actions.trigger('gate.fixCancel', {}, 'keyboard'); }
});
const seenProblems = (k: { id: number }) => { const t = game.sim.landside?.trucks.find((x) => x.id === k.id); if (t) for (const p of cardProblems(game.sim.landside!.shown(t))) gateUi.seen.add(p); };
actions.on('gate.admit', () => { const k = decidable(); if (k) { captureCard('decided'); seenProblems(k); send({ type: 'GATE', truck: k.id, action: 'ADMIT' }); } });
actions.on('gate.trouble', (a) => { const k = decidable(); if (k) { captureCard('decided'); seenProblems(k); send({ type: 'GATE', truck: k.id, action: 'TROUBLE', reason: a.s as GateReason }); } });
actions.on('gate.review', (a) => showReview(a));
actions.on('gate.reviewClose', () => { closeModal(); if (resumeAfterReview) { game.paused = false; resumeAfterReview = false; syncButtons(); } });
actions.on('gate.refuse', (a) => { const k = decidable(); if (k) { captureCard('decided'); seenProblems(k); send({ type: 'GATE', truck: k.id, action: 'REFUSE', reason: a.s as GateReason }); } });

// ---- yard operator
const myRs = () => game.sim.scenario.stint?.rs ?? 0;
actions.on('yard.job', (a) => { yardUi.job = yardUi.job === a.n ? null : a.n ?? null; yardUi.src = null; renderPanel(true); });
actions.on('yard.stack', (a) => {
  if (game.sim.scenario.stint?.role !== 'yard') return;
  const [bay, row] = (a.s ?? '').split('-').map(Number);
  const o = yardTapStack(game.sim, yardUi, { bay, row });
  if (o) send({ type: 'RS_ORDER', rs: myRs(), order: o }); else renderPanel(true);
});
// Housekeeping: start digging out a box that's due soon (its stack's top box is the one to move).
actions.on('yard.dig', (a) => {
  if (game.sim.scenario.stint?.role !== 'yard') return;
  const [bay, row] = (a.s ?? '').split('-').map(Number);
  yardUi.job = null;
  yardUi.src = yardUi.src && yardUi.src.bay === bay && yardUi.src.row === row ? null : { bay, row };
  // The box's truck, when it's on the map: select it too (info card + highlight), so you can see how close it is.
  if (yardUi.src) {
    const sim = game.sim, zone = sim.rs[myRs()].zone;
    const b = buriedDue(sim, zone).find((x) => x.bay === bay && x.row === row);
    const k = b && (b.c.truckRef ?? -1) >= 0 ? sim.landside?.truck(b.c.truckRef!) : undefined;
    if (k?.veh) { info = { kind: 'truck', id: k.id }; renderInfo(); }
  } else if (info?.kind === 'truck') { info = null; renderInfo(); }
  renderPanel(true);
});
actions.on('ui.deselect', () => {
  if (laneUi.sel !== null) { laneUi.sel = null; renderer.hl.ship = undefined; renderLanes(true); }
  if (yardUi.job === null && !yardUi.src && !yardUi.qsel && !yardUi.focus) return;
  yardUi.job = null; yardUi.src = null; yardUi.qsel = null; yardUi.focus = null; renderPanel(true);
});
actions.on('yard.clear', () => { yardUi.job = null; yardUi.src = null; yardUi.qsel = null; renderPanel(true); });
actions.on('yard.undo', () => send({ type: 'RS_CANCEL', rs: myRs() }));
actions.on('yard.qsel', (a) => {
  const r = game.sim.rs[myRs()];
  const o = a.n === -1 ? (r.program ? r.current ?? undefined : undefined) : a.n !== undefined ? r.orders[a.n] : undefined;
  yardUi.qsel = !o || yardUi.qsel === o ? null : o;
  renderPanel(true);
});
actions.on('yard.cancel', (a) => { if (a.n !== undefined) send({ type: 'RS_CANCEL', rs: myRs(), index: a.n }); });
actions.on('yard.up', (a) => { if (a.n !== undefined) send({ type: 'RS_MOVE', rs: myRs(), index: a.n, by: -1 }); });
actions.on('yard.down', (a) => { if (a.n !== undefined) send({ type: 'RS_MOVE', rs: myRs(), index: a.n, by: 1 }); });
actions.on('yard.hint', () => { yardUi.hint = !yardUi.hint; renderPanel(true); });
actions.on('yard.slots', () => { yardUi.slots = !yardUi.slots; renderPanel(true); });
actions.on('yard.trace', (a) => {
  const tr = game.sim.traces[a.n ?? -1];
  if (!tr) return;
  const same = yardUi.focus && yardUi.focus.bay === tr.bay && yardUi.focus.row === tr.row;
  yardUi.focus = same ? null : { bay: tr.bay, row: tr.row };
  renderPanel(true);
});
actions.on('dev.copyState', async () => {
  const s = makeSave(game);
  const text = JSON.stringify({ bug: 'paste into an issue', seed: s.seed, scenario: s.scenario, tick: s.tick, gameTime: hhmmss(game.sim.t), url: location.href, save: s });
  try { await navigator.clipboard.writeText(text); toast('State copied to clipboard'); }
  catch { console.log(text); toast('Clipboard blocked: state printed to the console'); }
});

// ---- controls
const scenarioSel = $<HTMLSelectElement>('scenario');
for (const g of SCENARIO_GROUPS) {
  const og = document.createElement('optgroup');
  og.label = g.label;
  for (const s of SCENARIOS.filter((x) => x.group === g.group)) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; og.appendChild(o); }
  scenarioSel.appendChild(og);
}
// Picking a scenario starts it (the seed and "New game" live under Menu).
scenarioSel.addEventListener('change', () => { scenarioSel.blur(); newGame(scenarioSel.value, Number($<HTMLInputElement>('seed').value) || 1); });
const speedsEl = $('speeds');
for (const sp of SPEEDS) {
  const b = document.createElement('button');
  b.textContent = `×${sp}`; b.dataset.sp = String(sp); b.dataset.action = `time.speed:${sp}`;
  speedsEl.appendChild(b);
}
function syncButtons(): void {
  // The chosen speed is always highlighted; while paused it is shown dimmed (it resumes at that speed).
  for (const b of speedsEl.querySelectorAll('button')) b.classList.toggle('on', Number((b as HTMLElement).dataset.sp) === game.speed);
  speedsEl.classList.toggle('paused', game.paused);
  $('play').textContent = game.paused ? '▶ Play' : '⏸ Pause';
  // Paused is easy to miss on a phone: say so on the map too (hidden while a pop-up covers the screen).
  document.body.classList.toggle('isPaused', game.paused);
  scenarioSel.value = game.scenarioId;
  $<HTMLInputElement>('seed').value = String(game.seed);
  renderDev();
}
bindDom(actions, document.body, canvas);
window.addEventListener('resize', () => renderer.clamp());
if (DEV_MENU) $('devBtn').hidden = false;

// hover / tap tips for terms
const tip = $('tip');
const showTip = (el: HTMLElement | null) => {
  if (!el) { tip.hidden = true; return; }
  const t = TERMS[el.dataset.term!];
  if (!t) return;
  tip.innerHTML = `<b>${t.term}</b><br>${t.def}<br><span class="tag">${t.tag}</span>`;
  const r = el.getBoundingClientRect();
  tip.style.left = `${Math.max(4, Math.min(window.innerWidth - 330, r.left))}px`;
  tip.style.top = `${r.bottom + 6}px`;
  tip.hidden = false;
};
document.addEventListener('mouseover', (e) => showTip((e.target as HTMLElement).closest('[data-term]') as HTMLElement | null));
document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') showTip((e.target as HTMLElement).closest('[data-term]') as HTMLElement | null); });
const term = (key: string, label?: string) => `<span class="term" data-term="${key}">${label ?? key}</span>`;

function legend(): void {
  const land = !!game?.sim.layout.land;
  $('legend').innerHTML = `<i style="background:${COLORS.IMP}"></i>import <i style="background:${COLORS.EXP}"></i>export <i style="background:${COLORS.TS}"></i>transhipment <i style="background:${COLORS.ROB}"></i>on board <i style="background:${COLORS.hatch}"></i>hatch cover <i style="background:${COLORS.tractor}"></i>tractor${land ? ' <i style="background:#e8e8e8"></i>road truck' : ''} <i style="background:${COLORS.rs}"></i>reach stacker · ${renderer.mode === 'schematic' ? 'schematic: every road at its real length, bent and moved to fit the screen' : 'drag to pan, wheel/pinch to zoom'}`;
}

// ---- modal sheets: stint brief, debrief, codex
const modal = $('modal'), sheet = $('sheet');
let modalDismiss: ActionId = 'codex.close';
/** Open a sheet. `dismiss` runs when the player taps outside it or presses Escape. */
/** `outside`: a tap outside closes it. Off for intro screens and where a choice is required (Escape still works). */
let modalOutside = true;
function openModal(html: string, dismiss: ActionId = 'codex.close', outside = true): void { sheet.innerHTML = html; modal.hidden = false; sheet.scrollTop = 0; modalDismiss = dismiss; modalOutside = outside; }
modal.addEventListener('click', (e) => { if (e.target === modal && modalOutside) actions.trigger(modalDismiss, {}, 'backdrop'); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) { e.stopImmediatePropagation(); e.preventDefault(); actions.trigger(modalDismiss, {}, 'keyboard'); } }, true);
function closeModal(): void { modal.hidden = true; }
function showBrief(): void {
  const st = game.sim.scenario.stint!;
  openModal(`<div class="kicker">Act I · hands-on stint</div><h2>${st.title}</h2>
    <p class="dim">${game.sim.scenario.blurb}</p>
    <ul>${st.brief.map((b) => `<li>${b}</li>`).join('')}</ul>
    ${gateUi.plain ? `<div class="plain">${st.role === 'gate'
    ? 'In plain words: lorries arrive at the terminal gate one by one. For each, read the card: green ticks are fine, red crosses are problems. Let good trucks in, send fixable problems to the office (the trouble window), and turn away trucks whose problem only someone else can fix. Unsure? Press "What should I do?".'
    : 'In plain words: you drive the machine that stacks containers. Lorries and tractors wait beside your stacks. Pick one, then tap where its box goes, or dig out the box it wants. Boxes buried under others take extra moves, so think about what will be needed first.'}</div>` : ''}
    <p class="dim">Shift length ${st.length / 60} game minutes at ×${st.speed} (about ${Math.round(st.length / st.speed / 60)} real minutes). Space pauses. Dotted words explain themselves: hover or tap them.</p>
    <div class="btns"><button class="primary" data-action="stint.begin">Start the shift</button><button data-action="codex.open">Codex</button></div>`, 'stint.begin', false);
}
/** Personal bests per scenario (overall total and each dimension), kept in this browser. */
type Pb = { total: number; dims: Record<string, number> };
let pbRecorded = false;
function readPb(id: string): Pb | null { try { const v = localStorage.getItem(`so.pb.${id}`); return v ? JSON.parse(v) as Pb : null; } catch { return null; } }
function showDebrief(): void {
  const r = stintReport(game.sim);
  if (!r) { toast('The stint has not started yet.'); return; }
  game.paused = true; syncButtons();
  const id = game.sim.scenario.id;
  const old = readPb(id);
  const best = (v: number, b: number | undefined) => b === undefined ? '' : v > b ? ' <span class="ok">new best!</span>' : ` <span class="dim">best ${b}</span>`;
  if (r.over && !pbRecorded) {
    pbRecorded = true;
    const pb: Pb = { total: Math.max(r.score, old?.total ?? 0), dims: { ...(old?.dims ?? {}) } };
    for (const d of r.dims) pb.dims[d.key] = Math.max(d.score, pb.dims[d.key] ?? 0);
    try {
      localStorage.setItem(`so.pb.${id}`, JSON.stringify(pb));
      if (r.role === 'yard') localStorage.setItem(YARD_SHIFTS_KEY, String(yardShiftsDone() + 1));
    } catch { /* storage blocked */ }
  }
  const dimRows = r.dims.map((d) => `<tr><th>${d.label}</th><td><span class="grade g${d.grade}">${d.grade}</span> ${d.score}${best(d.score, old?.dims[d.key])}</td></tr>`).join('');
  const losses = r.losses.length ? `<h3>Biggest time losses</h3><ul class="mist">${r.losses.map((l) => `<li><span class="dim">${hhmm(l.t)}</span> ${traceText(l, game.sim.scenario.stint?.start ?? 0)}</li>`).join('')}</ul>` : '';
  openModal(`<div class="kicker">${r.over ? 'Shift over' : `Debrief so far (${Math.round(r.minutes)} min)`}</div><h2>${r.title}: <span class="grade g${r.grade}">${r.grade}</span> <span class="score">${r.score}/100</span>${best(r.score, old?.total)}</h2>
    <table class="rep dims">${dimRows}</table>
    ${losses}
    <h3>The numbers</h3>
    <table class="rep">${r.lines.map((l) => `<tr><th>${l.term ? term(l.term, l.label) : l.label}</th><td>${l.value}</td></tr>${l.note ? `<tr class="note"><td colspan="2">${l.note}</td></tr>` : ''}`).join('')}</table>
    ${r.penalties.length ? `<h3>Points lost</h3><ul class="pen">${r.penalties.map((p) => `<li>${p.what}: <b>−${Math.round(p.points)}</b></li>`).join('')}</ul>` : '<p class="ok">No points lost. Clean shift.</p>'}
    ${r.mistakes.length ? `<h3>Mistakes</h3><ul class="mist">${r.mistakes.map((m, i) => `<li>${m}${r.mistakeRefs[i] !== undefined ? ` <button class="small" data-action="gate.review:d${r.mistakeRefs[i]}">Review</button>` : ''}</li>`).join('')}</ul>` : ''}
    <p class="dim small">Score is a game measure (INVENTED, see ASSUMPTIONS A-022). The KPI names are real.</p>
    <div class="btns"><button class="primary" data-action="stint.continue">${r.over ? 'Keep playing' : 'Back to work'}</button><button data-action="stint.again">Try again (new night)</button><button data-action="codex.open">Codex</button></div>`, 'stint.continue', !r.over);
}
/** Review pop-up for one gate decision ("gate.review:<truck>" from the console, ":d<truck>" from the debrief). */
let resumeAfterReview = false;
function showReview(a: { n?: number; s?: string }): void {
  const fromDebrief = typeof a.s === 'string' && a.s.startsWith('d');
  const id = fromDebrief ? Number(a.s!.slice(1)) : a.n;
  const e = game.sim.landside?.decisions.find((x) => x.truck === id && x.d.by === 'player');
  if (!e) { toast('That decision is no longer in the log.'); return; }
  if (!fromDebrief && !game.paused) { game.paused = true; resumeAfterReview = true; syncButtons(); }
  openModal(decisionReviewHtml(e.d, fromDebrief, shots.get(e.truck)), 'gate.reviewClose');
}
function showCodex(key?: string): void {
  const groups = TERM_CATS.map((cat) => {
    const items = Object.entries(TERMS).filter(([, t]) => t.cat === cat).map(([k, t]) => `<div class="cx ${k === key ? 'hit' : ''}" id="cx-${k}"><b>${t.term}</b> <span class="tag t${t.tag}">${t.tag}</span><div>${t.def}</div></div>`).join('');
    return `<h3>${cat}</h3>${items}`;
  }).join('');
  openModal(`<div class="kicker">Codex</div><h2>Terms of the trade</h2><p class="dim small">REAL = how real terminals do it; SIMPLIFIED = real idea, simplified here; INVENTED = a game device.</p>${groups}<div class="btns"><button class="primary" data-action="codex.close">Close</button></div>`);
  if (key) document.getElementById(`cx-${key}`)?.scrollIntoView({ block: 'center' });
}

// ---- dev menu (?dev=1)
/** Dev menu section for several cranes (step A): break, call, move a bay, tractor dispatch. */
function devCranes(): string {
  const sim = game.sim;
  if (sim.cranes.length < 2) return '';
  const call = sim.calls[sim.activeCall];
  const working = call?.status === 'working';
  const cr = sim.cranes.map((c) => `<div class="row"><b>${c.name}</b> <span class="dim">${craneStatus(sim, c).text}</span>
    ${c.downUntil < 0 ? `<button data-action="dev.crane:break/${c.id}/30">Break 30 min</button><button data-action="dev.crane:break/${c.id}/90">Break 90 min</button>` : ''}
    ${!c.active && working ? `<button data-action="dev.crane:call/${c.id}">Call now</button>` : ''}</div>`).join('');
  // Moving a bay: the end position of a crane's run to its neighbour (whole, untouched bays only; the sim checks).
  const moves: string[] = [];
  if (working) for (let i = 0; i + 1 < sim.cranes.length; i++) {
    const a = sim.cranes[i], b = sim.cranes[i + 1];
    if (!a.active || !b.active) continue;
    const pa = sim.cranePositions(a, a.seqIdx), pb = sim.cranePositions(b, b.seqIdx);
    if (pa.length > 1) moves.push(`<button data-action="dev.crane:move/${pa[pa.length - 1]}/${b.id}">${posLabel(call, pa[pa.length - 1])} ${a.name} → ${b.name}</button>`);
    if (pb.length > 1) moves.push(`<button data-action="dev.crane:move/${pb[0]}/${a.id}">${posLabel(call, pb[0])} ${b.name} → ${a.name}</button>`);
  }
  const m = sim.tractorMode;
  return `<h4>Cranes and tractors (step A)</h4>${cr}
    ${moves.length ? `<div class="row">${moves.join('')}</div>` : ''}
    <div class="row"><button data-action="dev.crane:pooled/-1" class="${m === 'pooled' && sim.favour < 0 ? 'on' : ''}">Pooled (favour the long crane)</button>${sim.cranes.map((c) => `<button data-action="dev.crane:pooled/${c.id}" class="${m === 'pooled' && sim.favour === c.id ? 'on' : ''}">Favour ${c.name}</button>`).join('')}<button data-action="dev.crane:fixed" class="${m === 'fixed' ? 'on' : ''}">Fixed tractors (even)</button></div>
    <div class="dim small">A breakdown starts after the crane's current move. A bay can move only if nobody has started it.</div>
    <h4>Berth supervisor (step B)</h4>
    <div class="row"><button data-action="dev.crane:sup/1" class="${sim.supervisor ? 'on' : ''}">Supervisor on</button><button data-action="dev.crane:sup/0" class="${sim.supervisor ? '' : 'on'}">Off (step A: even split, no re-splits)</button></div>
    <div class="dim small">${sim.splits.length ? sim.splits.slice(-5).map((x) => `${hhmm(x.t)} ${x.why}: ${x.what}`).join('<br>') : 'No re-splits yet.'}${sim.splitOverride ? '<br>The player has the split.' : ''}</div>`;
}

function renderDev(): void {
  const d = $('dev');
  if (!DEV_MENU || d.hidden || !game) return;
  const ov = (k: string, label: string) => `<button data-action="overlay.toggle:${k}" class="${renderer.overlays.has(k) ? 'on' : ''}">${label}</button>`;
  d.innerHTML = `
    <div class="devhead"><b>Dev menu</b> <span class="dim">build ${BUILD}</span><button data-action="dev.toggleMenu">✕</button></div>
    <h4>Saved states <span class="dim">(scenarios: the picker in the top bar)</span></h4>
    <div class="grid">${FIXTURES.map((f) => `<button data-action="dev.loadFixture:${f.id}">${f.name}</button>`).join('')}</div>
    <h4>Time</h4>
    <div class="row"><button data-action="time.togglePause">${game.paused ? '▶' : '⏸'}</button>${[1, 4, 16].map((s) => `<button data-action="time.speed:${s}" class="${game.speed === s && !game.paused ? 'on' : ''}">${s}×</button>`).join('')}<button data-action="time.step">Step</button><button data-action="time.minute">+1 min</button></div>
    ${game.sim.landside ? `<h4>Send trucks now</h4>
    <div class="row"><button data-action="dev.trucks:any:5">5 trucks (random)</button><button data-action="dev.trucks:any:1">1 truck</button></div>
    <div class="row">${DEV_CASES.map(([c, l]) => `<button data-action="dev.trucks:${c}:1">${l}</button>`).join('')}</div>
    <div class="row">${['SEAL_MISMATCH', 'NO_BOOKING', 'NO_VGM', 'NO_APPOINTMENT'].map((c) => `<button data-action="dev.trucks:M_${c}:1">misread + ${DEV_CASES.find((x) => x[0] === c)![1]}</button>`).join('')}</div>
    <div class="dim small">Trucks queue outside the gate. Logged as commands, so saves replay them.</div>` : ''}
    ${devCranes()}
    <h4>Plain-English helper</h4>
    <div class="row"><button data-action="dev.plain" class="${gateUi.plain ? 'on' : ''}">Explain everything in plain words (${gateUi.plain ? 'on' : 'off'})</button></div>
    <div class="dim small">Adds everyday explanations under each line and a "What should I do?" button at the gate. Also: <code>?plain=1</code>.</div>
    <h4>Autoplay</h4>
    <div class="row"><button data-action="dev.autoplay" class="${autoplay ? 'on' : ''}">Bot plays the stint (${autoplay ? 'on' : 'off'})</button></div>
    <h4>Grant</h4>
    <div class="row"><button data-action="dev.grant:cash" class="stub">+ cash (stub)</button><button data-action="dev.grant:rep" class="stub">+ reputation (stub)</button></div>
    <h4>Overlays</h4>
    <div class="row">${ov('paths', 'Paths')}${ov('reservations', 'Reservations')}${ov('states', 'Vehicle states')}</div>
    <h4>Bug report</h4>
    <div class="row"><button data-action="dev.copyState">Copy state (seed + save)</button></div>
    <div class="dim small">Invariants checked every tick in dev mode.</div>`;
}

// ---- game lifecycle
function newGame(scenario: string, seed: number): void {
  const g = new GameLoop(scenario, seed);
  if (!g.sim.scenario.stint) g.speed = game?.speed ?? Number(params.get('speed') ?? 5);
  attach(g);
  if (g.sim.scenario.stint && !params.has('t')) { g.paused = true; syncButtons(); showBrief(); }
  const t0 = Number(params.get('t') ?? 0);
  if (t0 > 0) { params.delete('t'); stepSim(Math.round(t0 / g.sim.dt)); }
}

function startFromSave(s: Save): void {
  attach(loadSave(s));
}

function attach(g: GameLoop): void {
  game = g;
  prev = new Map(); prevRs = new Map(); prevCrane = []; violation = null;
  gateUi.sel = null; gateUi.seen.clear(); pbRecorded = false; yardUi.job = null; yardUi.src = null; yardUi.focus = null; yardUi.slots = yardShiftsDone() === 0; debriefShown = g.sim.stintEnded; lastRejectT = g.sim.lastReject?.t ?? -1;
  autoplay = null;
  closeModal();
  $('banner').hidden = true;
  const role = g.sim.scenario.stint?.role;
  document.body.dataset.role = role ?? '';
  document.body.classList.toggle('cranes', !role && g.sim.cranes.length > 1);
  // Guided first shift (D6): plain-English helper on for this shift (the player's own setting is not changed).
  if (g.sim.scenario.stint?.guided) { gateUi.plain = yardUi.plain = true; syncPlainBtn(); }
  else { gateUi.plain = yardUi.plain = plainPref(); syncPlainBtn(); }
  renderer.hl = { vehicles: new Set(), stacks: [], zone: null };
  laneUi.sel = null; laneUi.drag = null;
  const L = g.sim.layout, land = L.land;
  renderer.bounds = L.bounds;
  renderer.setLayout(L);
  // "My area": the gate clerk's lanes, trouble window and holding area; or the yard block and its TPs.
  renderer.focus = role === 'gate' && land ? [land.colX - 78, land.holdY - 22, land.colX + 34, land.fenceY + 22]
    : role === 'yard' ? [168, 60, 448, 152] : L.bounds;
  $('myAreaBtn').hidden = !role;
  info = null; renderInfo();
  // A new game starts the panel from scratch (the old scenario's console must not linger).
  panel.innerHTML = '';
  legend();
  renderer.fitAll();
  syncButtons();
  renderPanel();
}

/** Called after every tick: invariants in dev builds; stop at the end of a stint for the debrief. */
function afterTick(): boolean {
  if (CHECK_INVARIANTS && !checkNow()) return false;
  if (autoplay) autoplay.step(game.sim, (c) => game.command(c));
  if (game.sim.scenario.stint && !debriefShown && game.sim.stintEnded) return false;
  return true;
}
function stepSim(n: number): void {
  game.stepTicks(n, snapshot, afterTick);
  afterSteps();
}
function afterSteps(): void {
  const sim = game.sim;
  if (sim.scenario.stint && !debriefShown && sim.stintEnded) { debriefShown = true; game.paused = true; syncButtons(); showDebrief(); }
  if (sim.lastReject && sim.lastReject.t !== lastRejectT) { lastRejectT = sim.lastReject.t; toast(`Not possible: ${sim.lastReject.msg}`); }
}
function checkNow(): boolean {
  const errs = checkInvariants(game.sim);
  if (errs.length) { fail(`Invariant violated: ${errs[0]}`); return false; }
  return true;
}

function snapshot(): void {
  const sim = game.sim;
  prev = new Map(sim.traffic.vehicles.map((v) => [v.id, { ...sim.traffic.pose(v, 6), s: v.s, r0: v.route[0] }]));
  prevRs = new Map(sim.rs.map((r) => [r.id, r.x]));
  prevCrane = sim.cranes.map((c) => ({ x: c.x, y: c.trolleyY, z: c.hoistZ }));
}

function fail(msg: string): void {
  violation = msg; game.paused = true; syncButtons();
  const b = $('banner'); b.textContent = `${msg} · use Dev → Copy state to report it`; b.hidden = false;
  console.error(msg);
}

let last = performance.now();
let panelT = 0;
let saveT = 0;
function frame(now: number): void {
  const realDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!violation) {
    try { if (game.advance(realDt, snapshot, afterTick)) afterSteps(); }
    catch (e) { fail(`Simulation error: ${(e as Error).message}`); }
  }
  renderer.draw(game.sim, prev, game.alpha, prevRs, prevCrane);
  panelT += realDt; saveT += realDt;
  if (panelT > 0.25) { panelT = 0; renderPanel(); }
  if (saveT > 30) { saveT = 0; doAutosave(); }
  requestAnimationFrame(frame);
}
function doAutosave(): void { try { autosave(localStorage, game); } catch { /* storage full or blocked */ } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') doAutosave(); });
window.addEventListener('pagehide', doAutosave);

// ---- side panel (TOS-style)
function hhmmss(t: number): string { const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; }
const LEG: Record<string, string> = { idle: 'idle', toPool: '→ pool', inPool: 'parked', toPickup: '→ pick up', toYard: '→ yard (pick up)', atPickup: 'at TP (loading)', toCrane: '→ crane', atCrane: 'under crane', toDrop: '→ yard', atDrop: 'at TP (unloading)', toQueue: 'yard queue', inQueue: 'yard queue (first)' };

/**
 * Text in the UI is always selectable (owner rule). Panels re-render often, so a part is not redrawn while the
 * pointer is pressed in it or while a text selection sits in it; it catches up as soon as the selection goes.
 */
let pressed: HTMLElement | null = null;
addEventListener('pointerdown', (e) => { pressed = e.target as HTMLElement; }, true);
addEventListener('pointerup', () => { setTimeout(() => { pressed = null; }, 0); }, true);
addEventListener('pointercancel', () => { pressed = null; }, true);
function held(el: Element): boolean {
  if (pressed && el.contains(pressed)) return true;
  const s = getSelection();
  return !!s && !s.isCollapsed && ((!!s.anchorNode && el.contains(s.anchorNode)) || (!!s.focusNode && el.contains(s.focusNode)));
}
/** Write text only when it changed and the player isn't selecting in it. */
function putText(el: HTMLElement, t: string): void { if (el.textContent !== t && !held(el)) el.textContent = t; }

let panelHtml = { c: '', i: '' };
let tickerCache = '';
let infoHtml = '';
function renderInfo(): void {
  const el = $('info');
  const html = info && game ? inspectHtml(game.sim, info, TSTATE) : null;
  if (!html) { if (info) info = null; el.hidden = true; infoHtml = ''; return; }
  const full = `<button class="x" data-action="view.infoClose" aria-label="Close">×</button>${html}`;
  if (full !== infoHtml && !held(el)) { el.innerHTML = full; infoHtml = full; }
  el.hidden = false;
}

const TSTATE: Record<string, string> = {
  outside: 'queuing outside', toGateLine: '→ gate', atGateLine: 'waiting for a lane', toGate: '→ gate lane', atGate: 'at the gate',
  waitTrouble: 'waiting for trouble bay', toTrouble: '→ trouble window', atTrouble: 'at trouble window', waitHold: 'admitted, waiting for space', toHold: '→ holding area',
  atHold: 'holding: waiting for a TP', toTP: '→ TP', atTP: 'at TP', toOutGate: '→ out-gate', atOutGate: 'out-gate', leaving: 'leaving',
};

let lanesCache = '';
/** Crane lanes: their own box at the top of the panel (several cranes only). Held while pressed, except mid-drag. */
function renderLanes(force = false): void {
  const el = document.getElementById('lanes');
  if (!el || !game) return;
  const sim = game.sim;
  if (!lanesWanted(sim)) {
    if (lanesCache) { el.innerHTML = ''; lanesCache = ''; el.hidden = true; laneUi.sel = null; renderer.hl.ship = undefined; }
    return;
  }
  // A selected bay that has gone (done, or moved by the supervisor to a crane it can't leave) drops out.
  if (laneUi.sel !== null && !sim.cranes.some((c) => sim.cranePositions(c, c.seqIdx).includes(laneUi.sel!))) { laneUi.sel = null; renderer.hl.ship = undefined; }
  const h = lanesHtml(sim, laneUi);
  if (h !== lanesCache && (force || laneDrag?.on || !held(el))) { el.innerHTML = h; lanesCache = h; el.hidden = false; }
}

/** Dragging a bay chip to the neighbouring crane's lane (mouse and touch; a short press is a tap, handled as an action). */
let laneDrag: { pos: number; x0: number; y0: number; on: boolean; ghost: HTMLElement | null; id: number } | null = null;
function laneDragEnd(drop: boolean): void {
  const d = laneDrag;
  laneDrag = null;
  d?.ghost?.remove();
  const to = laneUi.drag;
  laneUi.drag = null;
  if (d?.on && drop && to) actions.trigger('quay.moveBay', { n: to.to, m: to.pos, x: to.at }, 'drag');
  else renderLanes(true);
}
function wireLaneDrag(): void {
  const host = document.getElementById('panel')!;
  host.addEventListener('pointerdown', (e) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>('#lanes .chip.mv');
    if (!chip || e.button > 0) return;
    laneDrag = { pos: Number(chip.dataset.pos), x0: e.clientX, y0: e.clientY, on: false, ghost: null, id: e.pointerId };
  });
  addEventListener('pointermove', (e) => {
    const d = laneDrag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 10) return;
      d.on = true;
      const src = document.querySelector<HTMLElement>(`#lanes .chip[data-pos="${d.pos}"]`);
      const g = (src?.cloneNode(true) as HTMLElement | undefined) ?? document.createElement('div');
      g.className = 'chip ghost'; g.removeAttribute('data-action'); g.removeAttribute('style'); g.removeAttribute('title');
      if (src) g.style.setProperty('--c', getComputedStyle(src).getPropertyValue('--c'));
      document.body.appendChild(g); d.ghost = g;
      laneUi.sel = null;
    }
    e.preventDefault();
    d.ghost!.style.left = `${e.clientX - 28}px`; d.ghost!.style.top = `${e.clientY - 16}px`;
    const tr = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('#lanes .lane')?.querySelector<HTMLElement>('.track');
    const k = tr ? Number(tr.dataset.crane) : -1;
    // Where along that lane: the drop point picks the place in that crane's order (its own lane: a reorder).
    let next: { pos: number; to: number; at: number } | null = null;
    if (k >= 0) {
      const rc = tr!.getBoundingClientRect();
      const at = dropAt(game.sim, k, d.pos, Math.max(0, Math.min(1, (e.clientX - rc.left) / rc.width)));
      if (game.sim.canMovePos(d.pos, k, at) === null) next = { pos: d.pos, to: k, at };
    }
    if (next?.to !== laneUi.drag?.to || next?.at !== laneUi.drag?.at) { laneUi.drag = next; renderLanes(true); }
  }, { passive: false });
  addEventListener('pointerup', (e) => { if (laneDrag && e.pointerId === laneDrag.id) laneDragEnd(true); });
  addEventListener('pointercancel', (e) => { if (laneDrag && e.pointerId === laneDrag.id) laneDragEnd(false); });
}
wireLaneDrag();

/** The panel has an interactive console (re-rendered only when it changes) and an info section. */
function renderPanel(force = false): void {
  if (!game) return;
  const sim = game.sim;
  putText($('clock'), hhmmss(sim.t));
  renderInfo();
  if (!panel.querySelector('#pc')) { panel.innerHTML = '<div id="lanes"></div><div id="pc"></div><div id="pi"></div>'; panelHtml = { c: '', i: '' }; lanesCache = ''; syncWatch(); }
  renderLanes(force);
  const role = sim.scenario.stint?.role;
  let c = '';
  const hud = sim.scenario.stint ? stintHud() : '';
  if (hud !== hudHtml && !held($('hud'))) { $('hud').innerHTML = hud; hudHtml = hud; }
  if (role === 'gate') c += gateConsoleHtml(sim, gateUi, renderer.hl);
  else if (role === 'yard') { yardUi.paused = game.paused; c += yardConsoleHtml(sim, yardUi, renderer.hl); }
  else if (laneUi.watch && sim.rs.length) {
    const rs = Math.min(watch.rs, sim.rs.length - 1);
    c += `<div class="wtabs"><span class="dim">Watch · yard:</span>${sim.rs.map((r, i) => `<button class="small ${i === rs ? 'on' : ''}" data-action="view.watchRs:${i}">${r.name}</button>`).join('')}</div>`;
    c += `<div class="watch">${yardConsoleHtml(sim, watchUi, renderer.hl, rs)}</div>`;
  }
  const pb = pulseHtml(sim, pulseOpen);
  if (pb !== pulseCache && (force || !held($('pulse')))) { $('pulse').innerHTML = pb; pulseCache = pb; }
  const i = radioHtml(sim) + (role === 'gate' ? gateInfo() : role === 'yard' ? logHtml() : vesselInfo() + (sim.landside ? truckTable() : '') + logHtml());
  const tk = tickerHtml(sim);
  if (tk !== tickerCache && !held($('ticker'))) { $('ticker').innerHTML = tk; tickerCache = tk; }
  const pc = $('pc'), pi = $('pi');
  if (force || c !== panelHtml.c) { patchChildren(pc, c, force); panelHtml.c = c; }
  if (role === 'gate') {
    const card = document.getElementById('gatecard');
    const id = card ? Number(card.dataset.truck) : null;
    if (id !== cardTruck) {
      cardTruck = id; cardSwitchAt = performance.now(); cardLock = cardLockMs;
      if (card) { card.classList.add('fresh'); requestAnimationFrame(() => captureCard('first')); }
    }
  }
  if (i !== panelHtml.i && (force || !held(pi))) {
    const scrollWi = pi.querySelector('.wis')?.scrollTop ?? null;
    pi.innerHTML = i; panelHtml.i = i;
    const wis = pi.querySelector('.wis') as HTMLElement | null;
    if (wis) {
      if (scrollWi !== null) wis.scrollTop = scrollWi;
      const active = wis.querySelector('tr.active') as HTMLElement | null;
      if (active && !wis.matches(':hover')) wis.scrollTop = active.offsetTop - 60;
    }
  }
}

/**
 * Replace only the top-level parts of `el` whose HTML changed, so a ticking timer in the lane list doesn't
 * re-create the truck card (which would drop a text selection or a half-finished tap).
 */
const partCache = new WeakMap<HTMLElement, string[]>();
function patchChildren(el: HTMLElement, html: string, force = false): void {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const next = [...tpl.content.children] as HTMLElement[];
  const nextHtml = next.map((n) => n.outerHTML);
  const old = partCache.get(el);
  if (force || !old || old.length !== next.length || el.children.length !== next.length) {
    el.replaceChildren(...next);
  } else {
    // Leave a part alone while the player has text selected in it (copying a box number); it catches up after.
    nextHtml.forEach((h, i) => {
      if (h === old[i]) return;
      if (held(el.children[i])) { nextHtml[i] = old[i]; return; }
      el.children[i].replaceWith(next[i]);
    });
  }
  partCache.set(el, nextHtml);
}

let hudHtml = '';
function stintHud(): string {
  const sim = game.sim;
  const st = sim.scenario.stint!;
  const left = st.start + st.length - sim.t;
  return `<b class="role">${st.title}</b><span class="left">${left > 0 ? `${Math.ceil(left / 60)} min left` : 'shift over'}</span><button data-action="stint.debrief" title="${left > 0 ? 'How the shift is going so far' : 'End-of-shift report'}">Debrief</button>`;
}

function gateInfo(): string {
  return truckTable() + logHtml(['gate', 'edi', 'stint', 'cmd']);
}

function truckTable(): string {
  const ls = game.sim.landside!;
  const st = ls.stats;
  const turn = st.turnN ? (st.turnSum / st.turnN / 60).toFixed(0) : '–';
  const rows = ls.trucks.filter((k) => k.state !== 'outside').map((k) => `<tr><td>${k.plate}</td><td>${k.kind === 'DROP' ? 'drop' : 'pick'}</td><td>${TSTATE[k.state] ?? k.state}</td><td>${k.load ? formatContainerNumber(k.load) : ''}</td></tr>`).join('');
  return `<h3>Trucks in the terminal</h3>
    <div class="dim">${st.gateOut} through the out-gate · average ${term('TurnTime', 'turn time')} ${turn} min · ${st.troubleTickets} ${term('Trouble', 'trouble tickets')}</div>
    <table>${rows || '<tr><td class="dim">none</td></tr>'}</table>`;
}

function logHtml(kinds?: string[]): string {
  const ev = [...game.sim.events].reverse().filter((e) => !kinds || kinds.includes(e.kind)).slice(0, 80);
  const rows = ev.map((e) => `<div class="k-${e.kind}"><span class="t">${hhmmss(e.t)}</span>${e.msg.replace(/([A-Z]{4})(\d{6})(\d)/g, '$1 $2 $3')}</div>`).join('');
  return `<h3>Event log (${term('COARRI')}, ${term('CODECO')}…)</h3><div class="log">${rows}</div>`;
}

/** Debug tables for the non-stint scenarios; the ship and KPIs live in the terminal bar over the map. */
function vesselInfo(): string {
  const sim = game.sim;
  const tractorRows = sim.tractors.map((t) => {
    const wi = t.wi >= 0 ? sim.wis[t.wi] : null;
    return `<tr><td>${t.name}</td><td>${LEG[t.leg] ?? t.leg}</td><td>${wi ? `${wi.kind} #${wi.seq + 1}` : ''}</td><td>${t.load ? formatContainerNumber(t.load) : ''}</td><td class="warn">${t.waitReason ?? ''}</td></tr>`;
  }).join('');
  const rsRows = sim.rs.map((r) => `<tr><td>${r.name}</td><td>${r.job ? r.job.label.replace(/[A-Z]{4}\d{7}/, (m) => formatContainerNumber(m)) : 'idle'}</td><td>${r.program?.current?.label ?? ''}</td></tr>`).join('');
  // Every crane's list, in its own work order; with several cranes, a heading row per crane.
  const multi = sim.cranes.length > 1;
  const wiRows = sim.cranes.map((cr) => {
    const rows = cr.seq.map((id) => {
      const w = sim.wis[id];
      const che = w.tractor >= 0 ? sim.tractors[w.tractor].name : '';
      const cls = w.status === 'DONE' ? 'done' : id === cr.wi ? 'active' : '';
      return `<tr class="${cls}"><td>${w.seq + 1}</td><td>${w.kind}</td><td>${w.container ? formatContainerNumber(w.container) : w.kind.startsWith('HATCH') ? '(hatch cover)' : w.category ? `class ${w.category}` : ''}</td><td>${w.from}</td><td>${w.to}</td><td>${cr.name}${che ? ' · ' + che : ''}</td><td>${w.status}</td></tr>`;
    }).join('');
    if (!multi || !rows) return rows;
    const left = cr.seq.length - Math.min(cr.seqIdx, cr.seq.length);
    return `<tr class="crh"><th colspan="7">${cr.name} · ${left} of ${cr.seq.length} to do</th></tr>${rows}`;
  }).join('');
  return `
    ${sim.tractors.length ? `<h3>Tractors</h3><table><tr><th></th><th>doing</th><th>${term('WI')}</th><th>box</th><th>waiting</th></tr>${tractorRows}</table>` : ''}
    <h3>Yard: ${term('RS', 'reach stackers')}</h3>
    <table>${rsRows}</table>
    <div class="dim" style="margin-top:4px">Yard ${sim.yard.count()}/${sim.yard.capacity()} slots (${((sim.yard.count() / sim.yard.capacity()) * 100).toFixed(0)}%) · positions like ${term('Yardpos', 'A-05-2-3')} · tractors park at ${term('TP', 'TPs')} and wait in the ${term('Pool', 'pool')}</div>
    ${wiRows ? `<h3>Crane work instructions (${term('WI', 'WI')} list)</h3>
    <div class="wis"><table><tr><th>#</th><th>type</th><th>container</th><th>from</th><th>to</th><th>CHE</th><th>status</th></tr>${wiRows}</table></div>
    <div class="dim" style="margin-top:4px">Ship positions are ${term('Bay', 'bay-row-tier')}; ${term('Hatch', 'hatch covers')} come off before the hold is worked.</div>` : ''}`;
}

// ---- boot: URL scenario > fixture > autosave > default
(() => {
  const fx = params.get('fixture');
  const f = fx ? FIXTURES.find((x) => x.id === fx) : undefined;
  const auto = params.has('scenario') || params.get('new') === '1' ? null : readAutosave(localStorage);
  if (f) startFromSave(f.save);
  // An autosave from different sim code would replay into a different game (old orders failing silently): start that scenario fresh.
  else if (auto && !sameSim(auto)) { try { newGame(auto.scenario, auto.seed); } catch (e) { console.error(e); newGame('gate-first', 1); } toast('New version of the game: your saved shift was started again.'); }
  else if (auto) { try { startFromSave(auto); toast('Resumed your autosave. "New game" starts fresh.'); } catch { newGame('gate-first', 1); } }
  else newGame(params.get('scenario') ?? 'gate-first', Number(params.get('seed') ?? 1));
  syncMapMode();
  if (params.get('paused') === '1') { game.paused = true; syncButtons(); }
  if (DEV_MENU && params.get('devmenu') === '1') actions.trigger('dev.toggleMenu');
  requestAnimationFrame(frame);
})();
