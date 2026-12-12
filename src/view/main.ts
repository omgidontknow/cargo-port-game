import { SCENARIOS } from '../sim/scenarios';
import { checkInvariants } from '../sim/invariants';
import { formatContainerNumber } from '../sim/iso6346';
import { TERMS } from '../data/terms';
import { FIXTURES } from '../data/fixtures';
import { RUNGS } from '../data/rungs';
import { GameLoop } from '../game/loop';
import { autosave, BUILD, loadSave, makeSave, parseSave, readAutosave, Save, SaveError } from '../game/save';
import { Actions } from '../input/actions';
import { bindDom } from '../input/bindings';
import { COLORS, VehPose, WorldRenderer } from './world';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('world');
const panel = $('panel');
const renderer = new WorldRenderer(canvas);
const params = new URLSearchParams(location.search);
/** Dev mode: ?dev=1 (or the Vite dev server). Turns on the dev menu and per-tick invariant checks. */
const DEV_MENU = params.get('dev') === '1';
const CHECK_INVARIANTS = DEV_MENU || import.meta.env.DEV;

let game = undefined as unknown as GameLoop;
let prev = new Map<number, VehPose>();
let prevRs = new Map<number, number>();
let prevCrane: { x: number; y: number; z: number } | null = null;
let violation: string | null = null;

// ---- preview builds (branch deploys live under /preview/<branch>/)
const pm = location.pathname.match(/\/preview\/([^/]+)\//);
if (pm) { const el = $('preview'); el.textContent = `PREVIEW: ${decodeURIComponent(pm[1])} · ${BUILD}`; el.hidden = false; }

// ---- actions: every input (mouse, keyboard, touch) goes through here
const actions = new Actions();
const SPEEDS = [1, 5, 30, 300];
const toast = (msg: string) => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout((toast as unknown as { h: number }).h); (toast as unknown as { h: number }).h = window.setTimeout(() => { t.hidden = true; }, 2500); };

actions.on('time.togglePause', () => { game.paused = !game.paused; syncButtons(); });
actions.on('time.speed', (a) => { game.speed = a.n ?? 5; game.paused = false; syncButtons(); });
actions.on('time.step', () => { game.paused = true; syncButtons(); stepSim(1); renderPanel(); });
actions.on('time.minute', () => { game.paused = true; syncButtons(); stepSim(Math.round(60 / game.sim.dt)); renderPanel(); });
actions.on('crane.toggleHold', () => {
  game.command(game.sim.crane.held ? { type: 'RELEASE_CRANE' } : { type: 'HOLD_CRANE' });
  if (game.paused) stepSim(1);
  renderPanel();
});
actions.on('view.zoom', (a) => renderer.zoomAt(a.n ?? 1, a.x, a.y));
actions.on('view.pan', (a) => { if (a.s === 'px') renderer.panPx(a.n ?? 0, a.m ?? 0); else renderer.cam.x += a.n ?? 0; });
actions.on('view.fit', () => renderer.fit());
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
actions.on('dev.rung', (a) => { const r = RUNGS.find((x) => x.id === a.s); if (r?.built && r.scenario) newGame(r.scenario, 1); else toast(`${r?.name ?? a.s}: not built yet (Phase ${r?.phase})`); });
actions.on('dev.grant', () => toast('No economy yet: cash and reputation arrive with Phases 6–7.'));
actions.on('dev.copyState', async () => {
  const s = makeSave(game);
  const text = JSON.stringify({ bug: 'paste into an issue', seed: s.seed, scenario: s.scenario, tick: s.tick, gameTime: hhmmss(game.sim.t), url: location.href, save: s });
  try { await navigator.clipboard.writeText(text); toast('State copied to clipboard'); }
  catch { console.log(text); toast('Clipboard blocked: state printed to the console'); }
});

// ---- controls
const scenarioSel = $<HTMLSelectElement>('scenario');
for (const s of SCENARIOS) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; scenarioSel.appendChild(o); }
const speedsEl = $('speeds');
for (const sp of SPEEDS) {
  const b = document.createElement('button');
  b.textContent = `×${sp}`; b.dataset.sp = String(sp); b.dataset.action = `time.speed:${sp}`;
  speedsEl.appendChild(b);
}
function syncButtons(): void {
  for (const b of speedsEl.querySelectorAll('button')) b.classList.toggle('on', Number((b as HTMLElement).dataset.sp) === game.speed && !game.paused);
  $('play').textContent = game.paused ? '▶ Play' : '⏸ Pause';
  scenarioSel.value = game.scenarioId;
  $<HTMLInputElement>('seed').value = String(game.seed);
  renderDev();
}
bindDom(actions, document.body, canvas);
window.addEventListener('resize', () => renderer.fit());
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

$('legend').innerHTML = `<i style="background:${COLORS.IMP}"></i>import <i style="background:${COLORS.EXP}"></i>export <i style="background:${COLORS.TS}"></i>transhipment <i style="background:${COLORS.ROB}"></i>on board <i style="background:${COLORS.hatch}"></i>hatch cover <i style="background:${COLORS.tractor}"></i>tractor <i style="background:${COLORS.rs}"></i>reach stacker · drag to pan, wheel/pinch to zoom`;

// ---- dev menu (?dev=1)
function renderDev(): void {
  const d = $('dev');
  if (!DEV_MENU || d.hidden || !game) return;
  const ov = (k: string, label: string) => `<button data-action="overlay.toggle:${k}" class="${renderer.overlays.has(k) ? 'on' : ''}">${label}</button>`;
  d.innerHTML = `
    <div class="devhead"><b>Dev menu</b> <span class="dim">build ${BUILD}</span><button data-action="dev.toggleMenu">✕</button></div>
    <h4>Jump to rung</h4>
    <div class="grid">${RUNGS.map((r) => `<button data-action="dev.rung:${r.id}" ${r.built ? '' : 'class="stub"'} title="${r.act} · Phase ${r.phase}">${r.name}${r.built ? '' : ' (stub)'}</button>`).join('')}</div>
    <h4>Preset scenarios</h4>
    <div class="grid">${FIXTURES.map((f) => `<button data-action="dev.loadFixture:${f.id}">${f.name}</button>`).join('')}</div>
    <h4>Time</h4>
    <div class="row"><button data-action="time.togglePause">${game.paused ? '▶' : '⏸'}</button>${[1, 4, 16].map((s) => `<button data-action="time.speed:${s}" class="${game.speed === s && !game.paused ? 'on' : ''}">${s}×</button>`).join('')}<button data-action="time.step">Step</button></div>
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
  g.speed = game?.speed ?? Number(params.get('speed') ?? 5);
  attach(g);
  const t0 = Number(params.get('t') ?? 0);
  if (t0 > 0) { params.delete('t'); stepSim(Math.round(t0 / g.sim.dt)); }
}

function startFromSave(s: Save): void {
  attach(loadSave(s));
}

function attach(g: GameLoop): void {
  game = g;
  prev = new Map(); prevRs = new Map(); prevCrane = null; violation = null;
  $('banner').hidden = true;
  renderer.fit();
  syncButtons();
  renderPanel();
}

function stepSim(n: number): void {
  game.stepTicks(n, snapshot, () => !CHECK_INVARIANTS || checkNow());
}
function checkNow(): boolean {
  const errs = checkInvariants(game.sim);
  if (errs.length) { fail(`Invariant violated: ${errs[0]}`); return false; }
  return true;
}

function snapshot(): void {
  const sim = game.sim;
  prev = new Map(sim.tractors.map((t) => [t.veh.id, sim.traffic.pose(t.veh, 6)]));
  prevRs = new Map(sim.rs.map((r) => [r.id, r.x]));
  prevCrane = { x: sim.crane.x, y: sim.crane.trolleyY, z: sim.crane.hoistZ };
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
    try { game.advance(realDt, snapshot, () => !CHECK_INVARIANTS || checkNow()); }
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
const LEG: Record<string, string> = { idle: 'idle', toPool: '→ pool', inPool: 'parked', toPickup: '→ pick up', atPickup: 'at TP (loading)', toCrane: '→ crane', atCrane: 'under crane', toDrop: '→ yard', atDrop: 'at TP (unloading)' };

function renderPanel(): void {
  if (!game) return;
  const sim = game.sim;
  $('clock').textContent = hhmmss(sim.t);
  const call = sim.calls[sim.activeCall];
  const k = sim.kpi;
  const gcr = call ? sim.gcr(call) : 0;
  const alongside = call && call.tAllFast >= 0 ? ((call.tDeparted > 0 ? call.tDeparted : sim.t) - call.tAllFast) / 3600 : 0;
  const bmph = alongside > 0 && call ? call.moves / alongside : 0;
  const total = sim.craneSeq.filter((id) => sim.wis[id].order >= 0).length;
  const cr = sim.crane;
  const act = cr.program?.current?.label ?? 'idle';
  const curWi = cr.wi >= 0 ? sim.wis[cr.wi] : null;
  const rsUtil = sim.t > 0 ? (k.rsBusy / (sim.t * sim.rs.length)) * 100 : 0;

  const tractorRows = sim.tractors.map((t) => {
    const wi = t.wi >= 0 ? sim.wis[t.wi] : null;
    return `<tr><td>${t.name}</td><td>${LEG[t.leg] ?? t.leg}</td><td>${wi ? `${wi.kind} #${wi.seq + 1}` : ''}</td><td>${t.load ? formatContainerNumber(t.load) : ''}</td><td class="warn">${t.waitReason ?? ''}</td></tr>`;
  }).join('');
  const rsRows = sim.rs.map((r) => `<tr><td>${r.name}</td><td>${r.job ? r.job.label.replace(/[A-Z]{4}\d{7}/, (m) => formatContainerNumber(m)) : 'idle'}</td><td>${r.program?.current?.label ?? ''}</td></tr>`).join('');

  const wiRows = sim.craneSeq.map((id) => {
    const w = sim.wis[id];
    const che = [w.tractor >= 0 ? sim.tractors[w.tractor].name : '', w.kind.startsWith('HATCH') ? '' : ''].join('');
    const cls = w.status === 'DONE' ? 'done' : id === cr.wi ? 'active' : '';
    return `<tr class="${cls}"><td>${w.seq + 1}</td><td>${w.kind}</td><td>${w.container ? formatContainerNumber(w.container) : w.kind.startsWith('HATCH') ? '(hatch cover)' : w.category ? `class ${w.category}` : ''}</td><td>${w.from}</td><td>${w.to}</td><td>STS1${che ? ' · ' + che : ''}</td><td>${w.status}</td></tr>`;
  }).join('');

  const logRows = [...sim.events].reverse().slice(0, 80).map((e) => `<div class="k-${e.kind}"><span class="t">${hhmmss(e.t)}</span>${e.msg.replace(/([A-Z]{4})(\d{6})(\d)/g, '$1 $2 $3')}</div>`).join('');

  const scrollWi = panel.querySelector('.wis')?.scrollTop ?? null;
  panel.innerHTML = `
    <h3>Vessel</h3>
    <div class="status">${call ? `<b>${call.name}</b> ${call.voyage} · ${call.line}<br>Status: <b>${call.status}</b> · moves ${call.moves}/${total || '–'}` : 'No vessel'}<br>
    ${term('STS')} STS1: ${cr.held ? '<span class="warn">ON HOLD</span> · ' : ''}${curWi ? `${curWi.kind} #${curWi.seq + 1} · ` : ''}${act}${cr.waitReason ? ` · <span class="warn">${cr.waitReason}</span>` : ''}<br>
    <button data-action="crane.toggleHold" title="key H">${cr.held ? 'Release crane' : 'Hold crane'}</button></div>
    <h3>KPIs</h3>
    <div class="kpis">
      <div class="kpi"><div class="v">${gcr.toFixed(1)}</div><div class="l">${term('GCR')} moves/h</div></div>
      <div class="kpi"><div class="v">${bmph.toFixed(1)}</div><div class="l">${term('BMPH')}</div></div>
      <div class="kpi"><div class="v">${k.craneMovesTotal}</div><div class="l">crane moves</div></div>
      <div class="kpi"><div class="v">${(k.craneWaitTractor / 60).toFixed(0)}<small> min</small></div><div class="l">crane waiting for tractor (${term('Starvation', 'starved')})</div></div>
      <div class="kpi"><div class="v">${k.rehandles}</div><div class="l">${term('Rehandle', 'rehandles')}</div></div>
      <div class="kpi"><div class="v">${rsUtil.toFixed(0)}%</div><div class="l">${term('RS', 'reach stacker')} busy</div></div>
    </div>
    <h3>Tractors</h3>
    <table><tr><th></th><th>doing</th><th>${term('WI')}</th><th>box</th><th>waiting</th></tr>${tractorRows}</table>
    <h3>Yard: ${term('RS', 'reach stackers')}</h3>
    <table>${rsRows}</table>
    <div class="dim" style="margin-top:4px">Yard ${sim.yard.count()}/${sim.yard.capacity()} slots (${((sim.yard.count() / sim.yard.capacity()) * 100).toFixed(0)}%) · positions like ${term('Yardpos', 'A-05-2-3')} · tractors park at ${term('TP', 'TPs')} and wait in the ${term('Pool', 'pool')}</div>
    <h3>Crane work instructions (${term('WI', 'WI')} list)</h3>
    <div class="wis"><table><tr><th>#</th><th>type</th><th>container</th><th>from</th><th>to</th><th>CHE</th><th>status</th></tr>${wiRows}</table></div>
    <div class="dim" style="margin-top:4px">Ship positions are ${term('Bay', 'bay-row-tier')}; ${term('Hatch', 'hatch covers')} come off before the hold is worked.</div>
    <h3>Event log (${term('COARRI')}, ${term('MOVINS')}…)</h3>
    <div class="log">${logRows}</div>`;
  const wis = panel.querySelector('.wis') as HTMLElement;
  if (scrollWi !== null) wis.scrollTop = scrollWi;
  const active = wis.querySelector('tr.active') as HTMLElement | null;
  if (active && !wis.matches(':hover')) wis.scrollTop = active.offsetTop - 60;
}

// ---- boot: URL scenario > fixture > autosave > default
(() => {
  const fx = params.get('fixture');
  const f = fx ? FIXTURES.find((x) => x.id === fx) : undefined;
  const auto = params.has('scenario') || params.get('new') === '1' ? null : readAutosave(localStorage);
  if (f) startFromSave(f.save);
  else if (auto) { try { startFromSave(auto); toast('Resumed your autosave. "New game" starts fresh.'); } catch { newGame('default', 1); } }
  else newGame(params.get('scenario') ?? 'default', Number(params.get('seed') ?? 1));
  if (params.get('paused') === '1') { game.paused = true; syncButtons(); }
  if (DEV_MENU && params.get('devmenu') === '1') actions.trigger('dev.toggleMenu');
  requestAnimationFrame(frame);
})();
