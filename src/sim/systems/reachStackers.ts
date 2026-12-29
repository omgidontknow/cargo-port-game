/** Reach stackers: clients, orders (player and automatic), stack choice and programs. Methods of Sim (src/sim/sim.ts), moved here unchanged; installed on Sim.prototype. */
import EQ from '../../data/equipment.json';
import { formatContainerNumber } from '../iso6346';
import { Program, Action, trapTime, trapFrac } from '../program';
import type { Container, VesselCall, YardTrace } from '../types';
import { TRUCK_ID0 } from '../landside';
import { V, DT, Z_CHASSIS, RS_CARRY_Z } from './constants';
import { dueOut, nextLoads } from '../due';
import type { Sim, RsOrder, Client, RS } from '../sim';

/** #88 YM2: spots two machines hold are at least this far apart: never the same or neighbouring bays (bay pitch 12.5 m; INVENTED, A-067). */
export const RS_GAP = 24.5;
/** A reach stacker's length plus a margin (m): the room one needs to turn and work beside another (equipment.json 11 m, approx.). */
export const RS_BODY = 9;
/** Passing: closer than this, two machines keep to either side of the aisle (m), by this much (m), easing at this speed (m/s). */
const RS_PASS_NEAR = 35, RS_LAT = 2.5, RS_LAT_SPEED = 1.5;
/** Seconds to turn between lengthwise and facing the stacks (drawing and spacing only; the turn's time is inside the manoeuvre). */
const RS_TURN_SECS = 3;

export class ReachStackerSystem {
  // ---------------------------------------------------------------- reach stackers
  rsSpread(this: Sim): number { return Math.max(0.8, Math.min(1.4, this.rngOps.normal(1, 0.1))); }

  stepRS(this: Sim, r: RS): void {
    const mates = this.rsMates(r);
    r.turn = Math.max(0, Math.min(1, (r.turn ?? 0) + (r.work ? DT : -DT) / RS_TURN_SECS));
    if (mates.length) this.rsPass(r, mates);
    if (!r.program) {
      let o: RsOrder | null = null;
      r.hold = null;
      if (r.manual) {
        while (r.orders.length && !o) {
          // #88: an order on a stack or job the other machine is on waits its turn at the head of the queue.
          const clash = mates.length ? this.rsClash(r, r.orders[0]) : null;
          if (clash) { r.hold = clash; break; }
          const head = r.orders.shift()!;
          const err = this.validateRsOrder(r, head, false);
          if (err) { r.lastError = err; this.log('yard', `${r.name}: order cancelled: ${err}`); } else o = head;
        }
      } else o = this.autoRsOrder(r);
      if (!o) {
        r.idle += DT;
        // YM2: an idle machine standing where the other one needs to work backs off to make room.
        if (mates.length) this.rsMakeRoom(r, mates);
        return;
      }
      r.program = this.rsProgram(r, o);
      r.current = o;
      r.phase = 0;
    }
    r.program.step(DT);
    if (r.program.current?.label.startsWith('waits for ') && (r.turn ?? 0) <= 0) r.stats.inWay = (r.stats.inWay ?? 0) + DT;
    this.kpi.rsBusy += DT;
    this.lastProgressT = this.t;
    if (r.program.done) { r.program = null; r.job = null; r.current = null; r.work = false; r.want = null; r.path = null; }
  }

  // ----- #88: two reach stackers in one zone (YARD_RULES YM1-YM4)
  /** The other machines working this machine's zone (none in a zone of its own). */
  rsMates(this: Sim, r: RS): RS[] { return this.rs.length > this.yard.g.zones.length ? this.rs.filter((o) => o !== r && o.zone === r.zone) : []; }

  /**
   * YM2: may `r` take the aisle spot `to`? Not within RS_GAP of a spot another machine holds, unless that machine is
   * itself waiting to come to `r`'s spot (they swap, passing each other in the aisle).
   */
  rsCanClaim(this: Sim, r: RS, to: number, mates: RS[]): boolean {
    for (const o of mates) {
      if (Math.abs((o.claim ?? o.x) - to) >= RS_GAP) continue;
      if (o.want != null && o.side == null && Math.abs(o.want - (r.claim ?? r.x)) < RS_GAP && Math.abs(o.want - to) >= RS_GAP) continue;
      return false;
    }
    return true;
  }
  /** Nothing turned to the stacks (working, or turning) on the stretch from..to: a machine can't drive past one. */
  rsPathClear(this: Sim, from: number, to: number, mates: RS[]): boolean {
    const lo = Math.min(from, to) - RS_BODY, hi = Math.max(from, to) + RS_BODY;
    return mates.every((o) => !((o.work || (o.turn ?? 0) > 0) && o.x > lo && o.x < hi));
  }
  /** Room to turn and work here: no other machine within a body's length, or driving past. */
  rsRoomHere(this: Sim, r: RS, mates: RS[]): boolean {
    return mates.every((o) => Math.abs(o.x - r.x) >= RS_BODY && !(o.path && r.x > Math.min(...o.path) - RS_BODY && r.x < Math.max(...o.path) + RS_BODY));
  }
  /** Passing in the aisle: two machines driving lengthwise near each other keep to either side of it (eased). */
  rsPass(this: Sim, r: RS, mates: RS[]): void {
    let target = 0;
    for (const o of mates) if (Math.abs(o.x - r.x) < RS_PASS_NEAR) target = o.id < r.id ? RS_LAT : -RS_LAT;
    const l = r.lat ?? 0, step = RS_LAT_SPEED * DT;
    r.lat = Math.abs(target - l) <= step ? target : l + Math.sign(target - l) * step;
  }
  /**
   * YM2: two machines waiting, each for the spot the other stands on (and no swap fits): the one that started waiting
   * later steps aside to the nearest spot clear of the other's spot and of where it wants to go, then waits there.
   */
  rsSidestep(this: Sim, r: RS, mates: RS[], to: number): void {
    if (r.side == null) {
      if ((r.turn ?? 0) > 0 || this.rsCanClaim(r, to, mates)) return;
      const o = mates.find((m) => m.want != null && m.side == null && Math.abs(m.want - (r.claim ?? r.x)) < RS_GAP
        && ((m.wantSince ?? 0) < (r.wantSince ?? 0) || ((m.wantSince ?? 0) === (r.wantSince ?? 0) && m.id < r.id)));
      if (!o) return;
      let best: number | null = null;
      for (let x = Math.ceil(r.xmin); x <= r.xmax; x += 1) {
        if (Math.abs(x - o.want!) < RS_GAP || Math.abs(x - (o.claim ?? o.x)) < RS_GAP || !this.rsPathClear(r.x, x, mates)) continue;
        if (best === null || Math.abs(x - r.x) < Math.abs(best - r.x)) best = x;
      }
      if (best === null) return;
      r.side = best; r.claim = best; r.path = [r.x, best];
      this.log('yard', `${r.name}: steps aside for ${o.name}`);
    }
    const step = V(EQ.reachStacker.speedEmpty) * DT, d = r.side - r.x;
    if (Math.abs(d) <= step) { r.x = r.side; r.side = null; r.path = null; } else r.x += Math.sign(d) * step;
  }

  /** YM2: an idle machine on the spot another wants drives off to the nearest spot clear of both machines' spots. */
  rsMakeRoom(this: Sim, r: RS, mates: RS[]): void {
    const o = mates.find((m) => m.want != null && Math.abs(m.want - (r.claim ?? r.x)) < RS_GAP);
    if (!o) return;
    let best: number | null = null;
    for (let x = Math.ceil(r.xmin); x <= r.xmax; x += 1) {
      if (Math.abs(x - o.want!) < RS_GAP || mates.some((m) => Math.abs(x - (m.claim ?? m.x)) < RS_GAP)) continue;
      if (best === null || Math.abs(x - r.x) < Math.abs(best - r.x)) best = x;
    }
    if (best === null) return;
    const { acts, travel } = this.rsMoves(r);
    travel(best, false);
    r.job = null;
    r.program = new Program(acts);
    this.log('yard', `${r.name}: backs off to make room for ${o.name}`);
  }
  /** The stacks (bay,row) an order touches. */
  rsStacks(this: Sim, o: RsOrder): string[] {
    return o.k === 'take' ? [`${o.to.bay},${o.to.row}`] : o.k === 'give' ? [`${o.from.bay},${o.from.row}`] : [`${o.from.bay},${o.from.row}`, `${o.to.bay},${o.to.row}`];
  }
  /** The TP whose vehicle an order serves (a dig: the one it digs for), or -1. */
  rsFor(this: Sim, o: RsOrder): number { return o.k === 'shift' ? o.for ?? -1 : o.stand; }
  /** YM4: does another machine have this TP's job (in hand or queued)? Its name, or null. */
  rsTakenBy(this: Sim, r: RS, stand: number, ignore?: RS): string | null {
    if (stand < 0) return null;
    for (const o of this.rsMates(r)) if (o !== ignore && ((o.current && this.rsFor(o.current) === stand) || o.orders.some((q) => this.rsFor(q) === stand))) return o.name;
    return null;
  }
  /** #88: why an order must wait for another machine (it is on the same stack, or has that vehicle's job), or null. */
  rsClash(this: Sim, r: RS, o: RsOrder): string | null {
    const mine = this.rsStacks(o);
    for (const m of this.rsMates(r)) {
      if (!m.current) continue;
      if (this.rsStacks(m.current).some((k) => mine.includes(k))) return `waits for ${m.name}: same stack`;
      const f = this.rsFor(o);
      if (f >= 0 && this.rsFor(m.current) === f) return `waits for ${m.name}: same vehicle`;
    }
    return null;
  }
  /** Stacks other machines in the zone are working now (a box can't be set down there). */
  rsBusyStacks(this: Sim, r: RS): Set<string> {
    const out = new Set<string>();
    for (const m of this.rsMates(r)) if (m.current) for (const k of this.rsStacks(m.current)) out.add(k);
    return out;
  }
  /** The machines of a zone, by name ("RS1" or "RS1/RS2"). */
  zoneRsName(this: Sim, zone: number): string { return this.rs.filter((r) => r.zone === zone).map((r) => r.name).join('/') || `zone ${zone + 1}`; }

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
    const cands: { key: number; since: number; near: number; o: () => RsOrder }[] = [];
    const mates = this.rsMates(r), busy = mates.length ? this.rsBusyStacks(r) : null;
    const free = (bay: number, row: number) => !busy || !busy.has(`${bay},${row}`);
    for (const st of this.layout.net.stands) {
      if (st.kind !== 'yard' || st.zone !== r.zone) continue;
      // YM3/YM4: never a job another machine has (in hand, queued, or given to it by the player).
      if (mates.length && this.rsTakenBy(r, st.id)) continue;
      const c = this.clientAt(st.id);
      if (!c) continue;
      const drop = this.clientDrop(c);
      if (drop && this.clientReady(c)) {
        const box = this.containers.get(drop)!;
        cands.push({ key: this.clientKey(c), since: this.clientSince(c), near: Math.abs(st.x - r.x), o: () => ({ k: 'take', stand: st.id, to: this.chooseStack(r, st.x, null, box) }) });
      }
      const want = this.clientWants(c);
      if (want) {
        const box = this.containers.get(want);
        if (!box || box.loc.k !== 'yard') continue;
        const loc = box.loc;
        const stack = this.yard.stacks[loc.bay][loc.row];
        if (!free(loc.bay, loc.row)) continue;
        const near = Math.abs(this.yard.bayX(loc.bay) - r.x);
        if (stack.length - 1 > loc.tier) {
          const top = this.containers.get(stack[stack.length - 1])!;
          cands.push({ key: this.clientKey(c), since: this.clientSince(c), near, o: () => ({ k: 'shift', from: { bay: loc.bay, row: loc.row }, to: this.chooseStack(r, this.yard.bayX(loc.bay), { bay: loc.bay, row: loc.row }, top), ...(mates.length ? { for: st.id } : {}) }) });
        } else if (this.clientReady(c)) cands.push({ key: this.clientKey(c), since: this.clientSince(c), near, o: () => ({ k: 'give', from: { bay: loc.bay, row: loc.row }, stand: st.id }) });
      }
    }
    if (!cands.length) return null;
    let best = cands[0];
    // BACKLOG #58: on a tie, whoever has waited at its stand longest (not the lower-numbered vehicle).
    // YM3 (a shared zone): on a tie of the key, the job nearer to this machine first.
    if (mates.length) { for (const c of cands) if (c.key < best.key || (c.key === best.key && (c.near < best.near || (c.near === best.near && c.since < best.since)))) best = c; }
    else for (const c of cands) if (c.key < best.key || (c.key === best.key && c.since < best.since)) best = c;
    return best.o();
  }

  inZone(this: Sim, r: RS, s: { bay: number; row: number }): boolean {
    return s.bay >= 0 && s.bay < this.yard.g.bays && s.row >= 0 && s.row < this.yard.g.rows && this.yard.zoneOfBay(s.bay) === r.zone;
  }

  /** #87: why queued order `index` of `from` can't go to machine `to`'s queue, or null (YM4: you move it). */
  rsPlaceError(this: Sim, from: RS, index: number, to: RS): string | null {
    const o = from.orders[index];
    if (!o) return 'no such order';
    return from === to ? null : this.validateRsOrder(to, o, true, from);
  }

  /** Why an order cannot be carried out (null = fine). `queued` = checking when the player queues it. */
  validateRsOrder(this: Sim, r: RS, o: RsOrder, queued: boolean, ignore?: RS): string | null {
    const stackOf = (s: { bay: number; row: number }) => this.yard.stacks[s.bay][s.row];
    const pos = (s: { bay: number; row: number }) => `A-${String(s.bay + 1).padStart(2, '0')}-${s.row + 1}`;
    if (o.k === 'take' || o.k === 'give') {
      const st = this.layout.net.stands[o.stand];
      if (!st || st.kind !== 'yard' || st.zone !== r.zone) return `${st?.name ?? 'stand'} is not one of ${r.name}'s transfer points`;
      const c = this.clientAt(o.stand);
      if (!c) return `nobody at ${st.name}`;
      const other = queued ? this.rsTakenBy(r, o.stand, ignore) : null;
      if (other) return `${other} already has ${st.name}'s job`;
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
    const mates = this.rsMates(r);
    const other = mates.map((m) => m.name).join('/');
    const travel = (to: number, laden: boolean) => {
      to = Math.max(r.xmin, Math.min(r.xmax, to));
      const from = x, d = to - from, v = laden ? V(E.speedLaden) : V(E.speedEmpty), a = V(E.accel);
      if (Math.abs(d) > 0.01) {
        if (!mates.length) acts.push({ label: 'travel', dur: trapTime(d, v, a), onStart: () => { r.work = false; }, update: (f) => { r.x = from + d * trapFrac(f, d, v, a); } });
        else {
          // YM2: wait until the spot is clear of the other machine's spot and nothing turned is in the way, then hold
          // it. While waiting, a machine standing where the other needs to go steps aside (rsSidestep), so the drive
          // starts from wherever it is then.
          acts.push({ label: `waits for ${other}`, dur: 0, waitReason: 'in the way', onStart: () => { r.work = false; r.want = to; r.wantSince = this.t; },
            until: () => {
              if (r.side == null && (r.turn ?? 0) <= 0 && this.rsCanClaim(r, to, mates) && this.rsPathClear(r.x, to, mates)) return true;
              this.rsSidestep(r, mates, to);
              return false;
            }, onEnd: () => { r.claim = to; r.want = null; } });
          let f0 = from, d0 = d;
          const mv: Action = { label: 'travel', dur: trapTime(d, v, a), onStart: () => { r.work = false; f0 = r.x; d0 = to - f0; mv.dur = trapTime(d0, v, a); r.path = [f0, to]; }, onEnd: () => { r.path = null; r.x = to; },
            update: (f) => { r.x = Math.abs(d0) > 1e-9 ? f0 + d0 * trapFrac(f, d0, v, a) : to; } };
          acts.push(mv);
        }
      }
      x = to;
    };
    const lift = (to: number, laden: boolean) => {
      const from = z, d = to - from, v = laden ? V(E.hoistSpeedLaden) : V(E.hoistSpeedEmpty);
      acts.push({ label: 'boom', dur: Math.abs(d) / v + 1, update: (f) => { r.z = from + d * f; } });
      z = to;
    };
    const maneuver = (label: string) => {
      if (mates.length) acts.push({ label: `waits for ${other}`, dur: 0, waitReason: 'in the way', until: () => this.rsRoomHere(r, mates) });
      acts.push({ label, dur: V(E.maneuverSeconds) * this.rsSpread(), onStart: () => { r.work = true; r.faceStack = label === 'approach stack'; } });
    };
    return { acts, travel, lift, maneuver, E };
  }

  /** Choose a stack in the zone for a box: avoid burying boxes due out, keep near, prefer lower stacks. */
  chooseStack(this: Sim, r: RS, nearX: number, exclude: { bay: number; row: number } | null, incoming: Container): { bay: number; row: number } {
    let best: { bay: number; row: number; score: number } | null = null;
    // YARD_RULES Q5: a box due soon (due.ts) is not buried by one that isn't (weight INVENTED, A-044).
    const loads = nextLoads(this);
    const inSoon = dueOut(this, incoming, loads).k;
    const shield = inSoon !== 'soon' && inSoon !== 'now';
    const busy = this.rsMates(r).length ? this.rsBusyStacks(r) : null;
    for (const bay of this.yard.baysInZone(r.zone)) for (let row = 0; row < this.yard.g.rows; row++) {
      if (exclude && exclude.bay === bay && exclude.row === row) continue;
      if (busy?.has(`${bay},${row}`)) continue; // #88: never onto a stack the other machine is working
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
