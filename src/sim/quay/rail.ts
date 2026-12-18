/**
 * The rail: how quay cranes share one track (docs/plans/RAIL_RULES.md, frozen 2026-12-17).
 *
 * Pure and deterministic: no sim, no DOM, no clock. Given every crane's place, next position, stop state, move in
 * progress and request time T, it says what each crane does this tick. The caller moves cranes (with its own speeds)
 * and carries forward only T and the moves in progress (RR3). The sim and the forecast both use it, so they can never
 * disagree about the rail again.
 *
 * Rule references (RR1a, RR5.2, …) point at the rules doc.
 */

export interface RailConfig {
  /** G: least distance between crane centres (m). */
  gap: number;
  /** Rail ends (crane centre limits, m). */
  min: number;
  max: number;
  /** RR8: may a crane set off behind a neighbour moving the same way to its own position? */
  behind: boolean;
  /**
   * The four fixes found by the tests and the soak (RAIL_RULES §8, agreed 2026-12-17): on by default. `false` gives the first
   * frozen text (kept to prove each fix is needed); a list turns on only those.
   *  1. RR5.3: a request whose claim (stretch and move-aside paths) comes within G of an earlier claim waits;
   *  2. RR6 exception: a reserved crane goes to its own position only if it may start that move now;
   *  3. RR5: a crane moving aside counts where it stands, not where it is going, so it stays reserved until clear;
   *  4. §1/RR1b: a crane starts Working a position only once its neighbours are G clear of the whole position (it may
   *     gantry anywhere in it); until then it is Free with a request. It sets off for its position only when the
   *     whole position is clear too.
   */
  fixes?: boolean | number[];
}

export type Stop = 'broken' | 'held' | 'absent';

/** A ship position: the rail interval a crane works it from, and where the crane goes to start (its first job's bay). */
export interface RailPos { lo: number; hi: number; x: number }

/** A move in progress. 'own': to its next position; 'aside': moving aside (RR6); 'behind': own, behind `lead` (RR8). */
export interface RailMove { to: number; kind: 'own' | 'aside' | 'behind'; lead: number }

export interface RailCrane {
  x: number;
  /** Next position (first job in its queue); null when the queue is empty. */
  next: RailPos | null;
  /** Broken down, held or not on the quay yet (applies between moves only: a Moving crane finishes first). */
  stop: Stop | null;
  move: RailMove | null;
  /** Request time (RR3), carried by the caller. */
  T: number | null;
  /** Fix 4: it was Working this same position at the last decision (the caller carries it). */
  started?: boolean;
}

export type RailState = 'stopped' | 'working' | 'moving' | 'free';

export type RailReason =
  | { k: 'stopped'; by: number; why: Stop } // RR5.2: a Stopped crane in the way
  | { k: 'first'; by: number } // RR5.1 / RR5.3: an earlier request goes first
  | { k: 'finish'; by: number } // RR7: a Working crane in the way
  | { k: 'pass'; by: number } // RR1b: a Moving crane
  | { k: 'aside'; for: number } // RR6: moving aside (or about to)
  | { k: 'impossible' }; // RR5a: must never happen (G5)

export interface RailOrder {
  state: RailState;
  /** T for next tick (RR3). */
  T: number | null;
  /** The move to make (or carry on with) this tick; null: stand. */
  move: RailMove | null;
  reason: RailReason | null;
  /** This crane's request was granted this tick (RR5.4). */
  granted: boolean;
  /** The crane whose request reserved this one this tick (-1: none). */
  reservedBy: number;
}

const EPS = 1e-6;

interface Span { lo: number; hi: number }
const dist = (a: Span, b: Span): number => Math.max(0, b.lo - a.hi, a.lo - b.hi);
const inPos = (x: number, p: RailPos): boolean => x >= p.lo - EPS && x <= p.hi + EPS;

/** §1 states, first that applies. A stop takes effect only between moves. */
export function railState(c: RailCrane): RailState {
  if (c.stop && !c.move) return 'stopped';
  // Working: inside its next position; a short move within it (between 20 ft bays, or the end of a gantry) included.
  if (c.next && inPos(c.x, c.next) && (!c.move || inPos(c.move.to, c.next))) return 'working';
  if (c.move) return 'moving';
  return 'free';
}

/** §1 span: the rail a crane occupies. */
function spanOf(c: RailCrane, s: RailState): Span {
  if (s === 'moving') return { lo: Math.min(c.x, c.move!.to), hi: Math.max(c.x, c.move!.to) };
  if (s === 'working') return { lo: Math.min(c.next!.lo, c.x), hi: Math.max(c.next!.hi, c.x) };
  return { lo: c.x, hi: c.x };
}

/** §1 stretch: from where it stands to the far end of its whole next position. */
function stretchOf(c: RailCrane): Span { return { lo: Math.min(c.x, c.next!.lo), hi: Math.max(c.x, c.next!.hi) }; }

/**
 * RR5a: the range of rail positions crane k (0-based, of n) can ever work, so that all its neighbours fit either side.
 * A position outside it can't be given to that crane.
 */
export function workRange(k: number, n: number, cfg: RailConfig): Span {
  return { lo: cfg.min + k * cfg.gap, hi: cfg.max - (n - 1 - k) * cfg.gap };
}

/** Can crane k work position p at all (RR5a)? */
export function canWork(k: number, n: number, p: { lo: number; hi: number }, cfg: RailConfig): boolean {
  const r = workRange(k, n, cfg);
  return p.lo >= r.lo - EPS && p.hi <= r.hi + EPS;
}

/** The rail rules for one tick. `t` is the current time (for new request times). */
export function railDecide(cs: RailCrane[], t: number, cfg: RailConfig): RailOrder[] {
  const n = cs.length, G = cfg.gap;
  const fix = (k: number) => cfg.fixes === undefined || cfg.fixes === true || (Array.isArray(cfg.fixes) && cfg.fixes.includes(k));
  const st = cs.map(railState);
  if (fix(4)) {
    // Fix 4: not yet started a position its neighbours are within G of: Free, with a request (RR2), until they clear.
    // Neighbours as they stand: a neighbour that has not started its own position counts where it is.
    const span0 = cs.map((c, i) => (st[i] === 'working' && !c.started ? { lo: Math.min(c.x, c.move?.to ?? c.x), hi: Math.max(c.x, c.move?.to ?? c.x) } : spanOf(c, st[i])));
    cs.forEach((c, i) => {
      if (st[i] !== 'working' || c.started || c.move?.kind === 'behind') return;
      const pos: Span = { lo: c.next!.lo, hi: c.next!.hi };
      if ((i > 0 && dist(pos, span0[i - 1]) < G - EPS) || (i + 1 < n && dist(pos, span0[i + 1]) < G - EPS)) st[i] = 'free';
    });
  }
  const orders: RailOrder[] = cs.map((c, i) => ({ state: st[i], T: c.T, move: null, reason: null, granted: false, reservedBy: -1 }));
  const hasReq = (i: number) => !!cs[i].next && st[i] !== 'working' && st[i] !== 'stopped'; // RR2

  // RR3: clear on Working or an empty queue; set on a first request. (Set on reservation below.)
  for (let i = 0; i < n; i++) {
    if (st[i] === 'working' || !cs[i].next) orders[i].T = null;
    else if (orders[i].T === null && hasReq(i)) orders[i].T = t;
  }

  // RR4: requests, earliest T first, ties to the lower crane number.
  const reqs = cs.map((_, i) => i).filter(hasReq).sort((a, b) => orders[a].T! - orders[b].T! || a - b);

  const reservedBy = cs.map(() => -1);
  const spot = cs.map(() => NaN);
  const granted = new Set<number>();
  /** Claimed areas (RR5.4) with their owner. */
  const claims: { lo: number; hi: number; owner: number; stretch: boolean }[] = [];
  /** RR8's condition: may c set off for `to` (own position `own`) behind neighbour ln, Moving the same way to its own? */
  const leads = (c: number, ln: number, to: number, own: RailPos | null): boolean => {
    const dir = Math.sign(to - cs[c].x);
    if (!cfg.behind || !dir || ln !== c + dir || st[ln] !== 'moving') return false;
    const lm = cs[ln].move!;
    if (lm.kind === 'aside' || Math.sign(lm.to - cs[ln].x) !== dir || !cs[ln].next) return false;
    // The leader's destination with its whole position ends at least G beyond ours with our whole position.
    const lead = dir > 0 ? Math.min(lm.to, cs[ln].next.lo) : Math.max(lm.to, cs[ln].next.hi);
    const mine = own ? (dir > 0 ? Math.max(to, own.hi) : Math.min(to, own.lo)) : to;
    return dir > 0 ? lead >= mine + G - EPS : lead <= mine - G + EPS;
  };
  /** Where a crane will end up, for "in the way": its destination if Moving, its span if Working, else where it is. */
  // Fix 3: a crane moving aside still counts where it stands, so it stays in the way (and reserved) until it is clear.
  const moved = (d: number) => st[d] === 'moving' && !(fix(3) && cs[d].move!.kind === 'aside');
  const endLo = (d: number) => (moved(d) ? cs[d].move!.to : st[d] === 'working' ? spanOf(cs[d], 'working').lo : cs[d].x);
  const endHi = (d: number) => (moved(d) ? cs[d].move!.to : st[d] === 'working' ? spanOf(cs[d], 'working').hi : cs[d].x);

  for (const c of reqs) {
    const o = orders[c];
    // RR5.1: itself reserved by an earlier request: its own request waits.
    if (reservedBy[c] >= 0) { o.reason = { k: 'first', by: reservedBy[c] }; continue; }
    const s = stretchOf(cs[c]);
    // RR5: cranes in the way, both sides, counting outward; required spots.
    const way: { d: number; req: number }[] = [];
    let impossible = false;
    for (let k = 1; c + k < n; k++) {
      const req = s.hi + k * G;
      if (endLo(c + k) < req - EPS) { way.push({ d: c + k, req }); if (req > cfg.max + EPS) impossible = true; }
    }
    for (let k = 1; c - k >= 0; k++) {
      const req = s.lo - k * G;
      if (endHi(c - k) > req + EPS) { way.push({ d: c - k, req }); if (req < cfg.min - EPS) impossible = true; }
    }
    if (impossible) { o.reason = { k: 'impossible' }; continue; } // RR5a: never (G5)
    // RR5.2: a Stopped crane in the way blocks it; nothing reserved or claimed.
    const stop = way.find(({ d }) => st[d] === 'stopped');
    if (stop) { o.reason = { k: 'stopped', by: stop.d, why: cs[stop.d].stop! }; continue; }
    // RR5.3: a crane in the way already reserved by an earlier request: wait.
    const taken = way.find(({ d }) => reservedBy[d] >= 0);
    if (taken) { o.reason = { k: 'first', by: reservedBy[taken.d] >= 0 ? reservedBy[taken.d] : taken.d }; continue; }
    if (fix(1)) {
      // Fix 1: its claim (stretch and move-aside paths) must keep G from every earlier claim.
      const mine: Span[] = [s, ...way.map(({ d, req }) => ({ lo: Math.min(cs[d].x, req), hi: Math.max(cs[d].x, req) }))];
      // Except the stretch of the neighbour it may set off behind (RR8): that crane is leaving it.
      const clash = claims.find((cl) => mine.some((m) => dist(m, cl) < G - EPS) && !(cl.stretch && leads(c, cl.owner, cs[c].next!.x, cs[c].next)));
      if (clash) { o.reason = st[clash.owner] === 'moving' ? { k: 'pass', by: clash.owner } : { k: 'first', by: clash.owner }; continue; }
    }
    // RR5.4: granted. Claim the stretch and the move-aside paths; reserve the cranes in the way.
    granted.add(c); o.granted = true;
    claims.push({ lo: s.lo, hi: s.hi, owner: c, stretch: true });
    for (const { d, req } of way) {
      reservedBy[d] = c; spot[d] = req;
      claims.push({ lo: Math.min(cs[d].x, req), hi: Math.max(cs[d].x, req), owner: c, stretch: false });
      // RR3: a crane with work, reserved, gets its T now if it has none.
      if (cs[d].next && st[d] !== 'working' && orders[d].T === null) orders[d].T = t;
    }
  }

  // Spans as they stand; updated as moves start, so two cranes never start into each other.
  const span = cs.map((c, i) => spanOf(c, st[i]));

  /** RR1b: may crane i start a move to `to`? Moving away from something that is already close is always fine. */
  const blocker = (i: number, to: number, allowOwner: number, pos: RailPos | null = null): number => {
    // Fix 4: setting off for its own position, the whole position must be clear too (it is Working on arrival).
    const p: Span = pos && fix(4) ? { lo: Math.min(to, pos.lo), hi: Math.max(to, pos.hi) } : { lo: to, hi: to };
    const path: Span = { lo: Math.min(cs[i].x, p.lo), hi: Math.max(cs[i].x, p.hi) };
    const here: Span = { lo: cs[i].x, hi: cs[i].x };
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      if (dist(path, span[j]) < G - EPS) return j;
    }
    for (const cl of claims) {
      if (cl.owner === i || cl.owner === allowOwner) continue;
      if (dist(path, cl) < EPS && dist(here, cl) > EPS) return cl.owner; // enters it
    }
    return -1;
  };

  /** RR8: may crane i set off for `to` behind its neighbour ahead, which alone refuses the move? */
  const behind = (i: number, to: number, allowOwner: number, own: RailPos | null): number => {
    const ln = i + Math.sign(to - cs[i].x);
    if (!leads(i, ln, to, own)) return -1;
    // Only the leader may refuse it: check everything else as RR1b does.
    const saved = span[ln];
    span[ln] = { lo: Infinity, hi: -Infinity };
    const other = blocker(i, to, allowOwner, own);
    span[ln] = saved;
    if (other >= 0 && other !== ln) return -1;
    // And it keeps G behind the leader where it is now.
    if (Math.abs(cs[ln].x - cs[i].x) < G - EPS) return -1;
    return ln;
  };

  const start = (i: number, m: RailMove) => {
    orders[i].move = m;
    span[i] = { lo: Math.min(cs[i].x, m.to), hi: Math.max(cs[i].x, m.to) };
  };

  // Moves already under way first (their spans are reserved), then new starts in priority order.
  for (let i = 0; i < n; i++) {
    orders[i].reservedBy = reservedBy[i];
    const m = cs[i].move;
    if (!m) continue;
    if (st[i] === 'working') { orders[i].move = m; continue; } // a short move within its own position
    if (st[i] !== 'moving') continue;
    if (m.kind === 'aside') {
      // RR6: the order lasts only while its request is granted and reserves this crane, to the same spot.
      if (reservedBy[i] >= 0 && Math.abs(spot[i] - m.to) < EPS) { orders[i].move = m; orders[i].reason = { k: 'aside', for: reservedBy[i] }; }
      else span[i] = { lo: cs[i].x, hi: cs[i].x }; // stops where it is
    } else orders[i].move = m; // own / behind: finishes its move (§1 Moving)
  }

  // Reserved cranes in the order their reservers were granted, far ones first (they must clear before near ones).
  const startOrder: number[] = [];
  /** Who stops a reserved crane starting its move aside (-1: nobody, or not tried). */
  const asideBlock = cs.map(() => -1);
  for (const g of reqs.filter((i) => granted.has(i))) {
    const mine = cs.map((_, i) => i).filter((i) => reservedBy[i] === g).sort((a, b) => Math.abs(b - g) - Math.abs(a - g));
    startOrder.push(...mine, g);
  }

  for (const i of startOrder) {
    const o = orders[i];
    if (o.move || st[i] !== 'free') continue;
    if (reservedBy[i] >= 0) {
      const g = reservedBy[i], to = spot[i], dir = Math.sign(to - cs[i].x);
      o.reason = { k: 'aside', for: g };
      // RR6 exception: its own position lies entirely at or beyond the required spot, that way: go there instead.
      const nx = cs[i].next;
      let ownBeyond = !!nx && (dir > 0 ? nx.lo >= to - EPS : dir < 0 ? nx.hi <= to + EPS : false);
      // Proposed fix 2: only if RR1b (or RR8) lets it start that move now; else it moves aside as ordered.
      if (ownBeyond && fix(2) && blocker(i, nx!.x, g, nx) >= 0 && behind(i, nx!.x, g, nx) < 0) ownBeyond = false;
      const dest = ownBeyond ? nx!.x : to;
      const kind: RailMove['kind'] = ownBeyond ? 'own' : 'aside';
      const b = blocker(i, dest, g, ownBeyond ? nx : null);
      if (b < 0) start(i, { to: dest, kind, lead: -1 });
      else {
        const ln = behind(i, dest, g, ownBeyond ? nx : null);
        if (ln >= 0) start(i, { to: dest, kind: ownBeyond ? 'behind' : 'aside', lead: ln });
        else asideBlock[i] = b;
      }
      continue;
    }
    // A granted request: go to its own position when RR1b (or RR8) allows.
    const nx = cs[i].next!;
    let b = blocker(i, nx.x, i, nx);
    if (b < 0) { start(i, { to: nx.x, kind: 'own', lead: -1 }); continue; }
    const ln = behind(i, nx.x, i, nx);
    if (ln >= 0) { start(i, { to: nx.x, kind: 'behind', lead: ln }); continue; }
    // Name the root cause: a crane it reserved that can't start moving aside is itself held up by another (RR9).
    for (let hop = 0; hop < n && reservedBy[b] === i && st[b] !== 'moving' && !orders[b].move && asideBlock[b] >= 0; hop++) b = asideBlock[b];
    o.reason = st[b] === 'stopped' ? { k: 'stopped', by: b, why: cs[b].stop! } : st[b] === 'working' ? { k: 'finish', by: b } : st[b] === 'moving' ? { k: 'pass', by: b } : reservedBy[b] === i ? { k: 'pass', by: b } : { k: 'first', by: b };
  }

  return orders;
}

/**
 * Advance one crane along its move by at most `step` metres (the caller's speed × dt), keeping G behind a leader
 * (RR8). Returns the new x and whether the move is done. For the forecast and the tests; the sim has its own
 * gantry profile but must respect the same limit.
 */
export function railAdvance(cs: RailCrane[], i: number, m: RailMove, step: number, cfg: RailConfig): { x: number; done: boolean } {
  const c = cs[i];
  const d = m.to - c.x;
  let x = Math.abs(d) <= step ? m.to : c.x + Math.sign(d) * step;
  if (m.kind === 'behind' && m.lead >= 0) {
    const l = cs[m.lead];
    x = d > 0 ? Math.min(x, l.x - cfg.gap) : Math.max(x, l.x + cfg.gap);
    if (d > 0 ? x < c.x : x > c.x) x = c.x; // never backwards
  }
  return { x, done: Math.abs(x - m.to) < EPS };
}
