import { describe, expect, it } from 'vitest';
import { buildLayout, type LayoutOptions } from '../src/sim/layout';
import { COLDHARBOUR } from '../src/sim/terminal';
import { fnv1a } from '../src/sim/rng';

/**
 * Step D, D1: the terminal is built from a description. Coldharbour's must give the layout played since Phase 0,
 * exactly: these hashes were taken from the hand-built layout before the change. A deliberate change to Coldharbour's
 * geometry updates them (and retunes the Acts); anything else failing here is a bug.
 */
const geom = (o: LayoutOptions) => fnv1a(JSON.stringify(buildLayout(o, COLDHARBOUR), (k, v) => (['terminal', 'rail', 'berths', 'parts'].includes(k) ? undefined : v instanceof Set ? [...v] : v)));
const CASES: [LayoutOptions, string][] = [
  [{"zones":2,"tractors":5,"landside":false,"cranes":1}, '3bee42e7'],
  [{"zones":1,"tractors":5,"landside":false,"cranes":1}, '5d6c4c9c'],
  [{"zones":2,"tractors":6,"landside":false,"cranes":1}, '3bee42e7'],
  [{"zones":2,"tractors":1,"landside":false,"cranes":1}, '3bee42e7'],
  [{"zones":4,"tractors":12,"landside":false,"cranes":3}, 'e52bd616'],
  [{"zones":4,"tractors":10,"landside":false,"cranes":3}, 'e52bd616'],
  [{"zones":4,"tractors":10,"landside":false,"cranes":2}, '1565fca0'],
  [{"zones":2,"tractors":1,"landside":true,"cranes":1}, '563418b0'],
  [{"zones":2,"tractors":5,"landside":true,"cranes":1}, '563418b0'],
  [{"zones":4,"tractors":8,"landside":true,"cranes":2}, 'ade2966e'],
  [{"zones":4,"tractors":12,"landside":true,"cranes":3}, '668b2748'],
  [{"zones":2,"tractors":8}, '3bee42e7'],
  [{"zones":2,"tractors":6,"landside":true}, '563418b0'],
];

describe('terminal from data (D1)', () => {
  it.each(CASES)('Coldharbour %j is the layout as played', (o, h) => { expect(geom(o)).toBe(h); });
  it('rail ends and the berth come from the description', () => {
    const L = buildLayout({ zones: 4, tractors: 12, cranes: 3 });
    expect(L.rail).toEqual({ min: 20, max: 395 });
    expect(L.berths).toEqual([{ name: 'Berth 1', x: 100 }]);
  });
});
