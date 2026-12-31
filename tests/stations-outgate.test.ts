import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { stationsHtml } from '../src/view/stations';

// Owner playtest (2026-12-31): the stations view's out-gate card read 0 "out in the last hour" after several trucks
// had left (it counted only trucks still on site; a truck that has left moves to landside.done).
test('stations view: the out-gate card counts trucks that left in the last hour', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim; const bot = makeBot('good', 1);
  const outLastHour = () => s.landside!.done.filter((k) => k.tOut > 0 && s.t - k.tOut <= 3600).length;
  while (!s.stintEnded && outLastHour() < 2) { bot.step(s, (c) => g.command(c)); s.step(); }
  const n = outLastHour();
  expect(n).toBeGreaterThanOrEqual(2);
  const html = stationsHtml(s, { digs: [], tps: [], orders: '', plan: '', legend: '', loads: '', dues: '', traces: '', yq: '', slotsBtn: '' });
  const m = /sv-out[\s\S]*?<b>(\d+)<\/b>/.exec(html);
  expect(Number(m?.[1])).toBeGreaterThanOrEqual(n);
});
