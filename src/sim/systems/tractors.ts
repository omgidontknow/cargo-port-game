/** Tractors: routing and stands, dispatch, release order, the tractor cap and hand-backs (rail rework R6). Methods of Sim (src/sim/sim.ts), moved here unchanged; installed on Sim.prototype. */
import EQ from '../../data/equipment.json';
import type { Tractor, TractorLeg, WI } from '../types';
import { V, ewma, RELEASED, LONG_WAIT_TRIPS, FAVOUR_WEIGHT, distribute, LASH_LEAD } from './constants';
import type { Sim, Crane } from '../sim';

export class TractorSystem {
  // ---------------------------------------------------------------- tractors & dispatch
  setLeg(this: Sim, t: Tractor, leg: TractorLeg): void { t.leg = leg; t.legSince = this.t; }

  craneStopS(this: Sim, wi: WI): number {
    const call = this.calls[wi.call];
    const bx = call.berthX + call.bays[wi.bay].dx;
    return bx - this.layout.serviceStartX + V(EQ.tractor.length) / 2;
  }

  routeTo(this: Sim, t: Tractor, link: number, stopOnLink: number, allowSameLink = true): void {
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

  leaveStand(this: Sim, t: Tractor): void {
    if (t.stand >= 0) { this.leaving.push({ stand: t.stand, veh: t.veh.id }); t.stand = -1; }
  }

  /** A vehicle is leaving a stand: the booking is released once its body has left the stand. */
  vacateStand(this: Sim, standId: number, vehId: number): void { this.leaving.push({ stand: standId, veh: vehId }); }

  unbookLeftStands(this: Sim): void {
    const net = this.layout.net;
    this.leaving = this.leaving.filter(({ stand, veh }) => {
      const st = net.stands[stand];
      const cell = net.cells[net.links[st.link].cells[0].cell];
      if (cell.owner === veh) return true;
      if (st.bookedBy === veh) {
        st.bookedBy = -1;
        const since = this.loadBooked[stand];
        if (since !== undefined) { delete this.loadBooked[stand]; this.observeFeed(this.t - since); }
      }
      return false;
    });
  }

  bookStand(this: Sim, t: Tractor, standId: number): void {
    const st = this.layout.net.stands[standId];
    if (st.bookedBy !== -1 && st.bookedBy !== t.id) throw new Error(`stand ${st.name} double-booked`);
    st.bookedBy = t.id;
    t.stand = standId;
  }

  standFree(this: Sim, standId: number): boolean {
    const st = this.layout.net.stands[standId];
    return st.bookedBy === -1 && !this.leaving.some((l) => l.stand === standId);
  }

  goToStand(this: Sim, t: Tractor, standId: number, leg: TractorLeg): void {
    const prev = t.stand;
    if (prev !== standId) this.leaveStand(t);
    this.bookStand(t, standId);
    const st = this.layout.net.stands[standId];
    this.routeTo(t, st.link, st.stopS);
    this.setLeg(t, leg);
  }

  goToPool(this: Sim, t: Tractor): void {
    const st = this.layout.net.stands.find((s) => s.kind === 'pool' && this.standFree(s.id));
    if (!st) throw new Error('no free pool stand (pool must have >= tractors stands)');
    this.released(t);
    this.goToStand(t, st.id, 'toPool');
  }

  goToCrane(this: Sim, t: Tractor, wi: WI): void {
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
  handBack(this: Sim, cr: Crane): void {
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

  /** Free for a new job (not one on its way to another berth's fleet: it joins that once this step is over, D5/E2). */
  isFree(this: Sim, t: Tractor): boolean { return t.wi === -1 && (t.leg === 'inPool' || t.leg === 'idle') && !(t.follow !== undefined && t.follow >= 0); }

  routeDistance(this: Sim, t: Tractor, link: number): number {
    const net = this.layout.net;
    const cur = this.traffic.currentLink(t.veh);
    const path = net.pathTo(net.links[cur].to, link);
    if (!path) return Infinity;
    return path.reduce((a, l) => a + net.links[l].line.length, 0);
  }

  dispatchTractors(this: Sim): void {
    this.serveYardQueue();
    // D3: each berth's fleet works its own berth's cranes; the yard queue is shared.
    const live = this.berths.filter((b) => b.cranes.length);
    for (const b of live) this.inBerth(b.id, () => this.dispatchStopped());
    this.relaunchYardWaiters();
    for (const b of live) this.inBerth(b.id, () => this.dispatchAssign());
  }

  /** The current berth: fixed tractors rebalanced; tractors for a stopped crane parked, handed back or held. */
  dispatchStopped(this: Sim): void {
    const multi = this.quayCranes.length > 1;
    if (multi && this.tractorMode === 'fixed') this.updateFixed();
    if (multi) for (const c of this.quayCranes) {
      if (!this.craneStopped(c)) continue;
      this.parkLoaded(c);
      if (this.expectedWait(c) > this.driveFromHolding(c)) this.handBack(c);
      this.releaseFront(c);
    }
  }

  /** The current berth: its cranes' next jobs to its free tractors. */
  dispatchAssign(this: Sim): void {
    const multi = this.quayCranes.length > 1;
    const skip = new Set<number>();
    // Strictly in each crane's order: never assign its WI k+1 before WI k (keeps its queue deadlock-free).
    for (let guard = 0; guard < 20; guard++) {
      const cr = multi ? this.pickCrane(skip) : this.quayCranes[0];
      const wi = cr ? this.nextUnassigned(cr) : null;
      if (!cr || !wi) break;
      const giveUp = () => { if (!multi) return true; skip.add(cr.id); return false; };
      const free = this.fleet.filter((t) => this.isFree(t) && (!multi || this.tractorMode !== 'fixed' || t.fixedTo === cr.id));
      if (!free.length) { if (giveUp()) break; continue; }
      if (wi.kind === 'LOAD') {
        // YARD_RULES §P "get a box": the job goes out with no box, only while a fitting box is not yet spoken for (P2).
        if (this.boxesUnclaimed(wi) <= 0) { if (giveUp()) break; continue; }
        const qLink = this.layout.net.stands[this.layout.bufferStands[0]].link;
        const atYard = (t: Tractor) => t.stand >= 0 && t.leg !== 'inPool' && this.layout.net.stands[t.stand].kind === 'yard';
        let best = free[0], bd = Infinity;
        for (const t of free) { const d = atYard(t) ? 0 : this.routeDistance(t, qLink); if (d < bd) { bd = d; best = t; } }
        this.assign(best, wi);
        if (atYard(best)) {
          // Already at a transfer point (it has just dropped there): its box comes from that zone if it can (P3).
          const here = best.stand, opt = this.chooseTpBox(wi, [here]);
          if (opt) { this.bindBox(best, opt.box); this.loadBooked[here] = this.t; this.setLeg(best, 'atPickup'); continue; }
        }
        this.sendToYard(best);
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
    for (const t of this.fleet) if (t.wi === -1 && t.leg === 'idle') this.goToPool(t);
  }

  /**
   * Can this crane take tractors now? Working the ship, not broken down (a breakdown still to come needs its current
   * move finished), and not stopped on the rail behind another crane: tractors sent there would only queue, and the
   * crane it waits for may be the one that needs them.
   */
  craneTakesTractors(this: Sim, cr: Crane): boolean {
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
  mayRelease(this: Sim, cr: Crane, wi: WI): boolean {
    if (this.cranes.length < 2) return true;
    if (this.craneStopped(cr) && this.expectedWait(cr) > this.driveFromHolding(cr)) return false;
    const out = this.tractors.filter((t) => t.wi >= 0 && (t.leg === 'toCrane' || t.leg === 'atCrane'))
      .map((t) => this.wis[t.wi]).filter((w) => w.crane === cr.id && w.order <= cr.releasedThrough)
      .sort((x, y) => x.order - y.order);
    if (out.length >= RELEASED) return false;
    return this.safeSpot(out, wi);
  }

  /** Room in the crane's lane for wi's tractor behind the ones released before it (queued nose to tail, by order). */
  safeSpot(this: Sim, ahead: WI[], wi: WI): boolean {
    const len = V(EQ.tractor.length), gap = V(EQ.tractor.gap);
    let rear = Infinity;
    for (const w of ahead) rear = Math.min(this.craneStopS(w), rear - gap) - len;
    const front = Math.min(this.craneStopS(wi), rear - gap);
    return front - len >= 0;
  }

  railHeld(this: Sim, cr: Crane): boolean {
    if (this.cranes.length < 2 || cr.railT === null) return false;
    const o = this.railOrders[cr.id];
    return !(cr.railMove?.kind === 'own' || cr.railMove?.kind === 'behind' || (!!o?.granted && !o.reason));
  }

  /** Broken down, or waiting its turn on the rail (several cranes). */
  craneStopped(this: Sim, cr: Crane): boolean { return this.cranes.length > 1 && (cr.downUntil >= 0 || this.railHeld(cr)); }

  /**
   * How long a stopped crane expects to wait, s (SIMPLIFIED, A-041): broken down, the engineer's estimate (not the
   * truth); on the rail, what is left of the position of the crane in its way at that crane's measured cycle, or that
   * crane's repair estimate. Not stopped: 0.
   */
  expectedWait(this: Sim, cr: Crane, depth = 0): number {
    if (cr.downUntil >= 0) return Math.max(0, cr.downGuess - this.t);
    if (!this.railHeld(cr)) return 0;
    const r = this.railOrders[cr.id]?.reason;
    if (!r || r.k === 'aside' || r.k === 'impossible') return 0;
    const b = this.cranes[r.by];
    if (b.downUntil >= 0) return Math.max(0, b.downGuess - this.t);
    if (!b.active) return Infinity;
    const own = this.posMovesLeft(b) * (this.cycleAvg[b.id] ?? this.cycleGuess());
    return own + (depth < 3 && this.railHeld(b) ? this.expectedWait(b, depth + 1) : 0);
  }

  /** Moves left in the bay position a crane is at (or going to). */
  posMovesLeft(this: Sim, cr: Crane): number {
    const call = this.callOf(cr);
    if (!call || cr.seqIdx >= cr.seq.length) return 0;
    const pos = call.bays[this.wis[cr.seq[cr.seqIdx]].bay].pos;
    let n = 0;
    for (let i = cr.seqIdx; i < cr.seq.length; i++) { const w = this.wis[cr.seq[i]]; if (call.bays[w.bay].pos !== pos) break; if (w.status !== 'DONE') n++; }
    return n;
  }

  /** Drive from the holding area to the crane, s (~5 m/s along the road, connector and lane). */
  driveFromHolding(this: Sim, cr: Crane): number {
    const pools = this.layout.net.stands.filter((s) => s.kind === 'pool');
    const px = pools.reduce((a, s) => a + s.x, 0) / Math.max(1, pools.length);
    return (Math.abs(px - this.layout.serviceStartX) + 60 + Math.max(0, cr.x - this.layout.serviceStartX)) / 5;
  }

  /** A crane's measured round trip, s. */
  roundTrip(this: Sim, cr: Crane): number { return this.tripAvg[cr.id] ?? this.tripGuess(cr); }

  /**
   * Park a loaded tractor (BACKLOG #45, owner 2026-12-18; INVENTED, A-042): a stopped crane expecting a long wait with a
   * loaded tractor (an export box for it) at the front of its queue sends every tractor out on the quay for it on past
   * the crane, round to the holding area. Each keeps its job and box and waits there like any tractor not yet released,
   * so the crane's release order stays whole (seed 114) and the loaded one goes back first after the repair. Empty
   * ones parked there are handed back to other work as usual (handBack, newest job first). Before this a loaded
   * tractor at the front blocked every release behind it (overnight sweep, soak-cranes seed 1003).
   */
  parkLoaded(this: Sim, cr: Crane): void {
    if (!this.craneStopped(cr) || cr.load !== null) return;
    if (this.expectedWait(cr) <= LONG_WAIT_TRIPS * this.roundTrip(cr)) return;
    const out = this.tractors.filter((t) => t.wi >= 0 && this.wis[t.wi].crane === cr.id && this.wis[t.wi].order >= 0 && this.wis[t.wi].order <= cr.releasedThrough)
      .sort((a, b) => this.wis[a.wi].order - this.wis[b.wi].order);
    const front = out[0];
    if (!front || front.leg !== 'atCrane' || front.load === null || this.wis[front.wi].kind !== 'LOAD') return;
    // Not once the crane has started on it (lowering onto its box): it takes the box (soak-cranes seed 8, rail-held mid-move).
    const pg = cr.program;
    if (pg && cr.wi === front.wi && pg.idx > pg.actions.findIndex((a) => a.label === 'wait for tractor')) return;
    // None still driving out of the holding area (released, not yet past the release point), none mid-junction.
    if (out.some((t) => this.wis[t.wi].order > cr.passedThrough)) return;
    if (out.some((t) => (t.leg !== 'toCrane' && t.leg !== 'atCrane') || !this.traffic.canReroute(t.veh))) return;
    const pools = this.layout.net.stands.filter((s) => s.kind === 'pool' && this.standFree(s.id));
    if (pools.length < out.length) return;
    out.forEach((t, i) => {
      this.leaveStand(t);
      this.bookStand(t, pools[i].id);
      t.decided = this.layout.firstPoolBox; t.waitReason = null;
      this.routeTo(t, pools[i].link, pools[i].stopS, false);
      if (t.leg !== 'toCrane') this.setLeg(t, 'toCrane');
    });
    cr.releasedThrough = cr.passedThrough = this.wis[front.wi].order - 1;
    this.log('crane', `${cr.name} expects a long wait: ${front.name} parks its box in the holding area${out.length > 1 ? `, ${out.length - 1} more with it` : ''}`);
  }

  /**
   * A stopped crane expecting a long wait lets the empty tractor at the front of its queue on the quay go (owner, R6):
   * checked every tick, so the one already parked under it goes at once and the next when it reaches the front. Every
   * tractor behind with a job for it (on the quay, in holding or on the way) moves up one job; the last job goes back
   * unassigned (undoing only the back of the order keeps it whole; seed 114 showed a hole at the front deadlocks the
   * crane's cap). Only when every one is empty (a loaded one's box belongs to this crane's bay, so it waits) and none
   * is driving out of the holding area or through a junction.
   */
  releaseFront(this: Sim, cr: Crane): void {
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
  tractorCap(this: Sim, cr: Crane): number {
    if (this.quayCranes.length < 2) return Infinity;
    const working = this.quayCranes.filter((c) => c.active && this.movesLeft(c) > 0).length;
    const need = Math.ceil(this.tractorsNeeded(cr)) + 2;
    if (working < 2) return Math.max(1, need);
    return Math.max(1, Math.min(need, Math.floor((this.fleet.length - 1) / (working - 1))));
  }

  /** Tractors working for a crane right now (on their way, at it, or taking its box to the yard). */
  holding(this: Sim, cr: Crane): number { let n = 0; for (const t of this.tractors) if (t.wi >= 0 && this.wis[t.wi].crane === cr.id) n++; return n; }

  /** A tractor's job for a crane is over: record how long it was away (its queuing at the crane left out). */
  released(this: Sim, t: Tractor): void {
    const h = this.held[t.id];
    t.wi = -1;
    if (!h) return;
    delete this.held[t.id];
    const away = this.t - h.since - h.queued;
    if (away > 0 && h.crane >= 0) this.tripAvg[h.crane] = ewma(this.tripAvg[h.crane] ?? this.tripGuess(this.cranes[h.crane]), away);
  }

  /** Before anything is measured: the drive to the middle of the yard and back at ~5 m/s plus 2 min yard handling (INVENTED, A-035). */
  tripGuess(this: Sim, cr: Crane): number {
    const stands = this.layout.net.stands.filter((s) => s.kind === 'yard');
    const yx = stands.reduce((a, s) => a + s.x, 0) / Math.max(1, stands.length);
    const q = this.layout.terminal.quay;
    const oneWay = Math.abs(q.laneX1 - cr.x) + 75 + Math.abs(q.east - 33 - yx);
    return 2 * oneWay / 5 + 120;
  }
  cycleGuess(this: Sim): number { return 120; }

  /**
   * Tractors a crane needs never to wait for one: how long a tractor is away on its job (measured: the drive, yard
   * waits and handling; not its queuing at the crane) over the crane's own cycle (measured, its waits left out).
   * SIMPLIFIED (A-035): a smoothed average of recent jobs; a dispatcher's judgement in real life.
   */
  tractorsNeeded(this: Sim, cr: Crane): number {
    const trip = this.tripAvg[cr.id] ?? this.tripGuess(cr), cycle = this.cycleAvg[cr.id] ?? this.cycleGuess();
    return Math.max(1, Math.min(this.fleet.length, trip / Math.max(30, cycle)));
  }

  /** Pooled: the working crane furthest below its share (the favoured or long crane weighs 1.6x), capped at need + 1. */
  pickCrane(this: Sim, skip: Set<number>): Crane | null {
    const cands = this.quayCranes.filter((c) => !skip.has(c.id) && this.craneTakesTractors(c) && this.nextUnassigned(c) && this.holding(c) < this.tractorCap(c));
    if (!cands.length) return null;
    // Fixed: each crane has its own tractors, but cranes still share yard transfer points and boxes. Ask first for the
    // crane with fewest tractors on its work (the one about to stand idle), not always the lowest-numbered one, which
    // starved the end crane when one transfer point served all the remaining loads (soak, honesty gate 2026-12-16).
    if (this.tractorMode === 'fixed') return cands.reduce((a, c) => (this.holding(c) < this.holding(a) ? c : a)); // TR3 fixed (d)
    const fav = this.favour >= 0 ? this.favour : this.longestWorking()?.id ?? -1;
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
  updateFixed(this: Sim): void {
    const want = this.fixedWant();
    if (!want) return;
    const have = this.cranes.map((c) => this.fleet.filter((t) => t.fixedTo === c.id).length);
    for (const t of this.fleet) {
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

  /** Fixed tractors: each crane's number now (TR3 fixed (a)–(b3)), or null with no crane working. */
  fixedWant(this: Sim): number[] | null {
    const working = this.quayCranes.filter((c) => c.active && this.nextUnassigned(c));
    if (!working.length) return null;
    const want = this.cranes.map(() => 0);
    const n = this.fleet.length;
    // TR3 fixed (b3), BACKLOG #54: once a crane on this ship has finished, the long crane gets tractors up to its need
    // first, and the rest go to the other working cranes in proportion to their need (round trip ÷ cycle).
    const finished = this.quayCranes.some((c) => c.seq.length > 0 && c.seqIdx >= c.seq.length && !(c.program && !c.yielding));
    const long = this.longestWorking();
    if (finished && long && working.includes(long) && working.length > 1) {
      want[long.id] = Math.min(n, Math.ceil(this.tractorsNeeded(long)));
      const others = working.filter((c) => c !== long), need = others.map((c) => this.tractorsNeeded(c));
      const sum = need.reduce((a, b) => a + b, 0), rest = n - want[long.id];
      const exact = need.map((x) => (rest * x) / sum), base = exact.map(Math.floor);
      let left = rest - base.reduce((a, b) => a + b, 0);
      const order = exact.map((x, i) => ({ i, f: x - base[i] })).sort((a, b) => b.f - a.f || others[a.i].id - others[b.i].id);
      for (const o of order) if (left > 0) { base[o.i]++; left--; }
      others.forEach((c, i) => { want[c.id] = base[i]; });
    } else if (finished && long && working.includes(long)) {
      want[long.id] = n;
    } else if (this.fixedPlan) {
      this.fixedPlan.forEach((g, i) => { want[i] = Math.max(0, g); });
      const long = this.longestWorking();
      this.cranes.forEach((c, i) => { if (want[i] && !working.includes(c) && long && working.includes(long)) { want[long.id] += want[i]; want[i] = 0; } });
    } else {
      const d = distribute(n, working.length);
      working.forEach((c, i) => { want[c.id] = d[i]; });
    }
    // Your numbers may not add up to the fleet (5/5/1 with 10 tractors left STS3 none for good: CI soak, soak-fixed
    // seed 2). Trim the biggest share until they fit, and give every working crane at least one while another has two.
    let total = want.reduce((x, y) => x + y, 0);
    const biggest = () => want.reduce((bi, w, i) => (w > want[bi] ? i : bi), 0);
    while (total > n) { want[biggest()]--; total--; }
    for (const c of working) if (want[c.id] === 0) { const j = biggest(); if (want[j] > 1) { want[j]--; want[c.id] = 1; } }
    return want;
  }

  nextUnassigned(this: Sim, cr: Crane): WI | null {
    for (let i = cr.seqIdx; i < cr.seq.length; i++) {
      const w = this.wis[cr.seq[i]];
      if (w.order >= 0 && w.tractor === -1 && w.status !== 'DONE') return this.lateBox?.wi === w.id || (this.lashHeld(w) && this.t < this.lashHold!.until - LASH_LEAD) ? null : w;
    }
    return null;
  }

  nextCraneOrder(this: Sim, cr: Crane): number {
    for (let i = cr.seqIdx; i < cr.seq.length; i++) { const w = this.wis[cr.seq[i]]; if (w.order >= 0 && w.status !== 'DONE') return w.order; }
    return -1;
  }

  assign(this: Sim, t: Tractor, wi: WI): void {
    t.wi = wi.id;
    this.held[t.id] = { since: this.t, crane: wi.crane, queued: 0 };
    wi.tractor = t.id;
    if (wi.status === 'PLANNED') wi.status = 'ASSIGNED';
  }
}
