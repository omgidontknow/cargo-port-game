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
/** Term loan (INVENTED terms; rate UNVERIFIED): banks lend long-term against a signed service, up to `cover` years of its contribution. */
export const LOAN = { rate: 0.06, years: 10, cover: 2.5 };
/** Reefer plugs (figures INVENTED or UNVERIFIED): average days a reefer box stays plugged in, the charge a box a day, plugs a rack, racks the yard's power takes. */
export const REEFER = { dwell: 4, perDay: 30, rackPlugs: 120, racksNoPower: 2 };
/** A line co-funding a crane (INVENTED amount): they pay this toward a new crane, ordered when the contract is signed, for priority on the quay. */
export const DEAL_FUND = 3;
const DAYS_PER_MONTH = 30.4;

export type Kind = 'crane' | 'usedCrane' | 'rs' | 'tractor' | 'block' | 'lane' | 'dredge' | 'reefer' | 'power';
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
  reefer: { kind: 'reefer', name: 'Reefer rack, 120 plugs', cost: 0.8, lead: 4, upkeep: 0.02, what: `Power points for refrigerated boxes, with staff to plug in and check them. Earns £${REEFER.perDay} a box a day.` },
  power: { kind: 'power', name: 'Substation upgrade', cost: 1.2, lead: 6, upkeep: 0.005, what: `More power to the yard: needed for a third reefer rack and beyond. One-off.` },
};
export const DEPOSIT = 0.3; // INVENTED: share paid at order, the rest at delivery

/** reefer: share of the boxes that are refrigerated. priority: the line co-funded a crane, so her ships get their cranes first. */
export interface Service { id: number; name: string; line: string; moves: number; loa: number; draught: number; price: number; sat: number; leaving: number; joined: number; promise: number; reefer: number; priority: boolean }
export type Level = 'low' | 'fair' | 'high';
/** A tender you negotiate: price, the moves an hour you promise against what the line asks (offer), and whether the line co-funds a crane (deal). */
export interface Tender { id: number; name: string; line: string; moves: number; loa: number; draught: number; promise: number; reefer: number; opens: number; closes: number; startsIn: number; bid: null | Level; offer: -10 | 0 | 10; deal: boolean; counter: null | { kind: 'price' | 'promise'; m: number }; result: null | 'won' | 'lost' }
export interface Loan { tender: number; name: string; principal: number; balance: number; payment: number; from: number }
export type EvKind = 'bunch' | 'alliance' | 'rival' | 'storm' | 'breakdown' | 'pay';
export interface EvOpt { key: string; label: string; detail: string }
/** A month's event: a card with options. Not answered by Next month: the default (the rule book, or doing nothing) applies. */
export interface Event { kind: EvKind; m: number; who: string; title: string; text: string; opts: EvOpt[]; def: string; answer: string | null; a: string; b: string }
export interface Order { kind: Kind; arrives: number; balance: number }
export interface Money { rev: { name: string; moves: number; price: number; amount: number; unit: string }[]; labour: number; fixed: number; upkeep: number; interest: number; loanInterest: number; events: number; capex: number; repaid: number; strike: boolean }
export interface Month { m: number; quay: number; yard: number; gate: number; wait: number; turn: number; cash: number; profit: number; moves: number; services: number; money: Money | null }
/** A service's weekly berth window. Hours from Monday 00:00; cranes = what she gets, peak = what she could use. */
export interface Window { /** clash: hours this window overlaps others on its berth (one of the two ships waits). */ name: string; berth: 0 | 1; start: number; dur: number; work: number; cranes: number; wants: number; granted: number; clash: number }
export interface Week { windows: Window[]; demand: number[]; peak: number; peakAt: number; have: number }
/** What sets a ship's moves an hour: cranes she gets against what she needs, and factors (1 = no loss) that slow each crane. */
export interface Limit { needs: number; canTake: number; onQuay: number; granted: number; craneRate: number; tractor: number; yard: number; yardFull: number; rs: number; deep: number; priority: boolean }
/** What the kit should be for a month's load, against what you'll have then. */
export interface Need { cranes: number; tractors: number; blocks: number; rs: number; lanes: number; depth: number; plugs: number }
export type Kit = { cranes: number; used: number; rs: number; tractors: number; blocks: number; lanes: number; depth: number; racks: number; power: boolean; out: number };
export interface Radio { m: number; who: string; text: string; tone: 'info' | 'warn' | 'bad' | 'ok' }
/** One ship of the month just played, for the playback: her berth window, her week's moves, cranes and rate. */
export interface PlayShip { name: string; line: string; loa: number; berth: 0 | 1; start: number; moves: number; c: number; perCrane: number; mph: number; promise: number; prio: boolean }
/** The month just played, as the sim worked it out, for the playback and the month report. */
export interface Played {
  m: number; ships: PlayShip[]; have: number; yard: number; gate: number; turn: number; wait: number; plugsShort: number;
  event: { kind: EvKind; title: string; answer: string; label: string; damage: boolean } | null; strike: boolean;
  sat: { name: string; line: string; before: number; after: number }[]; rev: number; cost: number; profit: number; news: Radio[];
}
/** One hour of the played week: each ship's phase, berth, cranes on her and moves left. */
export interface Frame { h: number; storm: boolean; ships: { i: number; k: number; phase: 'sea' | 'anchor' | 'moor' | 'work' | 'unmoor' | 'gone'; cranes: number; left: number; waited: number }[] }
export type Cmd = { c: 'order'; kind: Kind } | { c: 'cancel'; i: number } | { c: 'bid'; tender: number; level: Level | 'none'; offer?: -10 | 0 | 10; deal?: boolean }
  | { c: 'counter'; tender: number; accept: boolean } | { c: 'loan'; tender: number; amount: number } | { c: 'answer'; event: number; key: string } | { c: 'next' };

export const REALISM = [
  ['REAL', 'Quay cranes are built to order, typically more than a year from order to commissioning; buying second-hand from another terminal is faster but the crane is older (lead times here are compressed and UNVERIFIED).'],
  ['REAL', 'A berth that is busy more than about 60–70% of the time starts making ships wait, and the wait grows steeply as it fills (queueing). The same goes for a yard much over 70–80% full.'],
  ['REAL', 'Shipping lines choose terminals on productivity, waiting time and price, and move services when a terminal can\'t keep up. New services are often tendered.'],
  ['REAL', 'Bigger ships need more cranes and deeper water; terminals dredge to keep the big calls.'],
  ['REAL', 'Each service calls once a week in a fixed berth window agreed with the line; several ships can be alongside at once, so cranes are sized for the busiest overlap, not just the biggest ship.'],
  ['SIMPLIFIED', 'A month is one turn; yard and gate are each one number (how full); each service calls once a week, on time, with the same moves; the terminal sets the windows to avoid clashes; lines judge you once a month.'],
  ['SIMPLIFIED', 'Ships come only from tenders. Good service (short waits, moves an hour as promised) raises your rating, which wins tenders; spare kit on its own brings no ships. Boxes per call grow slowly on every service.'],
  ['REAL', 'Terminals pay for big kit with long-term loans, and banks lend against signed contracts (contracted volume). Lines sometimes put money into a terminal\'s cranes or berth in return for priority or a dedicated berth.'],
  ['REAL', 'Tenders are negotiated, not just priced: the productivity you promise (moves an hour) and berth priority are terms, and a line may come back with a counter-offer.'],
  ['REAL', 'Reefer (refrigerated) boxes need a powered plug in the yard; terminals charge per box per day, and more racks can mean a bigger power supply. Storms stop cranes at a wind limit; lines in an alliance renegotiate as a group; rivals undercut on price.'],
  ['SIMPLIFIED', 'Breakdowns come only as event cards (one crane, a fixed repair choice); otherwise kit always works. Real terminals lose some kit to repairs all the time and keep spares.'],
  ['SIMPLIFIED', 'Labour is paid by the move (really by the shift, per gang); no tax, depreciation or rent. A strike loses a quarter of a month\'s moves.'],
  ['SIMPLIFIED', 'Loans: one 10-year loan per signed service, fixed rate, repaid monthly; the debt left is taken off the terminal\'s value at the end. Priority on the quay: the co-funding line\'s ship gets her cranes first in any overlap.'],
  ['INVENTED', 'All prices, costs, lead times, block sizes, growth, how fast lines lose patience, the tenders and their timing, the score; the loan rate and cover, the reefer charge and shares, the events, their timing and their odds.'],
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
  cranes = 2; usedCranes = 0; rs = 4; tractors = 10; blocks = 4; lanes = 2; depthB1 = 15; racks = 1; power = false;
  labourPerMove = LABOUR_PER_MOVE;
  orders: Order[] = [];
  loans: Loan[] = [];
  events: Event[] = [];
  /** Cranes out of service: from month, back in month `until`. */
  outages: { from: number; until: number }[] = [];
  private strikeAt = -1;
  /** The month just played (null before the first Next month). */
  played: Played | null = null;
  private evDone: Played['event'] = null;
  private evRng: Rng;
  private evPlan: { m: number; kind: EvKind }[] = [];
  private evCost = 0;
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
    this.addService('North Sea Express', 'Northline', 1100, 294, 13.0, 92, 70, 50, 0.05);
    this.addService('Iberia Shuttle', 'Merida', 700, 210, 11.0, 95, 65, 40, 0.10);
    this.addService('Baltic Feeder', 'Kestrel Lines', 450, 170, 9.5, 98, 75, 30, 0.04);
    // Tenders over the three years: a new service asks for bids, decides at "closes", starts "startsIn" later.
    const t0 = r.int(3, 5), t1 = r.int(10, 13), t2 = r.int(18, 22), t3 = r.int(26, 29);
    this.addTender('Med Loop', 'Merida', 800, 260, 12.0, 55, t0, 3, 4, 0.14);
    this.addTender('Asia–Europe 4', 'Orient Star', 1700, 366, 15.5, 85, t1, 3, 6, 0.07);
    this.addTender('Scandi Link', 'Kestrel Lines', 600, 190, 10.0, 40, t2, 2, 3, 0.05);
    this.addTender('Transatlantic 2', 'Northline', 1300, 300, 13.5, 60, t3, 3, 4, 0.06);
    this.recession = [r.int(14, 17), 0]; this.recession[1] = this.recession[0] + r.int(3, 5);
    this.upsizeAt = r.int(20, 24);
    // Events: their own random stream, so the tenders and the market are the same whatever you answer.
    this.evRng = new Rng(seed * 104729 + 3);
    const kinds: EvKind[] = ['bunch', 'breakdown', 'rival', 'storm', 'pay', 'alliance'];
    for (let i = kinds.length - 1; i > 0; i--) { const j = this.evRng.int(0, i); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
    for (let m = this.evRng.int(3, 5), i = 0; m < MONTHS - 1; m += this.evRng.int(3, 5), i++) this.evPlan.push({ m, kind: kinds[i % kinds.length] });
    this.say('Board', 'Coldharbour is yours for three years. Grow it, keep the lines, don\'t run out of cash. Each month: order what you need, bid for new services, then Next month.', 'info');
    this.snapshot(0);
  }
  private addService(name: string, line: string, moves: number, loa: number, draught: number, price: number, sat: number, promise: number, reefer: number, priority = false): Service {
    const s: Service = { id: this.services.length, name, line, moves, loa, draught, price, sat, leaving: -1, joined: this.m, promise, reefer, priority };
    this.services.push(s); return s;
  }
  private addTender(name: string, line: string, moves: number, loa: number, draught: number, promise: number, opens: number, len: number, startsIn: number, reefer: number): void {
    this.tenders.push({ id: this.tenders.length, name, line, moves, loa, draught, promise, reefer, opens, closes: opens + len, startsIn, bid: null, offer: 0, deal: false, counter: null, result: null });
  }
  /** Chance a bid wins: price, your lines' rating, the moves an hour you promise against the ask, and a co-funding deal. */
  winChance(t: Pick<Tender, 'bid' | 'offer' | 'deal'>): number {
    if (!t.bid) return 0;
    const base = t.bid === 'low' ? 0.65 : t.bid === 'fair' ? 0.45 : 0.2;
    const offer = t.offer === 10 ? 0.12 : t.offer === -10 ? -0.15 : 0;
    return Math.max(0.05, Math.min(0.95, base + (this.reputation() - 60) / 100 + offer + (t.deal ? 0.1 : 0)));
  }
  /** What the bank will lend against a signed service: `cover` years of its contribution (revenue less labour), in £0.5m steps. */
  loanLimit(t: Tender): number {
    if (t.result !== 'won' || this.loans.some((l) => l.tender === t.id)) return 0;
    const s = this.services.find((x) => x.name === t.name);
    if (!s || s.leaving === -2 || s.leaving >= 0) return 0;
    return Math.floor((s.moves * 52 * (s.price - this.labourPerMove) / 1e6) * LOAN.cover * 2) / 2;
  }
  /** What the bank would lend against an open tender if it were won at the price bid (or the fair price): the same rule as loanLimit. */
  loanIfWon(t: Tender): number {
    if (t.result) return 0;
    const price = t.bid ? PRICE[t.bid] : PRICE.fair;
    return Math.floor((t.moves * 52 * (price - this.labourPerMove) / 1e6) * LOAN.cover * 2) / 2;
  }
  /** Monthly payment (interest and principal) on a loan of `p` £m. */
  static payment(p: number): number { const r = LOAN.rate / 12, n = LOAN.years * 12; return (p * r) / (1 - (1 + r) ** -n); }
  debt(): number { return this.loans.reduce((a, l) => a + l.balance, 0); }
  /** The event card open this month, if any. */
  openEvent(): Event | null { const e = this.events[this.events.length - 1]; return e && e.m === this.m && !this.done ? e : null; }
  say(who: string, text: string, tone: Radio['tone']): void { this.radio.push({ m: this.m, who, text, tone }); }

  // ---------------------------------------------------------------- capacity model
  get allCranes(): number { return this.cranes + this.usedCranes; }
  /** Active services this month (signed and not yet gone). */
  active(): Service[] { return this.services.filter((s) => s.joined <= this.m && s.leaving !== -2); }
  volumeFactor(m = this.m): number { return m >= this.recession[0] && m < this.recession[1] ? 0.85 : 1 + Math.min(m, 36) * GROWTH; }
  /** What a planner can expect for a future month: trend growth, or today's slump carrying on. It can't see a slump coming. */
  planVolume(m: number): number { return m <= this.m ? this.volumeFactor(m) : this.volumeFactor(this.m) < 1 ? this.volumeFactor(this.m) : 1 + Math.min(m, 36) * GROWTH; }
  /** Load on quay, yard and gate (0..), wait at anchor (h), truck turn (min), achieved moves an hour per service. */
  load(services: Service[] = this.active(), m = this.m, kit: Kit = this.kit(), vf = this.volumeFactor(m)): { quay: number; yard: number; gate: number; wait: number; turn: number; mph: number[]; moves: number; eff: number; wk: Week; why: Limit[]; plugsNeed: number; plugsHave: number; reeferShort: number; base: { c: number; perCrane: number; moves: number }[] } {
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
    const wk = this.week(services, base, Math.max(1, cr), services.map((s) => s.priority));
    services.forEach((_, i) => {
      // A ship squeezed out by a priority ship is worked in the gaps (SIMPLIFIED: a quarter of a crane at least).
      const g = cr ? Math.max(0.25, wk.windows[i].granted) : 0.5;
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
      tractor: base[i].tractor, yard: yardEff, yardFull: yard, rs: 0.6 + 0.4 * rsEff, deep: base[i].deep, priority: s.priority,
    }));
    // Reefers: average plugs in use is reefer boxes a week × days plugged in ÷ 7.
    const plugsNeed = services.reduce((a, s) => a + s.moves * vf * s.reefer, 0) * REEFER.dwell / 7;
    const plugsHave = plugsOf(kit);
    const reeferShort = plugsNeed > 0 ? Math.max(0, 1 - plugsHave / plugsNeed) : 0;
    return { quay, yard, gate, wait, turn, mph, moves, eff: Math.min(yardEff, 0.6 + 0.4 * rsEff), wk, why, plugsNeed, plugsHave, reeferShort, base };
  }
  /**
   * The weekly berth windows (SIMPLIFIED): the biggest ships are placed first, each in the 4-hour slot and berth that
   * clashes least (berth overlap first, then cranes wanted over the cranes there are). Placement is kept per set of
   * services, so windows don't jump about month to month. Cranes are shared where wants exceed what there is.
   */
  week(services: { name: string; loa: number }[], base: { c: number; perCrane: number; moves: number }[], have: number, prio: boolean[] = []): Week {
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
    const pd = new Array(WEEK_H).fill(0); // cranes wanted by priority ships (a co-funding line): they're served first
    for (let i = 0; i < n; i++) for (const h of hours(i)) { demand[h] += base[i].c; if (prio[i]) pd[h] += base[i].c; }
    const share = (i: number, h: number) => prio[i] ? Math.min(1, have / Math.max(1, pd[h])) : Math.min(1, Math.max(0, have - pd[h]) / Math.max(1, demand[h] - pd[h]));
    const windows: Window[] = services.map((s, i) => {
      const hs = hours(i);
      const granted = hs.length ? hs.reduce((a, h) => a + base[i].c * share(i, h), 0) / hs.length : base[i].c;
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
      plugs: Math.ceil(l.plugsNeed / 0.85), // some spare: reefers bunch with the ships
    };
  }
  /** Services calling in month m: signed and still here, plus (optionally) tenders you're bidding for or have won. */
  servicesAt(m: number, withBids = true): Service[] {
    const sv = this.services.filter((s) => s.joined <= m && s.leaving !== -2 && !(s.leaving >= 0 && s.leaving <= m))
      .map((s) => (this.m < this.upsizeAt && this.m >= this.upsizeAt - 10 && s.name === 'North Sea Express' && m >= this.upsizeAt ? { ...s, loa: 366, draught: 15.8, moves: Math.round(s.moves * 1.35), promise: 85 } : s));
    const extra = withBids ? this.tenders.filter((t) => (t.result === 'won' || (t.result === null && t.bid !== null)) && t.closes + t.startsIn <= m)
      .map((t) => ({ id: -1, name: t.name, line: t.line, moves: t.moves, loa: t.loa, draught: t.draught, price: t.bid ? PRICE[t.bid] : 0, sat: 70, leaving: -1, joined: t.closes + t.startsIn, promise: t.promise + t.offer, reefer: t.reefer, priority: t.deal })) : [];
    const won = new Set(this.services.map((s) => s.name));
    return [...sv, ...extra.filter((x) => !won.has(x.name))];
  }
  /** The berth windows of a typical week in month m (now: what's calling; later: the forecast with your bids). */
  weekAt(m = this.m, withBids = true): Week {
    return m <= this.m ? this.load().wk : this.load(this.servicesAt(m, withBids), m, this.kit(m), this.planVolume(m)).wk;
  }
  /** Northline's bigger ships, once announced: month, or -1. */
  upsizeKnown(): number { return this.m >= this.upsizeAt - 10 ? this.upsizeAt : -1; }
  /** Kit in month m: what you own, plus orders delivered by then, less cranes out of service then. */
  kit(m = this.m): Kit {
    const k: Kit = { cranes: this.cranes, used: this.usedCranes, rs: this.rs, tractors: this.tractors, blocks: this.blocks, lanes: this.lanes, depth: this.depthB1, racks: this.racks, power: this.power, out: 0 };
    for (const o of this.orders) if (o.arrives <= m) addKit(k, o.kind);
    for (const o of this.outages) if (o.from <= m && m < o.until) { k.out++; if (k.cranes > 0) k.cranes--; else if (k.used > 0) k.used--; }
    return k;
  }
  upkeep(k = this.kit()): number {
    return FIXED_MONTH + (k.cranes + (k.out > 0 ? k.out : 0)) * CATALOGUE.crane.upkeep + k.used * CATALOGUE.usedCrane.upkeep + k.rs * CATALOGUE.rs.upkeep + (k.tractors / 2) * CATALOGUE.tractor.upkeep + k.blocks * CATALOGUE.block.upkeep + k.lanes * CATALOGUE.lane.upkeep
      + k.racks * CATALOGUE.reefer.upkeep + (k.power ? CATALOGUE.power.upkeep : 0);
  }
  /** Forecast: load per future month with signed services, kit on order, and (optionally) the tenders you're bidding for. */
  forecast(withBids = true): { m: number; quay: number; yard: number; gate: number; short: number; reefer: number }[] {
    const out = [];
    for (let m = this.m; m <= MONTHS; m++) {
      const all = this.servicesAt(m, withBids);
      const l = this.load(all, m, this.kit(m), this.planVolume(m));
      // Moves an hour short of what the lines were promised, summed (the forecast knows about announced bigger ships).
      const short = all.reduce((a, x, i) => a + Math.max(0, this.promiseAt(x, m) - l.mph[i]), 0);
      out.push({ m, quay: l.quay, yard: l.yard, gate: l.gate, short, reefer: l.reeferShort });
    }
    return out;
  }

  /**
   * Money forecast, month by month to the end: revenue and running costs from the ships due (signed, and the tenders
   * you're bidding for if withBids) at trend volumes, the kit you'll have, loan payments and balances due on delivery.
   * The planner's estimate: no events, no slump it can't see, every bid won, no line leaving unless it has given notice.
   */
  moneyForecast(withBids = true): { m: number; rev: number; cost: number; cash: number }[] {
    let cash = this.cash;
    const loans = this.loans.map((l) => ({ ...l }));
    const out = [{ m: this.m, rev: NaN, cost: NaN, cash }];
    for (let m = this.m; m < MONTHS; m++) {
      const sv = this.servicesAt(m, withBids), vf = this.planVolume(m), k = this.kit(m), l = this.load(sv, m, k, vf);
      const moves = sv.reduce((a, s) => a + s.moves * vf * WEEKS_PER_MONTH, 0);
      const rev = sv.reduce((a, s) => a + (s.moves * vf * WEEKS_PER_MONTH * s.price) / 1e6, 0) + (Math.min(l.plugsNeed, l.plugsHave) * DAYS_PER_MONTH * REEFER.perDay) / 1e6;
      let li = 0, pr = 0;
      for (const ln of loans) { if (ln.balance <= 1e-9) continue; const i = ln.balance * LOAN.rate / 12, p = Math.min(ln.balance, ln.payment - i); li += i; pr += p; ln.balance -= p; }
      const cost = (moves * this.labourPerMove) / 1e6 + this.upkeep(k) + (cash < 0 ? -cash * 0.015 : 0) + li;
      const due = this.orders.filter((o) => o.arrives === m + 1).reduce((a, o) => a + o.balance, 0);
      cash += rev - cost - pr - due;
      out.push({ m: m + 1, rev, cost, cash });
    }
    return out;
  }

  // ---------------------------------------------------------------- commands
  command(cmd: Cmd): string | null { const m = this.m, e = this.apply(cmd); if (!e) this.log.push({ m, cmd }); return e; }
  private apply(cmd: Cmd): string | null {
    if (this.done) return 'the three years are up';
    if (cmd.c === 'order') {
      const why = this.orderBlock(cmd.kind); if (why) return why;
      const it = CATALOGUE[cmd.kind], dep = it.cost * DEPOSIT;
      this.cash -= dep; this.spent += it.cost; this.capexMonth += dep;
      this.orders.push({ kind: cmd.kind, arrives: this.m + it.lead, balance: it.cost - dep });
      return null;
    }
    if (cmd.c === 'cancel') {
      const o = this.orders[cmd.i]; if (!o) return 'no such order';
      if (o.arrives - this.m <= 1) return 'too late to cancel: it\'s being delivered';
      if (o.kind === 'power' && this.racks + this.orders.filter((x) => x.kind === 'reefer').length > REEFER.racksNoPower) return 'racks on order need the substation: cancel those first';
      this.spent -= CATALOGUE[o.kind].cost; this.orders.splice(cmd.i, 1); // the deposit is lost
      return null;
    }
    if (cmd.c === 'bid') {
      const t = this.tenders[cmd.tender]; if (!t) return 'no such tender';
      if (this.m < t.opens || this.m >= t.closes || t.result) return 'that tender is not open';
      t.bid = cmd.level === 'none' ? null : cmd.level;
      if (cmd.offer !== undefined) t.offer = cmd.offer;
      if (cmd.deal !== undefined) t.deal = cmd.deal;
      return null;
    }
    if (cmd.c === 'counter') {
      const t = this.tenders[cmd.tender];
      if (!t || !t.counter || t.counter.m !== this.m || t.result) return 'no counter-offer to answer';
      if (!cmd.accept) { this.loseCounter(t, 'you turned down the counter-offer'); return null; }
      if (t.counter.kind === 'price') t.bid = t.bid === 'high' ? 'fair' : 'low'; else t.offer = t.offer === -10 ? 0 : 10;
      t.counter = null;
      this.win(t, this.m + t.startsIn);
      return null;
    }
    if (cmd.c === 'loan') {
      const t = this.tenders[cmd.tender]; if (!t) return 'no such service';
      const lim = this.loanLimit(t);
      if (lim <= 0) return 'the bank lends only once against a signed service that is staying';
      if (!(cmd.amount > 0) || cmd.amount > lim + 1e-9) return `the bank will lend up to £${lim.toFixed(1)}m against ${t.name}`;
      this.cash += cmd.amount;
      this.loans.push({ tender: t.id, name: t.name, principal: cmd.amount, balance: cmd.amount, payment: GrowSim.payment(cmd.amount), from: this.m });
      this.say('Bank', `£${cmd.amount.toFixed(1)}m lent against ${t.name}: ${LOAN.years} years at ${(LOAN.rate * 100).toFixed(0)}%, £${GrowSim.payment(cmd.amount).toFixed(2)}m a month.`, 'info');
      return null;
    }
    if (cmd.c === 'answer') {
      const e = this.events[cmd.event];
      if (!e || e.m !== this.m || this.done) return 'that event is closed';
      if (!e.opts.some((o) => o.key === cmd.key)) return 'no such answer';
      e.answer = cmd.key; return null;
    }
    this.endMonth();
    return null;
  }
  /** Why an order would be refused now, or null if it would go through. The view shows this on the button before you click. */
  orderBlock(kind: Kind): string | null {
    if (this.done) return 'the three years are up';
    const it = CATALOGUE[kind]; if (!it) return 'no such item';
    if (kind === 'dredge' && (this.depthB1 >= 16 || this.orders.some((o) => o.kind === 'dredge'))) return 'B1 is already being dredged';
    if (kind === 'usedCrane' && this.usedCranes + this.orders.filter((o) => o.kind === 'usedCrane').length >= 2) return 'the sister terminal has no more cranes to spare';
    if (kind === 'power' && (this.power || this.orders.some((o) => o.kind === 'power'))) return 'the substation is already upgraded or on order';
    if (kind === 'reefer' && this.racks + this.orders.filter((o) => o.kind === 'reefer').length >= REEFER.racksNoPower && !this.power && !this.orders.some((o) => o.kind === 'power')) return `a rack beyond ${REEFER.racksNoPower} needs the substation upgrade first (it can be on order)`;
    const dep = it.cost * DEPOSIT;
    if (this.cash - dep < -this.overdraft()) return `Not enough cash: the ${it.name.toLowerCase()} needs a £${dep.toFixed(1)}m deposit and you can spend £${Math.max(0, this.spendable()).toFixed(1)}m (cash plus the £${this.overdraft()}m overdraft).`;
    return null;
  }
  /** What can still be spent this month: cash down to the overdraft limit. */
  spendable(): number { return this.cash + this.overdraft(); }
  overdraft(): number { return 4; } // INVENTED: £4m bank overdraft at 1.5% a month

  private endMonth(): void {
    this.resolveEvent();
    const l = this.load();
    // Money: revenue from moves and reefer plugs, labour, upkeep, interest; loan repayments and kit paid apart.
    const vf = this.volumeFactor(), strike = this.strikeAt === this.m, lostShare = strike ? 0.25 : 0;
    const revs = this.active().map((s) => { const mv = s.moves * vf * WEEKS_PER_MONTH * (1 - lostShare); return { name: s.name, moves: mv, price: s.price, amount: (mv * s.price) / 1e6, unit: 'moves' }; });
    const boxMoves = revs.reduce((a, r) => a + r.moves, 0);
    const plugDays = Math.min(l.plugsNeed, l.plugsHave) * DAYS_PER_MONTH * (1 - lostShare);
    if (plugDays > 0) revs.push({ name: 'Reefer plugs', moves: plugDays, price: REEFER.perDay, amount: (plugDays * REEFER.perDay) / 1e6, unit: 'plug-days' });
    const rev = revs.reduce((a, r) => a + r.amount, 0);
    const labour = (boxMoves * this.labourPerMove) / 1e6;
    const upkeepAll = this.upkeep();
    const interest = this.cash < 0 ? -this.cash * 0.015 : 0;
    let loanInterest = 0, repaid = 0;
    for (const ln of this.loans) {
      if (ln.balance <= 1e-9) continue;
      const i = ln.balance * LOAN.rate / 12, p = Math.min(ln.balance, ln.payment - i);
      loanInterest += i; repaid += p; ln.balance -= p;
    }
    const events = this.evCost; this.evCost = 0;
    const profit = rev - labour - upkeepAll - interest - loanInterest - events;
    this.cash += profit - repaid;
    const money: Money = { rev: revs, labour, fixed: FIXED_MONTH, upkeep: upkeepAll - FIXED_MONTH, interest, loanInterest, events, capex: this.capexMonth, repaid, strike };
    this.capexMonth = 0;
    // Lines judge the month.
    const act = this.active();
    const before = act.map((s) => s.sat), radio0 = this.radio.length, m0 = this.m;
    act.forEach((s, i) => {
      const short = Math.max(0, s.promise - l.mph[i]);
      const d = 2 - Math.max(0, l.wait - 6) * 0.7 - short * 0.6 - Math.max(0, l.turn - 60) / 12 - (s.price > 100 ? 1 : 0) - (s.reefer > 0 ? l.reeferShort * 10 : 0) - (strike ? 5 : 0);
      s.sat = Math.max(0, Math.min(100, s.sat + Math.max(-10, d))); // lines lose patience over months, not overnight
      const rs = s.reefer > 0 ? l.reeferShort : 0;
      if (s.leaving === -1 && s.sat < 30) { s.leaving = this.m + 3; this.say(s.line, `${s.name} is moving to another port in 3 months: ${why(l, short, rs)}.`, 'bad'); }
      else if (s.leaving >= 0 && s.sat >= 45) { s.leaving = -1; this.say(s.line, `${s.name} will stay after all.`, 'ok'); }
      else if (s.leaving === -1 && s.sat < 45 && d < 0) this.say(s.line, `Unhappy with ${s.name}: ${why(l, short, rs)}.`, 'warn');
    });
    for (const s of act) if (s.leaving >= 0 && s.leaving <= this.m + 1) { s.leaving = -2; this.lost.push(s.name); this.say(s.line, `${s.name} has gone.`, 'bad'); }
    this.m++;
    // Deliveries: the balance falls due.
    for (const o of this.orders.filter((x) => x.arrives === this.m)) {
      this.cash -= o.balance; this.capexMonth += o.balance; addKitTo(this, o.kind);
      if (o.kind === 'reefer' && !this.power && this.racks > REEFER.racksNoPower) this.say('Projects', `Reefer rack ${this.racks} is in, but stays dark until the substation upgrade is done.`, 'warn');
      this.say('Projects', `${CATALOGUE[o.kind].name} delivered${o.kind === 'crane' || o.kind === 'usedCrane' ? ' and commissioned' : ''}. £${o.balance.toFixed(1)}m balance paid.`, 'ok');
    }
    this.orders = this.orders.filter((x) => x.arrives > this.m);
    // Tenders. A counter-offer left unanswered lapses.
    for (const t of this.tenders) if (t.counter && t.counter.m < this.m && !t.result) this.loseCounter(t, 'no answer to the counter-offer');
    for (const t of this.tenders) {
      if (t.opens === this.m) this.say(t.line, `Tender: ${t.name}, ${t.moves} moves a week, ships up to ${t.loa} m and ${t.draught} m draught, from month ${t.closes + t.startsIn}. Bids close month ${t.closes}.`, 'info');
      if (t.closes === this.m && !t.result) {
        if (!t.bid) { t.result = 'lost'; this.say(t.line, `${t.name} went to another port (no bid).`, 'info'); continue; }
        const rep = this.reputation();
        const p = this.winChance(t), r = this.rng.next();
        if (r < p) this.win(t, this.m + t.startsIn);
        else if (r < p + 0.25 && (t.bid !== 'low' || t.offer < 10)) {
          // A near miss: the line comes back with one condition (REAL practice: negotiation after the first round).
          t.counter = { kind: t.bid !== 'low' ? 'price' : 'promise', m: this.m };
          const ask = t.counter.kind === 'price' ? `£${PRICE[t.bid === 'high' ? 'fair' : 'low']} a move` : `${t.promise + t.offer + 10} moves an hour`;
          this.say(t.line, `${t.name}: you're close. We'd sign at ${ask}. Answer this month.`, 'warn');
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
    const kNow = this.kit(m0);
    this.played = {
      m: m0, have: kNow.cranes + kNow.used, yard: l.yard, gate: l.gate, turn: l.turn, wait: l.wait, plugsShort: l.reeferShort,
      ships: act.map((s, i) => ({ name: s.name, line: s.line, loa: s.loa, berth: l.wk.windows[i].berth, start: l.wk.windows[i].start, moves: l.base[i].moves, c: l.base[i].c, perCrane: l.base[i].perCrane, mph: l.mph[i], promise: s.promise, prio: s.priority })),
      event: this.evDone, strike, sat: act.map((s, i) => ({ name: s.name, line: s.line, before: before[i], after: s.sat })),
      rev, cost: rev - profit, profit, news: this.radio.slice(radio0),
    };
    this.evDone = null;
    if (this.m >= MONTHS) { this.done = true; this.say('Board', 'Three years. Time to count.', 'info'); }
    else this.openEvents();
  }
  private win(t: Tender, joined: number): void {
    t.result = 'won';
    const s = this.addService(t.name, t.line, t.moves, t.loa, t.draught, PRICE[t.bid!], 65, t.promise + t.offer, t.reefer, t.deal);
    s.joined = joined;
    let deal = '';
    if (t.deal) {
      // The line pays toward a new crane, ordered now; her ships get their cranes first.
      const it = CATALOGUE.crane, dep = it.cost * DEPOSIT;
      this.cash += DEAL_FUND - dep; this.spent += it.cost; this.capexMonth += dep;
      this.orders.push({ kind: 'crane', arrives: this.m + it.lead, balance: it.cost - dep });
      deal = ` ${t.line} pays £${DEAL_FUND}m toward a new crane, ordered now (arrives month ${this.m + it.lead}); her ships get their cranes first.`;
    }
    this.say(t.line, `You won ${t.name} at £${PRICE[t.bid!]} a move, ${t.promise + t.offer} moves an hour. First call month ${joined}.${deal}`, 'ok');
  }
  private loseCounter(t: Tender, why: string): void { t.counter = null; t.result = 'lost'; this.say(t.line, `${t.name} went to a rival (${why}).`, 'warn'); }

  // ---------------------------------------------------------------- events: one card every few months, answered or left
  private openEvents(): void {
    const plan = this.evPlan.find((p) => p.m === this.m);
    if (!plan) return;
    const act = this.active().filter((s) => s.leaving === -1), r = this.evRng;
    const pick = (xs: Service[]) => xs[r.int(0, xs.length - 1)];
    const k = this.kit();
    let e: Omit<Event, 'kind' | 'm' | 'answer'> | null = null;
    if (plan.kind === 'bunch' && act.length >= 2) {
      const a = pick(act), b = pick(act.filter((x) => x !== a));
      e = { who: 'Duty manager', title: 'Two ships arriving together', a: a.name, b: b.name, def: 'a',
        text: `${a.name} and ${b.name} are both running a day late after weather in the Bay, and will arrive within hours of each other this week.`,
        opts: [{ key: 'ot', label: 'Extra gangs on overtime', detail: 'Work both at once: £0.12m, no harm to either line.' },
          { key: 'a', label: `${a.name} first`, detail: `${b.name} waits about 20 h: ${b.line} −5 rating.` },
          { key: 'b', label: `${b.name} first`, detail: `${a.name} waits about 20 h: ${a.line} −5 rating.` }] };
    } else if (plan.kind === 'alliance' && act.length) {
      const a = act.reduce((x, y) => (y.moves > x.moves ? y : x));
      e = { who: a.line, title: 'Alliance review', a: a.name, b: '', def: 'no',
        text: `${a.line} is joining an alliance that is reviewing every port it uses. To keep ${a.name} (£${a.price} a move, ${a.promise} moves an hour) in the network, they want better terms.`,
        opts: [{ key: 'price', label: `£6 off a move`, detail: `£${a.price - 6} a move from now on: about £${((a.moves * WEEKS_PER_MONTH * 6) / 1e6).toFixed(2)}m a month less.` },
          { key: 'promise', label: '10 more moves an hour', detail: `Promise ${a.promise + 10} an hour: needs ${cranesFor({ loa: a.loa, promise: a.promise + 10 })} cranes on her.` },
          { key: 'no', label: 'Keep the contract as it is', detail: `${a.line} −8 rating.` }] };
    } else if (plan.kind === 'rival' && act.length) {
      const a = pick(act), cut = Math.max(70, a.price - 10);
      e = { who: a.line, title: 'A rival undercuts you', a: a.name, b: '', def: 'hold',
        text: `A rival port has offered ${a.line} £${cut} a move for ${a.name}. They'd rather stay, but not at any price.`,
        opts: [{ key: 'match', label: `Match: £${cut} a move`, detail: `About £${((a.moves * WEEKS_PER_MONTH * (a.price - cut)) / 1e6).toFixed(2)}m a month less, no harm to the rating.` },
          { key: 'half', label: `Meet halfway: £${Math.round((a.price + cut) / 2)}`, detail: `Half the cut; ${a.line} −4 rating.` },
          { key: 'hold', label: `Hold at £${a.price}`, detail: `${a.line} −10 rating: good service has to carry it.` }] };
    } else if (plan.kind === 'storm' && k.cranes + k.used > 0) {
      e = { who: 'Harbour master', title: 'Gale warning', a: '', b: '', def: 'stop',
        text: 'Gusts over the cranes\' wind limit are forecast for Thursday. Cranes must be stopped and tied down before the limit.',
        opts: [{ key: 'stop', label: 'Stop and tie down early', detail: 'Lose half a day\'s work: £0.10m, every line −1.' },
          { key: 'work', label: 'Work on to the limit', detail: 'No loss if the forecast holds; about 1 in 4 a crane is damaged and out for the month.' }] };
    } else if (plan.kind === 'breakdown' && k.cranes + k.used > 0) {
      e = { who: 'Engineering', title: 'Crane gearbox failed', a: '', b: '', def: 'std',
        text: `A quay crane's hoist gearbox has failed. You have ${k.cranes + k.used} cranes.`,
        opts: [{ key: 'express', label: 'Fly in parts', detail: '£0.45m: back in a few days, hardly any lost work.' },
          { key: 'std', label: 'Normal parts', detail: '£0.12m: out for the month.' }] };
    } else if (plan.kind === 'pay') {
      e = { who: 'Union', title: 'Pay claim', a: '', b: '', def: 'refuse',
        text: `The dockers' union asks for 6% more pay (labour is £${this.labourPerMove.toFixed(1)} a move).`,
        opts: [{ key: 'accept', label: 'Accept 6%', detail: `£${(this.labourPerMove * 1.06).toFixed(1)} a move from now on.` },
          { key: 'three', label: 'Offer 3%', detail: `£${(this.labourPerMove * 1.03).toFixed(1)} a move; about 1 in 4 they strike for a week next month anyway.` },
          { key: 'refuse', label: 'Refuse', detail: 'About 1 in 2 they strike for a week next month: a quarter of the month\'s moves lost, every line −5.' }] };
    }
    if (!e) return;
    this.events.push({ kind: plan.kind, m: this.m, answer: null, ...e });
    this.say(e.who, `${e.title}: ${e.text}`, 'warn');
  }
  /** At Next month: the answer (or the default) takes effect. */
  private resolveEvent(): void {
    const e = this.openEvent();
    if (!e) return;
    const key = e.answer ?? e.def, r = this.evRng, by = (n: string) => this.services.find((s) => s.name === n);
    const hit = (s: Service | undefined, d: number) => { if (s) s.sat = Math.max(0, Math.min(100, s.sat + d)); };
    const left = e.answer ? '' : ' (no answer: the default)';
    if (e.kind === 'bunch') { if (key === 'ot') this.evCost += 0.12; else hit(by(key === 'a' ? e.b : e.a), -5); }
    if (e.kind === 'alliance') { const s = by(e.a); if (s) { if (key === 'price') s.price -= 6; else if (key === 'promise') s.promise += 10; else hit(s, -8); } }
    else if (e.kind === 'rival') { const s = by(e.a); if (s) { const cut = Math.max(70, s.price - 10); if (key === 'match') s.price = cut; else if (key === 'half') { s.price = Math.round((s.price + cut) / 2); hit(s, -4); } else hit(s, -10); } }
    let damage = false;
    if (e.kind === 'storm') {
      if (key === 'stop') { this.evCost += 0.1; for (const s of this.active()) hit(s, -1); }
      else if (r.next() < 1 / 4) { damage = true; this.outages.push({ from: this.m, until: this.m + 1 }); this.say('Engineering', 'The gust came early: a crane\'s boom was damaged. Out for the month.', 'bad'); }
      else this.say('Harbour master', 'The gale passed within limits. No damage.', 'ok');
    } else if (e.kind === 'breakdown') {
      if (key === 'express') this.evCost += 0.45;
      else { this.evCost += 0.12; this.outages.push({ from: this.m, until: this.m + 1 }); }
    } else if (e.kind === 'pay') {
      const roll = r.next();
      if (key === 'accept') this.labourPerMove *= 1.06;
      else if (key === 'three') { this.labourPerMove *= 1.03; if (roll < 0.25) this.strikeAt = this.m + 1; }
      else if (roll < 0.5) this.strikeAt = this.m + 1;
      if (this.strikeAt === this.m + 1) this.say('Union', 'The dockers will strike for a week next month.', 'bad');
    }
    const opt = e.opts.find((o) => o.key === key)!;
    this.say(e.who, `${e.title}: ${opt.label}${left}.`, 'info');
    this.evDone = { kind: e.kind, title: e.title, answer: key, label: opt.label, damage };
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
  /** Terminal value: cash, kit at 60% of cost, and three years of the last quarter's profit, less the debt still owed. */
  score(): { total: number; cash: number; kit: number; run: number; debt: number; lost: number; grade: string } {
    const last = this.history.slice(-3), run = last.length ? (last.reduce((a, h) => a + h.profit, 0) / last.length) * 12 : 0;
    const kit = this.spent * 0.6, debt = this.debt();
    const total = Math.round((this.cash + kit + run * 3 - debt) * 10) / 10; // a buyer pays about three years of profit (INVENTED)
    return { total, cash: this.cash, kit, run, debt, lost: this.lost.length, grade: total >= 75 ? 'A' : total >= 55 ? 'B' : total >= 35 ? 'C' : 'D' };
  }
}

/** Hours two weekly windows overlap (the week wraps round). */
function overlap(a: number, da: number, b: number, db: number): number {
  let o = 0;
  for (const sh of [-WEEK_H, 0, WEEK_H]) o += Math.max(0, Math.min(a + da, b + sh + db) - Math.max(a, b + sh));
  return o;
}
function addKit(k: Kit, kind: Kind): void {
  if (kind === 'crane') k.cranes++; else if (kind === 'usedCrane') k.used++; else if (kind === 'rs') k.rs++; else if (kind === 'tractor') k.tractors += 2; else if (kind === 'block') k.blocks++; else if (kind === 'lane') k.lanes++;
  else if (kind === 'reefer') k.racks++; else if (kind === 'power') k.power = true; else k.depth = 16;
}
function addKitTo(s: GrowSim, kind: Kind): void {
  if (kind === 'crane') s.cranes++; else if (kind === 'usedCrane') s.usedCranes++; else if (kind === 'rs') s.rs++; else if (kind === 'tractor') s.tractors += 2; else if (kind === 'block') s.blocks++; else if (kind === 'lane') s.lanes++;
  else if (kind === 'reefer') s.racks++; else if (kind === 'power') s.power = true; else s.depthB1 = 16;
}
/** Working reefer plugs: racks beyond what the yard's power takes stay dark until the substation upgrade. */
export function plugsOf(k: Pick<Kit, 'racks' | 'power'>): number { return (k.power ? k.racks : Math.min(k.racks, REEFER.racksNoPower)) * REEFER.rackPlugs; }
function why(l: { wait: number; turn: number }, short: number, reeferShort = 0): string {
  const r: string[] = [];
  if (reeferShort > 0.02) r.push(`${Math.round(reeferShort * 100)}% of reefers turned away for want of plugs`);
  if (l.wait > 6) r.push(`ships wait ${Math.round(l.wait)} h for a berth`);
  if (short > 0) r.push(`${Math.round(short)} moves an hour under the promise`);
  if (l.turn > 60) r.push(`trucks take ${Math.round(l.turn)} min at the gate`);
  return r.join(', ') || 'the service';
}

// ---------------------------------------------------------------- the month playback
export const MOOR_H = BERTH_OVERHEAD_H / 2;
/**
 * A typical week of the month just played, hour by hour (SIMPLIFIED): each ship arrives at her window's start, waits at
 * anchor while her berth is taken, moors (3 h), is worked by the cranes there are (priority ships first, the rest
 * shared by what they want, at each crane's rate as the sim worked it out), unmoors (3 h) and sails. Two weeks are run
 * so ships still alongside from the week before are there on Monday; the second week is returned. A gale stopped
 * early takes the cranes off for 12 hours on Thursday; a gale that damaged a crane takes one off from Thursday.
 */
export function playWeek(p: Played): Frame[] {
  type Inst = { i: number; k: number; arrive: number; phase: Frame['ships'][number]['phase']; t: number; left: number; waited: number };
  const n = p.ships.length, insts: Inst[] = [];
  for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) insts.push({ i, k, arrive: p.ships[i].start + WEEK_H * k, phase: 'sea', t: 0, left: p.ships[i].moves, waited: 0 });
  insts.sort((a, b) => a.arrive - b.arrive || a.i - b.i);
  const berthBusy: (Inst | null)[] = [null, null], frames: Frame[] = [];
  const stormStop = p.event?.kind === 'storm' && p.event.answer === 'stop', damage = !!p.event?.damage;
  for (let h = 0; h < 2 * WEEK_H; h++) {
    const hw = h % WEEK_H, storm = stormStop && hw >= 84 && hw < 96;
    // Arrivals and berthing, first come first served per berth.
    for (const x of insts) if (x.phase === 'sea' && x.arrive <= h) x.phase = 'anchor';
    for (const x of insts) if (x.phase === 'anchor' && !berthBusy[p.ships[x.i].berth]) { berthBusy[p.ships[x.i].berth] = x; x.phase = 'moor'; x.t = MOOR_H; }
    // Cranes: priority ships first, then the rest shared in proportion to what they want.
    const have = Math.max(0, p.have - (damage && hw >= 84 && h >= WEEK_H ? 1 : 0)) * (storm ? 0 : 1);
    const working = insts.filter((x) => x.phase === 'work');
    const cr = new Map<Inst, number>();
    let avail = have;
    for (const x of working.filter((y) => p.ships[y.i].prio)) { const c = Math.min(p.ships[x.i].c, avail); cr.set(x, c); avail -= c; }
    const rest = working.filter((y) => !p.ships[y.i].prio), want = rest.reduce((a, y) => a + p.ships[y.i].c, 0);
    for (const x of rest) cr.set(x, want ? Math.min(p.ships[x.i].c, (avail * p.ships[x.i].c) / want) : 0);
    if (h >= WEEK_H) frames.push({ h: h - WEEK_H, storm, ships: insts.filter((x) => x.phase !== 'gone' && (x.phase !== 'sea' || x.arrive - h <= 4)).map((x) => ({ i: x.i, k: x.k, phase: x.phase, cranes: cr.get(x) ?? 0, left: x.left, waited: x.waited })) });
    // Advance an hour.
    for (const x of insts) {
      if (x.phase === 'anchor') x.waited++;
      else if (x.phase === 'moor') { if (--x.t <= 0) x.phase = 'work'; }
      else if (x.phase === 'work') { x.left = Math.max(0, x.left - (cr.get(x) ?? 0) * p.ships[x.i].perCrane); if (x.left <= 1e-6) { x.phase = 'unmoor'; x.t = MOOR_H; } }
      else if (x.phase === 'unmoor') { if (--x.t <= 0) { x.phase = 'gone'; berthBusy[p.ships[x.i].berth] = null; } }
    }
  }
  return frames;
}

// ---------------------------------------------------------------- bots, for the debrief and the tests
/** Hands off: buys nothing, bids fair on every tender. */
export function runHandsOff(seed: number): GrowSim {
  const s = new GrowSim(seed);
  while (!s.done) { for (const t of s.tenders) if (s.m >= t.opens && s.m < t.closes && !t.bid) s.command({ c: 'bid', tender: t.id, level: 'fair' }); s.command({ c: 'next' }); }
  return s;
}
/** The careful answer to each card (spend a little to keep the lines), and a loan against a signed service when cash runs low. */
const CAREFUL: Record<string, string> = { bunch: 'ot', alliance: 'price', rival: 'half', storm: 'stop', breakdown: 'express', pay: 'three' };
export function manage(s: GrowSim): void {
  const e = s.openEvent();
  if (e && !e.answer) s.command({ c: 'answer', event: s.events.indexOf(e), key: CAREFUL[e.kind] });
  if (s.cash < 3) for (const t of s.tenders) { const lim = s.loanLimit(t); if (lim > 0) { s.command({ c: 'loan', tender: t.id, amount: lim }); break; } }
}
/** A simple planner: bids fair, then orders whatever its forecast says will be over 75% busy by the time it could arrive. */
export function runPlanner(seed: number): GrowSim {
  const s = new GrowSim(seed);
  while (!s.done) {
    for (const t of s.tenders) if (s.m >= t.opens && s.m < t.closes && !t.bid) s.command({ c: 'bid', tender: t.id, level: 'fair' });
    manage(s);
    plan(s);
    s.command({ c: 'next' });
  }
  return s;
}
/** How badly the forecast overloads the terminal: months over 70% busy, weighted by how far over. */
export function strain(f: { quay: number; yard: number; gate: number; short: number; reefer: number }[]): number {
  return f.reduce((a, x) => a + Math.max(0, x.quay - 0.7) * 3 + Math.max(0, x.yard - 0.72) * 2 + Math.max(0, x.gate - 0.75) + x.short * 0.03 + x.reefer * 1.5, 0);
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
      if (kind === 'reefer' && s.racks + s.orders.filter((o) => o.kind === 'reefer').length >= REEFER.racksNoPower && !s.power && !s.orders.some((o) => o.kind === 'power')) continue;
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
    manage(s);
    plan(s);
    s.command({ c: 'next' });
  }
  return s;
}
