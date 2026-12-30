import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';
import { REHANDLE_M } from '../src/sim/systems/constants';

/**
 * #109 (owner's playtest, Act I·3b, 2026-12-30): a load tractor that had just dropped at TP4 was given a buried export M
 * 6 m away (A-03-3, under 1) while free M boxes sat on top ~100 m along the block. One box on top counted as 100 m of
 * carry; a rehandle really costs the machine ~2.5 min, about 370 m. Every box the yard picks for a load must now prefer
 * an on-top box unless the buried one is more than a rehandle's worth nearer.
 */
type Pick = { buried: number; dist: number; bestTopDist: number };
function watch(g: GameLoop): Pick[] {
  const s = g.sim as any, picks: Pick[] = [];
  const orig = s.chooseTpBox.bind(s);
  s.chooseTpBox = (wi: any, stands: number[]) => {
    const r = orig(wi, stands);
    if (r) {
      const st = s.layout.net.stands[r.stand], c = s.containers.get(r.box), l = c.loc;
      const buried = s.yard.stacks[l.bay][l.row].length - 1 - l.tier;
      let bestTopDist = Infinity;
      for (const x of s.containers.values()) {
        if (!s.fitsLoad(x, wi)) continue;
        const k = x.loc; if (s.yard.zoneOfBay(k.bay) !== st.zone) continue;
        if (s.yard.stacks[k.bay][k.row].length - 1 - k.tier === 0) bestTopDist = Math.min(bestTopDist, Math.abs(st.x - s.yard.bayX(k.bay)));
      }
      picks.push({ buried, dist: Math.abs(st.x - s.yard.bayX(l.bay)), bestTopDist });
    }
    return r;
  };
  return picks;
}
const bad = (p: Pick) => p.buried > 0 && p.bestTopDist < p.dist + p.buried * REHANDLE_M;

describe('#109 the yard picks an on-top box over a buried one nearby', () => {
  it('a rehandle is worth about 370 m of carry (from the machine timings)', () => {
    expect(REHANDLE_M).toBeGreaterThan(300);
    expect(REHANDLE_M).toBeLessThan(450);
  });

  it('the owner\'s night (scenario and seed from their save, good bot): no buried pick while a fitting box is on top within a rehandle\'s worth', () => {
    // The save itself replayed the bug exactly until #110 (the longer road in) changed the game it replays into; its
    // commands no longer fit, so the good bot plays the same scenario and seed instead.
    const save = JSON.parse(readFileSync(new URL('./fixtures/save-109-a03.json', import.meta.url), 'utf8'));
    const g = new GameLoop(save.scenario, save.seed); const picks = watch(g); const bot = makeBot('good', save.seed); const s = g.sim;
    while (!s.stintEnded) { bot.step(s, (c) => g.command(c)); s.step(); }
    expect(picks.length).toBeGreaterThan(10);
    expect(picks.filter(bad)).toEqual([]);
  }, 120000);

  for (const sc of ['yard-stint', 'yard-two-stint']) it(`${sc}, good bot: same over the whole stint`, () => {
    const g = new GameLoop(sc, 2); const picks = watch(g); const bot = makeBot('good', 2); const s = g.sim;
    while (!s.stintEnded) { bot.step(s, (c) => g.command(c)); s.step(); }
    expect(picks.length).toBeGreaterThan(10);
    expect(picks.filter(bad)).toEqual([]);
  }, 120000);
});
