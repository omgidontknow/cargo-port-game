import type { Sim } from '../sim/sim';
import type { Container } from '../sim/types';
import { rowY, VESSEL_CLASS } from '../sim/vessel';
import type { Vec } from '../sim/geometry';

/** Colour-blind-safe status colours (Okabe-Ito). */
export const COLORS = {
  IMP: '#56b4e9', EXP: '#e69f00', TS: '#cc79a7', ROB: '#7d8a94', hatch: '#3c6e47',
  water: '#123047', quay: '#3a4148', yard: '#2b3136', lane: '#56606a', rail: '#9aa5ad',
  tractor: '#f0e442', rs: '#d55e00', crane: '#c8d1d8', craneDark: '#6c7a85',
};

export function boxColor(c: Container | undefined): string {
  if (!c) return '#888';
  if (c.outCall === -2) return COLORS.ROB;
  return COLORS[c.flow];
}

export interface Camera { x: number; y: number; scale: number } // world point at canvas top-left, px per metre

export interface VehPose { front: Vec; heading: number; spine: Vec[] }

/** Things the UI wants emphasised (selected truck, target stack...). View-only. */
export interface Highlights { vehicles: Set<number>; stacks: { bay: number; row: number; color: string }[]; zone: number | null }

const HAULIER_CAB: Record<string, string> = {
  'Brackwater Haulage': '#e8e8e8', 'Ostley & Sons': '#8fb3c9', 'Northgate Carriers': '#b9a3c9', 'Fenmoor Freight': '#a9c99b', 'Saltmarsh Transport': '#d9b38c',
};

export class WorldRenderer {
  cam: Camera = { x: -30, y: -48, scale: 2.6 };
  overlays = new Set<string>();
  hl: Highlights = { vehicles: new Set(), stacks: [], zone: null };
  /** World rectangle to fit on screen: [x0, y0, x1, y1]. */
  focus: [number, number, number, number] = [-30, -48, 470, 137];
  constructor(public canvas: HTMLCanvasElement) {}

  /** The whole terminal: zooming out stops here and panning keeps it on screen. */
  bounds: [number, number, number, number] = [-30, -48, 470, 137];

  /** Font for a label of `size` metres, never smaller than `minPx` screen pixels (readable when zoomed out). */
  f(size: number, bold = false, minPx = 10): string {
    return `${bold ? 'bold ' : ''}${Math.max(size, minPx / this.cam.scale).toFixed(2)}px sans-serif`;
  }

  /** Fit a world rectangle on screen, centred. Default: the player's area. */
  fit(rect: [number, number, number, number] = this.focus): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    const [x0, y0, x1, y1] = rect;
    const fw = x1 - x0, fh = y1 - y0;
    this.cam.scale = Math.min(w / fw, h / fh) * 0.97;
    this.cam.x = x0 - (w / this.cam.scale - fw) / 2;
    this.cam.y = y0 - (h / this.cam.scale - fh) / 2;
    this.clamp();
  }
  fitAll(): void { this.fit(this.bounds); }

  /** Keep the zoom between "whole terminal" and close-up, and the view over the terminal. */
  clamp(): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    const [x0, y0, x1, y1] = this.bounds;
    const minScale = Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.9;
    this.cam.scale = Math.max(minScale, Math.min(24, this.cam.scale));
    const vw = w / this.cam.scale, vh = h / this.cam.scale;
    // The view centre stays inside the terminal, so it can never be panned off into empty space.
    const cx = Math.max(x0, Math.min(x1, this.cam.x + vw / 2)), cy = Math.max(y0, Math.min(y1, this.cam.y + vh / 2));
    const fx = vw >= x1 - x0 ? (x0 + x1) / 2 : cx, fy = vh >= y1 - y0 ? (y0 + y1) / 2 : cy;
    this.cam.x = fx - vw / 2; this.cam.y = fy - vh / 2;
  }

  draw(sim: Sim, prev: Map<number, VehPose>, alpha: number, prevRs: Map<number, number>, prevCrane: { x: number; y: number; z: number } | null): void {
    const cv = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== cv.clientWidth * dpr || cv.height !== cv.clientHeight * dpr) { cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr; }
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = COLORS.yard;
    g.fillRect(0, 0, cv.clientWidth, cv.clientHeight);
    const s = this.cam.scale;
    g.setTransform(dpr * s, 0, 0, dpr * s, -this.cam.x * s * dpr, -this.cam.y * s * dpr);
    const L = sim.layout;

    // Water and quay apron
    g.fillStyle = COLORS.water; g.fillRect(-500, -500, 1600, 500);
    g.fillStyle = COLORS.quay; g.fillRect(-500, 0, 1600, 50);
    g.strokeStyle = '#cfd6db'; g.lineWidth = 0.4; line(g, -500, 0, 1100, 0);
    // Crane rails
    g.strokeStyle = COLORS.rail; g.lineWidth = 0.3;
    line(g, -10, L.laneY.railSea, 450, L.laneY.railSea); line(g, -10, L.laneY.railLand, 450, L.laneY.railLand);
    // Hatch landing strip
    g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(-10, 5.5, 460, 7);

    if (L.land) {
      // Outside the terminal fence: public roads.
      const F = L.land;
      g.fillStyle = '#20262a';
      g.fillRect(-500, 50, 500 + F.fenceX0, 600); g.fillRect(-500, F.fenceY, 1600, 400);
      g.strokeStyle = '#7d8a94'; g.lineWidth = 0.35; g.setLineDash([1.2, 0.8]);
      line(g, F.fenceX0, 50, F.fenceX0, F.outY - 5); line(g, F.fenceX0, F.outY + 5, F.fenceX0, F.fenceY);
      line(g, F.fenceX0, F.fenceY, F.colX - 14, F.fenceY); line(g, F.colX + 14, F.fenceY, 470, F.fenceY);
      g.setLineDash([]);
      // Zone shading for the player's reach stacker.
    }
    if (this.hl.zone !== null) {
      const z = sim.yard.g.zones[this.hl.zone];
      g.fillStyle = 'rgba(86,180,233,0.07)'; g.fillRect(z.x0, 100, z.x1 - z.x0, 26);
    }

    // Lanes
    const net = L.net;
    for (const link of net.links) {
      g.strokeStyle = link.kind === 'service' ? '#6f8797' : link.kind === 'stand' ? '#4f5a63' : COLORS.lane;
      g.lineWidth = link.kind === 'box' ? 0.25 : 0.35;
      g.setLineDash(link.kind === 'box' ? [1, 1] : []);
      poly(g, link.line.pts);
      g.stroke();
    }
    g.setLineDash([]);
    if (this.overlays.has('reservations')) {
      for (const link of net.links) for (const c of link.cells) {
        const cell = net.cells[c.cell];
        if (cell.owner < 0) continue;
        g.strokeStyle = cell.kind === 'box' ? 'rgba(213,94,0,0.8)' : 'rgba(86,180,233,0.75)';
        g.lineWidth = 2.2;
        const pts: Vec[] = [];
        for (let k = 0; k <= 6; k++) pts.push(link.line.at(c.s0 + ((c.s1 - c.s0) * k) / 6).p);
        poly(g, pts); g.stroke();
      }
    }
    // Stands
    g.font = this.f(2.4);
    for (const st of net.stands) {
      const link = net.links[st.link];
      const a = link.line.pts[0], b = link.line.pts[link.line.pts.length - 1];
      g.strokeStyle = st.kind === 'yard' ? '#9aa5ad' : st.kind === 'gate' ? '#c9b458' : st.kind === 'trouble' ? '#c98a58' : '#59646d'; g.lineWidth = 0.25;
      g.fillStyle = '#8796a3';
      if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
        g.strokeRect(Math.min(a.x, b.x), a.y - 1.6, Math.abs(b.x - a.x), 3.2);
        if (st.kind === 'gate' || s < 2.5) continue;
        g.fillText(st.name, Math.min(a.x, b.x) + 0.6, a.y + (st.kind === 'yard' ? 4.6 : (a.y < L.laneY.road ? -2.2 : 4.6)));
      } else {
        g.strokeRect(a.x - 1.6, Math.min(a.y, b.y), 3.2, Math.abs(b.y - a.y));
        if (s >= 2.5 && st.kind !== 'gate') g.fillText(st.name, a.x - 2.6, Math.max(a.y, b.y) + 3);
      }
    }
    if (L.land) this.drawLandside(g, sim);
    g.fillStyle = '#8796a3';
    g.font = this.f(3);
    g.fillText('Holding area (pool)', 42, 70);
    if (s >= 2) { g.fillText('Crane lane', 22, 15.3); g.fillText('Through lane', 22, 23.3); }
    g.fillText('Block A', 192, 128);

    // Yard block
    const y = sim.yard;
    for (let b = 0; b < y.g.bays; b++) for (let r = 0; r < y.g.rows; r++) {
      const st = y.stacks[b][r];
      const x0 = y.bayX(b) - 6.1, y0 = y.rowY(r) - 1.22;
      g.strokeStyle = '#3d464d'; g.lineWidth = 0.15; g.strokeRect(x0, y0, 12.2, 2.44);
      if (!st.length) continue;
      g.fillStyle = boxColor(sim.containers.get(st[st.length - 1]));
      g.globalAlpha = 0.55 + 0.45 * (st.length / y.maxTiers[r]);
      g.fillRect(x0, y0, 12.2, 2.44);
      g.globalAlpha = 1;
      if (s > 4) { g.fillStyle = '#10151a'; g.font = this.f(1.9, false, 0); g.fillText(String(st.length), x0 + 5.6, y0 + 1.9); }
    }
    for (const z of y.g.zones) { g.strokeStyle = '#59646d'; g.lineWidth = 0.2; g.setLineDash([1.5, 1.5]); line(g, z.x1, 100, z.x1, 124); g.setLineDash([]); }
    for (const h of this.hl.stacks) {
      g.strokeStyle = h.color; g.lineWidth = 0.6;
      g.strokeRect(y.bayX(h.bay) - 6.4, y.rowY(h.row) - 1.5, 12.8, 3.0);
    }

    // Ship
    const call = sim.calls[sim.activeCall];
    if (call && call.status !== 'gone') this.drawShip(g, sim);

    // Hatch covers on the apron
    if (call && call.status !== 'gone') for (const bay of call.bays) if (bay.hatch === 'apron') {
      g.fillStyle = COLORS.hatch; g.fillRect(call.berthX + bay.dx - 6.3, 6, 12.6, 6);
      g.strokeStyle = '#7fae86'; g.lineWidth = 0.2; g.strokeRect(call.berthX + bay.dx - 6.3, 6, 12.6, 6);
    }

    // Tractors (interpolated)
    for (const t of sim.tractors) {
      const cur = sim.traffic.pose(t.veh, 6);
      const p = prev.get(t.veh.id);
      const spine = p ? cur.spine.map((q, i) => lerpV(p.spine[i] ?? q, q, alpha)) : cur.spine;
      this.drawTractor(g, spine, t.load ? sim.containers.get(t.load) : undefined, t.name, s);
    }

    if (sim.landside) for (const k of sim.landside.trucks) {
      if (!k.veh) continue;
      const cur = sim.traffic.pose(k.veh, 6);
      const p = prev.get(k.veh.id);
      const spine = p ? cur.spine.map((q, i) => lerpV(p.spine[i] ?? q, q, alpha)) : cur.spine;
      if (this.hl.vehicles.has(k.id)) {
        g.strokeStyle = 'rgba(86,180,233,0.55)'; g.lineWidth = 5; g.lineCap = 'round'; poly(g, spine); g.stroke(); g.lineCap = 'butt';
      }
      this.drawTractor(g, spine, k.load ? sim.containers.get(k.load) : undefined, k.plate, s, HAULIER_CAB[k.haulier] ?? '#ddd', k.refused, !k.load && k.kind === 'PICK' && !k.served);
    }

    // Status rings: amber = held up for 30 s+, red = stuck behind something for over 2 minutes.
    for (const v of [...sim.tractors.map((t) => t.veh), ...(sim.landside?.trucks.flatMap((k) => (k.veh ? [k.veh] : [])) ?? [])]) {
      if (!v.blockedBy) continue;
      const held = sim.t - v.blockedSince;
      if (held < 30) continue;
      const p = sim.traffic.pose(v, 2).front;
      g.strokeStyle = held >= 120 ? '#ff5a4f' : '#f0b442'; g.lineWidth = Math.max(0.4, 2 / s);
      g.beginPath(); g.arc(p.x, p.y, Math.max(3.5, 9 / s), 0, Math.PI * 2); g.stroke();
    }

    const pathVehicles = [...sim.tractors.map((t) => t.veh), ...(sim.landside?.trucks.flatMap((k) => (k.veh ? [k.veh] : [])) ?? [])];
    if (this.overlays.has('paths')) {
      for (const v of pathVehicles) {
        const end = Math.min(v.stopS, sim.traffic.routeLength(v));
        if (end - v.s < 1) continue;
        const pts: Vec[] = [];
        for (let d = v.s; d < end; d += 4) pts.push(sim.traffic.pointAt(v, d).p);
        pts.push(sim.traffic.pointAt(v, end).p);
        g.strokeStyle = 'rgba(240,228,66,0.55)'; g.lineWidth = 0.6; g.setLineDash([2, 1.5]);
        poly(g, pts); g.stroke(); g.setLineDash([]);
        const e = pts[pts.length - 1]; g.fillStyle = 'rgba(240,228,66,0.8)'; g.beginPath(); g.arc(e.x, e.y, 1, 0, Math.PI * 2); g.fill();
      }
    }
    if (this.overlays.has('states')) {
      g.font = this.f(2.2);
      for (const t of sim.tractors) {
        const p = sim.traffic.pose(t.veh, 2).front;
        const label = `${t.name} ${t.leg}${t.wi >= 0 ? ' #' + (sim.wis[t.wi].seq + 1) : ''}${t.veh.blockedBy ? ' [' + t.veh.blockedBy + ']' : ''}`;
        g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(p.x - 1, p.y - 6.2, label.length * 1.15 + 2, 3);
        g.fillStyle = '#fff'; g.fillText(label, p.x, p.y - 4);
      }
      if (sim.landside) for (const k of sim.landside.trucks) {
        if (!k.veh) continue;
        const p = sim.traffic.pose(k.veh, 2).front;
        const label = `${k.plate} ${k.state}${k.veh.blockedBy ? ' [' + k.veh.blockedBy + ']' : ''}`;
        g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(p.x - 1, p.y - 6.2, label.length * 1.15 + 2, 3);
        g.fillStyle = '#fff'; g.fillText(label, p.x, p.y - 4);
      }
      for (const r of sim.rs) {
        const label = `${r.name} ${r.job ? r.job.kind : 'idle'} ${r.program?.current?.label ?? ''}`;
        g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(r.x - 6, y.g.aisleY + 8, label.length * 1.15 + 2, 3);
        g.fillStyle = '#fff'; g.fillText(label, r.x - 5, y.g.aisleY + 10.2);
      }
    }

    // Reach stackers
    for (const r of sim.rs) {
      const px = prevRs.has(r.id) ? prevRs.get(r.id)! + (r.x - prevRs.get(r.id)!) * alpha : r.x;
      const ay = y.g.aisleY;
      g.fillStyle = COLORS.rs; g.fillRect(px - 2.2, ay - 5, 4.4, 9);
      g.fillStyle = '#2a2f33'; g.fillRect(px - 1.6, ay + 1.5, 3.2, 2.2);
      if (r.load) { g.fillStyle = boxColor(sim.containers.get(r.load)); g.fillRect(px - 6.1, ay - 6.4, 12.2, 2.44); g.strokeStyle = '#111'; g.lineWidth = 0.15; g.strokeRect(px - 6.1, ay - 6.4, 12.2, 2.44); }
      g.fillStyle = '#fff'; g.font = this.f(2.2); g.fillText(r.name, px - 2.2, ay + 7);
    }

    // STS crane on top
    this.drawCrane(g, sim, prevCrane, alpha);
  }

  private drawLandside(g: CanvasRenderingContext2D, sim: Sim): void {
    const L = sim.layout.land!;
    const x = L.colX;
    // In-gate canopy across both lanes, with the clerk's camera booth.
    g.fillStyle = 'rgba(201,180,88,0.10)'; g.fillRect(x - 13, L.gateY - 13, 26, 26);
    g.strokeStyle = '#c9b458'; g.lineWidth = 0.3; g.strokeRect(x - 13, L.gateY - 13, 26, 26);
    g.fillStyle = '#c9b458'; g.fillRect(x - 1.5, L.gateY - 1.5, 3, 3);
    // Trouble window office (west side) and the holding area outline.
    g.fillStyle = '#5a4636'; g.fillRect(x - 38, L.troubleY - 8, 10, 16); g.strokeStyle = '#c98a58'; g.strokeRect(x - 38, L.troubleY - 8, 10, 16);
    g.strokeStyle = 'rgba(135,150,163,0.5)'; g.lineWidth = 0.25; g.setLineDash([1, 1]); g.strokeRect(x - 18, L.holdY - 14, 36, 28); g.setLineDash([]);
    // Out-gate OCR portal.
    g.strokeStyle = '#c9b458'; g.lineWidth = 0.6; line(g, L.outGateX, L.outY - 4.5, L.outGateX, L.outY + 4.5);
    g.fillStyle = '#c9b458'; g.fillRect(L.outGateX - 1, L.outY - 6, 2, 1.5); g.fillRect(L.outGateX - 1, L.outY + 4.5, 2, 1.5);
    g.fillStyle = '#b7c2ca'; g.font = this.f(3.4);
    g.fillText('In-gate', x + 15, L.gateY + 1);
    g.fillText('Trouble window', x - 62, L.troubleY - 10);
    g.fillText('Holding area', x - 40, L.holdY + 1);
    g.fillText('Out-gate (OCR)', L.outGateX - 10, L.outY - 7);
    g.fillText('Public road', x + 4, L.fenceY + 14);
    g.fillText('to the motorway', -44, L.outY - 4);
    g.font = this.f(2.6); g.fillStyle = '#8796a3';
    if (g.getTransform().a / (window.devicePixelRatio || 1) >= 3.2) { g.fillText('Gate 1', x - 12, L.gateY + 16.5); g.fillText('Gate 2', x + 2, L.gateY + 16.5); }
  }

  private drawShip(g: CanvasRenderingContext2D, sim: Sim): void {
    const call = sim.calls[sim.activeCall];
    const cy = VESSEL_CLASS.centreY, hb = call.beam / 2;
    const x0 = call.x, x1 = call.x + call.loa;
    g.fillStyle = '#5b2b2b';
    g.beginPath();
    g.moveTo(x0, cy); g.quadraticCurveTo(x0 + 2, cy - hb, x0 + 14, cy - hb); g.lineTo(x1 - 3, cy - hb); g.lineTo(x1, cy - hb + 2);
    g.lineTo(x1, cy + hb - 2); g.lineTo(x1 - 3, cy + hb); g.lineTo(x0 + 14, cy + hb); g.quadraticCurveTo(x0 + 2, cy + hb, x0, cy);
    g.fill();
    g.fillStyle = '#4b5258'; g.fillRect(x0 + 10, cy - hb + 1.5, call.loa - 14, call.beam - 3);
    // accommodation aft
    g.fillStyle = '#e8e2d6'; g.fillRect(x1 - 15, cy - 7, 9, 14);
    call.bays.forEach((bay) => {
      const bx = call.x + bay.dx;
      // hatch cover outline
      if (bay.hatch === 'closed') { g.fillStyle = COLORS.hatch; g.fillRect(bx - 6.3, rowY(3) - 1.5, 12.6, rowY(4) - rowY(3) + 3); }
      else { g.fillStyle = '#1c2125'; g.fillRect(bx - 6.3, rowY(3) - 1.5, 12.6, rowY(4) - rowY(3) + 3); }
      const rows = new Map<number, string | null>();
      bay.deck.forEach((st, i) => rows.set(call.deckRows[i], st.length ? st[st.length - 1] : null));
      if (bay.hatch !== 'closed') bay.hold.forEach((st, i) => { if (!rows.get(call.holdRows[i])) rows.set(call.holdRows[i], st.length ? st[st.length - 1] : null); });
      for (const [rowNo, id] of rows) {
        if (!id) continue;
        g.fillStyle = boxColor(sim.containers.get(id));
        g.fillRect(bx - 6.1, rowY(rowNo) - 1.15, 12.2, 2.3);
      }
      g.fillStyle = '#c9d2d8'; g.font = this.f(2.2);
      if (this.cam.scale >= 3) g.fillText(String(bay.bayNo).padStart(2, '0'), bx - 1.3, cy - hb - 1);
    });
    g.fillStyle = '#e7eef3'; g.font = this.f(3, true);
    g.fillText(`${call.name}  ${call.voyage}`, x0 + 12, cy + hb + 4.2 - call.beam - 8);
  }

  private drawTractor(g: CanvasRenderingContext2D, spine: Vec[], box: Container | undefined, name: string, scale: number, cab = COLORS.tractor, refused = false, awaiting = false): void {
    const n = spine.length - 1;
    const front = spine[n], back = spine[0];
    const h = Math.atan2(front.y - spine[n - 1].y, front.x - spine[n - 1].x);
    // chassis along the spine
    g.strokeStyle = '#4a5157'; g.lineWidth = 2.3; g.lineCap = 'butt';
    poly(g, spine); g.stroke();
    // cab at the front
    g.save(); g.translate(front.x, front.y); g.rotate(h);
    g.fillStyle = cab; g.fillRect(-3.6, -1.25, 4.8, 2.5);
    g.fillStyle = '#333'; g.fillRect(0.2, -1.05, 0.8, 2.1);
    if (refused) { g.fillStyle = '#d55e00'; g.fillRect(-3.6, -1.25, 1, 2.5); }
    g.restore();
    if (box) {
      // box on the chassis (rear 12.2 m of the spine)
      g.strokeStyle = boxColor(box); g.lineWidth = 2.2;
      const pts = spine.slice(0, Math.max(2, Math.round(n * 0.78)));
      poly(g, pts); g.stroke();
    }
    else if (awaiting) {
      // Collection truck, empty trailer: a faint dashed import-blue slot where its box will go.
      const pts = spine.slice(0, Math.max(2, Math.round(n * 0.78)));
      g.strokeStyle = 'rgba(86,180,233,0.55)'; g.lineWidth = 2.2; g.setLineDash([1.2, 0.9]);
      poly(g, pts); g.stroke(); g.setLineDash([]);
    }
    if (scale > 3) { g.fillStyle = '#fff'; g.font = this.f(2.2); g.fillText(name, back.x - 1, back.y - 2); }
  }

  private drawCrane(g: CanvasRenderingContext2D, sim: Sim, prevC: { x: number; y: number; z: number } | null, alpha: number): void {
    const c = sim.crane;
    const L = sim.layout;
    const x = prevC ? prevC.x + (c.x - prevC.x) * alpha : c.x;
    const ty = prevC ? prevC.y + (c.trolleyY - prevC.y) * alpha : c.trolleyY;
    const hz = prevC ? prevC.z + (c.hoistZ - prevC.z) * alpha : c.hoistZ;
    g.globalAlpha = 0.92;
    // legs (sill beams) at both rails
    g.fillStyle = COLORS.craneDark;
    g.fillRect(x - 13, L.laneY.railSea - 1, 26, 2); g.fillRect(x - 13, L.laneY.railLand - 1, 26, 2);
    // boom + girder
    g.fillStyle = COLORS.crane; g.fillRect(x - 2.2, -38, 4.4, 88);
    g.fillStyle = COLORS.craneDark; g.fillRect(x - 13, L.laneY.railSea - 1, 2, L.laneY.railLand - L.laneY.railSea + 2); g.fillRect(x + 11, L.laneY.railSea - 1, 2, L.laneY.railLand - L.laneY.railSea + 2);
    g.globalAlpha = 1;
    // trolley + spreader (size hints at hoist height)
    const k = 1 + Math.max(0, hz) / 60;
    g.fillStyle = '#2d3a44'; g.fillRect(x - 3, ty - 2.2, 6, 4.4);
    if (c.load === 'HATCH') { g.fillStyle = COLORS.hatch; g.fillRect(x - 6.3 * k, ty - 3 * k, 12.6 * k, 6 * k); }
    else if (c.load) { g.fillStyle = boxColor(sim.containers.get(c.load)); g.fillRect(x - 6.1 * k, ty - 1.22 * k, 12.2 * k, 2.44 * k); g.strokeStyle = '#111'; g.lineWidth = 0.15; g.strokeRect(x - 6.1 * k, ty - 1.22 * k, 12.2 * k, 2.44 * k); }
    else { g.strokeStyle = '#f0e442'; g.lineWidth = 0.35; g.strokeRect(x - 6.1 * k, ty - 1.22 * k, 12.2 * k, 2.44 * k); }
    g.fillStyle = '#fff'; g.font = this.f(2.6, true); g.fillText(c.name, x - 3, 48);
  }

  panPx(dx: number, dy: number): void { this.cam.x += dx / this.cam.scale; this.cam.y += dy / this.cam.scale; this.clamp(); }
  zoomAt(f: number, px?: number, py?: number): void {
    const cx = px ?? this.canvas.clientWidth / 2, cy = py ?? this.canvas.clientHeight / 2;
    const before = this.screenToWorld(cx, cy);
    this.cam.scale = Math.max(0.3, Math.min(24, this.cam.scale * f));
    const after = this.screenToWorld(cx, cy);
    this.cam.x += before.x - after.x; this.cam.y += before.y - after.y;
    this.clamp();
  }

  screenToWorld(px: number, py: number): Vec { return { x: this.cam.x + px / this.cam.scale, y: this.cam.y + py / this.cam.scale }; }
}

function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
function poly(g: CanvasRenderingContext2D, pts: Vec[]): void { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y); }
function lerpV(a: Vec, b: Vec, t: number): Vec { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
