/**
 * Gate camera stills: a rendered picture of the container's rear doors (number, ISO type code, bolt seal),
 * produced once per truck and frozen as a PNG. Drawn from the sim's camera conditions (gatecam.ts), so the picture shows why the OCR misread.
 */
import { barsAt, CHAR_W, charCentre, type CamConditions, type CamLight } from '../sim/gatecam';

const cache = new Map<string, string>();

/** Small deterministic hash -> [0,1) generator so a truck's photo always looks the same. */
function prng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}

const LIGHT: Record<CamLight, { bg: string; top: number; bot: number; tint: string | null }> = {
  night: { bg: '#0b0f13', top: 32, bot: 20, tint: 'rgba(30,50,90,0.18)' },
  floodlit: { bg: '#161a1d', top: 42, bot: 27, tint: 'rgba(255,220,150,0.06)' },
  dawn: { bg: '#2a2630', top: 38, bot: 25, tint: 'rgba(255,150,90,0.12)' },
  rain: { bg: '#11161b', top: 29, bot: 19, tint: 'rgba(120,140,160,0.16)' },
};

/** A blotch built from overlapping circles (mud, rust). */
function blotch(g: CanvasRenderingContext2D, rnd: () => number, x: number, y: number, r: number, fill: string, n = 9): void {
  g.fillStyle = fill;
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2, d = rnd() * r * 0.6;
    g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, r * (0.35 + rnd() * 0.4), 0, Math.PI * 2); g.fill();
  }
}

/** Fallback conditions when a snapshot has none (old reviews). */
const PLAIN: CamConditions = {
  hue: 18, light: 'night', glare: null, dirt: 0.2, mud: [], peel: [], dent: null, skew: 0, barOffset: 0,
  markX: 0.52, markY: 0.238, scale: 0.9, seal: { dirt: 0, angle: 0, faded: false, glare: false }, cause: null,
};

/**
 * Real ISO 6346 layout on the doors: owner code + serial + boxed check digit, size/type code below.
 * Everything the camera saw (light, rain, glare, dirt, peeling paint, dent, skew, where the lock bars and the
 * number sit, the seal tag's state) comes from the sim's conditions, so the photo shows why the OCR misread.
 */
export function doorPhoto(box: string, seal: string | null, label: string, iso = '45G1', cam: CamConditions = PLAIN): string {
  const key = `${box}|${seal}|${label}|${iso}|${JSON.stringify(cam)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (typeof document === 'undefined') return '';
  const W = 720, H = 330;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return '';
  const rnd = prng(key);
  const L = LIGHT[cam.light];
  const hue = cam.hue, sat = hue === 0 || hue === 350 ? 45 : 38;

  g.fillStyle = L.bg; g.fillRect(0, 0, W, H);
  // The truck is rarely square to the camera: tilt the whole door a little.
  g.save();
  // Trucks never stop in exactly the same spot: the doors sit a little off-centre, nearer or further each time.
  const fdx = (rnd() - 0.5) * 44, fdy = (rnd() - 0.5) * 14, fz = 0.93 + rnd() * 0.1;
  g.translate(W / 2 + fdx, H / 2 + fdy); g.scale(fz, fz); g.rotate((cam.skew * Math.PI) / 180 * 0.5); g.transform(1, 0, Math.tan((cam.skew * Math.PI) / 180) * 0.5, 1, 0, 0); g.translate(-W / 2, -H / 2);
  const x0 = 40, y0 = 18, dw = W - 80, dh = H - 36;
  const X = (u: number) => x0 + u * dw, Y = (v: number) => y0 + v * dh;
  const grad = g.createLinearGradient(0, y0, 0, y0 + dh);
  grad.addColorStop(0, `hsl(${hue} ${sat}% ${L.top}%)`); grad.addColorStop(1, `hsl(${hue} ${sat}% ${L.bot}%)`);
  g.fillStyle = grad; g.fillRect(x0, y0, dw, dh);
  // Corrugation and the door split.
  for (let x = x0; x < x0 + dw; x += 14) {
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x, y0, 5, dh);
    g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(x + 8, y0, 3, dh);
  }
  g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x0 + dw / 2 - 2, y0, 4, dh);
  // Grime: speckle, then run-down streaks on dirty boxes.
  for (let i = 0; i < 160 + cam.dirt * 700; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '70,38,14' : '0,0,0'},${0.08 + rnd() * 0.16})`;
    g.fillRect(x0 + rnd() * dw, y0 + rnd() * dh, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  if (cam.dirt > 0.25) {
    for (let i = 0; i < cam.dirt * 26; i++) {
      const sx = x0 + rnd() * dw, sy = y0 + rnd() * dh * 0.5, len = 30 + rnd() * 140;
      const sg = g.createLinearGradient(0, sy, 0, sy + len);
      sg.addColorStop(0, `rgba(60,40,20,${0.25 * cam.dirt})`); sg.addColorStop(1, 'rgba(60,40,20,0)');
      g.fillStyle = sg; g.fillRect(sx, sy, 2 + rnd() * 5, len);
    }
  }
  // Dent: a dished panel catches the light on one side and shadows on the other.
  if (cam.dent) {
    const dx = X(cam.dent.u), dy = Y(cam.dent.v), dr = cam.dent.r * dw;
    const dg = g.createRadialGradient(dx - dr * 0.3, dy - dr * 0.3, dr * 0.1, dx, dy, dr);
    dg.addColorStop(0, 'rgba(0,0,0,0.45)'); dg.addColorStop(0.6, 'rgba(0,0,0,0.15)'); dg.addColorStop(0.85, 'rgba(255,255,255,0.12)'); dg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = dg; g.beginPath(); g.ellipse(dx, dy, dr, dr * 0.8, 0.3, 0, Math.PI * 2); g.fill();
  }

  // Painted markings, right door (as on real boxes): "NWLU 100081 [5]" and "45G1", one character at a time.
  const w = CHAR_W * cam.scale * dw, yb = Y(cam.markY);
  g.font = `bold ${Math.round(40 * cam.scale)}px "DejaVu Sans Mono", "Courier New", monospace`;
  g.textBaseline = 'alphabetic'; g.textAlign = 'center';
  for (let i = 0; i < 11; i++) {
    const cx = X(charCentre(cam, i).u);
    g.fillStyle = '#eef0ea'; g.fillText(box[i], cx, yb);
    if (cam.peel.includes(i)) {
      // Flaking paint: the old paint shows through in irregular chips, with rust at the edges.
      const pr = prng(`${key}|peel${i}`);
      for (let k = 0; k < 7; k++) {
        const fx = cx + (pr() - 0.5) * w * 0.9, fy = yb - pr() * 30 * cam.scale, fr = 2 + pr() * 4 * cam.scale;
        g.fillStyle = `hsl(${hue} ${sat}% ${L.top - 6}%)`; g.beginPath(); g.ellipse(fx, fy, fr * 1.3, fr, pr() * 3, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(120,60,20,0.55)'; g.fillRect(fx + fr * 0.6, fy, 1.5, 1.5);
      }
    }
  }
  const cdx = X(charCentre(cam, 10).u);
  g.strokeStyle = '#eef0ea'; g.lineWidth = 3; g.strokeRect(cdx - w / 2 - 5, yb - 36 * cam.scale, w + 10, 44 * cam.scale);
  g.textAlign = 'start';
  g.font = `bold ${Math.round(30 * cam.scale)}px "DejaVu Sans Mono", "Courier New", monospace`;
  g.fillText(iso, X(charCentre(cam, 4).u) - w / 2, yb + 46 * cam.scale);
  // Mud thrown up over the doors.
  for (const m of cam.mud) blotch(g, rnd, X(m.u), Y(m.v), m.r * dw, 'rgba(74,52,30,0.2)', 10);

  // Four locking bars, drawn over the paint (they stand proud of the doors and hide what is behind them).
  const bars = barsAt(cam).map(X);
  for (const bx of bars) {
    const bw = 8.5;
    const bg = g.createLinearGradient(bx - bw / 2, 0, bx + bw / 2, 0);
    bg.addColorStop(0, '#6f777c'); bg.addColorStop(0.35, '#c3cacd'); bg.addColorStop(1, '#5b6267');
    g.fillStyle = bg; g.fillRect(bx - bw / 2, y0 + 4, bw, dh - 8);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(bx + bw / 2, y0 + 4, 2.5, dh - 8);
    // Guides (brackets) top and bottom, and the cam keepers.
    g.fillStyle = '#80888c'; for (const gy of [y0 + 14, y0 + dh * 0.42, y0 + dh - 22]) g.fillRect(bx - 9, gy, 18, 7);
  }
  // Bolt seal on the right-hand door's inner locking bar, at the handle.
  const sx = bars[2], sy = y0 + dh * 0.62;
  g.fillStyle = '#d6dadc'; g.fillRect(sx - 14, sy - 6, 28, 12);
  g.fillStyle = '#9aa3a8'; g.fillRect(sx + 12, sy - 3, 46, 6); // handle
  if (seal) {
    g.fillStyle = '#f2c230'; g.beginPath(); g.arc(sx, sy + 16, 10, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c99a10'; g.fillRect(sx - 3, sy - 22, 6, 40);
  }
  // Glare from a floodlight: a hot spot that washes out whatever paint is under it.
  if (cam.glare) {
    const gx = X(cam.glare.u), gy = Y(cam.glare.v), gr = cam.glare.r * dw;
    const gg = g.createRadialGradient(gx, gy, 0, gx, gy, gr * 1.6);
    gg.addColorStop(0, 'rgba(255,250,228,0.72)'); gg.addColorStop(0.45, 'rgba(255,246,215,0.45)'); gg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = gg; g.beginPath(); g.arc(gx, gy, gr * 1.6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,245,215,0.18)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(gx - gr * 2.6, gy); g.lineTo(gx + gr * 2.6, gy); g.moveTo(gx, gy - gr * 1.8); g.lineTo(gx, gy + gr * 1.8); g.stroke();
  }
  const hook = g.getTransform().transformPoint(new DOMPoint(sx - 10, sy + 10));
  g.restore();

  // Seal tag close-up (second camera, inset): its own angle, grime, fading and glare.
  if (seal) {
    const s = cam.seal;
    const tx = x0 + 16, ty = y0 + dh - 92, tw = 300, th = 74;
    g.save();
    g.translate(tx + tw / 2, ty + th / 2); g.rotate((s.angle * Math.PI) / 180); g.translate(-(tx + tw / 2), -(ty + th / 2));
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(tx - 4, ty - 4, tw + 8, th + 8);
    g.fillStyle = s.faded ? '#e6c766' : '#f2c230'; g.fillRect(tx, ty, tw, th);
    const ink = s.faded ? 'rgba(40,36,30,0.72)' : '#1a1a1a';
    g.fillStyle = ink; g.font = 'bold 15px sans-serif'; g.fillText('BOLT SEAL · ISO 17712 H', tx + 10, ty + 22);
    g.font = 'bold 32px "DejaVu Sans Mono", "Courier New", monospace'; g.fillText(seal, tx + 10, ty + 60);
    // Grime stays translucent: the number is harder to read, never unreadable.
    const sr = prng(`${key}|seal`);
    for (let k = 0; k < s.dirt * 9; k++) blotch(g, sr, tx + sr() * tw, ty + 10 + sr() * (th - 20), 8 + sr() * 14, `rgba(80,60,35,${0.08 + s.dirt * 0.14})`, 5);
    if (s.glare) {
      const sg = g.createLinearGradient(tx, ty, tx + tw, ty + th);
      sg.addColorStop(0.3, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,240,0.38)'); sg.addColorStop(0.7, 'rgba(255,255,255,0)');
      g.fillStyle = sg; g.fillRect(tx, ty, tw, th);
    }
    g.restore();
    g.strokeStyle = '#f2c230'; g.lineWidth = 1.5; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(tx + tw, ty + 10); g.lineTo(hook.x, hook.y); g.stroke(); g.setLineDash([]);
  }

  overlay(g, W, H, rnd, cam.light, L.tint, label);
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  if (cache.size > 300) cache.delete(cache.keys().next().value as string);
  return url;
}

/** Weather, light tint, vignette, scanlines and the REC caption. */
function overlay(g: CanvasRenderingContext2D, W: number, H: number, rnd: () => number, light: CamLight, tint: string | null, label: string): void {
  if (light === 'rain') {
    g.strokeStyle = 'rgba(200,215,230,0.22)'; g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i < 220; i++) { const x = rnd() * (W + 60) - 30, y = rnd() * H, l = 10 + rnd() * 18; g.moveTo(x, y); g.lineTo(x - l * 0.3, y + l); }
    g.stroke();
    // Drops on the lens: soft bright rims.
    for (let i = 0; i < 14; i++) {
      const x = rnd() * W, y = rnd() * H, r = 4 + rnd() * 12;
      const dg = g.createRadialGradient(x, y, r * 0.4, x, y, r);
      dg.addColorStop(0, 'rgba(255,255,255,0.03)'); dg.addColorStop(0.8, 'rgba(220,235,255,0.14)'); dg.addColorStop(1, 'rgba(220,235,255,0)');
      g.fillStyle = dg; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  }
  if (tint) { g.fillStyle = tint; g.fillRect(0, 0, W, H); }
  if (light === 'night' || light === 'rain') {
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.05})`; g.fillRect(rnd() * W, rnd() * H, 1, 1); } // sensor noise
  }
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
  g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, W, 24);
  g.fillStyle = '#8fd18f'; g.font = '13px "DejaVu Sans Mono", monospace'; g.textAlign = 'start';
  g.fillText(`● REC  ${label}`, 10, 17);
  const tag = { night: 'NIGHT · IR OFF', floodlit: 'FLOODLIT', dawn: 'DAWN', rain: 'RAIN' }[light];
  g.textAlign = 'right'; g.fillText(tag, W - 10, 17); g.textAlign = 'start';
}

/**
 * Pick-up visits arrive with an empty skeletal trailer: the rear camera shows the bare chassis frame,
 * its four twistlocks waiting for a box, the rear lights and the number plate.
 */
export function trailerPhoto(plate: string, label: string, light: CamLight = 'night'): string {
  const key = `trailer|${plate}|${label}|${light}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (typeof document === 'undefined') return '';
  const W = 720, H = 330;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return '';
  const rnd = prng(key);
  // The rear camera looks back out of the gate, down the approach lane the truck came in on.
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#0b0f12'); sky.addColorStop(0.45, '#141a1e'); sky.addColorStop(1, '#1d2328');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  const hz = 118, vx = W / 2 + (rnd() - 0.5) * 80; // horizon and vanishing point
  g.fillStyle = '#191e22'; g.beginPath(); g.moveTo(vx - 30, hz); g.lineTo(vx + 30, hz); g.lineTo(W + 200, H); g.lineTo(-200, H); g.fill(); // road
  g.strokeStyle = 'rgba(240,240,230,0.35)'; g.lineWidth = 3; g.setLineDash([18, 22]);
  g.beginPath(); g.moveTo(vx, hz); g.lineTo(vx + (vx - W / 2) * 0.2, H); g.stroke(); g.setLineDash([]); // lane line
  g.fillStyle = 'rgba(240,228,66,0.5)'; g.fillRect(60, 300, 8, 30); g.fillRect(W - 68, 300, 8, 30);
  // Lamp posts along the approach road, glowing.
  for (const side of [-1, 1]) for (let k = 0; k < 3; k++) {
    const d = 0.25 + k * 0.32, x = vx + side * (40 + 300 * d), y = hz - 8 - 70 * d;
    g.fillStyle = '#2a3035'; g.fillRect(x - 1, y, 2 + d * 2, hz + 40 * d - y);
    const lg = g.createRadialGradient(x, y, 0, x, y, 16 + 22 * d);
    lg.addColorStop(0, 'rgba(255,214,150,0.55)'); lg.addColorStop(1, 'rgba(255,214,150,0)');
    g.fillStyle = lg; g.beginPath(); g.arc(x, y, 16 + 22 * d, 0, Math.PI * 2); g.fill();
  }
  // Often the next truck in the queue: its headlights and amber cab markers.
  if (rnd() < 0.7) {
    const qx = vx + (rnd() - 0.5) * 30, qy = hz + 14, sp = 26;
    g.fillStyle = 'rgba(30,34,38,0.9)'; g.fillRect(qx - sp - 6, qy - 26, sp * 2 + 12, 30);
    for (const hx of [qx - sp, qx + sp]) {
      const hg = g.createRadialGradient(hx, qy, 0, hx, qy, 18);
      hg.addColorStop(0, 'rgba(255,255,245,0.95)'); hg.addColorStop(0.3, 'rgba(230,240,255,0.5)'); hg.addColorStop(1, 'rgba(230,240,255,0)');
      g.fillStyle = hg; g.beginPath(); g.arc(hx, qy, 18, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#f0b442'; for (let k = -2; k <= 2; k++) g.fillRect(qx + k * 9 - 1.5, qy - 28, 3, 3);
  }
  const cx = W / 2 + (rnd() - 0.5) * 56, top = 166 + rnd() * 14; // trucks stop in slightly different spots
  g.fillStyle = '#2b2f33'; g.fillRect(cx - 230, top, 460, 14); // rear cross-member
  g.fillStyle = '#383d42'; g.fillRect(cx - 120, top + 14, 22, 70); g.fillRect(cx + 98, top + 14, 22, 70); // main beams going away
  g.fillStyle = '#1e2124'; g.fillRect(cx - 250, top + 84, 500, 18); // bumper / underrun bar
  g.fillStyle = '#c9b458'; for (let x = cx - 250; x < cx + 250; x += 40) g.fillRect(x, top + 84, 20, 18); // hazard stripes
  // Twistlocks at the rear corners (empty: nothing on them).
  for (const x of [cx - 226, cx + 214]) { g.fillStyle = '#9aa3a8'; g.fillRect(x, top - 10, 12, 10); g.fillStyle = '#f0e442'; g.fillRect(x + 3, top - 16, 6, 6); }
  // Rear lights and number plate.
  g.fillStyle = '#b3261e'; g.fillRect(cx - 245, top + 22, 40, 16); g.fillRect(cx + 205, top + 22, 40, 16);
  g.fillStyle = '#f0b442'; g.fillRect(cx - 200, top + 22, 16, 16); g.fillRect(cx + 184, top + 22, 16, 16);
  g.fillStyle = '#f2c230'; g.fillRect(cx - 70, top + 40, 140, 34);
  g.fillStyle = '#111'; g.font = 'bold 22px "DejaVu Sans Mono", "Courier New", monospace'; g.textAlign = 'center';
  g.fillText(plate, cx, top + 65); g.textAlign = 'start';
  // Wheels.
  g.fillStyle = '#0c0e10'; for (const x of [cx - 200, cx - 150, cx + 110, cx + 160]) g.fillRect(x, top + 102, 40, 40);
  // "Empty" note burned into the camera caption area.
  g.fillStyle = 'rgba(86,180,233,0.9)'; g.font = 'bold 15px sans-serif'; g.fillText('NO CONTAINER ON CHASSIS', 16, H - 14);
  overlay(g, W, H, rnd, light, LIGHT[light].tint, label);
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  if (cache.size > 300) cache.delete(cache.keys().next().value as string);
  return url;
}
