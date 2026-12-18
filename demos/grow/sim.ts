/**
 * Grow Coldharbour demo: three years as terminal manager, one month a turn. Headless and deterministic from a seed.
 * The skill: capacity takes months to arrive (cranes most of all), so you buy against a forecast, with cash you
 * may not have yet; buy too late and lines leave, too early and the bank owns you. Branch preview only.
 */

export const MONTHS = 36;
export const BERTHS = 2; // B1 400 m and B2 260 m, as in the berth planner demo
const WEEKS_PER_MONTH = 4.33;
const NET_MPH = 25; // REAL (typical range): net moves an hour for one quay crane, 20-30 is common
const BERTH_OVERHEAD_H = 6; // INVENTED: mooring, lashing, pilot, unmooring a call
const TEU_PER_MOVE = 1.6; // REAL-ish: mix of 20 and 40 ft boxes, ~1.5-1.7 TEU a box
const DWELL_D = 5; // SIMPLIFIED: average days a box spends in the yard
const BLOCK_TEU = 1400; // INVENTED: one paved block's working capacity
const GATE_SHARE = 0.65; // INVENTED: share of moves that leave or arrive by truck (rest is transhipment or rail)
const LANE_TRUCKS_WK = 2600; // INVENTED: trucks a gate lane clears in a week at a comfortable pace
export const LABOUR_PER_MOVE = 20; // £ a move: crane drivers, lashers, tractor and RS drivers, paid by the move here (SIMPLIFIED, figure INVENTED)
export const FIXED_MONTH = 0.15; // £m a month: management, IT, security, power, insurance (INVENTED)
export const GROWTH = 0.004; // volume per service grows 0.4% of its start each month, about 14% over three years (INVENTED)
export const B2_LOA = 260; // B2 takes ships up to 260 m; B1 (400 m) takes any
const WEEK_H = 168, STEP_H = 4;
export const BUSY = 0.7; // above about 70% busy, waits build up (REAL rule of thumb)

export type Kind = 'crane' | 'usedCrane' | 'rs' | 'tractor' | 'block' | 'lane' | 'dredge';
export interface Item { kind: Kind; name: string; cost: number; lead: number; upkeep: number; what: string }
/** Costs in £m, lead times in months, upkeep in £m a month. All INVENTED or UNVERIFIED unless the realism list says. */
export const CATALOGUE: Record<Kind, Item> = {
  crane: { kind: 'crane', name: 'New quay crane', cost: 9, lead: 14, upkeep: 0.05, what: 'Super post-Panamax, 4 cranes on a big ship. Built to order.' },
  usedCrane: { kind: 'usedCrane', name: 'Used crane (sister terminal)', cost: 3.5, lead: 5, upkeep: 0.07, what: 'Shipped over and recommissioned. Slower (20 an hour) and dearer to keep.' },
  rs: { kind: 'rs', name: 'Reach stacker', cost: 0.5, lead: 3, upkeep: 0.012, what: 'Works a yard block: one per block keeps it moving.' },
  tractor: { kind: 'tractor', name: '2 terminal tractors', cost: 0.3, lead: 2, upkeep: 0.01, what: 'Five or so keep one crane busy.' },
  block: { kind: 'block', name: 'Pave a yard block', cost: 2.2, lead: 6, upkeep: 0.01, what: `+${BLOCK_TEU} TEU of yard. Needs a reach stacker to work it.` },
  lane: { kind: 'lane', name: 'Gate lane', cost: 0.6, lead: 3, upkeep: 0.015, what: 'Another in-gate lane with a camera portal and a clerk.' },
  dredge: { kind: 'dredge', name: 'Dredge B1 to 16 m', cost: 6, lead: 8, upkeep: 0, what: 'Lets the biggest ships call loaded. One-off.' },
};
export const DEPOSIT = 0.3; // INVENTED: share paid at order, the rest at delivery

export interface Service { id: number; name: string; line: string; moves: number; loa: number; draught: number; price: number; sat: number; leaving: number; joined: number; promise: number }
export interface Tender { id: number; name: string; line: string; moves: number; loa: number; draught: number; promise: number; opens: number; closes: number; startsIn: number; bid: null | 'low' | 'fair' | 'high'; result: null | 'won' | 'lost' }
export interface Order { kind: Kind; arrives: number; balance: number }
export interface Money { rev: { name: string; moves: number; price: number; amount: number }[]; labour: number; fixed: number; upkeep: number; interest: number; capex: number }
export interface Month { m: number; quay: number; yard: number; gate: number; wait: number; turn: number; cash: number; profit: number; moves: number; services: number; money: Money | null }
/** A service's weekly berth window. Hours from Monday 00:00; cranes = what she gets, peak = what she could use. */
export interface Window { /** clash: hours this window overlaps others on its berth (one of the two ships waits). */ name: string; berth: 0 | 1; start: number; dur: number; work: number; cranes: number; wants: number; granted: number; clash: number }
export interface Week { windows: Window[]; demand: number[]; peak: number; peakAt: number; have: number }
/** What sets a ship's moves an hour: cranes she gets against what she needs, and factors (1 = no loss) that slow each crane. */
export interface Limit { needs: number; canTake: number; onQuay: number; granted: number; craneRate: number; tractor: number; yard: number; yardFull: number; rs: number; deep: number }
/** What the kit should be for a month's load, against what you'll have then. */
export interface Need { cranes: number; tractors: number; blocks: number; rs: number; lanes: number; depth: number }
export interface Radio { m: number; who: string; text: string; tone: 'info' | 'warn' | 'bad' | 'ok' }
export type Cmd = { c: 'order'; kind: Kind } | { c: 'cancel'; i: number } | { c: 'bid'; tender: number; level: 'low' | 'fair' | 'high' | 'none' } | { c: 'next' };

export const REALISM = [
  ['REAL', 'Quay cranes are built to order, typically more than a year from order to commissioning; buying second-hand from another terminal is faster but the crane is older (lead times here are compressed and UNVERIFIED).'],
  ['REAL', 'A berth that is busy more than about 60–70% of the time starts making ships wait, and the wait grows steeply as it fills (queueing). The same goes for a yard much over 70–80% full.'],
  ['REAL', 'Shipping lines choose terminals on productivity, waiting time and price, and move services when a terminal can\'t keep up. New services are often tendered.'],
  ['REAL', 'Bigger ships need more cranes and deeper water; terminals dredge to keep the big calls.'],
  ['REAL', 'Each service calls once a week in a fixed berth window agreed with the line; several ships can be alongside at once, so cranes are sized for the busiest overlap, not just the biggest ship.'],
  ['SIMPLIFIED', 'A month is one turn; yard and gate are each one number (how full); each service calls once a week, on time, with the same moves; the terminal sets the windows to avoid clashes; lines judge you once a month.'],
  ['SIMPLIFIED', 'Ships come only from tenders. Good service (short waits, moves an hour as promised) raises your rating, which wins tenders; spare kit on its own brings no ships. Boxes per call grow slowly on every service.'],
  ['SIMPLIFIED', 'No breakdowns or maintenance: all kit always works. Real terminals lose some kit to repairs and keep spares, so they need a little more.'],
  ['SIMPLIFIED', 'Labour is paid by the move (really by the shift, per gang); no tax, depreciation or rent.'],
  ['INVENTED', 'All prices, costs, lead times, block sizes, growth, how fast lines lose patience, the tenders and their timing, the score.'],
] as const;

class Rng {
  s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  int(a: number, b: number): number { return a + Math.floor(this.next() * (b - a + 1)); }
}

export const maxCranes = (loa: number) => (loa < 200 ? 2 : loa < 300 ? 3 : 4);
/** Cranes a ship needs to meet the moves an hour promised to her line (up to what she can take). */
export const cranesFor = (s: { loa: number; promise: number }) => Math.min(maxCranes(s.loa), Math.max(1, Math.ceil(s.promise / NET_MPH - 1e-9)));
export const PRICE = { low: 78, fair: 92, high: 104 }; // £ a move. INVENTED

export class GrowSim {
  readonly seed: number;
  rng: Rng;
  m = 0;
  cash = 6; // £m
  cranes = 2; usedCranes = 0; rs = 4; tractors = 10; blocks = 4; lanes = 2; depthB1 = 15;
  orders: Order[] = [];
  services: Service[] = [];
  tenders: Tender[] = [];
  history: Month[] = [];
  radio: Radio[] = [];
  log: { m: number; cmd: Cmd }[] = [];
  lost: string[] = [];
  spent = 0; // £m on assets, for the book value
  capexMonth = 0; // £m paid for kit this month (deposits and balances)
  private placed = new Map<string, { berth: 0 | 1; start: number }[]>();
  private recession: [number, number];
  private upsizeAt: number;
  done = false;

  constructor(seed: number) {
    this.seed = seed;
    this.rng = new Rng(seed * 7919 + 11);
    const r = this.rng;
    // The services Coldharbour starts with. INVENTED names and sizes.
    this.addService('North Sea Express', 'Northline', 1100, 294, 13.0, 92, 70, 50);
    this.addService('Iberia Shuttle', 'Merida', 700, 210, 11.0, 95, 65, 40);
    this.addService('Baltic Feeder', 'Kestrel Lines', 450, 170, 9.5, 98, 75, 30);
    // Tenders over the three years: a new service asks for bids, decides at "closes", starts "startsIn" later.
    const t0 = r.int(3, 5), t1 = r.int(10, 13), t2 = r.int(18, 22), t3 = r.int(26, 29);
    this.addTender('Med Loop', 'Merida', 800, 260, 12.0, 55, t0, 3, 4);
    this.addTender('Asia–Europe 4', 'Orient Star', 1700, 366, 15.5, 85, t1, 3, 6);
    this.addTender('Scandi Link', 'Kestrel Lines', 600, 190, 10.0, 40, t2, 2, 3);
    this.addTender('Transatlantic 2', 'Northline', 1300, 300, 13.5, 60, t3, 3, 4);
    this.recession = [r.int(14, 17), 0]; this.recession[1] = this.recession[0] + r.int(3, 5);
    this.upsizeAt = r.int(20, 24);
    this.say('Board', 'Coldharbour is yours for three years. Grow it, keep the lines, don\'t run out of cash. Each month: order what you need, bid for new services, then Next month.', 'info');
    this.snapshot(0);
  }
  private addService(name: string, line: string, moves: number, loa: number, draught: number, price: number, sat: number, promise: number): Service {
    const s: Service = { id: this.services.length, name, line, moves, loa, draught, price, sat, leaving: -1, joined: this.m, promise };
    this.services.push(s); return s;
  }
  private addTender(name: string, line: string, moves: number, loa: number, draught: number, promise: number, opens: number, len: number, startsIn: number): void {
    this.tenders.push({ id: this.tenders.length, name, line, moves, loa, draught, promise, opens, closes: opens + len, startsIn, bid: null, result: null });
  }
  say(who: string, text: string, tone: Radio['tone']): void { this.radio.push({ m: this.m, who, text, tone }); }

  // ---------------------------------------------------------------- capacity model
  get allCranes(): number { return this.cranes + this.usedCranes; }
  /** Active services this month (signed and not yet gone). */
  active(): Service[] { return this.services.filter((s) => s.joined <= this.m && s.leaving !== -2); }
  volumeFactor(m = this.m): number { return m >= this.recession[0] && m < this.recession[1] ? 0.85 : 1 + Math.min(m, 36) * GROWTH; }
  /** What a planner can expect for a future month: trend growth, or today's slump carrying on. It can't see a slump coming. */
  planVolume(m: number): number { return m <= this.m ? this.volumeFactor(m) : this.volumeFactor(this.m) < 1 ? this.volumeFactor(this.m) : 1 + Math.min(m, 36) * GROWTH; }
  /** Load on quay, yard and gate (0..), wait at anchor (h), truck turn (min), achieved moves an hour per service. */
  load(services = this.active(), m = this.m, kit = this.kit(), vf = this.volumeFactor(m)): { quay: number; yard: number; gate: number; wait: number; turn: number; mph: number[]; moves: number; eff: number; wk: Week; why: Limit[] } {
    const moves = services.reduce((a, s) => a + s.moves * vf, 0);
    const cr = kit.cranes + kit.used;
    const craneRate = cr ? (kit.cranes * NET_MPH + kit.used * 20) / cr : NET_MPH;
    // Kit that holds the cranes back: tractors (about 5 a working crane), yard fullness, reach stackers per block.
    const boxes = (moves * TEU_PER_MOVE * DWELL_D) / 7;
    const yard = boxes / (kit.blocks * BLOCK_TEU);
    const yardEff = yard < 0.7 ? 1 : Math.max(0.45, 1 - (yard - 0.7) * 1.4);
    const rsEff = Math.min(1, kit.rs / Math.max(1, kit.blocks));
    let berthH = 0, craneH = 0;
    const mph: number[] = [];
    const tractorEff = (c: number) => Math.min(1, kit.tractors / (5 * Math.min(cr, c * 1.6)));
    // Each ship's rate if she got every crane she can use (up to what the terminal has).
    const base = services.map((s) => {
      const c = Math.max(1, Math.min(maxCranes(s.loa), cr));
      const deep = s.draught > kit.depth - 0.5 && s.loa >= 300 ? 0.8 : 1; // too deep: lightened or tide-bound (SIMPLIFIED)
      const eff = Math.min(tractorEff(c), yardEff, 0.6 + 0.4 * rsEff) * deep;
      return { c, perCrane: craneRate * eff, moves: s.moves * vf, tractor: tractorEff(c), deep };
    });
    // The week: where two ships overlap and want more cranes than there are, they share (the berth-window check).
    const wk = this.week(services, base, Math.max(1, cr));
    services.forEach((_, i) => {
      const g = cr ? wk.windows[i].granted : 0.5;
      const rate = g * base[i].perCrane;
      mph.push(rate);
      const h = base[i].moves / rate;
      berthH += h + BERTH_OVERHEAD_H; craneH += h * g;
    });
    const quay = Math.max(berthH / (168 * BERTHS), cr ? craneH / (168 * cr * 0.85) : 9);
    const avgSvc = services.length ? berthH / services.length : 0;
    const clash = services.length ? wk.windows.reduce((a, w) => a + w.clash, 0) / 2 / services.length : 0; // each clash counts on both ships
    const wait = quay < 0.98 ? Math.min(96, Math.max(clash, (avgSvc * quay ** 3) / (1 - quay) / BERTHS)) : 96;
    const gate = (moves * GATE_SHARE) / (kit.lanes * LANE_TRUCKS_WK);
    const turn = gate < 0.97 ? Math.min(240, 32 * (1 + (gate ** 2) / (1 - gate))) : 240;
    // Why each ship gets the moves an hour she gets: cranes against what her promise needs, then what slows each crane.
    const why: Limit[] = services.map((s, i) => ({
      needs: cranesFor(s), canTake: maxCranes(s.loa), onQuay: cr, granted: cr ? wk.windows[i].granted : 0, craneRate,
      tractor: base[i].tractor, yard: yardEff, yardFull: yard, rs: 0.6 + 0.4 * rsEff, deep: base[i].deep,
    }));
    return { quay, yard, gate, wait, turn, mph, moves, eff: Math.min(yardEff, 0.6 + 0.4 * rsEff), wk, why };
  }
  /**
   * The weekly berth windows (SIMPLIFIED): the biggest ships are placed first, each in the 4-hour slot and berth that
   * clashes least (berth overlap first, then cranes wanted over the cranes there are). Placement is kept per set of
   * services, so windows don't jump about month to month. Cranes are shared where wants exceed what there is.
   */
  week(services: { name: string; loa: number }[], base: { c: number; perCrane: number; moves: number }[], have: number): Week {
    const n = services.length;
    const work = base.map((b) => Math.min(WEEK_H - BERTH_OVERHEAD_H, b.moves / (b.c * b.perCrane)));
    const dur = work.map((w) => w + BERTH_OVERHEAD_H);
    const key = services.map((s, i) => `${s.name}:${base[i].c}:${Math.round(dur[i] / STEP_H)}`).join('|') + `#${have}`; // windows re-placed when a call's length changes by a slot
    let place = this.placed.get(key);
    if (!place) {
      place = new Array(n);
      const order = services.map((_, i) => i).sort((a, b) => services[b].loa - services[a].loa || a - b);
      const berthUse: [number, number][][] = [[], []];
      const demand = new Array(WEEK_H).fill(0);
      for (const i of order) {
        let best = { berth: 0 as 0 | 1, start: 0 }, bs = Infinity;
        for (const berth of [0, 1] as const) {
          if (berth === 1 && services[i].loa > B2_LOA) continue;
          for (let st = 0; st < WEEK_H; st += STEP_H) {
            let over = 0;
            for (const [a, d] of berthUse[berth]) over += overlap(st, dur[i], a, d);
            let excess = 0, crowd = 0;
            const w0 = st + BERTH_OVERHEAD_H / 2;
            for (let h = 0; h < Math.ceil(work[i]); h++) { const x = demand[Math.floor(w0 + h) % WEEK_H]; excess += Math.max(0, x + base[i].c - have); crowd += x; }
            // Spread the calls through the week when there's no clash (lines like a steady weekly rhythm).
            let near = WEEK_H;
            for (const u of berthUse) for (const [b0] of u) { const d = Math.abs(st - b0) % WEEK_H; near = Math.min(near, d, WEEK_H - d); }
            const sc = over * 1000 + excess * 10 + crowd * 0.01 - near * 0.002 + st * 1e-4 + berth * 1e-5;
            if (sc < bs) { bs = sc; best = { berth, start: st }; }
          }
        }
        place[i] = best;
        berthUse[best.berth].push([best.start, dur[i]]);
        const w0 = best.start + BERTH_OVERHEAD_H / 2;
        for (let h = 0; h < Math.ceil(work[i]); h++) demand[Math.floor(w0 + h) % WEEK_H] += base[i].c;
      }
      if (this.placed.size > 400) this.placed.clear();
      this.placed.set(key, place);
    }
    const demand = new Array(WEEK_H).fill(0);
    const hours = (i: number) => { const w0 = place![i].start + BERTH_OVERHEAD_H / 2, out: number[] = []; for (let h = 0; h < Math.ceil(work[i]); h++) out.push(Math.floor(w0 + h) % WEEK_H); return out; };
    for (let i = 0; i < n; i++) for (const h of hours(i)) demand[h] += base[i].c;
    const windows: Window[] = services.map((s, i) => {
      const hs = hours(i);
      const granted = hs.length ? hs.reduce((a, h) => a + base[i].c * Math.min(1, have / Math.max(1, demand[h])), 0) / hs.length : base[i].c;
      let clash = 0;
      for (let j = 0; j < n; j++) if (j !== i && place![j].berth === place![i].berth) clash += overlap(place![i].start, dur[i], place![j].start, dur[j]);
      return { name: s.name, berth: place![i].berth, start: place![i].start, dur: dur[i], work: work[i], cranes: base[i].c, wants: maxCranes(s.loa), granted, clash };
    });
    let peak = 0, peakAt = 0;
    demand.forEach((d, h) => { if (d > peak) { peak = d; peakAt = h; } });
    return { windows, demand, peak, peakAt, have };
  }
  /** Kit needed for month m's ships (signed and bid for): cranes for the busiest overlap, each ship given the cranes her promise needs. */
  needs(m = this.m, withBids = true): Need {
    const all = this.servicesAt(m, withBids), vf = this.planVolume(m), k = this.kit(m);
    const big: typeof k = { ...k, cranes: 99, used: 0, tractors: 999, blocks: Math.max(1, k.blocks), rs: 99 };
    const l = this.load(all, m, big, vf);
    const wk = this.week(all, all.map((s) => ({ c: cranesFor(s), perCrane: NET_MPH, moves: s.moves * vf })), 99);
    const boxes = (l.moves * TEU_PER_MOVE * DWELL_D) / 7;
    const blocks = Math.ceil(boxes / (BLOCK_TEU * 0.7));
    return {
      cranes: wk.peak, tractors: 5 * wk.peak, blocks, rs: blocks,
      lanes: Math.max(1, Math.ceil((l.moves * GATE_SHARE) / (LANE_TRUCKS_WK * 0.75))),
      depth: all.some((s) => s.loa >= 300 && s.draught > 14.5) ? 16 : 15,
    };
  }
  /** Services calling in month m: signed and still here, plus (optionally) tenders you're bidding for or have won. */
  servicesAt(m: number, withBids = true): Service[] {
    const sv = this.services.filter((s) => s.joined <= m && s.leaving !== -2 && !(s.leaving >= 0 && s.leaving <= m))
      .map((s) => (this.m < this.upsizeAt && this.m >= this.upsizeAt - 10 && s.name === 'North Sea Express' && m >= this.upsizeAt ? { ...s, loa: 366, draught: 15.8, moves: Math.round(s.moves * 1.35), promise: 85 } : s));
    const extra = withBids ? this.tenders.filter((t) => (t.result === 'won' || (t.result === null && t.bid !== null)) && t.closes + t.startsIn <= m)
      .map((t) => ({ id: -1, name: t.name, line: t.line, moves: t.moves, loa: t.loa, draught: t.draught, price: t.bid ? PRICE[t.bid] : 0, sat: 70, leaving: -1, joined: t.closes + t.startsIn, promise: t.promise })) : [];
    const won = new Set(this.services.map((s) => s.name));
    return [...sv, ...extra.filter((x) => !won.has(x.name))];
  }
  /** The berth windows of a typical week in month m (now: what's calling; later: the forecast with your bids). */
  weekAt(m = this.m, withBids = true): Week {
    return m <= this.m ? this.load().wk : this.load(this.servicesAt(m, withBids), m, this.kit(m), this.planVolume(m)).wk;
  }
  /** Northline's bigger ships, once announced: month, or -1. */
  upsizeKnown(): number { return this.m >= this.upsizeAt - 10 ? this.upsizeAt : -1; }
  kit(m = this.m): { cranes: number; used: number; rs: number; tractors: number; blocks: number; lanes: number; depth: number } {
    const k = { cranes: this.cranes, used: this.usedCranes, rs: this.rs, tractors: this.tractors, blocks: this.blocks, lanes: this.lanes, depth: this.depthB1 };
    for (const o of this.orders) if (o.arrives <= m) addKit(k, o.kind);
    return k;
  }
  upkeep(k = this.kit()): number {
    return FIXED_MONTH + k.cranes * CATALOGUE.crane.upkeep + k.used * CATALOGUE.usedCrane.upkeep + k.rs * CATALOGUE.rs.upkeep + (k.tractors / 2) * CATALOGUE.tractor.upkeep + k.blocks * CATALOGUE.block.upkeep + k.lanes * CATALOGUE.lane.upkeep;
  }
  /** Forecast: load per future month with signed services, kit on order, and (optionally) the tenders you're bidding for. */
  forecast(withBids = true): { m: number; quay: number; yard: number; gate: number; short: number }[] {
    const out = [];
    for (let m = this.m; m <= MONTHS; m++) {
      const all = this.servicesAt(m, withBids);
      const l = this.load(all, m, this.kit(m), this.planVolume(m));
      // Moves an hour short of what the lines were promised, summed (the forecast knows about announced bigger ships).
      const short = all.reduce((a, x, i) => a + Math.max(0, this.promiseAt(x, m) - l.mph[i]), 0);
      out.push({ m, quay: l.quay, yard: l.yard, gate: l.gate, short });
    }
    return out;
  }

  // ---------------------------------------------------------------- commands
  command(cmd: Cmd): string | null { const m = this.m, e = this.apply(cmd); if (!e) this.log.push({ m, cmd }); return e; }
  private apply(cmd: Cmd): string | null {
    if (this.done) return 'the three years are up';
    if (cmd.c === 'order') {
      const it = CATALOGUE[cmd.kind]; if (!it) return 'no such item';
      if (cmd.kind === 'dredge' && (this.depthB1 >= 16 || this.orders.some((o) => o.kind === 'dredge'))) return 'B1 is already being dredged';
      if (cmd.kind === 'usedCrane' && this.usedCranes + this.orders.filter((o) => o.kind === 'usedCrane').length >= 2) return 'the sister terminal has no more cranes to spare';
      const dep = it.cost * DEPOSIT;
      if (this.cash - dep < -this.overdraft()) return `not enough cash: the deposit is £${dep.toFixed(1)}m`;
      this.cash -= dep; this.spent += it.cost; this.capexMonth += dep;
      this.orders.push({ kind: cmd.kind, arrives: this.m + it.lead, balance: it.cost - dep });
      return null;
    }
    if (cmd.c === 'cancel') {
      const o = this.orders[cmd.i]; if (!o) return 'no such order';
      if (o.arrives - this.m <= 1) return 'too late to cancel: it\'s being delivered';
      this.spent -= CATALOGUE[o.kind].cost; this.orders.splice(cmd.i, 1); // the deposit is lost
      return null;
    }
    if (cmd.c === 'bid') {
      const t = this.tenders[cmd.tender]; if (!t) return 'no such tender';
      if (this.m < t.opens || this.m >= t.closes || t.result) return 'that tender is not open';
      t.bid = cmd.level === 'none' ? null : cmd.level; return null;
    }
    this.endMonth();
    return null;
  }
  overdraft(): number { return 4; } // INVENTED: £4m bank overdraft at 1.5% a month

  private endMonth(): void {
    const l = this.load();
    // Money: revenue from moves, upkeep, overdraft interest.
    const vf = this.volumeFactor();
    const revs = this.active().map((s) => { const mv = s.moves * vf * WEEKS_PER_MONTH; return { name: s.name, moves: mv, price: s.price, amount: (mv * s.price) / 1e6 }; });
    const rev = revs.reduce((a, r) => a + r.amount, 0);
    const labour = (revs.reduce((a, r) => a + r.moves, 0) * LABOUR_PER_MOVE) / 1e6;
    const upkeepAll = this.upkeep();
    const interest = this.cash < 0 ? -this.cash * 0.015 : 0;
    const profit = rev - labour - upkeepAll - interest;
    this.cash += profit;
    const money: Money = { rev: revs, labour, fixed: FIXED_MONTH, upkeep: upkeepAll - FIXED_MONTH, interest, capex: this.capexMonth };
    this.capexMonth = 0;
    // Lines judge the month.
    const act = this.active();
    act.forEach((s, i) => {
      const short = Math.max(0, s.promise - l.mph[i]);
      const d = 2 - Math.max(0, l.wait - 6) * 0.7 - short * 0.6 - Math.max(0, l.turn - 60) / 12 - (s.price > 100 ? 1 : 0);
      s.sat = Math.max(0, Math.min(100, s.sat + Math.max(-10, d))); // lines lose patience over months, not overnight
      if (s.leaving === -1 && s.sat < 30) { s.leaving = this.m + 3; this.say(s.line, `${s.name} is moving to another port in 3 months: ${why(l, short)}.`, 'bad'); }
      else if (s.leaving >= 0 && s.sat >= 45) { s.leaving = -1; this.say(s.line, `${s.name} will stay after all.`, 'ok'); }
      else if (s.leaving === -1 && s.sat < 45 && d < 0) this.say(s.line, `Unhappy with ${s.name}: ${why(l, short)}.`, 'warn');
    });
    for (const s of act) if (s.leaving >= 0 && s.leaving <= this.m + 1) { s.leaving = -2; this.lost.push(s.name); this.say(s.line, `${s.name} has gone.`, 'bad'); }
    this.m++;
    // Deliveries: the balance falls due.
    for (const o of this.orders.filter((x) => x.arrives === this.m)) {
      this.cash -= o.balance; this.capexMonth += o.balance; addKitTo(this, o.kind);
      this.say('Projects', `${CATALOGUE[o.kind].name} delivered${o.kind === 'crane' || o.kind === 'usedCrane' ? ' and commissioned' : ''}. £${o.balance.toFixed(1)}m balance paid.`, 'ok');
    }
    this.orders = this.orders.filter((x) => x.arrives > this.m);
    // Tenders.
    for (const t of this.tenders) {
      if (t.opens === this.m) this.say(t.line, `Tender: ${t.name}, ${t.moves} moves a week, ships up to ${t.loa} m and ${t.draught} m draught, from month ${t.closes + t.startsIn}. Bids close month ${t.closes}.`, 'info');
      if (t.closes === this.m && !t.result) {
        if (!t.bid) { t.result = 'lost'; this.say(t.line, `${t.name} went to another port (no bid).`, 'info'); continue; }
        const rep = this.reputation();
        const p = Math.max(0.05, Math.min(0.95, (t.bid === 'low' ? 0.65 : t.bid === 'fair' ? 0.45 : 0.2) + (rep - 60) / 100));
        if (this.rng.next() < p) {
          t.result = 'won';
          const s = this.addService(t.name, t.line, t.moves, t.loa, t.draught, PRICE[t.bid], 65, t.promise);
          s.joined = this.m + t.startsIn;
          this.say(t.line, `You won ${t.name} at £${PRICE[t.bid]} a move. First call month ${s.joined}.`, 'ok');
        } else { t.result = 'lost'; this.say(t.line, `${t.name} went to a rival (your reputation ${Math.round(rep)}).`, 'warn'); }
      }
    }
    if (this.m === this.recession[0]) this.say('Market', 'Volumes are down about 15% across the range. Expected to last a few months.', 'warn');
    if (this.m === this.recession[1]) this.say('Market', 'Volumes are back.', 'ok');
    const nse = this.services.find((x) => x.name === 'North Sea Express');
    if (nse && nse.leaving !== -2) {
      if (this.m === this.upsizeAt - 10) this.say('Northline', `From month ${this.upsizeAt}, North Sea Express moves to 14,000 TEU ships: 366 m, 15.8 m draught, 35% more boxes. We'll want four cranes on her and deep water at B1.`, 'warn');
      if (this.m === this.upsizeAt) { nse.loa = 366; nse.draught = 15.8; nse.moves = Math.round(nse.moves * 1.35); nse.promise = 85; this.say('Northline', 'First 14,000 TEU ship on North Sea Express this month.', 'info'); }
    }
    if (this.cash < -this.overdraft()) { this.say('Bank', `Overdrawn beyond £${this.overdraft()}m. The bank is calling the board.`, 'bad'); }
    this.snapshot(profit, money);
    if (this.m >= MONTHS) { this.done = true; this.say('Board', 'Three years. Time to count.', 'info'); }
  }
  /** A service's promise in a future month: North Sea Express's goes up when its bigger ships come (once announced). */
  promiseAt(x: { name: string; promise: number }, m: number): number {
    return x.name === 'North Sea Express' && this.m >= this.upsizeAt - 10 && m >= this.upsizeAt && this.m < this.upsizeAt ? 85 : x.promise;
  }
  reputation(): number { const a = this.active(); return a.length ? a.reduce((x, s) => x + s.sat, 0) / a.length : 50; }
  private snapshot(profit: number, money: Money | null = null): void {
    const l = this.load();
    this.history.push({ m: this.m, quay: l.quay, yard: l.yard, gate: l.gate, wait: l.wait, turn: l.turn, cash: this.cash, profit, moves: l.moves, services: this.active().length, money });
  }
  /** Terminal value: cash, kit at 60% of cost, and three years of the last quarter's profit. */
  score(): { total: number; cash: number; kit: number; run: number; lost: number; grade: string } {
    const last = this.history.slice(-3), run = last.length ? (last.reduce((a, h) => a + h.profit, 0) / last.length) * 12 : 0;
    const kit = this.spent * 0.6;
    const total = Math.round((this.cash + kit + run * 3) * 10) / 10; // a buyer pays about three years of profit (INVENTED)
    return { total, cash: this.cash, kit, run, lost: this.lost.length, grade: total >= 75 ? 'A' : total >= 55 ? 'B' : total >= 35 ? 'C' : 'D' };
  }
}

/** Hours two weekly windows overlap (the week wraps round). */
function overlap(a: number, da: number, b: number, db: number): number {
  let o = 0;
  for (const sh of [-WEEK_H, 0, WEEK_H]) o += Math.max(0, Math.min(a + da, b + sh + db) - Math.max(a, b + sh));
  return o;
}
function addKit(k: { cranes: number; used: number; rs: number; tractors: number; blocks: number; lanes: number; depth: number }, kind: Kind): void {
  if (kind === 'crane') k.cranes++; else if (kind === 'usedCrane') k.used++; else if (kind === 'rs') k.rs++; else if (kind === 'tractor') k.tractors += 2; else if (kind === 'block') k.blocks++; else if (kind === 'lane') k.lanes++; else k.depth = 16;
}
function addKitTo(s: GrowSim, kind: Kind): void {
  if (kind === 'crane') s.cranes++; else if (kind === 'usedCrane') s.usedCranes++; else if (kind === 'rs') s.rs++; else if (kind === 'tractor') s.tractors += 2; else if (kind === 'block') s.blocks++; else if (kind === 'lane') s.lanes++; else s.depthB1 = 16;
}
function why(l: { wait: number; turn: number }, short: number): string {
  const r: string[] = [];
  if (l.wait > 6) r.push(`ships wait ${Math.round(l.wait)} h for a berth`);
  if (short > 0) r.push(`${Math.round(short)} moves an hour under the promise`);
  if (l.turn > 60) r.push(`trucks take ${Math.round(l.turn)} min at the gate`);
  return r.join(', ') || 'the service';
}

// ---------------------------------------------------------------- bots, for the debrief and the tests
/** Hands off: buys nothing, bids fair on every tender. */
export function runHandsOff(seed: number): GrowSim {
  const s = new GrowSim(seed);
  while (!s.done) { for (const t of s.tenders) if (s.m >= t.opens && s.m < t.closes && !t.bid) s.command({ c: 'bid', tender: t.id, level: 'fair' }); s.command({ c: 'next' }); }
  return s;
}
/** A simple planner: bids fair, then orders whatever its forecast says will be over 75% busy by the time it could arrive. */
export function runPlanner(seed: number): GrowSim {
  const s = new GrowSim(seed);
  while (!s.done) {
    for (const t of s.tenders) if (s.m >= t.opens && s.m < t.closes && !t.bid) s.command({ c: 'bid', tender: t.id, level: 'fair' });
    plan(s);
    s.command({ c: 'next' });
  }
  return s;
}
/** How badly the forecast overloads the terminal: months over 70% busy, weighted by how far over. */
export function strain(f: { quay: number; yard: number; gate: number; short: number }[]): number {
  return f.reduce((a, x) => a + Math.max(0, x.quay - 0.7) * 3 + Math.max(0, x.yard - 0.72) * 2 + Math.max(0, x.gate - 0.75) + x.short * 0.03, 0);
}
/** The simple planner: try each item on the forecast, buy the one that takes most strain off per £m, while it's worth it. */
export function plan(s: GrowSim): void {
  for (let guard = 0; guard < 6; guard++) {
    const base = strain(s.forecast(true));
    if (base <= 0.05) return;
    let best: Kind | null = null, bv = 0;
    for (const kind of Object.keys(CATALOGUE) as Kind[]) {
      const it = CATALOGUE[kind];
      if (s.m + it.lead >= MONTHS - 3) continue;
      s.orders.push({ kind, arrives: s.m + it.lead, balance: 0 });
      const v = (base - strain(s.forecast(true))) / it.cost;
      s.orders.pop();
      if (v > bv) { bv = v; best = kind; }
    }
    if (!best || bv < 0.04 || s.command({ c: 'order', kind: best })) return;
  }
}
/** A sharper manager (tests only): the planner, plus it buys cranes the moment a tender needs more than it has. */
export function runSharp(seed: number): GrowSim {
  const s = new GrowSim(seed);
  while (!s.done) {
    for (const t of s.tenders) if (s.m >= t.opens && s.m < t.closes && !t.bid) {
      s.command({ c: 'bid', tender: t.id, level: 'fair' });
      const k = s.kit(MONTHS);
      for (let n = k.cranes + k.used; n < maxCranes(t.loa); n++) if (s.command({ c: 'order', kind: 'usedCrane' })) s.command({ c: 'order', kind: 'crane' });
    }
    plan(s);
    s.command({ c: 'next' });
  }
  return s;
}
