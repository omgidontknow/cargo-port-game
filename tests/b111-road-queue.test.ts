import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';

// #111 (owner playtest): "n on the public road" counts trucks waiting there, not ones still driving in, and the
// marker stays at one spot on the road instead of riding on a truck.
test('#111 the public-road count leaves out trucks driving in, and its marker does not move', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim, land = s.layout.land!;
  const stopped = new Set<number>(); let sawDriving = 0, sawCount = 0; let at: { x: number; y: number } | null = null;
  while (s.t < 3 * 3600) {
    s.step();
    const road = s.landside!.trucks.filter((k) => k.state === 'toGateLine' && k.veh && s.traffic.currentLink(k.veh) === land.spawnLink);
    for (const k of road) if (k.veh!.v < 0.3) stopped.add(k.id);
    if (s.tick % 100) continue;
    const outside = s.landside!.trucks.filter((k) => k.state === 'outside').length;
    const waiting = road.filter((k) => stopped.has(k.id)).length, driving = road.length - waiting;
    const sig = s.radio.signals().find((x) => x.kind === 'outside');
    const n = sig ? parseInt(sig.text, 10) : 0;
    expect(n).toBe(outside + waiting);
    if (driving > 0) sawDriving++;
    if (sig) { sawCount++; expect(sig.veh).toBeUndefined(); if (at) expect(sig.p).toEqual(at); at = sig.p; }
  }
  expect(sawDriving).toBeGreaterThan(0);
  expect(sawCount).toBeGreaterThan(0);
}, 120000);
