import { expect, test } from 'vitest';
import { Sim } from '../src/sim/sim';
import { scenarioById, SCENARIOS } from '../src/sim/scenarios';
import { makeQuayBot } from '../src/game/bots';
import { stintReport } from '../src/sim/stint';
import { checkInvariants } from '../src/sim/invariants';

// D5: Act I · 6 "Two feeders": your ship at berth 1, the Halsey Point at berth 2, STS3 to borrow, the Grey Plover early.
const act = () => scenarioById('quay-two');
/** Send a command, step once, and return what it logged. */
const send = (sim: Sim, cmd: Parameters<Sim['dispatch']>[0]): string => {
  const n = sim.events.length;
  sim.dispatch(cmd);
  sim.step();
  return sim.events.slice(n).map((e) => e.msg).join(' / ');
};
/** The Act up to time t (s), the split sent by the planner's even split (the "leave it" bot), invariants checked on the way. */
function runTo(sim: Sim, t: number, each?: (s: Sim) => void): string[] {
  const bot = makeQuayBot('leave', 1);
  const errs: string[] = [];
  while (sim.t < t) {
    each?.(sim);
    bot.step(sim, (c) => sim.dispatch(c));
    sim.step();
    if (sim.tick % 600 === 0) errs.push(...checkInvariants(sim));
  }
  return errs;
}

test('Act I · 6 follows the night shift, on the two-berth quay', () => {
  const acts = SCENARIOS.filter((s) => s.group === 'act').map((s) => s.id);
  expect(acts.indexOf('quay-two')).toBe(acts.indexOf('quay-night') + 1);
  const sc = act();
  expect(sc.name).toMatch(/^Act I · 6/);
  expect(sc.terminal).toBe('coldharbour-2b');
  expect(sc.stint?.role).toBe('quay');
});

test('your split can only use your own cranes; STS3 starts at berth 2', () => {
  const sim = new Sim(act(), 1);
  sim.run(5 * 60);
  expect(sim.stintCall?.berth).toBe(0);
  expect(sim.berths.map((b) => b.cranes.map((c) => c.name))).toEqual([['STS1', 'STS2'], ['STS3', 'STS4']]);
  const groups = sim.evenGroups();
  const bad = groups.map((g) => [...g]);
  bad[2] = bad[1].splice(0, 1);
  expect(send(sim, { type: 'PLAN_SPLIT', groups: bad })).toMatch(/STS3 is at berth 2, not on this ship/);
  expect(send(sim, { type: 'PLAN_SPLIT', groups })).toMatch(/crane split sent/);
});

test('calling STS3 over: it finishes its bay, takes its tractors, and parks out of berth 2\'s way', () => {
  const sim = new Sim(act(), 1);
  runTo(sim, 30 * 60);
  send(sim, { type: 'CALL_CRANE', crane: 2 });
  expect(sim.cranes[2].handTo).toBe(0);
  const errs = runTo(sim, 100 * 60);
  expect(errs).toEqual([]);
  const c3 = sim.cranes[2];
  expect(c3.berth).toBe(0);
  // Its share of berth 2's six tractors went with it (each after its trip in hand); berth 2 keeps the rest.
  expect(sim.tractors.filter((t) => t.berth === 1 && !(t.follow !== undefined && t.follow >= 0)).length).toBe(3);
  expect(sim.events.some((e) => /go with STS3 to berth 1/.test(e.msg))).toBe(true);
  // With no bays yet it waits on its side of the line between the berths, not inside the Halsey Point's stretch.
  expect(c3.x).toBeLessThanOrEqual((sim.berths[0].berthX + sim.berths[1].berthX) / 2 + 30);
  expect(c3.seqIdx).toBe(0);
});

test('a bay given to STS3 after it parks is worked in order (the parking drive is no job done)', () => {
  const sim = new Sim(act(), 2);
  runTo(sim, 30 * 60);
  send(sim, { type: 'CALL_CRANE', crane: 2 });
  let given = false;
  const errs = runTo(sim, 150 * 60, (s) => {
    const c3 = s.cranes[2];
    if (given || c3.berth !== 0 || c3.handTo === 0) return;
    const c2 = s.cranes[1];
    const ps = s.cranePositions(c2, c2.seqIdx).filter((p) => s.movable(c2, p));
    if (ps.length > 1) { s.dispatch({ type: 'MOVE_POS', pos: Math.max(...ps), crane: 2 }); given = true; }
  });
  expect(errs).toEqual([]);
  const c3 = sim.cranes[2];
  expect(given).toBe(true);
  // Every job before its place in the queue is done (regression: it skipped one, and three tractors jammed behind it).
  for (const id of c3.seq.slice(0, c3.seqIdx)) expect(sim.wis[id].status).toBe('DONE');
  expect(c3.stats.moves).toBeGreaterThan(15);
});

test('the Grey Plover comes in early: a call with both ships\' outlook, and sending a crane hands it over', () => {
  const sim = new Sim(act(), 1);
  runTo(sim, 111 * 60);
  const card = sim.cards.find((c) => c.kind === 'earlyShip');
  expect(card, 'the early-ship call').toBeDefined();
  expect(card!.title).toMatch(/MV Grey Plover is in \d+ min early for berth 2/);
  expect(sim.anchorage.some((a) => a.visit.name === 'MV Grey Plover')).toBe(true);
  expect(card!.def).toBe('keep');
  const opts = Object.fromEntries(card!.options.map((o) => [o.id, o]));
  expect(opts.send.label).toMatch(/Send STS2 back to berth 2/);
  // Both answers forecast your ship, and estimate the other berth's ships.
  expect(opts.send.finish).not.toBeNull();
  expect(opts.keep.finish).not.toBeNull();
  expect(opts.send.finish!).toBeGreaterThan(opts.keep.finish!);
  expect(opts.send.theirs).toMatch(/Berth 2, 3 cranes: Halsey Point done ~\d\d:\d\d · Grey Plover starts/);
  expect(opts.keep.theirs).toMatch(/Berth 2, 2 cranes:/);
  send(sim, { type: 'ANSWER_CARD', id: card!.id, option: 'send' });
  expect(sim.cranes[1].handTo).toBe(1);
});

test('a bay is not given to a crane already leaving for the other berth', () => {
  const sim = new Sim(act(), 1);
  runTo(sim, 60 * 60);
  send(sim, { type: 'DEV_HAND_CRANE', crane: 1, to: 1 });
  expect(sim.cranes[1].handTo).toBe(1);
  const p = sim.cranePositions(sim.cranes[0], sim.cranes[0].seqIdx).filter((x) => sim.movable(sim.cranes[0], x));
  expect(p.length).toBeGreaterThan(0);
  expect(sim.canMovePos(p[p.length - 1], 1)).toMatch(/STS2 is going to berth 2/);
});

test('the debrief scores the other berth on her ship\'s window', { timeout: 120_000 }, () => {
  const sim = new Sim(act(), 1);
  const bot = makeQuayBot('leave', 1);
  while (!sim.stintEnded && sim.t < 8 * 3600) { bot.step(sim, (c) => sim.dispatch(c)); sim.step(); }
  expect(sim.stintEnded).toBe(true);
  const r = stintReport(sim)!;
  expect(r.dims.map((d) => d.key)).toContain('theirs');
  const halsey = r.lines.find((l) => l.label === 'Berth 2: MV Halsey Point');
  expect(halsey?.value).toMatch(/last box \d\d:\d\d.*window 03:00/);
  const grey = r.lines.find((l) => l.label === 'Berth 2: MV Grey Plover');
  expect(grey?.note).toMatch(/waited \d+ min at anchor \(in \d+ min early\)/);
});

test('one-berth Acts have no other-berth score', () => {
  const sim = new Sim(scenarioById('quay-feeder'), 1);
  const bot = makeQuayBot('leave', 1);
  sim.run(5 * 60);
  for (let i = 0; i < 600; i++) { bot.step(sim, (c) => sim.dispatch(c)); sim.step(); }
  expect(stintReport(sim)!.dims.map((d) => d.key)).not.toContain('theirs');
});

test('the ships don\'t arrive together: the Halsey Point is already alongside and working while you plan (owner)', () => {
  const sim = new Sim(act(), 1);
  sim.step();
  const [mine, halsey] = sim.calls;
  expect(mine.status).toBe('approaching');
  expect(halsey.status).toBe('working');
  expect(halsey.tAllFast).toBeLessThan(0);
  // She keeps working while your split is unsent (the clock-waits-while-you-plan rule is berth 1's only).
  sim.run(20 * 60);
  expect(sim.splitSent).toBe(false);
  expect(halsey.moves).toBeGreaterThan(0);
  expect(checkInvariants(sim)).toEqual([]);
});
