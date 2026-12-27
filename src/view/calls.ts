/**
 * The supervisor's calls as cards (step C, C3): each open call with its answers, and each answer's effect on the
 * ship's last box (the forecast's preview) before you choose. Above the crane lanes. All text selectable; only the
 * answer buttons act. Pause-on-call is the player's setting (main.ts); the sim knows nothing of it.
 */
import type { Sim } from '../sim/sim';
import type { Card, CardOption } from '../sim/quay/cards';
import { posLabel } from '../sim/vessel';
import { hhmm, term } from './fmt';
import { CRANE_TINT } from './cranes';

/** What happens when a call comes in: pause on the weighty ones and slow to ×1 for the rest, slow for all, or nothing. */
export type CallMode = 'pause' | 'slow' | 'off';
export const CALL_MODES: { id: CallMode; label: string }[] = [
  { id: 'slow', label: 'slow to ×1' },
  { id: 'pause', label: 'pause on big calls, ×1 on others' },
  { id: 'off', label: 'keep going' },
];

const KIND: Record<Card['kind'], string> = {
  gangShort: 'Gang short', breakdown: 'Breakdown', railHeld: 'Crane held', gangShift: 'Shift change', slowYard: 'Slow yard', noTractors: 'No tractors', lateBox: 'Late box', restow: 'Restow', lashHold: 'Lashing', earlyShip: 'Ship in early',
};
const TERMS: Partial<Record<Card['kind'], string>> = { gangShort: 'Gang', gangShift: 'Gang', lateBox: 'ShortShip', restow: 'Restow', lashHold: 'Lashing', earlyShip: 'CraneHandover' };

/** Minutes, signed, from a base time ("−12 min", "+5 min", "same"). */
function delta(f: number, base: number): string {
  const d = Math.round((f - base) / 60);
  return d === 0 ? 'same' : `${d > 0 ? '+' : '−'}${Math.abs(d)} min`;
}

/** Gang-hours, signed ("+8 gang-h", "−21 gang-h", "same"). */
function hours(h: number, signed: boolean): string {
  const r = Math.round(h);
  if (!signed) return `${r} gang-h`;
  return r === 0 ? 'same' : `${r > 0 ? '+' : '−'}${Math.abs(r)} gang-h`;
}

/** The labour line: the default's gang-hours still to pay; any other answer against it (and its worst case in the ±). */
function labourLine(c: Card, o: CardOption, def: CardOption | undefined): string {
  if (o.labour === null) return '';
  const isDef = o.id === c.def || !def || def.labour === null;
  const base = isDef ? 0 : def!.labour!;
  const d = o.labour - base;
  const cls = isDef ? '' : d < -0.5 ? 'ok' : d > 0.5 ? 'bad' : 'dim';
  const main = isDef ? `${term('GangHour', 'labour')} ${hours(o.labour, false)} to pay` : `${term('GangHour', 'labour')} <b class="${cls}">${hours(d, true)}</b>`;
  const hd = o.labourHi !== undefined ? Math.round(o.labourHi - base) : null;
  const hi = hd === null || hd === Math.round(d) ? ''
    : !isDef && hd === 0 ? ' <span class="dim">(no saving if it runs late)</span>'
    : ` <span class="dim">(${hours(o.labourHi! - base, !isDef)} if it runs late)</span>`;
  return `<span class="pl">${main}${hi}</span>`;
}

/** Answers sent but not yet applied (the sim takes them on its next tick, up to a second away at ×1). View state only. */
const sent = new Map<number, string>();
export function markSent(id: number, option: string): void { sent.set(id, option); }
/** A refused command: let the player choose again. */
export function clearSent(): void { sent.clear(); }

function option(c: Card, o: CardOption, def: CardOption | undefined): string {
  const base = def?.finish ?? null;
  const fin = o.finish === null ? '<span class="pv dim">effect not forecast</span>'
    : `<span class="pv">ship ~${hhmm(o.finish)}${base !== null && o.id !== c.def ? ` <b class="${o.finish < base - 59 ? 'ok' : o.finish > base + 59 ? 'bad' : 'dim'}">${delta(o.finish, base)}</b>` : ''}</span>`;
  const s = sent.get(c.id);
  return `<button class="copt${o.id === c.def ? ' def' : ''}${s === o.id ? ' sent' : ''}" data-action="quay.answer:${c.id}/${o.id}"${s ? ' disabled' : ''}>
    <span class="ol">${o.label}${o.id === c.def ? ' <span class="dt">default</span>' : ''}${s === o.id ? ' <span class="dt">sent…</span>' : ''}</span>
    <span class="od">${o.detail}</span>${fin}${labourLine(c, o, def)}${o.theirs ? `<span class="pv th">${o.theirs}</span>` : ''}${o.cost ? `<span class="oc">${o.cost}</span>` : ''}</button>`;
}

function card(sim: Sim, c: Card): string {
  const call = sim.calls[sim.berths[c.berth]?.call ?? sim.activeCall];
  const def = c.options.find((o) => o.id === c.def);
  const left = Math.max(0, c.expires - sim.t);
  const tint = CRANE_TINT[c.crane % CRANE_TINT.length];
  const where = c.pos >= 0 && call ? `<button class="small pin" data-action="quay.selectBay:${c.pos}" title="Show the bay on the lanes and the map">${posLabel(call, c.pos)}</button>` : '';
  const t = TERMS[c.kind];
  return `<div class="call${c.weighty ? ' big' : ''}" style="--c:${tint}" data-card="${c.id}">
    <div class="ch"><span class="ck">${t ? term(t, KIND[c.kind]) : KIND[c.kind]}</span>${sim.manager && c.kind !== 'gangShort' ? `<span class="cb">${sim.berths[c.berth].name}</span>` : ''}<b>${c.title}</b>${where}<span class="cx">${hhmm(c.t)}</span></div>
    <div class="ct">${c.text}</div>
    <div class="opts">${c.options.map((o) => option(c, o, def)).join('')}</div>
    <div class="cf dim">No answer in ${Math.ceil(left / 60)} min: ${def ? def.label[0].toLowerCase() + def.label.slice(1) : c.def}.</div></div>`;
}

/** The calls box: open calls first, then the last answers (what was decided, by whom). Empty when there's nothing. */
export function callsHtml(sim: Sim, mode: CallMode): string {
  // E3: the manager sees the gang calls and the calls of the berth stepped in at.
  if (!sim.cardsAll || (!sim.manager && !sim.cardsOn)) return '';
  const open = sim.cards.filter((c) => c.status === 'open');
  for (const id of [...sent.keys()]) if (sim.cards[id]?.status !== 'open') sent.delete(id);
  const done = sim.cards.filter((c) => c.status === 'answered' || c.status === 'expired').slice(-2).reverse();
  if (!open.length && !done.length) return '';
  const recent = done.map((c) => {
    const o = c.options.find((x) => x.id === c.answer);
    return `<div class="cdone"><span class="dim">${hhmm(c.tAnswer)}</span> ${c.title} <b>${o?.label ?? c.answer}</b> <span class="dim">${c.status === 'answered' ? 'your call' : 'no answer: default'}</span></div>`;
  }).join('');
  const m = CALL_MODES.find((x) => x.id === mode)!;
  return `<div class="callsHead"><span class="title">${term('Call', 'Calls')}${open.length ? ` <b class="n">${open.length}</b>` : ''}</span>
    <button class="small" data-action="quay.callMode" title="What the game does when a call comes in">On a call: ${m.label}</button></div>
    ${open.map((c) => card(sim, c)).join('')}${recent}`;
}

/** What the game does for a batch of fresh calls under the player's setting: pause, slow to ×1, or nothing. */
export function callReaction(mode: CallMode, fresh: Card[]): 'pause' | 'slow' | null {
  if (!fresh.length || mode === 'off') return null;
  return mode === 'pause' && fresh.some((c) => c.weighty) ? 'pause' : 'slow';
}

/** New calls since `seen` (by id), for pause-on-call. */
export function newCalls(sim: Sim, seen: number): Card[] { return sim.cards.filter((c) => c.id >= seen && c.status === 'open'); }
