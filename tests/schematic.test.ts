import { describe, expect, it } from 'vitest';
import { buildLayout } from '../src/sim/layout';
import { schematicWarp } from '../src/view/schematic';

describe('schematic squeeze', () => {
  for (const landside of [false, true]) {
    const L = buildLayout({ zones: 2, tractors: 5, landside });
    const W = schematicWarp(L);
    it(`round-trips and keeps order (${landside ? 'landside' : 'quay only'})`, () => {
      for (const n of L.net.nodes) {
        const q = W.inv(W.p(n.pos));
        expect(q.x).toBeCloseTo(n.pos.x, 6); expect(q.y).toBeCloseTo(n.pos.y, 6);
      }
      // Monotone: sorting nodes by x (or y) gives the same order before and after.
      const xs = L.net.nodes.map((n) => n.pos.x), ys = L.net.nodes.map((n) => n.pos.y);
      for (let i = 0; i < xs.length; i++) for (let j = 0; j < xs.length; j++) {
        if (xs[i] < xs[j]) expect(W.x(xs[i])).toBeLessThan(W.x(xs[j]));
        if (ys[i] < ys[j]) expect(W.y(ys[i])).toBeLessThan(W.y(ys[j]));
      }
    });
    it(`is more compact than the site plan (${landside ? 'landside' : 'quay only'})`, () => {
      const [x0, y0, x1, y1] = L.bounds;
      const a = W.p({ x: x0, y: y0 }), b = W.p({ x: x1, y: y1 });
      expect((b.x - a.x) / (x1 - x0)).toBeLessThan(0.7);
      expect((b.y - a.y) / (y1 - y0)).toBeLessThan(0.75);
    });
  }
});
