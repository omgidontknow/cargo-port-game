/**
 * Schematic diagram geometry (view-only). Every sim road gets a diagram polyline of (nearly) the same length, so
 * the diagram is honest about distances; only positions and directions change to fit the screen.
 *
 * Shape ("flow"): ship along the top, the yard across the middle, the gate along the bottom (owner: the yard is
 * the interface between the ship and the outside world, in every schematic). The tractor loop and the yard keep
 * their site-plan shape (shifted with the quay); only the in-gate turns to run along the bottom, and the public
 * roads come in from below. Bends are hand-placed and checked by a test (tests/schematic.test.ts).
 *
 * Tall screens (a phone) use the same shape "turned": a quarter turn clockwise, so the ship runs down the right
 * edge, the yard sits in the middle and the gate on the left. Only the view turns: drawing stays in flow units,
 * under a canvas rotation; p/bounds/rect/inv speak screen (turned) units. (An earlier L shape, folded to fit a
 * phone, put the gate beside the yard instead of past it; retired by the owner, decisions.md.)
 */
import { corner } from '../sim/geometry';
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
/** Everything moves with the quay, except the in-gate, turned to run east along the bottom. */
const FY = 249.1; // in-gate row
/**
 * The bends below were placed by hand for Coldharbour, whose quay ends at 440 m. A terminal with a longer quay
 * (D1: the two-berth Coldharbour, 640 m) has the same gate column further east: dx moves those pieces with it.
 */
const BASE_EAST = 440;
const ingate = (dx: number): Map2 => (p) => v(652.9 + dx - p.y, p.x - 430 - dx + FY);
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
  /** How far east of Coldharbour's this terminal's gate column is (0 for Coldharbour). */
  readonly dx: number;
  private INGATE: Map2;
  constructor(private L: Layout, readonly turned = false) {
    const dx = this.dx = L.terminal.quay.east - BASE_EAST;
    this.INGATE = ingate(dx);
    this.quayEnd = 400 + dx;
    const INGATE = this.INGATE;
    const custom: Record<string, () => Vec[]> = {
      // Quarter turn from the in-gate row (heading east) up into the trouble window (heading north).
      gateApron: () => arc(400.9 + dx, 244, 5.1, Math.PI / 2, 0),
      // #110: the road in comes from the west along the bottom (as on the site plan), then up into the in-gate row.
      pubIn: () => {
        const tail = [v(316 + dx, FY + 30.8), ...arc(316 + dx, FY + 19.8, 11, Math.PI / 2, 0).slice(1), v(327 + dx, FY + 11), ...arc(338 + dx, FY + 11, 11, Math.PI, 1.5 * Math.PI).slice(1), v(352.9 + dx, FY)];
        // Starts as far west as the road's true length needs (the schematic keeps every road at its real length).
        const L0 = new Polyline(tail).length, link = L.land ? L.net.links[L.land.spawnLink] : null;
        // The rest runs west along the fence to x -40, then turns down off the bottom (towards the motorway), so the
        // shape stays compact enough to show big on a tall screen.
        const yR = FY + 30.8, XW = -40, r = 10, run = [...corner(v(XW, yR + r), v(XW, yR), v(XW + r, yR), 8), ...tail];
        const lead = Math.max(0, (link?.line.length ?? L0) - new Polyline(run).length);
        return [v(XW, yR + r + lead), ...run];
      },
      pubOut: () => [v(36, 186), v(20, 186), ...arc(20, 196, 10, -Math.PI / 2, -Math.PI).slice(1), v(10, 269.3)],
    };
    for (const l of L.net.links) {
      const f = custom[l.name];
      this.lines[l.id] = new Polyline(f ? f() : /^ingate\./.test(l.name) ? l.line.pts.map(INGATE) : l.line.pts.map(QUAY));
    }
    // East margin is wider: the yard-queue buffer sits at that edge, and turned it is the bottom, under the map badge.
    let x0 = -42, x1 = 0, y1 = 0;
    for (const ln of this.lines) for (const p of ln.pts) { x0 = Math.min(x0, p.x - 12); x1 = Math.max(x1, p.x + 26); y1 = Math.max(y1, p.y + 8); }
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
    const xE = this.L.terminal.quay.east;
    if (w.x >= xE - 45 && w.y > 248 && w.y <= 300) return this.INGATE(w);
    if (w.y <= 248 && w.x >= -10 && w.x <= xE + 20) return QUAY(w);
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
  block(w: Vec): Vec { return QUAY(w); }
  land(w: Vec): Vec { return w.y > 248 ? this.INGATE(w) : QUAY(w); }

  /** World point under a diagram point (for tap-for-info), or far away when nothing is near. */
  inv(d: Vec): Vec {
    d = this.back(d);
    // The quay, the yard and the pool are the site plan, shifted: map straight back.
    if (d.y < 36 && d.x > -12 && d.x < 392 + this.dx) return QUAY_INV(d);
    if (d.x >= 160 && d.x <= 372 + this.dx && d.y >= 95 && d.y <= 124) return QUAY_INV(d);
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
