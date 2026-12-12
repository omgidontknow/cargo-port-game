import { createSim, Sim } from '../sim/sim';
import { SCENARIOS, scenarioById } from '../sim/scenarios';
import { checkInvariants } from '../sim/invariants';
import { formatContainerNumber } from '../sim/iso6346';
import { TERMS } from '../data/terms';
import { COLORS, VehPose, WorldRenderer } from './world';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('world');
const panel = $('panel');
const renderer = new WorldRenderer(canvas);
const DEV = import.meta.env.DEV;

const params = new URLSearchParams(location.search);
let sim: Sim;
let speed = Number(params.get('speed') ?? 5);
let paused = params.get('paused') === '1';
let acc = 0;
let prev = new Map<number, VehPose>();
let prevRs = new Map<number, number>();
let prevCrane: { x: number; y: number; z: number } | null = null;
let violation: string | null = null;

// ---- controls
const scenarioSel = $<HTMLSelectElement>('scenario');
for (const s of SCENARIOS) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; scenarioSel.appendChild(o); }
scenarioSel.value = params.get('scenario') ?? 'default';
$<HTMLInputElement>('seed').value = params.get('seed') ?? '1';
const SPEEDS = [1, 5, 30, 300];
const speedsEl = $('speeds');
for (const sp of SPEEDS) {
  const b = document.createElement('button');
  b.textContent = `×${sp}`; b.dataset.sp = String(sp);
  b.onclick = () => { speed = sp; syncButtons(); };
  speedsEl.appendChild(b);
}
function syncButtons(): void {
  for (const b of speedsEl.querySelectorAll('button')) b.classList.toggle('on', Number((b as HTMLElement).dataset.sp) === speed);
  $('play').textContent = paused ? '▶ Play' : '⏸ Pause';
}
$('play').onclick = () => { paused = !paused; syncButtons(); };
$('stepBtn').onclick = () => { paused = true; syncButtons(); stepSim(1); };
$('minBtn').onclick = () => { paused = true; syncButtons(); stepSim(Math.round(60 / sim.dt)); };
$('restart').onclick = () => start();
$<HTMLInputElement>('showCells').onchange = (e) => { renderer.showCells = (e.target as HTMLInputElement).checked; };
window.addEventListener('keydown', (e) => { if (e.code === 'Space' && (e.target as HTMLElement).tagName !== 'INPUT') { e.preventDefault(); paused = !paused; syncButtons(); } });

// pan / zoom
let drag: { x: number; y: number } | null = null;
canvas.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.style.cursor = 'grabbing'; });
window.addEventListener('mouseup', () => { drag = null; canvas.style.cursor = 'grab'; });
window.addEventListener('mousemove', (e) => {
  if (!drag) return;
  renderer.cam.x -= (e.clientX - drag.x) / renderer.cam.scale; renderer.cam.y -= (e.clientY - drag.y) / renderer.cam.scale;
  drag = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  const before = renderer.screenToWorld(e.clientX - r.left, e.clientY - r.top);
  renderer.cam.scale = Math.max(1, Math.min(20, renderer.cam.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
  const after = renderer.screenToWorld(e.clientX - r.left, e.clientY - r.top);
  renderer.cam.x += before.x - after.x; renderer.cam.y += before.y - after.y;
}, { passive: false });
window.addEventListener('resize', () => renderer.fit());

// hover tips for terms
const tip = $('tip');
document.addEventListener('mouseover', (e) => {
  const el = (e.target as HTMLElement).closest('[data-term]') as HTMLElement | null;
  if (!el) { tip.hidden = true; return; }
  const t = TERMS[el.dataset.term!];
  if (!t) return;
  tip.innerHTML = `<b>${t.term}</b><br>${t.def}<br><span class="tag">${t.tag}</span>`;
  const r = el.getBoundingClientRect();
  tip.style.left = `${Math.min(window.innerWidth - 340, r.left)}px`;
  tip.style.top = `${r.bottom + 6}px`;
  tip.hidden = false;
});
const term = (key: string, label?: string) => `<span class="term" data-term="${key}">${label ?? key}</span>`;

$('legend').innerHTML = `<i style="background:${COLORS.IMP}"></i>import <i style="background:${COLORS.EXP}"></i>export <i style="background:${COLORS.TS}"></i>transhipment <i style="background:${COLORS.ROB}"></i>remain on board <i style="background:${COLORS.hatch}"></i>hatch cover <i style="background:${COLORS.tractor}"></i>tractor <i style="background:${COLORS.rs}"></i>reach stacker · drag to pan, wheel to zoom`;

// ---- sim loop
function start(): void {
  const sc = scenarioById(scenarioSel.value);
  const seed = Number($<HTMLInputElement>('seed').value) || 1;
  sim = createSim(sc, seed);
  prev = new Map(); prevRs = new Map(); prevCrane = null; acc = 0; violation = null;
  $('banner').hidden = true;
  const url = new URL(location.href);
  url.searchParams.set('scenario', sc.id); url.searchParams.set('seed', String(seed));
  history.replaceState(null, '', url);
  const t0 = Number(params.get('t') ?? 0);
  if (t0 > 0) { stepSim(Math.round(t0 / sim.dt)); params.delete('t'); }
  renderer.fit();
  syncButtons();
  renderPanel();
}

function stepSim(n: number): void {
  for (let i = 0; i < n; i++) {
    if (i === n - 1) snapshot();
    try { sim.step(); } catch (e) { fail(`Simulation error: ${(e as Error).message}`); return; }
    if (DEV) { const errs = checkInvariants(sim); if (errs.length) { fail(`Invariant violated: ${errs[0]}`); return; } }
  }
}

function snapshot(): void {
  prev = new Map(sim.tractors.map((t) => [t.veh.id, sim.traffic.pose(t.veh, 6)]));
  prevRs = new Map(sim.rs.map((r) => [r.id, r.x]));
  prevCrane = { x: sim.crane.x, y: sim.crane.trolleyY, z: sim.crane.hoistZ };
}

function fail(msg: string): void {
  violation = msg; paused = true; syncButtons();
  const b = $('banner'); b.textContent = msg; b.hidden = false;
  console.error(msg);
}

let last = performance.now();
let panelT = 0;
function frame(now: number): void {
  const realDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!paused && !violation) {
    acc += realDt * speed;
    let n = 0;
    while (acc >= sim.dt && n < 400) { acc -= sim.dt; n++; }
    if (n > 0) stepSim(n);
    if (n >= 400) acc = 0;
  }
  const alpha = paused ? 1 : Math.min(1, acc / sim.dt);
  renderer.draw(sim, prev, alpha, prevRs, prevCrane);
  panelT += realDt;
  if (panelT > 0.25) { panelT = 0; renderPanel(); }
  requestAnimationFrame(frame);
}

// ---- side panel (TOS-style)
function hhmmss(t: number): string { const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; }
const LEG: Record<string, string> = { idle: 'idle', toPool: '→ pool', inPool: 'parked', toPickup: '→ pick up', atPickup: 'at TP (loading)', toCrane: '→ crane', atCrane: 'under crane', toDrop: '→ yard', atDrop: 'at TP (unloading)' };

function renderPanel(): void {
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
    <button id="holdBtn">${cr.held ? 'Release crane' : 'Hold crane'}</button></div>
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
  $('holdBtn').onclick = () => { sim.dispatch(cr.held ? { type: 'RELEASE_CRANE' } : { type: 'HOLD_CRANE' }); if (paused) stepSim(1); renderPanel(); };
}

start();
requestAnimationFrame(frame);
