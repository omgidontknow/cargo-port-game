/**
 * FORECAST_SPEC rules added in the 2026-12-20 review: R1 (one crane, same stored path), R2 (a load whose box isn't in
 * the yard is marked, not guessed), R3 (a load at its transfer point gets only what's left of its cycle), FC13 (±).
 * Each has a check that must fail when the rule is broken.
 */
import { describe, expect, test } from 'vitest';
import { createSim, REFORECAST_EVERY, type Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { cranePlans, lastBox, spreadSecs } from '../src/sim/quay/forecast';
import { boxFeet } from '../src/sim/vessel';
import { spreadSecs as viewSpread } from '../src/view/lanes';

const working = (s: Sim) => s.calls[s.activeCall]?.status === 'working';
const kindOf = (s: Sim, wi: number) => { const w = s.wis[wi]; return `${w.category}|${s.calls[s.activeCall].bays[w.bay].size}`; };
/** Unbound export boxes for the active call in the yard, by kind. */
function stock(s: Sim): Map<string, number> {
  const m = new Map<string, number>(), id = s.calls[s.activeCall].id;
  for (const c of s.containers.values()) {
    if (c.outCall !== id || c.boundWi >= 0 || c.loc.k !== 'yard') continue;
    const k = `${c.wclass}|${boxFeet(c.iso)}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

describe('forecast rules (review 2026-12-20)', () => {
  test('R1: one crane re-forecasts every 10 min like several (must fail if frozen at the start)', () => {
    const s = createSim(scenarioById('feeder700'), 1);
    while (!working(s) && s.t < 4 * 3600) s.run(60);
    const start = s.t;
    s.run(90 * 60);
    expect(working(s)).toBe(true);
    expect(s.planTimesAt).toBeGreaterThan(start + 60 * 60);
    expect(s.t - s.planTimesAt).toBeLessThanOrEqual(REFORECAST_EVERY);
    // The stored forecast is the one read (FC8): two reads in a tick give the same object.
    expect(s.forecastNow()).toBe(s.forecastNow());
  });

  test('R2: a load whose box is not in the yard is marked, only when none is there (must fail with no mark)', () => {
    let marked = 0;
    for (const seed of [1, 2]) {
      const s = createSim(scenarioById('three-crane'), seed);
      for (let k = 0; k < 90 && s.t < 10 * 3600; k++) {
        s.run(300);
        if (!working(s)) continue;
        const have = stock(s);
        // Unbound loads still to fetch, by kind (every crane).
        const need = new Map<string, number>();
        const bound = new Set([...s.containers.values()].map((c) => c.boundWi));
        for (const w of s.wis) if (w.call === s.calls[s.activeCall].id && w.kind === 'LOAD' && w.status !== 'DONE' && !bound.has(w.id)) need.set(kindOf(s, w.id), (need.get(kindOf(s, w.id)) ?? 0) + 1);
        for (const p of cranePlans(s)) {
          if (!p.short) continue;
          marked++;
          // Honest: the yard hasn't enough boxes of that kind for the loads still to fetch, and the mark is not in the past.
          expect(have.get(p.short.load) ?? 0).toBeLessThan(need.get(p.short.load) ?? 0);
          expect(p.short.at).toBeGreaterThanOrEqual(s.t - 1e-6);
        }
      }
    }
    expect(marked).toBeGreaterThan(0);
    // Set-up: take every unbound box out of the ship's exports; each crane with a load to fetch is then marked.
    const s = createSim(scenarioById('three-crane'), 1);
    while (!(working(s) && s.cranes.some((c) => c.seq.slice(c.seqIdx).some((id) => s.wis[id].kind === 'LOAD' && !s.wis[id].container)))) s.run(300);
    expect(cranePlans(s).some((p) => p.short)).toBe(false);
    for (const c of s.containers.values()) if (c.outCall === s.calls[s.activeCall].id && c.boundWi < 0) c.outCall = -99;
    const plans = cranePlans(s);
    const withLoad = s.cranes.filter((c) => c.seq.slice(c.seqIdx).some((id) => s.wis[id].kind === 'LOAD' && s.wis[id].status !== 'DONE' && !s.wis[id].container));
    expect(withLoad.length).toBeGreaterThan(0);
    for (const c of withLoad) expect(plans[c.id].short, c.name).toBeDefined();
  });

  test('R3: a load already at its transfer point gets only what is left of its cycle (must fail with a full cycle)', () => {
    let seen = 0, earlier = 0, later = 0, sum = 0;
    for (const seed of [1, 2, 3]) {
      const s = createSim(scenarioById('three-crane'), seed);
      for (let k = 0; k < 600 && s.t < 10 * 3600; k++) {
        s.run(60);
        if (!working(s)) continue;
        const tr = s.tractors.find((t) => t.leg === 'atPickup' && s.loadBooked[t.stand] !== undefined && s.wis[t.wi]?.kind === 'LOAD'
          && s.containers.get(s.wis[t.wi].container ?? '')?.loc.k === 'yard' && s.t - s.loadBooked[t.stand] > 90);
        if (!tr) continue;
        const cr = s.wis[tr.wi].crane;
        if (cr < 0) continue;
        const now = cranePlans(s)[cr].end, since = s.loadBooked[tr.stand];
        s.loadBooked[tr.stand] = s.t; // as if it had only just arrived: a full cycle to go
        const fresh = cranePlans(s)[cr].end;
        s.loadBooked[tr.stand] = since;
        if (!Number.isFinite(now) || !Number.isFinite(fresh)) continue;
        seen++;
        // Per sample the greedy zone choice and the rail can shift it a little either way; on the whole it is earlier.
        sum += fresh - now;
        if (now < fresh - 1) earlier++;
        if (now > fresh + 1) later++;
      }
    }
    expect(seen).toBeGreaterThan(5);
    expect(earlier).toBeGreaterThan(later);
    expect(sum / seen).toBeGreaterThan(0);
  });

  test('FC13: the ± is 25% of the time left in 5 min steps, at least 10 min; the screen uses the same', () => {
    expect(spreadSecs(0, 0)).toBe(600);
    expect(spreadSecs(0, 1800)).toBe(600);
    expect(spreadSecs(0, 3600)).toBe(900);
    expect(spreadSecs(100, 100 + 4 * 3600)).toBe(3600);
    const s = createSim(scenarioById('three-crane'), 1);
    s.run(3 * 3600);
    const t = lastBox(s.forecastNow());
    if (Number.isFinite(t)) expect(viewSpread(s, t)).toBe(spreadSecs(s.t, t));
  });
});
