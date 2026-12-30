import { readFileSync } from 'fs';
import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { buriedDue } from '../src/sim/due';

// #112 (owner playtest): a box whose truck is at a TP was listed behind one whose truck had only just passed the gate.
// Trucks here now go nearest first: at a TP, then holding, trouble window, queuing at the gate; then first come.
const ordered = (l: ReturnType<typeof buriedDue>) => {
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1].due, b = l[i].due;
    if (a.k !== 'now' || b.k !== 'now') continue;
    expect(a.stage! <= b.stage!).toBe(true);
    if (a.stage === b.stage) expect(a.since! <= b.since!).toBe(true);
  }
};

test("#112 the owner's save: the box whose truck is at TP3 comes first", () => {
  const sv = JSON.parse(readFileSync(new URL('./fixtures/save-112-hk.json', import.meta.url), 'utf8'));
  const g = new GameLoop(sv.scenario, sv.seed); const s = g.sim;
  const cmds = [...sv.commands].sort((a: any, b: any) => a.tick - b.tick); let i = 0;
  while (s.tick < sv.tick) { while (i < cmds.length && cmds[i].tick === s.tick) g.command(cmds[i++].cmd); s.step(); }
  const l = buriedDue(s, 0);
  expect(l[0].due.label).toMatch(/at TP/);
  ordered(l);
}, 60000);

test('#112 yard-two-stint, good bot: the list stays nearest truck first', () => {
  const g = new GameLoop('yard-two-stint', 2); const s = g.sim; const bot = makeBot('good', 2);
  let n = 0;
  while (!s.stintEnded) { bot.step(s, (c) => g.command(c)); s.step(); if (s.tick % 300 === 0) { const l = buriedDue(s, 0); ordered(l); n += l.length; } }
  expect(n).toBeGreaterThan(0);
}, 120000);
