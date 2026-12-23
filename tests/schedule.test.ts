import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/sim/sim';
import { scenarioById, type Scenario } from '../src/sim/scenarios';
import { shipKpis } from '../src/sim/shipKpis';
import { runChecked } from './helpers/run';

/** Step D, D2: ships on a schedule, waiting at anchor, and per-ship KPIs. */
const base = scenarioById('schedule');
const until = (s: Sim, t: number) => { while (s.t < t) s.step(); return s; };

describe('ships on a schedule (D2)', () => {
  it('arrivals: seeded noise about the ETA, within three standard deviations; none without noise', () => {
    const a = createSim(base, 7).expected.map((e) => e.at), b = createSim(base, 7).expected.map((e) => e.at), c = createSim(base, 8).expected.map((e) => e.at);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    const s = createSim(base, 7);
    for (const e of s.expected) expect(Math.abs(e.at - e.visit.eta * 60)).toBeLessThanOrEqual(3 * 20 * 60);
    const quiet: Scenario = { ...base, id: 'q', etaNoise: 0 };
    expect(createSim(quiet, 7).expected.map((e) => e.at)).toEqual(base.schedule!.map((v) => Math.max(0, v.eta * 60)));
  });

  it('a busy berth sends the next ship to anchor; she comes in once the berth is free', () => {
    const r = runChecked(base, 2, { hours: 12 });
    expect(r.violations).toEqual([]);
    const k = shipKpis(r.sim);
    expect(k.map((x) => x.name)).toEqual(base.schedule!.map((v) => v.name));
    expect(k.slice(1).some((x) => x.anchorWait > 0)).toBe(true);
    for (let i = 1; i < k.length; i++) {
      // Never alongside together: she starts in only after the ship before her has sailed.
      expect(r.sim.calls[i].tApproach).toBeGreaterThanOrEqual(r.sim.calls[i - 1].tDeparted);
      expect(k[i].anchorWait).toBeCloseTo(r.sim.calls[i].tApproach - k[i].arrived, 6);
    }
  });

  it('per-ship KPIs: BMPH = moves / time at berth; port stay from arrival; on time against the window', () => {
    const r = runChecked({ ...base, etaNoise: 0 }, 2, { hours: 12 });
    for (const x of shipKpis(r.sim).filter((x) => x.departed >= 0)) {
      expect(x.atBerth).toBeCloseTo(x.letGo - x.allFast, 6);
      expect(x.bmph).toBeCloseTo(x.moves / (x.atBerth / 3600), 6);
      expect(x.portStay).toBeCloseTo(x.departed - x.arrived, 6);
      expect(x.onTime).toBe(x.letGo <= x.sailBy);
      expect(x.lateMin).toBe(Math.round((x.letGo - x.sailBy) / 60));
      // The berth window's last box: 20 min before she should sail.
      expect(r.sim.calls[x.id].deadline).toBe(Math.ceil((x.sailBy - 1200) / 300) * 300);
    }
  });

  it('a ship can bring her own cargo', () => {
    const sc: Scenario = { ...base, id: 'cargo', transhipLoop: false, etaNoise: 0, schedule: [{ name: 'MV Test', eta: 0, sailBy: 300, discharge: 10, load: 12 }] };
    const s = until(createSim(sc, 1), 60);
    const mine = [...s.containers.values()];
    expect(mine.filter((c) => c.loc.k === 'ship' && c.flow === 'IMP').length).toBe(10);
    expect(mine.filter((c) => c.flow === 'EXP' && c.outCall === 0).length).toBe(12);
  });

  it('a ship for a berth with no cranes is refused when the scenario is built (berth 2 gets cranes in D3)', () => {
    const sc: Scenario = { ...base, id: 'b2', terminal: 'coldharbour-2b', schedule: [{ name: 'MV Nowhere', eta: 0, sailBy: 300, berth: 1 }] };
    expect(() => createSim(sc, 1)).toThrow(/no cranes/);
  });
});

describe('ships come in and leave on the outer track (owner bug: a ship sailed over the ship at berth 2)', () => {
  it('while she moves along the quay she is out on the track, seaward of any ship alongside', async () => {
    const { OUTER_TRACK, VESSEL_CLASS } = await import('../src/sim/vessel');
    const { makeQuayBot } = await import('../src/game/bots');
    const s = createSim(scenarioById('quay-night'), 1);
    const qb = makeQuayBot('best', 1);
    let seen = 0;
    for (let i = 0; i < 40 * 60 * 10 && s.t < 3 * 3600; i++) {
      qb.step(s, (c) => s.dispatch(c)); s.step();
      const c = s.calls[s.activeCall];
      if (c && c.status === 'approaching' && Math.abs(c.x - c.berthX) > 0.5) {
        seen++;
        expect(c.dy).toBe(OUTER_TRACK);
        // Clear of a ship alongside: her landward side beyond the other's seaward side.
        expect(VESSEL_CLASS.centreY + c.dy + c.beam / 2).toBeLessThan(VESSEL_CLASS.centreY - c.beam / 2);
      }
      if (c && c.status === 'working') break;
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('she is alongside (dy 0) whenever a crane works her, and leaves along the track', () => {
    const r = runChecked({ ...base, etaNoise: 0 }, 2, { hours: 6 });
    for (const c of r.sim.calls) if (c.moves > 0 && c.status !== 'departing' && c.status !== 'gone') expect(c.dy).toBe(0);
    const gone = r.sim.calls.find((c) => c.status === 'gone')!;
    expect(gone.dy).toBe(-40);
  });
});

describe('one message per event (owner bug: duplicate restow alerts)', () => {
  it('with cards on, the restow is a card only: no lashing-gang radio copy', async () => {
    const { makeQuayBot } = await import('../src/game/bots');
    const s = createSim(scenarioById('quay-night'), 1);
    const qb = makeQuayBot('best', 1);
    while (s.t < 7 * 3600 && !s.restow?.revealed) { qb.step(s, (c) => s.dispatch(c)); s.step(); }
    expect(s.restow?.revealed).toBe(true);
    expect(s.cards.some((c) => c.kind === 'restow')).toBe(true);
    expect(s.radio.calls.filter((c) => c.who === 'Lashing gang' && /Brennmark/.test(c.msg))).toEqual([]);
  });
});

describe('cranes pre-positioned before she berths (A-057; owner: "yes, pre-position the cranes")', () => {
  it('each crane is at its first bay before work starts, and none moves while the tugs push her in', () => {
    for (const id of ['crowded-rail', 'three-crane']) {
      const s = createSim(scenarioById(id), 1);
      const c = s.calls[0];
      const xs = () => s.cranes.map((cr) => cr.x);
      let pushX: number[] | null = null;
      while (c.status !== 'working') {
        s.step();
        if (c.status === 'approaching' && c.dy > -40 + 1e-9) {
          pushX ??= xs();
          expect(xs()).toEqual(pushX); // still during the push
        }
      }
      expect(pushX).not.toBeNull();
      for (const cr of s.cranes) {
        if (!cr.active || cr.seqIdx >= cr.seq.length) continue;
        const w = s.wis[cr.seq[cr.seqIdx]];
        expect(cr.x).toBeCloseTo(c.berthX + c.bays[w.bay].dx, 6);
      }
    }
  });

  it('with no split yet (an Act), cranes wait where they are; once it is sent they go to their bays', () => {
    const s = createSim(scenarioById('quay-feeder'), 1);
    const x0 = s.cranes.map((cr) => cr.x);
    for (let i = 0; i < 600; i++) s.step();
    expect(s.cranes.map((cr) => cr.x)).toEqual(x0);
    const pos = [...s.workByPos().keys()].sort((a, b) => a - b);
    s.dispatch({ type: 'PLAN_SPLIT', groups: [pos.slice(0, 2), pos.slice(2)] });
    while (s.calls[0].status !== 'working') s.step();
    const c = s.calls[0];
    for (const cr of s.cranes) {
      const w = s.wis[cr.seq[cr.seqIdx]];
      expect(cr.x).toBeCloseTo(c.berthX + c.bays[w.bay].dx, 6);
    }
  });
});
