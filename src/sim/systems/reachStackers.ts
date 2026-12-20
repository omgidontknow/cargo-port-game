/** Reach stackers: clients, orders (player and automatic), stack choice and programs. Methods of Sim (src/sim/sim.ts), moved here unchanged; installed on Sim.prototype. */
import EQ from '../../data/equipment.json';
import { formatContainerNumber } from '../iso6346';
import { Program, Action, trapTime, trapFrac } from '../program';
import type { Container, VesselCall, YardTrace } from '../types';
import { TRUCK_ID0 } from '../landside';
import { V, DT, Z_CHASSIS, RS_CARRY_Z } from './constants';
import { dueOut, nextLoads } from '../due';
import type { Sim, RsOrder, Client, RS } from '../sim';

export class ReachStackerSystem {
  // ---------------------------------------------------------------- reach stackers
  rsSpread(this: Sim): number { return Math.max(0.8, Math.min(1.4, this.rngOps.normal(1, 0.1))); }

  stepRS(this: Sim, r: RS): void {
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
  clientAt(this: Sim, standId: number): Client | null {
    const st = this.layout.net.stands[standId];
    if (st.kind !== 'yard' || st.bookedBy < 0) return null;
    if (st.bookedBy < TRUCK_ID0) { const t = this.tractors[st.bookedBy]; return t && t.stand === standId ? { kind: 'tractor', t, stand: standId } : null; }
    const k = this.landside?.truck(st.bookedBy);
    return k && k.stand === standId ? { kind: 'truck', k, stand: standId } : null;
  }
  /** Box the client has brought for the yard (or null). */
  clientDrop(this: Sim, c: Client): string | null {
    if (c.kind === 'tractor') return c.t.load && c.t.wi >= 0 && (c.t.leg === 'atDrop' || c.t.leg === 'toDrop') ? c.t.load : null;
    return c.k.kind === 'DROP' && c.k.load && (c.k.state === 'atTP' || c.k.state === 'toTP') ? c.k.load : null;
  }
  /** Box the client has come to collect (or null). */
  clientWants(this: Sim, c: Client): string | null {
    if (c.kind === 'tractor') { const wi = c.t.wi >= 0 ? this.wis[c.t.wi] : null; return wi && wi.kind === 'LOAD' && !c.t.load && (c.t.leg === 'atPickup' || c.t.leg === 'toPickup') ? wi.container : null; }
    return c.k.kind === 'PICK' && !c.k.load && (c.k.state === 'atTP' || c.k.state === 'toTP') ? c.k.box : null;
  }
  clientReady(this: Sim, c: Client): boolean {
    if (c.kind === 'tractor') return (c.t.leg === 'atDrop' || c.t.leg === 'atPickup') && this.traffic.atStop(c.t.veh);
    return c.k.state === 'atTP' && !!c.k.veh && this.traffic.atStop(c.k.veh);
  }
  clientName(this: Sim, c: Client): string { return c.kind === 'tractor' ? c.t.name : c.k.plate; }
  /** Auto priority: waterside (crane order) first; a truck waiting over 15 min jumps the queue (INVENTED, A-024). */
  clientKey(this: Sim, c: Client): number {
    // Waterside: the crane's next tractors first (orders are per crane, so counted from each crane's progress).
    if (c.kind === 'tractor') { const w = c.t.wi >= 0 ? this.wis[c.t.wi] : null; return w ? w.order - this.cranes[w.crane].releasedThrough : 1e5; }
    const since = c.k.tTP >= 0 ? c.k.tTP : this.t;
    return this.t - since > 900 ? -1e6 + since : 1e6 + since;
  }

  /** When a client got to (or was sent to) its stand: the tie-break for equal keys (BACKLOG #58). */
  clientSince(this: Sim, c: Client): number {
    return c.kind === 'tractor' ? c.t.legSince : c.k.tTP >= 0 ? c.k.tTP : this.t;
  }

  zoneSpots(this: Sim, zone: number): { bay: number; row: number }[] {
    const out: { bay: number; row: number }[] = [];
    for (const bay of this.yard.baysInZone(zone)) for (let row = 0; row < this.yard.g.rows; row++) out.push({ bay, row });
    return out;
  }

  /** The automatic reach-stacker driver: the same orders a player would give. */
  autoRsOrder(this: Sim, r: RS): RsOrder | null {
    const cands: { key: number; since: number; o: () => RsOrder }[] = [];
    for (const st of this.layout.net.stands) {
      if (st.kind !== 'yard' || st.zone !== r.zone) continue;
      const c = this.clientAt(st.id);
      if (!c) continue;
      const drop = this.clientDrop(c);
      if (drop && this.clientReady(c)) {
        const box = this.containers.get(drop)!;
        cands.push({ key: this.clientKey(c), since: this.clientSince(c), o: () => ({ k: 'take', stand: st.id, to: this.chooseStack(r, st.x, null, box) }) });
      }
      const want = this.clientWants(c);
      if (want) {
        const box = this.containers.get(want);
        if (!box || box.loc.k !== 'yard') continue;
        const loc = box.loc;
        const stack = this.yard.stacks[loc.bay][loc.row];
        if (stack.length - 1 > loc.tier) {
          const top = this.containers.get(stack[stack.length - 1])!;
          cands.push({ key: this.clientKey(c), since: this.clientSince(c), o: () => ({ k: 'shift', from: { bay: loc.bay, row: loc.row }, to: this.chooseStack(r, this.yard.bayX(loc.bay), { bay: loc.bay, row: loc.row }, top) }) });
        } else if (this.clientReady(c)) cands.push({ key: this.clientKey(c), since: this.clientSince(c), o: () => ({ k: 'give', from: { bay: loc.bay, row: loc.row }, stand: st.id }) });
      }
    }
    if (!cands.length) return null;
    let best = cands[0];
    // BACKLOG #58: on a tie, whoever has waited at its stand longest (not the lower-numbered vehicle).
    for (const c of cands) if (c.key < best.key || (c.key === best.key && c.since < best.since)) best = c;
    return best.o();
  }

  inZone(this: Sim, r: RS, s: { bay: number; row: number }): boolean {
    return s.bay >= 0 && s.bay < this.yard.g.bays && s.row >= 0 && s.row < this.yard.g.rows && this.yard.zoneOfBay(s.bay) === r.zone;
  }

  /** Why an order cannot be carried out (null = fine). `queued` = checking when the player queues it. */
  validateRsOrder(this: Sim, r: RS, o: RsOrder, queued: boolean): string | null {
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

  rsMoves(this: Sim, r: RS) {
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
  chooseStack(this: Sim, r: RS, nearX: number, exclude: { bay: number; row: number } | null, incoming: Container): { bay: number; row: number } {
    let best: { bay: number; row: number; score: number } | null = null;
    // YARD_RULES Q5: a box due soon (due.ts) is not buried by one that isn't (weight INVENTED, A-044).
    const loads = nextLoads(this);
    const inSoon = dueOut(this, incoming, loads).k;
    const shield = inSoon !== 'soon' && inSoon !== 'now';
    for (const bay of this.yard.baysInZone(r.zone)) for (let row = 0; row < this.yard.g.rows; row++) {
      if (exclude && exclude.bay === bay && exclude.row === row) continue;
      const st = this.yard.stacks[bay][row];
      if (st.length >= this.yard.maxTiers[row]) continue;
      let bound = 0, outbound = 0, soon = 0;
      for (const id of st) {
        const c = this.containers.get(id)!;
        if (c.boundWi >= 0 || (c.truckRef ?? -1) >= 0) bound++;
        if (c.outCall >= 0 && c.outCall !== incoming.outCall) outbound++;
        if (shield && dueOut(this, c, loads).k === 'soon') soon++;
      }
      const score = bound * 10000 + soon * this.dueSoonCost + (incoming.outCall >= 0 ? 0 : outbound * 300) + st.length * 8 + Math.abs(this.yard.bayX(bay) - nearX) / 6 + row * 2;
      if (!best || score < best.score) best = { bay, row, score };
    }
    if (!best) throw new Error(`zone ${r.zone} full`);
    return best;
  }

  rsProgram(this: Sim, r: RS, o: RsOrder): Program {
    if (o.k === 'take') return this.rsTake(r, this.clientAt(o.stand)!, o.to);
    if (o.k === 'give') return this.rsGive(r, this.clientAt(o.stand)!, o.from);
    return this.rsShift(r, o.from, o.to);
  }

  waitClient(this: Sim, acts: Action[], c: Client): void {
    acts.push({ label: 'wait for vehicle', dur: 0, waitReason: 'waiting for vehicle', until: () => this.clientReady(c) });
  }

  /** Lift a box off a tractor/truck chassis and land it in the yard. */
  rsTake(this: Sim, r: RS, cl: Client, dest: { bay: number; row: number }): Program {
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
  rsGive(this: Sim, r: RS, cl: Client, from: { bay: number; row: number }): Program {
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
  rsShift(this: Sim, r: RS, from: { bay: number; row: number }, dest: { bay: number; row: number }): Program {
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
  placer(this: Sim, r: RS): string { return r.manual ? 'you' : r.name; }

  /** A box is lifted off a stack: remember it against every box below that a vehicle or the ship is waiting for. */
  noteDig(this: Sim, stack: string[], top: Container): void {
    for (let i = 0; i < stack.length - 1; i++) {
      const b = this.containers.get(stack[i])!;
      if (b.boundWi < 0 && (b.truckRef ?? -1) < 0) continue;
      const list = this.digs.get(b.id) ?? [];
      list.push({ box: top.id, t: top.yIn?.t ?? 0, by: top.yIn?.by ?? 'before' });
      this.digs.set(b.id, list);
    }
  }

  /** The box reaches its vehicle: if boxes had to be dug off it, record what that cost and why. */
  traceHandover(this: Sim, r: RS, cl: Client, box: string, from: { bay: number; row: number }): void {
    const digs = this.digs.get(box);
    if (!digs) return;
    this.digs.delete(box);
    const since = cl.kind === 'tractor' ? cl.t.legSince : cl.k.tTP >= 0 ? cl.k.tTP : this.t;
    const tr: YardTrace = { t: this.t, rs: r.id, box, client: this.clientName(cl), tp: this.layout.net.stands[cl.stand].name, forCrane: cl.kind === 'tractor', crane: cl.kind === 'tractor' && cl.t.wi >= 0 ? this.cranes[this.wis[cl.t.wi].crane]?.name : undefined, wait: Math.max(0, this.t - since), bay: from.bay, row: from.row, digs };
    this.traces.push(tr);
    if (this.traces.length > 200) this.traces.splice(0, this.traces.length - 200);
  }

  // ---------------------------------------------------------------- KPIs / fingerprint
  gcr(this: Sim, call?: VesselCall): number {
    const c = call ?? this.calls[this.activeCall];
    if (!c || c.tFirstMove < 0 || c.moves < 2) return 0;
    const end = c.status === 'working' && this.cranes.some((cr) => cr.program && !cr.yielding) ? this.t : c.tLastMove;
    const hrs = (end - c.tFirstMove) / 3600;
    return hrs > 0 ? c.moves / hrs : 0;
  }
}
