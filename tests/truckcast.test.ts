import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { truckCast, truckCastHtml, SLOT, SLOTS } from '../src/view/truckcast';

// Owner (2027-01-01), mockup M10: the In-gate card's truck forecast. Booked bars are exactly the sim's bookings in
// each half-hour; the estimate covers only what is not booked yet.
test('truck forecast: booked counts match the bookings, slots sit on the half-hours, the estimate is honest', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim; const bot = makeBot('good', 1);
  let checked = 0;
  for (let step = 0; step < 6 * 3600 * 4 && !s.stintEnded; step++) {
    bot.step(s, (c) => g.command(c)); s.step();
    if (step % (1800 * 4) !== 0) continue;
    const fc = truckCast(s)!;
    expect(fc.slots.length).toBe(SLOTS);
    expect(fc.slots[0].from).toBe(s.t);
    for (const sl of fc.slots.slice(1)) { expect(sl.from % SLOT).toBe(0); expect(sl.to - sl.from).toBe(SLOT); }
    for (const sl of fc.slots) {
      const want = s.landside!.booked.filter((p) => p.eta >= sl.from && p.eta < sl.to);
      expect(sl.drop + sl.pick).toBe(want.length);
      expect(sl.drop).toBe(want.filter((p) => p.kind === 'DROP').length);
    }
    // Bookings are made 20–90 min ahead: nothing is still to be booked in the next 20 min, everything past 90 min is.
    const tph = s.scenario.landside!.trucksPerHour;
    expect(fc.slots[0].expected).toBeLessThan(tph * (fc.slots[0].to - fc.slots[0].from) / 3600);
    expect(fc.slots[SLOTS - 1].expected).toBeCloseTo(tph * 0.5, 1);
    expect(truckCastHtml(s, (t) => String(t)).match(/class="fcb[ "]/g)?.length).toBe(SLOTS);
    checked++;
  }
  expect(checked).toBeGreaterThan(5);
});
