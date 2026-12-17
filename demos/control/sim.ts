/**
 * Control room demo (phase 3 exploration, branch preview only). Its own tiny model: nothing shared with src/.
 *
 * You are the shift controller of small Coldharbour for one day shift (06:00–14:00): one ship with two cranes,
 * a pool of tractors, two yard blocks with three reach stackers, and the gate with its morning truck peak.
 * An NPC planner hands you a plan at 06:00; it has a flaw or two. Problems come in as calls ("Needs you"), pinned on
 * the map. You move machines, tractors and gate clerks, set who the yard serves first, and answer the calls.
 * Deterministic from a seed (fixed 1 s step, seeded RNG, command log), so a shift can be replayed.
 *
 * The map is a schematic: positions are fixed points and vehicles move along straight legs between them.
 * Realism tags: see REALISM; numbers marked INVENTED are tuning, not facts.
 */

export const DT = 1;
export const START = 6 * 3600;
export const END = 14 * 3600;
/** The ship's berth window: last box by 13:30. INVENTED. */
export const WINDOW_END = 13 * 3600 + 30 * 60;
const HARD_END = 18 * 3600;

const CRANE_S = 110; // INVENTED: one move with a tractor ready (~33 moves/h)
const MACHINE_S = 95; // INVENTED: a reach stacker hands a box to or takes one from a tractor or truck
const MACHINE_MOVE_S = 12 * 60; // INVENTED (domain doc: 10–15 min to move a yard machine to another block)
const GATE_S = 165; // INVENTED: in-gate check for a clean truck
/** Trouble trucks come in three kinds (INVENTED shares and times). The domain doc: about 5% of gate transactions
 *  become trouble tickets, each adding roughly an hour to the turn time [22]. */
export type TCase = 'quick' | 'booking' | 'hold';
const TROUBLE_S: Record<TCase, number> = { quick: 3 * 60, booking: 16 * 60, hold: 20 * 60 }; // in the lane (hold: until they give up)
const ASIDE_EXTRA = 40 * 60; // INVENTED: park, walk to the trouble window, queue there, walk back (domain: ~1 h per ticket)
const HOLD_ASIDE_S = 45 * 60; // INVENTED: a truck that can't be sorted today sits in the area this long before leaving
export const TROUBLE_BAYS = 3; // INVENTED: parking bays in the trouble area
const WASTED_TRIP_MIN = 120; // INVENTED: a truck sent away with a fixable problem counts as a 2 h turn (it has to come back)
const LATE_EXTRA = 6 * 60; // INVENTED: re-planning the stowage for a late box, on top of its crane move
const CLERK_CALLIN_S = 35 * 60; // INVENTED: an extra clerk on overtime arrives after this
export const CLERK_COST = 180; // INVENTED: £ for an overtime clerk for the rest of the shift
/** One-way tractor time between a crane and a block. INVENTED. */
export const LEG: number[][] = [[120, 190], [160, 130]]; // [crane][block]

export const REALISM = [
  ['REAL', 'The shift controller runs live operations: moves equipment, sets priorities and handles exceptions; planners hand over the plan.'],
  ['REAL', 'Yard machines serve both the quay (tractors) and the gate (trucks); who goes first is a real trade-off between crane productivity and truck turn time.'],
  ['REAL', 'Moving a yard machine to another block takes it out of work for a while (domain doc: 10–15 min).'],
  ['REAL', 'Trucks with wrong or missing paperwork ("trouble trucks") hold a gate lane unless sent to a trouble area; about 5% of gate transactions become trouble tickets, each adding roughly an hour to the turn time (02_DOMAIN_REFERENCE [22]).'],
  ['SIMPLIFIED', 'Three kinds of trouble: a quick fix, a booking the haulier must reissue, and a box that can\'t move today (customs hold or no booking). The trouble area has 3 bays.'],
  ['REAL', 'Exports arriving after the cut-off can be accepted or refused; accepting means a late load for the crane.'],
  ['SIMPLIFIED', 'Two blocks, three reach stackers, fixed crane positions (no gantry), tractors in fixed numbers per crane.'],
  ['SIMPLIFIED', 'Each tractor carries one box per trip (no dual cycling); trucks drop or collect one box.'],
  ['SIMPLIFIED', 'The NPC planner\'s plan has deliberate, learnable flaws (too few clerks for the peak, machines where the work isn\'t).'],
  ['INVENTED', 'All times and counts (crane ~110 s a move, machine ~95 s, gate ~110 s, truck arrivals, breakdown length, £ costs).'],
] as const;

class Rng {
  s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  int(a: number, b: number): number { return Math.floor(this.range(a, b + 1)); }
}

export type Prio = 'quay' | 'gate' | 'fifo';
export interface Job { kind: 'dis' | 'load'; block: number; /** extra crane seconds (a late box) */ extra?: number }
export interface Crane { id: number; name: string; jobs: Job[]; done: number; state: 'work' | 'wait' | 'done' | 'down'; until: number; cause: Cause | null; waitSince: number; downUntil: number; tractors: number; /** seconds left of a move paused by a fault */ left: number }
export type TState = 'toCrane' | 'atCrane' | 'toBlock' | 'atBlock' | 'idle';
export interface Tractor { id: number; crane: number; state: TState; job: Job | null; t0: number; t1: number; block: number; loaded: boolean }
export interface Truck { id: number; kind: 'drop' | 'pick'; block: number; arrive: number; state: 'gateQ' | 'lane' | 'trouble' | 'toBlock' | 'yardQ' | 'served' | 'gone' | 'turned'; trouble: boolean; t1: number; lane: number; late: boolean; fixed: boolean; tcase?: TCase; /** sent away unserved */ away?: boolean }
export interface Machine { id: number; name: string; block: number; busy: number; serving: { k: 'tractor' | 'truck'; id: number } | null; movingTo: number; downUntil: number; downGuess: number; worked: number }
export interface Lane { open: boolean; truck: number; until: number }
export type Cause = 'tractor' | 'yard' | 'down' | 'machineDown';
export const CAUSE_TEXT: Record<Cause, string> = { tractor: 'waiting for tractors', yard: 'tractors held up in the yard', down: 'crane broken down', machineDown: 'its block\'s reach stacker is down' };

export interface Radio { t: number; who: string; text: string; tone: 'info' | 'warn' | 'bad' | 'ok'; at?: Pin }
export type Pin = { k: 'crane' | 'block' | 'gate' | 'machine'; i: number };
export interface Call { id: string; t: number; title: string; text: string; at: Pin; options: { id: string; label: string; hint: string }[]; weighty: boolean; answered: string | null }
export type Cmd =
  | { c: 'moveMachine'; m: number; block: number }
  | { c: 'tractors'; crane: number; n: number }
  | { c: 'prio'; block: number; prio: Prio }
  | { c: 'lane'; lane: number; open: boolean }
  | { c: 'callClerk' }
  | { c: 'imports'; block: number }
  | { c: 'answer'; call: string; option: string };
export interface Decision { t: number; text: string; pin: Pin }

export const BLOCK_NAME = ['A', 'B'];
export const N_TRACTORS = 10;

export class ControlSim {
  readonly seed: number;
  rng: Rng;
  t = START;
  cranes: Crane[] = [];
  tractors: Tractor[] = [];
  trucks: Truck[] = [];
  machines: Machine[] = [];
  lanes: Lane[] = [];
  prio: Prio[] = ['quay', 'fifo'];
  clerks = 2;
  clerkComing = -1;
  overtime = 0;
  importsTo = 0;
  /** Waiting work at each block's machines: tractors and trucks, in arrival order. */
  yardQ: { k: 'tractor' | 'truck'; id: number; since: number }[][] = [[], []];
  radio: Radio[] = [];
  calls: Call[] = [];
  log: { t: number; cmd: Cmd }[] = [];
  decisions: Decision[] = [];
  /** Crane wait seconds by cause and block involved, for the debrief. */
  craneWait: Record<string, number> = {};
  lastBox = -1;
  plan: string[] = [];
  private arrivals: { t: number; kind: 'drop' | 'pick'; block: number; trouble: boolean; late: boolean }[] = [];
  private nextArrival = 0;
  private breakAt: number;
  private breakMachine: number;
  private breakLen: number;
  private craneFaultAt: number;
  refused = 0;
  /** customers sent away with a problem the terminal could have fixed */
  complaints = 0;
  troubleUsed(): number { return this.trucks.filter((k) => k.state === 'trouble').length; }
  turnedAway = 0;
  private flags = new Set<string>();

  constructor(seed: number) {
    this.seed = seed;
    this.rng = new Rng(seed);
    const r = this.rng;
    // The ship: each crane works its half, discharge then load per bay, from the planner's blocks.
    // Exports for this ship sit 30% in A, 70% in B (the planner's stacking); imports go to A.
    for (let c = 0; c < 2; c++) {
      const jobs: Job[] = [];
      const bays = c === 0 ? 4 : 4;
      for (let b = 0; b < bays; b++) {
        const dis = r.int(18, 24) + (c === 1 ? 2 : 0), load = r.int(18, 24);
        for (let k = 0; k < dis; k++) jobs.push({ kind: 'dis', block: -1 });
        for (let k = 0; k < load; k++) jobs.push({ kind: 'load', block: r.next() < 0.3 ? 0 : 1 });
      }
      this.cranes.push({ id: c, name: `STS${c + 1}`, jobs, done: 0, state: 'wait', until: 0, cause: 'tractor', waitSince: START, downUntil: -1, tractors: 5, left: 0 });
    }
    for (let i = 0; i < N_TRACTORS; i++) this.tractors.push({ id: i, crane: i % 2, state: 'idle', job: null, t0: START, t1: START, block: 0, loaded: false });
    // The planner's flaw 1: two machines in A, one in B, though B holds most exports and the gate drops go there.
    this.machines = [0, 0, 1].map((b, i) => ({ id: i, name: `RS${i + 1}`, block: b, busy: 0, serving: null, movingTo: -1, downUntil: -1, downGuess: -1, worked: 0 }));
    // The gate: three lanes, two clerks rostered (flaw 2: the peak needs three).
    this.lanes = [0, 1, 2].map((i) => ({ open: i < 2, truck: -1, until: 0 }));
    // Trucks: steady from 06:00, a peak 07:00–10:00. Drops of exports for the next ship go to B; pickups of
    // imports from the last ship, from A or B.
    let tt = START + r.range(60, 300);
    let id = 0;
    while (tt < END - 30 * 60) {
      const h = tt / 3600;
      const perHour = h >= 7 && h < 10 ? 38 : h < 7 ? 14 : 16; // INVENTED
      const kind = r.next() < 0.5 ? 'drop' : 'pick';
      this.arrivals.push({ t: Math.round(tt), kind, block: kind === 'drop' ? 1 : r.next() < 0.5 ? 0 : 1, trouble: r.next() < 0.1, late: false });
      tt += r.range(0.4, 1.6) * 3600 / perHour;
      id++;
    }
    // One export for this ship arrives after the cut-off (a call: accept or refuse).
    const lateAt = START + r.int(150, 210) * 60;
    this.arrivals.push({ t: lateAt, kind: 'drop', block: 1, trouble: false, late: true });
    this.arrivals.sort((a, b) => a.t - b.t);
    // A reach stacker breaks down mid-morning; one crane has a short spreader fault later.
    this.breakAt = START + r.int(140, 200) * 60;
    this.breakMachine = r.int(0, 2);
    this.breakLen = r.int(40, 75) * 60;
    this.craneFaultAt = START + r.int(260, 330) * 60;
    this.plan = [
      'Imports from the ship go to block A.',
      'Exports for the ship: about 30% in A, 70% in B.',
      'RS1 and RS2 in block A, RS3 in block B.',
      'Tractors: 5 to STS1, 5 to STS2.',
      'Gate: two clerks, two lanes open (the third lane has no clerk).',
      'Block A serves the quay first; block B first come, first served.',
    ];
    this.say('Planner', 'Morning. Plan for the day shift is in: Northline Arno on berth 1, STS1 and STS2, last box by 13:30. Gate peak from 07:00.', 'info');
  }

  get done(): boolean { return (this.lastBox >= 0 && this.t >= END) || this.t >= HARD_END; }
  remaining(c: Crane): number { return c.jobs.length - c.done; }

  say(who: string, text: string, tone: Radio['tone'] = 'info', at?: Pin): void { this.radio.push({ t: this.t, who, text, tone, at }); }
  private decide(text: string, pin: Pin): void { this.decisions.push({ t: this.t, text, pin }); }

  // ------------------------------------------------------------------ commands
  command(cmd: Cmd): string | null {
    const err = this.apply(cmd);
    if (!err) this.log.push({ t: this.t, cmd });
    return err;
  }
  private apply(cmd: Cmd): string | null {
    switch (cmd.c) {
      case 'moveMachine': {
        const m = this.machines[cmd.m];
        if (!m) return 'No such machine.';
        if (m.block === cmd.block && m.movingTo < 0) return `${m.name} is already in block ${BLOCK_NAME[cmd.block]}.`;
        if (m.downUntil > this.t) return `${m.name} is broken down.`;
        if (m.serving) return `${m.name} is mid-move; try again in a moment.`;
        m.movingTo = cmd.block; m.busy = this.t + MACHINE_MOVE_S;
        this.say(m.name, `Moving to block ${BLOCK_NAME[cmd.block]}, about ${Math.round(MACHINE_MOVE_S / 60)} min.`, 'info', { k: 'machine', i: m.id });
        this.decide(`moved ${m.name} to block ${BLOCK_NAME[cmd.block]}`, { k: 'block', i: cmd.block });
        return null;
      }
      case 'tractors': {
        const o = 1 - cmd.crane;
        const n = Math.max(0, Math.min(N_TRACTORS, cmd.n));
        if (this.cranes[cmd.crane].state === 'done' && n > 0) return `${this.cranes[cmd.crane].name} has finished.`;
        this.cranes[cmd.crane].tractors = n; this.cranes[o].tractors = N_TRACTORS - n;
        this.decide(`tractors ${this.cranes[0].tractors} / ${this.cranes[1].tractors} (STS1 / STS2)`, { k: 'crane', i: cmd.crane });
        return null;
      }
      case 'prio':
        this.prio[cmd.block] = cmd.prio;
        this.decide(`block ${BLOCK_NAME[cmd.block]} serves ${cmd.prio === 'quay' ? 'the quay first' : cmd.prio === 'gate' ? 'trucks first' : 'first come, first served'}`, { k: 'block', i: cmd.block });
        return null;
      case 'lane': {
        const l = this.lanes[cmd.lane];
        if (!l) return 'No such lane.';
        if (cmd.open && this.lanes.filter((x) => x.open).length >= this.clerks) return 'No clerk free for another lane. Call one in on overtime.';
        if (!cmd.open && l.truck >= 0) return 'A truck is in that lane; it closes when it clears.';
        l.open = cmd.open;
        this.decide(`${cmd.open ? 'opened' : 'closed'} gate lane ${cmd.lane + 1}`, { k: 'gate', i: 0 });
        return null;
      }
      case 'callClerk':
        if (this.clerkComing >= 0 || this.clerks >= 3) return 'A third clerk is already on the way or on shift.';
        this.clerkComing = this.t + CLERK_CALLIN_S; this.overtime += CLERK_COST;
        this.say('Gate', `Calling Dana in on overtime. Here in about ${Math.round(CLERK_CALLIN_S / 60)} min.`, 'info', { k: 'gate', i: 0 });
        this.decide('called a third gate clerk on overtime', { k: 'gate', i: 0 });
        return null;
      case 'imports':
        this.importsTo = cmd.block;
        this.decide(`imports to block ${BLOCK_NAME[cmd.block]}`, { k: 'block', i: cmd.block });
        return null;
      case 'answer': {
        const call = this.calls.find((c) => c.id === cmd.call);
        if (!call) return 'No such call.';
        if (call.answered) return 'Already answered.';
        if (!call.options.some((o) => o.id === cmd.option)) return 'No such answer.';
        call.answered = cmd.option;
        const err = this.onAnswer(call, cmd.option);
        if (err) call.answered = null; // the answer couldn't be carried out: the call stays open for another
        return err;
      }
    }
  }

  private raise(call: Omit<Call, 't' | 'answered'>): void {
    if (this.calls.some((c) => c.id === call.id)) return;
    this.calls.push({ ...call, t: this.t, answered: null });
    this.say(call.title.split(':')[0], call.text, call.weighty ? 'bad' : 'warn', call.at);
  }

  private onAnswer(call: Call, o: string): string | null {
    const [kind, arg] = call.id.split(':');
    if (kind === 'trouble') {
      const tk = this.trucks[Number(arg)];
      const tc = tk.tcase ?? 'booking';
      if (tk.state !== 'lane') return null;
      if (o === 'aside') {
        if (this.troubleUsed() >= TROUBLE_BAYS) return `The trouble area is full (${TROUBLE_BAYS} bays). Sort it in the lane or turn it away.`;
        const l = this.lanes[tk.lane]; l.truck = -1; l.until = 0;
        tk.state = 'trouble'; tk.t1 = this.t + (tc === 'hold' ? HOLD_ASIDE_S : TROUBLE_S[tc] + ASIDE_EXTRA);
        this.say('Gate', `${this.plate(tk)} parked in the trouble area. Lane ${tk.lane + 1} free.`, 'ok', { k: 'gate', i: 0 });
        this.decide(`sent truck ${this.plate(tk)} to the trouble area`, { k: 'gate', i: 0 });
      } else if (o === 'away') {
        const l = this.lanes[tk.lane]; l.truck = -1; l.until = 0;
        tk.state = 'gone'; tk.away = true;
        if (tc !== 'hold') { this.complaints++; this.say('Haulier', `${this.plate(tk)} sent away with a problem we could have fixed. The customer is not happy.`, 'warn', { k: 'gate', i: 0 }); }
        else this.say('Gate', `${this.plate(tk)} sent away: the box can't move today anyway. Lane ${tk.lane + 1} free.`, 'ok', { k: 'gate', i: 0 });
        this.decide(`turned truck ${this.plate(tk)} away`, { k: 'gate', i: 0 });
      } else this.decide(`kept truck ${this.plate(tk)} in the lane to sort it`, { k: 'gate', i: 0 });
      return null;
    }
    if (kind === 'late') {
      const tk = this.trucks[Number(arg)];
      if (o === 'accept') {
        const c = this.cranes[1].state !== 'done' ? this.cranes[1] : this.cranes[0];
        c.jobs.push({ kind: 'load', block: 1, extra: LATE_EXTRA });
        if (c.state === 'done') { c.state = 'wait'; c.cause = 'tractor'; c.waitSince = this.t; }
        this.say('Planner', `Late box ${this.plate(tk)} accepted: one more load for ${c.name} at the end.`, 'info', { k: 'crane', i: c.id });
        this.decide(`accepted a late export (one more load for ${c.name})`, { k: 'crane', i: c.id });
      } else {
        tk.state = 'turned'; this.refused++;
        this.say('Line', 'Northline: our box missed the ship. We\'ll note that.', 'warn');
        this.decide('refused a late export', { k: 'gate', i: 0 });
      }
      return null;
    }
    if (kind === 'down') {
      const m = this.machines[Number(arg)];
      if (o === 'move') {
        const other = this.machines.find((x) => x.id !== m.id && x.block !== m.block && x.downUntil <= this.t && !x.serving && x.movingTo < 0)
          ?? this.machines.find((x) => x.id !== m.id && x.block !== m.block && x.downUntil <= this.t && x.movingTo < 0);
        if (!other) return 'No machine free in the other block to send.';
        if (other.serving) return `${other.name} is mid-move; try again in a moment.`;
        return this.apply({ c: 'moveMachine', m: other.id, block: m.block });
      }
      if (o === 'quay') return this.apply({ c: 'prio', block: m.block, prio: 'quay' });
      return null;
    }
    if (kind === 'planner') {
      // The planner's mid-morning suggestion: move RS3 from B to A "because A is busier" (it only counts tractor work).
      if (o === 'accept') {
        const m = this.machines.find((x) => x.block === 1 && x.downUntil <= this.t && x.movingTo < 0 && !x.serving);
        if (!m) return 'No machine free in block B right now.';
        return this.apply({ c: 'moveMachine', m: m.id, block: 0 });
      }
      this.decide('kept the yard as it is (planner overruled)', { k: 'block', i: 1 });
      return null;
    }
    if (kind === 'queue') {
      if (o === 'clerk') return this.apply({ c: 'callClerk' });
      if (o === 'gate') return this.apply({ c: 'prio', block: 1, prio: 'gate' });
      return null;
    }
    if (kind === 'craneWait') {
      const c = this.cranes[Number(arg)];
      if (o === 'more') return this.apply({ c: 'tractors', crane: c.id, n: c.tractors + 1 });
      if (o === 'quay') { const b = this.busiestBlockFor(c); return this.apply({ c: 'prio', block: b, prio: 'quay' }); }
      return null;
    }
    if (kind === 'fault') return null;
    return null;
  }

  plate(tk: Truck): string { return `${['NV', 'KX', 'LB', 'RT', 'MD'][tk.id % 5]}${String(10 + (tk.id * 37) % 89).padStart(2, '0')} ${String.fromCharCode(65 + (tk.id * 7) % 26)}${String.fromCharCode(65 + (tk.id * 11) % 26)}${String.fromCharCode(65 + (tk.id * 13) % 26)}`; }

  busiestBlockFor(c: Crane): number {
    const n = [0, 0];
    for (let k = c.done; k < Math.min(c.jobs.length, c.done + 20); k++) { const j = c.jobs[k]; n[j.kind === 'dis' ? this.importsTo : j.block]++; }
    return n[0] >= n[1] ? 0 : 1;
  }

  // ------------------------------------------------------------------ the step
  step(): void {
    const t = this.t;
    this.events();
    this.gate();
    this.tractorStep();
    this.machineStep();
    this.craneStep();
    this.truckStep();
    this.watch();
    this.t = t + DT;
  }

  private events(): void {
    const t = this.t;
    while (this.nextArrival < this.arrivals.length && this.arrivals[this.nextArrival].t <= t) {
      const a = this.arrivals[this.nextArrival++];
      const id = this.trucks.length, h = (id * 7919 + this.seed * 31) % 20;
      this.trucks.push({ id, kind: a.kind, block: a.block, arrive: t, state: 'gateQ', trouble: a.trouble, t1: 0, lane: -1, late: a.late, fixed: false, tcase: a.trouble ? (h < 8 ? 'quick' : h < 17 ? 'booking' : 'hold') : undefined });
    }
    if (t === this.breakAt) {
      const m = this.machines[this.breakMachine];
      m.downUntil = t + this.breakLen;
      m.downGuess = t + Math.round(this.breakLen * this.rng.range(0.6, 1.2) / 300) * 300; // the engineer's guess
      if (m.serving) this.unserve(m);
      if (m.movingTo >= 0) { m.block = m.movingTo; m.movingTo = -1; }
      this.raise({ id: `down:${m.id}`, title: `${m.name}: broken down`, at: { k: 'machine', i: m.id }, weighty: true,
        text: `${m.name} in block ${BLOCK_NAME[m.block]} has a hydraulic leak. Engineer says back about ${clock(m.downGuess)} (a guess).`,
        options: [
          { id: 'move', label: `Send a machine from block ${BLOCK_NAME[1 - m.block]}`, hint: `Block ${BLOCK_NAME[1 - m.block]} is a machine short while it's away (and ${Math.round(MACHINE_MOVE_S / 60)} min on the way).` },
          { id: 'quay', label: `Block ${BLOCK_NAME[m.block]}: quay first`, hint: 'Keeps the crane fed; trucks in that block wait longer.' },
          { id: 'leave', label: 'Leave it', hint: 'Wait for the repair.' },
        ] });
    }
    for (const m of this.machines) if (m.downUntil >= 0 && t === m.downUntil) { m.downUntil = -1; this.say(m.name, `Fixed and back in block ${BLOCK_NAME[m.block]}.`, 'ok', { k: 'machine', i: m.id }); }
    if (t === this.craneFaultAt) {
      const c = this.cranes[this.rng.int(0, 1)];
      if (c.state !== 'done') {
        c.downUntil = t + this.rng.int(15, 25) * 60;
        this.raise({ id: `fault:${c.id}`, title: `${c.name}: spreader fault`, at: { k: 'crane', i: c.id }, weighty: false,
          text: `${c.name}: spreader twistlock fault, fitter on the way, about 20 min.`, options: [{ id: 'ok', label: 'Understood', hint: 'Nothing to decide; its tractors wait under it.' }] });
      }
    }
    // The planner's mid-morning suggestion (the computer is sometimes wrong): it counts only the quay's work.
    if (t === START + 3 * 3600) {
      this.raise({ id: 'planner:1', title: 'Planner: suggestion', at: { k: 'block', i: 0 }, weighty: false,
        text: 'Block A is doing most of the ship\'s moves. Suggest moving RS3 from B to A.',
        options: [
          { id: 'accept', label: 'Move RS3 to A', hint: 'Block A gets two machines; B is left with none for about 12 min, then one fewer.' },
          { id: 'reject', label: 'Keep it in B', hint: 'The yard stays as it is.' },
        ] });
    }
    if (this.clerkComing >= 0 && t >= this.clerkComing) { this.clerks = 3; this.clerkComing = -1; this.lanes[2].open = true; this.say('Gate', 'Dana\'s here. Lane 3 open.', 'ok', { k: 'gate', i: 0 }); }
  }

  private gate(): void {
    const t = this.t;
    // Lanes over the clerk count close as they free up.
    let open = this.lanes.filter((l) => l.open).length;
    for (let i = this.lanes.length - 1; i >= 0 && open > this.clerks; i--) if (this.lanes[i].open && this.lanes[i].truck < 0) { this.lanes[i].open = false; open--; }
    this.lanes.forEach((l, i) => {
      if (l.truck >= 0) {
        const tk = this.trucks[l.truck];
        if (t >= l.until) {
          if (tk.trouble && !tk.fixed) {
            // Trouble found at the check: the call asks what to do; meanwhile the clerk starts sorting it in the lane.
            const tc: TCase = tk.tcase ?? 'booking';
            tk.fixed = true; l.until = t + TROUBLE_S[tc];
            const what = tc === 'quick' ? 'Plate typo on the booking. The clerk can correct it in a few minutes.'
              : tc === 'booking' ? 'The booking reference doesn\'t match the box. The haulier\'s office has to reissue it: about 15–20 min.'
              : tk.kind === 'pick' ? 'The box is on a customs hold. It can\'t go out today, whatever we do.' : 'The line has no booking for this export. It can\'t come in today, whatever we do.';
            const free = TROUBLE_BAYS - this.troubleUsed();
            this.raise({ id: `trouble:${tk.id}`, title: `Gate lane ${i + 1}: trouble truck`, at: { k: 'gate', i: 0 }, weighty: false,
              text: `${this.plate(tk)}: ${what}`,
              options: [
                { id: 'keep', label: 'Sort it in the lane', hint: tc === 'hold' ? 'The lane is blocked ~20 min until the driver gives up.' : `The lane is blocked ~${Math.round(TROUBLE_S[tc] / 60)} min.` },
                { id: 'aside', label: `Send to the trouble area (${free}/${TROUBLE_BAYS} bays free)`, hint: tc === 'hold' ? 'Lane free now; the truck takes a bay for ~45 min, then leaves.' : `Lane free now; the driver parks and walks to the window: about ${Math.round((TROUBLE_S[tc] + ASIDE_EXTRA) / 60)} min on his turn time.` },
                { id: 'away', label: 'Turn it away', hint: tc === 'hold' ? 'Lane free now.' : 'Lane free now; the customer complains: it was fixable.' },
              ] });
            return;
          }
          if (tk.late && !this.calls.some((c) => c.id === `late:${tk.id}`)) {
            l.until = t + 30;
            this.raise({ id: `late:${tk.id}`, title: 'Gate: late export', at: { k: 'gate', i: 0 }, weighty: false,
              text: `${this.plate(tk)} has an export for the Arno, after the cut-off. The line wants it on.`,
              options: [
                { id: 'accept', label: 'Accept it', hint: `One more load at the end of the ship: about ${Math.round((CRANE_S + LATE_EXTRA) / 60)} min more crane time (the stowage plan is redone for it).` },
                { id: 'refuse', label: 'Refuse', hint: 'The box misses the ship; Northline complains.' },
              ] });
            return;
          }
          if (tk.late && !this.calls.find((c) => c.id === `late:${tk.id}`)?.answered) { l.until = t + 30; return; }
          if (tk.state === 'turned') { tk.state = 'gone'; l.truck = -1; return; }
          if (tk.trouble && tk.tcase === 'hold') { tk.state = 'gone'; tk.away = true; l.truck = -1; this.say('Gate', `${this.plate(tk)} gave up and left.`, 'info', { k: 'gate', i: 0 }); return; }
          tk.state = 'toBlock'; tk.t1 = t + 180; l.truck = -1;
        }
      } else if (l.open) {
        const next = this.trucks.find((k) => k.state === 'gateQ');
        if (next) { next.state = 'lane'; next.lane = i; l.truck = next.id; l.until = t + GATE_S + Math.round(this.rng.range(-20, 40)); }
      }
    });
    for (const tk of this.trucks) if (tk.state === 'trouble' && t >= tk.t1) { if (tk.tcase === 'hold') { tk.state = 'gone'; tk.away = true; } else { tk.state = 'toBlock'; tk.t1 = t + 180; } }
  }

  private truckStep(): void {
    for (const tk of this.trucks) if (tk.state === 'toBlock' && this.t >= tk.t1) { tk.state = 'yardQ'; this.yardQ[tk.block].push({ k: 'truck', id: tk.id, since: this.t }); }
  }

  /** Tractors run a loop for their crane: discharge (crane → block A/B) or load (block → crane). */
  private tractorStep(): void {
    const t = this.t;
    // Rebalance: a tractor idle (or just finished) goes to the crane short of its number.
    const count = [0, 0];
    for (const tr of this.tractors) count[tr.crane]++;
    for (const tr of this.tractors) {
      if (tr.state !== 'idle') continue;
      const c = this.cranes[tr.crane];
      if (count[tr.crane] > c.tractors) { const o = 1 - tr.crane; if (count[o] < this.cranes[o].tractors) { count[tr.crane]--; count[o]++; tr.crane = o; } }
    }
    for (const tr of this.tractors) {
      const c = this.cranes[tr.crane];
      if (tr.state === 'idle') {
        const job = this.nextJob(c);
        if (!job) continue;
        tr.job = job.job;
        if (job.job.kind === 'dis') { tr.state = 'toCrane'; tr.t0 = t; tr.t1 = t + LEG[c.id][tr.block] ; tr.loaded = false; }
        else { tr.state = 'toBlock'; tr.block = job.job.block; tr.t0 = t; tr.t1 = t + LEG[c.id][job.job.block]; tr.loaded = false; }
        (job.job as Job & { taken?: boolean }).taken = true;
      } else if (tr.state === 'toCrane' && t >= tr.t1) tr.state = 'atCrane';
      else if (tr.state === 'toBlock' && t >= tr.t1) { tr.state = 'atBlock'; this.yardQ[tr.block].push({ k: 'tractor', id: tr.id, since: t }); }
    }
  }

  /** The crane's next job not yet given to a tractor. */
  private nextJob(c: Crane): { job: Job } | null {
    if (c.state === 'done') return null;
    for (let k = c.done; k < c.jobs.length; k++) {
      const j = c.jobs[k] as Job & { taken?: boolean };
      if (!j.taken) { if (j.kind === 'dis' && j.block < 0) j.block = this.importsTo; return { job: j }; }
    }
    return null;
  }

  private machineStep(): void {
    const t = this.t;
    for (const m of this.machines) {
      if (m.downUntil > t) continue;
      if (m.movingTo >= 0) { if (t >= m.busy) { m.block = m.movingTo; m.movingTo = -1; this.say(m.name, `In block ${BLOCK_NAME[m.block]}, working.`, 'ok', { k: 'machine', i: m.id }); } continue; }
      if (m.serving) {
        if (t < m.busy) continue;
        const s = m.serving; m.serving = null; m.worked++;
        if (s.k === 'tractor') {
          const tr = this.tractors[s.id];
          if (tr.job!.kind === 'load') { tr.state = 'toCrane'; tr.loaded = true; tr.t0 = t; tr.t1 = t + LEG[tr.crane][tr.block]; }
          else { tr.state = 'idle'; tr.loaded = false; tr.job = null; }
        } else { const tk = this.trucks[s.id]; tk.state = 'served'; tk.t1 = t; }
        continue;
      }
      const q = this.yardQ[m.block];
      if (!q.length) continue;
      const p = this.prio[m.block];
      let i = 0;
      if (p !== 'fifo') { const want = p === 'quay' ? 'tractor' : 'truck'; const k = q.findIndex((x) => x.k === want); if (k >= 0) i = k; }
      const job = q.splice(i, 1)[0];
      m.serving = { k: job.k, id: job.id }; m.busy = t + MACHINE_S + Math.round(this.rng.range(-15, 30));
    }
  }

  private unserve(m: Machine): void {
    if (!m.serving) return;
    this.yardQ[m.block].unshift({ k: m.serving.k, id: m.serving.id, since: this.t });
    m.serving = null;
  }

  private craneStep(): void {
    const t = this.t;
    for (const c of this.cranes) {
      if (c.state === 'done') continue;
      if (c.downUntil > t) {
        // A fault mid-move pauses that move; it carries on after the repair.
        if (c.state === 'work') c.left = Math.max(1, c.until - t);
        this.waitRec(c, 'down', -1); c.state = 'down'; continue;
      }
      if (c.state === 'down') {
        this.say(c.name, 'Spreader fixed, working again.', 'ok', { k: 'crane', i: c.id });
        if (c.left > 0) { c.state = 'work'; c.until = t + c.left; c.left = 0; continue; }
        c.state = 'wait'; c.waitSince = t;
      }
      if (c.state === 'work') {
        if (t < c.until) continue;
        c.done++;
        if (c.done >= c.jobs.length) { c.state = 'done'; c.cause = null; this.cranes[1 - c.id].tractors = N_TRACTORS; c.tractors = 0; this.say(c.name, 'Last box. All done here.', 'ok', { k: 'crane', i: c.id }); if (this.cranes.every((x) => x.state === 'done')) { this.lastBox = t; this.say('Planner', `Arno complete at ${clock(t)}${t > WINDOW_END ? `, ${Math.round((t - WINDOW_END) / 60)} min past the window` : ', inside the window'}.`, t > WINDOW_END ? 'warn' : 'ok'); } continue; }
        c.state = 'wait'; c.waitSince = t;
      }
      // The next job needs its tractor under the crane (empty for discharge, loaded for load).
      const job = c.jobs[c.done];
      const tr = this.tractors.find((x) => x.crane === c.id && x.state === 'atCrane' && x.job === job);
      if (tr) {
        c.state = 'work'; c.cause = null; c.until = t + CRANE_S + Math.round(this.rng.range(-15, 25)) + (job.extra ?? 0);
        if (job.kind === 'dis') { tr.state = 'toBlock'; tr.loaded = true; tr.t0 = t + 20; tr.t1 = t + 20 + LEG[c.id][job.block]; tr.block = job.block; }
        else { tr.state = 'idle'; tr.loaded = false; tr.job = null; }
        continue;
      }
      // Waiting: why?
      const owner = this.tractors.find((x) => x.job === job);
      let cause: Cause = 'tractor', blk = -1;
      if (owner && owner.state === 'atBlock') { blk = owner.block; cause = this.machines.some((m) => m.block === blk && m.downUntil > t) ? 'machineDown' : 'yard'; }
      c.cause = cause; c.state = 'wait';
      this.waitRec(c, cause, blk);
    }
  }

  private waitRec(c: Crane, cause: Cause, blk: number): void {
    const key = `${c.id}|${cause}|${blk}`;
    this.craneWait[key] = (this.craneWait[key] ?? 0) + DT;
  }

  /** Watchers that raise calls when something is going wrong. */
  private watch(): void {
    const t = this.t;
    // Calls whose problem has gone away close by themselves.
    for (const call of this.calls) {
      if (call.answered) continue;
      const [kind, a] = call.id.split(':'); const n = Number(a);
      const gone = kind === 'trouble' ? this.trucks[n].state !== 'lane'
        : kind === 'craneWait' ? this.cranes[n].state !== 'wait'
        : kind === 'queue' ? this.gateQueue() < 6
        : kind === 'down' ? this.machines[n].downUntil <= t
        : kind === 'fault' ? this.cranes[n].downUntil <= t
        : kind === 'planner' ? t - call.t > 30 * 60
        : kind === 'late' ? t - call.t > 20 * 60 : false;
      if (gone && kind === 'late') { this.trucks[n].state = 'turned'; this.refused++; this.say('Gate', 'No answer on the late export: the driver has been sent away.', 'warn', { k: 'gate', i: 0 }); }
      if (gone) call.answered = 'expired';
    }
    for (const c of this.cranes) {
      if (c.state !== 'wait' || t - c.waitSince < 4 * 60 || c.downUntil > t) continue;
      const key = `craneWait:${c.id}:${Math.floor(t / 3600)}`;
      if (this.flags.has(key) || this.calls.some((x) => !x.answered && x.id.startsWith(`craneWait:${c.id}:`))) continue;
      this.flags.add(key);
      const why = c.cause === 'yard' || c.cause === 'machineDown' ? 'tractors held up in the yard' : 'no tractor under me';
      this.raise({ id: `craneWait:${c.id}:${Math.floor(t / 3600)}`, title: `${c.name}: waiting`, at: { k: 'crane', i: c.id }, weighty: false,
        text: `${c.name}: stood here ${Math.round((t - c.waitSince) / 60)} min, ${why}.`,
        options: [
          { id: 'more', label: `Give ${c.name} a tractor from ${this.cranes[1 - c.id].name}`, hint: `${this.cranes[1 - c.id].name} slows a little.` },
          { id: 'quay', label: 'Its busiest block: quay first', hint: 'Trucks there wait longer.' },
          { id: 'leave', label: 'Leave it', hint: '' },
        ] });
    }
    const q = this.trucks.filter((k) => k.state === 'gateQ').length;
    if (q >= 12) {
      const key = `queue:${Math.floor(t / 3600)}`;
      if (!this.flags.has(key) && !this.calls.some((x) => !x.answered && x.id.startsWith('queue:'))) {
        this.flags.add(key);
        this.raise({ id: key, title: 'Gate: queue', at: { k: 'gate', i: 0 }, weighty: false,
          text: `${q} trucks queued, back to the roundabout. Hauliers are ringing.`,
          options: [
            ...(this.clerks < 3 && this.clerkComing < 0 ? [{ id: 'clerk', label: `Call a clerk in (£${CLERK_COST})`, hint: `Opens lane 3 in about ${Math.round(CLERK_CALLIN_S / 60)} min.` }] : []),
            { id: 'gate', label: 'Block B: trucks first', hint: 'Trucks clear the yard faster; STS cranes loading from B may wait.' },
            { id: 'leave', label: 'Leave it', hint: '' },
          ] });
      }
    }
  }

  // ------------------------------------------------------------------ read-outs
  /** Turn times of trucks served, plus a wasted trip for each truck sent away with a fixable problem (it must come back). */
  turnTimes(): number[] {
    const served = this.trucks.filter((k) => k.state === 'served').map((k) => (k.t1 - k.arrive) / 60);
    const wasted = this.trucks.filter((k) => k.away && k.tcase !== 'hold').map(() => WASTED_TRIP_MIN);
    return [...served, ...wasted];
  }
  gateQueue(): number { return this.trucks.filter((k) => k.state === 'gateQ').length; }
  movesPerHour(): number { const d = this.cranes.reduce((a, c) => a + c.done, 0); return d / Math.max(0.25, (Math.min(this.t, this.lastBox >= 0 ? this.lastBox : this.t) - START) / 3600); }
  /** The planner's simple estimate of the last box: remaining moves at the cranes' rate so far. */
  forecast(): number {
    const rate = this.cranes.map((c) => c.done / Math.max(1800, this.t - START));
    return Math.max(...this.cranes.map((c, k) => (c.state === 'done' ? this.t : this.t + this.remaining(c) / Math.max(rate[k], 1 / 400))));
  }

  score(): Score {
    const last = this.lastBox >= 0 ? this.lastBox : this.t;
    const late = Math.round((last - WINDOW_END) / 60);
    const tt = this.turnTimes();
    const avgTurn = tt.length ? tt.reduce((a, b) => a + b, 0) / tt.length : 0;
    const unserved = this.trucks.filter((k) => k.state !== 'served' && k.state !== 'turned' && k.state !== 'gone').length;
    const mph = this.cranes.reduce((a, c) => a + c.done, 0) / Math.max(1, (last - START) / 3600) / 2;
    const grade = (x: number, a: number, b: number, c: number) => (x <= a ? 'A' : x <= b ? 'B' : x <= c ? 'C' : 'D');
    const g = {
      ship: grade(late, 0, 20, 45),
      trucks: grade(avgTurn + unserved * 2, 30, 40, 55),
      cost: grade(this.overtime, 0, CLERK_COST, CLERK_COST * 2),
      customers: grade(this.refused + this.complaints, 0, 2, 4),
    };
    const pts = { A: 4, B: 3, C: 2, D: 1 } as Record<string, number>;
    // Ship and trucks slide with the minutes (a letter alone would rate 50 and 100 min late the same).
    const clamp = (x: number) => Math.max(0.25, Math.min(4, x));
    const shipPts = clamp(4 - Math.max(0, late) / 20), truckPts = clamp(4 - Math.max(0, avgTurn + unserved * 2 - 25) / 10);
    const total = Math.round(((shipPts * 3 + truckPts * 3 + pts[g.cost] + pts[g.customers]) / 32) * 1000);
    // Where the time went: crane waits by cause and block, each linked to the last decision about that place.
    const losses = Object.entries(this.craneWait).map(([k, s]) => {
      const [c, cause, blk] = k.split('|');
      const pin: Pin = Number(blk) >= 0 ? { k: 'block', i: Number(blk) } : { k: 'crane', i: Number(c) };
      const dec = [...this.decisions].reverse().find((d) => d.pin.k === pin.k && d.pin.i === pin.i);
      return { crane: Number(c), cause: cause as Cause, block: Number(blk), min: Math.round(s / 60), decision: dec ? `${clock(dec.t)} you ${dec.text}` : 'no decision of yours: the planner\'s plan' };
    }).filter((l) => l.min >= 3).sort((a, b) => b.min - a.min).slice(0, 5);
    return { late, avgTurn: Math.round(avgTurn), unserved, mph: Math.round(mph * 10) / 10, overtime: this.overtime, refused: this.refused, complaints: this.complaints, grades: g, total, losses };
  }
}

export interface Score {
  late: number; avgTurn: number; unserved: number; mph: number; overtime: number; refused: number; complaints: number;
  grades: { ship: string; trucks: string; cost: string; customers: string };
  total: number;
  losses: { crane: number; cause: Cause; block: number; min: number; decision: string }[];
}

export function clock(t: number): string {
  const s = ((Math.round(t) % 86400) + 86400) % 86400;
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;
}
