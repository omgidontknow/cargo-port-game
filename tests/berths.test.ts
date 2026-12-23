import { describe, expect, it } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';

/** Step D, D0: berths each hold one ship and their own cranes. The berth invariants, must pass and must fail. */
describe('berths (D0)', () => {
  const at = (id: string, mins: number) => { const s = createSim(scenarioById(id)!, 1); while (s.t < mins * 60) s.step(); return s; };

  it('the ship is at berth 1, its cranes work it, and each crane asks its own ship', () => {
    const s = at('sb-three', 40);
    expect(s.berths).toHaveLength(1);
    expect(s.berths[0].call).toBe(s.activeCall);
    expect(s.berths[0].cranes.map((c) => c.id)).toEqual(s.cranes.map((c) => c.id));
    expect(s.berths[0].cranes).not.toBe(s.cranes); // its own list, so a crane can move berth (D3)
    for (const c of s.cranes) expect(s.callOf(c)).toBe(s.calls[s.activeCall]);
    expect(checkInvariants(s).filter((v) => /berth|call .*index|listed/.test(v))).toEqual([]);
  });

  it('must fail: a crane listed at no berth, or a call out of order', () => {
    const s = at('sb-three', 40);
    s.berths[0].cranes.pop();
    expect(checkInvariants(s).some((v) => v.includes('not listed once at its berth'))).toBe(true);
    const t = at('sb-three', 40);
    t.calls[0].id = 5;
    expect(checkInvariants(t).some((v) => v.includes('id 5 at index 0'))).toBe(true);
  });
});
