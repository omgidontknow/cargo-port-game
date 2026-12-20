import type { WI } from '../types';
import { TP_ON_ARRIVAL, GET_A_BOX } from '../systems/constants';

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
/** Prior own-cycle seconds per move, no waiting (INVENTED, A-036: about the sim's crane-only cycle). */
export const OWN_PRIOR: Record<MoveCat, number> = { DSCH_DECK: 95, DSCH_HOLD: 105, LOAD_DECK: 95, LOAD_HOLD: 110, HATCH: 120 };

/** Prior wait per move per crane working: the standard time's waiting part, as if two cranes were working (INVENTED, A-036). */
export const WAIT_PER_PRIOR: Record<MoveCat, number> = { DSCH_DECK: 12.5, DSCH_HOLD: 10, LOAD_DECK: 32.5, LOAD_HOLD: 60, HATCH: 7.5 };

/**
 * Prior seconds a yard transfer point is taken per export box (FORECAST_SPEC FC4, BACKLOG #52; INVENTED, A-040: about
 * the sim's own average, from the tractor being sent to the stand until it has left with the box).
 */
/** About 385 s with the transfer point booked at dispatch; about 265 s when it is taken at the yard queue (yard rules Q1 B);
 * with GET_A_BOX it is timed from the tractor's arrival at the stand (the hand-over), about 210 s. */
export const FEED_PRIOR = TP_ON_ARRIVAL ? (GET_A_BOX ? 210 : 270) : 380;

/** The prior standard time counts as this many moves (INVENTED, A-036). */
export const PRIOR_WEIGHT = 10;

/** Weight of the newest move in a crane's pace (INVENTED, A-036). */
export const PACE_RATE = 0.1;

export class StdTimes {
  mean: Record<MoveCat, number> = { ...PRIOR };
  n: Record<MoveCat, number> = { DSCH_DECK: 0, DSCH_HOLD: 0, LOAD_DECK: 0, LOAD_HOLD: 0, HATCH: 0 };

  /** Each crane's recent pace against the standard (1 = standard; 1.2 = taking 20% longer), last ~10 moves. */
  pace: number[] = [];

  /** The crane's own cycle per kind of move, waits taken out: how fast it goes once tractors are plentiful. */
  own: Record<MoveCat, number> = { ...OWN_PRIOR };
  nOwn: Record<MoveCat, number> = { DSCH_DECK: 0, DSCH_HOLD: 0, LOAD_DECK: 0, LOAD_HOLD: 0, HATCH: 0 };

  /**
   * Waiting per move, per crane working at the time (rail rework R6 forecast fix): cranes working together share the tractors and
   * the yard, so a move's wait grows with how many cranes are working. The forecast multiplies this back up by the
   * cranes it expects working at that point (SIMPLIFIED, A-036: waits taken as proportional to cranes working).
   */
  waitPer: Record<MoveCat, number> = { ...WAIT_PER_PRIOR };
  nWait: Record<MoveCat, number> = { DSCH_DECK: 0, DSCH_HOLD: 0, LOAD_DECK: 0, LOAD_HOLD: 0, HATCH: 0 };

  /**
   * Seconds a yard transfer point is taken per export box (BACKLOG #52): from the moment a tractor is sent to it for a
   * load until it has left with the box, measured like the standard times. One transfer point per zone, so this is how
   * fast a zone can feed the ship (the forecast's yard feed, FC4). Taking the stand from dispatch, not arrival, is the
   * sim's booking rule; the planner times what the yard really does.
   */
  feed = FEED_PRIOR;
  nFeed = 0;
  observeFeed(seconds: number): void {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return;
    this.nFeed++;
    this.feed += (seconds - this.feed) / Math.min(this.nFeed + PRIOR_WEIGHT, 60);
  }

  observe(w: Pick<WI, 'kind' | 'deck'>, seconds: number, crane = -1, waited = 0, cranesWorking = 1): void {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return;
    const c = moveCat(w);
    const own = seconds - waited;
    // The prior counts as PRIOR_WEIGHT moves, so a few slow first moves don't swing the estimate.
    if (waited >= 0 && own > 0) { this.nWait[c]++; this.waitPer[c] += (waited / Math.max(1, cranesWorking) - this.waitPer[c]) / Math.min(this.nWait[c] + PRIOR_WEIGHT, 60); }
    if (own > 0) { this.nOwn[c]++; this.own[c] += (own - this.own[c]) / Math.min(this.nOwn[c] + PRIOR_WEIGHT, 60); }
    if (crane >= 0) {
      const r = Math.max(0.5, Math.min(3, seconds / this.mean[c]));
      this.pace[crane] = (this.pace[crane] ?? 1) + (r - (this.pace[crane] ?? 1)) * PACE_RATE;
    }
    this.n[c]++;
    this.mean[c] += (seconds - this.mean[c]) / Math.min(this.n[c] + PRIOR_WEIGHT, 60);
  }

  /** A copy (the planner's snapshot: see Sim.planTimes). */
  clone(): StdTimes {
    const c = new StdTimes();
    c.mean = { ...this.mean }; c.n = { ...this.n }; c.own = { ...this.own }; c.nOwn = { ...this.nOwn }; c.pace = [...this.pace]; c.waitPer = { ...this.waitPer }; c.nWait = { ...this.nWait }; c.feed = this.feed; c.nFeed = this.nFeed;
    return c;
  }

  of(w: Pick<WI, 'kind' | 'deck'>): number { return this.mean[moveCat(w)]; }

  /** A crane's own cycle for a move (no waiting). */
  ownOf(w: Pick<WI, 'kind' | 'deck'>): number { return this.own[moveCat(w)]; }

  /** Expected waiting per move for each crane working (see waitPer). */
  waitOf(w: Pick<WI, 'kind' | 'deck'>): number { return this.waitPer[moveCat(w)]; }

  /** A crane's expected seconds for a move: the standard time at its recent pace. */
  forCrane(w: Pick<WI, 'kind' | 'deck'>, crane: number): number { return this.mean[moveCat(w)] * (this.pace[crane] ?? 1); }
}
