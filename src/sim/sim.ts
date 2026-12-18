import EQ from '../data/equipment.json';
import { fnv1a, Rng } from './rng';
import { makeContainerNumber, formatContainerNumber } from './iso6346';
import { buildLayout, Layout } from './layout';
import { Traffic, Vehicle } from './traffic';
import { Program, Action, trapTime, trapFrac } from './program';
import { YardBlock } from './yard';
import { StdTimes } from './quay/stdtimes';
import { bestSplit } from './quay/forecast';
import { CHECK_EVERY, supervise, SplitWhy } from './quay/supervisor';
import { bayPos, baysAt, boxFeet, emptyBays, FEEDER_700, fillOrder, LoadSlot, mixedBays, positions, posLabel, positionWorkSequence, rowY, setHatch, slotBaseZ, VESSEL_CLASS } from './vessel';
import type { Container, GateAction, GateCase, GateReason, LogEvent, Tractor, TractorLeg, Truck, VesselCall, WeightClass, WI, YardTrace } from './types';
import { Landside, TRUCK_ID0 } from './landside';
import { blockedBoxes } from './stint';
import type { Scenario } from './scenarios';
import { Radio } from './radio';
import { railDecide, canWork, type RailConfig, type RailCrane, type RailMove, type RailOrder } from './quay/rail';

const V = <T>(x: { value: T }) => x.value;
const DT = V(EQ.sim.tickSeconds);
/** Smoothed average: a fifth of the way to each new sample. */
const ewma = (avg: number, x: number) => avg + 0.2 * (x - avg);
/** Wait reason while a crane in convoy closes up to its spot behind the one ahead. */
/** Most tractors out on the quay for one crane (several cranes): one under it, two queued. INVENTED (A-041). */
export const RELEASED = 3;
/** Lane a crane's queue needs before the shared road, m: the queue limit of tractors nose to tail (follows RELEASED and
 * the tractor's length and gap). */
export const queueRoomNeeded = (): number => RELEASED * V(EQ.tractor.length) + (RELEASED - 1) * V(EQ.tractor.gap);
export const TRACTOR_LENGTH = V(EQ.tractor.length);
/** A stopped crane lets the empty tractor at the front of its queue go when it expects to wait longer than this many
 * of its round trips (owner, R6). INVENTED (A-041). */
const LONG_WAIT_TRIPS = 1.5;
const CLOSE_UP = 'closing up behind the crane ahead';
/** The rail rules' settings (RAIL_RULES.md; R8 "setting off behind" is the CONVOY switch). */
export const RAIL_CFG: RailConfig = { gap: 20, min: 20, max: 395, behind: false };
/** Cranes set off behind a neighbour moving the same way (BACKLOG #26, RAIL_RULES R8). On again in rail rework R6. */
export const CONVOY = true;
RAIL_CFG.behind = CONVOY;
/** Fixed tractors: serve the crane with fewest tractors on its work first. On again in rail rework R6. */
export const FAIR_FIXED = true;
const Z_CLEAR = 16; // STS travel height (box bottom), m above quay
const Z_CHASSIS = 1.5; // box bottom on a chassis
const Z_HATCH_SHIP = 1.0;
const RS_CARRY_Z = 1.0;

export type Spot = { bay: number; row: number };
/** A reach-stacker order: the same vocabulary for the player and the automatic driver. */
/** Crane wait reason when the yard queue is full (A-033). */
export const YARD_WAIT = 'waiting for yard (yard queue full)';
/** Laden tractors that may queue on the crane lane for a transfer point (INVENTED size, A-033). */
export const YARD_QUEUE_CAP = 4;
/**
 * Closest two STS crane centres may come on the rail (A-035): enough for cranes to work every other 40' position, with
 * one position between them (REAL rule of thumb, "about one bay"). The portal is drawn 19 m wide to suit (SIMPLIFIED).
 */
export const CRANE_GAP = 20;
/** The planner re-forecasts (refreshes planTimes) this often, s (INVENTED, A-036). */
export const REFORECAST_EVERY = 600;
/** Rail limits for crane centres along the quay. */
export const RAIL_MIN = 20, RAIL_MAX = 395;
/** Half a crane's portal along the quay, m (A-035: 19 m wide, so cranes 20 m apart can work every other 40 ft position). */
export const PORTAL_HALF = 9.5;

/** Pooled dispatch: share weight of the favoured crane (INVENTED, A-035). */
export const FAVOUR_WEIGHT = 1.6;

export type RsOrder =
  | { k: 'take'; stand: number; to: Spot } // lift the box off the vehicle at a transfer point, land it on a stack
  | { k: 'give'; from: Spot; stand: number } // top box of a stack onto the vehicle at a transfer point
  | { k: 'shift'; from: Spot; to: Spot }; // move a top box to another stack (rehandle / housekeeping)

export type Command =
  | { type: 'HOLD_CRANE' } | { type: 'RELEASE_CRANE' }
  | { type: 'RS_ORDER'; rs: number; order: RsOrder }
  | { type: 'RS_CANCEL'; rs: number; index?: number } // drop a queued order (by position; without: the last one)
  | { type: 'RS_MOVE'; rs: number; index: number; by: number } // move a queued order up (-1) or down (+1) the queue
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
  | { type: 'SPLIT_AUTO' }
  /** Dev/testing: berth supervisor on (step B) or off (step A's even split, no re-splits). */
  | { type: 'DEV_SUPERVISOR'; on: boolean }
  /** Tractor dispatch: pooled (favour one crane, or -1 for the long crane) or fixed (numbers per crane, or even). */
  | { type: 'TRACTOR_MODE'; mode: 'pooled' | 'fixed'; favour?: number; sizes?: number[] };

export type Client = { kind: 'tractor'; t: Tractor; stand: number } | { kind: 'truck'; k: Truck; stand: number };
export { TRUCK_ID0 };

export interface Crane {
  id: number; name: string;
  x: number; trolleyY: number; hoistZ: number;
  load: string | null; // container id, 'HATCH' or null
  hatchBay: number;
  program: Program | null;
  wi: number;
  held: boolean;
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
  /** Waiting on another crane along the rail: who, the stretch needed, since when. */
  railWait: { by: number; lo: number; hi: number; since: number } | null;
  /** Where a crane moving aside is going (rail order, R6). */
  yieldTo: number;
  /** Setting off behind this neighbour (R8), or -1: it never closes inside the gap. */
  convoy: number;
  /** Rail request time T (RAIL_RULES R3), carried between ticks; null: no request. */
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
  stats: { moves: number; tFirst: number; tLast: number; waitTractor: number; waitYard: number; waitRail: number; down: number };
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
  stats: { takes: number; gives: number; shifts: number };
  /** Progress of the current order: 0 nothing changed yet, 1 box lifted, 2 box landed. */
  phase: number;
}

export interface Kpi {
  craneMovesTotal: number;
  hatchMoves: number;
  craneWaitTractor: number;
  craneWaitYard: number;
  /** Seconds a crane waited for another crane to clear the rail (step A). */
  craneWaitRail: number;
  /** Seconds of crane breakdown. */
  craneDown: number;
  craneHeld: number;
  rehandles: number;
  rsProductive: number;
  rsBusy: number;
  callsCompleted: number;
  lastCallGcr: number;
  departedBoxes: number;
  createdBoxes: number;
  /** Seconds a vehicle stood ready at a transfer point waiting for the reach stacker, per yard zone. */
  tpWait: number[];
}

/** Snapshot taken when the player takes over, so the debrief counts only the stint. */
export interface StintSnap { t: number; kpi: Kpi; rsStats: RS['stats'][]; rsIdle: number[]; blocked: number[] }

interface PendingCall { id: number; arriveAt: number }

export class Sim {
  t = 0;
  tick = 0;
  readonly rng: Rng;
  private rngGen: Rng;
  private rngOps: Rng;
  layout: Layout;
  traffic: Traffic;
  yard: YardBlock;
  containers = new Map<string, Container>();
  calls: VesselCall[] = [];
  activeCall = -1;
  wis: WI[] = [];
  /** STS cranes on the rail, west to east (STS1 = 0). They never pass each other. */
  cranes: Crane[] = [];
  /** STS1 (one-crane code paths and views). */
  get crane(): Crane { return this.cranes[0]; }
  /** STS1's work queue (one-crane views). */
  get craneSeq(): number[] { return this.cranes[0].seq; }
  get seqIdx(): number { return this.cranes[0].seqIdx; }
  /** Tractor dispatch (A4): pooled with a favoured crane (-1: the long crane), or fixed to cranes. */
  tractorMode: 'pooled' | 'fixed';
  favour = -1;
  /** Berth supervisor on (step B: splits by expected time and re-splits on events) or off (step A's even split). */
  supervisor = true;
  /** Events for the supervisor to look at this tick (a crane down, repaired, joining). */
  splitDue: { why: SplitWhy; crane: number }[] = [];
  /** Last re-split, and the next drift check (sim time). */
  lastSplitT = -Infinity;
  nextSplitCheck = 0;
  /** The player has the split (step B, B7): the supervisor suggests instead of moving bays. */
  splitOverride = false;
  /** Re-splits so far (for tests, the debrief and the dev panel). */
  splits: { t: number; why: SplitWhy; what: string }[] = [];
  /** The planner's standard times per kind of crane move (learned from finished moves; step B). */
  stdTimes = new StdTimes();
  /**
   * The planner's working copy of the standard times: refreshed every REFORECAST_EVERY and on a breakdown, repair or join
   * (as a planner re-forecasts), not after every move, so the forecast doesn't jump with each odd lift.
   */
  planTimes = new StdTimes();
  /** When planTimes was last refreshed (sim time). */
  planTimesAt = 0;
  refreshPlanTimes(): void { this.planTimes = this.stdTimes.clone(); this.planTimesAt = this.t; }
  /** Fixed: tractors wanted per crane (null: even among the cranes with work). */
  fixedPlan: number[] | null = null;
  rs: RS[] = [];
  tractors: Tractor[] = [];
  events: LogEvent[] = [];
  eventsHash = '0';
  kpi: Kpi = { craneMovesTotal: 0, hatchMoves: 0, craneWaitTractor: 0, craneWaitYard: 0, craneWaitRail: 0, craneDown: 0, craneHeld: 0, rehandles: 0, rsProductive: 0, rsBusy: 0, callsCompleted: 0, lastCallGcr: 0, departedBoxes: 0, createdBoxes: 0, tpWait: [0, 0, 0, 0] };
  commandLog: { t: number; cmd: Command }[] = [];
  private pendingCmds: Command[] = [];
  private serial = 100000;
  private pending: PendingCall | null = null;
  /** Scenario breakdowns still to come (sim time). */
  private pendingBreaks: { crane: number; at: number; minutes: number }[] = [];
  private leaving: { stand: number; veh: number }[] = [];
  /** Yard queue (A-033): laden tractors that left the crane before a transfer point was free, in order. */
  yardQueue: number[] = [];
  /** Last time anything progressed (for the stall detector). */
  lastProgressT = 0;
  landside: Landside | null = null;
  /** Last command rejected (for the UI). */
  lastReject: { t: number; msg: string } | null = null;
  stintSnap: StintSnap | null = null;
  private stintOverLogged = false;
  /** Causal traces for buried boxes (newest last, capped). */
  traces: YardTrace[] = [];
  /** Boxes dug off a box that a vehicle is waiting for, until it is handed over. */
  private digs = new Map<string, YardTrace['digs']>();
  /** Radio calls, map signals and health samples: read-only observer (impact part 2). */
  readonly radio: Radio;

  constructor(public scenario: Scenario, public seed: number | string) {
    this.rng = Rng.create(seed);
    this.rngGen = this.rng.fork('gen');
    this.rngOps = this.rng.fork('ops');
    const nCranes = Math.max(1, scenario.cranes ?? 1);
    this.layout = buildLayout({ zones: scenario.reachStackers, tractors: Math.max(1, scenario.tractors), landside: !!scenario.landside, cranes: nCranes });
    this.traffic = new Traffic(this.layout.net, { accel: V(EQ.tractor.accel), decel: V(EQ.tractor.decel), gap: V(EQ.tractor.gap), dt: DT });
    this.yard = new YardBlock(this.layout.block, V(EQ.reachStacker.maxTiersByRow));
    this.tractorMode = scenario.tractorMode ?? 'pooled';
    // STS1 starts over the ship's bow (as with one crane); the others are parked east, a crane's width apart.
    for (let k = 0; k < nCranes; k++) {
      const x = k === 0 ? 125 : RAIL_MAX - (nCranes - 1 - k) * 35;
      const laneY = this.layout.laneY.cranes[k];
      this.cranes.push({
        id: k, name: `STS${k + 1}`, x, trolleyY: laneY, hoistZ: Z_CLEAR, load: null, hatchBay: -1, program: null, wi: -1, held: false, waitReason: null,
        seq: [], seqIdx: 0, lane: this.layout.craneLanes[k], laneY, releasedThrough: -1, passedThrough: -1, nextOrder: 0, orderBase: 0,
        active: true, joinAt: -1, target: x, downUntil: -1, downGuess: -1, breakPending: 0, yielding: false, yieldTo: -1, convoy: -1, railT: null, railPos: null, railMove: null, railWait: null, wiStart: -1, wiWait: 0, wiRail: 0,
        stats: { moves: 0, tFirst: -1, tLast: -1, waitTractor: 0, waitYard: 0, waitRail: 0, down: 0 },
      });
    }

    // Reach stackers, one per zone; bodies cannot overlap because zones don't overlap.
    const half = 2.5;
    this.layout.block.zones.forEach((z, i) => {
      this.rs.push({ id: i, name: `RS${i + 1}`, zone: i, x: (z.x0 + z.x1) / 2, z: RS_CARRY_Z, xmin: z.x0 + half + 0.5, xmax: z.x1 - half - 0.5, load: null, program: null, job: null, reachRow: 0, manual: false, orders: [], current: null, lastError: null, idle: 0, stats: { takes: 0, gives: 0, shifts: 0 }, phase: 0 });
    });

    // Tractors start parked in the pool.
    const pool = this.layout.net.stands.filter((s) => s.kind === 'pool');
    for (let i = 0; i < scenario.tractors; i++) {
      const st = pool[i];
      const veh = this.traffic.spawn(i, `T${i + 1}`, V(EQ.tractor.length), V(EQ.tractor.width), V(EQ.tractor.maxSpeed), st.link, st.stopS);
      st.bookedBy = i;
      this.tractors.push({ id: i, name: `T${i + 1}`, veh, load: null, wi: -1, leg: 'inPool', stand: st.id, decided: -1, legSince: 0, waitReason: null, fixedTo: -1 });
    }

    this.seedYard();
    if (scenario.calls > 0) this.createCall(0, 0);
    if (scenario.landside) this.landside = new Landside(this, scenario.landside);
    this.radio = new Radio(this);
  }

  // ---------------------------------------------------------------- public API
  dispatch(cmd: Command): void { this.pendingCmds.push(cmd); }

  step(): void {
    for (const c of this.pendingCmds) this.applyCommand(c);
    this.pendingCmds = [];
    this.stintTick();
    this.vesselLifecycle();
    if (this.cranes.length > 1) this.railTick();
    for (const cr of this.cranes) this.stepCrane(cr);
    for (const r of this.rs) this.stepRS(r);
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
    if (this.cranes.length > 1 && this.t - this.planTimesAt >= REFORECAST_EVERY) this.refreshPlanTimes();
    if (this.cranes.length > 1 && this.supervisor) supervise(this);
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

  private applyCommand(c: Command): void {
    this.commandLog.push({ t: this.t, cmd: c });
    if (c.type === 'HOLD_CRANE' && !this.crane.held) { this.crane.held = true; this.log('ops', 'Controller: STS1 on hold (finishes current move)'); }
    if (c.type === 'RELEASE_CRANE' && this.crane.held) { this.crane.held = false; this.log('ops', 'Controller: STS1 released'); }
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
    if (c.type === 'DEV_CALL_CRANE') {
      const cr = this.cranes[c.crane];
      const call = this.calls[this.activeCall];
      if (!cr || cr.active) return this.reject(cr ? `${cr.name} is already working` : 'no such crane');
      if (!call || call.status !== 'working') return this.reject('no ship being worked');
      this.joinCrane(cr);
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
    if (c.type === 'SPLIT_AUTO') {
      if (!this.splitOverride) return this.reject('the supervisor already has the split');
      this.splitOverride = false;
      this.log('ops', 'Controller: split handed back to the supervisor');
      this.splitDue.push({ why: 'hand', crane: -1 });
    }
    if (c.type === 'TRACTOR_MODE') {
      // Into fixed: a tractor busy for a crane stays with that crane (changes come only between trips).
      if (c.mode === 'fixed' && this.tractorMode !== 'fixed') for (const t of this.tractors) t.fixedTo = t.wi >= 0 ? this.wis[t.wi].crane : -1;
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

  private reject(msg: string): void { this.lastReject = { t: this.t, msg }; this.log('cmd', `Not possible: ${msg}`); }

  // ---------------------------------------------------------------- stints
  /** Stint state: who is in charge of what (the player takes over at stint.start). */
  get stintActive(): boolean { const s = this.scenario.stint; return !!s && this.t >= s.start; }
  get stintEnded(): boolean { const s = this.scenario.stint; return !!s && this.t >= s.start + s.length; }
  private stintTick(): void {
    const s = this.scenario.stint;
    if (!s) return;
    if (!this.stintSnap && this.t >= s.start - 1e-9) {
      if (s.role === 'yard' && s.rs !== undefined) { this.rs[s.rs].manual = true; }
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

  private placeInYardRandom(c: Container): void {
    for (let tries = 0; tries < 1000; tries++) {
      const bay = this.rngGen.int(0, this.yard.g.bays - 1);
      const row = this.rngGen.int(0, this.yard.g.rows - 1);
      const st = this.yard.stacks[bay][row];
      if (st.length < this.yard.maxTiers[row]) { st.push(c.id); c.loc = { k: 'yard', bay, row, tier: st.length - 1 }; c.yIn = { t: this.t, by: 'before' }; return; }
    }
    throw new Error('yard full while seeding');
  }

  private seedYard(): void {
    for (let i = 0; i < this.scenario.backgroundImports; i++) this.placeInYardRandom(this.newContainer('IMP', -1, this.rngGen.pick(LINES), 'COLDHARBOUR'));
  }

  // ---------------------------------------------------------------- vessel calls
  private createCall(id: number, arriveAt: number): void {
    const sc = this.scenario;
    const nameBase = VESSEL_NAMES[id % VESSEL_NAMES.length];
    const line = LINES[id % LINES.length];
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
      x: 100 + 520, berthX: 100, bays, holdRows: VESSEL_CLASS.holdRows, deckRows: VESSEL_CLASS.deckRows,
      holdTiers: VESSEL_CLASS.holdTiers, deckTiers: VESSEL_CLASS.deckTiers, loa: big ? FEEDER_700.loa : VESSEL_CLASS.loa, beam: VESSEL_CLASS.beam,
      tAllFast: -1, tFirstMove: -1, tLastMove: -1, tDeparted: -1, moves: 0, statusSince: arriveAt, deadline: -1,
    };
    this.calls.push(call);
    this.activeCall = this.calls.length - 1;
    const worked = this.workedBays(call);
    // Inbound cargo for Coldharbour in the worked bays.
    const perBay = distribute(sc.discharge, worked.length);
    worked.forEach((b, i) => {
      const n = perBay[i];
      const nHold = Math.min(Math.ceil(n * this.holdShare(call, b, 0.6)), call.holdRows.length * call.holdTiers);
      const nDeck = Math.min(n - nHold, call.deckRows.length * call.deckTiers);
      for (const p of fillOrder(call.holdRows.length, call.holdTiers, nHold)) this.putOnShip(call, b, p.row, p.tier, false, sc.transhipLoop ? 'TS' : 'IMP', sc.transhipLoop ? id + 1 : -1);
      for (const p of fillOrder(call.deckRows.length, call.deckTiers, nDeck)) this.putOnShip(call, b, p.row, p.tier, true, sc.transhipLoop ? 'TS' : 'IMP', sc.transhipLoop ? id + 1 : -1);
    });
    // Remain-on-board cargo for later ports (never touched here).
    for (const b of call.bays.map((_, i) => i).filter((i) => !worked.includes(i))) {
      for (const p of fillOrder(call.holdRows.length, call.holdTiers, 10)) this.putOnShip(call, b, p.row, p.tier, false, 'TS', -2, 'BRENNMARK');
      for (const p of fillOrder(call.deckRows.length, call.deckTiers, 7)) this.putOnShip(call, b, p.row, p.tier, true, 'TS', -2, 'BRENNMARK');
    }
    // Outbound boxes: exports pre-stacked in the yard (they arrived by truck over the previous days), or
    // transhipment boxes left by the previous call.
    if (!sc.transhipLoop || id === 0) {
      // Outbound 20' boxes in proportion to the 20' bays they'll fill.
      const n20 = big ? Math.round(sc.load * worked.filter((b) => call.bays[b].size === 20).length / worked.length) : 0;
      if (!sc.instantLandside) for (let i = 0; i < sc.load; i++) this.placeInYardRandom(this.newContainer(sc.transhipLoop ? 'TS' : 'EXP', id, line, 'SALTHOLM', i < n20 ? 20 : 40));
    }
    this.pending = null;
    call.statusSince = arriveAt;
    this.log('vessel', `${call.name} ${call.voyage} (${call.line}) approaching Coldharbour, pilot on board`);
  }

  /** Share of a bay's boxes stowed in the hold: the scenario's west-to-east ramp, else the usual share. */
  private holdShare(call: VesselCall, bay: number, usual: number): number {
    const hs = this.scenario.holdShare;
    if (!hs) return usual;
    const last = Math.max(1, Math.max(...call.bays.map((b) => b.pos)));
    const f = call.bays[bay].pos / last;
    return hs[0] + (hs[1] - hs[0]) * f;
  }

  /** Bays with cargo to work this call (Feeder 500 with one crane: the first four; otherwise all of them). */
  private workedBays(call: VesselCall): number[] { return this.scenario.vessel === 'feeder700' || this.cranes.length > 1 ? call.bays.map((_, i) => i) : [0, 1, 2, 3]; }

  private putOnShip(call: VesselCall, bay: number, row: number, tier: number, deck: boolean, flow: Container['flow'], outCall: number, pod = 'COLDHARBOUR'): void {
    const c = this.newContainer(flow, outCall, call.line, pod, call.bays[bay].size);
    const st = deck ? call.bays[bay].deck[row] : call.bays[bay].hold[row];
    if (st.length !== tier) throw new Error('ship fill out of order');
    st.push(c.id);
    c.loc = { k: 'ship', vessel: call.id, bay, row, tier, deck };
  }

  /** Pre-stow (central planner, external): load slots with a weight-class category per slot, heavy low. */
  private loadPlan(call: VesselCall): LoadSlot[] {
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

  private startWork(call: VesselCall): void {
    const loads = this.loadPlan(call);
    const workedPos = new Set(this.workedBays(call).map((b) => call.bays[b].pos));
    const posList = positions(call).filter((q) => workedPos.has(q));
    // Instructions per bay position (ids in position order, west to east).
    const byPos = posList.map((p) => positionWorkSequence(call, p, loads).map((w) => {
      const wi: WI = { ...w, id: this.wis.length, call: call.id, crane: -1, seq: -1, order: -1 };
      wi.from = wi.kind === 'DSCH' ? bayPos(call, wi.bay, wi.row, wi.tier, wi.deck) : wi.kind === 'LOAD' ? '(yard)' : wi.kind === 'HATCH_OFF' ? `hatch ${posLabel(call, call.bays[wi.bay].pos)}` : 'apron';
      wi.to = wi.kind === 'LOAD' ? bayPos(call, wi.bay, wi.row, wi.tier, wi.deck) : wi.kind === 'DSCH' ? '(yard)' : wi.kind === 'HATCH_OFF' ? 'apron' : `hatch ${posLabel(call, call.bays[wi.bay].pos)}`;
      this.wis.push(wi);
      return wi;
    }));
    // Which cranes work her from the start; the rest join later (parked until then).
    for (const cr of this.cranes) {
      const join = this.scenario.craneJoins?.find((j) => j.crane === cr.id);
      cr.active = !join;
      cr.joinAt = join ? this.t + join.after : -1;
      cr.seq = []; cr.seqIdx = 0; cr.orderBase = cr.nextOrder;
      const br = this.scenario.craneBreaks?.find((b) => b.crane === cr.id);
      if (br) this.pendingBreaks.push({ crane: cr.id, at: this.t + br.after, minutes: br.minutes });
    }
    // Even split (by moves) into contiguous runs of positions, west to east (REAL practice: no crane crosses another).
    const active = this.cranes.filter((c) => c.active);
    const moves = byPos.map((l) => l.filter((w) => w.kind === 'DSCH' || w.kind === 'LOAD').length);
    const total = moves.reduce((a, b) => a + b, 0) || 1;
    let before = 0;
    byPos.forEach((list, i) => {
      const k = Math.min(active.length - 1, Math.floor(((before + moves[i] / 2) / total) * active.length));
      before += moves[i];
      // A crane due to join later stays where it is parked till it joins (RAIL_RULES TC8): a position only reachable
      // past it goes to the nearest crane that can reach it (often the joining crane itself, BACKLOG #36).
      const xs = baysAt(call, posList[i]).map((b) => call.berthX + call.bays[b].dx), lo = Math.min(...xs), hi = Math.max(...xs);
      const reaches = (c: Crane) => canWork(c.id, this.cranes.length, { lo, hi }, RAIL_CFG) && this.cranes.every((j) => j === c || j.active || j.joinAt < 0 || (j.id < c.id ? lo >= j.x + (c.id - j.id) * CRANE_GAP : hi <= j.x - (j.id - c.id) * CRANE_GAP));
      const who = reaches(active[k]) ? active[k] : [...this.cranes].filter(reaches).sort((a, b) => Math.abs(a.id - active[k].id) - Math.abs(b.id - active[k].id))[0] ?? active[k];
      who.seq.push(...list.map((w) => w.id));
    });
    for (const cr of this.cranes) this.renumber(cr);
    // The berth supervisor's split (step B): by expected time, not by count of moves.
    this.refreshPlanTimes();
    if (active.length > 1 && this.supervisor) this.replan();
    this.lastSplitT = this.t; this.nextSplitCheck = this.t + CHECK_EVERY;
    const by = this.scenario.lastBoxBy;
    if (by) call.deadline = Math.ceil((this.t + by * 60) / 300) * 300;
    this.log('edi', `MOVINS/COPRAR received for ${call.name}: ${byPos.flat().filter((w) => w.kind === 'DSCH').length} discharge, ${byPos.flat().filter((w) => w.kind === 'LOAD').length} load. Sequence built.`);
    if (this.cranes.length > 1) {
      const plan = this.cranes.map((cr) => {
        const ps = this.cranePositions(cr);
        return `${cr.name} ${ps.length ? ps.map((p) => posLabel(call, p)).join(' ') : cr.joinAt >= 0 ? 'joins later' : 'parked'}`;
      });
      this.log('ops', `Crane split: ${plan.join('; ')}`);
    }
  }

  /** Bay positions in a crane's queue, in order. */
  cranePositions(cr: Crane, from = 0): number[] {
    const call = this.calls[this.activeCall];
    const out: number[] = [];
    for (let i = from; i < cr.seq.length; i++) { const p = call.bays[this.wis[cr.seq[i]].bay].pos; if (out[out.length - 1] !== p) out.push(p); }
    return out;
  }

  /** Untouched = no tractor, not started; such instructions may be renumbered or moved. */
  private untouched(w: WI): boolean { return w.tractor === -1 && w.status === 'PLANNED'; }

  /**
   * Number a crane's queue: positions in the queue, and tractor-order numbers for the untouched tail, following on
   * from the last order already given out (orders must stay consecutive: the holding area releases them strictly).
   */
  private renumber(cr: Crane): void {
    let next = cr.orderBase;
    cr.seq.forEach((id, i) => {
      const w = this.wis[id];
      w.crane = cr.id; w.seq = i;
      if (w.kind !== 'DSCH' && w.kind !== 'LOAD') return;
      if (this.untouched(w)) w.order = next++;
      else next = w.order + 1;
    });
    cr.nextOrder = next;
  }

  /** Moves left for a crane (discharge and load, not hatch covers). */
  movesLeft(cr: Crane): number {
    let n = 0;
    for (let i = cr.seqIdx; i < cr.seq.length; i++) { const w = this.wis[cr.seq[i]]; if (w.order >= 0 && w.status !== 'DONE') n++; }
    return n;
  }

  /** The crane with the most work left sets when the ship finishes (the long crane, REAL). */
  longCrane(): Crane | null {
    let best: Crane | null = null;
    for (const cr of this.cranes) if (cr.active && (!best || this.movesLeft(cr) > this.movesLeft(best))) best = cr;
    return best;
  }

  /** Whole positions a crane hasn't touched (no tractor sent, not in hand): these can change crane. */
  movable(cr: Crane, pos: number): boolean {
    const call = this.calls[this.activeCall];
    const ids = cr.seq.filter((id) => call.bays[this.wis[id].bay].pos === pos);
    // Next to the bay a crane is working is fine (owner, 2026-12-16): the cranes wait for each other on the rail.
    return ids.length > 0 && !ids.some((id) => !this.untouched(this.wis[id]) || cr.seq.indexOf(id) < cr.seqIdx || id === cr.wi);
  }

  /**
   * Give each crane the positions in `groups` (same order as `cranes`), keeping the work in hand where it is.
   * Every position with work left must be in exactly one group. Returns whether anything moved.
   */
  applySplit(cranes: Crane[], groups: number[][]): boolean {
    const call = this.calls[this.activeCall];
    const posOf = (id: number) => call.bays[this.wis[id].bay].pos;
    const byPos = new Map<number, number[]>();
    for (const cr of this.cranes) for (const id of cr.seq.slice(cr.seqIdx)) {
      const p = posOf(id);
      if (!byPos.has(p)) byPos.set(p, []);
      byPos.get(p)!.push(id);
    }
    const given = groups.flat();
    if (given.length !== byPos.size || new Set(given).size !== given.length || given.some((p) => !byPos.has(p))) throw new Error('split: positions missing or given twice');
    if (this.cranes.some((cr) => !cranes.includes(cr) && cr.seqIdx < cr.seq.length)) throw new Error('split: a crane left out still has work');
    let changed = false;
    cranes.forEach((cr, i) => {
      const old = cr.seq.slice(cr.seqIdx);
      // Moves already given to tractors keep their place at the front: the lane under the crane takes them in order.
      const mine = new Set(groups[i].flatMap((p) => byPos.get(p)!));
      let cut = old.length;
      while (cut > 0 && (!mine.has(old[cut - 1]) || this.untouched(this.wis[old[cut - 1]])) && old[cut - 1] !== cr.wi) cut--;
      const head = old.slice(0, cut).filter((id) => mine.has(id)), inHead = new Set(head);
      const tail = head.concat(groups[i].flatMap((p) => byPos.get(p)!).filter((id) => !inHead.has(id)));
      if (tail.length === old.length && tail.every((id, k) => id === old[k])) return;
      if (cr.wi >= 0 && !cr.yielding && tail[0] !== cr.wi) throw new Error(`split: ${cr.name} would lose the move in hand`);
      cr.seq = cr.seq.slice(0, cr.seqIdx).concat(tail);
      changed = true;
    });
    if (changed) for (const cr of cranes) this.renumber(cr);
    return changed;
  }

  /** Re-split the ship between the working cranes (planner's best split). Returns positions that changed crane. */
  replan(): { pos: number; from: number; to: number }[] {
    const call = this.calls[this.activeCall];
    if (!call || call.status !== 'working') return [];
    const { cranes, result } = bestSplit(this);
    if (!Number.isFinite(result.finish)) return [];
    const owner = new Map<number, number>();
    for (const cr of this.cranes) for (const id of cr.seq.slice(cr.seqIdx)) owner.set(call.bays[this.wis[id].bay].pos, cr.id);
    if (!this.applySplit(cranes, result.groups)) return [];
    const moved: { pos: number; from: number; to: number }[] = [];
    cranes.forEach((cr, i) => { for (const p of result.groups[i]) if (owner.get(p) !== cr.id) moved.push({ pos: p, from: owner.get(p)!, to: cr.id }); });
    return moved;
  }

  /** Why bay position `pos` can't go to crane `to` (at `at` in its bays left) now; null: it can. Pure (the lanes use it). */
  canMovePos(pos: number, to: number, at?: number): string | null {
    const call = this.calls[this.activeCall];
    const dst = this.cranes[to];
    if (!call || call.status !== 'working') return 'no ship being worked';
    if (!dst) return 'no such crane';
    const src = this.cranes.find((c) => this.cranePositions(c, c.seqIdx).includes(pos));
    if (!src) return `bay position ${pos} is not in any crane's queue`;
    if (src === dst && at === undefined) return `${posLabel(call, pos)} is already ${dst.name}'s`;
    if (!dst.active) return `${dst.name} is not working this ship`;
    if (!this.movable(src, pos)) return `${posLabel(call, pos)} is already started (tractors are on their way for its boxes)`;
    // R5a (REAL): the cranes beyond it must still fit on the rail between it and the rail end.
    const xs = baysAt(call, pos).map((b) => call.berthX + call.bays[b].dx), n = this.cranes.length;
    if (!canWork(dst.id, n, { lo: Math.min(...xs), hi: Math.max(...xs) }, RAIL_CFG)) {
      const east = Math.max(...xs) > (RAIL_MIN + RAIL_MAX) / 2;
      const others = this.cranes.filter((c) => (east ? c.id > dst.id : c.id < dst.id)).map((c) => c.name);
      return `${others.join(' and ')} can't get out of the way: the rail ends ${east ? 'east' : 'west'} of ${posLabel(call, pos)}`;
    }
    // Anywhere (owner, 2026-12-16: "move wherever, with impact visible"): cranes that need the same stretch of rail
    // take turns (railYields), so any order can be worked; the forecast shows the waits.
    return null;
  }

  private movePosition(pos: number, to: number, player = false, at?: number): string | null {
    const err = this.canMovePos(pos, to, at);
    if (err) return err;
    const call = this.calls[this.activeCall];
    const src = this.cranes.find((c) => this.cranePositions(c, c.seqIdx).includes(pos))!, dst = this.cranes[to];
    this.shiftPosition(src, dst, pos, at);
    if (player) this.splitOverride = true;
    this.log('ops', `${player ? 'Controller' : 'Dev'}: bay ${posLabel(call, pos)} ${src === dst ? `moved in ${dst.name}'s order` : `moved from ${src.name} to ${dst.name}`}`);
    return null;
  }

  /** What a move would do to each crane's bays left (instruction ids, in order), for the forecast's preview. Pure. */
  previewMove(pos: number, to: number, at?: number): number[][] | null {
    const src = this.cranes.find((c) => this.cranePositions(c, c.seqIdx).includes(pos)), dst = this.cranes[to];
    if (!src || !dst || this.canMovePos(pos, to, at)) return null;
    const m = this.planMove(src, dst, pos, at);
    return this.cranes.map((cr) => (cr === dst ? m.d : cr === src ? m.s : cr.seq).slice(cr.seqIdx).filter((id) => this.wis[id].status !== 'DONE'));
  }

  /**
   * The two queues after moving position `pos` from src to dst. With `at`: before dst's at-th bay left (never ahead
   * of bays it has started). Without: in place among dst's untouched bays, west to east (behind a crane that has
   * started: at the end). Pure.
   */
  private planMove(src: Crane, dst: Crane, pos: number, at?: number): { s: number[]; d: number[] } {
    const call = this.calls[this.activeCall];
    const posOf = (id: number) => call.bays[this.wis[id].bay].pos;
    const ids = src.seq.filter((id) => posOf(id) === pos);
    const s = src.seq.filter((id) => posOf(id) !== pos);
    const base = dst === src ? s : dst.seq;
    let cut = base.length;
    while (cut > dst.seqIdx && this.untouched(this.wis[base[cut - 1]]) && base[cut - 1] !== dst.wi) cut--;
    const head = base.slice(0, cut), tail = base.slice(cut);
    // A position already started stays first.
    const started = head.length ? posOf(head[head.length - 1]) : -1;
    const keep = tail.filter((id) => posOf(id) === started);
    const rest = tail.filter((id) => posOf(id) !== started);
    const groups = (xs: number[]) => [...new Set(xs.map(posOf))].map((p) => xs.filter((id) => posOf(id) === p));
    const cands: number[][] = [];
    if (at !== undefined) {
      const before = new Set(base.slice(dst.seqIdx).filter((id) => this.wis[id].status !== 'DONE').map(posOf)).size - new Set(rest.map(posOf)).size;
      const g = groups(rest), k = Math.max(0, Math.min(g.length, at - before));
      cands.push(head.concat(keep, ...g.slice(0, k), ids, ...g.slice(k)));
    } else {
      // Behind a crane that has started (west of where it is working): it comes back for it at the end of its run.
      if (started >= 0 && pos < started) cands.push(head.concat(keep, rest, ids));
      else {
        const all = rest.concat(ids);
        const order = [...new Set(all.map(posOf))].sort((a, b) => a - b);
        cands.push(head.concat(keep, ...order.map((p) => all.filter((id) => posOf(id) === p))));
      }
    }
    return { s: dst === src ? cands[0] : s, d: cands[0] };
  }

  /** Apply a move (checked by canMovePos, or the supervisor-off join's own end-bay rule). */
  private shiftPosition(src: Crane, dst: Crane, pos: number, at?: number): void {
    const m = this.planMove(src, dst, pos, at);
    src.seq = m.s; dst.seq = m.d;
    this.renumber(src);
    if (dst !== src) this.renumber(dst);
  }

  /** The supervisor gives positions to a crane (a crane joining under the player's split); untouched ones only. */
  giveBays(j: Crane, positions: number[]): number[] {
    const given: number[] = [];
    for (const pos of [...positions].sort((a, b) => a - b)) {
      const src = this.cranes.find((c) => this.cranePositions(c, c.seqIdx).includes(pos));
      if (!src || src === j || !this.movable(src, pos)) continue;
      this.shiftPosition(src, j, pos);
      given.push(pos);
    }
    return given;
  }

  /** A crane joins the ship: the supervisor re-splits, so it takes untouched positions from its neighbours. */
  private joinCrane(j: Crane): void {
    const call = this.calls[this.activeCall];
    j.active = true; j.joinAt = -1;
    if (this.supervisor) { this.splitDue.push({ why: 'join', crane: j.id }); return; }
    for (let guard = 0; guard < 40; guard++) {
      // Step A's rule (supervisor off): take end positions from the busier neighbour until about even by moves.
      const west = [...this.cranes].reverse().find((c) => c.id < j.id && c.active);
      const east = this.cranes.find((c) => c.id > j.id && c.active);
      const opts: { c: Crane; pos: number }[] = [];
      // The ends that face the joining crane, by place on the ship (a bay handed back west sits last in work order).
      if (west) { const ps = this.cranePositions(west, west.seqIdx), e = Math.max(...ps); if (ps.length > 1 && this.movable(west, e)) opts.push({ c: west, pos: e }); }
      if (east) { const ps = this.cranePositions(east, east.seqIdx), w = Math.min(...ps); if (ps.length > 1 && this.movable(east, w)) opts.push({ c: east, pos: w }); }
      if (!opts.length) break;
      opts.sort((a, b) => this.movesLeft(b.c) - this.movesLeft(a.c) || a.c.id - b.c.id);
      const { c, pos } = opts[0];
      const pm = this.wis.filter((w) => w.call === call.id && w.crane === c.id && call.bays[w.bay].pos === pos && w.order >= 0).length;
      if (this.movesLeft(j) + pm > this.movesLeft(c)) break;
      this.shiftPosition(c, j, pos);
    }
    const ps = this.cranePositions(j);
    this.log('ops', `${j.name} joins ${call.name}${ps.length ? `: takes bays ${ps.map((p) => posLabel(call, p)).join(' ')}` : ' (no bays free to take)'}`);
  }

  private vesselLifecycle(): void {
    if (this.pending && this.t >= this.pending.arriveAt) this.createCall(this.pending.id, this.pending.arriveAt);
    const call = this.calls[this.activeCall];
    if (!call) return;
    const since = this.t - call.statusSince;
    const set = (s: VesselCall['status']) => { call.status = s; call.statusSince = this.t; };
    switch (call.status) {
      case 'approaching': {
        const T = 15 * 60;
        const f = Math.min(1, since / T);
        const e = 1 - (1 - f) * (1 - f);
        call.x = call.berthX + 520 * (1 - e);
        if (f >= 1) { call.x = call.berthX; call.tAllFast = this.t; set('alongside'); this.log('vessel', `${call.name}: all fast at berth 1. Lashers unlashing.`); }
        break;
      }
      case 'alongside':
        if (since >= 10 * 60) { this.startWork(call); set('working'); this.lastProgressT = this.t; this.log('vessel', `${call.name}: operations started`); }
        break;
      case 'working':
        if (this.cranes.every((c) => c.seqIdx >= c.seq.length && !(c.program && !c.yielding))) {
          for (const c of this.cranes) c.joinAt = -1;
          const hrs = (call.tLastMove - call.tFirstMove) / 3600;
          this.kpi.lastCallGcr = hrs > 0 ? call.moves / hrs : 0;
          set('finishing');
          this.log('vessel', `${call.name}: last box. ${call.moves} moves, GCR ${this.kpi.lastCallGcr.toFixed(1)}. Lashing, final BAPLIE sent.`);
        }
        break;
      case 'finishing':
        if (since >= 20 * 60) { set('departing'); this.log('vessel', `${call.name}: let go, departing`); }
        break;
      case 'departing': {
        const T = 12 * 60;
        const f = Math.min(1, since / T);
        call.x = call.berthX - 600 * f * f;
        if (f >= 1) {
          set('gone');
          call.tDeparted = this.t;
          for (const bay of call.bays) for (const sec of [bay.hold, bay.deck]) for (const st of sec) for (const id of st) this.depart(id);
          for (const bay of call.bays) for (const sec of [bay.hold, bay.deck]) for (const st of sec) st.length = 0;
          this.kpi.callsCompleted++;
          if (this.kpi.callsCompleted < this.scenario.calls) this.pending = { id: call.id + 1, arriveAt: this.t + this.scenario.callGapMinutes * 60 };
        }
        break;
      }
      default: break;
    }
  }

  depart(id: string): void {
    const c = this.containers.get(id);
    if (!c) return;
    c.loc = { k: 'gone' };
    this.containers.delete(id);
    this.kpi.departedBoxes++;
  }

  // ---------------------------------------------------------------- STS crane
  private spread(): number {
    const sd = V(EQ.sts.operatorSpread);
    return Math.max(0.75, Math.min(1.5, this.rngOps.normal(1, sd)));
  }

  private stepCrane(cr: Crane): void {
    const call = this.calls[this.activeCall];
    if (!cr.active && cr.joinAt >= 0 && this.t >= cr.joinAt - 1e-9 && call?.status === 'working') this.joinCrane(cr);
    for (const b of this.pendingBreaks) if (b.crane === cr.id && this.t >= b.at - 1e-9) { cr.breakPending = b.minutes; b.at = Infinity; }
    if (!cr.program) {
      cr.target = cr.x; cr.railWait = null;
      if (cr.breakPending > 0) {
        // Breaks down between moves (SIMPLIFIED: never with a box in the spreader). The engineer's guess is not the truth.
        cr.downUntil = this.t + cr.breakPending * 60;
        cr.downGuess = this.t + cr.breakPending * 60 * (0.7 + 0.6 * this.rngOps.next());
        cr.breakPending = 0;
        this.log('crane', `${cr.name} broken down: engineer expects about ${Math.max(5, Math.round((cr.downGuess - this.t) / 300) * 5)} min`);
        if (this.cranes.length > 1) this.splitDue.push({ why: 'down', crane: cr.id });
      }
      if (cr.downUntil >= 0) {
        if (this.t < cr.downUntil - 1e-9) { cr.waitReason = 'broken down'; this.kpi.craneDown += DT; cr.stats.down += DT; return; }
        cr.downUntil = -1; cr.downGuess = -1;
        this.log('crane', `${cr.name} repaired, back in service`);
        if (this.cranes.length > 1) this.splitDue.push({ why: 'repair', crane: cr.id });
      }
      if (!call || call.status !== 'working' || cr.seqIdx >= cr.seq.length) { cr.waitReason = null; return; }
      if (cr.held) { this.kpi.craneHeld += DT; cr.waitReason = 'held by controller'; return; }
      const wi = this.wis[cr.seq[cr.seqIdx]];
      cr.wi = wi.id;
      wi.status = 'ACTIVE';
      cr.wiStart = this.t; cr.wiWait = 0; cr.wiRail = 0;
      cr.program = this.craneProgram(call, wi, cr);
      cr.handled = false;
    }
    const r = cr.program.step(DT);
    if (cr.load !== null && !cr.yielding) cr.handled = true;
    cr.waitReason = r.reason;
    if (r.waited > 0) {
      if (!cr.yielding) { cr.wiWait += r.waited; if (cr.railWait && r.reason !== YARD_WAIT) cr.wiRail += r.waited; }
      if (cr.yielding || r.reason === CLOSE_UP) { /* moving aside, or closing up in a convoy: not a wait of the ship's */ }
      else if (r.reason === YARD_WAIT) { this.kpi.craneWaitYard += r.waited; cr.stats.waitYard += r.waited; }
      else if (cr.railWait) { this.kpi.craneWaitRail += r.waited; cr.stats.waitRail += r.waited; }
      else { this.kpi.craneWaitTractor += r.waited; cr.stats.waitTractor += r.waited; }
    } else this.lastProgressT = this.t;
    if (cr.program.done) {
      cr.program = null; cr.target = cr.x; cr.railWait = null; cr.convoy = -1; cr.railMove = null;
      if (cr.yielding) cr.yielding = false;
      else {
        if (cr.wi >= 0) {
          const busy = this.cranes.filter((c) => c.active && !(c.downUntil >= 0 && this.t < c.downUntil) && c.seqIdx < c.seq.length).length;
          this.stdTimes.observe(this.wis[cr.wi], this.t - cr.wiStart - cr.wiRail, cr.id, cr.wiWait - cr.wiRail, busy);
          const own = this.t - cr.wiStart - cr.wiWait;
          if (own > 0) this.cycleAvg[cr.id] = ewma(this.cycleAvg[cr.id] ?? this.cycleGuess(), own);
        }
        cr.wi = -1; cr.seqIdx++;
      }
    }
  }

  /** Along-quay extent of the bay position a work instruction is in (both bays of a 20' pair). */
  private posExtent(wi: WI): { lo: number; hi: number } {
    const call = this.calls[wi.call];
    const xs = baysAt(call, call.bays[wi.bay].pos).map((b) => call.berthX + call.bays[b].dx);
    return { lo: Math.min(...xs), hi: Math.max(...xs) };
  }

  /** The rail rules' orders this tick (docs/plans/RAIL_RULES.md, src/sim/quay/rail.ts), by crane id. */
  railOrders: RailOrder[] = [];
  /**
   * Measured tractor need (rail rework R6, owner: "measured need for the cap and forecast"). Per tractor: when it was
   * given a crane's job, and seconds since then spent queuing for that crane (under it, or blocked on the way in).
   * Per crane: smoothed round trip a tractor is away on its jobs (yard waits included, queuing at the crane not) and
   * the crane's own cycle (its waits excluded). Need = round trip / cycle.
   */
  private held: { since: number; crane: number; queued: number }[] = [];
  private tripAvg: number[] = [];
  private cycleAvg: number[] = [];

  /** What the rail rules see of a crane: where it is, its next position, whether it can move, its move, its T. */
  railView(cr: Crane): RailCrane {
    const call = this.calls[this.activeCall];
    let next: RailCrane['next'] = null;
    if (call && call.status === 'working' && cr.active) {
      const id = cr.wi >= 0 && !cr.yielding ? cr.wi : cr.seqIdx < cr.seq.length ? cr.seq[cr.seqIdx] : -1;
      if (id >= 0) {
        const wi = this.wis[id], e = this.posExtent(wi);
        next = { lo: e.lo, hi: e.hi, x: call.berthX + call.bays[wi.bay].dx };
      }
    }
    // Not here yet: a crane due to join this ship (TC8). A crane not working this ship at all is idle, and can be moved aside.
    // A hold takes effect between jobs: a held crane still gantrying inside its position finishes that move first, so
    // it isn't stopped yet (sweep #1, seed 1003: the neighbour was sent into the position it was moving through).
    const gantrying = !!cr.program && !cr.yielding && (Math.abs(cr.target - cr.x) > 1e-6 || !!cr.railMove);
    const stop = cr.downUntil >= 0 ? 'broken' : cr.held && !gantrying ? 'held' : !cr.active && cr.joinAt >= 0 ? 'absent' : null;
    return { x: cr.x, next, stop, move: cr.railMove, T: cr.railT, started: !!next && cr.railPos === `${next.lo}|${next.hi}` };
  }

  /**
   * Cranes on one rail (RAIL_RULES.md): once a tick the rail rules decide who may move. A crane ordered aside gets a
   * move-aside program; one whose order is withdrawn stops where it is (R6). A crane's own gantry waits for its order
   * (railGo). REAL: cranes never pass and keep a portal's width apart; SIMPLIFIED: the turn-taking (A-035).
   */
  private railTick(): void {
    const views = this.cranes.map((c) => this.railView(c));
    const orders = railDecide(views, this.t, RAIL_CFG);
    this.railOrders = orders;
    for (const cr of this.cranes) {
      const o = orders[cr.id], nx = views[cr.id].next;
      cr.railT = o.T;
      cr.railPos = o.state === 'working' && nx ? `${nx.lo}|${nx.hi}` : null;
      if (cr.yielding && cr.railMove && !o.move) {
        // R6: the request it moved aside for is gone or Working: it stops where it is.
        cr.program = null; cr.yielding = false; cr.railMove = null; cr.target = cr.x; cr.convoy = -1;
      }
      // Not part-way through a move: once its box is handled the job must finish, or it would be done twice (seed 150:
      // aside after the box was landed, the job restarted and waited for a tractor forever). Asked again next tick.
      const midMove = cr.wi >= 0 && !!cr.program && !!cr.handled;
      if (o.move?.kind === 'aside' && !cr.railMove && cr.load === null && !midMove) this.moveAside(cr, o.move);
      const r = o.reason;
      cr.railWait = r && r.k !== 'aside' && r.k !== 'impossible' && cr.program && !cr.railMove ? { by: r.by, lo: cr.x, hi: cr.x, since: o.T ?? this.t } : null;
    }
  }

  /** Why a crane is held on the rail (R9), for its wait reason. */
  private railReason(cr: Crane): string {
    const r = this.railOrders[cr.id]?.reason;
    if (!r) return 'waiting for the rail';
    if (r.k === 'impossible') return 'can\'t reach its bay: the rail ends';
    if (r.k === 'aside') return `moving aside for ${this.cranes[r.for].name}`;
    const by = this.cranes[r.by];
    if (r.k === 'stopped') return `waiting for ${by.name}: ${r.why === 'broken' ? 'broken down' : r.why === 'held' ? 'held' : 'not here yet'}`;
    if (r.k === 'first') return `${by.name} goes first`;
    if (r.k === 'pass') return `waiting for ${by.name} to pass`;
    const w = by.wi >= 0 ? this.wis[by.wi] : by.seqIdx < by.seq.length ? this.wis[by.seq[by.seqIdx]] : null;
    const call = this.calls[this.activeCall];
    return w && call ? `waiting for ${by.name} to finish bay ${String(call.bays[w.bay].bayNo).padStart(2, '0')}` : `waiting for ${by.name} to finish`;
  }

  /** May the crane start its own gantry to x now? Only on the rail rules' order (R1b, R5, R8). */
  private railGo(cr: Crane, x: number): boolean {
    const m = this.railOrders[cr.id]?.move;
    if (!m || m.kind === 'aside' || Math.abs(m.to - x) > 0.01) return false;
    cr.railMove = m; cr.convoy = m.lead; cr.target = x; cr.railWait = null;
    return true;
  }

  /** R6: a move-aside order. Replaces whatever the crane was about to do (it isn't working a position). */
  private moveAside(cr: Crane, m: RailMove): void {
    const acts: Action[] = [];
    if (cr.hoistZ < Z_CLEAR - 0.01) {
      const from = cr.hoistZ, d = Z_CLEAR - from, v = V(EQ.sts.hoistSpeedEmpty), a = V(EQ.sts.hoistAccel);
      acts.push({ label: 'hoist to clearance', dur: trapTime(d, v, a), update: (f) => { cr.hoistZ = from + d * trapFrac(f, d, v, a); } });
    }
    const o = this.railOrders[cr.id].reason;
    this.gantryMove(cr, acts, cr.x, m.to, `move aside for ${o?.k === 'aside' ? this.cranes[o.for].name : 'a neighbour'}`);
    cr.program = new Program(acts);
    cr.railMove = m; cr.convoy = m.lead; cr.target = m.to;
    cr.yielding = true; cr.yieldTo = m.to; cr.wi = -1;
  }

  /**
   * The gantry move to x. With other cranes it waits for the rail's order first; a move inside its position goes as
   * soon as the crane is Working there (its neighbours are clear of the whole position: fix 4).
   */
  private gantryActs(cr: Crane, acts: Action[], from: number, to: number, label: string, wi?: WI): void {
    const e = wi ? this.posExtent(wi) : null;
    const within = !!e && from >= e.lo - 0.01 && from <= e.hi + 0.01 && to >= e.lo - 0.01 && to <= e.hi + 0.01;
    if (this.cranes.length > 1) {
      const sim = this;
      acts.push({ label: 'wait for rail', dur: 0, get waitReason() { return sim.railReason(cr); }, until: () => (within && this.railOrders[cr.id]?.state === 'working' && this.moveWithin(cr, to)) || this.railGo(cr, to) });
    }
    this.gantryMove(cr, acts, from, to, label);
  }

  /** A move inside its own position (fix 4): no rail order needed, but its target is where it is going (sweep #1, seed 1003). */
  private moveWithin(cr: Crane, to: number): boolean { cr.target = to; return true; }

  /** Gantrying from → to; behind a leader (R8) it never closes inside the gap, then closes up once the leader has gone on. */
  private gantryMove(cr: Crane, acts: Action[], from: number, to: number, label: string): void {
    const d = to - from, v = V(EQ.sts.gantrySpeed);
    const behind = (nx: number) => { if (cr.convoy < 0) return nx; const l = this.cranes[cr.convoy]; return d > 0 ? Math.min(nx, Math.max(cr.x, l.x - CRANE_GAP)) : Math.max(nx, Math.min(cr.x, l.x + CRANE_GAP)); };
    acts.push({ label, dur: trapTime(d, v, 0.2), update: (f) => { cr.x = behind(from + d * trapFrac(f, d, v, 0.2)); } });
    acts.push({ label: 'close up', dur: 0, waitReason: CLOSE_UP, until: () => {
      if (cr.convoy >= 0 && Math.abs(cr.x - to) > 1e-6) { cr.x = behind(cr.x + Math.sign(to - cr.x) * Math.min(Math.abs(to - cr.x), v * DT)); if (Math.abs(cr.x - to) > 1e-6) return false; }
      cr.x = to; cr.convoy = -1; cr.railMove = null; cr.target = to;
      return true;
    } });
  }

  private craneProgram(call: VesselCall, wi: WI, cr: Crane): Program {
    const E = EQ.sts;
    const acts: Action[] = [];
    const bay = call.bays[wi.bay];
    const bx = call.x + bay.dx;
    const laneY = cr.laneY;
    let y = cr.trolleyY, z = cr.hoistZ, x = cr.x;
    const hoist = (to: number, loaded: boolean, label: string, extra: Partial<Action> = {}) => {
      const from = z, d = to - from, v = loaded ? V(E.hoistSpeedLoaded) : V(E.hoistSpeedEmpty), a = V(E.hoistAccel);
      acts.push({ label, dur: trapTime(d, v, a), update: (f) => { cr.hoistZ = from + d * trapFrac(f, d, v, a); }, ...extra });
      z = to;
    };
    const trolley = (to: number, label: string) => {
      const from = y, d = to - from, v = V(E.trolleySpeed), a = V(E.trolleyAccel);
      acts.push({ label, dur: trapTime(d, v, a), update: (f) => { cr.trolleyY = from + d * trapFrac(f, d, v, a); } });
      y = to;
    };
    if (z < Z_CLEAR - 0.01) hoist(Z_CLEAR, cr.load !== null, 'hoist to clearance');
    if (Math.abs(x - bx) > 0.01) {
      const bayNo = String(bay.bayNo).padStart(2, '0');
      this.gantryActs(cr, acts, x, bx, `gantry to bay ${bayNo}`, wi);
      x = bx;
    }
    const instant = this.scenario.instantLandside;
    const tractorReady = (): boolean => {
      if (instant) return true;
      if (wi.tractor < 0) return false;
      const t = this.tractors[wi.tractor];
      return t.leg === 'atCrane' && t.wi === wi.id;
    };
    if (wi.kind === 'DSCH') {
      const st = wi.deck ? bay.deck[wi.row] : bay.hold[wi.row];
      trolley(rowY(wi.deck ? call.deckRows[wi.row] : call.holdRows[wi.row]), 'trolley out');
      hoist(slotBaseZ(wi.deck, wi.tier), false, 'lower to box');
      acts.push({ label: 'spot & lock', dur: V(E.spotShipSeconds) * this.spread() + V(E.lockSeconds), onEnd: () => {
        if (!wi.deck && bay.hatch !== 'apron') throw new Error('discharging hold with hatch cover on');
        const id = st[st.length - 1];
        if (id !== wi.container || st.length - 1 !== wi.tier) throw new Error(`DSCH ${wi.from}: box not on top`);
        st.pop();
        cr.load = id;
        this.containers.get(id)!.loc = { k: 'sts', id: cr.id };
      } });
      hoist(Z_CLEAR, true, 'hoist');
      trolley(laneY, 'trolley in');
      acts.push({ label: 'wait for tractor', dur: 0, waitReason: 'waiting for tractor', until: () => tractorReady() });
      acts.push({ label: 'wait for yard', dur: 0, waitReason: YARD_WAIT, until: () => instant || this.dropSlot(this.tractors[wi.tractor]) });
      hoist(Z_CHASSIS, true, 'lower to chassis');
      acts.push({ label: 'land & unlock', dur: V(E.spotLaneSeconds) * this.spread() + V(E.unlockSeconds), onEnd: () => {
        const id = cr.load!;
        cr.load = null;
        this.countMove(call, wi, cr);
        if (instant) { this.depart(id); return; }
        const t = this.tractors[wi.tractor];
        t.load = id;
        this.containers.get(id)!.loc = { k: 'tractor', id: t.id };
      } });
      hoist(Z_CLEAR, false, 'hoist empty', { onStart: () => { if (!instant) this.tractorLeavesCraneLaden(this.tractors[wi.tractor], wi); } });
    } else if (wi.kind === 'LOAD') {
      const st = wi.deck ? bay.deck[wi.row] : bay.hold[wi.row];
      trolley(laneY, 'trolley to lane');
      acts.push({ label: 'wait for tractor', dur: 0, waitReason: 'waiting for tractor', until: () => tractorReady() });
      hoist(Z_CHASSIS, false, 'lower to chassis');
      acts.push({ label: 'spot & lock', dur: V(E.spotLaneSeconds) * this.spread() + V(E.lockSeconds), onEnd: () => {
        let id: string;
        if (instant) {
          const c = this.newContainer('EXP', call.id, call.line, 'SALTHOLM');
          id = c.id;
        } else {
          const t = this.tractors[wi.tractor];
          id = t.load!;
          t.load = null;
        }
        cr.load = id;
        wi.container = id;
        this.containers.get(id)!.loc = { k: 'sts', id: cr.id };
      } });
      hoist(Z_CLEAR, true, 'hoist', { onStart: () => { if (!instant) this.tractorFreedAtCrane(this.tractors[wi.tractor], wi); } });
      trolley(rowY(wi.deck ? call.deckRows[wi.row] : call.holdRows[wi.row]), 'trolley out');
      hoist(slotBaseZ(wi.deck, wi.tier), true, 'lower into cell');
      acts.push({ label: 'spot & unlock', dur: V(E.spotShipSeconds) * this.spread() + V(E.unlockSeconds), onEnd: () => {
        if (!wi.deck && bay.hatch !== 'apron') throw new Error('loading hold with hatch cover on');
        if (wi.deck && bay.hatch !== 'closed') throw new Error('loading deck with hatch cover off');
        if (st.length !== wi.tier) throw new Error(`LOAD ${wi.to}: floating box`);
        const id = cr.load!;
        st.push(id);
        cr.load = null;
        const c = this.containers.get(id)!;
        c.loc = { k: 'ship', vessel: call.id, bay: wi.bay, row: wi.row, tier: wi.tier, deck: wi.deck };
        c.boundWi = -1;
        this.countMove(call, wi, cr);
      } });
      hoist(Z_CLEAR, false, 'hoist empty');
    } else {
      // Hatch cover moves: lifted to / from the apron strip between the crane legs.
      const off = wi.kind === 'HATCH_OFF';
      const hy = this.layout.laneY.hatch;
      trolley(off ? VESSEL_CLASS.centreY : hy, off ? 'trolley to hatch' : 'trolley to apron');
      hoist(off ? Z_HATCH_SHIP : 0, false, 'lower to hatch cover');
      acts.push({ label: 'lock hatch cover', dur: V(E.spotShipSeconds) * this.spread() + V(E.lockSeconds) + V(E.hatchCoverExtraSeconds), onEnd: () => {
        if (off && baysAt(call, bay.pos).some((i) => call.bays[i].deck.some((s) => s.length > 0))) throw new Error('hatch cover off with boxes on it');
        setHatch(call, bay.pos, 'crane'); cr.load = 'HATCH'; cr.hatchBay = wi.bay;
      } });
      hoist(Z_CLEAR, true, 'hoist hatch cover');
      trolley(off ? hy : VESSEL_CLASS.centreY, 'trolley');
      hoist(off ? 0 : Z_HATCH_SHIP, true, 'lower hatch cover');
      acts.push({ label: 'unlock hatch cover', dur: V(E.spotShipSeconds) * this.spread() + V(E.unlockSeconds), onEnd: () => {
        setHatch(call, bay.pos, off ? 'apron' : 'closed'); cr.load = null; cr.hatchBay = -1; this.kpi.hatchMoves++;
        this.log('crane', `${cr.name}: hatch cover ${posLabel(call, bay.pos)} ${off ? 'off, landed on apron' : 'back on'}`);
      } });
      hoist(Z_CLEAR, false, 'hoist empty');
    }
    acts.push({ label: 'done', dur: 0, onEnd: () => { wi.status = 'DONE'; wi.tDone = this.t; } });
    return new Program(acts);
  }

  private countMove(call: VesselCall, wi: WI, cr: Crane): void {
    call.moves++;
    cr.stats.moves++;
    if (cr.stats.tFirst < 0) cr.stats.tFirst = this.t;
    cr.stats.tLast = this.t;
    if (call.tFirstMove < 0) call.tFirstMove = this.t;
    call.tLastMove = this.t;
    this.kpi.craneMovesTotal++;
    const id = wi.kind === 'DSCH' ? wi.container! : cr.load ?? wi.container!;
    this.log('coarri', `COARRI ${wi.kind === 'DSCH' ? 'discharged' : 'loaded'} ${formatContainerNumber(id)} ${wi.kind === 'DSCH' ? 'from' : 'to'} ${wi.kind === 'DSCH' ? wi.from : wi.to}`);
  }

  // ---------------------------------------------------------------- tractors & dispatch
  setLeg(t: Tractor, leg: TractorLeg): void { t.leg = leg; t.legSince = this.t; }

  private craneStopS(wi: WI): number {
    const call = this.calls[wi.call];
    const bx = call.berthX + call.bays[wi.bay].dx;
    return bx - this.layout.serviceStartX + V(EQ.tractor.length) / 2;
  }

  private routeTo(t: Tractor, link: number, stopOnLink: number, allowSameLink = true): void {
    const v = t.veh;
    const cur = this.traffic.currentLink(v);
    if (cur === link && allowSameLink) {
      const li = this.traffic.linkIndexAt(v, v.s);
      const sOn = v.s - v.linkStart[li];
      if (stopOnLink >= sOn - 0.01) { this.traffic.reroute(v, [], undefined, stopOnLink); return; }
    }
    const path = this.layout.net.pathTo(this.layout.net.links[cur].to, link);
    if (!path) throw new Error(`${t.name}: no path`);
    this.traffic.reroute(v, path, stopOnLink);
  }

  private leaveStand(t: Tractor): void {
    if (t.stand >= 0) { this.leaving.push({ stand: t.stand, veh: t.veh.id }); t.stand = -1; }
  }

  /** A vehicle is leaving a stand: the booking is released once its body has left the stand. */
  vacateStand(standId: number, vehId: number): void { this.leaving.push({ stand: standId, veh: vehId }); }

  private unbookLeftStands(): void {
    const net = this.layout.net;
    this.leaving = this.leaving.filter(({ stand, veh }) => {
      const st = net.stands[stand];
      const cell = net.cells[net.links[st.link].cells[0].cell];
      if (cell.owner === veh) return true;
      if (st.bookedBy === veh) st.bookedBy = -1;
      return false;
    });
  }

  private bookStand(t: Tractor, standId: number): void {
    const st = this.layout.net.stands[standId];
    if (st.bookedBy !== -1 && st.bookedBy !== t.id) throw new Error(`stand ${st.name} double-booked`);
    st.bookedBy = t.id;
    t.stand = standId;
  }

  standFree(standId: number): boolean {
    const st = this.layout.net.stands[standId];
    return st.bookedBy === -1 && !this.leaving.some((l) => l.stand === standId);
  }

  private goToStand(t: Tractor, standId: number, leg: TractorLeg): void {
    const prev = t.stand;
    if (prev !== standId) this.leaveStand(t);
    this.bookStand(t, standId);
    const st = this.layout.net.stands[standId];
    this.routeTo(t, st.link, st.stopS);
    this.setLeg(t, leg);
  }

  private goToPool(t: Tractor): void {
    const st = this.layout.net.stands.find((s) => s.kind === 'pool' && this.standFree(s.id));
    if (!st) throw new Error('no free pool stand (pool must have >= tractors stands)');
    this.released(t);
    this.goToStand(t, st.id, 'toPool');
  }

  goToCrane(t: Tractor, wi: WI): void {
    this.leaveStand(t);
    t.decided = -1;
    // Never a shortcut along the crane lane: crane-bound tractors must pass the holding area in order.
    this.routeTo(t, this.cranes[wi.crane].lane, this.craneStopS(wi), false);
    this.setLeg(t, 'toCrane');
  }

  /** Free = no job and parked (pool) or just finished at a stand / the crane. */
  /**
   * A stopped crane not expected back before a tractor could reach it gives back the empty tractors parked in the
   * holding area for it, newest job first (its release order stays whole): the crane it waits for may need them (soak-cranes seed 8, R6).
   */
  private handBack(cr: Crane): void {
    const mine = this.tractors.filter((t) => t.wi >= 0 && this.wis[t.wi].crane === cr.id && this.wis[t.wi].order > cr.releasedThrough)
      .sort((a, b) => this.wis[b.wi].order - this.wis[a.wi].order);
    for (const t of mine) {
      const wi = this.wis[t.wi];
      const parked = t.leg === 'toCrane' && t.stand >= 0 && this.layout.poolStandLinks.has(this.traffic.currentLink(t.veh)) && this.traffic.atStop(t.veh);
      if (wi.kind !== 'DSCH' || !parked) return;
      wi.tractor = -1; if (wi.status === 'ASSIGNED') wi.status = 'PLANNED';
      delete this.held[t.id];
      t.wi = -1; t.decided = -1; t.waitReason = null;
      const st = this.layout.net.stands[t.stand];
      this.routeTo(t, st.link, st.stopS);
      this.setLeg(t, 'inPool');
    }
  }

  private isFree(t: Tractor): boolean { return t.wi === -1 && (t.leg === 'inPool' || t.leg === 'idle'); }

  private routeDistance(t: Tractor, link: number): number {
    const net = this.layout.net;
    const cur = this.traffic.currentLink(t.veh);
    const path = net.pathTo(net.links[cur].to, link);
    if (!path) return Infinity;
    return path.reduce((a, l) => a + net.links[l].line.length, 0);
  }

  private dispatchTractors(): void {
    this.serveYardQueue();
    const multi = this.cranes.length > 1;
    if (multi && this.tractorMode === 'fixed') this.updateFixed();
    if (multi) for (const c of this.cranes) {
      if (!this.craneStopped(c)) continue;
      if (this.expectedWait(c) > this.driveFromHolding(c)) this.handBack(c);
      this.releaseFront(c);
    }
    const skip = new Set<number>();
    // Strictly in each crane's order: never assign its WI k+1 before WI k (keeps its queue deadlock-free).
    for (let guard = 0; guard < 20; guard++) {
      const cr = multi ? this.pickCrane(skip) : this.cranes[0];
      const wi = cr ? this.nextUnassigned(cr) : null;
      if (!cr || !wi) break;
      const giveUp = () => { if (!multi) return true; skip.add(cr.id); return false; };
      const free = this.tractors.filter((t) => this.isFree(t) && (!multi || this.tractorMode !== 'fixed' || t.fixedTo === cr.id));
      if (!free.length) { if (giveUp()) break; continue; }
      if (wi.kind === 'LOAD') {
        const pick = this.chooseLoadBox(wi);
        if (!pick) { if (giveUp()) break; continue; }
        let best = free[0], bd = Infinity;
        for (const t of free) { const d = t.stand === pick.stand ? 0 : this.routeDistance(t, this.layout.net.stands[pick.stand].link); if (d < bd) { bd = d; best = t; } }
        const box = this.containers.get(pick.box)!;
        box.boundWi = wi.id;
        wi.container = pick.box;
        wi.from = this.yard.pos((box.loc as { bay: number }).bay, (box.loc as { row: number }).row, (box.loc as { tier: number }).tier);
        this.assign(best, wi);
        if (best.stand === pick.stand && best.leg !== 'inPool') { this.setLeg(best, 'atPickup'); }
        else this.goToStand(best, pick.stand, 'toPickup');
      } else {
        // In-place continuation: a tractor that just delivered at the crane can take the next discharge
        // if it is the crane's very next tractor job and the stop is ahead.
        const atCrane = free.find((t) => t.leg === 'idle' && this.traffic.currentLink(t.veh) === cr.lane);
        const nextCraneOrder = this.nextCraneOrder(cr);
        if (atCrane && nextCraneOrder === wi.order && cr.releasedThrough === wi.order - 1 && cr.passedThrough === wi.order - 1) {
          const li = this.traffic.linkIndexAt(atCrane.veh, atCrane.veh.s);
          const sOn = atCrane.veh.s - atCrane.veh.linkStart[li];
          if (this.craneStopS(wi) >= sOn - 0.01) {
            this.assign(atCrane, wi);
            cr.releasedThrough = wi.order; cr.passedThrough = wi.order;
            this.routeTo(atCrane, cr.lane, this.craneStopS(wi));
            this.setLeg(atCrane, 'toCrane');
            continue;
          }
        }
        let best = free[0], bd = Infinity;
        for (const t of free) { const d = this.routeDistance(t, cr.lane); if (d < bd) { bd = d; best = t; } }
        this.assign(best, wi);
        this.goToCrane(best, wi);
      }
    }
    // Free tractors with nothing to do go to the pool.
    for (const t of this.tractors) if (t.wi === -1 && t.leg === 'idle') this.goToPool(t);
  }

  /**
   * Can this crane take tractors now? Working the ship, not broken down (a breakdown still to come needs its current
   * move finished), and not stopped on the rail behind another crane: tractors sent there would only queue, and the
   * crane it waits for may be the one that needs them.
   */
  private craneTakesTractors(cr: Crane): boolean {
    if (!cr.active || cr.downUntil >= 0) return false;
    return !this.railHeld(cr);
  }

  /**
   * Waiting for its turn on the rail (asked, not yet granted or moving). Its tractors wait in the holding area, not on
   * the quay road: queued there they block the tractors of the crane it waits for (soak-cranes seed 10, rail rework R6).
   */
  /**
   * Several cranes: a tractor leaves the holding area for a crane only (1) when the crane can use it, or is expected
   * to by the time it gets there (stopped: broken down, or waiting its turn on the rail), (2) while fewer than RELEASED of its tractors are out on the quay, and (3) if it has a safe spot: room
   * in the crane's own lane, behind the tractors already released to it, so it never queues on the shared road (the
   * west connector and the junction into the lanes). Rule (3) is zone control from vehicle-traffic practice: enter a
   * shared stretch only with a place to wait at the far end (soak-cranes seeds 8 and 10, rail rework R6).
   */
  private mayRelease(cr: Crane, wi: WI): boolean {
    if (this.cranes.length < 2) return true;
    if (this.craneStopped(cr) && this.expectedWait(cr) > this.driveFromHolding(cr)) return false;
    const out = this.tractors.filter((t) => t.wi >= 0 && (t.leg === 'toCrane' || t.leg === 'atCrane'))
      .map((t) => this.wis[t.wi]).filter((w) => w.crane === cr.id && w.order <= cr.releasedThrough)
      .sort((x, y) => x.order - y.order);
    if (out.length >= RELEASED) return false;
    return this.safeSpot(out, wi);
  }

  /** Room in the crane's lane for wi's tractor behind the ones released before it (queued nose to tail, by order). */
  private safeSpot(ahead: WI[], wi: WI): boolean {
    const len = V(EQ.tractor.length), gap = V(EQ.tractor.gap);
    let rear = Infinity;
    for (const w of ahead) rear = Math.min(this.craneStopS(w), rear - gap) - len;
    const front = Math.min(this.craneStopS(wi), rear - gap);
    return front - len >= 0;
  }

  private railHeld(cr: Crane): boolean {
    if (this.cranes.length < 2 || cr.railT === null) return false;
    const o = this.railOrders[cr.id];
    return !(cr.railMove?.kind === 'own' || cr.railMove?.kind === 'behind' || (!!o?.granted && !o.reason));
  }

  /** Broken down, or waiting its turn on the rail (several cranes). */
  craneStopped(cr: Crane): boolean { return this.cranes.length > 1 && (cr.downUntil >= 0 || this.railHeld(cr)); }

  /**
   * How long a stopped crane expects to wait, s (SIMPLIFIED, A-041): broken down, the engineer's estimate (not the
   * truth); on the rail, what is left of the position of the crane in its way at that crane's measured cycle, or that
   * crane's repair estimate. Not stopped: 0.
   */
  expectedWait(cr: Crane, depth = 0): number {
    if (cr.downUntil >= 0) return Math.max(0, cr.downGuess - this.t);
    if (!this.railHeld(cr)) return 0;
    const r = this.railOrders[cr.id]?.reason;
    if (!r || r.k === 'aside' || r.k === 'impossible') return 0;
    const b = this.cranes[r.by];
    if (b.downUntil >= 0) return Math.max(0, b.downGuess - this.t);
    if (b.held || !b.active) return Infinity;
    const own = this.posMovesLeft(b) * (this.cycleAvg[b.id] ?? this.cycleGuess());
    return own + (depth < 3 && this.railHeld(b) ? this.expectedWait(b, depth + 1) : 0);
  }

  /** Moves left in the bay position a crane is at (or going to). */
  private posMovesLeft(cr: Crane): number {
    const call = this.calls[this.activeCall];
    if (!call || cr.seqIdx >= cr.seq.length) return 0;
    const pos = call.bays[this.wis[cr.seq[cr.seqIdx]].bay].pos;
    let n = 0;
    for (let i = cr.seqIdx; i < cr.seq.length; i++) { const w = this.wis[cr.seq[i]]; if (call.bays[w.bay].pos !== pos) break; if (w.status !== 'DONE') n++; }
    return n;
  }

  /** Drive from the holding area to the crane, s (~5 m/s along the road, connector and lane). */
  private driveFromHolding(cr: Crane): number {
    const pools = this.layout.net.stands.filter((s) => s.kind === 'pool');
    const px = pools.reduce((a, s) => a + s.x, 0) / Math.max(1, pools.length);
    return (Math.abs(px - this.layout.serviceStartX) + 60 + Math.max(0, cr.x - this.layout.serviceStartX)) / 5;
  }

  /** A crane's measured round trip, s. */
  private roundTrip(cr: Crane): number { return this.tripAvg[cr.id] ?? this.tripGuess(cr); }

  /**
   * A stopped crane expecting a long wait lets the empty tractor at the front of its queue on the quay go (owner, R6):
   * checked every tick, so the one already parked under it goes at once and the next when it reaches the front. Every
   * tractor behind with a job for it (on the quay, in holding or on the way) moves up one job; the last job goes back
   * unassigned (undoing only the back of the order keeps it whole; seed 114 showed a hole at the front deadlocks the
   * crane's cap). Only when every one is empty (a loaded one's box belongs to this crane's bay, so it waits) and none
   * is driving out of the holding area or through a junction.
   */
  private releaseFront(cr: Crane): void {
    if (!this.craneStopped(cr) || cr.load !== null) return;
    if (this.expectedWait(cr) <= LONG_WAIT_TRIPS * this.roundTrip(cr)) return;
    // Every tractor with a job for this crane, in its order: out on the quay, parked in holding or on the way there.
    const chain = this.tractors.filter((t) => t.wi >= 0 && this.wis[t.wi].crane === cr.id && this.wis[t.wi].order >= 0)
      .sort((a, b) => this.wis[a.wi].order - this.wis[b.wi].order);
    if (!chain.length || chain[0].leg !== 'atCrane' || this.wis[chain[0].wi].order > cr.releasedThrough) return;
    const ws = chain.map((t) => this.wis[t.wi]);
    if (ws.some((w) => w.kind !== 'DSCH' || (w.order > cr.passedThrough && w.order <= cr.releasedThrough))) return;
    if (chain.some((t) => t.leg !== 'toCrane' && t.leg !== 'atCrane' || !this.traffic.canReroute(t.veh))) return;
    const out = chain.filter((t) => this.wis[t.wi].order <= cr.releasedThrough).length;
    // Each one out on the quay behind must be able to reach the stop of the job it takes (lanes are one way).
    for (let i = 1; i < out; i++) {
      const v = chain[i].veh;
      if (this.traffic.currentLink(v) !== cr.lane) continue;
      const li = this.traffic.linkIndexAt(v, v.s);
      if (this.craneStopS(ws[i - 1]) < v.s - v.linkStart[li] - 0.01) return;
    }
    const front = chain[0];
    delete this.held[front.id];
    front.wi = -1; front.decided = -1; front.waitReason = null;
    this.goToPool(front);
    for (let i = 1; i < chain.length; i++) {
      const t = chain[i], w = ws[i - 1];
      t.wi = w.id; w.tractor = t.id;
      if (i < out) { this.routeTo(t, cr.lane, this.craneStopS(w)); if (t.leg !== 'toCrane') this.setLeg(t, 'toCrane'); }
      else if (t.stand < 0 || this.layout.poolStandLinks.has(this.traffic.currentLink(t.veh))) {
        this.routeTo(t, cr.lane, this.craneStopS(w), false); // not yet released: still via the holding area
      } // (driving to a holding stand: routed on from there to its job's stop when it parks)
    }
    const last = ws[ws.length - 1];
    last.tractor = -1;
    if (last.status === 'ASSIGNED') last.status = 'PLANNED';
    cr.releasedThrough = cr.passedThrough = ws[out - 1].order - 1;
    this.log('crane', `${cr.name} expects a long wait: ${front.name} sent to other work`);
  }


  /**
   * Most tractors one crane may hold (several cranes): its need plus two, and never so many that the other working
   * cranes together could hold every tractor (keeps one free for whichever crane the rest are waiting on). Also when
   * it is the only one working (soak-cranes seed 6: all twelve queued at one crane jammed the lanes when it broke
   * down). The need is measured (tractorsNeeded), so the last crane gets as many as it can really use.
   */
  tractorCap(cr: Crane): number {
    if (this.cranes.length < 2) return Infinity;
    const working = this.cranes.filter((c) => c.active && this.movesLeft(c) > 0).length;
    const need = Math.ceil(this.tractorsNeeded(cr)) + 2;
    if (working < 2) return Math.max(1, need);
    return Math.max(1, Math.min(need, Math.floor((this.tractors.length - 1) / (working - 1))));
  }

  /** Tractors working for a crane right now (on their way, at it, or taking its box to the yard). */
  holding(cr: Crane): number { let n = 0; for (const t of this.tractors) if (t.wi >= 0 && this.wis[t.wi].crane === cr.id) n++; return n; }

  /** A tractor's job for a crane is over: record how long it was away (its queuing at the crane left out). */
  private released(t: Tractor): void {
    const h = this.held[t.id];
    t.wi = -1;
    if (!h) return;
    delete this.held[t.id];
    const away = this.t - h.since - h.queued;
    if (away > 0 && h.crane >= 0) this.tripAvg[h.crane] = ewma(this.tripAvg[h.crane] ?? this.tripGuess(this.cranes[h.crane]), away);
  }

  /** Before anything is measured: the drive to the middle of the yard and back at ~5 m/s plus 2 min yard handling (INVENTED, A-035). */
  private tripGuess(cr: Crane): number {
    const stands = this.layout.net.stands.filter((s) => s.kind === 'yard');
    const yx = stands.reduce((a, s) => a + s.x, 0) / Math.max(1, stands.length);
    const oneWay = Math.abs(410 - cr.x) + 75 + Math.abs(407 - yx);
    return 2 * oneWay / 5 + 120;
  }
  private cycleGuess(): number { return 120; }

  /**
   * Tractors a crane needs never to wait for one: how long a tractor is away on its job (measured: the drive, yard
   * waits and handling; not its queuing at the crane) over the crane's own cycle (measured, its waits left out).
   * SIMPLIFIED (A-035): a smoothed average of recent jobs; a dispatcher's judgement in real life.
   */
  tractorsNeeded(cr: Crane): number {
    const trip = this.tripAvg[cr.id] ?? this.tripGuess(cr), cycle = this.cycleAvg[cr.id] ?? this.cycleGuess();
    return Math.max(1, Math.min(this.tractors.length, trip / Math.max(30, cycle)));
  }

  /** Pooled: the working crane furthest below its share (the favoured or long crane weighs 1.6x), capped at need + 1. */
  private pickCrane(skip: Set<number>): Crane | null {
    const cands = this.cranes.filter((c) => !skip.has(c.id) && this.craneTakesTractors(c) && this.nextUnassigned(c) && this.holding(c) < this.tractorCap(c));
    if (!cands.length) return null;
    // Fixed: each crane has its own tractors, but cranes still share yard transfer points and boxes. Ask first for the
    // crane with fewest tractors on its work (the one about to stand idle), not always the lowest-numbered one, which
    // starved the end crane when one transfer point served all the remaining loads (soak, honesty gate 2026-12-16).
    if (this.tractorMode === 'fixed') return FAIR_FIXED ? cands.reduce((a, c) => (this.holding(c) < this.holding(a) ? c : a)) : cands[0];
    const fav = this.favour >= 0 ? this.favour : this.longCrane()?.id ?? -1;
    let best: Crane | null = null, bs = Infinity;
    for (const c of cands) {
      const h = this.holding(c);
      const full = cands.length > 1 && h >= Math.ceil(this.tractorsNeeded(c)) + 1 ? 1e6 : 0;
      const sc = full + h / (c.id === fav ? FAVOUR_WEIGHT : 1);
      if (sc < bs - 1e-9) { bs = sc; best = c; }
    }
    return best;
  }

  /**
   * Fixed tractors: dedicated to one crane. A tractor changes crane only when it is free (between trips, never
   * mid-trip). A crane with no tractor work left hands its tractors to the long crane.
   */
  private updateFixed(): void {
    const working = this.cranes.filter((c) => c.active && this.nextUnassigned(c));
    if (!working.length) return;
    const want = this.cranes.map(() => 0);
    const n = this.tractors.length;
    if (this.fixedPlan) {
      this.fixedPlan.forEach((g, i) => { want[i] = Math.max(0, g); });
      const long = this.longCrane();
      this.cranes.forEach((c, i) => { if (want[i] && !working.includes(c) && long && working.includes(long)) { want[long.id] += want[i]; want[i] = 0; } });
    } else {
      const d = distribute(n, working.length);
      working.forEach((c, i) => { want[c.id] = d[i]; });
    }
    const have = this.cranes.map((c) => this.tractors.filter((t) => t.fixedTo === c.id).length);
    for (const t of this.tractors) {
      if (!this.isFree(t)) continue;
      const g = t.fixedTo;
      if (g >= 0 && have[g] <= want[g]) continue;
      let to = -1;
      for (let i = 0; i < want.length; i++) if (have[i] < want[i] && (to < 0 || want[i] - have[i] > want[to] - have[to])) to = i;
      if (to < 0) continue;
      if (g >= 0) have[g]--;
      have[to]++;
      t.fixedTo = to;
    }
  }

  private nextUnassigned(cr: Crane): WI | null {
    for (let i = cr.seqIdx; i < cr.seq.length; i++) {
      const w = this.wis[cr.seq[i]];
      if (w.order >= 0 && w.tractor === -1 && w.status !== 'DONE') return w;
    }
    return null;
  }

  private nextCraneOrder(cr: Crane): number {
    for (let i = cr.seqIdx; i < cr.seq.length; i++) { const w = this.wis[cr.seq[i]]; if (w.order >= 0 && w.status !== 'DONE') return w.order; }
    return -1;
  }

  private assign(t: Tractor, wi: WI): void {
    t.wi = wi.id;
    this.held[t.id] = { since: this.t, crane: wi.crane, queued: 0 };
    wi.tractor = t.id;
    if (wi.status === 'PLANNED') wi.status = 'ASSIGNED';
  }

  private chooseLoadBox(wi: WI): { box: string; stand: number } | null {
    let best: { box: string; stand: number; score: number } | null = null;
    for (const c of this.containers.values()) {
      if (c.outCall !== wi.call || c.boundWi !== -1 || c.wclass !== wi.category || c.loc.k !== 'yard') continue;
      if (boxFeet(c.iso) !== this.calls[wi.call].bays[wi.bay].size) continue;
      const zone = this.yard.zoneOfBay(c.loc.bay);
      const stands = this.layout.net.stands.filter((s) => s.kind === 'yard' && s.zone === zone && this.standFree(s.id));
      if (!stands.length) continue;
      const bx = this.yard.bayX(c.loc.bay);
      let st = stands[0];
      for (const s of stands) if (Math.abs(s.x - bx) < Math.abs(st.x - bx)) st = s;
      const blockers = this.yard.stacks[c.loc.bay][c.loc.row].length - 1 - c.loc.tier;
      const score = blockers * 100 + Math.abs(st.x - bx) + this.rsBacklog(zone) * 30;
      if (!best || score < best.score || (score === best.score && c.id < best.box)) best = { box: c.id, stand: st.id, score };
    }
    return best ? { box: best.box, stand: best.stand } : null;
  }

  rsBacklog(zone: number): number {
    let n = 0;
    for (const t of this.tractors) if (t.stand >= 0) { const st = this.layout.net.stands[t.stand]; if (st.kind === 'yard' && st.zone === zone) n++; }
    if (this.landside) for (const k of this.landside.trucks) if (k.stand >= 0) { const st = this.layout.net.stands[k.stand]; if (st.kind === 'yard' && st.zone === zone) n++; }
    return n;
  }

  /**
   * Somewhere for a discharged box to go, asked as the crane is about to land it: a free transfer point, or else a place
   * in the yard queue. With others already queued, the tractor queues behind them (first come, first served).
   */
  private dropSlot(t: Tractor): boolean {
    if (t.stand >= 0 && this.layout.net.stands[t.stand].kind === 'yard') return true;
    if (this.yardQueue.includes(t.id)) return true;
    if (!this.yardQueue.length && this.bookDropStand(t)) return true;
    if (this.yardQueue.length >= YARD_QUEUE_CAP) return false;
    const q = this.layout.bufferStands.find((id) => this.standFree(id));
    if (q === undefined) return false;
    this.leaveStand(t);
    this.bookStand(t, q);
    this.yardQueue.push(t.id);
    return true;
  }

  /** The head of the yard queue takes the first transfer point that frees (the queue is served before new pickups). */
  private serveYardQueue(): void {
    while (this.yardQueue.length) {
      const t = this.tractors[this.yardQueue[0]];
      // On its way into a buffer bay with space already held ahead: it parks first, then goes on.
      if (t.leg === 'toQueue' && !this.traffic.canReroute(t.veh)) return;
      if (!this.bookDropStand(t)) return;
      this.yardQueue.shift();
      if (t.leg === 'toQueue' || t.leg === 'inQueue') {
        const st = this.layout.net.stands[t.stand];
        if (t.wi >= 0) this.wis[t.wi].to = `TP ${st.name}`;
        this.routeTo(t, st.link, st.stopS);
        this.setLeg(t, 'toDrop');
      }
    }
  }

  /** Book a yard transfer point for a discharged box (at the moment the crane is about to land it). */
  private bookDropStand(t: Tractor): boolean {
    if (t.stand >= 0 && this.layout.net.stands[t.stand].kind === 'yard') return true;
    let best: { stand: number; score: number } | null = null;
    for (const s of this.layout.net.stands) {
      if (s.kind !== 'yard' || !this.standFree(s.id)) continue;
      const free = this.yard.capacityOfZone(s.zone) - this.yard.countInZone(s.zone) - this.pendingInbound(s.zone);
      if (free < 5) continue;
      const score = this.rsBacklog(s.zone) * 100 - free + s.id * 0.01;
      if (!best || score < best.score) best = { stand: s.id, score };
    }
    if (!best) return false;
    this.leaveStand(t);
    this.bookStand(t, best.stand);
    return true;
  }

  pendingInbound(zone: number): number {
    let n = 0;
    for (const t of this.tractors) if (t.load && t.stand >= 0) { const st = this.layout.net.stands[t.stand]; if (st.kind === 'yard' && st.zone === zone && this.containers.get(t.load)?.loc.k === 'tractor' && (t.leg === 'toDrop' || t.leg === 'atDrop')) n++; }
    for (const r of this.rs) if (r.zone === zone && r.load && r.job?.kind === 'DROP') n++;
    if (this.landside) for (const k of this.landside.trucks) if (k.kind === 'DROP' && k.load && k.stand >= 0) { const st = this.layout.net.stands[k.stand]; if (st.kind === 'yard' && st.zone === zone) n++; }
    return n;
  }

  private tractorLeavesCraneLaden(t: Tractor, wi: WI): void {
    const booked = t.stand >= 0 ? this.layout.net.stands[t.stand] : null;
    if (!booked || booked.kind === 'buffer') {
      // No transfer point yet: wait in the yard queue buffer, off the quay, for one (A-033).
      wi.to = 'yard queue';
      if (booked) this.routeTo(t, booked.link, booked.stopS);
      this.setLeg(t, 'toQueue');
      return;
    }
    const st = this.layout.net.stands[t.stand];
    wi.to = `TP ${st.name}`;
    this.routeTo(t, st.link, st.stopS);
    this.setLeg(t, 'toDrop');
  }

  private tractorFreedAtCrane(t: Tractor, _wi: WI): void {
    this.released(t);
    this.setLeg(t, 'idle');
  }

  private tractorArrivals(t: Tractor): void {
    const v = t.veh;
    if (!this.traffic.atStop(v)) { t.waitReason = v.blockedBy ? (t.leg === 'toQueue' ? 'in the yard queue' : this.describeBlock(v)) : null; return; }
    t.waitReason = null;
    switch (t.leg) {
      case 'toPool': this.setLeg(t, 'inPool'); break;
      case 'toPickup': this.setLeg(t, 'atPickup'); break;
      case 'toDrop': this.setLeg(t, 'atDrop'); break;
      case 'toQueue': this.setLeg(t, 'inQueue'); break;
      case 'toCrane': {
        const cur = this.traffic.currentLink(v);
        if (this.layout.poolStandLinks.has(cur)) {
          // Parked in the holding area waiting for its turn: set the route on to the crane (exit is gated).
          const wi = this.wis[t.wi];
          this.routeTo(t, this.cranes[wi.crane].lane, this.craneStopS(wi));
        } else if (this.layout.craneLanes.includes(cur)) {
          this.setLeg(t, 'atCrane');
        }
        break;
      }
      default: break;
    }
    if (t.leg === 'toCrane' && this.layout.poolStandLinks.has(this.traffic.currentLink(v))) t.waitReason = 'waiting for its turn at the crane';
    if (t.leg === 'inQueue') t.waitReason = 'first in the yard queue: waiting for a transfer point';
  }

  private describeBlock(v: Vehicle): string {
    const b = v.blockedBy ?? '';
    if (b.startsWith('release')) return 'waiting for its turn at the crane';
    return 'in traffic';
  }

  // traffic hooks
  private tractorOf(v: Vehicle): Tractor { return this.tractors[v.id]; }

  private beforeBox(v: Vehicle, cell: number): boolean {
    if (cell !== this.layout.firstPoolBox || v.id >= TRUCK_ID0) return false;
    const t = this.tractorOf(v);
    if (t.leg !== 'toCrane' || t.decided === cell) return false;
    if (this.layout.poolStandLinks.has(v.route[v.route.length - 1])) return false; // already heading to a pool stand
    t.decided = cell;
    const wi = this.wis[t.wi];
    const cr = this.cranes[wi.crane];
    if (cr.releasedThrough === wi.order - 1 && this.mayRelease(cr, wi)) { cr.releasedThrough = wi.order; return false; }
    // Not our turn: wait in the holding area (pool) so we never block the road.
    const st = this.layout.net.stands.find((s) => s.kind === 'pool' && this.standFree(s.id));
    if (!st) throw new Error('holding area full');
    this.bookStand(t, st.id);
    this.routeTo(t, st.link, st.stopS);
    return true;
  }

  private mayEnterBox(v: Vehicle, _cell: number): true | string {
    if (v.id >= TRUCK_ID0) return true;
    const t = this.tractorOf(v);
    if (t.leg !== 'toCrane') return true;
    const cur = this.traffic.currentLink(v);
    if (!this.layout.poolStandLinks.has(cur)) return true;
    const wi = this.wis[t.wi];
    const cr = this.cranes[wi.crane];
    if (cr.passedThrough === wi.order - 1 && cr.releasedThrough === wi.order - 1 && this.mayRelease(cr, wi)) return true;
    return 'release order';
  }

  private onBoxAcquired(v: Vehicle, cell: number): void {
    if (v.id >= TRUCK_ID0) return;
    const t = this.tractorOf(v);
    if (t.leg !== 'toCrane') return;
    const wi = this.wis[t.wi];
    const cr = this.cranes[wi.crane];
    const cur = this.traffic.currentLink(v);
    if (this.layout.poolStandLinks.has(cur)) { cr.releasedThrough = wi.order; this.leaveStand(t); }
    if (cell === this.layout.releaseBox) {
      if (cr.passedThrough !== wi.order - 1) throw new Error(`release order broken: ${t.name} for ${cr.name} order ${wi.order}, passed ${cr.passedThrough}`);
      cr.passedThrough = wi.order;
    }
  }

  // ---------------------------------------------------------------- reach stackers
  private rsSpread(): number { return Math.max(0.8, Math.min(1.4, this.rngOps.normal(1, 0.1))); }

  private stepRS(r: RS): void {
    if (!r.program) {
      let o: RsOrder | null = null;
      if (r.manual) {
        while (r.orders.length && !o) {
          const head = r.orders.shift()!;
          const err = this.validateRsOrder(r, head, false);
          if (err) { r.lastError = err; this.log('yard', `${r.name}: order cancelled: ${err}`); } else o = head;
        }
      } else o = this.autoRsOrder(r);
      if (!o) { r.idle += DT; return; }
      r.program = this.rsProgram(r, o);
      r.current = o;
      r.phase = 0;
    }
    r.program.step(DT);
    this.kpi.rsBusy += DT;
    this.lastProgressT = this.t;
    if (r.program.done) { r.program = null; r.job = null; r.current = null; }
  }

  // ----- yard clients: whoever is booked on a transfer point (tractor or truck)
  clientAt(standId: number): Client | null {
    const st = this.layout.net.stands[standId];
    if (st.kind !== 'yard' || st.bookedBy < 0) return null;
    if (st.bookedBy < TRUCK_ID0) { const t = this.tractors[st.bookedBy]; return t && t.stand === standId ? { kind: 'tractor', t, stand: standId } : null; }
    const k = this.landside?.truck(st.bookedBy);
    return k && k.stand === standId ? { kind: 'truck', k, stand: standId } : null;
  }
  /** Box the client has brought for the yard (or null). */
  clientDrop(c: Client): string | null {
    if (c.kind === 'tractor') return c.t.load && c.t.wi >= 0 && (c.t.leg === 'atDrop' || c.t.leg === 'toDrop') ? c.t.load : null;
    return c.k.kind === 'DROP' && c.k.load && (c.k.state === 'atTP' || c.k.state === 'toTP') ? c.k.load : null;
  }
  /** Box the client has come to collect (or null). */
  clientWants(c: Client): string | null {
    if (c.kind === 'tractor') { const wi = c.t.wi >= 0 ? this.wis[c.t.wi] : null; return wi && wi.kind === 'LOAD' && !c.t.load && (c.t.leg === 'atPickup' || c.t.leg === 'toPickup') ? wi.container : null; }
    return c.k.kind === 'PICK' && !c.k.load && (c.k.state === 'atTP' || c.k.state === 'toTP') ? c.k.box : null;
  }
  clientReady(c: Client): boolean {
    if (c.kind === 'tractor') return (c.t.leg === 'atDrop' || c.t.leg === 'atPickup') && this.traffic.atStop(c.t.veh);
    return c.k.state === 'atTP' && !!c.k.veh && this.traffic.atStop(c.k.veh);
  }
  clientName(c: Client): string { return c.kind === 'tractor' ? c.t.name : c.k.plate; }
  /** Auto priority: waterside (crane order) first; a truck waiting over 15 min jumps the queue (INVENTED, A-024). */
  private clientKey(c: Client): number {
    // Waterside: the crane's next tractors first (orders are per crane, so counted from each crane's progress).
    if (c.kind === 'tractor') { const w = c.t.wi >= 0 ? this.wis[c.t.wi] : null; return w ? w.order - this.cranes[w.crane].releasedThrough : 1e5; }
    const since = c.k.tTP >= 0 ? c.k.tTP : this.t;
    return this.t - since > 900 ? -1e6 + since : 1e6 + since;
  }

  zoneSpots(zone: number): { bay: number; row: number }[] {
    const out: { bay: number; row: number }[] = [];
    for (const bay of this.yard.baysInZone(zone)) for (let row = 0; row < this.yard.g.rows; row++) out.push({ bay, row });
    return out;
  }

  /** The automatic reach-stacker driver: the same orders a player would give. */
  autoRsOrder(r: RS): RsOrder | null {
    const cands: { key: number; o: () => RsOrder }[] = [];
    for (const st of this.layout.net.stands) {
      if (st.kind !== 'yard' || st.zone !== r.zone) continue;
      const c = this.clientAt(st.id);
      if (!c) continue;
      const drop = this.clientDrop(c);
      if (drop && this.clientReady(c)) {
        const box = this.containers.get(drop)!;
        cands.push({ key: this.clientKey(c), o: () => ({ k: 'take', stand: st.id, to: this.chooseStack(r, st.x, null, box) }) });
      }
      const want = this.clientWants(c);
      if (want) {
        const box = this.containers.get(want);
        if (!box || box.loc.k !== 'yard') continue;
        const loc = box.loc;
        const stack = this.yard.stacks[loc.bay][loc.row];
        if (stack.length - 1 > loc.tier) {
          const top = this.containers.get(stack[stack.length - 1])!;
          cands.push({ key: this.clientKey(c), o: () => ({ k: 'shift', from: { bay: loc.bay, row: loc.row }, to: this.chooseStack(r, this.yard.bayX(loc.bay), { bay: loc.bay, row: loc.row }, top) }) });
        } else if (this.clientReady(c)) cands.push({ key: this.clientKey(c), o: () => ({ k: 'give', from: { bay: loc.bay, row: loc.row }, stand: st.id }) });
      }
    }
    if (!cands.length) return null;
    let best = cands[0];
    for (const c of cands) if (c.key < best.key) best = c;
    return best.o();
  }

  private inZone(r: RS, s: { bay: number; row: number }): boolean {
    return s.bay >= 0 && s.bay < this.yard.g.bays && s.row >= 0 && s.row < this.yard.g.rows && this.yard.zoneOfBay(s.bay) === r.zone;
  }

  /** Why an order cannot be carried out (null = fine). `queued` = checking when the player queues it. */
  validateRsOrder(r: RS, o: RsOrder, queued: boolean): string | null {
    const stackOf = (s: { bay: number; row: number }) => this.yard.stacks[s.bay][s.row];
    const pos = (s: { bay: number; row: number }) => `A-${String(s.bay + 1).padStart(2, '0')}-${s.row + 1}`;
    if (o.k === 'take' || o.k === 'give') {
      const st = this.layout.net.stands[o.stand];
      if (!st || st.kind !== 'yard' || st.zone !== r.zone) return `${st?.name ?? 'stand'} is not one of ${r.name}'s transfer points`;
      const c = this.clientAt(o.stand);
      if (!c) return `nobody at ${st.name}`;
      if (o.k === 'take') {
        if (!this.clientDrop(c)) return `${this.clientName(c)} at ${st.name} has nothing to drop`;
        if (!this.inZone(r, o.to)) return `${pos(o.to)} is outside ${r.name}'s bays`;
        if (stackOf(o.to).length >= this.yard.maxTiers[o.to.row]) return `${pos(o.to)} is full`;
        if (!queued && !this.clientReady(c) && c.kind === 'truck' && c.k.state !== 'toTP') return `${this.clientName(c)} is not at ${st.name}`;
      } else {
        const want = this.clientWants(c);
        if (!want) return `${this.clientName(c)} at ${st.name} is not collecting a box`;
        if (!this.inZone(r, o.from)) return `${pos(o.from)} is outside ${r.name}'s bays`;
        const stack = stackOf(o.from);
        if (queued ? !stack.includes(want) : stack[stack.length - 1] !== want) return queued ? `${formatContainerNumber(want)} is not in ${pos(o.from)}` : `${formatContainerNumber(want)} is not on top of ${pos(o.from)}`;
      }
      return null;
    }
    if (!this.inZone(r, o.from) || !this.inZone(r, o.to)) return `outside ${r.name}'s bays`;
    if (o.from.bay === o.to.bay && o.from.row === o.to.row) return 'same stack';
    if (!queued && stackOf(o.from).length === 0) return `${pos(o.from)} is empty`;
    if (!queued && stackOf(o.to).length >= this.yard.maxTiers[o.to.row]) return `${pos(o.to)} is full`;
    return null;
  }

  private rsMoves(r: RS) {
    const E = EQ.reachStacker;
    const acts: Action[] = [];
    let x = r.x, z = r.z;
    const travel = (to: number, laden: boolean) => {
      to = Math.max(r.xmin, Math.min(r.xmax, to));
      const from = x, d = to - from, v = laden ? V(E.speedLaden) : V(E.speedEmpty), a = V(E.accel);
      if (Math.abs(d) > 0.01) acts.push({ label: 'travel', dur: trapTime(d, v, a), update: (f) => { r.x = from + d * trapFrac(f, d, v, a); } });
      x = to;
    };
    const lift = (to: number, laden: boolean) => {
      const from = z, d = to - from, v = laden ? V(E.hoistSpeedLaden) : V(E.hoistSpeedEmpty);
      acts.push({ label: 'boom', dur: Math.abs(d) / v + 1, update: (f) => { r.z = from + d * f; } });
      z = to;
    };
    const maneuver = (label: string) => acts.push({ label, dur: V(E.maneuverSeconds) * this.rsSpread() });
    return { acts, travel, lift, maneuver, E };
  }

  /** Choose a stack in the zone for a box: avoid burying boxes due out, keep near, prefer lower stacks. */
  chooseStack(r: RS, nearX: number, exclude: { bay: number; row: number } | null, incoming: Container): { bay: number; row: number } {
    let best: { bay: number; row: number; score: number } | null = null;
    for (const bay of this.yard.baysInZone(r.zone)) for (let row = 0; row < this.yard.g.rows; row++) {
      if (exclude && exclude.bay === bay && exclude.row === row) continue;
      const st = this.yard.stacks[bay][row];
      if (st.length >= this.yard.maxTiers[row]) continue;
      let bound = 0, outbound = 0;
      for (const id of st) { const c = this.containers.get(id)!; if (c.boundWi >= 0 || (c.truckRef ?? -1) >= 0) bound++; if (c.outCall >= 0 && c.outCall !== incoming.outCall) outbound++; }
      const score = bound * 10000 + (incoming.outCall >= 0 ? 0 : outbound * 300) + st.length * 8 + Math.abs(this.yard.bayX(bay) - nearX) / 6 + row * 2;
      if (!best || score < best.score) best = { bay, row, score };
    }
    if (!best) throw new Error(`zone ${r.zone} full`);
    return best;
  }

  private rsProgram(r: RS, o: RsOrder): Program {
    if (o.k === 'take') return this.rsTake(r, this.clientAt(o.stand)!, o.to);
    if (o.k === 'give') return this.rsGive(r, this.clientAt(o.stand)!, o.from);
    return this.rsShift(r, o.from, o.to);
  }

  private waitClient(acts: Action[], c: Client): void {
    acts.push({ label: 'wait for vehicle', dur: 0, waitReason: 'waiting for vehicle', until: () => this.clientReady(c) });
  }

  /** Lift a box off a tractor/truck chassis and land it in the yard. */
  private rsTake(r: RS, cl: Client, dest: { bay: number; row: number }): Program {
    const st = this.layout.net.stands[cl.stand];
    const boxId = this.clientDrop(cl)!;
    const c = this.containers.get(boxId)!;
    const { acts, travel, lift, maneuver } = this.rsMoves(r);
    const wi = cl.kind === 'tractor' ? this.wis[cl.t.wi] : null;
    r.job = { kind: 'DROP', wi: wi?.id ?? -1, label: `drop ${c.id} from ${this.clientName(cl)}` };
    travel(st.x, false);
    this.waitClient(acts, cl);
    maneuver('approach vehicle');
    lift(Z_CHASSIS, false);
    acts.push({ label: 'lock', dur: V(EQ.reachStacker.lockSeconds), onEnd: () => {
      if (!this.clientReady(cl) || this.clientDrop(cl) !== c.id) throw new Error('RS drop: vehicle not ready');
      if (cl.kind === 'tractor') cl.t.load = null; else cl.k.load = null;
      r.load = c.id; c.loc = { k: 'rs', id: r.id }; r.phase = 1;
    } });
    lift(RS_CARRY_Z + 0.6, true);
    acts.push({ label: 'clear', dur: 1, onEnd: () => {
      this.kpi.rsProductive++; r.stats.takes++;
      if (cl.kind === 'tractor') {
        wi!.to = this.yard.pos(dest.bay, dest.row, this.yard.stacks[dest.bay][dest.row].length);
        this.released(cl.t); this.setLeg(cl.t, 'idle');
      } else this.landside!.served(cl.k);
    } });
    travel(this.yard.bayX(dest.bay), true);
    maneuver('approach stack');
    const stack = this.yard.stacks[dest.bay][dest.row];
    lift(stack.length * 2.59, true);
    acts.push({ label: 'reach & unlock', dur: V(EQ.reachStacker.unlockSeconds) + dest.row * 3, onStart: () => { r.reachRow = dest.row; }, onEnd: () => {
      if (stack.length >= this.yard.maxTiers[dest.row]) throw new Error('RS drop: stack full');
      stack.push(c.id); r.load = null; c.loc = { k: 'yard', bay: dest.bay, row: dest.row, tier: stack.length - 1 }; r.phase = 2;
      c.yIn = { t: this.t, by: this.placer(r) };
    } });
    lift(RS_CARRY_Z, false);
    return new Program(acts);
  }

  /** Pick the top box of a stack and land it on a tractor/truck chassis. */
  private rsGive(r: RS, cl: Client, from: { bay: number; row: number }): Program {
    const st = this.layout.net.stands[cl.stand];
    const stack = this.yard.stacks[from.bay][from.row];
    const boxId = stack[stack.length - 1];
    const c = this.containers.get(boxId)!;
    const tier = stack.length - 1;
    const { acts, travel, lift, maneuver } = this.rsMoves(r);
    const wi = cl.kind === 'tractor' ? this.wis[cl.t.wi] : null;
    r.job = { kind: 'PICK', wi: wi?.id ?? -1, label: `pick ${c.id} for ${this.clientName(cl)}` };
    travel(this.yard.bayX(from.bay), false);
    maneuver('approach stack');
    lift(tier * 2.59, false);
    acts.push({ label: 'reach & lock', dur: V(EQ.reachStacker.lockSeconds) + from.row * 3, onStart: () => { r.reachRow = from.row; }, onEnd: () => {
      if (stack[stack.length - 1] !== c.id) throw new Error('RS pick: box not on top');
      stack.pop(); r.load = c.id; c.loc = { k: 'rs', id: r.id }; r.phase = 1;
    } });
    lift(RS_CARRY_Z, true);
    travel(st.x, true);
    this.waitClient(acts, cl);
    maneuver('approach vehicle');
    lift(Z_CHASSIS, true);
    acts.push({ label: 'unlock', dur: V(EQ.reachStacker.unlockSeconds), onEnd: () => {
      if (!this.clientReady(cl) || this.clientWants(cl) !== c.id) throw new Error('RS pick: vehicle not ready');
      r.load = null; this.kpi.rsProductive++; r.stats.gives++; r.phase = 2;
      this.traceHandover(r, cl, c.id, from);
      if (cl.kind === 'tractor') { cl.t.load = c.id; c.loc = { k: 'tractor', id: cl.t.id }; }
      else { cl.k.load = c.id; c.loc = { k: 'truck', id: cl.k.id }; }
    } });
    lift(RS_CARRY_Z + 0.6, false);
    acts.push({ label: 'clear', dur: 1, onEnd: () => { if (cl.kind === 'tractor') this.goToCrane(cl.t, wi!); else this.landside!.served(cl.k); } });
    lift(RS_CARRY_Z, false);
    return new Program(acts);
  }

  /** Move a box from one stack to another (a rehandle when digging, housekeeping otherwise). */
  private rsShift(r: RS, from: { bay: number; row: number }, dest: { bay: number; row: number }): Program {
    const stack = this.yard.stacks[from.bay][from.row];
    const topId = stack[stack.length - 1];
    const top = this.containers.get(topId)!;
    const { acts, travel, lift, maneuver } = this.rsMoves(r);
    r.job = { kind: 'DIG', wi: -1, label: `rehandle ${topId}` };
    travel(this.yard.bayX(from.bay), false);
    maneuver('approach stack');
    lift((stack.length - 1) * 2.59, false);
    acts.push({ label: 'reach & lock', dur: V(EQ.reachStacker.lockSeconds) + from.row * 3, onStart: () => { r.reachRow = from.row; }, onEnd: () => {
      if (stack[stack.length - 1] !== topId) throw new Error('RS dig: top changed');
      this.noteDig(stack, top);
      stack.pop(); r.load = topId; top.loc = { k: 'rs', id: r.id }; r.phase = 1;
    } });
    lift(RS_CARRY_Z, true);
    travel(this.yard.bayX(dest.bay), true);
    maneuver('approach stack');
    const ds = this.yard.stacks[dest.bay][dest.row];
    lift(ds.length * 2.59, true);
    acts.push({ label: 'reach & unlock', dur: V(EQ.reachStacker.unlockSeconds) + dest.row * 3, onStart: () => { r.reachRow = dest.row; }, onEnd: () => {
      if (ds.length >= this.yard.maxTiers[dest.row]) throw new Error('RS dig: stack full');
      ds.push(topId); r.load = null; top.loc = { k: 'yard', bay: dest.bay, row: dest.row, tier: ds.length - 1 }; r.phase = 2;
      top.yIn = { t: this.t, by: this.placer(r) };
      this.kpi.rehandles++; r.stats.shifts++;
      this.log('yard', `${r.name}: rehandle ${formatContainerNumber(topId)} to ${this.yard.pos(dest.bay, dest.row, ds.length - 1)}`);
    } });
    lift(RS_CARRY_Z, false);
    return new Program(acts);
  }

  // ----- causal traces (pillars §6; REAL cause, the record itself is a game aid)
  private placer(r: RS): string { return r.manual ? 'you' : r.name; }

  /** A box is lifted off a stack: remember it against every box below that a vehicle or the ship is waiting for. */
  private noteDig(stack: string[], top: Container): void {
    for (let i = 0; i < stack.length - 1; i++) {
      const b = this.containers.get(stack[i])!;
      if (b.boundWi < 0 && (b.truckRef ?? -1) < 0) continue;
      const list = this.digs.get(b.id) ?? [];
      list.push({ box: top.id, t: top.yIn?.t ?? 0, by: top.yIn?.by ?? 'before' });
      this.digs.set(b.id, list);
    }
  }

  /** The box reaches its vehicle: if boxes had to be dug off it, record what that cost and why. */
  private traceHandover(r: RS, cl: Client, box: string, from: { bay: number; row: number }): void {
    const digs = this.digs.get(box);
    if (!digs) return;
    this.digs.delete(box);
    const since = cl.kind === 'tractor' ? cl.t.legSince : cl.k.tTP >= 0 ? cl.k.tTP : this.t;
    const tr: YardTrace = { t: this.t, rs: r.id, box, client: this.clientName(cl), tp: this.layout.net.stands[cl.stand].name, forCrane: cl.kind === 'tractor', crane: cl.kind === 'tractor' && cl.t.wi >= 0 ? this.cranes[this.wis[cl.t.wi].crane]?.name : undefined, wait: Math.max(0, this.t - since), bay: from.bay, row: from.row, digs };
    this.traces.push(tr);
    if (this.traces.length > 200) this.traces.splice(0, this.traces.length - 200);
  }

  // ---------------------------------------------------------------- KPIs / fingerprint
  gcr(call?: VesselCall): number {
    const c = call ?? this.calls[this.activeCall];
    if (!c || c.tFirstMove < 0 || c.moves < 2) return 0;
    const end = c.status === 'working' && this.cranes.some((cr) => cr.program && !cr.yielding) ? this.t : c.tLastMove;
    const hrs = (end - c.tFirstMove) / 3600;
    return hrs > 0 ? c.moves / hrs : 0;
  }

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

function distribute(total: number, parts: number): number[] {
  const out = Array.from({ length: parts }, (_, i) => Math.floor(total / parts) + (i < total % parts ? 1 : 0));
  return out;
}

export function createSim(scenario: Scenario, seed: number | string): Sim { return new Sim(scenario, seed); }
