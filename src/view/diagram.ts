/**
 * Schematic diagram geometry (view-only). Every sim road gets a diagram polyline of (nearly) the same length, so
 * the diagram is honest about distances; only positions and directions change to fit the screen.
 *
 * Shape: the tractor loop is bent into an L. The quay lanes run straight along the ship at the top, then turn
 * down the east side; the yard road comes back up beside them with Block A on its west side, turns west along
 * the top with the tractor pool, and rejoins the quay. The landside (gate, trouble window, holding, out road)
 * sits in the corner of the L, with the public road down the west edge.
 *
 * Most links are moved as rigid pieces (rotate/translate), so their lengths are exact. Bends are hand-placed
 * and checked by a test (tests/schematic.test.ts).
 *
 * Wide screens use the "flow" shape instead: ship along the top, the yard across the middle, the gate along the
 * bottom (owner: the yard is the interface between the ship and the outside world). The tractor loop and the
 * yard keep their site-plan shape (shifted with the quay); only the in-gate turns to run along the bottom, and
 * the public roads come in from below.
 *
 * Tall screens (a phone) can use the flow shape "turned": the same drawing a quarter turn clockwise, so the ship
 * runs down the right edge, the yard sits in the middle and the gate on the left (owner: the yard is the interface
 * between the ship and the outside world, in every schematic). Only the view turns: drawing stays in flow units,
 * under a canvas rotation; p/bounds/rect/inv speak screen (turned) units.
 */
import type { Layout } from '../sim/layout';
import { Polyline, type Vec } from '../sim/geometry';

const v = (x: number, y: number): Vec => ({ x, y });
/** A quarter turn clockwise on screen (y points down): flow (x, y) -> turned (-y, x), and back. */
const TURN = (p: Vec): Vec => v(-p.y, p.x);
const UNTURN = (p: Vec): Vec => v(p.y, -p.x);
type Map2 = (p: Vec) => Vec;

/** Quay strip (ship, apron, crane): shifted so the crane positions line up with the diagram's quay lanes. */
const QUAY: Map2 = (p) => v(p.x - 24, p.y);
const QUAY_INV: Map2 = (p) => v(p.x + 24, p.y);
/** Yard block, its stands and the yard road: turned a quarter so the block runs north-south (road at x 185). */
const BLOCK: Map2 = (p) => v(275 - p.y, p.x - 114);
const BLOCK_INV: Map2 = (p) => v(p.y + 114, 275 - p.x);
/** Tractor pool and the yard road west of the block: moved closer to the quay. */
const POOL: Map2 = (p) => v(p.x, p.y - 38);
/** Gate, trouble window and holding area: turned so trucks drive east along the bottom. */
const LAND: Map2 = (p) => v(274 - p.y, p.x - 112);

const LY = 318; // landside row
/** Lanes at the quay: diagram polylines (service 390 m, through 384 m: 6 m short so the turn-in box fits). */
const SV: Vec[] = [v(-4, 17), v(196, 17), v(204, 25), v(204, 203.69)];
const TH: Vec[] = [v(-4, 25), v(188, 25), v(196, 33), v(196, 213.69)];
const Q = v(200, 250);
const N = v(185, 293); // yard entry: the bottom of the yard road
const UTURN: Vec[] = [v(200, 283), v(200, 297), ...Array.from({ length: 7 }, (_, k) => v(192.5 + 7.5 * Math.cos(((k + 1) * Math.PI) / 8), 297 + 7.5 * Math.sin(((k + 1) * Math.PI) / 8))), v(185, 297), N];
const YX = v(185, 76); // yard exit box: the top of the yard road

/** Flow shape: everything moves with the quay, except the in-gate, turned to run east along the bottom. */
const FY = 249.1; // in-gate row
const INGATE: Map2 = (p) => v(652.9 - p.y, p.x - 430 + FY);
/** Points along a circle (centre, radius, start and end angle). */
const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 8): Vec[] =>
  Array.from({ length: n + 1 }, (_, k) => v(cx + r * Math.cos(a0 + ((a1 - a0) * k) / n), cy + r * Math.sin(a0 + ((a1 - a0) * k) / n)));
/** Fence along the bottom of the flow shape: outside it, the public road. */
export const FLOW_FENCE = 266;

export class Diagram {
  /** Diagram polyline per sim link id. */
  readonly lines: Polyline[] = [];
  /** Box around the drawing, in flow units (before any turn). */
  private fb: [number, number, number, number];
  /** Box around the drawing on screen (turned when the shape is turned). */
  get bounds(): [number, number, number, number] { return this.turnRect(this.fb); }
  /** Quay drawn up to here (rails, apron). */
  readonly quayEnd: number;
  constructor(private L: Layout, readonly flow = false, readonly turned = false) {
    if (turned && !flow) throw new Error('schematic: only the flow shape turns');
    const net = L.net;
    this.quayEnd = flow ? 400 : 214;
    if (flow) {
      const flowCustom: Record<string, () => Vec[]> = {
        // Quarter turn from the in-gate row (heading east) up into the trouble window (heading north).
        gateApron: () => arc(400.9, 244, 5.1, Math.PI / 2, 0),
        pubIn: () => [v(327, FY + 11 + 19.8), v(327, FY + 11), ...arc(338, FY + 11, 11, Math.PI, 1.5 * Math.PI).slice(1), v(352.9, FY)],
        pubOut: () => [v(36, 186), v(20, 186), ...arc(20, 196, 10, -Math.PI / 2, -Math.PI).slice(1), v(10, 269.3)],
      };
      for (const l of net.links) {
        const f = flowCustom[l.name];
        this.lines[l.id] = new Polyline(f ? f() : /^ingate\./.test(l.name) ? l.line.pts.map(INGATE) : l.line.pts.map(QUAY));
      }
      let x0 = -42, x1 = 0, y1 = 0;
      for (const ln of this.lines) for (const p of ln.pts) { x0 = Math.min(x0, p.x - 12); x1 = Math.max(x1, p.x + 14); y1 = Math.max(y1, p.y + 8); }
      this.fb = [x0, -42, x1, y1];
      return;
    }
    const custom: Record<string, (pts: Vec[]) => Vec[]> = {
      service: () => SV, through: () => TH,
      'QW.0': () => [v(-30, 38), v(-30, 30), v(-17, 17), v(-4, 17)],
      'QW.1': () => [v(-30, 38), v(-30, 36), v(-19, 25), v(-4, 25)],
      'QE.0': () => [SV[3], v(204, 238), Q], 'QE.1': () => [TH[3], v(196, 238), Q],
      eastConn: () => (L.land ? [Q, v(200, 283)] : [Q, ...UTURN]),
      'YE.0': () => UTURN,
      'YE.1': () => [v(162, LY), v(173, LY), v(185, 306), N],
      'YX.0': () => [YX, v(185, 65), v(172, 52)],
      road190: () => [YX, v(185, 65), v(172, 52)],
      westConn: (p) => [POOL(p[0]), v(-20, 52), v(-30, 42), v(-30, 38)],
      'YX.1': () => [YX, v(178, 71), v(158, 71)],
      yardExit: () => [v(158, 71), v(94, 71)],
      'OM.1': () => [v(94, 71), v(70, 71)],
      'OM.0': () => [v(70, 99), v(70, 71)],
      outRoad: () => [v(94, 300), v(94, 113), v(80, 99), v(70, 99)],
      'REF.1': () => [v(78, LY), v(86, 310), v(94, 300)],
      outGate: () => [v(70, 71), v(-20, 71), v(-30, 81)],
      pubOut: () => [v(-30, 81), v(-30, 186)],
      pubIn: () => [v(-36, 366), v(-36, 328), v(-26, LY)],
    };
    for (const l of net.links) {
      const f = custom[l.name];
      let pts: Vec[];
      if (f) pts = f(l.line.pts);
      else if (/^yard\d|^road407$/.test(l.name)) pts = l.line.pts.map(BLOCK);
      else if (/^pool\d|^road172$/.test(l.name)) pts = l.line.pts.map(POOL);
      else if (/^(ingate|trouble|hold)\.|^gateApron$|^REF\.0$|^yardLine$/.test(l.name)) pts = l.line.pts.map(LAND);
      else throw new Error(`schematic: no diagram shape for link ${l.name}`);
      this.lines[l.id] = new Polyline(pts);
    }
    let x0 = -48, x1 = 222, y1 = 0;
    for (const ln of this.lines) for (const p of ln.pts) { x0 = Math.min(x0, p.x - 12); x1 = Math.max(x1, p.x + 16); y1 = Math.max(y1, p.y + 8); }
    this.fb = [x0, -42, x1, y1];
  }

  /** Diagram point at distance s along sim link `id` (s in sim metres; scaled to the diagram line). */
  onLink(id: number, s: number): { p: Vec; heading: number } {
    const d = this.lines[id], len = this.L.net.links[id].line.length;
    return d.at((Math.max(0, Math.min(len, s)) * d.length) / len);
  }

  /** Diagram point of a vehicle's route position (same rule as Traffic.pointAt). */
  routeAt(v: { route: number[]; linkStart: number[] }, s: number): Vec {
    let li = 0;
    while (li + 1 < v.route.length && v.linkStart[li + 1] <= s) li++;
    return this.onLink(v.route[li], s - v.linkStart[li]).p;
  }

  /** Any world point: by area for things off the roads (ship, crane, block, RS), else the nearest road. */
  p(w: Vec): Vec {
    const r = this.area(w);
    if (r) return this.out(r);
    const n = nearest(this.L.net.links.map((l) => l.line), w);
    return this.out(n ? this.onLink(n.i, n.s).p : w);
  }
  /** Flow units -> screen units (turned when the shape is turned). */
  out(p: Vec): Vec { return this.turned ? TURN(p) : p; }
  /** Screen units -> flow units. */
  back(p: Vec): Vec { return this.turned ? UNTURN(p) : p; }
  /** A flow-unit box as the box around it on screen. */
  turnRect(r: [number, number, number, number]): [number, number, number, number] {
    if (!this.turned) return r;
    return [-r[3], r[0], -r[1], r[2]];
  }
  /** A screen box as the box in flow units under it. */
  unturnRect(r: [number, number, number, number]): [number, number, number, number] {
    if (!this.turned) return r;
    return [r[1], -r[2], r[3], -r[0]];
  }
  /** Areas moved as one piece (quay, block, pool, gate column); null elsewhere. */
  private area(w: Vec): Vec | null {
    if (this.flow) {
      if (w.x >= 395 && w.y > 248 && w.y <= 300) return INGATE(w);
      if (w.y <= 248 && w.x >= -10 && w.x <= 460) return QUAY(w);
      return null;
    }
    if (w.y < 45 && w.x < 230) return QUAY(w);
    if (w.x >= 184 && w.x <= 400 && w.y >= 86 && w.y <= 140) return BLOCK(w);
    if (w.x < 184 && w.y >= 60 && w.y <= 120 && w.x > 20) return POOL(w);
    if (this.L.land && w.x >= 400 && w.y >= 112 && w.y <= 300) return LAND(w);
    return null;
  }
  /** Diagram box around what lies inside a world rectangle: its roads, and any moved-as-one areas. */
  rect(r: [number, number, number, number]): [number, number, number, number] {
    const pts: Vec[] = [];
    const inside = (q: Vec) => q.x >= r[0] && q.x <= r[2] && q.y >= r[1] && q.y <= r[3];
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      const q = this.area(v(r[0] + ((r[2] - r[0]) * i) / 8, r[1] + ((r[3] - r[1]) * j) / 8));
      if (q) pts.push(q);
    }
    for (const l of this.L.net.links) for (let s = 0; s <= l.line.length; s += 3) if (inside(l.line.at(s).p)) pts.push(this.onLink(l.id, s).p);
    if (!pts.length) return [...this.bounds];
    return this.turnRect([Math.min(...pts.map((q) => q.x)), Math.min(...pts.map((q) => q.y)), Math.max(...pts.map((q) => q.x)), Math.max(...pts.map((q) => q.y))]);
  }
  quay(w: Vec): Vec { return QUAY(w); }
  block(w: Vec): Vec { return this.flow ? QUAY(w) : BLOCK(w); }
  land(w: Vec): Vec { return !this.flow ? LAND(w) : w.y > 248 ? INGATE(w) : QUAY(w); }

  /** World point under a diagram point (for tap-for-info), or far away when nothing is near. */
  inv(d: Vec): Vec {
    d = this.back(d);
    if (this.flow) {
      // The quay, the yard and the pool are the site plan, shifted: map straight back.
      if (d.y < 36 && d.x > -12 && d.x < 392) return QUAY_INV(d);
      if (d.x >= 160 && d.x <= 372 && d.y >= 95 && d.y <= 124) return QUAY_INV(d);
    } else {
      if (d.y < 36 && d.x > -12 && d.x < 196) return QUAY_INV(d);
      if (d.x >= 150 && d.x <= 191 && d.y >= 70 && d.y <= 282) return BLOCK_INV(d);
    }
    const n = nearest(this.lines, d);
    if (!n || n.d > 15) return v(1e6, 1e6);
    const line = this.L.net.links[n.i].line;
    return line.at((n.s * line.length) / this.lines[n.i].length).p;
  }
}

/** Nearest point on a set of polylines: index, distance along it, and distance away. */
function nearest(lines: Polyline[], p: Vec): { i: number; s: number; d: number } | null {
  let best: { i: number; s: number; d: number } | null = null;
  lines.forEach((ln, i) => {
    let acc = 0;
    for (let k = 1; k < ln.pts.length; k++) {
      const a = ln.pts[k - 1], b = ln.pts[k];
      const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
      const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
      const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
      if (!best || d < best.d) best = { i, s: acc + t * L, d };
      acc += L;
    }
  });
  return best;
}
