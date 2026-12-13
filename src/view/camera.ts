/**
 * Gate camera stills: a rendered picture of the container's rear doors (number, ISO type code, bolt seal),
 * produced once per truck and frozen as a PNG. View-only; the sim never sees it.
 */
const cache = new Map<string, string>();

/** Small deterministic hash -> [0,1) generator so a truck's photo always looks the same. */
function prng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}

/** Real ISO 6346 layout on the doors: owner code + serial + boxed check digit, size/type code below. */
export function doorPhoto(box: string, seal: string | null, label: string, iso = '45G1'): string {
  const key = `${box}|${seal}|${label}|${iso}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (typeof document === 'undefined') return '';
  const W = 720, H = 330;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return '';
  const rnd = prng(key);
  const hue = [18, 205, 140, 0, 30][Math.floor(rnd() * 5)];
  const sat = hue === 0 ? 45 : 40;

  // Night yard background and the door frame.
  g.fillStyle = '#0d1114'; g.fillRect(0, 0, W, H);
  const x0 = 40, y0 = 18, dw = W - 80, dh = H - 36;
  const grad = g.createLinearGradient(0, y0, 0, y0 + dh);
  grad.addColorStop(0, `hsl(${hue} ${sat}% 34%)`); grad.addColorStop(1, `hsl(${hue} ${sat}% 22%)`);
  g.fillStyle = grad; g.fillRect(x0, y0, dw, dh);
  // Corrugation.
  for (let x = x0; x < x0 + dw; x += 14) {
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x, y0, 5, dh);
    g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(x + 8, y0, 3, dh);
  }
  // Door split and four locking bars.
  g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x0 + dw / 2 - 2, y0, 4, dh);
  const bars = [x0 + dw * 0.16, x0 + dw * 0.36, x0 + dw * 0.64, x0 + dw * 0.84];
  for (const bx of bars) {
    g.fillStyle = '#9aa3a8'; g.fillRect(bx - 4, y0 + 4, 8, dh - 8);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(bx + 3, y0 + 4, 2, dh - 8);
  }
  // Rust/dirt speckle.
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '60,30,10' : '0,0,0'},${0.08 + rnd() * 0.15})`;
    g.fillRect(x0 + rnd() * dw, y0 + rnd() * dh, 1 + rnd() * 3, 1 + rnd() * 3);
  }

  // Painted markings, right door (as on real boxes): "NWLU 100081 [5]" and "45G1".
  const owner = box.slice(0, 4), serial = box.slice(4, 10), cd = box.slice(10);
  const mx = x0 + dw * 0.52, my = y0 + 70;
  g.fillStyle = '#eef0ea';
  g.font = 'bold 40px "DejaVu Sans Mono", "Courier New", monospace';
  g.textBaseline = 'alphabetic';
  g.fillText(owner, mx, my);
  const ow = g.measureText(owner + ' ').width;
  g.fillText(serial, mx + ow, my);
  const sw = g.measureText(serial + ' ').width;
  g.fillText(cd, mx + ow + sw, my);
  const cw = g.measureText(cd).width;
  g.strokeStyle = '#eef0ea'; g.lineWidth = 3; g.strokeRect(mx + ow + sw - 5, my - 36, cw + 10, 44);
  g.font = 'bold 30px "DejaVu Sans Mono", "Courier New", monospace';
  g.fillText(iso, mx + ow, my + 46);

  // Bolt seal on the right-hand door's inner locking bar, with its numbered tag.
  const sx = bars[2], sy = y0 + dh * 0.62;
  g.fillStyle = '#d6dadc'; g.fillRect(sx - 14, sy - 6, 28, 12); // handle hasp
  if (seal) {
    g.fillStyle = '#f2c230'; g.beginPath(); g.arc(sx, sy + 16, 10, 0, Math.PI * 2); g.fill(); // seal head
    g.fillStyle = '#c99a10'; g.fillRect(sx - 3, sy - 22, 6, 40); // bolt
    // Tag (photographed close-up by the seal camera, inset).
    const tx = x0 + 16, ty = y0 + dh - 92, tw = 300, th = 74;
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(tx - 4, ty - 4, tw + 8, th + 8);
    g.fillStyle = '#f2c230'; g.fillRect(tx, ty, tw, th);
    g.fillStyle = '#1a1a1a'; g.font = 'bold 15px sans-serif'; g.fillText('BOLT SEAL · ISO 17712 H', tx + 10, ty + 22);
    g.font = 'bold 32px "DejaVu Sans Mono", "Courier New", monospace'; g.fillText(seal, tx + 10, ty + 60);
    g.strokeStyle = '#f2c230'; g.lineWidth = 1.5; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(tx + tw, ty + 10); g.lineTo(sx - 10, sy + 10); g.stroke(); g.setLineDash([]);
  }

  // Camera overlay: vignette, scanlines, caption.
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
  g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, W, 24);
  g.fillStyle = '#8fd18f'; g.font = '13px "DejaVu Sans Mono", monospace';
  g.fillText(`● REC  ${label}`, 10, 17);

  const url = c.toDataURL('image/png');
  cache.set(key, url);
  if (cache.size > 300) cache.delete(cache.keys().next().value as string);
  return url;
}

/**
 * Pick-up visits arrive with an empty skeletal trailer: the rear camera shows the bare chassis frame,
 * its four twistlocks waiting for a box, the rear lights and the number plate.
 */
export function trailerPhoto(plate: string, label: string): string {
  const key = `trailer|${plate}|${label}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (typeof document === 'undefined') return '';
  const W = 720, H = 330;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return '';
  const rnd = prng(key);
  // Night yard, wet tarmac, gate lane markings.
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#0b0f12'); sky.addColorStop(0.55, '#141a1e'); sky.addColorStop(1, '#1d2328');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(240,228,66,0.5)'; g.fillRect(60, 300, 8, 30); g.fillRect(W - 68, 300, 8, 30);
  // Far background: stacked boxes in the yard, out of focus.
  for (let i = 0; i < 9; i++) {
    const hue = [18, 205, 140, 30][Math.floor(rnd() * 4)];
    g.fillStyle = `hsla(${hue} 30% 22% / 0.6)`; g.fillRect(30 + i * 75, 40 + rnd() * 20, 70, 60);
  }
  // Skeletal chassis seen from behind: two main beams, rear bumper, no box.
  const cx = W / 2, top = 170;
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
  // Camera overlay.
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
  g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, W, 24);
  g.fillStyle = '#8fd18f'; g.font = '13px "DejaVu Sans Mono", monospace';
  g.fillText(`● REC  ${label}`, 10, 17);
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  if (cache.size > 300) cache.delete(cache.keys().next().value as string);
  return url;
}
