import { describe, expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { blocks, slotHint, stintReport } from '../src/sim/stint';
import type { YardTrace } from '../src/sim/types';
import { traceText } from '../src/view/consoles';

function playShift(kind: 'good' | 'fuzz', seed: number, scenario = 'yard-stint'): GameLoop {
  const g = new GameLoop(scenario, seed);
  const bot = makeBot(kind, seed);
  const end = g.sim.scenario.stint!.start + g.sim.scenario.stint!.length;
  while (g.sim.t < end) { bot.step(g.sim, (c) => g.command(c)); g.sim.step(); }
  return g;
}

describe('Yard impact: causal traces (pillars §6)', () => {
  test('a vehicle that waits for a buried box leaves a trace naming the boxes dug off it and who put them there', () => {
    const g = playShift('good', 1);
    const mine = g.sim.traces.filter((t) => t.rs === 0 && t.t >= g.sim.scenario.stint!.start);
    expect(mine.length).toBeGreaterThan(0);
    for (const t of mine) {
      expect(t.digs.length).toBeGreaterThan(0);
      expect(t.wait).toBeGreaterThanOrEqual(0);
      for (const d of t.digs) expect(typeof d.by).toBe('string');
    }
  });

  test('boxes the player puts down are marked as theirs, with the time', () => {
    const g = playShift('good', 2);
    const start = g.sim.scenario.stint!.start;
    const yours = [...g.sim.containers.values()].filter((c) => c.yIn?.by === 'you');
    expect(yours.length).toBeGreaterThan(0);
    for (const c of yours) expect(c.yIn!.t).toBeGreaterThanOrEqual(start);
  });

  test('the trace text blames the player only for boxes they put down during the shift', () => {
    const base: YardTrace = { t: 4000, rs: 0, box: 'NWLU1000179', client: 'AN45 TXL', tp: 'TP3', forCrane: false, wait: 600, bay: 1, row: 0, digs: [{ box: 'KSTU1000283', t: 3000, by: 'you' }] };
    expect(traceText(base, 1920)).toContain('you put KSTU 100028 3 on it at 00:50');
    expect(traceText({ ...base, digs: [{ box: 'KSTU1000283', t: 1000, by: 'RS1' }] }, 1920)).toContain('already on it when your shift began');
    expect(traceText({ ...base, forCrane: true, client: 'T4' }, 1920)).toContain('(loading STS1)');
    const two = traceText({ ...base, digs: [{ box: 'KSTU1000283', t: 3000, by: 'you' }, { box: 'KSTU1000283', t: 0, by: 'before' }] }, 1920);
    expect(two).toContain('under 2 boxes ← you put 1 there (first at 00:50); 1 was already there when your shift began');
  });

  test('traces are deterministic (same seed, same traces)', () => {
    const a = playShift('fuzz', 3), b = playShift('fuzz', 3);
    expect(JSON.stringify(a.sim.traces)).toBe(JSON.stringify(b.sim.traces));
  });
});

describe('Yard impact: debrief with an overall total and per-dimension grades', () => {
  test('yard: four dimensions, scores 0-100, biggest losses longest first (at most three)', () => {
    const g = playShift('good', 1);
    const r = stintReport(g.sim)!;
    expect(r.dims.map((d) => d.key)).toEqual(['moves', 'wait', 'rehandles', 'order']);
    for (const d of r.dims) { expect(d.score).toBeGreaterThanOrEqual(0); expect(d.score).toBeLessThanOrEqual(100); }
    expect(r.losses.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < r.losses.length; i++) expect(r.losses[i - 1].wait).toBeGreaterThanOrEqual(r.losses[i].wait);
    expect(r.score).toBeGreaterThanOrEqual(0);
  });

  test('gate: four dimensions; a wrong admit lowers the security grade, not the speed grade', () => {
    const g = playShift('fuzz', 2, 'gate-stint');
    const r = stintReport(g.sim)!;
    expect(r.dims.map((d) => d.key)).toEqual(['security', 'service', 'records', 'speed']);
    const wrongAdmits = g.sim.landside!.decisions.filter((d) => d.d.by === 'player' && d.d.kind === 'wrongAdmit').length;
    if (wrongAdmits) expect(r.dims[0].score).toBeLessThan(100);
  });
});

describe('Yard impact: slot hints and blocking', () => {
  test('an export for the next ship blocks one for this ship; an import blocks an export', () => {
    const g = new GameLoop('yard-stint', 1);
    const boxes = [...g.sim.containers.values()];
    const thisShip = boxes.find((c) => c.flow === 'EXP' && c.outCall === 0)!;
    const imp = boxes.find((c) => c.flow === 'IMP')!;
    const next = { ...thisShip, outCall: 1, wclass: 'H' as const };
    expect(blocks(thisShip, next)).toBe(true);
    expect(blocks(next, { ...thisShip, wclass: 'L' })).toBe(false);
    expect(blocks(thisShip, imp)).toBe(true);
  });

  test('slot hints: an empty stack is good, a stack with a box the new one would bury is risky, a full one has no hint', () => {
    const g = new GameLoop('yard-stint', 1);
    const sim = g.sim;
    const imp = [...sim.containers.values()].find((c) => c.flow === 'IMP' && c.loc.k === 'yard')!;
    let empty: { bay: number; row: number } | null = null, risky: { bay: number; row: number } | null = null, full: { bay: number; row: number } | null = null;
    for (let bay = 0; bay < sim.yard.g.bays; bay++) for (let row = 0; row < sim.yard.g.rows; row++) {
      const st = sim.yard.stacks[bay][row];
      if (!st.length && !empty) empty = { bay, row };
      if (st.length >= sim.yard.maxTiers[row] && !full) full = { bay, row };
      if (st.length && st.length < sim.yard.maxTiers[row] && !risky && st.some((id) => sim.containers.get(id)!.flow === 'EXP')) risky = { bay, row };
    }
    if (empty) expect(slotHint(sim, imp.id, empty.bay, empty.row)).toBe('good');
    expect(risky).not.toBeNull();
    expect(slotHint(sim, imp.id, risky!.bay, risky!.row)).toBe('risky');
    if (full) expect(slotHint(sim, imp.id, full.bay, full.row)).toBeNull();
  });
});

describe('Yard console: jobs show the orders already given', () => {
  test('after ordering a drop, its job says so instead of looking like it still needs you', async () => {
    const { yardConsoleHtml, yardJobs, yardTapStack } = await import('../src/view/consoles');
    const g = new GameLoop('yard-stint', 1);
    const ui = { job: null as number | null, src: null, hint: false, plain: false, slots: false, focus: null };
    const hl = { vehicles: new Set<number>(), stacks: [], zone: null };
    const count = (h: string) => (h.match(/class="jobst/g) ?? []).length;
    // A drop nobody is on yet (no job shows a status): ordering it must add one.
    const pick = () => count(yardConsoleHtml(g.sim, ui, hl as never)) === 0 ? yardJobs(g.sim, 0).find((j) => j.kind === 'drop') : undefined;
    let job = pick();
    for (let i = 0; i < 8000 && !job; i++) { g.sim.step(); job = pick(); }
    expect(job).toBeTruthy();
    const before = count(yardConsoleHtml(g.sim, ui, hl as never));
    ui.job = job!.stand;
    const spot = g.sim.zoneSpots(0).find((s) => g.sim.yard.stacks[s.bay][s.row].length < g.sim.yard.maxTiers[s.row])!;
    const o = yardTapStack(g.sim, ui, spot)!;
    g.command({ type: 'RS_ORDER', rs: 0, order: o });
    g.sim.step();
    const html = yardConsoleHtml(g.sim, ui, hl as never);
    expect(count(html)).toBe(before + 1);
    expect(html).toMatch(/✓ RS\d has it|▶ RS\d (on it|carrying it)/);
  });
});
