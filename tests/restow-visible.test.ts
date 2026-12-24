import { describe, expect, it } from 'vitest';
import { createSim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { makeQuayBot } from '../src/game/bots';
import { craneTag } from '../src/view/cranes';

/** Owner #67: a restow under way shows in the crane's tag and on the radio. */
describe('restow is visible while it happens', () => {
  it('crane tag "restow n/m", a radio line when the boxes are on the quay and when they are back on board', () => {
    const s = createSim(scenarioById('quay-night'), 1);
    const qb = makeQuayBot('best', 1);
    const tags = new Set<string>();
    while (s.t < 9 * 3600 && !(s.restow?.revealed && s.restow.wis.every((w) => s.wis[w].status === 'DONE'))) {
      qb.step(s, (c) => s.dispatch(c)); s.step();
      for (const cr of s.cranes) { const t = craneTag(s, cr).text; if (t.startsWith('restow')) tags.add(t); }
    }
    const rs = s.restow!;
    expect(rs.wis.every((w) => s.wis[w].status === 'DONE')).toBe(true);
    expect([...tags].some((t) => t.startsWith(`restow 1/${rs.wis.length}`))).toBe(true);
    const msgs = s.radio.calls.map((c) => c.msg);
    expect(msgs.some((m) => /Brennmark boxes are off .* on the quay/.test(m))).toBe(true);
    expect(msgs.some((m) => /Restow at .* done/.test(m))).toBe(true);
  });
});
