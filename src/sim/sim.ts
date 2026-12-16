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

const V = <T>(x: { value: T }) => x.value;
const DT = V(EQ.sim.tickSeconds);
/** Wait reason while a crane in convoy closes up to its spot behind the one ahead. */
const CLOSE_UP = 'closing up behind the crane ahead';
/** Cranes travel in convoy (BACKLOG #26). Off until the forecast models the yard feed limit (owner, 2026-12-16). */
export const CONVOY = false;
/** Fixed tractors: serve the crane with fewest tractors on its work first. Off with CONVOY, for the same reason. */
export const FAIR_FIXED = false;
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
  downGuess: number;
  breakPending: number;
  /** Gantrying out of another crane's way (no work instruction). */
  yielding: boolean;
  /** Waiting on another crane along the rail: who, the stretch needed, since when. */
  railWait: { by: number; lo: number; hi: number; since: number } | null;
  /** Where a crane moving aside is going (see railYields). */
  yieldTo: number;
  /** Following this neighbour along the rail (convoy, BACKLOG #26), or -1. */
  convoy: number;
  /** When it began waiting on the rail for its next job (-1: not waiting). Kept while it is moved aside, so it keeps its place in the queue. */
  railAge: number;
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
        active: true, joinAt: -1, target: x, downUntil: -1, downGuess: -1, breakPending: 0, yielding: false, yieldTo: -1, convoy: -1, railAge: -1, railWait: null, wiStart: -1, wiWait: 0, wiRail: 0,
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
    for (const cr of this.cranes) this.stepCrane(cr);
    if (this.cranes.length > 1) this.railYields();
    for (const r of this.rs) this.stepRS(r);
    if (!this.scenario.instantLandside) this.dispatchTractors();
    this.landside?.beforeTraffic();
    this.traffic.step(this.t, {
      beforeBox: (v, cell) => this.beforeBox(v, cell),
      mayEnterBox: (v, cell) => this.mayEnterBox(v, cell),
      onBoxAcquired: (v, cell) => this.onBoxAcquired(v, cell),
    });
    for (const tr of this.tractors) this.tractorArrivals(tr);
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
      active[k].seq.push(...list.map((w) => w.id));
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
      if (!call || call.status !== 'working' || cr.seqIdx >= cr.seq.length) { cr.waitReason = null; cr.railAge = -1; return; }
      if (cr.held) { this.kpi.craneHeld += DT; cr.waitReason = 'held by controller'; return; }
      const wi = this.wis[cr.seq[cr.seqIdx]];
      cr.wi = wi.id;
      wi.status = 'ACTIVE';
      cr.wiStart = this.t; cr.wiWait = 0; cr.wiRail = 0;
      cr.program = this.craneProgram(call, wi, cr);
    }
    const r = cr.program.step(DT);
    cr.waitReason = r.reason;
    if (r.waited > 0) {
      if (!cr.yielding) { cr.wiWait += r.waited; if (cr.railWait && r.reason !== YARD_WAIT) cr.wiRail += r.waited; }
      if (cr.yielding || r.reason === CLOSE_UP) { /* moving aside, or closing up in a convoy: not a wait of the ship's */ }
      else if (r.reason === YARD_WAIT) { this.kpi.craneWaitYard += r.waited; cr.stats.waitYard += r.waited; }
      else if (cr.railWait) { this.kpi.craneWaitRail += r.waited; cr.stats.waitRail += r.waited; }
      else { this.kpi.craneWaitTractor += r.waited; cr.stats.waitTractor += r.waited; }
    } else this.lastProgressT = this.t;
    if (cr.program.done) {
      cr.program = null; cr.target = cr.x; cr.railWait = null; cr.convoy = -1;
      if (cr.yielding) cr.yielding = false;
      else { cr.railAge = -1; if (cr.wi >= 0) this.stdTimes.observe(this.wis[cr.wi], this.t - cr.wiStart - cr.wiRail, cr.id, cr.wiWait - cr.wiRail); cr.wi = -1; cr.seqIdx++; }
    }
  }

  /**
   * Can the crane gantry to x? Its sweep must stay a portal's width clear of every other crane and of where that crane
   * is going (so cranes never meet or pass). When clear, the move is reserved.
   */
  private railClear(cr: Crane, x: number, wi?: WI): boolean {
    // What the move needs: the sweep, plus the whole bay position it is going to work (two 20' bays share one).
    const ext = wi ? this.posExtent(wi) : null;
    const lo = Math.min(cr.x, x, ext?.lo ?? x), hi = Math.max(cr.x, x, ext?.hi ?? x);
    // An older waiter has claimed this side of the rail: don't head (further) into the stretch it needs (a crane already
    // working a bay finishes it first; moving aside is always allowed).
    const cl = this.railClaims.get(cr.id), staying = ext && cr.x >= ext.lo - 0.5 && cr.x <= ext.hi + 0.5;
    if (cl && !cr.yielding && !staying && (cl.dir > 0 ? Math.min(x, ext?.lo ?? x) < Math.min(cl.need - 0.5, cr.x - 1e-6) : Math.max(x, ext?.hi ?? x) > Math.max(cl.need + 0.5, cr.x + 1e-6))) {
      // It waits on its neighbour on the claimant's side (the claimant itself may be further along).
      cr.railWait = { by: cr.id - cl.dir, lo, hi, since: cr.railWait?.since ?? this.railSince(cr) };
      return false;
    }
    // The nearest crane in the way (so a crane beyond a broken-down neighbour waits for that neighbour).
    let by: Crane | null = null, n = 0;
    for (const o of this.cranes) {
      if (o === cr) continue;
      const os = this.railSpan(o);
      if (os.lo < hi + CRANE_GAP - 1e-6 && os.hi > lo - CRANE_GAP + 1e-6) { n++; if (!by || Math.abs(o.id - cr.id) < Math.abs(by.id - cr.id)) by = o; }
    }
    // Convoy (BACKLOG #26): the only crane in the way is already rolling the same way and stops far enough ahead.
    if (by && n === 1 && wi && this.canFollow(cr, by, x, lo, hi)) {
      cr.convoy = by.id; cr.railWait = null; cr.target = x;
      return true;
    }
    if (by) {
      cr.railWait = { by: by.id, lo, hi, since: cr.railWait?.since ?? this.railSince(cr) }; // keeps its place in the queue
      return false;
    }
    cr.railWait = null;
    cr.target = x;
    return true;
  }

  /**
   * Can `cr` set off for x behind `o`? REAL: anti-collision sensors keep the gap, so cranes can travel in convoy.
   * Only behind a crane on its way to a bay (its move can't be replaced mid-way), already a gap ahead, moving the same
   * way, that will stop (with the bay it works) a gap beyond everything `cr` needs. `cr` never closes inside the gap on
   * the way (its move is held back if it would).
   */
  private canFollow(cr: Crane, o: Crane, x: number, lo: number, hi: number): boolean {
    const dir = Math.sign(x - cr.x);
    if (!CONVOY || !dir || cr.yielding || o.yielding || o.railWait || o.downUntil >= 0) return false;
    if (Math.sign(o.x - cr.x) !== dir || Math.abs(o.x - cr.x) < CRANE_GAP - 1e-6) return false;
    if (!o.program?.current?.label.startsWith('gantry to bay') || Math.sign(o.target - o.x) !== dir || Math.abs(o.target - o.x) < 0.5) return false;
    const e = o.wi >= 0 ? this.posExtent(this.wis[o.wi]) : { lo: o.target, hi: o.target };
    return dir > 0 ? Math.min(o.target, e.lo) >= hi + CRANE_GAP : Math.max(o.target, e.hi) <= lo - CRANE_GAP;
  }

  /** Between two moves of the same bay: its next move is where it stands. */
  private moreHere(c: Crane): boolean {
    if (c.seqIdx >= c.seq.length) return false;
    const e = this.posExtent(this.wis[c.seq[c.seqIdx]]);
    return c.x >= e.lo - 0.5 && c.x <= e.hi + 0.5;
  }

  /** Along-quay extent of the bay position a work instruction is in (both bays of a 20' pair). */
  private posExtent(wi: WI): { lo: number; hi: number } {
    const call = this.calls[wi.call];
    const xs = baysAt(call, call.bays[wi.bay].pos).map((b) => call.berthX + call.bays[b].dx);
    return { lo: Math.min(...xs), hi: Math.max(...xs) };
  }

  /**
   * The stretch of rail a crane holds: where it is and where it has reserved to go, plus the whole bay position it
   * is working (so a neighbour can't start the adjacent position while it shuttles between two 20' bays).
   */
  private railSpan(o: Crane): { lo: number; hi: number } {
    let lo = Math.min(o.x, o.target), hi = Math.max(o.x, o.target);
    let wi: WI | null = null;
    if (o.wi >= 0 && !o.railWait && !o.yielding) wi = this.wis[o.wi];
    else if (!o.program && o.active && o.seqIdx < o.seq.length) wi = this.wis[o.seq[o.seqIdx]];
    if (wi && wi.call === this.activeCall) {
      const e = this.posExtent(wi);
      if (o.x >= e.lo - 0.1 && o.x <= e.hi + 0.1 || o.target >= e.lo - 0.1 && o.target <= e.hi + 0.1) { lo = Math.min(lo, e.lo); hi = Math.max(hi, e.hi); }
    }
    return { lo, hi };
  }

  /** The gantry move to x (with the rail check first when there are other cranes). */
  private gantryActs(cr: Crane, acts: Action[], from: number, to: number, label: string, why: () => string, wi?: WI): void {
    if (this.cranes.length > 1) {
      acts.push({ label: 'wait for rail', dur: 0, get waitReason() { return why(); }, until: () => this.railClear(cr, to, wi) });
    }
    const d = to - from, v = V(EQ.sts.gantrySpeed);
    // In convoy, never closer than a gap to the crane ahead; then close up to the spot once it has stopped.
    const behind = (nx: number) => { if (cr.convoy < 0) return nx; const l = this.cranes[cr.convoy]; return d > 0 ? Math.min(nx, l.x - CRANE_GAP) : Math.max(nx, l.x + CRANE_GAP); };
    acts.push({ label, dur: trapTime(d, v, 0.2), update: (f) => { cr.x = behind(from + d * trapFrac(f, d, v, 0.2)); } });
    if (this.cranes.length > 1) acts.push({ label: 'close up', dur: 0, waitReason: CLOSE_UP, until: () => {
      if (cr.convoy >= 0 && Math.abs(cr.x - to) > 1e-6) { cr.x = behind(cr.x + Math.sign(to - cr.x) * Math.min(Math.abs(to - cr.x), v * DT)); if (Math.abs(cr.x - to) > 1e-6) return false; }
      cr.x = to; cr.convoy = -1;
      return true;
    } });
  }

  /**
   * Cranes on one rail take turns (SIMPLIFIED): the crane that has waited longest gets its space first. Every free crane
   * on that side (idle, waiting, or already moving aside) backs off towards the rail end, and nobody else may push the
   * cranes on that side or the waiter itself, so the oldest claim always clears. A later waiter may only push cranes
   * nobody older has claimed. Busy cranes finish their current move first.
   */
  /** Stretches of rail claimed by the longest waiters (crane id → claim), from the last railYields. */
  private railClaims = new Map<number, { by: number; dir: number; need: number }>();

  /** A waiter's place in the rail queue: when it first waited for its next job, even if moved aside since (no starving). */
  private railSince(cr: Crane): number {
    if (cr.yielding) return this.t;
    if (!(cr.railAge >= 0)) cr.railAge = this.t;
    return cr.railAge;
  }

  private railYields(): void {
    const waiting = this.cranes.filter((c) => c.railWait && !c.yielding).sort((a, b) => a.railWait!.since - b.railWait!.since || a.id - b.id);
    const claimed = new Set<number>();
    this.railClaims.clear();
    for (const w of waiting) {
      if (claimed.has(w.id)) continue; // an older claim may push it aside
      const rw = w.railWait!, dir = this.cranes[rw.by].x > w.x ? 1 : -1;
      const side: Crane[] = [];
      for (let j = w.id + dir; j >= 0 && j < this.cranes.length; j += dir) side.push(this.cranes[j]);
      if (side.some((c) => claimed.has(c.id))) continue; // wait: an older claim owns that side
      // Wait, too, if a crane in the way has waited longer for its own next bay (pushed aside earlier): it goes first.
      let older = false;
      for (let k = 1; k <= side.length; k++) {
        const c = side[k - 1], need = dir > 0 ? rw.hi + k * CRANE_GAP + 0.5 : rw.lo - k * CRANE_GAP - 0.5, span = this.railSpan(c);
        if (dir > 0 ? span.lo >= need - 0.5 - 1e-6 : span.hi <= need + 0.5 + 1e-6) break;
        if (c.railAge >= 0 && c.railAge < rw.since && c.program && (c.yielding || c.railWait)) { older = true; break; }
      }
      if (older) continue;
      claimed.add(w.id);
      side.forEach((c, i) => { claimed.add(c.id); this.railClaims.set(c.id, { by: w.id, dir, need: dir > 0 ? rw.hi + (i + 1) * CRANE_GAP + 0.5 : rw.lo - (i + 1) * CRANE_GAP - 0.5 }); });
      for (let k = 1; k <= side.length; k++) {
        const c = side[k - 1];
        const need = dir > 0 ? rw.hi + k * CRANE_GAP + 0.5 : rw.lo - k * CRANE_GAP - 0.5;
        const span = this.railSpan(c);
        if (dir > 0 ? span.lo >= need - 0.5 - 1e-6 : span.hi <= need + 0.5 + 1e-6) break; // clear, and so is everyone beyond
        // Free: holding nothing and not working a bay (its turn lasts until it leaves the bay, not one box). A crane
        // due to break down can still roll aside first.
        const free = c.downUntil < 0 && !c.held && c.load === null && (c.yielding || !!c.railWait || (!c.program && !this.moreHere(c)));
        if (!free) break; // it finishes its move first
        const dest = Math.max(RAIL_MIN, Math.min(RAIL_MAX, need));
        if (c.yielding && c.program && Math.abs(c.yieldTo - dest) < 0.5) continue; // already on its way there
        const acts: Action[] = [];
        this.gantryActs(c, acts, c.x, dest, `move aside for ${w.name}`, () => `moving aside for ${w.name}`);
        c.program = new Program(acts);
        // Pushed aside with work still to do: it is waiting for its next bay from now on (keeps its place in the queue).
        if (!(c.railAge >= 0) && c.active && c.seqIdx < c.seq.length) c.railAge = this.t;
        c.yielding = true; c.yieldTo = dest;
        c.wi = -1;
      }
    }
    // A crane moving aside for a claim that has gone (that crane got its turn) stops, and asks for its own bay again.
    for (const c of this.cranes) {
      if (!c.yielding || this.railClaims.has(c.id) || c.load !== null || !(c.railAge >= 0)) continue;
      c.program = null; c.yielding = false; c.railWait = null; c.target = c.x; c.convoy = -1;
    }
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
      this.gantryActs(cr, acts, x, bx, `gantry to bay ${bayNo}`, () => `waiting for ${this.cranes[cr.railWait?.by ?? 0].name} to clear bay ${bayNo}`, wi);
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
    t.wi = -1;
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
  private craneTakesTractors(cr: Crane): boolean { return cr.active && cr.downUntil < 0 && !(cr.railWait && !cr.yielding); }

  /**
   * Most tractors one crane may hold (several cranes): its need plus two, and never so many that the other working
   * cranes together could hold every tractor (keeps one free for whichever crane the rest are waiting on).
   */
  tractorCap(cr: Crane): number {
    const working = this.cranes.filter((c) => c.active && this.movesLeft(c) > 0).length;
    if (working < 2) return Infinity;
    return Math.max(1, Math.min(Math.ceil(this.tractorsNeeded(cr)) + 2, Math.floor((this.tractors.length - 1) / (working - 1))));
  }

  /** Tractors working for a crane right now (on their way, at it, or taking its box to the yard). */
  holding(cr: Crane): number { let n = 0; for (const t of this.tractors) if (t.wi >= 0 && this.wis[t.wi].crane === cr.id) n++; return n; }

  /**
   * Tractors a crane needs to never wait: its round trip over its cycle (INVENTED estimate, A-035): the drive from
   * under the crane to the middle of the yard and back at ~5 m/s, two minutes of yard handling, a two-minute crane cycle.
   */
  tractorsNeeded(cr: Crane): number {
    const stands = this.layout.net.stands.filter((s) => s.kind === 'yard');
    const yx = stands.reduce((a, s) => a + s.x, 0) / Math.max(1, stands.length);
    const oneWay = Math.abs(410 - cr.x) + 75 + Math.abs(407 - yx);
    return (2 * oneWay / 5 + 120) / 120;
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
    t.wi = -1;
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
    if (cr.releasedThrough === wi.order - 1) { cr.releasedThrough = wi.order; return false; }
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
    if (cr.passedThrough === wi.order - 1 && cr.releasedThrough === wi.order - 1) return true;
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
        cl.t.wi = -1; this.setLeg(cl.t, 'idle');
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
