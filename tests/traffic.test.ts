import { describe, expect, test } from 'vitest';
import { buildLayout } from '../src/sim/layout';
import { Traffic } from '../src/sim/traffic';
import { Rng } from '../src/sim/rng';
import { polyDist } from '../src/sim/geometry';

/** Pure traffic stress: vehicles drive to random points on the loop, dwell, repeat. Never overlap, never deadlock. */
describe('traffic reservation', () => {
  for (const seed of [1, 2, 3]) test(`random trips, seed ${seed}`, () => {
    const L = buildLayout({ zones: 2, tractors: 8 });
    const net = L.net;
    const tr = new Traffic(net, { accel: 0.8, decel: 1.5, gap: 1.5, dt: 0.5 });
    const rng = Rng.create(seed);
    const pool = net.stands.filter((s) => s.kind === 'pool');
    const N = 8;
    for (let i = 0; i < N; i++) tr.spawn(i, `V${i}`, 17.5, 2.5, 7, pool[i].link, pool[i].stopS);
    const dwell = new Array(N).fill(0);
    const laneLinks = net.links.filter((l) => l.kind === 'lane' || l.kind === 'through');
    let arrivals = 0;
    for (let tick = 0; tick < 2 * 3600 * 2; tick++) {
      for (const v of tr.vehicles) {
        if (tr.atStop(v)) {
          if (dwell[v.id] > 0) { dwell[v.id] -= 0.5; continue; }
          arrivals++;
          const link = rng.pick(laneLinks);
          const stop = Math.max(18, rng.next() * link.line.length);
          const cur = tr.currentLink(v);
          const path = net.pathTo(net.links[cur].to, link.id)!;
          tr.reroute(v, path, Math.min(stop, link.line.length));
          dwell[v.id] = rng.int(0, 60);
        }
      }
      tr.step(tick * 0.5, {});
      // invariants
      const poses = tr.vehicles.map((v) => tr.pose(v, 5));
      for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
        const d = polyDist(poses[i].spine, poses[j].spine);
        expect(d, `overlap V${i}/V${j} at tick ${tick}`).toBeGreaterThanOrEqual(2.5 + 0.2 - 1e-6);
      }
      for (const v of tr.vehicles) {
        for (const c of v.cells) if (c.s1 > v.s - v.len + 1e-6 && c.s0 < v.s - 1e-6) expect(net.cells[c.cell].owner).toBe(v.id);
        if (v.blockedBy) expect(tick * 0.5 - v.blockedSince, `${v.name} blocked ${v.blockedBy}`).toBeLessThan(15 * 60);
      }
    }
    expect(arrivals).toBeGreaterThan(N * 20);
  });
});
