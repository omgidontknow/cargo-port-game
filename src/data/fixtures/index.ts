import { parseSave, Save } from '../../game/save';

/** Preset scenarios for the dev menu and the headless harness. Each fixture is a save file. */
const files = import.meta.glob('./*.json', { eager: true, import: 'default' }) as Record<string, Record<string, unknown>>;

export interface Fixture { id: string; name: string; save: Save }

export const FIXTURES: Fixture[] = Object.values(files)
  .map((raw) => ({ id: String(raw.id), name: String(raw.name), save: parseSave(raw) }))
  .sort((a, b) => a.id.localeCompare(b.id));
