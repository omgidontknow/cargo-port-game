import type { Vehicle } from './traffic';

export type Flow = 'IMP' | 'EXP' | 'TS';
export type WeightClass = 'L' | 'M' | 'H';

export type Loc =
  | { k: 'ship'; vessel: number; bay: number; row: number; tier: number; deck: boolean }
  | { k: 'yard'; bay: number; row: number; tier: number }
  | { k: 'tractor'; id: number }
  | { k: 'sts'; id: number }
  | { k: 'rs'; id: number }
  | { k: 'gone' };

export interface Container {
  id: string; // ISO 6346 with valid check digit
  iso: string; // size/type code, e.g. 42G1
  line: string;
  flow: Flow;
  grossKg: number;
  wclass: WeightClass;
  pod: string;
  /** Vessel call this box is to be loaded on (outbound), or -1. */
  outCall: number;
  loc: Loc;
  /** Bound to a load WI (picked for loading). */
  boundWi: number;
}

export type WiKind = 'DSCH' | 'LOAD' | 'HATCH_OFF' | 'HATCH_ON' | 'SHIFT';
export type WiStatus = 'PLANNED' | 'ASSIGNED' | 'ACTIVE' | 'DONE';

/** Work instruction: the atom of all work (docs/03 §2). */
export interface WI {
  id: number;
  kind: WiKind;
  call: number;
  seq: number; // position in the crane's sequence
  order: number; // global tractor-order number (-1 when no tractor is involved)
  bay: number; // vessel bay index
  row: number; // row index in the hold/deck row list
  tier: number;
  deck: boolean;
  container: string | null;
  category: WeightClass | null; // LOAD: weight class planned for the slot (pre-stow category)
  status: WiStatus;
  tractor: number;
  rs: number;
  from: string;
  to: string;
  tDone: number;
}

export interface VesselBay {
  bayNo: number; // even = 40' bay, e.g. 2 -> "02"
  dx: number; // centre x relative to ship origin
  hold: string[][]; // [rowIdx] bottom->top
  deck: string[][];
  hatch: 'closed' | 'crane' | 'apron';
}

export interface VesselCall {
  id: number;
  name: string;
  voyage: string;
  line: string;
  status: 'approaching' | 'alongside' | 'working' | 'finishing' | 'departing' | 'gone';
  x: number; // world x of ship origin (bow, west end)
  berthX: number;
  bays: VesselBay[];
  holdRows: number[]; // row numbers in index order (landside -> seaside)
  deckRows: number[];
  holdTiers: number;
  deckTiers: number;
  loa: number;
  beam: number;
  tAllFast: number;
  tFirstMove: number;
  tLastMove: number;
  tDeparted: number;
  moves: number;
  statusSince: number;
}

export type TractorLeg =
  | 'idle' | 'toPool' | 'inPool' | 'toPickup' | 'atPickup' | 'toCrane' | 'atCrane' | 'toDrop' | 'atDrop';

export interface Tractor {
  id: number;
  name: string;
  veh: Vehicle;
  load: string | null;
  wi: number; // current WI or -1
  leg: TractorLeg;
  stand: number; // booked stand (pool / pickup / drop) or -1
  /** Box id of the decision point this tractor already decided at (avoid re-deciding). */
  decided: number;
  legSince: number;
  waitReason: string | null;
}

export interface LogEvent { t: number; kind: string; msg: string }
