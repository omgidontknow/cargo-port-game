import type { VesselBay, VesselCall, WI, WeightClass } from './types';

/**
 * Ship geometry (domain §6.2, REAL notation): bay-row-tier "BBRRTT".
 * 40' bays have even numbers; rows numbered out from the centreline (00), odd = starboard, even = port;
 * hold tiers 02,04,...; deck tiers 82,84,...
 * The ship lies port side alongside, so even rows are nearest the quay.
 */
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

export function emptyBays(): VesselBay[] {
  return VESSEL_CLASS.bayNos.map((bayNo, i) => ({
    bayNo,
    dx: VESSEL_CLASS.bayDx0 + i * VESSEL_CLASS.bayPitch,
    hold: VESSEL_CLASS.holdRows.map(() => []),
    deck: VESSEL_CLASS.deckRows.map(() => []),
    hatch: 'closed',
  }));
}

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
export function bayWorkSequence(call: VesselCall, bay: number, loads: LoadSlot[]): Omit<WI, 'id' | 'seq' | 'order' | 'call'>[] {
  const b = call.bays[bay];
  const out: Omit<WI, 'id' | 'seq' | 'order' | 'call'>[] = [];
  const base = { status: 'PLANNED' as const, tractor: -1, rs: -1, from: '', to: '', tDone: -1, category: null };
  const dsch = (section: string[][], deck: boolean) => {
    const maxH = Math.max(0, ...section.map((s) => s.length));
    for (let t = maxH - 1; t >= 0; t--) for (let r = 0; r < section.length; r++) {
      if (section[r].length > t) out.push({ ...base, kind: 'DSCH', bay, row: r, tier: t, deck, container: section[r][t] });
    }
  };
  const holdLoads = loads.filter((l) => l.bay === bay && !l.deck);
  const deckLoads = loads.filter((l) => l.bay === bay && l.deck);
  const holdWork = b.hold.some((s) => s.length > 0) || holdLoads.length > 0;
  dsch(b.deck, true);
  if (holdWork) out.push({ ...base, kind: 'HATCH_OFF', bay, row: -1, tier: -1, deck: true, container: null });
  dsch(b.hold, false);
  for (const l of holdLoads) out.push({ ...base, kind: 'LOAD', bay, row: l.row, tier: l.tier, deck: false, container: null, category: l.category });
  if (holdWork) out.push({ ...base, kind: 'HATCH_ON', bay, row: -1, tier: -1, deck: true, container: null });
  for (const l of deckLoads) out.push({ ...base, kind: 'LOAD', bay, row: l.row, tier: l.tier, deck: true, container: null, category: l.category });
  return out;
}
