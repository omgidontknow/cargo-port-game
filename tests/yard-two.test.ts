import { describe, it, expect } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';

function run(id: string, seed: number, hours: number) {
  const s = createSim(scenarioById(id), seed);
  const end = hours * 3600;
  while (s.t < end) { s.step(); if (Math.round(s.t * 10) % 50 === 0) { const e = checkInvariants(s); if (e.length) throw new Error(e.join('; ')); } }
  return s;
}

describe('#88 two reach stackers in one zone', () => {
  for (const seed of [1, 2, 3]) it(`yard-two seed ${seed}: both work, never overlap, crane keeps moving`, () => {
    const s = run('yard-two', seed, 4);
    expect(s.rs.length).toBe(2);
    expect(s.rs[0].zone).toBe(s.rs[1].zone);
    for (const r of s.rs) expect(r.stats.takes + r.stats.gives).toBeGreaterThan(10);
    expect(s.kpi.craneMovesTotal).toBeGreaterThan(55);
    void (seed),
    0 && console.log(seed, s.rs.map((r) => `${r.name} ${r.stats.takes}+${r.stats.gives} sh${r.stats.shifts} inWay ${Math.round(r.stats.inWay ?? 0)}s`).join(' | '), 'moves', s.kpi.craneMovesTotal);
  }, 120000);
});

import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { stintReport } from '../src/sim/stint';

describe('#88 Act I · 3b, both machines yours', () => {
  it('the good bot drives both machines; the debrief counts both', () => {
    const g = new GameLoop('yard-two-stint', 1); const bot = makeBot('good', 1);
    const s = g.sim;
    while (!s.stintEnded) { bot.step(s, (c) => g.command(c)); s.step(); if (Math.round(s.t * 10) % 50 === 0) { const e = checkInvariants(s); if (e.length) throw new Error(e.join('; ')); } }
    expect(s.rs.every((r) => r.manual)).toBe(true);
    for (const r of s.rs) expect(r.stats.takes + r.stats.gives).toBeGreaterThan(3);
    const rep = stintReport(s)!;
    expect(rep.score).toBeGreaterThan(40);
    expect(rep.lines.some((l) => l.label === 'RS2')).toBe(true);
  }, 120000);
});

describe('Act I · 3c, four machines yours: one TP each, or in pairs', () => {
  for (const [id, zones, tps] of [
    ['yard-four-stint', [0, 1, 2, 3], [['TP4'], ['TP3'], ['TP2'], ['TP1']]],
    ['yard-halves-stint', [0, 0, 1, 1], [['TP3', 'TP4'], ['TP1', 'TP2']]],
  ] as const) it(`${id}: the good bot drives all four in their own bays; the debrief counts every machine`, () => {
    const g = new GameLoop(id, 1); const bot = makeBot('good', 1);
    const s = g.sim;
    expect(s.rs.map((r) => r.zone)).toEqual(zones);
    const tpsOf = (z: number) => s.layout.net.stands.filter((st) => st.kind === 'yard' && st.zone === z).map((st) => st.name).sort();
    expect([...new Set(zones)].map(tpsOf)).toEqual(tps); // as the brief says
    expect(s.scenario.stint?.variants?.map((v) => v.id)).toEqual(['yard-four-stint', 'yard-halves-stint']);
    while (!s.stintEnded) { bot.step(s, (c) => g.command(c)); s.step(); if (Math.round(s.t * 10) % 50 === 0) { const e = checkInvariants(s); if (e.length) throw new Error(e.join('; ')); } }
    expect(s.rs.every((r) => r.manual)).toBe(true);
    for (const r of s.rs) expect(r.stats.takes + r.stats.gives).toBeGreaterThan(3);
    const rep = stintReport(s)!;
    // Feeder 300 (2027-01-02): bigger loads bury more next-ship boxes for the bot (Ready 10-40), so its score fell from 40+ to 31-39.
    expect(rep.score).toBeGreaterThan(25);
    for (const r of s.rs) expect(rep.lines.some((l) => l.label === r.name)).toBe(true);
  }, 180000);
});

describe('#87 RS_PLACE: drag an order to a new place, or to the other machine', () => {
  const shift = (b1: number, b2: number) => ({ k: 'shift' as const, from: { bay: b1, row: 0 }, to: { bay: b2, row: 1 } });
  it('reorders within a queue, and hands an order to the other machine in a shared zone (3b)', () => {
    const g = new GameLoop('yard-two-stint', 1); const s = g.sim;
    while (!s.stintActive) s.step();
    const [a, b] = s.rs;
    for (const o of [shift(1, 2), shift(3, 4), shift(5, 6)]) a.orders.push(o);
    const [o0, o1, o2] = a.orders;
    g.command({ type: 'RS_PLACE', rs: 0, index: 2, to: 0, at: 0 }); s.step();
    expect(a.orders).toEqual([o2, o0, o1]);
    g.command({ type: 'RS_PLACE', rs: 0, index: 1, to: 1, at: 0 }); s.step();
    expect(a.orders).toEqual([o2, o1]);
    expect(b.orders[0]).toBe(o0);
  });
  it('refuses an order the other machine cannot do: its own half of the block (3c)', () => {
    const g = new GameLoop('yard-halves-stint', 1); const s = g.sim;
    while (!s.stintActive) s.step();
    const [a, , b] = s.rs;
    a.orders.push(shift(1, 2));
    const nb = b.orders.length;
    g.command({ type: 'RS_PLACE', rs: 0, index: 0, to: 2, at: 0 }); s.step();
    expect(a.orders.length + (a.current ? 1 : 0)).toBe(1); // still its own (it may have started it)
    expect(b.orders.length).toBe(nb);
    expect(s.lastReject?.msg).toMatch(/outside RS3's bays/);
  });
});

describe('#96, #97 both machines in one zone: plan, housekeeping and queue buttons know both', () => {
  it('the other machine\'s queued move shows as planned (marked), and its queue has its own buttons', async () => {
    const { yardConsoleHtml } = await import('../src/view/consoles');
    const g = new GameLoop('yard-two-stint', 1); const s = g.sim;
    while (!s.stintActive) s.step();
    for (const m of s.rs) m.manual = true; // as once the player takes the stint
    const b = s.rs[1], bays = s.yard.baysInZone(b.zone);
    const from = bays.find((x) => s.yard.stacks[x][0].length > 0)!;
    const to = bays.find((x) => x !== from && s.yard.stacks[x][2].length < s.yard.maxTiers[2] - 1)!;
    b.orders.push({ k: 'shift', from: { bay: from, row: 0 }, to: { bay: to, row: 2 } });
    const ui = { rs: 0, job: null, src: null, plain: false, slots: false, focus: null, qsel: null };
    const html = yardConsoleHtml(s, ui as never, {} as never);
    expect(html).toMatch(/class="b plan /); // owner 2026-12-30: planned looks the same whichever machine plans it
    expect(html).not.toMatch(/class="b plan[^"]*\both\b/);
    expect(html).toContain(`data-action="yard.cancel:1_${b.orders.length - 1}"`);
    expect(html).not.toContain('heavy loads first');
    expect(html).not.toContain('a queued move lands it here');
  });
});

describe('#102, #95 who has a TP job reads the same whichever machine is selected', () => {
  it('every job tag is identical for RS1 and RS2 selected', async () => {
    const { yardConsoleHtml } = await import('../src/view/consoles');
    const g = new GameLoop('yard-two-stint', 1); const bot = makeBot('good', 1); const s = g.sim;
    const tags = (rs: number): string => {
      const html = yardConsoleHtml(s, { rs, job: null, src: null, plain: false, slots: false, focus: null, qsel: null } as never, { vehicles: new Set(), stacks: [], zone: null } as never);
      return [...html.matchAll(/<b class="jtp">([^<]+)<\/b>[\s\S]*?<span class="jg">([\s\S]*?)<\/span><\/div>/g)].map((m) => `${m[1]}:${m[2].replace(/<[^>]+>/g, '')}`).join(' | ');
    };
    let compared = 0, onIt = 0, has = 0;
    for (let i = 0; i < 40000 && !s.stintEnded; i++) {
      bot.step(s, (c) => g.command(c)); s.step();
      if (!s.stintActive || i % 25) continue;
      const a = tags(0), b = tags(1);
      expect(a).toBe(b);
      compared++;
      if (/has it/.test(a)) has++;
      if (/on it/.test(a)) onIt++;
    }
    expect(compared).toBeGreaterThan(100);
    expect(onIt + has).toBeGreaterThan(20); // tags were shown and compared, not only empty rows
  }, 180000);
});

describe('#108 planned exports say this ship or next ship', () => {
  it('a queued move of a next-ship export shows striped; a this-ship export plain', async () => {
    const { yardConsoleHtml } = await import('../src/view/consoles');
    const g = new GameLoop('yard-two-stint', 1); const s = g.sim;
    while (!s.stintActive) s.step();
    const r = s.rs[1], bays = s.yard.baysInZone(r.zone);
    const ship = s.calls.find((c) => c.status !== 'gone');
    const top = (bay: number, row: number) => { const st = s.yard.stacks[bay][row]; return st.length ? s.containers.get(st[st.length - 1]) : undefined; };
    // Run on (the machines on auto) until an export for the next ship is on top somewhere: since #110 the first
    // export trucks reach the yard after the stint starts.
    const hasNx = () => bays.some((b) => [0, 1, 2].some((w) => { const c = top(b, w); return !!c && c.flow !== 'IMP' && c.outCall !== ship?.id; }));
    const t0 = s.t;
    while (!hasNx() && s.t < t0 + 3 * 3600) s.step();
    for (const m of s.rs) m.manual = true;
    const ui = { rs: 0, job: null, src: null, plain: false, slots: false, focus: null, qsel: null };
    const seen = { nx: false, ts: false };
    for (const want of ['nx', 'ts'] as const) {
      let from = -1, row = -1;
      for (const b of bays) for (let w = 0; w < s.yard.g.rows; w++) {
        const c = top(b, w);
        if (from < 0 && c && c.flow !== 'IMP' && ((c.outCall === ship?.id) === (want === 'ts'))) { from = b; row = w; }
      }
      if (from < 0) continue;
      const to = bays.find((x) => x !== from && s.yard.stacks[x][2].length < s.yard.maxTiers[2] - 1)!;
      r.orders.length = 0;
      r.orders.push({ k: 'shift', from: { bay: from, row }, to: { bay: to, row: 2 } });
      const html = yardConsoleHtml(s, ui as never, {} as never);
      if (want === 'nx') expect(html).toMatch(/class="b plan exp nx /);
      else expect(html).toMatch(/class="b plan exp (?!nx)/);
      expect(html).toContain(want === 'nx' ? '(export, later ship): planned' : '(export, this ship): planned');
      seen[want] = true;
    }
    expect(seen.nx && seen.ts).toBe(true);
  });
  it('#113 hovering a queued order shows its whole text', async () => {
    const { yardConsoleHtml } = await import('../src/view/consoles');
    const g = new GameLoop('yard-two-stint', 1); const s = g.sim;
    while (!s.stintActive) s.step();
    for (const m of s.rs) m.manual = true;
    const r = s.rs[0];
    r.orders.push({ k: 'shift', from: { bay: 0, row: 0 }, to: { bay: 3, row: 2 } }, { k: 'shift', from: { bay: 1, row: 0 }, to: { bay: 4, row: 2 } });
    const html = yardConsoleHtml(s, { rs: 0, job: null, src: null, plain: false, slots: false, focus: null, qsel: null } as never, {} as never);
    expect(html).toMatch(/title="2\. rehandle A-02-1 → A-05-3[^"]*"/);
  });
});
