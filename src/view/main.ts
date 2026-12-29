import { SCENARIOS, SCENARIO_GROUPS } from '../sim/scenarios';
import { checkInvariants } from '../sim/invariants';
import { isValidContainerNumber } from '../sim/iso6346';
import { TERMS } from '../data/terms';
import { quayOutcome, stintReport } from '../sim/stint';
import { whatIf, type WhatIfResult } from '../game/whatif';
import { makeBot, Bot } from '../game/bots';
import type { ActionId } from '../input/actions';
import { snapshotElement } from './snapshot';
import { cardProblems, gateConsoleHtml, gateSelect, GateUi, decisionReviewHtml, CardShots, yardConsoleHtml, yardTapStack, yardRs, YardUi, fitBadges } from './consoles';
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
import { canPlanFor, dropAt, Frame, incoming, laneNeeds, lanesHtml, lanesWanted, LaneUi, planWith, stripFrame } from './lanes';
import { berthHead, mgrHtml, type MgrUi } from './gangs';
import { anchorageHtml, scheduleHtml, scheduleWanted } from './schedule';
import { planDropAt, planGive, planHtml, planInit, planNeeds, PlanUi, planWanted } from './plan';
import { buriedDue } from '../sim/due';
import { hhmmss, logHtml, TSTATE, truckTable, vesselInfo } from './panels';
import { hhmm } from './fmt';
import { held, patchChildren, putText } from './dom';
import { DEV_CASES, devCranes } from './devmenu';
import { briefHtml, codexHtml, debriefHtml, type Pb } from './sheets';
import { CALL_MODES, callReaction, callsHtml, clearSent, markSent, newCalls, type CallMode } from './calls';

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
const yardUi: YardUi = { qsel: null, job: null, src: null, plain: plainStart, slots: yardShiftsDone() === 0, focus: null };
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

actions.on('time.togglePause', () => {
  game.paused = !game.paused;
  // #93: playing on after a call paused the game goes back to the speed it ran at before the call.
  if (!game.paused && callRestore) { game.speed = callRestore; callRestore = null; }
  syncButtons();
});
actions.on('time.speed', (a) => { game.speed = a.n ?? 5; game.paused = false; callRestore = null; syncButtons(); });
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
const watchUi: YardUi = { job: null, src: null, plain: false, slots: false, focus: null };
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
/** E3: the berth your lanes and their buttons act on: berth 1 (controller), or the one the manager has stepped in at. */
const foc = (): number => { const s = game?.sim; if (!s?.manager) return 0; return [...s.steppedIn].sort((a, b) => a - b)[0] ?? -1; };
/** Run fn in your lanes' berth (the manager not stepped in anywhere: berth 1, read only). */
const atFoc = <T>(fn: () => T): T => game.sim.inBerth(Math.max(0, foc()), fn);
// ---- E3: the shift manager's strip: gangs, cranes between berths, tractors, step in / hand back.
const mgrUi: MgrUi = { sel: null };
actions.on('mgr.crane', (a) => { mgrUi.sel = a.n === undefined || mgrUi.sel === a.n ? null : a.n; renderLanes(true); });
actions.on('mgr.gangTo', (a) => { if (mgrUi.sel !== null && a.n !== undefined) { const from = mgrUi.sel; mgrUi.sel = null; sendChecked({ type: 'GANG_MOVE', from, to: a.n }); } });
actions.on('mgr.free', () => { if (mgrUi.sel !== null) { const crane = mgrUi.sel; mgrUi.sel = null; sendChecked({ type: 'CALL_CRANE', crane }); } });
actions.on('mgr.callout', () => { if (mgrUi.sel !== null) { const target = mgrUi.sel; mgrUi.sel = null; sendChecked({ type: 'GANG_CALLOUT', target }); } });
actions.on('mgr.hand', (a) => { if (mgrUi.sel !== null && a.n !== undefined) { const crane = mgrUi.sel; mgrUi.sel = null; sendChecked({ type: 'HAND_CRANE', crane, to: a.n }); } });
actions.on('mgr.lend', (a) => {
  const from = a.n ?? -1, to = game.sim.berths.find((b) => Math.abs(b.id - from) === 1)?.id;
  if (from >= 0 && to !== undefined) sendChecked({ type: 'LEND_TRACTORS', from, to, n: 2 });
});
actions.on('mgr.stepIn', (a) => {
  if (a.n === undefined) return;
  // One berth at a time on this screen: stepping in at one hands the other back.
  for (const b of [...game.sim.steppedIn]) if (b !== a.n) game.command({ type: 'HAND_BACK', berth: b });
  laneUi.sel = null; laneUi.drag = null; renderer.hl.ship = undefined;
  sendChecked({ type: 'STEP_IN', berth: a.n });
});
actions.on('mgr.handBack', (a) => { if (a.n !== undefined) { laneUi.sel = null; laneUi.drag = null; renderer.hl.ship = undefined; sendChecked({ type: 'HAND_BACK', berth: a.n }); } });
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
  const sim = game.sim;
  // BACKLOG #79: to a crane of the next berth: into the bays planned for it. Out of such a plan to a crane here: off
  // the plan, then (if it changes anything) moved as usual.
  const inc = atFoc(() => incoming(sim));
  const tgt = inc.find((i) => i.cr.id === crane);
  if (tgt) send({ type: 'PLAN_INCOMING', crane, pos: atFoc(() => planWith(sim, crane, pos, at)), to: callTo(crane) });
  else {
    const from = inc.find((i) => i.planned.includes(pos));
    if (from) send({ type: 'PLAN_INCOMING', crane: from.cr.id, pos: from.planned.filter((p) => p !== pos), to: callTo(from.cr.id) });
    const own = atFoc(() => sim.quayCranes.find((c) => sim.cranePositions(c, c.seqIdx).includes(pos)));
    if (!from || own?.id !== crane || at !== undefined) send(at === undefined ? { type: 'MOVE_POS', pos, crane } : { type: 'MOVE_POS', pos, crane, at });
  }
  const r = game.sim.lastReject;
  if (r && r !== before) toast(`Not possible: ${r.msg}`);
  renderLanes(true);
}
actions.on('quay.handBack', () => { send({ type: 'SPLIT_AUTO', berth: foc() }); renderLanes(true); });
// ---- Act I · 4: planning the crane split before work starts (a draft in the view; sending it is a command).
const planUi: PlanUi = { groups: null, sel: null, drag: null };
actions.on('plan.bay', (a) => {
  planUi.sel = a.n === undefined || planUi.sel === a.n ? null : a.n;
  renderer.hl.ship = planUi.sel ?? undefined;
  renderLanes(true);
});
actions.on('plan.give', (a) => {
  if (planUi.sel === null || a.n === undefined) return;
  planUi.groups = planGive(planUi.groups ?? planInit(game.sim), planUi.sel, a.n);
  // On to the next bay with no crane yet (west to east), so a plan is a few taps.
  const next = [...game.sim.workByPos().keys()].find((p) => !planUi.groups!.some((g) => g.includes(p)));
  planUi.sel = next ?? null;
  renderer.hl.ship = planUi.sel ?? undefined;
  renderLanes(true);
});
actions.on('plan.drop', (a) => {
  if (a.m === undefined || a.n === undefined) return;
  planUi.groups = planGive(planUi.groups ?? planInit(game.sim), a.m, a.n, a.x);
  planUi.sel = null; renderer.hl.ship = undefined;
  renderLanes(true);
});
actions.on('plan.clear', () => { planUi.groups = game.sim.cranes.map(() => []); planUi.sel = null; renderer.hl.ship = undefined; renderLanes(true); });
actions.on('plan.send', () => {
  if (!planUi.groups) return;
  const before = game.sim.lastReject;
  sendChecked({ type: 'PLAN_SPLIT', groups: planUi.groups });
  if (game.sim.lastReject === before && game.paused) { game.paused = false; syncButtons(); }
});
/** Step C, C1: the player's crane and tractor controls on the lanes. */
function sendChecked(c: Parameters<typeof send>[0]): void {
  const before = game.sim.lastReject;
  send(c);
  const r = game.sim.lastReject;
  if (r && r !== before) toast(`Not possible: ${r.msg}`);
  renderLanes(true);
}
// ---- the supervisor's calls (step C, C3): answer a card; what the game does when one comes in (the player's setting).
const CALL_MODE_KEY = 'so.callMode';
let callMode: CallMode = (() => { try { const v = localStorage.getItem(CALL_MODE_KEY); return CALL_MODES.some((m) => m.id === v) ? v as CallMode : 'slow'; } catch { return 'slow'; } })();
let seenCards = 0;
actions.on('quay.answer', (a) => {
  const [id, option] = (a.s ?? '').split('/');
  if (id === undefined || !option) return;
  sendChecked({ type: 'ANSWER_CARD', id: Number(id), option });
  markSent(Number(id), option); // shown at once; the sim applies it on its next tick
  renderCalls(true);
});
actions.on('quay.callMode', () => {
  const i = CALL_MODES.findIndex((m) => m.id === callMode);
  callMode = CALL_MODES[(i + 1) % CALL_MODES.length].id;
  try { localStorage.setItem(CALL_MODE_KEY, callMode); } catch { /* blocked */ }
  toast(`On a call: ${CALL_MODES.find((m) => m.id === callMode)!.label}`);
  renderCalls(true);
});
actions.on('ui.calls', () => { document.getElementById('calls')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
/** A call just came in: pause or slow down, as the player set it. Returns false to stop this frame's ticks. */
function onNewCalls(): boolean {
  const sim = game.sim;
  if (sim.cards.length <= seenCards) return true;
  const fresh = newCalls(sim, seenCards);
  seenCards = sim.cards.length;
  if (fresh.length) callsToView = true;
  const r = callReaction(callMode, fresh);
  if (!r) return true;
  // #93: remember the speed it ran at, once per run of calls (a second call doesn't overwrite ×1 as "before").
  if (callRestore === null && game.speed !== 1) callRestore = game.speed;
  if (r === 'pause') game.paused = true;
  else game.speed = 1;
  callAlert = fresh[fresh.length - 1].title;
  return false;
}
let callAlert: string | null = null;
/**
 * BACKLOG #93 (owner): the speed before a call slowed or paused the game. Once no call is open (answered, or its
 * time ran out), the game goes back to it; if the player picks a speed meanwhile, theirs stands.
 */
let callRestore: number | null = null;
function restoreAfterCalls(): void {
  if (callRestore === null || game.paused) return;
  if (game.sim.cards.some((c) => c.status === 'open')) return;
  game.speed = callRestore; callRestore = null; syncButtons();
}
/**
 * BACKLOG #78 (owner): a new call sits at the top of the panel, often above where you have scrolled to. Scroll the
 * panel (never the page) just enough to show it; not while you press, drag or select in the panel (owner rule: a
 * selection is never broken), then as soon as you let go. The map's call pill stays as the other way to it.
 */
let callsToView = false;
function bringCallsIntoView(): void {
  const panel = document.getElementById('panel'), el = document.getElementById('calls');
  if (!callsToView || !panel || !el) return;
  if (el.hidden || !el.querySelector('.card, button')) { callsToView = false; return; }
  if (laneDrag || held(panel)) return;
  callsToView = false;
  const p = panel.getBoundingClientRect(), r = el.getBoundingClientRect();
  if (r.top < p.top) panel.scrollBy({ top: r.top - p.top - 8, behavior: 'smooth' });
  else if (r.top > p.bottom - 60) panel.scrollBy({ top: r.top - p.top - 8, behavior: 'smooth' });
}
actions.on('quay.feedFirst', (a) => sendChecked({ type: 'FEED_FIRST', crane: a.n ?? -1, berth: foc() }));
// The berth on screen (#83: a crane of the next berth is called to the berth you're looking at, not always berth 1).
const callTo = (crane: number): number | undefined => { const f = Math.max(0, foc()); return game.sim.cranes[crane]?.berth !== f ? f : undefined; };
actions.on('quay.callCrane', (a) => { if (a.n !== undefined) sendChecked({ type: 'CALL_CRANE', crane: a.n, to: callTo(a.n) }); });
// BACKLOG #79: a crane of the next berth, once it has no bays left there; or take that call back.
actions.on('quay.callFree', (a) => { if (a.n !== undefined) sendChecked({ type: 'CALL_CRANE', crane: a.n, when: 'free', to: callTo(a.n) }); });
actions.on('quay.clearPlan', (a) => { if (a.n !== undefined) sendChecked({ type: 'PLAN_INCOMING', crane: a.n, pos: [], to: callTo(a.n) }); });
actions.on('quay.cancelCall', (a) => { if (a.n !== undefined) sendChecked({ type: 'CANCEL_CALL', crane: a.n, to: callTo(a.n) }); });
actions.on('quay.releaseCrane', (a) => { if (a.n !== undefined) sendChecked({ type: 'RELEASE_CRANE', crane: a.n }); });
actions.on('quay.sendCrane', (a) => { const [k, b] = (a.s ?? '').split('>').map(Number); if (Number.isInteger(k) && Number.isInteger(b)) sendChecked({ type: 'RELEASE_CRANE', crane: k, to: b }); });
actions.on('quay.tractorMode', (a) => sendChecked({ type: 'TRACTOR_MODE', mode: a.s === 'fixed' ? 'fixed' : 'pooled', berth: foc() }));
actions.on('quay.tractors', (a) => atFoc(() => {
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
  sendChecked({ type: 'TRACTOR_MODE', mode: 'fixed', sizes, berth: foc() });
}));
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
  if (info?.kind === 'rs' && game.sim.scenario.stint?.rsAll && game.sim.stintActive && game.sim.rs[info.id]?.manual && yardUi.rs !== info.id) { yardUi.rs = info.id; yardUi.qsel = null; renderPanel(true); }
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
actions.on('stint.begin', () => {
  closeModal();
  // Act I · 4: the split comes first. The clock waits (paused) while you plan; sending the split starts it.
  if (planWanted(game.sim) && !game.sim.splitSent) { toast('Plan the crane split: the clock waits while you plan.'); renderLanes(true); document.getElementById('lanes')?.scrollIntoView({ block: 'start' }); syncButtons(); return; }
  game.paused = false; syncButtons();
});
actions.on('stint.continue', () => { closeModal(); game.paused = false; syncButtons(); });
actions.on('stint.again', () => { closeModal(); newGame(game.scenarioId, game.seed + 1); });
actions.on('stint.debrief', () => showDebrief());
actions.on('debrief.whatif', (a) => runWhatIf(a.n ?? -1));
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
const myRs = () => yardRs(game.sim, yardUi);
// #88: pick the reach stacker your orders go to (a shared zone), from the console or by tapping it on the map.
actions.on('yard.rs', (a) => { if (a.n === undefined) return; yardUi.rs = a.n; yardUi.qsel = null; renderPanel(true); });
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
// #97: queue buttons name their machine ("rs_i"; i = -1 for the move in progress); a bare number is the picked machine's.
const rsI = (a: { n?: number; s?: string }): [number, number] | null => {
  if (a.s !== undefined) { const [m, i] = a.s.split('_').map(Number); return Number.isFinite(m) && Number.isFinite(i) ? [m, i] : null; }
  return a.n !== undefined ? [myRs(), a.n] : null;
};
actions.on('yard.qsel', (a) => {
  const p = rsI(a), r = p ? game.sim.rs[p[0]] : undefined;
  if (!p || !r) return;
  const o = p[1] === -1 ? (r.program ? r.current ?? undefined : undefined) : r.orders[p[1]];
  yardUi.qsel = !o || yardUi.qsel === o ? null : o;
  renderPanel(true);
});
actions.on('yard.cancel', (a) => { const p = rsI(a); if (p) send({ type: 'RS_CANCEL', rs: p[0], index: p[1] }); });
actions.on('yard.up', (a) => { const p = rsI(a); if (p) send({ type: 'RS_MOVE', rs: p[0], index: p[1], by: -1 }); });
actions.on('yard.down', (a) => { const p = rsI(a); if (p) send({ type: 'RS_MOVE', rs: p[0], index: p[1], by: 1 }); });
// #87: give a queued order to the other machine (the button: end of its queue), or drop it at a place (a drag).
actions.on('yard.give', (a) => { const [m, i, t] = (a.s ?? '').split('_').map(Number); if ([m, i, t].every(Number.isFinite)) sendChecked({ type: 'RS_PLACE', rs: m, index: i, to: t, at: game.sim.rs[t]?.orders.length ?? 0 }); });
actions.on('yard.place', (a) => { const [rs, i, t, at] = (a.s ?? '').split('-').map(Number); if ([rs, i, t, at].every(Number.isFinite)) sendChecked({ type: 'RS_PLACE', rs, index: i, to: t, at }); });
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
  openModal(briefHtml(game.sim, gateUi.plain), 'stint.begin', false);
}
/** Personal bests per scenario (overall total and each dimension), kept in this browser. */

let pbRecorded = false;
function readPb(id: string): Pb | null { try { const v = localStorage.getItem(`so.pb.${id}`); return v ? JSON.parse(v) as Pb : null; } catch { return null; } }
function showDebrief(): void {
  const r = stintReport(game.sim);
  if (!r) { toast('The stint has not started yet.'); return; }
  game.paused = true; syncButtons();
  const id = game.sim.scenario.id;
  const old = readPb(id);
  if (r.over && !pbRecorded) {
    pbRecorded = true;
    const pb: Pb = { total: Math.max(r.score, old?.total ?? 0), dims: { ...(old?.dims ?? {}) } };
    for (const d of r.dims) pb.dims[d.key] = Math.max(d.score, pb.dims[d.key] ?? 0);
    try {
      localStorage.setItem(`so.pb.${id}`, JSON.stringify(pb));
      if (r.role === 'yard') localStorage.setItem(YARD_SHIFTS_KEY, String(yardShiftsDone() + 1));
    } catch { /* storage blocked */ }
  }
  openModal(debriefHtml(r, old, game.sim.scenario.stint?.start ?? 0), 'stint.continue', !r.over);
}
/**
 * C5 "what if you hadn't?": replay the night without one decision, in slices so the page stays responsive. Only its
 * own result span is written to (text elsewhere stays selectable). One replay at a time; a new game cancels it.
 */
let wifRun = 0;
function runWhatIf(idx: number): void {
  const r = stintReport(game.sim);
  const d = r?.decisions?.find((x) => x.idx === idx && x.whatIf);
  const out = document.getElementById(`wif-${idx}`);
  if (!r || !d || !out) return;
  const run = ++wifRun, g0 = game;
  const now = quayOutcome(game.sim);
  const it = whatIf(game.scenarioId, game.seed, game.log, game.sim, idx, d.whatIf!);
  out.textContent = 'replaying… 0%';
  const tick = () => {
    if (run !== wifRun || g0 !== game) { out.textContent = ''; return; }
    const t0 = performance.now();
    for (;;) {
      const s = it.next();
      if (s.done) { out.innerHTML = whatIfText(s.value, now, d.whatIf === 'split' ? 'With the even split' : 'Without it'); return; }
      out.textContent = `replaying… ${Math.round(s.value * 100)}%`;
      if (performance.now() - t0 > 30) break;
    }
    setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
}
function whatIfText(w: WhatIfResult, now: WhatIfResult, head: string): string {
  const diff = (a: number, b: number, unit: string, f = (x: number) => String(Math.round(x))) => Math.abs(a - b) < 0.5 ? '<span class="dim">same</span>' : `<b class="${a > b ? 'bad' : 'ok'}">${a > b ? '+' : '−'}${f(Math.abs(a - b))}${unit}</b>`;
  // E4, the shift manager: every ship's minutes late, summed (and the night's last box).
  const last = w.late !== undefined && now.late !== undefined
    ? `ships late ${Math.round(w.late / 60)} min in all (${diff(w.late / 60, now.late / 60, ' min')}), last box ${Number.isFinite(w.last) ? hhmm(w.last) : '-'}`
    : Number.isFinite(w.last) ? `last box ${hhmm(w.last)} (${diff(w.last / 60, now.last / 60, ' min')})` : 'last box: not done';
  const short = w.short !== now.short ? `, ${w.short} box${w.short === 1 ? '' : 'es'} short-shipped (you: ${now.short})` : '';
  return `→ ${head}: ${last}, labour ${Math.round(w.labour)} gang-h (${diff(w.labour, now.labour, ' gang-h')}), cost £${Math.round(w.cost).toLocaleString('en-GB')} (${diff(w.cost, now.cost, '', (x) => `£${Math.round(x).toLocaleString('en-GB')}`)})${short}.`;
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
  openModal(codexHtml(key));
  if (key) document.getElementById(`cx-${key}`)?.scrollIntoView({ block: 'center' });
}

// ---- dev menu (?dev=1)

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
    ${devCranes(game.sim)}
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
  document.body.classList.toggle('cranes', (!role || role === 'quay') && g.sim.cranes.length > 1);
  // Guided first shift (D6): plain-English helper on for this shift (the player's own setting is not changed).
  if (g.sim.scenario.stint?.guided) { gateUi.plain = yardUi.plain = true; syncPlainBtn(); }
  else { gateUi.plain = yardUi.plain = plainPref(); syncPlainBtn(); }
  renderer.hl = { vehicles: new Set(), stacks: [], zone: null };
  laneUi.sel = null; laneUi.drag = null;
  seenCards = g.sim.cards.length; callAlert = null; callRestore = null;
  const L = g.sim.layout, land = L.land;
  renderer.bounds = L.bounds;
  renderer.setLayout(L);
  // "My area": the gate clerk's lanes, trouble window and holding area; or the yard block and its TPs.
  renderer.focus = role === 'gate' && land ? [land.colX - 78, land.holdY - 22, land.colX + 34, land.fenceY + 22]
    : role === 'yard' ? [168, 60, 448, 152] : L.bounds;
  $('myAreaBtn').hidden = !role || role === 'quay';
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
  if (!onNewCalls()) return false;
  restoreAfterCalls();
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
  if (sim.lastReject && sim.lastReject.t !== lastRejectT) { lastRejectT = sim.lastReject.t; toast(`Not possible: ${sim.lastReject.msg}`); clearSent(); }
  if (callAlert) { toast(`Call: ${callAlert}${game.paused ? ' (paused)' : ' (×1)'}`); callAlert = null; syncButtons(); renderCalls(true); }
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


let panelHtml = { c: '', i: '' };
let tickerCache = '';
let anchorCache = '';
let infoHtml = '';
function renderInfo(): void {
  const el = $('info');
  const html = info && game ? inspectHtml(game.sim, info, TSTATE) : null;
  if (!html) { if (info) info = null; el.hidden = true; infoHtml = ''; return; }
  const full = `<button class="x" data-action="view.infoClose" aria-label="Close">×</button>${html}`;
  if (full !== infoHtml && !held(el)) { el.innerHTML = full; infoHtml = full; }
  el.hidden = false;
}

let callsCache = '';
/** The supervisor's calls, above the lanes, and the map's call pill. Held while pressed or selecting, as every panel. */
function renderCalls(force = false): void {
  const el = document.getElementById('calls');
  if (!el || !game) return;
  const ro = !!laneUi.watch || game.sim.scenario.group === 'test';
  const h = ro ? '' : callsHtml(game.sim, callMode);
  if (h !== callsCache && (force || !held(el))) { el.innerHTML = h; callsCache = h; el.hidden = !h; }
  bringCallsIntoView();
  const n = ro ? 0 : game.sim.cards.filter((c) => c.status === 'open').length;
  const pill = $('callPill');
  pill.hidden = !n;
  putText(pill, n ? `☎ ${n} call${n > 1 ? 's' : ''} waiting ▸` : '');
}
let lanesCache = '';
/** Crane lanes: their own box at the top of the panel (several cranes only). Held while pressed, except mid-drag. */
function renderLanes(force = false): void {
  const el = document.getElementById('lanes');
  if (!el || !game) return;
  const sim = game.sim;
  // D4: the berth schedule strip, your berth's lanes, and the other berths' lanes (read only, their supervisor's).
  // While you plan the split (D5, owner): the planner takes your lanes' place, with the schedule and berth 2 shown too.
  const planning = planWanted(sim);
  const parts: string[] = [];
  if (sim.manager) return renderManager(el);
  if (planning && planUi.groups && planUi.groups.length !== sim.cranes.length) planUi.groups = null;
  // The other berths' lanes shown below yours (read only), and one time line for all of them (owner: "align the timings").
  const others = laneUi.open || planning ? sim.berths.slice(1).filter((b) => sim.calls[b.call]?.status === 'working' && b.cranes.length) : [];
  // BACKLOG #80 (owner): every strip (the berth schedule, your lanes or planner, the other berths' lanes) on one
  // time line at one scale, so the window and shift lines slide together.
  const sched = scheduleWanted(sim);
  const mineCall = sim.calls[sim.activeCall];
  const own = mineCall && (planning || lanesWanted(sim) || others.length) ? (planning ? planNeeds(sim, planUi) : laneNeeds(sim)) : null;
  let frame: Frame | undefined;
  if (own || sched) {
    const T0 = own ? own.T0 : sim.t - 1800;
    frame = stripFrame(T0);
  }
  if (sched) parts.push(`<div class="schbox">${scheduleHtml(sim, frame)}</div>`);
  if (planning) {
    parts.push(planHtml(sim, planUi, frame));
  } else if (lanesWanted(sim)) {
    // A selected bay that has gone (done, or moved by the supervisor to a crane it can't leave) drops out.
    if (laneUi.sel !== null && !sim.quayCranes.some((c) => sim.cranePositions(c, c.seqIdx).includes(laneUi.sel!))) { laneUi.sel = null; renderer.hl.ship = undefined; }
    parts.push(lanesHtml(sim, { ...laneUi, frame }));
  } else if (laneUi.sel !== null) { laneUi.sel = null; renderer.hl.ship = undefined; }
  for (const b of others) {
    const c = sim.calls[b.call];
    parts.push(`<div class="lothers">${sim.inBerth(b.id, () => lanesHtml(sim, { watch: true, open: true, sel: null, drag: null, frame, title: `${b.name} · ${c.name} <span class="dim">(their supervisor's; read only)</span>` }))}</div>`);
  }
  if (!parts.length) {
    if (lanesCache) { el.innerHTML = ''; lanesCache = ''; el.hidden = true; }
    return;
  }
  const h = parts.join('');
  if (h !== lanesCache && (force || laneDrag?.on || !held(el))) { el.innerHTML = h; lanesCache = h; el.hidden = false; }
}

/**
 * E3, the shift manager's seat: the berth schedule, the gang strip, then each berth's header and lanes on one time
 * line: yours to change where you have stepped in, read only (its supervisor's) elsewhere.
 */
function renderManager(el: HTMLElement): void {
  const sim = game.sim;
  const parts: string[] = [];
  const f = foc();
  const live = sim.berths.filter((b) => b.cranes.length);
  const working = live.filter((b) => sim.calls[b.call]?.status === 'working');
  // One time line for the schedule and every berth's lanes (BACKLOG #80).
  const sched = scheduleWanted(sim);
  const needs = working.map((b) => sim.inBerth(b.id, () => laneNeeds(sim))).filter((x): x is NonNullable<typeof x> => !!x);
  const T0 = needs.length ? Math.min(...needs.map((n) => n.T0)) : sim.t - 1800;
  const frame: Frame = stripFrame(T0);
  if (sched) parts.push(`<div class="schbox">${scheduleHtml(sim, frame)}</div>`);
  if (mgrUi.sel !== null && !sim.cranes[mgrUi.sel]) mgrUi.sel = null;
  parts.push(mgrHtml(sim, mgrUi));
  if (laneUi.sel !== null && (f < 0 || !sim.inBerth(f, () => sim.quayCranes.some((c) => sim.cranePositions(c, c.seqIdx).includes(laneUi.sel!))))) { laneUi.sel = null; renderer.hl.ship = undefined; }
  for (const b of live) {
    parts.push(berthHead(sim, b.id));
    if (!working.includes(b)) continue;
    const c = sim.calls[b.call];
    if (b.id === f) parts.push(sim.inBerth(b.id, () => lanesHtml(sim, { ...laneUi, open: true, frame })));
    else parts.push(`<div class="lothers">${sim.inBerth(b.id, () => lanesHtml(sim, { watch: true, open: laneUi.open, sel: null, drag: null, frame, title: `${b.name} · ${c.name} <span class="dim">(its supervisor's; step in to change it)</span>` }))}</div>`);
  }
  const h = parts.join('');
  if (h !== lanesCache && (laneDrag?.on || !held(el))) { el.innerHTML = h; lanesCache = h; el.hidden = false; }
}

/** Dragging a bay chip to the neighbouring crane's lane (mouse and touch; a short press is a tap, handled as an action). */
let laneDrag: { pos: number; x0: number; y0: number; on: boolean; ghost: HTMLElement | null; id: number } | null = null;
function laneDragEnd(drop: boolean): void {
  const d = laneDrag;
  laneDrag = null;
  d?.ghost?.remove();
  const to = laneUi.drag, pto = planUi.drag;
  laneUi.drag = null; planUi.drag = null;
  if (d?.on && drop && pto) actions.trigger('plan.drop', { n: pto.to, m: pto.pos, x: pto.at }, 'drag');
  else if (d?.on && drop && to) actions.trigger('quay.moveBay', { n: to.to, m: to.pos, x: to.at }, 'drag');
  else renderLanes(true);
}
function wireLaneDrag(): void {
  const host = document.getElementById('panel')!;
  host.addEventListener('pointerdown', (e) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>('#lanes .chip.mv, #lanes .pbay.mv');
    if (!chip || e.button > 0) return;
    laneDrag = { pos: Number(chip.dataset.pos), x0: e.clientX, y0: e.clientY, on: false, ghost: null, id: e.pointerId };
  });
  addEventListener('pointermove', (e) => {
    const d = laneDrag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 10) return;
      d.on = true;
      const src = document.querySelector<HTMLElement>(`#lanes .chip[data-pos="${d.pos}"], #lanes .pbay[data-pos="${d.pos}"]`);
      const g = (src?.cloneNode(true) as HTMLElement | undefined) ?? document.createElement('div');
      g.className = 'chip ghost'; g.removeAttribute('data-action'); g.removeAttribute('style'); g.removeAttribute('title');
      if (src) g.style.setProperty('--c', getComputedStyle(src).getPropertyValue('--c'));
      document.body.appendChild(g); d.ghost = g;
      laneUi.sel = null; planUi.sel = null;
    }
    e.preventDefault();
    d.ghost!.style.left = `${e.clientX - 28}px`; d.ghost!.style.top = `${e.clientY - 16}px`;
    // Planning the split (Act I · 4): any crane's lane, or back to the bays to plan.
    if (planWanted(game.sim)) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const ship = el?.closest<HTMLElement>('#lanes .pship');
      const ptr = el?.closest<HTMLElement>('#lanes .lane')?.querySelector<HTMLElement>('.track');
      const pk = ship ? -1 : ptr ? Number(ptr.dataset.crane) : null;
      let pn: PlanUi['drag'] = null;
      if (pk === -1) pn = { pos: d.pos, to: -1 };
      else if (pk !== null && !game.sim.planReach(game.sim.cranes[pk], d.pos)) {
        const rc = ptr!.getBoundingClientRect();
        pn = { pos: d.pos, to: pk, at: planDropAt(pk, d.pos, Math.max(0, Math.min(1, (e.clientX - rc.left) / rc.width))) };
      }
      if (pn?.to !== planUi.drag?.to || pn?.at !== planUi.drag?.at) { planUi.drag = pn; renderLanes(true); }
      return;
    }
    const tr = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('#lanes .lane')?.querySelector<HTMLElement>('.track');
    const k = tr ? Number(tr.dataset.crane) : -1;
    // Where along that lane: the drop point picks the place in that crane's order (its own lane: a reorder).
    let next: { pos: number; to: number; at: number } | null = null;
    if (k >= 0) {
      const rc = tr!.getBoundingClientRect();
      const at = atFoc(() => dropAt(game.sim, k, d.pos, Math.max(0, Math.min(1, (e.clientX - rc.left) / rc.width))));
      if (atFoc(() => game.sim.canMovePos(d.pos, k, at, true)) === null || atFoc(() => canPlanFor(game.sim, k, d.pos))) next = { pos: d.pos, to: k, at };
    }
    if (next?.to !== laneUi.drag?.to || next?.at !== laneUi.drag?.at) { laneUi.drag = next; renderLanes(true); }
  }, { passive: false });
  addEventListener('pointerup', (e) => { if (laneDrag && e.pointerId === laneDrag.id) laneDragEnd(true); });
  addEventListener('pointercancel', (e) => { if (laneDrag && e.pointerId === laneDrag.id) laneDragEnd(false); });
}
wireLaneDrag();

/** #87: dragging a reach stacker's queued order to a new place in its queue, or to the other machine you drive
 *  (mouse and touch). A short press stays a tap (the order's own actions). The drop place shows as a gap. */
let qDrag: { rs: number; i: number; x0: number; y0: number; on: boolean; ghost: HTMLElement | null; id: number } | null = null;
function qDragEnd(drop: boolean): void {
  const d = qDrag, to = yardUi.drag;
  qDrag = null; yardUi.drag = null;
  d?.ghost?.remove();
  // The click that follows a drag is not a tap on the order.
  if (d?.on) addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
  if (d?.on && drop && to && !to.err) {
    // `at` counts places in the list as it is; in its own list, the order's own place comes out first.
    const at = to.to === d.rs && to.at > d.i ? to.at - 1 : to.at;
    if (to.to !== d.rs || at !== d.i) { actions.trigger('yard.place', { s: `${d.rs}-${d.i}-${to.to}-${at}` }, 'drag'); return; }
  }
  renderPanel(true);
}
function wireQueueDrag(): void {
  $('panel').addEventListener('pointerdown', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('#pc .qlist .q.mv');
    if (!li || e.button > 0 || (e.target as HTMLElement).closest('button')) return;
    qDrag = { rs: Number(li.dataset.rs), i: Number(li.dataset.i), x0: e.clientX, y0: e.clientY, on: false, ghost: null, id: e.pointerId };
  });
  addEventListener('pointermove', (e) => {
    const d = qDrag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 8) return;
      d.on = true;
      const src = document.querySelector<HTMLElement>(`#pc .qlist .q[data-rs="${d.rs}"][data-i="${d.i}"]`);
      const g = document.createElement('div');
      g.className = 'q qghost'; g.textContent = src?.querySelector('.qt')?.textContent ?? '';
      document.body.appendChild(g); d.ghost = g;
      getSelection()?.removeAllRanges();
    }
    e.preventDefault();
    d.ghost!.style.left = `${e.clientX + 10}px`; d.ghost!.style.top = `${e.clientY - 14}px`;
    // Which list, and which place in it: before the row under the pointer (after it past its middle); else the end.
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const list = el?.closest<HTMLElement>('#pc .rscol, #pc .nowcard')?.querySelector<HTMLElement>('.qlist');
    let next: YardUi['drag'] = null;
    if (list) {
      const to = Number(list.dataset.rsq);
      const rows = [...list.querySelectorAll<HTMLElement>('.q[data-i]')];
      let at = rows.length;
      for (const row of rows) { const rc = row.getBoundingClientRect(); if (e.clientY < rc.top + rc.height / 2) { at = Number(row.dataset.i); break; } }
      const sim = game.sim, from = sim.rs[d.rs], tgt = sim.rs[to];
      const err = !tgt ? 'no such machine' : !tgt.manual ? `${tgt.name} is not yours to drive` : sim.rsPlaceError(from, d.i, tgt);
      next = { rs: d.rs, i: d.i, to, at, err };
    }
    const cur = yardUi.drag;
    if (next?.to !== cur?.to || next?.at !== cur?.at || next?.err !== cur?.err) { yardUi.drag = next; renderPanel(true); }
  }, { passive: false });
  addEventListener('pointerup', (e) => { if (qDrag && e.pointerId === qDrag.id) qDragEnd(true); });
  addEventListener('pointercancel', (e) => { if (qDrag && e.pointerId === qDrag.id) qDragEnd(false); });
}
wireQueueDrag();
window.addEventListener('resize', () => { const pc = document.getElementById('pc'); if (pc) fitBadges(pc); });

/** The panel has an interactive console (re-rendered only when it changes) and an info section. */
function renderPanel(force = false): void {
  if (!game) return;
  const sim = game.sim;
  putText($('clock'), hhmmss(sim.t));
  renderInfo();
  if (!panel.querySelector('#pc')) { panel.innerHTML = '<div id="calls" hidden></div><div id="lanes"></div><div id="pc"></div><div id="pi"></div>'; panelHtml = { c: '', i: '' }; lanesCache = ''; callsCache = ''; syncWatch(); }
  renderCalls(force);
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
  const i = radioHtml(sim) + (role === 'gate' ? gateInfo() : role === 'yard' ? logHtml(sim) : vesselInfo(sim) + (sim.landside ? truckTable(sim) : '') + logHtml(sim));
  const tk = tickerHtml(sim);
  if (tk !== tickerCache && !held($('ticker'))) { $('ticker').innerHTML = tk; tickerCache = tk; }
  const an = anchorageHtml(sim);
  if (an !== anchorCache && !held($('anchorage'))) { $('anchorage').innerHTML = an; $('anchorage').hidden = !an; anchorCache = an; }
  const pc = $('pc'), pi = $('pi');
  if (force || c !== panelHtml.c) { patchChildren(pc, c, force); panelHtml.c = c; fitBadges(pc); }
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

let hudHtml = '';
function stintHud(): string {
  const sim = game.sim;
  const st = sim.scenario.stint!;
  const left = st.start + st.length - sim.t;
  if (st.role === 'quay' && sim.manager) {
    // E4: the shift manager's bar: how many ships on the schedule are done.
    const n = sim.scenario.schedule?.length ?? 1, done = sim.calls.filter((c) => c.status !== 'working' && c.tLastMove > 0).length;
    return `<b class="role">${st.title}</b><span class="left">${sim.stintEnded ? 'last ship done: shift over' : `ships done ${done} of ${n}`}</span><button data-action="stint.debrief" title="${sim.stintEnded ? 'End-of-shift report' : 'How the night is going so far'}">Debrief</button>`;
  }
  if (st.role === 'quay') {
    const call = sim.stintCall;
    const win = call && call.deadline >= 0 ? `window ${hhmm(call.deadline)}` : 'ship not alongside yet';
    return `<b class="role">${st.title}</b><span class="left">${sim.stintEnded ? 'last box: shift over' : win}</span><button data-action="stint.debrief" title="${sim.stintEnded ? 'End-of-shift report' : 'How the night is going so far'}">Debrief</button>`;
  }
  return `<b class="role">${st.title}</b><span class="left">${left > 0 ? `${Math.ceil(left / 60)} min left` : 'shift over'}</span><button data-action="stint.debrief" title="${left > 0 ? 'How the shift is going so far' : 'End-of-shift report'}">Debrief</button>`;
}

function gateInfo(): string {
  return truckTable(game.sim) + logHtml(game.sim, ['gate', 'edi', 'stint', 'cmd']);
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
