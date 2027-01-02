/** Constants and small helpers shared by the sim and its systems (moved out of sim.ts, overnight split). */
import EQ from '../../data/equipment.json';
import type { RailConfig } from '../quay/rail';

export const V = <T>(x: { value: T }) => x.value;
import EQ_RS from '../../data/equipment.json';
/**
 * #109: what one box on top costs the reach stacker, as metres of laden carry (P3): a rehandle is a pick and a place
 * (two manoeuvres, lock and unlock, about two tiers of hoist each way) at laden speed. With equipment.json that is
 * about 370 m; it was 100, so a buried box 6 m away tied with a free one 106 m away (owner's playtest, 2026-12-30).
 * SIMPLIFIED (A-071).
 */
export const REHANDLE_M = (() => {
  const E = EQ_RS.reachStacker;
  const s = 2 * V(E.maneuverSeconds) + V(E.lockSeconds) + V(E.unlockSeconds) + (4 * 2.59) / V(E.hoistSpeedLaden);
  return Math.round(s * V(E.speedLaden));
})();
export const DT = V(EQ.sim.tickSeconds);
/** Smoothed average: a fifth of the way to each new sample. */
export const ewma = (avg: number, x: number) => avg + 0.2 * (x - avg);
/** Wait reason while a crane in convoy closes up to its spot behind the one ahead. */
/** Most tractors out on the quay for one crane (several cranes): one under it, two queued. INVENTED (A-041). */
export const RELEASED = 3;
/** Lane a crane's queue needs before the shared road, m: the queue limit of tractors nose to tail (follows RELEASED and
 * the tractor's length and gap). */
export const queueRoomNeeded = (): number => RELEASED * V(EQ.tractor.length) + (RELEASED - 1) * V(EQ.tractor.gap);
export const TRACTOR_LENGTH = V(EQ.tractor.length);
/** A stopped crane lets the empty tractor at the front of its queue go when it expects to wait longer than this many
 * of its round trips (owner, R6). INVENTED (A-041). */
export const LONG_WAIT_TRIPS = 1.5;
export const CLOSE_UP = 'closing up behind the crane ahead';
/** The rail rules' settings (RAIL_RULES.md). behind: cranes set off behind a neighbour moving the same way (RR8, BACKLOG #26). */
export const RAIL_CFG: RailConfig = { gap: 20, min: 20, max: 395, behind: true };
export const Z_CLEAR = 16; // STS travel height (box bottom), m above quay
export const Z_CHASSIS = 1.5; // box bottom on a chassis
export const Z_HATCH_SHIP = 1.0;
/** Restows via the quay (QUAY_EVENTS_PLAN §1): boxes land on the apron in a stack at this y, between the hatch-cover strip and the first lane (m). */
export const APRON_Y = 13.5;
/** Height of one box in an apron stack (m). */
export const BOX_H = 2.6;
export const RS_CARRY_Z = 1.0;
/** A reach-stacker order: the same vocabulary for the player and the automatic driver. */
/** Crane wait reason when the yard queue is full (A-033). */
/** YARD_RULES Q5: stack-choice cost per box due soon that a box not due soon would bury (INVENTED, A-044). */
export const DUE_SOON_COST = 600;
export const YARD_WAIT = 'waiting for yard (yard queue full)';
/** Laden tractors that may queue on the crane lane for a transfer point (INVENTED size, A-033). */
export const YARD_QUEUE_CAP = 4;
/**
 * Closest two STS crane centres may come on the rail (A-035): enough for cranes to work every other 40' position, with
 * one position between them (REAL rule of thumb, "about one bay"). The portal is drawn 19 m wide to suit (SIMPLIFIED).
 */
export const CRANE_GAP = 20;
/** The planner re-forecasts (refreshes planTimes) this often, s (INVENTED, A-036). */
export const REFORECAST_EVERY = 600;
/** Rail limits for crane centres along the quay. */
export const RAIL_MIN = 20, RAIL_MAX = 395;
/** Half a crane's portal along the quay, m (A-035: 19 m wide, so cranes 20 m apart can work every other 40 ft position). */
export const PORTAL_HALF = 9.5;

/** Pooled dispatch: share weight of the favoured crane (INVENTED, A-035). */
export const FAVOUR_WEIGHT = 1.6;

export function distribute(total: number, parts: number): number[] {
  const out = Array.from({ length: parts }, (_, i) => Math.floor(total / parts) + (i < total % parts ? 1 : 0));
  return out;
}

/** The lashers find damaged gear at a bay due at least this far ahead (INVENTED, A-052): before tractors are sent. */
export const LASH_MIN_AHEAD = 10 * 60;
/** Tractors are sent for a held bay this long before the hold lifts (INVENTED). */
export const LASH_LEAD = 3 * 60;
/** Odds that a crane called off unfinished maintenance breaks down later in the night (INVENTED, A-058). */
export const MAINT_FAIL_ODDS = 0.4;

/** #116: time in a series ship's window for her hatch covers and the crane's moves between bays (INVENTED, A-078). */
export const SHIP_ALLOW = 10 * 60;
/** #116: the crane rate (moves/h) a series ship's berth window is set from (INVENTED, A-078). */
export const shipRate = (sc: { yardSeries?: { rate?: number } }): number => sc.yardSeries?.rate ?? 22;
