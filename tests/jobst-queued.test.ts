import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { yardConsoleHtml, yardJobs } from '../src/view/yard';

// Owner (2027-01-01): a TP job queued for a machine but not yet being worked gets the outlined tag ("queued"); the
// one under way keeps the filled tag.
test('a queued TP job tag is marked queued; the job under way is not', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim; const r = s.rs[0];
  for (const m of s.rs) m.manual = true;
  while (!yardJobs(s, 0).some((j) => j.kind === 'drop' && j.ready) && s.t < 3 * 3600) s.step();
  const job = yardJobs(s, 0).find((j) => j.kind === 'drop' && j.ready)!;
  const bays = s.yard.baysInZone(r.zone);
  const from = bays.find((b) => s.yard.stacks[b][0].length > 0)!, to = bays.find((b) => b !== from && s.yard.stacks[b][2].length === 0)!;
  const spot = bays.find((b) => b !== from && b !== to && s.yard.stacks[b][1].length === 0)!;
  r.orders.push({ k: 'shift', from: { bay: from, row: 0 }, to: { bay: to, row: 2 } }, { k: 'take', stand: job.stand, to: { bay: spot, row: 1 } });
  s.step();
  expect(r.current?.k).toBe('shift');
  const ui = { rs: 0, job: null, src: null, plain: false, slots: false, focus: null, qsel: null };
  const html = yardConsoleHtml(s, ui as never, {} as never);
  expect(html).toMatch(/class="jobst queued"[^>]*>✓ RS1 has it/);
});
