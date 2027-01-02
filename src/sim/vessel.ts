import type { VesselBay, VesselCall, WI, WeightClass } from './types';

/**
 * Ship geometry (domain §6.2, REAL notation): bay-row-tier "BBRRTT".
 * Bay numbers (REAL): each 20' slot along the hull has an odd number (01, 03, 05 …); a 40' bay takes the even
 * number between the two 20' slots it covers (02 covers 01 and 03). A "position" is one 40'-long hatch section:
 * stowed either as one 40' bay (4p+2) or as two 20' bays (4p+1, 4p+3) under one shared hatch cover
 * (SIMPLIFIED: a position is all-20 or all-40, hold and deck alike).
 * Rows numbered out from the centreline (00), odd = starboard, even = port;
 * hold tiers 02,04,...; deck tiers 82,84,...
 * The ship lies port side alongside, so even rows are nearest the quay.
 */
/** A ship coming in or leaving keeps this far seaward of the berth line (m, centreline), clear of ships alongside (INVENTED, A-056). */
export const OUTER_TRACK = -40;

export const VESSEL_CLASS = {
  name: 'Feeder 500',
  loa: 132, // m
  beam: 22.5,
  bayNos: [2, 6, 10, 14, 18, 22, 26],
  bayDx0: 22, // first bay centre from bow (west end)
  bayPitch: 13.6,
  holdRows: [4, 2, 0, 1, 3], // landside -> seaside
  deckRows: [6, 4, 2, 0, 1, 3, 5],
  holdTiers: 3,
  deckTiers: 2,
  centreY: -14, // world y of ship centreline
  rowPitch: 2.5,
  holdBottomZ: -11.5, // m relative to quay level
  hatchTopZ: 2.2,
  tierH: 2.59,
};

export function rowY(rowNo: number): number {
  const k = Math.ceil(rowNo / 2) * VESSEL_CLASS.rowPitch;
  // even rows (port) towards the quay (larger y), odd rows (starboard) seawards
  return VESSEL_CLASS.centreY + (rowNo === 0 ? 0 : rowNo % 2 === 0 ? k : -k);
}

export function slotBaseZ(deck: boolean, tierIdx: number): number {
  return deck ? VESSEL_CLASS.hatchTopZ + tierIdx * VESSEL_CLASS.tierH : VESSEL_CLASS.holdBottomZ + tierIdx * VESSEL_CLASS.tierH;
}

export function pad2(n: number): string { return String(n).padStart(2, '0'); }

/** "BBRRTT" bay-plan position. */
export function bayPos(call: VesselCall, bay: number, row: number, tierIdx: number, deck: boolean): string {
  const b = call.bays[bay];
  const r = deck ? call.deckRows[row] : call.holdRows[row];
  const t = deck ? 82 + tierIdx * 2 : 2 + tierIdx * 2;
  return pad2(b.bayNo) + pad2(r) + pad2(t);
}

/**
 * Feeder 700 (INVENTED class, ~170 m, 10 positions): the same cross-section as Feeder 500 (SIMPLIFIED), longer.
 * Which positions carry 20' boxes is decided per call (seeded).
 */
export const FEEDER_700 = { name: 'Feeder 700', loa: 170, beam: 22.5, positions: 10 };
/**
 * Owner (2027-01-02): a smaller feeder for the yard series, fuller bays. About 100 m and 16 m beam, five 40' bays,
 * three rows and four tiers in the hold, five rows and three tiers on deck (~140 FEU). Proportions of a ~300 TEU
 * feeder (approximate, unverified; A-079).
 */
export const FEEDER_300 = { name: 'Feeder 300', loa: 100, beam: 16, bayNos: [2, 6, 10, 14, 18], holdRows: [2, 0, 1], deckRows: [4, 2, 0, 1, 3], holdTiers: 4, deckTiers: 3 };
export function smallBays(): VesselBay[] {
  return FEEDER_300.bayNos.map((bayNo, i) => ({
    bayNo, pos: i, size: 40 as const, dx: VESSEL_CLASS.bayDx0 + i * VESSEL_CLASS.bayPitch,
    hold: FEEDER_300.holdRows.map(() => []), deck: FEEDER_300.deckRows.map(() => []), hatch: 'closed' as const,
  }));
}
/** fillOrder on top of what each row already holds (`base`: boxes per row that stay on board): level by level. */
export function fillAbove(base: number[], tiers: number, count: number): { row: number; tier: number }[] {
  const out: { row: number; tier: number }[] = [];
  for (let t = 0; t < tiers && out.length < count; t++) for (let r = 0; r < base.length && out.length < count; r++) if (t >= base[r]) out.push({ row: r, tier: t });
  return out;
}

/** Feeder 500: seven positions, all 40' (bays 02, 06 … 26). */
export function emptyBays(): VesselBay[] {
  return VESSEL_CLASS.bayNos.map((bayNo, i) => ({
    bayNo, pos: i, size: 40 as const,
    dx: VESSEL_CLASS.bayDx0 + i * VESSEL_CLASS.bayPitch,
    hold: VESSEL_CLASS.holdRows.map(() => []),
    deck: VESSEL_CLASS.deckRows.map(() => []),
    hatch: 'closed' as const,
  }));
}

/** Bays for a ship whose positions are stowed 20' (true) or 40' (false), bow to stern. */
export function mixedBays(twenty: boolean[]): VesselBay[] {
  const out: VesselBay[] = [];
  const q = VESSEL_CLASS.bayPitch / 4; // a 20' bay sits a quarter pitch either side of the position centre
  twenty.forEach((is20, p) => {
    const dx = VESSEL_CLASS.bayDx0 + p * VESSEL_CLASS.bayPitch;
    const mk = (bayNo: number, size: 20 | 40, x: number): VesselBay => ({
      bayNo, pos: p, size, dx: x, hold: VESSEL_CLASS.holdRows.map(() => []), deck: VESSEL_CLASS.deckRows.map(() => []), hatch: 'closed',
    });
    if (is20) out.push(mk(4 * p + 1, 20, dx - q), mk(4 * p + 3, 20, dx + q));
    else out.push(mk(4 * p + 2, 40, dx));
  });
  return out;
}

/** Indexes of the bays in a position (one 40' bay, or two 20' bays). */
export function baysAt(call: VesselCall, pos: number): number[] {
  const out: number[] = [];
  call.bays.forEach((b, i) => { if (b.pos === pos) out.push(i); });
  return out;
}

/** Positions of a call, in bow-to-stern order. */
export function positions(call: VesselCall): number[] {
  return [...new Set(call.bays.map((b) => b.pos))];
}

/** Set the hatch cover state of a position (shared by both 20' bays). */
export function setHatch(call: VesselCall, pos: number, state: VesselBay['hatch']): void {
  for (const b of call.bays) if (b.pos === pos) b.hatch = state;
}

/** "01·03" for a 20' position, "02" for a 40' one. */
export function posLabel(call: VesselCall, pos: number): string {
  return baysAt(call, pos).map((i) => pad2(call.bays[i].bayNo)).join('·');
}

/** Container length in feet from its ISO 6346 size/type code (first character: 2 = 20', 4 = 40'). */
export function boxFeet(iso: string): 20 | 40 { return iso[0] === '2' ? 20 : 40; }

/** Half a box's length on the map, metres (20' = 6.06 m, 40' = 12.19 m). */
export function boxHalf(c?: { iso: string } | null): number { return c && boxFeet(c.iso) === 20 ? 3.03 : 6.1; }

/** Fill `count` boxes into a bay section bottom-up, tier by tier across rows. Returns positions in fill order. */
export function fillOrder(rows: number, tiers: number, count: number): { row: number; tier: number }[] {
  const out: { row: number; tier: number }[] = [];
  for (let t = 0; t < tiers && out.length < count; t++) for (let r = 0; r < rows && out.length < count; r++) out.push({ row: r, tier: t });
  return out;
}

export interface LoadSlot { bay: number; row: number; tier: number; deck: boolean; category: WeightClass }

/**
 * Crane work sequence for one bay (domain §6.3, REAL order, single crane):
 * discharge deck -> hatch cover off -> discharge hold -> load hold -> hatch cover on -> load deck.
 * Discharge goes top tier down across rows; load goes bottom tier up (SIMPLIFIED row order).
 */
/**
 * Crane work sequence for one position: as for a single bay, with both 20' bays of a position worked phase by
 * phase under their shared hatch cover (REAL: the hatch spans the 40' position). For a 40' position this is exactly
 * `bayWorkSequence`.
 */
export function positionWorkSequence(call: VesselCall, pos: number, loads: LoadSlot[], stays: (id: string) => boolean = () => false): Omit<WI, 'id' | 'seq' | 'order' | 'call' | 'crane'>[] {
  const bays = baysAt(call, pos);
  if (bays.length === 1) return bayWorkSequence(call, bays[0], loads, stays);
  const parts = bays.map((b) => bayWorkSequence(call, b, loads, stays));
  // Phases in order: deck discharge, hatch off, hold discharge, hold load, hatch on, deck load.
  const phase = (w: Omit<WI, 'id' | 'seq' | 'order' | 'call' | 'crane'>): number =>
    w.kind === 'DSCH' ? (w.deck ? 0 : 2) : w.kind === 'HATCH_OFF' ? 1 : w.kind === 'HATCH_ON' ? 4 : w.kind === 'LOAD' ? (w.deck ? 5 : 3) : 6;
  const out: Omit<WI, 'id' | 'seq' | 'order' | 'call' | 'crane'>[] = [];
  const hatchWork = parts.some((p) => p.some((w) => w.kind === 'HATCH_OFF'));
  for (let ph = 0; ph < 6; ph++) {
    if (ph === 1 || ph === 4) {
      // One cover for the position, lifted by the first bay's instruction.
      if (hatchWork) out.push({ ...(parts.flat().find((w) => phase(w) === ph) ?? { status: 'PLANNED', tractor: -1, rs: -1, from: '', to: '', tDone: -1, category: null, kind: ph === 1 ? 'HATCH_OFF' : 'HATCH_ON', row: -1, tier: -1, deck: true, container: null }), bay: bays[0] });
      continue;
    }
    for (const p of parts) for (const w of p) if (phase(w) === ph) out.push(w);
  }
  return out;
}

/** `stays`: a hold box that stays on board (a later port's, under hers: Feeder 300); it and all under it are left. */
export function bayWorkSequence(call: VesselCall, bay: number, loads: LoadSlot[], stays: (id: string) => boolean = () => false): Omit<WI, 'id' | 'seq' | 'order' | 'call' | 'crane'>[] {
  const b = call.bays[bay];
  const out: Omit<WI, 'id' | 'seq' | 'order' | 'call' | 'crane'>[] = [];
  const base = { status: 'PLANNED' as const, tractor: -1, rs: -1, from: '', to: '', tDone: -1, category: null };
  const dsch = (section: string[][], deck: boolean) => {
    const maxH = Math.max(0, ...section.map((s) => s.length));
    // The lowest tier discharged in each row: above the top box that stays (hold only).
    const low = section.map((s) => { if (deck) return 0; let k = 0; s.forEach((id, i) => { if (stays(id)) k = i + 1; }); return k; });
    for (let t = maxH - 1; t >= 0; t--) for (let r = 0; r < section.length; r++) {
      if (section[r].length > t && t >= low[r]) out.push({ ...base, kind: 'DSCH', bay, row: r, tier: t, deck, container: section[r][t] });
    }
  };
  const holdLoads = loads.filter((l) => l.bay === bay && !l.deck);
  const deckLoads = loads.filter((l) => l.bay === bay && l.deck);
  const holdWork = b.hold.some((s) => s.some((id) => !stays(id))) || holdLoads.length > 0;
  dsch(b.deck, true);
  if (holdWork) out.push({ ...base, kind: 'HATCH_OFF', bay, row: -1, tier: -1, deck: true, container: null });
  dsch(b.hold, false);
  for (const l of holdLoads) out.push({ ...base, kind: 'LOAD', bay, row: l.row, tier: l.tier, deck: false, container: null, category: l.category });
  if (holdWork) out.push({ ...base, kind: 'HATCH_ON', bay, row: -1, tier: -1, deck: true, container: null });
  for (const l of deckLoads) out.push({ ...base, kind: 'LOAD', bay, row: l.row, tier: l.tier, deck: true, container: null, category: l.category });
  return out;
}
