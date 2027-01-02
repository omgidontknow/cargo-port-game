// Stations view: the ship at the berth, side on, live (owner 2027-01-01, mockup M11). Looking from the water: bow to
// the west (left). Drawn in metres straight from the sim: the hull (length overall), each bay's hold and deck tiers
// (a tier shows a box if any row holds one there, coloured by what happens to it), hatch covers, and each crane at
// its rail position with its spreader at its hoist height. The svg is redrawn every animation frame, the crane
// interpolated between ticks like the map, so it moves smoothly; the card around it redraws with the panel.
// SIMPLIFIED (A-076): a bay's rows are folded into one column; no lashing, no deck houses but the bridge.
import type { Sim } from '../sim/sim';
import type { Container } from '../sim/types';
import { VESSEL_CLASS, slotBaseZ } from '../sim/vessel';
import { Z_CLEAR } from '../sim/systems/constants';
import { CRANE_TINT } from './cranes';

const T = VESSEL_CLASS.tierH, KEEL = -13.5, WATER = -7.5, TOP = 29, BOT = -15;
const COL = { imp: '#56b4e9', exp: '#e69f00', stay: '#4b5863' };
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** What a box on board is to this call: an import still to come off, an export loaded, or neither. */
function boxColour(c: Container | undefined): string {
  if (!c) return COL.stay;
  if (c.flow === 'IMP') return COL.imp;
  if (c.flow === 'EXP') return COL.exp;
  return COL.stay;
}

/** The berth this view shows: the active call's, else berth 1. */
export function berthWindow(sim: Sim): { x0: number; x1: number } {
  const call = sim.calls[sim.activeCall];
  const b = sim.berths[call && call.status !== 'gone' ? call.berth : 0] ?? sim.berths[0];
  const loa = call?.loa ?? VESSEL_CLASS.loa;
  const bx = b?.berthX ?? call?.berthX ?? 0;
  return { x0: bx - 5, x1: bx + loa + 5 };
}

export function berthViewBox(sim: Sim): string {
  const w = berthWindow(sim);
  return `${f1(w.x0)} ${-TOP} ${f1(w.x1 - w.x0)} ${TOP - BOT}`;
}

/** The svg's contents. `prev`/`alpha` interpolate the cranes between sim ticks (as the map does). */
export function berthSvg(sim: Sim, prev: { x: number; y: number; z: number }[] = [], alpha = 1): string {
  const o: string[] = [];
  const w = berthWindow(sim), z = (v: number) => f1(-v);
  const call = sim.calls[sim.activeCall];
  const L = w.x0 - 400, R = w.x1 + 400;
  // Quay behind (its edge at quay level) and the water in front.
  o.push(`<rect x="${L}" y="${z(0.4)}" width="${R - L}" height="1.6" fill="#1f2a33"/><rect x="${L}" y="${z(-1.2)}" width="${R - L}" height="${f1(WATER + 1.2 - BOT + 20)}" fill="#161f27"/>`);
  const cranes = sim.cranes.filter((c) => !call || c.berth === call.berth || (c.x > w.x0 - 20 && c.x < w.x1 + 20));
  const pose = (c: (typeof sim.cranes)[number]) => { const p = prev[c.id]; return p ? { x: p.x + (c.x - p.x) * alpha, y: p.y + (c.trolleyY - p.y) * alpha, z: p.z + (c.hoistZ - p.z) * alpha } : { x: c.x, y: c.trolleyY, z: c.hoistZ }; };
  const spreader = (c: (typeof sim.cranes)[number]) => {
    const p = pose(c), s: string[] = [];
    const box = c.load && c.load !== 'HATCH' ? sim.containers.get(c.load) : undefined;
    const len = c.load === 'HATCH' ? 12.6 : box && box.iso.startsWith('2') ? 6.1 : 12.2;
    s.push(`<path d="M${f1(p.x - 1.2)} ${z(Z_CLEAR + 7)}V${z(p.z + T + 0.4)}M${f1(p.x + 1.2)} ${z(Z_CLEAR + 7)}V${z(p.z + T + 0.4)}" stroke="#c9d2d9" stroke-width=".25"/>`);
    s.push(`<rect x="${f1(p.x - len / 2)}" y="${z(p.z + T + 0.5)}" width="${f1(len)}" height=".55" fill="#e4ebf0"/>`);
    if (c.load === 'HATCH') s.push(`<rect x="${f1(p.x - len / 2)}" y="${z(p.z + 0.9)}" width="${f1(len)}" height=".9" fill="#7b8893"/>`);
    else if (c.load) s.push(`<rect x="${f1(p.x - len / 2 + 0.2)}" y="${z(p.z + T - 0.1)}" width="${f1(len - 0.4)}" height="${f1(T - 0.3)}" rx=".3" fill="${boxColour(box)}"/>`);
    return { html: s.join(''), landside: p.y > 0 };
  };
  const sp = cranes.map((c) => ({ c, ...spreader(c) }));
  // A spreader over the quay is behind the ship; over the ship, in front of the hull.
  for (const s of sp) if (s.landside) o.push(s.html);
  if (call && call.status !== 'gone') {
    const x0 = call.x, x1 = call.x + call.loa;
    const lastBay = call.bays[call.bays.length - 1];
    const bridge = lastBay ? x0 + lastBay.dx + (lastBay.size === 20 ? 3.05 : 6.1) + 2 : x1 - 20;
    // Hull: raked bow to the west, square stern; boot topping at the waterline.
    o.push(`<path d="M${f1(x0 + 1)} ${z(2.6)}L${f1(x1)} ${z(2.6)}L${f1(x1 - 1.5)} ${z(KEEL)}L${f1(x0 + 12)} ${z(KEEL)}Q${f1(x0 + 3)} ${z(KEEL + 2)} ${f1(x0 + 1)} ${z(2.6)}Z" fill="#2e3c48" stroke="#4a5a67" stroke-width=".35"/>`);
    o.push(`<rect x="${f1(x0 + 6)}" y="${z(WATER + 0.5)}" width="${f1(call.loa - 8)}" height="1" fill="#8a3b33" opacity=".75"/>`);
    // Owner (2027-01-01): a cutaway. The hull side is opened over the cargo holds, so the boxes below deck show.
    if (call.bays.length) {
      const fb = call.bays[0], lb = call.bays[call.bays.length - 1];
      const cx0 = x0 + fb.dx - (fb.size === 20 ? 3.05 : 6.1) - 0.5, cx1 = x0 + lb.dx + (lb.size === 20 ? 3.05 : 6.1) + 0.5;
      const top = VESSEL_CLASS.hatchTopZ, bot = VESSEL_CLASS.holdBottomZ - 0.4;
      o.push(`<rect x="${f1(cx0)}" y="${z(top)}" width="${f1(cx1 - cx0)}" height="${f1(top - bot)}" fill="#141c23" stroke="#4a5a67" stroke-width=".3"/>`);
      for (let t = 1; t < call.holdTiers; t++) o.push(`<path d="M${f1(cx0)} ${z(slotBaseZ(false, t))}H${f1(cx1)}" stroke="#1f2a33" stroke-width=".15"/>`);
    }
    // Bays: the hold (in the cutaway) and the deck tiers; the working bays outlined.
    // The bay each crane is working: its move in hand, else its next one, so the outline stays put between moves
    // (it used to blink off whenever the crane was between boxes).
    const bayOf = (c: (typeof cranes)[number]) => {
      if (c.wi >= 0) return sim.wis[c.wi];
      for (let i = Math.max(0, c.seqIdx); i < c.seq.length; i++) { const wi = sim.wis[c.seq[i]]; if (wi && wi.status !== 'DONE') return wi; }
      return undefined;
    };
    const work = new Set(cranes.map(bayOf).filter((wi) => wi && wi.call === call.id && wi.status !== 'DONE').map((wi) => wi!.bay));
    call.bays.forEach((bay, bi) => {
      const len = bay.size === 20 ? 6.1 : 12.2, bx = x0 + bay.dx - len / 2 + 0.3, bw = len - 0.6;
      const col = (stacks: string[][], tier: number) => {
        let c = '';
        for (const st of stacks) { const id = st[tier]; if (!id) continue; const k = boxColour(sim.containers.get(id)); if (k === COL.imp) return k; if (!c || k === COL.exp) c = k; }
        return c;
      };
      for (let t = 0; t < call.holdTiers; t++) { const c = col(bay.hold, t); if (c) o.push(`<rect x="${f1(bx)}" y="${z(slotBaseZ(false, t) + T - 0.15)}" width="${f1(bw)}" height="${f1(T - 0.3)}" rx=".3" fill="${c}"/>`); }
      if (bay.hatch === 'closed') o.push(`<rect x="${f1(bx - 0.2)}" y="${z(VESSEL_CLASS.hatchTopZ)}" width="${f1(bw + 0.4)}" height=".6" fill="#8fa0ad"/>`);
      for (let t = 0; t < call.deckTiers; t++) { const c = col(bay.deck, t); if (c) o.push(`<rect x="${f1(bx)}" y="${z(slotBaseZ(true, t) + T - 0.15)}" width="${f1(bw)}" height="${f1(T - 0.3)}" rx=".3" fill="${c}"/>`); }
      if (work.has(bi)) o.push(`<rect x="${f1(bx - 0.6)}" y="${z(slotBaseZ(true, call.deckTiers) + 1)}" width="${f1(bw + 1.2)}" height="${f1(slotBaseZ(true, call.deckTiers) + 1 - KEEL - 1)}" rx=".8" fill="none" stroke="#e69f00" stroke-width=".35" opacity=".7"/>`);
    });
    // #116: mooring lines while she is made fast (head and stern lines to the quay's bollards), the gangway by the bridge.
    const fast = call.status === 'alongside' || call.status === 'working' || call.status === 'finishing';
    if (fast) {
      const ln = (sx: number, qx: number) => `<path d="M${f1(sx)} ${z(2.4)}Q${f1((sx + qx) / 2)} ${z(0.2)} ${f1(qx)} ${z(0.9)}" stroke="#c9b48a" stroke-width=".22" fill="none"/><rect x="${f1(qx - 0.5)}" y="${z(1.5)}" width="1" height=".9" rx=".2" fill="#6b7782"/>`;
      o.push(ln(x0 + 4, x0 - 3) + ln(x0 + 9, x0 - 1) + ln(x1 - 2, x1 + 4) + ln(x1 - 6, x1 + 2));
      const gx = Math.min(bridge, x1 - 12) - 3;
      o.push(`<path d="M${f1(gx)} ${z(2.6)}L${f1(gx - 5)} ${z(0.5)}" stroke="#a9b7c2" stroke-width=".35"/>`);
    }
    // Bridge and funnel aft.
    const ax = Math.min(bridge, x1 - 12);
    o.push(`<rect x="${f1(ax)}" y="${z(14)}" width="9" height="11.4" rx=".5" fill="#d9dee2"/><rect x="${f1(ax - 1.2)}" y="${z(15.6)}" width="11.4" height="1.8" rx=".4" fill="#c3cad0"/>`);
    for (let r = 0; r < 3; r++) o.push(`<rect x="${f1(ax + 1.2)}" y="${z(12.4 - r * 3)}" width="6.6" height=".7" fill="#4b5863"/>`);
    o.push(`<rect x="${f1(ax + 6)}" y="${z(19)}" width="2.4" height="3.4" fill="#2a3540"/>`);
  }
  for (const s of sp) if (!s.landside) o.push(s.html);
  // The water over the hull's lower part: she floats. Away from the ship it is solid; over the hull only a tint, so
  // the cutaway's lower boxes still show.
  const hx0 = call && call.status !== 'gone' ? call.x : R, hx1 = call && call.status !== 'gone' ? call.x + call.loa : R;
  o.push(`<rect x="${L}" y="${z(WATER)}" width="${f1(hx0 - L)}" height="30" fill="#0f2433" opacity=".88"/><rect x="${f1(hx1)}" y="${z(WATER)}" width="${f1(R - hx1)}" height="30" fill="#0f2433" opacity=".88"/>`);
  if (hx1 > hx0) o.push(`<rect x="${f1(hx0)}" y="${z(WATER)}" width="${f1(hx1 - hx0)}" height="${f1(WATER - KEEL)}" fill="#0f2433" opacity=".28"/><rect x="${f1(hx0)}" y="${z(KEEL)}" width="${f1(hx1 - hx0)}" height="30" fill="#0f2433" opacity=".88"/>`);
  // The waterline and the waves stop at the hull, so they don't draw over the boxes in the cutaway.
  o.push(`<path d="M${L} ${z(WATER)}H${f1(hx0)}M${f1(hx1)} ${z(WATER)}H${R}" stroke="#2c5a78" stroke-width=".3"/>`);
  for (let k = 0; k < 2; k++) {
    const y = -WATER + 0.9 + k * 1.1, ph = sim.t / 9 + k; let d = '', pen = false;
    for (let x = L; x < R; x += 8) {
      const out = x + 8 <= hx0 || x >= hx1;
      if (out && !pen) d += `M${x} ${f1(y)}`;
      if (out) d += `q4 ${f1(Math.sin(ph + x / 13) * 0.4 - 0.4)} 8 0`;
      pen = out;
    }
    o.push(`<path d="${d}" stroke="#1f4560" stroke-width=".3" fill="none"/>`);
  }
  // #116: tugs on the water side while she comes in or leaves, pushing at her bow and stern.
  if (call && (call.status === 'approaching' || call.status === 'departing')) {
    for (const tx of [call.x + 10, call.x + call.loa - 22]) {
      o.push(`<path d="M${f1(tx)} ${z(WATER + 1.6)}H${f1(tx + 11)}L${f1(tx + 10)} ${z(WATER - 1.4)}H${f1(tx + 1.6)}Z" fill="#c0392b" stroke="#7d241b" stroke-width=".2"/>`);
      o.push(`<rect x="${f1(tx + 3)}" y="${z(WATER + 4)}" width="4.6" height="2.4" rx=".4" fill="#e4ebf0"/><rect x="${f1(tx + 3.6)}" y="${z(WATER + 3.5)}" width="3.4" height=".7" fill="#4b5863"/>`);
      o.push(`<rect x="${f1(tx + 0.4)}" y="${z(WATER + 2.2)}" width="10.2" height=".6" rx=".3" fill="#2a3540"/>`);
    }
  }
  // Cranes: legs on the quay, the girder, the machinery house, the trolley over the spreader, its name.
  for (const c of cranes) {
    const p = pose(c), tint = CRANE_TINT[c.id % CRANE_TINT.length], top = Z_CLEAR + 7;
    o.push(`<path d="M${f1(p.x - 9)} ${z(0.4)}L${f1(p.x - 7.5)} ${z(top)}M${f1(p.x + 9)} ${z(0.4)}L${f1(p.x + 7.5)} ${z(top)}" stroke="#e69f00" stroke-width="1.1" stroke-linecap="round"/>`);
    o.push(`<path d="M${f1(p.x - 7.8)} ${z(top - 6)}H${f1(p.x + 7.8)}" stroke="#b07a0a" stroke-width=".6"/>`);
    o.push(`<rect x="${f1(p.x - 11)}" y="${z(top + 2)}" width="22" height="2" rx=".4" fill="#e69f00"/><rect x="${f1(p.x - 4)}" y="${z(top + 4.4)}" width="8" height="2.4" rx=".4" fill="#c98a0c"/>`);
    o.push(`<rect x="${f1(p.x - 2.2)}" y="${z(top)}" width="4.4" height="1.2" fill="#f5c35c"/>`);
    o.push(`<text x="${f1(p.x)}" y="${z(top + 0.5)}" font-size="1.8" text-anchor="middle" fill="#1b1300" font-weight="800">${c.name}</text>`);
    o.push(`<rect x="${f1(p.x - 9.6)}" y="${z(1.2)}" width="19.2" height=".8" rx=".4" fill="${tint}" opacity=".9"/>`);
    if (c.waitReason && !c.load && call && call.status === 'working') o.push(`<circle cx="${f1(p.x + 10.5)}" cy="${z(top + 3)}" r="1.1" fill="#f0e442"/>`);
  }
  return o.join('');
}

/** One line for the card's header: each crane's bay and what it is doing. */
export function berthStatus(sim: Sim): string {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status === 'gone') return 'no ship alongside';
  if (call.status === 'approaching') return `${call.name} coming in`;
  if (call.status === 'departing') return `${call.name} sailing`;
  const cr = sim.cranes.filter((c) => c.berth === call.berth && c.seq.length);
  return cr.map((c) => {
    const wi = c.wi >= 0 ? sim.wis[c.wi] : undefined;
    const bay = wi ? String(call.bays[wi.bay]?.bayNo ?? '').padStart(2, '0') : '';
    const what = c.load === 'HATCH' ? 'hatch cover' : !wi ? (c.waitReason ? 'waiting' : 'idle') : wi.kind === 'DSCH' ? 'discharging' : wi.kind === 'LOAD' ? 'loading' : wi.kind.startsWith('HATCH') ? 'hatch cover' : 'restow';
    return `${c.name}${bay ? ` · bay ${bay}` : ''} · ${what}`;
  }).join('  ·  ') || call.status;
}
