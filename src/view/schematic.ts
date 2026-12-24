/**
 * Schematic view: the same road network the sim runs on, redrawn as a compact diagram (see diagram.ts). Every road
 * keeps its true length; positions and directions are rearranged to fit the screen. Flat look of the original map
 * (owner's preference): yard-grey ground, thin lane lines, outlined bays, flat-coloured boxes. View-only.
 */
import type { Sim } from '../sim/sim';
import type { Container } from '../sim/types';
import type { Vec } from '../sim/geometry';
import type { Vehicle } from '../sim/traffic';
import { boxHalf, rowY, VESSEL_CLASS } from '../sim/vessel';
import { APRON_Y } from '../sim/systems/constants';
import { FLOW_FENCE, type Diagram } from './diagram';
import { boomUp, CRANE_TINT, craneTag, PORTAL_HALF } from './cranes';

export const SCHEM = { bg: '#2b3136', water: '#123047', quay: '#3a4148', outside: '#20262a', label: '#8796a3' };

export interface SchemCtx {
  scale: number; // px per metre
  f: (size: number, bold?: boolean, minPx?: number) => string;
  prev: Map<number, { s?: number; r0?: number }>;
  alpha: number;
  prevRs: Map<number, number>;
  prevCrane: { x: number; y: number; z: number }[];
  hl: { vehicles: Set<number>; stacks: { bay: number; row: number; color: string }[]; zone: number | null };
  paths: boolean;
  boxColor: (c: Container | undefined) => string;
  colors: { tractor: string; rs: string; hatch: string; lane: string; crane: string; craneDark: string };
  cab: (haulier: string) => string;
}

function poly(g: CanvasRenderingContext2D, pts: Vec[]): void { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y); }
function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
/** Axis-aligned rectangle through a mapping of its world corners (the block is turned a quarter). */
function rectVia(m: (p: Vec) => Vec, x0: number, y0: number, x1: number, y1: number): [number, number, number, number] {
  const a = m({ x: x0, y: y0 }), b = m({ x: x1, y: y1 });
  return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
}

export function drawSchematic(g: CanvasRenderingContext2D, sim: Sim, D: Diagram, c: SchemCtx, view: [number, number, number, number]): void {
  const L = sim.layout, net = L.net, s = c.scale, F = L.land;
  // Turned shape (tall screens): draw in flow units under a quarter turn; text is turned back upright, except
  // names that run along a road or the ship (they read top to bottom, along it).
  const T = D.turned;
  const [vx0, vy0, vx1, vy1] = D.unturnRect(view);
  if (T) { g.save(); g.transform(0, 1, -1, 0, 0, 0); }
  const tx = (t: string, x: number, y: number, along = false) => {
    if (!T || along) { g.fillText(t, x, y); return; }
    g.save(); g.translate(x, y); g.rotate(-Math.PI / 2); g.fillText(t, 0, 0); g.restore();
  };
  const qe = D.quayEnd;
  const Bk = (p: Vec) => D.block(p), Qy = (p: Vec) => D.quay(p), Ld = (p: Vec) => D.land(p);

  // Ground, water, quay apron (the quay runs along the top of the diagram).
  g.fillStyle = SCHEM.bg; g.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
  g.fillStyle = SCHEM.water; g.fillRect(vx0, vy0, vx1 - vx0, Math.max(0, -vy0));
  g.fillStyle = SCHEM.quay; g.fillRect(vx0, 0, vx1 - vx0, 34);
  g.strokeStyle = '#cfd6db'; g.lineWidth = 0.4; line(g, vx0, 0, vx1, 0);
  g.strokeStyle = '#9aa5ad'; g.lineWidth = 0.3;
  for (const ry of [L.laneY.railSea, L.laneY.railLand]) line(g, -10, ry, qe, ry);
  g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(-10, 5.5, qe + 10, 7);
  if (F) {
    // Outside the terminal fence: the public roads come in from below.
    g.fillStyle = SCHEM.outside; g.fillRect(vx0, FLOW_FENCE, vx1 - vx0, Math.max(0, vy1 - FLOW_FENCE));
    g.strokeStyle = '#7d8a94'; g.lineWidth = 0.35; g.setLineDash([1.2, 0.8]);
    line(g, -20, FLOW_FENCE, 4, FLOW_FENCE); line(g, 16, FLOW_FENCE, 321, FLOW_FENCE); line(g, 333, FLOW_FENCE, 430, FLOW_FENCE);
    g.setLineDash([]);
  }
  if (c.hl.zone !== null) { const z = sim.yard.g.zones[c.hl.zone]; g.fillStyle = 'rgba(86,180,233,0.07)'; g.fillRect(...rectVia(Bk, z.x0, 100, z.x1, 126)); }

  // Roads: thin centre lines; junction boxes dashed.
  for (const link of net.links) {
    g.strokeStyle = link.kind === 'service' ? '#6f8797' : link.kind === 'stand' ? '#4f5a63' : c.colors.lane;
    g.lineWidth = link.kind === 'box' ? 0.3 : 0.5;
    g.setLineDash(link.kind === 'box' ? [1, 1] : []);
    poly(g, D.lines[link.id].pts); g.stroke();
  }
  g.setLineDash([]);
  // Stands: outlined bays along their diagram line, with names.
  g.font = c.f(2.4);
  for (const st of net.stands) {
    const pts = D.lines[st.link].pts, a = pts[0], b = pts[pts.length - 1];
    g.strokeStyle = st.kind === 'yard' ? '#9aa5ad' : st.kind === 'gate' ? '#c9b458' : st.kind === 'trouble' ? '#c98a58' : st.kind === 'buffer' ? 'rgba(242,177,52,0.8)' : '#59646d'; g.lineWidth = st.kind === 'buffer' ? 0.3 : 0.25;
    if (st.kind === 'buffer') g.setLineDash([1.2, 0.9]);
    const horiz = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    if (horiz) g.strokeRect(Math.min(a.x, b.x), a.y - 1.6, Math.abs(b.x - a.x), 3.2);
    else g.strokeRect(a.x - 1.6, Math.min(a.y, b.y), 3.2, Math.abs(b.y - a.y));
    g.setLineDash([]);
    g.fillStyle = SCHEM.label;
    if (st.kind === 'yard') {
      g.textAlign = 'center'; tx(st.name, (a.x + b.x) / 2, 127.5); g.textAlign = 'left';
    }
    else if (s >= 3.5 && st.kind !== 'gate' && horiz) tx(st.name, Math.min(a.x, b.x) + 0.6, a.y - 2.2);
  }

  if (F) {
    // In-gate canopy, trouble window office, holding area outline, out-gate portal.
    const x = F.colX;
    g.fillStyle = 'rgba(201,180,88,0.10)'; g.fillRect(...rectVia(Ld, x - 13, F.gateY - 13, x + 13, F.gateY + 13));
    g.strokeStyle = '#c9b458'; g.lineWidth = 0.3; g.strokeRect(...rectVia(Ld, x - 13, F.gateY - 13, x + 13, F.gateY + 13));
    g.fillStyle = '#5a4636'; g.fillRect(...rectVia(Ld, x - 38, F.troubleY - 8, x - 28, F.troubleY + 8));
    g.strokeStyle = '#c98a58'; g.strokeRect(...rectVia(Ld, x - 38, F.troubleY - 8, x - 28, F.troubleY + 8));
    g.strokeStyle = 'rgba(135,150,163,0.5)'; g.lineWidth = 0.25; g.setLineDash([1, 1]); g.strokeRect(...rectVia(Ld, x - 18, F.holdY - 14, x + 18, F.holdY + 14)); g.setLineDash([]);
    const pg = D.onLink(F.outGateLink, F.outGateStopS).p;
    g.strokeStyle = '#c9b458'; g.lineWidth = 0.6; line(g, pg.x, pg.y - 4.5, pg.x, pg.y + 4.5);
  }

  // Yard block (as on the site plan, shifted with the quay).
  const y = sim.yard;
  for (let bb = 0; bb < y.g.bays; bb++) for (let r = 0; r < y.g.rows; r++) {
    const st = y.stacks[bb][r];
    const [x0, y0, w, h] = rectVia(Bk, y.bayX(bb) - 6.1, y.rowY(r) - 1.22, y.bayX(bb) + 6.1, y.rowY(r) + 1.22);
    g.strokeStyle = '#3d464d'; g.lineWidth = 0.15; g.strokeRect(x0, y0, w, h);
    if (!st.length) continue;
    const top = sim.containers.get(st[st.length - 1]), hb = boxHalf(top);
    g.fillStyle = c.boxColor(top);
    g.globalAlpha = 0.55 + 0.45 * (st.length / y.maxTiers[r]);
    g.fillRect(...rectVia(Bk, y.bayX(bb) - hb, y.rowY(r) - 1.22, y.bayX(bb) + hb, y.rowY(r) + 1.22)); g.globalAlpha = 1;
    if (s > 5) { g.fillStyle = '#10151a'; g.font = c.f(1.9, false, 0); tx(String(st.length), x0 + w / 2 - 0.5, y0 + h / 2 + 0.7); }
  }
  for (const z of y.g.zones) { const a = Bk({ x: z.x1, y: 100 }), b = Bk({ x: z.x1, y: 124 }); g.strokeStyle = '#59646d'; g.lineWidth = 0.2; g.setLineDash([1.5, 1.5]); line(g, a.x, a.y, b.x, b.y); g.setLineDash([]); }
  for (const h of c.hl.stacks) { g.strokeStyle = h.color; g.lineWidth = 0.6; g.strokeRect(...rectVia(Bk, y.bayX(h.bay) - 6.4, y.rowY(h.row) - 1.5, y.bayX(h.bay) + 6.4, y.rowY(h.row) + 1.5)); }

  // The ship at berth 2 (Act I · 4), while STS3 is still finishing her: her west end, running off the plan.
  const b2 = sim.berth2;
  if (b2 && sim.t < b2.done + b2.delay) {
    const cy = VESSEL_CLASS.centreY, hb = 16, x0 = 388, x1 = 470;
    g.fillStyle = '#23465a';
    poly(g, [[x0, cy], [x0 + 2, cy - hb * 0.8], [x0 + 14, cy - hb], [x1, cy - hb], [x1, cy + hb], [x0 + 14, cy + hb], [x0 + 2, cy + hb * 0.8]].map(([px, py]) => Qy({ x: px, y: py })));
    g.closePath(); g.fill();
    g.fillStyle = '#4b5258'; g.fillRect(...rectVia(Qy, x0 + 10, cy - hb + 1.5, x1, cy + hb - 1.5));
    // Her remaining boxes thin out as the night goes on (a picture, not simulated; as the site plan).
    const left = Math.max(0, Math.min(1, (b2.done + b2.delay - sim.t) / 9000));
    for (let i = 0; i < 5; i++) for (let r = 0; r < 9; r++) {
      if (((i * 7 + r * 3) % 10) / 10 >= left) continue;
      g.fillStyle = ['#b8732e', '#5b7f9a', '#8a3d3d', '#6b8a4a'][(i + r) % 4];
      g.fillRect(...rectVia(Qy, x0 + 16 + i * 13.2, cy - hb + 3 + r * 3.1, x0 + 28.4 + i * 13.2, cy - hb + 5.6 + r * 3.1));
    }
    if (s >= 1.5) { g.fillStyle = '#c9d2d8'; g.font = c.f(3, true); tx(`${b2.ship} · berth 2`, Qy({ x: 400, y: 0 }).x, cy - 18, true); }
  }

  // Ship and hatch covers on the apron.
  const call = sim.calls[sim.activeCall];
  if (call && call.status !== 'gone') {
    const cy = VESSEL_CLASS.centreY, hb = call.beam / 2;
    const x0 = call.x, x1 = call.x + call.loa;
    // Out on the track while she comes in or leaves: her drawing moves seaward by dy.
    const Qs = (p: Vec) => Qy({ x: p.x, y: p.y + call.dy });
    const fill = (col: string, a0: number, b0: number, a1: number, b1: number) => { g.fillStyle = col; g.fillRect(...rectVia(Qs, a0, b0, a1, b1)); };
    g.fillStyle = '#5b2b2b';
    poly(g, [[x0, cy], [x0 + 2, cy - hb * 0.8], [x0 + 14, cy - hb], [x1 - 3, cy - hb], [x1, cy - hb + 2], [x1, cy + hb - 2], [x1 - 3, cy + hb], [x0 + 14, cy + hb], [x0 + 2, cy + hb * 0.8]].map(([px, py]) => Qs({ x: px, y: py })));
    g.closePath(); g.fill();
    fill('#4b5258', x0 + 10, cy - hb + 1.5, x1 - 4, cy + hb - 1.5);
    fill('#e8e2d6', x1 - 15, cy - 7, x1 - 6, cy + 7);
    for (const bay of call.bays) {
      const bx = call.x + bay.dx;
      const hw = bay.size === 20 ? 3.25 : 6.3;
      fill(bay.hatch === 'closed' ? c.colors.hatch : '#1c2125', bx - hw, rowY(3) - 1.5, bx + hw, rowY(4) + 1.5);
      const rows = new Map<number, string | null>();
      bay.deck.forEach((st, i) => rows.set(call.deckRows[i], st.length ? st[st.length - 1] : null));
      if (bay.hatch !== 'closed') bay.hold.forEach((st, i) => { if (!rows.get(call.holdRows[i])) rows.set(call.holdRows[i], st.length ? st[st.length - 1] : null); });
      for (const [rowNo, id] of rows) if (id) { const bc = sim.containers.get(id), hb = boxHalf(bc); fill(c.boxColor(bc), bx - hb, rowY(rowNo) - 1.15, bx + hb, rowY(rowNo) + 1.15); }
      if (s >= 3) { g.fillStyle = '#c9d2d8'; g.font = c.f(2.2); tx(String(bay.bayNo).padStart(2, '0'), Qy({ x: bx, y: 0 }).x - 1.3, cy - hb - 1 + call.dy); }
    }
    g.fillStyle = '#e7eef3'; g.font = c.f(3, true); tx(`${call.name}  ${call.voyage}`, Qy({ x: x0 + 12, y: 0 }).x, T ? -39 : cy - hb - 4 + call.dy, true); // turned: beyond the boom tips
    const lh = sim.lashHold;
    if (lh && lh.found >= 0 && !lh.lifted) {
      const bs = call.bays.filter((b) => b.pos === lh.pos);
      if (bs.length) {
        const lo = Math.min(...bs.map((b) => call.x + b.dx - (b.size === 20 ? 3.25 : 6.3))), hi = Math.max(...bs.map((b) => call.x + b.dx + (b.size === 20 ? 3.25 : 6.3)));
        g.strokeStyle = '#f2b134'; g.lineWidth = 0.6; g.setLineDash([1.5, 1]);
        g.strokeRect(...rectVia(Qs, lo - 0.6, cy - hb + 0.4, hi + 0.6, cy + hb - 0.4)); g.setLineDash([]);
      }
    }
    const rs = sim.restow;
    if (rs && rs.apron.length) {
      const top = sim.containers.get(rs.apron[rs.apron.length - 1]), hbx = boxHalf(top);
      fill(c.boxColor(top && { ...top, outCall: 0 }), rs.x - hbx, APRON_Y - 1.15, rs.x + hbx, APRON_Y + 1.15);
      g.strokeStyle = '#f2b134'; g.lineWidth = 0.4; g.strokeRect(...rectVia(Qy, rs.x - hbx - 0.5, APRON_Y - 1.65, rs.x + hbx + 0.5, APRON_Y + 1.65));
    }
    for (const bay of call.bays) if (bay.hatch === 'apron') {
      fill(c.colors.hatch, call.berthX + bay.dx - 6.3, 6, call.berthX + bay.dx + 6.3, 12);
      g.strokeStyle = '#7fae86'; g.lineWidth = 0.2; g.strokeRect(...rectVia(Qy, call.berthX + bay.dx - 6.3, 6, call.berthX + bay.dx + 6.3, 12));
    }
  }

  // Tractors and trucks: positioned along the diagram roads by route distance.
  const vehs: { veh: Vehicle; load: string | null; cab: string; id: number; name: string; refused?: boolean; awaiting?: boolean }[] = [];
  for (const t of sim.tractors) vehs.push({ veh: t.veh, load: t.load, cab: c.colors.tractor, id: t.veh.id, name: t.name });
  if (sim.landside) for (const k of sim.landside.trucks) if (k.veh) vehs.push({ veh: k.veh, load: k.load, cab: c.cab(k.haulier), id: k.id, name: k.plate, refused: k.refused, awaiting: !k.load && k.kind === 'PICK' && !k.served });
  for (const v of vehs) {
    const p = c.prev.get(v.veh.id);
    const sNow = p && p.s !== undefined && p.r0 === v.veh.route[0] ? p.s + (v.veh.s - p.s) * c.alpha : v.veh.s;
    const r = v.veh.width / 2, len = v.veh.len - 2 * r;
    const spine: Vec[] = [];
    for (let i = 0; i <= 6; i++) spine.push(D.routeAt(v.veh, sNow - r - len + (len * i) / 6));
    const n = spine.length - 1, front = spine[n], back = spine[0];
    if (c.hl.vehicles.has(v.id)) { g.strokeStyle = 'rgba(86,180,233,0.55)'; g.lineWidth = 4.5; g.lineCap = 'round'; poly(g, spine); g.stroke(); g.lineCap = 'butt'; }
    g.strokeStyle = '#4a5157'; g.lineWidth = 2.1; poly(g, spine); g.stroke();
    const hd = Math.atan2(front.y - spine[n - 1].y, front.x - spine[n - 1].x);
    g.save(); g.translate(front.x, front.y); g.rotate(hd);
    g.fillStyle = v.cab; g.fillRect(-3, -1.15, 4, 2.3);
    g.fillStyle = '#333'; g.fillRect(0.1, -0.95, 0.7, 1.9);
    if (v.refused) { g.fillStyle = '#d55e00'; g.fillRect(-3, -1.15, 0.9, 2.3); }
    g.restore();
    const box = v.load ? sim.containers.get(v.load) : undefined;
    const boxPts = spine.slice(0, Math.max(2, Math.round(n * (box && boxHalf(box) < 5 ? 0.42 : 0.78))));
    if (box) { g.strokeStyle = c.boxColor(box); g.lineWidth = 2.0; poly(g, boxPts); g.stroke(); }
    else if (v.awaiting) { g.strokeStyle = 'rgba(86,180,233,0.55)'; g.lineWidth = 2.0; g.setLineDash([1.2, 0.9]); poly(g, boxPts); g.stroke(); g.setLineDash([]); }
    if (s > 3) { g.fillStyle = '#fff'; g.font = c.f(2.2); tx(v.name, back.x - 1, back.y - 2); }
  }
  for (const v of vehs) {
    if (!v.veh.blockedBy) continue;
    const held = sim.t - v.veh.blockedSince;
    if (held < 30) continue;
    const p = c.prev.get(v.veh.id);
    const q = D.routeAt(v.veh, p && p.s !== undefined && p.r0 === v.veh.route[0] ? p.s + (v.veh.s - p.s) * c.alpha : v.veh.s);
    g.strokeStyle = held >= 120 ? '#ff5a4f' : '#f0b442'; g.lineWidth = Math.max(0.4, 2 / s);
    g.beginPath(); g.arc(q.x, q.y, Math.max(3.5, 9 / s), 0, Math.PI * 2); g.stroke();
  }
  if (c.paths) for (const v of vehs) {
    const end = Math.min(v.veh.stopS, sim.traffic.routeLength(v.veh));
    if (end - v.veh.s < 1) continue;
    const pts: Vec[] = [];
    for (let d = v.veh.s; d < end; d += 4) pts.push(D.routeAt(v.veh, d));
    pts.push(D.routeAt(v.veh, end));
    g.strokeStyle = 'rgba(240,228,66,0.55)'; g.lineWidth = 0.6; g.setLineDash([2, 1.5]); poly(g, pts); g.stroke(); g.setLineDash([]);
  }

  // Reach stackers in the aisle (turned with the block).
  for (const r of sim.rs) {
    const rx = c.prevRs.has(r.id) ? c.prevRs.get(r.id)! + (r.x - c.prevRs.get(r.id)!) * c.alpha : r.x;
    const ay = y.g.aisleY;
    g.fillStyle = c.colors.rs; g.fillRect(...rectVia(Bk, rx - 2, ay - 4.5, rx + 2, ay + 3.5));
    g.fillStyle = '#2a2f33'; g.fillRect(...rectVia(Bk, rx - 1.4, ay + 1.3, rx + 1.4, ay + 3.3));
    if (r.load) { const hb = boxHalf(sim.containers.get(r.load)); const R = rectVia(Bk, rx - hb, ay - 6.2, rx + hb, ay - 3.9); g.fillStyle = c.boxColor(sim.containers.get(r.load)); g.fillRect(...R); g.strokeStyle = '#111'; g.lineWidth = 0.15; g.strokeRect(...R); }
    const q = Bk({ x: rx, y: ay });
    g.fillStyle = '#fff'; g.font = c.f(2.2); g.textAlign = 'center'; if (T) tx(r.name, q.x - 3.6, q.y); else tx(r.name, q.x + 2, q.y - 3.2); g.textAlign = 'left';
  }

  // STS cranes on top.
  for (const cr of sim.cranes) {
    const pc = c.prevCrane[cr.id];
    const cxw = pc ? pc.x + (cr.x - pc.x) * c.alpha : cr.x;
    const x = Qy({ x: cxw, y: 0 }).x, hw = PORTAL_HALF;
    const ty = pc ? pc.y + (cr.trolleyY - pc.y) * c.alpha : cr.trolleyY;
    const hz = pc ? pc.z + (cr.hoistZ - pc.z) * c.alpha : cr.hoistZ;
    const rsY = L.laneY.railSea, rlY = L.laneY.railLand;
    g.globalAlpha = 0.92;
    g.fillStyle = c.colors.craneDark; g.fillRect(x - hw, rsY - 1, hw * 2, 2); g.fillRect(x - hw, rlY - 1, hw * 2, 2);
    const tip = boomUp(sim, cr) ? rsY - 9 : -38; // boom up: ends just past the waterside rail
    g.fillStyle = c.colors.crane; g.fillRect(x - 2, tip, 4, 38 - tip);
    g.fillStyle = c.colors.craneDark; g.fillRect(x - hw, rsY - 1, 2, rlY - rsY + 2); g.fillRect(x + hw - 2, rsY - 1, 2, rlY - rsY + 2);
    g.globalAlpha = 1;
    const multi = sim.cranes.length > 1;
    if (multi) { g.fillStyle = CRANE_TINT[cr.id % CRANE_TINT.length]; g.fillRect(x - 2, tip, 4, 2.2); g.fillRect(x - 2, 35.8, 4, 2.2); }
    const k = 1 + Math.max(0, hz) / 60, bw = 6.1 * k;
    g.fillStyle = '#2d3a44'; g.fillRect(x - 3, ty - 2, 6, 4);
    if (cr.load === 'HATCH') { g.fillStyle = c.colors.hatch; g.fillRect(x - bw * 1.03, ty - 3 * k, bw * 2.06, 6 * k); }
    else if (cr.load) { const lb = boxHalf(sim.containers.get(cr.load)) * k; g.fillStyle = c.boxColor(sim.containers.get(cr.load)); g.fillRect(x - lb, ty - 1.22 * k, lb * 2, 2.44 * k); g.strokeStyle = '#111'; g.lineWidth = 0.15; g.strokeRect(x - lb, ty - 1.22 * k, lb * 2, 2.44 * k); }
    else { g.strokeStyle = '#f0e442'; g.lineWidth = 0.35; g.strokeRect(x - bw, ty - 1.22 * k, bw * 2, 2.44 * k); }
    g.fillStyle = '#fff'; g.font = c.f(2.6, true); if (T) { g.textAlign = 'right'; tx(cr.name, x + 1, 37); g.textAlign = 'left'; } else tx(cr.name, x + 3, 41.5);
    if (multi && c.scale >= 2.6) {
      const st = craneTag(sim, cr), ty0 = cr.id % 2 ? -50.4 : -45.2;
      g.font = c.f(2.2, true); const w = g.measureText(st.text).width + 2.4;
      g.fillStyle = 'rgba(20,24,28,0.82)'; g.fillRect(x - w / 2, ty0, w, 4.2);
      g.fillStyle = st.color; g.fillRect(x - w / 2 + 0.6, ty0 + 0.8, 0.8, 2.6);
      g.fillStyle = '#e8eae4'; tx(st.text, x - w / 2 + 1.8, ty0 + 3.1);
    }
  }

  // Labels.
  const lab = (t: string, lx: number, ly: number, size = 3, align: CanvasTextAlign = 'left', along = false) => { g.font = c.f(size); g.textAlign = align; tx(t, lx, ly, along); g.textAlign = 'left'; };
  g.fillStyle = SCHEM.label;
  lab('Tractor pool', 30, 115, 3.4);
  { // Beside the buffer bays, on the quay side of them.
    const q = L.bufferStands, pts = q.flatMap((id) => D.lines[L.net.stands[id].link].pts);
    const x0 = Math.min(...pts.map((p) => p.x)), ym = (Math.min(...pts.map((p) => p.y)) + Math.max(...pts.map((p) => p.y))) / 2;
    g.fillStyle = '#f2b134'; lab(`Yard queue ${sim.yardQueue.length}/${q.length}`, x0 - 2.5, ym + 1, 2.6, T ? 'center' : 'right'); g.fillStyle = SCHEM.label; }
  if (s >= 2) {
    const ly = L.laneY;
    if (sim.cranes.length > 1 && s >= 3.5) ly.cranes.forEach((yy, i) => lab(`${sim.cranes[i].name} lane`, 0, yy - 1.7, 3, 'left', true));
    else lab(sim.cranes.length > 1 ? 'Crane lanes' : 'Crane lane', 0, 15.3, 3, 'left', true);
    if (sim.cranes.length === 1 || s >= 3.5) lab('Through lane', 0, ly.through - 1.7, 3, 'left', true);
  }
  // Block A in the space before its first bay; later blocks beside their first transfer point (the cross aisle is narrow).
  sim.yard.g.parts.forEach((p, i) => lab(`Block ${p.name}`, i ? p.x0 + 25 : p.x0 - 28, i ? 124 : 114, 3.4, 'right'));
  if (F) {
    g.fillStyle = '#b7c2ca';
    const pg = D.onLink(F.outGateLink, F.outGateStopS).p;
    if (T) {
      // Turned: the in-gate runs down the left edge, the trouble window across the bottom. Anchors are flow units
      // (x is screen down, -y is screen right), text upright.
      lab('In-gate', 349, 236, 3.4); lab('Trouble window', 440, 215, 3.4, 'center'); lab('Truck holding', 371, 150, 3.4, 'center');
      lab('Out road', 260, 182, 3); lab('Yard exit', 149, 140, 3, 'right'); lab('Out-gate (OCR)', pg.x, 180, 3, 'center');
      lab('← to the motorway', 14, 276, 3); lab('→ from the motorway', 336, 288, 3);
    } else {
      lab('In-gate', 362, 240, 3.4, 'right'); lab('Trouble window', 366, 222, 3.4, 'right'); lab('Truck holding', 385, 165, 3.4, 'right');
      lab('Out road', 260, 182, 3); lab('Yard exit', 149, 140, 3, 'right'); lab('Out-gate (OCR)', pg.x, 180, 3, 'center');
      lab('↓ to the motorway', 14, 276, 3); lab('↑ from the motorway', 331, 286, 3);
    }
  }
  if (T) g.restore();
}
