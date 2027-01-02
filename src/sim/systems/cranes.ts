/** STS cranes: the crane step, the rail glue (orders, moves aside, gantry moves) and crane programs. Methods of Sim (src/sim/sim.ts), moved here unchanged; installed on Sim.prototype. */
import EQ from '../../data/equipment.json';
import { formatContainerNumber } from '../iso6346';
import { Program, Action, trapTime, trapFrac } from '../program';
import { baysAt, bayPos, posLabel, rowY, setHatch, slotBaseZ, VESSEL_CLASS } from '../vessel';
import type { VesselCall, WI } from '../types';
import { railDecide, type RailCrane, type RailMove } from '../quay/rail';
import { V, DT, ewma, CLOSE_UP, Z_CLEAR, Z_CHASSIS, Z_HATCH_SHIP, YARD_WAIT, CRANE_GAP, APRON_Y, BOX_H } from './constants';
import type { Sim, Crane, WaitCause } from '../sim';

export class CraneSystem {
  stepCrane(this: Sim, cr: Crane): void {
    if (cr.handTo !== undefined && cr.handTo >= 0 && cr.seqIdx >= cr.seq.length && (!cr.program || cr.yielding)) this.switchBerth(cr);
    if (cr.transit && cr.wi >= 0) cr.transit = false;
    if (this.maint?.crane === cr.id) this.maintTick(cr);
    const call = this.callOf(cr);
    if (!cr.active && cr.joinAt >= 0 && this.t >= cr.joinAt - 1e-9 && call?.status === 'working') this.joinCrane(cr);
    for (const b of this.pendingBreaks) if (b.crane === cr.id && this.t >= b.at - 1e-9) { cr.breakPending = b.minutes; b.at = Infinity; }
    // Random breakdowns (step C, seeded, their own stream): only while working the ship, one at a time per crane.
    const rb = this.scenario.randomBreaks;
    if (rb && this.rngBreaks && cr.active && call?.status === 'working' && cr.downUntil < 0 && cr.breakPending <= 0 && cr.seqIdx < cr.seq.length) {
      if (this.rngBreaks.next() < (rb.perHour * DT) / 3600) { cr.breakPending = this.rngBreaks.int(rb.min, rb.max); this.randomBreakCount++; }
    }
    // On its way to a held bay but not yet given the move: if the hold has lifted or the bay has gone elsewhere, it plans
    // afresh (its job's own gantry, or the next bay).
    if (cr.toHold && cr.program && !cr.railMove) {
      const n = cr.seqIdx < cr.seq.length ? this.wis[cr.seq[cr.seqIdx]] : null;
      if (!n || !this.lashHeld(n)) { cr.program = null; cr.toHold = false; }
    }
    // Parking out of the old berth's way (D5): given work meanwhile, it goes to that instead.
    if (cr.parkTo !== undefined && cr.parkTo >= 0 && cr.seqIdx < cr.seq.length) { cr.parkTo = -1; if (cr.toPark && cr.program && !cr.railMove) { cr.program = null; cr.toPark = false; } }
    // Pre-positioning: its first bay changed (a new split) before it was given the move: plan afresh.
    if (cr.toPre !== undefined && cr.program && !cr.railMove && cr.toPre !== this.preTarget(cr)) { cr.program = null; cr.toPre = undefined; }
    if (!cr.program) {
      cr.target = cr.x; cr.railWait = null; cr.toPre = undefined;
      if (cr.breakPending > 0) {
        // Breaks down between moves (SIMPLIFIED: never with a box in the spreader). The engineer's guess is not the truth.
        cr.downUntil = this.t + cr.breakPending * 60;
        cr.downGuess = this.t + cr.breakPending * 60 * (0.7 + 0.6 * this.rngOps.next());
        cr.breakPending = 0;
        this.log('crane', `${cr.name} broken down: engineer expects about ${Math.max(5, Math.round((cr.downGuess - this.t) / 300) * 5)} min`);
        if (this.quayCranes.length > 1) this.splitDue.push({ why: 'down', crane: cr.id });
      }
      if (cr.downUntil >= 0) {
        if (this.t < cr.downUntil - 1e-9) { cr.waitReason = 'broken down'; this.kpi.craneDown += DT; cr.stats.down += DT; this.noteWait(cr, 'down', DT); return; }
        cr.downUntil = -1; cr.downGuess = -1;
        this.log('crane', `${cr.name} repaired, back in service`);
        if (this.quayCranes.length > 1) this.splitDue.push({ why: 'repair', crane: cr.id });
      }
      if (cr.parkTo !== undefined && cr.parkTo >= 0) {
        if (Math.abs(cr.x - cr.parkTo) > 0.01) {
          const acts: Action[] = [];
          this.gantryActs(cr, acts, cr.x, cr.parkTo, `boom up, to ${this.berths[cr.berth].name.toLowerCase()}`);
          cr.program = new Program(acts); cr.toPark = true;
          return;
        }
        cr.parkTo = -1;
      }
      // Arrived with nothing to do yet: it is here (no longer "on its way"), parked till it is given bays.
      if (cr.transit && cr.seqIdx >= cr.seq.length) cr.transit = false;
      // Before she is in: to its first bay, booms up, while that is safe (preTarget), then it waits there.
      const pre = this.preTarget(cr);
      if (pre !== null && call && call.status !== 'working') {
        const wi = this.wis[cr.seq[cr.seqIdx]];
        if (Math.abs(cr.x - pre) > 0.01) {
          const acts: Action[] = [];
          this.gantryActs(cr, acts, cr.x, pre, `to bay ${String(call.bays[wi.bay].bayNo).padStart(2, '0')}, ready for her`, wi);
          cr.program = new Program(acts); cr.toPre = pre;
        } else cr.waitReason = null;
        return;
      }
      if (!call || call.status !== 'working' || cr.seqIdx >= cr.seq.length) { cr.waitReason = null; return; }
      this.restowCheck(cr);
      const wi = this.wis[cr.seq[cr.seqIdx]];
      // The lashing hold: nobody works the bay till the gear is replaced. The crane stands by (its gang paid).
      // The crane goes to the bay first and stands by there (as the forecast has it, C6): it holds its place on the rail
      // as Working there, and makes no claim it can't use (seed 7: held away from the bay with an early request, it
      // kept its neighbour waiting for a move it would not make). The job itself waits, so tractors and the call see
      // the bay untouched.
      if (this.lashHeld(wi)) {
        const e = this.posExtent(wi), bx = call.x + call.bays[wi.bay].dx;
        if (cr.x < e.lo - 0.01 || cr.x > e.hi + 0.01) {
          const acts: Action[] = [];
          this.gantryActs(cr, acts, cr.x, bx, `gantry to bay ${String(call.bays[wi.bay].bayNo).padStart(2, '0')} (held)`, wi);
          cr.program = new Program(acts); cr.toHold = true;
        } else { cr.waitReason = 'held: lashing gear'; this.lashHold!.waited += DT; this.kpi.craneWaitLash += DT; this.noteWait(cr, 'lashing', DT); return; }
      } else {
        cr.wi = wi.id;
        wi.status = 'ACTIVE';
        cr.wiStart = this.t; cr.wiWait = 0; cr.wiRail = 0;
        cr.program = this.craneProgram(call, wi, cr);
        cr.handled = false;
      }
    }
    const r = cr.program.step(DT);
    if (cr.load !== null && !cr.yielding) cr.handled = true;
    cr.waitReason = r.reason;
    if (r.waited > 0) {
      if (!cr.yielding) { cr.wiWait += r.waited; if (cr.railWait && r.reason !== YARD_WAIT) cr.wiRail += r.waited; }
      if (cr.yielding || r.reason === CLOSE_UP) { /* moving aside, or closing up in a convoy: not a wait of the ship's */ }
      // YARD_RULES Q7 (reporting only): a load whose tractor waits for a TP or the hand-over is a wait for the yard.
      else if (r.reason === YARD_WAIT || (!cr.railWait && r.reason?.startsWith('waiting for tractor') && (this.loadWait(cr) === 'noTP' || this.loadWait(cr) === 'handover'))) { this.kpi.craneWaitYard += r.waited; cr.stats.waitYard += r.waited; this.noteWait(cr, 'yard', r.waited); const vc = this.calls[this.berths[cr.berth]?.call ?? -1]; if (vc) vc.waitYard = (vc.waitYard ?? 0) + r.waited; }
      else if (cr.railWait) { this.kpi.craneWaitRail += r.waited; cr.stats.waitRail += r.waited; this.noteWait(cr, 'rail', r.waited); }
      else { this.kpi.craneWaitTractor += r.waited; cr.stats.waitTractor += r.waited; this.noteWait(cr, 'tractor', r.waited); }
    } else this.lastProgressT = this.t;
    if (cr.program.done) {
      cr.program = null; cr.target = cr.x; cr.railWait = null; cr.convoy = -1; cr.railMove = null;
      if (cr.yielding) cr.yielding = false;
      else if (cr.toHold) cr.toHold = false; // at the held bay: the job starts once the lashers are done
      else if (cr.toPre !== undefined) cr.toPre = undefined; // at its first bay, ready: no job done
      else if (cr.toPark) cr.toPark = false; // out of the old berth's way (D5): no job done
      else {
        if (cr.wi >= 0) {
          const busy = this.quayCranes.filter((c) => c.active && !(c.downUntil >= 0 && this.t < c.downUntil) && c.seqIdx < c.seq.length).length;
          this.stdTimes.observe(this.wis[cr.wi], this.t - cr.wiStart - cr.wiRail, cr.id, cr.wiWait - cr.wiRail, busy);
          const own = this.t - cr.wiStart - cr.wiWait;
          if (own > 0) this.cycleAvg[cr.id] = ewma(this.cycleAvg[cr.id] ?? this.cycleGuess(), own);
        }
        cr.wi = -1; cr.seqIdx++;
      }
    }
  }

  /** Along-quay extent of the bay position a work instruction is in (both bays of a 20' pair). */
  /** C5: log a crane's wait against the bay it is working (or going to next), merging short gaps. */
  noteWait(this: Sim, cr: Crane, cause: WaitCause, dt: number): void {
    const call = this.callOf(cr);
    if (!call || call.status !== 'working') return;
    const id = cr.wi >= 0 ? cr.wi : cr.seq[cr.seqIdx];
    const w = id !== undefined ? this.wis[id] : undefined;
    const pos = w && w.call === call.id ? call.bays[w.bay].pos : -1;
    const segs = this.waitSegs;
    for (let i = segs.length - 1; i >= 0 && i >= segs.length - 6; i--) {
      const s = segs[i];
      if (s.crane === cr.id && s.pos === pos && s.cause === cause && s.end >= this.t - 30 && (s.call ?? call.id) === call.id) { s.end = this.t + dt; return; }
    }
    segs.push({ crane: cr.id, pos, cause, start: this.t, end: this.t + dt, call: call.id });
  }

  posExtent(this: Sim, wi: WI): { lo: number; hi: number } {
    const call = this.calls[wi.call];
    const xs = baysAt(call, call.bays[wi.bay].pos).map((b) => call.berthX + call.bays[b].dx);
    return { lo: Math.min(...xs), hi: Math.max(...xs) };
  }

  /**
   * Pre-positioning (REAL: cranes are placed before the ship berths, booms up, and do not move while she is brought
   * alongside; booms down once she is secured. Port Authority of NSW HMI 001-2023; MxSoCal gantry crane safety letter;
   * A-057). Where a crane with a first bay should be before work starts: that bay's x, while she is out on the track
   * with time for the move to finish before the tugs push her in, or once she is all fast. null: not now.
   */
  preTarget(this: Sim, cr: Crane): number | null {
    const call = this.callOf(cr);
    if (!call || !cr.active || cr.seqIdx >= cr.seq.length || cr.downUntil >= 0) return null;
    if (call.status !== 'approaching' && call.status !== 'alongside') return null;
    const wi = this.wis[cr.seq[cr.seqIdx]];
    const x = call.berthX + call.bays[wi.bay].dx;
    if (call.status === 'approaching' && !cr.railMove) {
      // Started only if it ends before the push (the lifecycle's approach: 15 min, the push its last 30%).
      const push = call.statusSince + 0.7 * 15 * 60;
      if (this.t + trapTime(Math.abs(x - cr.x), V(EQ.sts.gantrySpeed), 0.2) > push - 1e-9) return null;
    }
    return x;
  }

  /** What the rail rules see of a crane: where it is, its next position, whether it can move, its move, its T. */
  railView(this: Sim, cr: Crane): RailCrane {
    const call = this.callOf(cr);
    let next: RailCrane['next'] = null;
    if (call && (call.status === 'working' || this.preTarget(cr) !== null) && cr.active) {
      const id = cr.wi >= 0 && !cr.yielding ? cr.wi : cr.seqIdx < cr.seq.length ? cr.seq[cr.seqIdx] : -1;
      if (id >= 0) {
        const wi = this.wis[id], e = this.posExtent(wi);
        next = { lo: e.lo, hi: e.hi, x: call.berthX + call.bays[wi.bay].dx };
      }
    }
    if (!next && cr.parkTo !== undefined && cr.parkTo >= 0) next = { lo: cr.parkTo, hi: cr.parkTo, x: cr.parkTo };
    // Not here yet: a crane due to join this ship (TC8). A crane not working this ship at all is idle, and can be moved aside.
    const stop = cr.downUntil >= 0 ? 'broken' : !cr.active && cr.joinAt >= 0 ? 'absent' : null;
    return { x: cr.x, next, stop, move: cr.railMove, T: cr.railT, started: !!next && cr.railPos === `${next.lo}|${next.hi}` };
  }

  /**
   * Cranes on one rail (RAIL_RULES.md): once a tick the rail rules decide who may move. A crane ordered aside gets a
   * move-aside program; one whose order is withdrawn stops where it is (RR6). A crane's own gantry waits for its order
   * (railGo). REAL: cranes never pass and keep a portal's width apart; SIMPLIFIED: the turn-taking (A-035).
   */
  railTick(this: Sim): void {
    const views = this.cranes.map((c) => this.railView(c));
    const orders = railDecide(views, this.t, this.railCfg);
    this.railOrders = orders;
    for (const cr of this.cranes) {
      const o = orders[cr.id], nx = views[cr.id].next;
      cr.railT = o.T;
      cr.railPos = o.state === 'working' && nx ? `${nx.lo}|${nx.hi}` : null;
      if (cr.yielding && cr.railMove && !o.move) {
        // RR6: the request it moved aside for is gone or Working: it stops where it is.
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

  /** Why a crane is held on the rail (RR9), for its wait reason. */
  railReason(this: Sim, cr: Crane): string {
    const r = this.railOrders[cr.id]?.reason;
    if (!r) return 'waiting for the rail';
    if (r.k === 'impossible') return 'can\'t reach its bay: the rail ends';
    if (r.k === 'aside') return `moving aside for ${this.cranes[r.for].name}`;
    const by = this.cranes[r.by];
    if (r.k === 'stopped') return `waiting for ${by.name}: ${r.why === 'broken' ? 'broken down' : 'not here yet'}`;
    if (r.k === 'first') return `${by.name} goes first`;
    if (r.k === 'pass') return `waiting for ${by.name} to pass`;
    const w = by.wi >= 0 ? this.wis[by.wi] : by.seqIdx < by.seq.length ? this.wis[by.seq[by.seqIdx]] : null;
    const call = this.callOf(by);
    return w && call ? `waiting for ${by.name} to finish bay ${String(call.bays[w.bay].bayNo).padStart(2, '0')}` : `waiting for ${by.name} to finish`;
  }

  /** May the crane start its own gantry to x now? Only on the rail rules' order (RR1b, RR5, RR8). */
  railGo(this: Sim, cr: Crane, x: number): boolean {
    const m = this.railOrders[cr.id]?.move;
    if (!m || m.kind === 'aside' || Math.abs(m.to - x) > 0.01) return false;
    cr.railMove = m; cr.convoy = m.lead; cr.target = x; cr.railWait = null;
    return true;
  }

  /** RR6: a move-aside order. Replaces whatever the crane was about to do (it isn't working a position). */
  moveAside(this: Sim, cr: Crane, m: RailMove): void {
    const acts: Action[] = [];
    if (cr.hoistZ < Z_CLEAR - 0.01) {
      const from = cr.hoistZ, d = Z_CLEAR - from, v = V(EQ.sts.hoistSpeedEmpty), a = V(EQ.sts.hoistAccel);
      acts.push({ label: 'hoist to clearance', dur: trapTime(d, v, a), update: (f) => { cr.hoistZ = from + d * trapFrac(f, d, v, a); } });
    }
    const o = this.railOrders[cr.id].reason;
    this.gantryMove(cr, acts, cr.x, m.to, `move aside for ${o?.k === 'aside' ? this.cranes[o.for].name : 'a neighbour'}`);
    cr.program = new Program(acts);
    cr.railMove = m; cr.convoy = m.lead; cr.target = m.to;
    cr.yielding = true; cr.yieldTo = m.to; cr.wi = -1; cr.toHold = false;
  }

  /**
   * The gantry move to x. With other cranes it waits for the rail's order first; a move inside its position goes as
   * soon as the crane is Working there (its neighbours are clear of the whole position: fix 4).
   */
  gantryActs(this: Sim, cr: Crane, acts: Action[], from: number, to: number, label: string, wi?: WI): void {
    const e = wi ? this.posExtent(wi) : null;
    const within = !!e && from >= e.lo - 0.01 && from <= e.hi + 0.01 && to >= e.lo - 0.01 && to <= e.hi + 0.01;
    if (this.cranes.length > 1) {
      const sim = this;
      acts.push({ label: 'wait for rail', dur: 0, get waitReason() { return sim.railReason(cr); }, until: () => (within && this.railOrders[cr.id]?.state === 'working' && this.moveWithin(cr, to)) || this.railGo(cr, to) });
    }
    this.gantryMove(cr, acts, from, to, label);
  }

  /** A move inside its own position (fix 4): no rail order needed, but its target is where it is going (sweep #1, seed 1003). */
  moveWithin(this: Sim, cr: Crane, to: number): boolean { cr.target = to; return true; }

  /** Gantrying from → to; behind a leader (RR8) it never closes inside the gap, then closes up once the leader has gone on. */
  gantryMove(this: Sim, cr: Crane, acts: Action[], from: number, to: number, label: string): void {
    const d = to - from, v = V(EQ.sts.gantrySpeed);
    const behind = (nx: number) => { if (cr.convoy < 0) return nx; const l = this.cranes[cr.convoy]; return d > 0 ? Math.min(nx, Math.max(cr.x, l.x - CRANE_GAP)) : Math.max(nx, Math.min(cr.x, l.x + CRANE_GAP)); };
    acts.push({ label, dur: trapTime(d, v, 0.2), update: (f) => { cr.x = behind(from + d * trapFrac(f, d, v, 0.2)); } });
    acts.push({ label: 'close up', dur: 0, waitReason: CLOSE_UP, until: () => {
      if (cr.convoy >= 0 && Math.abs(cr.x - to) > 1e-6) { cr.x = behind(cr.x + Math.sign(to - cr.x) * Math.min(Math.abs(to - cr.x), v * DT)); if (Math.abs(cr.x - to) > 1e-6) return false; }
      cr.x = to; cr.convoy = -1; cr.railMove = null; cr.target = to;
      return true;
    } });
  }

  craneProgram(this: Sim, call: VesselCall, wi: WI, cr: Crane): Program {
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
    } else if (wi.kind === 'RESTOW_OFF' || wi.kind === 'RESTOW_ON') {
      // Restow via the quay (QUAY_EVENTS_PLAN §1): a box for a later port is landed on the apron under the crane, then
      // put back on board once the bay's own work is done. No tractor: the box waits on the quay.
      const rs = this.restow!;
      const off = wi.kind === 'RESTOW_OFF';
      if (off) {
        const st = bay.deck[wi.row];
        trolley(rowY(call.deckRows[wi.row]), 'trolley out');
        hoist(slotBaseZ(true, wi.tier), false, 'lower to box');
        acts.push({ label: 'spot & lock', dur: V(E.spotShipSeconds) * this.spread() + V(E.lockSeconds), onEnd: () => {
          const id = st[st.length - 1];
          if (id !== wi.container || st.length - 1 !== wi.tier) throw new Error(`RESTOW ${wi.from}: box not on top`);
          st.pop(); cr.load = id;
          this.containers.get(id)!.loc = { k: 'sts', id: cr.id };
        } });
        hoist(Z_CLEAR, true, 'hoist');
        trolley(APRON_Y, 'trolley to apron');
        hoist(rs.apron.length * BOX_H, true, 'lower to apron');
        acts.push({ label: 'land & unlock', dur: V(E.spotLaneSeconds) * this.spread() + V(E.unlockSeconds), onEnd: () => {
          const id = cr.load!;
          cr.load = null;
          this.containers.get(id)!.loc = { k: 'apron', x: rs.x, tier: rs.apron.length };
          rs.apron.push(id);
          this.countMove(call, wi, cr);
        } });
        hoist(Z_CLEAR, false, 'hoist empty');
      } else {
        trolley(APRON_Y, 'trolley to apron');
        hoist((rs.apron.length - 1) * BOX_H, false, 'lower to box');
        acts.push({ label: 'spot & lock', dur: V(E.spotLaneSeconds) * this.spread() + V(E.lockSeconds), onEnd: () => {
          const id = rs.apron.pop();
          if (!id) throw new Error('RESTOW: no box on the apron');
          cr.load = id; wi.container = id;
          this.containers.get(id)!.loc = { k: 'sts', id: cr.id };
          // Back on board: its own row if there is room, else the lowest stack in the bay (decided now: loads came first).
          const room = (b: number, r: number) => call.bays[b].deck[r].length < call.deckTiers;
          if (!room(wi.bay, wi.row)) {
            const alt = baysAt(call, bay.pos).flatMap((b) => call.bays[b].deck.map((s, r) => ({ b, r, h: s.length }))).filter((c) => room(c.b, c.r)).sort((a, c) => a.h - c.h)[0];
            if (!alt) throw new Error(`RESTOW: no room on deck at ${posLabel(call, bay.pos)}`);
            wi.bay = alt.b; wi.row = alt.r;
          }
          wi.tier = call.bays[wi.bay].deck[wi.row].length;
          wi.to = bayPos(call, wi.bay, wi.row, wi.tier, true);
        } });
        hoist(Z_CLEAR, true, 'hoist');
        const tb = () => call.bays[wi.bay];
        // The target row is only known once the box is lifted: trolley there, then lower into the cell.
        acts.push({ label: 'trolley out', dur: V(E.trolleySpeed) > 0 ? Math.abs(rowY(call.deckRows[0]) - APRON_Y) / V(E.trolleySpeed) + 4 : 20, update: (f) => { cr.trolleyY = APRON_Y + (rowY(call.deckRows[wi.row]) - APRON_Y) * f; } });
        acts.push({ label: 'lower into cell', dur: Math.abs(Z_CLEAR - slotBaseZ(true, 0)) / V(E.hoistSpeedLoaded) + 3, update: (f) => { cr.hoistZ = Z_CLEAR + (slotBaseZ(true, wi.tier) - Z_CLEAR) * f; } });
        acts.push({ label: 'spot & unlock', dur: V(E.spotShipSeconds) * this.spread() + V(E.unlockSeconds), onEnd: () => {
          const st = tb().deck[wi.row];
          if (tb().hatch !== 'closed') throw new Error('restow onto deck with hatch cover off');
          if (st.length !== wi.tier) throw new Error(`RESTOW ${wi.to}: floating box`);
          const id = cr.load!;
          st.push(id); cr.load = null;
          this.containers.get(id)!.loc = { k: 'ship', vessel: call.id, bay: wi.bay, row: wi.row, tier: wi.tier, deck: true };
          this.countMove(call, wi, cr);
        } });
        acts.push({ label: 'hoist empty', dur: Math.abs(Z_CLEAR - slotBaseZ(true, 0)) / V(E.hoistSpeedEmpty) + 2, update: (f) => { const z0 = slotBaseZ(true, wi.tier); cr.hoistZ = z0 + (Z_CLEAR - z0) * f; } });
        z = Z_CLEAR;
      }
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

  countMove(this: Sim, call: VesselCall, wi: WI, cr: Crane): void {
    call.moves++;
    cr.stats.moves++;
    if (cr.stats.tFirst < 0) cr.stats.tFirst = this.t;
    cr.stats.tLast = this.t;
    if (call.tFirstMove < 0) call.tFirstMove = this.t;
    call.tLastMove = this.t;
    this.kpi.craneMovesTotal++;
    const id = wi.kind === 'DSCH' ? wi.container! : cr.load ?? wi.container!;
    if (wi.kind === 'RESTOW_OFF' || wi.kind === 'RESTOW_ON') {
      this.kpi.restows++;
      this.log('coarri', `COARRI restow ${formatContainerNumber(id)} ${wi.kind === 'RESTOW_OFF' ? `${wi.from} to the quay` : `back on board at ${wi.to}`}`);
      // Owner #67: say when the restow boxes are all on the quay, and when they are all back on board.
      const rs = this.restow;
      if (rs) {
        const left = (k: WI['kind']) => rs.wis.filter((w) => this.wis[w].kind === k && this.wis[w].status !== 'DONE' && w !== wi.id).length;
        const n = rs.boxes.length, bay = posLabel(call, rs.pos);
        if (wi.kind === 'RESTOW_OFF' && left('RESTOW_OFF') === 0) this.radio.announce(cr.name, `${n === 1 ? 'The Brennmark box is' : `All ${n} Brennmark boxes are`} off ${bay} and on the quay. ${n === 1 ? 'It goes' : 'They go'} back on once the bay's own work is done.`, 'info', cr);
        if (wi.kind === 'RESTOW_ON' && left('RESTOW_ON') === 0) this.radio.announce(cr.name, `Restow at ${bay} done: ${n === 1 ? 'the Brennmark box is' : `all ${n} Brennmark boxes are`} back on board.`, 'good', cr);
      }
      return;
    }
    this.log('coarri', `COARRI ${wi.kind === 'DSCH' ? 'discharged' : 'loaded'} ${formatContainerNumber(id)} ${wi.kind === 'DSCH' ? 'from' : 'to'} ${wi.kind === 'DSCH' ? wi.from : wi.to}`);
  }
}
