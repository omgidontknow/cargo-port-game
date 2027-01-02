import { expect, test } from 'vitest';
import { Sim } from '../src/sim/sim';
import { SCENARIOS, scenarioById, Scenario } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';
import { quayOutcome, stintReport } from '../src/sim/stint';
import { GameLoop } from '../src/game/loop';
import { whatIfNow } from '../src/game/whatif';

// E4: Acts I · 7 "Gangs are short" and I · 8 "the whole quay": the shift manager's first two nights.
const toEnd = (sim: Sim, cap = 10 * 3600) => {
  while (!sim.stintEnded && sim.t < cap) { sim.step(); if (sim.tick % 1200 === 0) expect(checkInvariants(sim)).toEqual([]); }
};
const npc = (id: string): Scenario => ({ ...scenarioById(id), seat: undefined, cards: false });

test('the two shift-manager Acts follow Act I · 6, in the manager seat', () => {
  const acts = SCENARIOS.filter((s) => s.group === 'act').map((s) => s.id);
  expect(acts.slice(-5, -2)).toEqual(['quay-two', 'mgr-short', 'mgr-night']); // then Acts I · 9 and I · 10
  for (const id of ['mgr-short', 'mgr-night']) {
    const s = scenarioById(id);
    expect(s.seat).toBe('manager');
    expect(s.stint?.title).toBe('Shift manager');
  }
});

test('Act I · 7: left alone, the Halsey Point is late; the usual calls get both ships out on time, for overtime', () => {
  const alone = new Sim(scenarioById('mgr-short'), 1);
  toEnd(alone);
  expect(alone.stintEnded).toBe(true);
  const r = stintReport(alone)!;
  expect(r.dims.map((d) => d.key)).toEqual(['time', 'labour', 'service', 'calls']);
  expect(r.lines.filter((l) => /^Berth \d: MV/.test(l.label)).length).toBe(2);
  expect(r.penalties.find((p) => /late on their windows/.test(p.what))?.what).toMatch(/Halsey Point \d+ min late/);
  // Unanswered, the gang calls changed nothing: no overtime gang was called out.
  expect(alone.cards.some((k) => k.kind === 'gangShort' && k.status === 'expired')).toBe(true);
  const managed = new Sim(npc('mgr-short'), 1);
  toEnd(managed);
  const late = (s: Sim) => s.calls.reduce((a, c) => a + Math.max(0, c.tLastMove - c.deadline), 0);
  expect(late(managed)).toBeLessThan(late(alone) - 20 * 60);
  expect(managed.kpi.overtime).toBeGreaterThan(alone.kpi.overtime);
});

test('Act I · 8: a gang goes home sick at 01:30 (one short till 04:00), and the 04:00 shift is five', () => {
  const sim = new Sim(scenarioById('mgr-night'), 2);
  while (sim.t < 90 * 60 - 30) sim.step();
  expect(sim.pool!.size).toBe(4);
  while (sim.t < 91 * 60) sim.step();
  expect(sim.pool!.size).toBe(3);
  expect(sim.radio.calls.some((c) => /gone home sick/.test(c.msg))).toBe(true);
  while (sim.t < 4 * 3600 + 60) sim.step();
  expect(sim.pool!.size).toBe(5);
});

test("a crane that worked the berth's last ship can hand its bays on the next one (E4 fix)", () => {
  const sim = new Sim(npc('mgr-night'), 1);
  const grey = () => sim.calls.find((c) => c.name === 'MV Grey Plover');
  while (!(grey()?.status === 'working') && sim.t < 7 * 3600) sim.step();
  const call = grey()!;
  sim.inBerth(1, () => {
    const veteran = sim.berths[1].cranes.find((c) => c.active && c.seq.some((id) => sim.wis[id].call !== call.id));
    expect(veteran).toBeDefined();
    const untouched = call.bays.map((b) => b.pos).filter((p) => sim.cranePositions(veteran!, veteran!.seqIdx).includes(p));
    expect(untouched.some((p) => sim.movable(veteran!, p))).toBe(true);
  });
  // So a gang sent to a parked crane at berth 2 takes bays: more than one crane works her. (Run until she is done,
  // not to the stint's end: without a seat the stint follows berth 1's first ship, which can finish first, #110.)
  while (call.status === 'working' && sim.t < 10 * 3600) { sim.step(); if (sim.tick % 1200 === 0) expect(checkInvariants(sim)).toEqual([]); }
  const by = new Set(sim.wis.filter((w) => w.call === call.id && w.status === 'DONE').map((w) => w.crane));
  expect(by.size).toBeGreaterThan(1);
});

test("Act I · 7's debrief lists your gang call-out, and what if you hadn't replays the night without it", () => {
  const g = new GameLoop('mgr-short', 3);
  while (g.sim.t < 20 * 60) g.sim.step();
  g.command({ type: 'GANG_CALLOUT', target: 3 });
  toEnd(g.sim);
  const r = stintReport(g.sim)!;
  const d = r.decisions!.find((x) => x.kind === 'GANG_CALLOUT')!;
  expect(d.text).toMatch(/Called out an overtime gang for STS4/);
  expect(d.whatIf).toBe('drop');
  const w = whatIfNow('mgr-short', 3, g.log, g.sim, d.idx, 'drop');
  expect(w.late).toBeDefined();
  expect(w.late!).toBeGreaterThan(0);
  // Without the call-out: less labour paid (its 4 h minimum at ×1.5), and the ships no earlier.
  const now = quayOutcome(g.sim);
  expect(w.labour).toBeLessThan(now.labour);
  expect(w.late!).toBeGreaterThanOrEqual(now.late!);
});
