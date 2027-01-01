import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { stationsHtml } from '../src/view/stations';

// Owner playtest (2026-12-31): the stations view's out-gate card read 0 "out in the last hour" after several trucks
// had left (it counted only trucks still on site; a truck that has left moves to landside.done).
test('stations view: the out-gate card counts trucks that left in the last hour', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim; const bot = makeBot('good', 1);
  const outLastHour = () => s.landside!.done.filter((k) => k.tOut > 0 && s.t - k.tOut <= 3600).length;
  while (!s.stintEnded && outLastHour() < 2) { bot.step(s, (c) => g.command(c)); s.step(); }
  const n = outLastHour();
  expect(n).toBeGreaterThanOrEqual(2);
  const html = stationsHtml(s, { bays: s.yard.baysInZone(0), whole: false, digs: [], tps: [], orders: '', plan: '', legend: '', loads: '', dues: '', traces: '', yq: '', slotsBtn: '' });
  const m = /sv-out[\s\S]*?<b>(\d+)<\/b>/.exec(html);
  expect(Number(m?.[1])).toBeGreaterThanOrEqual(n);
});

// Owner playtest (2026-12-31): after the ship sailed the crane card still named her; it should say when the next is due.
test('stations view: the crane and ship cards do not name a ship that has sailed, and says when the next is due', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim;
  const call = s.calls[s.activeCall]!;
  const pieces = { bays: s.yard.baysInZone(0), whole: false, digs: [], tps: [], orders: '', plan: '', legend: '', loads: '', dues: '', traces: '', yq: '', slotsBtn: '' };
  expect(stationsHtml(s, pieces)).toContain(call.name);
  call.status = 'gone';
  s.berths[call.berth ?? 0].pending = { id: call.id + 1, arriveAt: s.t + 3600 };
  const html = stationsHtml(s, pieces);
  const sts = /sv-sts[\s\S]*?<\/div><\/div>/.exec(html)?.[0] ?? '';
  expect(sts).not.toContain(call.name);
  // Owner (2027-01-01): the ships have their own card: this ship (none now) and the next, with when she is due.
  const ship = /sv-ship cur[\s\S]*?sv-pool/.exec(html)?.[0] ?? '';
  expect(ship).not.toContain(call.name);
  expect(ship).toMatch(/No ship alongside[\s\S]*Next ship[\s\S]*due \d\d:\d\d/);
  expect(ship).toMatch(/her boxes in yard/);
});

test('stations view: every truck at the gate lanes is listed on the In-gate card', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim; const bot = makeBot('good', 1);
  const atGate = () => s.landside!.trucks.filter((k) => k.state === 'atGate');
  while (!atGate().length && s.t < 4 * 3600) { bot.step(s, (c) => g.command(c)); s.step(); }
  const k = atGate()[0]; expect(k).toBeTruthy();
  const html = stationsHtml(s, { bays: s.yard.baysInZone(0), whole: false, digs: [], tps: [], orders: '', plan: '', legend: '', loads: '', dues: '', traces: '', yq: '', slotsBtn: '' });
  const gate = /sv-gate[\s\S]*?sv-road/.exec(html)?.[0] ?? '';
  expect(gate).toContain(k.plate);
});

test('stations view: trucks driving in to holding and driving out are listed too', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim; const bot = makeBot('good', 1);
  const pieces = { bays: s.yard.baysInZone(0), whole: false, digs: [], tps: [], orders: '', plan: '', legend: '', loads: '', dues: '', traces: '', yq: '', slotsBtn: '' };
  let seenIn = false, seenOut = false;
  while ((!seenIn || !seenOut) && s.t < 6 * 3600) {
    bot.step(s, (c) => g.command(c)); s.step();
    const ks = s.landside!.trucks;
    const a = ks.find((k) => k.state === 'toHold'), b = ks.find((k) => k.state === 'toOutGate');
    if ((a && !seenIn) || (b && !seenOut)) {
      const html = stationsHtml(s, pieces);
      if (a && !seenIn) { expect(/sv-hold[\s\S]*?sv-trb/.exec(html)?.[0]).toContain(a.plate); seenIn = true; }
      if (b && !seenOut) { expect(/sv-out[\s\S]*$/.exec(html)?.[0]).toContain(b.plate); seenOut = true; }
    }
  }
  expect(seenIn && seenOut).toBe(true);
}, 120000);

// Owner (2027-01-01): in the Holding list, a pick-up whose box needs no digging reads "box on top".
test('stations view: a holding pick-up with its box on top says "box on top"', () => {
  const g = new GameLoop('yard-four-stint', 1); const s = g.sim; const bot = makeBot('good', 1);
  const pieces = { bays: s.yard.baysInZone(0), whole: true, digs: [], tps: [], orders: '', plan: '', legend: '', loads: '', dues: '', traces: '', yq: '', slotsBtn: '' };
  const top = (k: { box: string }) => { const c = s.containers.get(k.box); return !!c && c.loc.k === 'yard' && c.loc.tier === s.yard.stacks[c.loc.bay][c.loc.row].length - 1; };
  let seen = 0, drops = 0;
  for (let i = 0; i < 6 * 3600 * 4 && !s.stintEnded && seen < 3; i++) {
    bot.step(s, (c) => g.command(c)); s.step();
    if (i % 400) continue;
    const held = s.landside!.trucks.filter((k) => k.state === 'atHold');
    if (!held.length) continue;
    const card = /sv-hold[\s\S]*?sv-trb/.exec(stationsHtml(s, pieces))?.[0] ?? '';
    for (const k of held) {
      const row = new RegExp(`${k.plate}</span>(.*?)</div>`).exec(card)?.[1] ?? '';
      if (k.kind === 'PICK' && top(k)) { expect(row).toContain('box on top'); seen++; }
      else { expect(row).not.toContain('box on top'); if (k.kind === 'DROP') drops++; }
    }
  }
  expect(seen).toBeGreaterThan(0);
});
