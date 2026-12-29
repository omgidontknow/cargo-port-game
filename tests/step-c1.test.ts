/**
 * Step C, C1 (docs/plans/done/STEP_C_PLAN.md §2, §10): the player's crane and tractor controls. Feed first (TR3 (b)'s
 * favoured crane), call a parked crane, release a crane with no bays left, gang hours, and fixed tractors shared by
 * need once a crane finishes (TR3 fixed (b3), BACKLOG #54). Each test has a check that fails when the rule is broken.
 */
import { describe, expect, it } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';

const working = (s: Sim) => s.calls[s.activeCall]?.status === 'working';
function untilWorking(s: Sim): void { while (!working(s) && s.t < 6 * 3600) s.run(60); }
function cmd(s: Sim, c: Parameters<Sim['dispatch']>[0]): string | null {
  const before = s.lastReject;
  s.dispatch(c); s.step();
  return s.lastReject !== before ? s.lastReject!.msg : null;
}
const holding = (s: Sim, id: number) => (s as unknown as { holding(c: unknown): number }).holding(s.cranes[id]);

describe('C1 feed first', () => {
  it('the crane fed first holds more tractors (must fail if the command is ignored)', () => {
    const avg = (feed: number | null) => {
      const s = createSim(scenarioById('crowded-rail'), 1);
      untilWorking(s);
      if (feed !== null) expect(cmd(s, { type: 'FEED_FIRST', crane: feed })).toBeNull();
      let sum = 0, n = 0;
      for (let k = 0; k < 90; k++) { s.run(60); if (!working(s)) break; sum += holding(s, 0); n++; }
      return sum / n;
    };
    const base = avg(null), fed = avg(0);
    expect(fed).toBeGreaterThan(base + 0.3);
  });

  it('is refused with fixed tractors and for a crane not working; -1 goes back to the long crane', () => {
    const s = createSim(scenarioById('breakdown'), 1);
    untilWorking(s);
    expect(cmd(s, { type: 'FEED_FIRST', crane: 1 })).toMatch(/pooled/);
    const p = createSim(scenarioById('three-crane'), 1);
    untilWorking(p);
    expect(cmd(p, { type: 'FEED_FIRST', crane: 2 })).toMatch(/not working/);
    expect(cmd(p, { type: 'FEED_FIRST', crane: 1 })).toBeNull();
    expect(p.favour).toBe(1);
    expect(cmd(p, { type: 'FEED_FIRST', crane: -1 })).toBeNull();
    expect(p.favour).toBe(-1);
  });
});

describe('C1 call and release a crane', () => {
  it('a called crane joins now and takes bays; its gang is paid from then (must fail if it waits for its slot)', () => {
    const s = createSim(scenarioById('three-crane'), 1);
    untilWorking(s);
    const j = s.cranes[2];
    expect(j.active).toBe(false);
    expect(j.joinAt).toBeGreaterThan(s.t + 3600);
    expect(cmd(s, { type: 'CALL_CRANE', crane: 2 })).toBeNull();
    expect(j.active).toBe(true);
    s.run(120);
    expect(j.seq.length - j.seqIdx).toBeGreaterThan(0);
    expect(j.stats.gang).toBeGreaterThan(0);
    expect(cmd(s, { type: 'CALL_CRANE', crane: 2 })).toMatch(/already working/);
  });

  it('release: refused while it has bays; once done, its gang stops and it takes no bays (must fail if still paid)', () => {
    const s = createSim(scenarioById('uneven-ship'), 1);
    untilWorking(s);
    expect(cmd(s, { type: 'RELEASE_CRANE', crane: 0 })).toMatch(/still has bays/);
    // Hand STS1's untouched bays to STS2, then wait for STS1 to finish what it has started.
    const call = s.calls[s.activeCall];
    for (let guard = 0; guard < 400; guard++) {
      const ps = s.cranePositions(s.cranes[0], s.cranes[0].seqIdx).filter((p) => s.movable(s.cranes[0], p));
      for (const p of ps) cmd(s, { type: 'MOVE_POS', pos: p, crane: 1 });
      const c0 = s.cranes[0];
      if (c0.seqIdx >= c0.seq.length && !(c0.program && !c0.yielding)) break;
      s.run(60);
    }
    expect(working(s)).toBe(true);
    s.run(120);
    const idleBefore = s.cranes[0].stats.gangIdle;
    expect(idleBefore).toBeGreaterThan(0);
    expect(cmd(s, { type: 'RELEASE_CRANE', crane: 0 })).toBeNull();
    const g = s.cranes[0].stats.gang, k = s.kpi.gang;
    s.run(600);
    expect(s.cranes[0].stats.gang).toBe(g);
    expect(s.kpi.gang - k).toBeCloseTo(600, 0); // STS2 alone
    // A released crane takes no bays until called back.
    const pos = s.cranePositions(s.cranes[1], s.cranes[1].seqIdx).filter((p) => s.movable(s.cranes[1], p));
    if (pos.length) expect(cmd(s, { type: 'MOVE_POS', pos: pos[0], crane: 0 })).toMatch(/not working/);
    expect(cmd(s, { type: 'RELEASE_CRANE', crane: 1 })).toMatch(/still has bays|last crane/);
    expect(call.status).toBe('working');
    expect(cmd(s, { type: 'CALL_CRANE', crane: 0 })).toBeNull();
    expect(s.cranes[0].active).toBe(true);
  });

  it('gang hours add up per crane and stop at the last box', () => {
    const s = createSim(scenarioById('uneven-ship'), 2);
    while (s.calls[0]?.status !== 'finishing' && s.t < 12 * 3600) s.run(300);
    const sum = s.cranes.reduce((a, c) => a + c.stats.gang, 0);
    expect(s.kpi.gang).toBeCloseTo(sum, 3);
    expect(s.kpi.gang).toBeGreaterThan(2 * 3600);
    const k = s.kpi.gang;
    s.run(600);
    expect(s.kpi.gang).toBe(k);
    // Gang shifts: one per crane per shift it was on the ship (paid whole), summed.
    expect(s.kpi.gangShifts).toBe(s.cranes.reduce((x, c) => x + c.stats.shifts, 0));
    expect(s.kpi.gangShifts).toBeGreaterThanOrEqual(s.cranes.filter((c) => c.stats.gang > 0).length);
  });
});

describe('C1 fixed tractors shared by need (#54, TR3 fixed (b3))', () => {
  it('once a crane finishes, the long crane gets its need first, the rest by need (must fail with an even split)', () => {
    let seen = 0, wrong = 0, differs = 0;
    for (const seed of [1, 2, 3]) {
      const s = createSim(scenarioById('soak-fixed'), seed);
      untilWorking(s);
      const sim = s as unknown as { longestWorking(): { id: number } | null; tractorsNeeded(c: unknown): number; nextUnassigned(c: unknown): unknown; fixedWant(): number[] | null };
      // STS1 finishes early: its untouched bays go to STS2 (your split).
      for (const p of s.cranePositions(s.cranes[0], s.cranes[0].seqIdx).filter((q) => s.movable(s.cranes[0], q))) cmd(s, { type: 'MOVE_POS', pos: p, crane: 1 });
      for (let k = 0; k < 600 && working(s); k++) {
        s.run(60);
        const done = s.cranes.some((c) => c.seq.length > 0 && c.seqIdx >= c.seq.length);
        const workingC = s.cranes.filter((c) => c.active && sim.nextUnassigned(c));
        const long = sim.longestWorking();
        if (!done || !long || workingC.length !== 2 || !workingC.some((c) => c.id === long.id)) continue;
        seen++;
        const n = s.tractors.length, other = workingC.find((c) => c.id !== long.id)!;
        const L = Math.min(n, Math.ceil(sim.tractorsNeeded(s.cranes[long.id])));
        const want = sim.fixedWant()!;
        // Its need, or one less when that would leave the other crane none (TR3 fixed (b2): at least one each).
        if (want[long.id] !== Math.min(L, n - 1)) wrong++;
        if (want[long.id] + want[other.id] !== n) wrong++;
        if (L !== Math.ceil(n / 2) && L !== Math.floor(n / 2)) differs++;
      }
    }
    expect(seen).toBeGreaterThan(10);
    expect(wrong).toBe(0);
    // The long crane's need is not just half the fleet, so the rule is not the even split by another name.
    expect(differs).toBeGreaterThan(0);
  });
});
