import EQ from '../data/equipment.json';
import { fnv1a, Rng } from './rng';
import { makeContainerNumber, formatContainerNumber } from './iso6346';
import { buildLayout, Layout } from './layout';
import { Traffic, Vehicle } from './traffic';
import { Program, Action, trapTime, trapFrac } from './program';
import { YardBlock } from './yard';
import { bayPos, bayWorkSequence, emptyBays, fillOrder, LoadSlot, rowY, slotBaseZ, VESSEL_CLASS } from './vessel';
import type { Container, LogEvent, Tractor, TractorLeg, VesselCall, WeightClass, WI } from './types';
import type { Scenario } from './scenarios';

const V = <T>(x: { value: T }) => x.value;
const DT = V(EQ.sim.tickSeconds);
const Z_CLEAR = 16; // STS travel height (box bottom), m above quay
const Z_CHASSIS = 1.5; // box bottom on a chassis
const Z_HATCH_SHIP = 1.0;
const RS_CARRY_Z = 1.0;

export type Command = { type: 'HOLD_CRANE' } | { type: 'RELEASE_CRANE' };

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
}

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
  kpi: Kpi = { craneMovesTotal: 0, hatchMoves: 0, craneWaitTractor: 0, craneWaitYard: 0, craneHeld: 0, rehandles: 0, rsProductive: 0, rsBusy: 0, callsCompleted: 0, lastCallGcr: 0, departedBoxes: 0, createdBoxes: 0 };
  commandLog: { t: number; cmd: Command }[] = [];
  private pendingCmds: Command[] = [];
  private nextOrder = 0;
  releasedThrough = -1;
  passedThrough = -1;
  private serial = 100000;
  private pending: PendingCall | null = null;
  private leaving: { stand: number; veh: number }[] = [];
  /** Last time anything progressed (for the stall detector). */
  lastProgressT = 0;

  constructor(public scenario: Scenario, public seed: number | string) {
    this.rng = Rng.create(seed);
    this.rngGen = this.rng.fork('gen');
    this.rngOps = this.rng.fork('ops');
    this.layout = buildLayout({ zones: scenario.reachStackers, tractors: Math.max(1, scenario.tractors) });
    this.traffic = new Traffic(this.layout.net, { accel: V(EQ.tractor.accel), decel: V(EQ.tractor.decel), gap: V(EQ.tractor.gap), dt: DT });
    this.yard = new YardBlock(this.layout.block, V(EQ.reachStacker.maxTiersByRow));
    this.crane = { id: 0, name: 'STS1', x: 125, trolleyY: this.layout.laneY.service, hoistZ: Z_CLEAR, load: null, hatchBay: -1, program: null, wi: -1, held: false, waitReason: null };

    // Reach stackers, one per zone; bodies cannot overlap because zones don't overlap.
    const half = 2.5;
    this.layout.block.zones.forEach((z, i) => {
      this.rs.push({ id: i, name: `RS${i + 1}`, zone: i, x: (z.x0 + z.x1) / 2, z: RS_CARRY_Z, xmin: z.x0 + half + 0.5, xmax: z.x1 - half - 0.5, load: null, program: null, job: null, reachRow: 0 });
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
    this.createCall(0, 0);
  }

  // ---------------------------------------------------------------- public API
  dispatch(cmd: Command): void { this.pendingCmds.push(cmd); }

  step(): void {
    for (const c of this.pendingCmds) this.applyCommand(c);
    this.pendingCmds = [];
    this.vesselLifecycle();
    this.stepCrane();
    for (const r of this.rs) this.stepRS(r);
    if (!this.scenario.instantLandside) this.dispatchTractors();
    this.traffic.step(this.t, {
      beforeBox: (v, cell) => this.beforeBox(v, cell),
      mayEnterBox: (v, cell) => this.mayEnterBox(v, cell),
      onBoxAcquired: (v, cell) => this.onBoxAcquired(v, cell),
    });
    for (const tr of this.tractors) this.tractorArrivals(tr);
    this.unbookLeftStands();
    for (const v of this.traffic.vehicles) if (v.v > 0) this.lastProgressT = this.t;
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
  }

  // ---------------------------------------------------------------- containers
  private newContainer(flow: Container['flow'], outCall: number, line: string, pod: string): Container {
    const owner = line === 'Northwind Lines' ? 'NWL' : line === 'Tidewater Feeders' ? 'TDW' : 'KST';
    const id = makeContainerNumber(owner, this.serial++);
    const grossKg = Math.round((4000 + this.rngGen.next() * 26000) / 10) * 10;
    const wclass: WeightClass = grossKg < 10000 ? 'L' : grossKg < 20000 ? 'M' : 'H';
    const iso = this.rngGen.next() < 0.6 ? '45G1' : '42G1';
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
      if (st.length < this.yard.maxTiers[row]) { st.push(c.id); c.loc = { k: 'yard', bay, row, tier: st.length - 1 }; return; }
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
    const call: VesselCall = {
      id, name: nameBase, voyage: `${String(101 + id).padStart(3, '0')}W`, line, status: 'approaching',
      x: 150 + 520, berthX: 150, bays: emptyBays(), holdRows: VESSEL_CLASS.holdRows, deckRows: VESSEL_CLASS.deckRows,
      holdTiers: VESSEL_CLASS.holdTiers, deckTiers: VESSEL_CLASS.deckTiers, loa: VESSEL_CLASS.loa, beam: VESSEL_CLASS.beam,
      tAllFast: -1, tFirstMove: -1, tLastMove: -1, tDeparted: -1, moves: 0, statusSince: arriveAt,
    };
    this.calls.push(call);
    this.activeCall = this.calls.length - 1;
    const worked = [0, 1, 2, 3];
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
    for (const b of [4, 5, 6]) {
      for (const p of fillOrder(call.holdRows.length, call.holdTiers, 10)) this.putOnShip(call, b, p.row, p.tier, false, 'TS', -2, 'BRENNMARK');
      for (const p of fillOrder(call.deckRows.length, call.deckTiers, 7)) this.putOnShip(call, b, p.row, p.tier, true, 'TS', -2, 'BRENNMARK');
    }
    // Outbound boxes: exports pre-stacked in the yard (they arrived by truck over the previous days), or
    // transhipment boxes left by the previous call.
    if (!sc.transhipLoop || id === 0) {
      if (!sc.instantLandside) for (let i = 0; i < sc.load; i++) this.placeInYardRandom(this.newContainer(sc.transhipLoop ? 'TS' : 'EXP', id, line, 'SALTHOLM'));
    }
    this.pending = null;
    call.statusSince = arriveAt;
    this.log('vessel', `${call.name} ${call.voyage} (${call.line}) approaching Coldharbour, pilot on board`);
  }

  private putOnShip(call: VesselCall, bay: number, row: number, tier: number, deck: boolean, flow: Container['flow'], outCall: number, pod = 'COLDHARBOUR'): void {
    const c = this.newContainer(flow, outCall, call.line, pod);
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
    const worked = [0, 1, 2, 3];
    const perBay = distribute(outbound.length, worked.length);
    const sorted = [...outbound].sort((a, b) => b.grossKg - a.grossKg);
    // Deal heaviest boxes round-robin so every bay gets heavy ones low.
    const byBay: { wclass: WeightClass; grossKg: number }[][] = worked.map(() => []);
    let bi = 0;
    for (const c of sorted) { while (byBay[bi].length >= perBay[bi]) bi = (bi + 1) % worked.length; byBay[bi].push(c); bi = (bi + 1) % worked.length; }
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
    for (let b = 0; b < 4; b++) {
      for (const w of bayWorkSequence(call, b, loads)) {
        const wi: WI = { ...w, id: this.wis.length, call: call.id, seq: seq.length, order: -1 };
        if (wi.kind === 'DSCH' || wi.kind === 'LOAD') wi.order = this.nextOrder++;
        wi.from = wi.kind === 'DSCH' ? bayPos(call, wi.bay, wi.row, wi.tier, wi.deck) : wi.kind === 'LOAD' ? '(yard)' : wi.kind === 'HATCH_OFF' ? `hatch ${call.bays[wi.bay].bayNo}` : 'apron';
        wi.to = wi.kind === 'LOAD' ? bayPos(call, wi.bay, wi.row, wi.tier, wi.deck) : wi.kind === 'DSCH' ? '(yard)' : wi.kind === 'HATCH_OFF' ? 'apron' : `hatch ${call.bays[wi.bay].bayNo}`;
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

  private depart(id: string): void {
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
      if (r.reason === 'waiting for yard (no free transfer point)') this.kpi.craneWaitYard += r.waited;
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
      acts.push({ label: 'wait for yard', dur: 0, waitReason: 'waiting for yard (no free transfer point)', until: () => instant || this.bookDropStand(this.tractors[wi.tractor]) });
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
        if (off && bay.deck.some((s) => s.length > 0)) throw new Error('hatch cover off with boxes on it');
        bay.hatch = 'crane'; cr.load = 'HATCH'; cr.hatchBay = wi.bay;
      } });
      hoist(Z_CLEAR, true, 'hoist hatch cover');
      trolley(off ? hy : VESSEL_CLASS.centreY, 'trolley');
      hoist(off ? 0 : Z_HATCH_SHIP, true, 'lower hatch cover');
      acts.push({ label: 'unlock hatch cover', dur: V(E.spotShipSeconds) * this.spread() + V(E.unlockSeconds), onEnd: () => {
        bay.hatch = off ? 'apron' : 'closed'; cr.load = null; cr.hatchBay = -1; this.kpi.hatchMoves++;
        this.log('crane', `STS1: hatch cover ${String(bay.bayNo).padStart(2, '0')} ${off ? 'off, landed on apron' : 'back on'}`);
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
  private setLeg(t: Tractor, leg: TractorLeg): void { t.leg = leg; t.legSince = this.t; }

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

  private standFree(standId: number): boolean {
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

  private goToCrane(t: Tractor, wi: WI): void {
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
    // Strictly in crane order: never assign WI k+1 before WI k (keeps the crane queue deadlock-free).
    for (let guard = 0; guard < 20; guard++) {
      const wi = this.nextUnassigned();
      if (!wi) break;
      const free = this.tractors.filter((t) => this.isFree(t));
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

  private rsBacklog(zone: number): number {
    let n = 0;
    for (const t of this.tractors) if (t.stand >= 0) { const st = this.layout.net.stands[t.stand]; if (st.kind === 'yard' && st.zone === zone) n++; }
    return n;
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

  private pendingInbound(zone: number): number {
    let n = 0;
    for (const t of this.tractors) if (t.load && t.stand >= 0) { const st = this.layout.net.stands[t.stand]; if (st.kind === 'yard' && st.zone === zone && this.containers.get(t.load)?.loc.k === 'tractor' && (t.leg === 'toDrop' || t.leg === 'atDrop')) n++; }
    for (const r of this.rs) if (r.zone === zone && r.load && r.job?.kind === 'DROP') n++;
    return n;
  }

  private tractorLeavesCraneLaden(t: Tractor, wi: WI): void {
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
    if (!this.traffic.atStop(v)) { t.waitReason = v.blockedBy ? this.describeBlock(v) : null; return; }
    t.waitReason = null;
    switch (t.leg) {
      case 'toPool': this.setLeg(t, 'inPool'); break;
      case 'toPickup': this.setLeg(t, 'atPickup'); break;
      case 'toDrop': this.setLeg(t, 'atDrop'); break;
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
  }

  private describeBlock(v: Vehicle): string {
    const b = v.blockedBy ?? '';
    if (b.startsWith('release')) return 'waiting for its turn at the crane';
    return 'in traffic';
  }

  // traffic hooks
  private tractorOf(v: Vehicle): Tractor { return this.tractors[v.id]; }

  private beforeBox(v: Vehicle, cell: number): boolean {
    if (cell !== this.layout.firstPoolBox) return false;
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
    const t = this.tractorOf(v);
    if (t.leg !== 'toCrane') return true;
    const cur = this.traffic.currentLink(v);
    if (!this.layout.poolStandLinks.has(cur)) return true;
    const wi = this.wis[t.wi];
    if (this.passedThrough === wi.order - 1 && this.releasedThrough === wi.order - 1) return true;
    return 'release order';
  }

  private onBoxAcquired(v: Vehicle, cell: number): void {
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
      const job = this.chooseRsJob(r);
      if (!job) return;
      r.program = job;
    }
    r.program.step(DT);
    this.kpi.rsBusy += DT;
    this.lastProgressT = this.t;
    if (r.program.done) { r.program = null; r.job = null; }
  }

  private chooseRsJob(r: RS): Program | null {
    const cands: { order: number; make: () => Program }[] = [];
    for (const t of this.tractors) {
      if (t.stand < 0) continue;
      const st = this.layout.net.stands[t.stand];
      if (st.kind !== 'yard' || st.zone !== r.zone) continue;
      const wi = t.wi >= 0 ? this.wis[t.wi] : null;
      if (t.leg === 'atDrop' && t.load && wi) cands.push({ order: wi.order, make: () => this.rsDrop(r, t, wi) });
      if ((t.leg === 'atPickup' || t.leg === 'toPickup') && wi && wi.container) {
        const c = this.containers.get(wi.container)!;
        if (c.loc.k !== 'yard') continue;
        const stack = this.yard.stacks[c.loc.bay][c.loc.row];
        if (stack.length - 1 > c.loc.tier) cands.push({ order: wi.order, make: () => this.rsDig(r, c, wi) });
        else if (t.leg === 'atPickup') cands.push({ order: wi.order, make: () => this.rsPick(r, t, c, wi) });
      }
    }
    if (!cands.length) return null;
    cands.sort((a, b) => a.order - b.order);
    return cands[0].make();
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
  private chooseStack(r: RS, nearX: number, exclude: { bay: number; row: number } | null, incoming: Container): { bay: number; row: number } {
    let best: { bay: number; row: number; score: number } | null = null;
    for (const bay of this.yard.baysInZone(r.zone)) for (let row = 0; row < this.yard.g.rows; row++) {
      if (exclude && exclude.bay === bay && exclude.row === row) continue;
      const st = this.yard.stacks[bay][row];
      if (st.length >= this.yard.maxTiers[row]) continue;
      let bound = 0, outbound = 0;
      for (const id of st) { const c = this.containers.get(id)!; if (c.boundWi >= 0) bound++; if (c.outCall >= 0 && c.outCall !== incoming.outCall) outbound++; }
      const score = bound * 10000 + (incoming.outCall >= 0 ? 0 : outbound * 300) + st.length * 8 + Math.abs(this.yard.bayX(bay) - nearX) / 6 + row * 2;
      if (!best || score < best.score) best = { bay, row, score };
    }
    if (!best) throw new Error(`zone ${r.zone} full`);
    return best;
  }

  private rsDrop(r: RS, t: Tractor, wi: WI): Program {
    const st = this.layout.net.stands[t.stand];
    const c = this.containers.get(t.load!)!;
    const dest = this.chooseStack(r, st.x, null, c);
    const { acts, travel, lift, maneuver } = this.rsMoves(r);
    r.job = { kind: 'DROP', wi: wi.id, label: `drop ${c.id} from ${t.name}` };
    travel(st.x, false);
    maneuver('approach tractor');
    lift(Z_CHASSIS, false);
    acts.push({ label: 'lock', dur: V(EQ.reachStacker.lockSeconds), onEnd: () => {
      if (t.load !== c.id || !this.traffic.atStop(t.veh)) throw new Error('RS drop: tractor not ready');
      t.load = null; r.load = c.id; c.loc = { k: 'rs', id: r.id };
    } });
    lift(RS_CARRY_Z + 0.6, true);
    acts.push({ label: 'clear', dur: 1, onEnd: () => {
      wi.to = this.yard.pos(dest.bay, dest.row, this.yard.stacks[dest.bay][dest.row].length);
      t.wi = -1; this.setLeg(t, 'idle'); this.kpi.rsProductive++;
    } });
    travel(this.yard.bayX(dest.bay), true);
    maneuver('approach stack');
    const stack = this.yard.stacks[dest.bay][dest.row];
    lift(stack.length * 2.59, true);
    acts.push({ label: 'reach & unlock', dur: V(EQ.reachStacker.unlockSeconds) + dest.row * 3, onStart: () => { r.reachRow = dest.row; }, onEnd: () => {
      if (stack.length >= this.yard.maxTiers[dest.row]) throw new Error('RS drop: stack full');
      stack.push(c.id); r.load = null; c.loc = { k: 'yard', bay: dest.bay, row: dest.row, tier: stack.length - 1 };
    } });
    lift(RS_CARRY_Z, false);
    return new Program(acts);
  }

  private rsPick(r: RS, t: Tractor, c: Container, wi: WI): Program {
    const st = this.layout.net.stands[t.stand];
    const loc = c.loc as { bay: number; row: number; tier: number };
    const stack = this.yard.stacks[loc.bay][loc.row];
    const { acts, travel, lift, maneuver } = this.rsMoves(r);
    r.job = { kind: 'PICK', wi: wi.id, label: `pick ${c.id} for ${t.name}` };
    travel(this.yard.bayX(loc.bay), false);
    maneuver('approach stack');
    lift(loc.tier * 2.59, false);
    acts.push({ label: 'reach & lock', dur: V(EQ.reachStacker.lockSeconds) + loc.row * 3, onStart: () => { r.reachRow = loc.row; }, onEnd: () => {
      if (stack[stack.length - 1] !== c.id) throw new Error('RS pick: box not on top');
      stack.pop(); r.load = c.id; c.loc = { k: 'rs', id: r.id };
    } });
    lift(RS_CARRY_Z, true);
    travel(st.x, true);
    maneuver('approach tractor');
    lift(Z_CHASSIS, true);
    acts.push({ label: 'unlock', dur: V(EQ.reachStacker.unlockSeconds), onEnd: () => {
      if (!this.traffic.atStop(t.veh) || t.leg !== 'atPickup') throw new Error('RS pick: tractor not ready');
      t.load = c.id; r.load = null; c.loc = { k: 'tractor', id: t.id }; this.kpi.rsProductive++;
    } });
    lift(RS_CARRY_Z + 0.6, false);
    acts.push({ label: 'clear', dur: 1, onEnd: () => { this.goToCrane(t, wi); } });
    lift(RS_CARRY_Z, false);
    return new Program(acts);
  }

  private rsDig(r: RS, target: Container, wi: WI): Program {
    const loc = target.loc as { bay: number; row: number };
    const stack = this.yard.stacks[loc.bay][loc.row];
    const topId = stack[stack.length - 1];
    const top = this.containers.get(topId)!;
    const dest = this.chooseStack(r, this.yard.bayX(loc.bay), { bay: loc.bay, row: loc.row }, top);
    const { acts, travel, lift, maneuver } = this.rsMoves(r);
    r.job = { kind: 'DIG', wi: wi.id, label: `rehandle ${topId}` };
    travel(this.yard.bayX(loc.bay), false);
    maneuver('approach stack');
    lift((stack.length - 1) * 2.59, false);
    acts.push({ label: 'reach & lock', dur: V(EQ.reachStacker.lockSeconds) + loc.row * 3, onStart: () => { r.reachRow = loc.row; }, onEnd: () => {
      if (stack[stack.length - 1] !== topId) throw new Error('RS dig: top changed');
      stack.pop(); r.load = topId; top.loc = { k: 'rs', id: r.id };
    } });
    lift(RS_CARRY_Z, true);
    travel(this.yard.bayX(dest.bay), true);
    maneuver('approach stack');
    const ds = this.yard.stacks[dest.bay][dest.row];
    lift(ds.length * 2.59, true);
    acts.push({ label: 'reach & unlock', dur: V(EQ.reachStacker.unlockSeconds) + dest.row * 3, onStart: () => { r.reachRow = dest.row; }, onEnd: () => {
      if (ds.length >= this.yard.maxTiers[dest.row]) throw new Error('RS dig: stack full');
      ds.push(topId); r.load = null; top.loc = { k: 'yard', bay: dest.bay, row: dest.row, tier: ds.length - 1 };
      this.kpi.rehandles++;
      this.log('yard', `${r.name}: rehandle ${formatContainerNumber(topId)} to ${this.yard.pos(dest.bay, dest.row, ds.length - 1)} (digging for ${formatContainerNumber(target.id)})`);
    } });
    lift(RS_CARRY_Z, false);
    return new Program(acts);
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
