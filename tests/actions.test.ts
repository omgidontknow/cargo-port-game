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
    // Any action will do; the hold command is a test-only sim command (no player control).
    a.on('gate.admit', () => g.command(g.sim.crane.held ? { type: 'RELEASE_CRANE' } : { type: 'HOLD_CRANE' }));
    const viaKey = parseActionAttr(KEY_BINDINGS.a);
    a.trigger(viaKey.id, viaKey.args, 'keyboard');
    g.stepTicks(1);
    expect(g.sim.crane.held).toBe(true);
    a.trigger('gate.admit', {}, 'touch');
    g.stepTicks(1);
    expect(g.sim.crane.held).toBe(false);
    expect(g.log.map((c) => c.cmd.type)).toEqual(['HOLD_CRANE', 'RELEASE_CRANE']);
    expect(a.history.map((h) => h.source)).toEqual(['keyboard', 'touch']);
  });
  test('unhandled actions are reported, not thrown', () => {
    expect(new Actions().trigger('view.fit')).toBe(false);
  });
});
