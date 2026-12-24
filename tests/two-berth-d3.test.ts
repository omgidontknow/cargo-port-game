import { expect, test } from 'vitest';
import { Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { runChecked } from './helpers/run';

// D3: two ships at once, three cranes and one tractor fleet each; cranes handed over between berths.
const two = () => scenarioById('two-ships');
/** Send a command, step once, and return what it logged. */
const send = (sim: Sim, cmd: Parameters<Sim['dispatch']>[0]): string => {
  const n = sim.events.length;
  sim.dispatch(cmd);
  sim.step();
  return sim.events.slice(n).map((e) => e.msg).join(' / ');
};

test('each berth works its own ship with its own cranes and fleet', () => {
  const { sim, violations } = runChecked(two(), 1, { hours: 9 });
  expect(violations).toEqual([]);
  expect(sim.calls.filter((c) => c.status === 'gone').length).toBe(4);
  expect(sim.berths.map((b) => b.cranes.map((c) => c.name))).toEqual([['STS1', 'STS2', 'STS3'], ['STS4', 'STS5', 'STS6']]);
  for (const cr of sim.cranes) expect(cr.stats.moves).toBeGreaterThan(0);
});

test('only the end crane facing the other berth can go there', () => {
  const sim = new Sim(two(), 1);
  for (let i = 0; i < 3600 * 2; i++) sim.step(); // both ships working
  expect(send(sim, { type: 'DEV_HAND_CRANE', crane: 1, to: 1 })).toMatch(/only STS3.*can go to berth 2/);
  expect(send(sim, { type: 'DEV_HAND_CRANE', crane: 5, to: 0 })).toMatch(/only STS4/);
  send(sim, { type: 'DEV_HAND_CRANE', crane: 3, to: 0 });
  expect(sim.cranes[3].handTo).toBe(0);
  // Its bays nobody has touched went to its mates; it keeps at most the bay in hand.
  const left = sim.cranePositions(sim.cranes[3], sim.cranes[3].seqIdx);
  expect(left.length).toBeLessThanOrEqual(1);
});

test('a handed-over crane changes berth after its bay in hand and works the other ship', () => {
  const sc = { ...two(), handovers: [{ crane: 3, to: 0, at: 3600 }] };
  const before = runChecked(two(), 1, { hours: 9 }).sim.cranes[3].stats.moves;
  const { sim, violations } = runChecked(sc, 1, { hours: 9 });
  expect(violations).toEqual([]);
  expect(sim.cranes[3].berth).toBe(0);
  expect(sim.berths[0].cranes.map((c) => c.name)).toEqual(['STS1', 'STS2', 'STS3', 'STS4']);
  const moved = sim.events.find((e) => /STS4 boom up, moving from berth 2 to berth 1/.test(e.msg));
  expect(moved).toBeDefined();
  // After the move it worked berth 1's ships: moves on a call at berth 1 after it got there.
  const there = sim.wis.filter((w) => w.crane === 3 && w.status === 'DONE' && sim.calls[w.call].berth === 0 && w.tDone > moved!.t);
  expect(there.length).toBeGreaterThan(10);
  expect(sim.cranes[3].stats.moves).not.toBe(before);
  expect(sim.calls.filter((c) => c.status === 'gone').length).toBe(4);
});

test('calling the next berth\'s end crane hands it over; another berth\'s other cranes stay not yours', () => {
  const sim = new Sim(two(), 2);
  for (let i = 0; i < 3600 * 2; i++) sim.step();
  expect(send(sim, { type: 'CALL_CRANE', crane: 4 })).toMatch(/only STS4/);
  send(sim, { type: 'CALL_CRANE', crane: 3 });
  expect(sim.cranes[3].handTo).toBe(0);
  expect(send(sim, { type: 'FEED_FIRST', crane: 5 })).toMatch(/not yours/);
});
