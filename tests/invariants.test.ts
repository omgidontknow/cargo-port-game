import { describe, expect, it } from 'vitest';
import { createSim, queueRoomNeeded, RELEASED, TRACTOR_LENGTH, type Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';
import EQ from '../src/data/equipment.json';

/**
 * Rail rework R5: the invariants themselves are tested. Scripted states that must pass (a real reason to stand
 * still) and must fail (a real bug), so a soak failure means a bug in the sim, not in the checker, and a clean soak
 * means something.
 */

/** Step for `secs`, checking every tick; returns the first violations (empty: none). */
function run(sim: Sim, secs: number, each?: (sim: Sim) => void): string[] {
  const end = sim.t + secs;
  while (sim.t < end) {
    sim.step();
    each?.(sim);
    const v = checkInvariants(sim);
    if (v.length) return v;
  }
  return [];
}

/** A multi-crane sim with its ship being worked. */
function working(id = 'three-crane', seed = 1): Sim {
  const sim = createSim(scenarioById(id), seed);
  while (sim.calls[sim.activeCall]?.status !== 'working') sim.step();
  run(sim, 15 * 60);
  return sim;
}

describe('invariants: real reasons to stand still pass', () => {
  it('every crane broken down for 2 h: no stall', () => {
    const sim = working();
    sim.cranes.forEach((c) => { if (c.active) sim.dispatch({ type: 'DEV_BREAK', crane: c.id, minutes: 120 }); });
    expect(run(sim, 3 * 3600)).toEqual([]);
    expect(sim.cranes.some((c) => c.downUntil >= 0)).toBe(false);
  }, 60_000);

  it('the working cranes broken down while the third is not on the quay yet: no stall', () => {
    const sim = working();
    const absent = sim.cranes.filter((c) => !c.active);
    expect(absent.length).toBeGreaterThan(0); // three-crane: STS3 joins two hours in
    sim.cranes.forEach((c) => { if (c.active) sim.dispatch({ type: 'DEV_BREAK', crane: c.id, minutes: 90 }); });
    expect(run(sim, 2 * 3600)).toEqual([]);
  }, 60_000);

  it('STS1 held for an hour: the others carry on, no violation', () => {
    const sim = working();
    sim.dispatch({ type: 'HOLD_CRANE' });
    expect(run(sim, 3600)).toEqual([]);
    sim.dispatch({ type: 'RELEASE_CRANE' });
    expect(run(sim, 1800)).toEqual([]);
  }, 60_000);

  it('the gap between ships is not a stall', () => {
    const sim = createSim(scenarioById('soak-cranes'), 3);
    expect(run(sim, 30 * 3600)).toEqual([]);
    expect(sim.kpi.callsCompleted).toBeGreaterThanOrEqual(3);
  }, 120_000);
});

describe('invariants: real bugs fail', () => {
  it('nothing moves while there is work: stall', () => {
    const sim = working();
    (sim as unknown as { stepCrane: () => void }).stepCrane = () => {}; // the cranes freeze; tractors finish and park
    expect(run(sim, 2 * 3600).join()).toMatch(/stall: nothing moved/);
  }, 60_000);

  it('two cranes closer than the gap', () => {
    const sim = working();
    const [a, b] = sim.cranes;
    expect(run(sim, 1, () => { b.x = a.x + 10; b.target = b.x; }).join()).toMatch(/only 10\.0 m apart/);
  });

  it('a berth so far west that a crane\'s queue would back up onto the shared road (queue room)', () => {
    const sim = working();
    const call = sim.calls[sim.activeCall];
    expect(run(sim, 1, () => { call.berthX = 30; call.x = 30; }).join()).toMatch(/queue room: bay \d+ of .* needed/);
  });

  it('queue room follows the queue limit and the tractor (not a fixed distance)', () => {
    expect(queueRoomNeeded()).toBeCloseTo(RELEASED * TRACTOR_LENGTH + (RELEASED - 1) * EQ.tractor.gap.value, 6);
  });

  it('a neighbour within G of a working crane\'s bay position (fix 4)', () => {
    const sim = working('three-crane');
    // A crane working a two-bay position from its west end, with a working neighbour east: put that neighbour 15 m
    // past the position's east end (still 20 m from the crane itself).
    let moved = false;
    const v = run(sim, 6 * 3600, (s) => {
      if (moved) return;
      s.cranes.forEach((cr, i) => {
        const nx = s.railView(cr).next, b = s.cranes[i + 1];
        if (moved || !nx || cr.railPos !== `${nx.lo}|${nx.hi}` || nx.hi - nx.lo < 5 || cr.x > nx.lo + 0.01 || !b?.active || b.railMove) return;
        b.x = nx.hi + 15; b.target = b.x; moved = true;
      });
    });
    expect(moved).toBe(true);
    expect(v.join()).toMatch(/within 15\.0 m of STS\d's bay position/);
    expect(v.join()).not.toMatch(/only/); // the cranes themselves are still 20 m apart
  }, 120_000);

  it('two tractors in the same place', () => {
    const sim = working();
    const [a, b] = sim.tractors.map((t) => t.veh);
    const v = run(sim, 1, () => { Object.assign(b, { route: a.route, linkStart: a.linkStart, cells: a.cells, s: a.s }); });
    expect(v.join()).toMatch(/overlap T|owned by/);
  });

  it('two cranes waiting for each other', () => {
    const sim = working();
    const [a, b] = sim.cranes;
    const v = run(sim, 300, (s) => {
      a.railWait = { by: b.id, lo: a.x, hi: a.x, since: s.t - 200 };
      b.railWait = { by: a.id, lo: b.x, hi: b.x, since: s.t - 200 };
    });
    expect(v.join()).toMatch(/waiting for each other/);
  });

  it('early warning: a crane with nothing in its way never moves (its gantry never takes the order)', () => {
    const sim = working();
    (sim as unknown as { railGo: () => boolean }).railGo = () => false;
    const v = run(sim, 6 * 3600);
    expect(v.join()).toMatch(/waiting its turn .* with nothing broken down, working or moving/);
    expect(v.join()).not.toMatch(/blocked for/);
  }, 120_000);
});
