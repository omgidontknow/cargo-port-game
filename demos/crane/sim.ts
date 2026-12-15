/**
 * "Feed the ship" demo sim (Phase 2 plan, owner questions Q1, Q3, Q4, Q5). Throwaway: its own tiny model,
 * nothing shared with src/sim. Deterministic from a seed. Times in game seconds.
 *
 * World (metres): the quay lane runs west along y=0 under the cranes; a one-way loop goes down the west side,
 * east along the yard road (y=YY) past four yard blocks, and back up the east side. Tractors follow each other
 * on the loop (never closer than GAP_T) and pull off into side lanes under a crane or at a block's transfer
 * point. A tractor that finds its side lane full drives on round the loop.
 *
 * REAL: cranes share one rail, can't pass and keep a gap; bay order deck off -> hatch off -> hold out -> hold
 * in -> hatch on -> deck on; the ship sails when the last ("long") crane finishes; dedicated gangs vs pooling.
 * SIMPLIFIED: any load box fits any load slot of its bay; the crane split is fixed at the start.
 * INVENTED: all times, distances and the berth window.
 */

export type Mode = 'gang' | 'hand' | 'pool';
export interface Config { bays: number; cranes: number; tractors: number; mode: Mode; seed: number }

export const P = 14; // bay pitch, m (40' bays, Feeder class)
export const CRANE_GAP = 32; // min distance between crane centres, m (unverified: crane width vs bay pitch)
export const XW = 0, XE = 280, YY = 170;
export const L = 2 * (XE - XW) + 2 * YY; // loop length
export const GAP_T = 19; // min distance between tractors on the loop
const V = 4.2; // tractor speed, m/s (15 km/h; laden, with junctions and give-ways)
const GANTRY_V = 0.7; // m/s
const T_LIFT = 55, T_HAND = 15, T_RET = 22, T_HATCH = 150; // crane cycle parts
const T_YARD = 80; // yard crane move at a block transfer point
const DOCK_CAP = 3;
export const SHIP_X0 = 60;
export const BLOCK_X = [40, 110, 180, 250];
export const POOL_S = (XE - XW) + 12; // pool entrance on the west side

export type Task = { k: 'dis' | 'load' | 'hatchOff' | 'hatchOn'; deck: boolean };
export interface Bay { i: number; no: number; x: number; tasks: Task[]; done: number; crane: number; deckOn: number; holdOn: number; deckOut: number; holdOut: number; hatch: 'closed' | 'off' }
export interface Crane {
  id: number; name: string; x: number; tx: number; bays: number[]; bay: number; // current bay index or -1
  state: 'gantry' | 'work' | 'blocked' | 'done';
  phase: 'idle' | 'lift' | 'hand' | 'place' | 'ret' | 'hatch'; t: number; // phase timer
  wait: number; blocked: number; moves: number; finishedAt: number; cycleAvg: number; lastMoveT: number;
  holding: boolean; // discharge box in the spreader, waiting for an empty tractor
  yielding: boolean; // moving aside so a neighbour can reach its bay
}
export type JobK = 'dis' | 'load';
export interface Job { k: JobK; crane: number; block: number; phase: 'toCrane' | 'toBlock' | 'atCrane' | 'atBlock'; laden: boolean }
export interface Tractor {
  id: number; name: string; s: number; where: 'loop' | 'dock' | 'pool' | 'merge';
  dock: { kind: 'crane' | 'block'; id: number; lane: number } | null;
  job: Job | null; gang: number; next: number; // next: one-shot crane override (-1 none)
  waitOrders: number; // seconds waiting for the player's orders (hand mode)
  emptyM: number; misses: number; poolSlot: number;
}
export interface Block { id: number; name: string; x: number; queue: number[]; t: number; busy: number; moves: number }
export interface Call { t: number; who: string; msg: string; lv: 'good' | 'info' | 'warn' | 'bad' }

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class ShipSim {
  t = 0;
  cfg: Config;
  bays: Bay[] = [];
  cranes: Crane[] = [];
  tractors: Tractor[] = [];
  blocks: Block[] = [];
  calls: Call[] = [];
  window: number; // sail-by time (s)
  done = false;
  private r: () => number;
  private loadBlock = new Map<string, number>(); // `${bay}:${n}` -> block of the n-th load box of a bay
  private lastCall = new Map<string, number>();

  constructor(cfg: Config) {
    this.cfg = cfg;
    this.r = rng(cfg.seed * 7919 + cfg.bays * 31 + cfg.cranes);
    const r = this.r;
    const ints = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
    for (let i = 0; i < cfg.bays; i++) {
      const deckOut = ints(3, 7), holdOut = ints(3, 8), holdIn = ints(3, 8), deckIn = ints(3, 7);
      const tasks: Task[] = [];
      for (let k = 0; k < deckOut; k++) tasks.push({ k: 'dis', deck: true });
      tasks.push({ k: 'hatchOff', deck: false });
      for (let k = 0; k < holdOut; k++) tasks.push({ k: 'dis', deck: false });
      for (let k = 0; k < holdIn; k++) tasks.push({ k: 'load', deck: false });
      tasks.push({ k: 'hatchOn', deck: false });
      for (let k = 0; k < deckIn; k++) tasks.push({ k: 'load', deck: true });
      this.bays.push({ i, no: 2 + 4 * i, x: SHIP_X0 + 10 + i * P, tasks, done: 0, crane: -1, deckOn: deckOut, holdOn: holdOut, deckOut: 0, holdOut: 0, hatch: 'closed' });
      for (let n = 0; n < holdIn + deckIn; n++) this.loadBlock.set(`${i}:${n}`, Math.floor(r() * 4));
    }
    BLOCK_X.forEach((x, id) => this.blocks.push({ id, name: 'ABCD'[id], x, queue: [], t: 0, busy: 0, moves: 0 }));
    this.split();
    for (let i = 0; i < cfg.tractors; i++) {
      this.tractors.push({ id: i, name: `T${i + 1}`, s: POOL_S, where: 'pool', dock: null, job: null, gang: cfg.mode === 'gang' ? i % cfg.cranes : -1, next: -1, waitOrders: 0, emptyM: 0, misses: 0, poolSlot: i });
    }
    const moves = this.bays.reduce((a, b) => a + b.tasks.length, 0);
    // Berth window: the ship's moves at 27 moves/h per crane plus 20 minutes (INVENTED).
    this.window = Math.round(((moves / (27 * cfg.cranes)) * 3600 + 1200) / 300) * 300;
    this.say('Planner', `${this.cranes.length} cranes on ${cfg.bays} bays, ${moves} moves. Sail by ${clock(this.window)}.`, 'info');
  }

  // ---------------------------------------------------------------- crane split and start positions
  private split(): void {
    const k = this.cfg.cranes, w = this.bays.map((b) => b.tasks.length);
    const total = w.reduce((a, b) => a + b, 0);
    const groups: number[][] = [];
    let cur: number[] = [], acc = 0, g = 0;
    for (let i = 0; i < w.length; i++) {
      const left = w.length - i, need = k - g - 1;
      cur.push(i); acc += w[i];
      if (g < k - 1 && (acc >= (total * (g + 1)) / k - w[i] / 2 || left - 1 === need)) { groups.push(cur); cur = []; g++; }
    }
    if (cur.length) groups.push(cur);
    while (groups.length < k) groups.push([]);
    // Start bays: the combination with the widest smallest gap, preferring each group's first bay.
    let best: number[] = groups.map((gr) => gr[0] ?? 0), bestScore = -Infinity;
    const rec = (ci: number, pick: number[]) => {
      if (ci === k) {
        const xs = pick.map((b) => this.bays[b].x);
        let minGap = Infinity;
        for (let i = 1; i < xs.length; i++) minGap = Math.min(minGap, xs[i] - xs[i - 1]);
        const score = Math.min(minGap, CRANE_GAP) * 100 - pick.reduce((a, b, i) => a + groups[i].indexOf(b), 0);
        if (score > bestScore) { bestScore = score; best = [...pick]; }
        return;
      }
      for (const b of groups[ci]) rec(ci + 1, [...pick, b]);
    };
    rec(0, []);
    for (let c = 0; c < k; c++) {
      const x = this.bays[best[c]].x;
      this.cranes.push({ id: c, name: `STS${c + 1}`, x, tx: x, bays: groups[c], bay: -1, state: 'blocked', phase: 'idle', t: 0, wait: 0, blocked: 0, moves: 0, finishedAt: -1, cycleAvg: 95, lastMoveT: 0, holding: false, yielding: false });
      for (const b of groups[c]) this.bays[b].crane = c;
    }
    for (const c of this.cranes) this.pickBay(c, best[c.id]);
  }

  private pickBay(c: Crane, prefer = -1): void {
    const left = c.bays.filter((b) => this.bays[b].done < this.bays[b].tasks.length);
    if (!left.length) {
      for (const t of this.tractors) if (t.where === 'dock' && t.dock?.kind === 'crane' && t.dock.id === c.id) this.leaveDock(t, true);
      c.state = 'done'; c.bay = -1; c.finishedAt = this.t; this.say(c.name, `last move done at ${clock(this.t)}.`, 'good'); this.checkDone(); return; }
    const ok = left.filter((b) => this.reachable(c, this.bays[b].x));
    if (!ok.length) { c.state = 'blocked'; c.bay = -1; return; }
    let pick = ok.includes(prefer) ? prefer : ok[0];
    for (const b of ok) if (Math.abs(this.bays[b].x - c.x) < Math.abs(this.bays[pick].x - c.x)) pick = b;
    c.bay = pick; c.tx = this.bays[pick].x; c.state = Math.abs(c.tx - c.x) < 0.01 ? 'work' : 'gantry'; c.phase = 'idle'; c.t = 0;
  }

  /** A crane may head for x if it keeps the gap to its neighbours' positions and targets, and doesn't pass them. */
  private reachable(c: Crane, x: number): boolean {
    for (const o of this.cranes) {
      if (o === c) continue;
      const west = o.id < c.id;
      for (const ox of [o.x, o.tx]) {
        if (west && x - ox < CRANE_GAP) return false;
        if (!west && ox - x < CRANE_GAP) return false;
      }
    }
    return true;
  }

  /**
   * A blocked crane asks an idle neighbour (blocked, or finished) to move aside. When two blocked cranes block
   * each other, the one with less work left gives way (the long crane keeps its place). A working neighbour
   * is never moved: the blocked crane waits for it (REAL: crane interference).
   */
  private makeRoom(c: Crane): void {
    const left = c.bays.filter((b) => this.bays[b].done < this.bays[b].tasks.length);
    let target = -1;
    for (const b of left) if (target < 0 || Math.abs(this.bays[b].x - c.x) < Math.abs(this.bays[target].x - c.x)) target = b;
    if (target < 0) return;
    const x = this.bays[target].x;
    for (const n of this.cranes) {
      if (n === c || n.yielding || (n.state !== 'blocked' && n.state !== 'done')) continue;
      const east = n.id > c.id;
      if (east ? n.x - x >= CRANE_GAP : x - n.x >= CRANE_GAP) continue;
      if (n.state === 'blocked' && this.movesLeft(n) > this.movesLeft(c)) continue; // the long crane keeps its place
      let nx = east ? x + CRANE_GAP : x - CRANE_GAP;
      // Its other neighbour bounds how far it can go; the rail ends bound it too.
      for (const o of this.cranes) if (o !== n && o !== c) { if (east && o.id > n.id) nx = Math.min(nx, o.x - CRANE_GAP); if (!east && o.id < n.id) nx = Math.max(nx, o.x + CRANE_GAP); }
      nx = Math.max(8, Math.min(XE - 8, nx));
      if (Math.abs(nx - n.x) < 0.5) continue;
      n.tx = nx; n.yielding = n.state !== 'done'; if (n.state !== 'done') { n.state = 'gantry'; n.bay = -1; }
      this.say(n.name, `moving aside for ${c.name}.`, 'info', `yield${n.id}`);
    }
  }

  private checkDone(): void {
    if (this.cranes.every((c) => c.state === 'done')) {
      this.done = true;
      const late = this.t - this.window;
      this.say('Planner', late <= 0 ? `All cranes finished ${Math.round(-late / 60)} min inside the window. Lashing, then she sails.` : `All cranes finished ${Math.round(late / 60)} min after the window. The line will ask why.`, late <= 0 ? 'good' : 'bad');
    }
  }

  // ---------------------------------------------------------------- jobs
  /** Tractors heading for (or under) crane c with this kind of job. */
  inFlight(c: number, k: JobK): number { return this.tractors.filter((t) => t.job && t.job.crane === c && t.job.k === k && (k === 'load' || !t.job.laden)).length; }

  /** Remaining tasks of a kind in the crane's current bay, from its current task, as far as the run goes. */
  private run(c: Crane, k: JobK): number {
    if (c.bay < 0) return 0;
    const b = this.bays[c.bay];
    let n = 0;
    for (let i = b.done; i < b.tasks.length; i++) {
      const tk = b.tasks[i].k;
      if (tk === 'hatchOff' || tk === 'hatchOn') continue;
      if (tk !== k) { if (n === 0 && k === 'load') continue; break; }
      n++;
    }
    return n;
  }

  /** Can crane c use one more tractor for this kind of job right now? */
  jobFor(ci: number): JobK | null {
    const c = this.cranes[ci];
    if (c.state === 'done' || c.bay < 0) return null;
    const b = this.bays[c.bay];
    const disLeft = this.run(c, 'dis');
    const firstK = b.tasks.slice(b.done).find((x) => x.k === 'dis' || x.k === 'load')?.k;
    if (firstK === 'dis' && disLeft > this.inFlight(ci, 'dis') && this.inFlight(ci, 'dis') < 3) return 'dis';
    // Loads: once at most 2 discharges remain in the bay; up to 4 on their way.
    const disInBay = b.tasks.slice(b.done).filter((x) => x.k === 'dis').length;
    const loadsLeft = b.tasks.slice(b.done).filter((x) => x.k === 'load').length;
    const lf = this.inFlight(ci, 'load');
    if (disInBay <= 2 && loadsLeft > lf && lf < 4) return 'load';
    return null;
  }

  private loadsAssigned = new Map<number, number>(); // bay -> load boxes handed out
  private give(t: Tractor, ci: number, k: JobK): void {
    const c = this.cranes[ci];
    let block: number;
    if (k === 'dis') block = ci % 4 === 0 ? 1 : ci % 4 === 1 ? 2 : ci % 4 === 2 ? 3 : 0;
    else { const n = this.loadsAssigned.get(c.bay) ?? 0; this.loadsAssigned.set(c.bay, n + 1); block = this.loadBlock.get(`${c.bay}:${n}`) ?? 0; }
    t.job = { k, crane: ci, block, phase: k === 'dis' ? 'toCrane' : 'toBlock', laden: false };
    t.waitOrders = 0;
    if (t.where === 'pool') t.where = 'merge';
  }

  /** Free tractor: find work by mode. Returns true if it got a job. */
  private findWork(t: Tractor): boolean {
    const mode = this.cfg.mode;
    if (t.next >= 0) { const k = this.jobFor(t.next); if (k) { this.give(t, t.next, k); t.next = -1; return true; } }
    if (mode === 'gang') { const k = this.jobFor(t.gang); if (k) { this.give(t, t.gang, k); return true; } return false; }
    if (mode === 'pool') {
      // Greedy TOS dispatch: the nearest job along the loop (INVENTED stand-in for a real pooling optimiser).
      let best = -1, bd = Infinity, bk: JobK = 'dis';
      for (const c of this.cranes) {
        const k = this.jobFor(c.id); if (!k) continue;
        const target = k === 'dis' ? this.craneS(c) : this.blockS(this.nextLoadBlock(c));
        const d = (target - this.posS(t) + L) % L;
        if (d < bd) { bd = d; best = c.id; bk = k; }
      }
      if (best >= 0) { this.give(t, best, bk); return true; }
    }
    return false;
  }
  private nextLoadBlock(c: Crane): number { return this.loadBlock.get(`${c.bay}:${this.loadsAssigned.get(c.bay) ?? 0}`) ?? 0; }

  /** Player order: tractor -> crane (Q5 gesture). Returns a message for the player. */
  order(ti: number, ci: number): string {
    const t = this.tractors[ti], c = this.cranes[ci];
    if (!t || !c) return '';
    if (this.cfg.mode === 'gang') {
      if (t.gang === ci) return `${t.name} is already in ${c.name}'s gang.`;
      t.gang = ci;
      return `${t.name} joins ${c.name}'s gang${t.job ? ' after this job' : ''}.`;
    }
    if (c.state === 'done') return `${c.name} has finished.`;
    if (t.job) { t.next = ci; return `${t.name} goes to ${c.name} after this job.`; }
    const k = this.jobFor(ci);
    if (!k) { t.next = ci; return `${c.name} has nothing for a tractor yet: ${t.name} will go as soon as it has.`; }
    this.give(t, ci, k); t.next = -1;
    return `${t.name}: ${k === 'dis' ? 'empty to' : `collecting a box at block ${'ABCD'[t.job!.block]} for`} ${c.name}.`;
  }

  // ---------------------------------------------------------------- geometry
  craneS(c: Crane): number { return XE - c.x; }
  blockS(b: number): number { return (XE - XW) + YY + (BLOCK_X[b] - XW); }
  posS(t: Tractor): number {
    if (t.where === 'loop' || t.where === 'merge') return t.s;
    if (t.dock?.kind === 'crane') return this.craneS(this.cranes[t.dock.id]);
    if (t.dock?.kind === 'block') return this.blockS(t.dock.id);
    return POOL_S;
  }
  /** World position and heading of a tractor. */
  pos(t: Tractor): { x: number; y: number; vert: boolean } {
    if (t.where === 'dock' && t.dock) {
      if (t.dock.kind === 'crane') return { x: this.cranes[t.dock.id].x, y: -6 - t.dock.lane * 5.5, vert: false };
      return { x: BLOCK_X[t.dock.id], y: YY + 7 + t.dock.lane * 5.5, vert: false };
    }
    if (t.where === 'pool') { const col = t.poolSlot % 4, row = Math.floor(t.poolSlot / 4); return { x: XW + 14 + col * 5.5, y: 26 + row * 15, vert: true }; }
    return loopPos(t.s);
  }

  // ---------------------------------------------------------------- step
  step(dt: number): void {
    if (this.done) return;
    this.t += dt;
    for (const c of this.cranes) this.stepCrane(c, dt);
    for (const b of this.blocks) this.stepBlock(b, dt);
    this.stepTractors(dt);
    this.radio();
  }

  private stepCrane(c: Crane, dt: number): void {
    if (c.state === 'done' && Math.abs(c.tx - c.x) < 0.01) return;
    if (c.state === 'blocked') { c.blocked += dt; this.pickBay(c); if (c.state === 'blocked' && c.blocked > 0) this.makeRoom(c); return; }
    if (c.state === 'gantry' || c.state === 'done') {
      // Never closer than the gap to a neighbour (they can't pass on the shared rail).
      const dir = Math.sign(c.tx - c.x);
      let nx = c.x + dir * Math.min(GANTRY_V * dt, Math.abs(c.tx - c.x));
      for (const o of this.cranes) if (o !== c) {
        if (o.id > c.id) nx = Math.min(nx, o.x - CRANE_GAP);
        else nx = Math.max(nx, o.x + CRANE_GAP);
      }
      if (Math.abs(nx - c.x) < 1e-6 && Math.abs(c.tx - c.x) > 0.01) c.blocked += dt;
      c.x = nx;
      if (Math.abs(c.tx - c.x) < 0.01) {
        c.x = c.tx;
        if (c.state === 'done') return;
        if (c.yielding || c.bay < 0) { c.yielding = false; c.state = 'blocked'; c.bay = -1; }
        else { c.state = 'work'; c.phase = 'idle'; }
      }
      return;
    }
    const b = this.bays[c.bay];
    if (b.done >= b.tasks.length) { this.pickBay(c); return; }
    const task = b.tasks[b.done];
    c.t += dt;
    const under = this.tractors.filter((t) => t.where === 'dock' && t.dock?.kind === 'crane' && t.dock.id === c.id);
    // Empties left under a crane that has no discharges left in this bay go off to find other work.
    if (task.k !== 'dis' && !c.holding) for (const t of under) if (t.job?.k === 'dis' && !t.job.laden && this.run(c, 'dis') === 0) this.leaveDock(t, true);
    switch (c.phase) {
      case 'idle':
        if (task.k === 'hatchOff' || task.k === 'hatchOn') { c.phase = 'hatch'; c.t = 0; break; }
        if (task.k === 'dis') { c.phase = 'lift'; c.t = 0; break; }
        // Load: needs a tractor with a box under the crane.
        if (under.some((t) => t.job?.k === 'load' && t.job.laden)) { c.phase = 'hand'; c.t = 0; } else c.wait += dt;
        break;
      case 'hatch':
        if (c.t >= T_HATCH) { b.hatch = task.k === 'hatchOff' ? 'off' : 'closed'; this.finishTask(c, b); }
        break;
      case 'lift':
        if (c.t >= T_LIFT) { c.holding = true; const e = under.find((t) => t.job?.k === 'dis' && !t.job.laden); if (e) { c.phase = 'hand'; c.t = 0; } else c.wait += dt; }
        break;
      case 'hand':
        if (c.t >= T_HAND) {
          if (task.k === 'dis') {
            const e = under.find((t) => t.job?.k === 'dis' && !t.job.laden);
            if (!e) { c.phase = 'lift'; c.t = T_LIFT; break; }
            e.job!.laden = true; c.holding = false;
            if (task.deck) b.deckOn--; else b.holdOn--;
            this.leaveDock(e, false);
            c.phase = 'ret'; c.t = 0;
          } else {
            const l = under.find((t) => t.job?.k === 'load' && t.job.laden);
            if (!l) { c.phase = 'idle'; break; }
            l.job = null; this.leaveDock(l, true);
            c.phase = 'place'; c.t = 0;
          }
        }
        break;
      case 'place':
        if (c.t >= T_LIFT) { if (task.deck) b.deckOn++; else b.holdOn++; c.phase = 'ret'; c.t = 0; }
        break;
      case 'ret':
        if (c.t >= T_RET) this.finishTask(c, b);
        break;
    }
  }

  private finishTask(c: Crane, b: Bay): void {
    const task = b.tasks[b.done];
    b.done++; c.phase = 'idle'; c.t = 0;
    if (task.k === 'dis' || task.k === 'load') {
      c.moves++;
      const cyc = this.t - c.lastMoveT; c.lastMoveT = this.t;
      if (c.moves > 1) c.cycleAvg = c.cycleAvg * 0.8 + Math.min(cyc, 400) * 0.2;
    }
    if (b.done >= b.tasks.length) this.pickBay(c);
  }

  /** Forecast finish time of a crane (now + moves left x its recent cycle, plus hatch and gantry time). */
  forecast(c: Crane): number {
    if (c.state === 'done') return c.finishedAt;
    let moves = 0, hatches = 0;
    for (const bi of c.bays) { const b = this.bays[bi]; for (let i = b.done; i < b.tasks.length; i++) { if (b.tasks[i].k === 'hatchOff' || b.tasks[i].k === 'hatchOn') hatches++; else moves++; } }
    const bays = c.bays.filter((bi) => this.bays[bi].done < this.bays[bi].tasks.length).length;
    return this.t + moves * Math.max(c.cycleAvg, 92) + hatches * T_HATCH + Math.max(0, bays - 1) * 40;
  }
  movesLeft(c: Crane): number { let n = 0; for (const bi of c.bays) { const b = this.bays[bi]; for (let i = b.done; i < b.tasks.length; i++) if (b.tasks[i].k === 'dis' || b.tasks[i].k === 'load') n++; } return n; }
  longCrane(): number { let best = -1, bt = -1; for (const c of this.cranes) { if (c.state === 'done') continue; const f = this.forecast(c); if (f > bt) { bt = f; best = c.id; } } return best; }

  private stepBlock(b: Block, dt: number): void {
    const q = b.queue.filter((id) => { const t = this.tractors[id]; return t.where === 'dock' && t.dock?.kind === 'block' && t.dock.id === b.id; });
    b.queue = q;
    if (!q.length) { b.t = 0; return; }
    b.busy += dt; b.t += dt;
    if (b.t < T_YARD) return;
    b.t = 0; b.moves++;
    const t = this.tractors[q[0]];
    b.queue.shift();
    const j = t.job!;
    if (j.k === 'dis') { t.job = null; this.leaveDock(t, true); }
    else { j.laden = true; j.phase = 'toCrane'; this.leaveDock(t, false); }
  }

  /** Leave a side lane. `free`: the tractor has no job now and looks for one (it may stay for a load here). */
  private leaveDock(t: Tractor, free: boolean): void {
    const atBlock = t.dock?.kind === 'block' ? t.dock.id : -1;
    if (t.job?.k === 'dis' && t.job.laden) t.job.phase = 'toBlock';
    if (free) {
      t.job = null;
      if (this.findWork(t)) {
        // Dual cycle at the block: the new load is in this block, so stay and queue for the yard crane.
        if (atBlock >= 0 && t.job!.k === 'load' && t.job!.block === atBlock) { t.job!.phase = 'atBlock'; this.blocks[atBlock].queue.push(t.id); t.where = 'dock'; return; }
      }
    }
    const s = this.posS(t);
    t.where = 'merge'; t.s = s; t.dock = null;
  }

  private stepTractors(dt: number): void {
    // Hand mode: tractors with no job wait for orders in the pool; gang/pool: look for work.
    for (const t of this.tractors) {
      if (t.where === 'pool' && !t.job) { if (!this.findWork(t)) { if (this.cfg.mode === 'hand') t.waitOrders += dt; } }
      else if (t.where === 'loop' && !t.job && this.cfg.mode !== 'hand') this.findWork(t);
    }
    const onLoop = this.tractors.filter((t) => t.where === 'loop').sort((a, b) => a.s - b.s);
    // Merging: join the loop when there's room ahead and behind.
    for (const t of this.tractors) {
      if (t.where !== 'merge') continue;
      const s = t.s;
      const clear = onLoop.every((o) => { const ahead = (o.s - s + L) % L, behind = (s - o.s + L) % L; return ahead >= GAP_T && behind >= GAP_T; });
      if (clear) { t.where = 'loop'; onLoop.push(t); onLoop.sort((a, b) => a.s - b.s); }
    }
    // Car-following on the loop, front to back (compute from positions at the start of the step).
    const pos = new Map(onLoop.map((t) => [t.id, t.s]));
    for (const t of onLoop) {
      let gap = Infinity;
      for (const o of onLoop) if (o !== t) { const d = (pos.get(o.id)! - pos.get(t.id)! + L) % L; if (d > 0 && d < gap) gap = d; }
      const move = Math.max(0, Math.min(V * dt, gap - GAP_T));
      const s0 = t.s;
      t.s = (t.s + move) % L;
      if (!t.job || !t.job.laden) t.emptyM += move;
      this.arrive(t, s0, move);
    }
  }

  private passed(s0: number, move: number, target: number): boolean { const d = (target - s0 + L) % L; return d <= move && move > 0; }

  private arrive(t: Tractor, s0: number, move: number): void {
    const j = t.job;
    if (!j) {
      if (this.passed(s0, move, POOL_S)) { t.where = 'pool'; t.s = POOL_S; t.poolSlot = this.freePoolSlot(t); }
      return;
    }
    if (j.phase === 'toCrane') {
      const c = this.cranes[j.crane];
      if (c.state === 'done') { t.job = null; return; }
      if (c.state === 'work' || c.state === 'gantry' || c.state === 'blocked') {
        if (this.passed(s0, move, this.craneS(c))) {
          const bay = c.bay >= 0 ? this.bays[c.bay] : null;
          const disLeft = bay ? bay.tasks.slice(bay.done).some((x) => x.k === 'dis') : false;
          const loadsDocked = this.tractors.filter((o) => o.where === 'dock' && o.dock?.kind === 'crane' && o.dock.id === c.id && o.job?.k === 'load').length;
          // While discharges remain, a load box may hold only one lane, so empties can still get under.
          const lane = j.k === 'load' && (disLeft || c.state !== 'work') && loadsDocked >= 1 ? -1 : this.freeLane('crane', c.id);
          if (lane >= 0) { t.where = 'dock'; t.dock = { kind: 'crane', id: c.id, lane }; j.phase = 'atCrane'; }
          else { t.misses++; this.say(t.name, `no room under ${c.name}, going round.`, 'warn', `miss${c.id}`); }
        }
      }
    } else if (j.phase === 'toBlock') {
      if (this.passed(s0, move, this.blockS(j.block))) {
        const lane = this.freeLane('block', j.block);
        if (lane >= 0) { t.where = 'dock'; t.dock = { kind: 'block', id: j.block, lane }; j.phase = 'atBlock'; this.blocks[j.block].queue.push(t.id); }
        else { t.misses++; this.say(t.name, `block ${'ABCD'[j.block]} is full, going round.`, 'warn', `missb${j.block}`); }
      }
    }
  }

  private freeLane(kind: 'crane' | 'block', id: number): number {
    const used = new Set(this.tractors.filter((t) => t.where === 'dock' && t.dock?.kind === kind && t.dock.id === id).map((t) => t.dock!.lane));
    for (let l = 0; l < DOCK_CAP; l++) if (!used.has(l)) return l;
    return -1;
  }
  private freePoolSlot(t: Tractor): number {
    const used = new Set(this.tractors.filter((o) => o !== t && o.where === 'pool').map((o) => o.poolSlot));
    for (let i = 0; ; i++) if (!used.has(i)) return i;
  }

  // ---------------------------------------------------------------- radio
  private say(who: string, msg: string, lv: Call['lv'], key?: string): void {
    if (key) { const last = this.lastCall.get(key) ?? -1e9; if (this.t - last < 240) return; this.lastCall.set(key, this.t); }
    this.calls.push({ t: this.t, who, msg, lv });
    if (this.calls.length > 40) this.calls.shift();
  }
  private radio(): void {
    for (const c of this.cranes) {
      const waiting = this.craneWaiting(c);
      if (waiting > 60) this.say(c.name, waiting > 180 ? `still waiting on a tractor, ${Math.round(waiting / 60)} min now.` : 'waiting on a tractor.', waiting > 180 ? 'bad' : 'warn', `wait${c.id}${waiting > 180 ? 'b' : ''}`);
      if (c.state === 'blocked' && c.blocked > 30) this.say(c.name, `can't get to my next bay: too close to the crane next door.`, 'warn', `blk${c.id}`);
    }
    if (this.cfg.mode === 'hand') {
      const idle = this.tractors.filter((t) => t.waitOrders > 45);
      if (idle.length) this.say('Pool', `${idle.map((t) => t.name).join(', ')} waiting for orders.`, 'warn', 'idle');
    }
  }
  private waitStart = new Map<number, number>();
  /** How long the crane has been waiting for a tractor right now (s). */
  craneWaiting(c: Crane): number {
    const b = c.bay >= 0 ? this.bays[c.bay] : null;
    const task = b && b.done < b.tasks.length ? b.tasks[b.done] : null;
    const w = c.state === 'work' && task && ((task.k === 'load' && c.phase === 'idle') || (task.k === 'dis' && c.phase === 'lift' && c.t >= T_LIFT));
    if (!w) { this.waitStart.delete(c.id); return 0; }
    if (!this.waitStart.has(c.id)) this.waitStart.set(c.id, this.t);
    return this.t - this.waitStart.get(c.id)!;
  }
}

/** Position on the loop. */
export function loopPos(s: number): { x: number; y: number; vert: boolean } {
  const W = XE - XW;
  s = ((s % L) + L) % L;
  if (s < W) return { x: XE - s, y: 0, vert: false };
  if (s < W + YY) return { x: XW, y: s - W, vert: true };
  if (s < 2 * W + YY) return { x: XW + (s - W - YY), y: YY, vert: false };
  return { x: XE, y: YY - (s - 2 * W - YY), vert: true };
}

export function clock(t: number): string {
  const m = Math.floor(t / 60) + 2 * 60; // shift starts 02:00
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
