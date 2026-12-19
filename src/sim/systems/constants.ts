/** Constants and small helpers shared by the sim and its systems (moved out of sim.ts, overnight split). */
import EQ from '../../data/equipment.json';
import type { RailConfig } from '../quay/rail';

export const V = <T>(x: { value: T }) => x.value;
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
/** The rail rules' settings (RAIL_RULES.md; RR8 "setting off behind" is the CONVOY switch). */
export const RAIL_CFG: RailConfig = { gap: 20, min: 20, max: 395, behind: false };
/** Cranes set off behind a neighbour moving the same way (BACKLOG #26, RAIL_RULES RR8). On again in rail rework R6. */
export const CONVOY = true;
RAIL_CFG.behind = CONVOY;
/** Fixed tractors: serve the crane with fewest tractors on its work first. On again in rail rework R6. */
export const FAIR_FIXED = true;
/**
 * Yard rules Q1 option B (BACKLOG #53): a load's transfer point is taken when its tractor reaches the yard queue (the
 * last place before the yard road where it can wait off the road), not when it is dispatched. The box is still chosen
 * at dispatch, so the reach stacker digs it out while the tractor drives. If no transfer point of the box's zone is
 * free there, the tractor waits in a yard queue bay; if those are full too, it goes on round to the holding area.
 */
export const TP_ON_ARRIVAL = true;
/**
 * Yard rules Q1 "get a box" (with TP_ON_ARRIVAL; experiment): a load job goes out with no box. The tractor gets its box
 * and transfer point together at the yard queue (or where it is in the yard), as many sent per kind of box as there are
 * such boxes in the yard not yet spoken for.
 */
export const GET_A_BOX = true;
export const Z_CLEAR = 16; // STS travel height (box bottom), m above quay
export const Z_CHASSIS = 1.5; // box bottom on a chassis
export const Z_HATCH_SHIP = 1.0;
export const RS_CARRY_Z = 1.0;
/** A reach-stacker order: the same vocabulary for the player and the automatic driver. */
/** Crane wait reason when the yard queue is full (A-033). */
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
