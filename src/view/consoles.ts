import type { Sim, RsOrder, Spot } from '../sim/sim';
import type { Truck, GateReason } from '../sim/types';
import { formatContainerNumber as fmt, isValidContainerNumber } from '../sim/iso6346';
import { REASON_LABEL } from '../sim/landside';
import type { Highlights } from './world';

/** Shared little UI helpers. */
export const term = (key: string, label?: string) => `<span class="term" data-term="${key}">${label ?? key}</span>`;
export const mins = (sec: number) => `${Math.max(0, sec / 60).toFixed(sec < 600 ? 1 : 0)} min`;
export const hhmm = (t: number) => `${String(Math.floor(t / 3600) % 24).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

// =====================================================================================================
// Gate clerk console
// =====================================================================================================
export interface GateUi { sel: number | null }

export function gateSelect(sim: Sim, ui: GateUi): Truck | null {
  const ls = sim.landside;
  if (!ls) return null;
  const atGate = ls.trucks.filter((k) => k.state === 'atGate').sort((a, b) => a.tGate - b.tGate);
  let k = ui.sel !== null ? atGate.find((x) => x.id === ui.sel) ?? null : null;
  if (!k) { k = atGate[0] ?? null; ui.sel = k?.id ?? null; }
  return k;
}

const TROUBLE_REASONS: GateReason[] = ['SEAL', 'NO_BOOKING', 'NO_VGM', 'TERMINAL_HOLD'];
const REFUSE_REASONS: GateReason[] = ['CUSTOMS_HOLD', 'LINE_HOLD', 'NO_APPOINTMENT', 'NOT_AVAILABLE'];

export function gateConsoleHtml(sim: Sim, ui: GateUi, hl: Highlights): string {
  const ls = sim.landside!;
  const land = sim.layout.land!;
  const k = gateSelect(sim, ui);
  hl.vehicles = new Set(k ? [k.id] : []);
  const lanes = land.gateStands.map((sid) => {
    const st = sim.layout.net.stands[sid];
    const t = ls.trucks.find((x) => x.stand === sid && (x.state === 'atGate' || x.state === 'toGate'));
    if (!t) return `<button class="lane" disabled><b>${st.name}</b><br><span class="dim">empty</span></button>`;
    const here = t.state === 'atGate';
    return `<button class="lane ${t.id === ui.sel ? 'on' : ''}" data-action="gate.select:${t.id}" ${here ? '' : 'disabled'}><b>${st.name}</b> ${t.plate}<br><span class="dim">${t.kind === 'DROP' ? 'drop-off' : 'pick-up'} · ${here ? `waiting ${mins(sim.t - t.tGate)}` : 'pulling in'}</span></button>`;
  }).join('');
  const outside = ls.trucks.filter((x) => ['outside', 'toGateLine', 'atGateLine'].includes(x.state)).length;
  const tw = land.troubleStands.map((sid) => {
    const t = ls.trucks.find((x) => x.stand === sid && (x.state === 'atTrouble' || x.state === 'toTrouble'));
    const st = sim.layout.net.stands[sid];
    return `<span class="tw ${t ? 'busy' : ''}">${st.name}${t ? ` ${t.plate}${t.trouble ? ` · ${mins(t.trouble.until - sim.t)}` : ''}` : ' free'}</span>`;
  }).join('');
  const waitingTW = ls.trucks.filter((x) => x.state === 'waitTrouble').length;

  let card = `<div class="card dim">No truck at a gate lane. ${outside ? `${outside} on the way in.` : 'Quiet for now.'}</div>`;
  if (k) card = transactionCard(sim, k);
  const recent = ls.decisions.filter((d) => d.d.by === 'player').slice(-6).reverse().map((d) =>
    `<div class="${d.d.correct ? 'ok' : 'bad'}">${d.d.correct ? '✓' : '✗'} <b>${d.plate}</b> ${esc(d.d.verdict)}${d.d.correct ? '' : `<br><span class="dim">Should be: ${esc(d.d.expected)}</span>`}</div>`).join('');
  return `
    <h3>${term('Gate', 'In-gate')} · clerk console</h3>
    <div class="lanes">${lanes}</div>
    <div class="dim qline">Queue outside: <b>${outside}</b> · ${term('Trouble', 'Trouble window')}: ${tw}${waitingTW ? ` · <span class="warn">${waitingTW} waiting for a bay</span>` : ''}</div>
    ${card}
    ${recent ? `<h3>Your last decisions</h3><div class="verdicts">${recent}</div>` : ''}`;
}

function row(label: string, value: string, state: 'ok' | 'bad' | '' = ''): string {
  return `<tr><th>${label}</th><td class="${state}">${value}</td></tr>`;
}

function transactionCard(sim: Sim, k: Truck): string {
  const d = k.docs;
  const slotOk = !!d.slot;
  let body = '';
  if (k.kind === 'DROP') {
    const read = k.ocr?.read ?? k.box;
    const cdOk = isValidContainerNumber(read);
    const found = read === k.box && d.booking !== null;
    body = `
      <div class="cam"><div class="door"><div class="plateNo">${fmt(k.box)}</div><div class="iso">45G1</div><div class="sealTag">SEAL ${d.sealOnDoor ?? '—'}</div></div>
        <div class="camcap dim">Camera: rear doors</div></div>
      <table class="tx">
        ${row(`${term('OCR', 'OCR read')}`, `<b>${fmt(read)}</b>${k.ocr?.fixed ? ' <span class="dim">(corrected)</span>' : ''}`)}
        ${row(term('CheckDigit', 'Check digit'), cdOk ? '✓ valid' : '✗ does not match', cdOk ? 'ok' : 'bad')}
        ${row(term('Booking', 'Booking'), found ? `${d.booking} · ${d.line}` : read !== k.box ? `✗ no booking for ${fmt(read)}` : '✗ no booking (COPARN) received', found ? 'ok' : 'bad')}
        ${found ? row('Vessel / POD', `${d.vessel} · ${d.pod}`) : ''}
        ${row(term('VGM', 'VGM'), d.vgmKg ? `✓ ${d.vgmKg.toLocaleString('en-GB')} kg` : '✗ not received', d.vgmKg ? 'ok' : 'bad')}
        ${row(term('Seal', 'Seal on booking'), d.sealDoc ?? '—', '')}
      </table>`;
  } else {
    const c = sim.containers.get(k.box);
    const inYard = !!c && c.loc.k === 'yard';
    const h = c?.holds;
    const pos = c && c.loc.k === 'yard' ? sim.yard.pos(c.loc.bay, c.loc.row, c.loc.tier) : '';
    body = `
      <table class="tx">
        ${row('Pick-up order', `<b>${fmt(k.box)}</b> · ref ${d.booking}`)}
        ${row('Location', inYard ? `✓ in the yard at ${term('Yardpos', pos)}` : '✗ not in the terminal (not discharged / unknown)', inYard ? 'ok' : 'bad')}
        ${row(term('CustomsHold', 'Customs'), !inYard ? '—' : h?.customs ? '✗ HOLD' : '✓ released', !inYard ? '' : h?.customs ? 'bad' : 'ok')}
        ${row(term('LineHold', 'Line'), !inYard ? '—' : h?.line ? '✗ HOLD (freight unpaid)' : '✓ released', !inYard ? '' : h?.line ? 'bad' : 'ok')}
        ${row(term('TerminalHold', 'Terminal'), !inYard ? '—' : h?.terminal ? '✗ HOLD (storage unpaid)' : '✓ paid', !inYard ? '' : h?.terminal ? 'bad' : 'ok')}
      </table>`;
  }
  const reasonBtn = (kind: 'trouble' | 'refuse', r: GateReason) => `<button data-action="gate.${kind}:${r}">${REASON_LABEL[r]}</button>`;
  return `
    <div class="card">
      <div class="txhead"><b class="big">${k.plate}</b> <span class="dim">${k.haulier}</span><br>
        ${k.kind === 'DROP' ? 'Drop-off: export box' : 'Pick-up: import box (bare chassis)'} ·
        ${term('VBS', 'VBS slot')} <span class="${slotOk ? 'ok' : 'bad'}">${slotOk ? `✓ ${d.slot}` : '✗ no appointment'}</span></div>
      ${body}
      <div class="decide">
        <div class="row1">${k.kind === 'DROP' ? '<button data-action="gate.fix" title="key F">Fix OCR read from image</button>' : ''}<button class="primary" data-action="gate.admit" title="key A">Admit</button></div>
        <div class="lbl">${term('Trouble', 'Trouble ticket')}:</div><div class="reasons">${TROUBLE_REASONS.map((r) => reasonBtn('trouble', r)).join('')}</div>
        <div class="lbl">Refuse:</div><div class="reasons">${REFUSE_REASONS.map((r) => reasonBtn('refuse', r)).join('')}</div>
      </div>
    </div>`;
}

// =====================================================================================================
// Yard operator console (reach stacker)
// =====================================================================================================
export interface YardUi { job: number | null; src: Spot | null; hint: boolean }

interface Job { stand: number; name: string; vehicle: string; kind: 'drop' | 'collect'; box: string; ready: boolean; since: number; truck: boolean }

export function yardJobs(sim: Sim, rsId: number): Job[] {
  const r = sim.rs[rsId];
  const out: Job[] = [];
  for (const st of sim.layout.net.stands) {
    if (st.kind !== 'yard' || st.zone !== r.zone) continue;
    const c = sim.clientAt(st.id);
    if (!c) continue;
    const drop = sim.clientDrop(c), want = sim.clientWants(c);
    const ready = sim.clientReady(c);
    const since = c.kind === 'tractor' ? c.t.legSince : c.k.tTP;
    if (drop) out.push({ stand: st.id, name: st.name, vehicle: sim.clientName(c), kind: 'drop', box: drop, ready, since, truck: c.kind === 'truck' });
    if (want) out.push({ stand: st.id, name: st.name, vehicle: sim.clientName(c), kind: 'collect', box: want, ready, since, truck: c.kind === 'truck' });
  }
  return out.sort((a, b) => Number(b.ready) - Number(a.ready) || a.since - b.since);
}

const spotKey = (s: Spot) => `${s.bay}-${s.row}`;
const posOf = (s: Spot) => `A-${String(s.bay + 1).padStart(2, '0')}-${s.row + 1}`;

function boxText(sim: Sim, id: string): string {
  const c = sim.containers.get(id);
  if (!c) return fmt(id);
  return `${fmt(id)} <span class="dim">${c.flow === 'IMP' ? 'import' : `export ${c.wclass}`}</span>`;
}

export function orderText(sim: Sim, o: RsOrder): string {
  if (o.k === 'take') return `${sim.layout.net.stands[o.stand].name} → ${posOf(o.to)}`;
  if (o.k === 'give') return `${posOf(o.from)} → ${sim.layout.net.stands[o.stand].name}`;
  return `rehandle ${posOf(o.from)} → ${posOf(o.to)}`;
}

/** Height a stack will have once the orders already queued (and the current one) are done. */
function heightAfterQueue(sim: Sim, rsId: number, s: Spot): number {
  const r = sim.rs[rsId];
  let h = sim.yard.stacks[s.bay][s.row].length;
  const same = (a: Spot) => a.bay === s.bay && a.row === s.row;
  const cur = r.program ? r.current : null;
  if (cur) {
    if ((cur.k === 'give' || cur.k === 'shift') && same(cur.from) && r.phase < 1) h--;
    if ((cur.k === 'take' || cur.k === 'shift') && same(cur.to) && r.phase < 2) h++;
  }
  for (const o of r.orders) {
    if ((o.k === 'give' || o.k === 'shift') && same(o.from)) h--;
    if ((o.k === 'take' || o.k === 'shift') && same(o.to)) h++;
  }
  return h;
}

export function yardConsoleHtml(sim: Sim, ui: YardUi, hl: Highlights): string {
  const rsId = sim.scenario.stint?.rs ?? 0;
  const r = sim.rs[rsId];
  const jobs = yardJobs(sim, rsId);
  if (ui.job !== null && !jobs.some((j) => j.stand === ui.job)) ui.job = null;
  const job = jobs.find((j) => j.stand === ui.job) ?? null;
  const wanted = job?.kind === 'collect' ? sim.containers.get(job.box) : undefined;
  const wantedSpot = wanted && wanted.loc.k === 'yard' ? { bay: wanted.loc.bay, row: wanted.loc.row, tier: wanted.loc.tier } : null;

  // Highlights for the world view.
  hl.zone = r.zone;
  hl.vehicles = new Set();
  hl.stacks = [];
  if (job) { const c = sim.clientAt(job.stand); if (c) hl.vehicles.add(c.kind === 'tractor' ? c.t.id : c.k.id); }
  if (wantedSpot) hl.stacks.push({ bay: wantedSpot.bay, row: wantedSpot.row, color: '#56b4e9' });
  if (ui.src) hl.stacks.push({ bay: ui.src.bay, row: ui.src.row, color: '#f0e442' });

  let hint = 'Pick a job below, or tap a stack to move its top box.';
  if (ui.src) hint = `Tap the stack where the top box of ${posOf(ui.src)} should go (tap it again to cancel).`;
  else if (job?.kind === 'drop') hint = `Tap a stack to land ${fmt(job.box)} from ${job.vehicle}.`;
  else if (job?.kind === 'collect' && wantedSpot) {
    const above = heightAfterQueue(sim, rsId, wantedSpot) - 1 - wantedSpot.tier;
    hint = above > 0
      ? `${fmt(job.box)} is under ${above} box${above > 1 ? 'es' : ''} at ${posOf(wantedSpot)}. Tap that stack, then tap where the top box goes (a ${term('Rehandle', 'rehandle')}).`
      : `${fmt(job.box)} will be on top at ${posOf(wantedSpot)}: tap that stack to put it on ${job.vehicle}.`;
  }

  const jobRows = jobs.length ? jobs.map((j) => `<button class="job ${j.stand === ui.job ? 'on' : ''} ${j.ready ? '' : 'arriving'}" data-action="yard.job:${j.stand}">
      <b>${j.name}</b> ${j.truck ? '🚚' : ''}${j.vehicle} · ${j.kind === 'drop' ? 'drop' : 'collect'} ${boxText(sim, j.box)}
      <span class="dim">${j.ready ? `waiting ${mins(sim.t - j.since)}` : 'on the way'}</span></button>`).join('')
    : '<div class="dim">No vehicles at your transfer points.</div>';

  // Plan view of the zone: rows 1..3 from the aisle, bays left to right (as in the world view).
  const bays = sim.yard.baysInZone(r.zone);
  const cells: string[] = [];
  for (let row = 0; row < sim.yard.g.rows; row++) {
    for (const bay of bays) {
      const st = sim.yard.stacks[bay][row];
      const max = sim.yard.maxTiers[row];
      const tiers = [];
      for (let t = max - 1; t >= 0; t--) {
        const id = st[t];
        const c = id ? sim.containers.get(id) : undefined;
        const want = id && wanted && id === wanted.id;
        tiers.push(c ? `<i class="b ${c.flow === 'IMP' ? 'imp' : 'exp'} ${want ? 'want' : ''}">${c.flow === 'IMP' ? '' : c.wclass}</i>` : '<i class="e"></i>');
      }
      const s = { bay, row };
      const isSrc = ui.src && spotKey(ui.src) === spotKey(s);
      const full = heightAfterQueue(sim, rsId, s) >= max;
      cells.push(`<button class="stk ${isSrc ? 'src' : ''} ${full ? 'full' : ''}" data-action="yard.stack:${bay}-${row}" title="${posOf(s)}">${tiers.join('')}</button>`);
    }
  }
  const head = bays.map((b) => `<span>${String(b + 1).padStart(2, '0')}</span>`).join('');
  const doing = r.program ? `${r.current ? orderText(sim, r.current) : ''} · ${r.program.current?.label ?? ''}` : 'idle';
  const queue = r.orders.map((o, i) => `<span class="q">${i + 1}. ${orderText(sim, o)}</span>`).join(' ');
  const sug = ui.hint ? sim.autoRsOrder(r) : null;
  return `
    <h3>${term('RS', 'Reach stacker')} ${r.name} · Block A bays ${String(bays[0] + 1).padStart(2, '0')}-${String(bays[bays.length - 1] + 1).padStart(2, '0')}</h3>
    <div class="card"><b>Now:</b> ${doing}${r.program?.current?.waitReason ? ` <span class="warn">(${r.program.current.waitReason})</span>` : ''}
      <div>${queue ? `<b>Queued:</b> ${queue} <button data-action="yard.undo">Undo last</button>` : '<span class="dim">No orders queued.</span>'}</div></div>
    <div class="hint">${hint} ${ui.job !== null || ui.src ? '<button data-action="yard.clear">Cancel</button>' : ''}
      <button data-action="yard.hint">${ui.hint ? 'Hide tip' : 'Tip'}</button>${sug ? `<div class="dim">Tip: the automatic driver would do <b>${orderText(sim, sug)}</b>.</div>` : ''}</div>
    <h3>Jobs at your ${term('TP', 'transfer points')}</h3>
    <div class="jobs">${jobRows}</div>
    <h3>Block plan <span class="dim">(row 1 = next to the aisle; boxes bottom to top)</span></h3>
    <div class="plan" style="--bays:${bays.length}"><div class="bayhead">${head}</div><div class="grid">${cells.join('')}</div></div>
    <div class="dim legendline"><i class="b imp"></i> import <i class="b exp">H</i> export (weight class: ${term('Stacking', 'heavy loads first')}) <i class="b want"></i> box wanted</div>`;
}

/** Turn a tap on a stack into reach-stacker orders. Returns the order to send, or null (selection changed). */
export function yardTapStack(sim: Sim, ui: YardUi, s: Spot): RsOrder | null {
  const rsId = sim.scenario.stint?.rs ?? 0;
  const jobs = yardJobs(sim, rsId);
  const job = jobs.find((j) => j.stand === ui.job) ?? null;
  if (ui.src) {
    if (spotKey(ui.src) === spotKey(s)) { ui.src = null; return null; }
    const o: RsOrder = { k: 'shift', from: ui.src, to: s };
    ui.src = null;
    return o;
  }
  if (job?.kind === 'drop') { ui.job = null; return { k: 'take', stand: job.stand, to: s }; }
  if (job?.kind === 'collect') {
    const c = sim.containers.get(job.box);
    if (c && c.loc.k === 'yard' && c.loc.bay === s.bay && c.loc.row === s.row) {
      const above = heightAfterQueue(sim, rsId, s) - 1 - c.loc.tier;
      if (above <= 0) { ui.job = null; return { k: 'give', from: s, stand: job.stand }; }
    }
  }
  if (sim.yard.stacks[s.bay][s.row].length || heightAfterQueue(sim, rsId, s) > 0) ui.src = s;
  return null;
}
