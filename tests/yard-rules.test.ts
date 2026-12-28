/**
 * Yard rules (docs/plans/YARD_RULES.md, frozen 2026-12-20): a test per rule, each with a check that must fail when the
 * rule is broken. Rules are watched tick by tick on real runs, judged with the sim's own (unbroken) functions; "must
 * fail" runs break the rule on one sim and expect the watcher to catch it.
 */
import { describe, expect, it } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import type { Tractor, WI } from '../src/sim/types';
import { dueOut, nextLoads } from '../src/sim/due';

type Ref = Record<string, (...a: unknown[]) => unknown>;
const ref = Sim.prototype as unknown as Ref;
const call = <T>(name: string, sim: Sim, ...a: unknown[]): T => ref[name].call(sim, ...a) as T;
function sabotage(sim: Sim, name: string, fn: (orig: (...a: unknown[]) => unknown) => (...a: unknown[]) => unknown): void {
  const orig = ref[name].bind(sim);
  Object.defineProperty(sim, name, { value: fn(orig), configurable: true, writable: true });
}

const boxless = (sim: Sim, t: Tractor) => call<boolean>('boxless', sim, t);
const fits = (sim: Sim, wi: WI) => [...sim.containers.values()].filter((c) => call<boolean>('fitsLoad', sim, c, wi));
const zoneOf = (sim: Sim, id: string) => sim.yard.zoneOfBay((sim.containers.get(id)!.loc as { bay: number }).bay);
const kindKey = (sim: Sim, w: WI) => `${w.call}/${w.category}/${sim.calls[w.call].bays[w.bay].size}`;

interface Pre { t: number; wis: (string | null)[]; leg: string[]; stand: number[]; queue: number[]; urg: number[]; since: (number | undefined)[]; boxless: boolean[] }
const pre = (sim: Sim): Pre => ({
  t: sim.t, wis: sim.wis.map((w) => w.container), leg: sim.tractors.map((t) => t.leg), stand: sim.tractors.map((t) => t.stand),
  queue: [...sim.yardQueue], urg: sim.tractors.map((t) => (t.wi >= 0 ? call<number>('urgency', sim, t) : 0)),
  since: sim.tractors.map((t) => sim.yardSince[t.id]), boxless: sim.tractors.map((t) => boxless(sim, t)),
});

type Watch = (sim: Sim, p: Pre, out: string[], seen: { n: number }) => void;

const WATCH: Record<string, Watch> = {
  // P2: never more tractors sent for a kind of box than there are such boxes in the yard, not yet bound.
  P2: (sim, _p, out, seen) => {
    const sent = new Map<string, { n: number; wi: WI }>();
    for (const t of sim.tractors) if (boxless(sim, t)) { const w = sim.wis[t.wi], k = kindKey(sim, w); sent.set(k, { n: (sent.get(k)?.n ?? 0) + 1, wi: w }); }
    for (const [k, { n, wi }] of sent) { seen.n++; const have = fits(sim, wi).length; if (n > have) out.push(`P2 ${n} tractors sent for ${k}, ${have} boxes`); }
  },
  // P1/P3: a load's box is bound only as its tractor takes a TP in the box's zone (never at dispatch).
  P3: (sim, p, out, seen) => {
    sim.wis.forEach((w, i) => {
      if (w.kind !== 'LOAD' || p.wis[i] !== null || w.container === null) return;
      const t = sim.tractors.find((x) => x.wi === w.id);
      if (!t) return; // loaded and gone within the tick
      seen.n++;
      const st = t.stand >= 0 ? sim.layout.net.stands[t.stand] : null;
      if (!st || st.kind !== 'yard') out.push(`P3 ${t.name} given box ${w.container} while ${t.leg}, not at a TP`);
      else if (st.zone !== zoneOf(sim, w.container)) out.push(`P3 ${t.name} given box ${w.container} in zone ${zoneOf(sim, w.container)} at ${st.name} (zone ${st.zone})`);
    });
  },
  // P4: a boxless load tractor waits only in a queue bay or holding, never stopped on the road.
  P4: (sim, _p, out, seen) => {
    for (const t of sim.tractors) {
      if (!boxless(sim, t)) continue;
      seen.n++;
      const st = t.stand >= 0 ? sim.layout.net.stands[t.stand] : null;
      if (t.leg === 'inQueue' && !sim.layout.bufferStands.includes(t.stand)) out.push(`P4 ${t.name} in the queue off a queue bay`);
      if (t.leg === 'inPool' && st?.kind !== 'pool') out.push(`P4 ${t.name} in holding off a holding stand`);
      if (t.leg === 'toYard' && t.veh.v === 0 && t.veh.blockedBy === null && sim.t - t.legSince > 5) out.push(`P4 ${t.name} stopped on the road with no box (${t.leg})`);
    }
  },
  // P5: a freed TP goes to the waiting load tractor whose crane needs it soonest (ties: longest waiting).
  P5: (sim, p, out, seen) => {
    sim.tractors.forEach((x, i) => {
      if (!p.boxless[i] || boxless(sim, x) || x.wi < 0 || !sim.wis[x.wi].container || x.stand < 0) return;
      const zone = sim.layout.net.stands[x.stand].zone;
      seen.n++;
      for (const y of sim.tractors) {
        const j = y.id;
        if (y === x || !p.boxless[j] || !boxless(sim, y)) continue;
        if (!['inQueue', 'inPool'].includes(p.leg[j]) || !['inQueue', 'inPool'].includes(y.leg)) continue;
        const ahead = p.urg[j] < p.urg[i] || (p.urg[j] === p.urg[i] && (p.since[j] ?? 0) < (p.since[i] ?? p.t));
        if (ahead && fits(sim, sim.wis[y.wi]).some((c) => zoneOf(sim, c.id) === zone)) {
          out.push(`P5 ${x.name} (job ${p.urg[i]} ahead) took a TP in zone ${zone} while ${y.name} (job ${p.urg[j]} ahead) waited with a box there`);
          break;
        }
      }
    });
  },
  // Y4.2 / Q4: queued drops are served first come, first served.
  Q4: (sim, p, out, seen) => {
    const laden = p.queue.filter((id) => !p.boxless[id]);
    laden.forEach((id, k) => {
      if (sim.yardQueue.includes(id)) return;
      seen.n++;
      const left = laden.slice(0, k).filter((a) => sim.yardQueue.includes(a));
      if (left.length) out.push(`Q4 ${sim.tractors[id].name} left the yard queue ahead of ${left.map((a) => sim.tractors[a].name).join(', ')}`);
    });
  },
};

function watch(sim: Sim, rules: string[], hours: number): { out: string[]; seen: Record<string, number> } {
  const out: string[] = [];
  const seen: Record<string, { n: number }> = Object.fromEntries(rules.map((r) => [r, { n: 0 }]));
  const end = sim.t + hours * 3600;
  while (sim.t < end && out.length < 5) {
    const p = pre(sim);
    sim.step();
    for (const r of rules) WATCH[r](sim, p, out, seen[r]);
  }
  return { out, seen: Object.fromEntries(rules.map((r) => [r, seen[r].n])) };
}

const RUNS: [string, number][] = [['three-crane', 3], ['default', 2], ['uneven-ship', 4]];
const ALL = Object.keys(WATCH);

describe('yard rules (YARD_RULES.md)', () => {
  for (const [sc, seed] of RUNS) {
    it(`${sc} seed ${seed}: P2, P3, P4, P5 and Q4 hold every tick`, () => {
      const { out, seen } = watch(createSim(scenarioById(sc), seed), ALL, 5);
      expect(out).toEqual([]);
      for (const r of ALL) if (r !== 'Q4' || sc !== 'default') expect(seen[r], `${r} was exercised`).toBeGreaterThan(0);
    }, 300_000);
  }

  // Must-fail runs: each rule broken on purpose; the watcher has to see it.
  const caught = (rule: string, sc: string, seed: number, broken: (s: Sim) => void, hours = 5) => {
    const sim = createSim(scenarioById(sc), seed);
    broken(sim);
    let out: string[] = [];
    try { out = watch(sim, [rule], hours).out; } catch (e) { out = [`${rule} crashed: ${(e as Error).message}`]; }
    expect(out.some((v) => v.startsWith(rule + ' ')), `${rule} must be caught: ${out.slice(0, 2).join(' | ')}`).toBe(true);
  };
  // P2 set up: at moments a crane's next job is a load and a tractor is free, its kind of box is hidden for that tick.
  // (On a plain run a shortage seldom meets a free tractor, so a sabotage alone would go unseen.)
  const shortRun = (broken: boolean) => {
    const sim = createSim(scenarioById('three-crane'), 3);
    let asked = 0; // dispatch asked for a box of a hidden kind
    let hiding = false;
    sabotage(sim, 'boxesUnclaimed', (orig) => (w) => { const n = orig(w) as number; if (hiding && n <= 0) asked++; return broken ? 99 : n; });
    const out: string[] = [];
    while (sim.t < 4 * 3600 && asked < 10 && !out.length) {
      const loads = sim.cranes.map((c) => call<WI | null>('nextUnassigned', sim, c)).filter((w): w is WI => w?.kind === 'LOAD');
      const hidden = loads.length && sim.tractors.some((t) => call<boolean>('isFree', sim, t)) ? loads.flatMap((w) => fits(sim, w)) : [];
      for (const c of hidden) c.boundWi = -2;
      hiding = hidden.length > 0;
      const p = pre(sim);
      sim.step();
      WATCH.P2(sim, p, out, { n: 0 });
      for (const c of hidden) if (c.boundWi === -2) c.boundWi = -1;
      hiding = false;
    }
    return { out, asked };
  };
  it('P2: no tractor is sent for a load while every fitting box is spoken for (must fail if sent anyway)', () => {
    const ok = shortRun(false);
    expect(ok.asked).toBeGreaterThan(5);
    expect(ok.out).toEqual([]);
    expect(shortRun(true).out.some((v) => v.startsWith('P2 ')), 'must fail: sent with no box').toBe(true);
  }, 300_000);
  it('must fail: P3, the box chosen at dispatch', () => caught('P3', 'three-crane', 3, (s) => sabotage(s, 'sendToYard', (orig) => (t) => {
    const tr = t as Tractor, w = s.wis[tr.wi], c = fits(s, w)[0];
    if (c && w.container === null) { c.boundWi = w.id; w.container = c.id; }
    return orig(t);
  })), 300_000);
  it('must fail: P4, a tractor left on the road to wait', () => caught('P4', 'three-crane', 3, (s) => sabotage(s, 'yardArrive', (orig) => (t, q) => {
    const tr = t as Tractor;
    if (call<number>('urgency', s, tr) > 2) { tr.veh.stopS = tr.veh.s; return; } // just stops where it is
    return orig(t, q);
  }), 3), 300_000);
  it('must fail: P5, the least urgent served first', () => caught('P5', 'three-crane', 3, (s) => sabotage(s, 'urgency', (orig) => (t) => -(orig(t) as number))), 300_000);
  it('must fail: Q4, the queue served last come, first served', () => caught('Q4', 'three-crane', 3, (s) => sabotage(s, 'serveYardQueue', (orig) => () => {
    s.yardQueue.reverse(); orig(); s.yardQueue.reverse();
  })), 300_000);

  it('Q5: a box not due soon is not set down on boxes due soon (must fail with the cost off)', () => {
    // Seed 4 (3 until cranes were pre-positioned, A-057, which moved the samples): few states bury a box at all.
    const sim = createSim(scenarioById('three-crane'), 4);
    let buried = 0, buriedOff = 0, samples = 0, sameWhenSoon = 0, soonSamples = 0;
    while (sim.t < 5 * 3600) {
      for (let i = 0; i < 600 * 5; i++) sim.step(); // every 10 min
      const loads = nextLoads(sim);
      const boxes = [...sim.containers.values()].filter((c) => c.loc.k === 'yard');
      const notSoon = boxes.find((c) => c.flow === 'IMP' && ['later', 'unknown'].includes(dueOut(sim, c, loads).k));
      const soon = boxes.find((c) => dueOut(sim, c, loads).k === 'soon');
      for (const r of sim.rs) {
        const soonIn = (s: { bay: number; row: number }) => sim.yard.stacks[s.bay][s.row].filter((id) => dueOut(sim, sim.containers.get(id)!, loads).k === 'soon').length;
        if (notSoon) {
          samples++;
          buried += soonIn(call('chooseStack', sim, r, sim.yard.bayX(sim.yard.baysInZone(r.zone)[0]), null, notSoon));
          sim.dueSoonCost = 0;
          buriedOff += soonIn(call('chooseStack', sim, r, sim.yard.bayX(sim.yard.baysInZone(r.zone)[0]), null, notSoon));
          sim.dueSoonCost = 600;
        }
        if (soon) {
          soonSamples++;
          const a = call<{ bay: number; row: number }>('chooseStack', sim, r, 0, null, soon);
          sim.dueSoonCost = 0;
          const b = call<{ bay: number; row: number }>('chooseStack', sim, r, 0, null, soon);
          sim.dueSoonCost = 600;
          if (a.bay === b.bay && a.row === b.row) sameWhenSoon++;
        }
      }
    }
    expect(samples).toBeGreaterThan(20);
    expect(buriedOff, 'must fail: with the cost off, boxes due soon do get buried').toBeGreaterThan(0);
    expect(buried).toBeLessThan(buriedOff); // not always 0: a stack free of them may be far or high (the cost is a weight)
    // A box itself due soon is not shielded against: the cost doesn't apply (same choice either way).
    expect(sameWhenSoon).toBe(soonSamples);
  }, 300_000);

  it('Q7: a load whose tractor waits for a TP or the hand-over counts as waiting for yard (must fail if not)', () => {
    const run = (broken: boolean) => {
      const sim = createSim(scenarioById('three-crane'), 3);
      if (broken) sabotage(sim, 'loadWait', () => () => null);
      let yard = 0, wrong = 0;
      while (sim.t < 5 * 3600) {
        const before = sim.cranes.map((c) => ({ y: c.stats.waitYard, t: c.stats.waitTractor, lw: call<string | null>('loadWait', sim, c) }));
        sim.step();
        sim.cranes.forEach((c, i) => {
          const lw = call<string | null>('loadWait', sim, c);
          const yardCaused = (x: string | null) => x === 'noTP' || x === 'handover';
          if (!yardCaused(before[i].lw) || !yardCaused(lw) || c.railWait || !c.waitReason?.startsWith('waiting for tractor')) return;
          if (c.stats.waitYard > before[i].y) yard++;
          if (c.stats.waitTractor > before[i].t) wrong++;
        });
      }
      return { yard, wrong };
    };
    const ok = run(false);
    expect(ok.yard).toBeGreaterThan(0);
    expect(ok.wrong).toBe(0);
    const bad = run(true);
    expect(bad.wrong, 'must fail: counted as waiting for tractor').toBeGreaterThan(0);
  }, 300_000);

  it('#58: a reach stacker serves equal ranks longest waiting first (must fail the other way round)', () => {
    const pick = (sinceA: number, sinceB: number) => {
      const stands = [{ id: 0, kind: 'yard', zone: 0, x: 0 }, { id: 1, kind: 'yard', zone: 0, x: 10 }];
      const clients = [{ kind: 'tractor', stand: 0, since: sinceA }, { kind: 'tractor', stand: 1, since: sinceB }];
      const fake = {
        layout: { net: { stands } },
        clientAt: (id: number) => clients[id],
        clientDrop: () => 'BOX',
        clientReady: () => true,
        clientWants: () => null,
        clientKey: () => 3,
        clientSince: (c: { since: number }) => c.since,
        containers: new Map([['BOX', {}]]),
        chooseStack: () => ({ bay: 0, row: 0 }),
        rsMates: () => [],
      };
      return (ref.autoRsOrder.call(fake, { zone: 0 }) as { stand: number }).stand;
    };
    expect(pick(100, 50)).toBe(1); // the second stand's tractor has waited longer
    expect(pick(50, 100)).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// #88: two reach stackers in one zone (YARD_RULES YM1-YM4, owner 2026-12-28). Watched tick by tick on the
// 'yard-two' scenario; each "must fail" breaks the rule on one sim and expects the watcher to catch it.
import { RS_GAP, RS_BODY } from '../src/sim/systems/reachStackers';
import type { RsOrder } from '../src/sim/sim';

const forTp = (o: RsOrder | null): number => (!o ? -1 : o.k === 'shift' ? o.for ?? -1 : o.stand);
function ymRun(seed: number, hours: number, setup?: (s: Sim) => void, drive?: (s: Sim) => void) {
  const s = createSim(scenarioById('yard-two'), seed);
  setup?.(s);
  const out: string[] = [];
  const tps = s.rs.map(() => new Set<number>());
  const last = s.rs.map(() => null as RsOrder | null);
  while (s.t < hours * 3600 && out.length < 5) {
    drive?.(s);
    s.step();
    const [a, b] = s.rs;
    // YM2: never both turned to the stacks within the gap; never one working where the other is driving past.
    if (a.work && b.work && Math.abs(a.x - b.x) < RS_GAP) out.push(`YM2 both working ${Math.abs(a.x - b.x).toFixed(1)} m apart at ${s.t}`);
    for (const [p, q] of [[a, b], [b, a]]) if (p.work && q.path && p.x > Math.min(...q.path) - RS_BODY && p.x < Math.max(...q.path) + RS_BODY) out.push(`YM2 ${q.name} drives past ${p.name} working, at ${s.t}`);
    // YM3: two machines never on the same vehicle's job at once.
    if (forTp(a.current) >= 0 && forTp(a.current) === forTp(b.current)) out.push(`YM3 both on TP ${forTp(a.current)} at ${s.t}`);
    s.rs.forEach((r, i) => {
      if (r.current && r.current !== last[i]) {
        const f = forTp(r.current);
        if (f >= 0) tps[i].add(f);
        // YM4: an automatic machine never starts a job another machine was given (queued or in hand).
        if (!r.manual && f >= 0) for (const m of s.rs) if (m !== r && m.orders.some((o) => forTp(o) === f)) out.push(`YM4 ${r.name} took ${m.name}'s TP ${f} at ${s.t}`);
      }
      last[i] = r.current;
    });
  }
  return { s, out, tps };
}

describe('yard rules for a shared zone (YM1-YM4, #88)', () => {
  it('YM1: both machines work all of the zone: each serves 3+ of its 4 TPs (must fail when each keeps to its half)', () => {
    for (const seed of [1, 2]) { const r = ymRun(seed, 3); expect(r.out).toEqual([]); for (const t of r.tps) expect(t.size).toBeGreaterThanOrEqual(3); }
    const halves = ymRun(1, 3, (s) => sabotage(s, 'autoRsOrder', (orig) => (r) => {
      const o = orig(r) as RsOrder | null, f = forTp(o);
      if (f < 0) return o;
      const x = s.layout.net.stands[f].x, mid = (s.yard.g.zones[0].x0 + s.yard.g.zones[0].x1) / 2;
      return ((r as { id: number }).id === 0) === (x < mid) ? o : null;
    }));
    expect(halves.tps.some((t) => t.size < 3), 'must fail: each kept to its half').toBe(true);
  }, 300_000);
  it('YM2: never working the same or neighbouring bays, never driving past one lifting (must fail with the spacing off)', () => {
    for (const seed of [1, 2, 3]) expect(ymRun(seed, 3).out).toEqual([]);
    const off = ymRun(1, 3, (s) => { sabotage(s, 'rsCanClaim', () => () => true); sabotage(s, 'rsPathClear', () => () => true); sabotage(s, 'rsRoomHere', () => () => true); });
    expect(off.out.some((v) => v.startsWith('YM2')), 'must fail: spacing off').toBe(true);
  }, 300_000);
  it('YM3: an automatic machine never takes the job the other has (must fail if it may)', () => {
    const off = ymRun(1, 3, (s) => sabotage(s, 'rsTakenBy', () => () => null));
    expect(off.out.some((v) => v.startsWith('YM3')), 'must fail: both on one job').toBe(true);
  }, 300_000);
  it('YM4: jobs you give RS1 stay RS1\'s; automatic RS2 never takes them (must fail if only jobs in hand count)', () => {
    const drive = (s: Sim) => {
      const r = s.rs[0];
      if (r.orders.length >= 2) return;
      const o = s.autoRsOrder(r), f = forTp(o);
      if (o && f >= 0 && forTp(r.current) !== f && !r.orders.some((q) => forTp(q) === f) && !s.validateRsOrder(r, o, true)) r.orders.push(o);
    };
    const mine = (s: Sim) => { s.rs[0].manual = true; };
    for (const seed of [1, 2]) expect(ymRun(seed, 3, mine, drive).out).toEqual([]);
    const off = ymRun(1, 3, (s) => { mine(s); sabotage(s, 'rsTakenBy', () => (r, stand) => { for (const m of s.rs) if (m !== r && m.current && forTp(m.current) === stand) return m.name; return null; }); }, drive);
    expect(off.out.some((v) => v.startsWith('YM4')), 'must fail: queued jobs taken').toBe(true);
  }, 300_000);
});
