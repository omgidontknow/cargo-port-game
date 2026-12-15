/**
 * Quay supervisor demo (Phase 2 exploration, branch preview only). Its own tiny model: nothing shared with src/.
 *
 * One ship, ten 40-foot bays, two ship-to-shore cranes on one rail, a pool of tractors run by an imperfect
 * dispatcher. The player is the quay supervisor: they split and order the bays between the cranes, pick which
 * crane gets fed first, and handle what goes wrong (late box, a line's restow request, a crane breakdown, a slow
 * yard). Deterministic from a seed (fixed 1 s step, seeded RNG), so a night can be replayed.
 *
 * Realism tags: see REALISM below; numbers marked INVENTED are game tuning, not facts.
 */

export const DT = 1;
export const START = 22 * 3600; // ship all fast at 22:00
export const WINDOW_END = START + 8 * 3600; // berth window ends 06:00
const HARD_END = WINDOW_END + 5 * 3600;

export const N_BAYS = 10;
export const BAY_LABEL = (i: number) => String(2 + 2 * i).padStart(2, '0'); // 40-foot bays: even numbers 02..20
/** Cranes keep at least this many bay pitches apart (one empty bay between working cranes). UNVERIFIED. */
export const GAP = 2;
const GANTRY_S_PER_BAY = 25; // INVENTED
const SETTLE_S = 45; // INVENTED: stop, lock, line up after a gantry move
const CYCLE_S = 110; // INVENTED: one move with a tractor ready (~33 moves/h net)
const HATCH_S = 180; // INVENTED: lift a hatch cover onto the quay or back
const RESTOW_S = 150; // INVENTED: a restow via the quay apron (lift off, land back)
const RESTOW_BOARD_S = 80; // INVENTED: a restow shifted to another slot on board
const COVER_GANTRY_S = 2 * (GANTRY_S_PER_BAY + SETTLE_S); // gantry to the next bay and back, twice (off, then fetch for hatch on)
const YARD_S = 80; // INVENTED: yard machine hands a box over / takes one
const SLOW_YARD_S = 170; // INVENTED: extra when the yard is digging
/** One-way tractor time between the yard (west of bay 02) and a bay. INVENTED. */
export const travel = (bay: number) => 75 + 10 * bay;

export const REALISM = [
  ['REAL', 'Cranes share one rail and cannot pass each other.'],
  ['REAL', 'A ship is finished only when its slowest crane is. Splitting the bays well is the supervisor\'s job.'],
  ['REAL', 'Deck boxes come off before the hatch cover; the cover goes back before deck loads.'],
  ['REAL', 'Lines ask for restows and pay for them; a late export can be short-shipped (left behind).'],
  ['SIMPLIFIED', 'Tractors run yard → crane → yard; no dual cycling; one yard at the west end.'],
  ['SIMPLIFIED', 'Pooled tractors: the dispatcher splits them evenly between working cranes, with a bigger share to the crane fed first (a plausible rule, not a real product).'],
  ['UNVERIFIED', 'Feeding the long crane first: controllers prioritise the crane that sets the ship\'s finish; how real terminal systems weight it is not checked.'],
  ['REAL', 'Tractors can work in fixed gangs per crane, or be pooled and sent wherever they\'re needed next.'],
  ['REAL', 'Hatch covers come off onto the quay apron or onto another hatch; a restow can be shifted on board or landed on the quay and put back.'],
  ['SIMPLIFIED', 'A hatch cover on another bay\'s hatch costs that bay two cover moves, whatever is on its deck.'],
  ['UNVERIFIED', 'Working cranes keep one empty bay between them.'],
  ['INVENTED', 'All times (crane ~110 s a move, gantry 25 s a bay, tractor trips, breakdown length).'],
] as const;

export type TaskKind = 'dis' | 'hatchOff' | 'load' | 'hatchOn' | 'restow' | 'extra';
export interface Task { k: TaskKind; n: number; n0: number; deck: boolean; /** 'extra': seconds per job, and what it is */ s?: number; what?: string }
export interface Bay {
  i: number;
  tasks: Task[]; // in order: deck dis, hatch off, hold dis, hold load, hatch on, deck load (restows go first when accepted)
  hatch: 'on' | 'off' | 'none';
  total: number;
  done: number;
  late: { eta: number; arrive: number; arrived: boolean; dropped: boolean } | null;
  restow: { n: number; state: 'asked' | 'accepted' | 'declined' | 'expired'; until: number } | null;
}
export type Cause = 'tractor' | 'yard' | 'late' | 'blocked' | 'down' | 'cover';
export const CAUSE_TEXT: Record<Cause, string> = {
  tractor: 'waiting for tractors', yard: 'waiting for a slow yard', late: 'waiting for a late box', blocked: 'blocked by another crane', down: 'broken down', cover: 'waiting for room for a hatch cover',
};
export interface Crane {
  id: number; name: string;
  pos: number; // bay index (fractional while moving)
  queue: number[]; // bays, in order
  state: 'idle' | 'gantry' | 'settle' | 'work' | 'wait' | 'down' | 'away';
  cause: Cause | null;
  timer: number;
  work: { kind: TaskKind; bay: number; tractor: number } | null;
  factor: number; // driver speed (soft info: told on the radio, not shown as a number)
  feedFirst: boolean;
  downUntil: number;
  /** When the engineer said it would be fixed (what the player knows; downUntil is the truth). */
  downGuess: number;
  arriveAt: number; // STS3: when it reaches the berth
  moves: number;
  waits: Record<Cause, number>;
  busy: number; // seconds manned (cost)
  /** The crane in the way while blocked, and since when (for the radio call). */
  blockedBy: number; blockedSince: number;
}
export interface Tractor {
  id: number;
  state: 'free' | 'yardPick' | 'toCrane' | 'atCrane' | 'toYard' | 'yardDrop';
  bay: number; kind: 'dis' | 'load';
  laden: boolean;
  timer: number; dur: number; // progress of the current leg
  x0: number; x1: number; // where the current drive starts and ends (bay units; the yard is at YARD_X)
  /** Gangs mode: the crane this tractor serves (-1: spare, waits in the yard). */
  gang: number;
}
export const YARD_X = -1.6;
export interface Radio { t: number; who: string; text: string; tone: 'info' | 'warn' | 'bad' | 'good'; bay?: number; crane?: number; /** answer by this time: the game doesn't pause for it */ by?: number; /** news only, nothing to answer: no pause */ fyi?: boolean }
/** Wait time per crane, bay and cause: the debrief's causal trace. */
export interface WaitRec { crane: number; bay: number; cause: Cause; s: number }

class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  int(a: number, b: number): number { return Math.floor(this.range(a, b + 1)); }
}

export type DevCall = 'slow' | 'late' | 'restow' | 'cover' | 'down';
export type Cmd =
  | { c: 'go'; crane: number; bay: number } // send a crane to a bay now (the bay moves to the front of its queue)
  | { c: 'place'; crane: number; bay: number; index: number } // put a bay at a place in a crane's queue
  | { c: 'feed'; crane: number } // this crane gets fed first (toggle)
  | { c: 'restow'; bay: number; accept: boolean; route?: 'board' | 'quay' } // board: shift on board (one export rolls); quay: land and put back
  | { c: 'cover'; to: number } // the open hatch-cover call: -1 wait for the apron, else the bay whose hatch takes it
  | { c: 'shortShip'; bay: number }
  | { c: 'callSTS3' }
  | { c: 'dev'; ev: DevCall } // dev menu: summon a call now
  | { c: 'gangs'; on: boolean } // tractors in fixed gangs per crane (on) or pooled by the dispatcher (off)
  | { c: 'autoLong'; on: boolean } // pooled: feed the long crane first automatically
  | { c: 'gang'; crane: number; d: 1 | -1 }; // one tractor more or less in a crane's gang

export class QuaySim {
  t = START;
  bays: Bay[] = [];
  cranes: Crane[] = [];
  tractors: Tractor[] = [];
  radio: Radio[] = [];
  waitRecs = new Map<string, WaitRec>();
  log: { t: number; cmd: Cmd }[] = [];
  done = false;
  sailed = 0;
  shortShipped = 0;
  restowsPaid = 0;
  sts3Called = false;
  private jamSaid = false;
  private blockSaid = new Set<string>();
  /** Tractor trips wasted because their bay was moved away from its crane. */
  wasted = 0;
  /** Yard digging: loads for these bays are slow until `until`. */
  slowYard: { bays: number[]; until: number; said: number } | null = null;
  /** Pooled mode: the dispatcher feeds the long crane first unless you pick a crane yourself. */
  autoLong = true;
  /** The crane the auto rule is feeding first (-1: none yet). Re-checked every minute, with hysteresis. */
  autoFed = -1;
  private autoAt = -1e9;
  /** Gangs mode: tractors wanted per crane (null: the dispatcher pools them). */
  gangs: number[] | null = null;
  /** Tractor-seconds spent idle in the yard while some crane stood waiting for tractors. */
  idleStarved = 0;
  gangMoves = 0;
  /** Lashing cages on STS1's apron from 23:00 (the gang's guess for clearing them is `said`). */
  apronBusy: { crane: number; from: number; until: number; said: number; call: number } | null = null;
  /** The open crane call: STS1 at a bay needs somewhere for its hatch cover. */
  coverCall: { crane: number; bay: number; since: number } | null = null;
  coverAns = '';
  rolled = 0;
  /** When each move landed, per crane (for the rates in the KPI bar). */
  moveLog: { t: number; crane: number }[] = [];
  restowRoute = '';
  /** Exports rolled to the next call (a restow shifted on board takes their slots). */
  private rng: Rng;
  private events: { t: number; f: () => void; done: boolean }[] = [];

  constructor(readonly seed: number, readonly nTractors = 9) {
    this.rng = new Rng(seed);
    const r = this.rng;
    for (let i = 0; i < N_BAYS; i++) {
      // East bays carry more work (INVENTED, but common: the big cargo block of a call sits in a few bays).
      const w = 1 + i * 0.09;
      const deckDis = Math.round(r.int(4, 8) * w), deckLoad = Math.round(r.int(4, 8) * w);
      const hasHold = i !== 0 && i !== 9; // the end bays only work their deck this call
      const holdDis = hasHold ? Math.round(r.int(6, 11) * w) : 0, holdLoad = hasHold ? Math.round(r.int(5, 10) * w) : 0;
      const T = (k: TaskKind, n: number, deck: boolean): Task => ({ k, n, n0: n, deck });
      const tasks: Task[] = [T('dis', deckDis, true)];
      if (hasHold) tasks.push(T('hatchOff', 1, true), T('dis', holdDis, false), T('load', holdLoad, false), T('hatchOn', 1, true));
      tasks.push(T('load', deckLoad, true));
      const total = tasks.filter((x) => x.k === 'dis' || x.k === 'load').reduce((a, x) => a + x.n, 0);
      this.bays.push({ i, tasks, hatch: hasHold ? 'on' : 'none', total, done: 0, late: null, restow: null });
    }
    const mk = (id: number, name: string, pos: number, factor: number, queue: number[]): Crane => ({
      id, name, pos, queue, state: 'idle', cause: null, timer: 0, work: null, factor, feedFirst: false, downUntil: 0, downGuess: 0, arriveAt: 0, moves: 0,
      waits: { tractor: 0, yard: 0, late: 0, blocked: 0, down: 0, cover: 0 }, busy: 0, blockedBy: -1, blockedSince: 0,
    });
    // The terminal system's split: five bays each, worked west to east. Even by bays, not by moves (imperfect on purpose).
    this.cranes.push(mk(0, 'STS1', 0, r.range(0.95, 1.02), [0, 1, 2, 3, 4]));
    this.cranes.push(mk(1, 'STS2', 5, r.range(1.12, 1.18), [5, 6, 7, 8, 9]));
    const s3 = mk(2, 'STS3', N_BAYS + 2, 1, []); s3.state = 'away'; this.cranes.push(s3);
    for (let k = 0; k < nTractors; k++) this.tractors.push({ id: k, state: 'free', bay: -1, kind: 'dis', laden: false, timer: 0, dur: 0, x0: YARD_X, x1: YARD_X, gang: -1 });
    this.schedule();
  }

  // ---------------------------------------------------------------- the night's events (calm, then chaos)
  private schedule(): void {
    const r = this.rng, at = (min: number, f: () => void) => this.events.push({ t: START + min * 60, f, done: false });
    const say = (who: string, text: string, tone: Radio['tone'] = 'info', bay?: number, crane?: number) => this.say(who, text, tone, bay, crane);
    at(0, () => {
      say('Planner', 'MV Coldharbour Star all fast. Window closes 06:00. The system split the bays five each: STS1 02–10, STS2 12–20, west to east.');
      say('Planner', `${this.nTractors} tractors tonight, pooled. Dispatch shares them out, with more for the long crane.`);
      say('STS2', 'Dev on STS2 tonight. Steady hands, not quick ones.', 'info', undefined, 1);
    });
    const slowFrom = r.int(18, 28), slowFor = r.int(60, 85);
    at(slowFrom, () => this.evSlow([5, 6], slowFor * 60));
    const lateFrom = r.int(35, 45), eta = 40, actual = eta + r.int(-5, 40);
    at(lateFrom, () => this.evLate(1, eta * 60, actual * 60));
    at(r.int(70, 85), () => {
      // A line asks for restows in a bay whose deck loads haven't started yet, preferring one of STS1's (the less loaded crane).
      const cand = [3, 4, 2].find((i) => this.deckLoadsLeft(i)) ?? [5, 6, 7].find((i) => this.deckLoadsLeft(i));
      if (cand !== undefined) this.evRestow(cand);
    });
    const apronFor = r.int(12, 28);
    at(60, () => this.evCover(0, apronFor * 60));
    const downAt = r.int(105, 125), downFor = r.int(15, 55);
    at(downAt, () => this.evDown(1, downFor * 60));
  }

  // ---------------------------------------------------------------- the calls (scheduled, or summoned from the dev menu)
  private evSlow(bays: number[], forS: number): void {
    this.slowYard = { bays, until: this.t + forS, said: this.t + 60 * 60 }; // the yard's guess, not the truth
    this.say('Yard', `Digging out in block C for the next hour or so. Loads for bays ${bays.map(BAY_LABEL).join(' and ')} will be slow till about ${clock(this.slowYard.said)}.`, 'warn', bays[0]);
  }
  private evLate(bay: number, etaS: number, actualS: number): void {
    this.bays[bay].late = { eta: this.t + etaS, arrive: this.t + actualS, arrived: false, dropped: false };
    this.say('Gate', `Fenmoor's truck with the last reefer for bay ${BAY_LABEL(bay)} is stuck on the bypass. ETA ${clock(this.t + etaS)}, they reckon. Fenmoor usually run late.`, 'warn', bay);
  }
  private evRestow(bay: number): void {
    this.bays[bay].restow = { n: 3, state: 'asked', until: this.t + 30 * 60 };
    this.say('Line', `Northline asks for 3 restows in bay ${BAY_LABEL(bay)} before you load its deck. They pay per move. Answer by ${clock(this.t + 30 * 60)}.`, 'warn', bay, undefined, this.t + 30 * 60);
  }
  private evCover(crane: number, callS: number): void {
    const c = this.cranes[crane];
    this.apronBusy = { crane, from: this.t, until: 0, said: 15 * 60, call: callS };
    this.say('Lashing', `Lashing gang: our cages are on ${c.name}'s apron while we work the deck. Shout if you need the space.`, 'info', undefined, crane);
  }
  private evDown(crane: number, forS: number): void {
    const c = this.cranes[crane];
    c.state = 'down'; c.downUntil = this.t + forS; c.downGuess = this.t + 30 * 60; c.work = null;
    this.say(c.name, 'Spreader fault. Engineer says 20 to 40 minutes.', 'bad', undefined, crane);
    if (this.gangs?.[crane]) this.say('Planner', `${c.name}'s gang (${this.gangs[crane]} tractors) is standing in the yard until it's fixed.`, 'info', undefined, crane);
    if (!this.sts3Called && crane !== 2) this.say('Planner', 'STS3 is free on berth 2. It can come over: about 30 minutes to get here, and it needs a gang (overtime).', 'info', undefined, 2);
  }
  /** Dev menu: summon a call now, on the bays and cranes where it bites (the long crane's current bay first). */
  private devCall(ev: DevCall): string | null {
    const working = this.cranes.filter((c) => c.state !== 'away' && c.state !== 'down' && c.queue.length).sort((a, b) => this.forecast(b) - this.forecast(a));
    const front = [...working.flatMap((c) => c.queue.slice(0, 2)), ...this.bays.map((b) => b.i)];
    const loadsLeft = (i: number) => this.bays[i].tasks.some((x) => x.k === 'load' && x.n > 0);
    switch (ev) {
      case 'slow': {
        if (this.slowYard) return 'The yard is already digging.';
        const bays = [...new Set(front)].filter(loadsLeft).slice(0, 2);
        if (!bays.length) return 'No bays with loads left.';
        this.evSlow(bays, this.rng.int(40, 75) * 60); return null;
      }
      case 'late': {
        const bay = front.find((i) => this.deckLoadsLeft(i) && !this.bays[i].late);
        if (bay === undefined) return 'No bay with deck loads left to be late for.';
        this.evLate(bay, 25 * 60, this.rng.int(15, 50) * 60); return null;
      }
      case 'restow': {
        const bay = front.find((i) => this.deckLoadsLeft(i) && !this.bays[i].restow);
        if (bay === undefined) return 'No bay with deck loads still to come.';
        this.evRestow(bay); return null;
      }
      case 'cover': {
        if (this.apronBusy || this.coverCall) return 'A hatch cover call is already open.';
        const c = working.find((x) => this.bays[x.queue[0]].tasks.some((t) => t.k === 'hatchOff' && t.n > 0)) ?? working.find((x) => x.queue.some((b) => this.bays[b].tasks.some((t) => t.k === 'hatchOff' && t.n > 0)));
        if (!c) return 'No crane has a hatch cover still to lift.';
        this.evCover(c.id, this.rng.int(12, 28) * 60); return null;
      }
      case 'down': {
        const c = working.find((x) => x.state !== 'down');
        if (!c) return 'No working crane to break.';
        this.evDown(c.id, this.rng.int(15, 55) * 60); return null;
      }
    }
  }
  private deckLoadsLeft(i: number): boolean { const t = this.bays[i].tasks; const last = t[t.length - 1]; return last.k === 'load' && last.deck && last.n > 0 && this.remaining(i) > last.n; }

  say(who: string, text: string, tone: Radio['tone'] = 'info', bay?: number, crane?: number, by?: number): void { this.radio.push({ t: this.t, who, text, tone, bay, crane, by }); }

  // ---------------------------------------------------------------- commands
  command(cmd: Cmd): string | null {
    const err = this.apply(cmd);
    if (!err) this.log.push({ t: this.t, cmd });
    return err;
  }
  private apply(cmd: Cmd): string | null {
    if (this.done) return 'The ship has sailed.';
    switch (cmd.c) {
      case 'go': case 'place': {
        const c = this.cranes[cmd.crane];
        if (!c) return 'No such crane.';
        if (c.state === 'away' && !this.sts3Called) return `Call ${c.name} over first.`;
        if (this.remaining(cmd.bay) === 0) return `Bay ${BAY_LABEL(cmd.bay)} is finished.`;
        for (const o of this.cranes) o.queue = o.queue.filter((b) => b !== cmd.bay);
        const idx = cmd.c === 'go' ? 0 : Math.max(0, Math.min(cmd.index, c.queue.length));
        c.queue.splice(idx, 0, cmd.bay);
        // Leaving a bay mid-move: the move in hand finishes first (the crane never drops a box).
        return null;
      }
      case 'feed': {
        // Your pick overrides the auto rule; pick the same crane again to hand back to it.
        const c = this.cranes[cmd.crane];
        const on = !c.feedFirst;
        for (const o of this.cranes) o.feedFirst = false;
        c.feedFirst = on;
        return null;
      }
      case 'autoLong': {
        this.autoLong = cmd.on; this.autoAt = -1e9; if (!cmd.on) this.autoFed = -1;
        return null;
      }
      case 'restow': {
        const b = this.bays[cmd.bay];
        if (!b.restow || b.restow.state !== 'asked') return 'No restow request open there.';
        b.restow.state = cmd.accept ? 'accepted' : 'declined';
        if (cmd.accept) {
          // Restows go before the deck loads (the line wants the boxes moved before more go on top).
          const route = cmd.route ?? 'quay';
          this.restowRoute = route;
          b.tasks.splice(b.tasks.length - 1, 0, { k: 'restow', n: b.restow.n, n0: b.restow.n, deck: true, s: route === 'board' ? RESTOW_BOARD_S : RESTOW_S });
          if (route === 'board') {
            // Shifted into slots planned for exports: those exports roll to the next call.
            const last = b.tasks[b.tasks.length - 1]; const k = Math.min(b.restow.n, Math.max(0, last.n - 1));
            last.n -= k; last.n0 -= k; b.total -= k; this.rolled += k;
          }
          this.say('Line', `Northline: thanks, ${b.restow.n} restows booked in bay ${BAY_LABEL(cmd.bay)}.`, 'good', cmd.bay);
        } else this.say('Line', `Northline: noted. We'll fix it at the next port and remember this.`, 'warn', cmd.bay);
        return null;
      }
      case 'dev': return this.devCall(cmd.ev);
      case 'cover': {
        const k = this.coverCall;
        if (!k) return 'No hatch cover call open.';
        const opt = this.coverOptions().find((o) => o.to === cmd.to);
        if (!opt) return 'Not an option now.';
        if (opt.blocked) return `Can't: ${opt.blocked}.`;
        const b = this.bays[k.bay];
        this.coverCall = null;
        if (cmd.to < 0) { this.coverAns = 'waited for the apron'; this.say(this.cranes[k.crane].name, `${this.cranes[k.crane].name} waiting for the lashing gang to clear the apron.`, 'info', k.bay, k.crane); return null; }
        // Gantry there and back now, and again to fetch it for hatch on: added to this bay.
        const i = b.tasks.findIndex((x) => x.k === 'hatchOff');
        b.tasks.splice(i + 1, 0, { k: 'extra', n: 1, n0: 1, deck: true, s: COVER_GANTRY_S, what: `cover to ${BAY_LABEL(cmd.to)} and back` });
        const j = this.bays[cmd.to];
        if (opt.cost[cmd.to]) {
          // The other bay lifts our cover off and back before it can open its own hatch.
          const at = Math.max(0, j.tasks.findIndex((x) => x.n > 0));
          j.tasks.splice(at, 0, { k: 'extra', n: 2, n0: 2, deck: true, s: HATCH_S, what: `${BAY_LABEL(k.bay)}'s cover off and on` });
        }
        this.coverAns = `on bay ${BAY_LABEL(cmd.to)}'s hatch`;
        this.say(this.cranes[k.crane].name, `Cover going on bay ${BAY_LABEL(cmd.to)}'s hatch.`, 'info', k.bay, k.crane);
        return null;
      }
      case 'shortShip': {
        const b = this.bays[cmd.bay];
        if (!b.late || b.late.arrived || b.late.dropped) return 'Nothing to leave behind there.';
        b.late.dropped = true;
        const last = b.tasks[b.tasks.length - 1]; last.n--; last.n0--; b.total--;
        this.shortShipped++;
        this.say('Planner', `Bay ${BAY_LABEL(cmd.bay)}'s reefer will be short-shipped. Fenmoor's customer won't be happy.`, 'warn', cmd.bay);
        return null;
      }
      case 'gangs': {
        if (!!this.gangs === cmd.on) return null;
        if (!cmd.on) { this.gangs = null; for (const tr of this.tractors) tr.gang = -1; this.say('Planner', 'Tractors pooled again: dispatch sends each one where it\'s needed next.'); return null; }
        // Start from an even split between the cranes on the berth, the odd one to the crane with more work left.
        const here = this.cranes.filter((c) => c.state !== 'away');
        const g = this.cranes.map(() => 0);
        here.forEach((c) => { g[c.id] = Math.floor(this.nTractors / here.length); });
        const most = [...here].sort((a, b) => this.forecast(b) - this.forecast(a))[0];
        g[most.id] += this.nTractors - g.reduce((a, x) => a + x, 0);
        this.gangs = g; this.rebalance();
        this.say('Planner', `Tractors in gangs: ${here.map((c) => `${c.name} ${g[c.id]}`).join(', ')}. A gang only serves its own crane.`);
        return null;
      }
      case 'gang': {
        if (!this.gangs) return 'Tractors are pooled: switch to gangs first.';
        const c = this.cranes[cmd.crane];
        if (!c) return 'No such crane.';
        const spare = this.nTractors - this.gangs.reduce((a, x) => a + x, 0);
        if (cmd.d > 0 && spare <= 0) return 'No spare tractors: take one off another gang first.';
        if (cmd.d < 0 && this.gangs[c.id] <= 0) return `${c.name} has no tractors.`;
        this.gangs[c.id] += cmd.d; this.gangMoves++; this.rebalance();
        return null;
      }
      case 'callSTS3': {
        const c = this.cranes[2];
        if (this.sts3Called) return 'STS3 is already called.';
        // Before 23:30 it's booked: it leaves berth 2 when it's free there.
        const leaves = Math.max(this.t, START + 90 * 60);
        this.sts3Called = true; c.arriveAt = leaves + 30 * 60;
        this.say('Planner', leaves > this.t
          ? `STS3 booked: it leaves berth 2 at ${clock(leaves)} and gets here about ${clock(c.arriveAt)}, at the east end.`
          : `STS3 is on its way from berth 2, here about ${clock(c.arriveAt)}. It comes in at the east end.`, 'info', undefined, 2);
        return null;
      }
    }
  }

  // ---------------------------------------------------------------- the model
  remaining(bay: number): number { return this.bays[bay].tasks.reduce((a, x) => a + x.n, 0); }
  /** First task with work left in a bay, or null. */
  task(bay: number): Task | null { return this.bays[bay].tasks.find((x) => x.n > 0) ?? null; }
  /** The next task a tractor can help with in a bay, and how many tractors it still wants. */
  private tractorNeed(bay: number): { kind: 'dis' | 'load'; want: number } | null {
    const b = this.bays[bay];
    for (const x of b.tasks) {
      if (x.n <= 0) continue;
      if (x.k !== 'dis' && x.k !== 'load') continue;
      let want = x.n;
      if (x.k === 'load' && x.deck && b.late && !b.late.arrived && !b.late.dropped && x === b.tasks[b.tasks.length - 1]) want--; // the late box isn't in the yard
      const enRoute = this.tractors.filter((tr) => tr.bay === bay && tr.kind === x.k && tr.state !== 'free' && (x.k === 'load' ? tr.state !== 'toYard' && tr.state !== 'yardDrop' : !tr.laden)).length;
      return { kind: x.k, want: want - enRoute };
    }
    return null;
  }
  private nearest(c: Crane): number { return c.queue.length ? c.queue[0] : -1; }

  step(): void {
    if (this.done) return;
    for (const e of this.events) if (!e.done && this.t >= e.t) { e.done = true; e.f(); }
    this.tickRequests();
    for (const c of this.cranes) this.tickCrane(c);
    this.tickAutoFeed();
    this.dispatch();
    for (const tr of this.tractors) this.tickTractor(tr);
    this.t += DT;
    if (this.bays.every((b) => this.remaining(b.i) === 0)) this.finish();
    else if (this.t >= HARD_END) this.finish();
  }
  run(seconds: number): void { for (let k = 0; k < seconds && !this.done; k++) this.step(); }

  private tickRequests(): void {
    for (const b of this.bays) {
      if (b.late && !b.late.arrived && !b.late.dropped && this.t >= b.late.arrive) {
        b.late.arrived = true;
        this.say('Gate', `Fenmoor's reefer for bay ${BAY_LABEL(b.i)} is through the gate${this.t > b.late.eta + 300 ? `, ${Math.round((this.t - b.late.eta) / 60)} min after their ETA` : ''}.`, 'good', b.i);
      }
      if (b.restow?.state === 'asked') {
        const started = this.task(b.i) === b.tasks[b.tasks.length - 1] && b.tasks[b.tasks.length - 1].k === 'load' && this.cranes.some((c) => c.work?.bay === b.i);
        if (this.t >= b.restow.until || started) { b.restow.state = 'expired'; this.say('Line', `Northline: no answer on bay ${BAY_LABEL(b.i)}'s restows. We'll fix it at the next port and remember this.`, 'warn', b.i); this.radio[this.radio.length - 1].fyi = true; }
      }
    }
    if (this.slowYard && this.t >= this.slowYard.until) { this.slowYard = null; this.say('Yard', 'Block C dug out. Loads are back to normal speed.', 'good'); }
  }

  /** Lowest spot an idle crane should keep to, so the cranes west of it can reach their next bay. */
  private wantLo(c: Crane): number {
    const o = this.cranes.filter((x) => x.id < c.id && x.state !== 'away').pop();
    if (!o) return -Infinity;
    return (o.queue.length ? o.queue[0] : this.wantLo(o)) + GAP;
  }
  /** Highest spot an idle crane should keep to, so the cranes east of it can reach their next bay. */
  private wantHi(c: Crane): number {
    const o = this.cranes.find((x) => x.id > c.id && x.state !== 'away');
    if (!o) return Infinity;
    return (o.queue.length ? o.queue[0] : this.wantHi(o)) - GAP;
  }

  /** Rail limits for a crane: neighbours (in rail order) keep GAP bays away. Cranes still away don't count. */
  private limits(c: Crane): [number, number] {
    let lo = -0.5, hi = N_BAYS + 2.5;
    for (const o of this.cranes) {
      if (o === c || o.state === 'away') continue;
      if (o.id < c.id) lo = Math.max(lo, o.pos + GAP); else hi = Math.min(hi, o.pos - GAP);
    }
    return [lo, hi];
  }

  private wait(c: Crane, cause: Cause, bay: number): void {
    c.state = 'wait'; c.cause = cause; c.waits[cause] += DT;
    const key = `${c.id}:${bay}:${cause}`;
    const r = this.waitRecs.get(key) ?? { crane: c.id, bay, cause, s: 0 };
    r.s += DT; this.waitRecs.set(key, r);
  }

  private tickCrane(c: Crane): void {
    if (c.state === 'away') {
      if (c.arriveAt && this.t >= c.arriveAt) {
        c.state = 'idle'; c.pos = N_BAYS + 1.5;
        this.say('STS3', c.queue.length ? `STS3 on the berth, east end. Heading for bay ${BAY_LABEL(c.queue[0])}.` : 'STS3 on the berth, east end. Where do you want me?', 'good', undefined, 2);
        if (this.gangs && !this.gangs[2]) this.say('STS3', 'STS3 here: no tractors in my gang. Give me some or I\'ll stand.', 'warn', undefined, 2);
      }
      return;
    }
    if (c.state !== 'wait' || c.cause !== 'blocked') c.blockedBy = -1;
    if (c.queue.length || c.work || c.state === 'down') c.busy += DT; // a gang with nothing queued is stood down
    if (c.state === 'down') {
      if (this.t >= c.downUntil) { c.state = 'idle'; this.say(c.name, `${c.name} fixed, back to work.`, 'good', undefined, c.id); }
      else { this.wait(c, 'down', this.nearest(c)); c.state = 'down'; return; }
    }
    // Drop finished bays from the queue.
    while (c.queue.length && this.remaining(c.queue[0]) === 0 && c.work?.bay !== c.queue[0]) c.queue.shift();
    if (c.work) { this.tickWork(c); return; }
    const bay = this.nearest(c);
    const [lo, hi] = this.limits(c);
    if (bay < 0) {
      // Nothing to do: get out of the way of a crane that wants this stretch of rail (even through another idle crane).
      c.state = 'idle'; c.cause = null;
      const to = Math.max(this.wantLo(c), Math.min(c.pos, this.wantHi(c)));
      if (Math.abs(to - c.pos) > 1e-6) this.gantry(c, to, lo, hi);
      return;
    }
    if (Math.abs(c.pos - bay) > 1e-6) {
      if (c.state !== 'gantry') c.timer = 0;
      const moved = this.gantry(c, bay, lo, hi);
      if (!moved) {
        const by = this.cranes.filter((o) => o !== c && o.state !== 'away' && (bay > c.pos ? o.id > c.id : o.id < c.id)).sort((a, b) => Math.abs(a.id - c.id) - Math.abs(b.id - c.id))[0];
        if (c.blockedBy < 0) c.blockedSince = this.t;
        c.blockedBy = by ? by.id : -1;
        this.wait(c, 'blocked', bay);
        // After three minutes, the driver says so (once per crane and bay): the split needs a decision.
        const k = `${c.id}:${bay}`;
        if (by && this.t - c.blockedSince >= 180 && !this.blockSaid.has(k) && by.state !== 'wait') {
          this.blockSaid.add(k);
          this.say(c.name, `${c.name} can't reach bay ${BAY_LABEL(bay)}: ${by.name} is ${by.work ? `working ${BAY_LABEL(by.work.bay)}` : 'in the way'}. Give the bay to ${by.name}, or another bay to me.`, 'warn', bay, c.id);
        }
        // Two cranes that each need the other's side can't sort it out themselves: say so once.
        const other = this.cranes.find((o) => o !== c && o.state === 'wait' && o.cause === 'blocked');
        if (other && !this.jamSaid) { this.jamSaid = true; this.say(c.name, `${c.name} and ${other.name} are in each other's way. Re-split the bays so they don't have to pass.`, 'bad', undefined, c.id); }
      }
      return;
    }
    if (c.state === 'gantry') { c.state = 'settle'; c.timer = SETTLE_S; }
    if (c.state === 'settle') { c.timer -= DT; if (c.timer > 0) return; c.state = 'idle'; }
    const tk = this.task(bay);
    if (!tk) return;
    const b = this.bays[bay];
    // STS1's apron is full of lashing cages: its next hatch cover has nowhere to go. The crane asks.
    const ab = this.apronBusy;
    if (ab && ab.crane === c.id && ab.until && this.t >= ab.until) { this.apronBusy = null; this.coverCall = null; this.say('Lashing', `Cages off ${c.name}'s apron.`, 'good', undefined, c.id); }
    else if (ab && ab.crane === c.id && tk.k === 'hatchOff' && !b.tasks.some((x) => x.k === 'extra' && x.what?.startsWith('cover'))) {
      if (!ab.until) {
        ab.until = this.t + ab.call; ab.said = this.t + 15 * 60;
        this.coverCall = { crane: c.id, bay, since: this.t };
        this.say(c.name, `${c.name} at bay ${BAY_LABEL(bay)}: the apron's full of lashing cages, nowhere for the hatch cover. Gang says about 15 minutes. Wait, or put it on another hatch?`, 'warn', bay, c.id);
      }
      this.wait(c, 'cover', bay); return; // until the cages go, or the player picks another hatch
    }
    if (tk.k === 'hatchOff' || tk.k === 'hatchOn' || tk.k === 'restow' || tk.k === 'extra') {
      c.work = { kind: tk.k, bay, tractor: -1 };
      c.timer = (tk.s ?? (tk.k === 'restow' ? RESTOW_S : HATCH_S)) * c.factor; c.state = 'work'; c.cause = null;
      return;
    }
    // A move needs a tractor under the crane: empty to discharge, laden with this bay's box to load.
    const tr = this.tractors.find((x) => x.state === 'atCrane' && x.bay === bay && x.kind === tk.k);
    if (!tr) {
      const late = tk.k === 'load' && b.late && !b.late.arrived && !b.late.dropped && tk === b.tasks[b.tasks.length - 1] && tk.n === 1;
      const slow = tk.k === 'load' && this.slowYard?.bays.includes(bay);
      this.wait(c, late ? 'late' : slow ? 'yard' : 'tractor', bay);
      return;
    }
    c.work = { kind: tk.k, bay, tractor: tr.id };
    c.timer = CYCLE_S * c.factor * this.rng.range(0.9, 1.15); c.state = 'work'; c.cause = null;
  }

  /** Move a crane toward `to` within its rail limits. False if it cannot move at all. */
  private gantry(c: Crane, to: number, lo: number, hi: number): boolean {
    const target = Math.max(lo, Math.min(hi, to));
    if (Math.abs(target - c.pos) < 1e-6) return false;
    c.state = 'gantry'; c.cause = null;
    const v = DT / GANTRY_S_PER_BAY;
    c.pos = target > c.pos ? Math.min(target, c.pos + v) : Math.max(target, c.pos - v);
    return true;
  }

  private tickWork(c: Crane): void {
    const w = c.work!;
    c.state = 'work';
    c.timer -= DT;
    const b = this.bays[w.bay];
    const tk = this.task(w.bay);
    if (c.timer > 0) return;
    if (tk) tk.n--;
    if (w.kind === 'hatchOff') b.hatch = 'off';
    if (w.kind === 'hatchOn') b.hatch = 'on';
    if (w.kind === 'restow') this.restowsPaid++;
    if (w.kind === 'dis' || w.kind === 'load') {
      b.done++; c.moves++; this.moveLog.push({ t: this.t, crane: c.id });
      const tr = this.tractors[w.tractor];
      if (w.kind === 'dis') { tr.laden = true; this.leg(tr, 'toYard', travel(w.bay)); }
      else { tr.laden = false; this.leg(tr, 'toYard', travel(w.bay)); }
    }
    c.work = null; c.state = 'idle';
  }

  private leg(tr: Tractor, state: Tractor['state'], dur: number): void {
    const x = this.tractorX(tr);
    tr.state = state; tr.timer = 0; tr.dur = dur;
    tr.x0 = x; tr.x1 = state === 'toCrane' ? tr.bay : state === 'toYard' ? YARD_X : x;
  }

  /** The crane fed first now: your pick, else the auto rule's, else none. */
  fedId(): number {
    const m = this.cranes.find((c) => c.feedFirst);
    if (m) return m.id;
    return this.autoLong && !this.gangs ? this.autoFed : -1;
  }
  /** Auto rule: once a minute, feed the long crane first. Switch only when another crane would finish 3+ min later. */
  private tickAutoFeed(): void {
    if (!this.autoLong || this.gangs || this.t - this.autoAt < 60) return;
    this.autoAt = this.t;
    const ok = (c: Crane) => c.state !== 'away' && c.state !== 'down' && c.queue.length > 0;
    const cand = this.cranes.filter(ok);
    if (!cand.length) { this.autoFed = -1; return; }
    const f = new Map(cand.map((c) => [c.id, this.forecast(c)] as const));
    const long = cand.reduce((a, c) => (f.get(c.id)! > f.get(a.id)! ? c : a));
    const cur = this.cranes[this.autoFed];
    if (!cur || !ok(cur) || f.get(long.id)! > f.get(cur.id)! + 180) {
      if (this.autoFed !== long.id && this.t > START) this.say('Dispatch', `Feeding ${long.name} first: it's the long crane now.`, 'info', undefined, long.id);
      this.autoFed = long.id;
    }
  }

  /**
   * The dispatcher (imperfect on purpose): a free tractor goes to the working crane with the
   * fewest tractors against an even share. It does not know that a far bay needs more tractors, or that a
   * crane is about to stop. "Feed first" gives one crane a bigger share.
   */
  private dispatch(): void {
    if (this.cranes.some((c) => c.state === 'wait' && c.cause === 'tractor')) this.idleStarved += this.tractors.filter((t) => t.state === 'free').length * DT;
    if (this.gangs) { this.dispatchGangs(); return; }
    const working = this.cranes.filter((c) => (c.state !== 'away' && c.state !== 'down') && c.queue.length);
    if (!working.length) return;
    const fed = this.fedId();
    for (const tr of this.tractors) {
      if (tr.state !== 'free') continue;
      let best: { c: Crane; share: number; need: { kind: 'dis' | 'load'; want: number }; bay: number } | null = null;
      for (const c of working) {
        const bay = c.queue[0];
        const need = this.tractorNeed(bay);
        if (!need || need.want <= 0) continue;
        const mine = this.tractors.filter((x) => x.state !== 'free' && this.cranes.find((o) => o.queue[0] === x.bay) === c).length;
        const share = mine / ((this.nTractors / working.length) * (c.id === fed ? 1.6 : 1));
        if (!best || share < best.share - 1e-9 || (Math.abs(share - best.share) < 1e-9 && bay < best.bay)) best = { c, share, need, bay };
      }
      if (!best) return;
      tr.bay = best.bay; tr.kind = best.need.kind; tr.laden = false;
      if (tr.kind === 'load') this.leg(tr, 'yardPick', YARD_S + (this.slowYard?.bays.includes(tr.bay) ? SLOW_YARD_S : 0) + this.rng.range(0, 40));
      else this.leg(tr, 'toCrane', travel(tr.bay));
    }
  }

  /** Gangs: make each gang's size match what's wanted. Free tractors move first; busy ones finish their trip. */
  private rebalance(): void {
    const g = this.gangs; if (!g) return;
    const n = (c: number) => this.tractors.filter((t) => t.gang === c).length;
    for (const c of this.cranes) while (n(c.id) > g[c.id]) {
      const t = this.tractors.filter((x) => x.gang === c.id).sort((a, b) => Number(b.state === 'free') - Number(a.state === 'free'))[0];
      t.gang = -1;
    }
    for (const c of this.cranes) while (n(c.id) < g[c.id]) {
      const t = this.tractors.filter((x) => x.gang === -1).sort((a, b) => Number(b.state === 'free') - Number(a.state === 'free'))[0];
      if (!t) break;
      t.gang = c.id;
    }
  }
  /** Gangs: a free tractor goes to its own crane's bay, or waits in the yard (a spare, or its crane can't use it). */
  private dispatchGangs(): void {
    this.rebalance(); // spares back from a trip join a gang that's short
    for (const tr of this.tractors) {
      if (tr.state !== 'free' || tr.gang < 0) continue;
      const c = this.cranes[tr.gang];
      if (c.state === 'away' || c.state === 'down' || !c.queue.length) continue;
      const bay = c.queue[0], need = this.tractorNeed(bay);
      if (!need || need.want <= 0) continue;
      tr.bay = bay; tr.kind = need.kind; tr.laden = false;
      if (tr.kind === 'load') this.leg(tr, 'yardPick', YARD_S + (this.slowYard?.bays.includes(tr.bay) ? SLOW_YARD_S : 0) + this.rng.range(0, 40));
      else this.leg(tr, 'toCrane', travel(tr.bay));
    }
  }

  /** Is any crane working, or heading for, this bay right now? */
  private worked(bay: number): boolean { return this.cranes.some((c) => c.state !== 'away' && (c.queue[0] === bay || c.work?.bay === bay)); }

  private tickTractor(tr: Tractor): void {
    // Sent to a bay that no crane is working any more (the bay was moved down a queue): back to the yard.
    // A laden one takes its box back to the stack: a wasted trip, counted for the debrief.
    if ((tr.state === 'toCrane' || tr.state === 'atCrane' || tr.state === 'yardPick') && !this.worked(tr.bay) && !this.cranes.some((c) => c.work?.tractor === tr.id)) {
      this.wasted++;
      if (tr.state === 'yardPick') { tr.state = 'free'; tr.bay = -1; return; }
      const back = tr.state === 'atCrane' ? travel(tr.bay) : tr.timer;
      this.leg(tr, 'toYard', back);
      return;
    }
    if (tr.state === 'free' || tr.state === 'atCrane') {
      // An empty tractor whose bay has no discharges left (other tractors took them) goes back.
      if (tr.state === 'atCrane' && tr.kind === 'dis' && !tr.laden && !this.cranes.some((c) => c.work?.tractor === tr.id)) {
        const first = this.bays[tr.bay].tasks.find((x) => x.n > 0 && (x.k === 'dis' || x.k === 'load'));
        if (!first || first.k !== 'dis') this.leg(tr, 'toYard', travel(tr.bay));
      }
      return;
    }
    tr.timer += DT;
    if (tr.timer < tr.dur) return;
    switch (tr.state) {
      case 'yardPick': tr.laden = true; this.leg(tr, 'toCrane', travel(tr.bay)); break;
      case 'toCrane': tr.state = 'atCrane'; tr.timer = 0; tr.dur = 0; break;
      case 'toYard': this.leg(tr, tr.laden ? 'yardDrop' : 'free', tr.laden ? YARD_S : 0); if (!tr.laden) { tr.bay = -1; } break;
      case 'yardDrop': tr.laden = false; tr.bay = -1; tr.state = 'free'; break;
    }
  }

  /** Tractor position for drawing: x in bay units (yard at -1.6), and whether it's on the way out or back. */
  tractorX(tr: Tractor): number {
    if (tr.state === 'free' || tr.state === 'yardPick' || tr.state === 'yardDrop') return YARD_X;
    if (tr.state === 'atCrane') return tr.bay;
    const f = Math.min(1, tr.timer / Math.max(1, tr.dur));
    return tr.x0 + (tr.x1 - tr.x0) * f;
  }

  /** Forecast per crane at the current pace: when each queued bay starts and ends (gantry moves included). */
  /**
   * Forecast for every crane together: a bay that would bring two cranes closer than GAP bays (or make them pass)
   * while the other is still working its bay waits for it. The wait and the crane it waits for are on the chip.
   */
  plans(extra?: Record<number, number>): PlanItem[][] {
    const P: PlanItem[][] = this.cranes.map((c) => this.planAlone(c, extra));
    for (let pass = 0; pass < 8; pass++) {
      let moved = false;
      for (const a of this.cranes) for (const b of this.cranes) {
        if (a.id >= b.id) continue; // a is west of b on the rail
        for (const x of P[a.id]) for (const y of P[b.id]) {
          if (y.bay - x.bay >= GAP) continue;
          if (x.start >= y.end - 1 || y.start >= x.end - 1) continue; // not at the same time
          // The one that would start later waits until the other's bay is done.
          const [late, early, lc] = y.start >= x.start ? [y, x, b] : [x, y, a];
          const d = early.end - late.start;
          if (d <= 1) continue;
          const list = P[lc.id], i = list.indexOf(late);
          for (let k = i; k < list.length; k++) { list[k].start += d; list[k].end += d; }
          late.wait = (late.wait ?? 0) + d; late.clash = { crane: (lc === a ? b : a).id, bay: early.bay };
          moved = true;
        }
      }
      if (!moved) break;
    }
    return P;
  }
  plan(c: Crane, extra?: Record<number, number>): PlanItem[] { return this.plans(extra)[c.id]; }
  /** One crane's forecast, ignoring the others. */
  private planAlone(c: Crane, extra?: Record<number, number>): PlanItem[] {
    const away = c.state === 'away';
    if (away && !this.sts3Called) return [];
    // From when the crane is free: now, when it arrives, or when the engineer said it would be fixed.
    let t = away ? Math.max(this.t, c.arriveAt) : c.state === 'down' ? Math.max(this.t + 60, c.downGuess) : this.t + (c.work ? Math.max(0, c.timer) : 0);
    let pos = away ? N_BAYS + 1.5 : c.pos;
    const out: PlanItem[] = [];
    for (const [k, bay] of c.queue.entries()) {
      // The bay the crane is at now starts now (its forecast end moves, its start doesn't).
      const start = k === 0 && !away && c.state !== 'down' && Math.abs(c.pos - bay) < 0.01 ? this.t : t;
      t += Math.abs(bay - pos) * GANTRY_S_PER_BAY + (Math.abs(bay - pos) > 0.01 ? SETTLE_S : 0); pos = bay;
      t += this.bayTime(bay, c) + (extra?.[bay] ?? 0);
      // A crane waiting for the apron: the forecast includes the gang's guess.
      if (k === 0 && c.state === 'wait' && c.cause === 'cover' && this.apronBusy?.said && !extra) t += Math.max(0, this.apronBusy.said - this.t);
      out.push({ bay, start, end: t });
    }
    return out;
  }
  /** Forecast finish for a crane. */
  forecast(c: Crane, extra?: Record<number, number>): number { const p = this.plan(c, extra); return p.length ? p[p.length - 1].end : this.t; }

  /** The hatch-cover call's options, each with the seconds it adds to which bays (for the lane preview). */
  coverOptions(): { to: number; label: string; cost: Record<number, number>; blocked?: string }[] {
    const k = this.coverCall; if (!k) return [];
    const wait = Math.max(60, (this.apronBusy?.said ?? this.t) - this.t);
    const out: { to: number; label: string; cost: Record<number, number>; blocked?: string }[] = [{ to: -1, label: 'Wait for the apron', cost: { [k.bay]: wait } }];
    for (const j of [k.bay - 1, k.bay + 1]) {
      const b = this.bays[j];
      if (!b || b.hatch !== 'on') continue; // nothing to land on: no hold, or its hatch is open
      // The crane must gantry over bay j (twice). A neighbour crane closer than GAP bays to j blocks the trip.
      const near = this.cranes.find((o) => o.id !== k.crane && o.state !== 'away' && Math.abs(o.pos - j) < GAP);
      const busy = this.remaining(j) > 0 && b.tasks.some((x) => x.k === 'hatchOff' && x.n > 0);
      out.push({ to: j, label: `On bay ${BAY_LABEL(j)}'s hatch`, cost: { [k.bay]: COVER_GANTRY_S, ...(busy ? { [j]: 2 * HATCH_S } : {}) },
        ...(near ? { blocked: `${near.name} is ${near.work ? `working ${BAY_LABEL(near.work.bay)}` : `at ${BAY_LABEL(Math.round(near.pos))}`}, too close` } : {}) });
    }
    return out;
  }
  /** The restow request's options and their cost in seconds to the bay. */
  restowOptions(bay: number): { route: 'board' | 'quay'; cost: Record<number, number> }[] {
    const n = this.bays[bay].restow?.n ?? 0;
    return [{ route: 'board', cost: { [bay]: n * RESTOW_BOARD_S } }, { route: 'quay', cost: { [bay]: n * RESTOW_S } }];
  }
  /** When a crane can start work: now, or when it arrives / is fixed (as far as the player knows). */
  freeAt(c: Crane): number { return c.state === 'away' ? (this.sts3Called ? c.arriveAt : Math.max(this.t, START + 90 * 60) + 30 * 60) : c.state === 'down' ? Math.max(this.t + 60, c.downGuess) : this.t; }
  /** Rough time a crane needs for what's left in a bay (with the tractor supply it can expect). */
  bayTime(bay: number, c: Crane): number {
    let s = 0;
    for (const x of this.bays[bay].tasks) {
      if (x.n <= 0) continue;
      if (x.k === 'dis' || x.k === 'load') s += x.n * CYCLE_S * c.factor * this.feedPenalty(bay, c);
      else s += x.n * (x.s ?? (x.k === 'restow' ? RESTOW_S : HATCH_S)) * c.factor;
    }
    return s;
  }
  /** Far bays get fewer tractors than they need under the even split: the crane slows (rough, for the forecast). */
  private feedPenalty(bay: number, c: Crane): number {
    const wk = this.cranes.filter((c) => c.state !== 'away' && c.queue.length), fed = this.fedId();
    const sumW = Math.max(1, wk.reduce((a, o) => a + (o.id === fed ? 1.6 : 1), 0));
    const share = this.gangs ? Math.max(0.5, this.gangs[c.id]) : (this.nTractors * (c.id === fed ? 1.6 : 1)) / sumW;
    const need = (2 * travel(bay) + YARD_S + 40) / CYCLE_S;
    return Math.max(1, need / share);
  }

  shipForecast(extra?: Record<number, number>): number { return Math.max(...this.cranes.map((c) => this.forecast(c, extra))); }
  /** Moves per hour over the last `win` seconds: the whole berth, or one crane (gross crane rate). */
  rate(crane = -1, win = 1800): number {
    const from = Math.max(START, this.t - win), span = Math.max(600, this.t - from);
    return Math.round((this.moveLog.filter((m) => m.t >= from && (crane < 0 || m.crane === crane)).length * 3600) / span);
  }
  /** Crane intensity: crane-hours of work left over the long crane's hours left (how many cranes the rest really keeps busy). */
  intensity(): number {
    const end = this.shipForecast(), left = end - this.t;
    if (left < 60) return 0;
    return Math.round((this.cranes.reduce((a, c) => a + Math.max(0, this.forecast(c) - Math.max(this.t, this.freeAt(c))), 0) / left) * 10) / 10;
  }
  movesLeft(): number { return this.bays.reduce((a, b) => a + b.tasks.filter((x) => x.k === 'dis' || x.k === 'load').reduce((q, x) => q + x.n, 0), 0); }
  /** The crane that finishes last: it sets when the ship can sail (the "long crane"). */
  longCrane(extra?: Record<number, number>): Crane { return this.cranes.reduce((a, c) => (this.forecast(c, extra) > this.forecast(a, extra) ? c : a)); }

  private finish(): void {
    this.done = true; this.sailed = this.t;
    const late = this.t - WINDOW_END;
    this.say('Planner', this.bays.every((b) => this.remaining(b.i) === 0)
      ? `Last box on board at ${clock(this.t)}. ${late > 0 ? `${Math.round(late / 60)} min past the window.` : `${Math.round(-late / 60)} min inside the window.`}`
      : 'Out of time: the night ended before the ship was finished.', late > 0 ? 'bad' : 'good');
  }

  // ---------------------------------------------------------------- debrief
  score(): Score {
    const late = Math.round((this.sailed - WINDOW_END) / 60);
    const waits = [...this.waitRecs.values()].filter((w) => w.cause !== 'down');
    const waitMin = Math.round(waits.reduce((a, w) => a + w.s, 0) / 60);
    const gangH = this.cranes.reduce((a, c) => a + c.busy, 0) / 3600;
    // Every restow request counts (the night's own, plus any summoned from the dev menu).
    const asks = this.bays.map((b) => b.restow).filter((r): r is NonNullable<typeof r> => !!r);
    const restows = { done: asks.filter((r) => r.state === 'accepted').length, declined: asks.filter((r) => r.state === 'declined').length, missed: asks.filter((r) => r.state !== 'accepted' && r.state !== 'declined').length };
    const restowAns = asks.find((r) => r.state !== 'accepted') ?? asks[0];
    const lineMood = !asks.length ? 0 : restows.done === asks.length ? 1 : -1;
    const grade = (x: number, a: number, b: number, cc: number) => (x <= a ? 'A' : x <= b ? 'B' : x <= cc ? 'C' : 'D');
    const g = {
      schedule: grade(late, 0, 20, 45),
      cost: grade(gangH, 15, 16, 17),
      customers: this.shortShipped === 0 && lineMood >= 0 ? ((lineMood > 0 || !asks.length) && !this.rolled ? 'A' : 'B') : this.shortShipped === 0 || lineMood > 0 ? 'C' : 'D',
    };
    const pts = { A: 4, B: 3, C: 2, D: 1 } as const;
    // Schedule points slide with the minutes late (a letter alone would rate 50 and 100 min late the same).
    const schedPts = Math.max(0.25, Math.min(4, 4 - Math.max(0, late) / 20));
    const total = Math.round(((schedPts * 4 + pts[g.cost as 'A'] + pts[g.customers as 'A'] * 2) / 28) * 1000);
    const losses = [...this.waitRecs.values()].sort((a, b) => b.s - a.s).slice(0, 4);
    return { late, waitMin, gangH, shortShipped: this.shortShipped, restow: restowAns?.state ?? null, restows, rolled: this.rolled, grades: g, total, losses };
  }
}
export interface PlanItem { bay: number; start: number; end: number; /** seconds it waits for another crane, and which */ wait?: number; clash?: { crane: number; bay: number } }
export interface Score {
  late: number; waitMin: number; gangH: number; shortShipped: number; restow: string | null; restows: { done: number; declined: number; missed: number }; rolled: number;
  grades: { schedule: string; cost: string; customers: string }; total: number; losses: WaitRec[];
}

export const clock = (t: number) => `${String(Math.floor(t / 3600) % 24).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
