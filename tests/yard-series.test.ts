import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { stintReport } from '../src/sim/stint';

// Owner (2027-01-01): the yard Acts run a series of ships, the first ones small. The next ships' exports come in by
// truck during the shift, so a new ship only pre-stacks what the trucks have not brought (it used to add her whole
// load on top), and her start records how many of her boxes were buried.
test('yard series: a new ship tops up only the exports the trucks have not brought', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim; const bot = makeBot('good', 1);
  const mine = (id: number) => [...s.containers.values()].filter((c) => c.outCall === id && c.flow === 'EXP').length;
  expect(s.calls[0].name).toBeTruthy();
  expect(mine(1)).toBeGreaterThanOrEqual(15); // half of ship 2's 30 boxes were in the yard before the shift
  const start = mine(1);
  let before = 0;
  while (s.calls.length < 2 && s.t < 4 * 3600) { before = mine(1); bot.step(s, (c) => g.command(c)); s.step(); }
  expect(s.calls.length).toBe(2);
  expect(before).toBeGreaterThan(start); // trucks brought some during the first ship
  expect(mine(1)).toBe(Math.max(30, before));
});

test('yard series: each ship that starts work logs her buried boxes; the debrief reports them', () => {
  const g = new GameLoop('yard-halves-stint', 2); const s = g.sim; const bot = makeBot('good', 2);
  while (!s.stintEnded) { bot.step(s, (c) => g.command(c)); s.step(); }
  expect(s.seriesLog.length).toBeGreaterThanOrEqual(2);
  for (const x of s.seriesLog) expect(x.buried).toBeLessThanOrEqual(x.total);
  const r = stintReport(s)!;
  expect(r.lines.some((l) => /Ships started/.test(l.label))).toBe(true);
  expect(r.dims.some((d) => d.key === 'ready')).toBe(true);
}, 120000);
