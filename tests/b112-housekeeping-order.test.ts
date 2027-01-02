import { readFileSync } from 'fs';
import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { buriedDue } from '../src/sim/due';
import { scenarioById } from '../src/sim/scenarios';

// The owner's save was made before Act I · 3b became a series of ships (2027-01-01): replay it with 3b as it was then.
function withOld3b<T>(f: () => T): T {
  const sc = scenarioById('yard-two-stint') as any, keep = { ...sc, landside: sc.landside, stint: sc.stint };
  Object.assign(sc, { tractors: 5, discharge: 48, load: 48, calls: 1, callGapMinutes: 60, yardSeries: undefined, vessel: undefined,
    landside: { trucksPerHour: 16, exportShare: 0.5, problemMix: 'normal', peaks: [{ from: 52 * 60, to: 67 * 60, mult: 3 }], bookAhead: [20, 90] },
    stint: { ...sc.stint, start: 32 * 60, length: 60 * 60, speed: 5 } });
  try { return f(); } finally { Object.assign(sc, keep); }
}

// #112 (owner playtest): a box whose truck is at a TP was listed behind one whose truck had only just passed the gate.
// Trucks here now go nearest first: at a TP, then holding, trouble window, queuing at the gate; then first come.
const ordered = (l: ReturnType<typeof buriedDue>) => {
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1].due, b = l[i].due;
    if (a.k !== 'now' || b.k !== 'now') continue;
    // A box the crane needs (no truck, so no stage) comes after the trucks here now, as due.ts sorts it.
    const sa = a.stage ?? 9, sb = b.stage ?? 9;
    expect(sa <= sb).toBe(true);
    if (sa === sb) expect((a.since ?? 0) <= (b.since ?? 0)).toBe(true);
  }
};

test("#112 the owner's save: the box whose truck is at TP3 comes first", () => {
  const sv = JSON.parse(readFileSync(new URL('./fixtures/save-112-hk.json', import.meta.url), 'utf8'));
  withOld3b(() => {
    const g = new GameLoop(sv.scenario, sv.seed); const s = g.sim;
    const cmds = [...sv.commands].sort((a: any, b: any) => a.tick - b.tick); let i = 0;
    while (s.tick < sv.tick) { while (i < cmds.length && cmds[i].tick === s.tick) g.command(cmds[i++].cmd); s.step(); }
    const l = buriedDue(s, 0);
    expect(l[0].due.label).toMatch(/at TP/);
    ordered(l);
  });
}, 60000);

test('#112 yard-two-stint, good bot: the list stays nearest truck first', () => {
  const g = new GameLoop('yard-two-stint', 2); const s = g.sim; const bot = makeBot('good', 2);
  let n = 0;
  while (!s.stintEnded) { bot.step(s, (c) => g.command(c)); s.step(); if (s.tick % 300 === 0) { const l = buriedDue(s, 0); ordered(l); n += l.length; } }
  expect(n).toBeGreaterThan(0);
}, 120000);
