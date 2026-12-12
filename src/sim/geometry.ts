export interface Vec { x: number; y: number }

export class Polyline {
  readonly pts: Vec[];
  readonly cum: number[];
  readonly length: number;
  constructor(pts: Vec[]) {
    this.pts = pts;
    this.cum = [0];
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + dist(pts[i - 1], pts[i]));
    this.length = this.cum[this.cum.length - 1];
  }
  at(s: number): { p: Vec; heading: number } {
    const n = this.pts.length;
    if (s <= 0) return { p: { ...this.pts[0] }, heading: angle(this.pts[0], this.pts[1]) };
    if (s >= this.length) return { p: { ...this.pts[n - 1] }, heading: angle(this.pts[n - 2], this.pts[n - 1]) };
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.cum[mid] <= s) lo = mid; else hi = mid; }
    const seg = this.cum[hi] - this.cum[lo];
    const t = seg > 0 ? (s - this.cum[lo]) / seg : 0;
    const a = this.pts[lo], b = this.pts[hi];
    return { p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, heading: angle(a, b) };
  }
}

export function dist(a: Vec, b: Vec): number { return Math.hypot(b.x - a.x, b.y - a.y); }
export function angle(a: Vec, b: Vec): number { return Math.atan2(b.y - a.y, b.x - a.x); }

/** Smooth S-curve from a to b where both ends point along `dir` (unit x or y axis). */
export function sCurve(a: Vec, b: Vec, steps = 10): Vec[] {
  const out: Vec[] = [];
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const e = (1 - Math.cos(Math.PI * t)) / 2; // ease
    out.push(horizontal ? { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * e } : { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/** Quarter-circle-ish corner from a (travelling along dirA) to b (leaving along dirB) via the corner point c. */
export function corner(a: Vec, c: Vec, b: Vec, steps = 12): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // quadratic Bezier
    const x = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x;
    const y = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * b.y;
    out.push({ x, y });
  }
  return out;
}

/** Minimum distance between segments p1-p2 and q1-q2. */
export function segSegDist(p1: Vec, p2: Vec, q1: Vec, q2: Vec): number {
  if (segmentsIntersect(p1, p2, q1, q2)) return 0;
  return Math.min(ptSegDist(p1, q1, q2), ptSegDist(p2, q1, q2), ptSegDist(q1, p1, p2), ptSegDist(q2, p1, p2));
}
function ptSegDist(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  let t = L2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
function orient(a: Vec, b: Vec, c: Vec): number { return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); }
function segmentsIntersect(p1: Vec, p2: Vec, q1: Vec, q2: Vec): boolean {
  const d1 = orient(q1, q2, p1), d2 = orient(q1, q2, p2), d3 = orient(p1, p2, q1), d4 = orient(p1, p2, q2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Min distance between two polylines (capsule spines). */
export function polyDist(a: Vec[], b: Vec[]): number {
  let m = Infinity;
  for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++) {
    const d = segSegDist(a[i - 1], a[i], b[j - 1], b[j]);
    if (d < m) m = d;
  }
  return m;
}
