import { YARD_QUEUE_CAP, type Sim, type RsOrder, type Spot } from '../sim/sim';
import type { Truck, GateReason, GateShown, GateCase, GateDecision, YardTrace } from '../sim/types';
import { slotHint } from '../sim/stint';
import { buriedDue, dueOut, nextLoads, SOON_LOADS } from '../sim/due';
import { formatContainerNumber as fmt, isValidContainerNumber } from '../sim/iso6346';
import { EXPECTED, REASON_LABEL } from '../sim/landside';
import type { Highlights } from './world';
import { doorPhoto, trailerPhoto } from './camera';

/** Shared little UI helpers. */
export const term = (key: string, label?: string) => `<span class="term" data-term="${key}">${label ?? key}</span>`;
export const mins = (sec: number) => `${Math.max(0, sec / 60).toFixed(sec < 600 ? 1 : 0)} min`;
export const hhmmss = (t: number) => `${String(Math.floor(t / 3600) % 24).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const hhmm = (t: number) => `${String(Math.floor(t / 3600) % 24).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

// =====================================================================================================
// Gate clerk console
// =====================================================================================================
export interface GateUi { sel: number | null; plain: boolean; answer: number | null; /** truck whose box number the clerk is typing (C3) */ fixing: number | null; /** problems explained once this shift (C5) */ seen: Set<string> }

/** Plain-English helper (dev switch): a short everyday explanation under a line. */
const plainLine = (on: boolean, text: string) => (on ? `<div class="plain">${text}</div>` : '');

export function gateSelect(sim: Sim, ui: GateUi): Truck | null {
  const ls = sim.landside;
  if (!ls) return null;
  const atGate = ls.trucks.filter((k) => k.state === 'atGate').sort((a, b) => a.tGate - b.tGate);
  let k = ui.sel !== null ? atGate.find((x) => x.id === ui.sel) ?? null : null;
  if (!k) { k = atGate[0] ?? null; ui.sel = k?.id ?? null; }
  return k;
}

/** Only the reasons that can apply to this kind of visit are offered. */
const REASONS: Record<'DROP' | 'PICK', { trouble: GateReason[]; refuse: GateReason[] }> = {
  DROP: { trouble: ['SEAL', 'NO_BOOKING', 'NO_VGM'], refuse: ['NO_APPOINTMENT'] },
  PICK: { trouble: ['TERMINAL_HOLD'], refuse: ['CUSTOMS_HOLD', 'LINE_HOLD', 'NOT_AVAILABLE', 'NO_APPOINTMENT'] },
};

export function gateConsoleHtml(sim: Sim, ui: GateUi, hl: Highlights): string {
  const ls = sim.landside!;
  const land = sim.layout.land!;
  const k = gateSelect(sim, ui);
  hl.vehicles = new Set(k ? [k.id] : []);
  const lanes = land.gateStands.map((sid) => {
    const st = sim.layout.net.stands[sid];
    // The lane is busy until the truck physically leaves it: a decided truck can still be sitting there
    // waiting for a trouble bay or space in the holding area (D1).
    const t = ls.trucks.find((x) => x.stand === sid && ['atGate', 'toGate', 'waitTrouble', 'waitHold'].includes(x.state));
    if (!t) return `<button class="lane" disabled><b>${st.name}</b><br><span class="dim">empty</span></button>`;
    if (t.state === 'waitTrouble' || t.state === 'waitHold') {
      return `<button class="lane held" disabled><b>${st.name}</b> ${t.plate}<br><span class="dim">${t.state === 'waitTrouble' ? 'ticket raised, waiting for a trouble bay' : 'admitted, waiting for space in the holding area'}</span></button>`;
    }
    const here = t.state === 'atGate';
    return `<button class="lane ${t.id === ui.sel ? 'on' : ''}" data-action="gate.select:${t.id}" ${here ? '' : 'disabled'}><b>${st.name}</b> ${t.plate}<br><span class="dim">${t.kind === 'DROP' ? '<span class="chip drop">⬇ delivery</span>' : '<span class="chip pick">⬆ collection</span>'} · ${here ? `waiting ${mins(sim.t - t.tGate)}` : 'pulling in'}</span></button>`;
  }).join('');
  const outside = ls.trucks.filter((x) => ['outside', 'toGateLine', 'atGateLine'].includes(x.state)).length;
  // Fixed grid (one cell per bay, two lines each) so the card below never jumps as bays fill.
  const tw = land.troubleStands.map((sid) => {
    const t = ls.trucks.find((x) => x.stand === sid && (x.state === 'atTrouble' || x.state === 'toTrouble'));
    const st = sim.layout.net.stands[sid];
    const left = !t?.trouble ? '' : Number.isFinite(t.trouble.until) ? ` · ${Math.max(1, Math.ceil((t.trouble.until - sim.t) / 60))}m` : ' · due';
    return `<span class="tw ${t ? 'busy' : ''}"><b>${st.name}${left}</b><span>${t ? t.plate : 'free'}</span></span>`;
  }).join('');
  const waitingTW = ls.trucks.filter((x) => x.state === 'waitTrouble').length;

  let card = `<div class="card dim">No truck at a gate lane. ${outside ? `${outside} on the way in.` : 'Quiet for now.'}</div>`;
  if (k) card = transactionCard(sim, k, ui);
  const recent = ls.decisions.filter((d) => d.d.by === 'player').slice(-6).reverse().map((d) =>
    `<div class="${d.d.correct ? 'ok' : 'bad'}">${d.d.correct ? '✓' : '✗'} <b>${d.plate}</b> ${esc(d.d.verdict)}${d.d.correct ? '' : `<br><span class="dim">Should be: ${esc(d.d.expected)}</span> <button class="small" data-action="gate.review:${d.truck}">Review</button>`}</div>`).join('');
  return `
    <h3>${term('Gate', 'In-gate')} · clerk console</h3>
    <div class="lanes">${lanes}</div>
    <div class="dim qline">Queue outside the gate: <b>${outside}</b> · Waiting for a trouble bay: <b class="${waitingTW ? 'warn' : ''}">${waitingTW}</b></div>
    <div class="twgrid" aria-label="Trouble window bays"><span class="twlbl">${term('Trouble', 'Trouble window')}</span>${tw}</div>
    ${card}
    ${recent ? `<h3>Your last decisions</h3><div class="verdicts">${recent}</div>` : ''}`;
}

type RowState = 'ok' | 'bad' | 'pend' | '';
function row(label: string, value: string, state: RowState = '', plain = ''): string {
  return `<tr><th>${label}</th><td class="${state}">${value}</td></tr>${plain ? `<tr class="plainrow"><td colspan="2">${plain}</td></tr>` : ''}`;
}

function transactionCard(sim: Sim, k: Truck, ui: GateUi): string {
  const ls = sim.landside!;
  const v = ls.shown(k);
  const rs = REASONS[k.kind];
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const btn = (kind: 'trouble' | 'refuse', r: GateReason) => `<button data-action="gate.${kind}:${r}">${cap(REASON_LABEL[r])}</button>`;
  let answer = '';
  if (ui.plain) {
    const ec = ls.effectiveCase(k);
    // A misread hides the rest: the honest advice is "correct it first", without revealing what is behind it.
    const wrongRead = !!k.ocr && k.ocr.read !== k.box;
    const head = wrongRead ? 'First: correct the box number' : `Right call: ${EXPECTED[ec].label}`;
    const why = wrongRead ? `${WHY.OCR_MISREAD} Once it is right, the other checks run, and there may be another problem behind it.` : WHY[ec];
    answer = ui.answer === k.id
      ? `<div class="hint answer"><b>${head}.</b><br>${why} <button class="small" data-action="gate.answer">Hide</button></div>`
      : '<div class="row1"><button data-action="gate.answer">What should I do?</button></div>';
  }
  return `
    <div class="card ${k.kind === 'DROP' ? 'v-drop' : 'v-pick'}" id="gatecard" data-truck="${k.id}">
      ${cardView(v, ui.plain, ui.seen)}
      <div class="decide">
        ${answer}
        ${ui.fixing === k.id && k.ocr ? `<div class="fixbox">
          <label for="fixIn">Type the box number you see in the image</label>
          <input id="fixIn" value="${fmt(k.ocr.read)}" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="16" enterkeyhint="done">
          <div id="fixCd" class="dim">4 letters, 6 digits, then the check digit.</div>
          <div class="row1"><button class="primary" data-action="gate.fixApply">Use this number</button><button data-action="gate.fixCancel">Cancel</button></div>
        </div>` : ''}
        ${ui.fixing === k.id ? '<div class="dim small">Decision buttons come back when you use the number or cancel.</div>' : `
        <div class="row1">${k.kind === 'DROP' ? '<button data-action="gate.fix" title="key F">Correct the box number</button>' : ''}<button class="primary" data-action="gate.admit" title="key A">Admit</button></div>
        ${plainLine(ui.plain, 'Admit = let the truck in. Trouble ticket = send it to the office window to sort out a problem that can be fixed there. Refuse = turn it away: only someone else (customs, the line, the haulier) can fix it.')}
        <div class="lbl">${term('Trouble', 'Trouble ticket')}:</div><div class="reasons">${rs.trouble.map((r) => btn('trouble', r)).join('')}</div>
        <div class="lbl">Refuse:</div><div class="reasons">${rs.refuse.map((r) => btn('refuse', r)).join('')}</div>`}
      </div>
    </div>`;
}

interface CardLine { label: string; value: string; state: RowState; plain: string; problem?: string; group: 'cam' | 'sys'; /** explain once per shift even without a problem */ teach?: string }

/**
 * Every line of the clerk's card, already checked: ✓ pass, ✗ problem, ? can't check yet.
 * Grouped as on a real remote-clerk screen (C1): what the camera/OCR read off the box, then what the
 * system knows. Plain words first, the trade term second (C5).
 */
function cardLines(v: GateShown): { lines: CardLine[]; summary: string; summaryState: RowState } {
  const d = v.docs;
  const lines: CardLine[] = [];
  let pendingWhy = '';
  const slot = (): CardLine => ({
    label: term('VBS', 'Appointment'), group: 'sys', value: d.slot ? `✓ booked slot ${d.slot}` : '✗ no appointment booked', state: d.slot ? 'ok' : 'bad',
    plain: 'Hauliers book a time slot to arrive (a VBS appointment). Coldharbour turns away trucks without one.', problem: d.slot ? undefined : 'no appointment',
  });
  if (v.kind === 'DROP') {
    const read = v.ocrRead ?? v.box;
    const cdOk = isValidContainerNumber(read);
    // The system looks everything up by the number on the card: a wrong number finds no booking.
    const lookupOk = read === v.box;
    const booked = d.booking !== null && lookupOk;
    const pend = (what: string) => `? can't check yet: the ${what} is looked up by box number, and the number looks wrong`;
    if (!cdOk) pendingWhy = 'The OCR read fails its check digit, so it is probably misread. Compare it with the number in the camera image, then press "Correct the box number" and type it in.';
    lines.push({
      label: `Box number <span class="dim">(${term('OCR', 'OCR')})</span>`, group: 'cam',
      value: `<b>${fmt(read)}</b>${v.ocrTyped ? ' <span class="dim">(typed by you)</span>' : v.ocrFixed ? ' <span class="dim">(corrected)</span>' : ''} · ${cdOk ? `${term('CheckDigit', 'check digit')} ✓` : `${term('CheckDigit', 'check digit')} ✗ does not add up`}`,
      state: cdOk ? 'ok' : 'bad', problem: cdOk ? undefined : 'OCR misread',
      plain: 'What the camera\'s text reader made of the number painted on the door. Compare it with the image: it can get a letter or digit wrong, usually one hidden by a lock bar, glare or dirt. The last digit is a check digit calculated from the others, so a misread usually makes it fail.',
    });
    lines.push({
      label: `Size/type <span class="dim">(${term('OCR', 'OCR')})</span>`, group: 'cam',
      value: !cdOk ? `<b>${v.iso}</b> · ${pend('booking')}` : booked ? `<b>${v.iso}</b> · ✓ same as the booking` : `<b>${v.iso}</b> · <span class="dim">no booking to compare with</span>`,
      state: !cdOk ? 'pend' : booked ? 'ok' : '',
      plain: 'The code under the box number: length, height and type (45G1 = 40 ft high-cube general purpose). It must match what was booked.',
    });
    lines.push({
      // By eye (owner's choice): the system only knows the booking's seal; the clerk compares it with the tag in the image.
      label: `${term('Seal', 'Seal')} <span class="dim">(check by eye)</span>`, group: 'cam',
      value: !cdOk ? pend('booking')
        : !booked ? '? can\'t check: there is no booking to compare with'
        : `booking says <b class="sealno">${d.sealDoc ?? '—'}</b> · <span class="eye">👁 compare with the tag in the image</span>`,
      state: !cdOk || !booked ? 'pend' : '',
      teach: cdOk && booked ? 'seal check' : undefined,
      plain: 'The yellow tag in the image is the seal: a numbered tamper lock. No camera reads it for you: look at the tag and check its number is exactly the one on the booking. If any character differs, that is a seal discrepancy.',
    });
    lines.push(!cdOk
      ? { label: 'Booking ref', group: 'sys', value: pend('booking'), state: 'pend', plain: 'The shipping line\'s notice that this box is booked onto a ship.' }
      : {
        label: 'Booking ref', group: 'sys', value: booked ? `✓ booking found: <b>${d.booking}</b>` : d.booking && !lookupOk ? '✗ No booking found for this box number' : `✗ No booking from the line <span class="dim">(${term('Booking', 'COPARN')})</span>`,
        state: booked ? 'ok' : 'bad', problem: booked ? undefined : 'no booking',
        plain: 'The truck\'s pre-advice gives a booking number; the system looks for the line\'s booking for this box. Without one the terminal does not know which ship the box is for.',
      });
    if (cdOk && booked) lines.push({ label: 'For', group: 'sys', value: `${d.line} · ${d.vessel} → ${d.pod}`, state: '', plain: 'The ship and port the box is booked for (information).' });
    lines.push(!cdOk || !lookupOk
      ? { label: 'Weight', group: 'sys', value: pend('weight'), state: 'pend', plain: 'The box\'s verified weight.' }
      : {
        label: `Weight <span class="dim">(${term('VGM')})</span>`, group: 'sys', value: d.vgmKg ? `✓ received: ${d.vgmKg.toLocaleString('en-GB')} kg` : '✗ No verified weight received',
        state: d.vgmKg ? 'ok' : 'bad', problem: d.vgmKg ? undefined : 'no VGM',
        plain: 'The box\'s verified gross mass (VGM). An international rule (SOLAS) says no ship may load a box without one.',
      });
    lines.push(slot());
  } else {
    const h = v.holds;
    const na = '— <span class="dim">(the box is not here)</span>';
    lines.push({ label: 'Pick-up ref', group: 'sys', value: `<b>${fmt(v.box)}</b> · ref ${d.booking}`, state: '', plain: 'The box this truck has come to collect, and its release reference.' });
    lines.push({ label: 'Location', group: 'sys', value: v.inYard ? `✓ in the yard at ${term('Yardpos', v.pos)}` : '✗ Not in the terminal (not discharged, or unknown)', state: v.inYard ? 'ok' : 'bad', plain: 'Is the box actually here in our yard?', problem: v.inYard ? undefined : 'box not here' });
    lines.push({ label: `Customs`, group: 'sys', value: !v.inYard ? na : h?.customs ? `✗ Held by customs <span class="dim">(${term('CustomsHold', 'customs hold')})</span>` : '✓ released', state: !v.inYard ? '' : h?.customs ? 'bad' : 'ok', plain: 'Border control must release an import before it can leave.', problem: v.inYard && h?.customs ? 'customs hold' : undefined });
    lines.push({ label: `Shipping line`, group: 'sys', value: !v.inYard ? na : h?.line ? `✗ Not released by the line: freight unpaid <span class="dim">(${term('LineHold', 'line hold')})</span>` : '✓ released', state: !v.inYard ? '' : h?.line ? 'bad' : 'ok', plain: 'The shipping line must release it too (freight paid, paperwork in order).', problem: v.inYard && h?.line ? 'line hold' : undefined });
    lines.push({ label: `Terminal charges`, group: 'sys', value: !v.inYard ? na : h?.terminal ? `✗ Storage unpaid <span class="dim">(${term('TerminalHold', 'terminal hold')})</span>` : '✓ paid', state: !v.inYard ? '' : h?.terminal ? 'bad' : 'ok', plain: 'Our own charges, such as storage, must be paid.', problem: v.inYard && h?.terminal ? 'terminal charges' : undefined });
    lines.push(slot());
  }
  const problems = lines.filter((l) => l.problem).map((l) => l.problem!);
  if (pendingWhy) return { lines, summary: `⚠ ${pendingWhy}`, summaryState: 'pend' };
  const eye = lines.some((l) => l.teach === 'seal check') ? ' Now check the seal by eye.' : '';
  if (!problems.length) return { lines, summary: eye ? `✓ System checks pass.${eye}` : '✓ All checks pass', summaryState: 'ok' };
  return { lines, summary: `✗ ${problems.length} problem${problems.length > 1 ? 's' : ''}: ${problems.join(', ')}.${eye}`, summaryState: 'bad' };
}

/** The card's one-line verdict on the checks (tests, and the live card). */
export function cardSummary(v: GateShown): string { return cardLines(v).summary; }
/** The problems the card flags (to explain each kind once per shift). */
export function cardProblems(v: GateShown): string[] { return cardLines(v).lines.flatMap((l) => [l.problem, l.teach].filter((x): x is string => !!x)); }

/**
 * The clerk's card (header, summary, camera group, system group) from a snapshot. Used live and in the review.
 * `seen`: problems already explained this shift; a ✗ line the player has not met yet gets its explanation (C5).
 */
function cardView(v: GateShown, plain = false, seen?: Set<string>): string {
  const d = v.docs;
  const { lines, summary, summaryState } = cardLines(v);
  const show = (l: CardLine) => plain || (!!seen && [l.problem, l.teach].some((x) => !!x && !seen.has(x)));
  const rows = (g: CardLine['group']) => lines.filter((l) => l.group === g).map((l) => row(l.label, l.value, l.state, show(l) ? l.plain : '')).join('');
  const photo = v.kind === 'DROP' ? doorPhoto(v.box, d.sealOnDoor, 'IN-GATE CAM 2 · REAR DOORS', v.iso, v.cam) : '';
  const cam = v.kind === 'DROP'
    ? `<div class="grp cam"><div class="grph">From the gate camera</div>
        ${photo ? `<img class="camimg" src="${photo}" alt="Camera image of the rear doors" draggable="false">` : `<div class="dim">[camera image: ${fmt(v.box)}, seal ${d.sealOnDoor ?? 'none'}]</div>`}
        ${plainLine(plain, 'A photo of the box\'s doors: the real box number is painted on the right door; the yellow tag is the seal (tamper lock) with its number. Check each line below against it.')}
        <table class="tx">${rows('cam')}</table></div>`
    : (() => {
      const tp = trailerPhoto(v.plate, 'IN-GATE CAM 2 · REAR', v.cam?.light);
      return `<div class="grp cam"><div class="grph">From the gate camera</div>
        ${tp ? `<img class="camimg" src="${tp}" alt="Camera image: empty trailer" draggable="false">` : '<div class="dim">[camera image: empty trailer]</div>'}
        <div class="camcap dim">Empty trailer: nothing to check on the camera. The checks are all in the system.</div></div>`;
    })();
  return `
      <div class="txhead"><b class="big">${v.plate}</b> <span class="dim">${v.haulier}</span><br>
        ${v.kind === 'DROP' ? '<span class="visit drop">⬇ Delivering an export box</span>' : '<span class="visit pick">⬆ Collecting an import box <span class="dim">(empty trailer)</span></span>'}</div>
      ${plainLine(plain, v.kind === 'DROP' ? 'This truck is bringing an export box to go on a ship.' : 'This truck has come with an empty trailer to collect an import box that came off a ship.')}
      <div class="summary ${summaryState}">${summary}</div>
      ${cam}
      <div class="grp sys"><div class="grph">From the system</div><table class="tx">${rows('sys')}</table></div>`;
}

// =====================================================================================================
// Decision review pop-up: what the clerk saw, the comparisons to make, and why
// =====================================================================================================
/** Why each case has the handling it has (A-019). */
const WHY: Record<GateCase, string> = {
  CLEAN: 'Every check passed, so the truck should be admitted. A trouble ticket sends a good truck to the window and adds 10–20 minutes to its visit.',
  OCR_MISREAD: 'The camera image showed the real number, but the OCR got one character wrong. That broke the check digit, and the booking lookup used the wrong number, so it found nothing. Type the number from the image ("Correct the box number"): then every check passes and you admit.',
  SEAL_MISMATCH: 'The seal on the door is not the seal on the booking. It is usually paperwork (a typo, or customs re-sealed the box after an inspection), but it must be checked before the terminal accepts the box: the trouble window contacts the line or shipper.',
  NO_BOOKING: 'The terminal has no booking (COPARN) for this box, so it does not know which ship it is for. The trouble window checks with the line; often the booking is just late.',
  NO_VGM: 'No VGM (verified gross mass) has been received. Under SOLAS a box cannot be loaded without one. The trouble window gets it from the shipper.',
  TERMINAL_HOLD: 'Terminal charges (storage) are unpaid. The driver can settle it at the trouble window, then collect.',
  CUSTOMS_HOLD: 'Customs has not released the box. Only customs can lift that, not the trouble window, so the truck is refused and leaves empty.',
  LINE_HOLD: 'The shipping line has not released the box (freight unpaid or no original bill of lading). Only the line can release it, so the truck is refused.',
  NO_APPOINTMENT: 'The truck has no VBS appointment. Coldharbour\'s house rule (INVENTED) is no appointment, no entry.',
  NOT_AVAILABLE: 'The box is not in the terminal, so there is nothing to collect. Refuse; for the haulier it is a dry run.',
};

const CAUSE: Record<string, string> = {
  bar: 'a door lock bar covers', glare: 'floodlight glare washes out', mud: 'mud covers',
  peel: 'paint is flaking off', dent: 'a dent distorts',
};
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', 'check digit'];
/** Why the camera got it wrong, from what it saw (A-028). */
function misreadWhy(v: GateShown): string {
  const c = v.cam?.cause;
  if (!c) return '';
  const where = c.slot === 10 ? 'the check digit' : `the ${ORD[c.slot]} character (${v.box[c.slot]})`;
  return ` (in the image, ${CAUSE[c.why]} ${where})`;
}

interface Check { what: string; saw: string; result: string; ok: boolean | null }

function checksFor(v: GateShown): Check[] {
  const d = v.docs;
  const slot: Check = { what: 'VBS appointment', saw: d.slot ? `slot ${d.slot}` : 'no slot booked', result: d.slot ? 'has an appointment' : 'no appointment', ok: !!d.slot };
  if (v.kind === 'DROP') {
    const read = v.ocrRead ?? v.box;
    const same = read === v.box;
    const out: Check[] = [
      { what: 'Box number: camera image vs OCR read', saw: `image <b>${fmt(v.box)}</b> · OCR <b>${fmt(read)}</b>`, result: same ? (v.ocrFixed ? 'match (you corrected the read)' : 'match') : (v.ocrTyped ? 'different: the number typed does not match the image' : `different: the OCR misread a character${misreadWhy(v)}. Use "Correct the box number" and type it from the image`), ok: same },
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
export interface CardShot { url: string; t: number }
export interface CardShots { first?: CardShot; decided?: CardShot }

export function decisionReviewHtml(d: GateDecision, fromDebrief: boolean, shots?: CardShots): string {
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
    ${shots?.decided ? `<div class="shotcap dim">Screenshot of your card at the moment you decided (${hhmmss(shots.decided.t)})</div><img class="shot" src="${shots.decided.url}" alt="Screenshot of the card when you decided">` : ''}
    ${shots?.first ? `<details ${shots.decided ? '' : 'open'}><summary class="dim">Screenshot when the card first appeared (${hhmmss(shots.first.t)})</summary><img class="shot" src="${shots.first.url}" alt="Screenshot of the card when it first appeared"></details>` : ''}
    ${shots?.decided || shots?.first ? '' : `<div class="shotcap dim">No screenshot kept (they last for this browser session only). Rebuilt from the recorded data:</div><div class="card review">${cardView(v)}</div>`}
    <h3>The checks to make</h3>
    <table class="checks">${checks}</table>
    <h3>Why</h3>
    <p>${WHY[v.gcase]}</p>
    <div class="btns">${fromDebrief ? '<button class="primary" data-action="stint.debrief">Back to the debrief</button><button data-action="gate.reviewClose">Close</button>' : '<button class="primary" data-action="gate.reviewClose">Back to the gate</button>'}<button data-action="codex.open:Gate">Codex</button></div>`;
}

// =====================================================================================================
// Yard operator console (reach stacker)
// =====================================================================================================
/** slots: show good/risky stacks for the box in hand (INVENTED aid). focus: a stack picked from a causal trace. */
export interface YardUi { job: number | null; src: Spot | null; hint: boolean; plain: boolean; slots: boolean; focus: Spot | null; /** queued order picked to show on the plan (followed while it moves up the queue and runs) */ qsel?: RsOrder | null; /** game paused (said in the Now card) */ paused?: boolean }

/** One causal trace in words (pillars §6): the wait, the buried box, and who buried it. */
export function traceText(tr: YardTrace, shiftStart = 0): string {
  const n = tr.digs.length;
  const yours = (d: YardTrace['digs'][number]) => d.by === 'you' && d.t >= shiftStart;
  const before = (d: YardTrace['digs'][number]) => !yours(d) && (d.by === 'before' || d.t < shiftStart);
  let why: string;
  if (n === 1) {
    const d = tr.digs[0];
    why = yours(d) ? `you put ${fmt(d.box)} on it at ${hhmm(d.t)}` : before(d) ? `${fmt(d.box)} was already on it when your shift began` : `${d.by} put ${fmt(d.box)} on it at ${hhmm(d.t)}`;
  } else {
    const mine = tr.digs.filter(yours), old = tr.digs.filter(before).length, other = n - mine.length - old;
    const parts: string[] = [];
    if (mine.length) parts.push(`you put ${mine.length} there (first at ${hhmm(Math.min(...mine.map((d) => d.t)))})`);
    if (old) parts.push(`${old} ${old === 1 ? 'was' : 'were'} already there when your shift began`);
    if (other) parts.push(`${other} put there by ${[...new Set(tr.digs.filter((d) => !yours(d) && !before(d)).map((d) => d.by))].join(', ')}`);
    why = parts.join('; ');
  }
  return `<b>${tr.client}</b>${tr.forCrane ? ` (loading ${tr.crane ?? 'STS1'})` : ''} waited ${mins(tr.wait)} at ${tr.tp} ← ${fmt(tr.box)} was under ${n} box${n > 1 ? 'es' : ''} ← ${why}`;
}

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
  const d = dueOut(sim, c);
  return `${fmt(id)} <span class="dim">${c.flow === 'IMP' ? 'import' : `export ${c.wclass}`} · <span class="due-${d.k}">${d.label}</span></span>`;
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

type Slot = { id: string | null; plan: number };
/**
 * The block as it will be once RS's current and queued orders are done: boxes not there yet are "planned"
 * (with the order number that lands them, 0 = the one in progress), and boxes that will be lifted away are listed.
 */
type Move = { id: string | null; from: Spot | null; to: Spot | null; stand: number | null };
function projectQueue(sim: Sim, rsId: number, jobs: Job[]): { st: Map<string, Slot[]>; leave: Map<string, number>; moves: Map<number, Move> } {
  const r = sim.rs[rsId];
  const st = new Map<string, Slot[]>();
  const leave = new Map<string, number>();
  const moves = new Map<number, Move>();
  const get = (s: Spot): Slot[] => {
    const k = spotKey(s);
    let a = st.get(k);
    if (!a) { a = sim.yard.stacks[s.bay][s.row].map((id) => ({ id, plan: -1 })); st.set(k, a); }
    return a;
  };
  const apply = (o: RsOrder, n: number, phase: number): void => {
    let moving: Slot | null = null;
    if (phase >= 1) moving = { id: r.load, plan: n };
    else if (o.k === 'take') moving = { id: jobs.find((j) => j.stand === o.stand && j.kind === 'drop')?.box ?? null, plan: n };
    else {
      moving = get(o.from).pop() ?? null;
      if (moving && moving.plan < 0 && moving.id) leave.set(moving.id, n);
    }
    if (o.k !== 'give' && moving && phase < 2) get(o.to).push({ id: moving.id, plan: n });
    moves.set(n, { id: moving?.id ?? null, from: o.k === 'take' ? null : o.from, to: o.k === 'give' ? null : o.to, stand: o.k === 'shift' ? null : o.stand });
  };
  if (r.program && r.current) apply(r.current, 0, r.phase);
  r.orders.forEach((o, i) => apply(o, i + 1, 0));
  return { st, leave, moves };
}

export function yardConsoleHtml(sim: Sim, ui: YardUi, hl: Highlights, watch?: number): string {
  // Watch view: any reach stacker, read only, and the map's highlights left alone.
  const rsId = watch ?? sim.scenario.stint?.rs ?? 0;
  if (watch !== undefined) hl = {} as Highlights;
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
  // A picked stack: highlight the trucks on the map that are coming for its boxes.
  if (ui.src) for (const id of sim.yard.stacks[ui.src.bay][ui.src.row]) {
    const c = sim.containers.get(id), k = c && (c.truckRef ?? -1) >= 0 ? sim.landside?.truck(c.truckRef!) : undefined;
    if (k?.veh) hl.vehicles.add(k.id);
  }
  if (wantedSpot) hl.stacks.push({ bay: wantedSpot.bay, row: wantedSpot.row, color: '#56b4e9' });
  if (ui.src) hl.stacks.push({ bay: ui.src.bay, row: ui.src.row, color: '#f0e442' });
  if (ui.focus) hl.stacks.push({ bay: ui.focus.bay, row: ui.focus.row, color: '#d55e00' });
  // The box in hand, for slot hints: the one a vehicle is dropping, or the top box of the stack being moved.
  let inHand: string | null = null;
  if (job?.kind === 'drop') inHand = job.box;
  else if (ui.src) { const st = sim.yard.stacks[ui.src.bay][ui.src.row]; inHand = st[st.length - 1] ?? null; }
  const showSlots = ui.slots && !!inHand;
  const shipCall = sim.calls[sim.activeCall];
  const thisShip = shipCall && shipCall.status !== 'gone' ? shipCall.id : -1;
  const t0 = sim.scenario.stint?.start ?? 0;
  const loads = nextLoads(sim);
  const buried = buriedDue(sim, r.zone);
  const buriedIds = new Set(buried.map((b) => b.c.id));
  // BACKLOG #22: a load slot takes any export of its weight class for this ship, so say how many could go now (on top
  // of a stack) and how many are buried, per class the next loads want.
  const soonCls = [...new Set(loads.slice(0, SOON_LOADS))];
  const serve = new Map<string, { top: number; under: number }>(soonCls.map((k) => [k, { top: 0, under: 0 }]));
  sim.yard.stacks.forEach((bay) => bay.forEach((st) => st.forEach((id, t) => {
    const c = sim.containers.get(id);
    if (!c || c.flow === 'IMP' || c.outCall !== thisShip || c.boundWi >= 0) return;
    const e = serve.get(c.wclass);
    if (!e) return;
    if (t === st.length - 1) e.top++; else e.under++;
  })));
  const serveLine = soonCls.length ? `<div class="loads serve"><span class="dim">Each load takes any box of its class for this ship:</span> ${soonCls.map((k) => { const e = serve.get(k)!; return `<span class="${e.top ? '' : 'bad'}"><b>${k}</b> ${e.top} on top${e.under ? ` · ${e.under} buried` : ''}</span>`; }).join(' ')}</div>` : '';

  // Orders already given for each job: the job needs nothing more from you (or only part of the digging).
  // Once the move in progress is past the vehicle (box lifted off it, or landed on it), that vehicle may have gone
  // and the next one at the same TP is a different job: don't credit it with the move in progress.
  const pastVehicle = !!r.current && ((r.current.k === 'take' && r.phase >= 1) || (r.current.k === 'give' && r.phase >= 2));
  const orders = [...(r.program && r.current ? [{ o: r.current, now: true }] : []), ...r.orders.map((o) => ({ o, now: false }))];
  const tpOrders = orders.filter((x) => !(x.now && pastVehicle));
  const proj = projectQueue(sim, rsId, jobs);
  const qn = !ui.qsel ? -1 : r.program && r.current === ui.qsel ? 0 : r.orders.indexOf(ui.qsel) + 1;
  if (qn < 0 || (qn === 0 && ui.qsel && r.current !== ui.qsel)) ui.qsel = null;
  const qmove = ui.qsel && qn >= 0 ? proj.moves.get(qn) ?? null : null;
  if (qmove) {
    for (const sp of [qmove.from, qmove.to]) if (sp) hl.stacks.push({ bay: sp.bay, row: sp.row, color: '#f0e442' });
    if (qmove.stand !== null && !(qn === 0 && pastVehicle)) { const cl = sim.clientAt(qmove.stand); if (cl) hl.vehicles.add(cl.kind === 'tractor' ? cl.t.id : cl.k.id); }
  }
  const covered = (j: Job): string | null => {
    const hit = tpOrders.find(({ o }) => (o.k === 'take' && j.kind === 'drop' && o.stand === j.stand) || (o.k === 'give' && j.kind === 'collect' && o.stand === j.stand));
    if (hit) return hit.now ? '▶ doing it now' : `✓ ordered (${hit.o.k === 'take' ? `→ ${posOf(hit.o.to)}` : `from ${posOf((hit.o as { from: Spot }).from)}`})`;
    if (j.kind === 'collect') {
      const c = sim.containers.get(j.box);
      if (c && c.loc.k === 'yard') {
        const at = { bay: c.loc.bay, row: c.loc.row };
        // A queued move that lifts this very box (not onto this vehicle) takes it away: say so.
        const away = proj.leave.get(c.id);
        if (away !== undefined) return `⚠ ${away ? `order ${away}` : 'the move in progress'} takes this box to another stack`;
        const stack = sim.yard.stacks[at.bay][at.row];
        if (stack[stack.length - 1] === c.id) {
          const landing = (proj.st.get(spotKey(at)) ?? []).some((x) => x.plan >= 0);
          return landing ? '⚠ a queued move lands a box on top of it' : null;
        }
        const above = heightAfterQueue(sim, rsId, at) - 1 - c.loc.tier;
        const digs = orders.filter(({ o }) => o.k === 'shift' && spotKey(o.from) === spotKey(at)).length;
        if (digs && above <= 0) return '◐ on top once dug out: tap its stack to hand it over';
        if (digs) return `◐ digging ordered: ${above} more to move`;
      }
    }
    return null;
  };
  /** Housekeeping row: are the moves that dig this box out underway or queued (and is anything queued to land on it)? */
  const digState = (b: { bay: number; row: number; tier: number; above: number }): string => {
    const at = { bay: b.bay, row: b.row };
    const digs = orders.filter(({ o }) => (o.k === 'shift' || o.k === 'give') && spotKey(o.from) === spotKey(at));
    const left = heightAfterQueue(sim, rsId, at) - 1 - b.tier;
    const now = digs.some((d) => d.now) ? '▶ digging now · ' : '';
    if (digs.length && left <= 0) return ` <span class="jobst">${now}✓ move(s) ordered: on top once done</span>`;
    if (digs.length) return ` <span class="jobst part">${now}◐ ${digs.length} move${digs.length > 1 ? 's' : ''} queued, ${left} more needed</span>`;
    if (left > b.above) return ` <span class="jobst warn2">⚠ a queued move lands a box on top</span>`;
    return '';
  };
  const tagged = jobs.map((j) => ({ j, cov: covered(j) }));
  // One fixed row per transfer point, in TP order, so the panel below never jumps as vehicles come and go.
  const flowOf = (j: Job): string => (sim.containers.get(j.box)?.flow === 'IMP' ? 'imp' : 'exp');
  const jobRow = ({ j, cov }: { j: Job; cov: string | null }) => `<div role="button" tabindex="0" class="job selrow k-${j.kind === 'drop' ? 'drop' : 'collect'} ${j.stand === ui.job ? 'on' : ''} ${j.ready ? '' : 'arriving'} ${cov && (cov.startsWith('✓') || cov.startsWith('▶')) ? 'done' : ''}" data-action="yard.job:${j.stand}"><span class="jt">
      <b>${j.name}</b> <span class="jk">${j.kind === 'drop' ? '↓ drop' : '↑ collect'}</span> <span title="${j.truck ? 'Road truck from outside' : 'Terminal tractor working the ship'}">${j.truck ? '🚚' : '🚜'}</span>${j.vehicle} · <i class="b ${flowOf(j)} fl" title="${flowOf(j) === 'imp' ? 'import' : 'export'}"></i>${boxText(sim, j.box)}
      <span class="dim">· ${j.ready ? `waiting ${mins(sim.t - j.since)}` : 'on the way'}</span>${cov ? ` <span class="jobst ${cov.startsWith('◐') ? 'part' : cov.startsWith('⚠') ? 'warn2' : ''}">${cov}</span>` : ''}</span></div>`;
  // A load slot takes any box of its class; this says why the tractor at the picked TP wants this one (BACKLOG #22).
  const whyBox = (() => {
    const c = job?.kind === 'collect' ? sim.containers.get(job.box) : undefined;
    const w = c && c.flow !== 'IMP' && c.boundWi >= 0 ? sim.wis[c.boundWi] : undefined;
    if (!c || !w || w.kind !== 'LOAD') return '';
    const call = sim.calls[w.call], cr = sim.cranes[w.crane];
    const bay = String(call.bays[w.bay].bayNo).padStart(2, '0');
    const above = c.loc.k === 'yard' ? sim.yard.stacks[c.loc.bay][c.loc.row].length - 1 - c.loc.tier : 0;
    return `<div class="whybox"><b>Why this box?</b> ${cr ? `${cr.name}'s` : 'The'} next ${c.wclass} load (bay ${bay}) takes any ${c.wclass} box for this ship. The tractor came with no box; when it reached the yard, the yard system picked this box and its TP together (fewest boxes on top, then the shortest carry for the reach stacker, then the zone with fewest vehicles waiting)${above > 0 ? `; ${above} on top of it now: dig it out` : ''}. From then on only this box will do.</div>`;
  })();
  const tps = sim.layout.net.stands.filter((st) => st.kind === 'yard' && st.zone === r.zone).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const jobRows = tps.map((st) => {
    const here = tagged.filter(({ j }) => j.stand === st.id);
    return here.length ? here.map(jobRow).join('') : `<div class="job empty"><b>${st.name}</b> <span class="dim">· empty</span></div>`;
  }).join('');

  // Plan view of the zone: rows 1..3 from the aisle, bays left to right (as in the world view).
  const bays = sim.yard.baysInZone(r.zone);
  const cells: string[] = [];
  for (let row = 0; row < sim.yard.g.rows; row++) {
    cells.push(`<span class="rl" title="Row ${row + 1}${row === 0 ? ': next to the aisle' : ''}"><small>Row</small>${row + 1}</span>`);
    for (const bay of bays) {
      const st = sim.yard.stacks[bay][row];
      const max = sim.yard.maxTiers[row];
      const tiers = [];
      const tips: string[] = [];
      // Show the stack as it is, with boxes still to come on top ("planned"); if that would overflow, show it as it will be.
      const fut = proj.st.get(`${bay}-${row}`);
      const coming = fut ? fut.filter((x) => x.plan >= 0) : [];
      const show: Slot[] = st.length + coming.length <= max ? [...st.map((id) => ({ id, plan: -1 })), ...coming] : fut!;
      for (let t = max - 1; t >= 0; t--) {
        const sl = show[t];
        const id = sl?.id;
        if (sl && sl.plan >= 0) {
          const pc = id ? sim.containers.get(id) : undefined;
          const ptxt = !pc ? '' : pc.flow === 'IMP' ? '' : pc.wclass;
          tips.push(`${pc ? fmt(pc.id) : 'a box'}: planned, lands with ${sl.plan ? `order ${sl.plan}` : 'the move in progress'}`);
          tiers.push(`<i class="b plan ${!pc ? '' : pc.flow === 'IMP' ? 'imp' : 'exp'} ${qmove && id && id === qmove.id ? 'qs' : ''}">${ptxt}</i>`);
          continue;
        }
        if (!sl) { tiers.push('<i class="e"></i>'); continue; }
        const lv = id ? proj.leave.get(id) : undefined;
        if (id && lv !== undefined) tips.push(`${fmt(id)}: leaving with ${lv ? `order ${lv}` : 'the move in progress'}`);
        const c = id ? sim.containers.get(id) : undefined;
        const want = id && wanted && id === wanted.id;
        const cls = !c ? '' : c.flow === 'IMP' ? 'imp' : c.outCall === thisShip ? 'exp' : 'exp nx';
        const mine = c?.yIn?.by === 'you' && c.yIn.t >= t0;
        const d = c ? dueOut(sim, c, loads) : null;
        // Exports: only flag the ones that matter (needed soon and buried); any box of a class can fill its slot.
        const flag = c && d && (c.flow === 'IMP' || d.k === 'now' || buriedIds.has(c.id));
        const dc = !flag ? '' : d?.k === 'now' ? 'dn' : d?.k === 'soon' ? 'ds' : '';
        const txt = !c ? '' : c.flow === 'IMP' ? (c.pickupSlot !== undefined ? String(Math.floor(c.pickupSlot / 3600) % 24).padStart(2, '0') : '') : c.wclass;
        if (c && d && d.k !== 'unknown') tips.push(`${fmt(c.id)}: ${d.label}`);
        tiers.push(c ? `<i class="b ${cls} ${want ? 'want' : ''} ${mine ? 'mine' : ''} ${dc} ${lv !== undefined ? 'lv' : ''} ${qmove && id === qmove.id ? 'qs' : ''}">${txt}</i>` : '<i class="e"></i>');
      }
      const s = { bay, row };
      const isSrc = ui.src && spotKey(ui.src) === spotKey(s);
      const full = heightAfterQueue(sim, rsId, s) >= max;
      const sh = showSlots && !isSrc && !full ? slotHint(sim, inHand!, bay, row) : null;
      const foc = ui.focus && spotKey(ui.focus) === spotKey(s);
      cells.push(`<button class="stk ${isSrc ? 'src' : ''} ${full ? 'full' : ''} ${sh ?? ''} ${foc ? 'focus' : ''} ${qmove && ((qmove.from && spotKey(qmove.from) === spotKey(s)) || (qmove.to && spotKey(qmove.to) === spotKey(s))) ? 'qstk' : ''}" data-action="yard.stack:${bay}-${row}" title="${posOf(s)}${full ? ': full' : ''}${sh === 'good' ? ': good slot' : sh === 'risky' ? ': would bury a box' : ''}${tips.length ? '&#10;' + tips.join('&#10;') : ''}">${tiers.join('')}</button>`);
    }
  }
  const head = '<span class="rl">Bay</span>' + bays.map((b) => `<span>${String(b + 1).padStart(2, '0')}</span>`).join('');
  // Idle with vehicles waiting is the player's call, not a stall: say so, and say when time is stopped.
  const waitingN = jobs.filter((j) => j.ready).length;
  const doing = (r.program ? `${r.current ? `<span class="q qnow ${ui.qsel === r.current ? 'on' : ''}"><span class="qt" role="button" tabindex="0" data-action="yard.qsel:-1" title="Show this move on the block plan">${orderText(sim, r.current)}</span></span> ` : ''}${r.program.current?.label ?? ''}` : waitingN && !r.orders.length ? `idle <span class="warn">· ${waitingN} vehicle${waitingN > 1 ? 's' : ''} waiting for your orders</span>` : 'idle');
  const nq = r.orders.length;
  const queue = r.orders.map((o, i) => `<span class="q ${ui.qsel === o ? 'on' : ''}"><span class="qt" role="button" tabindex="0" data-action="yard.qsel:${i}" title="Show this move on the block plan">${i + 1}. ${orderText(sim, o)}</span>`
    + (nq > 1 ? `<button class="qm" data-action="yard.up:${i}" title="Do this one earlier" aria-label="Move order ${i + 1} up" ${i === 0 ? 'disabled' : ''}>▲</button><button class="qm" data-action="yard.down:${i}" title="Do this one later" aria-label="Move order ${i + 1} down" ${i === nq - 1 ? 'disabled' : ''}>▼</button>` : '')
    + `<button class="qx" data-action="yard.cancel:${i}" title="Cancel this order" aria-label="Cancel order ${i + 1}">✕</button></span>`).join(' ');
  const sug = ui.hint ? sim.autoRsOrder(r) : null;
  const traces = sim.traces.map((tr, i) => ({ tr, i })).filter((x) => x.tr.rs === rsId && x.tr.t >= t0).slice(-3).reverse();
  const traceRows = traces.length
    ? traces.map(({ tr, i }) => `<div role="button" tabindex="0" class="trace selrow ${ui.focus && ui.focus.bay === tr.bay && ui.focus.row === tr.row ? 'on' : ''}" data-action="yard.trace:${i}"><span class="dim">${hhmm(tr.t)}</span> ${traceText(tr, t0)}</div>`).join('')
    : '<div class="dim">Nothing yet. When a vehicle waits because its box was buried, the cause shows here.</div>';
  const out = `
    <h3>${term('RS', 'Reach stacker')} ${r.name}${watch !== undefined && !r.manual ? ' <span class="dim">(automatic)</span>' : ''} · Block A bays ${String(bays[0] + 1).padStart(2, '0')}-${String(bays[bays.length - 1] + 1).padStart(2, '0')}</h3>
    ${plainLine(ui.plain, 'You drive the reach stacker: a big wheeled machine that lifts containers with a long arm. Road trucks and the terminal\'s own tractors park at transfer points (TP1–TP4) beside your stacks and wait for you.')}
    <h3 class="jobsh"><span>Jobs at your ${term('TP', 'transfer points')}</span><span class="yq ${sim.yardQueue.length ? 'on' : ''}">${term('YardQueue', 'Yard queue')} ${sim.yardQueue.length}/${YARD_QUEUE_CAP}${sim.yardQueue.map((id, i) => { const t = sim.tractors[id]; const c = t.load ? sim.containers.get(t.load) : undefined; return ` <span class="yqt"><i class="b ${c?.flow === 'IMP' ? 'imp' : 'exp'} fl">↓</i>${t.name}${i === 0 ? ' <span class="dim">next</span>' : ''}</span>`; }).join('')}</span></h3>
    ${plainLine(ui.plain, 'Vehicles waiting for you. "drop" = lift their box off and put it in a stack. "collect" = find their box and put it on their trailer. 🚚 = a road truck from outside; 🚜 = a terminal tractor working the ship. The small square is the box: blue import, orange export. Every minute they wait counts against you.')}
    <div class="jobs">${jobRows}</div>${whyBox}
    <h3>${r.name} ${term('Orders', 'orders')} <span class="dim">· now and queued</span></h3>
    ${plainLine(ui.plain, 'Orders are the moves you have given the reach stacker, done top to bottom. Tap one to see it on the block plan.')}
    <div class="card nowcard"><span class="rsbtns"><button class="small" data-action="yard.clear" title="Drop the job or stack you picked (Esc)" ${ui.job !== null || ui.src ? '' : 'disabled'}>Cancel</button><button class="small ${ui.hint ? 'on' : ''}" data-action="yard.hint" title="Show what the automatic driver would do">Tip</button></span><div class="orow"><b>Now:</b><span>${doing}${r.program?.current?.waitReason ? ` <span class="warn">(${r.program.current.waitReason})</span>` : ''}</span></div>
      <div class="orow"><b>Queued:</b><span>${queue || '<span class="dim">No orders queued.</span>'}</span></div>${ui.hint ? `<div class="dim">Tip: ${sug ? `the automatic driver would do <b>${orderText(sim, sug)}</b>.` : 'the automatic driver would wait.'}</div>` : ''}</div>
    <h3>Block plan <span class="dim">(row 1 = next to the aisle; boxes bottom to top)</span> <button class="small" data-action="yard.slots">${ui.slots ? 'Slot hints: on' : 'Slot hints: off'}</button></h3>
    <div class="plan" style="--bays:${bays.length}"><div class="bayhead">${head}</div><div class="grid">${cells.join('')}</div></div>
    <div class="dim legendline"><i class="b imp"></i> import <i class="b exp">H</i> export, this ship <i class="b exp nx">H</i> export, next ship (H/M/L: ${term('Stacking', 'heavy loads first')}) <i class="b imp">01</i> import, truck booked 01:00–02:00 <i class="b imp ds"></i> due soon <i class="b imp dn"></i> due now <i class="b imp mine"></i> you put it there <i class="b plan imp"></i> planned (a queued move lands it here) <i class="b imp lv"></i> leaving <i class="b want"></i> box wanted${showSlots ? ' · <span class="okc">green</span> = good slot, <span class="riskc">amber</span> = would bury a box' : ''}</div>
    <h3>Due out soon <span class="dim">· ${term('Housekeeping', 'housekeeping')}</span></h3>
    ${plainLine(ui.plain, 'Boxes that leave soon but have other boxes on top. Digging them out now, while it is quiet, saves a vehicle waiting later. Tap a line to start: then tap where the top box should go.')}
    ${!loads.length ? '' : loads.by ? loads.by.filter((b) => b.k.length).map((b) => `<div class="loads"><span class="dim">${b.crane}'s next loads:</span> ${b.k.slice(0, 8).map((w, i) => `<i class="lw ${i < Math.ceil(SOON_LOADS / loads.by!.length) ? 'soon' : ''}">${w}</i>`).join('')}</div>`).join('')
      : `<div class="loads"><span class="dim">Crane's next loads:</span> ${loads.slice(0, 10).map((w, i) => `<i class="lw ${i < SOON_LOADS ? 'soon' : ''}">${w}</i>`).join('')}</div>`}
    ${serveLine}
    <div class="dues">${buried.length ? buried.slice(0, 6).map((b) => `<div role="button" tabindex="0" class="due selrow ${b.due.k} ${ui.src && ui.src.bay === b.bay && ui.src.row === b.row ? 'on' : ''}" data-action="yard.dig:${b.bay}-${b.row}"><b>${posOf(b)}</b> ${fmt(b.c.id)} <span class="dim">${b.c.flow === 'IMP' ? 'import' : `export ${b.c.wclass}`}</span> · <span class="due-${b.due.k}">${b.due.label}</span> · <span class="warn">under ${b.above} box${b.above > 1 ? 'es' : ''}</span>${digState(b)}</div>`).join('') : '<div class="dim">Nothing due soon is buried. Well kept.</div>'}</div>
    <h3>What cost you time</h3>
    ${plainLine(ui.plain, 'Each line traces a wait back to its cause: which vehicle waited, which box was buried, and who put the box on top of it. Tap a line to see the stack.')}
    <div class="traces">${traceRows}</div>
    ${plainLine(ui.plain, 'A bird\'s-eye map of your stacks. Each square is one stack seen from the side: the bottom box went down first. To reach a box you must first move every box on top of it: each such move is a rehandle, which is wasted time. Tap a stack to put a box there, or to move its top box somewhere else.')}
    ${plainLine(ui.plain, 'Blue = imports: they leave by truck. Once a haulier books a collection in the appointment system, the box shows the hour of its slot (01 = 01:00–02:00); before that nobody knows when it goes. A pink edge = due soon, red = a vehicle is waiting for it now (or on its way). Exports get the pink edge only when the crane needs their weight class soon and none is on top elsewhere. Orange = exports for the ship that is working now; pale striped orange = exports for the next ship, which leave later. H/M/L = heavy/medium/light. Heavy boxes are loaded onto the ship first, so they should sit on top. Try not to put imports on exports or the other way round.')}`;
  if (watch === undefined) return out;
  // Watch view: the same panel, minus the controls and the player's own "what cost you time".
  return out.slice(0, out.indexOf('<h3>What cost you time</h3>')).replace('Jobs at your', 'Jobs at its').replace(/vehicles? waiting for your orders/, (m) => m.replace(' for your orders', ''));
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
