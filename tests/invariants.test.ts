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

  it('STS1 broken down for an hour: the others carry on, no violation', () => {
    const sim = working();
    sim.dispatch({ type: 'DEV_BREAK', crane: 0, minutes: 60 });
    expect(run(sim, 3600 + 1800)).toEqual([]);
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

/**
 * Overnight audit (2026-12-18): every rule in docs/seed-criteria.md gets a state that must fail it, so no rule can
 * quietly stop checking. Each test breaks one thing by hand and names the message it expects.
 */
describe('invariants audit: each rule fails when broken', () => {
  const first = (sim: Sim, f: (s: Sim) => void, secs = 1) => run(sim, secs, f).join(' | ');

  it('vehicles: NaN position and negative speed', () => {
    let sim = working();
    expect(first(sim, (s) => { s.tractors[0].veh.s = NaN; })).toMatch(/NaN position\/speed/);
    sim = working();
    expect(first(sim, (s) => { s.tractors[0].veh.v = -1; })).toMatch(/negative speed/);
  }, 60_000);

  it('reach stackers closer than 5.5 m', () => {
    const sim = createSim(scenarioById('default'), 1);
    run(sim, 600);
    expect(sim.rs.length).toBeGreaterThan(1);
    expect(first(sim, (s) => { s.rs[1].x = s.rs[0].x + 2; })).toMatch(/RS overlap/);
  });

  it('containers: two places, unknown, wrong recorded place, count and conservation', () => {
    const yardBox = (s: Sim) => { for (const bay of s.yard.stacks) for (const st of bay) if (st.length) return st; throw new Error('no yard box'); };
    let sim = working();
    expect(first(sim, (s) => { const st = yardBox(s); const bay = s.yard.stacks.flat().find((x) => x !== st && x.length < 2)!; bay.push(st[st.length - 1]); })).toMatch(/in two places/);
    sim = working();
    expect(first(sim, (s) => { const st = s.yard.stacks.flat().find((x) => x.length < 2)!; st.push('NOPE0000000'); })).toMatch(/unknown container/);
    sim = working();
    expect(first(sim, (s) => { const st = yardBox(s); const c = s.containers.get(st[st.length - 1])!; c.loc = { ...(c.loc as object), tier: 9 } as typeof c.loc; })).toMatch(/yard loc mismatch/);
    sim = working();
    expect(first(sim, (s) => { s.kpi.createdBoxes += 1; })).toMatch(/conservation/);
    sim = working();
    expect(first(sim, (s) => { const st = yardBox(s); st.pop(); })).toMatch(/container count|conservation/);
  }, 120_000);

  it('ship: deck boxes with the hatch open, hatches out of step, a box in a bay of the wrong length', () => {
    let sim = working('feeder700');
    const deckBay = (s: Sim) => s.calls[s.activeCall].bays.find((b) => b.deck.some((x) => x.length))!;
    expect(first(sim, (s) => { deckBay(s).hatch = 'open' as typeof s.calls[0]['bays'][0]['hatch']; })).toMatch(/deck boxes without hatch cover|hatch out of step/);
    sim = working('feeder700');
    const call = sim.calls[sim.activeCall];
    const pair = call.bays.find((b) => call.bays.some((o) => o !== b && o.pos === b.pos));
    expect(pair).toBeDefined();
    const pb = pair!;
    expect(first(sim, () => { pb.hatch = pb.hatch === 'closed' ? 'open' as typeof pb.hatch : 'closed' as typeof pb.hatch; })).toMatch(/hatch out of step|deck boxes without hatch/);
    sim = working('feeder700');
    const c20 = sim.calls[sim.activeCall].bays.find((b) => b.size === 20 && b.hold.some((x) => x.length))!;
    const id = c20.hold.find((x) => x.length)![0];
    expect(first(sim, (s) => { s.containers.get(id)!.iso = '45G1'; })).toMatch(/45G1 box in 20' bay/);
  }, 120_000);

  it('yard: a stack above its maximum tier', () => {
    const sim = working();
    const r = sim.yard.stacks.flat().findIndex((x) => x.length > 0);
    expect(r).toBeGreaterThanOrEqual(0);
    expect(first(sim, (s) => { s.yard.maxTiers = s.yard.maxTiers.map(() => 0); })).toMatch(/too high/);
  });

  it('stands: occupied but booked by someone else', () => {
    const sim = working();
    let hit = '';
    run(sim, 3600, (s) => {
      if (hit) return;
      const st = s.layout.net.stands.find((x) => s.layout.net.cells[s.layout.net.links[x.link].cells[0].cell].owner !== -1);
      if (st) { st.bookedBy = 9999; hit = checkInvariants(s).join(' | '); }
    });
    expect(hit).toMatch(/occupied by \d+ but booked by 9999/);
  }, 60_000);

  it('rail: waiting on an idle crane', () => {
    const sim = working();
    const [a, b] = sim.cranes;
    expect(first(sim, (s) => {
      b.seqIdx = b.seq.length; b.program = null; b.railWait = null;
      a.railWait = { by: b.id, lo: a.x, hi: a.x, since: s.t - 200 };
    }, 120)).toMatch(/waiting \d+ min for STS\d, idle/);
  }, 60_000);

  it('rail: waiting on a crane not on the quay yet is not waiting on an idle one', () => {
    const sim = working();
    const [a, b] = sim.cranes;
    expect(first(sim, (s) => {
      b.seqIdx = b.seq.length; b.program = null; b.railWait = null; b.active = false;
      a.railWait = { by: b.id, lo: a.x, hi: a.x, since: s.t - 200 };
    }, 120)).not.toMatch(/waiting \d+ min for STS\d, idle/);
  }, 60_000);

  it('rail: a position beyond the rail\'s reach, and a split a crane can\'t reach', () => {
    let sim = working();
    expect(first(sim, (s) => { const o = s.railOrders[0]; if (o) o.reason = { k: 'impossible' } as typeof o.reason; })).toMatch(/beyond the rail's reach/);
    sim = working();
    // Only the split check: the rail's own "beyond reach" message is cleared each tick so it can't answer first.
    expect(first(sim, (s) => { const c = s.calls[s.activeCall]; c.berthX = c.x = 4000; s.railOrders.forEach((o) => { if (o.reason?.k === 'impossible') o.reason = null as unknown as typeof o.reason; }); }, 30)).toMatch(/split: STS\d can't reach position/);
  }, 60_000);

  it('traffic: stuck with no reason, stuck behind a vehicle that could move, a wait cycle, blocked 3 h', () => {
    const block = (v: Sim['tractors'][number]['veh'], since: number, cell: number, by = 'test') => { v.blockedBy = by; v.blockedSince = since; v.blockedCell = cell; };
    let sim = working();
    expect(first(sim, (s) => { block(s.tractors[0].veh, s.t - 700, -1); })).toMatch(/T\w* stuck in traffic for/);
    sim = working();
    expect(first(sim, (s) => {
      const [a, b] = s.tractors.map((t) => t.veh);
      b.v = 0; b.stopS = b.s + 50; b.blockedBy = null;
      block(a, s.t - 700, b.cells[b.firstHeld].cell);
    })).toMatch(/stuck for \d+s behind/);
    sim = working();
    expect(first(sim, (s) => {
      const [a, b] = s.tractors.map((t) => t.veh);
      block(a, s.t - 200, b.cells[b.firstHeld].cell); block(b, s.t - 200, a.cells[a.firstHeld].cell);
    })).toMatch(/deadlock: .* in a wait cycle/);
    sim = working();
    expect(first(sim, (s) => { block(s.tractors[0].veh, s.t - 3 * 3600 - 10, -1); })).toMatch(/blocked for \d+s/);
  }, 120_000);

  it('a wait for a release order that never ends (no longer exempt)', () => {
    const sim = working();
    expect(first(sim, (s) => { const v = s.tractors[0].veh; v.blockedBy = 'release order'; v.blockedSince = s.t - 3 * 3600 - 10; v.blockedCell = -1; s.cranes.forEach((c) => { c.downUntil = -1; }); })).toMatch(/waiting for a release order/);
  }, 60_000);

  it('a breakdown that never ends', () => {
    const sim = working();
    const cr = sim.cranes[0];
    expect(first(sim, (s) => { cr.downUntil = s.t - 120; }, 1)).toMatch(/breakdown should have ended/);
  }, 60_000);

  it('every crane thinks it has finished with work left: the ship may not sail', () => {
    const sim = working();
    const v = run(sim, 2 * 3600, (s) => { s.cranes.forEach((c) => { c.seqIdx = c.seq.length; c.program = null; c.railWait = null; }); });
    expect(v.join()).toMatch(/finishing with \d+ jobs not done/);
  }, 120_000);

  it('every crane finished but the ship never finishes: stall (finished cranes are no excuse)', () => {
    const sim = working();
    // The ship can't move on to finishing (its status check is stubbed out), so it sits there "working".
    (sim as unknown as { vesselLifecycle: () => void }).vesselLifecycle = () => {};
    const v = run(sim, 2 * 3600, (s) => { s.cranes.forEach((c) => { c.seqIdx = c.seq.length; c.program = null; c.railWait = null; }); });
    expect(v.join()).toMatch(/stall: nothing moved/);
  }, 120_000);

  it('safe spot: a tractor queued on the shared road behind another for the same crane', () => {
    const sim = working('three-crane');
    const lanes = new Set(sim.cranes.map((c) => c.lane));
    let hit = '';
    run(sim, 4 * 3600, (s) => {
      if (hit) return;
      const a = s.tractors.find((t) => t.leg === 'toCrane' && t.wi >= 0 && !lanes.has(s.traffic.currentLink(t.veh)) && !s.layout.poolStandLinks.has(s.traffic.currentLink(t.veh)));
      if (!a) return;
      // The one in front must not be waiting itself, or the staged block is a wait cycle (deadlock), not a queue.
      const b = s.tractors.find((t) => t !== a && t.wi >= 0 && s.wis[t.wi].crane === s.wis[a.wi].crane && !t.veh.blockedBy);
      if (!b) return;
      a.veh.blockedBy = 'traffic'; a.veh.blockedSince = s.t - 200; a.veh.blockedCell = b.veh.cells[b.veh.firstHeld].cell;
      hit = checkInvariants(s).join(' | ');
    });
    expect(hit).toMatch(/safe spot: T\w* queued on the shared road/);
  }, 120_000);

  it('safe spot: not when the front of the queue is on the road too (giving way at a merge, seed 162)', () => {
    const sim = working('three-crane');
    const lanes = new Set(sim.cranes.map((c) => c.lane));
    const off = (s: typeof sim, t: typeof sim.tractors[number]) => !lanes.has(s.traffic.currentLink(t.veh)) && !s.layout.poolStandLinks.has(s.traffic.currentLink(t.veh));
    let tried = false, errs: string[] = [];
    run(sim, 4 * 3600, (s) => {
      if (tried) return;
      const a = s.tractors.find((t) => t.leg === 'toCrane' && t.wi >= 0 && off(s, t) && s.wis[t.wi].order <= s.cranes[s.wis[t.wi].crane].releasedThrough);
      const b = a && s.tractors.find((t) => t !== a && t.wi >= 0 && s.wis[t.wi].crane === s.wis[a.wi].crane && off(s, t) && !t.veh.blockedBy);
      if (!a || !b) return;
      a.veh.blockedBy = 'traffic'; a.veh.blockedSince = s.t - 200; a.veh.blockedCell = b.veh.cells[b.veh.firstHeld].cell;
      errs = checkInvariants(s).filter((e) => e.startsWith('safe spot')); tried = true;
    });
    expect(tried).toBe(true);
    expect(errs).toEqual([]);
  }, 120_000);
});
