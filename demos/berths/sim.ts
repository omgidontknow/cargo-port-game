/**
 * Shift manager demo (Phase 2 exploration, branch preview only). Its own tiny model: nothing shared with src/.
 *
 * Two ships on one quay, four ship-to-shore cranes on one rail, three gangs on shift (a fourth on overtime), and
 * a pool of tractors. The player is the shift manager: they decide which berth each crane works, when a crane
 * crosses between berths, whether to call the overtime gang, and which berth the tractors favour. The berth
 * supervisors (the computer here) split each ship's bays between the cranes they're given. Deterministic from a
 * seed (fixed 1 s step, seeded RNG), so a night can be replayed.
 *
 * Realism tags: see REALISM below; numbers marked INVENTED are game tuning, not facts.
 */

export const DT = 1;
export const START = 22 * 3600; // both ships all fast at 22:00
export const STAR_WINDOW = START + 8 * 3600; // Coldharbour Star must sail by 06:00
const HARD_END = START + 11 * 3600;

/** Cranes keep at least this many bay pitches apart (one empty bay between working cranes). UNVERIFIED. */
export const GAP = 2;
const GANTRY_S_PER_BAY = 25; // INVENTED
const SETTLE_S = 45; // INVENTED: stop, lock, line up after a gantry move
/** INVENTED: the planner's allowance for tractors bunching up (the average share is enough, but they don't arrive evenly). */
const FEED_SLACK = 1.07;
const BOOM_S = 240; // INVENTED: boom up before a long gantry move, and down again after it
const CYCLE_S = 110; // INVENTED: one move with a tractor ready (~33 moves/h gross)
const YARD_S = 80; // INVENTED: yard machine hands a box over / takes one
export const SAIL_PREP_S = 20 * 60; // INVENTED: last box to lines off (lashing check, pilot aboard)
export const GANG_WALK_S = 15 * 60; // INVENTED: a free gang gets to another crane
export const OT_ARRIVE_S = 45 * 60; // INVENTED: the overtime gang gets in from home
export const OT_MIN_H = 4; // INVENTED: an overtime call-out pays at least 4 hours
export const BERTHING_S = 30 * 60; // INVENTED: one ship off the berth to the next one all fast (pilot, tugs)
/** INVENTED: Skerry Feeders sail short on the tide if every import is off and no more than this many exports are left. */
export const SHORT_MAX = 20;
export const NEXT_TIDE_S = 12 * 3600 + 25 * 60; // REAL: semi-diurnal tides come about every 12 h 25 min
/** Rail ends where a crane without a gang is parked, clear of the ships. */
export const RAIL_W = -5, RAIL_E = 22;
const parkPos = (id: number, west: boolean) => (west ? -4.5 + 2 * id : 21 - 2 * (3 - id));
/** One-way tractor drive between a yard block and a bay (bay pitches apart). INVENTED. */
export const drive = (dist: number) => 40 + 9 * Math.abs(dist);

export const REALISM = [
  ['REAL', 'Cranes share one rail and cannot pass each other: only the crane at the end of a berth\'s line can cross to the other berth.'],
  ['REAL', 'Moving cranes between berths, calling an overtime gang and favouring one berth with tractors are shift or operations manager decisions.'],
  ['REAL', 'A ship is finished only when its slowest crane is. Each berth\'s supervisor splits its bays between the cranes it has.'],
  ['REAL', 'Deep-draught and tide-bound ships must sail on the tide; miss it and the next one is about 12½ hours later.'],
  ['REAL', 'A ship needn\'t be fully loaded to sail. When time runs out the line (not the terminal) can sail short: exports left behind go on the next call. Imports are normally all discharged first.'],
  ['INVENTED', `Skerry Feeders\' rule: sail short on the tide if every import is off and ${SHORT_MAX} exports or fewer are left.`],
  ['REAL', 'A ship waiting for a berth anchors outside until the berth is clear and a pilot and tugs bring it in.'],
  ['SIMPLIFIED', 'A crane needs a gang (driver, lashers, signaller) to work. Gangs are interchangeable; three on the night shift.'],
  ['SIMPLIFIED', 'The supervisors split bays in one contiguous block per crane, balanced by forecast time, and re-split when cranes come or go.'],
  ['SIMPLIFIED', 'Each ship\'s boxes sit in the yard block behind its berth; tractors are pooled across both berths.'],
  ['UNVERIFIED', 'Working cranes keep one empty bay between them.'],
  ['INVENTED', 'All times (crane ~110 s a move, boom up/down 4 min, gang walk 15 min, overtime gang 45 min with a 4 h minimum, sail prep 20 min, berthing 30 min), and the forecast\'s 7% allowance for tractors bunching up.'],
] as const;

export interface Ship {
  id: number; name: string; short: string; line: string;
  berth: 1 | 2;
  bays: number[]; // global bay indices, west to east
  /** Must be off the berth by this time (Star: the window; Kestrel: the tide). What the player has been told. */
  deadline: number;
  kind: 'window' | 'tide';
  yardX: number; // its yard block, behind the berth
  doneAt: number; // last move landed (0: still working)
  sailed: number; // lines off (0: not yet)
  missedTide: boolean;
  /** Exports left behind when the line sailed short on the tide (0: none). */
  shortShipped: number;
  /** The line's call at the last-box time has been made (sail short, or wait for the next tide). */
  lineCalled: boolean;
}
export interface Bay { i: number; ship: number; num: number; pos: number; dis: number; load: number; dis0: number; load0: number; done: number }
export const bayLabel = (b: Bay, ships: Ship[]) => `${ships[b.ship].short}${String(b.num).padStart(2, '0')}`;
export type Cause = 'tractor' | 'blocked' | 'down';
export const CAUSE_TEXT: Record<Cause, string> = { tractor: 'waiting for tractors', blocked: 'blocked by another crane', down: 'broken down' };
export type CraneState = 'parked' | 'manning' | 'parking' | 'boom' | 'idle' | 'gantry' | 'settle' | 'work' | 'wait' | 'down';
export interface Crane {
  id: number; name: string;
  pos: number; // rail position in bay pitches (fractional while moving)
  /** 0: parked (no gang), 1 or 2: the berth it works. */
  berth: 0 | 1 | 2;
  queue: number[];
  state: CraneState;
  cause: Cause | null;
  timer: number;
  work: { bay: number; tractor: number; kind: 'dis' | 'load' } | null;
  factor: number; // driver speed (soft info: told on the radio, not shown as a number)
  downUntil: number; downGuess: number;
  manAt: number; // 'manning': when its gang arrives
  /** Crossing between berths: the boom goes down again on arrival. */
  crossing: boolean;
  /** The boom is up for this crossing (raised once, lowered on arrival). */
  boomUp: boolean;
  parkWest: boolean;
  moves: number;
  waits: Record<Cause, number>;
  blockedBy: number; blockedSince: number;
}
export interface Tractor {
  id: number;
  state: 'free' | 'toPick' | 'pick' | 'toCrane' | 'atCrane' | 'toDrop' | 'drop' | 'back';
  bay: number; kind: 'dis' | 'load'; laden: boolean;
  timer: number; dur: number;
  x0: number; x1: number; // drive from/to (rail units)
  home: number; // the yard block it waits at when free
}
export interface Radio { t: number; who: string; text: string; tone: 'info' | 'warn' | 'bad' | 'good'; crane?: number; ship?: number; /** news only: no pause */ fyi?: boolean }
export interface WaitRec { crane: number; ship: number; cause: Cause; s: number }
export interface PlanItem { bay: number; start: number; end: number }

class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  int(a: number, b: number): number { return Math.floor(this.range(a, b + 1)); }
}

export type DevCall = 'down' | 'tide' | 'arno';
export type Cmd =
  | { c: 'move'; crane: number } // the end crane of a berth's line crosses to the other berth
  | { c: 'standDown'; crane: number } // an end crane parks at its rail end; its gang is free
  | { c: 'man'; crane: number } // a parked crane gets a free gang and joins the berth at its end
  | { c: 'callOT' } // call the overtime gang in
  | { c: 'releaseOT' } // send the overtime gang home (a gang must be free)
  | { c: 'priority'; berth: 0 | 1 | 2 } // tractors favour this berth (0: even)
  | { c: 'dev'; ev: DevCall };

/** A crane's place in a what-if: which berth, from where and from when it can work. */
export interface Spec { c: Crane; berth: 1 | 2; pos: number; avail: number }

export class BerthSim {
  t = START;
  ships: Ship[] = [];
  bays: Bay[] = [];
  cranes: Crane[] = [];
  tractors: Tractor[] = [];
  radio: Radio[] = [];
  waitRecs = new Map<string, WaitRec>();
  log: { t: number; cmd: Cmd }[] = [];
  moveLog: { t: number; crane: number; ship: number }[] = [];
  done = false;
  /** Tractors favour this berth (0: even split). */
  priority: 0 | 1 | 2 = 0;
  /** The overtime gang: called at, in at, sent home at (0: not yet). */
  ot = { called: 0, arrive: 0, released: 0 };
  /** MV Arno, due on berth 2 once Kestrel leaves: the agent's ETA (what the player knows) and the truth. */
  arno = { told: false, eta: 0, arrive: 0, updated: false };
  crossings = 0;
  idleStarved = 0;
  private blockSaid = new Set<string>();
  private rng: Rng;
  private events: { t: number; f: () => void; done: boolean }[] = [];

  constructor(readonly seed: number, readonly nTractors = 10) {
    this.rng = new Rng(seed);
    const r = this.rng;
    const mkShip = (id: number, name: string, short: string, line: string, berth: 1 | 2, nBays: number, pos0: number, deadline: number, kind: Ship['kind'], lo: number, hi: number): void => {
      const ship: Ship = { id, name, short, line, berth, bays: [], deadline, kind, yardX: pos0 + (nBays - 1) / 2, doneAt: 0, sailed: 0, missedTide: false, shortShipped: 0, lineCalled: false };
      for (let k = 0; k < nBays; k++) {
        const w = 0.85 + 0.3 * Math.sin((k / (nBays - 1)) * Math.PI); // mid-ship bays carry more (INVENTED)
        const dis = Math.round(r.int(lo, hi) * w), load = Math.round(r.int(lo, hi) * w);
        const b: Bay = { i: this.bays.length, ship: id, num: 2 + 2 * k, pos: pos0 + k, dis, load, dis0: dis, load0: load, done: 0 };
        this.bays.push(b); ship.bays.push(b.i);
      }
      this.ships.push(ship);
    };
    mkShip(0, 'MV Coldharbour Star', 'S', 'Northline', 1, 8, 0, STAR_WINDOW, 'window', 16, 24);
    mkShip(1, 'MV Kestrel', 'K', 'Skerry Feeders', 2, 6, 11, START + 5 * 3600, 'tide', 12, 18);
    const mk = (id: number, pos: number, berth: 0 | 1 | 2, factor: number): Crane => ({
      id, name: `STS${id + 1}`, pos, berth, queue: [], state: berth ? 'idle' : 'parked', cause: null, timer: 0, work: null, factor,
      downUntil: 0, downGuess: 0, manAt: 0, crossing: false, boomUp: false, parkWest: false, moves: 0, waits: { tractor: 0, blocked: 0, down: 0 }, blockedBy: -1, blockedSince: 0,
    });
    this.cranes.push(mk(0, 1, 1, r.range(0.95, 1.03)), mk(1, 5, 1, r.range(0.97, 1.06)), mk(2, 12, 2, r.range(1.08, 1.15)), mk(3, parkPos(3, false), 0, r.range(0.95, 1.02)));
    for (let k = 0; k < nTractors; k++) {
      const home = k % 2 ? this.ships[1].yardX : this.ships[0].yardX;
      this.tractors.push({ id: k, state: 'free', bay: -1, kind: 'dis', laden: false, timer: 0, dur: 0, x0: home, x1: home, home });
    }
    this.resplit(1); this.resplit(2);
    this.schedule();
  }

  // ---------------------------------------------------------------- the night's events (calm, then pressure)
  private schedule(): void {
    const r = this.rng, at = (min: number, f: () => void) => this.events.push({ t: START + min * 60, f, done: false });
    const [star, kes] = this.ships;
    at(0, () => {
      this.say('Planner', `Two ships alongside. Berth 1: ${star.name} (${star.line}), about ${this.movesLeft(0)} moves, must sail by ${clock(star.deadline)}. Berth 2: ${kes.name} (${kes.line}), about ${this.movesLeft(1)} moves, must be off the berth by ${clock(kes.deadline)} for the tide.`);
      this.say('Planner', 'Three gangs tonight: STS1 and STS2 on the Star, STS3 on Kestrel. STS4 is parked at the east end with no gang. The labour office can send an overtime gang: about 45 min to get in, 4 hours minimum.');
      this.say('STS3', 'Trainee on STS3 tonight. Careful, not quick.', 'info', 2);
      this.say('Skerry ops', `Skerry Feeders: Kestrel goes on the tide. If she isn't finished in time we'll sail short, as long as every import is off and it's ${SHORT_MAX} exports or fewer left behind. Any more than that and she waits for the next tide.`, 'info', undefined, 1);
    });
    // The pilot's tide call moves Kestrel's deadline (soft information: it can go either way).
    const tideAt = r.int(65, 95), shift = [-30, -20, 20, 30][r.int(0, 3)];
    at(tideAt, () => this.evTide(shift));
    // MV Arno: the agent's ETA, then a firmer one an hour before she arrives.
    const eta = START + r.int(5 * 60 + 30, 6 * 60 + 15) * 60, arrive = eta + r.int(-40, 25) * 60;
    at(150, () => this.evArno(eta, arrive));
    const downAt = r.int(170, 230), downFor = r.int(20, 50);
    at(downAt, () => { const c = this.pickDown(); if (c) this.evDown(c, downFor * 60); });
  }
  private evTide(shiftMin: number): void {
    const k = this.ships[1];
    if (k.sailed) return;
    k.deadline += shiftMin * 60;
    this.say('Pilot', `Pilot: tide's running ${shiftMin < 0 ? 'early' : 'late'} tonight. ${k.name} must be off the berth by ${clock(k.deadline)}${shiftMin < 0 ? '. That\'s earlier than we said.' : ', a bit more time than we said.'}`, shiftMin < 0 ? 'warn' : 'info', undefined, 1);
  }
  private evArno(eta: number, arrive: number): void {
    this.arno = { told: true, eta, arrive, updated: false };
    this.say('Agent', `MV Arno's agent: she's due for berth 2 at about ${clock(eta)}. If Kestrel's still there she anchors and waits.`, this.offBerth() + BERTHING_S > eta ? 'warn' : 'info', undefined, 1);
  }
  private pickDown(): Crane | undefined {
    const working = this.cranes.filter((c) => c.berth && c.state !== 'down' && c.state !== 'manning' && c.state !== 'parking' && c.queue.length);
    return working.length ? working[this.rng.int(0, working.length - 1)] : undefined;
  }
  private evDown(c: Crane, forS: number): void {
    c.state = 'down'; c.downUntil = this.t + forS; c.downGuess = this.t + 30 * 60;
    c.work = null; // the move in hand stops; its tractor waits under the crane
    this.say(c.name, `${c.name}: hoist fault. Engineer says 20 to 40 minutes.`, 'bad', c.id);
    // The berth supervisor re-splits on the engineer's guess: bays the other cranes can reach may move to them.
    const before = c.queue.length;
    if (c.berth) this.resplit(c.berth);
    if (c.queue.length < before) { this.say('Planner', `Berth ${c.berth} supervisor: ${before - c.queue.length} of ${c.name}'s bays moved to the other crane${this.cranes.filter((o) => o.berth === c.berth).length > 2 ? 's' : ''} while it's fixed.`, 'info', undefined, this.shipOn(c.berth)?.id); this.radio[this.radio.length - 1].fyi = true; }
  }
  private devCall(ev: DevCall): string | null {
    if (ev === 'tide') { if (this.ships[1].sailed) return 'Kestrel has sailed.'; this.evTide(-20); return null; }
    if (ev === 'arno') { if (this.arno.told) return 'Arno\'s agent has already called.'; const eta = this.t + 3 * 3600; this.evArno(eta, eta + this.rng.int(-30, 20) * 60); return null; }
    const c = this.pickDown(); if (!c) return 'No working crane to break.';
    this.evDown(c, this.rng.int(20, 50) * 60); return null;
  }

  say(who: string, text: string, tone: Radio['tone'] = 'info', crane?: number, ship?: number): void { this.radio.push({ t: this.t, who, text, tone, crane, ship }); }

  // ---------------------------------------------------------------- commands
  command(cmd: Cmd): string | null {
    const err = this.apply(cmd);
    if (!err) this.log.push({ t: this.t, cmd });
    return err;
  }
  /** Why a crane can't do something now ('' if it can). The same rules the commands use, for the buttons. */
  canMove(c: Crane): string {
    if (!c.berth) return `${c.name} has no gang.`;
    if (c.state === 'parking' || c.state === 'manning') return `${c.name} isn't working yet.`;
    if (c.state === 'down') return `${c.name} is broken down.`;
    const to = c.berth === 1 ? 2 : 1;
    // Only the crane at the end of the line, next to the other berth, can cross: cranes can't pass.
    const between = this.cranes.filter((o) => (to === 2 ? o.id > c.id : o.id < c.id) && o.berth === c.berth);
    if (between.length) return `${between.map((o) => o.name).join(', ')} ${between.length > 1 ? 'are' : 'is'} between ${c.name} and berth ${to}: cranes can't pass.`;
    const parked = this.cranes.find((o) => (to === 2 ? o.id > c.id : o.id < c.id) && !o.berth && (to === 2 ? !o.parkWest : o.parkWest) && Math.abs(o.pos - (to === 2 ? 13 : 3)) < 6);
    if (parked) return `${parked.name} is parked in the way.`;
    if (to === 2 && this.ships[1].doneAt) return `Kestrel is ${this.ships[1].sailed ? 'gone' : 'finished'}: nothing to work on berth 2.`;
    return '';
  }
  canStandDown(c: Crane): string {
    if (!c.berth) return `${c.name} is already parked.`;
    if (c.state === 'down') return `${c.name} is broken down.`;
    const manned = this.cranes.filter((o) => o.berth);
    if (c !== manned[0] && c !== manned[manned.length - 1]) return 'Only the crane at either end of the line can park: the others would be in the way.';
    return '';
  }
  canMan(c: Crane): string {
    if (c.berth || c.state !== 'parked') return `${c.name} already has a gang.`;
    if (this.freeGangs() <= 0) return this.ot.called && !this.ot.released ? 'No free gang: park another crane first.' : 'No free gang: call the overtime gang, or park another crane.';
    const to = c.parkWest ? 1 : 2;
    if (to === 2 && this.ships[1].doneAt) return `Kestrel is ${this.ships[1].sailed ? 'gone' : 'finished'}: nothing to work on berth 2.`;
    // A parked crane joins the berth at its own end, so nothing may be parked between it and the berth.
    const blocker = this.cranes.find((o) => o !== c && !o.berth && (c.parkWest ? o.id > c.id : o.id < c.id) && (c.parkWest ? o.parkWest : !o.parkWest));
    if (blocker) return `${blocker.name} is parked between ${c.name} and the berth.`;
    return '';
  }
  gangs(): number { return 3 + (this.ot.called && !this.ot.released ? 1 : 0); }
  freeGangs(): number { return this.gangs() - this.cranes.filter((c) => c.berth).length; }
  private apply(cmd: Cmd): string | null {
    if (this.done) return 'The night is over.';
    switch (cmd.c) {
      case 'move': {
        const c = this.cranes[cmd.crane]; if (!c) return 'No such crane.';
        const why = this.canMove(c); if (why) return why;
        const from = c.berth as 1 | 2, to = from === 1 ? 2 : 1;
        c.berth = to; this.crossings++;
        // The move in hand finishes first; then boom up, gantry across, boom down.
        if (!c.crossing) c.boomUp = false;
        c.crossing = true; c.queue = [];
        this.resplit(from); this.resplit(to);
        this.say('Planner', `${c.name} crossing to berth ${to} (${this.shipOn(to)?.name ?? 'empty'}): boom up, gantry, boom down. About ${Math.round((2 * BOOM_S + Math.abs(c.pos - (c.queue.length ? this.bays[c.queue[0]].pos : c.pos)) * GANTRY_S_PER_BAY) / 60)} min.`, 'info', c.id);
        return null;
      }
      case 'standDown': {
        const c = this.cranes[cmd.crane]; if (!c) return 'No such crane.';
        const why = this.canStandDown(c); if (why) return why;
        const from = c.berth as 1 | 2, manned = this.cranes.filter((o) => o.berth);
        c.parkWest = c === manned[0] && (manned.length > 1 || from === 1);
        c.berth = 0; c.queue = []; if (!c.work) c.state = 'parking'; c.crossing = false;
        this.resplit(from);
        this.say('Planner', `${c.name} parking at the ${c.parkWest ? 'west' : 'east'} end. Its gang is free.`, 'info', c.id);
        return null;
      }
      case 'man': {
        const c = this.cranes[cmd.crane]; if (!c) return 'No such crane.';
        const why = this.canMan(c); if (why) return why;
        // The gang that's free soonest: a shift gang walks over; the overtime gang comes when it gets in.
        const shiftFree = 3 - this.cranes.filter((o) => o.berth).length > 0;
        const ready = shiftFree ? this.t + GANG_WALK_S : Math.max(this.ot.arrive, this.t + GANG_WALK_S);
        c.berth = c.parkWest ? 1 : 2; c.state = 'manning'; c.manAt = ready;
        this.resplit(c.berth);
        this.say('Planner', `${c.name} gets a gang about ${clock(ready)}, then works berth ${c.berth}.`, 'info', c.id);
        return null;
      }
      case 'callOT': {
        if (this.ot.called && !this.ot.released) return 'The overtime gang is already called.';
        if (this.ot.released) return 'The overtime gang has gone home.';
        this.ot = { called: this.t, arrive: this.t + OT_ARRIVE_S, released: 0 };
        this.say('Labour', `Overtime gang called. In about ${clock(this.ot.arrive)}; minimum ${OT_MIN_H} hours paid.`, 'info');
        return null;
      }
      case 'releaseOT': {
        if (!this.ot.called || this.ot.released) return 'No overtime gang on.';
        if (this.freeGangs() <= 0) return 'Every gang is on a crane: park one first.';
        this.ot.released = Math.max(this.t, this.ot.arrive);
        this.say('Labour', `Overtime gang sent home (${this.otHours().toFixed(1)} h paid).`, 'info');
        return null;
      }
      case 'priority': { this.priority = cmd.berth; return null; }
      case 'dev': return this.devCall(cmd.ev);
    }
  }

  // ---------------------------------------------------------------- the berth supervisors' split
  shipOn(berth: number): Ship | undefined { return this.ships.find((s) => s.berth === berth && !s.sailed && !s.doneAt); }
  remaining(bay: number): number { const b = this.bays[bay]; return b.dis + b.load; }
  movesLeft(ship: number): number { return this.ships[ship].bays.reduce((a, b) => a + this.remaining(b), 0); }
  /** Seconds of crane time a bay still needs from this crane, tractors allowing. */
  bayTime(c: Crane, bay: number, working?: Crane[]): number { return this.remaining(bay) * CYCLE_S * c.factor * this.feedPenalty(c, bay, working); }
  /** Cranes that share the tractors now (or in a what-if). */
  private workingSet(): Crane[] { return this.cranes.filter((c) => c.berth && (c.queue.length || c.work)); }
  /** Tractors a crane needs on a bay to never wait: one tractor's round trip over the crane's cycle. */
  tractorsNeeded(c: Crane, bay: number): number {
    const b = this.bays[bay];
    return (2 * drive(b.pos - this.ships[b.ship].yardX) + YARD_S + 30) / (CYCLE_S * c.factor);
  }
  /**
   * Far bays need more tractors than a crane's share: the crane slows (rough, for forecasts). The pool is shared
   * out by weight (the favoured berth 1.6×), but no crane holds more than it needs: the spare goes to the rest,
   * as the dispatcher does. So favouring a berth that already has enough costs the other berth nothing.
   */
  feedPenalty(c: Crane, bay: number, working = this.workingSet()): number {
    const w = (o: Crane) => (this.priority && o.berth === this.priority ? 1.6 : 1);
    const all = working.includes(c) ? working : [...working, c];
    const need = new Map(all.map((o) => [o, o === c ? this.tractorsNeeded(o, bay) : o.queue.length ? this.tractorsNeeded(o, o.queue[0]) : 0]));
    const share = new Map<Crane, number>();
    let open = all.filter((o) => need.get(o)! > 0), left = this.nTractors;
    while (open.length && left > 1e-9) {
      const sumW = open.reduce((a, o) => a + w(o), 0);
      const capped = open.filter((o) => (left * w(o)) / sumW >= need.get(o)! - (share.get(o) ?? 0));
      if (!capped.length) { for (const o of open) share.set(o, (share.get(o) ?? 0) + (left * w(o)) / sumW); break; }
      for (const o of capped) { left -= need.get(o)! - (share.get(o) ?? 0); share.set(o, need.get(o)!); }
      open = open.filter((o) => !capped.includes(o));
    }
    return Math.max(1, need.get(c)! / Math.max(1e-6, share.get(c) ?? 0)) * FEED_SLACK;
  }
  /** When a crane can start its next bay, as far as the player knows (the engineer's guess for a breakdown). */
  freeAt(c: Crane): number {
    let t = this.t;
    if (c.state === 'manning') t = c.manAt;
    if (c.state === 'down') t = Math.max(this.t, c.downGuess);
    if (c.work) t += Math.max(0, c.timer);
    if (c.state === 'boom') t += c.timer;
    if (c.crossing) t += (c.state === 'boom' || c.boomUp ? 0 : BOOM_S) + BOOM_S;
    if (c.state === 'settle') t += c.timer;
    return t;
  }
  /**
   * Split a berth's bays between cranes (in rail order, one contiguous block each) so the last one finishes
   * as early as possible. Brute force over the cut points: at most 8 bays and 4 cranes.
   */
  split(specs: Spec[], shipId: number, working?: Crane[]): { groups: number[][]; finish: number; ends: number[] } {
    const bays = this.ships[shipId].bays.filter((b) => this.remaining(b) > 0);
    const k = specs.length;
    if (!k) return { groups: [], finish: bays.length ? Infinity : this.t, ends: [] };
    const n = bays.length;
    // A broken-down crane can't move out of the way: the cranes either side can only reach bays up to GAP from it.
    const reach = specs.map((_, i) => {
      let lo = -Infinity, hi = Infinity;
      specs.forEach((o, j) => { if (j === i || o.c.state !== 'down') return; if (j > i) hi = Math.min(hi, o.c.pos - GAP * (j - i)); else lo = Math.max(lo, o.c.pos + GAP * (i - j)); });
      return [lo, hi];
    });
    const cost = (s: Spec, from: number, to: number): number => {
      if (from >= to) return s.avail;
      const [lo, hi] = reach[specs.indexOf(s)];
      for (let j = from; j < to; j++) if (this.bays[bays[j]].pos < lo - 1e-6 || this.bays[bays[j]].pos > hi + 1e-6) return Infinity;
      let t = s.avail + Math.abs(s.pos - this.bays[bays[from]].pos) * GANTRY_S_PER_BAY + (Math.abs(s.pos - this.bays[bays[from]].pos) > 1e-6 ? SETTLE_S : 0);
      for (let j = from; j < to; j++) {
        if (j > from) t += (this.bays[bays[j]].pos - this.bays[bays[j - 1]].pos) * GANTRY_S_PER_BAY + SETTLE_S;
        t += this.bayTime(s.c, bays[j], working);
      }
      return t;
    };
    // best[i][j]: the best max-finish giving bays j.. to cranes i..
    const best: number[][] = [], cut: number[][] = [];
    for (let i = k; i >= 0; i--) { best[i] = []; cut[i] = []; }
    for (let j = 0; j <= n; j++) best[k][j] = j === n ? -Infinity : Infinity;
    for (let i = k - 1; i >= 0; i--) for (let j = 0; j <= n; j++) {
      let b = Infinity, bc = n;
      for (let e = j; e <= n; e++) {
        const v = Math.max(cost(specs[i], j, e), best[i + 1][e]);
        if (v < b - 1e-6) { b = v; bc = e; }
      }
      best[i][j] = b; cut[i][j] = bc;
    }
    const groups: number[][] = [], ends: number[] = [];
    let j = 0;
    for (let i = 0; i < k; i++) { const e = cut[i][j]; groups.push(bays.slice(j, e)); ends.push(cost(specs[i], j, e)); j = e; }
    return { groups, finish: Math.max(this.t, best[0][0]), ends };
  }
  /** Cranes on a berth, as specs for the split. */
  specs(berth: 1 | 2): Spec[] {
    return this.cranes.filter((c) => c.berth === berth).map((c) => ({ c, berth, pos: c.work ? this.bays[c.work.bay].pos : c.pos, avail: this.freeAt(c) }));
  }
  resplit(berth: 1 | 2): void {
    const ship = this.shipOn(berth);
    const specs = this.specs(berth);
    if (!ship) { for (const s of specs) s.c.queue = []; return; }
    const { groups } = this.split(specs, ship.id);
    specs.forEach((s, i) => {
      const g = groups[i];
      // A crane mid-bay keeps that bay first if it's still its own; otherwise it finishes the move in hand and goes.
      const cur = s.c.work?.bay ?? (s.c.queue[0] !== undefined && Math.abs(s.c.pos - this.bays[s.c.queue[0]].pos) < 1e-6 ? s.c.queue[0] : -1);
      s.c.queue = cur >= 0 && g.includes(cur) ? [cur, ...g.filter((b) => b !== cur)] : g;
    });
  }

  // ---------------------------------------------------------------- forecasts (what the player sees)
  plan(c: Crane): PlanItem[] {
    const out: PlanItem[] = [];
    let t = this.freeAt(c), pos = c.work ? this.bays[c.work.bay].pos : c.pos;
    const working = this.workingSet();
    for (const bay of c.queue) {
      if (this.remaining(bay) <= 0) continue;
      const b = this.bays[bay];
      // The gantry move to a bay is part of that bay's time on the lanes: chips abut unless the crane really waits.
      const start = t;
      if (Math.abs(b.pos - pos) > 1e-6) t += Math.abs(b.pos - pos) * GANTRY_S_PER_BAY + SETTLE_S;
      t += this.bayTime(c, bay, working);
      out.push({ bay, start, end: t }); pos = b.pos;
    }
    return out;
  }
  /** When a ship's last move lands (Infinity: no crane on it). */
  lastMove(shipId: number, specsOverride?: { 1: Spec[]; 2: Spec[] }, working?: Crane[]): number {
    const s = this.ships[shipId];
    if (s.doneAt) return s.doneAt;
    const specs = specsOverride ? specsOverride[s.berth] : this.specs(s.berth);
    if (!specsOverride) {
      // The split as it stands (the supervisors' queues), not a fresh one.
      const ends = specs.map((sp) => { const p = this.plan(sp.c); return p.length ? p[p.length - 1].end : this.t; });
      const covered = s.bays.every((b) => this.remaining(b) === 0 || specs.some((sp) => sp.c.queue.includes(b)));
      return covered ? Math.max(this.t, ...ends) : Infinity;
    }
    return this.split(specs, shipId, working).finish;
  }
  /** Forecast lines-off time for a ship. */
  sailAt(shipId: number, specsOverride?: { 1: Spec[]; 2: Spec[] }, working?: Crane[]): number {
    const s = this.ships[shipId];
    if (s.sailed) return s.sailed;
    return this.lastMove(shipId, specsOverride, working) + SAIL_PREP_S;
  }
  /** Minutes a ship would have to spare against its deadline (negative: late). */
  slack(berth: 1 | 2): number { const s = this.ships.find((x) => x.berth === berth)!; return (s.deadline - this.sailAt(s.id)) / 60; }
  /**
   * The line's call when Kestrel reaches her last-box time unfinished (REAL that the line decides; INVENTED rule):
   * sail short if every import is off and few enough exports are left, else wait for the next tide.
   */
  private lineCall(s: Ship): void {
    s.lineCalled = true;
    const inHand = (bay: number, kind: 'dis' | 'load') => this.cranes.filter((c) => c.work?.bay === bay && c.work.kind === kind).length;
    let dis = 0, load = 0;
    for (const i of s.bays) { const b = this.bays[i]; dis += b.dis - inHand(i, 'dis'); load += b.load - inHand(i, 'load'); }
    if (dis === 0 && load <= SHORT_MAX) {
      s.shortShipped = load;
      for (const i of s.bays) this.bays[i].load = inHand(i, 'load'); // moves in hand finish; the rest stay in the yard
      this.say('Skerry ops', `Skerry Feeders: we're sailing short on the tide. ${load} export${load === 1 ? '' : 's'} left for the next call.`, 'warn', undefined, s.id);
      this.radio[this.radio.length - 1].fyi = true;
    } else {
      this.say('Skerry ops', `Skerry Feeders: ${dis ? `${dis} import${dis === 1 ? '' : 's'} still aboard` : `${load} exports still to load`}: we can't sail short on that. She waits for the next tide, about ${clock(s.deadline + NEXT_TIDE_S)}.`, 'bad', undefined, s.id);
      this.radio[this.radio.length - 1].fyi = true;
    }
  }
  /**
   * Forecast boxes still to do on a ship at a time: each crane's bays in order, discharge before load in a bay.
   * With specs, for a what-if (the supervisors' fresh split).
   */
  leftAt(shipId: number, by: number, specsOverride?: { 1: Spec[]; 2: Spec[] }, working?: Crane[]): { dis: number; load: number } {
    const ship = this.ships[shipId];
    const items: PlanItem[] = [];
    if (!specsOverride) for (const c of this.cranes) { if (c.berth === ship.berth) items.push(...this.plan(c)); }
    else {
      const specs = specsOverride[ship.berth], { groups } = this.split(specs, shipId, working);
      specs.forEach((sp, i) => {
        let t = sp.avail, pos = sp.pos;
        for (const bay of groups[i] ?? []) {
          const b = this.bays[bay], start = t;
          if (Math.abs(b.pos - pos) > 1e-6) t += Math.abs(b.pos - pos) * GANTRY_S_PER_BAY + SETTLE_S;
          t += this.bayTime(sp.c, bay, working); items.push({ bay, start, end: t }); pos = b.pos;
        }
      });
    }
    let dis = 0, load = 0;
    for (const i of ship.bays) {
      const b = this.bays[i], it = items.find((x) => x.bay === i);
      const f = !it ? 0 : Math.max(0, Math.min(1, (by - it.start) / Math.max(1, it.end - it.start)));
      const done = f * (b.dis + b.load);
      dis += Math.max(0, b.dis - done); load += b.load - Math.max(0, done - b.dis);
    }
    return { dis: Math.round(dis), load: Math.round(load) };
  }
  /** Forecast: will the line sail Kestrel short, and with how many exports left (null: she makes the tide or waits). */
  shortFor(sail: number, left?: { dis: number; load: number }): number | null {
    const k = this.ships[1];
    if (k.shortShipped) return k.shortShipped;
    if (sail <= k.deadline || k.missedTide || (k.lineCalled && !k.shortShipped)) return null;
    const l = left ?? this.leftAt(1, k.deadline - SAIL_PREP_S);
    return l.dis === 0 && l.load <= SHORT_MAX ? l.load : null;
  }
  /** When berth 2 is clear for Arno: Kestrel off on her tide (full or short), or the next tide. */
  offBerth(sail = this.sailAt(1), left?: { dis: number; load: number }): number {
    const k = this.ships[1];
    if (sail <= k.deadline) return sail;
    if (k.shortShipped) return Math.max(k.deadline, k.sailed || 0);
    return this.shortFor(sail, left) !== null ? k.deadline : k.deadline + NEXT_TIDE_S;
  }
  /** Arno at anchor: minutes past her (true) arrival until berth 2 is clear and she's brought in. */
  arnoWait(off = this.offBerth()): number { return this.arno.told ? Math.max(0, Math.round((off + BERTHING_S - this.arno.arrive) / 60)) : 0; }
  /**
   * What-if for a decision: the forecast for both ships if these cranes changed berth (or joined), so the answer
   * buttons can show what they'd do before you press them.
   */
  whatIf(change: { crane: number; berth: 0 | 1 | 2; avail?: number; back?: boolean }[], priority = this.priority): { star: number; kes: number; kesLeft: { dis: number; load: number } } {
    const specs: { 1: Spec[]; 2: Spec[] } = { 1: [], 2: [] };
    const berthOf = (c: Crane) => change.find((x) => x.crane === c.id)?.berth ?? c.berth;
    const saved = this.priority; this.priority = priority;
    for (const c of this.cranes) {
      const b = berthOf(c); if (!b) continue;
      const ch = change.find((x) => x.crane === c.id);
      let avail = this.freeAt(c), pos = c.work ? this.bays[c.work.bay].pos : c.pos;
      if (ch?.avail !== undefined) avail = ch.avail;
      else if (ch && c.berth && b !== c.berth) avail += 2 * BOOM_S; // crossing
      if (ch && !c.berth) pos = c.parkWest ? -1 : 17;
      specs[b as 1 | 2].push({ c, berth: b as 1 | 2, pos, avail });
    }
    specs[1].sort((a, b) => a.c.id - b.c.id); specs[2].sort((a, b) => a.c.id - b.c.id);
    const working = [...specs[1], ...specs[2]].map((s) => s.c);
    // A crane lent to the other ship comes home when that ship is done (what a manager would do next).
    for (const ch of change) {
      const c = this.cranes[ch.crane];
      if (!ch.back || !c.berth || !ch.berth || ch.berth === c.berth) continue;
      const away = this.ships.find((s) => s.berth === ch.berth)!, home = this.ships.find((s) => s.berth === c.berth)!;
      if (away.doneAt || home.doneAt) continue;
      const end = this.lastMove(away.id, specs, working);
      const pos = c.pos;
      specs[c.berth].push({ c, berth: c.berth, pos, avail: end + 2 * BOOM_S + GANTRY_S_PER_BAY * 4 });
      specs[c.berth].sort((a, b) => a.c.id - b.c.id);
    }
    const star = this.ships[0].sailed || this.lastMove(0, specs, working) + SAIL_PREP_S;
    const kes = this.ships[1].sailed || (this.ships[1].doneAt ? this.ships[1].doneAt + SAIL_PREP_S : this.lastMove(1, specs, working) + SAIL_PREP_S);
    const k = this.ships[1];
    const kesLeft = k.doneAt || k.sailed ? { dis: 0, load: 0 } : this.leftAt(1, k.deadline - SAIL_PREP_S, specs, working);
    this.priority = saved;
    return { star, kes, kesLeft };
  }
  otHours(end = this.t): number {
    if (!this.ot.called) return 0;
    const to = this.ot.released || end;
    return Math.max(OT_MIN_H, Math.max(0, to - this.ot.arrive) / 3600);
  }

  // ---------------------------------------------------------------- the model
  step(): void {
    if (this.done) return;
    for (const e of this.events) if (!e.done && this.t >= e.t) { e.done = true; e.f(); }
    this.tickNews();
    for (const c of this.cranes) this.tickCrane(c);
    this.dispatch();
    for (const tr of this.tractors) this.tickTractor(tr);
    this.tickShips();
    this.t += DT;
    if (this.ships.every((s) => s.sailed) || this.t >= HARD_END) this.finish();
  }
  run(seconds: number): void { for (let k = 0; k < seconds && !this.done; k++) this.step(); }

  private tickNews(): void {
    const a = this.arno;
    if (a.told && !a.updated && this.t >= a.arrive - 3600) {
      a.updated = true; a.eta = a.arrive;
      const wait = this.arnoWait();
      this.say('Agent', `Arno's agent: pilot's booked, she's here at ${clock(a.arrive)}.${wait > 0 ? ` On your forecast she anchors ${dur(wait)} waiting for berth 2.` : ''}`, wait > 0 ? 'warn' : 'info', undefined, 1);
    }
  }
  private tickShips(): void {
    for (const s of this.ships) {
      if (s.kind === 'tide' && !s.doneAt && !s.lineCalled && this.t >= s.deadline - SAIL_PREP_S) this.lineCall(s);
      if (!s.doneAt && this.movesLeft(s.id) === 0 && !this.cranes.some((c) => c.work && this.bays[c.work.bay].ship === s.id)) {
        s.doneAt = this.t;
        const sail = this.t + SAIL_PREP_S;
        if (s.kind === 'tide' && sail > s.deadline && !s.shortShipped) { s.missedTide = true; this.say('Pilot', `${s.name} finished too late for the tide. Next tide about ${clock(s.deadline + NEXT_TIDE_S)}: she stays on berth 2 till then.`, 'bad', undefined, s.id); }
        else if (s.shortShipped) this.say('Pilot', `${s.name} sailing short on the tide: lines off about ${clock(sail)}.`, 'info', undefined, s.id);
        else this.say('Planner', `${s.name}: last box aboard. Lines off about ${clock(sail)}${s.kind === 'tide' ? `, inside the tide (${clock(s.deadline)})` : ''}.`, 'good', undefined, s.id);
        this.say('Planner', `Cranes on berth ${s.berth} are free.${s.berth === 2 ? ' Cross them to the Star, or park them.' : ''}`, 'info', undefined, s.id);
        this.radio[this.radio.length - 1].fyi = true;
        for (const c of this.cranes) if (c.berth === s.berth) c.queue = [];
      }
      if (s.doneAt && !s.sailed) {
        const sail = s.missedTide ? s.deadline + NEXT_TIDE_S : s.doneAt + SAIL_PREP_S;
        if (this.t >= sail || (s.missedTide && this.ships.every((x) => x === s || x.sailed))) { s.sailed = sail; if (!s.missedTide) this.say('Pilot', `${s.name} lines off.`, 'good', undefined, s.id); }
      }
    }
  }

  private limits(c: Crane): [number, number] {
    let lo = RAIL_W, hi = RAIL_E;
    for (const o of this.cranes) {
      if (o === c) continue;
      if (o.id < c.id) lo = Math.max(lo, o.pos + GAP); else hi = Math.min(hi, o.pos - GAP);
    }
    return [lo, hi];
  }
  /** Where an idle crane should keep to, so its neighbours can reach their next bays. */
  private wantLo(c: Crane): number {
    const o = this.cranes.filter((x) => x.id < c.id).pop();
    if (!o) return -Infinity;
    if (!o.berth && o.state === 'parked') return o.pos + GAP;
    return (o.queue.length ? this.bays[o.queue[0]].pos : this.wantLo(o)) + GAP;
  }
  private wantHi(c: Crane): number {
    const o = this.cranes.find((x) => x.id > c.id);
    if (!o) return Infinity;
    if (!o.berth && o.state === 'parked') return o.pos - GAP;
    return (o.queue.length ? this.bays[o.queue[0]].pos : this.wantHi(o)) - GAP;
  }
  private wait(c: Crane, cause: Cause, bay: number): void {
    c.state = 'wait'; c.cause = cause; c.waits[cause] += DT;
    const ship = bay >= 0 ? this.bays[bay].ship : (c.berth === 2 ? 1 : 0);
    const key = `${c.id}:${ship}:${cause}`;
    const r = this.waitRecs.get(key) ?? { crane: c.id, ship, cause, s: 0 };
    r.s += DT; this.waitRecs.set(key, r);
  }
  private gantry(c: Crane, to: number, lo: number, hi: number): boolean {
    const target = Math.max(lo, Math.min(hi, to));
    if (Math.abs(target - c.pos) < 1e-6) return false;
    c.state = 'gantry'; c.cause = null;
    const v = DT / GANTRY_S_PER_BAY;
    c.pos = target > c.pos ? Math.min(target, c.pos + v) : Math.max(target, c.pos - v);
    return true;
  }

  private tickCrane(c: Crane): void {
    if (c.state === 'parked') return;
    if (c.state === 'manning') {
      if (this.t < c.manAt) return;
      c.state = 'idle'; c.crossing = false;
      this.say(c.name, `${c.name} manned, ${c.queue.length ? `heading for ${bayLabel(this.bays[c.queue[0]], this.ships)}` : 'waiting for work'}.`, 'good', c.id);
      this.resplit(c.berth as 1 | 2);
      return;
    }
    if (c.state !== 'wait' || c.cause !== 'blocked') c.blockedBy = -1;
    if (c.state === 'down') {
      if (this.t >= c.downUntil) { c.state = 'idle'; this.say(c.name, `${c.name} fixed, back to work.`, 'good', c.id); if (c.berth) this.resplit(c.berth); }
      else { this.wait(c, 'down', c.queue[0] ?? -1); c.state = 'down'; return; }
    }
    while (c.queue.length && this.remaining(c.queue[0]) === 0 && c.work?.bay !== c.queue[0]) c.queue.shift();
    if (c.work) { this.tickWork(c); return; }
    const [lo, hi] = this.limits(c);
    if (!c.berth) {
      const to = parkPos(c.id, c.parkWest);
      if (!this.gantry(c, to, lo, hi)) { if (Math.abs(c.pos - to) < 1e-6) { c.state = 'parked'; c.cause = null; } else c.state = 'parking'; }
      else c.state = 'parking';
      return;
    }
    // Crossing to the other berth: the boom goes up before the long gantry.
    // Raised once per crossing: a crane held up on the way (blocked, no bay yet) keeps its boom up.
    if (c.crossing && !c.boomUp && c.state !== 'boom') { c.state = 'boom'; c.timer = BOOM_S; return; }
    if (c.state === 'boom') { c.timer -= DT; if (c.timer > 0) return; c.state = 'idle'; c.boomUp = true; }
    const bay = c.queue.length ? c.queue[0] : -1;
    if (bay < 0) {
      c.state = 'idle'; c.cause = null;
      const to = Math.max(this.wantLo(c), Math.min(c.pos, this.wantHi(c)));
      if (Math.abs(to - c.pos) > 1e-6) this.gantry(c, to, lo, hi);
      if (c.crossing && Math.abs(to - c.pos) < 1e-6) { c.crossing = false; c.boomUp = false; } // arrived with no bay yet: boom down while it waits (part of the settle on its next bay)
      return;
    }
    const bp = this.bays[bay].pos;
    if (Math.abs(c.pos - bp) > 1e-6) {
      if (!this.gantry(c, bp, lo, hi)) {
        const by = this.cranes.filter((o) => o !== c && (bp > c.pos ? o.id > c.id : o.id < c.id)).sort((a, b) => Math.abs(a.id - c.id) - Math.abs(b.id - c.id))[0];
        if (c.blockedBy < 0) c.blockedSince = this.t;
        c.blockedBy = by ? by.id : -1;
        this.wait(c, 'blocked', bay);
        const k = `${c.id}:${bay}`;
        if (by && this.t - c.blockedSince >= 300 && !this.blockSaid.has(k)) {
          this.blockSaid.add(k);
          this.say(c.name, `${c.name} can't reach ${bayLabel(this.bays[bay], this.ships)}: ${by.name} is in the way${by.state === 'down' ? ' (broken down)' : ''}.`, 'info', c.id);
          this.radio[this.radio.length - 1].fyi = true;
        }
      }
      return;
    }
    if (c.state === 'gantry') { c.state = 'settle'; c.timer = SETTLE_S + (c.crossing && c.boomUp ? BOOM_S : 0); c.crossing = false; c.boomUp = false; }
    if (c.state === 'settle') { c.timer -= DT; if (c.timer > 0) return; c.state = 'idle'; }
    const b = this.bays[bay];
    const kind: 'dis' | 'load' = b.dis > 0 ? 'dis' : 'load';
    const tr = this.tractors.find((x) => x.state === 'atCrane' && x.bay === bay && x.kind === kind);
    if (!tr) { this.wait(c, 'tractor', bay); return; }
    c.work = { bay, tractor: tr.id, kind };
    c.timer = CYCLE_S * c.factor * this.rng.range(0.9, 1.15); c.state = 'work'; c.cause = null;
  }
  private tickWork(c: Crane): void {
    const w = c.work!;
    c.state = 'work';
    c.timer -= DT;
    if (c.timer > 0) return;
    const b = this.bays[w.bay];
    if (w.kind === 'dis') b.dis--; else b.load--;
    b.done++; c.moves++; this.moveLog.push({ t: this.t, crane: c.id, ship: b.ship });
    const tr = this.tractors[w.tractor], yardX = this.ships[b.ship].yardX;
    if (w.kind === 'dis') { tr.laden = true; this.leg(tr, 'toDrop', drive(b.pos - yardX), yardX); }
    else { tr.laden = false; this.leg(tr, 'back', drive(b.pos - yardX), yardX); }
    c.work = null; c.state = 'idle';
    // Its berth's queue may have changed while the move was in hand (a crossing, a re-split).
    if (c.crossing && c.queue.length === 0 && c.berth) this.resplit(c.berth);
  }

  // ---------------------------------------------------------------- tractors
  tractorX(tr: Tractor): number {
    if (tr.state === 'atCrane') return this.bays[tr.bay].pos;
    if (tr.state === 'free' || tr.state === 'pick' || tr.state === 'drop') return tr.x1;
    const f = tr.dur > 0 ? Math.min(1, tr.timer / tr.dur) : 1;
    return tr.x0 + (tr.x1 - tr.x0) * f;
  }
  private leg(tr: Tractor, state: Tractor['state'], dur: number, to: number): void {
    tr.x0 = this.tractorX(tr); tr.x1 = to; tr.state = state; tr.timer = 0; tr.dur = dur;
  }
  private tractorNeed(bay: number): { kind: 'dis' | 'load'; want: number } | null {
    const b = this.bays[bay];
    const kind: 'dis' | 'load' | null = b.dis > 0 ? 'dis' : b.load > 0 ? 'load' : null;
    if (!kind) return null;
    const left = kind === 'dis' ? b.dis : b.load;
    const enRoute = this.tractors.filter((tr) => tr.bay === bay && tr.kind === kind && (kind === 'load' ? ['toPick', 'pick', 'toCrane', 'atCrane'].includes(tr.state) : ['toCrane', 'atCrane'].includes(tr.state))).length;
    return { kind, want: left - enRoute };
  }
  /** Pooled dispatch: a free tractor goes to the working crane furthest below its share (the priority berth gets 1.6×), skipping cranes that already have all they can use. */
  private dispatch(): void {
    const working = this.cranes.filter((c) => c.berth && c.queue.length && c.state !== 'down' && c.state !== 'manning' && c.state !== 'parking');
    if (this.cranes.some((c) => c.state === 'wait' && c.cause === 'tractor')) this.idleStarved += this.tractors.filter((t) => t.state === 'free').length * DT;
    if (!working.length) return;
    const w = (c: Crane) => (this.priority && c.berth === this.priority ? 1.6 : 1), sumW = working.reduce((a, c) => a + w(c), 0);
    for (const tr of this.tractors) {
      if (tr.state !== 'free') continue;
      let best: { c: Crane; share: number; need: { kind: 'dis' | 'load' }; bay: number; d: number } | null = null;
      for (const c of working) {
        const bay = c.queue[0], need = this.tractorNeed(bay);
        if (!need || need.want <= 0) continue;
        const mine = this.tractors.filter((x) => x.state !== 'free' && x.state !== 'back' && x.state !== 'toDrop' && x.state !== 'drop' && x.bay === bay).length;
        // A crane that already has all the tractors it can use only gets more once every other crane has too.
        const full = mine >= Math.ceil(this.tractorsNeeded(c, bay)) + 1 ? 1e6 : 0;
        const share = full + mine / ((this.nTractors * w(c)) / sumW), d = Math.abs(this.bays[bay].pos - tr.x1);
        if (!best || share < best.share - 1e-9 || (Math.abs(share - best.share) < 1e-9 && d < best.d)) best = { c, share, need, bay, d };
      }
      if (!best) return;
      const b = this.bays[best.bay], yardX = this.ships[b.ship].yardX;
      tr.bay = best.bay; tr.kind = best.need.kind; tr.laden = false;
      if (tr.kind === 'load') this.leg(tr, 'toPick', Math.abs(tr.x1 - yardX) < 1e-6 ? 1 : drive(tr.x1 - yardX), yardX);
      else this.leg(tr, 'toCrane', drive(b.pos - tr.x1), b.pos);
    }
  }
  private tickTractor(tr: Tractor): void {
    if (tr.state === 'free' || tr.state === 'atCrane') {
      // A tractor whose crane has gone (crossing, parked, re-split) leaves the bay.
      if (tr.state === 'atCrane' && !this.cranes.some((c) => c.queue[0] === tr.bay || c.work?.tractor === tr.id)) {
        const b = this.bays[tr.bay], yardX = this.ships[b.ship].yardX;
        if (tr.kind === 'load') { this.leg(tr, 'back', drive(b.pos - yardX), yardX); tr.laden = true; } // takes the box back
        else this.leg(tr, 'back', drive(b.pos - yardX), yardX);
      }
      return;
    }
    tr.timer += DT;
    if (tr.timer < tr.dur) return;
    const b = this.bays[tr.bay];
    switch (tr.state) {
      case 'toPick': tr.x0 = tr.x1; tr.state = 'pick'; tr.timer = 0; tr.dur = YARD_S; break;
      case 'pick': tr.laden = true; this.leg(tr, 'toCrane', drive(b.pos - tr.x1), b.pos); break;
      case 'toCrane': tr.state = 'atCrane'; tr.timer = 0; tr.x0 = tr.x1 = b.pos; break;
      case 'toDrop': tr.x0 = tr.x1; tr.state = 'drop'; tr.timer = 0; tr.dur = YARD_S; break;
      case 'drop': case 'back': tr.laden = false; tr.state = 'free'; tr.bay = -1; tr.x0 = tr.x1; break;
    }
  }

  // ---------------------------------------------------------------- the end
  private finish(): void {
    this.done = true;
    for (const s of this.ships) if (!s.sailed) s.sailed = s.missedTide || (s.kind === 'tide' && !s.doneAt) ? s.deadline + NEXT_TIDE_S : (s.doneAt ? s.doneAt + SAIL_PREP_S : this.t + 3600);
    this.say('Planner', 'Night over.', 'info');
  }
  score(): Score {
    const [star, kes] = this.ships;
    const starLate = Math.round((star.sailed - star.deadline) / 60);
    const kesSpare = Math.round((kes.deadline - kes.sailed) / 60);
    const arnoWait = this.arno.told ? Math.max(0, Math.round((this.offBerth(kes.sailed) + BERTHING_S - this.arno.arrive) / 60)) : 0;
    const otH = this.otHours(Math.max(star.sailed, kes.missedTide ? star.sailed : kes.sailed));
    const grade = (x: number, a: number, b: number, c: number) => (x <= a ? 'A' : x <= b ? 'B' : x <= c ? 'C' : 'D');
    const g = {
      star: grade(starLate, 0, 20, 45),
      // Sailing short is the line's call, but other shippers' boxes left behind count against the night.
      kestrel: kes.missedTide ? 'D' : kes.shortShipped > 10 ? 'C' : kes.shortShipped > 0 ? 'B' : 'A',
      arno: grade(arnoWait, 0, 20, 60),
      cost: grade(otH, 0, OT_MIN_H, OT_MIN_H + 2),
    };
    const pts = { A: 4, B: 3, C: 2, D: 1 } as const;
    const starPts = Math.max(0.25, Math.min(4, 4 - Math.max(0, starLate) / 15));
    const total = Math.round(((starPts * 3 + pts[g.kestrel as 'A'] * 3 + pts[g.arno as 'A'] + pts[g.cost as 'A']) / 32) * 1000);
    const losses = [...this.waitRecs.values()].filter((w) => w.s >= 120).sort((a, b) => b.s - a.s).slice(0, 6);
    return { starLate, kesSpare, missedTide: kes.missedTide, shortShipped: kes.shortShipped, arnoWait, otH, grades: g, total, losses, crossings: this.crossings };
  }
}
export interface Score {
  starLate: number; kesSpare: number; missedTide: boolean; shortShipped: number; arnoWait: number; otH: number;
  grades: { star: string; kestrel: string; arno: string; cost: string }; total: number; losses: WaitRec[]; crossings: number;
}

/** Minutes as "40 min" or "3 h 10 min". */
export function dur(min: number): string { return min < 90 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`; }
export function clock(t: number): string {
  const m = Math.floor(t / 60), h = Math.floor(m / 60) % 24;
  return `${String(h).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
