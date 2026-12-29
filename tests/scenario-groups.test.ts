/**
 * Scenario groups (owner, 2026-12-21): every scenario has one purpose. Acts are played in order; sandboxes are free
 * play with every control; test runs are what the checks run and are read-only in the game.
 */
import { describe, expect, it } from 'vitest';
import { createSim } from '../src/sim/sim';
import { SCENARIOS, SCENARIO_GROUPS, scenarioById } from '../src/sim/scenarios';
import { lanesHtml } from '../src/view/lanes';

const lanes = (id: string) => {
  const s = createSim(scenarioById(id), 1);
  while (s.calls[s.activeCall]?.status !== 'working') s.run(60);
  s.run(600);
  return lanesHtml(s, { open: true, sel: null, drag: null });
};
const controls = (h: string) => (h.match(/data-action="quay\.(?!lanes)[a-zA-Z]+/g) ?? []).length;

describe('scenario groups', () => {
  it('every scenario is in a group, with a label saying which', () => {
    for (const s of SCENARIOS) {
      expect(SCENARIO_GROUPS.map((g) => g.group)).toContain(s.group);
      const prefix = s.group === 'act' ? /^Act [IVX]+ · \d+[a-z]? / : s.group === 'sandbox' ? /^Sandbox: / : /^Test: /;
      expect(s.name, s.id).toMatch(prefix);
    }
  });

  it('acts are numbered in order with no gaps (a lettered Act, 3b, follows its number)', () => {
    const all = SCENARIOS.filter((s) => s.group === 'act').map((s) => /· (\d+)([a-z]?)/.exec(s.name)!);
    const n = all.filter((m) => !m[2]).map((m) => Number(m[1]));
    expect(n).toEqual(n.map((_, i) => i + 1));
    all.forEach((m, i) => { if (m[2]) expect(all[i - 1][1]).toBe(m[1]); });
  });

  it('a test run shows no controls; the same ship in the sandbox does (must fail if the test run is playable)', () => {
    expect(controls(lanes('three-crane'))).toBe(0);
    expect(controls(lanes('sb-three'))).toBeGreaterThan(0);
  });
});
