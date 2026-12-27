import { expect, test } from 'vitest';
import { Sim } from '../src/sim/sim';
import { scenarioById, Scenario } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';
import { holds } from '../src/sim/quay/gangs';
import { MGR_EXPIRES } from '../src/sim/quay/manager';

// E2: the shift manager. Two ships, six cranes; STS3 (berth 1) and STS6 (berth 2) parked, four gangs.
const short = (over: Partial<Scenario> = {}): Scenario => ({ ...scenarioById('two-ships'), gangs: [4], parked: [2, 5], ...over });
const seat = (over: Partial<Scenario> = {}) => short({ seat: 'manager', cards: true, ...over });
const send = (sim: Sim, cmd: Parameters<Sim['dispatch']>[0]): string => {
  const n = sim.events.length, r = sim.lastReject; sim.dispatch(cmd); sim.step();
  return sim.lastReject !== r ? `REJECT ${sim.lastReject!.msg}` : sim.events.slice(n).map((e) => e.msg).join(' | ');
};
const working = (sim: Sim) => { while (sim.calls.filter((c) => c.status === 'working').length < 2) sim.step(); };
const runTo = (sim: Sim, t: number) => { while (sim.t < t) { sim.step(); if (sim.tick % 600 === 0) expect(checkInvariants(sim)).toEqual([]); } };

test("manager's seat: a berth's own commands need you stepped in there; step in, then hand back", () => {
  const sim = new Sim(seat(), 1);
  working(sim);
  expect(send(sim, { type: 'SPLIT_AUTO', berth: 1 })).toMatch(/REJECT step in at berth 2 first/);
  expect(send(sim, { type: 'MOVE_POS', pos: 0, crane: 0 })).toMatch(/REJECT step in at berth 1 first/);
  expect(send(sim, { type: 'STEP_IN', berth: 1 })).toMatch(/stepping in at berth 2/);
  expect(sim.yours(1)).toBe(true);
  expect(sim.inBerth(1, () => sim.cardsOn)).toBe(true);
  expect(sim.inBerth(0, () => sim.cardsOn)).toBe(false);
  expect(send(sim, { type: 'STEP_IN', berth: 1 })).toMatch(/REJECT you're already/);
  expect(send(sim, { type: 'HAND_BACK', berth: 1 })).toMatch(/handed back/);
  expect(sim.yours(1)).toBe(false);
  expect(send(sim, { type: 'HAND_BACK', berth: 1 })).toMatch(/REJECT you're not at/);
});

test('handing back: the supervisor answers that berth\'s open calls and takes the split again', () => {
  const sim = new Sim(seat({ steppedIn: [0] }), 1);
  working(sim);
  sim.inBerth(0, () => { sim.splitOverride = true; });
  send(sim, { type: 'HAND_BACK', berth: 0 });
  expect(sim.inBerth(0, () => sim.splitOverride)).toBe(false);
  expect(sim.cards.filter((k) => k.berth === 0 && k.status === 'open')).toEqual([]);
});

test('the manager hands an end crane to the other berth; only the end crane can go', () => {
  const sim = new Sim(seat({ gangs: [6], parked: [] }), 1);
  working(sim);
  expect(send(sim, { type: 'HAND_CRANE', crane: 1, to: 1 })).toMatch(/REJECT only STS3/);
  expect(send(sim, { type: 'HAND_CRANE', crane: 2, to: 1 })).toMatch(/STS3 to berth 2/);
  runTo(sim, sim.t + 90 * 60);
  expect(sim.cranes[2].berth).toBe(1);
});

test('lending tractors: they join the other fleet once their trip is done; a working berth keeps one a crane', () => {
  const sim = new Sim(seat({ gangs: [6], parked: [] }), 1);
  working(sim);
  const fleet = (b: number) => sim.tractors.filter((t) => t.berth === b).length;
  const a = fleet(0), b = fleet(1);
  expect(send(sim, { type: 'LEND_TRACTORS', from: 0, to: 1, n: 2 })).toMatch(/lent to berth 2/);
  runTo(sim, sim.t + 20 * 60);
  expect(fleet(0)).toBe(a - 2);
  expect(fleet(1)).toBe(b + 2);
  expect(send(sim, { type: 'LEND_TRACTORS', from: 0, to: 1, n: 99 })).not.toMatch(/REJECT/);
  runTo(sim, sim.t + 20 * 60);
  expect(fleet(0)).toBe(sim.berths[0].cranes.filter((c) => c.active).length);
});

test('the manager NPC (controller seat): free gangs go to work, and a ship late for her window gets help', { timeout: 120_000 }, () => {
  // Five gangs, STS3 and STS6 parked: one gang free from the start.
  const sim = new Sim(short({ gangs: [5] }), 1);
  working(sim);
  runTo(sim, sim.t + 15 * 60);
  expect(sim.cranes.filter(holds).length).toBe(5);
  expect(sim.events.some((e) => /Shift manager: a free gang to STS[36]/.test(e.msg))).toBe(true);
  runTo(sim, 9 * 3600);
});

test("manager's seat: a gang call comes to you with previews on both ships; unanswered, nothing changes", { timeout: 120_000 }, () => {
  const sim = new Sim(seat({ gangs: [5] }), 1);
  working(sim);
  while (!sim.cards.some((k) => k.kind === 'gangShort') && sim.t < 4 * 3600) sim.step();
  const k = sim.cards.find((c) => c.kind === 'gangShort')!;
  if (!k) throw new Error("no gang call with a move came up");
  expect(k.options.map((o) => o.id)).toContain('leave');
  expect(k.def).toBe('leave');
  expect(k.options.find((o) => o.id === 'free')?.detail).toMatch(/^the usual call/);
  expect(k.options.every((o) => o.finish === null || Number.isFinite(o.finish))).toBe(true);
  const moves = k.options.filter((o) => o.id.startsWith('move:'));
  for (const o of moves) expect(o.theirs ?? '').toMatch(/berth|no ship/);
  // Unanswered (owner: your call, not the computer's): nothing changes when it lapses.
  const held = sim.cranes.filter(holds).length;
  runTo(sim, k.t + MGR_EXPIRES + 60);
  expect(k.status).toBe('expired');
  expect(sim.cranes.filter(holds).length).toBe(held);
});

test("manager's seat: answering a call with a gang move moves that gang", { timeout: 120_000 }, () => {
  const sim = new Sim(seat({ gangs: [4] }), 2);
  working(sim);
  let k = sim.cards.find((c) => c.kind === 'gangShort');
  while (!k && sim.t < 6 * 3600) { sim.step(); k = sim.cards.find((c) => c.kind === 'gangShort' && c.options.some((o) => o.id.startsWith('move:'))); }
  if (!k) throw new Error("no gang call with a move came up");
  const o = k.options.find((x) => x.id.startsWith('move:'))!;
  const from = Number(o.id.split(':')[1]);
  const log = send(sim, { type: 'ANSWER_CARD', id: k.id, option: o.id });
  expect(log).toMatch(new RegExp(`${sim.cranes[from].name}'s gang to STS`));
  expect(sim.cranes[from].gangTo).toBeGreaterThanOrEqual(0);
});

test('every invariant holds with the NPC moving gangs over a long night (two seeds)', { timeout: 300_000 }, () => {
  for (const seed of [3, 4]) { const sim = new Sim(short(), seed); runTo(sim, 9 * 3600); }
});
