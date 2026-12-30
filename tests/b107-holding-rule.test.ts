import { expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { makeBot } from '../src/game/bots';

// #107 (M7 stations view): the holding area's release rule. 'Ship first' keeps trucks in the holding area while the
// ship's tractors need every free TP; 'Call forward' lets one truck go anyway; 'First come' (the default) is as before.
test('#107 Ship first holds trucks while tractors want the TPs, and a called truck goes anyway', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim; const bot = makeBot('good', 1);
  expect(s.truckRule).toBe('first');
  g.command({ type: 'TRUCK_RULE', rule: 'ship' });
  let heldSeen = 0, leftWhileHeld = 0, called = -1, calledLeft = false;
  const wasAt = new Set<number>();
  while (!s.stintEnded && !calledLeft) {
    bot.step(s, (c) => g.command(c));
    const held = s.heldForShip();
    s.step();
    for (const k of s.landside!.trucks) {
      if (k.state === 'atHold') { wasAt.add(k.id); if (k.waitReason?.includes('held for the ship')) heldSeen++; }
      // A truck may only leave the holding area for a TP when the rule let it (or it was called forward).
      if (k.state === 'toTP' && wasAt.has(k.id)) { wasAt.delete(k.id); if (held && !k.called) leftWhileHeld++; if (k.id === called) calledLeft = true; }
    }
    if (called < 0 && heldSeen > 0) {
      const k = s.landside!.trucks.find((x) => x.state === 'atHold' && x.waitReason?.includes('held for the ship'));
      if (k) { called = k.id; g.command({ type: 'TRUCK_CALL', truck: k.id }); }
    }
  }
  expect(heldSeen).toBeGreaterThan(0);
  expect(leftWhileHeld).toBe(0);
  expect(called).toBeGreaterThanOrEqual(0);
  expect(calledLeft).toBe(true);
}, 120000);

test('#107 calling forward a truck that is not in the holding area is refused', () => {
  const g = new GameLoop('yard-two-stint', 1); const s = g.sim;
  for (let i = 0; i < 600; i++) s.step();
  const k = s.landside!.trucks.find((x) => x.state !== 'atHold' && x.state !== 'toHold' && x.state !== 'waitHold');
  expect(k).toBeDefined();
  g.command({ type: 'TRUCK_CALL', truck: k!.id });
  s.step();
  expect(s.lastReject?.msg).toMatch(/not waiting in the holding area/);
});
