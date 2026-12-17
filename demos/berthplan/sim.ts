/**
 * Berth planner demo (branch preview only). Its own tiny model: nothing shared with src/.
 *
 * A week at Coldharbour: two berths, five quay cranes shared between them, a dozen ship calls. Each liner service has a
 * weekly berth window agreed with the line. Ships' ETAs move as the week goes on. You plan which berth each ship takes,
 * when it may berth at the earliest, and how many cranes it gets; the chart shows the knock-on of every change.
 * Deterministic from a seed: time moves in 15-min steps; a command log replays a week.
 *
 * Realism tags: see REALISM; numbers marked INVENTED are tuning, not facts.
 */

export const STEP = 15; // minutes per step
export const WEEK = 7 * 24 * 60; // minutes, Monday 00:00 to Sunday 24:00
export const HARD_END = WEEK + 2 * 24 * 60;
export const CRANES = 5;
const RATE = 26; // INVENTED within the domain doc's 25–35 gross moves/h: moves per crane-hour
const MOOR = 60, UNMOOR = 60; // INVENTED: minutes to moor before work and to sail after the last box
const WINDOW_LEN = 4 * 60; // INVENTED: a ship arriving up to 4 h after its window opens is "in its window"
export const BERTHS = [
  { name: 'B1', len: 400, depth: 15.0 },
  { name: 'B2', len: 260, depth: 12.0 },
];

export const REALISM = [
  ['REAL', 'Liner services call on a fixed day each week, in a berth window agreed with the terminal (02_DOMAIN_REFERENCE: proforma schedule).'],
  ['REAL', 'The berth planner allocates the berth, the time and the number of cranes for each ship; cranes on one quay are shared between berths.'],
  ['REAL', 'A ship\'s length and draught limit the berths it can use; ships that cannot berth wait at anchor.'],
  ['REAL', 'ETAs change as a ship approaches; the plan is redone as they do. Berth schedule reliability (% berthed within window) is a standard measure.'],
  ['REAL', 'Quay crane gross rates are commonly quoted around 25–35 moves per hour (domain doc); more cranes on a ship finish it sooner, up to what its length allows.'],
  ['SIMPLIFIED', 'Two fixed berths (no continuous quay positions); cranes move between berths instantly; mooring and sailing take 1 h each; no tides or pilots.'],
  ['SIMPLIFIED', 'A berth serves its ships in plan order; a ship waits at anchor until its turn, even if the berth is free and the next ship is late.'],
  ['INVENTED', 'Ships, lines, moves, the 4 h window, 26 moves per crane-hour, the promised productivity per ship size, ETA error, the score.'],
] as const;

class Rng {
  s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  int(a: number, b: number): number { return Math.floor(this.range(a, b + 1)); }
}

export type Phase = 'sea' | 'anchor' | 'moor' | 'work' | 'sail' | 'gone';
export interface Ship {
  id: number; name: string; line: string; loa: number; draught: number; moves: number;
  /** window opens (minutes from Monday 00:00) */ window: number;
  /** true arrival (hidden from the player) */ arrive: number;
  /** ETA the player sees */ eta: number;
  maxCranes: number; prod: number; /** promised berth productivity, moves/h */ promise: number;
  // plan
  berth: number; cranes: number; earliest: number;
  // state
  phase: Phase; done: number; tArrive: number; tBerth: number; tWork: number; tLast: number; tGone: number; until: number;
  craneNow: number; adhoc: boolean;
}
export interface Radio { t: number; who: string; text: string; tone: 'info' | 'warn' | 'bad' | 'ok' }
export interface Call { id: string; t: number; title: string; text: string; ship: number; options: { id: string; label: string; hint: string }[]; weighty: boolean; answered: string | null }
export type Cmd =
  | { c: 'plan'; ship: number; berth?: number; cranes?: number; earliest?: number }
  | { c: 'answer'; call: string; option: string };

/** The week's proforma: name, line, LOA m, draught m, moves, window (day, hour). INVENTED. */
const PROFORMA: [string, string, number, number, number, number, number][] = [
  ['Northline Arno', 'Northline', 366, 14.5, 2300, 0, 4],
  ['Skua', 'Baltic Feeders', 170, 9.0, 450, 0, 12],
  ['Kestrel Bay', 'Kestrel', 300, 13.0, 1700, 1, 2],
  ['Fenwick Star', 'Fenwick', 230, 11.0, 900, 1, 14],
  ['Skerry Tern', 'Skerry', 180, 9.5, 520, 2, 6],
  ['Corran Express', 'Corran', 255, 12.2, 1250, 2, 20],
  ['Northline Ebro', 'Northline', 366, 14.5, 2200, 3, 10],
  ['Puffin', 'Baltic Feeders', 150, 8.0, 380, 3, 20],
  ['Atlas Meridian', 'Atlas', 335, 14.0, 2000, 4, 16],
  ['Gannet Trader', 'Skerry', 200, 10.0, 700, 5, 4],
  ['Fenwick Moon', 'Fenwick', 230, 11.0, 950, 5, 20],
  ['Skua', 'Baltic Feeders', 170, 9.0, 450, 6, 12],
];
export const maxCranesFor = (loa: number) => loa < 200 ? 2 : loa < 300 ? 3 : 4;
const promiseFor = (loa: number) => loa < 200 ? 40 : loa < 300 ? 60 : 85; // INVENTED berth moves/h promised
export const fits = (s: { loa: number; draught: number }, b: number) => s.loa <= BERTHS[b].len && s.draught <= BERTHS[b].depth - 0.5;

export class BerthSim {
  readonly seed: number;
  rng: Rng;
  t = 0;
  ships: Ship[] = [];
  pool = CRANES;
  poolUntil = -1;
  radio: Radio[] = [];
  calls: Call[] = [];
  log: { t: number; cmd: Cmd }[] = [];
  decisions: { t: number; text: string }[] = [];
  done = false;
  bonus = 0;
  /** cranes in use and cranes wanted, each step (for the crane strip) */
  hist: { t: number; use: number; want: number; pool: number }[] = [];
  private ev: { weather: number; weatherShip: number; weatherH: number; early: number; earlyShip: number; fault: number; faultH: number; adhoc: number; ask: number; askShip: number };
  /** per-ship ETA error seeds (fixed per ship so ETA updates are smooth and replayable) */
  private etaErr: number[] = [];

  constructor(seed: number) {
    this.seed = seed;
    this.rng = new Rng(seed * 104729 + 7);
    const r = this.rng;
    PROFORMA.forEach(([name, line, loa, draught, moves, day, hour]) => this.addShip(name, line, loa, draught, Math.round(moves * r.range(0.9, 1.1)), (day * 24 + hour) * 60, false));
    this.ev = {
      weather: r.int(1, 3) * 24 * 60 + r.int(0, 23) * 60, weatherShip: -1, weatherH: r.int(10, 18),
      early: r.int(2, 4) * 24 * 60, earlyShip: -1,
      fault: r.int(2, 5) * 24 * 60 + r.int(0, 23) * 60, faultH: r.int(8, 14),
      adhoc: (1 * 24 + r.int(8, 16)) * 60, ask: (2 * 24 + r.int(0, 12)) * 60, askShip: 6,
    };
    // The weather hits a ship that is still a day or more out when it strikes; another ship turns up early.
    const later = this.ships.filter((s) => s.arrive > this.ev.weather + 24 * 60);
    this.ev.weatherShip = later.length ? later[r.int(0, later.length - 1)].id : -1;
    const earlyC = this.ships.filter((s) => s.arrive > this.ev.early + 24 * 60 && s.id !== this.ev.weatherShip && s.id !== this.ev.askShip);
    this.ev.earlyShip = earlyC.length ? earlyC[r.int(0, earlyC.length - 1)].id : -1;
    this.say('Planner', 'The week\'s plan is up: every ship to the first berth it fits, as many cranes as it can take, berthed in order of arrival.', 'info');
  }

  private addShip(name: string, line: string, loa: number, draught: number, moves: number, window: number, adhoc: boolean): Ship {
    const r = this.rng;
    const id = this.ships.length;
    const arrive = Math.max(0, window + Math.round(r.range(-3, 8)) * 60); // INVENTED: most ships a little late, some early
    const berth = fits({ loa, draught }, 1) ? 1 : 0;
    const s: Ship = { id, name, line, loa, draught, moves, window, arrive, eta: window, maxCranes: maxCranesFor(loa), prod: r.range(0.88, 1.08), promise: promiseFor(loa),
      berth, cranes: maxCranesFor(loa), earliest: -1, phase: 'sea', done: 0, tArrive: -1, tBerth: -1, tWork: -1, tLast: -1, tGone: -1, until: 0, craneNow: 0, adhoc };
    this.ships.push(s);
    this.etaErr.push(r.range(-1, 1));
    this.updateEta(s);
    return s;
  }

  /** The ETA the player sees: the true arrival plus an error that shrinks as the ship gets closer (INVENTED sizes). */
  private updateEta(s: Ship): void {
    if (s.phase !== 'sea') return;
    const out = Math.max(0, s.arrive - this.t);
    if (out > 4 * 24 * 60) { s.eta = s.window; return; } // more than 4 days out: the proforma is all we have
    const err = this.etaErr[s.id] * Math.min(10 * 60, out * 0.12);
    s.eta = Math.max(this.t + STEP, Math.round((s.arrive + err) / STEP) * STEP);
  }

  say(who: string, text: string, tone: Radio['tone']): void { this.radio.push({ t: this.t, who, text, tone }); if (this.radio.length > 200) this.radio.shift(); }
  private ask(c: Omit<Call, 't' | 'answered'>): void { this.calls.push({ ...c, id: `${c.id}:${this.calls.length}`, t: this.t, answered: null }); }

  // ---------------------------------------------------------------- commands
  command(cmd: Cmd): string | null { const e = this.apply(cmd); if (!e) this.log.push({ t: this.t, cmd }); return e; }
  private apply(cmd: Cmd): string | null {
    if (cmd.c === 'plan') {
      const s = this.ships[cmd.ship];
      if (!s) return 'no such ship';
      if (cmd.berth !== undefined && cmd.berth !== s.berth) {
        if (s.phase !== 'sea' && s.phase !== 'anchor') return `${s.name} is already alongside`;
        if (!fits(s, cmd.berth)) return `${s.name} doesn't fit ${BERTHS[cmd.berth].name} (${s.loa} m, draught ${s.draught} m; ${BERTHS[cmd.berth].name} is ${BERTHS[cmd.berth].len} m, ${BERTHS[cmd.berth].depth} m deep)`;
      }
      if (cmd.cranes !== undefined && (cmd.cranes < 1 || cmd.cranes > s.maxCranes)) return `${s.name} can take 1 to ${s.maxCranes} cranes`;
      if (cmd.earliest !== undefined && cmd.earliest >= 0 && s.phase !== 'sea' && s.phase !== 'anchor') return `${s.name} is already alongside`;
      const bits: string[] = [];
      if (cmd.berth !== undefined && cmd.berth !== s.berth) { s.berth = cmd.berth; bits.push(`to ${BERTHS[s.berth].name}`); }
      if (cmd.cranes !== undefined && cmd.cranes !== s.cranes) { s.cranes = cmd.cranes; bits.push(`${s.cranes} cranes`); }
      if (cmd.earliest !== undefined && cmd.earliest !== s.earliest) { s.earliest = cmd.earliest; bits.push(s.earliest < 0 ? 'berth on arrival' : `not before ${dayClock(s.earliest)}`); }
      if (bits.length) this.decisions.push({ t: this.t, text: `${s.name}: ${bits.join(', ')}` });
      return null;
    }
    const call = this.calls.find((c) => c.id === cmd.call);
    if (!call || call.answered) return 'that call has gone';
    if (!call.options.some((o) => o.id === cmd.option)) return 'no such answer';
    call.answered = cmd.option;
    this.onAnswer(call, cmd.option);
    return null;
  }
  private onAnswer(c: Call, opt: string): void {
    const base = c.id.split(':')[0];
    if (base === 'adhoc' && opt === 'yes') {
      const s = this.addShip('Merlin (extra call)', 'Atlas', 210, 10.5, Math.round(650 * this.rng.range(0.9, 1.1)), (4 * 24 + 6) * 60, true);
      this.bonus += 60;
      this.decisions.push({ t: this.t, text: 'Accepted Atlas\'s extra call: Merlin, Fri 06:00' });
      this.say('Atlas', `Thanks. ${s.name}'s window is Fri 06:00.`, 'ok');
    }
    if (base === 'adhoc' && opt === 'no') this.decisions.push({ t: this.t, text: 'Refused Atlas\'s extra call' });
    if (base === 'ask' && opt === 'yes') {
      const s = this.ships[c.ship];
      s.window -= 8 * 60; s.arrive = Math.max(this.t + 6 * 60, s.arrive - 8 * 60); this.updateEta(s);
      this.bonus += 40;
      this.decisions.push({ t: this.t, text: `${s.name} brought forward 8 h` });
      this.say(s.line, `${s.name} will come 8 h early: new window ${dayClock(s.window)}.`, 'ok');
    }
    if (base === 'ask' && opt === 'no') this.decisions.push({ t: this.t, text: `Kept ${this.ships[c.ship].name}'s window` });
    if (base === 'fault' && opt.startsWith('s')) {
      const s = this.ships[Number(opt.slice(1))];
      if (s.cranes > 1) { s.cranes--; this.decisions.push({ t: this.t, text: `${s.name} gives up a crane for the fault` }); }
    }
  }

  // ---------------------------------------------------------------- the step (also used by the forecast, on a copy)
  step(quiet = false): void {
    if (this.done) return;
    this.t += STEP;
    if (!quiet) this.events();
    if (this.poolUntil >= 0 && this.t >= this.poolUntil) { this.pool = CRANES; this.poolUntil = -1; if (!quiet) this.say('Engineers', 'Crane fault fixed: five cranes again.', 'ok'); }
    for (const s of this.ships) {
      if (!quiet) this.updateEta(s);
      if (s.phase === 'sea' && this.t >= s.arrive) { s.phase = 'anchor'; s.tArrive = this.t; if (!quiet) this.say(s.name, `Arrived${this.inWindow(s) ? '' : ', outside its window'}.`, this.inWindow(s) ? 'info' : 'warn'); }
      if (s.phase === 'moor' && this.t >= s.until) { s.phase = 'work'; s.tWork = this.t; }
      if (s.phase === 'sail' && this.t >= s.until) { s.phase = 'gone'; s.tGone = this.t; }
    }
    // Berths take the next ship in their plan order once it is here and its earliest time has come.
    for (let b = 0; b < BERTHS.length; b++) {
      if (this.ships.some((s) => s.berth === b && (s.phase === 'moor' || s.phase === 'work' || s.phase === 'sail'))) continue;
      const next = this.order(b)[0];
      if (next && next.phase === 'anchor' && this.t >= Math.max(0, next.earliest)) {
        next.phase = 'moor'; next.tBerth = this.t; next.until = this.t + MOOR;
        if (!quiet) this.say(BERTHS[b].name, `${next.name} berthing${next.tBerth - next.tArrive > 60 ? ` after ${hrs(next.tBerth - next.tArrive)} at anchor` : ''}.`, 'info');
      }
    }
    // Cranes: working ships in the order they started work get what they asked for, while cranes last.
    let free = this.pool;
    const working = this.ships.filter((s) => s.phase === 'work').sort((a, b) => a.tWork - b.tWork || a.id - b.id);
    for (const s of working) {
      s.craneNow = Math.min(s.cranes, s.maxCranes, free); free -= s.craneNow;
      s.done += s.craneNow * RATE * s.prod * STEP / 60;
      if (s.done >= s.moves) { s.done = s.moves; s.phase = 'sail'; s.tLast = this.t; s.until = this.t + UNMOOR; s.craneNow = 0; if (!quiet) this.say(s.name, `Last box. Sailing ${dayClock(s.until)}${this.lateBy(s) > 0 ? `, ${hrs(this.lateBy(s))} later than promised` : ''}.`, this.lateBy(s) > 0 ? 'warn' : 'ok'); }
    }
    for (const s of this.ships) if (s.phase !== 'work') s.craneNow = 0;
    this.hist.push({ t: this.t, use: this.pool - free, want: working.reduce((a, s) => a + Math.min(s.cranes, s.maxCranes), 0), pool: this.pool });
    if (this.ships.every((s) => s.phase === 'gone') || this.t >= HARD_END) this.done = true;
  }
  /** The ships planned for a berth and not yet alongside, in the order it will take them. */
  order(b: number): Ship[] {
    return this.ships.filter((s) => s.berth === b && (s.phase === 'sea' || s.phase === 'anchor'))
      .sort((p, q) => this.key(p) - this.key(q) || p.window - q.window || p.id - q.id);
  }
  private key(s: Ship): number { return Math.max(s.earliest, s.phase === 'anchor' ? s.tArrive : s.eta); }
  inWindow(s: Ship): boolean { const a = s.tArrive >= 0 ? s.tArrive : s.eta; return a <= s.window + WINDOW_LEN; }
  /** When the line was promised the ship would sail: berth on arrival (or window open, if early), then the promised productivity. */
  promised(s: Ship): number { const a = s.tArrive >= 0 ? s.tArrive : s.eta; return Math.max(a, s.window) + MOOR + Math.round(s.moves / s.promise * 60) + UNMOOR; }
  lateBy(s: Ship): number { const g = s.tGone >= 0 ? s.tGone : s.until; return Math.max(0, g - this.promised(s)); }
  /** Hours waiting at anchor that are the terminal's fault: the ship came in its window and waited past window open. */
  waitFault(s: Ship, berth = s.tBerth): number {
    if (s.tArrive < 0 && berth < 0) return 0;
    const a = s.tArrive >= 0 ? s.tArrive : s.eta;
    if (a > s.window + WINDOW_LEN) return 0;
    return Math.max(0, berth - Math.max(a, s.window));
  }

  // ---------------------------------------------------------------- forecast: play the rest of the week on a copy, ETAs as truth
  forecast(override?: { ship: number; berth: number; earliest: number; cranes: number }): { ships: Ship[]; hist: BerthSim['hist'] } {
    const f = Object.create(BerthSim.prototype) as BerthSim;
    Object.assign(f, { ...this, ships: this.ships.map((s) => ({ ...s, arrive: s.phase === 'sea' ? s.eta : s.arrive })), radio: [], calls: [], log: [], decisions: [], hist: [], done: false });
    if (override) Object.assign(f.ships[override.ship], { berth: override.berth, earliest: override.earliest, cranes: override.cranes });
    while (!f.done) f.step(true);
    return { ships: f.ships, hist: f.hist };
  }

  // ---------------------------------------------------------------- scheduled events
  private events(): void {
    const e = this.ev, t = this.t;
    if (t === e.weather && e.weatherShip >= 0) {
      const s = this.ships[e.weatherShip];
      if (s.phase === 'sea') { s.arrive += e.weatherH * 60; this.etaErr[s.id] *= 0.5; this.say(s.name, `Gale in the Channel: about ${e.weatherH} h late.`, 'bad'); }
    }
    if (t === e.early && e.earlyShip >= 0) {
      const s = this.ships[e.earlyShip];
      if (s.phase === 'sea') { s.arrive = Math.max(t + 12 * 60, s.arrive - 6 * 60); this.say(s.name, 'Made up time at sea: about 6 h early.', 'warn'); }
    }
    if (t === e.adhoc) {
      this.ask({ id: 'adhoc', title: 'Atlas asks for an extra call', ship: -1, weighty: true,
        text: 'Atlas wants to add Merlin (210 m, draught 10.5 m, about 650 moves) with a window Friday 06:00. Extra revenue and a happy line, if you can fit her in without breaking anyone\'s window.',
        options: [{ id: 'yes', label: 'Accept the extra call', hint: '+60 points; her window counts like the others' }, { id: 'no', label: 'Refuse', hint: 'no risk' }] });
    }
    if (t === e.ask) {
      const s = this.ships[e.askShip];
      if (s.phase === 'sea') this.ask({ id: 'ask', title: `${s.line}: can ${s.name} come 8 h early?`, ship: s.id, weighty: true,
        text: `The line wants to bring ${s.name} forward 8 h to save her next port call: new window ${dayClock(s.window - 8 * 60)}.`,
        options: [{ id: 'yes', label: 'Agree', hint: '+40 points; her window moves' }, { id: 'no', label: 'Keep her window', hint: 'no risk' }] });
    }
    if (t === e.fault) {
      this.pool = CRANES - 1; this.poolUntil = t + e.faultH * 60;
      this.say('Engineers', `Crane fault: four cranes for about ${e.faultH} h.`, 'bad');
      const working = this.ships.filter((s) => s.phase === 'work' || s.phase === 'moor');
      this.ask({ id: 'fault', title: 'Crane fault: one crane down', ship: -1, weighty: true,
        text: `Four cranes for about ${e.faultH} h. The ships that started first keep their cranes unless you take one from them.`,
        options: [...working.filter((s) => s.cranes > 1).map((s) => ({ id: `s${s.id}`, label: `Take one from ${s.name}`, hint: `${Math.round(s.moves - s.done)} moves left` })), { id: 'ok', label: 'Leave it', hint: 'the ship that started work last goes short' }] });
    }
  }

  // ---------------------------------------------------------------- score
  score(): { total: number; waitH: number; lateH: number; onWindow: number; calls: number; grades: { lines: string; promises: string } } {
    const calls = this.ships.length;
    const waitH = this.ships.reduce((a, s) => a + this.waitFault(s), 0) / 60;
    const lateH = this.ships.reduce((a, s) => a + this.lateBy(s), 0) / 60;
    const onWindow = this.ships.filter((s) => s.tBerth >= 0 && this.waitFault(s) <= 60).length;
    const total = Math.max(0, Math.min(1000, Math.round(900 - waitH * 10 - lateH * 6 + this.bonus)));
    const g = (x: number, a: number, b: number, c: number) => x <= a ? 'A' : x <= b ? 'B' : x <= c ? 'C' : 'D';
    return { total, waitH: Math.round(waitH), lateH: Math.round(lateH), onWindow, calls, grades: { lines: g(waitH, 4, 15, 30), promises: g(lateH, 6, 20, 40) } };
  }
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue'];
export function dayClock(m: number): string {
  if (m < 0) return '—';
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return `${DAYS[d] ?? `day ${d + 1}`} ${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
export const hrs = (m: number) => `${(m / 60).toFixed(m % 60 ? 1 : 0)} h`;

/** Hands off: the planner's first plan, never changed; calls answered with their last option. */
export function runHandsOff(seed: number): BerthSim {
  const s = new BerthSim(seed);
  while (!s.done) { s.step(); for (const c of s.calls) if (!c.answered) s.command({ c: 'answer', call: c.id, option: c.options[c.options.length - 1].id }); }
  return s;
}
/** A simple planner rule: every 6 h, try each ship not yet alongside on the other berth and with one crane fewer or
 *  more, and keep any change that lowers the forecast's window waits plus late sailings. Refuses the extra requests. */
export function runGreedy(seed: number): BerthSim {
  const s = new BerthSim(seed);
  const cost = (ships: Ship[]) => ships.reduce((a, x) => a + s.waitFault(x, x.tBerth) * 10 / 6 + Math.max(0, x.tGone - s.promised(x)), 0);
  while (!s.done) {
    s.step();
    for (const c of s.calls) if (!c.answered) s.command({ c: 'answer', call: c.id, option: c.options[c.options.length - 1].id });
    if (s.t % 360 === 0) improve(s, cost);
  }
  return s;
}
export function improve(s: BerthSim, cost: (ships: Ship[]) => number): boolean {
  let best = cost(s.forecast().ships), changed = false;
  for (const x of s.ships) {
    if (x.phase !== 'sea' && x.phase !== 'anchor') continue;
    const tries: { berth: number; cranes: number }[] = [];
    for (let b = 0; b < BERTHS.length; b++) if (fits(x, b)) for (let c = 1; c <= x.maxCranes; c++) tries.push({ berth: b, cranes: c });
    for (const tr of tries) {
      if (tr.berth === x.berth && tr.cranes === x.cranes) continue;
      const v = cost(s.forecast({ ship: x.id, berth: tr.berth, earliest: x.earliest, cranes: tr.cranes }).ships);
      if (v < best - 30) { best = v; s.command({ c: 'plan', ship: x.id, berth: tr.berth, cranes: tr.cranes }); changed = true; }
    }
  }
  return changed;
}
