/**
 * Tractor rules (docs/plans/TRACTOR_RULES.md, frozen 2026-12-18): one test per rule, each with a check that must fail
 * when the rule is broken. Most rules are watched tick by tick on real runs (a watcher reads the state before and after
 * every step and judges each decision with the sim's own, unbroken functions); the rest are set up so the rule alone
 * decides the outcome. "Must fail" runs break the rule on purpose (an override on that one sim) and expect the watcher
 * to catch it, so a watcher that sees nothing is not mistaken for a rule that holds.
 */
import { describe, expect, it } from 'vitest';
import { createSim, Sim, RELEASED, queueRoomNeeded, TRACTOR_LENGTH } from '../src/sim/sim';
import { scenarioById, SCENARIOS } from '../src/sim/scenarios';
import type { WI } from '../src/sim/types';
import { checkInvariants } from '../src/sim/invariants';
import { cranePlans, forecastPlans } from '../src/sim/quay/forecast';

type Ref = Record<string, (...a: unknown[]) => unknown>;
/** The sim's own functions, unaffected by a sabotage on one instance. */
const ref = Sim.prototype as unknown as Ref;
const call = <T>(name: string, sim: Sim, ...a: unknown[]): T => ref[name].call(sim, ...a) as T;
/** Break one function on one sim (prototype methods are read-only; an own property shadows them). */
function sabotage(sim: Sim, name: string, fn: (orig: (...a: unknown[]) => unknown) => (...a: unknown[]) => unknown): void {
  const orig = ref[name].bind(sim);
  Object.defineProperty(sim, name, { value: fn(orig), configurable: true, writable: true });
}

// ---------------------------------------------------------------- the watcher
interface TSnap { wi: number; leg: string; link: number; fixedTo: number; sOn: number; stand: number; decided: number; lane: number }
interface Snap {
  modePre?: string; t: number; multi: boolean; mode: string; cmds: number;
  rel: number[]; pass: number[]; stopped: boolean[]; wait: number[]; drive: number[]; trip: number[];
  holding: number[]; cap: number[]; load: (string | null)[]; nextOrder: number[]; active: boolean[];
  tr: TSnap[];
}
interface Out { v: string[]; seen: Record<string, number>; error: string | null; sim: Sim }

function snap(sim: Sim): Snap {
  const multi = sim.cranes.length > 1;
  return {
    t: sim.t, multi, mode: sim.tractorMode, cmds: (sim as unknown as { pendingCmds: unknown[] }).pendingCmds.length,
    rel: sim.cranes.map((c) => c.releasedThrough), pass: sim.cranes.map((c) => c.passedThrough),
    stopped: sim.cranes.map((c) => call<boolean>('craneStopped', sim, c)),
    wait: sim.cranes.map((c) => call<number>('expectedWait', sim, c)),
    drive: sim.cranes.map((c) => call<number>('driveFromHolding', sim, c)),
    trip: sim.cranes.map((c) => call<number>('roundTrip', sim, c)),
    holding: sim.cranes.map((c) => call<number>('holding', sim, c)),
    cap: sim.cranes.map((c) => call<number>('tractorCap', sim, c)),
    load: sim.cranes.map((c) => c.load), active: sim.cranes.map((c) => c.active),
    nextOrder: sim.cranes.map((c) => call<number>('nextCraneOrder', sim, c)),
    tr: sim.tractors.map((t) => {
      const v = t.veh, li = sim.traffic.linkIndexAt(v, v.s);
      const w = t.wi >= 0 ? sim.wis[t.wi] : null;
      return { wi: t.wi, leg: t.leg, link: sim.traffic.currentLink(v), fixedTo: t.fixedTo, sOn: v.s - v.linkStart[li], stand: t.stand, decided: t.decided, lane: w && onLane(sim, t.id, w.crane) ? w.crane : -1 };
    }),
  };
}

type Ev = { kind: 'new' | 'shift' | 'front' | 'handback' | 'dual' | 'park'; t: number; crane: number; wi: WI };
/** What happened to each tractor in one step. */
function events(sim: Sim, a: Snap): Ev[] {
  const owner = new Map<number, number>();
  a.tr.forEach((x, i) => { if (x.wi >= 0) owner.set(x.wi, i); });
  const evs: Ev[] = [];
  sim.tractors.forEach((t, i) => {
    const p = a.tr[i];
    if (p.wi >= 0 && t.wi === -1 && sim.wis[p.wi].status !== 'DONE' && sim.wis[p.wi].tractor !== i) {
      const w = sim.wis[p.wi];
      if (p.leg === 'atCrane' && t.leg === 'toPool') evs.push({ kind: 'front', t: i, crane: w.crane, wi: w });
      else if (p.leg === 'toCrane' && t.leg === 'inPool' && sim.layout.poolStandLinks.has(p.link)) evs.push({ kind: 'handback', t: i, crane: w.crane, wi: w });
    }
    // TR13: kept its job, left the crane's lane for a holding space.
    // A load tractor still empty (TP_ON_ARRIVAL: sent round to holding on its way to the yard) is not a park.
    if (t.wi >= 0 && !!t.load && t.wi === p.wi && p.stand !== t.stand && t.stand >= 0 && sim.layout.net.stands[t.stand].kind === 'pool' && p.link === sim.cranes[sim.wis[t.wi].crane].lane)
      evs.push({ kind: 'park', t: i, crane: sim.wis[t.wi].crane, wi: sim.wis[t.wi] });
    if (t.wi >= 0 && t.wi !== p.wi) {
      const w = sim.wis[t.wi];
      if (owner.has(t.wi)) evs.push({ kind: 'shift', t: i, crane: w.crane, wi: w });
      else if (p.leg === 'idle' && p.wi === -1 && p.link === sim.cranes[w.crane].lane && t.leg === 'toCrane' && onLane(sim, i, w.crane)) evs.push({ kind: 'dual', t: i, crane: w.crane, wi: w });
      else evs.push({ kind: 'new', t: i, crane: w.crane, wi: w });
    }
  });
  return evs;
}

type Check = (sim: Sim, a: Snap, evs: Ev[], out: Out) => void;
const bad = (out: Out, rule: string, msg: string) => { if (out.v.length < 20) out.v.push(`${rule} t=${out.sim.t.toFixed(1)}: ${msg}`); };
const saw = (out: Out, k: string) => { out.seen[k] = (out.seen[k] ?? 0) + 1; };
/** In the crane's lane and stopping there (not just driving through it on the way round to the holding area). */
const onLane = (sim: Sim, ti: number, crane: number) => {
  const v = sim.tractors[ti].veh, li = sim.traffic.linkIndexAt(v, v.s);
  return v.route[li] === sim.cranes[crane].lane && li === v.route.length - 1;
};
const sOnLink = (sim: Sim, ti: number) => { const v = sim.tractors[ti].veh, li = sim.traffic.linkIndexAt(v, v.s); return v.s - v.linkStart[li]; };
/** Released jobs of a crane still out on the quay (TR7: on the quay road or in the lane, not yet done), by order. */
const outOf = (sim: Sim, c: number) => sim.tractors.filter((t) => t.wi >= 0 && (t.leg === 'toCrane' || t.leg === 'atCrane'))
  .map((t) => sim.wis[t.wi]).filter((w) => w.crane === c && w.order <= sim.cranes[c].releasedThrough).sort((x, y) => x.order - y.order);

const CHECKS: Record<string, Check> = {
  TR1: (sim, _a, _e, out) => {
    for (const c of sim.cranes) {
      let gap = -1;
      for (let i = c.seqIdx; i < c.seq.length; i++) {
        const w = sim.wis[c.seq[i]];
        if (w.order < 0 || w.status === 'DONE') continue;
        if (w.tractor === -1) { if (gap < 0) gap = w.order; } else if (gap >= 0) { bad(out, 'TR1', `${c.name} job ${w.order} has a tractor before job ${gap}`); return; }
      }
      // In the lane, the tractor further along has the earlier job.
      const inLane = sim.tractors.map((t, i) => ({ t, i })).filter(({ t }) => t.wi >= 0 && sim.wis[t.wi].crane === c.id && onLane(sim, t.id, c.id))
        .sort((x, y) => sOnLink(sim, y.i) - sOnLink(sim, x.i));
      for (let k = 1; k < inLane.length; k++) if (sim.wis[inLane[k].t.wi].order < sim.wis[inLane[k - 1].t.wi].order) bad(out, 'TR1', `${c.name}: ${inLane[k].t.name} (job ${sim.wis[inLane[k].t.wi].order}) behind a later job in the lane`);
    }
  },
  TR2: (sim, a, evs, out) => {
    const fronts = new Set(evs.filter((e) => e.kind === 'front' || e.kind === 'park').map((e) => e.crane));
    sim.cranes.forEach((c, i) => {
      const d = c.releasedThrough - a.rel[i];
      // Several in one tick is fine (one tractor leaves holding, the next follows in the same step), but each released
      // job has its tractor: the count never runs ahead of the tractors in order.
      for (let o = a.rel[i] + 1; o <= c.releasedThrough; o++) {
        const w = sim.wis.find((x) => x.crane === i && x.order === o);
        if (w && w.tractor === -1 && w.status !== 'DONE') bad(out, 'TR2', `${c.name} released job ${o} with no tractor`);
      }
      if (d < 0 && !fronts.has(i)) bad(out, 'TR2', `${c.name} release count went back without a front release or a park`);
      if (d === 1) saw(out, 'TR2 release');
    });
    sim.tractors.forEach((t, i) => {
      if (t.wi < 0 || (t.leg !== 'toCrane' && t.leg !== 'atCrane')) return;
      const w = sim.wis[t.wi], c = sim.cranes[w.crane];
      if (onLane(sim, i, w.crane) && w.order > c.releasedThrough) bad(out, 'TR2', `${t.name} in ${c.name}'s lane with job ${w.order}, not released (to ${c.releasedThrough})`);
      // Entering the lane: it came through the holding area's decision point, or it was already there (TR6).
      if (a.tr[i].lane !== w.crane && a.tr[i].wi === t.wi && onLane(sim, i, w.crane)) {
        if (c.passedThrough < w.order) bad(out, 'TR2', `${t.name} reached ${c.name}'s lane without passing the holding area (job ${w.order}, passed ${c.passedThrough})`);
        else saw(out, 'TR2 via holding');
      }
    });
  },
  TR3: (sim, a, evs, out) => {
    for (const e of evs) {
      if (e.kind !== 'new' || !a.multi) continue;
      if (a.stopped[e.crane]) bad(out, 'TR3', `${sim.cranes[e.crane].name} given a tractor while stopped`);
      if (!a.active[e.crane]) bad(out, 'TR3', `${sim.cranes[e.crane].name} given a tractor while not on the quay`);
      if (a.mode === 'fixed' && sim.tractors[e.t].fixedTo !== e.crane) bad(out, 'TR3', `${sim.tractors[e.t].name} (fixed to ${sim.tractors[e.t].fixedTo}) given a job for ${sim.cranes[e.crane].name}`);
      saw(out, 'TR3 served');
    }
    if (a.mode === 'fixed' && sim.tractorMode === 'fixed' && !a.cmds) sim.tractors.forEach((t, i) => {
      if (t.fixedTo !== a.tr[i].fixedTo && a.tr[i].wi >= 0 && t.wi >= 0 && a.tr[i].wi === t.wi) bad(out, 'TR3', `${t.name} changed crane mid-job`);
    });
    if (a.modePre !== 'fixed' && sim.tractorMode === 'fixed') sim.tractors.forEach((t, i) => {
      if (a.tr[i].wi >= 0 && a.tr[i].fixedTo !== sim.wis[a.tr[i].wi].crane) bad(out, 'TR3', `switch to fixed: ${t.name} with a job for ${sim.wis[a.tr[i].wi].crane} fixed to ${t.fixedTo}`);
      else if (a.tr[i].wi >= 0) saw(out, 'TR3e kept');
    });
  },
  TR4: (sim, a, evs, out) => {
    if (!a.multi) return;
    for (const e of evs) if (e.kind === 'new') {
      const h = call<number>('holding', sim, sim.cranes[e.crane]);
      if (h > Math.max(a.cap[e.crane], a.holding[e.crane])) bad(out, 'TR4', `${sim.cranes[e.crane].name} holds ${h}, cap was ${a.cap[e.crane]}`);
    }
  },
  TR5: (sim, a, evs, out) => {
    const news = evs.filter((e) => e.kind === 'new');
    if (!news.length) return;
    const freeBoth = sim.tractors.filter((t, i) => a.tr[i].wi === -1 && (a.tr[i].leg === 'inPool' || a.tr[i].leg === 'idle') && call<boolean>('isFree', sim, t));
    for (const e of news) {
      const t = sim.tractors[e.t];
      const pool = freeBoth.filter((f) => a.mode !== 'fixed' || !a.multi || f.fixedTo === e.crane);
      let target: number, d0: (x: typeof t) => number;
      if (e.wi.kind === 'LOAD' && sim.tpOnArrival && sim.getABox) {
        // Yard rules Q1 "get a box": no box at dispatch; the target is the yard queue's entry (0 for one already at a TP).
        const link = sim.layout.net.stands[sim.layout.bufferStands[0]].link;
        const atYard = (stand: number, leg: string) => stand >= 0 && leg !== 'inPool' && sim.layout.net.stands[stand].kind === 'yard';
        target = link; d0 = (x) => (x.id === t.id ? (atYard(a.tr[e.t].stand, a.tr[e.t].leg) ? 0 : call<number>('routeDistance', sim, x, link)) : atYard(x.stand, x.leg) ? 0 : call<number>('routeDistance', sim, x, link));
      } else if (e.wi.kind === 'LOAD') {
        // TP_ON_ARRIVAL (yard rules Q1 option B): no transfer point at dispatch; the target is the zone's nearest one to the box.
        const stand = sim.tpOnArrival && (t.stand < 0 || sim.layout.net.stands[t.stand].kind !== 'yard') ? call<number>('zoneTp', sim, call<number>('pickupZone', sim, t), call<number>('pickupX', sim, t), false) : t.stand;
        const link = sim.layout.net.stands[stand].link;
        target = link; d0 = (x) => (x.id === t.id ? (a.tr[e.t].stand === stand ? 0 : call<number>('routeDistance', sim, x, link)) : x.stand === stand ? 0 : call<number>('routeDistance', sim, x, link));
      } else { target = sim.cranes[e.crane].lane; d0 = (x) => call<number>('routeDistance', sim, x, target); }
      const mine = d0(t);
      for (const f of pool) if (d0(f) < mine - 1) { bad(out, 'TR5', `${t.name} sent ${Math.round(mine)} m for ${e.wi.kind} ${sim.cranes[e.crane].name}; ${f.name} was ${Math.round(d0(f))} m`); break; }
      saw(out, 'TR5 chosen');
    }
  },
  TR6: (sim, a, evs, out) => {
    for (const e of evs) if (e.kind === 'dual') {
      const c = e.crane, w = e.wi;
      const ok = w.kind === 'DSCH' && w.order === a.nextOrder[c] && a.rel[c] === w.order - 1 && a.pass[c] === w.order - 1
        && call<number>('craneStopS', sim, w) >= a.tr[e.t].sOn - 0.01 && (a.mode !== 'fixed' || !a.multi || a.tr[e.t].fixedTo === c);
      if (!ok) bad(out, 'TR6', `${sim.tractors[e.t].name} kept on at ${sim.cranes[c].name} for job ${w.order} (${w.kind}) outside the dual-cycle conditions`);
      else saw(out, 'TR6 dual');
    }
  },
  TR7: (sim, a, evs, out) => {
    if (!a.multi) return;
    const duals = new Set(evs.filter((e) => e.kind === 'dual').map((e) => e.crane));
    sim.cranes.forEach((c, i) => {
      const o = outOf(sim, i);
      if (o.length > RELEASED) bad(out, 'TR7', `${c.name} has ${o.length} tractors out`);
      if (c.releasedThrough > a.rel[i] && !duals.has(i)) {
        if (a.stopped[i] && a.wait[i] > a.drive[i]) bad(out, 'TR7', `${c.name} released a tractor while stopped for ${Math.round(a.wait[i])} s`);
        for (const w of o.filter((x) => x.order > a.rel[i])) {
          if (!call<boolean>('safeSpot', sim, o.filter((x) => x.order < w.order), w)) bad(out, 'TR7', `${c.name} released job ${w.order} with no safe spot in its lane`);
        }
        saw(out, 'TR7 release');
      }
      if (a.stopped[i] && a.wait[i] > a.drive[i]) saw(out, 'TR7 held back');
    });
  },
  TR8: (sim, a, _e, out) => {
    if (!a.multi || sim.tick % 600) return;
    const cl = sim.calls[sim.activeCall];
    if (!cl || cl.x !== cl.berthX) return;
    for (let b = 0; b < cl.bays.length; b++) {
      const room = cl.berthX + cl.bays[b].dx - sim.layout.serviceStartX + TRACTOR_LENGTH / 2;
      if (room < queueRoomNeeded() - 1e-6) { bad(out, 'TR8', `bay ${b} leaves ${room.toFixed(1)} m of lane, ${queueRoomNeeded().toFixed(1)} m needed`); return; }
    }
    saw(out, 'TR8 checked');
  },
  TR9: (sim, a, evs, out) => {
    for (const e of evs) if (e.kind === 'handback') {
      const c = e.crane;
      if (!(a.stopped[c] && a.wait[c] > a.drive[c])) bad(out, 'TR9', `${sim.cranes[c].name} handed back ${sim.tractors[e.t].name} without a long stop`);
      if (e.wi.kind !== 'DSCH') bad(out, 'TR9', `handed back a loaded tractor`);
      // Newest first: no later job of this crane still has a tractor.
      const later = sim.wis.filter((w) => w.crane === c && w.order > e.wi.order && w.status !== 'DONE' && w.tractor !== -1);
      if (later.length) bad(out, 'TR9', `${sim.cranes[c].name} handed back job ${e.wi.order} before later job ${later[0].order}`);
      saw(out, 'TR9 handback');
    }
  },
  TR11: (sim, a, evs, out) => {
    for (const e of evs) if (e.kind === 'front') {
      const c = e.crane;
      if (!a.stopped[c]) bad(out, 'TR11', `${sim.cranes[c].name} let its front tractor go while working`);
      else if (a.load[c] !== null) bad(out, 'TR11', `${sim.cranes[c].name} let its front tractor go while holding a box`);
      else if (!(a.wait[c] > 1.5 * a.trip[c])) bad(out, 'TR11', `${sim.cranes[c].name} let its front tractor go on a short wait (${Math.round(a.wait[c])} s, trip ${Math.round(a.trip[c])} s)`);
      const chain = a.tr.filter((x) => x.wi >= 0 && sim.wis[x.wi].crane === c).map((x) => sim.wis[x.wi]);
      if (chain.some((w) => w.kind !== 'DSCH')) bad(out, 'TR11', `${sim.cranes[c].name} front release with a loaded tractor in its chain`);
      saw(out, 'TR11 front');
    }
  },
  TR13: (sim, a, evs, out) => {
    const cr = new Set(evs.filter((e) => e.kind === 'park').map((e) => e.crane));
    for (const c of cr) {
      const n = sim.cranes[c].name;
      if (!a.stopped[c]) bad(out, 'TR13', `${n} parked its tractors while working`);
      else if (a.load[c] !== null) bad(out, 'TR13', `${n} parked its tractors while holding a box`);
      else if (!(a.wait[c] > 1.5 * a.trip[c])) bad(out, 'TR13', `${n} parked its tractors on a short wait`);
      const front = a.tr.map((x, i) => ({ x, i })).filter(({ x }) => x.wi >= 0 && sim.wis[x.wi].crane === c && sim.wis[x.wi].order <= a.rel[c])
        .sort((p, q) => sim.wis[p.x.wi].order - sim.wis[q.x.wi].order)[0];
      if (!front || sim.wis[front.x.wi].kind !== 'LOAD' || front.x.leg !== 'atCrane') bad(out, 'TR13', `${n} parked its tractors with no loaded tractor at the front`);
      if (front && sim.cranes[c].releasedThrough !== sim.wis[front.x.wi].order - 1) bad(out, 'TR13', `${n} release order not restarted at its loaded front`);
      saw(out, 'TR13 park');
    }
  },
  TR12: (sim, a, _e, out) => {
    sim.tractors.forEach((t, i) => { if (t.wi === -1 && t.leg === 'idle' && a.tr[i].wi === -1 && a.tr[i].leg === 'idle') bad(out, 'TR12', `${t.name} has no job and isn't going to the holding area`); });
    if (sim.tractors.some((t) => t.leg === 'toPool' || t.leg === 'inPool')) saw(out, 'TR12 pooled');
  },
};

function run(scn: string, seed: number, hours: number, rules: string[], opts: { setup?: (sim: Sim) => void; onTick?: (sim: Sim) => void; cmds?: { at: number; cmd: Parameters<Sim['dispatch']>[0] }[] } = {}): Out {
  const sim = createSim(scenarioById(scn), seed);
  opts.setup?.(sim);
  const out: Out = { v: [], seen: {}, error: null, sim };
  const checks = rules.map((r) => CHECKS[r]);
  const cmds = [...(opts.cmds ?? [])].sort((x, y) => x.at - y.at);
  // Decisions are judged on the state the dispatcher saw: the snapshot is retaken just before it runs.
  let a: Snap = snap(sim);
  const disp = (sim as unknown as Ref).dispatchTractors.bind(sim);
  Object.defineProperty(sim, 'dispatchTractors', { value: () => { a = snap(sim); disp(); }, configurable: true, writable: true });
  while (sim.t < hours * 3600 && out.v.length < 20) {
    while (cmds.length && cmds[0].at <= sim.t) sim.dispatch(cmds.shift()!.cmd);
    opts.onTick?.(sim);
    const modePre = sim.tractorMode;
    a = snap(sim);
    try { sim.step(); a.modePre = modePre; } catch (e) { out.error = (e as Error).message; break; }
    const evs = events(sim, a);
    for (const c of checks) c(sim, a, evs, out);
  }
  return out;
}

// Real runs: every multi-crane rule watched on pooled, fixed, breakdown, a mode switch and a long pooled stop.
const ALL = Object.keys(CHECKS);
const RUNS: [string, number, number, Parameters<typeof run>[4]][] = [
  ['three-crane', 1, 5, {}],
  ['breakdown', 2, 5, {}],
  ['crowded-rail', 3, 4, { cmds: [{ at: 3600, cmd: { type: 'DEV_BREAK', crane: 1, minutes: 50 } }, { at: 2 * 3600, cmd: { type: 'TRACTOR_MODE', mode: 'fixed', sizes: [] } }] }],
  ['uneven-ship', 4, 4, { cmds: [{ at: 1800, cmd: { type: 'TRACTOR_MODE', mode: 'pooled', favour: 1 } }] }],
  ['default', 5, 3, {}],
  // STS1 broken down twice for 40 min while discharging: hand-backs (TR9), front releases (TR11).
  ['three-crane', 6, 4, { cmds: [1, 2.5].map((h) => ({ at: h * 3600, cmd: { type: 'DEV_BREAK' as const, crane: 0, minutes: 40 } })) }],
];
const real = new Map<string, Out>();
const realRun = (i: number) => { const [s, seed, h, o] = RUNS[i]; const k = `${s}:${seed}`; if (!real.has(k)) real.set(k, run(s, seed, h, ALL, o)); return real.get(k)!; };
const allReal = () => RUNS.map((_, i) => realRun(i));
const seen = (k: string) => allReal().reduce((n, o) => n + (o.seen[k] ?? 0), 0);
function holds(rule: string): void {
  for (const o of allReal()) {
    expect(o.error, `${o.sim.scenario.id}: ${o.error}`).toBeNull();
    expect(o.v.filter((x) => x.startsWith(rule + ' '))).toEqual([]);
  }
}
/** A sabotaged run must be caught by the rule's watcher (or stop on the sim's own guard, named). */
function caught(o: Out, rule: string, guard?: RegExp): void {
  const hit = o.v.some((x) => x.startsWith(rule + ' ')) || (!!guard && !!o.error && guard.test(o.error));
  expect(hit, `${rule} not caught: ${o.v.slice(0, 3).join(' | ')} ${o.error ?? ''}`).toBe(true);
}

/** A sim a few minutes in, with every crane working (for the rules set up by hand). */
function threeCrane(min = 20): Sim { const s = createSim(scenarioById('crowded-rail'), 7); s.run(min * 60); return s; }

describe('tractor rules (TRACTOR_RULES.md, frozen)', () => {
  it('TR1 order: jobs go to tractors strictly in each crane\'s order, and reach it in that order', () => {
    holds('TR1');
    const o = run('three-crane', 1, 1.5, ['TR1'], { setup: (s) => sabotage(s, 'nextUnassigned', () => (cr: unknown) => {
      const c = cr as Sim['cranes'][number]; let first = true;
      for (let i = c.seqIdx; i < c.seq.length; i++) { const w = s.wis[c.seq[i]]; if (w.order >= 0 && w.tractor === -1 && w.status !== 'DONE') { if (!first) return w; first = false; } }
      return null;
    }) });
    caught(o, 'TR1', /release order|no path/);
  });

  it('TR2 order kept at the holding area: released one at a time, in order, through the holding area', () => {
    holds('TR2');
    expect(seen('TR2 via holding')).toBeGreaterThan(50);
    // Must fail: parked tractors leave whenever they like.
    const o = run('three-crane', 1, 2, ['TR2', 'TR1'], { setup: (s) => sabotage(s, 'mayEnterBox', () => () => true) });
    caught(o, 'TR2', /release order broken/);
  });

  it('TR3 which crane is served: pooled score, favour, need + 1 last, ties, fixed fewest-first; never a stopped crane', () => {
    holds('TR3');
    expect(seen('TR3 served')).toBeGreaterThan(100);
    expect(seen('TR3e kept')).toBeGreaterThan(0);
    const pick = (s: Sim, H: number[], need: number[], opt: { favour?: number; long?: number; mode?: 'pooled' | 'fixed' } = {}) => {
      sabotage(s, 'holding', () => (c: unknown) => H[(c as { id: number }).id]);
      sabotage(s, 'tractorsNeeded', () => (c: unknown) => need[(c as { id: number }).id]);
      sabotage(s, 'tractorCap', () => () => 99);
      sabotage(s, 'craneTakesTractors', () => () => true);
      sabotage(s, 'nextUnassigned', () => () => ({ id: 0 }));
      sabotage(s, 'longestWorking', () => () => s.cranes[opt.long ?? 2]);
      s.favour = opt.favour ?? -1; s.tractorMode = opt.mode ?? 'pooled';
      return (s.pickCrane(new Set()) as { id: number } | null)?.id;
    };
    const cases = (p: (H: number[], need: number[], o?: Parameters<typeof pick>[3]) => number | undefined) => [
      p([2, 1, 3], [5, 5, 5]) === 1, // (a) lowest held ÷ weight (the long crane, STS3, weighs 1.6: 3/1.6 = 1.9)
      p([1, 1, 3], [5, 5, 5]) === 0, // (a) tie: lower number
      p([2, 2, 2], [5, 5, 5], { favour: 1 }) === 1, // (b) the favoured crane
      p([2, 2, 2], [5, 5, 5], { long: 2 }) === 2, // (b) no favourite: the long crane
      p([2, 3, 3], [1, 3, 3]) === 2, // (c) STS1 holds need + 1 (2 of 1 needed): it goes after the others, though it holds fewest
      p([2, 2, 3], [1, 1, 1]) === 2, // (c) all at need + 1: still served, lowest score (3 ÷ 1.6)
      p([3, 1, 2], [5, 5, 5], { mode: 'fixed' }) === 1, // fixed (d): fewest tractors first
      p([1, 2, 1], [5, 5, 5], { mode: 'fixed' }) === 0, // fixed (d): tie, lower number
    ];
    expect(cases((H, n, o) => pick(threeCrane(), H, n, o))).toEqual(cases(() => -1).map(() => true));
    // Must fail: a dispatcher that always serves the first crane that wants one.
    const broken = cases((H, n, o) => { const s = threeCrane(); sabotage(s, 'pickCrane', () => () => s.cranes[0]); return pick(s, H, n, o); });
    expect(broken.every(Boolean)).toBe(false);
    // Either mode: a stopped (broken down) crane is never served.
    const s = threeCrane(); s.dispatch({ type: 'DEV_BREAK', crane: 0, minutes: 30 }); s.step();
    for (let k = 0; k < 600; k++) { const a = snap(s); s.step(); for (const e of events(s, a)) if (e.kind === 'new') expect(e.crane).not.toBe(0); }
    // Fixed (a)-(c): numbers per crane, even by default, a crane with no work gives its number to the long crane.
    const fixedCounts = (sizes: number[], setup?: (s: Sim) => void) => {
      const f = createSim(scenarioById('crowded-rail'), 8);
      f.run(3600); setup?.(f);
      f.dispatch({ type: 'TRACTOR_MODE', mode: 'fixed', sizes }); f.run(1800); // tractors move between trips only
      return f.cranes.map((c) => f.tractors.filter((t) => t.fixedTo === c.id).length);
    };
    expect(fixedCounts([5, 3, 2])).toEqual([5, 3, 2]);
    // (b2) more than the fleet (10): the biggest is cut until they fit; a crane given none still gets one.
    expect(fixedCounts([6, 5, 1])).toEqual([4, 5, 1]); // 6 → 5, then the first of the two fives
    expect(fixedCounts([6, 4, 0])).toEqual([5, 4, 1]);
    const even = fixedCounts([]);
    expect(Math.max(...even) - Math.min(...even)).toBeLessThanOrEqual(1);
    const h = { counts: [] as number[] };
    h.counts = fixedCounts([4, 3, 3], (f) => {
      sabotage(f, 'nextUnassigned', (orig) => (c: unknown) => ((c as { id: number }).id === 0 ? null : orig(c)));
      sabotage(f, 'longestWorking', () => () => f.cranes[2]);
    });
    expect(h.counts).toEqual([0, 3, 7]); // STS1 has no tractor work: its share goes to the long crane
  });

  it('TR3 a load waits for a fitting box and a free transfer point', () => {
    /**
     * Runs crowded-rail to the n-th dispatch (n: the first that hands out a load, found on a clean run of the same
     * seed), does `before` to it, and says whether that dispatch handed out a load (true too if it threw).
     */
    const atLoad = (n: number | null, before?: (s: Sim) => void): { n: number; load: boolean } => {
      const s = createSim(scenarioById('crowded-rail'), 7);
      const disp = (s as unknown as Ref).dispatchTractors.bind(s);
      let k = 0, found = -1, load = false;
      Object.defineProperty(s, 'dispatchTractors', { configurable: true, value: () => {
        k++;
        const at = n === null || k === n;
        if (at && n !== null) before?.(s);
        const pre = new Set(s.tractors.map((t) => t.wi));
        try { disp(); } catch { if (at) { found = k; load = true; } throw new Error('stop'); }
        if (at && s.tractors.some((t) => t.wi >= 0 && !pre.has(t.wi) && s.wis[t.wi].kind === 'LOAD')) { found = k; load = true; }
        if (at && n !== null) { found = k; throw new Error('stop'); }
        if (found > 0) throw new Error('stop');
      } });
      try { while (s.t < 8 * 3600) s.step(); } catch { /* stopped at the dispatch in question */ }
      return { n: found, load };
    };
    const takeAllTPs = (s: Sim) => { for (const st of s.layout.net.stands) if (st.kind === 'yard' && st.bookedBy === -1) st.bookedBy = 9999; };
    const first = atLoad(null);
    expect(first.load).toBe(true); // a dispatch that hands out a load, with transfer points free
    if (createSim(scenarioById('crowded-rail'), 7).tpOnArrival) {
      // Yard rules Q1 option B: the transfer point is taken at the yard queue, so busy ones don't hold the load back.
      expect(atLoad(first.n, takeAllTPs)).toEqual({ n: first.n, load: true });
      // Still no load without a fitting box (must fail if the box check were skipped).
      expect(atLoad(first.n, (s) => sabotage(s, 'fitsLoad', () => () => false))).toEqual({ n: first.n, load: false });
      return;
    }
    // Same moment, every transfer point taken: no load is handed out (that crane is passed over until one frees).
    expect(atLoad(first.n, takeAllTPs)).toEqual({ n: first.n, load: false });
    // Must fail: a yard that ignores busy transfer points hands out the load (or double-books a stand).
    expect(atLoad(first.n, (s) => { takeAllTPs(s); sabotage(s, 'standFree', () => () => true); }).load).toBe(true);
  });

  it('TR4 cap: need + 2, and at most (N − 1) ÷ (W − 1) when several cranes work; never given past it', () => {
    holds('TR4');
    const capOf = (fn: (s: Sim, c: Sim['cranes'][number]) => number, need: number, working: number) => {
      const s = threeCrane(5);
      sabotage(s, 'tractorsNeeded', () => () => need);
      sabotage(s, 'movesLeft', () => (c: unknown) => ((c as { id: number }).id < working ? 10 : 0));
      return fn(s, s.cranes[0]);
    };
    const realCap = (s: Sim, c: Sim['cranes'][number]) => s.tractorCap(c);
    const caps = (fn: typeof realCap) => [capOf(fn, 3.4, 3), capOf(fn, 1, 3), capOf(fn, 3.4, 1), capOf(fn, 8, 2)];
    expect(threeCrane(5).tractors.length).toBe(10); // N = 10
    // need 3.4 → 4 + 2 = 6, three working: ⌊9 ÷ 2⌋ = 4 · need 1: 1 + 2 = 3 · one working: 6 · need 8, two working: min(10, 9) = 9
    const want = [4, 3, 6, 9];
    expect(caps(realCap)).toEqual(want);
    // One crane: no cap.
    const one = createSim(scenarioById('default'), 1);
    expect(one.tractorCap(one.cranes[0])).toBe(Infinity);
    // Must fail: need + 2 alone (no share rule) gives 6 where the rule gives 4.
    const noShare = (s: Sim, c: Sim['cranes'][number]) => Math.ceil(s.tractorsNeeded(c)) + 2;
    expect(caps(noShare)).not.toEqual(want);
    // Must fail, live: no cap at all, and the watcher sees cranes given tractors past it.
    const o = run('breakdown', 2, 3, ['TR4'], { setup: (s) => { sabotage(s, 'tractorCap', () => () => Infinity); s.dispatch({ type: 'TRACTOR_MODE', mode: 'pooled', favour: 0 }); } });
    caught(o, 'TR4');
  });

  it('TR5 which tractor: the free one nearest the job (the box\'s transfer point for a load, the lane for a discharge)', () => {
    holds('TR5');
    expect(seen('TR5 chosen')).toBeGreaterThan(100);
    const o = run('three-crane', 1, 2, ['TR5'], { setup: (s) => sabotage(s, 'routeDistance', (orig) => (t: unknown, l: unknown) => -(orig(t, l) as number)) });
    caught(o, 'TR5');
  });

  it('TR6 dual cycle: kept on at the crane only for its next discharge, none released, stop ahead, own crane', () => {
    holds('TR6');
    // No scenario yet makes one (ships discharge a bay before loading it; see TRACTOR_RULES.md TR6 note): the
    // conditions are checked whenever one happens, and the must-fail run below shows the check bites.
    // Must fail: after each dispatch, keep any empty tractor at the crane for the crane's next unassigned discharge.
    const o = run('three-crane', 1, 3, ['TR6'], { setup: (s) => sabotage(s, 'dispatchTractors', (orig) => () => {
      orig();
      for (const cr of s.cranes) {
        const t = s.tractors.find((x) => x.wi === -1 && x.leg === 'toPool' && s.traffic.currentLink(x.veh) === cr.lane);
        const w = s.nextUnassigned(cr);
        if (t && w && w.kind === 'DSCH' && w.order !== s.nextCraneOrder(cr)) { s.leaveStand(t); s.assign(t, w); s.routeTo(t, cr.lane, s.craneStopS(w)); s.setLeg(t, 'toCrane'); }
      }
    }) });
    caught(o, 'TR6', /release order|no path|double/);
  });

  it('TR7 release: only to a crane that can use it, fewer than 3 out, with a safe spot in its lane', () => {
    holds('TR7');
    expect(seen('TR7 release')).toBeGreaterThan(100);
    expect(seen('TR7 held back')).toBeGreaterThan(0);
    // One crane: no release limit.
    const one = createSim(scenarioById('default'), 1); one.run(1800);
    const w = one.wis.find((x) => x.status !== 'DONE')!;
    expect(one.mayRelease(one.cranes[0], w)).toBe(true);
    // Must fail: release whenever it's the tractor's turn.
    const o = run('breakdown', 2, 3, ['TR7'], { setup: (s) => sabotage(s, 'mayRelease', () => () => true) });
    caught(o, 'TR7');
  });

  it('TR8 queue room: every bay leaves room in its lane for the queue limit, before the shared road', () => {
    holds('TR8');
    expect(seen('TR8 checked')).toBeGreaterThan(10);
    // Must fail: a ship berthed so its first bay sits at the start of the lanes.
    const o = run('three-crane', 1, 0.5, ['TR8'], { setup: (s) => { const c = s.calls[0]; const shift = c.berthX + c.bays[0].dx - s.layout.serviceStartX - 2; for (const b of c.bays) b.dx -= shift; } });
    caught(o, 'TR8');
  });

  it('TR9 hand back: a long-stopped crane gives back its parked empties, newest job first', () => {
    // Checked whenever it happens. It rarely does: empties for a stopped crane are seldom all parked at their holding
    // stands (some are queued in the holding road behind loaded ones), so no run here makes one (finding, TR9 note).
    holds('TR9');
    // Must fail: hand back whatever is in the holding area for a crane that is working.
    // (The first seed where a working crane has an empty parked in holding; the trajectory moves with other rules.)
    const tryRun = (sc: string, seed: number) => run(sc, seed, 3, ['TR9'], { setup: (s) => sabotage(s, 'dispatchTractors', (orig) => () => {
      for (const t of s.tractors) {
        if (t.wi < 0 || t.leg !== 'toCrane' || t.stand < 0 || !s.layout.poolStandLinks.has(s.traffic.currentLink(t.veh))) continue;
        const wi = s.wis[t.wi];
        if (s.craneStopped(s.cranes[wi.crane]) || wi.kind !== 'DSCH' || !s.traffic.canReroute(t.veh)) continue;
        wi.tractor = -1; if (wi.status === 'ASSIGNED') wi.status = 'PLANNED';
        t.wi = -1; t.decided = -1;
        const st = s.layout.net.stands[t.stand]; s.routeTo(t, st.link, st.stopS); s.setLeg(t, 'inPool');
        break;
      }
      orig();
    }) });
    const hit = (o: Out) => o.v.some((x) => x.startsWith('TR9')) || /release order/.test(o.error ?? '');
    let o = tryRun('three-crane', 6);
    for (const [sc, seed] of [['three-crane', 1], ['crowded-rail', 3], ['three-crane', 2], ['crowded-rail', 7]] as const) { if (hit(o)) break; o = tryRun(sc, seed); }
    caught(o, 'TR9', /release order/);
  });

  it('TR10 expected wait: repair estimate, rail position left, absent endless, working 0', () => {
    const cases = (ew: (s: Sim, c: number) => number) => {
      const r: boolean[] = [];
      let s = threeCrane(15);
      r.push(ew(s, 0) === 0 || s.craneStopped(s.cranes[0])); // working: 0
      s.cranes[0].downUntil = s.t + 1800; s.cranes[0].downGuess = s.t + 1200;
      r.push(Math.abs(ew(s, 0) - 1200) < 1e-6); // broken down: the engineer's estimate, not the truth
      // On the rail behind STS2: what's left of STS2's position at its cycle.
      s = threeCrane(15);
      sabotage(s, 'railHeld', () => (c: unknown) => (c as { id: number }).id === 0);
      s.railOrders[0] = { ...s.railOrders[0], reason: { k: 'first', by: 1 } } as typeof s.railOrders[0];
      sabotage(s, 'posMovesLeft', () => () => 7);
      s.cycleAvg[1] = 100;
      r.push(Math.abs(ew(s, 0) - 700) < 1e-6);
      s.cranes[1].active = false;
      r.push(ew(s, 0) === Infinity); // waiting on a crane not on the quay: endless
      s.cranes[1].active = true; s.cranes[1].downUntil = s.t + 900; s.cranes[1].downGuess = s.t + 600;
      r.push(Math.abs(ew(s, 0) - 600) < 1e-6); // waiting on a broken crane: its estimate
      return r;
    };
    expect(cases((s, c) => s.expectedWait(s.cranes[c]))).toEqual([true, true, true, true, true]);
    // Must fail: a version that uses the true repair time, not the engineer's estimate.
    const old = cases((s, c) => (s.cranes[c].downUntil >= 0 ? s.cranes[c].downUntil - s.t : s.expectedWait(s.cranes[c])));
    expect(old.every(Boolean)).toBe(false);
  });

  it('TR11 front release: only on a long stop, crane empty-handed, every tractor for it empty', () => {
    holds('TR11');
    expect(seen('TR11 front')).toBeGreaterThan(0);
    // Must fail: a front release that skips the long-stop check (working cranes let their front tractor go).
    const o = run('three-crane', 1, 2, ['TR11'], { setup: (s) => sabotage(s, 'dispatchTractors', (orig) => () => {
      for (const c of s.cranes) {
        const own = { craneStopped: () => true, expectedWait: () => Infinity };
        for (const [k, v] of Object.entries(own)) Object.defineProperty(s, k, { value: v, configurable: true, writable: true });
        try { ref.releaseFront.call(s, c); } finally { for (const k of Object.keys(own)) delete (s as unknown as Record<string, unknown>)[k]; }
      }
      orig();
    }) });
    caught(o, 'TR11');
  });

  it('TR12 free tractors go to the holding area, which has a space for every tractor', () => {
    holds('TR12');
    const room = (pool: number, n: number) => pool >= n;
    for (const sc of SCENARIOS) {
      const s = createSim(sc, 1);
      const pool = s.layout.net.stands.filter((x) => x.kind === 'pool').length;
      expect(room(pool, s.tractors.length), `${sc.id}: ${pool} holding spaces for ${s.tractors.length} tractors`).toBe(true);
    }
    expect(room(8, 9)).toBe(false); // must fail: a fleet bigger than the holding area
    // Must fail, live: free tractors left standing at the crane.
    const o = run('three-crane', 1, 1, ['TR12'], { setup: (s) => sabotage(s, 'goToPool', () => (t: unknown) => { s.released(t as Sim['tractors'][number]); }) });
    caught(o, 'TR12');
  });

  it('TR13 park loaded: on a long stop a loaded tractor at the front parks its box in holding and goes back first', () => {
    holds('TR13'); // whenever it happens in the real runs, it follows the rule
    // Three-crane seed 1: run until a crane has a loaded tractor at its front, then break that crane for 90 min.
    const park = (sab: boolean) => {
      const s = createSim(scenarioById('three-crane'), 1);
      if (sab) sabotage(s, 'parkLoaded', () => () => {});
      const isPool = (t: Sim['tractors'][number]) => s.layout.poolStandLinks.has(s.traffic.currentLink(t.veh));
      let f: Sim['tractors'][number] | undefined;
      while (s.t < 6 * 3600 && !f) {
        s.step();
        if (s.t > 1800) f = s.tractors.find((t) => t.leg === 'atCrane' && t.load !== null && t.wi >= 0 && s.wis[t.wi].kind === 'LOAD');
      }
      expect(f, 'a loaded tractor at a crane').toBeDefined();
      const cr = s.cranes[s.wis[f!.wi].crane];
      s.dispatch({ type: 'DEV_BREAK', crane: cr.id, minutes: 90 });
      let parkedWi = -1, firstAfter = -1, errs: string[] = [];
      const atCr = new Map<number, number>(); // tractor → the job it was at the crane with
      const end = s.t + 4 * 3600;
      while (s.t < end && !errs.length) {
        const done = new Set(s.wis.filter((x) => x.crane === cr.id && x.status === 'DONE').map((x) => x.id));
        s.step();
        errs = checkInvariants(s);
        // A tractor that was loaded at this crane, back in the holding area with its box while the crane is down.
        for (const t of s.tractors) if (t.leg === 'atCrane' && t.load !== null && t.wi >= 0 && s.wis[t.wi].crane === cr.id) atCr.set(t.id, t.wi);
        const p = s.tractors.find((t) => cr.downUntil >= 0 && atCr.get(t.id) === t.wi && t.load !== null && t.wi >= 0 && s.wis[t.wi].crane === cr.id && s.wis[t.wi].kind === 'LOAD' && isPool(t) && t.waitReason === 'waiting for its turn at the crane');
        if (parkedWi < 0 && p) parkedWi = p.wi;
        if (firstAfter < 0 && cr.downUntil < 0 && parkedWi >= 0) {
          const now = s.wis.find((x) => x.crane === cr.id && x.status === 'DONE' && !done.has(x.id));
          if (now) firstAfter = now.id;
        }
      }
      return { parked: parkedWi >= 0, firstAfter, w: parkedWi, errs };
    };
    const o = park(false);
    expect(o.errs).toEqual([]);
    expect(o.parked, 'the loaded tractor waits in holding with its box and job').toBe(true);
    expect(o.firstAfter, 'its job is the first the crane does after the repair').toBe(o.w);
    expect(park(true).parked, 'must fail: without the rule it waits at the crane').toBe(false);
  });

  it('long crane: the latest forecast finish (BACKLOG #46); the rules use the latest that is not broken down (#50)', () => {
    const s = createSim(scenarioById('three-crane'), 1);
    s.supervisor = false; // no expected re-split: the forecast is the split as it stands (#51 is tested below)
    s.run(1800);
    const ends = () => cranePlans(s).map((p) => (s.cranes[p.crane].active && s.movesLeft(s.cranes[p.crane]) > 0 ? p.end : -Infinity));
    const latest = () => { const e = ends(); return e.indexOf(Math.max(...e)); };
    expect(s.longCrane()!.id).toBe(latest());
    // Break the crane with the fewest moves left for 4 h: it now finishes last, though it has the least work.
    const few = s.cranes.filter((c) => c.active && s.movesLeft(c) > 0).reduce((a, c) => (s.movesLeft(c) < s.movesLeft(a) ? c : a));
    s.dispatch({ type: 'DEV_BREAK', crane: few.id, minutes: 240 });
    while (s.cranes[few.id].downUntil < 0) s.step();
    s.step();
    expect(latest()).toBe(few.id);
    expect(s.longCrane()!.id, 'must fail with moves left: it has the fewest').toBe(few.id);
    const most = s.cranes.filter((c) => c.active).reduce((a, c) => (s.movesLeft(c) > s.movesLeft(a) ? c : a));
    expect(most.id).not.toBe(few.id);
    // The tractor rules (#50) use the latest finish among cranes not broken down: never the broken long crane.
    const e = ends(); e[few.id] = -Infinity;
    const lw = s.longestWorking();
    expect(lw!.id).toBe(e.indexOf(Math.max(...e)));
    expect(lw!.id, 'must fail if the rules used the long crane').not.toBe(s.longCrane()!.id);
  });

  it('one forecast (BACKLOG #51, #52): the long crane follows the lanes; screens reading the forecast change nothing', () => {
    // Supervisor on: while a crane is joining or down, the forecast includes the supervisor's expected re-split.
    const go = (id: string, seed: number, view: boolean) => {
      const s = createSim(scenarioById(id), seed);
      let agree = 0, checks = 0, differ = 0;
      const rank = (ps: ReturnType<typeof cranePlans>) => { const f = ps.map((p) => (s.cranes[p.crane].active && s.movesLeft(s.cranes[p.crane]) > 0 && Number.isFinite(p.end) ? p.end : -Infinity)); return f.indexOf(Math.max(...f)); };
      while (s.t < 4 * 3600) {
        s.step();
        if (view) forecastPlans(s); // as the lanes do every frame
        if (s.tick % 60 === 0 && s.calls[s.activeCall]?.status === 'working') {
          const shown = forecastPlans(s);
          checks++; if (s.longCrane()?.id === rank(shown)) agree++;
          // Moments where the expected re-split ranks the cranes differently from the split as it stands.
          if (rank(shown) !== rank(cranePlans(s))) differ++;
          // The lanes read the stored forecast: the same object until its inputs change.
          if (forecastPlans(s) !== forecastPlans(s)) agree = -1e9;
        }
      }
      return { fp: s.fingerprint(), agree, checks, differ };
    };
    // Three-crane: STS3 joins at 2 h, so the forecast expects its re-split beforehand.
    const j = go('three-crane', 1, false);
    expect(j.checks).toBeGreaterThan(100);
    expect(j.differ, 'the run must have moments where the two rankings differ').toBeGreaterThan(50);
    expect(j.agree / j.checks, 'must fail if ranked on the split as it stands').toBeGreaterThanOrEqual(0.99);
    // A breakdown run: reading the forecast every tick (as a screen does) leaves the sim exactly as it was.
    const a = go('breakdown', 2, false), b = go('breakdown', 2, true);
    expect(a.agree / a.checks).toBeGreaterThanOrEqual(0.99);
    expect(b.fp, 'a screen reading the forecast must not change the sim').toBe(a.fp);
  });

  it('scope: with one crane there is no cap, no release limit and no hand-backs', () => {
    const o = realRun(4);
    expect(o.sim.cranes.length).toBe(1);
    expect(o.seen['TR9 handback'] ?? 0).toBe(0);
    expect(o.seen['TR11 front'] ?? 0).toBe(0);
    expect(o.sim.craneStopped(o.sim.cranes[0])).toBe(false);
  });
});

