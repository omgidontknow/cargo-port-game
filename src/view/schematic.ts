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
// The schematic keeps the original map's flat look (owner's preference): yard-grey ground, thin lane lines,
// outlined bays, flat-coloured boxes. Only the geometry is squeezed.

export const SCHEM = { bg: '#2b3136', water: '#123047', quay: '#3a4148', outside: '#20262a', label: '#8796a3' };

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
  colors: { tractor: string; rs: string; hatch: string; lane: string; crane: string; craneDark: string };
  cab: (haulier: string) => string;
}

function poly(g: CanvasRenderingContext2D, pts: Vec[]): void { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y); }
function lerpV(a: Vec, b: Vec, t: number): Vec { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }

export function drawSchematic(g: CanvasRenderingContext2D, sim: Sim, W: Warp, c: SchemCtx, view: [number, number, number, number]): void {
  const L = sim.layout, net = L.net, s = c.scale;
  const [vx0, vy0, vx1, vy1] = view;
  const R = (x0: number, y0: number, x1: number, y1: number): [number, number, number, number] => { const a = W.p({ x: x0, y: y0 }), b = W.p({ x: x1, y: y1 }); return [a.x, a.y, b.x - a.x, b.y - a.y]; };
  const fill = (col: string, x0: number, y0: number, x1: number, y1: number) => { g.fillStyle = col; g.fillRect(...R(x0, y0, x1, y1)); };

  // Ground, water and quay apron.
  g.fillStyle = SCHEM.bg; g.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
  g.fillStyle = SCHEM.water; g.fillRect(vx0, vy0, vx1 - vx0, W.y(0) - vy0);
  fill(SCHEM.quay, -500, 0, 1100, 50);
  g.strokeStyle = '#cfd6db'; g.lineWidth = 0.4; line(g, vx0, W.y(0), vx1, W.y(0));
  g.strokeStyle = '#9aa5ad'; g.lineWidth = 0.3;
  for (const ry of [L.laneY.railSea, L.laneY.railLand]) line(g, W.x(-10), W.y(ry), W.x(450), W.y(ry));
  fill('rgba(255,255,255,0.04)', -10, 5.5, 450, 12.5);

  const F = L.land;
  if (F) {
    // Outside the terminal fence: public roads.
    fill(SCHEM.outside, -500, 50, F.fenceX0, 650); fill(SCHEM.outside, -500, F.fenceY, 1100, 700);
    g.strokeStyle = '#7d8a94'; g.lineWidth = 0.35; g.setLineDash([1.2, 0.8]);
    const fx = W.x(F.fenceX0), fy = W.y(F.fenceY);
    line(g, fx, W.y(50), fx, W.y(F.outY - 5)); line(g, fx, W.y(F.outY + 5), fx, fy);
    line(g, fx, fy, W.x(F.colX - 14), fy); line(g, W.x(F.colX + 14), fy, W.x(470), fy);
    g.setLineDash([]);
  }
  if (c.hl.zone !== null) { const z = sim.yard.g.zones[c.hl.zone]; fill('rgba(86,180,233,0.07)', z.x0, 100, z.x1, 126); }

  // Lanes: thin centre lines; junction boxes dashed.
  for (const link of net.links) {
    g.strokeStyle = link.kind === 'service' ? '#6f8797' : link.kind === 'stand' ? '#4f5a63' : c.colors.lane;
    g.lineWidth = link.kind === 'box' ? 0.25 : 0.35;
    g.setLineDash(link.kind === 'box' ? [1, 1] : []);
    poly(g, link.line.pts.map((p) => W.p(p))); g.stroke();
  }
  g.setLineDash([]);
  // Stands: outlined bays with names.
  g.font = c.f(2.4);
  for (const st of net.stands) {
    const pts = net.links[st.link].line.pts;
    const a = W.p(pts[0]), b = W.p(pts[pts.length - 1]);
    g.strokeStyle = st.kind === 'yard' ? '#9aa5ad' : st.kind === 'gate' ? '#c9b458' : st.kind === 'trouble' ? '#c98a58' : '#59646d'; g.lineWidth = 0.25;
    g.fillStyle = SCHEM.label;
    if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
      g.strokeRect(Math.min(a.x, b.x), a.y - 1.6, Math.abs(b.x - a.x), 3.2);
      if (st.kind === 'gate' || s < 2.5) continue;
      g.fillText(st.name, Math.min(a.x, b.x) + 0.6, a.y + (st.kind === 'yard' ? 4.6 : (pts[0].y < L.laneY.road ? -2.2 : 4.6)));
    } else {
      g.strokeRect(a.x - 1.6, Math.min(a.y, b.y), 3.2, Math.abs(b.y - a.y));
      if (s >= 3.5 && st.kind !== 'gate') g.fillText(st.name, a.x - 2.6, Math.max(a.y, b.y) + 3);
    }
  }
  if (F) {
    // In-gate canopy, trouble window office, holding area outline, out-gate portal.
    const x = F.colX;
    fill('rgba(201,180,88,0.10)', x - 13, F.gateY - 13, x + 13, F.gateY + 13);
    g.strokeStyle = '#c9b458'; g.lineWidth = 0.3; g.strokeRect(...R(x - 13, F.gateY - 13, x + 13, F.gateY + 13));
    fill('#5a4636', x - 38, F.troubleY - 8, x - 28, F.troubleY + 8); g.strokeStyle = '#c98a58'; g.strokeRect(...R(x - 38, F.troubleY - 8, x - 28, F.troubleY + 8));
    g.strokeStyle = 'rgba(135,150,163,0.5)'; g.lineWidth = 0.25; g.setLineDash([1, 1]); g.strokeRect(...R(x - 18, F.holdY - 14, x + 18, F.holdY + 14)); g.setLineDash([]);
    g.strokeStyle = '#c9b458'; g.lineWidth = 0.6; line(g, W.x(F.outGateX), W.y(F.outY - 4.5), W.x(F.outGateX), W.y(F.outY + 4.5));
  }

  // Yard block.
  const y = sim.yard;
  for (let bb = 0; bb < y.g.bays; bb++) for (let r = 0; r < y.g.rows; r++) {
    const st = y.stacks[bb][r];
    const [x0, y0, w, h] = R(y.bayX(bb) - 6.1, y.rowY(r) - 1.22, y.bayX(bb) + 6.1, y.rowY(r) + 1.22);
    g.strokeStyle = '#3d464d'; g.lineWidth = 0.15; g.strokeRect(x0, y0, w, h);
    if (!st.length) continue;
    g.fillStyle = c.boxColor(sim.containers.get(st[st.length - 1]));
    g.globalAlpha = 0.55 + 0.45 * (st.length / y.maxTiers[r]);
    g.fillRect(x0, y0, w, h); g.globalAlpha = 1;
    if (s > 4) { g.fillStyle = '#10151a'; g.font = c.f(1.9, false, 0); g.fillText(String(st.length), x0 + w / 2 - 0.5, y0 + h - 0.5); }
  }
  for (const z of y.g.zones) { g.strokeStyle = '#59646d'; g.lineWidth = 0.2; g.setLineDash([1.5, 1.5]); line(g, W.x(z.x1), W.y(100), W.x(z.x1), W.y(124)); g.setLineDash([]); }
  for (const h of c.hl.stacks) { g.strokeStyle = h.color; g.lineWidth = 0.6; g.strokeRect(...R(y.bayX(h.bay) - 6.4, y.rowY(h.row) - 1.5, y.bayX(h.bay) + 6.4, y.rowY(h.row) + 1.5)); }

  // Ship and hatch covers on the apron.
  const call = sim.calls[sim.activeCall];
  if (call && call.status !== 'gone') {
    const cy = VESSEL_CLASS.centreY, hb = call.beam / 2;
    const x0 = call.x, x1 = call.x + call.loa;
    const P = (x: number, yy: number) => W.p({ x, y: yy });
    g.fillStyle = '#5b2b2b';
    g.beginPath();
    let q = P(x0, cy); g.moveTo(q.x, q.y);
    for (const [px, py] of [[x0 + 2, cy - hb * 0.8], [x0 + 14, cy - hb], [x1 - 3, cy - hb], [x1, cy - hb + 2], [x1, cy + hb - 2], [x1 - 3, cy + hb], [x0 + 14, cy + hb], [x0 + 2, cy + hb * 0.8]]) { q = P(px, py); g.lineTo(q.x, q.y); }
    g.closePath(); g.fill();
    fill('#4b5258', x0 + 10, cy - hb + 1.5, x1 - 4, cy + hb - 1.5);
    fill('#e8e2d6', x1 - 15, cy - 7, x1 - 6, cy + 7);
    for (const bay of call.bays) {
      const bx = call.x + bay.dx;
      fill(bay.hatch === 'closed' ? c.colors.hatch : '#1c2125', bx - 6.3, rowY(3) - 1.5, bx + 6.3, rowY(4) + 1.5);
      const rows = new Map<number, string | null>();
      bay.deck.forEach((st, i) => rows.set(call.deckRows[i], st.length ? st[st.length - 1] : null));
      if (bay.hatch !== 'closed') bay.hold.forEach((st, i) => { if (!rows.get(call.holdRows[i])) rows.set(call.holdRows[i], st.length ? st[st.length - 1] : null); });
      for (const [rowNo, id] of rows) if (id) fill(c.boxColor(sim.containers.get(id)), bx - 6.1, rowY(rowNo) - 1.15, bx + 6.1, rowY(rowNo) + 1.15);
      if (s >= 3) { g.fillStyle = '#c9d2d8'; g.font = c.f(2.2); g.fillText(String(bay.bayNo).padStart(2, '0'), W.x(bx) - 1.3, W.y(cy - hb) - 1); }
    }
    g.fillStyle = '#e7eef3'; g.font = c.f(3, true); g.fillText(`${call.name}  ${call.voyage}`, W.x(x0 + 12), W.y(cy - hb) - 4);
    for (const bay of call.bays) if (bay.hatch === 'apron') {
      fill(c.colors.hatch, call.berthX + bay.dx - 6.3, 6, call.berthX + bay.dx + 6.3, 12);
      g.strokeStyle = '#7fae86'; g.lineWidth = 0.2; g.strokeRect(...R(call.berthX + bay.dx - 6.3, 6, call.berthX + bay.dx + 6.3, 12));
    }
  }

  // Tractors and trucks on the squeezed roads.
  const vehs: { veh: Sim['tractors'][number]['veh']; load: string | null; cab: string; id: number; name: string; refused?: boolean; awaiting?: boolean }[] = [];
  for (const t of sim.tractors) vehs.push({ veh: t.veh, load: t.load, cab: c.colors.tractor, id: t.veh.id, name: t.name });
  if (sim.landside) for (const k of sim.landside.trucks) if (k.veh) vehs.push({ veh: k.veh, load: k.load, cab: c.cab(k.haulier), id: k.id, name: k.plate, refused: k.refused, awaiting: !k.load && k.kind === 'PICK' && !k.served });
  for (const v of vehs) {
    const cur = sim.traffic.pose(v.veh, 6);
    const p = c.prev.get(v.veh.id);
    const spine = (p ? cur.spine.map((q, i) => lerpV(p.spine[i] ?? q, q, c.alpha)) : cur.spine).map((q) => W.p(q));
    const n = spine.length - 1, front = spine[n], back = spine[0];
    if (c.hl.vehicles.has(v.id)) { g.strokeStyle = 'rgba(86,180,233,0.55)'; g.lineWidth = 4.5; g.lineCap = 'round'; poly(g, spine); g.stroke(); g.lineCap = 'butt'; }
    g.strokeStyle = '#4a5157'; g.lineWidth = 2.1; g.lineCap = 'butt'; poly(g, spine); g.stroke();
    const h = Math.atan2(front.y - spine[n - 1].y, front.x - spine[n - 1].x);
    g.save(); g.translate(front.x, front.y); g.rotate(h);
    g.fillStyle = v.cab; g.fillRect(-3, -1.15, 4, 2.3);
    g.fillStyle = '#333'; g.fillRect(0.1, -0.95, 0.7, 1.9);
    if (v.refused) { g.fillStyle = '#d55e00'; g.fillRect(-3, -1.15, 0.9, 2.3); }
    g.restore();
    const boxPts = spine.slice(0, Math.max(2, Math.round(n * 0.78)));
    const box = v.load ? sim.containers.get(v.load) : undefined;
    if (box) { g.strokeStyle = c.boxColor(box); g.lineWidth = 2.0; poly(g, boxPts); g.stroke(); }
    else if (v.awaiting) { g.strokeStyle = 'rgba(86,180,233,0.55)'; g.lineWidth = 2.0; g.setLineDash([1.2, 0.9]); poly(g, boxPts); g.stroke(); g.setLineDash([]); }
    if (s > 3) { g.fillStyle = '#fff'; g.font = c.f(2.2); g.fillText(v.name, back.x - 1, back.y - 2); }
  }
  for (const v of vehs) {
    if (!v.veh.blockedBy) continue;
    const held = sim.t - v.veh.blockedSince;
    if (held < 30) continue;
    const q = W.p(sim.traffic.pose(v.veh, 2).front);
    g.strokeStyle = held >= 120 ? '#ff5a4f' : '#f0b442'; g.lineWidth = Math.max(0.4, 2 / s);
    g.beginPath(); g.arc(q.x, q.y, Math.max(3.5, 9 / s), 0, Math.PI * 2); g.stroke();
  }
  if (c.paths) for (const v of vehs) {
    const end = Math.min(v.veh.stopS, sim.traffic.routeLength(v.veh));
    if (end - v.veh.s < 1) continue;
    const pts: Vec[] = [];
    for (let d = v.veh.s; d < end; d += 4) pts.push(W.p(sim.traffic.pointAt(v.veh, d).p));
    pts.push(W.p(sim.traffic.pointAt(v.veh, end).p));
    g.strokeStyle = 'rgba(240,228,66,0.55)'; g.lineWidth = 0.6; g.setLineDash([2, 1.5]); poly(g, pts); g.stroke(); g.setLineDash([]);
  }

  // Reach stackers.
  for (const r of sim.rs) {
    const px = W.x(c.prevRs.has(r.id) ? c.prevRs.get(r.id)! + (r.x - c.prevRs.get(r.id)!) * c.alpha : r.x), ay = W.y(y.g.aisleY);
    g.fillStyle = c.colors.rs; g.fillRect(px - 2, ay - 4.5, 4, 8);
    g.fillStyle = '#2a2f33'; g.fillRect(px - 1.4, ay + 1.3, 2.8, 2);
    if (r.load) { const w = W.x(r.x + 6.1) - W.x(r.x - 6.1); g.fillStyle = c.boxColor(sim.containers.get(r.load)); g.fillRect(px - w / 2, ay - 6.2, w, 2.3); g.strokeStyle = '#111'; g.lineWidth = 0.15; g.strokeRect(px - w / 2, ay - 6.2, w, 2.3); }
    g.fillStyle = '#fff'; g.font = c.f(2.2); g.fillText(r.name, px - 2.2, ay + 6.5);
  }

  // STS crane on top.
  const cr = sim.crane;
  const cxw = c.prevCrane ? c.prevCrane.x + (cr.x - c.prevCrane.x) * c.alpha : cr.x;
  const x = W.x(cxw), hw = W.x(cxw + 13) - x;
  const ty = W.y(c.prevCrane ? c.prevCrane.y + (cr.trolleyY - c.prevCrane.y) * c.alpha : cr.trolleyY);
  const hz = c.prevCrane ? c.prevCrane.z + (cr.hoistZ - c.prevCrane.z) * c.alpha : cr.hoistZ;
  const rsY = W.y(L.laneY.railSea), rlY = W.y(L.laneY.railLand);
  g.globalAlpha = 0.92;
  g.fillStyle = c.colors.craneDark; g.fillRect(x - hw, rsY - 1, hw * 2, 2); g.fillRect(x - hw, rlY - 1, hw * 2, 2);
  g.fillStyle = c.colors.crane; g.fillRect(x - 2, W.y(-38), 4, W.y(50) - W.y(-38));
  g.fillStyle = c.colors.craneDark; g.fillRect(x - hw, rsY - 1, 2, rlY - rsY + 2); g.fillRect(x + hw - 2, rsY - 1, 2, rlY - rsY + 2);
  g.globalAlpha = 1;
  const k = 1 + Math.max(0, hz) / 60, bw = (W.x(cxw + 6.1) - x) * k;
  g.fillStyle = '#2d3a44'; g.fillRect(x - 3, ty - 2, 6, 4);
  if (cr.load === 'HATCH') { g.fillStyle = c.colors.hatch; g.fillRect(x - bw * 1.03, ty - 3 * k, bw * 2.06, 6 * k); }
  else if (cr.load) { g.fillStyle = c.boxColor(sim.containers.get(cr.load)); g.fillRect(x - bw, ty - 1.22 * k, bw * 2, 2.44 * k); g.strokeStyle = '#111'; g.lineWidth = 0.15; g.strokeRect(x - bw, ty - 1.22 * k, bw * 2, 2.44 * k); }
  else { g.strokeStyle = '#f0e442'; g.lineWidth = 0.35; g.strokeRect(x - bw, ty - 1.22 * k, bw * 2, 2.44 * k); }
  g.fillStyle = '#fff'; g.font = c.f(2.6, true); g.fillText(cr.name, x - 3, W.y(50) - 2);

  // Labels.
  const lab = (t: string, wx: number, wy: number, size = 3) => { g.font = c.f(size); g.fillText(t, W.x(wx), W.y(wy)); };
  g.fillStyle = SCHEM.label;
  lab('Tractor pool', 42, 70);
  if (s >= 2) { lab('Crane lane', 22, 15.3); lab('Through lane', 22, 23.3); }
  lab('Block A', L.block.x0 + 2, 128);
  if (F) {
    g.fillStyle = '#b7c2ca';
    lab('In-gate', F.colX + 15, F.gateY + 1, 3.4); lab('Trouble window', F.colX - 62, F.troubleY - 10, 3.4); lab('Truck holding', F.colX - 44, F.holdY + 1, 3.4);
    lab('Out-gate (OCR)', F.outGateX - 10, F.outY - 7, 3.4); lab('Public road', F.colX + 4, F.fenceY + 14, 3.4); lab('to the motorway', -44, F.outY - 4, 3.4);
  }
}
