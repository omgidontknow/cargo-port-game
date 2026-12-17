/**
 * Yard planner demo (branch preview only). Its own tiny model: nothing shared with src/.
 *
 * Exports for the Northline Arno arrive at the gate one by one over the days before she berths. You decide where each
 * goes in block C (9 stacks, 4 high). At loading, the ship takes boxes in stowage order: the last port's boxes first
 * (they go lowest in the ship), and heavy before light within a port. A box the crane needs that sits under boxes it
 * needs later must be dug out: each box moved off is a rehandle, and rehandles make the crane wait.
 * The night before she berths you get a few housekeeping moves to tidy the block.
 * Deterministic from a seed; the placements and moves are a command log.
 *
 * Realism tags: see REALISM; numbers marked INVENTED are tuning, not facts.
 */

export const STACKS = 9;
export const TIERS = 4;
export const PODS = ['HAM', 'ANR', 'RTM'] as const; // the Arno's rotation after Coldharbour: RTM, then ANR, then HAM
export const POD_NAME: Record<string, string> = { HAM: 'Hamburg', ANR: 'Antwerp', RTM: 'Rotterdam' };
export const WEIGHTS = ['H', 'M', 'L'] as const;
export const WEIGHT_NAME: Record<string, string> = { H: 'heavy', M: 'medium', L: 'light' };
export const N_EXPORTS = 30; // INVENTED: the Arno's exports through block C (34 of 36 slots with the other ship's 4)
export const NIGHT_MOVES = 5; // INVENTED: housekeeping moves the night shift can spare
const CRANE_S = 120; // INVENTED: a load move with the box ready
const RS_DELIVER_S = 75; // INVENTED: reach stacker picks a box off the top and puts it on a tractor
const RS_REHANDLE_S = 60; // INVENTED: reach stacker moves a box from one stack to another

export const REALISM = [
  ['REAL', 'Exports are grouped by vessel, port of discharge and weight class, so the load sequence can pull the right boxes without digging (02_DOMAIN_REFERENCE §7).'],
  ['REAL', 'The last port\'s boxes and the heaviest go lowest in the ship, so they are loaded first: in the yard they want to be on top at load time, the opposite of how they arrive.'],
  ['REAL', 'Every box moved to reach another is a rehandle: unproductive work and the yard\'s core cost. Housekeeping in quiet hours (often at night) tidies stacks before a ship.'],
  ['REAL', 'A box\'s weight class can change when its verified gross mass (VGM) comes in; bookings can be rolled to a later ship.'],
  ['SIMPLIFIED', 'One block of 9 stacks, 4 high, one reach stacker; boxes arrive one at a time and wait for your decision; the crane takes any box of the class it needs next.'],
  ['INVENTED', 'Box counts, the class mix, 120 s a crane move, 75 s to deliver, 60 s a rehandle, 5 night moves, the score.'],
] as const;

class Rng {
  s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  int(a: number, b: number): number { return a + Math.floor(this.next() * (b - a + 1)); }
}

export interface Box { id: number; no: string; pod: string; w: string; /** shut out of this ship (rolled) or another ship's box */ dead: boolean; other: boolean; at: number }
/** Load order: HAM before ANR before RTM; heavy before medium before light. 99 = not loading on this ship. */
export const rank = (b: Box) => b.dead || b.other ? 99 : PODS.indexOf(b.pod as typeof PODS[number]) * 3 + WEIGHTS.indexOf(b.w as typeof WEIGHTS[number]);
export const className = (r: number) => r >= 99 ? 'not this ship' : `${PODS[Math.floor(r / 3)]} ${WEIGHT_NAME[WEIGHTS[r % 3]]}`;

export type Phase = 'receive' | 'night' | 'load' | 'done';
export type Cmd = { c: 'place'; stack: number } | { c: 'move'; from: number; to: number } | { c: 'auto' } | { c: 'startLoad' };
export interface Radio { who: string; text: string; tone: 'info' | 'warn' | 'bad' | 'ok' }
export interface LoadEvent { t: number; kind: 'deliver' | 'rehandle'; box: number; from: number; to: number }

export class YardSim {
  readonly seed: number;
  rng: Rng;
  /** stacks 0..8, and [STACKS] = a ground slot beside the block for dug-out boxes when every stack is full */
  stacks: number[][] = Array.from({ length: STACKS + 1 }, () => []);
  boxes: Box[] = [];
  /** boxes still to arrive, in gate order */
  queue: number[] = [];
  phase: Phase = 'receive';
  nightLeft = NIGHT_MOVES;
  radio: Radio[] = [];
  log: Cmd[] = [];
  // loading
  t = 0; craneReady = 0; rsFree = 0; craneWait = 0; rehandles = 0; loaded = 0; events: LoadEvent[] = [];
  private vgmAt: number; private rollAt: number;

  constructor(seed: number) {
    this.seed = seed;
    this.rng = new Rng(seed * 6007 + 3);
    const r = this.rng;
    // Another ship's boxes already in the block (they leave after the Arno).
    for (const st of [1, 6]) for (let k = 0; k < 2; k++) { const b = this.newBox('—', '—', false, true); this.stacks[st].push(b.id); b.at = st; }
    // The Arno's bookings: 26 boxes, a mix per port and weight. INVENTED.
    const mix: [string, string, number][] = [];
    for (const pod of PODS) for (const w of WEIGHTS) mix.push([pod, w, 1]);
    for (let k = 0; k < N_EXPORTS - 9; k++) mix[r.int(0, 8)][2]++;
    const order: number[] = [];
    for (const [pod, w, n] of mix) for (let k = 0; k < n; k++) order.push(this.newBox(pod, w, false, false).id);
    // Gate order is random, with a lean: light boxes (empties-ish) tend to come early, heavy late (INVENTED).
    const key = new Map(order.map((id) => [id, -WEIGHTS.indexOf(this.boxes[id].w as 'H') * 0.6 + r.next() * 3]));
    order.sort((a, b) => key.get(a)! - key.get(b)! || a - b);
    this.queue = order;
    this.vgmAt = r.int(10, 15); this.rollAt = r.int(19, 24);
    this.say('Planner', `Bookings are in for the Arno: ${N_EXPORTS} exports for Rotterdam, Antwerp and Hamburg. Block C is yours.`, 'info');
  }
  private newBox(pod: string, w: string, dead: boolean, other: boolean): Box {
    const id = this.boxes.length;
    const L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
    const no = other ? `OTH${String(100 + id)}` : `NLU${L[this.rng.int(0, L.length - 1)]}${String(this.rng.int(100000, 999999))}`;
    const b: Box = { id, no, pod, w, dead, other, at: -1 };
    this.boxes.push(b);
    return b;
  }
  say(who: string, text: string, tone: Radio['tone']): void { this.radio.push({ who, text, tone }); }

  get next(): Box | null { return this.queue.length ? this.boxes[this.queue[0]] : null; }
  height(s: number): number { return this.stacks[s].length; }
  top(s: number): Box | null { const st = this.stacks[s]; return st.length ? this.boxes[st[st.length - 1]] : null; }
  /** Boxes in this stack that sit on top of a box needed earlier than them: each will cost a rehandle (or more). */
  badness(s: number): number {
    const st = this.stacks[s].map((i) => rank(this.boxes[i]));
    let n = 0; for (let i = 0; i < st.length; i++) for (let j = i + 1; j < st.length; j++) if (st[j] > st[i]) { n++; break; }
    return n;
  }
  /** Boxes buried under a later box, across the block (a quick count of trouble ahead). */
  buried(): number {
    let n = 0;
    for (const st of this.stacks) for (let i = 0; i < st.length; i++) { const r = rank(this.boxes[st[i]]); if (r >= 99) continue; if (st.slice(i + 1).some((j) => rank(this.boxes[j]) > r)) n++; }
    return n;
  }
  /** Bookings still to arrive, by class. */
  toCome(): number[] { const c = Array(9).fill(0); for (const id of this.queue) c[rank(this.boxes[id])]++; return c; }

  // ---------------------------------------------------------------- commands
  command(cmd: Cmd): string | null { const e = this.apply(cmd); if (!e) this.log.push(cmd); return e; }
  private apply(cmd: Cmd): string | null {
    if (cmd.c === 'auto') { const b = this.next; if (!b || this.phase !== 'receive') return 'no box at the gate'; return this.apply({ c: 'place', stack: nearestStack(this) }); } // the planner's habit
    if (cmd.c === 'place') {
      if (this.phase !== 'receive') return 'all boxes are in';
      const b = this.next; if (!b) return 'no box at the gate';
      if (cmd.stack < 0 || cmd.stack >= STACKS) return 'no such stack';
      if (this.height(cmd.stack) >= TIERS) return `stack ${cmd.stack + 1} is full`;
      this.stacks[cmd.stack].push(b.id); b.at = cmd.stack; this.queue.shift();
      const placed = N_EXPORTS - this.queue.length;
      if (placed === this.vgmAt) this.vgm();
      if (placed === this.rollAt) this.roll();
      if (!this.queue.length) { this.phase = 'night'; this.say('Night shift', `All in. ${NIGHT_MOVES} housekeeping moves to spare tonight before the Arno berths.`, 'info'); }
      return null;
    }
    if (cmd.c === 'move') {
      if (this.phase !== 'night') return 'housekeeping is for the night before the ship';
      if (this.nightLeft <= 0) return 'no housekeeping moves left';
      if (cmd.from === cmd.to) return 'pick another stack';
      if (!this.height(cmd.from)) return 'that stack is empty';
      if (this.height(cmd.to) >= TIERS) return `stack ${cmd.to + 1} is full`;
      const id = this.stacks[cmd.from].pop()!; this.stacks[cmd.to].push(id); this.boxes[id].at = cmd.to; this.nightLeft--;
      return null;
    }
    if (this.phase === 'receive') return 'boxes are still arriving';
    if (this.phase !== 'night') return 'loading has started';
    this.phase = 'load';
    this.say('Arno', 'Alongside. Loading starts: Hamburg heavies first.', 'info');
    return null;
  }
  private vgm(): void {
    const placed = this.boxes.filter((b) => b.at >= 0 && !b.other && b.w !== 'H');
    if (!placed.length) return;
    const b = placed[this.rng.int(0, placed.length - 1)];
    const was = b.w; b.w = was === 'L' ? 'M' : 'H';
    this.say('VGM', `${b.no} (${POD_NAME[b.pod]}) weighed in ${WEIGHT_NAME[b.w]}, not ${WEIGHT_NAME[was]}. It's in stack ${b.at + 1}.`, 'warn');
  }
  private roll(): void {
    const placed = this.boxes.filter((b) => b.at >= 0 && !b.other && !b.dead && b.pod === 'RTM');
    for (let k = 0; k < 2 && placed.length; k++) {
      const b = placed.splice(this.rng.int(0, placed.length - 1), 1)[0]; b.dead = true;
      this.say('Northline', `${b.no} rolled to next week's ship. It stays in stack ${b.at + 1}.`, 'warn');
    }
  }

  // ---------------------------------------------------------------- loading (one event per call; the view animates it)
  /** The class the crane needs next, or -1 when all are loaded. */
  needNow(): number {
    for (let r = 0; r < 9; r++) if (this.stacks.some((st) => st.some((i) => rank(this.boxes[i]) === r))) return r;
    return -1;
  }
  loadStep(): LoadEvent | null {
    if (this.phase !== 'load') return null;
    const r = this.needNow();
    if (r < 0) { this.phase = 'done'; this.say('Arno', `Loading done: ${this.loaded} boxes, ${this.rehandles} rehandles, crane waited ${Math.round(this.craneWait / 60)} min.`, this.rehandles > 8 ? 'warn' : 'ok'); return null; }
    // The reach stacker takes the box of that class with the fewest boxes on it.
    let best = -1, bestAbove = 99, bestPos = -1;
    this.stacks.forEach((st, s) => st.forEach((id, pos) => { if (rank(this.boxes[id]) !== r) return; const above = s === STACKS ? 0 : st.length - 1 - pos; if (above < bestAbove) { bestAbove = above; best = s; bestPos = pos; } }));
    const st = this.stacks[best];
    if (best === STACKS) { const [bid] = st.splice(bestPos, 1); st.push(bid); bestPos = st.length - 1; } // the ground slot: any box can be picked
    if (st.length - 1 > bestPos) {
      // Dig: move the top box to the stack where it does least harm (one not holding earlier boxes under it, lowest first).
      const id = st.pop()!;
      const to = rehandleTo(this, id, best);
      this.stacks[to].push(id); this.boxes[id].at = to;
      this.rehandles++; this.rsFree = Math.max(this.rsFree, this.t) + RS_REHANDLE_S;
      const ev: LoadEvent = { t: this.rsFree, kind: 'rehandle', box: id, from: best, to };
      this.events.push(ev); this.t = this.rsFree; return ev;
    }
    const id = st.pop()!; this.boxes[id].at = -2;
    this.rsFree = Math.max(this.rsFree, this.t) + RS_DELIVER_S;
    const start = Math.max(this.rsFree, this.craneReady);
    this.craneWait += Math.max(0, this.rsFree - this.craneReady);
    this.craneReady = start + CRANE_S; this.loaded++; this.t = this.rsFree;
    const ev: LoadEvent = { t: start, kind: 'deliver', box: id, from: best, to: -1 };
    this.events.push(ev); return ev;
  }
  runLoad(): void { while (this.phase === 'load') this.loadStep(); }

  score(): { total: number; rehandles: number; waitMin: number; grade: string } {
    const waitMin = Math.round(this.craneWait / 60);
    const total = Math.max(0, Math.round(1000 - this.rehandles * 35 - waitMin * 8));
    return { total, rehandles: this.rehandles, waitMin, grade: total >= 850 ? 'A' : total >= 650 ? 'B' : total >= 450 ? 'C' : 'D' };
  }
}

/** Where a dug-out box goes: a stack that isn't full, preferring one whose boxes are all needed after it (no new
 *  trouble), then the lowest. */
export function rehandleTo(s: YardSim, id: number, from: number): number {
  const r = rank(s.boxes[id]);
  let best = -1, bv = Infinity;
  for (let k = 0; k < STACKS; k++) {
    if (k === from || s.height(k) >= TIERS) continue;
    const harm = s.stacks[k].some((j) => rank(s.boxes[j]) < r) ? 10 : 0;
    const v = harm + s.height(k);
    if (v < bv) { bv = v; best = k; }
  }
  return best < 0 ? STACKS : best; // every stack full: put it on the ground beside the block (SIMPLIFIED)
}
/** The yard rule: put a box where it buries nothing needed before it. Prefer a stack whose top is needed at the same
 *  time or later (closest class), then an empty stack, then the least harm. Never fill the last free slots blindly. */
export function bestStack(s: YardSim, b: Box): number {
  const r = rank(b);
  let best = -1, bv = Infinity;
  for (let k = 0; k < STACKS; k++) {
    if (s.height(k) >= TIERS) continue;
    const st = s.stacks[k].map((i) => rank(s.boxes[i]));
    const minBelow = st.length ? Math.min(...st) : 99;
    let v: number;
    if (!st.length) v = 20; // empty: fine, but keep empties for classes that need them
    else if (minBelow >= r) v = minBelow - r; // everything below is needed later (or same class): no harm
    else v = 100 + (r - minBelow) * 5 + st.filter((x) => x < r).length * 10; // buries earlier boxes
    v += s.height(k) * 0.1;
    if (v < bv) { bv = v; best = k; }
  }
  return best;
}
/** The planner's habit: the stack nearest the gate with room (stack 1, then 2, ...). */
export function nearestStack(s: YardSim): number { for (let k = 0; k < STACKS; k++) if (s.height(k) < TIERS) return k; return -1; }

export function runWith(seed: number, pick: (s: YardSim, b: Box) => number, night?: (s: YardSim) => void): YardSim {
  const s = new YardSim(seed);
  while (s.phase === 'receive') s.command({ c: 'place', stack: pick(s, s.next!) });
  night?.(s);
  s.command({ c: 'startLoad' });
  s.runLoad();
  return s;
}
/** Night housekeeping, greedy: move a box that sits on an earlier one to a stack where it harms nothing. */
export function tidy(s: YardSim): void {
  while (s.nightLeft > 0) {
    let done = false;
    for (let k = 0; k < STACKS && !done; k++) {
      const st = s.stacks[k]; if (st.length < 2) continue;
      const top = rank(s.boxes[st[st.length - 1]]);
      if (!st.slice(0, -1).some((i) => rank(s.boxes[i]) < top)) continue;
      for (let d = 0; d < STACKS; d++) {
        if (d === k || s.height(d) >= TIERS) continue;
        if (s.stacks[d].every((i) => rank(s.boxes[i]) >= top)) { s.command({ c: 'move', from: k, to: d }); done = true; break; }
      }
    }
    if (!done) break;
  }
}
