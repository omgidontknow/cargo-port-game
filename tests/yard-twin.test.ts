import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { checkInvariants } from '../src/sim/invariants';
import { stintReport, shipResults } from '../src/sim/stint';

// (The safety-rule checks run with the bot; with nobody driving, nothing moving is the point.)
// Act I · 3d (owner 2027-01-02): a yard fed from two berths, ships overlapping in time, four machines in two blocks.
function run(bot: boolean) {
  const g = new GameLoop('yard-twin-stint', 1); const s = g.sim; const b = makeBot('good', 1);
  while (!s.stintEnded) { if (bot) b.step(s, (c) => g.command(c)); s.step(); if (bot && s.tick % 1200 === 0) { const e = checkInvariants(s); if (e.length) throw new Error(e.join('; ')); } }
  return s;
}

test('Act I · 3d: two berths work at once; a good yard gets every ship out in her window', () => {
  const s = run(true);
  expect(s.rs.length).toBe(4);
  expect(new Set(s.layout.net.stands.filter((x) => x.kind === 'yard').map((x) => x.zone)).size).toBe(4);
  for (const r of s.rs) expect(r.stats.takes + r.stats.gives).toBeGreaterThan(20);
  const done = s.calls.filter((c) => c.status === 'gone');
  expect(new Set(done.map((c) => c.berth))).toEqual(new Set([0, 1]));
  // Overlap: a ship at berth 2 works while one at berth 1 is still working.
  const b1 = s.calls.filter((c) => c.berth === 0 && c.tFirstMove >= 0), b2 = s.calls.filter((c) => c.berth === 1 && c.tFirstMove >= 0);
  expect(b2.some((x) => b1.some((y) => x.tFirstMove < y.tLastMove && y.tFirstMove < x.tLastMove))).toBe(true);
  for (const c of s.quayCranes) expect(c).toBeDefined();
  expect(s.cranes.every((c) => c.stats.moves > 50)).toBe(true);
  const res = shipResults(s, s.scenario.stint!.start, s.t).filter((r) => !r.forecast);
  expect(res.length).toBeGreaterThanOrEqual(4);
  for (const r of res) expect(r.late, r.name).toBeLessThanOrEqual(0);
  const rep = stintReport(s)!;
  expect(rep.dims.some((d) => d.key === 'sail')).toBe(true);
  expect(rep.score).toBeGreaterThan(30);
}, 300000);

test('must fail: nobody drives the yard, both cranes stall and the ships go late', () => {
  const s = run(false);
  const res = shipResults(s, s.scenario.stint!.start, s.t);
  expect(res.some((r) => r.late > 10 * 60)).toBe(true);
  expect(s.calls.filter((c) => c.lateWarned).length).toBeGreaterThanOrEqual(2);
}, 300000);
