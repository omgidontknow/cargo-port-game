import { describe, expect, it } from 'vitest';
import { buildLayout } from '../src/sim/layout';
import { Diagram } from '../src/view/diagram';
import { polyDist } from '../src/sim/geometry';

/** Known, documented exceptions (metres drawn minus true): short connectors where the L bends. */
const ALLOW: Record<string, number> = { 'YX.0': 12, road190: 12, through: 6.5, 'QE.1': 4.5, 'YE.0': 2, 'YX.1': 3, eastConn: 4 };

describe('schematic diagram', () => {
  for (const flow of [false, true]) for (const landside of [false, true]) for (const tractors of [5, 6]) {
    const L = buildLayout({ zones: 2, tractors, landside });
    const D = new Diagram(L, flow);
    const tag = `${flow ? 'flow' : 'L'}, ${landside ? 'landside' : 'quay only'}, ${tractors} tractors`;
    it(`draws every road at its true length (${tag})`, () => {
      let tTrue = 0, tDrawn = 0;
      for (const l of L.net.links) {
        const diff = Math.abs(D.lines[l.id].length - l.line.length);
        const allow = (flow ? undefined : ALLOW[l.name]) ?? Math.max(0.6, l.line.length * 0.02);
        expect(diff, `${l.name}: true ${l.line.length.toFixed(1)}, drawn ${D.lines[l.id].length.toFixed(1)}`).toBeLessThanOrEqual(allow);
        tTrue += l.line.length; tDrawn += D.lines[l.id].length;
      }
      expect(Math.abs(tDrawn - tTrue) / tTrue).toBeLessThan(0.01);
    });
    it(`keeps roads joined at their nodes (${tag})`, () => {
      for (const n of L.net.nodes) {
        const ends = [...n.in.map((id) => D.lines[id].pts.at(-1)!), ...n.out.map((id) => D.lines[id].pts[0])];
        for (const e of ends) { expect(Math.hypot(e.x - ends[0].x, e.y - ends[0].y), `node ${n.id}`).toBeLessThan(0.5); }
      }
    });
    it(`has no roads touching that do not touch in the sim (${tag})`, () => {
      const links = L.net.links;
      for (let i = 0; i < links.length; i++) for (let j = i + 1; j < links.length; j++) {
        const a = links[i], b = links[j];
        if (a.from === b.from || a.to === b.to || a.to === b.from || a.from === b.to) continue; // joined at a node
        const hit = (p: typeof a.line.pts, q: typeof a.line.pts) => polyDist(p, q) < 0.3;
        if (hit(a.line.pts, b.line.pts)) continue; // crosses in the sim too
        expect(hit(D.lines[a.id].pts, D.lines[b.id].pts), `${a.name} x ${b.name}`).toBe(false);
      }
    });
    if (!flow) it(`is more compact than the site plan on a tall screen (${tag})`, () => {
      const [x0, y0, x1, y1] = L.bounds, [a0, b0, a1, b1] = D.bounds;
      const fit = (w: number, h: number) => Math.min(700 / w, 850 / h);
      expect(fit(a1 - a0, b1 - b0) / fit(x1 - x0, y1 - y0)).toBeGreaterThan(1.3);
    });
    if (flow) it(`puts the yard between the ship and the gate (${tag})`, () => {
      const yard = L.net.links.filter((l) => /^yard\d+\.road$/.test(l.name)).map((l) => D.lines[l.id].pts[0].y);
      const gate = L.net.links.filter((l) => /^ingate\./.test(l.name)).map((l) => D.lines[l.id].pts[0].y);
      for (const y of yard) { expect(y).toBeGreaterThan(40); if (gate.length) expect(y).toBeLessThan(Math.min(...gate)); }
      const [x0, y0, x1, y1] = D.bounds;
      expect((x1 - x0) / (y1 - y0)).toBeGreaterThan(1.2); // made for wide screens
    });
    it(`maps taps back onto the same road (${tag})`, () => {
      for (const l of L.net.links) {
        if (l.kind === 'box') continue;
        const mid = D.onLink(l.id, l.line.length / 2).p;
        const w = D.inv(mid), truth = l.line.at(l.line.length / 2).p;
        expect(Math.hypot(w.x - truth.x, w.y - truth.y), l.name).toBeLessThan(3);
      }
    });
  }
});

describe('schematic diagram, flow turned for tall screens', () => {
  for (const landside of [false, true]) for (const cranes of [1, 3]) {
    const L = buildLayout({ zones: cranes > 1 ? 4 : 2, tractors: cranes > 1 ? 12 : 6, landside, cranes });
    const D = new Diagram(L, true, true), W = new Diagram(L, true);
    const tag = `${landside ? 'landside' : 'quay only'}, ${cranes} crane${cranes > 1 ? 's' : ''}`;
    it(`is the wide shape a quarter turn clockwise: ship on the right, gate on the left (${tag})`, () => {
      const [a0, b0, a1, b1] = D.bounds, [x0, y0, x1, y1] = W.bounds;
      expect(a1 - a0).toBeCloseTo(y1 - y0); expect(b1 - b0).toBeCloseTo(x1 - x0);
      const ship = D.p({ x: 150, y: -10 }), yard = D.p({ x: 250, y: 110 });
      expect(ship.x).toBeGreaterThan(yard.x);
      if (landside) { const gate = L.net.links.filter((l) => /^ingate\./.test(l.name)).map((l) => D.out(D.lines[l.id].pts[0]).x); for (const g of gate) expect(g).toBeLessThan(yard.x); }
    });
    it(`maps taps back onto the same road (${tag})`, () => {
      for (const l of L.net.links) {
        if (l.kind === 'box') continue;
        const mid = D.out(D.onLink(l.id, l.line.length / 2).p);
        const w = D.inv(mid), truth = l.line.at(l.line.length / 2).p;
        expect(Math.hypot(w.x - truth.x, w.y - truth.y), l.name).toBeLessThan(3);
      }
    });
  }
});
