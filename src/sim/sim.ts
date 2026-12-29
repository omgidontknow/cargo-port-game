import EQ from '../data/equipment.json';
import { newLedger, type Ledger } from './ledger';
import { fnv1a, Rng } from './rng';
import { makeContainerNumber } from './iso6346';
import { buildLayout, Layout } from './layout';
import { COLDHARBOUR, TERMINALS } from './terminal';
import { Traffic } from './traffic';
import { Program } from './program';
import { YardBlock } from './yard';
import { StdTimes } from './quay/stdtimes';
import { CHECK_EVERY, hhmm, supervise, SplitWhy } from './quay/supervisor';
import { answerCard, cardsTick, type Card } from './quay/cards';
import { bayPos, baysAt, boxFeet, emptyBays, FEEDER_700, fillOrder, LoadSlot, mixedBays, positions, posLabel, positionWorkSequence, VESSEL_CLASS, OUTER_TRACK } from './vessel';
import type { Container, GateAction, GateCase, GateReason, LogEvent, Tractor, Truck, VesselCall, WeightClass, WI, YardTrace } from './types';
import { Landside, TRUCK_ID0 } from './landside';
import { blockedBoxes } from './stint';
import type { Scenario, ShipVisit } from './scenarios';
import { Radio } from './radio';
import { canWork, type RailConfig, type RailMove, type RailOrder } from './quay/rail';
import { V, DT, RAIL_CFG, Z_CLEAR, RS_CARRY_Z, CRANE_GAP, REFORECAST_EVERY, distribute, DUE_SOON_COST } from './systems/constants';
import { ShipPlanSystem } from './systems/shipPlan';
import { CraneSystem } from './systems/cranes';
import { TractorSystem } from './systems/tractors';
import { TransferSystem } from './systems/transfer';
import { ReachStackerSystem } from './systems/reachStackers';
import { tideDeadline } from './quay/tide';
import { handBackCards } from './quay/cards';
import { managerTick, newMgr, type MgrState } from './quay/manager';
import { taken, callOut, freeGangs, GANG_WALK, GangPool, moveGang, poolTick, startPool } from './quay/gangs';
export { RELEASED, queueRoomNeeded, TRACTOR_LENGTH, RAIL_CFG, YARD_WAIT, YARD_QUEUE_CAP, CRANE_GAP, REFORECAST_EVERY, RAIL_MIN, RAIL_MAX, PORTAL_HALF } from './systems/constants';

export type Spot = { bay: number; row: number };

export type RsOrder =
  | { k: 'take'; stand: number; to: Spot } // lift the box off the vehicle at a transfer point, land it on a stack
  | { k: 'give'; from: Spot; stand: number } // top box of a stack onto the vehicle at a transfer point
  | { k: 'shift'; from: Spot; to: Spot; for?: number }; // move a top box to another stack (rehandle / housekeeping); `for`: the TP whose box it digs out (#88)

export type Command =
  | { type: 'RS_ORDER'; rs: number; order: RsOrder }
  | { type: 'RS_CANCEL'; rs: number; index?: number } // drop a queued order (by position; without: the last one)
  | { type: 'RS_MOVE'; rs: number; index: number; by: number } // move a queued order up (-1) or down (+1) the queue
  | { type: 'RS_PLACE'; rs: number; index: number; to: number; at: number } // #87: queued order to place `at` in machine `to`'s queue (itself: a reorder)
  /** FIX with `value`: the clerk types the number from the image (C3). Without: corrected for you (bots, old saves). */
  | { type: 'GATE'; truck: number; action: GateAction | 'FIX'; reason?: GateReason; value?: string }
  /** Dev/testing: send trucks now, optionally with a given problem. A command, so replays stay deterministic. */
  | { type: 'DEV_TRUCKS'; n: number; gcase?: GateCase; misread?: boolean }
  /** Dev/testing (step A): break a crane down after its current move, for `minutes` (truth; the engineer guesses). */
  | { type: 'DEV_BREAK'; crane: number; minutes: number }
  /** Dev/testing: a parked crane joins the ship now (takes positions from its neighbours). */
  | { type: 'DEV_CALL_CRANE'; crane: number }
  /** Dev/testing: hand a whole, untouched bay position to a neighbouring crane. */
  | { type: 'DEV_MOVE_POS'; pos: number; crane: number }
  /**
   * Player (step B, B7): drag a bay position to a crane's lane (its own, to reorder, or another's). `at`: where in that
   * crane's bays left it goes (0 = first; omitted = in place west to east). The split becomes yours.
   */
  | { type: 'MOVE_POS'; pos: number; crane: number; at?: number }
  /** Player: hand the split back to the berth supervisor. */
  | { type: 'SPLIT_AUTO'; berth?: number }
  /**
   * Player (Act I · 4): the crane split before work starts. `groups[c]` = the bay positions crane c works, in order.
   * Every worked position exactly once. Can be re-sent until work starts; after that the lanes change it.
   */
  | { type: 'PLAN_SPLIT'; groups: number[][] }
  /** Dev/testing: berth supervisor on (step B) or off (step A's even split, no re-splits). */
  | { type: 'DEV_SUPERVISOR'; on: boolean }
  /** Tractor dispatch: pooled (favour one crane, or -1 for the long crane) or fixed (numbers per crane, or even). */
  | { type: 'TRACTOR_MODE'; mode: 'pooled' | 'fixed'; favour?: number; sizes?: number[]; berth?: number }
  /** Player (step C, C1): feed this crane first (pooled tractors: TR3 (b)'s favoured crane); -1: the long crane, as by default. */
  | { type: 'FEED_FIRST'; crane: number; berth?: number }
  /**
   * Player (step C, C1): call a parked crane (its gang) to the ship now; it takes bays from its neighbours. A crane of
   * the next berth (D3): handed over now, or with `when: 'free'` once it has no bays left there (BACKLOG #79).
   */
  | { type: 'CALL_CRANE'; crane: number; when?: 'free'; to?: number }
  /** Player (BACKLOG #79): the bays, in work order, for a crane of the next berth once it comes over ([]: none). */
  | { type: 'PLAN_INCOMING'; crane: number; pos: number[]; to?: number }
  /** Player (BACKLOG #79): take back a "when free" call that hasn't gone yet. */
  | { type: 'CANCEL_CALL'; crane: number; to?: number }
  /** Player (step C, C1): stand a crane's gang down. Only once the crane has no bays left; it parks. */
  | { type: 'RELEASE_CRANE'; crane: number; to?: number }
  /** Dev/testing (D3): hand a crane over to another berth (the scenarios' hand-overs use the same rule). */
  | { type: 'DEV_HAND_CRANE'; crane: number; to: number }
  /** Player (step C, C2): answer a supervisor's call (a card) with one of its options. */
  | { type: 'ANSWER_CARD'; id: number; option: string }
  /** Dev/testing: supervisor's calls (cards) on or off. */
  | { type: 'DEV_CARDS'; on: boolean }
  /** E0, the shift manager: send one crane's gang to another (any berth); it finishes its bay in hand first. */
  | { type: 'GANG_MOVE'; from: number; to: number }
  /** E0, the shift manager: call out an overtime gang for this crane. */
  | { type: 'GANG_CALLOUT'; target: number }
  /** E2, the shift manager: hand a crane to the next berth (the end crane facing it; it finishes its bay in hand). */
  | { type: 'HAND_CRANE'; crane: number; to: number }
  /** E2, the shift manager: lend n tractors from one berth's fleet to the other's (each goes once its trip is done). */
  | { type: 'LEND_TRACTORS'; from: number; to: number; n: number }
  /** E2, the shift manager: take over a berth from its supervisor (its calls and split come to you), or hand it back. */
  | { type: 'STEP_IN'; berth: number }
  | { type: 'HAND_BACK'; berth: number };

export type Client = { kind: 'tractor'; t: Tractor; stand: number } | { kind: 'truck'; k: Truck; stand: number };
export { TRUCK_ID0 };

export interface Crane {
  id: number; name: string;
  /** The berth it works (D0); it changes at a hand-over (D3). */
  berth: number;
  /** D3: handed over to this berth, leaving once its bay in hand is done (-1: staying). */
  handTo?: number;
  /** D3: on its way from another berth, boom up, till it starts its first job here. */
  transit?: boolean;
  /**
   * BACKLOG #79: bays (positions, in work order) the controller of berth `planTo` has planned for this crane before it
   * comes over; they become its plan when it joins that berth's ship (those still untouched).
   */
  planned?: number[];
  planTo?: number;
  /** D5: handed over with no bays yet: where it gantries to, out of the old berth's way (its side of the line between berths). */
  parkTo?: number;
  /** E0: its gang leaves once its bay in hand is done: for this crane (-2: stood down; -1 or unset: staying). */
  gangTo?: number;
  /** D5: its program is that drive (its end is no job done). */
  toPark?: boolean;
  x: number; trolleyY: number; hoistZ: number;
  load: string | null; // container id, 'HATCH' or null
  hatchBay: number;
  program: Program | null;
  wi: number;
  waitReason: string | null;
  /** Work queue: work-instruction ids in order (its bay positions, west to east). */
  seq: number[];
  seqIdx: number;
  /** The lane this crane's tractors stop in (STS1: the service lane) and its y. */
  lane: number;
  laneY: number;
  /** Strict tractor order, per crane: last order released from the holding area, and last past its exit. */
  releasedThrough: number;
  passedThrough: number;
  nextOrder: number;
  /** First order number of this call (orders of untouched instructions are renumbered from here when bays move). */
  orderBase: number;
  /** Working the current ship (a crane joining later stays parked until then). */
  active: boolean;
  /** Sim time this crane joins the current ship (-1: not pending). */
  joinAt: number;
  /** Rail: where the crane has reserved to go (its destination while gantrying, else its x). */
  target: number;
  /** Breakdown: down until (truth, sim time; -1 running), the engineer's guess, and minutes still to come. */
  downUntil: number;
  /** This move's box has been taken (lifted from the ship, or locked on from the tractor): the move must finish. */
  handled?: boolean;
  downGuess: number;
  breakPending: number;
  /** Gantrying out of another crane's way (no work instruction). */
  yielding: boolean;
  /** Gantrying to a bay the lashers hold, to stand by there (C6); no job started. */
  toHold?: boolean;
  /** Gantrying to its first bay before the ship is in (pre-positioning, booms up), to this x; no job started. */
  toPre?: number;
  /** Waiting on another crane along the rail: who, the stretch needed, since when. */
  railWait: { by: number; lo: number; hi: number; since: number } | null;
  /** Where a crane moving aside is going (rail order, RR6). */
  yieldTo: number;
  /** Setting off behind this neighbour (RR8), or -1: it never closes inside the gap. */
  convoy: number;
  /** Rail request time T (RAIL_RULES RR3), carried between ticks; null: no request. */
  railT: number | null;
  /** The position it was Working at the last rail decision ("lo|hi"), for fix 4's `started`. */
  railPos: string | null;
  /** The gantry move in progress, as the rail rules know it (null: not moving). */
  railMove: RailMove | null;
  /** When the current work instruction's program started (for the planner's standard times). */
  wiStart: number;
  /** Seconds of that program spent waiting (tractors, yard, rail): the rest is the crane's own cycle. */
  wiWait: number;
  /** Seconds of the move in hand spent waiting for a neighbour on the rail (not part of a move's standard time). */
  wiRail: number;
  stats: { moves: number; tFirst: number; tLast: number; waitTractor: number; waitYard: number; waitRail: number; down: number; gang: number; gangIdle: number; shifts: number; overtime: number };
  /** The shift its gang was last paid for (shiftIndex), or null. */
  gangShift: number | null;
  /** Overtime (C2, A-046): its gang works on past the shift change until then (sim time; -1: none). */
  overtimeUntil: number;
}

export interface RS {
  id: number; name: string; zone: number;
  x: number; z: number; xmin: number; xmax: number;
  load: string | null;
  program: Program | null;
  job: { kind: 'DROP' | 'PICK' | 'DIG'; wi: number; label: string } | null;
  reachRow: number; // row being worked (for drawing)
  /** Player-driven (yard stint): works its order queue instead of choosing jobs itself. */
  manual: boolean;
  orders: RsOrder[];
  current: RsOrder | null;
  lastError: string | null;
  idle: number;
  stats: { takes: number; gives: number; shifts: number; inWay?: number };
  /** Progress of the current order: 0 nothing changed yet, 1 box lifted, 2 box landed. */
  phase: number;
  /** #88 shared zone (YARD_RULES YM2): the aisle spot (x) this machine holds: where it is, or where it is driving to. */
  claim?: number;
  /** #88: the spot it is waiting to drive to (null: not waiting for room). */
  want?: number | null;
  /** #88: turned towards a stack or vehicle (lifting): nothing may drive past it. */
  work?: boolean;
  /** 0 lengthwise in the aisle (driving) .. 1 turned to the stacks (working); eased (for drawing and spacing). */
  turn?: number;
  /** Which way it turns to work: to the stacks (true) or to a vehicle at a TP (drawing only). */
  faceStack?: boolean;
  /** #88: sideways offset in the aisle (m) while passing the other machine. */
  lat?: number;
  /** #88: the stretch of aisle it is driving along now. */
  path?: [number, number] | null;
  /** #88: when it started waiting for room (who steps aside), and the spot it is stepping aside to. */
  wantSince?: number;
  side?: number | null;
  /** #88: why its next order is held (the other machine is on that stack or job). */
  hold?: string | null;
}

/** Why a ship crane stood still (C5). */
export type WaitCause = 'tractor' | 'yard' | 'rail' | 'down' | 'lashing';

export interface Kpi {
  craneMovesTotal: number;
  hatchMoves: number;
  craneWaitTractor: number;
  craneWaitYard: number;
  /** Seconds a crane waited for another crane to clear the rail (step A). */
  craneWaitRail: number;
  /** Seconds of crane breakdown. */
  craneDown: number;
  rehandles: number;
  rsProductive: number;
  rsBusy: number;
  callsCompleted: number;
  lastCallGcr: number;
  departedBoxes: number;
  createdBoxes: number;
  /** Seconds a vehicle stood ready at a transfer point waiting for the reach stacker, per yard zone. */
  tpWait: number[];
  /** Crane gang seconds paid (a crane working a ship, from its start or call until its release or the last box), and of those, seconds with no bays left (step C, C1). */
  gang: number;
  gangIdle: number;
  /** Gang shifts paid: a crane on the ship at any time in a shift needs a gang for that whole shift (REAL, domain §labour). */
  gangShifts: number;
  /** Export boxes short-shipped (left behind; step C late box). */
  shortShipped: number;
  /** Restow moves (via the quay: off and back on count one each). */
  restows: number;
  /** Crane time stood by for a lashing hold (s). */
  craneWaitLash: number;
  /** Gang overtime worked (s; paid at OVERTIME_RATE). */
  overtime: number;
}

/** Snapshot taken when the player takes over, so the debrief counts only the stint. */
export interface StintSnap { t: number; kpi: Kpi; rsStats: RS['stats'][]; rsIdle: number[]; blocked: number[] }

export interface PendingCall { id: number; arriveAt: number }
/** A berth (D0): its ship (an index into calls; -1 none), the cranes working it (west to east), its next arrival. */
/** A berth's supervisor and plan state (D3: one per berth; the Sim's fields of the same names read the current berth's). */
export interface BerthSup {
  favour: number; splitDue: { why: SplitWhy; crane: number; viaCard?: boolean }[]; lateAt: number; lashAt: number; lastSplitT: number;
  nextSplitCheck: number; splitOverride: boolean; splitSent: boolean; workFrom: number; planNagAt: number; tractorMode: 'pooled' | 'fixed';
  splits: { t: number; why: SplitWhy; what: string }[]; fixedPlan: number[] | null; nextCardCheck: number;
}
export const newBerthSup = (): BerthSup => ({ favour: -1, splitDue: [], lateAt: -1, lashAt: -1, lastSplitT: -Infinity, nextSplitCheck: 0, splitOverride: false,
  splitSent: false, workFrom: -1, planNagAt: -1, tractorMode: 'pooled', splits: [], fixedPlan: null, nextCardCheck: 0 });
export interface Berth { id: number; name: string; call: number; cranes: Crane[]; pending: PendingCall | null; berthX: number; sup: BerthSup }

/** Sim's systems (src/sim/systems): their methods are Sim's own, written in separate files. */
export interface Sim extends ShipPlanSystem, CraneSystem, TractorSystem, TransferSystem, ReachStackerSystem {}

export class Sim {
  t = 0;
  tick = 0;
  readonly rng: Rng;
  rngGen: Rng;
  rngOps: Rng;
  layout: Layout;
  traffic: Traffic;
  yard: YardBlock;
  containers = new Map<string, Container>();
  calls: VesselCall[] = [];
  /**
   * Step D (D0): the berths along the quay, each with at most one ship (its call; -1 none). Every scenario has one
   * today; step D adds a second. A crane belongs to one berth at a time (`Crane.berth`).
   */
  berths: Berth[] = [];
  /** The rail rules' settings for this terminal's rail (RAIL_CFG with its ends). */
  railCfg: RailConfig;
  /** The ship at your berth (berth 1): the quay seat's ship, the one the Acts, the lanes and the calls are about. */
  /**
   * D3: the berth the sim is working on right now. The supervisor, the forecast and the calls run once per berth with
   * this set (see inBerth); everywhere else, and for the views, it is 0: the player's berth.
   */
  cur = 0;
  /** Run fn with `cur` set to berth b, and put it back after. */
  inBerth<T>(b: number, fn: () => T): T { const was = this.cur; this.cur = b; try { return fn(); } finally { this.cur = was; } }
  get activeCall(): number { return this.berths[this.cur].call; }
  set activeCall(v: number) { this.berths[this.cur].call = v; }
  /** The ship a crane is working: its berth's, if any. */
  /** The cranes working your berth's ship (berth 1): the split, the forecast's split and the calls are about them. */
  get quayCranes(): Crane[] { return this.berths[this.cur].cranes; }
  callOf(cr: Crane): VesselCall | undefined { return this.calls[this.berths[cr.berth].call]; }
  wis: WI[] = [];
  /** STS cranes on the rail, west to east (STS1 = 0). They never pass each other. */
  cranes: Crane[] = [];
  /** STS1 (one-crane code paths and views). */
  get crane(): Crane { return this.cranes[0]; }
  /** STS1's work queue (one-crane views). */
  get craneSeq(): number[] { return this.cranes[0].seq; }
  get seqIdx(): number { return this.cranes[0].seqIdx; }
  /** Tractor dispatch (A4): pooled with a favoured crane (-1: the long crane), or fixed to cranes. */
  get tractorMode(): 'pooled' | 'fixed' { return this.berths[this.cur].sup.tractorMode; }
  set tractorMode(v: 'pooled' | 'fixed') { this.berths[this.cur].sup.tractorMode = v; }
  get favour(): number { return this.berths[this.cur].sup.favour; }
  set favour(v: number) { this.berths[this.cur].sup.favour = v; }
  /** Berth supervisor on (step B: splits by expected time and re-splits on events) or off (step A's even split). */
  /** The player's berth may switch its supervisor off (dev); berth 2's NPC supervisor is always on (D3). */
  private supervisorOn = true;
  get supervisor(): boolean { return this.cur === 0 ? this.supervisorOn : true; }
  set supervisor(v: boolean) { this.supervisorOn = v; }
  /** Events for the supervisor to look at this tick (a crane down, repaired, joining). */
  get splitDue(): { why: SplitWhy; crane: number; viaCard?: boolean }[] { return this.berths[this.cur].sup.splitDue; }
  set splitDue(v: { why: SplitWhy; crane: number; viaCard?: boolean }[]) { this.berths[this.cur].sup.splitDue = v; }
  /** The supervisor's calls (step C, C2): on, the cards raised so far, keys already raised, next look. */
  /** Calls come to the player only, at berth 1; berth 2's supervisor takes its defaults without asking (D3). */
  private cardsOnAll = false;
  get cardsOn(): boolean { return this.yours(this.cur) && this.cardsOnAll; }
  get cardsAll(): boolean { return this.cardsOnAll; }
  set cardsOn(v: boolean) { this.cardsOnAll = v; }
  cards: Card[] = [];
  cardKeys = new Set<string>();
  get nextCardCheck(): number { return this.berths[this.cur].sup.nextCardCheck; }
  set nextCardCheck(v: number) { this.berths[this.cur].sup.nextCardCheck = v; }
  /** E2: the shift manager's seat (scenario.seat), and the berths you have stepped in at. */
  manager = false;
  /** E2: the shift manager's (NPC or your calls') own state. */
  mgr: MgrState = newMgr();
  steppedIn = new Set<number>();
  /** Berth b is run by you (its calls, split and cranes): the controller's berth 1, or one the manager stepped in at. */
  yours(b: number): boolean { return this.manager ? this.steppedIn.has(b) : b === 0; }
  /** Since when each crane has had no tractors while they all queue for stopped cranes (-1: not now). */
  starvedSince: number[] = [];
  /** The late box (scenario lateBox): when it is due to be held, and the load held back until when. */
  get lateAt(): number { return this.berths[this.cur].sup.lateAt; }
  set lateAt(v: number) { this.berths[this.cur].sup.lateAt = v; }
  get lashAt(): number { return this.berths[this.cur].sup.lashAt; }
  set lashAt(v: number) { this.berths[this.cur].sup.lashAt = v; }
  lashNext = 0;
  lateBox: { wi: number; until: number } | null = null;
  /** The restow surprise (scenario restow): the bay, its boxes for a later port, whether the lashers have reported it,
   *  the boxes landed on the apron (bottom first), and its instructions once known. */
  restowNext = 0;
  /**
   * Where the ship cranes' time went (C5, debrief causal trace): each stretch a crane stood waiting, by bay position
   * and cause. Reporting only: nothing reads it back into the sim.
   */
  waitSegs: { crane: number; pos: number; cause: WaitCause; start: number; end: number; call?: number }[] = [];
  /**
   * The lashing hold (scenario lashHold): the position, when it is found, the truth (until) and the lashers' guess
   * (like an engineer's, A-052), and how long a crane stood waiting for it.
   */
  lashHold: { pos: number; minutes: number; found: number; until: number; guess: number; waited: number; lifted: boolean } | null = null;
  restow: { pos: number; bay: number; boxes: string[]; revealed: boolean; apron: string[]; x: number; wis: number[]; card: boolean } | null = null;
  /** Random breakdowns' own stream (scenario randomBreaks), or null. */
  rngBreaks: Rng | null = null;
  /** Random breakdowns so far (for tests and the debrief). */
  randomBreakCount = 0;
  /** Last re-split, and the next drift check (sim time). */
  get lastSplitT(): number { return this.berths[this.cur].sup.lastSplitT; }
  set lastSplitT(v: number) { this.berths[this.cur].sup.lastSplitT = v; }
  get nextSplitCheck(): number { return this.berths[this.cur].sup.nextSplitCheck; }
  set nextSplitCheck(v: number) { this.berths[this.cur].sup.nextSplitCheck = v; }
  /** The player has the split (step B, B7): the supervisor suggests instead of moving bays. */
  get splitOverride(): boolean { return this.berths[this.cur].sup.splitOverride; }
  set splitOverride(v: boolean) { this.berths[this.cur].sup.splitOverride = v; }
  /** The controller plans the split (scenario.playerSplit): the plan sent yet, and when work can start (lashers done). */
  get splitSent(): boolean { return this.berths[this.cur].sup.splitSent; }
  set splitSent(v: boolean) { this.berths[this.cur].sup.splitSent = v; }
  get workFrom(): number { return this.berths[this.cur].sup.workFrom; }
  set workFrom(v: number) { this.berths[this.cur].sup.workFrom = v; }
  get playerSplit(): boolean { return this.cur === 0 && !!this.scenario.playerSplit; }
  /** A crane finishing another ship at berth 2 before it joins ours (scenario craneJoins[].busy): when she'd be
   *  done, and how much later she finishes because it was pulled off her early (s). */
  /**
   * Act I · 5 (BACKLOG #69): a crane in planned maintenance that is overrunning. The engineers' estimate (`guess`,
   * shown) and the real finish (`truth`); they revise 30 min before their estimate. Called off early (`pulled`): the
   * job is left unfinished, and with odds `failOdds` it breaks down later (A-058, INVENTED figures).
   */
  maint: { crane: number; guess: number; truth: number; revised: boolean; pulled: number; failRoll: number; failAfter: number; failMin: number; failed: boolean } | null = null;
  /** Next "no plan yet" reminder on the radio. */
  get planNagAt(): number { return this.berths[this.cur].sup.planNagAt; }
  set planNagAt(v: number) { this.berths[this.cur].sup.planNagAt = v; }
  /** Re-splits so far (for tests, the debrief and the dev panel). */
  get splits(): { t: number; why: SplitWhy; what: string }[] { return this.berths[this.cur].sup.splits; }
  set splits(v: { t: number; why: SplitWhy; what: string }[]) { this.berths[this.cur].sup.splits = v; }
  /**
   * The planner's standard times per kind of crane move (learned from finished moves; step B), one set per berth (D5:
   * each berth's planner learns from its own cranes, so a berth short of tractors doesn't slow the next berth's forecast).
   */
  private stdB: StdTimes[] = [new StdTimes()];
  private planB: StdTimes[] = [new StdTimes()];
  get stdTimes(): StdTimes { return this.stdB[this.cur] ??= new StdTimes(); }
  /**
   * The planner's working copy of the standard times: refreshed every REFORECAST_EVERY and on a breakdown, repair or join
   * (as a planner re-forecasts), not after every move, so the forecast doesn't jump with each odd lift.
   */
  get planTimes(): StdTimes { return this.planB[this.cur] ??= this.stdTimes.clone(); }
  /** When planTimes was last refreshed (sim time). */
  planTimesAt = 0;
  refreshPlanTimes(): void {
    for (let b = 0; b < Math.max(1, this.berths.length); b++) this.planB[b] = (this.stdB[b] ??= new StdTimes()).clone();
    this.planTimesAt = this.t;
  }
  /** A transfer point's feed time: the yard is shared, so every berth's planner learns it. */
  observeFeed(seconds: number): void { for (let b = 0; b < Math.max(1, this.berths.length); b++) (this.stdB[b] ??= new StdTimes()).observeFeed(seconds); }
  /** Fixed: tractors wanted per crane (null: even among the cranes with work). */
  get fixedPlan(): number[] | null { return this.berths[this.cur].sup.fixedPlan; }
  set fixedPlan(v: number[] | null) { this.berths[this.cur].sup.fixedPlan = v; }
  rs: RS[] = [];
  tractors: Tractor[] = [];
  /** The current berth's tractor fleet (D3; see `cur`). */
  get fleet(): Tractor[] { return this.tractors.every((t) => t.berth === this.cur) ? this.tractors : this.tractors.filter((t) => t.berth === this.cur); }
  events: LogEvent[] = [];
  eventsHash = '0';
  /** E0: the quay's gang pool (scenario.gangs), or null: one gang per crane, as before. */
  pool: GangPool | null = null;
  kpi: Kpi = { craneMovesTotal: 0, hatchMoves: 0, craneWaitTractor: 0, craneWaitYard: 0, craneWaitRail: 0, craneWaitLash: 0, craneDown: 0, rehandles: 0, rsProductive: 0, rsBusy: 0, callsCompleted: 0, lastCallGcr: 0, departedBoxes: 0, createdBoxes: 0, tpWait: [0, 0, 0, 0], gang: 0, gangIdle: 0, gangShifts: 0, overtime: 0, shortShipped: 0, restows: 0 };
  /** Every command as applied (rejected ones flagged: C5's debrief lists only what took effect). */
  commandLog: { t: number; cmd: Command; rejected?: boolean }[] = [];
  /** Every cost, in £, as it happens (ledger.ts; rates in data/costs.ts, A-048). */
  ledger: Ledger = newLedger(0);
  pendingCmds: Command[] = [];
  serial = 100000;
  /**
   * D2: scheduled ships not yet arrived (by actual arrival time), and ships waiting at anchor for their berth (in
   * order of arrival: first come, first served).
   */
  expected: { i: number; visit: ShipVisit; at: number }[] = [];
  anchorage: { i: number; visit: ShipVisit; arrived: number }[] = [];
  /** Berth 1's next arrival. */
  get pending(): PendingCall | null { return this.berths[this.cur].pending; }
  set pending(v: PendingCall | null) { this.berths[this.cur].pending = v; }
  /** Scenario breakdowns still to come (sim time). */
  pendingBreaks: { crane: number; at: number; minutes: number }[] = [];
  /** D3: the scenario's hand-overs still to do (tried each minute from their time till they can happen). */
  pendingHands: { crane: number; to: number; at: number; free?: boolean }[] = [];
  leaving: { stand: number; veh: number }[] = [];
  /** Yard queue (A-033): laden tractors that left the crane before a transfer point was free, in order. */
  yardQueue: number[] = [];
  /** Last time anything progressed (for the stall detector). */
  lastProgressT = 0;
  landside: Landside | null = null;
  /** Last command rejected (for the UI). */
  lastReject: { t: number; msg: string } | null = null;
  stintSnap: StintSnap | null = null;
  stintOverLogged = false;
  /** Causal traces for buried boxes (newest last, capped). */
  traces: YardTrace[] = [];
  /** Boxes dug off a box that a vehicle is waiting for, until it is handed over. */
  digs = new Map<string, YardTrace['digs']>();
  /** Radio calls, map signals and health samples: read-only observer (impact part 2). */
  readonly radio: Radio;

  constructor(public scenario: Scenario, public seed: number | string) {
    this.rng = Rng.create(seed);
    this.rngGen = this.rng.fork('gen');
    this.rngOps = this.rng.fork('ops');
    if (scenario.randomBreaks) this.rngBreaks = Rng.create(`breaks|${seed}`);
    const nCranes = Math.max(1, scenario.cranes ?? 1);
    const terminal = TERMINALS[scenario.terminal ?? COLDHARBOUR.id];
    if (!terminal) throw new Error(`no terminal ${scenario.terminal}`);
    this.layout = buildLayout({ zones: scenario.rsShare ? Math.max(1, scenario.reachStackers / 2) : scenario.reachStackers, tractors: Math.max(1, scenario.tractors), landside: !!scenario.landside, cranes: nCranes }, terminal);
    this.railCfg = { ...RAIL_CFG, min: this.layout.rail.min, max: this.layout.rail.max };
    this.berths = this.layout.berths.map((b, id) => ({ id, name: b.name, call: -1, cranes: [], pending: null, berthX: b.x, sup: newBerthSup() }));
    this.traffic = new Traffic(this.layout.net, { accel: V(EQ.tractor.accel), decel: V(EQ.tractor.decel), gap: V(EQ.tractor.gap), dt: DT });
    this.yard = new YardBlock(this.layout.block, V(EQ.reachStacker.maxTiersByRow));
    // One waiting-time counter per yard zone (the two-berth yard has eight; D4 fix: it was fixed at four).
    if (this.yard.g.zones.length > this.kpi.tpWait.length) this.kpi.tpWait = this.yard.g.zones.map(() => 0);
    for (const b of this.berths) b.sup.tractorMode = scenario.tractorMode ?? 'pooled';
    this.cardsOn = !!scenario.cards;
    this.manager = scenario.seat === 'manager';
    for (const b of scenario.steppedIn ?? []) this.steppedIn.add(b);
    // STS1 starts over the ship's bow (as with one crane); the others are parked east, a crane's width apart.
    // D3: with cranes for several berths, each berth's cranes start over it, a park spacing apart (west to east).
    const per = scenario.berthCranes;
    const berthOf = (k: number) => { let n = 0; for (const [b, c] of (per ?? []).entries()) { n += c; if (k < n) return b; } return 0; };
    const firstOf = (b: number) => (per ?? []).slice(0, b).reduce((a, c) => a + c, 0);
    for (let k = 0; k < nCranes; k++) {
      const park = terminal.cranePark;
      const bk = berthOf(k);
      const x = per ? this.layout.berths[bk].x + (park.first - terminal.berths[0].x) + (k - firstOf(bk)) * park.spacing
        : k === 0 ? park.first : this.layout.rail.max - (nCranes - 1 - k) * park.spacing;
      const laneY = this.layout.laneY.cranes[k];
      this.cranes.push({
        id: k, name: `STS${k + 1}`, berth: bk, x, trolleyY: laneY, hoistZ: Z_CLEAR, load: null, hatchBay: -1, program: null, wi: -1, waitReason: null,
        seq: [], seqIdx: 0, lane: this.layout.craneLanes[k], laneY, releasedThrough: -1, passedThrough: -1, nextOrder: 0, orderBase: 0,
        active: true, joinAt: -1, target: x, downUntil: -1, downGuess: -1, breakPending: 0, yielding: false, yieldTo: -1, convoy: -1, railT: null, railPos: null, railMove: null, railWait: null, wiStart: -1, wiWait: 0, wiRail: 0,
        stats: { moves: 0, tFirst: -1, tLast: -1, waitTractor: 0, waitYard: 0, waitRail: 0, down: 0, gang: 0, gangIdle: 0, shifts: 0, overtime: 0 }, gangShift: null, overtimeUntil: -1,
      });
    }
    // One berth today: every crane works it (its own list, so D3 can move a crane between berths).
    for (const b of this.berths) b.cranes = this.cranes.filter((c) => c.berth === b.id);
    this.pendingHands = (scenario.handovers ?? []).map((h) => ({ ...h }));

    // Reach stackers, one per zone (bodies cannot overlap because zones don't overlap), or two per zone (#88, YM1:
    // they keep apart by the YM2 spacing rule, reachStackers.ts).
    const half = 2.5;
    const perZone = scenario.rsShare ? 2 : 1;
    this.layout.block.zones.forEach((z, zi) => {
      for (let k = 0; k < perZone; k++) {
        const i = this.rs.length, x = perZone === 1 ? (z.x0 + z.x1) / 2 : z.x0 + ((k + 1) * (z.x1 - z.x0)) / 3;
        this.rs.push({ id: i, name: `RS${i + 1}`, zone: zi, x, z: RS_CARRY_Z, xmin: z.x0 + half + 0.5, xmax: z.x1 - half - 0.5, load: null, program: null, job: null, reachRow: 0, manual: false, orders: [], current: null, lastError: null, idle: 0, stats: { takes: 0, gives: 0, shifts: 0, inWay: 0 }, phase: 0, claim: x, want: null, work: false, turn: 0, lat: 0, path: null, hold: null });
      }
    });

    // Tractors start parked in the pool.
    const pool = this.layout.net.stands.filter((s) => s.kind === 'pool');
    const fleetOf = (i: number) => { let n = 0; for (const [b, k] of (scenario.fleets ?? []).entries()) { n += k; if (i < n) return b; } return 0; };
    for (let i = 0; i < scenario.tractors; i++) {
      const st = pool[i];
      const veh = this.traffic.spawn(i, `T${i + 1}`, V(EQ.tractor.length), V(EQ.tractor.width), V(EQ.tractor.maxSpeed), st.link, st.stopS);
      st.bookedBy = i;
      this.tractors.push({ id: i, name: `T${i + 1}`, berth: fleetOf(i), veh, load: null, wi: -1, leg: 'inPool', stand: st.id, decided: -1, legSince: 0, waitReason: null, fixedTo: -1 });
    }

    this.seedYard();
    if (scenario.calls > 0) this.createCall(0, 0);
    // D3: more berths with ships back to back; the first ship at each comes 20 min after the one before.
    for (const b of scenario.callBerths ?? []) if (b > 0 && this.berths[b]) this.berths[b].pending = { id: -1, arriveAt: b * 20 * 60 };
    if (scenario.schedule) {
      // D2: each ship's actual arrival, ETA moved by the noise (its own stream, so the rest of the run is untouched).
      const rng = Rng.create(`eta|${seed}`), sd = (scenario.etaNoise ?? 0) * 60;
      scenario.schedule.forEach((v, i) => {
        const b = v.berth ?? 0;
        if (!this.berths[b]?.cranes.length) throw new Error(`${v.name}: berth ${b + 1} has no cranes`);
        const noise = sd > 0 ? Math.max(-3 * sd, Math.min(3 * sd, rng.normal(0, sd))) : 0;
        // A scripted arrival (an Act's early ship, D5) overrides the noise.
        this.expected.push({ i, visit: v, at: Math.max(0, Math.round(v.arrive !== undefined ? v.arrive * 60 : v.eta * 60 + noise)) });
      });
      this.expected.sort((a, b) => a.at - b.at || a.i - b.i);
    }
    if (scenario.landside) this.landside = new Landside(this, scenario.landside);
    this.radio = new Radio(this);
    this.pool = startPool(this);
  }

  // ---------------------------------------------------------------- public API
  dispatch(cmd: Command): void { this.pendingCmds.push(cmd); }

  step(): void {
    for (const c of this.pendingCmds) { const n = this.commandLog.length, r = this.lastReject; this.applyCommand(c); if (this.lastReject !== r && this.commandLog[n]) this.commandLog[n].rejected = true; }
    this.pendingCmds = [];
    this.stintTick();
    this.vesselLifecycle();
    if (this.pendingHands.length) this.handTick();
    if (this.scenario.craneReturn && this.tick % Math.round(60 / DT) === 0) this.returnTick();
    for (const t of this.tractors) if (t.follow !== undefined && t.follow >= 0 && t.wi < 0 && t.load === null) {
      t.berth = t.follow; t.follow = -1; t.fixedTo = -1;
      this.log('ops', `${t.name} now in ${this.berths[t.berth].name.toLowerCase()}'s fleet`);
    }
    this.lateBoxTick();
    this.restowTick();
    this.lashTick();
    if (this.cranes.length > 1) this.railTick();
    for (const cr of this.cranes) this.inBerth(cr.berth, () => this.stepCrane(cr));
    this.gangTick();
    if (this.pool) { poolTick(this, DT); managerTick(this); }
    for (const r of this.rs) this.stepRS(r);
    for (const b of this.berths) if (b.cranes.length) this.inBerth(b.id, () => this.updateForecast()); // one crane too (FORECAST_SPEC R1: the same stored forecast and re-forecast)
    if (!this.scenario.instantLandside) this.dispatchTractors();
    this.landside?.beforeTraffic();
    this.traffic.step(this.t, {
      beforeBox: (v, cell) => this.beforeBox(v, cell),
      mayEnterBox: (v, cell) => this.mayEnterBox(v, cell),
      onBoxAcquired: (v, cell) => this.onBoxAcquired(v, cell),
    });
    for (const tr of this.tractors) this.tractorArrivals(tr);
    for (const tr of this.tractors) {
      const h = this.held[tr.id];
      if (h && (tr.leg === 'atCrane' || (tr.leg === 'toCrane' && tr.veh.blockedBy))) h.queued += DT;
    }
    this.landside?.afterTraffic();
    this.unbookLeftStands();
    for (const st of this.layout.net.stands) {
      if (st.kind !== 'yard' || st.bookedBy < 0) continue;
      const c = this.clientAt(st.id);
      if (c && this.clientReady(c) && (this.clientDrop(c) || this.clientWants(c))) this.kpi.tpWait[st.zone] += DT;
    }
    for (const v of this.traffic.vehicles) if (v.v > 0) this.lastProgressT = this.t;
    // The planner re-forecasts every few minutes (and on a breakdown, repair or join: see supervise).
    if (this.t - this.planTimesAt >= REFORECAST_EVERY) this.refreshPlanTimes();
    if (this.cardsOnAll) for (const b of this.berths) if (b.cranes.length && this.yours(b.id)) this.inBerth(b.id, () => cardsTick(this));
    for (const b of this.berths) if (b.cranes.length > 1) this.inBerth(b.id, () => { if (this.supervisor) supervise(this); });
    this.radio.step();
    this.tick++;
    this.t = this.tick * DT;
  }

  run(seconds: number): void { const end = this.t + seconds; while (this.t < end - 1e-9) this.step(); }

  get dt(): number { return DT; }

  // ---------------------------------------------------------------- events
  log(kind: string, msg: string): void {
    const e = { t: this.t, kind, msg };
    this.events.push(e);
    if (this.events.length > 400) this.events.splice(0, this.events.length - 400);
    this.eventsHash = fnv1a(this.eventsHash + '|' + e.t.toFixed(1) + kind + msg);
  }

  applyCommand(c: Command): void {
    // D3: the player sits at berth 1. A command for another berth's crane is refused (handing a crane over is its own
    // command); a dev command runs in that crane's berth.
    const ck = 'crane' in c && typeof c.crane === 'number' ? this.cranes[c.crane] : undefined;
    if (this.manager) return this.applyManager(c, ck);
    if (ck && ck.berth !== 0) {
      // Calling the next berth's end crane over (D3): a hand-over to your berth, decided there.
      if (c.type === 'CALL_CRANE' || c.type === 'PLAN_INCOMING' || c.type === 'CANCEL_CALL') { this.commandLog.push({ t: this.t, cmd: c }); const err = this.incomingCommand(c, ck, c.to ?? 0); return err ? this.reject(err) : undefined; }
      if (!c.type.startsWith('DEV_')) { this.commandLog.push({ t: this.t, cmd: c }); return this.reject(`${ck.name} works ${this.berths[ck.berth].name.toLowerCase()}: not yours`); }
      return this.inBerth(ck.berth, () => this.applyCommandHere(c));
    }
    this.applyCommandHere(c);
  }

  /**
   * E2, the shift manager's seat: the quay-wide commands run in the berth they're about; a berth's own commands (its
   * split, tractors, calls) only where you have stepped in.
   */
  private applyManager(c: Command, ck: Crane | undefined): void {
    const log = () => this.commandLog.push({ t: this.t, cmd: c });
    if (c.type === 'STEP_IN' || c.type === 'HAND_BACK') { log(); const err = c.type === 'STEP_IN' ? this.stepIn(c.berth) : this.handBerthBack(c.berth); return err ? this.reject(err) : undefined; }
    if (c.type === 'HAND_CRANE') { log(); const err = ck ? this.inBerth(ck.berth, () => this.handCrane(ck.id, c.to, 'Shift manager')) : 'no such crane'; return err ? this.reject(err) : undefined; }
    // BACKLOG #79 / #83: a neighbouring berth's end crane, for the berth you've stepped into (`to`, the one on screen).
    if ((c.type === 'PLAN_INCOMING' || c.type === 'CANCEL_CALL' || (c.type === 'CALL_CRANE' && c.to !== undefined && ck && ck.berth !== c.to)) && ck) {
      log();
      const to = c.to ?? -1;
      if (!this.berths[to]) return this.reject('which berth? step in at one first');
      if (!this.steppedIn.has(to)) return this.reject(`step in at ${this.berths[to].name.toLowerCase()} first: its supervisor has it`);
      const err = this.incomingCommand(c, ck, to);
      return err ? this.reject(err) : undefined;
    }
    if (c.type === 'LEND_TRACTORS') { log(); const err = this.lendTractors(c.from, c.to, c.n, 'Shift manager'); return err ? this.reject(err) : undefined; }
    if (c.type === 'GANG_MOVE' || c.type === 'GANG_CALLOUT' || c.type.startsWith('DEV_') && !ck) return this.applyCommandHere(c);
    // A gang to a parked crane: the manager's, at any berth.
    if (c.type === 'CALL_CRANE' && ck && this.pool) return this.inBerth(ck.berth, () => this.applyCommandHere(c));
    if (c.type === 'ANSWER_CARD') { const k = this.cards[c.id]; return this.inBerth(k ? k.berth : 0, () => this.applyCommandHere(c)); }
    const b = ck ? ck.berth : 'berth' in c && typeof c.berth === 'number' ? c.berth : -1;
    if (c.type.startsWith('DEV_') && ck) return this.inBerth(ck.berth, () => this.applyCommandHere(c));
    if (b < 0 || !this.berths[b]) { log(); return this.reject('which berth? step in at one first'); }
    if (!this.steppedIn.has(b)) { log(); return this.reject(`step in at ${this.berths[b].name.toLowerCase()} first: its supervisor has it`); }
    this.inBerth(b, () => this.applyCommandHere(c));
  }

  /** E2: take a berth over from its supervisor. Its calls come to you; its split stays as it is till you change it. */
  stepIn(b: number): string | null {
    const berth = this.berths[b];
    if (!berth || !berth.cranes.length) return 'no such berth';
    if (this.steppedIn.has(b)) return `you're already at ${berth.name.toLowerCase()}`;
    this.steppedIn.add(b);
    this.log('ops', `Shift manager: stepping in at ${berth.name.toLowerCase()}; its calls come to you`);
    this.radio.announce(`${berth.name} supervisor`, `You have ${berth.name.toLowerCase()}. I'll bring you its calls.`, 'info', null);
    return null;
  }

  /** E2: hand a berth back. Its supervisor answers its open calls as it would have, and takes the split again. */
  handBerthBack(b: number): string | null {
    const berth = this.berths[b];
    if (!berth || !this.steppedIn.has(b)) return `you're not at ${berth ? berth.name.toLowerCase() : 'that berth'}`;
    this.inBerth(b, () => {
      handBackCards(this);
      if (this.splitOverride) { this.splitOverride = false; this.splitDue.push({ why: 'hand', crane: -1 }); }
    });
    this.steppedIn.delete(b);
    this.log('ops', `Shift manager: ${berth.name.toLowerCase()} handed back to its supervisor`);
    this.radio.announce(`${berth.name} supervisor`, `I have ${berth.name.toLowerCase()} again.`, 'info', null);
    return null;
  }

  /**
   * E2: lend n of one berth's tractors to the other's fleet. Free ones first, then those whose trip ends soonest; each
   * goes once its trip is done (as with a crane handed over). A berth working a ship keeps one for each working crane.
   */
  lendTractors(from: number, to: number, n: number, who: string): string | null {
    const a = this.berths[from], b = this.berths[to];
    if (!a || !b || from === to) return 'no such berth';
    const fleet = this.tractors.filter((t) => t.berth === from && !(t.follow !== undefined && t.follow >= 0));
    const call = this.calls[a.call];
    const keep = call && call.status === 'working' ? a.cranes.filter((c) => c.active).length : 0;
    const k = Math.min(Math.max(0, Math.floor(n)), fleet.length - keep);
    if (k <= 0) return `${a.name.toLowerCase()} has no tractors to spare (${fleet.length} for ${keep} working crane${keep === 1 ? '' : 's'})`;
    const rank = (t: Tractor) => (t.wi < 0 ? 0 : t.load === null ? 1 : 2);
    const goes = [...fleet].sort((x, y) => rank(x) - rank(y) || y.id - x.id).slice(0, k);
    for (const t of goes) t.follow = to;
    this.log('ops', `${who}: ${goes.map((t) => t.name).join(', ')} lent to ${b.name.toLowerCase()} (each once its trip is done)`);
    return null;
  }

  private applyCommandHere(c: Command): void {
    this.commandLog.push({ t: this.t, cmd: c });
    if (c.type === 'RS_ORDER') {
      const r = this.rs[c.rs];
      if (!r) return this.reject('no such reach stacker');
      const err = this.validateRsOrder(r, c.order, true);
      if (err) return this.reject(err);
      r.orders.push(c.order);
    }
    if (c.type === 'RS_CANCEL') {
      const r = this.rs[c.rs];
      // The order in progress can't be cancelled (the machine may be holding a box); queued ones can, any of them.
      if (r && c.index === undefined) r.orders.pop();
      else if (r && c.index !== undefined && c.index >= 0 && c.index < r.orders.length) r.orders.splice(c.index, 1);
    }
    if (c.type === 'RS_MOVE') {
      // Reordering is the player's call: an order that no longer fits when its turn comes is cancelled with a message.
      const r = this.rs[c.rs];
      const j = c.index + Math.sign(c.by);
      if (r && c.index >= 0 && c.index < r.orders.length && j >= 0 && j < r.orders.length) [r.orders[c.index], r.orders[j]] = [r.orders[j], r.orders[c.index]];
    }
    if (c.type === 'RS_PLACE') {
      // #87: drag an order to a new place, or to the other machine you drive (YM4: orders move only when you move them).
      const r = this.rs[c.rs], t = this.rs[c.to];
      if (!r || !t) return this.reject('no such reach stacker');
      const err = this.rsPlaceError(r, c.index, t);
      if (err) return this.reject(err);
      if (t !== r && !t.manual) return this.reject(`${t.name} is not yours to drive`);
      const [o] = r.orders.splice(c.index, 1);
      t.orders.splice(Math.max(0, Math.min(t.orders.length, Math.floor(c.at))), 0, o);
    }
    if (c.type === 'GATE') {
      const err = this.landside ? this.landside.decide(c.truck, c.action, c.reason ?? null, 'player', c.value) : 'no gate';
      if (err) this.reject(err);
    }
    if (c.type === 'DEV_BREAK') {
      const cr = this.cranes[c.crane];
      if (!cr) return this.reject('no such crane');
      if (cr.downUntil >= 0 || cr.breakPending > 0) return this.reject(`${cr.name} is already down`);
      cr.breakPending = Math.max(1, Math.min(600, c.minutes));
      this.log('ops', `Dev: ${cr.name} will break down after its current move`);
    }
    if (c.type === 'DEV_CALL_CRANE' || c.type === 'CALL_CRANE') {
      const cr = this.cranes[c.crane];
      const call = cr && this.callOf(cr);
      if (!cr || cr.active) return this.reject(cr ? `${cr.name} is already working` : 'no such crane');
      if (!call || call.status !== 'working') return this.reject('no ship being worked');
      if (this.pool && c.type === 'CALL_CRANE') {
        // E0: a gang from the pool walks to it (none free: move one or call one out).
        if (taken(this, cr)) return this.reject(`${cr.name}'s gang is on its way`);
        if (freeGangs(this) <= 0) return this.reject('no gang free: move one from another crane, or call one out');
        cr.joinAt = this.t + GANG_WALK;
        this.log('ops', `Controller: a free gang to ${cr.name}, in ~${hhmm(cr.joinAt)}`);
        return;
      }
      if (c.type === 'CALL_CRANE') this.log('ops', `Controller: ${cr.name} called to ${call.name}; its gang is on from ${hhmm(this.t)}`);
      const m = this.maint;
      if (m && m.crane === cr.id && m.pulled < 0 && this.t < m.truth) {
        m.pulled = this.t;
        this.log('ops', `Controller: ${cr.name} called off maintenance ~${Math.round((m.truth - this.t) / 60)} min before it was done; the job is left unfinished`);
        this.radio.announce('Engineer', `${cr.name} is yours, but we hadn't finished: we'll come back to it after the ship. Until then it may let you down.`, 'warn', cr);
        if (m.failRoll < MAINT_FAIL_ODDS) { this.pendingBreaks.push({ crane: cr.id, at: this.t + m.failAfter, minutes: m.failMin }); m.failed = true; }
      }
      this.joinCrane(cr);
    }
    if (c.type === 'DEV_HAND_CRANE') {
      const err = this.handCrane(c.crane, c.to, 'Dev');
      if (err) return this.reject(err);
    }
    if (c.type === 'RELEASE_CRANE' && c.to !== undefined && c.to !== this.cranes[c.crane]?.berth) {
      const err = this.handCrane(c.crane, c.to, 'Controller');
      if (err) return this.reject(err);
      return;
    }
    if (c.type === 'RELEASE_CRANE') {
      const err = this.releaseCrane(c.crane);
      if (err) return this.reject(err);
    }
    if (c.type === 'GANG_MOVE') {
      const err = moveGang(this, c.from, c.to, 'Shift manager');
      if (err) return this.reject(err);
    }
    if (c.type === 'GANG_CALLOUT') {
      const err = callOut(this, c.target, 'Shift manager');
      if (err) return this.reject(err);
    }
    if (c.type === 'ANSWER_CARD') {
      if (!this.cardsOnAll || (!this.cardsOn && this.cards[c.id]?.kind !== 'gangShort')) return this.reject('calls are off');
      const err = answerCard(this, c.id, c.option);
      if (err) return this.reject(err);
    }
    if (c.type === 'DEV_CARDS') {
      this.cardsOn = c.on;
      if (!c.on) for (const k of this.cards) if (k.status === 'open') k.status = 'lapsed';
      this.log('ops', `Dev: supervisor's calls ${c.on ? 'on' : 'off'}`);
    }
    if (c.type === 'FEED_FIRST') {
      if (this.tractorMode !== 'pooled') return this.reject('feed first needs pooled tractors (fixed: give the crane more with +)');
      const cr = c.crane >= 0 ? this.cranes[c.crane] : null;
      if (c.crane >= 0 && (!cr || !cr.active)) return this.reject(cr ? `${cr.name} is not working this ship` : 'no such crane');
      this.favour = cr ? cr.id : -1;
      this.log('ops', `Controller: ${cr ? `feed ${cr.name} first` : 'feed the long crane first (as usual)'}`);
    }
    if (c.type === 'DEV_MOVE_POS' || c.type === 'MOVE_POS') {
      const err = this.movePosition(c.pos, c.crane, c.type === 'MOVE_POS', c.type === 'MOVE_POS' ? c.at : undefined);
      if (err) return this.reject(err);
    }
    if (c.type === 'DEV_SUPERVISOR') {
      this.supervisor = c.on;
      this.log('ops', `Dev: berth supervisor ${c.on ? 'on' : 'off'}`);
      if (c.on && !this.splitOverride) this.splitDue.push({ why: 'hand', crane: -1 });
    }
    if (c.type === 'PLAN_SPLIT') {
      const err = this.planSplit(c.groups);
      if (err) return this.reject(err);
    }
    if (c.type === 'SPLIT_AUTO') {
      if (this.playerSplit) return this.reject('the split is yours tonight: change it on the lanes');
      if (!this.splitOverride) return this.reject('the supervisor already has the split');
      this.splitOverride = false;
      this.log('ops', 'Controller: split handed back to the supervisor');
      this.splitDue.push({ why: 'hand', crane: -1 });
    }
    if (c.type === 'TRACTOR_MODE') {
      // Into fixed: a tractor busy for a crane stays with that crane (changes come only between trips).
      if (c.mode === 'fixed' && this.tractorMode !== 'fixed') for (const t of this.fleet) t.fixedTo = t.wi >= 0 ? this.wis[t.wi].crane : -1;
      this.tractorMode = c.mode;
      if (c.favour !== undefined) this.favour = c.favour;
      if (c.sizes !== undefined) this.fixedPlan = c.sizes.length ? c.sizes.slice(0, this.cranes.length) : null;
      this.log('ops', `Controller: tractors ${c.mode === 'pooled' ? `pooled${this.favour >= 0 ? `, favouring ${this.cranes[this.favour]?.name}` : ''}` : `fixed to cranes${this.fixedPlan ? ` (${this.fixedPlan.join('/')})` : ''}`}`);
    }
    if (c.type === 'DEV_TRUCKS') {
      if (!this.landside) { this.reject('no gate in this scenario'); return; }
      for (let i = 0; i < Math.max(1, Math.min(10, c.n)); i++) {
        const err = this.landside.devTruck(c.gcase, c.misread);
        if (err) { this.reject(err); break; }
      }
    }
  }

  reject(msg: string): void { this.lastReject = { t: this.t, msg }; this.log('cmd', `Not possible: ${msg}`); }

  // ---------------------------------------------------------------- stints
  /** Stint state: who is in charge of what (the player takes over at stint.start). */
  /** The ship a quay stint is about: the first at berth 1 (D5: berth 2's ship may have come first). */
  get stintCall(): VesselCall | undefined { return this.calls.find((c) => c.berth === 0); }
  get stintActive(): boolean { const s = this.scenario.stint; return !!s && this.t >= s.start; }
  get stintEnded(): boolean {
    const s = this.scenario.stint;
    if (!s) return false;
    if (this.t >= s.start + s.length) return true;
    // E4: the shift manager's stint ends with the last box of the last ship on the schedule.
    if (this.manager) return !!s.endsWithShip && this.shipsDone;
    // A quay stint ends with the ship's last box.
    const c = this.stintCall;
    return !!s.endsWithShip && !!c && c.tLastMove >= s.start && c.status !== 'working';
  }
  /** E4: every ship on the schedule has come and her last box is done (none working, none at anchor). */
  get shipsDone(): boolean {
    const n = this.scenario.schedule?.length ?? 1;
    return this.calls.length >= n && !this.anchorage.length && this.calls.every((c) => c.status !== 'working' && c.tLastMove > 0);
  }
  stintTick(): void {
    const s = this.scenario.stint;
    if (!s) return;
    if (!this.stintSnap && this.t >= s.start - 1e-9) {
      if (s.role === 'yard' && s.rs !== undefined) for (const r of this.rs) if (r.id === s.rs || s.rsAll) r.manual = true;
      if (s.role === 'gate' && this.landside) this.landside.manualGate = true;
      this.stintSnap = { t: this.t, kpi: { ...this.kpi, tpWait: [...this.kpi.tpWait] }, rsStats: this.rs.map((r) => ({ ...r.stats })), rsIdle: this.rs.map((r) => r.idle), blocked: this.rs.map((r) => blockedBoxes(this, r.zone)) };
      this.log('stint', `${s.title} stint started: you are in charge`);
    }
    if (!this.stintOverLogged && this.t >= s.start + s.length - 1e-9) { this.stintOverLogged = true; this.log('stint', `${s.title} stint over: debrief`); }
  }

  // ---------------------------------------------------------------- containers
  newContainer(flow: Container['flow'], outCall: number, line: string, pod: string, feet: 20 | 40 = 40): Container {
    const owner = line === 'Northwind Lines' ? 'NWL' : line === 'Tidewater Feeders' ? 'TDW' : 'KST';
    const id = makeContainerNumber(owner, this.serial++);
    const grossKg = Math.round((4000 + this.rngGen.next() * 26000) / 10) * 10;
    const wclass: WeightClass = grossKg < 10000 ? 'L' : grossKg < 20000 ? 'M' : 'H';
    const hc = this.rngGen.next() < 0.6;
    const iso = feet === 20 ? '22G1' : hc ? '45G1' : '42G1';
    const c: Container = { id, iso, line, flow, grossKg, wclass, pod, outCall, loc: { k: 'gone' }, boundWi: -1 };
    this.containers.set(id, c);
    this.kpi.createdBoxes++;
    return c;
  }

  placeInYardRandom(c: Container): void {
    for (let tries = 0; tries < 1000; tries++) {
      const bay = this.rngGen.int(0, this.yard.g.bays - 1);
      const row = this.rngGen.int(0, this.yard.g.rows - 1);
      const st = this.yard.stacks[bay][row];
      // Mid-run (a later ship's exports, D5): never a stack a reach stacker is working (it would land on its box).
      if (this.rs.some((r) => r.current && ((r.current.k !== 'take' && r.current.from.bay === bay && r.current.from.row === row) || (r.current.k !== 'give' && r.current.to.bay === bay && r.current.to.row === row)))) continue;
      if (st.length < this.yard.maxTiers[row]) { st.push(c.id); c.loc = { k: 'yard', bay, row, tier: st.length - 1 }; c.yIn = { t: this.t, by: 'before' }; return; }
    }
    throw new Error('yard full while seeding');
  }

  seedYard(): void {
    for (let i = 0; i < this.scenario.backgroundImports; i++) this.placeInYardRandom(this.newContainer('IMP', -1, this.rngGen.pick(LINES), 'COLDHARBOUR'));
  }

  // ---------------------------------------------------------------- vessel calls
  createCall(id: number, arriveAt: number, berth = 0, visit?: { v: ShipVisit; arrived: number }): void {
    this.inBerth(berth, () => this.createCallHere(id, arriveAt, berth, visit));
  }

  private createCallHere(id: number, arriveAt: number, berth: number, visit?: { v: ShipVisit; arrived: number }): void {
    const sc = this.scenario;
    const bx = this.berths[berth].berthX;
    const nameBase = visit?.v.name ?? ((id === 0 && this.scenario.shipName) || VESSEL_NAMES[id % VESSEL_NAMES.length]);
    const line = visit?.v.line ?? LINES[id % LINES.length];
    const nDis = visit?.v.discharge ?? sc.discharge, nLoad = visit?.v.load ?? sc.load;
    const big = sc.vessel === 'feeder700';
    // Feeder 700: each position stowed 20' or 40' (seeded; about 40% 20' positions, INVENTED share).
    let bays = emptyBays();
    if (big) {
      const twenty = Array.from({ length: FEEDER_700.positions }, () => this.rngGen.next() < 0.4);
      // Always a real mix: at least two positions of each size.
      while (twenty.filter(Boolean).length < 2) twenty[this.rngGen.int(0, twenty.length - 1)] = true;
      while (twenty.filter(Boolean).length > twenty.length - 2) twenty[this.rngGen.int(0, twenty.length - 1)] = false;
      bays = mixedBays(twenty);
    }
    const call: VesselCall = {
      id, name: nameBase, voyage: `${String(101 + id).padStart(3, '0')}W`, line, status: 'approaching',
      x: bx + 520, dy: OUTER_TRACK, berthX: bx, bays, holdRows: VESSEL_CLASS.holdRows, deckRows: VESSEL_CLASS.deckRows,
      holdTiers: VESSEL_CLASS.holdTiers, deckTiers: VESSEL_CLASS.deckTiers, loa: big ? FEEDER_700.loa : VESSEL_CLASS.loa, beam: VESSEL_CLASS.beam,
      tAllFast: -1, tFirstMove: -1, tLastMove: -1, tDeparted: -1, moves: 0, statusSince: arriveAt, deadline: -1,
      berth, eta: visit ? visit.v.eta * 60 : arriveAt, tArrived: visit ? visit.arrived : arriveAt, tApproach: arriveAt, tLetGo: -1, sailBy: visit ? visit.v.sailBy * 60 : -1,
    };
    if (visit?.v.tide) call.tide = { rule: visit.v.tide.sailShort, misses: 0, short: 0, decided: -1 };
    if (id !== this.calls.length) throw new Error(`call ${id} out of order`);
    this.calls.push(call);
    this.berths[berth].call = id;
    // The tranship loop (INVENTED, a harness): her discharge is the next ship's load. With two berths (D3) the chain
    // runs per berth: the boxes wait in the yard for the next ship at this berth (-3 - berth till she arrives).
    const perBerth = this.berths.length > 1;
    const loopOut = perBerth ? -3 - berth : id + 1;
    const firstHere = perBerth ? !this.calls.some((c) => c !== call && c.berth === berth) : id === 0;
    if (perBerth && sc.transhipLoop) for (const c of this.containers.values()) if (c.outCall === -3 - berth) c.outCall = id;
    const worked = this.workedBays(call);
    // Inbound cargo for Coldharbour in the worked bays.
    const perBay = distribute(nDis, worked.length);
    worked.forEach((b, i) => {
      const n = perBay[i];
      const nHold = Math.min(Math.ceil(n * this.holdShare(call, b, 0.6)), call.holdRows.length * call.holdTiers);
      const nDeck = Math.min(n - nHold, call.deckRows.length * call.deckTiers);
      for (const p of fillOrder(call.holdRows.length, call.holdTiers, nHold)) this.putOnShip(call, b, p.row, p.tier, false, sc.transhipLoop ? 'TS' : 'IMP', sc.transhipLoop ? loopOut : -1);
      for (const p of fillOrder(call.deckRows.length, call.deckTiers, nDeck)) this.putOnShip(call, b, p.row, p.tier, true, sc.transhipLoop ? 'TS' : 'IMP', sc.transhipLoop ? loopOut : -1);
    });
    // The restow surprise: boxes for a later port on top of one worked bay's deck stacks, not in the bay list.
    if (sc.restow && id === 0) {
      const wpos = [...new Set(worked.map((b) => call.bays[b].pos))].sort((a, b) => a - b);
      const pos = wpos[Math.min(wpos.length - 1, sc.restow.pos)];
      const bay = baysAt(call, pos)[0];
      const boxes: string[] = [];
      const rows = call.bays[bay].deck.map((st, r) => ({ r, h: st.length })).filter((x) => x.h < call.deckTiers).sort((a, b) => b.h - a.h || a.r - b.r);
      for (const { r } of rows.slice(0, sc.restow.boxes)) {
        this.putOnShip(call, bay, r, call.bays[bay].deck[r].length, true, 'TS', -2, 'BRENNMARK');
        boxes.push(call.bays[bay].deck[r][call.bays[bay].deck[r].length - 1]);
      }
      this.restow = { pos, bay, boxes, revealed: false, apron: [], x: call.berthX + call.bays[bay].dx, wis: [], card: false };
    }
    // Remain-on-board cargo for later ports (never touched here).
    for (const b of call.bays.map((_, i) => i).filter((i) => !worked.includes(i))) {
      for (const p of fillOrder(call.holdRows.length, call.holdTiers, 10)) this.putOnShip(call, b, p.row, p.tier, false, 'TS', -2, 'BRENNMARK');
      for (const p of fillOrder(call.deckRows.length, call.deckTiers, 7)) this.putOnShip(call, b, p.row, p.tier, true, 'TS', -2, 'BRENNMARK');
    }
    // Outbound boxes: exports pre-stacked in the yard (they arrived by truck over the previous days), or
    // transhipment boxes left by the previous call.
    if (!sc.transhipLoop || firstHere) {
      // Outbound 20' boxes in proportion to the 20' bays they'll fill.
      const n20 = big ? Math.round(nLoad * worked.filter((b) => call.bays[b].size === 20).length / worked.length) : 0;
      if (!sc.instantLandside) for (let i = 0; i < nLoad; i++) this.placeInYardRandom(this.newContainer(sc.transhipLoop ? 'TS' : 'EXP', id, line, 'SALTHOLM', i < n20 ? 20 : 40));
    }
    this.berths[berth].pending = null;
    call.statusSince = arriveAt;
    const already = visit?.v.alongside !== undefined;
    if (already) {
      // Already berthed before the game starts (D5): all fast, and work starts on the first tick.
      call.status = 'alongside'; call.x = bx; call.dy = 0; call.tAllFast = call.tArrived = call.tApproach = visit!.v.alongside! * 60; call.statusSince = arriveAt - 10 * 60;
      this.log('vessel', `${call.name} ${call.voyage} (${call.line}) alongside ${this.berths[berth].name.toLowerCase()} since ${hhmm(24 * 3600 + visit!.v.alongside! * 60)}, working`);
    } else this.log('vessel', `${call.name} ${call.voyage} (${call.line}) approaching Coldharbour, pilot on board`);
    // The bay list (MOVINS) arrives with her, so the split is planned before she is all fast (by the controller in an
    // Act, else by the planner), and the cranes can be waiting at their first bays when she berths.
    // Approach 15 min + lashers 10 min (the lifecycle's times): work can start about 25 min after arrival.
    this.startWork(call, arriveAt + (already ? 0 : 25 * 60));
  }

  /** Share of a bay's boxes stowed in the hold: the scenario's west-to-east ramp, else the usual share. */
  holdShare(call: VesselCall, bay: number, usual: number): number {
    const hs = this.scenario.holdShare;
    if (!hs) return usual;
    const last = Math.max(1, Math.max(...call.bays.map((b) => b.pos)));
    const f = call.bays[bay].pos / last;
    return hs[0] + (hs[1] - hs[0]) * f;
  }

  /** Bays with cargo to work this call (Feeder 500 with one crane: the first four; otherwise all of them). */
  workedBays(call: VesselCall): number[] { return this.scenario.vessel === 'feeder700' || this.quayCranes.length > 1 ? call.bays.map((_, i) => i) : [0, 1, 2, 3]; }

  putOnShip(call: VesselCall, bay: number, row: number, tier: number, deck: boolean, flow: Container['flow'], outCall: number, pod = 'COLDHARBOUR'): void {
    const c = this.newContainer(flow, outCall, call.line, pod, call.bays[bay].size);
    const st = deck ? call.bays[bay].deck[row] : call.bays[bay].hold[row];
    if (st.length !== tier) throw new Error('ship fill out of order');
    st.push(c.id);
    c.loc = { k: 'ship', vessel: call.id, bay, row, tier, deck };
  }

  /** Pre-stow (central planner, external): load slots with a weight-class category per slot, heavy low. */
  loadPlan(call: VesselCall): LoadSlot[] {
    const outbound = this.scenario.instantLandside
      ? Array.from({ length: this.scenario.load }, (_, i) => ({ wclass: (['H', 'M', 'L'] as WeightClass[])[i % 3], grossKg: 25000 - (i % 3) * 9000 }))
      : [...this.containers.values()].filter((c) => c.outCall === call.id);
    const all = this.workedBays(call);
    const byBay: { wclass: WeightClass; grossKg: number }[][] = all.map(() => []);
    // 20' boxes only go into 20' bays and 40' into 40' bays; each size is dealt separately.
    for (const feet of [40, 20] as const) {
      const worked = all.map((b, i) => ({ b, i })).filter((x) => call.bays[x.b].size === feet);
      const mine = outbound.filter((c) => ('iso' in c ? boxFeet((c as Container).iso) : 40) === feet);
      if (!worked.length || !mine.length) continue;
      const perBay = distribute(mine.length, worked.length);
      const sorted = [...mine].sort((a, b) => b.grossKg - a.grossKg);
      // Deal heaviest boxes round-robin so every bay gets heavy ones low.
      const lists = worked.map(() => [] as { wclass: WeightClass; grossKg: number }[]);
      let bi = 0;
      for (const c of sorted) { while (lists[bi].length >= perBay[bi]) bi = (bi + 1) % worked.length; lists[bi].push(c); bi = (bi + 1) % worked.length; }
      worked.forEach((x, k) => { byBay[x.i] = lists[k]; });
    }
    const worked = all;
    const slots: LoadSlot[] = [];
    worked.forEach((b, i) => {
      const boxes = byBay[i];
      const nHold = Math.min(Math.ceil(boxes.length * this.holdShare(call, b, 0.65)), call.holdRows.length * call.holdTiers);
      const hold = fillOrder(call.holdRows.length, call.holdTiers, nHold);
      const deck = fillOrder(call.deckRows.length, call.deckTiers, boxes.length - nHold);
      let k = 0;
      for (const p of hold) slots.push({ bay: b, row: p.row, tier: p.tier, deck: false, category: boxes[k++].wclass });
      for (const p of deck) slots.push({ bay: b, row: p.row, tier: p.tier, deck: true, category: boxes[k++].wclass });
    });
    return slots;
  }

  /** Positions with work for this call, west to east, and each one's instructions (ids in work order). */
  workByPos(): Map<number, number[]> {
    const call = this.calls[this.activeCall];
    const m = new Map<number, number[]>();
    if (!call) return m;
    for (const w of this.wis) {
      if (w.call !== call.id) continue;
      const p = call.bays[w.bay].pos;
      if (!m.has(p)) m.set(p, []);
      m.get(p)!.push(w.id);
    }
    return new Map([...m.entries()].sort((a, b) => a[0] - b[0]));
  }

  /** Why crane c can't work position pos from the start (the rail ends, or a parked crane in the way), or null. */
  planReach(c: Crane, pos: number): string | null {
    const call = this.calls[this.activeCall];
    if (c.berth !== this.cur) return `${c.name} is at ${this.berths[c.berth].name.toLowerCase()}, not on this ship`;
    const xs = baysAt(call, pos).map((b) => call.berthX + call.bays[b].dx), lo = Math.min(...xs), hi = Math.max(...xs);
    if (!canWork(c.id, this.cranes.length, { lo, hi }, this.railCfg)) return `${c.name} can't reach ${posLabel(call, pos)}: the other cranes can't get out of its way before the rail ends`;
    for (const j of this.quayCranes) {
      if (j === c || j.active || j.joinAt < 0) continue;
      if (j.id < c.id ? lo < j.x + (c.id - j.id) * CRANE_GAP : hi > j.x - (j.id - c.id) * CRANE_GAP) return `${c.name} can't reach ${posLabel(call, pos)} while ${j.name} is parked in the way (it joins later)`;
    }
    return null;
  }

  /** The controller's crane split (PLAN_SPLIT): checked, then each crane's queue. Before work starts only. */
  planSplit(groups: number[][]): string | null {
    const call = this.calls[this.activeCall];
    if (!this.playerSplit) return 'the supervisor plans the split here';
    if (!call || this.workFrom < 0) return 'no bay list yet';
    if (call.status !== 'approaching' && call.status !== 'alongside') return 'work has started: change the split on the lanes';
    if (!Array.isArray(groups) || groups.length !== this.cranes.length) return 'one list per crane';
    const byPos = this.workByPos();
    const seen = new Set<number>();
    for (const [c, g] of groups.entries()) for (const p of g) {
      if (!byPos.has(p)) return `no work at position ${p}`;
      if (seen.has(p)) return `${posLabel(call, p)} is given to two cranes`;
      seen.add(p);
      const why = this.planReach(this.cranes[c], p);
      if (why) return why;
    }
    const left = [...byPos.keys()].filter((p) => !seen.has(p));
    if (left.length) return `${left.map((p) => posLabel(call, p)).join(', ')} not given to a crane`;
    for (const cr of this.quayCranes) {
      cr.seq = groups[cr.id].flatMap((p) => byPos.get(p)!); cr.seqIdx = 0;
      this.renumber(cr);
    }
    this.refreshPlanTimes();
    this.splitOverride = true;
    const first = !this.splitSent;
    this.splitSent = true;
    const plan = this.quayCranes.map((cr) => `${cr.name} ${groups[cr.id].length ? groups[cr.id].map((p) => posLabel(call, p)).join(' ') : 'none'}`).join('; ');
    this.log('ops', `Controller: crane split ${first ? 'sent' : 'changed'}: ${plan}`);
    const now = call.status === 'alongside' && this.t >= this.workFrom;
    this.radio.announce('Supervisor', `${first ? 'Split received' : 'New split received'}. Gangs ${now ? 'starting now' : `start at ${hhmm(this.workFrom)}`}.`, 'info', null);
    return null;
  }

  /** The even split by moves (step A), as crane id -> positions (also a bot's plan in tests). */
  evenGroups(): number[][] {
    const byPos = this.workByPos(), posList = [...byPos.keys()];
    const groups: number[][] = this.cranes.map(() => []);
    const active = this.quayCranes.filter((c) => c.active);
    const moves = posList.map((p) => byPos.get(p)!.filter((id) => this.wis[id].kind === 'DSCH' || this.wis[id].kind === 'LOAD').length);
    const total = moves.reduce((a, b) => a + b, 0) || 1;
    let before = 0;
    posList.forEach((p, i) => {
      const k = Math.min(active.length - 1, Math.floor(((before + moves[i] / 2) / total) * active.length));
      before += moves[i];
      // A crane due to join later stays where it is parked till it joins (RAIL_RULES TC8): a position only reachable
      // past it goes to the nearest crane that can reach it (often the joining crane itself, BACKLOG #36).
      const reaches = (c: Crane) => this.planReach(c, p) === null;
      const who = reaches(active[k]) ? active[k] : [...this.quayCranes].filter(reaches).sort((a, b) => Math.abs(a.id - active[k].id) - Math.abs(b.id - active[k].id))[0] ?? active[k];
      groups[who.id].push(p);
    });
    return groups;
  }

  /**
   * BACKLOG #79: the controller of berth `to` and the next berth's end crane: call it over now (D3's hand-over), once
   * it has no bays left there ("when free"), take a "when free" call back, or plan its bays here before it comes.
   */
  private incomingCommand(c: Command, cr: Crane, to: number): string | null {
    const from = this.berths[cr.berth], dst = this.berths[to];
    if (!from || !dst || Math.abs(cr.berth - to) !== 1) return `${cr.name} can't come to ${dst ? dst.name.toLowerCase() : 'that berth'}`;
    const pend = this.pendingHands.find((h) => h.crane === cr.id && h.to === to && h.free);
    const coming = !!pend || cr.handTo === to;
    if (c.type === 'CANCEL_CALL') {
      if (!pend) return cr.handTo === to ? `${cr.name} is already on its way` : `${cr.name} wasn't called`;
      this.pendingHands = this.pendingHands.filter((h) => h !== pend);
      this.log('ops', `Controller: call for ${cr.name} taken back`);
      return null;
    }
    if (c.type === 'PLAN_INCOMING') {
      const end = to > cr.berth ? from.cranes[from.cranes.length - 1] : from.cranes[0];
      if (!coming && (end !== cr || from.cranes.length < 2)) return `${cr.name} can't come to ${dst.name.toLowerCase()}`;
      const err = this.inBerth(to, () => {
        const call = this.calls[this.activeCall];
        if (!call || call.status !== 'working') return 'no ship being worked';
        for (const pos of c.pos) {
          const src = this.quayCranes.find((k) => this.cranePositions(k, k.seqIdx).includes(pos));
          if (!src) return `bay position ${pos} is not in any crane's queue`;
          if (!this.movable(src, pos)) return `${posLabel(call, pos)} is already started (tractors are on their way for its boxes)`;
        }
        return null;
      });
      if (err) return err;
      cr.planned = [...new Set(c.pos)]; cr.planTo = to;
      this.inBerth(to, () => { const call = this.calls[this.activeCall]; this.log('ops', `Controller: planned for ${cr.name} once it comes: ${cr.planned!.length ? cr.planned!.map((p) => posLabel(call, p)).join(' ') : 'no bays'}`); });
      return null;
    }
    if (c.type !== 'CALL_CRANE') return 'not a call';
    if (coming) return `${cr.name} is already called`;
    if (c.when !== 'free') { const err = this.inBerth(cr.berth, () => this.handCrane(cr.id, to, 'Controller')); if (!err && pend) this.pendingHands = this.pendingHands.filter((h) => h !== pend); return err; }
    // When free: the same rules as a hand-over, checked now (end crane, not its berth's last), then it waits for its bays.
    const end = to > cr.berth ? from.cranes[from.cranes.length - 1] : from.cranes[0];
    if (end !== cr) return `only ${end.name} can come: the cranes can't pass each other`;
    if (from.cranes.length < 2) return `${cr.name} is ${from.name.toLowerCase()}'s last crane`;
    if (cr.downUntil >= 0 || cr.breakPending > 0) return `${cr.name} is broken down`;
    this.pendingHands.push({ crane: cr.id, to, at: this.t, free: true });
    this.log('ops', `Controller: ${cr.name} to come to ${dst.name.toLowerCase()} once its bays at ${from.name.toLowerCase()} are done`);
    this.radio.announce(`${from.name} supervisor`, `${cr.name} comes to you when it's done here.`, 'info', cr);
    return null;
  }

  /** D3: the scenario's hand-overs, each tried once a minute from its time until the rule lets it go. */
  handTick(): void {
    for (const h of this.pendingHands) {
      if (this.t < h.at - 1e-9 || this.tick % Math.round(60 / DT) !== 0) continue;
      const cr = this.cranes[h.crane];
      if (!cr || cr.berth === h.to) { h.at = Infinity; continue; }
      // BACKLOG #79, "when free": not while it still has bays (or a lift in hand) on a ship being worked there.
      if (h.free) { const call = this.calls[this.berths[cr.berth].call]; if (call && call.status === 'working' && cr.active && (cr.seqIdx < cr.seq.length || (cr.program && !cr.yielding))) continue; }
      if (this.inBerth(cr.berth, () => this.handCrane(h.crane, h.to, h.free ? 'Controller' : 'Shift manager')) === null) h.at = Infinity;
    }
    this.pendingHands = this.pendingHands.filter((h) => h.at < Infinity);
  }

  /**
   * D5 (scenario craneReturn): a berth with no ship to work (none working, berthing or due in) hands its end crane
   * back to a neighbour with a ship and fewer cranes than her own. SIMPLIFIED: the shift manager's obvious move, done at
   * once (REAL: cranes go where the work is; step E makes it the player's or the NPC shift manager's call).
   */
  returnTick(): void {
    const home = this.scenario.berthCranes ?? [];
    const busy = (b: Berth) => { const c = this.calls[b.call]; return (!!c && c.status !== 'gone' && c.status !== 'departing' && c.status !== 'finishing') || !!b.pending || this.anchorage.some((a) => (a.visit.berth ?? 0) === b.id) || this.expected.some((e) => (e.visit.berth ?? 0) === b.id && e.at <= this.t + 3600); };
    for (const b of this.berths) {
      if (b.cranes.length <= (home[b.id] ?? 0) || busy(b)) continue;
      for (const n of [this.berths[b.id + 1], this.berths[b.id - 1]]) {
        if (!n || !busy(n) || n.cranes.length >= (home[n.id] ?? 0)) continue;
        const end = n.id > b.id ? b.cranes[b.cranes.length - 1] : b.cranes[0];
        if (!end || (end.handTo !== undefined && end.handTo >= 0) || end.seqIdx < end.seq.length) continue;
        if (this.inBerth(b.id, () => this.handCrane(end.id, n.id, 'Shift manager')) === null) break;
      }
    }
  }

  /** Act I · 5: the engineers revise their estimate 30 min before it (or say it's done, if sooner). */
  maintTick(cr: Crane): void {
    const m = this.maint;
    if (!m || m.crane !== cr.id || m.revised || m.pulled >= 0) return;
    if (this.t < Math.min(m.truth, m.guess - 30 * 60)) return;
    m.revised = true;
    cr.joinAt = m.truth;
    const d = Math.round((m.truth - m.guess) / 60);
    const msg = m.truth <= this.t ? `${cr.name}'s maintenance is done${d < -2 ? `, ${-d} min early` : ''}. It's yours.`
      : d > 2 ? `${cr.name}: we need longer than we said. Now about ${hhmm(m.truth)}, ${d} min later.` : `${cr.name}: on course, done about ${hhmm(m.truth)}.`;
    this.radio.announce('Engineer', msg, d > 2 ? 'warn' : 'info', cr);
    this.log('crane', `Engineer: ${cr.name} maintenance ${m.truth <= this.t ? 'done' : `now due ~${hhmm(m.truth)}`}`);
  }

  startWork(call: VesselCall, base = this.t): void {
    const loads = this.loadPlan(call);
    const workedPos = new Set(this.workedBays(call).map((b) => call.bays[b].pos));
    const posList = positions(call).filter((q) => workedPos.has(q));
    // Instructions per bay position (ids in position order, west to east).
    const rob = new Set(this.restow?.boxes ?? []);
    const byPos = posList.map((p) => positionWorkSequence(call, p, loads).filter((w) => !(w.kind === 'DSCH' && w.container && rob.has(w.container))).map((w) => {
      const wi: WI = { ...w, id: this.wis.length, call: call.id, crane: -1, seq: -1, order: -1 };
      wi.from = wi.kind === 'DSCH' ? bayPos(call, wi.bay, wi.row, wi.tier, wi.deck) : wi.kind === 'LOAD' ? '(yard)' : wi.kind === 'HATCH_OFF' ? `hatch ${posLabel(call, call.bays[wi.bay].pos)}` : 'apron';
      wi.to = wi.kind === 'LOAD' ? bayPos(call, wi.bay, wi.row, wi.tier, wi.deck) : wi.kind === 'DSCH' ? '(yard)' : wi.kind === 'HATCH_OFF' ? 'apron' : `hatch ${posLabel(call, call.bays[wi.bay].pos)}`;
      this.wis.push(wi);
      return wi;
    }));
    // Which cranes work her from the start; the rest join later (parked until then).
    for (const cr of this.quayCranes) {
      const join = this.scenario.craneJoins?.find((j) => j.crane === cr.id);
      // E0: with a gang pool a crane keeps its gang (or its lack of one, or the gang on its way) from ship to ship.
      if (this.pool && !join) continue;
      cr.active = !join;
      cr.joinAt = join ? base + join.after : -1;
      if (join?.maint) {
        // Its own random stream, so nothing else in the run changes. The real finish: 15% early to 25% late on the
        // time left (overruns run long more often than short); if called off, a failure 60-180 min later, 20-45 min.
        const r = Rng.create(`maint|${this.seed}`);
        const left = base + join.after - this.t;
        this.maint = { crane: cr.id, guess: base + join.after, truth: Math.round(this.t + left * (0.85 + 0.4 * r.next())), revised: false, pulled: -1,
          failRoll: r.next(), failAfter: r.int(60, 180) * 60, failMin: r.int(20, 45), failed: false };
      }
      cr.seq = []; cr.seqIdx = 0; cr.orderBase = cr.nextOrder;
      const br = this.scenario.craneBreaks?.find((b) => b.crane === cr.id);
      if (br) this.pendingBreaks.push({ crane: cr.id, at: base + br.after, minutes: br.minutes });
    }
    this.workFrom = base;
    if (this.playerSplit) {
      // The controller plans the split (PLAN_SPLIT); until then no crane has bays and work can't start.
      if (this.scenario.lateBox) this.lateAt = base + this.scenario.lateBox.after;
      if (this.scenario.lashHold) this.lashAt = base + this.scenario.lashHold.after;
      if (this.scenario.lastBoxBy) call.deadline = Math.ceil((base + this.scenario.lastBoxBy * 60) / 300) * 300;
      else if (call.sailBy >= 0) call.deadline = call.tide ? tideDeadline(call.sailBy) : Math.ceil((call.sailBy - 20 * 60) / 300) * 300;
      this.lastSplitT = base; this.nextSplitCheck = base + CHECK_EVERY;
      this.planNagAt = base;
      this.log('edi', `MOVINS/COPRAR received for ${call.name}: ${byPos.flat().filter((w) => w.kind === 'DSCH').length} discharge, ${byPos.flat().filter((w) => w.kind === 'LOAD').length} load. Crane split to plan; gangs on at ${hhmm(base)}.`);
      return;
    }
    // Even split (by moves) into contiguous runs of positions, west to east (REAL practice: no crane crosses another).
    let active = this.quayCranes.filter((c) => c.active);
    // E0: no crane here has a gang: the bays go to the cranes with one on its way, else to all of them to wait for one.
    if (!active.length) active = this.quayCranes.filter((c) => c.joinAt >= 0);
    if (!active.length) active = [...this.quayCranes];
    const moves = byPos.map((l) => l.filter((w) => w.kind === 'DSCH' || w.kind === 'LOAD').length);
    const total = moves.reduce((a, b) => a + b, 0) || 1;
    let before = 0;
    byPos.forEach((list, i) => {
      const k = Math.min(active.length - 1, Math.floor(((before + moves[i] / 2) / total) * active.length));
      before += moves[i];
      // A crane due to join later stays where it is parked till it joins (RAIL_RULES TC8): a position only reachable
      // past it goes to the nearest crane that can reach it (often the joining crane itself, BACKLOG #36).
      const xs = baysAt(call, posList[i]).map((b) => call.berthX + call.bays[b].dx), lo = Math.min(...xs), hi = Math.max(...xs);
      const reaches = (c: Crane) => canWork(c.id, this.cranes.length, { lo, hi }, this.railCfg) && this.quayCranes.every((j) => j === c || j.active || j.joinAt < 0 || (j.id < c.id ? lo >= j.x + (c.id - j.id) * CRANE_GAP : hi <= j.x - (j.id - c.id) * CRANE_GAP));
      const who = reaches(active[k]) ? active[k] : [...this.quayCranes].filter(reaches).sort((a, b) => Math.abs(a.id - active[k].id) - Math.abs(b.id - active[k].id))[0] ?? active[k];
      who.seq.push(...list.map((w) => w.id));
    });
    for (const cr of this.quayCranes) this.renumber(cr);
    // The berth supervisor's split (step B): by expected time, not by count of moves.
    this.refreshPlanTimes();
    if (active.length > 1 && this.supervisor) this.replan();
    this.lastSplitT = base; this.nextSplitCheck = base + CHECK_EVERY;
    // The scripted late box and lashing hold are berth 1's (D5: not the other berth's ships too).
    if (this.scenario.lateBox && this.cur === 0) this.lateAt = base + this.scenario.lateBox.after;
    if (this.scenario.lashHold && this.cur === 0) this.lashAt = base + this.scenario.lashHold.after;
    const by = this.scenario.lastBoxBy;
    if (by) call.deadline = Math.ceil((base + by * 60) / 300) * 300;
    // D2: a scheduled ship's last box is due 20 min before she should sail (the lashers' and pilot's time, as in her lifecycle).
    if (call.sailBy >= 0) call.deadline = call.tide ? tideDeadline(call.sailBy) : Math.ceil((call.sailBy - 20 * 60) / 300) * 300;
    this.log('edi', `MOVINS/COPRAR received for ${call.name}: ${byPos.flat().filter((w) => w.kind === 'DSCH').length} discharge, ${byPos.flat().filter((w) => w.kind === 'LOAD').length} load. Sequence built.`);
    if (this.quayCranes.length > 1) {
      const plan = this.quayCranes.map((cr) => {
        const ps = this.cranePositions(cr);
        return `${cr.name} ${ps.length ? ps.map((p) => posLabel(call, p)).join(' ') : cr.joinAt >= 0 ? 'joins later' : 'parked'}`;
      });
      this.log('ops', `Crane split: ${plan.join('; ')}`);
    }
  }

  /** The rail rules' orders this tick (docs/plans/RAIL_RULES.md, src/sim/quay/rail.ts), by crane id. */
  railOrders: RailOrder[] = [];
  /**
   * Measured tractor need (rail rework R6, owner: "measured need for the cap and forecast"). Per tractor: when it was
   * given a crane's job, and seconds since then spent queuing for that crane (under it, or blocked on the way in).
   * Per crane: smoothed round trip a tractor is away on its jobs (yard waits included, queuing at the crane not) and
   * the crane's own cycle (its waits excluded). Need = round trip / cycle.
   */
  held: { since: number; crane: number; queued: number }[] = [];
  /** Per yard stand taken for a load pickup: when its tractor was sent (for StdTimes.observeFeed, BACKLOG #52). */
  loadBooked: Record<number, number> = {};
  /** Q5 stack-choice cost per box due soon buried (a field for tests). */
  dueSoonCost = DUE_SOON_COST;
  /** When each boxless load tractor was first sent to the yard (YARD_RULES P5: ties in urgency, longest waiting first). */
  yardSince: Record<number, number> = {};
  tripAvg: number[] = [];
  cycleAvg: number[] = [];

  fingerprint(): string {
    const parts: string[] = [this.t.toFixed(1), this.eventsHash];
    for (const v of this.traffic.vehicles) parts.push(`${v.id}:${v.s.toFixed(3)}:${v.v.toFixed(3)}:${v.route.join(',')}`);
    for (const cr of this.cranes) parts.push(`${cr.id ? `c${cr.id}` : 'c'}:${cr.x.toFixed(3)},${cr.trolleyY.toFixed(3)},${cr.hoistZ.toFixed(3)}`);
    for (const r of this.rs) parts.push(`r${r.id}:${r.x.toFixed(3)}`);
    const ids = [...this.containers.keys()].sort();
    for (const id of ids) parts.push(id + JSON.stringify(this.containers.get(id)!.loc));
    return fnv1a(parts.join('|'));
  }
}

const LINES = ['Northwind Lines', 'Tidewater Feeders', 'Kestrel Shipping'];
const VESSEL_NAMES = ['MV Ardent Tern', 'MV Saltholm Trader', 'MV Grey Plover', 'MV Brennmark', 'MV Coldwater Spirit', 'MV Northern Lark'];

for (const S of [ShipPlanSystem, CraneSystem, TractorSystem, TransferSystem, ReachStackerSystem]) {
  for (const k of Object.getOwnPropertyNames(S.prototype)) if (k !== 'constructor') Object.defineProperty(Sim.prototype, k, Object.getOwnPropertyDescriptor(S.prototype, k)!);
}

/** Odds that a crane called off unfinished maintenance breaks down later in the night (INVENTED, A-058). */
export const MAINT_FAIL_ODDS = 0.4;

export function createSim(scenario: Scenario, seed: number | string): Sim { return new Sim(scenario, seed); }
