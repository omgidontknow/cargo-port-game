/**
 * Tractor dispatcher demo (branch preview only). Its own tiny model: nothing shared with src/.
 *
 * One ship, three quay cranes, three yard blocks and too few tractors. You are the dispatcher: you decide which crane
 * each tractor works for. A crane with no tractor under it stops ("starves"); the crane with the most work left sets
 * when the ship can sail. Problems (a crane fault, a reach stacker down, a tractor breakdown, a crane finishing)
 * come in as calls. Deterministic from a seed (fixed 1 s step, seeded RNG, command log).
 *
 * Positions are metres on a schematic; tractors drive straight legs between fixed points (cranes, blocks, the park).
 * Realism tags: see REALISM; numbers marked INVENTED are tuning, not facts.
 */

export const DT = 1;
export const START = 7 * 3600;
/** The ship must finish by this time to sail on the tide. INVENTED. */
export const DEADLINE = 11 * 3600 + 15 * 60;
const HARD_END = 16 * 3600;

const DSCH_S = 100; // INVENTED: one discharge move with a tractor ready under the crane
const LOAD_S = 118; // INVENTED: one load move (loads are slower: the box must land in its exact slot)
const RS_S = 62; // INVENTED: a reach stacker takes a box from, or gives one to, a tractor
const SPEED = 4; // INVENTED: m/s for a laden or empty tractor on the terminal road (~14 km/h)
const LEG_FIXED = 25; // INVENTED: s added to every leg (turns, crossing, pulling in)
export const N_TRACTORS = 10;

/** Fixed points in metres: cranes on the quay, blocks in the yard, the tractor park at the west end of the road. */
export const CRANE_PT: [number, number][] = [[160, 0], [340, 0], [520, 0]];
export const BLOCK_PT: [number, number][] = [[160, 240], [340, 240], [520, 240]];
export const PARK_PT: [number, number] = [20, 120];
export const BLOCK_NAME = ['A', 'B', 'C'];

export const REALISM = [
  ['REAL', 'Terminal tractors shuttle boxes between quay cranes and the yard; a quay crane\'s rate is often limited by tractor supply (02_DOMAIN_REFERENCE).'],
  ['REAL', 'The crane with the most work left (the "long crane") sets when the ship can sail.'],
  ['REAL', 'Discharge can go to any empty tractor; loads go in the stowage plan\'s order, so the crane waits for the tractor with the right box.'],
  ['REAL', 'Both dedicated tractors (a set per crane) and pooled tractors exist in practice; here you are the pool.'],
  ['SIMPLIFIED', 'A crane discharges its whole share before loading; one box per trip (no dual cycling, no twin 20s).'],
  ['SIMPLIFIED', 'One reach stacker per block; straight legs between fixed points; tractors never get in each other\'s way on the road.'],
  ['SIMPLIFIED', 'A reassigned tractor changes over at its next stop once it is empty; it never turns round mid-leg.'],
  ['INVENTED', 'All times and counts (discharge ~100 s, load ~118 s, reach stacker ~62 s, ~14 km/h, 11 tractors, the tide at 11:15, fault lengths, the engineer\'s ±30% guess).'],
] as const;

class Rng {
  s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  int(a: number, b: number): number { return Math.floor(this.range(a, b + 1)); }
  pick(w: number[]): number { let r = this.next() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; } return w.length - 1; }
}

/** A place a tractor can be: a crane, a block or the park. */
export type Node = { k: 'crane' | 'block' | 'park'; i: number };
export const nodeXY = (n: Node): [number, number] => n.k === 'crane' ? CRANE_PT[n.i] : n.k === 'block' ? BLOCK_PT[n.i] : PARK_PT;
/** One-way drive time between two places (INVENTED speed and fixed overhead; distance along the road grid). */
export function legS(a: Node, b: Node): number {
  const [ax, ay] = nodeXY(a), [bx, by] = nodeXY(b);
  return Math.round(LEG_FIXED + (Math.abs(ax - bx) + Math.abs(ay - by)) / SPEED);
}

export interface Job { kind: 'dsch' | 'load'; block: number; /** tractor holding this load's box (or fetching it); -1 none */ by: number; secs: number }
export type CraneState = 'work' | 'wait' | 'down' | 'done' | 'lid';
export interface Crane { id: number; name: string; jobs: Job[]; done: number; state: CraneState; until: number; serving: number; downUntil: number; downGuess: number; waitS: number; idleS: number; lastBox: number }
export type TState = 'drive' | 'craneQ' | 'underCrane' | 'blockQ' | 'rs' | 'park' | 'down';
export interface Tractor {
  id: number; name: string;
  /** crane it works for; -1 = parked, unassigned */ crane: number;
  /** crane it changes to at its next stop (-2 = no change pending) */ next: number;
  state: TState; at: Node; to: Node; t0: number; t1: number;
  loaded: boolean; /** load job it is fetching or carrying: [crane, job] */ job: [number, number] | null;
  /** empty and heading to its crane for a discharge box */ forDsch: boolean;
  driveS: number; emptyS: number; parkedS: number;
}
export interface Rs { id: number; block: number; busy: number; serving: number; downUntil: number; downGuess: number; q: number[] }
export interface Radio { t: number; who: string; text: string; tone: 'info' | 'warn' | 'bad' | 'ok'; at?: Pin }
export type Pin = { k: 'crane' | 'block' | 'park'; i: number };
export interface Call { id: string; t: number; /** when it was answered */ at2?: number; title: string; text: string; at: Pin; options: { id: string; label: string; hint: string }[]; weighty: boolean; answered: string | null }
export type Cmd =
  | { c: 'assign'; tr: number; crane: number }
  | { c: 'shift'; from: number; to: number }
  | { c: 'answer'; call: string; option: string };
export interface Decision { t: number; text: string }

export class DispatchSim {
  readonly seed: number;
  rng: Rng;
  t = START;
  cranes: Crane[] = [];
  tractors: Tractor[] = [];
  rs: Rs[] = [];
  radio: Radio[] = [];
  calls: Call[] = [];
  decisions: Decision[] = [];
  log: { t: number; cmd: Cmd }[] = [];
  plan: string[] = [];
  lastBox = -1;
  done = false;
  /** Seconds a crane stood waiting for a tractor while a tractor sat unassigned in the park. */
  wastedParkS = 0;
  private ev: { craneDown: number; craneDownFor: number; rsDown: number; rsDownFor: number; trDown: number; trDownId: number; lid: number };

  constructor(seed: number) {
    this.seed = seed;
    this.rng = new Rng(seed * 7919 + 17);
    const r = this.rng;
    // Work per crane: discharge first, then load. STS2 has the most (the long crane). Block mixes differ by crane.
    const spec = [
      { d: [40, 46], l: [34, 40], dw: [6, 3, 1], lw: [1, 3, 6] }, // STS1: exports mostly in C, far away
      { d: [54, 60], l: [48, 54], dw: [2.5, 5, 2.5], lw: [3, 4, 3] },
      { d: [34, 40], l: [26, 32], dw: [1, 3, 6], lw: [6, 3, 1] }, // STS3: exports mostly in A, far away
    ];
    spec.forEach((s, k) => {
      const jobs: Job[] = [];
      const nd = r.int(s.d[0], s.d[1]), nl = r.int(s.l[0], s.l[1]);
      for (let i = 0; i < nd; i++) jobs.push({ kind: 'dsch', block: r.pick(s.dw), by: -1, secs: Math.round(DSCH_S * r.range(0.85, 1.15)) });
      for (let i = 0; i < nl; i++) jobs.push({ kind: 'load', block: r.pick(s.lw), by: -1, secs: Math.round(LOAD_S * r.range(0.85, 1.15)) });
      this.cranes.push({ id: k, name: `STS${k + 1}`, jobs, done: 0, state: 'wait', until: 0, serving: -1, downUntil: -1, downGuess: -1, waitS: 0, idleS: 0, lastBox: -1 });
    });
    for (let b = 0; b < 3; b++) this.rs.push({ id: b, block: b, busy: 0, serving: -1, downUntil: -1, downGuess: -1, q: [] });
    // The planner's split: even-ish, 4/3/3. Its flaw: it ignores that STS2 has the most work and that loading
    // from a far block needs more tractors.
    const split = [4, 3, 3];
    let id = 0;
    split.forEach((n, k) => { for (let i = 0; i < n; i++) { this.tractors.push(this.newTractor(id++, k)); } });
    this.plan = [
      `Tractors: ${split.map((n, k) => `${this.cranes[k].name} ${n}`).join(', ')}. Even shares, so nobody complains.`,
      `Moves: ${this.cranes.map((c) => `${c.name} ${c.jobs.length}`).join(', ')}.`,
      'Exports for STS1 are mostly in block C, for STS3 mostly in block A: long drives once they start loading.',
      `The tide: last box by ${clock(DEADLINE)}.`,
    ];
    this.ev = {
      craneDown: START + r.int(70, 110) * 60, craneDownFor: r.int(30, 50) * 60,
      rsDown: START + r.int(140, 190) * 60, rsDownFor: r.int(20, 35) * 60,
      trDown: START + r.int(60, 200) * 60, trDownId: r.int(0, N_TRACTORS - 1),
      lid: START + r.int(25, 40) * 60,
    };
    this.say('Planner', `Plan is up. Tractors split ${split.join(', ')}.`, 'info');
    for (const tr of this.tractors) this.free(tr);
  }

  private newTractor(id: number, crane: number): Tractor {
    const n: Node = { k: 'park', i: 0 };
    return { id, name: `T${id + 1}`, crane, next: -2, state: 'park', at: n, to: n, t0: this.t, t1: this.t, loaded: false, job: null, forDsch: false, driveS: 0, emptyS: 0, parkedS: 0 };
  }

  // ---------------------------------------------------------------- talk
  say(who: string, text: string, tone: Radio['tone'], at?: Pin): void { this.radio.push({ t: this.t, who, text, tone, at }); if (this.radio.length > 200) this.radio.shift(); }
  private ask(c: Omit<Call, 't' | 'answered'>): void {
    if (this.calls.some((x) => x.id.split(':')[0] === c.id.split(':')[0] && x.at.i === c.at.i && (!x.answered || (x.answered !== 'expired' && this.t - (x.at2 ?? x.t) < 300)))) return;
    this.calls.push({ ...c, id: `${c.id}:${this.calls.length}`, t: this.t, answered: null }); // ids stay unique when a kind of call repeats
  }
  private expire(prefix: string, i?: number): void { for (const c of this.calls) if (!c.answered && c.id.startsWith(prefix) && (i === undefined || c.at.i === i)) c.answered = 'expired'; }

  // ---------------------------------------------------------------- helpers the view also uses
  /** Discharge boxes not yet lifted and not already covered by an empty tractor on its way or waiting. */
  dschUncovered(k: number): number {
    const c = this.cranes[k];
    let left = 0; for (let i = c.done; i < c.jobs.length; i++) if (c.jobs[i].kind === 'dsch') left++;
    if (c.serving >= 0 && c.jobs[c.done]?.kind === 'dsch') left--;
    const coming = this.tractors.filter((t) => t.crane === k && t.forDsch && t.state !== 'underCrane').length;
    return left - coming;
  }
  /** The next load in this crane's order that nobody is fetching yet. */
  nextLoad(k: number): number {
    const c = this.cranes[k];
    for (let i = c.done; i < c.jobs.length; i++) if (c.jobs[i].kind === 'load' && c.jobs[i].by < 0) return i;
    return -1;
  }
  assigned(k: number): Tractor[] { return this.tractors.filter((t) => t.crane === k && t.state !== 'down'); }
  /** Round trip for one box at this crane now (drive both ways, reach stacker, crane), averaged over the next few moves. */
  tripS(k: number): number {
    const c = this.cranes[k]; const cn: Node = { k: 'crane', i: k };
    const next = c.jobs.slice(c.done, c.done + 8);
    if (!next.length) return 0;
    return next.reduce((a, j) => a + 2 * legS(cn, { k: 'block', i: j.block }) + RS_S + j.secs, 0) / next.length;
  }
  /** Tractors this crane needs so it never waits (round trip ÷ crane cycle), rounded up. */
  need(k: number): number {
    const c = this.cranes[k]; const next = c.jobs.slice(c.done, c.done + 8);
    if (!next.length) return 0;
    const cyc = next.reduce((a, j) => a + j.secs, 0) / next.length;
    return Math.ceil(this.tripS(k) / cyc);
  }
  /** Simple forecast of a crane's last box with the tractors it has now (SIMPLIFIED: no queueing at blocks). */
  forecast(k: number): number {
    const c = this.cranes[k];
    if (c.state === 'done') return c.lastBox;
    const n = this.assigned(k).length;
    let t = Math.max(this.t, c.downUntil > this.t ? c.downGuess : this.t);
    if (n === 0) return Infinity;
    const cn: Node = { k: 'crane', i: k };
    for (let i = c.done; i < c.jobs.length; i++) {
      const j = c.jobs[i];
      const trip = 2 * legS(cn, { k: 'block', i: j.block }) + RS_S + j.secs;
      t += Math.max(j.secs, trip / n);
    }
    return Math.round(t);
  }
  shipForecast(): number { return Math.max(...this.cranes.map((_, k) => this.forecast(k))); }
  /** The unfinished crane forecast to finish last. */
  longCrane(): number {
    let best = -1, bt = -1;
    this.cranes.forEach((c, k) => { if (c.state === 'done') return; const f = this.forecast(k); if (f > bt) { bt = f; best = k; } });
    return best;
  }

  // ---------------------------------------------------------------- tractor flow
  private drive(tr: Tractor, to: Node): void {
    const s = legS(tr.at, to);
    tr.state = 'drive'; tr.to = to; tr.t0 = this.t; tr.t1 = this.t + s;
  }
  /** The tractor is empty and holds no load job: apply any pending change, then pick its next trip. */
  private free(tr: Tractor): void {
    if (tr.state === 'down') return;
    if (tr.next !== -2) { tr.crane = tr.next; tr.next = -2; }
    if (tr.job) { const [jk, ji] = tr.job; if (this.cranes[jk].jobs[ji].by === tr.id) this.cranes[jk].jobs[ji].by = -1; }
    tr.forDsch = false; tr.job = null; tr.loaded = false;
    const k = tr.crane;
    const park = () => { if (tr.at.k === 'park') { tr.state = 'park'; tr.to = tr.at; } else this.drive(tr, { k: 'park', i: 0 }); };
    if (k < 0 || this.cranes[k].state === 'done') { if (k >= 0) tr.crane = -1; park(); return; }
    if (this.dschUncovered(k) > 0) { tr.forDsch = true; this.drive(tr, { k: 'crane', i: k }); return; }
    const li = this.nextLoad(k);
    if (li >= 0) {
      const j = this.cranes[k].jobs[li]; j.by = tr.id; tr.job = [k, li];
      this.drive(tr, { k: 'block', i: j.block }); return;
    }
    park(); // nothing left to fetch for its crane yet: wait in the park (still assigned)
  }
  /** Whether a tractor can change crane right now (empty, holding no box, not being served). */
  private changeable(tr: Tractor): boolean {
    if (tr.loaded || tr.state === 'underCrane' || tr.state === 'rs' || tr.state === 'down') return false;
    return tr.state !== 'drive';
  }
  private leaveQueues(tr: Tractor): void {
    for (const r of this.rs) r.q = r.q.filter((x) => x !== tr.id);
    if (tr.job) { const [k, i] = tr.job; if (this.cranes[k].jobs[i].by === tr.id) this.cranes[k].jobs[i].by = -1; tr.job = null; }
  }
  private arrive(tr: Tractor): void {
    tr.at = tr.to;
    if (tr.at.k === 'park') { tr.state = 'park'; if (tr.next !== -2) this.free(tr); return; }
    if (tr.at.k === 'block') {
      if (!tr.loaded && tr.next !== -2) { this.leaveQueues(tr); this.free(tr); return; }
      tr.state = 'blockQ'; this.rs[tr.at.i].q.push(tr.id); return;
    }
    // At a crane. An empty tractor reassigned on the way changes over here.
    if (!tr.loaded && tr.next !== -2) { this.leaveQueues(tr); this.free(tr); return; }
    tr.state = 'craneQ';
  }

  // ---------------------------------------------------------------- commands
  command(cmd: Cmd): string | null {
    const err = this.apply(cmd);
    if (!err) this.log.push({ t: this.t, cmd });
    return err;
  }
  private apply(cmd: Cmd): string | null {
    if (cmd.c === 'assign') {
      const tr = this.tractors[cmd.tr];
      if (!tr) return 'no such tractor';
      if (tr.state === 'down') return `${tr.name} is broken down`;
      if (cmd.crane >= 0 && this.cranes[cmd.crane]?.state === 'done') return `${this.cranes[cmd.crane].name} has finished`;
      if (cmd.crane === tr.crane && tr.next === -2) return null;
      tr.next = cmd.crane === tr.crane ? -2 : cmd.crane;
      const where = cmd.crane < 0 ? 'the park' : this.cranes[cmd.crane].name;
      this.decide(`${tr.name} → ${where}`);
      if (tr.next !== -2 && this.changeable(tr)) { this.leaveQueues(tr); this.free(tr); }
      return null;
    }
    if (cmd.c === 'shift') {
      const pool = cmd.from < 0 ? this.tractors.filter((t) => t.crane === -1 && t.state !== 'down' && t.next === -2) : this.assigned(cmd.from).filter((t) => t.next === -2);
      if (!pool.length) return cmd.from < 0 ? 'no tractor in the park' : `${this.cranes[cmd.from].name} has no tractor to give`;
      // Best to move: one that can change now; else the one that comes free soonest.
      const rank = (t: Tractor) => this.changeable(t) ? 0 : t.loaded ? 2 + (t.t1 - this.t) / 1000 : 1;
      pool.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
      return this.apply({ c: 'assign', tr: pool[0].id, crane: cmd.to });
    }
    const call = this.calls.find((c) => c.id === cmd.call);
    if (!call || call.answered) return 'that call has gone';
    if (!call.options.some((o) => o.id === cmd.option)) return 'no such answer';
    call.answered = cmd.option; call.at2 = this.t;
    this.onAnswer(call, cmd.option);
    return null;
  }
  private decide(text: string): void { this.decisions.push({ t: this.t, text }); }
  private moveAll(from: number, to: number, max = 99): number {
    let n = 0;
    for (const tr of this.tractors) if (n < max && tr.crane === from && tr.state !== 'down' && tr.next === -2) { this.apply({ c: 'assign', tr: tr.id, crane: to }); n++; }
    return n;
  }
  private onAnswer(c: Call, opt: string): void {
    const base = c.id.split(':')[0];
    if (opt === 'ok' || opt === 'leave') return;
    if (base === 'down' && opt.startsWith('to')) { const n = this.moveAll(c.at.i, Number(opt.slice(2))); this.say('Dispatch', `${n} tractors leave ${this.cranes[c.at.i].name}.`, 'info'); return; }
    if (base === 'done' && opt.startsWith('to')) { this.moveAll(-1, Number(opt.slice(2))); return; }
    if (base === 'done' && opt === 'split') {
      const open = this.cranes.filter((x) => x.state !== 'done').map((x) => x.id);
      const idle = this.tractors.filter((t) => t.crane === -1 && t.state !== 'down');
      idle.forEach((t, i) => this.apply({ c: 'assign', tr: t.id, crane: open[i % open.length] }));
      return;
    }
    if (base === 'starve' && opt.startsWith('from')) { this.apply({ c: 'shift', from: Number(opt.slice(4)), to: c.at.i }); return; }
    if (base === 'lid' && opt.startsWith('lend')) { this.moveAll(c.at.i, Number(opt.slice(4)), 2); return; }
  }

  // ---------------------------------------------------------------- the step
  step(): void {
    if (this.done) return;
    this.t += DT;
    this.events();
    // Tractors arrive.
    for (const tr of this.tractors) if (tr.state === 'drive' && this.t >= tr.t1) this.arrive(tr);
    // Reach stackers.
    for (const r of this.rs) {
      if (r.downUntil > this.t) continue;
      if (r.downUntil >= 0 && r.downUntil <= this.t) { r.downUntil = -1; this.say(`RS ${BLOCK_NAME[r.block]}`, 'Fixed, back in work.', 'ok', { k: 'block', i: r.block }); this.expire('rsdown'); }
      if (r.serving >= 0 && this.t >= r.busy) {
        const tr = this.tractors[r.serving]; r.serving = -1;
        if (tr.loaded) { tr.loaded = false; this.free(tr); } // discharge box grounded
        else if (tr.job) { tr.loaded = true; this.drive(tr, { k: 'crane', i: tr.job[0] }); } // load box on board
        else this.free(tr);
      }
      if (r.serving < 0 && r.q.length) {
        const id = r.q.shift()!; const tr = this.tractors[id];
        r.serving = id; tr.state = 'rs'; r.busy = this.t + Math.round(RS_S * this.rng.range(0.85, 1.2));
      }
    }
    // Cranes.
    this.cranes.forEach((c, k) => this.craneStep(c, k));
    // Stats.
    const parkedIdle = this.tractors.some((t) => t.crane === -1 && t.state === 'park');
    for (const tr of this.tractors) {
      if (tr.state === 'drive') { tr.driveS++; if (!tr.loaded) tr.emptyS++; }
      if (tr.state === 'park') tr.parkedS++;
    }
    for (const c of this.cranes) if (c.state === 'wait') { c.waitS++; if (parkedIdle) this.wastedParkS++; }
    this.checkCalls();
    if (this.cranes.every((c) => c.state === 'done')) {
      this.lastBox = Math.max(...this.cranes.map((c) => c.lastBox));
      this.done = true;
      const late = Math.round((this.lastBox - DEADLINE) / 60);
      this.say('Ship', late > 0 ? `Last box ${clock(this.lastBox)}: ${late} min after the tide.` : `Last box ${clock(this.lastBox)}: she makes the tide.`, late > 0 ? 'bad' : 'ok');
    }
    if (this.t >= HARD_END) this.done = true;
  }

  private craneStep(c: Crane, k: number): void {
    if (c.state === 'done') return;
    if (c.state === 'down' || c.state === 'lid') {
      if (this.t < c.downUntil) return;
      if (c.state === 'down') { this.say(c.name, 'Fault cleared, back in work.', 'ok', { k: 'crane', i: k }); this.expire('down', k); }
      c.state = c.serving >= 0 ? 'work' : 'wait'; c.downUntil = -1;
    }
    if (c.state === 'work') {
      if (this.t < c.until) return;
      const tr = this.tractors[c.serving]; const j = c.jobs[c.done];
      c.serving = -1; c.done++; c.lastBox = this.t;
      if (j.kind === 'dsch') { tr.loaded = true; tr.forDsch = false; this.drive(tr, { k: 'block', i: j.block }); }
      else { tr.loaded = false; j.by = -1; tr.job = null; this.free(tr); }
      if (c.done >= c.jobs.length) {
        c.state = 'done';
        this.say(c.name, `Last box. ${c.name} finished at ${clock(this.t)}.`, 'ok', { k: 'crane', i: k });
        this.expire('starve', k);
        // Its tractors go to the park, unassigned, and the dispatcher is asked where they go.
        for (const t of this.tractors) if (t.crane === k) { t.next = -1; if (this.changeable(t)) { this.leaveQueues(t); this.free(t); } }
        const open = this.cranes.filter((x) => x.state !== 'done');
        if (open.length) {
          const lc = this.longCrane();
          this.ask({ id: `done:${k}`, title: `${c.name} finished`, text: `Its tractors are going to the park, unassigned. Where should they work?`, at: { k: 'crane', i: k }, weighty: false,
            options: [...open.map((x) => ({ id: `to${x.id}`, label: `All to ${x.name}`, hint: x.id === lc ? 'the crane forecast to finish last' : `${x.jobs.length - x.done} moves left` })), ...(open.length > 1 ? [{ id: 'split', label: 'Share them out', hint: 'one each in turn' }] : [])] });
        }
        return;
      }
      c.state = 'wait';
    }
    // Waiting: start the next move if the right tractor is here.
    const j = c.jobs[c.done];
    const here = this.tractors.filter((t) => t.state === 'craneQ' && t.at.k === 'crane' && t.at.i === k);
    let pick: Tractor | undefined;
    if (j.kind === 'dsch') pick = here.find((t) => !t.loaded && t.forDsch);
    else pick = here.find((t) => t.loaded && t.job && t.job[0] === k && t.job[1] === c.done);
    // An empty tractor waiting here with no discharge left for it goes to fetch a load instead.
    for (const t of here) if (!t.loaded && t.forDsch && t !== pick && this.dschUncovered(k) < 0) { this.leaveQueues(t); this.free(t); }
    if (!pick) return;
    pick.state = 'underCrane'; c.serving = pick.id; c.state = 'work'; c.until = this.t + j.secs;
  }

  // ---------------------------------------------------------------- scheduled events
  private events(): void {
    const e = this.ev, t = this.t;
    if (t === e.lid) {
      const k = 0, c = this.cranes[k];
      if (c.state !== 'done') {
        this.say(c.name, 'Hatch lid off bay 6 in 10 min: no moves for about 8 min.', 'warn', { k: 'crane', i: k });
        this.ask({ id: `lid:${k}`, title: `${c.name}: hatch lid in 10 min`, text: 'The crane lifts a hatch cover off and does no moves for about 8 min. Its tractors will queue under it.', at: { k: 'crane', i: k }, weighty: false,
          options: [{ id: 'lend1', label: 'Move 2 of its tractors to STS2', hint: 'they stay there' }, { id: 'leave', label: 'Leave them', hint: 'they wait under STS1' }] });
      }
    }
    if (t === e.lid + 600) { const c = this.cranes[0]; if (c.state !== 'done') { c.state = c.state === 'work' ? 'work' : 'lid'; c.downUntil = t + 8 * 60; if (c.state === 'work') c.until += 8 * 60; this.expire('lid'); } }
    if (t === e.craneDown) {
      const k = 2, c = this.cranes[k];
      if (c.state !== 'done') {
        c.state = 'down'; c.downUntil = t + e.craneDownFor; if (c.serving >= 0) c.until += e.craneDownFor;
        c.downGuess = t + Math.round(e.craneDownFor * this.rng.range(0.7, 1.3));
        this.say(c.name, `Spreader fault. Engineer says back ~${clock(c.downGuess)}.`, 'bad', { k: 'crane', i: k });
        const lc = [0, 1].filter((x) => this.cranes[x].state !== 'done');
        this.ask({ id: `down:${k}`, title: `${c.name} broken down`, text: `Spreader fault. The engineer's guess: back about ${clock(c.downGuess)} (guesses can be out by a third). Its ${this.assigned(k).length} tractors are queuing under it.`, at: { k: 'crane', i: k }, weighty: true,
          options: [...lc.map((x) => ({ id: `to${x}`, label: `Send them all to ${this.cranes[x].name}`, hint: `${this.cranes[x].jobs.length - this.cranes[x].done} moves left` })), { id: 'leave', label: 'Keep them there', hint: 'ready the moment it is fixed' }] });
      }
    }
    if (t === e.rsDown) {
      const b = 2, r = this.rs[b];
      r.downUntil = t + e.rsDownFor; if (r.serving >= 0) r.busy += e.rsDownFor;
      r.downGuess = t + Math.round(e.rsDownFor * this.rng.range(0.7, 1.3));
      this.say(`RS ${BLOCK_NAME[b]}`, `Hydraulic leak. Back ~${clock(r.downGuess)}. Tractors for block C will queue.`, 'bad', { k: 'block', i: b });
      this.ask({ id: `rsdown:${b}`, title: `Block ${BLOCK_NAME[b]}: reach stacker down`, text: `Back about ${clock(r.downGuess)}. Tractors dropping or fetching boxes in block ${BLOCK_NAME[b]} will wait. Cranes whose next boxes are in C will starve.`, at: { k: 'block', i: b }, weighty: false,
        options: [{ id: 'ok', label: 'Noted', hint: 'move tractors yourself if a crane starves' }] });
    }
    if (t >= e.trDown && e.trDown > 0) {
      const tr = this.tractors[e.trDownId];
      // Breaks down only when empty at a stop (SIMPLIFIED), so no box is stranded.
      if (!tr.loaded && tr.state !== 'drive' && tr.state !== 'underCrane' && tr.state !== 'rs') {
        e.trDown = -1;
        this.leaveQueues(tr); tr.state = 'down'; tr.at = { k: 'park', i: 0 }; tr.to = tr.at; tr.next = -2;
        const was = tr.crane >= 0 ? this.cranes[tr.crane].name : 'the park'; tr.crane = -1;
        this.say(tr.name, `Flat tyre, towed to the park. Out for the rest of the ship. ${was} has one tractor fewer.`, 'bad', { k: 'park', i: 0 });
        this.ask({ id: 'trdown:0', title: `${tr.name} out of action`, text: `${was} has one tractor fewer now.`, at: { k: 'park', i: 0 }, weighty: false, options: [{ id: 'ok', label: 'Noted', hint: '' }] });
      }
    }
  }

  /** A crane starving while another has spare tractors queuing: suggest a move (only one open per crane). */
  private checkCalls(): void {
    if (this.t % 30) return;
    this.cranes.forEach((c, k) => {
      if (c.state !== 'wait') { this.expire('starve', k); return; }
      const since = this.cranesWaitedFor(k);
      if (since < 180) return;
      const spare = this.cranes.map((_, x) => ({ x, n: this.tractors.filter((t) => t.crane === x && t.state === 'craneQ').length }))
        .filter((o) => o.x !== k && o.n >= 2);
      const parked = this.tractors.filter((t) => t.crane === -1 && t.state === 'park').length;
      if (!this.assigned(k).length) {
        // No tractors at all: it will never finish unless someone sends one.
        const others = this.cranes.filter((o) => o.id !== k && o.state !== 'done' && this.assigned(o.id).length > 0);
        this.ask({ id: `starve:${k}`, title: `${c.name} has no tractors`, text: `Stopped ${Math.round(since / 60)} min, and it will not move again until a tractor is sent. ${c.jobs.length - c.done} moves left.`, at: { k: 'crane', i: k }, weighty: true,
          options: [...(parked ? [{ id: 'from-1', label: 'Send one from the park', hint: '' }] : []), ...others.map((o) => ({ id: `from${o.id}`, label: `Move one from ${o.name}`, hint: `it has ${this.assigned(o.id).length}` })), { id: 'leave', label: 'Leave it for now', hint: 'asked again in 5 min if still stuck' }] });
        return;
      }
      if (!spare.length && !parked) return;
      this.ask({ id: `starve:${k}`, title: `${c.name} waiting for tractors`, text: `Stopped ${Math.round(since / 60)} min for want of a tractor. ${spare.map((s) => `${this.cranes[s.x].name} has ${s.n} queuing`).join('; ')}${parked ? `${spare.length ? '; ' : ''}${parked} unassigned in the park` : ''}.`, at: { k: 'crane', i: k }, weighty: false,
        options: [...(parked ? [{ id: 'from-1', label: 'Send one from the park', hint: '' }] : []), ...spare.map((s) => ({ id: `from${s.x}`, label: `Move one from ${this.cranes[s.x].name}`, hint: 'it changes at its next stop' })), { id: 'leave', label: 'Leave it', hint: '' }] });
    });
  }
  private waitStart: number[] = [-1, -1, -1];
  private cranesWaitedFor(k: number): number {
    const c = this.cranes[k];
    if (c.state !== 'wait') { this.waitStart[k] = -1; return 0; }
    if (this.waitStart[k] < 0) this.waitStart[k] = this.t;
    return this.t - this.waitStart[k];
  }

  // ---------------------------------------------------------------- score
  score(): { total: number; late: number; waitMin: number[]; wastedMin: number; emptyPct: number; grade: string } {
    const end = this.lastBox >= 0 ? this.lastBox : HARD_END;
    const late = Math.round((end - DEADLINE) / 60);
    const waitMin = this.cranes.map((c) => Math.round(c.waitS / 60));
    const drive = this.tractors.reduce((a, t) => a + t.driveS, 0), empty = this.tractors.reduce((a, t) => a + t.emptyS, 0);
    const wastedMin = Math.round(this.wastedParkS / 60);
    const shipPts = Math.max(0, Math.min(700, 700 - Math.max(0, late) * 14 + Math.max(0, -late) * 4));
    const waitPts = Math.max(0, 300 - waitMin.reduce((a, b) => a + b, 0) * 0.6 - wastedMin * 3);
    const total = Math.round(Math.min(1000, shipPts + waitPts));
    return { total, late, waitMin, wastedMin, emptyPct: drive ? Math.round(empty / drive * 100) : 0, grade: total >= 850 ? 'A' : total >= 700 ? 'B' : total >= 500 ? 'C' : 'D' };
  }
}

export function clock(t: number): string {
  if (!isFinite(t)) return '—';
  const m = Math.floor(t / 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Hands off: the planner's split, every call left to expire or answered with its last option. */
export function runHandsOff(seed: number): DispatchSim {
  const s = new DispatchSim(seed);
  while (!s.done) { s.step(); for (const c of s.calls) if (!c.answered) s.command({ c: 'answer', call: c.id, option: c.options[c.options.length - 1].id }); }
  return s;
}
/** A simple rule a good dispatcher follows: every few minutes, move a tractor from the crane with the most slack to
 *  the crane forecast to finish last, when that brings the ship's finish forward. Used for the debrief comparison. */
export function runLongCraneRule(seed: number): DispatchSim {
  const s = new DispatchSim(seed);
  while (!s.done) {
    s.step();
    for (const c of s.calls) if (!c.answered) {
      const lc = s.longCrane();
      const opt = c.options.find((o) => o.id === `to${lc}`) ?? c.options.find((o) => o.id === 'split') ?? c.options[c.options.length - 1];
      s.command({ c: 'answer', call: c.id, option: opt.id });
    }
    if (s.t % 300 === 0) balance(s);
  }
  return s;
}
/** One balancing move, if it helps: the crane forecast last takes a tractor from the crane forecast first. */
export function balance(s: DispatchSim): boolean {
  const open = s.cranes.filter((c) => c.state !== 'done').map((c) => c.id);
  const parked = s.tractors.filter((t) => t.crane === -1 && t.state === 'park');
  const lc = s.longCrane(); if (lc < 0) return false;
  if (parked.length) { s.command({ c: 'assign', tr: parked[0].id, crane: lc }); return true; }
  if (open.length < 2) return false;
  if (s.cranes[lc].state === 'down') return false;
  const donors = open.filter((k) => k !== lc && s.assigned(k).filter((t) => t.next === -2).length > 1).sort((a, b) => s.forecast(a) - s.forecast(b));
  if (!donors.length) return false;
  const d = donors[0];
  // Would the move help? Compare the ship forecast before and after (approximate: one tractor fewer / more).
  const before = s.shipForecast();
  const tr = s.assigned(d).find((t) => t.next === -2)!;
  tr.crane = lc; const after = Math.max(...open.map((k) => s.forecast(k))); tr.crane = d;
  if (after >= before - 60) return false;
  s.command({ c: 'shift', from: d, to: lc });
  return true;
}
