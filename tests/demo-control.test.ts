import { describe, expect, it } from 'vitest';
import { ControlSim, START } from '../demos/control/sim';

function idle(s: ControlSim): void {
  while (!s.done) { s.step(); for (const c of s.calls) if (!c.answered) s.command({ c: 'answer', call: c.id, option: c.options[c.options.length - 1].id }); }
}
/** A reasonable controller: fixes the planner's flaws early and answers calls sensibly. */
function good(s: ControlSim, check?: () => void): void {
  while (!s.done) {
    // Cover the morning peak in block B with a machine from A, then send it back.
    if (s.t === START + 3600) s.command({ c: 'moveMachine', m: 1, block: 1 });
    if (s.t === START + 4 * 3600) s.command({ c: 'moveMachine', m: 1, block: 0 });
    s.step(); check?.();
    for (const c of s.calls) if (!c.answered) {
      const pick = c.id.startsWith('trouble') ? 'aside' : c.id.startsWith('late') ? 'accept' : c.id.startsWith('planner') ? 'reject' : c.options[c.options.length - 1].id;
      s.command({ c: 'answer', call: c.id, option: pick });
    }
  }
}
function invariants(s: ControlSim): void {
  for (const c of s.cranes) expect(c.done).toBeLessThanOrEqual(c.jobs.length);
  expect(s.cranes[0].tractors + s.cranes[1].tractors).toBe(10);
  for (const l of s.lanes) if (l.truck >= 0) expect(s.trucks[l.truck].state).toBe('lane');
  for (const m of s.machines) if (m.serving) expect(m.downUntil <= s.t || m.downUntil < 0).toBe(true);
}

describe('control room demo', () => {
  it('is deterministic from a seed and its command log', () => {
    const a = new ControlSim(11), b = new ControlSim(11);
    good(a);
    for (const e of a.log) { while (b.t < e.t) b.step(); expect(b.command(e.cmd)).toBeNull(); }
    while (!b.done) b.step();
    expect(b.lastBox).toBe(a.lastBox);
    expect(b.score()).toEqual(a.score());
  });
  for (let seed = 1; seed <= 30; seed++) {
    it(`seed ${seed}: the ship finishes even if no call is answered`, () => {
      const s = new ControlSim(seed); while (!s.done) s.step();
      expect(s.lastBox).toBeGreaterThan(0);
    });
  }
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`seed ${seed}: the ship finishes, invariants hold`, () => {
      const g = new ControlSim(seed); good(g, () => invariants(g));
      expect(g.lastBox).toBeGreaterThan(0);
      const n = new ControlSim(seed); idle(n);
      expect(n.lastBox).toBeGreaterThan(0);
    });
  }
  it('good play beats doing nothing on most seeds', () => {
    let wins = 0; const rows: string[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const g = new ControlSim(seed); good(g); const n = new ControlSim(seed); idle(n);
      const sg = g.score(), sn = n.score();
      rows.push(`${seed}: good ${sg.total} (late ${sg.late}, turn ${sg.avgTurn}) idle ${sn.total} (late ${sn.late}, turn ${sn.avgTurn})`);
      if (sg.total > sn.total) wins++;
    }
    console.log(rows.join('\n'));
    expect(wins).toBeGreaterThanOrEqual(7);
  });
});
