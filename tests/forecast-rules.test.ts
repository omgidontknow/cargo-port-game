/**
 * FORECAST_SPEC rules: FC1, FC2, FC3, FC5, FC6, FC7 (frozen 2026-12-20), and the 2026-12-20 review's R1 (one crane,
 * same stored path), R2 (a load whose box isn't in the yard is marked, not guessed), R3 (a load at its transfer point
 * gets only what's left of its cycle), FC13 (±). Each has a check that must fail when the rule is broken. FC4 and
 * FC8–FC12 are in stepb.test.ts, tractor-rules.test.ts and the gate (stepb.soak.test.ts).
 */
import { describe, expect, test } from 'vitest';
import { createSim, REFORECAST_EVERY, type Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { ALLOWANCE, remaining, availAt, cranePlans, jobTimes, lastBox, moveSeconds, spreadSecs, useResplit, wiSeconds } from '../src/sim/quay/forecast';
import { MIN_SAVING } from '../src/sim/quay/supervisor';
import { boxFeet } from '../src/sim/vessel';
import { shiftView, spreadSecs as viewSpread } from '../src/view/lanes';
import { nextShiftChange } from '../src/data/shifts';

const working = (s: Sim) => s.calls[s.activeCall]?.status === 'working';
const kindOf = (s: Sim, wi: number) => { const w = s.wis[wi]; return `${w.category}|${s.calls[s.activeCall].bays[w.bay].size}`; };
/** Unbound export boxes for the active call in the yard, by kind. */
function stock(s: Sim): Map<string, number> {
  const m = new Map<string, number>(), id = s.calls[s.activeCall].id;
  for (const c of s.containers.values()) {
    if (c.outCall !== id || c.boundWi >= 0 || (c.loc.k !== 'yard' && c.loc.k !== 'rs')) continue;
    const k = `${c.wclass}|${boxFeet(c.iso)}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

const fp = (s: Sim) => JSON.stringify(cranePlans(s));
/** Run until a ship is being worked and `ok` holds (or give up). */
function until(s: Sim, ok: () => boolean, step = 60, max = 12 * 3600): boolean {
  while (s.t < max) { s.run(step); if (working(s) && ok()) return true; }
  return false;
}

describe('forecast rules (FORECAST_SPEC)', () => {
  test('FC1: what the planner cannot know changes nothing (must fail for what it can: the engineer\'s guess)', () => {
    const s = createSim(scenarioById('breakdown'), 1);
    expect(until(s, () => s.cranes.some((c) => c.downUntil > s.t + 300), 30)).toBe(true);
    const cr = s.cranes.find((c) => c.downUntil > s.t + 300)!;
    const base = fp(s);
    // The true repair time.
    const du = cr.downUntil;
    cr.downUntil += 3600;
    expect(fp(s)).toBe(base);
    cr.downUntil = du;
    // How deep a box is buried (same bay, so the same zone).
    const box = [...s.containers.values()].find((c) => c.outCall === s.calls[s.activeCall].id && c.boundWi < 0 && c.loc.k === 'yard')!;
    const l = box.loc as { tier: number }, tier = l.tier;
    l.tier = tier + 3;
    expect(fp(s)).toBe(base);
    l.tier = tier;
    // The engineer's guess is known: the check can see a change.
    const dg = cr.downGuess;
    cr.downGuess += 3600;
    expect(fp(s)).not.toBe(base);
    cr.downGuess = dg;
    // The sim's random numbers (last: they can't be put back).
    for (let i = 0; i < 50; i++) { s.rngOps.next(); s.rngGen.next(); s.rng.next(); }
    expect(fp(s)).toBe(base);
  });

  test('FC2: a move is own cycle + wait × cranes sharing; the move in hand counts what is left; no allowance with one crane', () => {
    const it = { floor: 100, wait: 50 };
    expect(moveSeconds(it, 3, 3)).toBeCloseTo(250);
    expect(moveSeconds(it, 0, 3)).toBeCloseTo(150); // at least one sharer
    expect(moveSeconds(it, 1, 1)).toBeCloseTo(150 / (1 + ALLOWANCE));
    // Only the wait grows with the cranes working.
    expect(moveSeconds({ floor: 100, wait: 0 }, 4, 3)).toBeCloseTo(100);
    const s = createSim(scenarioById('three-crane'), 1);
    expect(until(s, () => s.cranes.some((c) => c.wi >= 0 && c.program && !c.yielding && s.t - c.wiStart > 5 && remaining(s, c).length > 2), 7)).toBe(true);
    const cr = s.cranes.find((c) => c.wi >= 0 && c.program && !c.yielding && s.t - c.wiStart > 5)!;
    const A = 1 + ALLOWANCE;
    // A move not in hand: its standard time, own part the lower of that and the own cycle, the wait in full.
    const w = s.wis[remaining(s, cr).find((id) => id !== cr.wi && (s.wis[id].kind === 'LOAD' || s.wis[id].kind === 'DSCH'))!];
    const j = jobTimes(s, w, cr), std = s.planTimes.forCrane(w, cr.id) * A;
    expect(j.work).toBeCloseTo(std);
    expect(j.floor).toBeCloseTo(Math.min(std, s.planTimes.ownOf(w) * A));
    expect(j.wait).toBeCloseTo(s.planTimes.waitOf(w) * A);
    // The move in hand: only what's left of its standard time (at least 15%), own and wait scaled by that share.
    const h = s.wis[cr.wi], hs = s.planTimes.forCrane(h, cr.id) * A, left = Math.max(hs * 0.15, hs - (s.t - cr.wiStart));
    expect(wiSeconds(s, h, cr)).toBeCloseTo(left);
    const jh = jobTimes(s, h, cr);
    if (h.kind === 'LOAD' || h.kind === 'DSCH') expect(jh.wait).toBeCloseTo(s.planTimes.waitOf(h) * A * Math.min(1, left / hs));
    expect(jh.floor).toBeLessThanOrEqual(jh.work + 1e-9);
  });

  test('FC3: pooled, a broken crane takes no tractor share; fixed, it keeps it (must fail if the modes are the same)', () => {
    let seen = 0, quicker = 0;
    for (const seed of [1, 2, 3]) {
      const s = createSim(scenarioById('three-crane'), seed);
      if (!until(s, () => s.cranes.filter((c) => c.active && remaining(s, c).length > 3).length >= 2, 300)) continue;
      const busy = s.cranes.filter((c) => c.active && remaining(s, c).length > 3);
      const down = busy[0], mode = s.tractorMode;
      down.downUntil = down.downGuess = s.t + 3 * 3600;
      const pooled = cranePlans(s);
      s.tractorMode = 'fixed';
      const fixed = cranePlans(s);
      s.tractorMode = mode;
      for (const o of busy.slice(1)) {
        if (!Number.isFinite(pooled[o.id].end) || !Number.isFinite(fixed[o.id].end)) continue;
        seen++;
        expect(pooled[o.id].end, `${o.name} seed ${seed}`).toBeLessThanOrEqual(fixed[o.id].end + 1);
        if (pooled[o.id].end < fixed[o.id].end - 60) quicker++;
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(quicker).toBeGreaterThan(0);
  });

  test('FC5: the forecast\'s rail waits are the sim\'s (same rules): a crane held on the rail now is forecast held, by the same crane', () => {
    let sim = 0, agree = 0, fc = 0, fcAgree = 0;
    for (const seed of [1, 2, 3]) {
      const s = createSim(scenarioById('three-crane'), seed);
      for (let k = 0; k < 1500 && s.t < 12 * 3600; k++) {
        s.run(30);
        if (!working(s)) continue;
        const p = s.forecastNow();
        s.cranes.forEach((cr, i) => {
          const f = p[i].waits.find((w) => w.start <= s.t + 1 && w.end > s.t + 1);
          if (cr.railWait) { sim++; if (f && f.by === cr.railWait.by) agree++; }
          if (f) { fc++; if (cr.railWait) fcAgree++; }
        });
      }
    }
    expect(sim).toBeGreaterThan(50);
    expect(agree / sim).toBeGreaterThan(0.95);
    expect(fcAgree / fc).toBeGreaterThan(0.95);
  }, 120_000);

  test('FC6: a broken crane is back at max(now + 1 min, the engineer\'s guess); a joining crane at its join time; no work before', () => {
    const s = createSim(scenarioById('three-crane'), 1);
    expect(until(s, () => s.cranes.some((c) => !c.active && c.joinAt > s.t + 600), 60)).toBe(true);
    const join = s.cranes.find((c) => !c.active && c.joinAt > s.t + 600)!;
    const pj = cranePlans(s, null, true)[join.id];
    expect(availAt(s, join)).toBe(join.joinAt);
    expect(pj.avail).toBe(join.joinAt);
    for (const c of pj.chips) expect(c.start).toBeGreaterThanOrEqual(join.joinAt - 1e-6);
    const cr = s.cranes.find((c) => c.active && remaining(s, c).length > 2)!;
    expect(availAt(s, cr)).toBe(s.t);
    cr.downUntil = s.t + 1800; cr.downGuess = s.t + 30;
    expect(availAt(s, cr)).toBe(s.t + 60);
    cr.downGuess = s.t + 2400;
    expect(availAt(s, cr)).toBe(s.t + 2400);
    const p = cranePlans(s)[cr.id];
    expect(p.avail).toBe(s.t + 2400);
    for (const c of p.chips) expect(c.end).toBeGreaterThanOrEqual(s.t + 2400 - 1e-6);
  });

  test('FC7: the forecast expects the supervisor\'s re-split (a joining crane gets bays; a repaired one only if it saves 5 min)', () => {
    // (a) A joining crane: the expected split gives it bays when it arrives.
    const s = createSim(scenarioById('three-crane'), 1);
    expect(until(s, () => s.cranes.some((c) => !c.active && c.joinAt > s.t + 600), 60)).toBe(true);
    const join = s.cranes.find((c) => !c.active && c.joinAt > s.t + 600)!;
    const plain = cranePlans(s), exp = cranePlans(s, null, true);
    expect(exp[join.id].chips.length).toBeGreaterThan(plain[join.id].chips.length);
    // With your split in force, nothing is expected.
    s.splitOverride = true;
    expect(JSON.stringify(cranePlans(s, null, true))).toBe(JSON.stringify(plain));
    s.splitOverride = false;
    // (b), (c): the decision itself.
    expect(useResplit(true, -600, false)).toBe(false); // BACKLOG #72: not when it makes her later
    expect(useResplit(true, 0, false)).toBe(true);
    expect(useResplit(false, MIN_SAVING, false)).toBe(true);
    expect(useResplit(false, MIN_SAVING - 1, false)).toBe(false);
    expect(useResplit(false, 0, true)).toBe(true);
    expect(useResplit(false, -1, true)).toBe(false);
    // (b) in the sim: a crane down for 10 min after `n` bays were piled onto one crane (then handed back): the re-split
    // pays, so the forecast expects it; with nothing to gain it expects the split as it stands.
    const setUp = (sc: string, seed: number, n: number) => {
      const b = createSim(scenarioById(sc), seed);
      while (!working(b) || b.cranes.some((c) => !c.active && c.joinAt >= 0)) b.run(60);
      b.run(600);
      const act = b.cranes.filter((c) => c.active);
      let moved = 0;
      for (const o of act.slice(1)) for (const p of b.cranePositions(o, o.seqIdx).slice(1)) if (moved < n && b.canMovePos(p, act[0].id) === null) { b.dispatch({ type: 'MOVE_POS', pos: p, crane: act[0].id }); b.step(); moved++; }
      expect(moved, `${sc} ${seed}`).toBe(n);
      b.splitOverride = false;
      act[1].downUntil = act[1].downGuess = b.t + 600;
      return { base: lastBox(cranePlans(b)), got: lastBox(cranePlans(b, null, true)) };
    };
    for (const [sc, seed] of [['crowded-rail', 1], ['uneven-ship', 2]] as const) {
      const r = setUp(sc, seed, 2);
      expect(r.got, `${sc} ${seed}`).toBeLessThanOrEqual(r.base - MIN_SAVING);
      const z = setUp(sc, seed, 0);
      expect(z.got, `${sc} ${seed}`).toBe(z.base);
    }
  });

  test('FC14: the shift line: over the change + its ± runs over, within ± is maybe, before is neither', () => {
    const s = createSim(scenarioById('three-crane'), 1);
    expect(until(s, () => true)).toBe(true);
    const next = nextShiftChange(s.t);
    const plan = (crane: number, end: number) => ({ crane, chips: [{ pos: 0, label: '', start: s.t, end, moves: 1 }], end, avail: s.t, waits: [], feed: [] });
    const sp = spreadSecs(s.t, next);
    const v = shiftView(s, [plan(0, next + spreadSecs(s.t, next + 2 * sp) + 120), plan(1, next + 60), plan(2, next - sp - 600)])!;
    expect(v.past).toBe(false);
    expect(v.at).toBe(next);
    expect(v.over).toEqual([0]);
    expect(v.maybe).toEqual([1]);
  });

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

  test('R2: a load whose box is not in the yard is marked, only when none is there (must fail with no mark, or a false one)', () => {
    let marked = 0, samples = 0;
    for (const seed of [1, 2]) {
      const s = createSim(scenarioById('three-crane'), seed);
      for (let k = 0; k < 90 && s.t < 10 * 3600; k++) {
        s.run(300);
        if (!working(s)) continue;
        samples++;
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
    // Every export is in the yard before work starts, so a natural run has no mark: a box a reach stacker is moving aside
    // still counts, and so does a load whose box the crane already has (both once marked it falsely, 26 of 178 samples).
    expect(samples).toBeGreaterThan(50);
    expect(marked).toBe(0);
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
