import { GameLoop, LoggedCommand } from './loop';

/**
 * Save format (docs/testing.md). A save is the scenario + seed + command log + tick: the sim is
 * deterministic, so loading = replaying. Versioned from day one; MIGRATIONS upgrade old saves.
 */
export const SAVE_SCHEMA = 1;
export const GAME_ID = 'stack-overflow';
export const AUTOSAVE_KEY = 'stack-overflow/autosave';

export interface SaveV1 {
  schema: 1;
  game: typeof GAME_ID;
  savedAt: string;
  build: string;
  /** Hash of the sim code that made it (optional: older saves lack it). Replays match only on the same sim. */
  sim?: string;
  scenario: string;
  seed: number;
  tick: number;
  speed: number;
  commands: LoggedCommand[];
}
export type Save = SaveV1;

/** MIGRATIONS[n] upgrades a schema-n save to schema n+1. Never edit an existing entry; only append. */
export type Migration = (old: Record<string, unknown>) => Record<string, unknown>;
export const MIGRATIONS: Record<number, Migration> = {};

export function makeSave(g: GameLoop, build = BUILD): Save {
  return {
    schema: 1, game: GAME_ID, savedAt: new Date().toISOString(), build, sim: SIM,
    scenario: g.scenarioId, seed: g.seed, tick: g.sim.tick, speed: g.speed, commands: g.log.map((c) => ({ tick: c.tick, cmd: { ...c.cmd } })),
  };
}

export class SaveError extends Error {}

/** Parse, validate and migrate any supported save to the current schema. */
export function parseSave(input: string | unknown, migrations: Record<number, Migration> = MIGRATIONS, current = SAVE_SCHEMA): Save {
  let raw: unknown = input;
  if (typeof input === 'string') {
    try { raw = JSON.parse(input); } catch { throw new SaveError('Not a valid save file (bad JSON).'); }
  }
  if (!raw || typeof raw !== 'object') throw new SaveError('Not a save file.');
  let obj = raw as Record<string, unknown>;
  if (obj.game !== GAME_ID) throw new SaveError('This file is not a Stack Overflow save.');
  let v = Number(obj.schema);
  if (!Number.isInteger(v) || v < 1) throw new SaveError('Save has no schema version.');
  if (v > current) throw new SaveError(`Save is from a newer version (schema ${v}); this build reads up to ${current}.`);
  while (v < current) {
    const m = migrations[v];
    if (!m) throw new SaveError(`No migration from schema ${v}.`);
    obj = m(obj);
    v++;
    obj.schema = v;
  }
  return validateV1(obj);
}

function validateV1(o: Record<string, unknown>): Save {
  const bad = (f: string) => { throw new SaveError(`Save is damaged: ${f}.`); };
  if (typeof o.scenario !== 'string') bad('scenario');
  if (!Number.isFinite(o.seed)) bad('seed');
  if (!Number.isInteger(o.tick) || (o.tick as number) < 0) bad('tick');
  if (!Array.isArray(o.commands)) bad('commands');
  for (const c of o.commands as unknown[]) {
    const e = c as LoggedCommand;
    if (!e || !Number.isInteger(e.tick) || !e.cmd || typeof e.cmd.type !== 'string') bad('command log');
  }
  return {
    schema: 1, game: GAME_ID, savedAt: String(o.savedAt ?? ''), build: String(o.build ?? ''),
    ...(typeof o.sim === 'string' ? { sim: o.sim } : {}),
    scenario: o.scenario as string, seed: o.seed as number, tick: o.tick as number,
    speed: Number.isFinite(o.speed) ? (o.speed as number) : 5, commands: o.commands as LoggedCommand[],
  };
}

export function loadSave(s: Save): GameLoop {
  const g = GameLoop.replay(s.scenario, s.seed, s.commands, s.tick);
  g.speed = s.speed;
  return g;
}

export const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
declare const __BUILD__: string;
export const SIM = typeof __SIM__ !== 'undefined' ? __SIM__ : 'dev';
declare const __SIM__: string;
/** Would this save replay into the same game on this build? (Different sim code = a different game.) */
export function sameSim(s: Save): boolean { return s.sim === SIM; }

/** Storage adapter (localStorage in the browser, a Map in tests). */
export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export function autosave(kv: KV, g: GameLoop): void { kv.setItem(AUTOSAVE_KEY, JSON.stringify(makeSave(g))); }
export function readAutosave(kv: KV): Save | null {
  const s = kv.getItem(AUTOSAVE_KEY);
  if (!s) return null;
  try { return parseSave(s); } catch { return null; }
}
