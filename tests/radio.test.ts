import { describe, expect, test } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { makeBot } from '../src/game/bots';

/** Radio calls, map signals, health strip and truck waves (impact part 2). */
describe('radio', () => {
  test('deterministic: same seed, same calls and samples', () => {
    const run = () => { const s = createSim(scenarioById('starved'), 7); s.run(2 * 3600); return JSON.stringify([s.radio.calls, s.radio.health]); };
    expect(run()).toBe(run());
  });

  test('health is sampled every game minute and bounded', () => {
    const s = createSim(scenarioById('default'), 1);
    s.run(30 * 60 + 1);
    expect(s.radio.health.length).toBe(30);
    s.run(5 * 3600);
    expect(s.radio.health.length).toBe(240);
    for (const h of s.radio.health) {
      expect(h.fill).toBeGreaterThan(0);
      expect(h.craneWait).toBeGreaterThanOrEqual(0);
      expect(h.craneWait).toBeLessThanOrEqual(100);
    }
  });

  test('a starved crane calls in, with a place on the map', () => {
    const s = createSim(scenarioById('starved'), 1);
    s.run(3 * 3600);
    const c = s.radio.calls.find((x) => x.who === 'STS1' && x.level !== 'good');
    expect(c).toBeTruthy();
    expect(c!.at).toBeTruthy();
  });

  test('an unattended gate backs onto the public road: call and map signal', () => {
    const s = createSim(scenarioById('gate-stint'), 1);
    s.run(30 * 60);
    expect(s.radio.calls.some((x) => x.who === 'Gate' && /public road/.test(x.msg))).toBe(true);
    const sig = s.radio.signals();
    expect(sig.some((x) => x.kind === 'outside')).toBe(true);
    expect(s.radio.health[s.radio.health.length - 1].outside).toBeGreaterThan(0);
  });

  test('yard stint: the planner warns before the wave, and the wave brings more trucks', () => {
    let inWave = 0, before = 0;
    for (const seed of [1, 2, 3, 4]) {
      const s = createSim(scenarioById('yard-stint'), seed);
      const bot = makeBot('good', seed);
      while (s.t < 70 * 60) { bot.step(s, (c) => s.dispatch(c)); s.step(); }
      const heads = s.radio.calls.find((x) => x.who === 'Planner');
      expect(heads, `seed ${seed}`).toBeTruthy();
      expect(heads!.t).toBeGreaterThanOrEqual(47 * 60);
      expect(heads!.t).toBeLessThan(52 * 60);
      const all = [...s.landside!.done, ...s.landside!.trucks];
      inWave += all.filter((k) => k.tArrive >= 52 * 60 && k.tArrive < 67 * 60).length;
      before += all.filter((k) => k.tArrive >= 37 * 60 && k.tArrive < 52 * 60).length;
    }
    expect(inWave).toBeGreaterThan(before * 1.5);
  });

  test('yard stint: only the player\'s zone calls about transfer points', () => {
    const s = createSim(scenarioById('yard-stint'), 1);
    s.run(3 * 3600); // nobody drives RS1: its clients complain, RS2's do not
    const tp = s.radio.calls.filter((x) => / TP\d/.test(x.msg) && x.t >= s.scenario.stint!.start);
    expect(tp.length).toBeGreaterThan(0);
    for (const c of tp) expect(c.msg).not.toMatch(/RS2/);
  });

  // BACKLOG #57: a TP timer shows only once the wait is past a normal hand-over plus a margin (timed from arrival).
  test('TP timers: only past a normal hand-over (must fail with no normal)', () => {
    const badges = (normalOff: boolean) => {
      const s = createSim(scenarioById('three-crane'), 1);
      let n = 0, early = 0;
      while (s.t < 4 * 3600) {
        s.step();
        if (normalOff) for (const k of Object.keys(s.radio.normal) as (keyof typeof s.radio.normal)[]) s.radio.normal[k] = 0;
        if (Math.round(s.t * 2) % 20 !== 0) continue;
        for (const g of s.radio.signals()) {
          if (g.kind !== 'tp') continue;
          n++;
          const [m, x] = g.text.split(':').map(Number);
          if (m * 60 + x < Math.min(...Object.values(s.radio.normal)) + 30) early++;
        }
      }
      return { n, early };
    };
    const ok = badges(false), off = badges(true);
    expect(ok.early).toBe(0);
    expect(off.n, 'must fail: counting from arrival with no normal shows far more timers').toBeGreaterThan(3 * ok.n);
    // The normal is learnt from the sim: a load pick-up takes the reach stacker a few minutes, a drop about a minute and a half.
    const s = createSim(scenarioById('three-crane'), 1);
    s.run(4 * 3600);
    expect(s.radio.normal.tPick).toBeGreaterThan(120);
    expect(s.radio.normal.tDrop).toBeLessThan(s.radio.normal.tPick);
  }, 120_000);
});
