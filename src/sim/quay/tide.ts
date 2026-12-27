/**
 * Step E, E1: tide-bound ships and the line's sail-short rule (STEP_E_PLAN §3).
 *
 * REAL: a deep-draught ship that can only leave on the tide must sail inside its tide window; miss it and the next
 * high water is about 12 h 25 min later (semi-diurnal tides). A ship needn't be fully loaded to sail: when time runs
 * out the line (not the terminal) can decide to sail short, leaving exports for the next call; imports are normally
 * all discharged first (from the shift manager demo, decisions 2026-12-17). INVENTED (A-062): each line's rule (sail
 * short if every import is off and no more than N exports are left), the times in each scenario's tide windows.
 *
 * A tide-bound ship's sailBy is her tide's close; her deadline (last box) is the usual 20 min before it (lashing
 * check, pilot, lines off). At the deadline, if she isn't finished, her line applies its rule: sail short (the loads
 * not yet on their way are left in the yard), or keep her for the next tide (her window moves on 12 h 25 min).
 */
import type { Sim } from '../sim';
import type { VesselCall } from '../types';
import { lastBox, type CranePlan } from './forecast';
import { hhmm } from './supervisor';

/** The next high water, about this long after the last (REAL: semi-diurnal tides, ~12 h 25 min apart). */
export const TIDE_GAP = (12 * 60 + 25) * 60;
/** Her line decides this long before her last-box time, so the boxes already on their way are landed by then (INVENTED, A-062). */
export const LINE_DECIDES = 10 * 60;
/** A tide-bound ship can sail from this long before her tide closes (INVENTED, A-062: deep water for about 2 h before the close). */
export const TIDE_OPEN = 2 * 3600;
/** Last box to lines off (the lifecycle's finishing time): the deadline is this long before the tide closes. */
export const SAIL_PREP = 20 * 60;

/** What will happen at her tide: she makes it, her line sails short (~left exports stay), or she misses it. */
export interface TideOutcome { kind: 'makes' | 'short' | 'misses'; left: number; imports: number; at: number }

const isMove = (k: string) => k === 'DSCH' || k === 'LOAD';

/** Her deadline from her tide's close (rounded down to 5 min, so the last box is never past it). */
export const tideDeadline = (sailBy: number): number => Math.floor((sailBy - SAIL_PREP) / 300) * 300;

/**
 * The outcome a plan leads to (for the forecast, the lanes and every preview): the moves forecast after her deadline
 * are her loads first (a position loads after it discharges), then any discharges still to do.
 */
export function tideOutcome(sim: Sim, call: VesselCall, plans: CranePlan[]): TideOutcome | null {
  if (!call.tide || call.deadline < 0) return null;
  const at = call.deadline - LINE_DECIDES, last = lastBox(plans);
  if (!Number.isFinite(last) || last <= call.deadline) return { kind: 'makes', left: 0, imports: 0, at };
  let after = 0;
  for (const p of plans) for (const c of p.chips) {
    if (c.end <= at || c.end <= c.start) continue;
    after += c.moves * Math.min(1, (c.end - Math.max(at, c.start)) / (c.end - c.start));
  }
  const loads = sim.wis.filter((w) => w.call === call.id && w.kind === 'LOAD' && w.status !== 'DONE').length;
  const left = Math.round(Math.min(loads, after)), imports = Math.max(0, Math.round(after - loads));
  return { kind: imports === 0 && left <= call.tide.rule ? 'short' : 'misses', left, imports, at };
}

/** "sails short ~12" / "misses the 05:40 tide" / "makes the tide", for the lanes and previews. */
export function tideText(o: TideOutcome | null, call: VesselCall): string {
  if (!o) return '';
  if (o.kind === 'makes') return `makes the ${hhmm(call.sailBy)} tide`;
  if (o.kind === 'short') return `sails short ~${o.left} export${o.left === 1 ? '' : 's'}`;
  return `misses the ${hhmm(call.sailBy)} tide`;
}

/** Each tick for a tide-bound ship being worked: just before her deadline her line decides. */
export function tideTick(sim: Sim, call: VesselCall): void {
  const td = call.tide;
  if (!td || call.status !== 'working' || call.deadline < 0 || sim.t < call.deadline - LINE_DECIDES || td.decided === call.deadline) return;
  td.decided = call.deadline;
  const open = sim.wis.filter((w) => w.call === call.id && isMove(w.kind) && w.status !== 'DONE');
  const imports = open.filter((w) => w.kind === 'DSCH').length, loads = open.filter((w) => w.kind === 'LOAD');
  const who = `${call.line} ops`;
  if (!open.length) return;
  if (imports === 0 && loads.length <= td.rule) {
    // Sail short: the loads not yet on their way stay in the yard; the ones on a tractor or under the crane go aboard.
    const left = loads.filter((w) => w.status === 'PLANNED' && w.crane >= 0);
    for (const w of left) sim.shortShip(w.id);
    td.short += left.length;
    sim.log('vessel', `${call.line}: ${call.name} sails short on the ${hhmm(call.sailBy)} tide, ${left.length} export${left.length === 1 ? '' : 's'} left for her next call`);
    sim.radio.announce(who, `${call.name} goes on the tide. Leave the ${left.length} export${left.length === 1 ? '' : 's'} still in the yard: they'll go on her next call.`, 'warn', null);
    return;
  }
  // Her line keeps her for the next tide: everything stays in; the berth stays hers till then.
  const was = call.sailBy;
  td.misses++;
  call.sailBy += TIDE_GAP;
  call.deadline = tideDeadline(call.sailBy);
  sim.log('vessel', `${call.line}: ${call.name} misses the ${hhmm(was)} tide (${imports ? `${imports} imports still aboard` : `${loads.length} exports left, more than ${td.rule}`}); next tide ${hhmm(call.sailBy)}`);
  sim.radio.announce(who, `${call.name} has missed the ${hhmm(was)} tide: ${imports ? `${imports} imports still aboard, we won't sail with those` : `${loads.length} exports to come, too many to leave`}. She'll go on the ${hhmm(call.sailBy)} tide.`, 'bad', null);
}
