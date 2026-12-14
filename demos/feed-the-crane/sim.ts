/**
 * "Feed the crane": a throwaway fun-test demo (not the game sim). Two ship-to-shore cranes work a ship; four
 * tractors (never enough) on a one-way loop carry boxes between the cranes and three yard blocks. The player
 * dispatches by hand. v2 adds the choices: which crane to starve (the long crane sets when the ship sails) and
 * dual cycling (drop an import at a block, pick up an export there for the other crane).
 * Question it answers: is keeping cranes fed under time pressure fun? (pillars P1, P3, P6).
 * Everything here is SIMPLIFIED: compressed times (about ×6), one-way loop, fixed crane sequences.
 * Deterministic from a seed; fixed step; no DOM.
 */
export type Vec = { x: number; y: number };
export type BlockId = 0 | 1 | 2;
/** A block, or -1 for an import that hasn't been given one yet. */
export type BlockOrNone = BlockId | -1;
export const BLOCK_NAMES = ['A', 'B', 'C'];

// --------------------------------------------------------------------------- geometry
export class Path {
  readonly cum: number[] = [0];
  readonly L: number;
  constructor(readonly pts: Vec[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    this.L = this.cum[this.cum.length - 1];
  }
  at(s: number): { p: Vec; h: number } {
    s = ((s % this.L) + this.L) % this.L;
    let lo = 0, hi = this.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; }
    const a = this.pts[lo], b = this.pts[hi], seg = this.cum[hi] - this.cum[lo] || 1, f = (s - this.cum[lo]) / seg;
    return { p: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, h: Math.atan2(b.y - a.y, b.x - a.x) };
  }
  project(q: Vec): number {
    let best = 0, bd = Infinity;
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1], b = this.pts[i], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
      const f = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
      const d = Math.hypot(a.x + dx * f - q.x, a.y + dy * f - q.y);
      if (d < bd) { bd = d; best = this.cum[i - 1] + Math.sqrt(l2) * f; }
    }
    return best;
  }
}

/** One-way loop, clockwise on screen: quay side (top) eastbound, yard side (bottom) westbound. */
export const LOOP_Y0 = 64, LOOP_Y1 = 196, LOOP_X0 = 40, LOOP_X1 = 290;
function loopPath(): Path {
  const r = 20, pts: Vec[] = [];
  const arc = (cx: number, cy: number, a0: number) => { for (let i = 0; i <= 8; i++) { const a = a0 + (Math.PI / 2) * (i / 8); pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }); } };
  arc(LOOP_X0 + r, LOOP_Y0 + r, Math.PI); // top-left
  arc(LOOP_X1 - r, LOOP_Y0 + r, -Math.PI / 2); // top-right
  arc(LOOP_X1 - r, LOOP_Y1 - r, 0); // bottom-right
  arc(LOOP_X0 + r, LOOP_Y1 - r, Math.PI / 2); // bottom-left
  pts.push({ ...pts[0] });
  return new Path(pts);
}

// --------------------------------------------------------------------------- state
export const TUNE = {
  dt: 0.05, length: 210, tractors: 8,
  /** Crane work lists: D = discharge, L = load. Mid-ship the cranes dual cycle (alternate D and L). */
  plan: ['DDLDLDLDLDLDLL', 'DLDLDLDLDLDLDLLL'],
  vmax: 38, acc: 12, dec: 22, spacing: 17, rampSpeed: 10,
  cranePrep: 5, craneHand: 2.5, blockPick: 4, blockDrop: 3,
  sts2Start: 15, starve: 12, typicalCycle: 12, nagAfter: 4,
  /** Medal finish times (s), tuned from bots that react in about 1.5 s and 2.5 s. */
  gold: 175, silver: 190, breakFrom: 95, breakTo: 125, breakBlock: 1 as BlockId,
};

export interface Move { kind: 'DSCH' | 'LOAD'; block: BlockId; tractor: number; done: boolean }
export interface Crane {
  id: number; name: string; x: number; moves: Move[]; k: number;
  phase: 'off' | 'prep' | 'ready' | 'hand' | 'done'; t: number; startAt: number;
  waitTotal: number; waitNow: number; called: boolean; lane: number[]; doneAt: number; hands: number[];
}
export interface Block { id: BlockId; name: string; x: number; lane: number[]; busy: number; serving: number; fill: number }
export type StandRef = { k: 'crane' | 'block' | 'pool'; i: number };
export interface Job { crane: number; move: number; kind: 'DSCH' | 'LOAD'; block: BlockOrNone; leg: 0 | 1 }
export interface Anim { from: Vec; to: Vec; t0: number; dur: number; fromH: number; toH: number }
export interface Tractor {
  id: number; name: string; mode: 'loop' | 'bay'; s: number; v: number;
  job: Job | null; next: number; load: { kind: 'DSCH' | 'LOAD'; block: BlockOrNone } | null;
  stand: StandRef | null; slot: number; pos: Vec; h: number; anim: Anim | null; leaving: boolean;
  target: StandRef | null; passes: number; trips: number; duals: number;
  /** When it last ran out of orders (-1: has a job); total time spent waiting for orders. */
  idleSince: number; idleTotal: number; nagged: boolean;
}
export interface Radio { t: number; who: string; msg: string; level: 'info' | 'warn' | 'bad' | 'good' }

export interface Stand { ref: StandRef; entryS: number; exitS: number; slots: Vec[]; h: number }

export class Demo {
  t = 0;
  readonly path = loopPath();
  cranes: Crane[] = [];
  blocks: Block[] = [];
  tractors: Tractor[] = [];
  pool: number[] = [];
  radio: Radio[] = [];
  over = false;
  private rng: () => number;
  private stands = new Map<string, Stand>();

  constructor(readonly seed = 1) {
    this.rng = mulberry32(seed);
    const plan = (seq: string): Move[] => [...seq].map((ch) => ({ kind: ch === 'D' ? 'DSCH' : 'LOAD', block: Math.floor(this.rng() * 3) as BlockId, tractor: -1, done: false }));
    this.cranes = [
      { id: 0, name: 'STS1', x: 110, moves: plan(TUNE.plan[0]), k: 0, phase: 'off', t: 0, startAt: 0, waitTotal: 0, waitNow: 0, called: false, lane: [-1, -1, -1], doneAt: -1, hands: [] },
      { id: 1, name: 'STS2', x: 215, moves: plan(TUNE.plan[1]), k: 0, phase: 'off', t: 0, startAt: TUNE.sts2Start, waitTotal: 0, waitNow: 0, called: false, lane: [-1, -1, -1], doneAt: -1, hands: [] },
    ];
    this.blocks = [250, 165, 80].map((x, i) => ({ id: i as BlockId, name: `Block ${BLOCK_NAMES[i]}`, x, lane: [-1, -1, -1], busy: 0, serving: -1, fill: 0.45 + this.rng() * 0.3 }));
    const P = this.path;
    // Single-file lanes beside the loop; slot 0 is the front (under the crane / at the machine).
    for (const c of this.cranes) this.stands.set(`crane${c.id}`, { ref: { k: 'crane', i: c.id }, entryS: P.project({ x: c.x - 56, y: LOOP_Y0 }), exitS: P.project({ x: c.x + 24, y: LOOP_Y0 }), slots: [0, 1, 2].map((i) => ({ x: c.x - i * 17, y: LOOP_Y0 - 18 })), h: 0 });
    for (const b of this.blocks) this.stands.set(`block${b.id}`, { ref: { k: 'block', i: b.id }, entryS: P.project({ x: b.x + 40, y: LOOP_Y1 }), exitS: P.project({ x: b.x - 40, y: LOOP_Y1 }), slots: [0, 1, 2].map((i) => ({ x: b.x - 17 + i * 17, y: LOOP_Y1 + 17 })), h: Math.PI });
    for (let i = 0; i < 6; i++) {
      const y = LOOP_Y1 - 30 - i * 18;
      this.stands.set(`pool${i}`, { ref: { k: 'pool', i }, entryS: P.project({ x: LOOP_X0, y: y + 7 }), exitS: P.project({ x: LOOP_X0, y: y - 7 }), slots: [{ x: LOOP_X0 - 22, y }], h: Math.PI });
      this.pool.push(-1);
    }
    for (let i = 0; i < TUNE.tractors; i++) {
      // The pool has 6 stalls; any more tractors start parked at the back of a block lane.
      const ref: StandRef = i < this.pool.length ? { k: 'pool', i } : { k: 'block', i: (i - this.pool.length) % 3 };
      const slot = ref.k === 'pool' ? 0 : 2;
      const st = this.stand(ref);
      if (ref.k === 'pool') this.pool[i] = i; else this.blocks[ref.i].lane[slot] = i;
      this.tractors.push({ id: i, name: `T${i + 1}`, mode: 'bay', s: 0, v: 0, job: null, next: -1, load: null, stand: ref, slot, pos: st.slots[slot], h: st.h, anim: null, leaving: false, target: ref, passes: 0, trips: 0, duals: 0, idleSince: 0, idleTotal: 0, nagged: true });
    }
    this.say('Ops', 'STS1 starting on the ship. Tap a tractor, then a crane, to send it.', 'info');
  }

  stand(r: StandRef): Stand { return this.stands.get(`${r.k}${r.i}`)!; }
  allStands(): Stand[] { return [...this.stands.values()]; }
  private say(who: string, msg: string, level: Radio['level']): void { this.radio.push({ t: this.t, who, msg, level }); if (this.radio.length > 60) this.radio.shift(); }
  broken(b: Block): boolean { return b.id === TUNE.breakBlock && this.t >= TUNE.breakFrom && this.t < TUNE.breakTo; }
  movesDone(): number { return this.cranes.reduce((a, c) => a + c.moves.filter((m) => m.done).length, 0); }
  movesTotal(): number { return this.cranes.reduce((a, c) => a + c.moves.length, 0); }
  nextFree(c: Crane): number { return c.moves.findIndex((m) => m.tractor < 0 && !m.done); }

  /** Seconds this crane still needs if it never waits again (its own work only). */
  earliest(c: Crane): number {
    if (c.phase === 'done') return 0;
    const cyc = TUNE.cranePrep + TUNE.craneHand, left = c.moves.length - c.k;
    if (c.phase === 'off') return c.startAt - this.t + left * cyc;
    if (c.phase === 'prep') return c.t + TUNE.craneHand + (left - 1) * cyc;
    if (c.phase === 'ready') return TUNE.craneHand + (left - 1) * cyc;
    return c.t + (left - 1) * cyc;
  }
  /** When this crane will finish at its recent pace (time between its last few moves, the current gap included).
   * Before it has a pace, assume a typical tractor-fed cycle. INVENTED estimate for the demo. */
  projected(c: Crane): number {
    if (c.phase === 'done') return c.doneAt;
    const h = c.hands.slice(-4), left = c.moves.length - c.k;
    const since = h.length ? this.t - h[h.length - 1] : 0;
    let pace = TUNE.typicalCycle;
    if (h.length >= 2) pace = (h[h.length - 1] - h[0]) / (h.length - 1);
    pace = Math.min(45, Math.max(pace, since, TUNE.cranePrep + TUNE.craneHand)); // capped: a long stall isn't the new pace
    const t0 = Math.max(this.t, c.startAt);
    return Math.max(this.t + this.earliest(c), t0 + left * pace - Math.min(since, pace));
  }
  /** Time to spare before the ship sails at this crane's recent pace. Negative: it will be late. */
  slack(c: Crane): number { return TUNE.length - this.projected(c); }
  /** The crane that decides when the ship can sail (least slack). */
  longCrane(): Crane | null {
    const live = this.cranes.filter((c) => c.phase !== 'done');
    return live.length ? live.reduce((a, b) => (this.slack(b) < this.slack(a) ? b : a)) : null;
  }
  /** Where the tractor will be when its current job ends: at a block (after dropping an import), under a crane
   * (after handing over an export), or wherever it stands now if it has no job. */
  endsAt(tr: Tractor): StandRef | null {
    const j = tr.job;
    if (!j) return tr.mode === 'bay' ? tr.stand : null;
    if (j.kind === 'DSCH') return j.block >= 0 ? { k: 'block', i: j.block } : null;
    return { k: 'crane', i: j.crane };
  }
  /** Index of the move a dual cycle would give this tractor at crane c from where it stands (-1: none). */
  private dualMove(tr: Tractor, c: Crane): number {
    if (tr.mode !== 'bay' || !tr.stand || tr.load) return -1;
    return this.dualFrom(tr.stand, c);
  }
  private dualFrom(at: StandRef, c: Crane, now = true): number {
    if (at.k === 'block') return c.moves.findIndex((m) => m.kind === 'LOAD' && !m.done && m.tractor < 0 && m.block === at.i);
    if (at.k === 'crane' && at.i === c.id) {
      // Only when the crane's very next move is a discharge (otherwise the tractor would block its lane).
      const k = c.moves.findIndex((m, i) => i >= c.k && m.kind === 'DSCH' && m.tractor < 0);
      return k >= 0 && (!now || c.moves[c.k]?.kind === 'DSCH') ? k : -1;
    }
    return -1;
  }
  /** Would giving this tractor crane c as its next job be a dual cycle? Says where it would happen. */
  dualAt(tr: Tractor, c: Crane): 'block' | 'crane' | null {
    const at = this.endsAt(tr);
    if (!at || at.k === 'pool' || (!tr.job && tr.load)) return null;
    return this.dualFrom(at, c, !tr.job) >= 0 ? (at.k as 'block' | 'crane') : null;
  }
  /** Export boxes still to be fetched for a crane, by block (in sequence order). */
  /** Would an import dropped at block b set up a dual cycle (some crane still needs an export from b)? */
  exportsAt(b: number): number { return this.cranes.reduce((n, c) => n + c.moves.filter((m) => m.kind === 'LOAD' && !m.done && m.tractor < 0 && m.block === b).length, 0); }
  loadsLeft(c: Crane): BlockId[] { return c.moves.filter((m) => m.kind === 'LOAD' && !m.done && m.tractor < 0).map((m) => m.block); }

  // --------------------------------------------------------------------------- commands
  /** Send a tractor to a crane: now if it is free, otherwise as its next job. Returns an error or null. */
  assign(trId: number, craneId: number): string | null {
    const tr = this.tractors[trId], c = this.cranes[craneId];
    if (!tr || !c) return 'no such tractor or crane';
    if (this.over) return 'the shift is over';
    if (this.nextFree(c) < 0) return `${c.name} has no more moves to hand out`;
    if (this.needsBlock(tr)) return `${tr.name} has an import on: tap a block for it first`;
    if (tr.job) { tr.next = craneId; return null; }
    this.startJob(tr, craneId);
    return null;
  }
  /** Is this tractor holding an import and waiting to be told which block it goes to? */
  needsBlock(tr: Tractor): boolean { return !!tr.job && tr.job.kind === 'DSCH' && tr.job.leg === 1 && tr.job.block < 0; }
  /** Is this tractor waiting for any order (no job, or an import with no block)? */
  waiting(tr: Tractor): boolean { return (!tr.job && tr.target?.k !== 'pool' && tr.stand?.k !== 'pool') || this.needsBlock(tr); }
  /** Tell a tractor holding an import which yard block to take it to. */
  sendTo(trId: number, b: number): string | null {
    const tr = this.tractors[trId], bl = this.blocks[b];
    if (!tr || !bl) return 'no such tractor or block';
    if (!this.needsBlock(tr)) return tr.job ? `${tr.name} already knows where it's going` : `${tr.name} has no import: send it to a crane`;
    tr.job!.block = b as BlockId; tr.load!.block = b as BlockId;
    if (tr.idleSince >= 0) { tr.idleTotal += this.t - tr.idleSince; tr.idleSince = -1; }
    this.retarget(tr);
    return null;
  }
  /** Send a tractor with no job off to the pool, out of everyone's way. */
  park(trId: number): string | null {
    const tr = this.tractors[trId];
    if (!tr) return 'no such tractor';
    if (tr.job) return `${tr.name} is busy`;
    if (tr.stand?.k === 'pool') return `${tr.name} is already in the pool`;
    tr.target = { k: 'pool', i: -1 }; tr.next = -1; tr.nagged = true;
    return null;
  }
  cancelNext(trId: number): void { const tr = this.tractors[trId]; if (tr) tr.next = -1; }

  private startJob(tr: Tractor, craneId: number): void {
    const c = this.cranes[craneId];
    let mi = this.nextFree(c);
    if (mi < 0) return;
    // Dual cycling: no empty leg if the tractor can take a box where it already is.
    // At a block: an export for this crane stored here. Under this crane: its next import.
    // (The crane takes boxes of one kind in any order here: SIMPLIFIED, see the demo notes.)
    const dual = this.dualMove(tr, c);
    if (dual >= 0) {
      mi = dual; tr.duals++;
      this.say(tr.name, tr.stand!.k === 'block' ? `Dual cycle: ${c.name}'s export is right here at ${this.blocks[tr.stand!.i].name}. No empty run.` : `Dual cycle: ${c.name} gives me an import straight back. No empty run.`, 'good');
    }
    const m = c.moves[mi];
    m.tractor = tr.id;
    if (tr.idleSince >= 0) { tr.idleTotal += this.t - tr.idleSince; tr.idleSince = -1; }
    tr.job = { crane: craneId, move: mi, kind: m.kind, block: m.block, leg: 0 };
    tr.trips++;
    this.retarget(tr);
  }

  private retarget(tr: Tractor): void {
    const j = tr.job;
    if (!j) {
      if (tr.next >= 0) { const n = tr.next; tr.next = -1; this.startJob(tr, n); if (tr.job) return; }
      // No orders: stop right where it is and wait (in a lane, it blocks everyone behind it).
      tr.target = tr.mode === 'bay' ? tr.stand : { k: 'pool', i: -1 };
      if (tr.idleSince < 0) { tr.idleSince = this.t; tr.nagged = false; }
      return;
    }
    if (j.kind === 'DSCH' && j.leg === 1 && j.block < 0) {
      // Holding an import with nowhere to go yet: it waits under the crane, and the crane can't work past it.
      tr.target = tr.stand;
      if (tr.idleSince < 0) { tr.idleSince = this.t; tr.nagged = false; }
      return;
    }
    const toCrane = (j.kind === 'DSCH') === (j.leg === 0);
    tr.target = toCrane ? { k: 'crane', i: j.crane } : { k: 'block', i: j.block };
  }

  // --------------------------------------------------------------------------- step
  step(): void {
    if (this.over) return;
    const dt = TUNE.dt;
    if (Math.abs(this.t - TUNE.sts2Start) < dt / 2) this.say('STS2', 'Driver on. Starting bay 14, discharge first.', 'info');
    if (Math.abs(this.t - TUNE.breakFrom) < dt / 2) this.say(this.blocks[TUNE.breakBlock].name, 'Machine fault! Back in about 30 seconds.', 'bad');
    if (Math.abs(this.t - TUNE.breakTo) < dt / 2) this.say(this.blocks[TUNE.breakBlock].name, 'Machine fixed, working again.', 'info');
    for (const tr of this.tractors) {
      if (tr.idleSince < 0 || tr.nagged || this.t - tr.idleSince < TUNE.nagAfter || tr.stand?.k === 'pool') continue;
      tr.nagged = true;
      if (this.needsBlock(tr)) { this.say(tr.name, `Import on board under ${this.cranes[tr.job!.crane].name}. Which block? The crane can't work till I'm gone.`, 'warn'); continue; }
      const where = tr.stand?.k === 'crane' ? this.cranes[tr.stand.i].name : tr.stand ? this.blocks[tr.stand.i].name : 'the loop';
      const behind = tr.stand?.k === 'crane' ? (tr.slot === 0 ? `, ${where} can't work` : '') : tr.stand ? `, the lane's blocked` : '';
      this.say(tr.name, `Waiting for orders at ${where}${behind}!`, 'warn');
    }
    for (const c of this.cranes) this.stepCrane(c, dt);
    for (const b of this.blocks) this.stepBlock(b, dt);
    for (const tr of this.tractors) this.stepBay(tr);
    this.stepLoop(dt);
    this.t = Math.round((this.t + dt) * 1000) / 1000;
    if (this.cranes.every((c) => c.phase === 'done') || this.t >= TUNE.length) this.over = true;
  }

  private stepCrane(c: Crane, dt: number): void {
    this.moveUp(c.lane, { k: 'crane', i: c.id });
    if (c.phase === 'done') return;
    if (c.phase === 'off') { if (this.t >= c.startAt) { c.phase = 'prep'; c.t = TUNE.cranePrep; } return; }
    if (c.phase === 'prep') { c.t -= dt; if (c.t <= 0) c.phase = 'ready'; return; }
    const tr = c.lane[0] >= 0 ? this.tractors[c.lane[0]] : null;
    const m = c.moves[c.k];
    if (c.phase === 'ready') {
      const ok = tr && !tr.anim && !tr.leaving && this.unserved(c, tr) && this.accepts(c, tr.job!.kind);
      if (ok) {
        if (tr.job!.kind !== m.kind) this.bringForward(c, tr.job!.kind, c.waitNow >= TUNE.starve);
        c.phase = 'hand'; c.t = TUNE.craneHand; c.waitNow = 0; c.called = false; return;
      }
      c.waitTotal += dt; c.waitNow += dt;
      if (!c.called && c.waitNow >= 6) {
        c.called = true;
        const who = m.tractor >= 0 ? this.tractors[m.tractor].name : null;
        this.say(c.name, who ? `Waiting on ${who} for the ${m.kind === 'DSCH' ? 'next box off' : `box from ${BLOCK_NAMES[m.block]}`}.` : `Waiting on trucks! Nobody's coming for ${m.kind === 'DSCH' ? 'my next box' : `the box from ${BLOCK_NAMES[m.block]}`}.`, 'warn');
      }
      return;
    }
    // handover
    c.t -= dt;
    if (c.t > 0) return;
    // Any tractor of the right kind takes the crane's current move: swap tickets if it was booked for a later one.
    const tk = tr!.job!.move;
    if (tk !== c.k) {
      const other = c.moves[tk];
      [other.tractor, m.tractor] = [m.tractor, other.tractor];
      if (m.kind === 'LOAD') [other.block, m.block] = [m.block, other.block];
      if (other.tractor >= 0) { const o = this.tractors[other.tractor]; if (o.job && o.job.crane === c.id) { o.job.move = tk; o.job.block = other.block; } }
      tr!.job!.move = c.k;
    }
    if (m.kind === 'DSCH') { tr!.load = { kind: 'DSCH', block: -1 }; tr!.job!.block = -1; tr!.job!.leg = 1; }
    else { tr!.load = null; tr!.job = null; }
    m.done = true;
    c.hands.push(this.t);
    c.k++;
    if (c.k >= c.moves.length) { c.phase = 'done'; c.doneAt = this.t; this.say(c.name, 'Last move done. Bay finished.', 'info'); }
    else { c.phase = 'prep'; c.t = TUNE.cranePrep; }
    this.retarget(tr!);
  }

  unservedPub(c: Crane, tr: Tractor): boolean { return this.unserved(c, tr); }

  /** Can the crane work this kind of move now? Its next two moves can go in either order (SIMPLIFIED: the
   * planner allows small swaps). A crane starved for a while takes whatever comes: the planner re-sequences. */
  accepts(c: Crane, kind: 'DSCH' | 'LOAD', at = 0): boolean {
    const a = c.moves[c.k + at], b = c.moves[c.k + at + 1];
    if (a?.kind === kind || b?.kind === kind) return true;
    return at === 0 && c.waitNow >= TUNE.starve && c.moves.some((m, i) => i >= c.k && m.kind === kind);
  }
  /** Move the first undone move of this kind up to the crane's current position. */
  private bringForward(c: Crane, kind: 'DSCH' | 'LOAD', resequenced: boolean): void {
    const j = c.moves.findIndex((m, i) => i >= c.k && m.kind === kind);
    if (j <= c.k) return;
    const [m] = c.moves.splice(j, 1);
    c.moves.splice(c.k, 0, m);
    for (const t of this.tractors) if (t.job && t.job.crane === c.id) t.job.move = c.moves.findIndex((x) => x.tractor === t.id && !x.done);
    if (resequenced) this.say('Planner', `${c.name} was starved: re-sequenced to take ${kind === 'LOAD' ? 'an export' : 'an import'} first.`, 'warn');
  }
  /** Tractor still waiting for its turn at this crane (not yet loaded/unloaded there). */
  private unserved(c: Crane, tr: Tractor): boolean {
    const j = tr.job;
    return !!j && j.crane === c.id && ((j.kind === 'DSCH' && j.leg === 0) || (j.kind === 'LOAD' && j.leg === 1));
  }

  private pending(b: Block, tr: Tractor): 'drop' | 'pick' | null {
    const j = tr.job;
    if (!j || j.block !== b.id) return null;
    if (j.kind === 'DSCH' && j.leg === 1 && tr.load) return 'drop';
    if (j.kind === 'LOAD' && j.leg === 0 && !tr.load) return 'pick';
    return null;
  }

  /** Single-file lane: tractors move up into free places in front of them. */
  private moveUp(lane: number[], ref: StandRef): void {
    const st = this.stand(ref);
    for (let i = 1; i < lane.length; i++) {
      if (lane[i] < 0 || lane[i - 1] >= 0) continue;
      const tr = this.tractors[lane[i]];
      if (tr.anim || tr.leaving) continue;
      lane[i - 1] = tr.id; lane[i] = -1; tr.slot = i - 1;
      this.animate(tr, st.slots[i - 1], st.h);
    }
  }

  private stepBlock(b: Block, dt: number): void {
    this.moveUp(b.lane, { k: 'block', i: b.id });
    if (this.broken(b)) return;
    if (b.serving >= 0) {
      b.busy -= dt;
      if (b.busy > 0) return;
      const tr = this.tractors[b.serving];
      b.serving = -1;
      if (tr.load) { tr.load = null; tr.job = null; b.fill = Math.min(0.95, b.fill + 0.02); }
      else { tr.load = { kind: 'LOAD', block: b.id }; tr.job!.leg = 1; b.fill = Math.max(0.1, b.fill - 0.02); }
      this.retarget(tr);
      return;
    }
    const front = b.lane[0] >= 0 ? this.tractors[b.lane[0]] : null;
    if (front && !front.anim) {
      const p = this.pending(b, front);
      if (p) { b.serving = front.id; b.busy = p === 'drop' ? TUNE.blockDrop : TUNE.blockPick; }
    }
  }

  private sameStand(a: StandRef | null, b: StandRef | null): boolean { return !!a && !!b && a.k === b.k && (a.i === b.i || b.i === -1); }

  /** Tractors in a bay: leave when their next stop is elsewhere and the loop has a gap at the exit. */
  private stepBay(tr: Tractor): void {
    if (tr.mode !== 'bay') return;
    if (tr.anim && this.t >= tr.anim.t0 + tr.anim.dur) {
      tr.pos = tr.anim.to; tr.h = tr.anim.toH; tr.anim = null;
      if (tr.leaving) { // reached the loop
        const st = this.stand(tr.stand!);
        this.vacate(tr);
        tr.mode = 'loop'; tr.s = st.exitS; tr.v = TUNE.rampSpeed; tr.leaving = false; tr.stand = null;
        return;
      }
    }
    if (tr.anim || tr.leaving) return;
    // At the front under a crane that wants the other kind of move next: pull out and come round again.
    let wrongKind = false;
    if (tr.stand?.k === 'crane' && tr.slot === 0 && tr.job) {
      const c = this.cranes[tr.stand.i], m = c.moves[c.k];
      wrongKind = this.unserved(c, tr) && c.phase !== 'hand' && !!m && !this.accepts(c, tr.job.kind);
    }
    if (!wrongKind && this.sameStand(tr.stand, tr.target)) return;
    const st = this.stand(tr.stand!);
    // Lanes are single file: only the front tractor can pull out.
    if (st.ref.k !== 'pool' && tr.slot !== 0) return;
    if (!this.gapAt(st.exitS)) return;
    if (wrongKind) {
      const c = this.cranes[tr.stand!.i];
      tr.passes++;
      this.say(tr.name, `${c.name} wants ${c.moves[c.k].kind === 'LOAD' ? 'an export' : 'an empty tractor'} next, not me. Going round.`, 'warn');
    }
    tr.leaving = true;
    this.animate(tr, this.path.at(st.exitS).p, this.path.at(st.exitS).h);
  }

  private vacate(tr: Tractor): void {
    const r = tr.stand!;
    if (r.k === 'crane') { const c = this.cranes[r.i]; c.lane = c.lane.map((x) => (x === tr.id ? -1 : x)); }
    if (r.k === 'block') { const b = this.blocks[r.i]; b.lane = b.lane.map((x) => (x === tr.id ? -1 : x)); }
    if (r.k === 'pool') { if (this.pool[r.i] === tr.id) this.pool[r.i] = -1; }
  }

  private animate(tr: Tractor, to: Vec, toH: number): void {
    const d = Math.hypot(to.x - tr.pos.x, to.y - tr.pos.y);
    tr.anim = { from: tr.pos, to, t0: this.t, dur: Math.max(0.6, 0.4 + d / 22), fromH: tr.h, toH };
  }

  /** Is the loop clear around s (room to pull out, and for anyone behind to brake)? */
  private gapAt(s: number): boolean {
    const L = this.path.L;
    for (const o of this.tractors) {
      if (o.mode === 'loop') {
        const ahead = (o.s - s + L) % L, behind = (s - o.s + L) % L;
        // Anyone coming up behind must be able to stop short of us at its normal braking.
        if (ahead < TUNE.spacing + 2 || behind < TUNE.spacing + (o.v * o.v) / (2 * TUNE.dec) + 6) return false;
      } else if (o.leaving && Math.abs(((this.stand(o.stand!).exitS - s + L * 1.5) % L) - L / 2) < TUNE.spacing + 2) return false;
      else if (o.anim) { const q = poseOf(this, o).p, e = this.path.at(s).p; if (Math.hypot(q.x - e.x, q.y - e.y) < TUNE.spacing + 2) return false; }
    }
    return true;
  }

  /** Can this tractor pull into the stand now? Picks the slot. */
  private canEnter(tr: Tractor, r: StandRef): { ref: StandRef; slot: number } | null {
    const lane = r.k === 'crane' ? this.cranes[r.i].lane : r.k === 'block' ? this.blocks[r.i].lane : null;
    if (!lane) return null;
    // Join behind the last tractor in the lane; never cut across one still pulling in.
    let last = -1;
    for (let i = 0; i < lane.length; i++) if (lane[i] >= 0) last = i;
    const slot = last + 1;
    if (slot >= lane.length) return null;
    if (last >= 0) { // follow the one in front up the lane, once it has cleared the lane entrance
      const o = this.tractors[lane[last]], q = poseOf(this, o).p, e = this.path.at(this.stand(r).entryS).p;
      if (o.anim && !o.leaving && Math.hypot(q.x - e.x, q.y - e.y) < TUNE.spacing + 2) return null;
    }
    if (r.k === 'crane') {
      // The crane works its moves in order: joining the queue, this tractor will do move k + (tractors ahead of it).
      // It must be the right kind for that move: empty for a discharge, carrying a box for a load.
      const c = this.cranes[r.i];
      if (!tr.job || tr.job.crane !== c.id || !this.unserved(c, tr)) return null;
      const ahead = lane.filter((id) => id >= 0 && this.unserved(c, this.tractors[id])).length;
      if (!this.accepts(c, tr.job.kind, ahead)) return null;
    }
    return { ref: r, slot };
  }

  private enter(tr: Tractor, e: { ref: StandRef; slot: number }): void {
    const st = this.stand(e.ref);
    if (e.ref.k === 'crane') this.cranes[e.ref.i].lane[e.slot] = tr.id;
    if (e.ref.k === 'block') this.blocks[e.ref.i].lane[e.slot] = tr.id;
    if (e.ref.k === 'pool') this.pool[e.ref.i] = tr.id;
    const at = this.path.at(tr.s);
    tr.mode = 'bay'; tr.v = 0; tr.stand = e.ref; tr.slot = e.slot; tr.pos = at.p; tr.h = at.h;
    this.animate(tr, st.slots[e.slot], st.h);
  }

  /** Which stand the tractor is heading for, as an entry point on the loop. */
  private targetStand(tr: Tractor): Stand | null {
    const r = tr.target;
    if (!r) return null;
    if (r.k !== 'pool') return this.stand(r);
    // Pool: the first free stall ahead.
    let best: Stand | null = null, bd = Infinity;
    for (let i = 0; i < this.pool.length; i++) {
      if (this.pool[i] >= 0) continue;
      const st = this.stand({ k: 'pool', i }), d = (st.entryS - tr.s + this.path.L) % this.path.L;
      if (d < bd) { bd = d; best = st; }
    }
    return best;
  }

  private stepLoop(dt: number): void {
    const L = this.path.L;
    const onLoop = this.tractors.filter((t) => t.mode === 'loop');
    // Leaders: other loop tractors, and tractors pulling out of a bay (they own their exit point).
    const obstacles = [...onLoop.map((t) => ({ id: t.id, s: t.s })),
      ...this.tractors.filter((t) => t.leaving).map((t) => ({ id: t.id, s: this.stand(t.stand!).exitS }))];
    // A tractor turning off is still in the way until it has cleared the road.
    for (const t of this.tractors) {
      if (t.mode !== 'bay' || !t.anim || t.leaving) continue;
      const q = poseOf(this, t).p, s0 = this.path.project(q), r = this.path.at(s0).p;
      if (Math.hypot(q.x - r.x, q.y - r.y) < 9) obstacles.push({ id: t.id, s: s0 });
    }
    const next = new Map<number, number>();
    for (const tr of onLoop) {
      let gap = Infinity;
      for (const o of obstacles) if (o.id !== tr.id) { const d = (o.s - tr.s + L) % L; if (d < gap) gap = d; }
      let vStar = Math.min(TUNE.vmax, Math.sqrt(2 * TUNE.dec * Math.max(0, gap - TUNE.spacing)));
      const st = this.targetStand(tr);
      let entering: { ref: StandRef; slot: number } | null = null;
      if (st) {
        const d = (st.entryS - tr.s + L) % L;
        entering = st.ref.k === 'pool' ? { ref: st.ref, slot: 0 } : this.canEnter(tr, st.ref);
        if (entering) {
          vStar = Math.min(vStar, Math.sqrt(TUNE.rampSpeed ** 2 + 2 * TUNE.dec * 0.5 * d));
          if (d < tr.v * dt + 0.3) { tr.s = st.entryS; this.enter(tr, entering); continue; }
        } else if (d < tr.v * dt + 0.3 && st.ref.k !== 'pool' && d > 0) {
          tr.passes++;
          if (st.ref.k === 'crane') {
            const c = this.cranes[st.ref.i], full = c.lane.every((x) => x >= 0);
            this.say(tr.name, full ? `${c.name}'s queue is full, going round.` : `${c.name} needs ${tr.job?.kind === 'LOAD' ? 'empty tractors' : 'exports'} first. Going round with ${tr.job?.kind === 'LOAD' ? 'my export' : 'no box'}.`, 'warn');
          }
          else this.say(tr.name, `${this.blocks[st.ref.i].name} lane is full, going round.`, 'warn');
        }
      }
      tr.v += Math.max(-TUNE.dec * dt, Math.min(TUNE.acc * dt, vStar - tr.v));
      tr.v = Math.max(0, tr.v);
      next.set(tr.id, tr.s + tr.v * dt);
    }
    for (const tr of onLoop) if (next.has(tr.id)) tr.s = next.get(tr.id)! % L;
  }
}

/** The "automatic dispatcher" to compare against: each free tractor goes to the crane that is closest to needing it. */
/** Bots' block choice for an import: a block with exports waiting (dual cycle), working, with the shortest queue. */
export function pickBlock(d: Demo, smart = true): number {
  let best = 0, score = Infinity;
  for (const b of d.blocks) {
    const q = b.lane.filter((x) => x >= 0).length + d.tractors.filter((t) => t.job?.block === b.id && t.mode === 'loop').length;
    const sc = q * 10 + (d.broken(b) ? 40 : 0) - (smart && d.exportsAt(b.id) > 0 ? 15 : 0);
    if (sc < score) { score = sc; best = b.id; }
  }
  return best;
}

export function naiveDispatch(d: Demo): void {
  for (const tr of d.tractors) if (d.needsBlock(tr)) d.sendTo(tr.id, pickBlock(d, false));
  for (const tr of d.tractors) {
    if (tr.job || tr.next >= 0) continue;
    let best = -1, urg = Infinity;
    for (const c of d.cranes) {
      if (d.t < c.startAt - 10) continue;
      const i = d.nextFree(c);
      if (i < 0) continue;
      if (i - c.k < urg) { urg = i - c.k; best = c.id; }
    }
    if (best >= 0) d.assign(tr.id, best);
    else if (tr.stand?.k !== 'pool' && tr.target?.k !== 'pool') d.park(tr.id);
  }
}

/** A planning dispatcher (for tuning and tests, not shown): always queues next jobs, feeds the long crane, dual cycles. */
export function smartDispatch(d: Demo, W = { dual: 60, coming: 20 }): void {
  for (const tr of d.tractors) if (d.needsBlock(tr)) d.sendTo(tr.id, pickBlock(d));
  for (const tr of d.tractors) {
    if (tr.next >= 0) continue;
    let best = -1, score = Infinity;
    for (const c of d.cranes) {
      if (d.nextFree(c) < 0 || d.t < c.startAt - 15) continue;
      const coming = d.tractors.filter((t) => (t.job?.crane === c.id && d.unservedPub(c, t)) || t.next === c.id).length;
      let sc = d.slack(c) + coming * W.coming;
      if (d.dualAt(tr, c)) sc -= W.dual;
      if (sc < score) { score = sc; best = c.id; }
    }
    if (best >= 0) d.assign(tr.id, best);
    else if (!tr.job && tr.stand?.k !== 'pool' && tr.target?.k !== 'pool') d.park(tr.id);
  }
}

/** A stand-in for a decent human: plans like smartDispatch, but only notices a free tractor after `delay` s and
 * gives one order per `gap` s (for tuning the medal times). Never queues next jobs. */
export function humanBot(delay = 2.5, gap = 1.5): (d: Demo) => void {
  let lastOrder = -99;
  return (d: Demo) => {
    if (d.t - lastOrder < gap) return;
    const ready = d.tractors.filter((t) => (!t.job || d.needsBlock(t)) && t.idleSince >= 0 && d.t - t.idleSince >= delay).sort((a, b) => a.idleSince - b.idleSince);
    for (const tr of ready) {
      if (d.needsBlock(tr)) { d.sendTo(tr.id, pickBlock(d)); lastOrder = d.t; return; }
      let best = -1, score = Infinity;
      for (const c of d.cranes) {
        if (d.nextFree(c) < 0 || d.t < c.startAt - 10) continue;
        const coming = d.tractors.filter((t) => t.job?.crane === c.id && d.unservedPub(c, t)).length;
        let sc = d.slack(c) + coming * 20;
        if (d.dualAt(tr, c)) sc -= 60;
        if (sc < score) { score = sc; best = c.id; }
      }
      if (best >= 0) { d.assign(tr.id, best); lastOrder = d.t; return; }
      if (tr.stand?.k !== 'pool' && tr.target?.k !== 'pool') { d.park(tr.id); lastOrder = d.t; return; }
    }
  };
}

export function runAuto(seed: number): Demo {
  const d = new Demo(seed);
  while (!d.over) { naiveDispatch(d); d.step(); }
  return d;
}

function mulberry32(a: number): () => number {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Where a tractor is drawn: front point and heading (on the loop, or in/into a bay). */
export function poseOf(d: Demo, tr: Tractor, t = d.t): { p: Vec; h: number } {
  if (tr.mode === 'loop') return d.path.at(tr.s);
  if (tr.anim) {
    const f = Math.max(0, Math.min(1, (t - tr.anim.t0) / tr.anim.dur)), e = f * f * (3 - 2 * f);
    const a = tr.anim.from, b = tr.anim.to;
    const mid = Math.atan2(b.y - a.y, b.x - a.x);
    const h = f < 0.5 ? lerpAngle(tr.anim.fromH, mid, Math.min(1, f * 3)) : lerpAngle(mid, tr.anim.toH, Math.max(0, f * 3 - 2));
    return { p: { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e }, h };
  }
  return { p: tr.pos, h: tr.h };
}
function lerpAngle(a: number, b: number, f: number): number { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * f; }

/** Tractor body as a rectangle (front point, heading): for overlap checks in tests. */
export const BODY = { len: 13, wid: 4.4 };
export function bodiesOverlap(a: { p: Vec; h: number }, b: { p: Vec; h: number }): boolean {
  const corners = (q: { p: Vec; h: number }) => {
    const c = Math.cos(q.h), s = Math.sin(q.h), w = BODY.wid / 2;
    return [[0, -w], [0, w], [-BODY.len, w], [-BODY.len, -w]].map(([x, y]) => ({ x: q.p.x + x * c - y * s, y: q.p.y + x * s + y * c }));
  };
  const A = corners(a), B = corners(b);
  for (const poly of [A, B]) for (let i = 0; i < 4; i++) {
    const p1 = poly[i], p2 = poly[(i + 1) % 4], nx = p2.y - p1.y, ny = p1.x - p2.x;
    const pa = A.map((p) => p.x * nx + p.y * ny), pb = B.map((p) => p.x * nx + p.y * ny);
    if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
  }
  return true;
}
