import { expect, test } from 'vitest';
import { Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { lanesHtml } from '../src/view/lanes';
import { anchorageHtml, scheduleHtml, scheduleWanted, shipTitle } from '../src/view/schedule';
import { craneStatus, shipsNow } from '../src/view/cranes';

// D4: the berth schedule strip, the anchorage chip, both berths' ships, your lanes and theirs.
const at = (id: string, min: number, seed = 1) => { const s = new Sim(scenarioById(id), seed); while (s.t < min * 60) s.step(); return s; };

test('berth schedule: a row per berth, the ships at work and the ones expected; no table', () => {
  const s = at('two-ships', 95);
  expect(scheduleWanted(s)).toBe(true);
  const h = scheduleHtml(s);
  expect(h.match(/class="sch-row"/g)?.length).toBe(2);
  for (const n of ['Ardent Tern', 'Halsey Point', 'Saltholm Trader', 'Grey Plover']) expect(h).toContain(n);
  expect(h).toContain('sch-bar work');
  expect(h).toContain('sch-bar exp');
  expect(h).not.toContain('<table');
  expect(scheduleWanted(at('quay-feeder', 1))).toBe(false); // one berth, no schedule: no strip
});

test('anchorage chip: a ship waiting off the port for a busy berth, and the next due by her published ETA', () => {
  const s = new Sim(scenarioById('schedule'), 1);
  let seen = '';
  while (s.t < 6 * 3600 && !seen) { s.step(); if (s.anchorage.length) seen = anchorageHtml(s); }
  expect(seen).toMatch(/At anchor \(1\)/);
  expect(seen).toMatch(/for berth 1, \d+ min/);
  const before = anchorageHtml(new Sim(scenarioById('schedule'), 1));
  expect(before).toMatch(/next due: MV Ardent Tern, ETA 00:00/);
});

test('both berths\' ships are drawn, each titled with her window', () => {
  const s = at('two-ships', 95);
  const ships = shipsNow(s);
  expect(ships.map((c) => c.berth).sort()).toEqual([0, 1]);
  expect(shipTitle(ships[0])).toMatch(/window till \d\d:\d\d/);
});

test('your lanes show your berth\'s cranes and the next berth\'s end crane to call over; theirs are read only', () => {
  const s = at('sb-two', 95);
  const mine = lanesHtml(s, { open: true, sel: null, drag: null });
  expect(mine).toContain('quay.callCrane:3'); // Call STS4 over
  // BACKLOG #79: a lane to plan its bays here, empty till you do (its bays at berth 2 aren't shown on yours).
  const inc = mine.slice(mine.indexOf('lane other inc'));
  expect(inc).toContain('data-crane="3"');
  expect(inc.slice(0, inc.indexOf('lhint'))).not.toContain('class="chip');
  const theirs = s.inBerth(1, () => lanesHtml(s, { watch: true, open: true, sel: null, drag: null, title: 'Berth 2' }));
  expect(theirs).toContain('data-crane="3"');
  expect(theirs).not.toContain('data-action');
});

test('a crane handed over says where it goes next', () => {
  const s = at('two-ships', 95);
  s.dispatch({ type: 'DEV_HAND_CRANE', crane: 3, to: 0 });
  s.step();
  expect(craneStatus(s, s.cranes[3]).text).toMatch(/berth 1/);
});

test('waiting at TPs is a number on the eight-zone yard (was NaN)', () => {
  const s = at('two-ships', 95);
  expect(s.kpi.tpWait.length).toBe(s.yard.g.zones.length);
  expect(s.kpi.tpWait.every(Number.isFinite)).toBe(true);
});
