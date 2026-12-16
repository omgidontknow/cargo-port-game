import type { WI } from '../types';

/** Kinds of crane move the planner times separately (hold work is deeper and slower; covers are their own lift). */
export type MoveCat = 'DSCH_DECK' | 'DSCH_HOLD' | 'LOAD_DECK' | 'LOAD_HOLD' | 'HATCH';
export const MOVE_CATS: MoveCat[] = ['DSCH_DECK', 'DSCH_HOLD', 'LOAD_DECK', 'LOAD_HOLD', 'HATCH'];

export function moveCat(w: Pick<WI, 'kind' | 'deck'>): MoveCat {
  if (w.kind === 'HATCH_OFF' || w.kind === 'HATCH_ON') return 'HATCH';
  if (w.kind === 'DSCH') return w.deck ? 'DSCH_DECK' : 'DSCH_HOLD';
  return w.deck ? 'LOAD_DECK' : 'LOAD_HOLD';
}

/**
 * Prior seconds per move, before the terminal has history (INVENTED, A-036: set from the sim's own averages, so
 * the first ship's forecast is about right; tractor waits included, as a planner's "standard time" would be).
 */
export const PRIOR: Record<MoveCat, number> = { DSCH_DECK: 120, DSCH_HOLD: 125, LOAD_DECK: 160, LOAD_HOLD: 230, HATCH: 135 };

/**
 * The planner's standard times: running averages of how long each kind of move has taken here, all cranes together
 * (SIMPLIFIED, A-036: real planners use the terminal's historical productivity per crane and move type).
 * The mean runs over the first 60 moves of a kind, then follows the last ~60.
 */
export class StdTimes {
  mean: Record<MoveCat, number> = { ...PRIOR };
  n: Record<MoveCat, number> = { DSCH_DECK: 0, DSCH_HOLD: 0, LOAD_DECK: 0, LOAD_HOLD: 0, HATCH: 0 };

  observe(w: Pick<WI, 'kind' | 'deck'>, seconds: number): void {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return;
    const c = moveCat(w);
    this.n[c]++;
    this.mean[c] += (seconds - this.mean[c]) / Math.min(this.n[c], 60);
  }

  of(w: Pick<WI, 'kind' | 'deck'>): number { return this.mean[moveCat(w)]; }
}
