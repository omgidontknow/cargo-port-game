import type { Sim, RsOrder, Spot } from '../sim/sim';
import type { Truck, GateReason, GateShown, GateCase, GateDecision } from '../sim/types';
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
    `<div class="${d.d.correct ? 'ok' : 'bad'}">${d.d.correct ? '✓' : '✗'} <b>${d.plate}</b> ${esc(d.d.verdict)}${d.d.correct ? '' : `<br><span class="dim">Should be: ${esc(d.d.expected)}</span> <button class="small" data-action="gate.review:${d.truck}">Review</button>`}</div>`).join('');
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
  const v = sim.landside!.shown(k);
  return `
    <div class="card">
      ${cardView(v)}
      <div class="decide">
        <div class="row1">${k.kind === 'DROP' ? '<button data-action="gate.fix" title="key F">Fix OCR read from image</button>' : ''}<button class="primary" data-action="gate.admit" title="key A">Admit</button></div>
        <div class="lbl">${term('Trouble', 'Trouble ticket')}:</div><div class="reasons">${TROUBLE_REASONS.map((r) => reasonBtn('trouble', r)).join('')}</div>
        <div class="lbl">Refuse:</div><div class="reasons">${REFUSE_REASONS.map((r) => reasonBtn('refuse', r)).join('')}</div>
      </div>
    </div>`;
}
const reasonBtn = (kind: 'trouble' | 'refuse', r: GateReason) => `<button data-action="gate.${kind}:${r}">${REASON_LABEL[r]}</button>`;

/** The clerk's card (header, door camera, document checks) from a snapshot. Used live and in the review pop-up. */
function cardView(v: GateShown): string {
  const d = v.docs;
  const slotOk = !!d.slot;
  let body = '';
  if (v.kind === 'DROP') {
    const read = v.ocrRead ?? v.box;
    const cdOk = isValidContainerNumber(read);
    const found = read === v.box && d.booking !== null;
    body = `
      <div class="cam"><div class="door"><div class="plateNo">${fmt(v.box)}</div><div class="iso">45G1</div><div class="sealTag">SEAL ${d.sealOnDoor ?? '—'}</div></div>
        <div class="camcap dim">Camera: rear doors</div></div>
      <table class="tx">
        ${row(`${term('OCR', 'OCR read')}`, `<b>${fmt(read)}</b>${v.ocrFixed ? ' <span class="dim">(corrected)</span>' : ''}`)}
        ${row(term('CheckDigit', 'Check digit'), cdOk ? '✓ valid' : '✗ does not match', cdOk ? 'ok' : 'bad')}
        ${row(term('Booking', 'Booking'), found ? `${d.booking} · ${d.line}` : read !== v.box ? `✗ no booking for ${fmt(read)}` : '✗ no booking (COPARN) received', found ? 'ok' : 'bad')}
        ${found ? row('Vessel / POD', `${d.vessel} · ${d.pod}`) : ''}
        ${row(term('VGM', 'VGM'), d.vgmKg ? `✓ ${d.vgmKg.toLocaleString('en-GB')} kg` : '✗ not received', d.vgmKg ? 'ok' : 'bad')}
        ${row(term('Seal', 'Seal on booking'), d.sealDoc ?? '—', '')}
      </table>`;
  } else {
    const h = v.holds;
    body = `
      <table class="tx">
        ${row('Pick-up order', `<b>${fmt(v.box)}</b> · ref ${d.booking}`)}
        ${row('Location', v.inYard ? `✓ in the yard at ${term('Yardpos', v.pos)}` : '✗ not in the terminal (not discharged / unknown)', v.inYard ? 'ok' : 'bad')}
        ${row(term('CustomsHold', 'Customs'), !v.inYard ? '—' : h?.customs ? '✗ HOLD' : '✓ released', !v.inYard ? '' : h?.customs ? 'bad' : 'ok')}
        ${row(term('LineHold', 'Line'), !v.inYard ? '—' : h?.line ? '✗ HOLD (freight unpaid)' : '✓ released', !v.inYard ? '' : h?.line ? 'bad' : 'ok')}
        ${row(term('TerminalHold', 'Terminal'), !v.inYard ? '—' : h?.terminal ? '✗ HOLD (storage unpaid)' : '✓ paid', !v.inYard ? '' : h?.terminal ? 'bad' : 'ok')}
      </table>`;
  }
  return `
      <div class="txhead"><b class="big">${v.plate}</b> <span class="dim">${v.haulier}</span><br>
        ${v.kind === 'DROP' ? 'Drop-off: export box' : 'Pick-up: import box (bare chassis)'} ·
        ${term('VBS', 'VBS slot')} <span class="${slotOk ? 'ok' : 'bad'}">${slotOk ? `✓ ${d.slot}` : '✗ no appointment'}</span></div>
      ${body}`;
}

// =====================================================================================================
// Decision review pop-up: what the clerk saw, the comparisons to make, and why
// =====================================================================================================
/** Why each case has the handling it has (A-019). */
const WHY: Record<GateCase, string> = {
  CLEAN: 'Every check passed, so the truck should be admitted. A trouble ticket sends a good truck to the window and adds 10–20 minutes to its visit.',
  OCR_MISREAD: 'The camera image showed the real number, but the OCR got one digit wrong. That broke the check digit, and the booking lookup used the wrong number, so it found nothing. Fix the read from the image: then every check passes and you admit.',
  SEAL_MISMATCH: 'The seal on the door is not the seal on the booking. It is usually paperwork (a typo, or customs re-sealed the box after an inspection), but it must be checked before the terminal accepts the box: the trouble window contacts the line or shipper.',
  NO_BOOKING: 'The terminal has no booking (COPARN) for this box, so it does not know which ship it is for. The trouble window checks with the line; often the booking is just late.',
  NO_VGM: 'No VGM (verified gross mass) has been received. Under SOLAS a box cannot be loaded without one. The trouble window gets it from the shipper.',
  TERMINAL_HOLD: 'Terminal charges (storage) are unpaid. The driver can settle it at the trouble window, then collect.',
  CUSTOMS_HOLD: 'Customs has not released the box. Only customs can lift that, not the trouble window, so the truck is refused and leaves empty.',
  LINE_HOLD: 'The shipping line has not released the box (freight unpaid or no original bill of lading). Only the line can release it, so the truck is refused.',
  NO_APPOINTMENT: 'The truck has no VBS appointment. Coldharbour\'s house rule (INVENTED) is no appointment, no entry.',
  NOT_AVAILABLE: 'The box is not in the terminal, so there is nothing to collect. Refuse; for the haulier it is a dry run.',
};

interface Check { what: string; saw: string; result: string; ok: boolean | null }

function checksFor(v: GateShown): Check[] {
  const d = v.docs;
  const slot: Check = { what: 'VBS appointment', saw: d.slot ? `slot ${d.slot}` : 'no slot booked', result: d.slot ? 'has an appointment' : 'no appointment', ok: !!d.slot };
  if (v.kind === 'DROP') {
    const read = v.ocrRead ?? v.box;
    const same = read === v.box;
    const out: Check[] = [
      { what: 'Box number: camera image vs OCR read', saw: `image <b>${fmt(v.box)}</b> · OCR <b>${fmt(read)}</b>`, result: same ? (v.ocrFixed ? 'match (you corrected the read)' : 'match') : 'different: the OCR misread a digit. Use "Fix OCR read from image"', ok: same },
      { what: 'Check digit of the OCR read', saw: fmt(read), result: isValidContainerNumber(read) ? 'valid' : 'invalid: a sign the read is wrong, not the box', ok: isValidContainerNumber(read) },
      {
        what: 'Booking for this box', saw: d.booking ? `booking ${d.booking} (${d.line}) for ${fmt(v.box)}` : 'no booking (COPARN) for this box',
        result: !same && d.booking ? 'exists: the lookup only failed because it used the misread number' : d.booking ? 'found' : 'missing', ok: d.booking ? true : false,
      },
      { what: 'VGM received', saw: d.vgmKg ? `${d.vgmKg.toLocaleString('en-GB')} kg` : 'nothing received', result: d.vgmKg ? 'received' : 'missing', ok: !!d.vgmKg },
      { what: 'Seal: door camera vs booking', saw: `door <b>${d.sealOnDoor ?? '—'}</b> · booking <b>${d.sealDoc ?? '—'}</b>`, result: d.sealOnDoor === d.sealDoc ? 'match' : 'different', ok: d.sealOnDoor === d.sealDoc },
      slot,
    ];
    return out;
  }
  const h = v.holds;
  const na = 'not checked: the box is not here';
  return [
    { what: 'Box in the terminal', saw: v.inYard ? `in the yard at ${v.pos}` : 'not found', result: v.inYard ? 'available' : 'not available', ok: v.inYard },
    { what: 'Customs release', saw: !v.inYard ? '—' : h?.customs ? 'HOLD' : 'released', result: !v.inYard ? na : h?.customs ? 'held by customs' : 'released', ok: !v.inYard ? null : !h?.customs },
    { what: 'Line release', saw: !v.inYard ? '—' : h?.line ? 'HOLD' : 'released', result: !v.inYard ? na : h?.line ? 'held by the line' : 'released', ok: !v.inYard ? null : !h?.line },
    { what: 'Terminal charges', saw: !v.inYard ? '—' : h?.terminal ? 'HOLD (storage unpaid)' : 'paid', result: !v.inYard ? na : h?.terminal ? 'unpaid' : 'paid', ok: !v.inYard ? null : !h?.terminal },
    slot,
  ];
}

const EXPORT_ONLY: GateReason[] = ['SEAL', 'NO_BOOKING', 'NO_VGM'];
const IMPORT_ONLY: GateReason[] = ['CUSTOMS_HOLD', 'LINE_HOLD', 'TERMINAL_HOLD', 'NOT_AVAILABLE'];
/** A note when the reason chosen cannot apply to this kind of visit. */
function reasonNote(d: GateDecision): string {
  const r = d.reason;
  if (!r) return '';
  if (d.shown.kind === 'PICK' && EXPORT_ONLY.includes(r)) return `"${REASON_LABEL[r]}" is an export check. This truck came to <b>collect</b> an import on a bare chassis, so there was no seal, booking or VGM to check: look at the location and the holds instead.`;
  if (d.shown.kind === 'DROP' && IMPORT_ONLY.includes(r)) return `"${REASON_LABEL[r]}" is an import check. This truck was <b>delivering</b> an export box: check its number, booking, VGM and seal instead.`;
  return '';
}

const actionText = (d: GateDecision) => d.action === 'ADMIT' ? 'Admit' : `${d.action === 'TROUBLE' ? 'Trouble ticket' : 'Refuse'}: ${REASON_LABEL[d.reason!]}`;

/** Full review of one decision: the card as it was, each comparison, what you did, what was right and why. */
export function decisionReviewHtml(d: GateDecision, fromDebrief: boolean): string {
  const v = d.shown;
  const checks = checksFor(v).map((c) => `<tr class="${c.ok === false ? 'bad' : ''}"><td class="mk">${c.ok === null ? '·' : c.ok ? '✓' : '✗'}</td><td><b>${c.what}</b><br>${c.saw === c.result ? c.saw : `<span class="dim">${c.saw}</span><br>${c.result}`}</td></tr>`).join('');
  return `<div class="kicker">Decision review · ${hhmm(d.t)}</div>
    <h2>${v.plate}: <span class="${d.correct ? 'ok' : 'bad'}">${d.correct ? 'right call' : 'wrong call'}</span></h2>
    <div class="rv">
      <div class="rvrow"><span class="dim">You chose</span> <b class="${d.correct ? 'ok' : 'bad'}">${actionText(d)}</b></div>
      <div class="rvrow"><span class="dim">Right call</span> <b class="ok">${esc(d.expected)}</b></div>
      <div class="rvrow">${esc(d.verdict)}.</div>
      ${reasonNote(d) ? `<div class="rvrow warn">${reasonNote(d)}</div>` : ''}
    </div>
    <h3>What you were shown</h3>
    <div class="card review">${cardView(v)}</div>
    <h3>The checks to make</h3>
    <table class="checks">${checks}</table>
    <h3>Why</h3>
    <p>${WHY[v.gcase]}</p>
    <div class="btns">${fromDebrief ? '<button class="primary" data-action="stint.debrief">Back to the debrief</button><button data-action="gate.reviewClose">Close</button>' : '<button class="primary" data-action="gate.reviewClose">Back to the gate</button>'}<button data-action="codex.open:Gate">Codex</button></div>`;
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
