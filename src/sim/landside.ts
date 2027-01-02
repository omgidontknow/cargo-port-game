import { formatContainerNumber, isValidContainerNumber, makeContainerNumber } from './iso6346';
import type { Rng } from './rng';
import { misreadConditions, mismatchSeal, randomConditions } from './gatecam';
import type { Sim } from './sim';
import type { LandsideConfig } from './scenarios';
import type { CamConditions } from './gatecam';
import type { Container, GateAction, GateCase, GateDecision, GateReason, GateShown, Truck, TruckKind, TruckState } from './types';

/** Vehicle ids from here up are trucks (tractors use 0..n-1). */
export const TRUCK_ID0 = 1000;

const TRUCK_LEN = 17.5; // road tractor + 40' chassis (same class as a terminal tractor + trailer), approx.
const TRUCK_WIDTH = 2.55; // EU/UK max vehicle width
const TRUCK_VMAX = 7.0; // terminal speed limit (as tractors)

/** Correct handling per problem (docs: domain §8.1-8.3; A-019). */
export const EXPECTED: Record<GateCase, { action: GateAction; reason: GateReason | null; label: string }> = {
  CLEAN: { action: 'ADMIT', reason: null, label: 'Admit' },
  OCR_MISREAD: { action: 'ADMIT', reason: null, label: 'Correct the box number, then admit' },
  SEAL_MISMATCH: { action: 'TROUBLE', reason: 'SEAL', label: 'Trouble ticket: seal discrepancy' },
  NO_BOOKING: { action: 'TROUBLE', reason: 'NO_BOOKING', label: 'Trouble ticket: no booking' },
  NO_VGM: { action: 'TROUBLE', reason: 'NO_VGM', label: 'Trouble ticket: no VGM' },
  TERMINAL_HOLD: { action: 'TROUBLE', reason: 'TERMINAL_HOLD', label: 'Trouble ticket: terminal hold (pay at the window)' },
  CUSTOMS_HOLD: { action: 'REFUSE', reason: 'CUSTOMS_HOLD', label: 'Refuse: customs hold' },
  LINE_HOLD: { action: 'REFUSE', reason: 'LINE_HOLD', label: 'Refuse: line hold' },
  NO_APPOINTMENT: { action: 'REFUSE', reason: 'NO_APPOINTMENT', label: 'Refuse: no VBS appointment' },
  NOT_AVAILABLE: { action: 'REFUSE', reason: 'NOT_AVAILABLE', label: 'Refuse: box not available (dry run)' },
};

export const REASON_LABEL: Record<GateReason, string> = {
  SEAL: 'seal discrepancy', NO_BOOKING: 'no booking', NO_VGM: 'no VGM', TERMINAL_HOLD: 'terminal hold',
  CUSTOMS_HOLD: 'customs hold', LINE_HOLD: 'line hold', NO_APPOINTMENT: 'no appointment', NOT_AVAILABLE: 'box not available',
};

const CASE_TEXT: Record<GateCase, string> = {
  CLEAN: 'a clean truck', OCR_MISREAD: 'an OCR misread', SEAL_MISMATCH: 'a seal discrepancy', NO_BOOKING: 'no booking',
  NO_VGM: 'no VGM', TERMINAL_HOLD: 'a terminal hold', CUSTOMS_HOLD: 'a customs hold', LINE_HOLD: 'a line hold',
  NO_APPOINTMENT: 'no appointment', NOT_AVAILABLE: 'a box that is not available',
};
/** The visit kind a problem belongs to (undefined: either). */
function kindFor(c: GateCase): TruckKind | undefined {
  if (c === 'OCR_MISREAD' || c === 'SEAL_MISMATCH' || c === 'NO_BOOKING' || c === 'NO_VGM') return 'DROP';
  if (c === 'CUSTOMS_HOLD' || c === 'LINE_HOLD' || c === 'TERMINAL_HOLD' || c === 'NOT_AVAILABLE') return 'PICK';
  return undefined;
}
/** The same, naming the truck, for verdicts like "Admitted a truck with a customs hold" (C8). */
const TRUCK_TEXT: Record<GateCase, string> = {
  CLEAN: 'a clean truck', OCR_MISREAD: 'a good truck the OCR misread', SEAL_MISMATCH: 'a truck with a seal discrepancy',
  NO_BOOKING: 'a truck with no booking', NO_VGM: 'a truck with no VGM', TERMINAL_HOLD: 'a truck whose box has unpaid terminal charges',
  CUSTOMS_HOLD: 'a truck whose box has a customs hold', LINE_HOLD: 'a truck whose box has a line hold',
  NO_APPOINTMENT: 'a truck with no appointment', NOT_AVAILABLE: 'a truck for a box that is not here',
};

/** Problem mix per visit kind. 'normal' ~5% trouble (PierPass [22]); 'stint' is a deliberately bad night (INVENTED). */
const MIX: Record<'normal' | 'stint', Record<TruckKind, [GateCase, number][]>> = {
  normal: {
    DROP: [['CLEAN', 0.95], ['OCR_MISREAD', 0.02], ['SEAL_MISMATCH', 0.01], ['NO_BOOKING', 0.01], ['NO_VGM', 0.005], ['NO_APPOINTMENT', 0.005]],
    PICK: [['CLEAN', 0.95], ['CUSTOMS_HOLD', 0.015], ['LINE_HOLD', 0.01], ['TERMINAL_HOLD', 0.01], ['NOT_AVAILABLE', 0.01], ['NO_APPOINTMENT', 0.005]],
  },
  stint: {
    DROP: [['CLEAN', 0.52], ['OCR_MISREAD', 0.13], ['SEAL_MISMATCH', 0.1], ['NO_BOOKING', 0.09], ['NO_VGM', 0.09], ['NO_APPOINTMENT', 0.07]],
    PICK: [['CLEAN', 0.52], ['CUSTOMS_HOLD', 0.12], ['LINE_HOLD', 0.1], ['TERMINAL_HOLD', 0.11], ['NOT_AVAILABLE', 0.08], ['NO_APPOINTMENT', 0.07]],
  },
};

const HAULIERS = ['Brackwater Haulage', 'Ostley & Sons', 'Northgate Carriers', 'Fenmoor Freight', 'Saltmarsh Transport'];
const LINES = ['Northwind Lines', 'Tidewater Feeders', 'Kestrel Shipping'];
const LINE_CODE: Record<string, string> = { 'Northwind Lines': 'NWL', 'Tidewater Feeders': 'TDW', 'Kestrel Shipping': 'KST' };

export interface LandsideStats {
  arrived: number; admitted: number; refused: number; troubleTickets: number;
  turnSum: number; turnN: number; queueSum: number; queueN: number;
  dryRuns: number; heldReleased: number; inventoryErrors: number; gateOut: number;
}

/** A booked (or about to arrive) truck visit. */
interface Plan { id: number; kind: TruckKind; gcase: GateCase; line: string; code: string; box: string; booking: string | null; forceMisread?: boolean; forced: boolean; eta: number }

export class Landside {
  trucks: Truck[] = [];
  /** Recent finished visits (bounded), for stint reports. */
  done: Truck[] = [];
  decisions: { t: number; truck: number; plate: string; d: GateDecision }[] = [];
  manualGate = false;
  stats: LandsideStats = { arrived: 0, admitted: 0, refused: 0, troubleTickets: 0, turnSum: 0, turnN: 0, queueSum: 0, queueN: 0, dryRuns: 0, heldReleased: 0, inventoryErrors: 0, gateOut: 0 };
  private rng: Rng;
  private camRng: Rng;
  private nextId = TRUCK_ID0;
  private nextArrival: number;
  private serial = 500000;

  constructor(private sim: Sim, private cfg: LandsideConfig) {
    this.rng = sim.rng.fork('trucks');
    this.camRng = sim.rng.fork('gatecam');
    this.nextArrival = this.interArrival();
  }

  truck(id: number): Truck | undefined { return this.trucks.find((k) => k.id === id); }
  private get land() { return this.sim.layout.land!; }
  private get net() { return this.sim.layout.net; }
  /** Exponential gap at the rate in force at time `t` (truck waves multiply it; SIMPLIFIED, A-031). */
  private interArrival(t = 0): number {
    const p = this.cfg.peaks?.find((x) => t >= x.from && t < x.to);
    return -Math.log(1 - this.rng.next()) * (3600 / (this.cfg.trucksPerHour * (p ? p.mult : 1)));
  }
  get peaks() { return this.cfg.peaks; }
  private set(k: Truck, s: TruckState): void { k.state = s; k.stateSince = this.sim.t; }

  // ------------------------------------------------------------------ arrivals (VBS)
  private availableImports(): Container[] {
    const out: Container[] = [];
    for (const c of this.sim.containers.values()) {
      if (c.flow === 'IMP' && c.loc.k === 'yard' && c.boundWi === -1 && (c.truckRef ?? -1) === -1 && !c.holds) out.push(c);
    }
    return out;
  }

  private pickCase(kind: TruckKind): GateCase {
    const table = MIX[this.cfg.problemMix][kind];
    let u = this.rng.next();
    for (const [c, p] of table) { if (u < p) return c; u -= p; }
    return 'CLEAN';
  }

  private plate(): string {
    const L = 'ABCDEFGHJKLMNPRSTUVWXY';
    const r = () => L[this.rng.int(0, L.length - 1)];
    return `${r()}${r()}${this.rng.int(10, 99)} ${r()}${r()}${r()}`;
  }

  private seal(code: string): string { return `${code}${this.rng.int(1000000, 9999999)}`; }

  /** Start of the hour-long appointment window holding `t`. */
  slotStart(t: number): number { return Math.floor(t / 3600) * 3600; }
  private slotFor(t: number): string {
    const h = Math.floor(t / 3600) % 24;
    const f = (x: number) => `${String(x % 24).padStart(2, '0')}:00`;
    return `${f(h)}-${f(h + 1)}`;
  }

  /** Dev: a truck arrives now, with the given problem if possible (E1). Returns an error message or null. */
  devTruck(gcase?: GateCase, misread?: boolean): string | null {
    return this.createTruck(gcase, misread ? 'DROP' : gcase && kindFor(gcase), misread) ? null : 'no truck sent: the yard is too full for exports, or there is no import box to collect';
  }

  /** Guided shift: the next scripted arrival (only once the player is in charge). */
  private scriptIdx = 0;
  private arrive(): void {
    const script = this.cfg.script;
    if (script && this.sim.stintActive && this.scriptIdx < script.length) {
      const entry = script[this.scriptIdx];
      const both = entry.startsWith('OCR_MISREAD+');
      const c = (both ? entry.slice('OCR_MISREAD+'.length) : entry) as GateCase;
      if (this.createTruck(c, both ? 'DROP' : kindFor(c), both || undefined)) this.scriptIdx++;
      return;
    }
    this.createTruck();
  }

  private createTruck(force?: GateCase, forceKind?: TruckKind, forceMisread?: boolean): boolean {
    const plan = this.plan(force, forceKind, forceMisread);
    if (!plan) return false;
    this.materialize(plan);
    return true;
  }

  /** The booking: what kind of visit, which problem, and for a collection which box (reserved now). */
  private plan(force?: GateCase, forceKind?: TruckKind, forceMisread?: boolean): Plan | null {
    const sim = this.sim;
    const yard = sim.yard;
    let kind: TruckKind = this.rng.next() < this.cfg.exportShare ? 'DROP' : 'PICK';
    const pending = this.trucks.filter((k) => k.kind === 'DROP' && k.load).length + this.bookedDrops();
    if ((yard.count() + pending) / yard.capacity() > 0.78) kind = 'PICK';
    const imports = this.availableImports();
    if (kind === 'PICK' && imports.length === 0) kind = 'DROP';
    if (forceKind) kind = forceKind;
    if (kind === 'PICK' && imports.length === 0 && force !== 'NOT_AVAILABLE') return null;
    if (kind === 'DROP' && (yard.count() + pending) / yard.capacity() > 0.85) return null; // VBS: no export slots while the yard is this full
    const gcase = force ?? this.pickCase(kind);
    const id = this.nextId++;
    const line = LINES[this.rng.int(0, LINES.length - 1)];
    const code = LINE_CODE[line];
    let box = '', booking: string | null = null;
    if (kind === 'PICK' && gcase === 'NOT_AVAILABLE') {
      box = makeContainerNumber(code, this.serial++);
      booking = `REL${this.rng.int(100000, 999999)}`;
    } else if (kind === 'PICK') {
      const c = imports[this.rng.int(0, imports.length - 1)];
      c.truckRef = id;
      if (gcase === 'CUSTOMS_HOLD') c.holds = { customs: true, line: false, terminal: false };
      if (gcase === 'LINE_HOLD') c.holds = { customs: false, line: true, terminal: false };
      if (gcase === 'TERMINAL_HOLD') c.holds = { customs: false, line: false, terminal: true };
      box = c.id;
      booking = `REL${this.rng.int(100000, 999999)}`;
    }
    return { id, kind, gcase, line, code, box, booking, forceMisread, forced: force !== undefined, eta: this.sim.t };
  }

  /** The truck turns up (now, or at its booked time). */
  private materialize(p: Plan): void {
    const sim = this.sim;
    const { id, kind, gcase, line, code, forceMisread } = p;
    const force = p.forced ? gcase : undefined;
    let box = p.box, load: string | null = null, booking = p.booking;
    let sealDoc: string | null = null, sealOnDoor: string | null = null, vgm: number | null = null;
    let ocr: Truck['ocr'] = null;
    let cam: CamConditions | null = null;
    if (kind === 'DROP') {
      const c = sim.newContainer('EXP', sim.exportShipForDrop(), line, 'SALTHOLM');
      c.seal = this.seal(code);
      c.loc = { k: 'truck', id };
      box = c.id; load = c.id;
      sealDoc = c.seal;
      sealOnDoor = gcase === 'SEAL_MISMATCH' ? mismatchSeal(this.camRng, c.seal) : c.seal;
      vgm = gcase === 'NO_VGM' ? null : c.grossKg;
      booking = gcase === 'NO_BOOKING' ? null : `${code}${this.rng.int(2600000, 2699999)}`;
      // An OCR misread can also hide a second, unrelated problem (both happen independently; A-027).
      const alsoMisread = gcase !== 'OCR_MISREAD' && gcase !== 'CLEAN' && (forceMisread ?? (force === undefined && this.rng.next() < (this.cfg.problemMix === 'stint' ? 0.2 : 0.03)));
      const mis = gcase === 'OCR_MISREAD' || alsoMisread;
      if (mis) { const m = misreadConditions(this.camRng, c.id, checkDigitOk); cam = m.cam; ocr = { read: m.read, fixed: false, wasMisread: true }; }
      else ocr = { read: c.id, fixed: false, wasMisread: false };
    }
    const k: Truck = {
      id, plate: this.plate(), haulier: HAULIERS[this.rng.int(0, HAULIERS.length - 1)], kind, box, gcase,
      docs: { containerNo: box, booking, line, pod: kind === 'DROP' ? 'SALTHOLM' : 'COLDHARBOUR', vessel: kind === 'DROP' ? 'next Saltholm feeder' : '', sealDoc, sealOnDoor, vgmKg: vgm, slot: gcase === 'NO_APPOINTMENT' ? null : this.slotFor(sim.t) },
      ocr, cam: cam ?? randomConditions(this.camRng), state: 'outside', stateSince: sim.t, veh: null, stand: -1, load,
      tArrive: sim.t, tGate: -1, tDecision: -1, tTP: -1, tOut: -1,
      decision: null, trouble: null, autoAt: Infinity, refused: false, dryRun: false, served: false, waitReason: 'queuing outside the gate',
    };
    this.trucks.push(k);
    this.stats.arrived++;
  }

  /** Booked visits not yet at the gate (VBS, A-032), soonest first. */
  booked: Plan[] = [];
  private nextLead = 0;
  private bookedDrops(): number { return this.booked.filter((b) => b.kind === 'DROP').length; }
  private lead(): number { const [a, b] = this.cfg.bookAhead!; return 60 * (a + (b - a) * this.rng.next()); }

  // ------------------------------------------------------------------ per tick
  beforeTraffic(): void {
    const sim = this.sim;
    if (this.cfg.bookAhead) {
      // VBS: each visit is booked `lead` before it arrives; a collection reserves its box at booking (A-032).
      if (this.nextLead === 0) this.nextLead = this.lead();
      while (sim.t >= this.nextArrival - this.nextLead) {
        const p = this.plan();
        if (p) { p.eta = Math.max(sim.t, this.nextArrival); this.booked.push(p); this.booked.sort((a, b) => a.eta - b.eta || a.id - b.id); }
        if (p?.kind === 'PICK' && p.gcase !== 'NOT_AVAILABLE') { const c = sim.containers.get(p.box); if (c) c.pickupSlot = this.slotStart(p.eta); }
        this.nextArrival += this.interArrival(this.nextArrival);
        this.nextLead = this.lead();
      }
      while (this.booked.length && this.booked[0].eta <= sim.t) this.materialize(this.booked.shift()!);
    } else while (sim.t >= this.nextArrival) { this.arrive(); this.nextArrival += this.interArrival(this.nextArrival); }
    this.trySpawn();
    for (const k of this.trucks) this.think(k);
  }

  afterTraffic(): void {
    const tr = this.sim.traffic;
    for (const k of [...this.trucks]) {
      const v = k.veh;
      if (!v) continue;
      if (!tr.atStop(v)) { k.waitReason = v.blockedBy ? 'in traffic' : null; continue; }
      switch (k.state) {
        case 'toGateLine': this.set(k, 'atGateLine'); break;
        case 'toGate':
          this.set(k, 'atGate'); k.tGate = this.sim.t;
          this.stats.queueSum += k.tGate - k.tArrive; this.stats.queueN++;
          k.autoAt = this.sim.t + 60 + this.rng.next() * 90 + (k.ocr && k.ocr.read !== k.box ? 40 : 0);
          this.sim.log('gate', `${k.plate} at ${this.net.stands[k.stand].name}: ${k.kind === 'DROP' ? 'drop-off' : 'pick-up'} ${formatContainerNumber(k.box)}`);
          break;
        case 'toTrouble': this.set(k, 'atTrouble'); if (k.trouble) k.trouble.until = this.sim.t + k.trouble.dur; break;
        case 'toHold': this.set(k, 'atHold'); break;
        case 'toTP': this.set(k, 'atTP'); k.tTP = this.sim.t; break;
        case 'toOutGate': this.set(k, 'atOutGate'); k.autoAt = this.sim.t + 20 + this.rng.next() * 20; break;
        case 'leaving': this.remove(k); break;
        default: break;
      }
    }
  }

  private trySpawn(): void {
    const k = this.trucks.find((x) => x.state === 'outside');
    if (!k) return;
    const link = this.net.links[this.land.spawnLink];
    for (const c of link.cells) if (c.s0 < TRUCK_LEN + 3 && this.net.cells[c.cell].owner !== -1) return;
    const v = this.sim.traffic.spawn(k.id, k.plate, TRUCK_LEN, TRUCK_WIDTH, TRUCK_VMAX, link.id, TRUCK_LEN + 0.5);
    this.sim.traffic.reroute(v, [], undefined, link.line.length);
    k.veh = v;
    this.set(k, 'toGateLine');
    k.waitReason = null;
  }

  private route(k: Truck, link: number, stopS: number): void {
    const v = k.veh!;
    const tr = this.sim.traffic;
    const cur = tr.currentLink(v);
    const path = this.net.pathTo(this.net.links[cur].to, link);
    if (!path) throw new Error(`${k.plate}: no path`);
    tr.reroute(v, path, stopS);
  }

  private book(k: Truck, standId: number): void {
    const st = this.net.stands[standId];
    if (st.bookedBy !== -1) throw new Error(`stand ${st.name} double-booked`);
    st.bookedBy = k.id;
    k.stand = standId;
  }

  private vacate(k: Truck): void {
    if (k.stand >= 0) { this.sim.vacateStand(k.stand, k.id); k.stand = -1; }
  }

  private goStand(k: Truck, standId: number, s: TruckState): void {
    this.vacate(k);
    this.book(k, standId);
    const st = this.net.stands[standId];
    this.route(k, st.link, st.stopS);
    this.set(k, s);
  }

  private goOut(k: Truck): void {
    this.vacate(k);
    this.route(k, this.land.outGateLink, this.land.outGateStopS);
    this.set(k, 'toOutGate');
  }

  /** Admitted: drive to a free holding bay, or wait where it is (keeping its gate lane or trouble bay) until one frees. */
  private goYard(k: Truck): void {
    const st = this.land.holdStands.find((s) => this.sim.standFree(s));
    if (st !== undefined) this.goStand(k, st, 'toHold');
    else this.set(k, 'waitHold');
  }

  private think(k: Truck): void {
    const sim = this.sim;
    switch (k.state) {
      case 'atGateLine': {
        const st = this.land.gateStands.find((s) => sim.standFree(s));
        k.waitReason = 'waiting for a gate lane';
        if (st !== undefined) this.goStand(k, st, 'toGate');
        break;
      }
      case 'atGate':
        k.waitReason = 'at the gate: waiting for the clerk';
        if (!this.manualGate && sim.t >= k.autoAt) this.autoDecide(k);
        break;
      case 'waitTrouble': {
        k.waitReason = 'waiting for a trouble window bay';
        const st = this.land.troubleStands.find((s) => sim.standFree(s));
        if (st !== undefined) this.goStand(k, st, 'toTrouble');
        break;
      }
      case 'atTrouble':
        k.waitReason = 'at the trouble window';
        if (k.trouble && sim.t >= k.trouble.until) this.resolveTrouble(k);
        break;
      case 'waitHold':
        k.waitReason = 'admitted: waiting for space in the holding area';
        this.goYard(k);
        break;
      case 'atHold': {
        k.waitReason = 'in the holding area: waiting for a transfer point';
        const box = k.kind === 'PICK' ? sim.containers.get(k.box) : null;
        if (k.kind === 'PICK' && (!box || box.loc.k !== 'yard')) {
          // Dry run: nothing to collect. Drive through and out.
          k.dryRun = true; this.stats.dryRuns++;
          this.releaseBox(k);
          sim.log('gate', `${k.plate}: dry run, ${formatContainerNumber(k.box)} is not in the yard`);
          this.goOut(k);
          break;
        }
        // #107: under 'ship first' the truck waits here while ship tractors need the free TPs, unless called forward.
        if (!k.called && sim.heldForShip()) { k.waitReason = 'in the holding area: held for the ship'; break; }
        const st = this.chooseTP(k);
        if (st >= 0) this.goStand(k, st, 'toTP');
        break;
      }
      case 'atTP': k.waitReason = 'at the transfer point: waiting for the reach stacker'; break;
      case 'atOutGate':
        k.waitReason = 'out-gate: OCR and CODECO';
        if (sim.t >= k.autoAt) {
          k.tOut = sim.t;
          if (k.tGate >= 0) { this.stats.turnSum += k.tOut - k.tGate; this.stats.turnN++; }
          this.stats.gateOut++;
          sim.log('gate', `CODECO gate-out ${k.plate}${k.load ? ` with ${formatContainerNumber(k.load)}` : ' empty'}`);
          const l = this.net.links[this.land.despawnLink];
          this.route(k, l.id, l.line.length);
          this.set(k, 'leaving');
        }
        break;
      default: break;
    }
  }

  private chooseTP(k: Truck): number {
    const sim = this.sim;
    const stands = this.net.stands.filter((s) => s.kind === 'yard' && sim.standFree(s.id));
    if (!stands.length) return -1;
    if (k.kind === 'PICK') {
      const c = sim.containers.get(k.box)!;
      if (c.loc.k !== 'yard') return -1;
      const zone = sim.yard.zoneOfBay(c.loc.bay);
      const bx = sim.yard.bayX(c.loc.bay);
      let best = -1, bd = Infinity;
      for (const s of stands) if (s.zone === zone && Math.abs(s.x - bx) < bd) { bd = Math.abs(s.x - bx); best = s.id; }
      return best;
    }
    let best = -1, bs = Infinity;
    for (const s of stands) {
      const free = sim.yard.capacityOfZone(s.zone) - sim.yard.countInZone(s.zone) - sim.pendingInbound(s.zone);
      if (free < 5) continue;
      const score = sim.rsBacklog(s.zone) * 100 - free + s.id * 0.01;
      if (score < bs) { bs = score; best = s.id; }
    }
    return best;
  }

  /** Called by the reach stacker once the box is off / on the chassis. */
  served(k: Truck): void {
    k.served = true;
    this.goOut(k);
  }

  private releaseBox(k: Truck): void {
    if (k.kind !== 'PICK') return;
    const c = this.sim.containers.get(k.box);
    if (c && c.truckRef === k.id) { c.truckRef = -1; c.pickupSlot = undefined; }
  }

  private remove(k: Truck): void {
    const sim = this.sim;
    if (k.load) {
      const c = sim.containers.get(k.load);
      if (c?.holds && (c.holds.customs || c.holds.line || c.holds.terminal)) { this.stats.heldReleased++; sim.log('gate', `VIOLATION: ${formatContainerNumber(c.id)} left the terminal while on hold`); }
      sim.depart(k.load);
      k.load = null;
    }
    this.releaseBox(k);
    sim.traffic.remove(k.veh!);
    k.veh = null;
    this.set(k, 'gone');
    this.trucks.splice(this.trucks.indexOf(k), 1);
    this.done.push(k);
    if (this.done.length > 400) this.done.splice(0, this.done.length - 400);
  }

  // ------------------------------------------------------------------ gate decisions
  /** What the clerk should see as wrong right now (OCR fixed or not). */
  effectiveCase(k: Truck): GateCase {
    if (k.gcase === 'OCR_MISREAD' && k.ocr && k.ocr.read === k.box) return 'CLEAN';
    return k.gcase;
  }

  private autoDecide(k: Truck): void {
    if (k.ocr && !k.ocr.fixed && k.ocr.read !== k.box) { this.decide(k.id, 'FIX', null, 'auto'); }
    const e = EXPECTED[this.effectiveCase(k)];
    this.decide(k.id, e.action, e.reason, 'auto');
  }

  /** Apply a gate decision. Returns an error message, or null when done. */
  decide(truckId: number, action: GateAction | 'FIX', reason: GateReason | null, by: 'player' | 'auto', value?: string): string | null {
    const sim = this.sim;
    const k = this.truck(truckId);
    if (!k) return 'that truck has gone';
    if (k.state !== 'atGate') return `${k.plate} is not at a gate lane`;
    if (action === 'FIX') {
      if (!k.ocr) return 'no box on the chassis to read';
      if (value !== undefined) {
        // The clerk keys in what they read off the image. A typo is the clerk's, and it is kept.
        const v = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!/^[A-Z]{4}\d{7}$/.test(v)) return 'a box number is 4 letters and 7 digits';
        if (v === k.ocr.read) return 'that is the number already on the card';
        k.ocr.read = v; k.ocr.typed = true; k.ocr.fixed = v === k.box;
        sim.log('gate', `${k.plate}: clerk corrected the OCR read to ${formatContainerNumber(v)}`);
        return null;
      }
      if (k.ocr.read === k.box) return 'the OCR read already matches the box';
      k.ocr.fixed = true;
      k.ocr.read = k.box;
      sim.log('gate', `${k.plate}: OCR read corrected to ${formatContainerNumber(k.box)}`);
      return null;
    }
    if ((action === 'TROUBLE' || action === 'REFUSE') && !reason) return 'choose a reason';
    const d = this.judge(k, action, reason, by);
    k.decision = d;
    k.tDecision = sim.t;
    this.decisions.push({ t: sim.t, truck: k.id, plate: k.plate, d });
    if (this.decisions.length > 600) this.decisions.splice(0, this.decisions.length - 600);
    if (d.kind === 'inventory') this.stats.inventoryErrors++;
    const what = action === 'ADMIT' ? 'admitted' : action === 'TROUBLE' ? `trouble ticket (${REASON_LABEL[reason!]})` : `refused (${REASON_LABEL[reason!]})`;
    sim.log('gate', `${k.plate} ${what}${by === 'auto' ? '' : ' by you'}`);
    if (action === 'ADMIT') {
      this.stats.admitted++;
      sim.log('edi', `Gate-in ${k.plate}: EIR issued${k.kind === 'DROP' ? `, CODECO gate-in ${formatContainerNumber(k.ocr?.read ?? k.box)}` : ''}`);
      this.goYard(k);
    } else if (action === 'REFUSE') {
      this.stats.refused++;
      k.refused = true;
      this.releaseBox(k);
      this.goOut(k);
    } else {
      this.stats.troubleTickets++;
      const to = this.troubleOutcome(k, reason!);
      k.trouble = { until: Infinity, dur: to.until - sim.t, outcome: to.outcome }; // the clock starts at the window
      this.set(k, 'waitTrouble'); // keeps its gate lane until a trouble bay is free
      this.think(k);
    }
    return null;
  }

  /** Snapshot of the clerk's card for truck k, as it looks now. */
  shown(k: Truck): GateShown {
    const sim = this.sim;
    const c = sim.containers.get(k.box);
    const inYard = k.kind === 'PICK' && !!c && c.loc.k === 'yard';
    const pos = inYard && c && c.loc.k === 'yard' ? sim.yard.pos(c.loc.bay, c.loc.row, c.loc.tier) : '';
    const h = inYard && c?.holds ? { ...c.holds } : inYard ? { customs: false, line: false, terminal: false } : null;
    return {
      plate: k.plate, haulier: k.haulier, kind: k.kind, gcase: k.gcase, box: k.box, docs: { ...k.docs },
      ocrRead: k.ocr ? k.ocr.read : null, ocrFixed: !!k.ocr?.fixed, ocrTyped: !!k.ocr?.typed, inYard, pos, holds: h, iso: c?.iso ?? '45G1', cam: k.cam,
    };
  }

  private judge(k: Truck, action: GateAction, reason: GateReason | null, by: 'player' | 'auto'): GateDecision {
    const ec = this.effectiveCase(k);
    const exp = EXPECTED[ec];
    const both = !!k.ocr?.wasMisread && k.gcase !== 'OCR_MISREAD';
    const expected = both ? `Correct the box number, then ${EXPECTED[k.gcase].label.charAt(0).toLowerCase()}${EXPECTED[k.gcase].label.slice(1)}` : EXPECTED[k.gcase].label;
    const base = { action, reason, by, t: this.sim.t, expected, shown: this.shown(k) };
    const ok = (verdict: string): GateDecision => ({ ...base, correct: true, verdict, kind: 'ok' });
    const bad = (kind: GateDecision['kind'], verdict: string): GateDecision => ({ ...base, correct: false, verdict, kind });
    const unfixedOcr = !!k.ocr && k.ocr.read !== k.box;
    if (action === 'ADMIT') {
      if (unfixedOcr) return bad('inventory', `Admitted with a wrong box number${k.ocr?.typed ? ' (typed)' : ''}: the yard now has a box the TOS cannot find`);
      if (ec === 'CLEAN') return ok(k.gcase === 'OCR_MISREAD' ? 'Fixed the misread and admitted' : 'Admitted a clean truck');
      return bad('wrongAdmit', `Admitted ${TRUCK_TEXT[ec]}`);
    }
    if (unfixedOcr && k.gcase === 'OCR_MISREAD') {
      return action === 'TROUBLE'
        ? bad('needlessTicket', k.ocr?.typed ? 'Trouble ticket with a mistyped box number: the image showed the right number' : 'Sent an OCR misread to the trouble window: the image showed the right number')
        : bad('wrongRefuse', 'Refused a good truck because of an OCR misread');
    }
    const fixable = exp.action === 'TROUBLE';
    if (action === 'TROUBLE') {
      if (ec === 'CLEAN') return bad('needlessTicket', 'Trouble ticket for a clean truck');
      if (fixable) return reason === exp.reason ? ok(`Trouble ticket: ${REASON_LABEL[reason!]}`) : bad('wrongReason', `Right call, wrong reason (the problem was ${CASE_TEXT[ec]})`);
      return bad('slowButSafe', `${CASE_TEXT[ec][0].toUpperCase()}${CASE_TEXT[ec].slice(1)} can't be fixed at the window: refuse at the gate`);
    }
    if (ec === 'CLEAN') return bad('wrongRefuse', 'Refused a clean truck');
    if (fixable) return bad('wrongRefuse', `Refused ${TRUCK_TEXT[ec]}: the trouble window could have fixed it`);
    return reason === exp.reason ? ok(`Refused: ${REASON_LABEL[reason!]}`) : bad('wrongReason', `Right call, wrong reason (the problem was ${CASE_TEXT[ec]})`);
  }

  /** How long the trouble window takes and how it ends (A-020). */
  private troubleOutcome(k: Truck, _reason: GateReason): { until: number; outcome: 'ADMIT' | 'REFUSE' } {
    const t = this.sim.t;
    const mins = (a: number, b: number) => t + (a + this.rng.next() * (b - a)) * 60;
    const ec = this.effectiveCase(k);
    switch (ec) {
      case 'SEAL_MISMATCH': return { until: mins(20, 45), outcome: 'ADMIT' };
      case 'NO_BOOKING': return { until: mins(20, 50), outcome: this.rng.next() < 0.7 ? 'ADMIT' : 'REFUSE' };
      case 'NO_VGM': return { until: mins(15, 40), outcome: 'ADMIT' };
      case 'TERMINAL_HOLD': return { until: mins(10, 25), outcome: 'ADMIT' };
      case 'CLEAN': case 'OCR_MISREAD': return { until: mins(10, 20), outcome: 'ADMIT' };
      default: return { until: mins(10, 20), outcome: 'REFUSE' };
    }
  }

  private resolveTrouble(k: Truck): void {
    const sim = this.sim;
    const out = k.trouble!.outcome;
    k.trouble = null;
    const box = sim.containers.get(k.box);
    if (out === 'ADMIT') {
      if (k.gcase === 'TERMINAL_HOLD' && box?.holds) { box.holds.terminal = false; if (!box.holds.customs && !box.holds.line) delete box.holds; }
      if (k.ocr) { k.ocr.fixed = true; k.ocr.read = k.box; }
      sim.log('gate', `Trouble window: ${k.plate} sorted out, admitted`);
      this.stats.admitted++;
      this.goYard(k);
    } else {
      sim.log('gate', `Trouble window: ${k.plate} turned away`);
      this.stats.refused++;
      k.refused = true;
      this.releaseBox(k);
      this.goOut(k);
    }
  }
}

/** ISO 6346 check digit test on an 11-character number. */
export function checkDigitOk(id: string): boolean { return isValidContainerNumber(id); }

export { TRUCK_LEN, TRUCK_WIDTH };
