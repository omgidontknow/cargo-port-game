/**
 * Schematic view (not to scale): the same road network the sim runs on, squeezed into a compact diagram and
 * drawn like a control-room mimic panel. View-only.
 *
 * Layout: each axis goes through a monotone piecewise-linear squeeze (empty land shrinks, the busy parts
 * keep their room). Monotone per-axis maps keep every road in the same order as on the site plan, so nothing
 * crosses that did not cross before and queues never appear to overlap. Vehicles move along the squeezed
 * roads by the same fraction of each road, so their on-screen speed varies; that is normal for a schematic.
 */
import type { Sim } from '../sim/sim';
import type { Layout } from '../sim/layout';
import type { Container } from '../sim/types';
import type { Vec } from '../sim/geometry';
import { rowY, VESSEL_CLASS } from '../sim/vessel';

/** Monotone piecewise-linear map through knots [[from, to], ...] (sorted by `from`), extended linearly at the ends. */
class Axis {
  constructor(private k: [number, number][]) {}
  private static map(k: [number, number][], v: number, a: 0 | 1): number {
    const b = (1 - a) as 0 | 1;
    let i = 0;
    while (i < k.length - 2 && v > k[i + 1][a]) i++;
    const [p, q] = [k[i], k[i + 1]];
    return p[b] + ((v - p[a]) * (q[b] - p[b])) / (q[a] - p[a]);
  }
  to(v: number): number { return Axis.map(this.k, v, 0); }
  from(v: number): number { return Axis.map(this.k, v, 1); }
  /** Local squeeze factor at v (display units per metre). */
  factor(v: number): number { return (this.to(v + 0.5) - this.to(v - 0.5)); }
}

export class Warp {
  constructor(readonly ax: Axis, readonly ay: Axis) {}
  p(v: Vec): Vec { return { x: this.ax.to(v.x), y: this.ay.to(v.y) }; }
  inv(v: Vec): Vec { return { x: this.ax.from(v.x), y: this.ay.from(v.y) }; }
  x(v: number): number { return this.ax.to(v); }
  y(v: number): number { return this.ay.to(v); }
}

/**
 * The squeeze for a layout (water ×0.6): x keeps the quay, yard and gate column (×0.75) and squeezes the tractor pool and the
 * west end (×0.45); y keeps the quay and the yard road 1:1, nearly closes the empty apron between them (×0.28)
 * and halves the landside.
 */
export function schematicWarp(L: Layout): Warp {
  const yard0 = L.laneY.road - 20; // pool stands sit up to 14 m either side of the yard road
  const yard1 = L.block.rowY0 + L.block.rows * L.block.rowPitch + 8;
  const rail = L.laneY.railLand;
  const ay = new Axis([[-400, -240], [0, 0], [rail, rail], [yard0, rail + (yard0 - rail) * 0.28], [yard1, rail + (yard0 - rail) * 0.28 + (yard1 - yard0)], [900, rail + (yard0 - rail) * 0.28 + (yard1 - yard0) + (900 - yard1) * 0.5]]);
  const ax = new Axis([[-400, -240], [0, 0], [140, 63], [1200, 63 + 1060 * 0.75]]);
  return new Warp(ax, ay);
}

// ---------------------------------------------------------------------------------------------------- drawing

export const SCHEM = {
  bg: '#0b131a', grid: 'rgba(120,150,175,0.07)', water: '#0e2638', waterEdge: '#2f5b7a',
  tractorLine: '#d9b93c', truckLine: '#6fa8d6', area: 'rgba(130,160,185,0.06)', areaEdge: 'rgba(130,160,185,0.28)',
  label: '#9fb3c3', ink: '#e6edf2',
};

const TRUCK_ONLY = /^(pubIn|ingate|gateApron|trouble|REF|hold|yardLine|outRoad|yardExit|OM|outGate|pubOut)|^YE\.1$|^YX\.1$/;
const SHARED = /^(road407|yard\d+\.)/;

export interface SchemCtx {
  scale: number; // px per display unit
  f: (size: number, bold?: boolean, minPx?: number) => string;
  prev: Map<number, { spine: Vec[] }>;
  alpha: number;
  prevRs: Map<number, number>;
  prevCrane: { x: number; y: number; z: number } | null;
  hl: { vehicles: Set<number>; stacks: { bay: number; row: number; color: string }[]; zone: number | null };
  paths: boolean;
  boxColor: (c: Container | undefined) => string;
  colors: { tractor: string; rs: string; hatch: string };
  cab: (haulier: string) => string;
}

function poly(g: CanvasRenderingContext2D, pts: Vec[]): void { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y); }
function lerpV(a: Vec, b: Vec, t: number): Vec { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + rr, y); g.arcTo(x + w, y, x + w, y + h, rr); g.arcTo(x + w, y + h, x, y + h, rr); g.arcTo(x, y + h, x, y, rr); g.arcTo(x, y, x + w, y, rr); g.closePath();
}
/** Offset a polyline sideways by d (display units). */
function offset(pts: Vec[], d: number): Vec[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: p.x - ((b.y - a.y) / len) * d, y: p.y + ((b.x - a.x) / len) * d };
  });
}

export function drawSchematic(g: CanvasRenderingContext2D, sim: Sim, W: Warp, c: SchemCtx, view: [number, number, number, number]): void {
  const L = sim.layout, net = L.net, s = c.scale;
  const lw = Math.min(1.9, 4.5 / s); // line width: ~4.5 px on screen, but never wider than the stand spacing allows
  const [vx0, vy0, vx1, vy1] = view;

  // Background: dot grid every 10 units.
  g.fillStyle = SCHEM.bg; g.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
  if (s > 1.2) {
    g.fillStyle = SCHEM.grid;
    const r = Math.max(0.25, 1 / s);
    for (let x = Math.floor(vx0 / 10) * 10; x < vx1; x += 10) for (let y = Math.floor(vy0 / 10) * 10; y < vy1; y += 10) g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // Water and the quay line.
  g.fillStyle = SCHEM.water; g.fillRect(vx0, vy0, vx1 - vx0, W.y(0) - vy0);
  g.strokeStyle = SCHEM.waterEdge; g.lineWidth = lw * 0.6; g.beginPath(); g.moveTo(vx0, W.y(0)); g.lineTo(vx1, W.y(0)); g.stroke();

  // Areas: faint rounded panels behind each group, with a small caps title.
  const areas: { t: string; r: [number, number, number, number]; left?: boolean }[] = [];
  const bboxOf = (pred: (k: string) => boolean, pad: number): [number, number, number, number] | null => {
    const st = net.stands.filter((x) => pred(x.kind));
    if (!st.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const x of st) for (const p of net.links[x.link].line.pts) { const q = W.p(p); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
  };
  areas.push({ t: 'QUAY · BERTH 1', r: [W.x(-14), W.y(1), W.x(452), W.y(L.laneY.railLand + 3)] });
  const b = L.block, bx1 = b.x0 + b.bays * b.bayPitch;
  areas.push({ t: 'YARD · BLOCK A', r: [W.x(b.x0 - 4), W.y(L.laneY.road - 3), W.x(bx1 + 4), W.y(b.rowY0 + b.rows * b.rowPitch + 4)] });
  const pool = bboxOf((k) => k === 'pool', 4); if (pool) areas.push({ t: 'TRACTOR POOL', r: pool });
  const gate = bboxOf((k) => k === 'gate', 5); if (gate) areas.push({ t: 'IN-GATE', r: gate, left: true });
  const tw = bboxOf((k) => k === 'trouble', 4); if (tw) areas.push({ t: 'TROUBLE WINDOW', r: tw, left: true });
  const hold = bboxOf((k) => k === 'hold', 4); if (hold) areas.push({ t: 'TRUCK HOLDING', r: hold, left: true });
  if (L.land) { const ox = W.x(L.land.outGateX), oy = W.y(L.land.outY); areas.push({ t: 'OUT-GATE', r: [ox - 7, oy - 7, ox + 7, oy + 7] }); }
  for (const a of areas) {
    const [x0, y0, x1, y1] = a.r;
    g.fillStyle = SCHEM.area; rrect(g, x0, y0, x1 - x0, y1 - y0, 3); g.fill();
    g.strokeStyle = SCHEM.areaEdge; g.lineWidth = Math.max(0.2, 1 / s); g.stroke();
  }
  // Zone shading for the player's reach stacker.
  if (c.hl.zone !== null) {
    const z = sim.yard.g.zones[c.hl.zone];
    g.fillStyle = 'rgba(86,180,233,0.10)'; g.fillRect(W.x(z.x0), W.y(b.aisleY - 6), W.x(z.x1) - W.x(z.x0), W.y(b.rowY0 + b.rows * b.rowPitch + 2) - W.y(b.aisleY - 6));
  }

  // Lines: tractor network, truck network, and the shared yard road drawn as both side by side.
  const wl = (pts: Vec[]) => pts.map((p) => W.p(p));
  g.lineCap = 'round'; g.lineJoin = 'round';
  const standLinks = new Set(net.stands.map((x) => x.link));
  const kindOf = (name: string) => (!L.land ? 'tractor' : TRUCK_ONLY.test(name) ? 'truck' : SHARED.test(name) ? 'shared' : 'tractor');
  for (const pass of [0, 1]) for (const link of net.links) {
    if (standLinks.has(link.id)) continue;
    const pts = wl(link.line.pts);
    const k = kindOf(link.name);
    if (pass === 0) { g.strokeStyle = SCHEM.bg; g.lineWidth = lw * (k === 'shared' ? 2.6 : 1.9); poly(g, pts); g.stroke(); continue; }
    g.lineWidth = lw * (link.kind === 'box' ? 0.8 : 1);
    if (k === 'shared') {
      g.strokeStyle = SCHEM.tractorLine; poly(g, offset(pts, -lw * 0.55)); g.stroke();
      g.strokeStyle = SCHEM.truckLine; poly(g, offset(pts, lw * 0.55)); g.stroke();
    } else {
      g.strokeStyle = k === 'truck' ? SCHEM.truckLine : SCHEM.tractorLine; poly(g, pts); g.stroke();
    }
  }
  // Direction arrows along the long roads.
  g.fillStyle = 'rgba(11,19,26,0.85)';
  for (const link of net.links) {
    if (link.kind === 'box' || standLinks.has(link.id) || link.line.length < 30) continue;
    for (let d = 15; d < link.line.length - 8; d += 45) {
      const a = W.p(link.line.at(d).p), bb = W.p(link.line.at(d + 1).p);
      const h = Math.atan2(bb.y - a.y, bb.x - a.x);
      g.save(); g.translate(a.x, a.y); g.rotate(h);
      g.beginPath(); g.moveTo(lw * 0.45, 0); g.lineTo(-lw * 0.35, -lw * 0.38); g.lineTo(-lw * 0.35, lw * 0.38); g.closePath(); g.fill();
      g.restore();
    }
  }
  // Stations: capsules on each stand, named.
  for (const st of net.stands) {
    const pts = wl(net.links[st.link].line.pts);
    const k = kindOf(net.links[st.link].name);
    const col = st.kind === 'pool' || st.kind === 'yard' && k !== 'shared' ? SCHEM.tractorLine : st.kind === 'yard' ? '#cfd8df' : SCHEM.truckLine;
    g.strokeStyle = SCHEM.bg; g.lineWidth = lw * 2.4; poly(g, pts); g.stroke();
    g.strokeStyle = col; g.lineWidth = lw * 2.4; poly(g, pts); g.stroke();
    g.strokeStyle = SCHEM.bg; g.lineWidth = lw * 1.4; poly(g, pts); g.stroke();
  }

  // Yard block: stacks as cells.
  const y = sim.yard;
  const cw = (bx: number) => [W.x(bx - 6.1), W.x(bx + 6.1)];
  for (let bb2 = 0; bb2 < y.g.bays; bb2++) for (let r = 0; r < y.g.rows; r++) {
    const st = y.stacks[bb2][r];
    const [x0, x1] = cw(y.bayX(bb2));
    const y0 = W.y(y.rowY(r) - 1.15), y1 = W.y(y.rowY(r) + 1.15);
    if (st.length) {
      g.fillStyle = c.boxColor(sim.containers.get(st[st.length - 1]));
      g.globalAlpha = 0.5 + 0.5 * (st.length / y.maxTiers[r]);
      g.fillRect(x0, y0, x1 - x0, y1 - y0); g.globalAlpha = 1;
      if (s > 3.4) { g.fillStyle = '#0b131a'; g.font = c.f(1.7, true, 0); g.fillText(String(st.length), (x0 + x1) / 2 - 0.5, y1 - 0.45); }
    } else { g.strokeStyle = 'rgba(160,180,195,0.25)'; g.lineWidth = Math.max(0.12, 0.6 / s); g.strokeRect(x0, y0, x1 - x0, y1 - y0); }
  }
  for (const z of y.g.zones.slice(0, -1)) { g.strokeStyle = SCHEM.areaEdge; g.lineWidth = Math.max(0.2, 1 / s); g.setLineDash([1.2, 1.2]); g.beginPath(); g.moveTo(W.x(z.x1), W.y(b.aisleY - 4)); g.lineTo(W.x(z.x1), W.y(b.rowY0 + b.rows * b.rowPitch)); g.stroke(); g.setLineDash([]); }
  for (const h of c.hl.stacks) {
    const [x0, x1] = cw(y.bayX(h.bay));
    g.strokeStyle = h.color; g.lineWidth = Math.max(0.5, 2 / s); g.strokeRect(x0 - 0.3, W.y(y.rowY(h.row) - 1.5), x1 - x0 + 0.6, W.y(y.rowY(h.row) + 1.5) - W.y(y.rowY(h.row) - 1.5));
  }
  // Reach stacker aisle.
  g.strokeStyle = 'rgba(213,94,0,0.45)'; g.lineWidth = Math.max(0.3, 1.2 / s); g.setLineDash([2, 1.5]);
  g.beginPath(); g.moveTo(W.x(b.x0), W.y(b.aisleY)); g.lineTo(W.x(bx1), W.y(b.aisleY)); g.stroke(); g.setLineDash([]);

  // Ship: hull outline with bay cells.
  const call = sim.calls[sim.activeCall];
  if (call && call.status !== 'gone') {
    const cy = VESSEL_CLASS.centreY, hb = call.beam / 2;
    const x0 = W.x(call.x), x1 = W.x(call.x + call.loa), y0 = W.y(cy - hb), y1 = W.y(cy + hb);
    g.fillStyle = '#132231'; g.strokeStyle = '#7f9bb0'; g.lineWidth = Math.max(0.3, 1.2 / s);
    g.beginPath(); g.moveTo(x0, (y0 + y1) / 2); g.lineTo(x0 + 5, y0); g.lineTo(x1, y0); g.lineTo(x1, y1); g.lineTo(x0 + 5, y1); g.closePath(); g.fill(); g.stroke();
    for (const bay of call.bays) {
      const bx = call.x + bay.dx;
      const [cx0, cx1] = [W.x(bx - 6), W.x(bx + 6)];
      const rows = new Map<number, string | null>();
      bay.deck.forEach((st, i) => rows.set(call.deckRows[i], st.length ? st[st.length - 1] : null));
      if (bay.hatch !== 'closed') bay.hold.forEach((st, i) => { if (!rows.get(call.holdRows[i])) rows.set(call.holdRows[i], st.length ? st[st.length - 1] : null); });
      if (bay.hatch === 'closed') { g.fillStyle = 'rgba(60,110,71,0.55)'; g.fillRect(cx0, W.y(rowY(3) - 1.3), cx1 - cx0, W.y(rowY(4) + 1.3) - W.y(rowY(3) - 1.3)); }
      for (const [rowNo, id] of rows) {
        if (!id) continue;
        g.fillStyle = c.boxColor(sim.containers.get(id));
        g.fillRect(cx0, W.y(rowY(rowNo) - 1.05), cx1 - cx0, W.y(rowY(rowNo) + 1.05) - W.y(rowY(rowNo) - 1.05));
      }
    }
    g.fillStyle = '#d9e2e8'; g.fillRect(x1 - (x1 - x0) * 0.09, W.y(cy - 6), (x1 - x0) * 0.06, W.y(cy + 6) - W.y(cy - 6));
    g.fillStyle = SCHEM.ink; g.font = c.f(3, true); g.fillText(`${call.name}  ${call.voyage}`, x0 + 6, y0 - 2);
    for (const bay of call.bays) if (bay.hatch === 'apron') { g.fillStyle = 'rgba(60,110,71,0.8)'; g.fillRect(W.x(call.berthX + bay.dx - 6), W.y(6), W.x(call.berthX + bay.dx + 6) - W.x(call.berthX + bay.dx - 6), W.y(12) - W.y(6)); }
  }

  // Out-gate: a portal across the out road.
  if (L.land) {
    const ox = W.x(L.land.outGateX), oy = W.y(L.land.outY);
    g.strokeStyle = SCHEM.ink; g.lineWidth = Math.max(0.3, 1.4 / s);
    g.beginPath(); g.moveTo(ox, oy - lw * 2.2); g.lineTo(ox, oy + lw * 2.2); g.stroke();
  }

  // Vehicles: tokens along their (squeezed) path.
  const tokens: { veh: Sim['tractors'][number]['veh']; load: string | null; cab: string; id: number; name: string; refused?: boolean; awaiting?: boolean; truck: boolean }[] = [];
  for (const t of sim.tractors) tokens.push({ veh: t.veh, load: t.load, cab: c.colors.tractor, id: t.veh.id, name: t.name, truck: false });
  if (sim.landside) for (const k of sim.landside.trucks) if (k.veh) tokens.push({ veh: k.veh, load: k.load, cab: c.cab(k.haulier), id: k.id, name: k.plate, refused: k.refused, awaiting: !k.load && k.kind === 'PICK' && !k.served, truck: true });
  const tw2 = Math.max(lw * 1.25, 1.6);
  for (const v of tokens) {
    const cur = sim.traffic.pose(v.veh, 6);
    const p = c.prev.get(v.veh.id);
    const spine = (p ? cur.spine.map((q, i) => lerpV(p.spine[i] ?? q, q, c.alpha)) : cur.spine).map((q) => W.p(q));
    const n = spine.length - 1;
    if (c.hl.vehicles.has(v.id)) { g.strokeStyle = 'rgba(86,180,233,0.6)'; g.lineWidth = tw2 * 2.6; poly(g, spine); g.stroke(); }
    g.strokeStyle = '#05090c'; g.lineWidth = tw2 + Math.max(0.4, 1.6 / s); poly(g, spine); g.stroke();
    const box = v.load ? sim.containers.get(v.load) : undefined;
    g.strokeStyle = box ? c.boxColor(box) : '#4c5862'; g.lineWidth = tw2; poly(g, spine.slice(0, Math.max(2, Math.round(n * 0.8)))); g.stroke();
    if (!box && v.awaiting) { g.strokeStyle = 'rgba(86,180,233,0.8)'; g.lineWidth = tw2 * 0.45; g.setLineDash([0.8, 0.8]); poly(g, spine.slice(0, Math.max(2, Math.round(n * 0.8)))); g.stroke(); g.setLineDash([]); }
    const fr = spine[n];
    g.fillStyle = v.cab; g.beginPath(); g.arc(fr.x, fr.y, tw2 * 0.75, 0, Math.PI * 2); g.fill();
    g.strokeStyle = v.refused ? '#d55e00' : '#05090c'; g.lineWidth = Math.max(0.3, (v.refused ? 2 : 1) / s); g.stroke();
    if (s > 3.2) { g.font = c.f(2); g.lineJoin = 'round'; g.strokeStyle = SCHEM.bg; g.lineWidth = 3 / s; g.strokeText(v.name, fr.x + tw2 * 1.1, fr.y + 0.7); g.fillStyle = SCHEM.ink; g.fillText(v.name, fr.x + tw2 * 1.1, fr.y + 0.7); }
  }
  // Status rings.
  for (const v of tokens) {
    if (!v.veh.blockedBy) continue;
    const held = sim.t - v.veh.blockedSince;
    if (held < 30) continue;
    const q = W.p(sim.traffic.pose(v.veh, 2).front);
    g.strokeStyle = held >= 120 ? '#ff5a4f' : '#f0b442'; g.lineWidth = Math.max(0.4, 2 / s);
    g.beginPath(); g.arc(q.x, q.y, Math.max(3, 9 / s), 0, Math.PI * 2); g.stroke();
  }
  if (c.paths) for (const v of tokens) {
    const end = Math.min(v.veh.stopS, sim.traffic.routeLength(v.veh));
    if (end - v.veh.s < 1) continue;
    const pts: Vec[] = [];
    for (let d = v.veh.s; d < end; d += 4) pts.push(W.p(sim.traffic.pointAt(v.veh, d).p));
    pts.push(W.p(sim.traffic.pointAt(v.veh, end).p));
    g.strokeStyle = 'rgba(240,228,66,0.55)'; g.lineWidth = Math.max(0.3, 1.2 / s); g.setLineDash([2, 1.5]); poly(g, pts); g.stroke(); g.setLineDash([]);
  }

  // Reach stackers: diamonds on the aisle.
  for (const r of sim.rs) {
    const px = W.x(c.prevRs.has(r.id) ? c.prevRs.get(r.id)! + (r.x - c.prevRs.get(r.id)!) * c.alpha : r.x), py = W.y(b.aisleY);
    const d = Math.max(2.2, 6 / s);
    g.fillStyle = c.colors.rs; g.strokeStyle = '#05090c'; g.lineWidth = Math.max(0.3, 1 / s);
    g.beginPath(); g.moveTo(px, py - d); g.lineTo(px + d, py); g.lineTo(px, py + d); g.lineTo(px - d, py); g.closePath(); g.fill(); g.stroke();
    if (r.load) { g.fillStyle = c.boxColor(sim.containers.get(r.load)); g.fillRect(px - d * 0.45, py - d * 0.45, d * 0.9, d * 0.9); }
    g.fillStyle = SCHEM.ink; g.font = c.f(2.2, true); g.fillText(r.name, px + d + 0.6, py - d * 0.4);
  }
  // Crane: a gantry marker across the quay, its trolley and load.
  const cr = sim.crane;
  const cx = W.x(c.prevCrane ? c.prevCrane.x + (cr.x - c.prevCrane.x) * c.alpha : cr.x);
  const ty = W.y(c.prevCrane ? c.prevCrane.y + (cr.trolleyY - c.prevCrane.y) * c.alpha : cr.trolleyY);
  g.strokeStyle = '#c8d1d8'; g.lineWidth = Math.max(0.6, 2.2 / s);
  g.beginPath(); g.moveTo(cx, W.y(-36)); g.lineTo(cx, W.y(L.laneY.railLand + 2)); g.stroke();
  g.lineWidth = Math.max(0.5, 1.6 / s); g.beginPath(); g.moveTo(cx - 5, W.y(L.laneY.railSea)); g.lineTo(cx + 5, W.y(L.laneY.railSea)); g.moveTo(cx - 5, W.y(L.laneY.railLand)); g.lineTo(cx + 5, W.y(L.laneY.railLand)); g.stroke();
  const tsz = Math.max(2.4, 7 / s);
  if (cr.load === 'HATCH') { g.fillStyle = c.colors.hatch; g.fillRect(cx - tsz, ty - tsz * 0.6, tsz * 2, tsz * 1.2); }
  else if (cr.load) { g.fillStyle = c.boxColor(sim.containers.get(cr.load)); g.fillRect(cx - tsz, ty - tsz * 0.4, tsz * 2, tsz * 0.8); }
  else { g.strokeStyle = '#f0e442'; g.lineWidth = Math.max(0.3, 1.2 / s); g.strokeRect(cx - tsz, ty - tsz * 0.4, tsz * 2, tsz * 0.8); }
  g.fillStyle = SCHEM.ink; g.font = c.f(2.6, true); g.fillText(cr.name, cx + 1.5, W.y(L.laneY.railLand + 2) + 3.5);

  // Labels: areas and stations.
  for (const a of areas) {
    g.fillStyle = SCHEM.label; g.font = c.f(2.4, true, 9);
    if (a.left) { g.textAlign = 'right'; g.fillText(a.t, a.r[0] - 1.5, (a.r[1] + a.r[3]) / 2); g.textAlign = 'start'; }
    else g.fillText(a.t, a.r[0] + 1, a.r[1] - 1.2);
  }
  if (s > 2.2) {
    g.font = c.f(1.9, false, 9); g.fillStyle = SCHEM.ink;
    for (const st of net.stands) {
      if (st.kind === 'gate' || st.kind === 'pool') continue;
      if (st.kind !== 'yard' && s < 4.5) continue; // landside bays sit close together: names only when zoomed in
      const pts = wl(net.links[st.link].line.pts);
      const m = pts[0], e = pts[pts.length - 1];
      const horiz = Math.abs(e.x - m.x) >= Math.abs(e.y - m.y);
      if (horiz) g.fillText(st.name, Math.min(m.x, e.x), m.y + lw * 1.2 + 2.2);
      else { g.textAlign = 'center'; g.fillText(st.name, m.x, Math.max(m.y, e.y) + lw * 1.2 + 2.2); g.textAlign = 'start'; }
    }
  }
}
