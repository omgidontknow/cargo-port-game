/** Yard transfer points: load box choice, drop stands, the yard queue and tractor hand-overs. Methods of Sim (src/sim/sim.ts), moved here unchanged; installed on Sim.prototype. */
import { Vehicle } from '../traffic';
import { boxFeet } from '../vessel';
import type { Container, Tractor, WI } from '../types';
import { TRUCK_ID0 } from '../landside';
import { YARD_QUEUE_CAP } from './constants';
import type { Crane, Sim } from '../sim';

export class TransferSystem {
  /** A yard box that fits this load job (same ship, weight class and size) and is not given to another job. Buried boxes count. */
  fitsLoad(this: Sim, c: Container, wi: WI): boolean {
    return c.outCall === wi.call && c.boundWi === -1 && c.wclass === wi.category && c.loc.k === 'yard' && boxFeet(c.iso) === this.calls[wi.call].bays[wi.bay].size;
  }

  chooseLoadBox(this: Sim, wi: WI): { box: string; stand: number } | null {
    let best: { box: string; stand: number; score: number } | null = null;
    for (const c of this.containers.values()) {
      if (!this.fitsLoad(c, wi) || c.loc.k !== 'yard') continue;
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

  /**
   * Why a crane waiting for a tractor has none on its way (TR3): its next job is a load and no box can be handed out yet.
   * 'noTP': fitting boxes are in the yard but every transfer point in their areas is taken. 'noBox': no fitting box is in the yard.
   * Null when a tractor already has the job, or the job could be handed out (the wait is then for a free tractor).
   */
  loadWait(this: Sim, cr: Crane): 'noTP' | 'noBox' | null {
    if (cr.wi < 0) return null;
    const wi = this.wis[cr.wi];
    if (wi.kind !== 'LOAD' || wi.status === 'DONE' || this.tractors.some((t) => t.wi === wi.id) || this.chooseLoadBox(wi)) return null;
    for (const c of this.containers.values()) if (this.fitsLoad(c, wi)) return 'noTP';
    return 'noBox';
  }

  rsBacklog(this: Sim, zone: number): number {
    let n = 0;
    for (const t of this.tractors) if (t.stand >= 0) { const st = this.layout.net.stands[t.stand]; if (st.kind === 'yard' && st.zone === zone) n++; }
    if (this.landside) for (const k of this.landside.trucks) if (k.stand >= 0) { const st = this.layout.net.stands[k.stand]; if (st.kind === 'yard' && st.zone === zone) n++; }
    return n;
  }

  /**
   * Somewhere for a discharged box to go, asked as the crane is about to land it: a free transfer point, or else a place
   * in the yard queue. With others already queued, the tractor queues behind them (first come, first served).
   */
  dropSlot(this: Sim, t: Tractor): boolean {
    if (t.stand >= 0 && this.layout.net.stands[t.stand].kind === 'yard') return true;
    if (this.yardQueue.includes(t.id)) return true;
    if (!this.yardQueue.some((id) => !!this.tractors[id].load) && this.bookDropStand(t)) return true;
    if (this.yardQueue.length >= YARD_QUEUE_CAP) return false;
    const q = this.layout.bufferStands.find((id) => this.standFree(id));
    if (q === undefined) return false;
    this.leaveStand(t);
    this.bookStand(t, q);
    this.yardQueue.push(t.id);
    return true;
  }

  /** The head of the yard queue takes the first transfer point that frees (the queue is served before new pickups). */
  serveYardQueue(this: Sim): void {
    if (this.tpOnArrival && this.getABox) this.allocateBoxless();
    // Laden tractors (drops) strictly first come, first served; empty ones for a load (TP_ON_ARRIVAL) first come, first
    // served per zone, each taking a free transfer point of its box's zone. Neither waits behind the other kind.
    let dropsBlocked = false;
    const zonesBlocked = new Set<number>();
    for (let i = 0; i < this.yardQueue.length;) {
      const t = this.tractors[this.yardQueue[i]];
      // On its way into a buffer bay with space already held ahead: it parks first, then goes on.
      const moving = t.leg === 'toQueue' && !this.traffic.canReroute(t.veh);
      if (t.load || t.wi < 0 || this.wis[t.wi].kind !== 'LOAD') {
        if (dropsBlocked || moving || !this.bookDropStand(t)) { dropsBlocked = true; i++; continue; }
        this.yardQueue.splice(i, 1);
        if (t.leg === 'toQueue' || t.leg === 'inQueue') {
          const st = this.layout.net.stands[t.stand];
          if (t.wi >= 0) this.wis[t.wi].to = `TP ${st.name}`;
          this.routeTo(t, st.link, st.stopS);
          this.setLeg(t, 'toDrop');
        }
        continue;
      }
      if (this.boxless(t)) { i++; continue; } // GET_A_BOX: allocateBoxless serves these
      const zone = this.pickupZone(t);
      const st = zonesBlocked.has(zone) || moving ? -1 : this.zoneTp(zone, this.pickupX(t), true);
      if (st < 0) { zonesBlocked.add(zone); i++; continue; }
      this.yardQueue.splice(i, 1);
      this.leaveStand(t);
      this.bookStand(t, st);
      this.loadBooked[st] = this.t;
      this.reboxFor(t, st);
      const s = this.layout.net.stands[st];
      this.routeTo(t, s.link, s.stopS);
      this.setLeg(t, 'toPickup');
    }
  }

  /** Book a yard transfer point for a discharged box (at the moment the crane is about to land it). */
  bookDropStand(this: Sim, t: Tractor): boolean {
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

  pendingInbound(this: Sim, zone: number): number {
    let n = 0;
    for (const t of this.tractors) if (t.load && t.stand >= 0) { const st = this.layout.net.stands[t.stand]; if (st.kind === 'yard' && st.zone === zone && this.containers.get(t.load)?.loc.k === 'tractor' && (t.leg === 'toDrop' || t.leg === 'atDrop')) n++; }
    for (const r of this.rs) if (r.zone === zone && r.load && r.job?.kind === 'DROP') n++;
    if (this.landside) for (const k of this.landside.trucks) if (k.kind === 'DROP' && k.load && k.stand >= 0) { const st = this.layout.net.stands[k.stand]; if (st.kind === 'yard' && st.zone === zone) n++; }
    return n;
  }

  tractorLeavesCraneLaden(this: Sim, t: Tractor, wi: WI): void {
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

  tractorFreedAtCrane(this: Sim, t: Tractor, _wi: WI): void {
    this.released(t);
    this.setLeg(t, 'idle');
  }

  tractorArrivals(this: Sim, t: Tractor): void {
    const v = t.veh;
    if (!this.traffic.atStop(v)) { t.waitReason = v.blockedBy ? (t.leg === 'toQueue' ? 'in the yard queue' : this.describeBlock(v)) : null; return; }
    t.waitReason = null;
    switch (t.leg) {
      case 'toPool': this.setLeg(t, 'inPool'); break;
      case 'toPickup':
        // GET_A_BOX: a transfer point can be booked for a tractor still in holding, so the feed is timed from arrival
        // (the reach stacker's hand-over is what limits a zone; the drive is already in the crane's own cycle).
        if (this.tpOnArrival && this.getABox && this.loadBooked[t.stand] !== undefined) this.loadBooked[t.stand] = this.t;
        this.setLeg(t, 'atPickup'); break;
      case 'toDrop': this.setLeg(t, 'atDrop'); break;
      case 'toQueue': this.setLeg(t, 'inQueue'); break;
      case 'toYard': this.yardArrive(t, false); break; // a safety net: it decides at the yard queue's entry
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

  describeBlock(this: Sim, v: Vehicle): string {
    const b = v.blockedBy ?? '';
    if (b.startsWith('release')) return 'waiting for its turn at the crane';
    return 'in traffic';
  }

  // traffic hooks
  tractorOf(this: Sim, v: Vehicle): Tractor { return this.tractors[v.id]; }

  beforeBox(this: Sim, v: Vehicle, cell: number): boolean {
    if (v.id < TRUCK_ID0 && cell === this.layout.bufferBox) {
      const t = this.tractorOf(v);
      if (t.leg === 'toYard') { this.yardArrive(t, true); return true; }
      return false;
    }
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

  mayEnterBox(this: Sim, v: Vehicle, _cell: number): true | string {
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

  onBoxAcquired(this: Sim, v: Vehicle, cell: number): void {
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

  // ----- Yard rules Q1 option B (TP_ON_ARRIVAL, BACKLOG #53): a load's transfer point is taken at the yard queue

  /** The zone a load tractor's box is in (its job's box, booked at dispatch). */
  pickupZone(this: Sim, t: Tractor): number {
    const c = t.wi >= 0 ? this.containers.get(this.wis[t.wi].container ?? '') : undefined;
    if (!c) return -1;
    // While a reach stacker moves it aside (it sat on another box being dug out) it stays in its zone.
    return c.loc.k === 'yard' ? this.yard.zoneOfBay(c.loc.bay) : this.pickZone[t.id] ?? -1;
  }

  /** Along-yard position of a load tractor's box (its zone's first transfer point while it is being moved). */
  pickupX(this: Sim, t: Tractor): number {
    const c = this.containers.get(this.wis[t.wi].container ?? '');
    if (c && c.loc.k === 'yard') return this.yard.bayX(c.loc.bay);
    const z = this.pickupZone(t), s = this.layout.net.stands.find((x) => x.kind === 'yard' && x.zone === z);
    return s ? s.x : 0;
  }

  /** Nearest transfer point of a zone to the box's stack (free ones only, or any). */
  zoneTp(this: Sim, zone: number, bx: number, freeOnly: boolean): number {
    let best = -1, bd = Infinity;
    for (const s of this.layout.net.stands) if (s.kind === 'yard' && s.zone === zone && (!freeOnly || this.standFree(s.id)) && Math.abs(s.x - bx) < bd) { bd = Math.abs(s.x - bx); best = s.id; }
    return best;
  }

  /** Load tractors heading for a zone that has no transfer point yet (on the way, queued, or in the holding area). */
  zoneHeading(this: Sim, zone: number): number {
    let n = 0;
    for (const t of this.tractors) if (this.yardWaiting(t) && this.pickupZone(t) === zone) n++;
    return n;
  }

  /** An empty tractor with a load job and no transfer point yet. */
  yardWaiting(this: Sim, t: Tractor): boolean {
    if (t.wi < 0 || t.load || this.wis[t.wi].kind !== 'LOAD') return false;
    return t.leg === 'toYard' || t.leg === 'toQueue' || t.leg === 'inQueue' || t.leg === 'toPool' || t.leg === 'inPool';
  }

  /**
   * The box for a load job, chosen as Y1.3 does, but any of its zone's transfer points counts, free or not: the tractor
   * takes one when it gets there. The busy term counts the zone's booked stands and the tractors already heading there.
   */
  chooseLoadBoxB(this: Sim, wi: WI): { box: string; stand: number; zone: number } | null {
    let best: { box: string; stand: number; zone: number; score: number } | null = null;
    const busy = new Map<number, number>();
    for (const c of this.containers.values()) {
      if (!this.fitsLoad(c, wi) || c.loc.k !== 'yard') continue;
      const zone = this.yard.zoneOfBay(c.loc.bay);
      const bx = this.yard.bayX(c.loc.bay);
      const st = this.zoneTp(zone, bx, false);
      if (st < 0) continue;
      if (!busy.has(zone)) busy.set(zone, this.rsBacklog(zone) + this.zoneHeading(zone));
      const blockers = this.yard.stacks[c.loc.bay][c.loc.row].length - 1 - c.loc.tier;
      const score = blockers * 100 + Math.abs(this.layout.net.stands[st].x - bx) + busy.get(zone)! * 30;
      if (!best || score < best.score || (score === best.score && c.id < best.box)) best = { box: c.id, stand: st, zone, score };
    }
    return best ? { box: best.box, stand: best.stand, zone: best.zone } : null;
  }

  /** GET_A_BOX: a load tractor with no box yet. */
  boxless(this: Sim, t: Tractor): boolean { return this.yardWaiting(t) && this.wis[t.wi].container === null; }

  /** GET_A_BOX: fitting boxes in the yard not yet bound, less the tractors already sent for that kind of box. */
  boxesUnclaimed(this: Sim, wi: WI): number {
    let n = 0;
    for (const c of this.containers.values()) if (this.fitsLoad(c, wi)) n++;
    const size = this.calls[wi.call].bays[wi.bay].size;
    for (const t of this.tractors) {
      if (!this.boxless(t)) continue;
      const w = this.wis[t.wi];
      if (w.call === wi.call && w.category === wi.category && this.calls[w.call].bays[w.bay].size === size) n--;
    }
    return n;
  }

  /** GET_A_BOX: the best transfer point and fitting box together, among the given free stands (Y1.3's scoring). */
  chooseTpBox(this: Sim, wi: WI, stands: number[]): { box: string; stand: number } | null {
    let best: { box: string; stand: number; score: number } | null = null;
    const net = this.layout.net;
    for (const c of this.containers.values()) {
      if (!this.fitsLoad(c, wi)) continue;
      const l = c.loc as { bay: number; row: number; tier: number };
      const zone = this.yard.zoneOfBay(l.bay), bx = this.yard.bayX(l.bay);
      const blockers = this.yard.stacks[l.bay][l.row].length - 1 - l.tier;
      for (const id of stands) {
        const st = net.stands[id];
        if (st.zone !== zone) continue;
        const score = blockers * 100 + Math.abs(st.x - bx) + this.rsBacklog(zone) * 30;
        if (!best || score < best.score || (score === best.score && (c.id < best.box || (c.id === best.box && id < best.stand)))) best = { box: c.id, stand: id, score };
      }
    }
    return best ? { box: best.box, stand: best.stand } : null;
  }

  /** GET_A_BOX: free transfer points this tractor can reach without going round the loop (all of them at the queue). */
  reachableTps(this: Sim, t: Tractor, atQueue: boolean): number[] {
    const net = this.layout.net, cell = this.layout.bufferBox, cur = this.traffic.currentLink(t.veh);
    return net.stands.filter((s) => s.kind === 'yard' && this.standFree(s.id) && (atQueue || (() => {
      if (cur === s.link) return true;
      const p = net.pathTo(net.links[cur].to, s.link);
      return !!p && !p.some((l) => net.links[l].cells.some((c) => c.cell === cell));
    })())).map((s) => s.id);
  }

  /** How soon the tractor's crane needs its job (lower: sooner), as the reach stacker ranks clients. */
  urgency(this: Sim, t: Tractor): number { const w = this.wis[t.wi]; return w.order - this.cranes[w.crane].releasedThrough; }

  /**
   * GET_A_BOX: free transfer points go to the boxless load tractors their cranes need soonest, queued or in holding. One
   * that can't be served keeps every zone holding a box for it from those behind it (so the crane's next box is never
   * overtaken by a later one: the queue is a place to wait, not the order of service).
   */
  allocateBoxless(this: Sim): void {
    const waiting = this.tractors.filter((t) => this.boxless(t) && (t.leg === 'inQueue' || t.leg === 'inPool' || (t.leg === 'toQueue' && this.traffic.canReroute(t.veh))))
      .sort((a, b) => this.urgency(a) - this.urgency(b) || (this.yardSince[a.id] ?? 0) - (this.yardSince[b.id] ?? 0) || a.id - b.id);
    const blocked = new Set<number>();
    for (const t of waiting) {
      const w = this.wis[t.wi];
      const free = this.layout.net.stands.filter((s) => s.kind === 'yard' && this.standFree(s.id) && !blocked.has(s.zone!)).map((s) => s.id);
      const opt = this.chooseTpBox(w, free);
      if (!opt) { for (const c of this.containers.values()) if (this.fitsLoad(c, w)) blocked.add(this.yard.zoneOfBay((c.loc as { bay: number }).bay)); continue; }
      const qi = this.yardQueue.indexOf(t.id);
      if (qi >= 0) this.yardQueue.splice(qi, 1);
      this.takeTpBox(t, opt);
    }
  }

  /** GET_A_BOX: book the transfer point, bind the box, go. */
  takeTpBox(this: Sim, t: Tractor, opt: { box: string; stand: number }): void {
    this.leaveStand(t);
    this.bookStand(t, opt.stand);
    this.loadBooked[opt.stand] = this.t;
    this.bindBox(t, opt.box);
    delete this.yardSince[t.id];
    const s = this.layout.net.stands[opt.stand];
    t.decided = -1;
    this.routeTo(t, s.link, s.stopS);
    this.setLeg(t, 'toPickup');
  }

  /** A more urgent boxless load tractor (queued or in holding) has a box in this zone: leave its transfer points to it. */
  zoneOwed(this: Sim, t: Tractor, zone: number): boolean {
    const u = this.urgency(t);
    const since = this.yardSince[t.id] ?? this.t;
    return this.tractors.some((o) => o !== t && this.boxless(o) && o.leg !== 'toYard' && (this.urgency(o) < u || (this.urgency(o) === u && (this.yardSince[o.id] ?? 0) < since))
      && [...this.containers.values()].some((c) => this.fitsLoad(c, this.wis[o.wi]) && this.yard.zoneOfBay((c.loc as { bay: number }).bay) === zone));
  }

  /** GET_A_BOX: bind the chosen box to the tractor's job. */
  bindBox(this: Sim, t: Tractor, id: string): void {
    const w = this.wis[t.wi], box = this.containers.get(id)!, l = box.loc as { bay: number; row: number; tier: number };
    box.boundWi = w.id;
    w.container = id;
    w.from = this.yard.pos(l.bay, l.row, l.tier);
  }

  /**
   * TP_ON_ARRIVAL: the tractor has just taken transfer point `st`. Its box was chosen at dispatch for the zone's nearest TP;
   * if a fitting box in the same zone suits this TP better, swap to it (the RS carries less). Not once the box is moving.
   */
  reboxFor(this: Sim, t: Tractor, st: number): void {
    if (!this.reboxOnArrival || t.wi < 0) return;
    const w = this.wis[t.wi], cur = this.containers.get(w.container ?? '');
    if (!cur || cur.loc.k !== 'yard') return;
    const zone = this.yard.zoneOfBay(cur.loc.bay), sx = this.layout.net.stands[st].x;
    if (this.rs.some((r) => r.zone === zone && r.load === cur.id)) return;
    const score = (c: Container) => {
      const l = c.loc as { bay: number; row: number; tier: number };
      return (this.yard.stacks[l.bay][l.row].length - 1 - l.tier) * 100 + Math.abs(sx - this.yard.bayX(l.bay));
    };
    let best = cur, bs = score(cur);
    for (const c of this.containers.values()) {
      if (!this.fitsLoad(c, w) || this.yard.zoneOfBay((c.loc as { bay: number }).bay) !== zone) continue;
      const v = score(c);
      if (v < bs || (v === bs && c.id < best.id)) { best = c; bs = v; }
    }
    if (best === cur) return;
    cur.boundWi = -1;
    best.boundWi = w.id;
    w.container = best.id;
    const l = best.loc as { bay: number; row: number; tier: number };
    w.from = this.yard.pos(l.bay, l.row, l.tier);
  }

  /** Does the tractor's route pass the yard queue's entry (where it decides)? */
  passesYardQueue(this: Sim, t: Tractor): boolean {
    const net = this.layout.net, cell = this.layout.bufferBox;
    return t.veh.route.some((l) => net.links[l].cells.some((c) => c.cell === cell));
  }

  /** Send an empty load tractor towards its box's zone; it takes a transfer point at the yard queue (yardArrive). */
  sendToYard(this: Sim, t: Tractor): void {
    if (this.boxless(t) || (t.wi >= 0 && this.getABox && this.wis[t.wi].container === null)) {
      // GET_A_BOX: head for the yard (the last transfer point, so the route passes the queue's entry) and decide there.
      this.yardSince[t.id] ??= this.t;
      this.leaveStand(t);
      t.decided = -1;
      const tps = this.layout.net.stands.filter((s) => s.kind === 'yard');
      this.routeTo(t, tps[tps.length - 1].link, 0);
      this.setLeg(t, 'toYard');
      if (!this.passesYardQueue(t)) this.yardArrive(t, false);
      return;
    }
    const zone = this.pickupZone(t), bx = this.pickupX(t);
    this.pickZone[t.id] = zone;
    this.leaveStand(t);
    t.decided = -1;
    this.routeTo(t, this.layout.net.stands[this.zoneTp(zone, bx, false)].link, 0);
    this.setLeg(t, 'toYard');
    // Already past the yard queue (on the yard road, just downstream of its zone): decide now.
    if (!this.passesYardQueue(t)) this.yardArrive(t, false);
  }

  /**
   * A load tractor at the yard queue's entry (or deciding where it is): a free transfer point of its box's zone, else a
   * queue bay, else round to the holding area. It never stops on the road (polish bar: no jams).
   */
  yardArrive(this: Sim, t: Tractor, atQueue: boolean): void {
    if (this.boxless(t)) {
      // GET_A_BOX: box and transfer point together, unless one its crane (or another) needs sooner is owed that zone.
      const tps = this.reachableTps(t, atQueue).filter((id) => !this.zoneOwed(t, this.layout.net.stands[id].zone!));
      const opt = this.chooseTpBox(this.wis[t.wi], tps);
      if (opt) { this.takeTpBox(t, opt); return; }
    } else {
    const zone = this.pickupZone(t), bx = this.pickupX(t);
    const st = this.zoneTp(zone, bx, true);
    // Queued pickups for the same zone go first (first come, first served per zone).
    const ahead = this.yardQueue.some((id) => { const q = this.tractors[id]; return !q.load && this.pickupZone(q) === zone; });
    if (st >= 0 && !ahead) {
      this.leaveStand(t);
      this.bookStand(t, st);
      this.loadBooked[st] = this.t;
      this.reboxFor(t, st);
      const s = this.layout.net.stands[st];
      this.routeTo(t, s.link, s.stopS);
      this.setLeg(t, 'toPickup');
      return;
    }
    }
    const q = atQueue && this.yardQueue.length < YARD_QUEUE_CAP ? this.layout.bufferStands.find((id) => this.standFree(id)) : undefined;
    if (q !== undefined) {
      this.leaveStand(t);
      this.bookStand(t, q);
      this.yardQueue.push(t.id);
      const s = this.layout.net.stands[q];
      this.routeTo(t, s.link, s.stopS);
      this.setLeg(t, 'toQueue');
      return;
    }
    const p = this.layout.net.stands.find((s) => s.kind === 'pool' && this.standFree(s.id));
    if (!p) throw new Error('holding area full');
    this.leaveStand(t);
    this.bookStand(t, p.id);
    this.routeTo(t, p.link, p.stopS);
    this.setLeg(t, 'toPool');
  }

  /** Load tractors waiting in the holding area: set off again once their zone or the yard queue has room. */
  relaunchYardWaiters(this: Sim): void {
    for (const t of this.tractors) {
      if (t.leg !== 'inPool' || !this.yardWaiting(t)) continue;
      if (this.boxless(t)) {
        const room = this.yardQueue.length < YARD_QUEUE_CAP && this.layout.bufferStands.some((id) => this.standFree(id));
        if (room) this.sendToYard(t); // a free transfer point is handed out by allocateBoxless, holding included
        continue;
      }
      const zone = this.pickupZone(t);
      const room = this.yardQueue.length < YARD_QUEUE_CAP && this.layout.bufferStands.some((id) => this.standFree(id));
      const tp = this.layout.net.stands.some((s) => s.kind === 'yard' && s.zone === zone && this.standFree(s.id));
      if (room || tp) this.sendToYard(t);
    }
  }
}
