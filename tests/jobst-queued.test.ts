import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { yardConsoleHtml, yardJobs } from '../src/view/yard';

// Owner (2027-01-01): a TP job queued for a machine but not yet being worked gets the outlined tag ("queued"); the
// one under way keeps the filled tag.
test('a queued TP job tag is marked queued; the job under way is not', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim; const r = s.rs[0];
  for (const m of s.rs) m.manual = true;
  // A ready drop that no machine is on or has queued (RS2 may have started one before the machines went manual).
  const free = (j: ReturnType<typeof yardJobs>[number]) => j.kind === 'drop' && j.ready && s.rs.every((m) => ![m.current, ...m.orders].some((o) => o && 'stand' in o && o.stand === j.stand));
  while (!yardJobs(s, 0).some(free) && s.t < 3 * 3600) s.step();
  const job = yardJobs(s, 0).find(free)!;
  const bays = s.yard.baysInZone(r.zone);
  // Any box to shift, and two empty stacks in other bays (the yard is fuller since the Feeder 300 loads).
  const slots = bays.flatMap((bay) => s.yard.stacks[bay].map((st, row) => ({ bay, row, n: st.length })));
  const from = slots.find((x) => x.n > 0)!;
  const empty = slots.filter((x) => x.n === 0 && x.bay !== from.bay);
  const to = empty[0], spot = empty.find((x) => x.bay !== to.bay)!;
  r.orders.push({ k: 'shift', from: { bay: from.bay, row: from.row }, to: { bay: to.bay, row: to.row } }, { k: 'take', stand: job.stand, to: { bay: spot.bay, row: spot.row } });
  s.step();
  expect(r.current?.k).toBe('shift');
  const ui = { rs: 0, job: null, src: null, plain: false, slots: false, focus: null, qsel: null };
  const html = yardConsoleHtml(s, ui as never, {} as never);
  expect(html).toMatch(/class="jobst queued"[^>]*>✓ RS1 has it/);
});
