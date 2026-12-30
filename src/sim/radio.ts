import { YARD_QUEUE_CAP, YARD_WAIT, type Client, type Crane, type Sim } from './sim';
import type { Vec } from './geometry';
import type { Truck } from './types';

/**
 * Radio calls, map signals and health samples (impact part 2, docs/plans/done/IMPACT_PART2.md).
 * Read-only: it watches the sim and never changes its state, RNG or event log, so replays and the
 * events hash are unaffected. Thresholds are INVENTED (A-031); the situations are REAL.
 */
export type Level = 'good' | 'info' | 'warn' | 'bad';
export interface RadioCall { id: number; t: number; who: string; msg: string; level: Level; at: Vec | null }
export interface HealthSample {
  t: number;
  /** Trucks waiting to reach a gate lane (outside the fence plus the gate line). */
  queue: number;
  /** Of those, still on the public road. */
  outside: number;
  /** Average turn time (in-gate to out-gate) of trucks that left in the last 30 min, minutes (-1: none). */
  turn: number;
  /** Share of the last minute the crane stood waiting (tractors or yard), %. */
  craneWait: number;
  /** Vehicles standing ready at transfer points (average over the last minute). */
  tpWait: number;
  /** Yard fill, %. */
  fill: number;
  /** Crane moves so far this shift (for a rolling crane rate in the view). */
  moves: number;
}
export interface Signal { p: Vec; text: string; level: Level; kind: 'crane' | 'tp' | 'outside' | 'trouble' | 'queue'; /** vehicle it follows (the view draws it where the vehicle is drawn) */ veh?: number }

const SAMPLE = 60; // s between health samples
const KEEP = 240; // samples kept (4 h)
const EVAL = 2; // s between radio checks
const MAX_CALLS = 60;

/** Kinds of TP visit: tractor or truck (k), dropping or collecting a box. */
export type HandKind = 'tDrop' | 'tPick' | 'kDrop' | 'kPick';
/** Prior normal hand-over (s) per kind, about the sim's own (BACKLOG #57; INVENTED, A-031). */
export const HAND_PRIOR: Record<HandKind, number> = { tDrop: 85, tPick: 210, kDrop: 90, kPick: 240 };
/** A wait shows only once it is this much past normal: at least 30 s, or a quarter of the normal time. */
export const handMargin = (normal: number) => Math.max(30, 0.25 * normal);

const mins = (s: number) => {
  const m = Math.round(s / 60);
  return m === 1 ? 'a minute' : `${m} minutes`;
};

export class Radio {
  calls: RadioCall[] = [];
  health: HealthSample[] = [];
  private nextId = 1;
  private nextEval = 0;
  private nextSample = SAMPLE;
  /** Episode keys already called (cleared when the situation ends) and cooldowns. */
  private live = new Map<string, number>();
  private cool = new Map<string, number>();
  private last = { tp: 0 };
  /** Per crane: moves at the last real wait, and moves at the last check (rhythm calls). */
  private streakMoves: number[] = [];
  private lastMoves: number[] = [];
  private lastWaitSum = 0;
  /** #111: trucks on the public road that have stopped in the gate queue (they stay counted until they leave it). */
  private queued = new Set<number>();

  constructor(private sim: Sim) {}

  step(): void {
    const sim = this.sim;
    this.trackRoadQueue();
    if (sim.t >= this.nextSample) { this.nextSample += SAMPLE; this.sample(); }
    if (sim.t < this.nextEval) return;
    this.nextEval = sim.t + EVAL;
    for (const cr of sim.cranes) this.crane(cr);
    this.yard();
    this.landside();
  }

  /** Signals for the map: current waits worth seeing, worst first. */
  signals(): Signal[] {
    const sim = this.sim, out: Signal[] = [];
    for (const cr of sim.cranes) {
      const cw = this.craneWaiting(cr);
      if (cw >= 20) out.push({ p: this.cranePos(cr), text: `${sim.cranes.length > 1 ? cr.name + ' ' : ''}waiting ${this.clock(cw)}`, level: cw >= 180 ? 'bad' : 'warn', kind: 'crane' });
    }
    for (const st of sim.layout.net.stands) {
      if (st.kind !== 'yard' || st.bookedBy < 0) continue;
      const c = sim.clientAt(st.id);
      if (!c || !sim.clientReady(c) || !(sim.clientDrop(c) || sim.clientWants(c))) continue;
      // BACKLOG #57: timed from arrival, shown only once past a normal hand-over plus a margin; amber and red from there.
      const w = this.tpSince(st.id), late = w - this.normalFor(c);
      const show = handMargin(this.normalFor(c));
      if (late < show) continue;
      const [warn, bad] = c.kind === 'tractor' ? [60, 150] : [210, 450];
      const v = c.kind === 'tractor' ? c.t.veh : c.k.veh;
      if (!v) continue;
      out.push({ p: sim.traffic.pose(v, 2).front, text: this.clock(w), level: late >= show + bad ? 'bad' : late >= show + warn ? 'warn' : 'info', kind: 'tp', veh: v.id });
    }
    const nq = sim.yardQueue.length;
    if (nq > 0) {
      const head = sim.tractors[sim.yardQueue[0]];
      out.push({ p: sim.traffic.pose(head.veh, 2).front, text: `yard queue ${nq}`, level: nq >= YARD_QUEUE_CAP ? 'bad' : nq >= 2 ? 'warn' : 'info', kind: 'queue', veh: head.veh.id });
    }
    const ls = sim.landside, land = sim.layout.land;
    if (ls && land) {
      const outside = this.onRoad().length;
      if (outside > 0) out.push({ p: this.roadPos(), text: `${outside} on the public road`, level: outside >= 4 ? 'bad' : 'warn', kind: 'outside' });
      const wt = ls.trucks.filter((k) => k.state === 'waitTrouble').length;
      if (wt > 0) out.push({ p: { x: land.colX, y: land.troubleY }, text: `window full, ${wt} waiting`, level: wt >= 3 ? 'bad' : 'warn', kind: 'trouble' });
    }
    const rank = { bad: 0, warn: 1, info: 2, good: 3 } as const;
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
  }

  // ------------------------------------------------------------------ calls
  /** A call from someone outside the radio's own watching (the berth supervisor), pinned to a crane if given. */
  announce(who: string, msg: string, level: Level, cr: Crane | null): void { this.say(who, msg, level, cr ? this.cranePos(cr) : null); }

  private say(who: string, msg: string, level: Level, at: Vec | null): void {
    this.calls.push({ id: this.nextId++, t: this.sim.t, who, msg, level, at: at ? { x: at.x, y: at.y } : null });
    if (this.calls.length > MAX_CALLS) this.calls.splice(0, this.calls.length - MAX_CALLS);
  }

  /** Call once per episode: `key` stays live while `on` holds; after it ends, `cooldown` s before it can fire again. */
  private episode(key: string, on: boolean, cooldown: number, fire: () => void): void {
    const t = this.sim.t;
    if (!on) { if (this.live.has(key)) { this.live.delete(key); this.cool.set(key, t + cooldown); } return; }
    if (this.live.has(key)) return;
    if ((this.cool.get(key) ?? -Infinity) > t) return;
    this.live.set(key, t);
    fire();
  }

  private waitSince = new Map<string, number>();
  /** Per transfer point: which vehicle is there and how far its complaints have escalated (0-2). */
  private tpLevel = new Map<number, { veh: number; n: number }>();
  /**
   * BACKLOG #57: a normal hand-over per kind of TP visit, so a vehicle's TP timer and calls count only a wait longer than
   * normal. Learnt from the reach stacker's own work for each vehicle (from when it starts on that vehicle, digging
   * included, until the hand-over is done), as a running mean (INVENTED priors and weight, A-031).
   */
  normal: Record<HandKind, number> = { ...HAND_PRIOR };
  private nHand: Record<HandKind, number> = { tDrop: 0, tPick: 0, kDrop: 0, kPick: 0 };
  private tpVisit = new Map<number, { occ: number; kind: HandKind; work: number }>();
  /** Seconds a condition has held (0 when it does not). */
  private held(key: string, on: boolean): number {
    if (!on) { this.waitSince.delete(key); return 0; }
    const t0 = this.waitSince.get(key);
    if (t0 === undefined) { this.waitSince.set(key, this.sim.t); return 0; }
    return this.sim.t - t0;
  }

  /** Keys for a crane's episodes: STS1 keeps the one-crane keys. */
  private ck(cr: Crane, key: string): string { return cr.id === 0 ? key : `${key}:${cr.id}`; }
  /** Seconds this crane has stood waiting on tractors or the yard. With several cranes, only those waits count:
   *  a crane waiting for a neighbour on the rail or broken down has its own status, not a radio call. */
  private craneWaiting(cr: Crane): number {
    const r = cr.waitReason;
    const counts = !!r && r !== 'held by controller' && (this.sim.cranes.length === 1 || r === YARD_WAIT || r.startsWith('waiting for tractor'));
    return this.held(this.ck(cr, 'crane'), counts && this.craneWorking(cr));
  }
  private craneWorking(cr: Crane): boolean {
    const c = this.sim.callOf(cr);
    return !!c && c.status === 'working';
  }
  private cranePos(cr: Crane): Vec { return { x: cr.x, y: (this.sim.layout.laneY.railSea + this.sim.layout.laneY.railLand) / 2 }; }
  private tpSince(stand: number): number { const t0 = this.waitSince.get(`tp${stand}`); return t0 === undefined ? 0 : this.sim.t - t0; }
  /** #111: a truck on the road in joins the queue the first time it stops; one still driving in is not counted. */
  private trackRoadQueue(): void {
    const sim = this.sim, land = sim.layout.land, ls = sim.landside;
    if (!ls || !land) return;
    const still = new Set<number>();
    for (const k of ls.trucks) {
      if (k.state !== 'toGateLine' || !k.veh || sim.traffic.currentLink(k.veh) !== land.spawnLink) continue;
      if (this.queued.has(k.id) || k.veh.v < 0.3) still.add(k.id);
    }
    this.queued = still;
  }
  /** Trucks waiting on the public road, outside the fence: stopped in the queue on the road in, or not yet able to
   *  get onto it (#111: those still driving in are not waiting). */
  private onRoad() {
    const ls = this.sim.landside;
    if (!ls || !this.sim.layout.land) return [];
    return ls.trucks.filter((k) => k.state === 'outside' || this.queued.has(k.id));
  }
  /** Where the public-road marker goes: a fixed point on the road in, just short of the gate (#111: not on a truck). */
  private roadPos(): Vec {
    const sim = this.sim, land = sim.layout.land!;
    const l = sim.layout.net.links[land.spawnLink];
    return l.line.at(Math.max(0, l.line.length - 90)).p;
  }
  private clock(s: number): string { const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${m}:${String(x).padStart(2, '0')}`; }

  private crane(cr: Crane): void {
    const sim = this.sim, i = cr.id;
    const w = this.craneWaiting(cr);
    const lw = cr.waitReason?.startsWith('waiting for tractor') ? sim.loadWait(cr) : null;
    const why = cr.waitReason === YARD_WAIT ? 'the yard queue is full' : lw === 'noTP' ? 'my next load\'s tractor is waiting for a free TP' : lw === 'handover' ? 'my next load\'s tractor is waiting at the TP for its box' : lw === 'noBox' ? 'my next export box isn\'t in the yard yet' : 'waiting on a tractor';
    this.episode(this.ck(cr, 'crane45'), w >= 45, 150, () => this.say(cr.name, `Stood here ${mins(w)}: ${why}.`, 'warn', this.cranePos(cr)));
    this.episode(this.ck(cr, 'crane180'), w >= 180, 120, () => this.say(cr.name, `Still waiting, ${mins(w)} now. The ship's going nowhere.`, 'bad', this.cranePos(cr)));
    // Rhythm (P11): moves in a row without a real wait.
    const moves = sim.cranes.length === 1 ? sim.kpi.craneMovesTotal : cr.stats.moves;
    this.streakMoves[i] ??= 0; this.lastMoves[i] ??= 0;
    if (w >= 20) this.streakMoves[i] = moves;
    else if (moves > this.lastMoves[i]) {
      const streak = moves - this.streakMoves[i];
      for (const n of [10, 20, 30, 50]) {
        if (streak >= n && this.lastMoves[i] - this.streakMoves[i] < n) this.say(cr.name, `${n} moves straight, no waiting. Lovely rhythm, keep it coming.`, 'good', this.cranePos(cr));
      }
    }
    this.lastMoves[i] = moves;
    if (!this.craneWorking(cr)) this.streakMoves[i] = moves;
  }

  private yard(): void {
    const sim = this.sim, mineRs = sim.stintActive && sim.scenario.stint?.role === 'yard' ? sim.scenario.stint.rs ?? -1 : -1;
    const mine = mineRs >= 0 ? sim.rs[mineRs]?.zone ?? -1 : -1; // the player's zone (#88: a shared zone has two machines)
    const all = mine >= 0 && !!sim.scenario.stint?.rsAll; // #88 Act I · 3c: you drive both halves, so every zone is yours
    // Yard queue: the tractor at its head speaks up once a second tractor is waiting behind it.
    const nq = sim.yardQueue.length;
    const head = nq ? sim.tractors[sim.yardQueue[0]] : null;
    this.episode('yardq', nq >= 2, 240, () => {
      const at = head ? sim.traffic.pose(head.veh, 2).front : null;
      this.say(head!.name, `${nq} of us in the yard queue waiting for a transfer point. Can the yard clear one?`, nq >= YARD_QUEUE_CAP ? 'bad' : 'warn', at);
    });
    for (const st of sim.layout.net.stands) {
      if (st.kind !== 'yard') continue;
      const c = st.bookedBy >= 0 ? sim.clientAt(st.id) : null;
      const waiting = !!c && sim.clientReady(c) && !!(sim.clientDrop(c) || sim.clientWants(c));
      const w = this.held(`tp${st.id}`, waiting);
      this.learnHandOver(st.id, c, waiting);
      // In the yard stint, only the player's zone talks: the other reach stacker isn't theirs to fix.
      const heard = mine < 0 || all || st.zone === mine;
      const occ = c ? (c.kind === 'tractor' ? c.t.id : c.k.id) : -1;
      let lv = this.tpLevel.get(st.id);
      if (!lv || lv.veh !== occ) { lv = { veh: occ, n: 0 }; this.tpLevel.set(st.id, lv); }
      if (!c || !heard || !waiting) continue;
      const rs = { name: sim.zoneRsName(st.zone) };
      const you = st.zone === mine || all ? " (that's you)" : '';
      const v = c.kind === 'tractor' ? c.t.veh : c.k.veh;
      const at = v ? sim.traffic.pose(v, 2).front : null;
      if (c.kind === 'tractor') {
        // Only when it's true: its own crane is standing waiting while this tractor waits.
        const cr = sim.cranes[c.t.wi >= 0 ? sim.wis[c.t.wi].crane : 0] ?? sim.cranes[0];
        if (this.craneWaiting(cr) < 20) continue;
        const whose = sim.cranes.length > 1 ? `${cr.name}'s` : "Crane's";
        const n0 = this.normalFor(c);
        if (lv.n === 0 && w >= n0 + 90) { lv.n = w >= n0 + 240 ? 2 : 1; this.say(c.t.name, `${rs.name}${you}, I've been at ${st.name} ${mins(w)}. ${whose} waiting on me.`, lv.n === 2 ? 'bad' : 'warn', at); }
        else if (lv.n === 1 && w >= n0 + 240) { lv.n = 2; this.say(c.t.name, `Still sat at ${st.name}, ${mins(w)}. ${rs.name}?`, 'bad', at); }
      } else {
        const k = c.k;
        const n0 = this.normalFor(c);
        if (lv.n === 0 && w >= n0 + 240) { lv.n = w >= n0 + 600 ? 2 : 1; this.say(this.haulier(k), `Been sat at ${st.name} ${mins(w)}, mate. ${rs.name}${you}?`, lv.n === 2 ? 'bad' : 'warn', at); }
        else if (lv.n === 1 && w >= n0 + 600) { lv.n = 2; this.say(this.haulier(k), `${mins(w)} at ${st.name} now. I'm logging this with the office.`, 'bad', at); }
      }
    }
  }

  /** BACKLOG #57: the kind of TP visit and its normal hand-over. */
  handKind(c: Client): HandKind {
    const drop = !!this.sim.clientDrop(c);
    return c.kind === 'tractor' ? (drop ? 'tDrop' : 'tPick') : drop ? 'kDrop' : 'kPick';
  }
  normalFor(c: Client): number { return this.normal[this.handKind(c)]; }

  /** Is the reach stacker working for this vehicle now (its take or give, or digging out the box it wants)? */
  private rsServing(stand: number, c: Client): boolean {
    const sim = this.sim, zone = sim.layout.net.stands[stand].zone;
    const want = sim.clientWants(c), box = want ? sim.containers.get(want) : undefined;
    return sim.rs.some((r) => {
      const o = r.zone === zone ? r.current : null;
      if (!o) return false;
      if (o.k !== 'shift') return o.stand === stand;
      return !!box && box.loc.k === 'yard' && box.loc.bay === o.from.bay && box.loc.row === o.from.row;
    });
  }

  /** Learn the normal hand-over: the reach stacker's time working for the vehicle (not on others in between). */
  private learnHandOver(stand: number, c: Client | null, waiting: boolean): void {
    const occ = c ? (c.kind === 'tractor' ? c.t.id : c.k.id) : -1;
    let v = this.tpVisit.get(stand);
    if (v && (!waiting || v.occ !== occ)) {
      if (v.work > 0) {
        const k = v.kind, n = Math.min(++this.nHand[k], 30);
        this.normal[k] += (v.work - this.normal[k]) / (n + 5); // the prior counts as 5 visits
      }
      this.tpVisit.delete(stand); v = undefined;
    }
    if (!waiting || !c) return;
    if (!v) { v = { occ, kind: this.handKind(c), work: 0 }; this.tpVisit.set(stand, v); }
    if (this.rsServing(stand, c)) v.work += EVAL; // checked every EVAL s
  }

  private haulier(k: Truck): string { return `${k.plate} (${k.haulier})`; }

  private landside(): void {
    const sim = this.sim, ls = sim.landside, land = sim.layout.land;
    if (!ls || !land) return;
    const outside = this.onRoad().length;
    const o = this.held('outside', outside >= 1);
    this.episode('outside1', o >= 20, 300, () => this.say('Gate', `Queue's backed onto the public road: ${outside} truck${outside > 1 ? 's' : ''} outside the fence.`, 'warn', this.roadPos()));
    this.episode('outside4', outside >= 4, 300, () => this.say('Gate', `${outside} trucks on the public road now. Police will be on to us.`, 'bad', this.roadPos()));
    const wt = ls.trucks.filter((k) => k.state === 'waitTrouble').length;
    const tw = this.held('trouble', wt >= 1);
    this.episode('trouble', tw >= 30, 300, () => this.say('Trouble window', `All bays full, ${wt} waiting to get in.`, 'warn', { x: land.colX, y: land.troubleY }));
    for (const k of ls.trucks) {
      if (k.state === 'outside' || k.tGate < 0) continue;
      const on = sim.t - k.tArrive >= 35 * 60;
      if (on && !this.live.has(`visit${k.id}`)) {
        this.live.set(`visit${k.id}`, sim.t);
        this.say(this.haulier(k), `Thirty-five minutes since I joined your queue. That's my next job gone.`, 'bad', k.veh ? sim.traffic.pose(k.veh, 2).front : null);
      }
    }
    // Planner heads-up 5 min before a truck peak (REAL: the appointment system shows booked slots ahead).
    for (const [i, p] of (ls.peaks ?? []).entries()) {
      const key = `peak${i}`;
      if (!this.live.has(key) && sim.t >= p.from - 300 && sim.t < p.from) {
        this.live.set(key, sim.t);
        this.say('Planner', `Heads up: the appointment system shows a truck wave from ${this.hhmm(p.from)}, about ${p.mult}× normal for ${mins(p.to - p.from)}. Tidy up now.`, 'info', this.roadPos());
      }
    }
  }

  private hhmm(t: number): string {
    return `${String(Math.floor(t / 3600) % 24).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
  }

  // ------------------------------------------------------------------ health
  private sample(): void {
    const sim = this.sim, ls = sim.landside;
    const QUEUE = new Set(['outside', 'toGateLine', 'atGateLine', 'toGate']);
    const queue = ls ? ls.trucks.filter((k) => QUEUE.has(k.state)).length : 0;
    const outside = ls ? this.onRoad().length : 0;
    const recent = ls ? ls.done.filter((k) => k.tOut >= 0 && k.tGate >= 0 && !k.refused && sim.t - k.tOut <= 1800) : [];
    const turn = recent.length ? recent.reduce((a, k) => a + (k.tOut - k.tGate), 0) / recent.length / 60 : -1;
    const waitSum = sim.kpi.craneWaitTractor + sim.kpi.craneWaitYard;
    // With several cranes: the average share across the cranes working.
    const working = Math.max(1, sim.cranes.filter((c) => c.active && c.seq.length > 0).length);
    const craneWait = Math.min(100, (100 * (waitSum - this.lastWaitSum)) / SAMPLE / working);
    this.lastWaitSum = waitSum;
    const tpSum = sim.kpi.tpWait.reduce((a, b) => a + b, 0);
    const tpWait = (tpSum - this.last.tp) / SAMPLE;
    this.last.tp = tpSum;
    const cap = sim.yard.capacity();
    const fill = cap ? (100 * sim.yard.count()) / cap : 0;
    this.health.push({ t: sim.t, queue, outside, turn, craneWait, tpWait, fill, moves: sim.kpi.craneMovesTotal });
    if (this.health.length > KEEP) this.health.splice(0, this.health.length - KEEP);
  }
}
