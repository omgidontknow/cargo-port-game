/**
 * PixiJS (WebGL) world renderer: the style frame for BACKLOG #6 (docs/07 §5). Draws the site plan from the sim, read
 * only, in world metres. Static ground is built once; everything that moves is redrawn each frame. Sun from the
 * north-west: shadows fall south-east, longer for taller things (a 50 m crane, a 5-high stack). Three lights: day,
 * dusk and night (floodlight pools, lit cabs, crane lamps). Status colours (import / export / transhipment) stay the
 * Okabe-Ito set the rest of the game uses, so the boxes read the same in every view.
 */
import { Application, BlurFilter, CanvasSource, Container as PContainer, Graphics, Sprite, Text, Texture, TilingSprite } from 'pixi.js';
import type { Crane, Sim } from '../../sim/sim';
import type { Container } from '../../sim/types';
import type { Vec } from '../../sim/geometry';
import { boxHalf, rowY, VESSEL_CLASS } from '../../sim/vessel';
import { APRON_Y } from '../../sim/systems/constants';
import { boomUp, CRANE_TINT, PORTAL_HALF, shipsNow } from '../cranes';
import type { Layout } from '../../sim/layout';
import { HAULIER_CAB, type VehPose } from '../world';

/** Where things were at the last sim step, for drawing between steps (same as the Canvas renderer). */
export interface Interp { prev: Map<number, VehPose>; alpha: number; prevRs: Map<number, number>; prevCrane: { x: number; y: number; z: number }[] }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const hex = (css: string): number => parseInt(css.replace('#', '').padEnd(6, '0').slice(0, 6), 16);

/**
 * Light from the clock (SIMPLIFIED: fixed dusk 19:00-21:00 and dawn 05:00-07:00 all year; real sunset at a UK port
 * runs from about 16:00 in December to 21:30 in June). Returns how dark it is (0 day, 1 night) and how much dusk
 * colour to add (peaks halfway through the change).
 */
export function lightAt(t: number): { night: number; dusk: number } {
  const h = (((t % 86400) + 86400) % 86400) / 3600;
  const ramp = (a: number, b: number, x: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const sm = (x: number) => x * x * (3 - 2 * x);
  const night = h >= 12 ? sm(ramp(19, 21, h)) : 1 - sm(ramp(5, 7, h));
  return { night, dusk: 4 * night * (1 - night) };
}

export type Light = 'day' | 'dusk' | 'night' | 'clock';

/** Style guide v0 palette (docs/plans/STYLE_GUIDE.md). Numbers are 0xRRGGBB. */
export const PAL = {
  waterDeep: 0x0d2a3c, waterNear: 0x174257, foam: 0xbfd6df,
  concrete: 0x4a5056, slabJoint: 0x3c4247, asphalt: 0x23282c, polish: 0x2d3338, marking: 0xe8eae4, yellow: 0xf0c83c,
  capping: 0x9aa0a5, fender: 0x111315, bollard: 0x1b1e21, rail: 0xb3bcc2, grass: 0x2a3529,
  IMP: 0x56b4e9, EXP: 0xe69f00, TS: 0xcc79a7, ROB: 0x7d8a94, hatch: 0x3c6e47,
  hull: 0x1f2d3d, hullEdge: 0x0e161f, deck: 0x56606a, coaming: 0x3e464d, lashBridge: 0x8a949b, superstructure: 0xeee8dc, funnel: 0xc0392b,
  crane: 0x2f6f9f, craneLight: 0x4a90c4, craneDark: 0x1d4566, craneWhite: 0xe3e8ea, machinery: 0xd9dee1, trolley: 0x2d3a44,
  tractor: 0xf0e442, cabGlass: 0x1d2933, chassis: 0x3d4348, rs: 0xd55e00, rsDark: 0x7a3a10,
  shadow: 0x000000,
};

const flowCol = (c: Container | undefined): number => (!c ? 0x888888 : c.outCall === -2 ? PAL.ROB : PAL[c.flow]);
const shade = (col: number, f: number): number => {
  const r = Math.min(255, Math.max(0, Math.round(((col >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((col >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((col & 255) * f)));
  return (r << 16) | (g << 8) | b;
};
/** Sun direction: shadow offset per metre of height (south-east). */
const SUN = { x: 0.32, y: 0.38 };

/** A repeating ground texture that looks the same at every zoom: power-of-two size, mipmapped and smoothed, so
 *  fine detail (slab joints, ripples) fades evenly when zoomed out instead of flickering in and out. */
function groundTexture(c: HTMLCanvasElement): Texture {
  return new Texture({ source: new CanvasSource({ resource: c, autoGenerateMipmaps: true, scaleMode: 'linear', mipmapFilter: 'linear', addressMode: 'repeat', maxAnisotropy: 8 }) });
}
/** A soft round glow (radial gradient) for lights: drawn once to a canvas, used as a texture. */
function glowTexture(): Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,240,205,1)'); gr.addColorStop(0.35, 'rgba(255,228,170,0.45)'); gr.addColorStop(1, 'rgba(255,220,160,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return Texture.from(c);
}
/** Ripples for the water: soft noise, tileable (wraps at the edges). */
function rippleTexture(): Texture {
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d')!;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 520; i++) {
    const x = rnd() * n, y = rnd() * n, w = 6 + rnd() * 22, a = 0.04 + rnd() * 0.08;
    for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) {
      g.strokeStyle = `rgba(200,225,235,${a})`; g.lineWidth = 0.8 + rnd() * 0.6;
      g.beginPath(); g.moveTo(x + dx - w / 2, y + dy); g.quadraticCurveTo(x + dx, y + dy - 1.5, x + dx + w / 2, y + dy); g.stroke();
    }
  }
  return groundTexture(c);
}
/** Concrete slab texture for the quay apron and yard: light speckle and joints every 6 m (texture is 24 m square). */
function slabTexture(): Texture {
  // 256 px for 24 m (about 10.7 px a metre); joints every 6 m (64 px), drawn soft (a 3 px gradient), so they read as
  // a gentle grid close up and fade, not flicker, when zoomed out.
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4a5056'; g.fillRect(0, 0, n, n);
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) { const v = Math.round(60 + rnd() * 30); g.fillStyle = `rgba(${v},${v + 4},${v + 8},${0.12 + rnd() * 0.14})`; g.fillRect(rnd() * n, rnd() * n, 1 + rnd() * 2, 1 + rnd() * 2); }
  for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(20,24,28,${0.03 + rnd() * 0.04})`; g.beginPath(); g.ellipse(rnd() * n, rnd() * n, 6 + rnd() * 18, 3 + rnd() * 10, rnd() * 3, 0, Math.PI * 2); g.fill(); }
  for (let k = 0; k < n; k += 64) for (const [o, a] of [[-1, 0.08], [0, 0.22], [1, 0.08]] as const) {
    g.fillStyle = `rgba(28,32,36,${a})`;
    g.fillRect(((k + o) + n) % n, 0, 1, n); g.fillRect(0, ((k + o) + n) % n, n, 1);
  }
  return groundTexture(c);
}

export interface Cam { x: number; y: number; scale: number }

export class PixiWorld {
  app = new Application();
  cam: Cam = { x: 0, y: -60, scale: 5 };
  light: Light = 'dusk';
  private world = new PContainer();
  private water!: TilingSprite;
  private water2!: TilingSprite;
  private ground = new PContainer();
  private shadows = new Graphics();
  /** Tall things (cranes): a fainter, softer shadow so they don't darken the apron below. */
  private farShadows = new Graphics();
  private dyn = new Graphics();
  private top = new Graphics();
  private labels = new PContainer();
  private labelLayer = new PContainer();
  private night = new Graphics();
  private glows = new PContainer();
  private glowTex!: Texture;
  private builtFor: Layout | null = null;
  /** Game mode: no Pixi ticker or labels; the page calls draw() each frame and its own canvas draws labels on top. */
  private manual = false;
  private host!: HTMLElement;
  private cranesG: Graphics[] = [];
  private craneLayer = new PContainer();
  private textCache = new Map<string, Text>();

  async init(host: HTMLElement, opts: { before?: Element } = {}): Promise<void> {
    this.host = host; this.manual = !!opts.before;
    await this.app.init({ ...(this.manual ? { width: Math.max(1, host.clientWidth), height: Math.max(1, host.clientHeight), autoStart: false } : { resizeTo: host }), background: PAL.grass, antialias: true, resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: true, preference: 'webgl' });
    if (this.manual) {
      this.app.ticker.stop();
      const c = this.app.canvas;
      c.style.position = 'absolute'; c.style.inset = '0'; c.style.pointerEvents = 'none';
      host.insertBefore(c, opts.before!);
    } else host.appendChild(this.app.canvas);
    this.glowTex = glowTexture();
    const q = Math.min(window.innerWidth, window.innerHeight) < 700 ? 2 : 3; // phones: fewer blur passes
    this.shadows.filters = [new BlurFilter({ strength: 3, quality: q })];
    this.shadows.alpha = 0.42;
    this.farShadows.filters = [new BlurFilter({ strength: 6, quality: q })];
    this.farShadows.alpha = 0.2;
    this.world.addChild(this.ground, this.farShadows, this.shadows, this.dyn, this.top, this.craneLayer);
    this.app.stage.addChild(this.world, this.night, this.glows, this.labelLayer);
    this.labelLayer.addChild(this.labels);
    this.glows.blendMode = 'add';
  }

  /** Static ground: water, quay, paving, roads, markings, rails. Built once per layout. */
  private build(sim: Sim): void {
    for (const c of this.ground.removeChildren()) c.destroy();
    const L = sim.layout, F = L.land, xE = L.terminal.quay.east;
    const yEnd = F ? F.fenceY : L.block.rowY0 + 24, xW = F ? F.fenceX0 : -40;
    const rip = rippleTexture();
    const base = new Graphics();
    base.rect(-800, -800, 2400, 800).fill(PAL.waterDeep);
    // Water lightens towards the quay (shallower, and the apron lights reflect).
    for (let i = 0; i < 12; i++) base.rect(-800, -60 + i * 5, 2400, 5).fill({ color: PAL.waterNear, alpha: 0.05 + i * 0.03 });
    this.ground.addChild(base);
    this.water = new TilingSprite({ texture: rip, width: 2400, height: 800 }); this.water.position.set(-800, -800); this.water.tileScale.set(0.22);
    this.water2 = new TilingSprite({ texture: rip, width: 2400, height: 800 }); this.water2.position.set(-800, -800); this.water2.tileScale.set(0.37); this.water2.alpha = 0.6;
    this.ground.addChild(this.water, this.water2);
    const slab = new TilingSprite({ texture: slabTexture(), width: xE + 80 - xW, height: yEnd }); slab.position.set(xW, 0); slab.tileScale.set(24 / 256);
    this.ground.addChild(slab);
    const g = new Graphics();
    // Quay wall: shadowed face on the water, capping beam, fenders and bollards.
    g.rect(-800, -1.6, 2400, 1.6).fill({ color: 0x05090c, alpha: 0.55 });
    g.rect(-800, 0, 2400, 1.4).fill(PAL.capping);
    g.rect(-800, 1.2, 2400, 0.25).fill({ color: 0x000000, alpha: 0.25 });
    for (let x = -20; x < xE + 40; x += 12) g.roundRect(x, -0.9, 2.4, 1, 0.3).fill(PAL.fender);
    for (let x = -14; x < xE + 40; x += 15) { g.circle(x, 2.4, 0.6).fill(PAL.bollard); g.circle(x - 0.15, 2.25, 0.25).fill({ color: 0xffffff, alpha: 0.12 }); }
    // Crane rails.
    for (const ry of [L.laneY.railSea, L.laneY.railLand]) for (const o of [-0.4, 0.4]) g.rect(-10, ry + o - 0.09, xE + 25, 0.18).fill(PAL.rail);
    // Hatch cover landing area.
    const dash = (x0: number, y0: number, x1: number, y1: number, on: number, off: number, w: number, col: number, a = 1) => {
      const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
      for (let d = 0; d < len; d += on + off) { const e = Math.min(len, d + on); g.moveTo(x0 + ux * d, y0 + uy * d).lineTo(x0 + ux * e, y0 + uy * e); }
      g.stroke({ width: w, color: col, alpha: a });
    };
    for (const [a, b, c, d] of [[-6, 5.3, xE + 10, 5.3], [-6, 12.7, xE + 10, 12.7]]) dash(a, b, c, d, 1.6, 1, 0.3, PAL.yellow, 0.85);
    // Roads: edge lines, asphalt, tyre polish.
    const width = (k: string) => (k === 'stand' ? 3.6 : 4.2);
    const strokeLinks = (w: (k: string) => number, col: number, a: number) => {
      for (const link of L.net.links) { const p = link.line.pts; g.moveTo(p[0].x, p[0].y); for (const q of p.slice(1)) g.lineTo(q.x, q.y); g.stroke({ width: w(link.kind), color: col, alpha: a, cap: 'butt', join: 'round' }); }
    };
    strokeLinks((k) => width(k) + 0.5, PAL.marking, 0.45);
    strokeLinks(width, PAL.asphalt, 1);
    strokeLinks((k) => width(k) * 0.32, PAL.polish, 0.8);
    // Arrows.
    for (const link of L.net.links) {
      if (link.kind === 'box' || link.kind === 'stand' || link.line.length < 26) continue;
      for (let d = 13; d < link.line.length - 6; d += 36) {
        const { p, heading } = link.line.at(d);
        const c = Math.cos(heading), s = Math.sin(heading);
        const T = (x: number, y: number) => ({ x: p.x + x * c - y * s, y: p.y + x * s + y * c });
        const pts = [T(-2.6, -0.18), T(-0.2, -0.18), T(-0.2, -0.9), T(1.4, 0), T(-0.2, 0.9), T(-0.2, 0.18), T(-2.6, 0.18)];
        g.poly(pts.flatMap((q) => [q.x, q.y])).fill({ color: PAL.marking, alpha: 0.5 });
      }
    }
    // Stands.
    for (const st of L.net.stands) {
      const link = L.net.links[st.link];
      const a = link.line.pts[0], b = link.line.pts[link.line.pts.length - 1];
      const col = st.kind === 'gate' ? PAL.yellow : st.kind === 'buffer' ? 0xf2b134 : PAL.marking;
      const horiz = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
      if (horiz) g.rect(Math.min(a.x, b.x), a.y - 1.8, Math.abs(b.x - a.x), 3.6); else g.rect(a.x - 1.8, Math.min(a.y, b.y), 3.6, Math.abs(b.y - a.y));
      g.stroke({ width: 0.22, color: col, alpha: 0.85 });
    }
    // Yard slots and zone lines.
    const y = sim.yard;
    for (let bb = 0; bb < y.g.bays; bb++) for (let r = 0; r < y.g.rows; r++) g.rect(y.bayX(bb) - 6.1, y.rowY(r) - 1.22, 12.2, 2.44);
    g.stroke({ width: 0.12, color: PAL.marking, alpha: 0.35 });
    for (const z of y.g.zones.slice(0, -1)) dash(z.x1, 100, z.x1, 124, 1.5, 1.5, 0.22, PAL.yellow, 0.85);
    // Floodlight masts (lit at dusk and night): along the apron and the yard.
    this.masts = [];
    for (let x = 10; x < xE; x += 60) { this.masts.push({ x, y: L.laneY.railLand + 7 }); this.masts.push({ x: x + 30, y: y.g.rowY0 + y.g.rows * y.g.rowPitch + 3 }); }
    for (const m of this.masts) { g.circle(m.x, m.y, 0.9).fill(0x6b747a); g.circle(m.x, m.y, 0.45).fill(0xcfd5d8); }
    if (F) this.landside(g, sim);
    this.ground.addChild(g);
    this.builtFor = L;
  }
  private masts: Vec[] = [];

  /** Fence, in-gate canopy and booth, trouble window office, out-gate portal (static). */
  private landside(g: Graphics, sim: Sim): void {
    const F = sim.layout.land!, xE = sim.layout.terminal.quay.east, x = F.colX;
    const fence = (x0: number, y0: number, x1: number, y1: number) => {
      g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: 0.25, color: 0xbec8cd, alpha: 0.75 });
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 4));
      for (let i = 0; i <= n; i++) g.rect(x0 + ((x1 - x0) * i) / n - 0.25, y0 + ((y1 - y0) * i) / n - 0.25, 0.5, 0.5);
      g.fill({ color: 0xbec8cd, alpha: 0.9 });
    };
    fence(F.fenceX0, 50, F.fenceX0, F.outY - 6); fence(F.fenceX0, F.outY + 6, F.fenceX0, F.fenceY);
    fence(F.fenceX0, F.fenceY, F.colX - 16, F.fenceY); fence(F.colX + 16, F.fenceY, xE + 80, F.fenceY);
    // In-gate canopy (translucent roof panels) with the clerk's booth between the lanes and camera gantries.
    g.rect(x - 13 + 2.4, F.gateY - 7 + 2.8, 26, 14).fill({ color: 0x000000, alpha: 0.3 });
    g.rect(x - 13, F.gateY - 7, 26, 14).fill({ color: 0xd2d6d8, alpha: 0.32 });
    for (let i = 1; i < 6; i++) g.rect(x - 13, F.gateY - 7 + (14 * i) / 6 - 0.1, 26, 0.2).fill({ color: 0xe6eaec, alpha: 0.6 });
    g.rect(x - 13, F.gateY - 7, 26, 14).stroke({ width: 0.25, color: 0xe6eaec, alpha: 0.75 });
    g.roundRect(x - 1.4, F.gateY - 2.5, 2.8, 5, 0.3).fill(0xd8d2c0);
    g.rect(x - 14, F.gateY + 8.5, 28, 0.7).fill(0xc9b458); g.rect(x - 14, F.gateY - 9.2, 28, 0.7).fill(0xc9b458);
    // Trouble window office: flat roof, roof plant, a shadow.
    const ox = x - 38, oy = F.troubleY - 8;
    g.rect(ox + 2, oy + 2.4, 10, 16).fill({ color: 0x000000, alpha: 0.35 });
    g.rect(ox, oy, 10, 16).fill(0x6b625a);
    g.rect(ox, oy, 10, 0.4).fill({ color: 0xffffff, alpha: 0.18 });
    g.rect(ox, oy, 10, 16).stroke({ width: 0.2, color: 0x000000, alpha: 0.4 });
    g.rect(ox + 2, oy + 3, 3, 2.4).fill(0x8b847b); g.rect(ox + 5.6, oy + 9, 2.6, 2.6).fill(0x8b847b);
    // Out-gate OCR portal over the out lane.
    g.rect(F.outGateX - 0.6 + 1.2, F.outY - 5.5 + 1.4, 1.2, 11).fill({ color: 0x000000, alpha: 0.3 });
    g.rect(F.outGateX - 0.6, F.outY - 5.5, 1.2, 11).fill(0xc9b458);
    g.rect(F.outGateX - 1.2, F.outY - 6.4, 2.4, 1.4).fill(0x2a2f33); g.rect(F.outGateX - 1.2, F.outY + 5, 2.4, 1.4).fill(0x2a2f33);
    this.masts.push({ x: x + 18, y: F.gateY }, { x: x - 30, y: F.troubleY + 10 });
  }

  private label(key: string, text: string, x: number, y: number, size: number, color = 0xdfe6ea, bold = true): void {
    let t = this.textCache.get(key);
    if (!t) {
      t = new Text({ text, style: { fontFamily: 'Inter, system-ui, sans-serif', fontSize: 64, fontWeight: bold ? '700' : '500', fill: color, dropShadow: { color: 0x000000, alpha: 0.7, blur: 6, distance: 0 } }, resolution: 1 });
      this.textCache.set(key, t); this.labels.addChild(t);
    }
    if (t.text !== text) t.text = text;
    t.visible = true; t.position.set(x, y); t.scale.set(size / 64);
  }

  /** One frame. `alpha` and the prev maps are for interpolation (same as the Canvas renderer). */
  draw(sim: Sim, timeS: number, ip?: Interp): void {
    if (this.builtFor !== sim.layout) this.build(sim);
    if (this.manual) {
      const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
      if (w !== this.app.screen.width || h !== this.app.screen.height) this.app.renderer.resize(w, h);
    }
    const s = this.cam.scale;
    const a = ip?.alpha ?? 1;
    const spineOf = (v: Sim['tractors'][number]['veh']): Vec[] => {
      const cur = sim.traffic.pose(v, 6).spine, p = ip?.prev.get(v.id);
      return p ? cur.map((q, i) => ({ x: lerp((p.spine[i] ?? q).x, q.x, a), y: lerp((p.spine[i] ?? q).y, q.y, a) })) : cur;
    };
    this.world.scale.set(s); this.world.position.set(-this.cam.x * s, -this.cam.y * s);
    this.labelLayer.scale.set(s); this.labelLayer.position.set(-this.cam.x * s, -this.cam.y * s);
    this.water.tilePosition.set(timeS * 0.6, timeS * 0.25); this.water2.tilePosition.set(-timeS * 0.4, timeS * 0.15);
    const sh = this.shadows, g = this.dyn, tp = this.top;
    sh.clear(); g.clear(); tp.clear(); this.farShadows.clear();
    for (const t of this.textCache.values()) t.visible = false;
    const L = sim.layout;

    // --- yard stacks: shadows by height, then roofs (tier shade), counts when close.
    const y = sim.yard;
    for (let b = 0; b < y.g.bays; b++) for (let r = 0; r < y.g.rows; r++) {
      const st = y.stacks[b][r];
      if (!st.length) continue;
      const top = sim.containers.get(st[st.length - 1]), hb = boxHalf(top), h = st.length * 2.6;
      const x0 = y.bayX(b) - hb, y0 = y.rowY(r) - 1.22;
      sh.poly([x0, y0, x0 + hb * 2, y0, x0 + hb * 2 + h * SUN.x, y0 + h * SUN.y, x0 + hb * 2 + h * SUN.x, y0 + 2.44 + h * SUN.y, x0 + h * SUN.x, y0 + 2.44 + h * SUN.y, x0, y0 + 2.44]).fill(PAL.shadow);
      this.box(g, top, x0, y0, hb * 2, 2.44, 0.8 + 0.2 * (st.length / y.maxTiers[r]));
    }

    // --- ships.
    for (const call of shipsNow(sim)) this.ship(sim, call);
    const rsw = sim.restow;
    if (rsw && rsw.apron.length) { const top = sim.containers.get(rsw.apron[rsw.apron.length - 1]), hb = boxHalf(top); this.box(g, top, rsw.x - hb, APRON_Y - 1.15, hb * 2, 2.3, 1); }
    for (const call of shipsNow(sim)) for (const bay of call.bays) if (bay.hatch === 'apron') {
      const hw = bay.size === 20 ? 3.25 : 6.3, hx = call.berthX + bay.dx - hw;
      sh.rect(hx + 0.5, 6.5, hw * 2, 6).fill(PAL.shadow);
      this.hatch(g, hx, 6, hw * 2, 6);
    }

    // --- tractors and trucks.
    const fronts: { p: Vec; h: number }[] = [];
    const veh = (spine: Vec[], box: Container | undefined, cab: number, refused = false, awaiting = false) => {
      this.tractor(spine, box, cab, refused, awaiting);
      const n = spine.length - 1; fronts.push({ p: spine[n], h: Math.atan2(spine[n].y - spine[n - 1].y, spine[n].x - spine[n - 1].x) });
    };
    for (const t of sim.tractors) veh(spineOf(t.veh), t.load ? sim.containers.get(t.load) : undefined, PAL.tractor);
    if (sim.landside) for (const k of sim.landside.trucks) if (k.veh) veh(spineOf(k.veh), k.load ? sim.containers.get(k.load) : undefined, hex(HAULIER_CAB[k.haulier] ?? '#dddddd'), k.refused, !k.load && k.kind === 'PICK' && !k.served);

    // --- reach stackers.
    for (const r of sim.rs) { const p = ip?.prevRs.get(r.id); this.reachStacker(sim, r, p !== undefined ? lerp(p, r.x, a) : r.x); }

    // --- cranes last (tallest).
    sim.cranes.forEach((c, i) => {
      let g = this.cranesG[i];
      if (!g) { g = this.cranesG[i] = new Graphics(); this.craneLayer.addChild(g); }
      g.clear(); g.visible = true;
      // E3: with a gang pool, a crane with no gang (none on its way either) is drawn faded: parked for want of a gang.
      g.alpha = sim.pool && !c.active && c.joinAt < 0 ? 0.45 : 1;
      const p = ip?.prevCrane[i];
      this.crane(sim, c, g, p ? lerp(p.x, c.x, a) : c.x, p ? lerp(p.y, c.trolleyY, a) : c.trolleyY, p ? lerp(p.z, c.hoistZ, a) : c.hoistZ);
    });
    for (let i = sim.cranes.length; i < this.cranesG.length; i++) this.cranesG[i].visible = false;

    // Labels.
    if (s >= 2 && !this.manual) {
      sim.cranes.forEach((c) => this.label(`cr${c.id}`, c.name, c.x - 3.5, 52, 3));
      this.label('quay', sim.layout.berths.length > 1 ? sim.layout.berths[0].name : 'Quay · berth 1', 4, 44, 3);
      for (const p of y.g.parts) this.label(`blk${p.name}`, `Block ${p.name}`, p.x0 + 2, 127, 3);
      for (const call of shipsNow(sim)) this.label(`ship${call.id}`, call.name, call.x + 14, VESSEL_CLASS.centreY - call.beam / 2 - 5.6 + call.dy, 3);
      void L;
    }

    // --- light: a night tint over the world, then additive light pools on top.
    const W = this.app.screen.width, H = this.app.screen.height;
    this.night.clear();
    let used = 0; // light sprites are pooled: reused frame to frame, the rest hidden
    const lt = this.light === 'clock' ? lightAt(sim.t) : this.light === 'night' ? { night: 1, dusk: 0 } : this.light === 'dusk' ? { night: 0.5, dusk: 1 } : { night: 0, dusk: 0 };
    if (lt.night > 0.01) {
      // Dusk: a violet wash; night: deep navy. Both in one tint, so the change through the evening is smooth.
      const nightA = 0.62 * Math.max(0, lt.night - 0.5) * 2, duskA = 0.3 * lt.dusk;
      this.night.rect(0, 0, W, H).fill({ color: 0x1a1030, alpha: duskA });
      if (nightA > 0) this.night.rect(0, 0, W, H).fill({ color: 0x050b1a, alpha: nightA });
      const pool = (x: number, yy: number, r: number, a: number, tint = 0xffe0b0) => {
        let sp = this.glows.children[used] as Sprite | undefined;
        if (!sp) { sp = new Sprite(this.glowTex); sp.anchor.set(0.5); this.glows.addChild(sp); }
        used++; sp.visible = true; sp.tint = tint; sp.alpha = a;
        sp.position.set((x - this.cam.x) * s, (yy - this.cam.y) * s); sp.width = sp.height = r * 2 * s;
      };
      const k = Math.min(1, lt.night);
      for (const m of this.masts) pool(m.x, m.y, 34, 0.5 * k);
      sim.cranes.forEach((c, i) => { const cx = ip?.prevCrane[i] ? lerp(ip.prevCrane[i].x, c.x, a) : c.x; pool(cx, (L.laneY.railSea + L.laneY.railLand) / 2, 20, 0.55 * k, 0xfff1d8); pool(cx, c.trolleyY, 9, 0.6 * k, 0xffffff); pool(cx, boomUp(sim, c) ? L.laneY.railSea - 9 : -38, 2.2, 0.9 * k, 0xff4030); });
      for (const f of fronts) pool(f.p.x + Math.cos(f.h) * 5, f.p.y + Math.sin(f.h) * 5, 4.5, 0.55 * k, 0xfff6e0);
      for (const call of shipsNow(sim)) pool(call.x + call.loa - 10, VESSEL_CLASS.centreY + call.dy, 8, 0.45 * k, 0xffe9c0);
    }
    for (let i = used; i < this.glows.children.length; i++) this.glows.children[i].visible = false;
    if (this.manual) this.app.render();
  }
  /** Show or hide the canvas (the schematic view draws on its own). */
  show(on: boolean): void { if (this.app.canvas) this.app.canvas.style.visibility = on ? 'visible' : 'hidden'; }

  /** A container roof from above: body, corrugation, a lit north-west edge and a dark south-east edge, corner castings. */
  private box(g: Graphics, c: Container | undefined, x: number, y: number, w: number, h: number, bright: number): void {
    const col = shade(flowCol(c), bright);
    g.rect(x, y, w, h).fill(col);
    const along = w >= h, n = Math.floor((along ? w : h) / 0.55);
    for (let i = 1; i < n; i++) { if (along) g.rect(x + i * 0.55, y + 0.12, 0.12, h - 0.24); else g.rect(x + 0.12, y + i * 0.55, w - 0.24, 0.12); }
    g.fill({ color: 0x000000, alpha: 0.16 });
    g.rect(x, y, w, 0.22).fill({ color: 0xffffff, alpha: 0.22 });
    g.rect(x, y + h - 0.2, w, 0.2).fill({ color: 0x000000, alpha: 0.3 });
    for (const [cx, cy] of [[x, y], [x + w - 0.3, y], [x, y + h - 0.3], [x + w - 0.3, y + h - 0.3]]) g.rect(cx, cy, 0.3, 0.3).fill({ color: 0x1a1a1a, alpha: 0.6 });
  }
  private hatch(g: Graphics, x: number, y: number, w: number, h: number): void {
    g.rect(x, y, w, h).fill(PAL.hatch);
    for (let i = 1; i < 4; i++) g.rect(x + (w * i) / 4 - 0.08, y, 0.16, h).fill({ color: 0x000000, alpha: 0.25 });
    g.rect(x, y, w, 0.25).fill({ color: 0xffffff, alpha: 0.18 });
    g.rect(x, y, w, h).stroke({ width: 0.14, color: 0x14281a, alpha: 0.8 });
  }

  private ship(sim: Sim, call: Sim['calls'][number]): void {
    const g = this.dyn, sh = this.shadows;
    const cy = VESSEL_CLASS.centreY + call.dy, hb = call.beam / 2, x0 = call.x, x1 = call.x + call.loa;
    const hull = (dx: number, dy: number): number[] => {
      const pts: number[] = [];
      // Bow (west): a rounded entry; stern (east): squared transom with rounded corners.
      for (let i = 0; i <= 12; i++) { const a = Math.PI / 2 + (i / 12) * Math.PI; pts.push(x0 + 16 + Math.cos(a) * 16 + dx, cy + Math.sin(a) * hb + dy); }
      pts.push(x1 - 3 + dx, cy - hb + dy, x1 + dx, cy - hb + 2.5 + dy, x1 + dx, cy + hb - 2.5 + dy, x1 - 3 + dx, cy + hb + dy);
      return pts;
    };
    sh.poly(hull(3, 3.5)).fill(PAL.shadow);
    // Wake-less berthed hull: a thin foam line where the hull meets the water.
    g.poly(hull(0, 0)).stroke({ width: 1.2, color: PAL.foam, alpha: 0.18 });
    g.poly(hull(0, 0)).fill(PAL.hull);
    g.poly(hull(0, 0)).stroke({ width: 0.35, color: PAL.hullEdge });
    // Main deck with a sheer line.
    g.roundRect(x0 + 9, cy - hb + 1.1, call.loa - 13, call.beam - 2.2, 1.2).fill(PAL.deck);
    g.rect(x0 + 9, cy - hb + 1.1, call.loa - 13, 0.3).fill({ color: 0xffffff, alpha: 0.12 });
    // Forecastle (raised bow deck) and a breakwater.
    g.poly([x0 + 2.5, cy, x0 + 9, cy - hb + 1.4, x0 + 12, cy - hb + 1.4, x0 + 12, cy + hb - 1.4, x0 + 9, cy + hb - 1.4]).fill(shade(PAL.deck, 1.1));
    g.moveTo(x0 + 12.5, cy - hb + 1.6).lineTo(x0 + 10.5, cy).lineTo(x0 + 12.5, cy + hb - 1.6).stroke({ width: 0.5, color: 0xd0d5d8 });
    for (const bay of call.bays) {
      const bx = call.x + bay.dx, hw = bay.size === 20 ? 3.25 : 6.3;
      const top = rowY(3) - 1.5 + call.dy, ht = rowY(4) - rowY(3) + 3;
      // Hatch coaming, then cover or open hold.
      g.rect(bx - hw - 0.3, top - 0.3, hw * 2 + 0.6, ht + 0.6).fill(PAL.coaming);
      if (bay.hatch === 'closed') this.hatch(g, bx - hw, top, hw * 2, ht);
      else { g.rect(bx - hw, top, hw * 2, ht).fill(0x0b0e10); g.rect(bx - hw, top, hw * 2, 0.6).fill({ color: 0x000000, alpha: 0.6 }); }
      const rows = new Map<number, { id: string; tiers: number } | null>();
      bay.deck.forEach((st, i) => rows.set(call.deckRows[i], st.length ? { id: st[st.length - 1], tiers: st.length + 2 } : null));
      if (bay.hatch !== 'closed') bay.hold.forEach((st, i) => { if (!rows.get(call.holdRows[i])) rows.set(call.holdRows[i], st.length ? { id: st[st.length - 1], tiers: st.length } : null); });
      for (const [rowNo, v] of rows) {
        if (!v) continue;
        const bc = sim.containers.get(v.id), bh = boxHalf(bc), ry = rowY(rowNo) - 1.15 + call.dy;
        if (bay.hatch === 'closed' || v.tiers > 2) sh.rect(bx - bh + v.tiers * 0.5, ry + v.tiers * 0.6, bh * 2, 2.3).fill(PAL.shadow);
        this.box(g, bc, bx - bh, ry, bh * 2, 2.3, bay.hatch === 'closed' ? 1 : 0.7 + 0.06 * v.tiers);
      }
      // Lashing bridge aft of each 40' position (walkway between bays).
      if (bay.size === 40 || bay.bayNo % 4 === 1) g.rect(bx + hw + 0.25, cy - hb + 1.6, 0.5, call.beam - 3.2).fill({ color: PAL.lashBridge, alpha: 0.9 });
    }
    // Accommodation (aft): white block, bridge wings, funnel in the line's colour, a long shadow.
    const ax = x1 - 15;
    sh.rect(ax + 6, cy - 7 + 7, 9, 14).fill(PAL.shadow);
    g.rect(ax, cy - 7, 9, 14).fill(PAL.superstructure);
    g.rect(ax, cy - 7, 9, 0.5).fill({ color: 0xffffff, alpha: 0.5 });
    g.rect(ax + 8.4, cy - 7, 0.6, 14).fill({ color: 0x000000, alpha: 0.18 });
    g.rect(ax, cy - 9.5, 2, 19).fill(shade(PAL.superstructure, 0.85));
    for (let i = 0; i < 6; i++) g.rect(ax + 0.4, cy - 8.6 + i * 3.1, 1.2, 0.5).fill({ color: 0x2a3a48, alpha: 0.9 });
    g.roundRect(ax + 5, cy - 2, 3, 4, 0.6).fill(PAL.funnel);
    g.rect(ax + 5, cy - 2, 3, 0.8).fill(0x111111);
  }

  private tractor(spine: Vec[], box: Container | undefined, cab: number, refused = false, awaiting = false): void {
    const g = this.dyn, sh = this.shadows;
    const n = spine.length - 1, front = spine[n];
    const h = Math.atan2(front.y - spine[n - 1].y, front.x - spine[n - 1].x);
    const line = (gg: Graphics, pts: Vec[], w: number, col: number, a = 1, ox = 0, oy = 0) => { gg.moveTo(pts[0].x + ox, pts[0].y + oy); for (const q of pts.slice(1)) gg.lineTo(q.x + ox, q.y + oy); gg.stroke({ width: w, color: col, alpha: a, cap: 'butt', join: 'round' }); };
    const tall = box ? 3.2 : 1.2;
    line(sh, spine, 2.5, PAL.shadow, 1, tall * SUN.x, tall * SUN.y);
    line(g, spine, 2.3, PAL.chassis);
    line(g, spine, 0.5, 0x2a2f33);
    const boxPts = spine.slice(0, Math.max(2, Math.round(n * (box && boxHalf(box) < 5 ? 0.42 : 0.78))));
    if (box) {
      line(g, boxPts, 2.35, flowCol(box));
      line(g, boxPts, 0.35, 0xffffff, 0.22, -0.3, -0.75);
      line(g, boxPts, 0.3, 0x000000, 0.3, 0.2, 0.95);
    } else if (awaiting) {
      // Collection truck, empty trailer: a faint dashed import-blue slot where its box will go.
      for (let i = 0; i + 1 < boxPts.length; i += 2) line(g, [boxPts[i], boxPts[i + 1]], 2.2, PAL.IMP, 0.5);
    }
    // Cab: rounded body, windscreen, roof highlight.
    const c = Math.cos(h), s = Math.sin(h);
    const T = (x: number, y: number) => [front.x + x * c - y * s, front.y + x * s + y * c];
    const rect = (x0: number, y0: number, x1: number, y1: number) => [...T(x0, y0), ...T(x1, y0), ...T(x1, y1), ...T(x0, y1)];
    g.poly(rect(-3.6, -1.25, 1.2, 1.25)).fill(cab);
    g.poly(rect(0.3, -1.05, 1.1, 1.05)).fill(PAL.cabGlass);
    g.poly(rect(-3.6, -1.25, 0.2, -0.95)).fill({ color: 0xffffff, alpha: 0.3 });
    g.poly(rect(-3.6, 0.85, 1.2, 1.25)).fill({ color: 0x000000, alpha: 0.25 });
    if (refused) g.poly(rect(-3.6, -1.25, -2.6, 1.25)).fill(PAL.rs); // turned away: an orange flag on the cab
  }

  private reachStacker(sim: Sim, r: Sim['rs'][number], rx = r.x): void {
    const g = this.dyn, sh = this.shadows;
    const ay = sim.yard.g.aisleY + (r.lat ?? 0);
    const rot = Math.PI / 2 + (r.faceStack ? 1 : -1) * (r.turn ?? 1) * Math.PI / 2;
    const c = Math.cos(rot), s = Math.sin(rot);
    const T = (x: number, y: number) => [rx + x * c - y * s, ay + x * s + y * c];
    const rect = (x0: number, y0: number, x1: number, y1: number) => [...T(x0, y0), ...T(x1, y0), ...T(x1, y1), ...T(x0, y1)];
    const shp = rect(-2.4, -6.5, 2.4, 4.4).map((v, i) => v + (i % 2 ? 2.2 : 1.8));
    sh.poly(shp).fill(PAL.shadow);
    g.poly(rect(-2.3, -3, 2.3, 4.2)).fill(PAL.rs);
    g.poly(rect(-2.3, 3.1, 2.3, 4.2)).fill(PAL.rsDark); // counterweight
    g.poly(rect(-0.75, -6.2, 0.75, 1.5)).fill(shade(PAL.rs, 0.7)); // boom
    g.poly(rect(-0.75, -6.2, 0.75, -5.6)).fill({ color: 0xffffff, alpha: 0.25 });
    g.poly(rect(-1.7, 0.6, -0.1, 2.8)).fill(0x20262b); // cab
    g.poly(rect(-1.5, 0.7, -0.3, 1.3)).fill(PAL.cabGlass);
    if (r.load) { const lc = sim.containers.get(r.load), hb = boxHalf(lc); const p = T(-hb, -7.9); const q = T(hb, -5.5); this.box(g, lc, Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]), 1.05); }
    else g.poly(rect(-3, -6.9, 3, -6.3)).fill(0x2a2f33); // spreader
  }

  private crane(sim: Sim, c: Crane, g: Graphics, x: number, ty: number, hz: number): void {
    const sh = this.farShadows, L = sim.layout;
    const rs = L.laneY.railSea, rl = L.laneY.railLand, P = PORTAL_HALF;
    const up = boomUp(sim, c), tip = up ? rs - 9 : -40;
    const H = 30; // shadow offset height, m (the sun is high enough that a 50 m crane's shadow stays near it)
    // Shadows: portal legs and beams, then the boom far to the south-east.
    sh.rect(x - P + H * 0.12, rs - 1 + H * 0.14, P * 2, rl - rs + 2).fill(PAL.shadow);
    sh.poly([x - 2.4 + H * SUN.x, tip + H * SUN.y, x + 2.4 + H * SUN.x, tip + H * SUN.y, x + 2.4 + H * SUN.x, 50 + H * SUN.y, x - 2.4 + H * SUN.x, 50 + H * SUN.y]).fill(PAL.shadow);
    // Sill beams and legs, with bogies on the rails.
    for (const ry of [rs, rl]) { g.rect(x - P, ry - 1, P * 2, 2).fill(PAL.craneDark); for (const bx of [x - P - 1, x + P - 2.6]) g.roundRect(bx, ry - 1.4, 3.6, 2.8, 0.5).fill(0x30383e); }
    for (const lx of [x - P, x + P - 2]) { g.rect(lx, rs - 1, 2, rl - rs + 2).fill(PAL.crane); g.rect(lx, rs - 1, 0.5, rl - rs + 2).fill({ color: 0xffffff, alpha: 0.18 }); }
    // Diagonal portal bracing.
    g.moveTo(x - P + 1, rs).lineTo(x + P - 1, rl).moveTo(x + P - 1, rs).lineTo(x - P + 1, rl).stroke({ width: 0.6, color: PAL.craneDark, alpha: 0.9 });
    // Boom (over the water) and backreach girder, seen from above: two box-girder chords with the trolley rails on
    // them, open between (the ground shows through), cross members and diagonals, a walkway on the sea side.
    const bx0 = x - 2.4, bw = 4.8, by1 = 50, cw = 1.05;
    g.rect(bx0, tip, bw, by1 - tip).fill({ color: PAL.craneDark, alpha: 0.18 });
    for (let yy = tip + 2; yy < by1 - 1; yy += 4) { g.rect(bx0 + cw, yy, bw - 2 * cw, 0.35); g.moveTo(bx0 + cw, yy).lineTo(bx0 + bw - cw, yy + 4); }
    g.fill({ color: PAL.craneDark, alpha: 0.95 }); g.stroke({ width: 0.22, color: PAL.craneDark, alpha: 0.9 });
    for (const cx of [bx0, bx0 + bw - cw]) {
      g.rect(cx, tip, cw, by1 - tip).fill(PAL.crane);
      g.rect(cx, tip, 0.28, by1 - tip).fill({ color: 0xffffff, alpha: 0.22 });
      g.rect(cx + cw - 0.22, tip, 0.22, by1 - tip).fill({ color: 0x000000, alpha: 0.28 });
      g.rect(cx + cw / 2 - 0.08, tip, 0.16, by1 - tip).fill({ color: 0xc7d0d6, alpha: 0.7 }); // trolley rail
    }
    g.rect(bx0 - 0.7, tip + 1, 0.7, by1 - tip - 2).fill({ color: 0x9aa6ae, alpha: 0.55 }); // walkway
    // Forestay ties from the apex down the boom (thin lines).
    for (const ty0 of [tip + 12, tip + 26]) g.moveTo(x, (rs + rl) / 2).lineTo(x - 1.6, ty0).moveTo(x, (rs + rl) / 2).lineTo(x + 1.6, ty0);
    g.stroke({ width: 0.18, color: 0xd5dde2, alpha: 0.55 });
    // Apex (A-frame top) over the portal.
    g.roundRect(x - 2.8, (rs + rl) / 2 - 2, 5.6, 4, 0.6).fill(PAL.craneDark);
    g.roundRect(x - 2.8, (rs + rl) / 2 - 2, 5.6, 0.6, 0.3).fill({ color: 0xffffff, alpha: 0.2 });
    // Machinery house over the backreach, crane colour band on it and at the boom tip.
    g.roundRect(x - 3.4, 41.5, 6.8, 7.5, 0.5).fill(PAL.machinery);
    g.rect(x - 3.4, 41.5, 6.8, 0.5).fill({ color: 0xffffff, alpha: 0.4 });
    const tint = parseInt(CRANE_TINT[c.id % CRANE_TINT.length].slice(1), 16);
    if (sim.cranes.length > 1) { g.rect(x - 3.4, 41.5, 6.8, 2).fill(tint); g.rect(bx0, tip, bw, 2).fill(tint); }
    // Operator cab under the trolley rail, on the sea side of the portal.
    g.roundRect(x + 2.4, ty - 1.4, 2.4, 2.8, 0.4).fill(PAL.craneWhite);
    // Trolley, hoist ropes and spreader (bigger when hoisted: nearer the eye).
    const k = 1 + Math.max(0, hz) / 60;
    g.rect(x - 3, ty - 2.2, 6, 4.4).fill(PAL.trolley);
    g.rect(x - 3, ty - 2.2, 6, 0.4).fill({ color: 0xffffff, alpha: 0.2 });
    if (c.load === 'HATCH') this.hatch(g, x - 6.3 * k, ty - 3 * k, 12.6 * k, 6 * k);
    else if (c.load) { const lc = sim.containers.get(c.load), hb = boxHalf(lc); sh.rect(x - hb + hz * SUN.x * 0.4, ty - 1.22 + hz * SUN.y * 0.4, hb * 2, 2.44).fill(PAL.shadow); this.box(g, lc, x - hb * k, ty - 1.22 * k, hb * 2 * k, 2.44 * k, 1.08); }
    else g.rect(x - 6.1 * k, ty - 1.22 * k, 12.2 * k, 2.44 * k).stroke({ width: 0.35, color: 0xf0e442 });
  }
}
