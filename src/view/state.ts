/**
 * The view's shared state: the game being shown, the map renderer, view-only UI selections and the action registry.
 * Split out of main.ts (tidy 2026-12-29) so the drag, what-if and action modules can share it. Never part of the
 * simulation. `game` and `info` are live bindings: assign them only through setGame / setInfo.
 */
import type { GameLoop } from '../game/loop';
import { Actions } from '../input/actions';
import type { GateUi, YardUi } from './consoles';
import type { LaneUi } from './lanes';
import type { MgrUi } from './gangs';
import type { PlanUi } from './plan';
import type { Pick } from './inspect';
import { WorldRenderer } from './world';

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export const canvas = $<HTMLCanvasElement>('world');
export const renderer = new WorldRenderer(canvas);
renderer.mode = (() => { try { return localStorage.getItem('so.mapMode') === 'plan' ? 'plan' : 'schematic'; } catch { return 'schematic'; } })();
export const params = new URLSearchParams(location.search);

export let game = undefined as unknown as GameLoop;
export const setGame = (g: GameLoop): void => { game = g; };
/** What the map's info card shows (a tap on the map, a truck picked from the console). */
export let info: Pick | null = null;
export const setInfo = (p: Pick | null): void => { info = p; };

// View-only UI state (selections). Never part of the simulation.
export const PLAIN_KEY = 'stack-overflow/plain';
export const plainPref = () => params.get('plain') === '1' || (() => { try { return localStorage.getItem(PLAIN_KEY) === '1'; } catch { return false; } })();
const plainStart = plainPref();
export const gateUi: GateUi = { sel: null, plain: plainStart, answer: null, fixing: null, seen: new Set() };
export const YARD_SHIFTS_KEY = 'so.yardShifts';
export const yardShiftsDone = () => { try { return Number(localStorage.getItem(YARD_SHIFTS_KEY) ?? '0') || 0; } catch { return 0; } };
// Slot hints: on for the first yard shift, then off (owner decision 2026-12-14); the button switches them either way.
export const yardUi: YardUi = { qsel: null, job: null, src: null, plain: plainStart, slots: yardShiftsDone() === 0, focus: null };
// Crane lanes (step B): drag or tap a bay to the next crane; hand the split back.
export const laneUi: LaneUi = { open: matchMedia('(min-width: 901px)').matches, sel: null, drag: null };
// Act I · 4: planning the crane split before work starts (a draft in the view; sending it is a command).
export const planUi: PlanUi = { groups: null, sel: null, drag: null };
// E3: the shift manager's strip.
export const mgrUi: MgrUi = { sel: null };

// Actions: every input (mouse, keyboard, touch) goes through here.
export const actions = new Actions();
export const toast = (msg: string) => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout((toast as unknown as { h: number }).h); (toast as unknown as { h: number }).h = window.setTimeout(() => { t.hidden = true; }, 2500); };

/** E3: the berth your lanes and their buttons act on: berth 1 (controller), or the one the manager has stepped in at. */
export const foc = (): number => { const s = game?.sim; if (!s?.manager) return 0; return [...s.steppedIn].sort((a, b) => a - b)[0] ?? -1; };
/** Run fn in your lanes' berth (the manager not stepped in anywhere: berth 1, read only). */
export const atFoc = <T>(fn: () => T): T => game.sim.inBerth(Math.max(0, foc()), fn);
