import type { Crane, Sim } from '../sim/sim';
import type { Container } from '../sim/types';
import type { Signal } from '../sim/radio';
import type { Vehicle } from '../sim/traffic';
import { boxHalf, rowY, VESSEL_CLASS } from '../sim/vessel';
import { APRON_Y } from '../sim/systems/constants';
import type { Vec } from '../sim/geometry';
import type { Layout } from '../sim/layout';
import { drawSchematic, SCHEM } from './schematic';
import { Diagram } from './diagram';
import { boomUp, CRANE_TINT, craneTag, PORTAL_HALF, shipsNow } from './cranes';
import { shipTitle } from './schedule';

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

export interface VehPose { front: Vec; heading: number; spine: Vec[]; s?: number; r0?: number }

/** Things the UI wants emphasised (selected truck, target stack...). View-only. */
export interface Highlights { /** #88: the reach stacker your orders go to (a shared zone) */ rs?: number; vehicles: Set<number>; stacks: { bay: number; row: number; color: string }[]; zone: number | null; /** Bay position picked in the crane lanes. */ ship?: number }

export const HAULIER_CAB: Record<string, string> = {
  'Brackwater Haulage': '#e8e8e8', 'Ostley & Sons': '#8fb3c9', 'Northgate Carriers': '#b9a3c9', 'Fenmoor Freight': '#a9c99b', 'Saltmarsh Transport': '#d9b38c',
};

/** The map's label font (style guide v0): the UI's system font, as in the style frame. */
export const LABEL_FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export type MapMode = 'plan' | 'schematic';
/** The WebGL art layer under this canvas (#6, `pixi/world.ts`): when set, the site plan's art is drawn there and
 *  this canvas draws only what sits on top (labels, highlights, rings, signals, overlays). */
export interface ArtLayer {
  cam: Camera;
  draw(sim: Sim, timeS: number, ip: { prev: Map<number, VehPose>; alpha: number; prevRs: Map<number, number>; prevCrane: { x: number; y: number; z: number }[] }): void;
  show(on: boolean): void;
}

/** Aerial site-plan palette (dusk, muted so the status colours stay readable). */
const PLAN = {
  grass: '#253026', concrete: '#41474c', asphalt: '#262b2f', marking: 'rgba(232,234,228,0.78)', markingDim: 'rgba(232,234,228,0.42)',
  water: '#15344a', capping: '#8d9399', fender: '#121416', yellow: 'rgba(240,200,60,0.85)', shadow: 'rgba(0,0,0,0.34)', label: '#dfe6ea',
};

export class WorldRenderer {
  cam: Camera = { x: -30, y: -48, scale: 2.6 };
  overlays = new Set<string>();
  hl: Highlights = { vehicles: new Set(), stacks: [], zone: null };
  /** World rectangle to fit on screen: [x0, y0, x1, y1]. */
  focus: [number, number, number, number] = [-30, -48, 470, 137];
  /** Site plan (to scale) or schematic (true road lengths, rearranged). The camera works in display units of the current mode. */
  mode: MapMode = 'plan';
  diagram: Diagram | null = null;
  /** Schematic shapes: the "flow" (ship, yard, gate top to bottom) and the same turned a quarter (ship, yard,
   *  gate right to left) for tall screens; the one that shows bigger is used. */
  private shapes: { flow: Diagram; turned: Diagram } | null = null;
  private pats: { concrete: CanvasPattern; water: CanvasPattern; grass: CanvasPattern } | null = null;
  art: ArtLayer | null = null;
  constructor(public canvas: HTMLCanvasElement) {}

  /** The whole terminal: zooming out stops here and panning keeps it on screen. */
  bounds: [number, number, number, number] = [-30, -48, 470, 137];

  setLayout(L: Layout): void {
    const turned = this.diagram?.turned ?? false;
    this.shapes = { flow: new Diagram(L), turned: new Diagram(L, true) };
    this.diagram = turned ? this.shapes.turned : this.shapes.flow;
  }
  /** A world rectangle in display units (the schematic rearranges it: take the box around its mapped points). */
  private disp(r: [number, number, number, number]): [number, number, number, number] {
    const D = this.diagram;
    if (this.mode === 'plan' || !D) return r;
    const pts: Vec[] = [];
    if (r === this.bounds) { const [a, b, c, d] = D.bounds; pts.push({ x: a, y: b }, { x: c, y: d }); }
    else { const [a, b, c, d] = D.rect(r); pts.push({ x: a, y: b }, { x: c, y: d }); }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of pts) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    return [x0, y0, x1, y1];
  }
  /** Tap tolerance in metres for tap-for-info (both views are in metres). */
  tapTol(): number { return Math.max(3, 16 / this.cam.scale); }

  /** Font for a label of `size` metres, never smaller than `minPx` screen pixels (readable when zoomed out). */
  f(size: number, bold = false, minPx = 11): string {
    return `${bold ? '700' : '500'} ${Math.max(size, minPx / this.cam.scale).toFixed(2)}px ${LABEL_FONT}`;
  }

  /** Fit a world rectangle on screen, centred. Default: the player's area. */
  fit(rect: [number, number, number, number] = this.focus): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    const [x0, y0, x1, y1] = this.disp(rect);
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
    const [x0, y0, x1, y1] = this.disp(this.bounds);
    const minScale = Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.9;
    this.cam.scale = Math.max(minScale, Math.min(24, this.cam.scale));
    const vw = w / this.cam.scale, vh = h / this.cam.scale;
    // The view centre stays inside the terminal, so it can never be panned off into empty space.
    const cx = Math.max(x0, Math.min(x1, this.cam.x + vw / 2)), cy = Math.max(y0, Math.min(y1, this.cam.y + vh / 2));
    const fx = vw >= x1 - x0 ? (x0 + x1) / 2 : cx, fy = vh >= y1 - y0 ? (y0 + y1) / 2 : cy;
    this.cam.x = fx - vw / 2; this.cam.y = fy - vh / 2;
  }

  /** Switch view, keeping the same part of the terminal on screen. */
  setMode(m: MapMode): void {
    if (m === this.mode) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    // Both views are in metres: keep the zoom and centre on the same place.
    const c = this.screenToWorld(w / 2, h / 2);
    const ok = Math.abs(c.x) < 1e5;
    this.mode = m;
    if (!w || !h) return;
    const d = !ok ? null : m === 'plan' ? c : (this.diagram?.p(c) ?? c);
    if (d) { this.cam.x = d.x - w / 2 / this.cam.scale; this.cam.y = d.y - h / 2 / this.cam.scale; this.clamp(); } else this.fitAll();
  }

  private patterns(g: CanvasRenderingContext2D): { concrete: CanvasPattern; water: CanvasPattern; grass: CanvasPattern } {
    if (this.pats) return this.pats;
    const mk = (base: string, draw: (h: CanvasRenderingContext2D, r: () => number) => void, metres: number): CanvasPattern => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const h = c.getContext('2d')!;
      h.fillStyle = base; h.fillRect(0, 0, 128, 128);
      let seed = 7; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      draw(h, r);
      const p = g.createPattern(c, 'repeat')!;
      p.setTransform(new DOMMatrix().scale(metres / 128));
      return p;
    };
    this.pats = {
      // Concrete slabs, 6 m joints, a little staining.
      concrete: mk(PLAN.concrete, (h, r) => {
        for (let i = 0; i < 500; i++) { h.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.02 + r() * 0.04})`; h.fillRect(r() * 128, r() * 128, 1 + r() * 2, 1 + r() * 2); }
        h.fillStyle = 'rgba(0,0,0,0.22)'; h.fillRect(0, 0, 128, 1.2); h.fillRect(0, 0, 1.2, 128); h.fillRect(0, 64, 128, 1); h.fillRect(64, 0, 1, 128);
      }, 12),
      water: mk(PLAN.water, (h, r) => {
        h.strokeStyle = 'rgba(160,200,230,0.07)'; h.lineWidth = 1.2;
        for (let i = 0; i < 26; i++) { const x = r() * 128, y = r() * 128, l = 8 + r() * 18; h.beginPath(); h.moveTo(x, y); h.quadraticCurveTo(x + l / 2, y - 2, x + l, y); h.stroke(); }
      }, 40),
      grass: mk(PLAN.grass, (h, r) => {
        for (let i = 0; i < 900; i++) { h.fillStyle = `rgba(${r() < 0.5 ? '90,120,80' : '10,20,10'},${0.06 + r() * 0.1})`; h.fillRect(r() * 128, r() * 128, 1, 1 + r() * 2); }
      }, 20),
    };
    return this.pats;
  }

  draw(sim: Sim, prev: Map<number, VehPose>, alpha: number, prevRs: Map<number, number>, prevCrane: { x: number; y: number; z: number }[]): void {
    const cv = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== cv.clientWidth * dpr || cv.height !== cv.clientHeight * dpr) { cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr; }
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const art = this.mode === 'plan' ? this.art : null;
    this.art?.show(!!art);
    if (art) {
      g.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
      art.cam = this.cam;
      art.draw(sim, performance.now() / 1000, { prev, alpha, prevRs, prevCrane });
    } else {
      g.fillStyle = this.mode === 'plan' ? PLAN.grass : SCHEM.bg;
      g.fillRect(0, 0, cv.clientWidth, cv.clientHeight);
    }
    const s = this.cam.scale;
    g.setTransform(dpr * s, 0, 0, dpr * s, -this.cam.x * s * dpr, -this.cam.y * s * dpr);
    if (this.mode === 'schematic' && this.diagram) {
      const want = this.shapeFor(cv.clientWidth, cv.clientHeight);
      if (want !== this.diagram) { this.diagram = want; this.fitAll(); this.draw(sim, prev, alpha, prevRs, prevCrane); return; }
      const view: [number, number, number, number] = [this.cam.x, this.cam.y, this.cam.x + cv.clientWidth / s, this.cam.y + cv.clientHeight / s];
      drawSchematic(g, sim, this.diagram, {
        scale: s, f: (a, b, c) => this.f(a, b, c), prev, alpha, prevRs, prevCrane, hl: this.hl, paths: this.overlays.has('paths'),
        boxColor, colors: { tractor: COLORS.tractor, rs: COLORS.rs, hatch: COLORS.hatch, lane: COLORS.lane, crane: COLORS.crane, craneDark: COLORS.craneDark }, cab: (h) => HAULIER_CAB[h] ?? '#ddd',
      }, view);
    } else this.drawPlan(g, sim, prev, alpha, prevRs, prevCrane);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawHud(g);
    this.drawSignals(g, sim, prev, alpha);
  }

  /** A "go there" target from the radio: briefly ringed on the map. */
  /** Schematic shape for a map area: wide or turned, whichever shows bigger. A dead band stops it flipping on resize. */
  private shapeFor(w: number, h: number): Diagram | null {
    if (!this.shapes) return this.diagram;
    const fit = (D: Diagram) => { const [x0, y0, x1, y1] = D.bounds; return Math.min(w / (x1 - x0), h / (y1 - y0)); };
    const { flow, turned } = this.shapes, cur = this.diagram === turned ? turned : flow, other = cur === turned ? flow : turned;
    return fit(other) > fit(cur) * 1.07 ? other : cur;
  }
  ping: { p: Vec; until: number } | null = null;

  /** World metres -> screen pixels (both views). */
  worldToScreen(p: Vec): Vec {
    const d = this.mode === 'schematic' && this.diagram ? this.diagram.p(p) : p;
    return { x: (d.x - this.cam.x) * this.cam.scale, y: (d.y - this.cam.y) * this.cam.scale };
  }

  /** Centre the view on a world point, zooming in to at least `minScale` px/m. */
  centreOn(p: Vec, minScale = 3.2): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.cam.scale = Math.max(this.cam.scale, minScale);
    const d = this.mode === 'schematic' && this.diagram ? this.diagram.p(p) : p;
    this.cam.x = d.x - w / 2 / this.cam.scale; this.cam.y = d.y - h / 2 / this.cam.scale;
    this.clamp();
  }

  /**
   * Live waits on the map (impact part 2): a marker at the place and a timer badge above it, amber then red.
   * Screen space, so badges stay readable at any zoom; stacked so they never cover each other.
   */
  private drawSignals(g: CanvasRenderingContext2D, sim: Sim, prev: Map<number, VehPose>, alpha: number): void {
    const sig: Signal[] = sim.radio.signals();
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const now = performance.now();
    const placed: [number, number, number, number][] = [];
    g.font = `700 12px ${LABEL_FONT}`; g.textBaseline = 'middle';
    for (const s of sig) {
      // A marker on a vehicle follows it as drawn (between sim steps), not in steps.
      const v = s.veh !== undefined ? sim.traffic.vehicles.find((u) => u.id === s.veh) : undefined;
      // In the schematic, vehicles are drawn along the diagram's roads, so the marker is too.
      const d = v && this.mode === 'schematic' && this.diagram ? this.diagram.out(this.diagram.routeAt(v, smoothS(v, prev, alpha))) : null;
      const q = d ? { x: (d.x - this.cam.x) * this.cam.scale, y: (d.y - this.cam.y) * this.cam.scale } : this.worldToScreen(v ? smoothFront(sim, v, prev, alpha) : s.p);
      if (q.x < -20 || q.y < -20 || q.x > w + 20 || q.y > h + 20) continue;
      const col = SIGNAL[s.level];
      const pulse = s.level === 'bad' ? 0.5 + 0.5 * Math.sin(now / 160) : 1;
      // Marker ring at the place.
      g.strokeStyle = col; g.lineWidth = 2.5; g.globalAlpha = 0.5 + 0.5 * pulse;
      g.beginPath(); g.arc(q.x, q.y, 9 + (s.level === 'bad' ? 3 * pulse : 0), 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
      // Badge above, nudged up past any badge already drawn.
      const icon = s.kind === 'crane' ? (s.text.startsWith('STS') ? '⏱ ' : '⏱ STS ') : s.kind === 'tp' ? '⏱ ' : s.kind === 'outside' ? '⚠ ' : '⚠ ';
      const text = icon + s.text;
      const tw = g.measureText(text).width + 14, th = 22;
      let x = Math.max(4, Math.min(w - tw - 4, q.x - tw / 2)), y = q.y - 16 - th;
      for (let guard = 0; guard < 8; guard++) {
        const hit = placed.find(([a, b, c, d]) => x < c && x + tw > a && y < d && y + th > b);
        if (!hit) break;
        y = hit[1] - th - 3;
      }
      y = Math.max(4, y);
      placed.push([x, y, x + tw, y + th]);
      g.strokeStyle = col; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(q.x, q.y - 9); g.lineTo(Math.max(x + 6, Math.min(x + tw - 6, q.x)), y + th); g.stroke();
      g.fillStyle = 'rgba(12,16,19,0.92)'; roundRect(g, x, y, tw, th, 11); g.fill();
      g.strokeStyle = col; g.lineWidth = 1.5; roundRect(g, x, y, tw, th, 11); g.stroke();
      g.fillStyle = '#f2f5f7'; g.fillText(text, x + 7, y + th / 2 + 0.5);
    }
    if (this.ping && now < this.ping.until) {
      const q = this.worldToScreen(this.ping.p), k = (this.ping.until - now) / 2200;
      g.strokeStyle = '#6cb6ff'; g.lineWidth = 3; g.globalAlpha = Math.min(1, k * 1.5);
      g.beginPath(); g.arc(q.x, q.y, 14 + 30 * (1 - k), 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
    } else this.ping = null;
    g.textBaseline = 'alphabetic';
  }

  /** Scale bar and north arrow (site plan only). Screen space. */
  private drawHud(g: CanvasRenderingContext2D): void {
    if (this.mode !== 'plan') return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, s = this.cam.scale;
    const nice = [5, 10, 20, 25, 50, 100, 200, 250, 500].find((m) => m * s >= 60) ?? 500;
    const len = nice * s;
    const x1 = w - 14, x0 = x1 - len, y = h - 16;
    g.fillStyle = 'rgba(12,16,19,0.72)'; g.fillRect(x0 - 8, y - 22, len + 16, 30);
    g.fillStyle = '#e8edf0'; g.fillRect(x0, y - 3, len / 2, 4); g.strokeStyle = '#e8edf0'; g.lineWidth = 1; g.strokeRect(x0 + 0.5, y - 2.5, len - 1, 3);
    g.font = `500 11px ${LABEL_FONT}`; g.textAlign = 'center';
    g.fillText('0', x0, y - 7); g.fillText(`${nice} m`, x1 - 6, y - 7); g.fillText(String(nice / 2), x0 + len / 2, y - 7);
    // North arrow (the landside lies south of the yard).
    const nx = w - 24, ny = h - 64;
    g.fillStyle = 'rgba(12,16,19,0.72)'; g.beginPath(); g.arc(nx, ny, 15, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e8edf0'; g.beginPath(); g.moveTo(nx, ny - 11); g.lineTo(nx + 5, ny + 4); g.lineTo(nx, ny + 1); g.closePath(); g.fill();
    g.fillStyle = '#8a959d'; g.beginPath(); g.moveTo(nx, ny - 11); g.lineTo(nx - 5, ny + 4); g.lineTo(nx, ny + 1); g.closePath(); g.fill();
    g.fillStyle = '#e8edf0'; g.font = `700 10px ${LABEL_FONT}`; g.fillText('N', nx, ny + 13);
    g.textAlign = 'start';
  }

  /** Label with a dark halo, so it reads on any ground. */
  /** Map label (style guide v0): bold, with a soft dark glow instead of a hard outline, so it reads on any ground
   *  and over the WebGL art. The glow scales with the text (about a tenth of its height). */
  private label(g: CanvasRenderingContext2D, t: string, x: number, y: number, font: string, fill = PLAN.label): void {
    g.font = font;
    const px = parseFloat(font.split(' ')[1]) * this.cam.scale; // text height on screen, px
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = Math.max(3, px * 0.35) * (window.devicePixelRatio || 1);
    g.fillStyle = fill; g.fillText(t, x, y); g.fillText(t, x, y); // twice: a denser glow
    g.restore();
    g.fillStyle = fill; g.fillText(t, x, y);
  }

  private drawPlan(g: CanvasRenderingContext2D, sim: Sim, prev: Map<number, VehPose>, alpha: number, prevRs: Map<number, number>, prevCrane: { x: number; y: number; z: number }[]): void {
    const s = this.cam.scale;
    const L = sim.layout;
    const F = L.land;
    /** Draw the art here (no WebGL layer), or only what goes on top of it. */
    const art = !this.art;
    const yEnd = F ? F.fenceY : L.block.rowY0 + 24;
    const xW = F ? F.fenceX0 : -40;
    // The terminal's east end (D1: from its description; Coldharbour's quay ends at 440).
    const xE = L.terminal.quay.east;

    if (art) {
    const P = this.patterns(g);
    // Ground: grass beyond the fence, terminal paving inside it, water off the quay.
    g.fillStyle = P.grass; g.fillRect(-600, -600, 2000, 1400);
    g.fillStyle = P.concrete; g.fillRect(xW, 0, xE + 80 - xW, yEnd);
    g.fillStyle = P.water; g.fillRect(-600, -600, 2000, 600);
    // Quay edge: capping beam, fenders and bollards.
    g.fillStyle = PLAN.capping; g.fillRect(-600, 0, 2000, 1.4);
    g.fillStyle = PLAN.fender; for (let x = -20; x < xE + 40; x += 12) g.fillRect(x, -0.7, 2.4, 0.8);
    g.fillStyle = '#1b1e21'; for (let x = -14; x < xE + 40; x += 15) { g.beginPath(); g.arc(x, 2.4, 0.55, 0, Math.PI * 2); g.fill(); }
    // Crane rails (steel pairs).
    g.strokeStyle = '#a7b0b6'; g.lineWidth = 0.18;
    for (const ry of [L.laneY.railSea, L.laneY.railLand]) { line(g, -10, ry - 0.4, xE + 15, ry - 0.4); line(g, -10, ry + 0.4, xE + 15, ry + 0.4); }
    // Hatch cover landing area: painted yellow box.
    g.strokeStyle = PLAN.yellow; g.lineWidth = 0.3; g.setLineDash([1.6, 1]); g.strokeRect(-6, 5.3, xE + 16, 7.4); g.setLineDash([]);

    if (F) {
      // Fence with posts, and public roads beyond it.
      g.strokeStyle = 'rgba(190,200,205,0.75)'; g.lineWidth = 0.25;
      const fence = (x0: number, y0: number, x1: number, y1: number) => {
        line(g, x0, y0, x1, y1);
        const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 4));
        g.fillStyle = 'rgba(190,200,205,0.9)';
        for (let i = 0; i <= n; i++) g.fillRect(x0 + ((x1 - x0) * i) / n - 0.25, y0 + ((y1 - y0) * i) / n - 0.25, 0.5, 0.5);
      };
      fence(F.fenceX0, 50, F.fenceX0, F.outY - 6); fence(F.fenceX0, F.outY + 6, F.fenceX0, F.fenceY);
      fence(F.fenceX0, F.fenceY, F.colX - 16, F.fenceY); fence(F.colX + 16, F.fenceY, xE + 80, F.fenceY);
    }
    } // art
    if (this.hl.zone !== null) {
      const z = sim.yard.g.zones[this.hl.zone];
      g.fillStyle = 'rgba(86,180,233,0.10)'; g.fillRect(z.x0, 100, z.x1 - z.x0, 26);
    }

    // Roads: white edge lines, asphalt, then markings (direction arrows, bay outlines).
    const net = L.net;
    g.lineCap = 'butt'; g.lineJoin = 'round';
    const width = (k: string) => (k === 'stand' ? 3.6 : 4.2);
    if (art) {
    g.strokeStyle = PLAN.markingDim;
    for (const link of net.links) { g.lineWidth = width(link.kind) + 0.5; poly(g, link.line.pts); g.stroke(); }
    g.strokeStyle = PLAN.asphalt;
    for (const link of net.links) { g.lineWidth = width(link.kind); poly(g, link.line.pts); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,0.03)';
    for (const link of net.links) { g.lineWidth = width(link.kind) * 0.35; poly(g, link.line.pts); g.stroke(); } // tyre-polished centre
    // Direction arrows painted on the lanes.
    g.fillStyle = PLAN.markingDim;
    for (const link of net.links) {
      if (link.kind === 'box' || link.kind === 'stand' || link.line.length < 26) continue;
      for (let d = 13; d < link.line.length - 6; d += 36) {
        const { p, heading } = link.line.at(d);
        g.save(); g.translate(p.x, p.y); g.rotate(heading);
        g.fillRect(-2.6, -0.18, 2.6, 0.36);
        g.beginPath(); g.moveTo(1.4, 0); g.lineTo(-0.2, -0.9); g.lineTo(-0.2, 0.9); g.closePath(); g.fill();
        g.restore();
      }
    }
    } // art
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
    // Stands: painted bay outlines with their names painted in the bay.
    for (const st of net.stands) {
      const link = net.links[st.link];
      const a = link.line.pts[0], b = link.line.pts[link.line.pts.length - 1];
      // Yard queue (A-033) bays: amber dashed, in the buffer off the quay.
      const horiz = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
      if (art) {
      g.strokeStyle = st.kind === 'gate' ? 'rgba(240,200,60,0.9)' : st.kind === 'trouble' ? 'rgba(230,150,90,0.9)' : st.kind === 'buffer' ? 'rgba(242,177,52,0.8)' : PLAN.marking; g.lineWidth = 0.22;
      if (st.kind === 'buffer') g.setLineDash([1.2, 0.9]);
      if (horiz) g.strokeRect(Math.min(a.x, b.x), a.y - 1.8, Math.abs(b.x - a.x), 3.6);
      else g.strokeRect(a.x - 1.8, Math.min(a.y, b.y), 3.6, Math.abs(b.y - a.y));
      g.setLineDash([]);
      }
      if (st.kind === 'gate' || s < 2.5) continue;
      g.fillStyle = 'rgba(232,234,228,0.55)'; g.font = this.f(1.8, true, 0);
      if (horiz) g.fillText(st.name, Math.min(a.x, b.x) + 0.8, a.y + 0.65);
      else { g.save(); g.translate(a.x + 0.65, Math.max(a.y, b.y) - 0.8); g.rotate(-Math.PI / 2); g.fillText(st.name, 0, 0); g.restore(); }
    }
    if (F && art) this.drawLandside(g, sim);

    // Yard block: painted ground slots, then container roofs with shadows (taller stacks cast longer ones).
    const y = sim.yard;
    if (art) for (let b = 0; b < y.g.bays; b++) for (let r = 0; r < y.g.rows; r++) {
      const x0 = y.bayX(b) - 6.1, y0 = y.rowY(r) - 1.22;
      g.strokeStyle = 'rgba(232,234,228,0.35)'; g.lineWidth = 0.12; g.strokeRect(x0, y0, 12.2, 2.44);
    }
    if (art) for (let b = 0; b < y.g.bays; b++) for (let r = 0; r < y.g.rows; r++) {
      const st = y.stacks[b][r];
      if (!st.length) continue;
      const hb = boxHalf(sim.containers.get(st[st.length - 1]));
      const x0 = y.bayX(b) - hb, y0 = y.rowY(r) - 1.22, sh = 0.3 + st.length * 0.35;
      g.fillStyle = PLAN.shadow; g.fillRect(x0 + sh, y0 + sh, hb * 2, 2.44);
    }
    for (let b = 0; b < y.g.bays; b++) for (let r = 0; r < y.g.rows; r++) {
      const st = y.stacks[b][r];
      if (!st.length) continue;
      const top = sim.containers.get(st[st.length - 1]), hb = boxHalf(top);
      const x0 = y.bayX(b) - hb, y0 = y.rowY(r) - 1.22;
      if (art) this.roof(g, boxColor(top), x0, y0, hb * 2, 2.44, s, 0.72 + 0.28 * (st.length / y.maxTiers[r]));
      if (s > 4) { g.fillStyle = '#10151a'; g.font = this.f(1.9, false, 0); g.fillText(String(st.length), x0 + hb - 0.5, y0 + 1.9); }
    }
    if (art) for (const z of y.g.zones.slice(0, -1)) { g.strokeStyle = PLAN.yellow; g.lineWidth = 0.22; g.setLineDash([1.5, 1.5]); line(g, z.x1, 100, z.x1, 124); g.setLineDash([]); }
    for (const h of this.hl.stacks) {
      g.strokeStyle = h.color; g.lineWidth = 0.6;
      g.strokeRect(y.bayX(h.bay) - 6.4, y.rowY(h.row) - 1.5, 12.8, 3.0);
    }

    // Ship and hatch covers on the apron.
    const ships = shipsNow(sim);
    for (const call of ships) this.drawShip(g, sim, call);
    // Restow via the quay: the boxes landed on the apron under the crane (top box drawn; ×n when stacked).
    const rs = sim.restow;
    if (rs && rs.apron.length) {
      const top = sim.containers.get(rs.apron[rs.apron.length - 1]), hb = boxHalf(top);
      if (art) g.fillStyle = 'rgba(0,0,0,0.3)', g.fillRect(rs.x - hb + 0.6, APRON_Y - 1.15 + 0.6, hb * 2, 2.3);
      if (art) this.roof(g, top ? COLORS[top.flow] : '#888', rs.x - hb, APRON_Y - 1.15, hb * 2, 2.3, this.cam.scale, 1);
      g.strokeStyle = '#f2b134'; g.lineWidth = Math.max(0.3, 1.2 / this.cam.scale); g.strokeRect(rs.x - hb - 0.5, APRON_Y - 1.65, hb * 2 + 1, 3.3);
      if (this.cam.scale >= 2) this.label(g, `restow${rs.apron.length > 1 ? ` ×${rs.apron.length}` : ''}`, rs.x + hb + 1, APRON_Y + 0.8, this.f(2));
    }
    if (art) for (const call of ships) for (const bay of call.bays) if (bay.hatch === 'apron') {
      // A 20' bay's half of its position's cover (the two halves read as one cover with a seam).
      const hw = bay.size === 20 ? 3.25 : 6.3, hx = call.berthX + bay.dx - hw;
      g.fillStyle = PLAN.shadow; g.fillRect(hx + 0.4, 6.4, hw * 2, 6);
      this.roof(g, COLORS.hatch, hx, 6, hw * 2, 6, s, 1);
    }

    // Tractors and trucks (interpolated), with shadows.
    for (const t of sim.tractors) {
      const cur = sim.traffic.pose(t.veh, 6);
      const p = prev.get(t.veh.id);
      const spine = p ? cur.spine.map((q, i) => lerpV(p.spine[i] ?? q, q, alpha)) : cur.spine;
      this.drawTractor(g, spine, t.load ? sim.containers.get(t.load) : undefined, t.name, s, art);
    }
    if (sim.landside) for (const k of sim.landside.trucks) {
      if (!k.veh) continue;
      const cur = sim.traffic.pose(k.veh, 6);
      const p = prev.get(k.veh.id);
      const spine = p ? cur.spine.map((q, i) => lerpV(p.spine[i] ?? q, q, alpha)) : cur.spine;
      if (this.hl.vehicles.has(k.id)) {
        g.strokeStyle = 'rgba(86,180,233,0.55)'; g.lineWidth = 5; g.lineCap = 'round'; poly(g, spine); g.stroke(); g.lineCap = 'butt';
      }
      this.drawTractor(g, spine, k.load ? sim.containers.get(k.load) : undefined, k.plate, s, art, HAULIER_CAB[k.haulier] ?? '#ddd', k.refused, !k.load && k.kind === 'PICK' && !k.served);
    }

    // Status rings: amber = held up for 30 s+, red = stuck behind something for over 2 minutes.
    for (const v of [...sim.tractors.map((t) => t.veh), ...(sim.landside?.trucks.flatMap((k) => (k.veh ? [k.veh] : [])) ?? [])]) {
      if (!v.blockedBy) continue;
      const held = sim.t - v.blockedSince;
      if (held < 30) continue;
      const p = smoothFront(sim, v, prev, alpha);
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

    // Reach stackers: body, boom reaching over the stacks, shadow.
    for (const r of sim.rs) {
      const px = prevRs.has(r.id) ? prevRs.get(r.id)! + (r.x - prevRs.get(r.id)!) * alpha : r.x;
      const ay = y.g.aisleY + (r.lat ?? 0);
      // Turned to the stacks while working; lengthwise in the aisle while driving (#88: two machines pass side by side).
      g.save(); g.translate(px, ay); g.rotate(Math.PI / 2 + (r.faceStack ? 1 : -1) * (r.turn ?? 1) * Math.PI / 2);
      if (this.hl.rs === r.id) { g.strokeStyle = '#56b4e9'; g.lineWidth = 0.7; g.strokeRect(-3.1, -6.1, 6.2, 11); }
      if (!art) { g.restore(); this.label(g, r.name, px - 2.2, y.g.aisleY + 7.4 + Math.max(0, r.lat ?? 0), this.f(2.2, true)); continue; }
      g.fillStyle = PLAN.shadow; g.fillRect(-2.2 + 1.2, -5 + 1.2, 4.4, 9);
      g.fillStyle = COLORS.rs; g.fillRect(-2.2, -3, 4.4, 7);
      g.fillStyle = '#7a3a10'; g.fillRect(-0.7, -5.2, 1.4, 5); // boom
      g.fillStyle = '#20262b'; g.fillRect(-1.6, 1.2, 3.2, 2.2); // cab roof
      if (r.load) { const lc = sim.containers.get(r.load), hb = boxHalf(lc); this.roof(g, boxColor(lc), -hb, -6.6, hb * 2, 2.44, s, 1); }
      g.restore();
      this.label(g, r.name, px - 2.2, y.g.aisleY + 7.4 + Math.max(0, r.lat ?? 0), this.f(2.2, true));
    }

    sim.cranes.forEach((c, i) => this.drawCrane(g, sim, c, prevCrane[i], alpha, art));

    // Area labels last, so nothing covers them.
    const lf = this.f(3, true, 13);
    this.label(g, 'Tractor pool', 42, 72, lf);
    if (s >= 2) {
      const ly = sim.layout.laneY;
      // Several crane lanes are only 4 m apart: name each when close enough to read, else one label.
      if (sim.cranes.length > 1 && s >= 3.5) ly.cranes.forEach((y, i) => this.label(g, `${sim.cranes[i].name} lane`, 22, y - 1.4, this.f(2.4)));
      else this.label(g, sim.cranes.length > 1 ? 'Crane lanes' : 'Crane lane', 22, 15.6, this.f(2.4));
      if (sim.cranes.length === 1 || s >= 3.5) this.label(g, 'Through lane', 22, ly.through - 1.4, this.f(2.4));
    }
    { // Left of the buffer bays (east of them is the map edge).
      const q = sim.layout.bufferStands, pts = q.flatMap((id) => sim.layout.net.links[sim.layout.net.stands[id].link].line.pts);
      const x0 = Math.min(...pts.map((p) => p.x)), ym = (Math.min(...pts.map((p) => p.y)) + Math.max(...pts.map((p) => p.y))) / 2;
      const t = `Yard queue ${sim.yardQueue.length}/${q.length}`, font = this.f(2.4, true); g.font = font;
      this.label(g, t, x0 - 2.5 - g.measureText(t).width, ym, font, '#f2b134'); }
    for (const p of sim.yard.g.parts) this.label(g, `Block ${p.name}`, p.x0 + 2, 129, lf);
    if (sim.layout.berths.length > 1) for (const b of sim.layout.berths) this.label(g, b.name, b.x, 46, lf);
    else this.label(g, 'Quay · berth 1', 4, 46, lf);
    if (F) this.drawLandsideLabels(g, sim);
  }

  /** A container (or hatch cover) roof seen from above: flat colour, corrugation ribs when close, a lit edge. */
  private roof(g: CanvasRenderingContext2D, col: string, x: number, y: number, w: number, h: number, s: number, a: number): void {
    g.globalAlpha = a;
    g.fillStyle = col; g.fillRect(x, y, w, h);
    g.globalAlpha = 1;
    if (s > 3) {
      g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 0.1;
      const along = w >= h;
      const n = Math.floor((along ? w : h) / 0.6);
      g.beginPath();
      for (let i = 1; i < n; i++) { if (along) { g.moveTo(x + i * 0.6, y + 0.15); g.lineTo(x + i * 0.6, y + h - 0.15); } else { g.moveTo(x + 0.15, y + i * 0.6); g.lineTo(x + w - 0.15, y + i * 0.6); } }
      g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(x, y, w, Math.min(0.25, h * 0.2));
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 0.12; g.strokeRect(x, y, w, h);
  }

  private drawLandside(g: CanvasRenderingContext2D, sim: Sim): void {
    const L = sim.layout.land!;
    const x = L.colX;
    // In-gate canopy over both lanes (translucent roof, shadow), with the clerk's camera booth.
    g.fillStyle = PLAN.shadow; g.fillRect(x - 13 + 2, L.gateY - 7 + 2, 26, 14);
    g.fillStyle = 'rgba(210,214,216,0.30)'; g.fillRect(x - 13, L.gateY - 7, 26, 14);
    g.strokeStyle = 'rgba(230,234,236,0.7)'; g.lineWidth = 0.25; g.strokeRect(x - 13, L.gateY - 7, 26, 14);
    for (let i = 1; i < 6; i++) line(g, x - 13, L.gateY - 7 + (14 * i) / 6, x + 13, L.gateY - 7 + (14 * i) / 6);
    g.fillStyle = '#d8d2c0'; g.fillRect(x - 1.4, L.gateY - 2.5, 2.8, 5); // booth between the lanes
    // Camera gantries either side of the canopy.
    g.fillStyle = '#c9b458'; g.fillRect(x - 14, L.gateY + 8.5, 28, 0.7); g.fillRect(x - 14, L.gateY - 9.2, 28, 0.7);
    // Trouble window office (west side): flat roof with plant and a shadow.
    const ox = x - 38, oy = L.troubleY - 8;
    g.fillStyle = PLAN.shadow; g.fillRect(ox + 1.6, oy + 1.6, 10, 16);
    g.fillStyle = '#6b625a'; g.fillRect(ox, oy, 10, 16);
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 0.2; g.strokeRect(ox, oy, 10, 16);
    g.fillStyle = '#8b847b'; g.fillRect(ox + 2, oy + 3, 3, 2.4); g.fillRect(ox + 5.6, oy + 9, 2.6, 2.6); // roof plant
    // Out-gate OCR portal over the out lane.
    g.fillStyle = PLAN.shadow; g.fillRect(L.outGateX - 0.6 + 1, L.outY - 5.5 + 1, 1.2, 11);
    g.fillStyle = '#c9b458'; g.fillRect(L.outGateX - 0.6, L.outY - 5.5, 1.2, 11);
    g.fillStyle = '#2a2f33'; g.fillRect(L.outGateX - 1.2, L.outY - 6.4, 2.4, 1.4); g.fillRect(L.outGateX - 1.2, L.outY + 5, 2.4, 1.4);
  }

  private drawLandsideLabels(g: CanvasRenderingContext2D, sim: Sim): void {
    const L = sim.layout.land!;
    const x = L.colX;
    const lf = this.f(3.2, true, 13);
    this.label(g, 'In-gate', x + 15, L.gateY + 1, lf);
    this.label(g, 'Trouble window', x - 62, L.troubleY - 10, lf);
    this.label(g, 'Truck holding', x - 44, L.holdY + 1, lf);
    this.label(g, 'Out-gate (OCR)', L.outGateX - 10, L.outY - 8, lf);
    this.label(g, 'Public road · from the motorway →', 8, L.fenceY + 36, lf);
    this.label(g, 'to the motorway', -44, L.outY - 4, lf);
    if (this.cam.scale >= 3.2) { const sf = this.f(2.2); this.label(g, 'Gate 1', x - 12, L.gateY + 16.5, sf); this.label(g, 'Gate 2', x + 2, L.gateY + 16.5, sf); }
  }

  private drawShip(g: CanvasRenderingContext2D, sim: Sim, call: Sim['calls'][number]): void {
    g.save(); g.translate(0, call.dy); // out on the track while she comes in or leaves
    try { this.drawShipAt(g, sim, call); } finally { g.restore(); }
  }

  private drawShipAt(g: CanvasRenderingContext2D, sim: Sim, call: Sim['calls'][number]): void {
    const cy = VESSEL_CLASS.centreY, hb = call.beam / 2;
    const x0 = call.x, x1 = call.x + call.loa;
    const art = !this.art;
    const hull = (dx: number, dy: number) => {
      g.beginPath();
      g.moveTo(x0 + dx, cy + dy); g.quadraticCurveTo(x0 + 2 + dx, cy - hb + dy, x0 + 14 + dx, cy - hb + dy); g.lineTo(x1 - 3 + dx, cy - hb + dy); g.lineTo(x1 + dx, cy - hb + 2 + dy);
      g.lineTo(x1 + dx, cy + hb - 2 + dy); g.lineTo(x1 - 3 + dx, cy + hb + dy); g.lineTo(x0 + 14 + dx, cy + hb + dy); g.quadraticCurveTo(x0 + 2 + dx, cy + hb + dy, x0 + dx, cy + dy);
    };
    if (art) {
    g.fillStyle = 'rgba(0,0,0,0.3)'; hull(1.5, 1.5); g.fill();
    g.fillStyle = '#6a2e2a'; hull(0, 0); g.fill();
    g.strokeStyle = '#2b1210'; g.lineWidth = 0.3; g.stroke();
    g.fillStyle = '#4d5459'; g.fillRect(x0 + 10, cy - hb + 1.2, call.loa - 14, call.beam - 2.4); // main deck
    }
    call.bays.forEach((bay) => {
      const bx = call.x + bay.dx, hw = bay.size === 20 ? 3.25 : 6.3;
      if (art) {
      if (bay.hatch === 'closed') this.roof(g, COLORS.hatch, bx - hw, rowY(3) - 1.5, hw * 2, rowY(4) - rowY(3) + 3, this.cam.scale, 1);
      else { g.fillStyle = '#15191c'; g.fillRect(bx - hw, rowY(3) - 1.5, hw * 2, rowY(4) - rowY(3) + 3); }
      const rows = new Map<number, string | null>();
      bay.deck.forEach((st, i) => rows.set(call.deckRows[i], st.length ? st[st.length - 1] : null));
      if (bay.hatch !== 'closed') bay.hold.forEach((st, i) => { if (!rows.get(call.holdRows[i])) rows.set(call.holdRows[i], st.length ? st[st.length - 1] : null); });
      for (const [rowNo, id] of rows) {
        if (!id) continue;
        const bc = sim.containers.get(id), hb = boxHalf(bc);
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(bx - hb + 0.6, rowY(rowNo) - 1.15 + 0.6, hb * 2, 2.3);
        this.roof(g, boxColor(bc), bx - hb, rowY(rowNo) - 1.15, hb * 2, 2.3, this.cam.scale, 1);
      }
      }
      if (this.cam.scale >= 3) this.label(g, String(bay.bayNo).padStart(2, '0'), bx - 1.3, cy - hb - 1, this.f(bay.size === 20 ? 1.8 : 2.2));
    });
    // The bay position picked in the crane lanes: an accent outline across the ship.
    if (this.hl.ship !== undefined && call.id === sim.activeCall) {
      const bs = call.bays.filter((b) => b.pos === this.hl.ship);
      if (bs.length) {
        const lo = Math.min(...bs.map((b) => call.x + b.dx - (b.size === 20 ? 3.25 : 6.3))), hi = Math.max(...bs.map((b) => call.x + b.dx + (b.size === 20 ? 3.25 : 6.3)));
        g.strokeStyle = '#56b4e9'; g.lineWidth = Math.max(0.5, 1.6 / this.cam.scale); g.setLineDash([]);
        g.strokeRect(lo - 0.8, cy - hb + 0.4, hi - lo + 1.6, call.beam - 0.8);
      }
    }
    // A bay the lashers hold: a dashed amber outline across the ship and a "lashing" tag.
    const lh = sim.lashHold;
    if (lh && lh.found >= 0 && !lh.lifted && call.id === sim.activeCall) {
      const bs = call.bays.filter((b) => b.pos === lh.pos);
      if (bs.length) {
        const lo = Math.min(...bs.map((b) => call.x + b.dx - (b.size === 20 ? 3.25 : 6.3))), hi = Math.max(...bs.map((b) => call.x + b.dx + (b.size === 20 ? 3.25 : 6.3)));
        g.strokeStyle = '#f2b134'; g.lineWidth = Math.max(0.5, 1.6 / this.cam.scale); g.setLineDash([1.6, 1.2]);
        g.strokeRect(lo - 0.6, cy - hb + 0.2, hi - lo + 1.2, call.beam - 0.4);
        g.setLineDash([]);
        if (this.cam.scale >= 1.5) this.label(g, 'held: lashing', lo, cy - hb - 1.2, this.f(2.2, true));
      }
    }
    // Accommodation aft (white superstructure, shadow) and funnel.
    if (art) {
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x1 - 15 + 2.5, cy - 7 + 2.5, 9, 14);
    g.fillStyle = '#ece6da'; g.fillRect(x1 - 15, cy - 7, 9, 14);
    g.fillStyle = '#c8c1b4'; g.fillRect(x1 - 15, cy - 9, 2, 18); // bridge wings
    g.fillStyle = '#2a2a2a'; g.fillRect(x1 - 7, cy - 1.6, 2.6, 3.2);
    }
    this.label(g, shipTitle(call), x0 + 12, cy + hb + 4.2 - call.beam - 8, this.f(3, true, 13));
  }

  private drawTractor(g: CanvasRenderingContext2D, spine: Vec[], box: Container | undefined, name: string, scale: number, art: boolean, cab = COLORS.tractor, refused = false, awaiting = false): void {
    const n = spine.length - 1;
    const front = spine[n], back = spine[0];
    if (!art) { if (scale > 3) this.label(g, name, back.x - 1, back.y - 2, this.f(2.2)); return; }
    const h = Math.atan2(front.y - spine[n - 1].y, front.x - spine[n - 1].x);
    // A 20' box rides at the rear of the 40' chassis (about half the box section).
    const boxPts = spine.slice(0, Math.max(2, Math.round(n * (box && boxHalf(box) < 5 ? 0.42 : 0.78))));
    // Shadow, chassis, then the box roof.
    g.lineCap = 'butt';
    g.save(); g.translate(0.55, 0.55); g.strokeStyle = PLAN.shadow; g.lineWidth = 2.5; poly(g, spine); g.stroke(); g.restore();
    g.strokeStyle = '#3d4348'; g.lineWidth = 2.3; poly(g, spine); g.stroke();
    g.strokeStyle = '#2a2f33'; g.lineWidth = 0.5; poly(g, spine); g.stroke(); // chassis beam
    g.save(); g.translate(front.x, front.y); g.rotate(h);
    g.fillStyle = cab; g.fillRect(-3.6, -1.25, 4.8, 2.5);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-3.6, 0.7, 4.8, 0.55); // roof edge shade
    g.fillStyle = '#1d2933'; g.fillRect(0.3, -1.05, 0.8, 2.1); // windscreen
    if (refused) { g.fillStyle = '#d55e00'; g.fillRect(-3.6, -1.25, 1, 2.5); }
    g.restore();
    if (box) {
      g.strokeStyle = boxColor(box); g.lineWidth = 2.3; poly(g, boxPts); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 0.4; g.save(); g.translate(-0.4, -0.4); poly(g, boxPts); g.stroke(); g.restore();
    } else if (awaiting) {
      // Collection truck, empty trailer: a faint dashed import-blue slot where its box will go.
      g.strokeStyle = 'rgba(86,180,233,0.55)'; g.lineWidth = 2.2; g.setLineDash([1.2, 0.9]);
      poly(g, boxPts); g.stroke(); g.setLineDash([]);
    }
    if (scale > 3) this.label(g, name, back.x - 1, back.y - 2, this.f(2.2));
  }

  private drawCrane(g: CanvasRenderingContext2D, sim: Sim, c: Crane, prevC: { x: number; y: number; z: number } | undefined, alpha: number, art: boolean): void {
    const x = prevC ? prevC.x + (c.x - prevC.x) * alpha : c.x;
    const ty = prevC ? prevC.y + (c.trolleyY - prevC.y) * alpha : c.trolleyY;
    const hz = prevC ? prevC.z + (c.hoistZ - prevC.z) * alpha : c.hoistZ;
    const multi = sim.cranes.length > 1;
    // E3: with a gang pool, a crane with no gang (none on its way either) is drawn faded: parked for want of a gang.
    const noGang = !!sim.pool && !c.active && c.joinAt < 0;
    if (noGang) { g.save(); g.globalAlpha = 0.45; }
    try { this.drawCraneBody(g, sim, c, x, ty, hz, multi, art); } finally { if (noGang) g.restore(); }
  }

  private drawCraneBody(g: CanvasRenderingContext2D, sim: Sim, c: Crane, x: number, ty: number, hz: number, multi: boolean, art: boolean): void {
    const L = sim.layout;
    const rs = L.laneY.railSea, rl = L.laneY.railLand, P = PORTAL_HALF;
    if (art) {
    // Long shadow (the crane is ~50 m tall): boom and portal thrown to the south-east.
    g.fillStyle = 'rgba(0,0,0,0.22)';
    // Boom up (no ship secured): seen from above it ends just past the waterside rail, and throws a longer shadow.
    const up = boomUp(sim, c), tip = up ? rs - 9 : -38;
    g.fillRect(x - 2.2 + (up ? 11 : 7), tip + (up ? 11 : 7), 4.4, 50 - tip); g.fillRect(x - P + 4, rs - 1 + 4, P * 2, rl - rs + 2);
    // Portal: sill beams on the rails, four legs, cross girders.
    g.fillStyle = COLORS.craneDark;
    g.fillRect(x - P, rs - 1, P * 2, 2); g.fillRect(x - P, rl - 1, P * 2, 2);
    g.fillRect(x - P, rs - 1, 2, rl - rs + 2); g.fillRect(x + P - 2, rs - 1, 2, rl - rs + 2);
    g.fillStyle = '#4f5b64'; for (const [lx, ly] of [[x - P, rs - 1.5], [x + P - 3, rs - 1.5], [x - P, rl - 1.5], [x + P - 3, rl - 1.5]]) g.fillRect(lx, ly, 3, 3);
    // Boom (over the water) and girder (backreach), lattice edges.
    g.globalAlpha = 0.94;
    g.fillStyle = COLORS.crane; g.fillRect(x - 2.2, tip, 4.4, 50 - tip);
    g.strokeStyle = '#8c98a1'; g.lineWidth = 0.18;
    g.beginPath(); for (let yy = tip; yy < 50; yy += 3) { g.moveTo(x - 2.2, yy); g.lineTo(x + 2.2, yy + 3); } g.stroke();
    if (up) { g.fillStyle = '#c6ced3'; g.fillRect(x - 2.6, tip - 0.6, 5.2, 1.6); } // the raised boom's tip, nearest the eye
    g.globalAlpha = 1;
    // Machinery house; with several cranes each has its own colour band (never a status colour).
    g.fillStyle = '#9aa6ae'; g.fillRect(x - 3.2, 42, 6.4, 7);
    if (multi) { g.fillStyle = CRANE_TINT[c.id % CRANE_TINT.length]; g.fillRect(x - 3.2, 42, 6.4, 2.2); g.fillRect(x - 2.2, tip, 4.4, 2.2); }
    // Trolley + spreader (size hints at hoist height).
    const k = 1 + Math.max(0, hz) / 60;
    g.fillStyle = '#2d3a44'; g.fillRect(x - 3, ty - 2.2, 6, 4.4);
    if (c.load === 'HATCH') this.roof(g, COLORS.hatch, x - 6.3 * k, ty - 3 * k, 12.6 * k, 6 * k, this.cam.scale, 1);
    else if (c.load) { const lc = sim.containers.get(c.load), hb = boxHalf(lc); this.roof(g, boxColor(lc), x - hb * k, ty - 1.22 * k, hb * 2 * k, 2.44 * k, this.cam.scale, 1); }
    else { g.strokeStyle = '#f0e442'; g.lineWidth = 0.35; g.strokeRect(x - 6.1 * k, ty - 1.22 * k, 12.2 * k, 2.44 * k); }
    } // art
    // Names: zoomed out they outgrow the gap between cranes, so odd cranes drop a line when a neighbour is close.
    const nf = this.f(2.6, true, 12); g.font = nf;
    const nw = g.measureText(c.name).width, near = multi && sim.cranes.some((o) => o !== c && Math.abs(o.x - c.x) < nw + 1);
    this.label(g, c.name, x - 3, near && c.id % 2 ? 53 + Math.max(2.6, 10 / this.cam.scale) * 1.15 : 53, nf);
    // Status tag over the boom tip (several cranes): what it is doing, in words.
    if (multi && this.cam.scale >= 2.6) {
      const st = craneTag(sim, c), ty0 = c.id % 2 ? -50.4 : -45.2;
      g.font = this.f(2.2, true); const w = g.measureText(st.text).width / 1 + 2.4;
      g.fillStyle = 'rgba(20,24,28,0.82)'; roundRect(g, x - w / 2, ty0, w, 4.2, 1.2); g.fill();
      g.fillStyle = st.color; g.fillRect(x - w / 2 + 0.6, ty0 + 0.8, 0.8, 2.6);
      this.label(g, st.text, x - w / 2 + 1.8, ty0 + 3.1, this.f(2.2, true), '#e8eae4');
    }
  }

  panPx(dx: number, dy: number): void { this.cam.x += dx / this.cam.scale; this.cam.y += dy / this.cam.scale; this.clamp(); }
  zoomAt(f: number, px?: number, py?: number): void {
    const cx = px ?? this.canvas.clientWidth / 2, cy = py ?? this.canvas.clientHeight / 2;
    const before = this.screenToDisp(cx, cy);
    this.cam.scale = Math.max(0.3, Math.min(24, this.cam.scale * f));
    const after = this.screenToDisp(cx, cy);
    this.cam.x += before.x - after.x; this.cam.y += before.y - after.y;
    this.clamp();
  }

  /** Display units under a screen point (zoom anchoring). */
  private screenToDisp(px: number, py: number): Vec { return { x: this.cam.x + px / this.cam.scale, y: this.cam.y + py / this.cam.scale }; }
  /** World metres under a screen point (in the schematic, the matching place on the site plan). */
  screenToWorld(px: number, py: number): Vec {
    const d = this.screenToDisp(px, py);
    return this.mode === 'schematic' && this.diagram ? this.diagram.inv(d) : d;
  }
}

const SIGNAL: Record<Signal['level'], string> = { bad: '#ef5b52', warn: '#f2b134', info: '#6cb6ff', good: '#5cc98a' };
function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
function poly(g: CanvasRenderingContext2D, pts: Vec[]): void { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y); }
/** Front of a vehicle where it is drawn: between its last two sim steps, along its route. */
function smoothFront(sim: Sim, v: Vehicle, prev: Map<number, VehPose>, alpha: number): Vec {
  return sim.traffic.pointAt(v, smoothS(v, prev, alpha)).p;
}
/** Route distance of a vehicle where it is drawn (same rule as the schematic). */
function smoothS(v: Vehicle, prev: Map<number, VehPose>, alpha: number): number {
  const p = prev.get(v.id);
  return p && p.s !== undefined && p.r0 === v.route[0] ? p.s + (v.s - p.s) * alpha : v.s;
}
function lerpV(a: Vec, b: Vec, t: number): Vec { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
