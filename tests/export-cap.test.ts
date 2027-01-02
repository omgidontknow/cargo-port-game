import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';

// Owner (2027-01-02): trucks bring only the boxes booked on a ship. The next ship never has more of her exports
// here than she will load ("15 / 12" on the Stations ship card was the bug); the rest are for the ships after her.
test.each(['yard-two-stint', 'yard-four-stint'])('%s: drop-offs never exceed the next ship\'s load', (id) => {
  const g = new GameLoop(id, 1); const s = g.sim; const bot = makeBot('good', 1);
  const sc = s.scenario, loadOf = (n: number) => sc.yardSeries?.sizes?.[n]?.[1] ?? sc.load;
  let worst = 0, later = 0;
  for (let i = 0; i < 8 * 3600 * 4 && !s.stintEnded; i++) {
    bot.step(s, (c) => g.command(c)); s.step();
    if (i % 200) continue;
    const next = s.calls.length;
    const here = [...s.containers.values()].filter((c) => c.flow === 'EXP' && c.loc.k !== 'gone' && c.outCall === next).length;
    worst = Math.max(worst, here - loadOf(next));
    later = Math.max(later, [...s.containers.values()].filter((c) => c.flow === 'EXP' && c.outCall > next).length);
  }
  expect(worst).toBeLessThanOrEqual(0);
  process.stderr.write(`${id}: boxes for later ships peaked at ${later}\n`);
});
