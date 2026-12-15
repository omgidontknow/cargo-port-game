import { describe, expect, it } from 'vitest';
import { ShipSim, Config, GAP_T, CRANE_GAP, L } from '../demos/crane/sim';
import { BaySim } from '../demos/crane/bay';

/** Phase 2 demo (branch preview): every setting finishes, nothing overlaps, cranes keep their gap. */
function runShip(cfg: Config, bot?: (s: ShipSim) => void): ShipSim {
  const s = new ShipSim(cfg);
  while (!s.done && s.t < 8 * 3600) {
    s.step(0.5);
    if (bot && Math.round(s.t * 2) % 20 === 0) bot(s);
    const loop = s.tractors.filter((t) => t.where === 'loop').map((t) => t.s).sort((a, b) => a - b);
    for (let i = 0; i < loop.length; i++) {
      const gap = i + 1 < loop.length ? loop[i + 1] - loop[i] : loop[0] + L - loop[i];
      if (loop.length > 1) expect(gap).toBeGreaterThanOrEqual(GAP_T - 0.01);
    }
    const lanes = s.tractors.filter((t) => t.where === 'dock').map((t) => `${t.dock!.kind}${t.dock!.id}:${t.dock!.lane}`);
    expect(new Set(lanes).size).toBe(lanes.length);
    for (let i = 1; i < s.cranes.length; i++) expect(s.cranes[i].x - s.cranes[i - 1].x).toBeGreaterThanOrEqual(CRANE_GAP - 0.01);
  }
  return s;
}

describe('crane demo: feed the ship', () => {
  for (const [bays, cranes, tractors, mode] of [[10, 3, 12, 'gang'], [7, 3, 12, 'pool'], [10, 2, 9, 'gang'], [7, 2, 15, 'pool']] as const) {
    it(`${bays} bays, ${cranes} cranes, ${tractors} tractors, ${mode}`, () => {
      const s = runShip({ bays, cranes, tractors, mode, seed: 1 });
      expect(s.done).toBe(true);
      expect(s.cranes.reduce((a, c) => a + c.moves, 0)).toBe(s.bays.reduce((a, b) => a + b.tasks.filter((t) => t.k === 'dis' || t.k === 'load').length, 0));
    });
  }
  it('by hand: a bot sending idle tractors to the long crane finishes', () => {
    const s = runShip({ bays: 10, cranes: 3, tractors: 12, mode: 'hand', seed: 1 }, (sim) => {
      for (const t of sim.tractors) if (!t.job && t.next < 0) { const c = sim.cranes.filter((x) => x.state !== 'done' && sim.jobFor(x.id)).sort((a, b) => sim.forecast(b) - sim.forecast(a))[0]; if (c) sim.order(t.id, c.id); }
    });
    expect(s.done).toBe(true);
  });
  it('gangs: moving a tractor changes its gang', () => {
    const s = new ShipSim({ bays: 10, cranes: 3, tractors: 12, mode: 'gang', seed: 1 });
    expect(s.order(0, 2)).toContain('STS3');
    expect(s.tractors[0].gang).toBe(2);
  });
});

describe('crane demo: work bay 10', () => {
  for (const pick of ['first', 'last'] as const) {
    it(`answering every call with the ${pick} option finishes`, () => {
      const b = new BaySim(1);
      while (b.phase !== 'done' && b.t < 4 * 3600) {
        b.step(0.5);
        if (b.prompt && b.promptWait > 15) { const tg = b.prompt.targets; expect(b.choose(pick === 'first' ? tg[0] : tg[tg.length - 1])).not.toBe(''); }
      }
      expect(b.phase).toBe('done');
      expect(b.decided.restow && b.decided.hatch && b.decided.late).toBeTruthy();
    });
  }
});
