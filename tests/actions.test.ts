import { describe, expect, test } from 'vitest';
import { Actions, KEY_BINDINGS, parseActionAttr } from '../src/input/actions';
import { GameLoop } from '../src/game/loop';

describe('input -> actions', () => {
  test('attribute parsing', () => {
    expect(parseActionAttr('time.speed:30')).toEqual({ id: 'time.speed', args: { n: 30 } });
    expect(parseActionAttr('overlay.toggle:paths')).toEqual({ id: 'overlay.toggle', args: { s: 'paths' } });
    expect(parseActionAttr('time.step')).toEqual({ id: 'time.step', args: {} });
  });
  test('keyboard and pointer trigger the same action and the same sim command', () => {
    const g = new GameLoop('default', 1);
    const a = new Actions();
    // Any action will do: here it sends a dev command that changes the sim (a breakdown after the current move).
    let minutes = 10;
    a.on('gate.admit', () => g.command({ type: 'DEV_BREAK', crane: 0, minutes: minutes++ }));
    const viaKey = parseActionAttr(KEY_BINDINGS.a);
    a.trigger(viaKey.id, viaKey.args, 'keyboard');
    g.stepTicks(1);
    const c = g.sim.cranes[0];
    expect(c.breakPending > 0 || c.downUntil >= 0).toBe(true); // broken now, or after its current move
    a.trigger('gate.admit', {}, 'touch');
    g.stepTicks(1);
    expect(g.log.map((c) => c.cmd)).toEqual([{ type: 'DEV_BREAK', crane: 0, minutes: 10 }, { type: 'DEV_BREAK', crane: 0, minutes: 11 }]);
    expect(a.history.map((h) => h.source)).toEqual(['keyboard', 'touch']);
  });
  test('unhandled actions are reported, not thrown', () => {
    expect(new Actions().trigger('view.fit')).toBe(false);
  });
});
