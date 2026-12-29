// Style frame for BACKLOG #6: the PixiJS renderer drawing a real sim moment. Not linked from the game.
import { createSim } from '../../src/sim/sim';
import { scenarioById } from '../../src/sim/scenarios';
import { PixiWorld, type Light } from '../../src/view/pixi/world';

const host = document.getElementById('map')!;
const pw = new PixiWorld();
await pw.init(host);
const sim = createSim(scenarioById('sb-three'), 1);
sim.run(2 * 3600 + 45 * 60);

const views: Record<string, [number, number, number, number]> = {
  berth: [80, -40, 300, 70], crane: [150, -30, 215, 42], yard: [150, 60, 330, 132], whole: [-30, -48, 470, 137],
};
function fit(r: [number, number, number, number]): void {
  const W = pw.app.screen.width, H = pw.app.screen.height;
  // Close views cover the screen (a phone crops the sides); Whole fits all of it in.
  const sx = W / (r[2] - r[0]), sy = H / (r[3] - r[1]);
  const s = r === views.whole ? Math.min(sx, sy) : Math.max(Math.min(sx, sy), Math.min(sy * 0.8, sx * 2.6));
  pw.cam = { scale: s, x: (r[0] + r[2]) / 2 - W / 2 / s, y: (r[1] + r[3]) / 2 - H / 2 / s };
}
const q = new URLSearchParams(location.search);
pw.light = (q.get('light') as Light) ?? 'dusk';
let curView = views[q.get('view') ?? 'berth'] ?? views.berth;
let fitted = false;
addEventListener('resize', () => requestAnimationFrame(() => fit(curView)));
const sel = (attr: string, v: string) => document.querySelectorAll<HTMLButtonElement>(`[data-${attr}]`).forEach((b) => b.classList.toggle('on', b.dataset[attr] === v));
sel('light', pw.light); sel('view', q.get('view') ?? 'berth');
document.querySelectorAll<HTMLButtonElement>('[data-light]').forEach((b) => b.addEventListener('click', () => { pw.light = b.dataset.light as Light; sel('light', pw.light); }));
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.addEventListener('click', () => { curView = views[b.dataset.view!]; fit(curView); sel('view', b.dataset.view!); }));
let playing = q.get('still') !== '1';
const playBtn = document.getElementById('play')!;
const syncPlay = () => { playBtn.textContent = playing ? '⏸ Pause' : '▶ Play'; };
syncPlay(); playBtn.addEventListener('click', () => { playing = !playing; syncPlay(); });

// Pan and zoom (mouse, wheel, touch).
const pts = new Map<number, { x: number; y: number }>();
host.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); host.setPointerCapture(e.pointerId); });
host.addEventListener('pointerup', (e) => pts.delete(e.pointerId));
host.addEventListener('pointercancel', (e) => pts.delete(e.pointerId));
host.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId); if (!p) return;
  if (pts.size === 1) { pw.cam.x -= (e.clientX - p.x) / pw.cam.scale; pw.cam.y -= (e.clientY - p.y) / pw.cam.scale; }
  else if (pts.size === 2) {
    const [a, b] = [...pts.values()], d0 = Math.hypot(a.x - b.x, a.y - b.y);
    p.x = e.clientX; p.y = e.clientY;
    const [c, d] = [...pts.values()], d1 = Math.hypot(c.x - d.x, c.y - d.y);
    zoomAt(d1 / d0, (c.x + d.x) / 2, (c.y + d.y) / 2); return;
  }
  p.x = e.clientX; p.y = e.clientY;
});
function zoomAt(f: number, px: number, py: number): void {
  const r = host.getBoundingClientRect(), wx = pw.cam.x + (px - r.left) / pw.cam.scale, wy = pw.cam.y + (py - r.top) / pw.cam.scale;
  pw.cam.scale = Math.min(30, Math.max(1, pw.cam.scale * f));
  pw.cam.x = wx - (px - r.left) / pw.cam.scale; pw.cam.y = wy - (py - r.top) / pw.cam.scale;
}
host.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });

let last = performance.now(), t = 0;
pw.app.ticker.add(() => {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt;
  if (!fitted && pw.app.screen.width > 300) { fit(curView); fitted = true; }
  if (playing) sim.run(dt * 5);
  pw.draw(sim, t);
});
setTimeout(() => { (window as unknown as { __frameReady: boolean }).__frameReady = true; }, 300);
