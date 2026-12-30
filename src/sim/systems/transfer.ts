/** Yard transfer points: load box choice (YARD_RULES §P), drop stands, the yard queue and tractor hand-overs. Methods of Sim (src/sim/sim.ts), moved here unchanged; installed on Sim.prototype. */
import { Vehicle } from '../traffic';
import { boxFeet } from '../vessel';
import type { Container, Tractor, WI } from '../types';
import { TRUCK_ID0 } from '../landside';
import { YARD_QUEUE_CAP, REHANDLE_M } from './constants';
import type { Crane, Sim } from '../sim';

export class TransferSystem {
  /** A yard box that fits this load job (same ship, weight class and size) and is not given to another job. Buried boxes count. */
  fitsLoad(this: Sim, c: Container, wi: WI): boolean {
    return c.outCall === wi.call && c.boundWi === -1 && c.wclass === wi.category && c.loc.k === 'yard' && boxFeet(c.iso) === this.calls[wi.call].bays[wi.bay].size;
  }

  /**
   * Why a crane waiting on its next load is waiting on the yard (TR3, YARD_RULES Y4.3 / Q7), or null if it isn't:
   * 'noBox': no tractor has the job, and no fitting box in the yard is free for it (P2);
   * 'noTP': its tractor is in the yard queue or the holding area, waiting for a transfer point (P4, P5);
   * 'handover': its tractor is at the transfer point, waiting for the reach stacker to hand the box over.
   * Null when the wait is for a tractor (none free, or one still driving), or the next job isn't a load.
   */
  loadWait(this: Sim, cr: Crane): 'noTP' | 'noBox' | 'handover' | null {
    if (cr.wi < 0) return null;
    const wi = this.wis[cr.wi];
    if (wi.kind !== 'LOAD' || wi.status === 'DONE') return null;
    const t = this.tractors.find((x) => x.wi === wi.id);
    if (!t) return this.boxesUnclaimed(wi) > 0 ? null : 'noBox';
    if (t.load) return null;
    if (t.leg === 'atPickup') return 'handover';
    if (t.leg === 'inQueue' || t.leg === 'inPool' || t.leg === 'toQueue' || (t.leg === 'toPool' && this.boxless(t))) return 'noTP';
    return null;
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

  /**
   * Hand out freed transfer points. Load pickups first (P5, allocateBoxless), then queued drops, strictly first come,
   * first served (Y4.2; Q4: following the crane order instead was tried and was no better, docs/plans/done/YARD_Q1B_TEST.md).
   */
  serveYardQueue(this: Sim): void {
    this.allocateBoxless();
    for (const t of this.yardQueue.map((id) => this.tractors[id]).filter((x) => !this.boxless(x))) {
      // On its way into a buffer bay with space already held ahead: it parks first, then goes on (and those behind wait).
      if (t.leg === 'toQueue' && !this.traffic.canReroute(t.veh)) break;
      if (!this.bookDropStand(t)) break;
      this.yardQueue.splice(this.yardQueue.indexOf(t.id), 1);
      if (t.leg === 'toQueue' || t.leg === 'inQueue') {
        const st = this.layout.net.stands[t.stand];
        if (t.wi >= 0) this.wis[t.wi].to = `TP ${st.name}`;
        this.routeTo(t, st.link, st.stopS);
        this.setLeg(t, 'toDrop');
      }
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
        // A transfer point can be booked for a tractor still in holding, so the feed is timed from arrival (the reach
        // stacker's hand-over is what limits a zone; the drive is already in the crane's own cycle; FC4).
        if (this.loadBooked[t.stand] !== undefined) this.loadBooked[t.stand] = this.t;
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

  // ----- Loads: "get a box" (YARD_RULES §P, frozen 2026-12-20). A load job goes out with no box; the tractor gets its
  // box and transfer point together once it is in the yard.

  /** An empty tractor with a load job and no transfer point yet (on its way, queued, or in the holding area). */
  yardWaiting(this: Sim, t: Tractor): boolean {
    if (t.wi < 0 || t.load || this.wis[t.wi].kind !== 'LOAD') return false;
    return t.leg === 'toYard' || t.leg === 'toQueue' || t.leg === 'inQueue' || t.leg === 'toPool' || t.leg === 'inPool';
  }

  /**
   * #107 'ship first': ship tractors that will want a yard transfer point soon and have none: empty load tractors on
   * their way or waiting (yardWaiting), laden ones in the yard queue, and discharge tractors under the crane (the box
   * lands on them next). Trucks in the holding area wait while these would take every free TP.
   */
  tractorsWantingTp(this: Sim): number {
    let n = 0;
    for (const t of this.tractors) {
      if (t.stand >= 0 && this.layout.net.stands[t.stand].kind === 'yard') continue;
      if (this.yardWaiting(t) || this.yardQueue.includes(t.id)) { n++; continue; }
      if (t.leg === 'atCrane' && t.wi >= 0 && this.wis[t.wi].kind === 'DSCH') n++;
    }
    return n;
  }
  freeYardTps(this: Sim): number { return this.layout.net.stands.filter((s) => s.kind === 'yard' && this.standFree(s.id)).length; }
  /** #107: a truck in the holding area waits for the ship now (rule 'ship', not called forward). */
  heldForShip(this: Sim): boolean { return this.truckRule === 'ship' && this.freeYardTps() <= this.tractorsWantingTp(); }

  /** A load tractor with no box yet (P1). */
  boxless(this: Sim, t: Tractor): boolean { return this.yardWaiting(t) && this.wis[t.wi].container === null; }

  /** P2: fitting boxes in the yard not yet bound, less the tractors already sent for that kind of box. */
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

  /**
   * P3: the best transfer point and fitting box together, among the given free stands. One score, lowest wins: boxes on
   * top × REHANDLE_M (#109: a rehandle's time as laden carry, ~370 m), plus the reach stacker's carry from the stack to that stand (m), plus vehicles at that zone's stands × 30.
   */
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
        const score = blockers * REHANDLE_M + Math.abs(st.x - bx) + this.rsBacklog(zone) * 30;
        if (!best || score < best.score || (score === best.score && (c.id < best.box || (c.id === best.box && id < best.stand)))) best = { box: c.id, stand: id, score };
      }
    }
    return best ? { box: best.box, stand: best.stand } : null;
  }

  /** P3: free transfer points this tractor can reach without going round the loop (all of them from the queue's entry). */
  reachableTps(this: Sim, t: Tractor, atQueue: boolean): number[] {
    const net = this.layout.net, cell = this.layout.bufferBox, cur = this.traffic.currentLink(t.veh);
    return net.stands.filter((s) => s.kind === 'yard' && this.standFree(s.id) && (atQueue || (() => {
      if (cur === s.link) return true;
      const p = net.pathTo(net.links[cur].to, s.link);
      return !!p && !p.some((l) => net.links[l].cells.some((c) => c.cell === cell));
    })())).map((s) => s.id);
  }

  /** How soon the tractor's crane needs its job (lower: sooner): the reach stacker's own key (Y2.2). */
  urgency(this: Sim, t: Tractor): number { const w = this.wis[t.wi]; return w.order - this.cranes[w.crane].releasedThrough; }

  /**
   * P5: free transfer points go to the boxless load tractors their cranes need soonest, queued or in holding; on a tie, the
   * one waiting longest (#58). One that can't be served keeps every zone holding a box for it from those behind it, so a
   * crane's next box is never overtaken by a later one. The queue is a place to wait, not the order of service.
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

  /** Book the transfer point, bind the box, go (P3). */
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

  /** P5: a boxless load tractor ahead of this one (queued or in holding) has a box in this zone: leave its stands to it. */
  zoneOwed(this: Sim, t: Tractor, zone: number): boolean {
    const u = this.urgency(t);
    const since = this.yardSince[t.id] ?? this.t;
    return this.tractors.some((o) => o !== t && this.boxless(o) && o.leg !== 'toYard' && (this.urgency(o) < u || (this.urgency(o) === u && (this.yardSince[o.id] ?? 0) < since))
      && [...this.containers.values()].some((c) => this.fitsLoad(c, this.wis[o.wi]) && this.yard.zoneOfBay((c.loc as { bay: number }).bay) === zone));
  }

  /** Bind the chosen box to the tractor's job: booked from now until it is loaded (Y1.4). */
  bindBox(this: Sim, t: Tractor, id: string): void {
    const w = this.wis[t.wi], box = this.containers.get(id)!, l = box.loc as { bay: number; row: number; tier: number };
    box.boundWi = w.id;
    w.container = id;
    w.from = this.yard.pos(l.bay, l.row, l.tier);
  }

  /** Does the tractor's route pass the yard queue's entry (where it decides)? */
  passesYardQueue(this: Sim, t: Tractor): boolean {
    const net = this.layout.net, cell = this.layout.bufferBox;
    return t.veh.route.some((l) => net.links[l].cells.some((c) => c.cell === cell));
  }

  /** Send an empty load tractor to the yard (the last transfer point, so the route passes the queue's entry); it decides there. */
  sendToYard(this: Sim, t: Tractor): void {
    this.yardSince[t.id] ??= this.t;
    this.leaveStand(t);
    t.decided = -1;
    const tps = this.layout.net.stands.filter((s) => s.kind === 'yard');
    this.routeTo(t, tps[tps.length - 1].link, 0);
    this.setLeg(t, 'toYard');
    // Already past the yard queue (on the yard road): decide now, among the transfer points ahead.
    if (!this.passesYardQueue(t)) this.yardArrive(t, false);
  }

  /**
   * A load tractor at the yard queue's entry (or deciding where it is): a box and transfer point unless one its crane, or
   * another, needs sooner is owed that zone (P5); else a queue bay; else round to the holding area (P4). It never stops on
   * the road (polish bar: no jams).
   */
  yardArrive(this: Sim, t: Tractor, atQueue: boolean): void {
    const tps = this.reachableTps(t, atQueue).filter((id) => !this.zoneOwed(t, this.layout.net.stands[id].zone!));
    const opt = this.chooseTpBox(this.wis[t.wi], tps);
    if (opt) { this.takeTpBox(t, opt); return; }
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

  /** P4: load tractors waiting in the holding area set off again once the yard queue has room (a free stand is handed out by allocateBoxless). */
  relaunchYardWaiters(this: Sim): void {
    for (const t of this.tractors) {
      if (t.leg !== 'inPool' || !this.boxless(t)) continue;
      if (this.yardQueue.length < YARD_QUEUE_CAP && this.layout.bufferStands.some((id) => this.standFree(id))) this.sendToYard(t);
    }
  }
}
