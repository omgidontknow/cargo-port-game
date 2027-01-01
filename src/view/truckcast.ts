// Truck forecast for the In-gate card (owner 2027-01-01, mockup M10): the next 3 h in half-hour slots.
// Booked = the appointment system's bookings the sim already holds (landside.booked, REAL: A-032).
// Expected = visits not booked yet, from the Act's truck rate and waves and its booking lead (SIMPLIFIED, A-075):
// a visit due at time T is booked `lead` before it, lead uniform in [a, b] minutes, so by now it is already booked
// with probability clamp((b − (T − now)) / (b − a)); the rest of the rate is still to come.
import type { Sim } from '../sim/sim';

export const SLOT = 30 * 60;
export const SLOTS = 6;

export interface CastVisit { kind: 'DROP' | 'PICK'; eta: number; box: string; pos: string; above: number }
export interface CastSlot { from: number; to: number; drop: number; pick: number; expected: number; visits: CastVisit[] }
export interface TruckCast { slots: CastSlot[]; firmTo: number; booked: number; expected: number; busiest: number }

export function truckCast(sim: Sim, now = sim.t): TruckCast | null {
  const land = sim.landside, cfg = sim.scenario.landside;
  if (!land || !cfg) return null;
  const [a, b] = (cfg.bookAhead ?? [0, 0]).map((m) => m * 60);
  const rate = (t: number) => { const p = cfg.peaks?.find((x) => t >= x.from && t < x.to); return (cfg.trucksPerHour * (p ? p.mult : 1)) / 3600; };
  const booked = (dt: number) => (b <= 0 ? 0 : dt <= a ? 1 : dt >= b ? 0 : (b - dt) / (b - a));
  const slots: CastSlot[] = [];
  // Slots on the clock's half-hours (now → the next :00/:30, then whole half-hours), so the times read easily.
  const k0 = Math.floor(now / SLOT) * SLOT + SLOT;
  for (let i = 0; i < SLOTS; i++) {
    const from = i ? k0 + (i - 1) * SLOT : now, to = k0 + i * SLOT;
    let expected = 0;
    for (let t = from; t < to; t += 60) expected += rate(t + 30) * 60 * (1 - booked(t + 30 - now));
    slots.push({ from, to, drop: 0, pick: 0, expected, visits: [] });
  }
  for (const p of land.booked) {
    const i = p.eta < k0 ? 0 : 1 + Math.floor((p.eta - k0) / SLOT);
    if (p.eta < now || i >= SLOTS) continue;
    const c = sim.containers.get(p.box);
    let pos = '', above = 0;
    if (c && c.loc.k === 'yard') {
      const st = sim.yard.stacks[c.loc.bay]?.[c.loc.row] ?? [];
      above = Math.max(0, st.length - 1 - c.loc.tier);
      pos = `A-${String(c.loc.bay + 1).padStart(2, '0')}-${c.loc.row + 1}`;
    }
    const s = slots[i];
    if (p.kind === 'DROP') s.drop++; else s.pick++;
    s.visits.push({ kind: p.kind === 'DROP' ? 'DROP' : 'PICK', eta: p.eta, box: p.box, pos, above });
  }
  const tot = (s: CastSlot) => s.drop + s.pick + s.expected;
  let busiest = 0;
  slots.forEach((s, i) => { if (tot(s) > tot(slots[busiest])) busiest = i; });
  return {
    slots, firmTo: now + b, busiest,
    booked: slots.reduce((n, s) => n + s.drop + s.pick, 0),
    expected: slots.reduce((n, s) => n + s.expected, 0),
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The strip's HTML. `shipAt`: the next ship's arrival (booked or estimated), drawn as a line if inside the 3 h. */
export function truckCastHtml(sim: Sim, hhmm: (t: number) => string, shipAt = -1, shipName = ''): string {
  const fc = truckCast(sim);
  if (!fc) return '';
  const now = sim.t, PX = 44;
  const tot = (s: CastSlot) => s.drop + s.pick + s.expected;
  const max = Math.max(4, ...fc.slots.map(tot));
  const h = (n: number) => Math.round((n / max) * PX);
  const bars = fc.slots.map((s, i) => {
    const booked = s.drop + s.pick, ex = Math.round(s.expected), n = booked + ex;
    const lines = s.visits.slice().sort((a, b) => a.eta - b.eta).map((v) => `${hhmm(v.eta)} ${v.kind === 'DROP' ? 'drop-off (export)' : `pick-up ${v.pos || 'import'}${v.above ? ` · under ${v.above}` : ''}`}`);
    const tip = `${hhmm(s.from)}–${hhmm(s.to)}: ${booked} booked${ex ? `, ~${ex} more expected` : ''}${lines.length ? '\n' + lines.join('\n') : ''}`;
    const exH = s.expected >= 0.3 ? Math.max(3, h(s.expected)) : 0;
    const buried = s.visits.some((v) => v.kind === 'PICK' && v.above > 0);
    return `<div class="fcb${i === fc.busiest && n >= 3 ? ' busy' : ''}${buried ? ' bur' : ''}" title="${esc(tip)}"><span class="n">${booked >= ex ? booked + (ex ? `+${ex}` : '') : `~${n}`}</span>`
      + (exH ? `<i class="ex" style="height:${exH}px"></i>` : '')
      + (s.pick ? `<i class="pk" style="height:${Math.max(3, h(s.pick))}px"></i>` : '')
      + (s.drop ? `<i class="dr" style="height:${Math.max(3, h(s.drop))}px"></i>` : '') + '</div>';
  }).join('');
  // A time's place along the strip: its slot, then how far into it (equal-width slots; the first may be short).
  const end = fc.slots[SLOTS - 1].to;
  const at = (t: number) => { const i = fc.slots.findIndex((s) => t < s.to), s = fc.slots[i]; return `calc(${((i + (t - s.from) / (s.to - s.from)) / SLOTS) * 100}% + ${(i * 4) / SLOTS - 2}px)`; };
  const firm = fc.firmTo > now && fc.firmTo < end ? `<i class="fcl firm" style="left:${at(fc.firmTo)}" title="Bookings reach to ${hhmm(fc.firmTo)}: after that, only estimates"></i>` : '';
  const ship = shipAt > now && shipAt < end ? `<i class="fcl ship" style="left:${at(shipAt)}" title="${esc(shipName)} due ${hhmm(shipAt)}"></i>` : '';
  const ticks = fc.slots.map((s, i) => `<span>${i ? hhmm(s.from) : 'now'}</span>`).join('');
  const b = fc.slots[fc.busiest], bn = b.drop + b.pick + Math.round(b.expected);
  const bur = b.visits.filter((v) => v.kind === 'PICK' && v.above > 0);
  const hint = bn >= 3 ? `<div class="fch">Busiest <b>${hhmm(b.from)}–${hhmm(b.to)}</b>: ~${bn} trucks${b.drop ? `, ${b.drop} booked drop-off${b.drop > 1 ? 's' : ''}` : ''}${bur.length ? `; <em>${bur.length} booked pick-up${bur.length > 1 ? 's' : ''} buried</em> (${bur.map((v) => `<span class="nw">${v.pos}</span>`).join(', ')})` : ''}.</div>` : '';
  return `<div class="sv-fc"><div class="fct"><span class="lbl">Trucks · next 3 h</span><span class="dim"><b>${fc.booked}</b> booked · ~${Math.round(fc.expected)} more</span></div>`
    + `<div class="fcbars">${firm}${ship}${bars}</div><div class="fcticks">${ticks}</div>`
    + `<div class="fcleg"><span><i class="dr"></i>drop-off</span><span><i class="pk"></i>pick-up</span><span><i class="ex"></i>expected</span>${firm ? '<span><i class="fl"></i>bookings end</span>' : ''}${ship ? '<span><i class="sh"></i>next ship</span>' : ''}</div>${hint}</div>`;
}
