import { describe, it, expect } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';

function run(id: string, seed: number, hours: number) {
  const s = createSim(scenarioById(id), seed);
  const end = hours * 3600;
  while (s.t < end) { s.step(); if (Math.round(s.t * 10) % 50 === 0) { const e = checkInvariants(s); if (e.length) throw new Error(e.join('; ')); } }
  return s;
}

describe('#88 two reach stackers in one zone', () => {
  for (const seed of [1, 2, 3]) it(`yard-two seed ${seed}: both work, never overlap, crane keeps moving`, () => {
    const s = run('yard-two', seed, 4);
    expect(s.rs.length).toBe(2);
    expect(s.rs[0].zone).toBe(s.rs[1].zone);
    for (const r of s.rs) expect(r.stats.takes + r.stats.gives).toBeGreaterThan(10);
    expect(s.kpi.craneMovesTotal).toBeGreaterThan(55);
    void (seed),
    0 && console.log(seed, s.rs.map((r) => `${r.name} ${r.stats.takes}+${r.stats.gives} sh${r.stats.shifts} inWay ${Math.round(r.stats.inWay ?? 0)}s`).join(' | '), 'moves', s.kpi.craneMovesTotal);
  }, 120000);
});

import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { stintReport } from '../src/sim/stint';

describe('#88 Act I · 3b, both machines yours', () => {
  it('the good bot drives both machines; the debrief counts both', () => {
    const g = new GameLoop('yard-two-stint', 1); const bot = makeBot('good', 1);
    const s = g.sim;
    while (!s.stintEnded) { bot.step(s, (c) => g.command(c)); s.step(); if (Math.round(s.t * 10) % 50 === 0) { const e = checkInvariants(s); if (e.length) throw new Error(e.join('; ')); } }
    expect(s.rs.every((r) => r.manual)).toBe(true);
    for (const r of s.rs) expect(r.stats.takes + r.stats.gives).toBeGreaterThan(3);
    const rep = stintReport(s)!;
    expect(rep.score).toBeGreaterThan(40);
    require('fs').writeFileSync('/tmp/claude-0/s/800305578207/scratchpad/rep.txt', JSON.stringify(rep.lines) + ' score ' + rep.score);
    expect(rep.lines.some((l) => l.label === 'RS2')).toBe(true);
  }, 120000);
});
