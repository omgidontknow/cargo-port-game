import type { CamConditions } from './gatecam';
import type { Vehicle } from './traffic';

export type Flow = 'IMP' | 'EXP' | 'TS';
export type WeightClass = 'L' | 'M' | 'H';

export type Loc =
  | { k: 'ship'; vessel: number; bay: number; row: number; tier: number; deck: boolean }
  | { k: 'yard'; bay: number; row: number; tier: number }
  | { k: 'tractor'; id: number }
  | { k: 'sts'; id: number }
  /** Landed on the quay apron under a crane (a restow via the quay): a stack at x, this tier up. */
  | { k: 'apron'; x: number; tier: number }
  | { k: 'rs'; id: number }
  | { k: 'truck'; id: number }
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
  /** Import release status (domain §8.3). Undefined = fully released. */
  holds?: { customs: boolean; line: boolean; terminal: boolean };
  /** Truck visit that will collect this box, or -1. */
  truckRef?: number;
  /** Booked collection (VBS): the truck's appointment window start, game s (A-032). Set when the slot is booked. */
  pickupSlot?: number;
  /** Seal number on the door (exports). */
  seal?: string;
  /** When and by whom the box was last put down in the yard ('you' = the player; 'before' = before the shift). */
  yIn?: { t: number; by: string };
}

/** Causal trace (pillars §6): a vehicle waited because its box was buried; the boxes dug off it and who put them there. */
export interface YardTrace {
  t: number; rs: number; box: string; client: string; tp: string; forCrane: boolean;
  /** The ship crane the tractor serves (forCrane only). */
  crane?: string;
  /** Seconds the vehicle stood at the transfer point before it got its box. */
  wait: number;
  bay: number; row: number;
  digs: { box: string; t: number; by: string }[];
}

/** RESTOW_OFF / RESTOW_ON: a box for a later port shifted via the quay (landed on the apron, then put back on board). */
export type WiKind = 'DSCH' | 'LOAD' | 'HATCH_OFF' | 'HATCH_ON' | 'RESTOW_OFF' | 'RESTOW_ON';
export type WiStatus = 'PLANNED' | 'ASSIGNED' | 'ACTIVE' | 'DONE';

/** Work instruction: the atom of all work (docs/03 §2). */
export interface WI {
  id: number;
  kind: WiKind;
  call: number;
  /** Crane whose queue this instruction is in (moves with its position when the split changes). */
  crane: number;
  seq: number; // position in the crane's sequence
  order: number; // tractor-order number within its crane's queue (-1 when no tractor is involved)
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
  /** Left behind (step C late box): the slot sails empty. */
  shortShipped?: boolean;
}

export interface VesselBay {
  bayNo: number; // even = 40' bay ("02"), odd = 20' bay ("01", "03")
  /** Position (40'-long hatch section) index, bow to stern; two 20' bays share a position and its hatch cover. */
  pos: number;
  size: 20 | 40;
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
  /** Seaward offset of her centreline while she comes in or leaves (0 alongside; negative = out to sea). */
  dy: number;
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
  /** Berth window: the last box by this sim time (-1 none). Clock time rounded up to 5 min. */
  deadline: number;
  /** #116: seconds her cranes waited for the yard (a TP, or the hand-over) while working her. */
  waitYard?: number;
  /** #116: the planner's radio call that she is going late has been made. */
  lateWarned?: boolean;
  /**
   * The visit (step D, D2): her berth, planned arrival (ETA), when she actually arrived off the port, when her lines
   * were let go, and when she should sail by (the berth window's end; -1 none). Before D2 a ship arrived straight at
   * her berth: arrived = approach start, no anchor wait.
   */
  berth: number;
  eta: number;
  tArrived: number;
  /** When she started in to her berth (anchor up, or straight from arrival). */
  tApproach: number;
  tLetGo: number;
  sailBy: number;
  /**
   * E1: tide-bound (sailBy is her tide's close; she can sail only inside its window). Her line's rule: sail short if
   * every import is off and no more than `rule` exports are left. Tides missed, exports left behind, and the deadline
   * the line last decided at.
   */
  tide?: { rule: number; misses: number; short: number; decided: number };
}

export type TractorLeg =
  | 'idle' | 'toPool' | 'inPool' | 'toPickup' | 'atPickup' | 'toCrane' | 'atCrane' | 'toDrop' | 'atDrop'
  | 'toQueue' | 'inQueue' // laden from the crane with no transfer point yet, or empty for a load (YARD_RULES §P): the yard queue bays
  | 'toYard'; // empty, sent to get a box (YARD_RULES §P); box and transfer point are chosen at the yard

export interface Tractor {
  id: number;
  name: string;
  /** The berth whose fleet it is in (D3: one fleet per berth, on the shared roads). */
  berth: number;
  /** D5: going with a crane handed to this berth: it joins that fleet once its trip in hand is done (-1/undefined: no). */
  follow?: number;
  veh: Vehicle;
  load: string | null;
  wi: number; // current WI or -1
  leg: TractorLeg;
  stand: number; // booked stand (pool / pickup / drop) or -1
  /** Box id of the decision point this tractor already decided at (avoid re-deciding). */
  decided: number;
  legSince: number;
  waitReason: string | null;
  /** Fixed tractors: the crane this tractor is dedicated to (-1: pooled). */
  fixedTo: number;
}

export interface LogEvent { t: number; kind: string; msg: string }

// ---------------------------------------------------------------- landside (Phase 1)
export type TruckKind = 'DROP' | 'PICK';
/** What is wrong with a gate transaction (one issue per truck visit). */
export type GateCase =
  | 'CLEAN' | 'OCR_MISREAD' | 'SEAL_MISMATCH' | 'NO_BOOKING' | 'NO_VGM' | 'NO_APPOINTMENT'
  | 'CUSTOMS_HOLD' | 'LINE_HOLD' | 'TERMINAL_HOLD' | 'NOT_AVAILABLE';
export type GateAction = 'ADMIT' | 'TROUBLE' | 'REFUSE';
export type GateReason = 'SEAL' | 'NO_BOOKING' | 'NO_VGM' | 'TERMINAL_HOLD' | 'CUSTOMS_HOLD' | 'LINE_HOLD' | 'NO_APPOINTMENT' | 'NOT_AVAILABLE';
export type TruckState =
  | 'outside' | 'toGateLine' | 'atGateLine' | 'toGate' | 'atGate' | 'waitTrouble' | 'toTrouble' | 'atTrouble'
  | 'waitHold' | 'toHold' | 'atHold' | 'toTP' | 'atTP' | 'toOutGate' | 'atOutGate' | 'leaving' | 'gone';

export interface TruckDocs {
  containerNo: string; // number on the pickup order / delivery documents (the true box number)
  booking: string | null; // export booking (COPARN) or import release / pickup reference
  line: string;
  pod: string;
  vessel: string;
  sealDoc: string | null; // seal on the documents (exports)
  sealOnDoor: string | null; // seal the camera / clerk sees on the door
  vgmKg: number | null;
  slot: string | null; // VBS appointment window, e.g. "02:00-03:00"
}

/** What the clerk's card showed at the moment of a decision (for the review pop-up). Data only. */
export interface GateShown {
  plate: string; haulier: string; kind: TruckKind; gcase: GateCase;
  box: string; // the real number (what the door camera image shows)
  docs: TruckDocs;
  ocrRead: string | null; ocrFixed: boolean; ocrTyped?: boolean; // DROP only
  inYard: boolean; pos: string; holds: { customs: boolean; line: boolean; terminal: boolean } | null; // PICK only
  iso: string; // size/type code painted on the box (and read by the OCR portal)
  cam?: CamConditions; // what the gate camera saw (drives the photo and any misread; A-028)
}

export interface GateDecision {
  action: GateAction; reason: GateReason | null; by: 'player' | 'auto'; t: number;
  correct: boolean; verdict: string; expected: string;
  shown: GateShown;
  kind: 'ok' | 'wrongAdmit' | 'wrongRefuse' | 'needlessTicket' | 'wrongReason' | 'inventory' | 'slowButSafe';
}

export interface Truck {
  id: number; // vehicle id (>= 1000)
  plate: string;
  haulier: string;
  kind: TruckKind;
  box: string; // carried (DROP) or to collect (PICK)
  gcase: GateCase;
  docs: TruckDocs;
  ocr: { read: string; fixed: boolean; typed?: boolean; /** the camera misread it on arrival */ wasMisread?: boolean } | null; // DROP only: OCR read of the box on the chassis (typed = the clerk keyed it in)
  cam: CamConditions; // gate camera conditions (A-028)
  state: TruckState;
  stateSince: number;
  veh: Vehicle | null;
  stand: number;
  load: string | null;
  tArrive: number; tGate: number; tDecision: number; tTP: number; tOut: number;
  decision: GateDecision | null;
  trouble: { until: number; dur: number; outcome: 'ADMIT' | 'REFUSE' } | null; // until = Infinity until it reaches a bay
  autoAt: number;
  refused: boolean;
  dryRun: boolean;
  served: boolean;
  waitReason: string | null;
  /** #107: called forward from the holding area by the player (goes to the next free TP, whatever the rule). */
  called?: boolean;
}
