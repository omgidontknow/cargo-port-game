/** The gate clerk's console: the transaction card, checks, and the decision review. */
import { type Sim } from '../sim/sim';
import type { Truck, GateReason, GateShown, GateCase, GateDecision } from '../sim/types';
import { formatContainerNumber as fmt, isValidContainerNumber } from '../sim/iso6346';
import { EXPECTED, REASON_LABEL } from '../sim/landside';
import type { Highlights } from './world';
import { doorPhoto, trailerPhoto } from './camera';
import { term, mins, hhmmss, hhmm, esc, plainLine } from './fmt';

// =====================================================================================================
// Gate clerk console
// =====================================================================================================
export interface GateUi { sel: number | null; plain: boolean; answer: number | null; /** truck whose box number the clerk is typing (C3) */ fixing: number | null; /** problems explained once this shift (C5) */ seen: Set<string> }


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

