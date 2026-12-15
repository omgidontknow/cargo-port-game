import { describe, expect, it } from 'vitest';
import { BaySim, TARGET, type Target } from '../demos/bay/sim';

type Pol = { restow: 'cell' | 'apron'; hatch: 'apron' | 'bay12'; late: 'wait' | 'load'; dual: boolean };
function play(seed: number, p: Pol, check?: (s: BaySim) => void): BaySim {
  const s = new BaySim(seed);
  if (p.dual) s.command({ c: 'dual', on: true });
  for (let k = 0; k < 40000 && s.phase !== 'done'; k++) {
    s.step(); check?.(s);
    if (!s.prompt) continue;
    const ts = s.prompt.targets;
    let tg: Target | undefined;
    if (s.prompt.kind === 'restow') tg = ts.find((x) => x.k === p.restow);
    else if (s.prompt.kind === 'hatch') tg = ts.find((x) => x.k === p.hatch);
    else tg = p.late === 'wait' ? ts[0] : ts.find((x) => x.k === 'tractor');
    s.command({ c: 'choose', tg: tg ?? ts[0] });
  }
  return s;
}
const POLS: Pol[] = [];
for (const restow of ['cell', 'apron'] as const) for (const hatch of ['apron', 'bay12'] as const) for (const late of ['wait', 'load'] as const) for (const dual of [false, true]) POLS.push({ restow, hatch, late, dual });

/** Nothing overlaps: every box is in one place, slots fill bottom-up, lanes hold one tractor each. */
function invariants(s: BaySim): void {
  const ids = new Set<string>();
  const add = (id: string) => { expect(ids.has(id)).toBe(false); ids.add(id); };
  for (const cols of [s.deck, s.hold]) for (const col of cols) col.forEach((b, t) => { if (b) { add(b.id); if (t > 0) expect(col[t - 1]).not.toBeNull(); } });
  for (const t of s.tractors) if (t.box && !(s.move && s.move.box === t.box)) add(`${t.id}:${t.box.id}`);
  const lanes = s.tractors.filter((t) => t.at === 'lane').map((t) => t.lane);
  expect(new Set(lanes).size).toBe(lanes.length);
  for (const l of lanes) expect(s.laneClosed(l)).toBe(false);
}

describe('crane seat demo', () => {
  it('every combination of calls finishes the bay on seeds 1-4, with no overlaps', () => {
    for (const p of POLS) for (const seed of [1, 2, 3, 4]) {
      const s = play(seed, p, (x) => { if (x.t % 60 === 0) invariants(x); });
      expect(s.phase, JSON.stringify(p)).toBe('done');
      expect(s.disLeft()).toBe(0);
      expect(s.loads.length).toBe(0);
      expect(s.apron).toBeNull();
    }
  });
  it('is deterministic from a seed and its command log', () => {
    const p: Pol = { restow: 'apron', hatch: 'bay12', late: 'load', dual: true };
    const a = play(5, p), b = new BaySim(5);
    for (const e of a.log) { while (b.t < e.t) b.step(); expect(b.command(e.cmd)).not.toBe(''); }
    while (b.phase !== 'done') b.step();
    expect(b.doneAt).toBe(a.doneAt);
    expect(b.score()).toEqual(a.score());
  });
  it('the calls matter: best and worst differ, good play makes the target', () => {
    for (const seed of [1, 2, 3]) {
      const t = POLS.map((p) => play(seed, p).doneAt);
      expect(Math.max(...t) - Math.min(...t)).toBeGreaterThan(8 * 60);
      expect(Math.min(...t)).toBeLessThanOrEqual(TARGET);
      expect(Math.max(...t)).toBeGreaterThan(TARGET);
    }
  });
  it('dual cycling saves tractor trips', () => {
    const p: Pol = { restow: 'cell', hatch: 'apron', late: 'wait', dual: false };
    for (const seed of [1, 2, 3]) {
      const one = play(seed, p).score(), two = play(seed, { ...p, dual: true }).score();
      expect(two.dualMoves).toBeGreaterThan(0);
      expect(two.trips).toBeLessThan(one.trips);
    }
  });
  it('refuses answers that are not on offer', () => {
    const s = new BaySim(1);
    expect(s.command({ c: 'choose', tg: { k: 'apron' } })).toBe('');
    expect(s.log.length).toBe(0);
  });
});
