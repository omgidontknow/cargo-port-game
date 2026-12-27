import { expect, test } from 'vitest';
import { Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';

// D6: the ship-timing invariants catch what they should (must-fail checks).
const working = () => { const s = new Sim(scenarioById('two-ships'), 1); while (!s.calls.some((c) => c.moves > 3) && s.t < 4 * 3600) s.step(); return s; };

test('a clean two-berth run passes', () => expect(checkInvariants(working())).toEqual([]));
test('a ship worked before she berthed fails', () => {
  const s = working(); const c = s.calls.find((x) => x.moves > 0)!;
  c.status = 'approaching';
  expect(checkInvariants(s).join(' ')).toMatch(/worked before she berthed/);
});
test('moves without a first move fails', () => {
  const s = working(); s.calls.find((x) => x.moves > 0)!.tFirstMove = -1;
  expect(checkInvariants(s).join(' ')).toMatch(/moves but first move/);
});
test('a last move before the first fails', () => {
  const s = working(); const c = s.calls.find((x) => x.moves > 0)!;
  c.tLastMove = c.tFirstMove - 60;
  expect(checkInvariants(s).join(' ')).toMatch(/times out of order/);
});
test('letting go before the last box fails', () => {
  const s = working(); const c = s.calls.find((x) => x.moves > 0)!;
  c.tLetGo = c.tLastMove - 60;
  expect(checkInvariants(s).join(' ')).toMatch(/let go before her last box/);
});
