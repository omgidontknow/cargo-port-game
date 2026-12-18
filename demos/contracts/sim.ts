/**
 * Contracts demo: negotiate a new weekly service with a line (berth window, cranes promised, price, a penalty for
 * overrunning), then run twelve weeks with what you signed. Headless and deterministic from a seed. Branch preview only.
 */

export const WEEK = 168; // hours
export const WEEKS = 12;
export const GANGS = 5; // INVENTED: crane gangs a shift Coldharbour can man (six cranes, five gangs)
export const NET_MPH = 25; // REAL (typical range): net moves an hour per quay crane
const MOOR_H = 2, UNMOOR_H = 2; // INVENTED: mooring and lines, then unmooring and pilot
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const hhmm = (h: number) => { const x = ((h % WEEK) + WEEK) % WEEK; return `${DAYS[Math.floor(x / 24)]} ${String(Math.floor(x % 24)).padStart(2, '0')}:00`; };

export interface Call { name: string; line: string; berth: number; window: number; moves: number; cranes: number }
/** The weekly berth plan Coldharbour already runs. INVENTED. B1 400 m, B2 260 m. */
export const EXISTING: Call[] = [
  { name: 'North Sea Express', line: 'Northline', berth: 0, window: 6, moves: 1950, cranes: 3 },
  { name: 'Iberia Shuttle', line: 'Merida', berth: 0, window: 60, moves: 800, cranes: 2 },
  { name: 'Med Loop', line: 'Merida', berth: 0, window: 114, moves: 1650, cranes: 3 },
  { name: 'Baltic Feeder', line: 'Kestrel Lines', berth: 1, window: 24, moves: 500, cranes: 2 },
  { name: 'Scandi Link', line: 'Kestrel Lines', berth: 1, window: 78, moves: 600, cranes: 2 },
  { name: 'Irish Sea Feeder', line: 'Kestrel Lines', berth: 1, window: 132, moves: 400, cranes: 2 },
];
export const NEW = { name: 'Gulf Express', line: 'Orient Star', moves: 1400, loa: 300 }; // too long for B2: B1 only

export interface Terms { window: number; cranes: number; price: number; penalty: number }
export const LIMITS = { cranes: [2, 4], price: [70, 110], penalty: [0, 20] } as const;
export const ASK: Terms = { window: 30, cranes: 4, price: 82, penalty: 12 }; // what the line opens with: Tue 06:00
export const stayOf = (t: Terms) => NEW.moves / (t.cranes * NET_MPH) + MOOR_H + UNMOOR_H;

export type Cmd = { c: 'offer'; terms: Terms } | { c: 'accept' } | { c: 'week'; overtime: boolean; first: boolean };
export interface Msg { who: string; text: string; tone: 'info' | 'warn' | 'bad' | 'ok' }
export interface CallResult { name: string; arrive: number; berthed: number; done: number; stay: number; wait: number; extra: number }
export interface WeekResult { w: number; calls: CallResult[]; revenue: number; penalty: number; overtime: number; goodwill: number; overrunH: number; overtimeUsed: boolean; first: boolean; rating: number }

export const REALISM = [
  ['REAL', 'Terminal service agreements set a berth window, a productivity or port-stay guarantee, a price per move, and often penalties or rebates when the terminal misses (typical clauses; exact numbers vary and are not public).'],
  ['REAL', 'Berth windows are fixed weekly slots; a ship that arrives outside its window takes its chance, and the terminal plans cranes and gangs around the windows.'],
  ['REAL', 'Crane gangs, not cranes, are often the limit; extra gangs on overtime cost more.'],
  ['SIMPLIFIED', 'One week of the berth plan repeats; each week is played on its own (nothing carries over the weekend); ships take cranes in the order they berthed unless you put the new contract first.'],
  ['INVENTED', 'The line, its priorities, how it bargains, all prices, the goodwill cost of delaying other lines, the overtime cost, the renewal bonus.'],
] as const;

class Rng {
  s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  int(a: number, b: number): number { return a + Math.floor(this.next() * (b - a + 1)); }
}

export const OVERTIME_K = 16; // £k a call for a sixth gang. INVENTED
export const GOODWILL_K = 1.5; // £k an hour another line's ship stays longer than its usual. INVENTED
export const RENEW_K = 400; // £k: what a renewal is worth. INVENTED
const circ = (a: number, b: number) => { const d = Math.abs(((a - b) % WEEK + WEEK) % WEEK); return Math.min(d, WEEK - d); };
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export class ContractSim {
  readonly seed: number;
  rng: Rng;
  phase: 'talk' | 'run' | 'done' | 'walked' = 'talk';
  /** What the line cares about (hidden; its replies hint at it). */
  weights: { price: number; window: number; stay: number; penalty: number };
  round = 0;
  maxRounds: number;
  terms: Terms = { ...ASK };
  lastOffer: Terms | null = null;
  chat: Msg[] = [];
  weeks: WeekResult[] = [];
  rating = 70;
  /** This week's ETAs against the windows (h): ships are at sea, so the week ahead is known. Drawn when a week starts. */
  eta: number[] = [];
  log: Cmd[] = [];
  /** Usual stay of each existing call, for goodwill: what it takes when nobody gets in its way. */
  usual: number[];

  constructor(seed: number) {
    this.seed = seed;
    this.rng = new Rng(seed * 4001 + 17);
    const r = this.rng;
    const raw = { price: 0.3 + r.next() * 0.3, window: 0.15 + r.next() * 0.25, stay: 0.15 + r.next() * 0.2, penalty: 0.08 + r.next() * 0.15 };
    const sum = raw.price + raw.window + raw.stay + raw.penalty;
    this.weights = { price: raw.price / sum, window: raw.window / sum, stay: raw.stay / sum, penalty: raw.penalty / sum };
    this.maxRounds = r.int(4, 6);
    this.usual = EXISTING.map((c) => c.moves / (c.cranes * NET_MPH) + MOOR_H + UNMOOR_H);
    this.say('Orient Star', `We want to bring ${NEW.name} to Coldharbour: one call a week, ${NEW.moves} moves, ${NEW.loa} m ships (B1 only). Our terms: berth ${hhmm(ASK.window)}, ${ASK.cranes} cranes guaranteed, £${ASK.price} a move, £${ASK.penalty}k for every hour she stays beyond the guarantee.`, 'info');
  }
  say(who: string, text: string, tone: Msg['tone']): void { this.chat.push({ who, text, tone }); }

  // ---------------------------------------------------------------- the line's view of an offer
  /** How good an offer looks to the line, 0..1, and what bothers it most. */
  appeal(t: Terms): { u: number; worst: keyof ContractSim['weights']; parts: Record<string, number> } {
    const parts = {
      price: clamp01((110 - t.price) / 30),
      window: clamp01(1 - circ(t.window, ASK.window) / 54),
      stay: clamp01((34 - stayOf(t)) / 14),
      penalty: clamp01(t.penalty / 15),
    };
    let u = 0, worst: keyof ContractSim['weights'] = 'price', wv = -1;
    for (const k of Object.keys(parts) as (keyof typeof parts)[]) { u += this.weights[k] * parts[k]; const miss = this.weights[k] * (1 - parts[k]); if (miss > wv) { wv = miss; worst = k; } }
    return { u, worst, parts };
  }
  /** The bar an offer must clear: drops a little each round (they want a deal), but they won't talk forever. */
  bar(): number { return 0.84 - this.round * 0.03; }

  // ---------------------------------------------------------------- commands
  command(cmd: Cmd): string | null { const e = this.apply(cmd); if (!e) this.log.push(JSON.parse(JSON.stringify(cmd))); return e; }
  private apply(cmd: Cmd): string | null {
    if (cmd.c === 'offer') {
      if (this.phase !== 'talk') return 'the talking is over';
      const t = cmd.terms;
      if (t.cranes < LIMITS.cranes[0] || t.cranes > LIMITS.cranes[1] || t.price < LIMITS.price[0] || t.price > LIMITS.price[1] || t.penalty < LIMITS.penalty[0] || t.penalty > LIMITS.penalty[1]) return 'outside what can be offered';
      if (t.window < 0 || t.window >= WEEK) return 'no such window';
      this.round++;
      this.lastOffer = { ...t };
      this.say('You', `Offer: berth ${hhmm(t.window)}, ${t.cranes} cranes, port stay ${stayOf(t).toFixed(0)} h guaranteed, £${t.price} a move, £${t.penalty}k an hour over.`, 'info');
      const a = this.appeal(t);
      if (a.u >= this.bar()) {
        this.terms = { ...t }; this.phase = 'run'; this.eta = this.noise();
        this.say('Orient Star', `Agreed. First call next week. ${a.u > this.bar() + 0.1 ? 'Generous of you.' : ''}`, 'ok');
        return null;
      }
      if (this.round >= this.maxRounds) { this.phase = 'walked'; this.say('Orient Star', `We've gone round long enough. ${NEW.name} will call at a rival.`, 'bad'); return null; }
      const close = a.u >= this.bar() - 0.08;
      this.say('Orient Star', `${close ? 'Close. ' : ''}${complaint(a.worst, t)}`, close ? 'warn' : 'bad');
      return null;
    }
    if (cmd.c === 'accept') {
      if (this.phase !== 'talk') return 'the talking is over';
      this.terms = { ...ASK }; this.lastOffer = { ...ASK }; this.phase = 'run'; this.eta = this.noise();
      this.say('You', 'We accept your terms.', 'info');
      this.say('Orient Star', 'Pleasure doing business. First call next week.', 'ok');
      return null;
    }
    if (this.phase !== 'run') return 'no contract running';
    this.runWeek(cmd.overtime, cmd.first);
    return null;
  }

  // ---------------------------------------------------------------- a week of calls, hour by hour
  /** Arrival noise for every call this week, drawn in a fixed order (deterministic). */
  private noise(): number[] {
    return [...EXISTING, null].map(() => {
      const r = this.rng;
      let n = (r.next() + r.next() + r.next() - 1.5) * 4; // about ±4 h (INVENTED)
      if (r.next() < 0.08) n += r.int(8, 18); // the odd ship well late
      return Math.round(n);
    });
  }
  private runWeek(overtime: boolean, first: boolean): void {
    const w = this.weeks.length;
    const res = playWeek(this.terms, this.eta, overtime, first);
    const nc = res.calls[res.calls.length - 1];
    const promise = stayOf(this.terms);
    const overrunH = Math.max(0, nc.stay - nc.wait - promise) + Math.max(0, nc.wait - 2);
    const revenue = (NEW.moves * this.terms.price) / 1000;
    const penalty = overrunH * this.terms.penalty;
    const goodwill = res.calls.slice(0, -1).reduce((a, c, i) => a + Math.max(0, c.stay - this.usual[i] - 1) * GOODWILL_K, 0);
    const ot = overtime ? OVERTIME_K : 0;
    // The line's rating of you: on time is good; overruns and waiting hurt; penalties paid soften it a little.
    this.rating = Math.max(0, Math.min(100, this.rating + (overrunH <= 0.5 ? 3 : -Math.min(15, overrunH * 2.2) + Math.min(4, penalty / 20))));
    const wr: WeekResult = { w, calls: res.calls, revenue, penalty, overtime: ot, goodwill, overrunH, overtimeUsed: overtime, first, rating: this.rating };
    this.weeks.push(wr);
    const tone = overrunH > 0.5 ? 'warn' : 'ok';
    this.say('Ops', `Week ${w + 1}: ${NEW.name} arrived ${hhmm(nc.arrive)}, alongside ${hhmm(nc.berthed)}, sailed ${hhmm(nc.done)}${overrunH > 0.5 ? `: ${overrunH.toFixed(0)} h over the guarantee, £${penalty.toFixed(0)}k penalty` : ', inside the guarantee'}.${goodwill > 0 ? ` Other lines lost ${(goodwill / GOODWILL_K).toFixed(0)} ship-hours.` : ''}`, tone);
    if (this.weeks.length < WEEKS) this.eta = this.noise();
    else {
      this.phase = 'done';
      this.say('Orient Star', this.rating >= 55 ? 'We\'ll renew for two more years.' : 'We\'re putting the service out to tender again.', this.rating >= 55 ? 'ok' : 'bad');
    }
  }
  /** What this week will look like with the ships' ETAs and these choices. */
  preview(overtime: boolean, first: boolean): { calls: CallResult[]; overrunH: number; goodwillH: number } {
    const res = playWeek(this.terms, this.eta, overtime, first);
    const nc = res.calls[res.calls.length - 1];
    const overrunH = Math.max(0, nc.stay - nc.wait - stayOf(this.terms)) + Math.max(0, nc.wait - 2);
    const goodwillH = res.calls.slice(0, -1).reduce((a, c, i) => a + Math.max(0, c.stay - this.usual[i] - 1), 0);
    return { calls: res.calls, overrunH, goodwillH };
  }
  score(): { total: number; revenue: number; penalty: number; overtime: number; goodwill: number; renewal: number; grade: string } {
    const sum = (k: 'revenue' | 'penalty' | 'overtime' | 'goodwill') => this.weeks.reduce((a, x) => a + x[k], 0);
    const renewal = this.phase === 'done' && this.rating >= 55 ? RENEW_K : 0;
    const revenue = sum('revenue'), penalty = sum('penalty'), overtime = sum('overtime'), goodwill = sum('goodwill');
    const total = Math.round(revenue - penalty - overtime - goodwill + renewal);
    return { total, revenue, penalty, overtime, goodwill, renewal, grade: total >= 1700 ? 'A' : total >= 1350 ? 'B' : total >= 900 ? 'C' : 'D' };
  }
}

function complaint(k: keyof ContractSim['weights'], t: Terms): string {
  if (k === 'price') return `£${t.price} a move is more than this trade can carry.`;
  if (k === 'window') return `${hhmm(t.window)} doesn't fit our rotation: she has to be away in time for the next port.`;
  if (k === 'stay') return `${stayOf(t).toFixed(0)} hours alongside is too long for us. We need more cranes on her.`;
  return t.penalty ? `£${t.penalty}k an hour won't reassure our customers.` : 'Without a penalty clause we can\'t sell a schedule to our customers.';
}

/** One week, hour by hour: berths in arrival order, gangs shared in berthing order (or the new contract first). */
export function playWeek(terms: Terms, noise: number[], overtime: boolean, first: boolean): { calls: CallResult[] } {
  const calls = [...EXISTING, { name: NEW.name, line: NEW.line, berth: 0, window: terms.window, moves: NEW.moves, cranes: terms.cranes }];
  const isNew = (i: number) => i === calls.length - 1;
  const st = calls.map((c, i) => ({ i, arrive: Math.max(0, c.window + noise[i]), berthed: -1, workFrom: -1, left: c.moves, done: -1, unmoorAt: -1 }));
  const END = WEEK + 72;
  for (let h = 0; h < END; h++) {
    // Berth: the earliest arrival waiting gets a free berth.
    for (let b = 0; b < 2; b++) {
      const busy = st.some((s) => calls[s.i].berth === b && s.berthed >= 0 && (s.done < 0 || h < s.done));
      if (busy) continue;
      const q = st.filter((s) => calls[s.i].berth === b && s.berthed < 0 && s.arrive <= h).sort((a, z) => a.arrive - z.arrive || a.i - z.i);
      if (q.length) { q[0].berthed = h; q[0].workFrom = h + MOOR_H; }
    }
    // Gangs: ships working, in berthing order (or the contract first), each takes up to its cranes.
    let gangs = GANGS;
    const working = st.filter((s) => s.workFrom >= 0 && s.workFrom <= h && s.left > 0).sort((a, z) => (first ? Number(isNew(z.i)) - Number(isNew(a.i)) : 0) || a.berthed - z.berthed || a.i - z.i);
    for (const s of working) {
      const extra = overtime && isNew(s.i) ? 1 : 0;
      const c = Math.min(calls[s.i].cranes + extra, gangs + extra);
      gangs -= Math.max(0, c - extra);
      s.left -= c * NET_MPH;
      if (s.left <= 0) s.done = h + 1 + UNMOOR_H;
    }
  }
  return { calls: st.map((s) => {
    const done = s.done < 0 ? END : s.done;
    return { name: calls[s.i].name, arrive: s.arrive, berthed: s.berthed < 0 ? END : s.berthed, done, stay: done - s.arrive, wait: (s.berthed < 0 ? END : s.berthed) - s.arrive, extra: 0 };
  }) };
}

// ---------------------------------------------------------------- bots, for the debrief and the tests
/** Say yes to the line's terms, then never use overtime or priority. */
export function runYes(seed: number): ContractSim {
  const s = new ContractSim(seed);
  s.command({ c: 'accept' });
  while (s.phase === 'run') s.command({ c: 'week', overtime: false, first: false });
  return s;
}
/** Find a window where B1 and the gangs are free, offer cranes that fit, a fair price; concede step by step. Then use
 *  overtime when the week's preview says it costs less than the penalty. */
export function runPlanner(seed: number): ContractSim {
  const s = new ContractSim(seed);
  const t = goodTerms();
  let price = 92, pen = 6;
  while (s.phase === 'talk') {
    s.command({ c: 'offer', terms: { ...t, price, penalty: pen } });
    price = Math.max(76, price - 4); pen = Math.min(15, pen + 3);
  }
  weeksBy(s);
  return s;
}
export function weeksBy(s: ContractSim): void {
  while (s.phase === 'run') {
    const p = s.preview(false, false);
    const ot = p.overrunH * s.terms.penalty > OVERTIME_K;
    s.command({ c: 'week', overtime: ot, first: false });
  }
}
/** The window, in 2 h steps, with the fewest forecast overrun and goodwill hours for a given crane count, nearest the ask. */
export function goodTerms(cranes = 3): Terms {
  let best: Terms = { ...ASK, cranes }, bv = Infinity;
  for (let w = 0; w < WEEK; w += 2) {
    const t = { ...ASK, window: w, cranes };
    const r = playWeek(t, [...EXISTING, null].map(() => 0), false, false).calls;
    const nc = r[r.length - 1];
    const over = Math.max(0, nc.stay - nc.wait - stayOf(t)) + Math.max(0, nc.wait - 2);
    const usual = EXISTING.map((c) => c.moves / (c.cranes * NET_MPH) + MOOR_H + UNMOOR_H);
    const gw = r.slice(0, -1).reduce((a, c, i) => a + Math.max(0, c.stay - usual[i] - 1), 0);
    const v = over * 10 + gw * 1.5 + circ(w, ASK.window) * 0.05;
    if (v < bv) { bv = v; best = t; }
  }
  return best;
}
