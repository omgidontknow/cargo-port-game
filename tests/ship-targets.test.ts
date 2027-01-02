import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { stintReport, shipResults } from '../src/sim/stint';

// #116 (owner 2027-01-02): each series ship has a berth window; a good yard makes it, the sail counts in the score.
function run(id: string, bot: boolean) {
  const g = new GameLoop(id, 1); const s = g.sim; const b = makeBot('good', 1);
  for (let i = 0; i < 8 * 3600 * 4 && !s.stintEnded; i++) { if (bot) b.step(s, (c) => g.command(c)); s.step(); }
  return s;
}

test('a good yard makes every ship\'s window; the debrief scores Ships on time', () => {
  const s = run('yard-two-stint', true);
  const started = s.calls.filter((c) => c.tFirstMove >= 0);
  expect(started.length).toBeGreaterThanOrEqual(2); // two bigger ships in the 7 h stint (Feeder 300)
  for (const c of started) expect(c.deadline).toBeGreaterThan(c.tFirstMove);
  const res = shipResults(s, s.scenario.stint!.start, s.t);
  expect(res.length).toBeGreaterThanOrEqual(2);
  for (const r of res.filter((x) => !x.forecast)) expect(r.late, r.name).toBeLessThanOrEqual(0);
  const rep = stintReport(s)!;
  const sail = rep.dims.find((d) => d.key === 'sail')!;
  expect(sail).toBeDefined();
  expect(rep.lines.some((l) => l.value.includes('✓ last box'))).toBe(true);
  expect(s.calls.some((c) => c.lateWarned)).toBe(false);
});

test('must fail: nobody drives the yard, so the ship goes late, the planner calls, and the sail costs points', () => {
  const s = run('yard-two-stint', false);
  const c = s.calls[0];
  // Feeder 300: an idle yard now stalls her discharge first; YARD_RULES Y4.3 counts that as waiting for tractor.
  const st = s.quayCranes[0].stats;
  expect(st.waitTractor + st.waitYard).toBeGreaterThan(10 * 60);
  expect(c.lateWarned).toBe(true);
  const rep = stintReport(s)!;
  expect(rep.penalties.find((p) => p.what.startsWith('Ships past their window'))!.points).toBeGreaterThan(0);
});
