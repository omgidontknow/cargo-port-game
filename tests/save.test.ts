import { describe, expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { autosave, AUTOSAVE_KEY, KV, loadSave, makeSave, parseSave, readAutosave, SaveError, SAVE_SCHEMA } from '../src/game/save';
import { FIXTURES } from '../src/data/fixtures';

function memKV(): KV & { m: Map<string, string> } { const m = new Map<string, string>(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; }

describe('save / load', () => {
  test('round trip through JSON restores the exact game state (replay)', () => {
    const g = new GameLoop('default', 4);
    g.stepTicks(5000);
    g.command({ type: 'DEV_BREAK', crane: 0, minutes: 5 });
    g.stepTicks(700);
    g.command({ type: 'DEV_BREAK', crane: 0, minutes: 5 });
    g.stepTicks(1300);
    const json = JSON.stringify(makeSave(g));
    const h = loadSave(parseSave(json));
    expect(h.sim.tick).toBe(g.sim.tick);
    expect(h.sim.fingerprint()).toBe(g.sim.fingerprint());
    // and they stay identical afterwards
    g.stepTicks(2000); h.stepTicks(2000);
    expect(h.sim.fingerprint()).toBe(g.sim.fingerprint());
  });

  test('schema is versioned and validated', () => {
    const s = makeSave(new GameLoop('default', 1));
    expect(s.schema).toBe(SAVE_SCHEMA);
    expect(() => parseSave('not json')).toThrow(SaveError);
    expect(() => parseSave({ ...s, game: 'other' })).toThrow(/not a Stack Overflow save/);
    expect(() => parseSave({ ...s, schema: 99 })).toThrow(/newer version/);
    expect(() => parseSave({ ...s, tick: -1 })).toThrow(/damaged/);
    expect(() => parseSave({ ...s, commands: [{ tick: 1 }] })).toThrow(/command log/);
  });

  test('migrations upgrade old saves step by step', () => {
    // Pretend the current schema is 3 and an old v1 save arrives: v1 -> v2 -> v3.
    const s = makeSave(new GameLoop('default', 1)) as unknown as Record<string, unknown>;
    const old = { ...s, schema: 1, rngSeed: 9 }; delete (old as Record<string, unknown>).seed;
    const chain = {
      1: (o: Record<string, unknown>) => ({ ...o, seed: o.rngSeed }),
      2: (o: Record<string, unknown>) => ({ ...o, speed: 30 }),
    };
    const up = parseSave(old, chain, 3);
    expect(up.seed).toBe(9);
    expect(up.speed).toBe(30);
    expect(() => parseSave({ ...old }, { 1: chain[1] }, 3)).toThrow(/No migration from schema 2/);
  });

  test('autosave to key-value storage', () => {
    const kv = memKV();
    expect(readAutosave(kv)).toBeNull();
    const g = new GameLoop('starved', 2); g.stepTicks(1234);
    autosave(kv, g);
    const s = readAutosave(kv)!;
    expect(s.tick).toBe(1234);
    expect(s.scenario).toBe('starved');
    kv.setItem(AUTOSAVE_KEY, '{broken');
    expect(readAutosave(kv)).toBeNull();
  });

  test('all fixtures parse and load deterministically', () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(4);
    for (const f of FIXTURES.filter((x) => x.save.tick <= 20000)) {
      const a = loadSave(f.save), b = loadSave(f.save);
      expect(a.sim.fingerprint(), f.id).toBe(b.sim.fingerprint());
      expect(a.sim.tick).toBe(f.save.tick);
    }
  });
});

describe('sim version in saves', () => {
  test('a save keeps the sim hash through parsing, so a same-sim autosave resumes', async () => {
    const { GameLoop } = await import('../src/game/loop');
    const { makeSave, parseSave, sameSim } = await import('../src/game/save');
    const g = new GameLoop('default', 1);
    const s = parseSave(JSON.stringify(makeSave(g)));
    expect(sameSim(s)).toBe(true);
    const old = parseSave(JSON.stringify({ ...makeSave(g), sim: undefined }));
    expect(sameSim(old)).toBe(false);
    const other = parseSave(JSON.stringify({ ...makeSave(g), sim: 'abc' }));
    expect(sameSim(other)).toBe(false);
  });
});
