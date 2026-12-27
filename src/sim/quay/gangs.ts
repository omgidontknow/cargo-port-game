/**
 * Step E, E0: gangs as a quay-wide pool (STEP_E_PLAN §3).
 *
 * REAL: dock gangs are ordered per shift and paid for the whole shift whether or not they work (02_DOMAIN_REFERENCE
 * §8 [33]); a crane works only with a gang; a gang can be sent from one crane to another; an extra gang can be called
 * out on overtime. SIMPLIFIED: gangs are interchangeable; a move between cranes is a fixed walk; the next shift's
 * gang relieves this shift's at the crane, so a crane keeps working across the change if the new shift has enough
 * gangs. INVENTED (A-061): the walk (15 min), the call-out's travel time (45 min) and its 4 h minimum.
 *
 * Off unless the scenario orders gangs (`scenario.gangs`): then today's one-gang-per-crane rules (C1, C2) apply as
 * before. A crane holds a gang while it is active, or while a gang is on its way to it (`joinAt`, which the forecast
 * already knows). A walking or travelling gang is the crane's `joinAt`; its crane joins the ship when it arrives.
 */
import type { Crane, Sim } from '../sim';
import { shiftChanges, shiftIndex } from '../../data/shifts';
import { charge, chargeOvertime, closeOvertime } from '../ledger';
import { GANG_SHIFT_GBP, OVERTIME_HOUR_GBP } from '../../data/costs';
import { hhmm } from './supervisor';

/** A gang sent to another crane walks this long (INVENTED, A-061). */
export const GANG_WALK = 15 * 60;
/** An overtime gang called out from home gets in after this long (INVENTED, A-061). */
export const CALLOUT_TRAVEL = 45 * 60;
/** A call-out is paid at least this long from when it gets in (INVENTED, A-061). */
export const CALLOUT_MIN = 4 * 3600;

/** An overtime gang called out this shift: for `crane`, in at `at`, paid till at least `paidTo`, home at `until`. */
export interface Callout { crane: number; at: number; paidTo: number; until: number; called: number }

export interface GangPool {
  /** The shift last paid for (shiftIndex). */
  shift: number;
  /** Gangs ordered for that shift. */
  size: number;
  /** This shift's call-outs (they go home at the next shift change). */
  callouts: Callout[];
  /** E4: the scenario's sick gang has gone home (its shift is one short). */
  sick?: boolean;
}

export const poolOn = (sim: Sim): boolean => !!sim.pool;

/** Gangs ordered for shift `sh` (the scenario's list from the first shift on; its last number repeats). */
export function gangsFor(sim: Sim, sh: number): number {
  const g = sim.scenario.gangs!;
  const i = Math.max(0, sh - shiftIndex(0));
  return g[Math.min(i, g.length - 1)];
}

/** Does this crane hold a gang (working, or one on its way)? */
export const holds = (cr: Crane): boolean => cr.active || cr.joinAt >= 0;

/** Does this crane have a gang, or one promised (another crane's gang coming once its bay in hand is done)? */
export const taken = (sim: Sim, cr: Crane): boolean => holds(cr) || sim.cranes.some((c) => c.gangTo === cr.id);

/** Gangs on the quay this shift: the ordered ones plus call-outs not yet home. */
export function gangsOn(sim: Sim): number {
  const p = sim.pool!;
  return p.size + p.callouts.filter((c) => sim.t < c.until).length;
}

/** Gangs free for a crane now (ordered and called out, less the ones cranes hold). */
export function freeGangs(sim: Sim): number {
  return gangsOn(sim) - sim.cranes.filter(holds).length;
}

/** The pool for a new sim (scenario.gangs set): every crane not listed as parked starts with a gang. */
export function startPool(sim: Sim): GangPool | null {
  if (!sim.scenario.gangs) return null;
  for (const id of sim.scenario.parked ?? []) { const cr = sim.cranes[id]; if (cr) { cr.active = false; cr.joinAt = -1; } }
  // The first shift is paid on the first tick (poolTick).
  return { shift: -1e9, size: 0, callouts: [] };
}

/** Pay the shift's ordered gangs (at the start, then at each shift change). */
function payShift(sim: Sim, sh: number): void {
  const p = sim.pool!;
  p.shift = sh; p.size = gangsFor(sim, sh);
  sim.kpi.gangShifts += p.size;
  if (p.size) charge(sim, 'gangShift', GANG_SHIFT_GBP * p.size, `${p.size} gang${p.size === 1 ? '' : 's'} ordered, shift from ${hhmm(sim.t)}`);
}

/**
 * Each tick with a pool: pay a new shift's gangs; send call-outs home at the change and pay them (overtime, with the
 * minimum); finish a gang move once its crane's bay in hand is done; park the cranes the shift has no gang for.
 */
export function poolTick(sim: Sim, dt: number): void {
  const p = sim.pool!;
  const sh = shiftIndex(sim.t);
  if (sh !== p.shift) {
    for (const c of p.callouts) if (c.until <= sim.t) closeOvertime(sim, c.crane);
    p.callouts = p.callouts.filter((c) => sim.t < c.until);
    payShift(sim, sh);
  }
  // E4: a gang goes home sick: one fewer for the rest of this shift (its shift is already paid).
  const sick = sim.scenario.sickGang;
  if (sick && !p.sick && sim.t >= sick.at) {
    p.sick = true;
    if (shiftIndex(sick.at) === p.shift && p.size > 0) {
      p.size--;
      sim.radio.announce('Labour office', `A docker has gone home sick and the gang can't work short-handed: ${gangsOn(sim)} gangs on the quay till the shift change.`, 'warn', null);
    }
  }
  // Call-outs on the quay are paid at the overtime rate from when they get in, at least their minimum.
  for (const c of p.callouts) {
    if (sim.t < c.at || sim.t >= Math.max(c.until, c.paidTo)) continue;
    sim.kpi.overtime += dt; sim.cranes[c.crane].stats.overtime += dt;
    chargeOvertime(sim, c.crane, (OVERTIME_HOUR_GBP * dt) / 3600, `call-out gang for ${sim.cranes[c.crane].name}, from ${hhmm(c.at)}`);
  }
  // A gang kept on past its shift (no gang for its crane in the new one) is paid as overtime till it stops.
  for (const cr of sim.cranes) if (cr.gangTo === -2 && cr.active && sim.callOf(cr)?.status === 'working') {
    sim.kpi.overtime += dt; cr.stats.overtime += dt;
    chargeOvertime(sim, cr.id, (OVERTIME_HOUR_GBP * dt) / 3600, `${cr.name} gang kept on, overtime from ${hhmm(sim.t)}`);
  }
  // A gang leaving its crane once the bay in hand is done (moveGang): it walks to its new crane.
  for (const cr of sim.cranes) {
    if (cr.gangTo === undefined || cr.gangTo === -1 || !cr.active) continue;
    if (cr.seqIdx < cr.seq.length || (cr.program && !cr.yielding)) continue;
    const to = cr.gangTo;
    cr.active = false; cr.joinAt = -1; cr.gangTo = -1;
    if (sim.favour === cr.id) sim.favour = -1;
    if (to >= 0) {
      const dst = sim.cranes[to];
      dst.joinAt = sim.t + GANG_WALK;
      sim.log('ops', `${cr.name}'s gang leaves it for ${dst.name}: in ~${hhmm(dst.joinAt)}`);
    } else sim.log('ops', `${cr.name}'s gang stood down at ${hhmm(sim.t)}; ${cr.name} parks`);
  }
  // More gangs held than on the quay (a smaller shift, or call-outs gone home): the cranes with least left stop.
  let over = sim.cranes.filter(holds).length - gangsOn(sim) - sim.cranes.filter((c) => c.gangTo !== undefined && c.gangTo !== -1).length;
  if (over > 0) {
    const order = sim.cranes.filter((c) => holds(c) && (c.gangTo === undefined || c.gangTo === -1))
      .sort((a, b) => Number(a.active) - Number(b.active) || sim.inBerth(a.berth, () => sim.movesLeft(a)) - sim.inBerth(b.berth, () => sim.movesLeft(b)) || b.id - a.id);
    for (const cr of order) {
      if (over <= 0) break;
      if (!cr.active) { cr.joinAt = -1; over--; sim.log('ops', `No gang for ${cr.name} this shift`); continue; }
      // Its bays go to its mates if they can; if not (the last crane on her), its gang works on, on overtime, to her last box.
      const gave = sim.inBerth(cr.berth, () => giveAway(sim, cr)) === null;
      cr.gangTo = -2; over--;
      sim.log('ops', gave ? `No gang for ${cr.name} from ${hhmm(sim.t)}: it stops after its bay in hand` : `No gang for ${cr.name} from ${hhmm(sim.t)}: its gang works on, on overtime, till its bays are done`);
    }
  }
}

/**
 * A crane losing its gang: its untouched bays go to the nearest crane at its berth still working (that berth's
 * supervisor then re-splits). Null when done; else why not (the last crane on a ship with work left).
 */
function giveAway(sim: Sim, cr: Crane): string | null {
  const b = sim.berths[cr.berth], call = sim.calls[b.call];
  if (!call || call.status !== 'working') return null;
  const mates = b.cranes.filter((c) => c !== cr && c.active && (c.gangTo === undefined || c.gangTo === -1) && !(c.downUntil >= 0 && sim.t < c.downUntil));
  const left = sim.cranePositions(cr, cr.seqIdx).filter((p) => sim.movable(cr, p));
  if (left.length && !mates.length) return `${cr.name} is the last crane working the ${call.name}`;
  const near = [...mates].sort((a, c) => Math.abs(a.id - cr.id) - Math.abs(c.id - cr.id));
  for (const pos of left) {
    const m = near.find((c) => sim.canMovePos(pos, c.id) === null);
    if (!m) return `${cr.name}'s bays can't go to another crane`;
    sim.shiftPosition(cr, m, pos);
  }
  if (sim.supervisor && !sim.playerSplit) sim.splitDue.push({ why: 'hand', crane: -1 });
  return null;
}

/**
 * Send `from`'s gang to crane `to` (any berth): `from` finishes its bay in hand (its other bays go to its mates), then
 * the gang walks over. A gang still on its way to `from` is redirected at once. Null when done; else why not.
 */
export function moveGang(sim: Sim, from: number, to: number, who: string): string | null {
  if (!sim.pool) return 'gangs are one per crane here';
  const a = sim.cranes[from], b = sim.cranes[to];
  if (!a || !b || a === b) return 'no such crane';
  if (!holds(a)) return `${a.name} has no gang`;
  if (taken(sim, b)) return `${b.name} already has a gang${holds(b) ? '' : ' coming'}`;
  if (a.gangTo !== undefined && a.gangTo !== -1) return `${a.name}'s gang is already leaving`;
  if (b.handTo !== undefined && b.handTo >= 0) return `${b.name} is going to another berth`;
  if (!a.active) {
    // Not there yet: it heads for the new crane instead (from where it is, a fresh walk).
    a.joinAt = -1; b.joinAt = sim.t + GANG_WALK;
    sim.log('ops', `${who}: the gang on its way to ${a.name} goes to ${b.name} instead, in ~${hhmm(b.joinAt)}`);
    return null;
  }
  const err = sim.inBerth(a.berth, () => giveAway(sim, a));
  if (err) return err;
  a.gangTo = to;
  sim.log('ops', `${who}: ${a.name}'s gang to ${b.name} after its bay in hand`);
  return null;
}

/** Call out an overtime gang for crane `to`: it gets in after CALLOUT_TRAVEL; paid at least CALLOUT_MIN; home at the shift change. */
export function callOut(sim: Sim, to: number, who: string): string | null {
  if (!sim.pool) return 'gangs are one per crane here';
  const b = sim.cranes[to];
  if (!b) return 'no such crane';
  if (taken(sim, b)) return `${b.name} already has a gang${holds(b) ? '' : ' coming'}`;
  const at = sim.t + CALLOUT_TRAVEL;
  const until = shiftChanges(sim.t, sim.t + 24 * 3600)[0] ?? sim.t + 8 * 3600;
  if (at >= until) return `a call-out wouldn't get in before the ${hhmm(until)} shift change`;
  sim.pool.callouts.push({ crane: to, at, paidTo: at + CALLOUT_MIN, until, called: sim.t });
  b.joinAt = at;
  sim.log('ops', `${who}: overtime gang called out for ${b.name}, in ~${hhmm(at)}, paid at least ${CALLOUT_MIN / 3600} h`);
  return null;
}
