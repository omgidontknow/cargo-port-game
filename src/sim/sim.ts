import EQ from '../data/equipment.json';
import { fnv1a, Rng } from './rng';
import { makeContainerNumber, formatContainerNumber } from './iso6346';
import { buildLayout, Layout } from './layout';
import { Traffic, Vehicle } from './traffic';
import { Program, Action, trapTime, trapFrac } from './program';
import { YardBlock } from './yard';
import { bayPos, baysAt, boxFeet, emptyBays, FEEDER_700, fillOrder, LoadSlot, mixedBays, positions, posLabel, positionWorkSequence, rowY, setHatch, slotBaseZ, VESSEL_CLASS } from './vessel';
import type { Container, GateAction, GateCase, GateReason, LogEvent, Tractor, TractorLeg, Truck, VesselCall, WeightClass, WI, YardTrace } from './types';
import { Landside, TRUCK_ID0 } from './landside';
import { blockedBoxes } from './stint';
import type { Scenario } from './scenarios';
import { Radio } from './radio';

const V = <T>(x: { value: T }) => x.value;
const DT = V(EQ.sim.tickSeconds);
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
  | { type: 'DEV_TRUCKS'; n: number; gcase?: GateCase; misread?: boolean };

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
  craneSeq: number[] = [];
  seqIdx = 0;
  crane: Crane;
  rs: RS[] = [];
  tractors: Tractor[] = [];
  events: LogEvent[] = [];
  eventsHash = '0';
  kpi: Kpi = { craneMovesTotal: 0, hatchMoves: 0, craneWaitTractor: 0, craneWaitYard: 0, craneHeld: 0, rehandles: 0, rsProductive: 0, rsBusy: 0, callsCompleted: 0, lastCallGcr: 0, departedBoxes: 0, createdBoxes: 0, tpWait: [0, 0] };
  commandLog: { t: number; cmd: Command }[] = [];
  private pendingCmds: Command[] = [];
  private nextOrder = 0;
  releasedThrough = -1;
  passedThrough = -1;
  private serial = 100000;
  private pending: PendingCall | null = null;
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
    this.layout = buildLayout({ zones: scenario.reachStackers, tractors: Math.max(1, scenario.tractors), landside: !!scenario.landside });
    this.traffic = new Traffic(this.layout.net, { accel: V(EQ.tractor.accel), decel: V(EQ.tractor.decel), gap: V(EQ.tractor.gap), dt: DT });
    this.yard = new YardBlock(this.layout.block, V(EQ.reachStacker.maxTiersByRow));
    this.crane = { id: 0, name: 'STS1', x: 125, trolleyY: this.layout.laneY.service, hoistZ: Z_CLEAR, load: null, hatchBay: -1, program: null, wi: -1, held: false, waitReason: null };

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
      this.tractors.push({ id: i, name: `T${i + 1}`, veh, load: null, wi: -1, leg: 'inPool', stand: st.id, decided: -1, legSince: 0, waitReason: null });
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
    this.stepCrane();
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
      tAllFast: -1, tFirstMove: -1, tLastMove: -1, tDeparted: -1, moves: 0, statusSince: arriveAt,
    };
    this.calls.push(call);
    this.activeCall = this.calls.length - 1;
    const worked = this.workedBays(call);
    // Inbound cargo for Coldharbour in the worked bays.
    const perBay = distribute(sc.discharge, worked.length);
    worked.forEach((b, i) => {
      const n = perBay[i];
      const nHold = Math.min(Math.ceil(n * 0.6), call.holdRows.length * call.holdTiers);
      const nDeck = Math.min(n - nHold, call.deckRows.length * call.deckTiers);
      for (const p of fillOrder(call.holdRows.length, call.holdTiers, nHold)) this.putOnShip(call, b, p.row, p.tier, false, sc.transhipLoop ? 'TS' : 'IMP', sc.transhipLoop ? id + 1 : -1);
      for (const p of fillOrder(call.deckRows.length, call.deckTiers, nDeck)) this.putOnShip(call, b, p.row, p.tier, true, sc.transhipLoop ? 'TS' : 'IMP', sc.transhipLoop ? id + 1 : -1);
    });
    // Remain-on-board cargo for later ports (never touched here).
    for (const b of big ? [] : [4, 5, 6]) {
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

  /** Bays with cargo to work this call (Feeder 500: the first four; Feeder 700: all of them). */
  private workedBays(call: VesselCall): number[] { return this.scenario.vessel === 'feeder700' ? call.bays.map((_, i) => i) : [0, 1, 2, 3]; }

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
      const nHold = Math.min(Math.ceil(boxes.length * 0.65), call.holdRows.length * call.holdTiers);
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
    const seq: WI[] = [];
    const workedPos = new Set(this.workedBays(call).map((b) => call.bays[b].pos));
    for (const p of positions(call).filter((q) => workedPos.has(q))) {
      for (const w of positionWorkSequence(call, p, loads)) {
        const wi: WI = { ...w, id: this.wis.length, call: call.id, seq: seq.length, order: -1 };
        if (wi.kind === 'DSCH' || wi.kind === 'LOAD') wi.order = this.nextOrder++;
        wi.from = wi.kind === 'DSCH' ? bayPos(call, wi.bay, wi.row, wi.tier, wi.deck) : wi.kind === 'LOAD' ? '(yard)' : wi.kind === 'HATCH_OFF' ? `hatch ${posLabel(call, call.bays[wi.bay].pos)}` : 'apron';
        wi.to = wi.kind === 'LOAD' ? bayPos(call, wi.bay, wi.row, wi.tier, wi.deck) : wi.kind === 'DSCH' ? '(yard)' : wi.kind === 'HATCH_OFF' ? 'apron' : `hatch ${posLabel(call, call.bays[wi.bay].pos)}`;
        this.wis.push(wi);
        seq.push(wi);
      }
    }
    this.craneSeq = seq.map((w) => w.id);
    this.seqIdx = 0;
    this.log('edi', `MOVINS/COPRAR received for ${call.name}: ${seq.filter((w) => w.kind === 'DSCH').length} discharge, ${seq.filter((w) => w.kind === 'LOAD').length} load. Sequence built.`);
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
        if (since >= 10 * 60) { this.startWork(call); set('working'); this.log('vessel', `${call.name}: operations started`); }
        break;
      case 'working':
        if (this.seqIdx >= this.craneSeq.length && !this.crane.program) {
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

  private stepCrane(): void {
    const cr = this.crane;
    const call = this.calls[this.activeCall];
    if (!cr.program) {
      if (!call || call.status !== 'working' || this.seqIdx >= this.craneSeq.length) { cr.waitReason = null; return; }
      if (cr.held) { this.kpi.craneHeld += DT; cr.waitReason = 'held by controller'; return; }
      const wi = this.wis[this.craneSeq[this.seqIdx]];
      cr.wi = wi.id;
      wi.status = 'ACTIVE';
      cr.program = this.craneProgram(call, wi);
    }
    const r = cr.program.step(DT);
    cr.waitReason = r.reason;
    if (r.waited > 0) {
      if (r.reason === YARD_WAIT) this.kpi.craneWaitYard += r.waited;
      else this.kpi.craneWaitTractor += r.waited;
    } else this.lastProgressT = this.t;
    if (cr.program.done) { cr.program = null; cr.wi = -1; this.seqIdx++; }
  }

  private craneProgram(call: VesselCall, wi: WI): Program {
    const cr = this.crane;
    const E = EQ.sts;
    const acts: Action[] = [];
    const bay = call.bays[wi.bay];
    const bx = call.x + bay.dx;
    const laneY = this.layout.laneY.service;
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
      const from = x, d = bx - from, v = V(E.gantrySpeed);
      acts.push({ label: `gantry to bay ${String(bay.bayNo).padStart(2, '0')}`, dur: trapTime(d, v, 0.2), update: (f) => { cr.x = from + d * trapFrac(f, d, v, 0.2); } });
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
        this.containers.get(id)!.loc = { k: 'sts', id: 0 };
      } });
      hoist(Z_CLEAR, true, 'hoist');
      trolley(laneY, 'trolley in');
      acts.push({ label: 'wait for tractor', dur: 0, waitReason: 'waiting for tractor', until: () => tractorReady() });
      acts.push({ label: 'wait for yard', dur: 0, waitReason: YARD_WAIT, until: () => instant || this.dropSlot(this.tractors[wi.tractor]) });
      hoist(Z_CHASSIS, true, 'lower to chassis');
      acts.push({ label: 'land & unlock', dur: V(E.spotLaneSeconds) * this.spread() + V(E.unlockSeconds), onEnd: () => {
        const id = cr.load!;
        cr.load = null;
        this.countMove(call, wi);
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
        this.containers.get(id)!.loc = { k: 'sts', id: 0 };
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
        this.countMove(call, wi);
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
        this.log('crane', `STS1: hatch cover ${posLabel(call, bay.pos)} ${off ? 'off, landed on apron' : 'back on'}`);
      } });
      hoist(Z_CLEAR, false, 'hoist empty');
    }
    acts.push({ label: 'done', dur: 0, onEnd: () => { wi.status = 'DONE'; wi.tDone = this.t; } });
    return new Program(acts);
  }

  private countMove(call: VesselCall, wi: WI): void {
    call.moves++;
    if (call.tFirstMove < 0) call.tFirstMove = this.t;
    call.tLastMove = this.t;
    this.kpi.craneMovesTotal++;
    const id = wi.kind === 'DSCH' ? wi.container! : this.crane.load ?? wi.container!;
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
    this.routeTo(t, this.layout.serviceLink, this.craneStopS(wi), false);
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
    // Strictly in crane order: never assign WI k+1 before WI k (keeps the crane queue deadlock-free).
    for (let guard = 0; guard < 20; guard++) {
      const wi = this.nextUnassigned();
      if (!wi) break;
      // A tractor stuck behind the yard queue on the crane lane must not book a transfer point: the queue's head
      // could then wait for a point held by a tractor that can't get past it.
      const behindQueue = (t: Tractor) => this.yardQueue.length > 0 && wi.kind === 'LOAD' && this.traffic.currentLink(t.veh) === this.layout.serviceLink;
      const free = this.tractors.filter((t) => this.isFree(t) && !behindQueue(t));
      if (!free.length) break;
      if (wi.kind === 'LOAD') {
        const pick = this.chooseLoadBox(wi);
        if (!pick) break;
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
        const atCrane = free.find((t) => t.leg === 'idle' && this.traffic.currentLink(t.veh) === this.layout.serviceLink);
        const nextCraneOrder = this.nextCraneOrder();
        if (atCrane && nextCraneOrder === wi.order && this.releasedThrough === wi.order - 1 && this.passedThrough === wi.order - 1) {
          const li = this.traffic.linkIndexAt(atCrane.veh, atCrane.veh.s);
          const sOn = atCrane.veh.s - atCrane.veh.linkStart[li];
          if (this.craneStopS(wi) >= sOn - 0.01) {
            this.assign(atCrane, wi);
            this.releasedThrough = wi.order; this.passedThrough = wi.order;
            this.routeTo(atCrane, this.layout.serviceLink, this.craneStopS(wi));
            this.setLeg(atCrane, 'toCrane');
            continue;
          }
        }
        let best = free[0], bd = Infinity;
        for (const t of free) { const d = this.routeDistance(t, this.layout.serviceLink); if (d < bd) { bd = d; best = t; } }
        this.assign(best, wi);
        this.goToCrane(best, wi);
      }
    }
    // Free tractors with nothing to do go to the pool.
    for (const t of this.tractors) if (t.wi === -1 && t.leg === 'idle') this.goToPool(t);
  }

  private nextUnassigned(): WI | null {
    for (let i = this.seqIdx; i < this.craneSeq.length; i++) {
      const w = this.wis[this.craneSeq[i]];
      if (w.order >= 0 && w.tractor === -1 && w.status !== 'DONE') return w;
    }
    return null;
  }

  private nextCraneOrder(): number {
    for (let i = this.seqIdx; i < this.craneSeq.length; i++) { const w = this.wis[this.craneSeq[i]]; if (w.order >= 0 && w.status !== 'DONE') return w.order; }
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
    this.leaveStand(t);
    this.yardQueue.push(t.id);
    return true;
  }

  /** Places in the yard queue on the crane lane, head first: distance along the lane of each place's centre. */
  yardQueueSpots(): number[] {
    const len = V(EQ.tractor.length), gap = V(EQ.tractor.gap);
    const end = this.layout.net.links[this.layout.serviceLink].line.length - 0.5;
    return Array.from({ length: YARD_QUEUE_CAP }, (_, i) => end - len / 2 - i * (len + gap));
  }

  /** The head of the yard queue takes the first transfer point that frees (the queue is served before new pickups). */
  private serveYardQueue(): void {
    while (this.yardQueue.length) {
      const t = this.tractors[this.yardQueue[0]];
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
    if (t.stand < 0) {
      // No transfer point yet: drive up to the queue's head at the east end of the crane lane and wait there.
      wi.to = 'yard queue';
      this.routeTo(t, this.layout.serviceLink, this.layout.net.links[this.layout.serviceLink].line.length - 0.5);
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
          this.routeTo(t, this.layout.serviceLink, this.craneStopS(wi));
        } else if (cur === this.layout.serviceLink) {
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
    if (this.releasedThrough === wi.order - 1) { this.releasedThrough = wi.order; return false; }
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
    if (this.passedThrough === wi.order - 1 && this.releasedThrough === wi.order - 1) return true;
    return 'release order';
  }

  private onBoxAcquired(v: Vehicle, cell: number): void {
    if (v.id >= TRUCK_ID0) return;
    const t = this.tractorOf(v);
    if (t.leg !== 'toCrane') return;
    const wi = this.wis[t.wi];
    const cur = this.traffic.currentLink(v);
    if (this.layout.poolStandLinks.has(cur)) { this.releasedThrough = wi.order; this.leaveStand(t); }
    if (cell === this.layout.releaseBox) {
      if (this.passedThrough !== wi.order - 1) throw new Error(`release order broken: ${t.name} order ${wi.order}, passed ${this.passedThrough}`);
      this.passedThrough = wi.order;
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
    if (c.kind === 'tractor') return c.t.wi >= 0 ? this.wis[c.t.wi].order : 1e5;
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
    const tr: YardTrace = { t: this.t, rs: r.id, box, client: this.clientName(cl), tp: this.layout.net.stands[cl.stand].name, forCrane: cl.kind === 'tractor', wait: Math.max(0, this.t - since), bay: from.bay, row: from.row, digs };
    this.traces.push(tr);
    if (this.traces.length > 200) this.traces.splice(0, this.traces.length - 200);
  }

  // ---------------------------------------------------------------- KPIs / fingerprint
  gcr(call?: VesselCall): number {
    const c = call ?? this.calls[this.activeCall];
    if (!c || c.tFirstMove < 0 || c.moves < 2) return 0;
    const end = c.status === 'working' && this.crane.program ? this.t : c.tLastMove;
    const hrs = (end - c.tFirstMove) / 3600;
    return hrs > 0 ? c.moves / hrs : 0;
  }

  fingerprint(): string {
    const parts: string[] = [this.t.toFixed(1), this.eventsHash];
    for (const v of this.traffic.vehicles) parts.push(`${v.id}:${v.s.toFixed(3)}:${v.v.toFixed(3)}:${v.route.join(',')}`);
    parts.push(`c:${this.crane.x.toFixed(3)},${this.crane.trolleyY.toFixed(3)},${this.crane.hoistZ.toFixed(3)}`);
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
