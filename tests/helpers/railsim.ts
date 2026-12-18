/**
 * A tiny rail world for testing src/sim/quay/rail.ts: cranes, queues of positions with work, stops. It runs the rail
 * rules each tick, moves cranes, counts down work and checks the gap. No sim, no yard, no tractors.
 */
import { railDecide, railAdvance, type RailConfig, type RailCrane, type RailMove, type RailOrder, type Stop } from '../../src/sim/quay/rail';

export interface WPos { lo: number; hi: number; x: number; work: number }
export interface WCrane { x: number; queue: WPos[]; stop: Stop | null; move: RailMove | null; T: number | null; left: number }
export interface World { t: number; cranes: WCrane[] }

export const toRail = (c: WCrane): RailCrane => ({ x: c.x, next: c.queue[0] ? { lo: c.queue[0].lo, hi: c.queue[0].hi, x: c.queue[0].x } : null, stop: c.stop, move: c.move, T: c.T, started: c.left >= 0 });

export function mkWorld(cs: { x: number; queue?: [number, number, number?, number?][]; stop?: Stop | null }[]): World {
  return {
    t: 0,
    cranes: cs.map((c) => ({
      x: c.x,
      queue: (c.queue ?? []).map(([lo, hi, x, work]) => ({ lo, hi, x: x ?? lo, work: work ?? 1 })),
      stop: c.stop ?? null,
      move: null,
      T: null,
      left: NaN,
    })),
  };
}

export const clone = (w: World): World => ({ t: w.t, cranes: w.cranes.map((c) => ({ ...c, queue: c.queue.slice(), move: c.move && { ...c.move } })) });

export interface StepOut { orders: RailOrder[]; gapBroken: string | null }

/** One tick: decide, move (speed per tick), work. Mutates w. */
export function step(w: World, cfg: RailConfig, speed = 1, dt = 1): StepOut {
  const orders = railDecide(w.cranes.map(toRail), w.t, cfg);
  w.cranes.forEach((c, i) => { c.T = orders[i].T; c.move = orders[i].move; });
  for (let i = 0; i < w.cranes.length; i++) {
    const c = w.cranes[i];
    if (!c.move) continue;
    const r = railAdvance(w.cranes.map(toRail), i, c.move, speed * dt, cfg);
    c.x = r.x;
    if (r.done) c.move = null;
  }
  const decided = w.cranes.map((c) => c.queue[0]); // the positions the orders were for
  for (const [i, c] of w.cranes.entries()) {
    const s = orders[i].state;
    if (s === 'working' && !c.move) {
      if (!(c.left >= 0)) c.left = c.queue[0].work;
      c.left -= dt;
      if (c.left <= 1e-9) { c.queue.shift(); c.left = NaN; }
    } else if (s !== 'working') c.left = NaN;
  }
  w.t += dt;
  let gapBroken: string | null = null;
  for (let i = 0; i + 1 < w.cranes.length; i++) {
    if (w.cranes[i + 1].x - w.cranes[i].x < cfg.gap - 1e-6) gapBroken = `STS${i + 1}@${w.cranes[i].x} STS${i + 2}@${w.cranes[i + 1].x} t=${w.t}`;
    if (w.cranes[i].x < cfg.min - 1e-6 || w.cranes[i].x > cfg.max + 1e-6) gapBroken = `off rail STS${i + 1}@${w.cranes[i].x}`;
  }
  // A Working crane may gantry anywhere in its position, so its neighbours must keep G from the whole of it,
  // unless it is still closing up behind a leader (RR8) or the neighbour is moving away (then a move within the
  // position just waits a moment for the gap, RR1a).
  w.cranes.forEach((c, i) => {
    const r = { next: decided[i] };
    if (orders[i].state !== 'working' || !r.next || c.move?.kind === 'behind') return;
    const a = w.cranes[i - 1], b = w.cranes[i + 1];
    if (a && r.next.lo - a.x < cfg.gap - 1e-6 && !(a.move && a.move.to < a.x)) gapBroken = `STS${i} within G of STS${i + 1}'s position t=${w.t}`;
    if (b && b.x - r.next.hi < cfg.gap - 1e-6 && !(b.move && b.move.to > b.x)) gapBroken = `STS${i + 2} within G of STS${i + 1}'s position t=${w.t}`;
  });
  return { orders, gapBroken };
}

export const done = (w: World) => w.cranes.every((c) => c.queue.length === 0);

/** Run until all queues are empty (or a limit). Throws on a gap break or an impossible request. */
export function runOut(w: World, cfg: RailConfig, limit = 10000, speed = 1, dt = 1): { t: number; log: StepOut[] } {
  const log: StepOut[] = [];
  for (let k = 0; k < limit && !done(w); k++) {
    const o = step(w, cfg, speed, dt);
    log.push(o);
    if (o.gapBroken) throw new Error('gap: ' + o.gapBroken);
    const imp = o.orders.findIndex((x) => x.reason?.k === 'impossible');
    if (imp >= 0) throw new Error(`impossible request STS${imp + 1} t=${w.t}`);
  }
  return { t: w.t, log };
}
