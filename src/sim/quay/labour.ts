/**
 * Labour paid, in gang-hours (step C, the calls' cost trade-off).
 *
 * REAL: dock gangs are ordered per shift and paid for the whole shift (02_DOMAIN_REFERENCE §10, [33]); working on
 * past a shift change is paid as overtime, at a premium. SIMPLIFIED: one gang per crane; a gang-hour is the unit (not
 * money), so labour stays its own goal beside the ship's finish (00_AGENCY_AND_FUN §3.4: no single score).
 * INVENTED: the overtime rate (A-047). Shift length and times: A-037.
 */
import type { Kpi, Sim } from '../sim';
import { shiftChanges, shiftIndex } from '../../data/shifts';

/** A gang is paid this many hours for a shift it is ordered for, however much of it is worked (A-037: 8 h shifts). */
export const SHIFT_HOURS = 8;
/** Overtime pay rate (INVENTED, A-047). */
export const OVERTIME_RATE = 1.5;

/** Gang-hours paid so far: every gang-shift booked, plus overtime at its rate. */
export function labourPaid(kpi: Kpi): number {
  return kpi.gangShifts * SHIFT_HOURS + (kpi.overtime / 3600) * OVERTIME_RATE;
}

/** What an answer changes about the gangs: overtime for some cranes, or a parked crane called now. */
export interface LabourWhatIf {
  overtime?: { cranes: number[]; until: number };
  called?: number;
}

/**
 * Gang-hours still to be paid if each crane works till its forecast end (`slip` added to every end, for the ±):
 * a new gang at each shift change it works past, or overtime up to its overtime limit (then a gang as well); a
 * crane not yet working books a gang when it starts. The current shift's gangs are already paid (not counted).
 */
export function labourAhead(sim: Sim, plans: { crane: number; end: number; avail: number }[], w: LabourWhatIf = {}, slip = 0): number {
  const sh = shiftIndex(sim.t);
  let h = 0;
  for (const p of plans) {
    if (!Number.isFinite(p.end)) continue;
    const cr = sim.cranes[p.crane];
    const end = Math.max(sim.t, p.end + slip);
    const fresh = p.crane === w.called || !cr.active;
    const start = fresh ? Math.max(sim.t, p.avail) : sim.t;
    if (end <= start) continue;
    if (fresh) { if (cr.gangShift !== shiftIndex(start)) h += SHIFT_HOURS; }
    const ot = w.overtime?.cranes.includes(p.crane) ? w.overtime.until : cr.overtimeUntil;
    // Already on overtime now (past a change, its old gang working on).
    if (!fresh && cr.gangShift !== sh && sim.t < ot) {
      h += ((Math.min(end, ot) - sim.t) / 3600) * OVERTIME_RATE;
      if (end > ot) h += SHIFT_HOURS;
    }
    for (const S of shiftChanges(start, end)) {
      if (S < ot) { h += ((Math.min(end, ot) - S) / 3600) * OVERTIME_RATE; if (end > ot) h += SHIFT_HOURS; }
      else h += SHIFT_HOURS;
    }
  }
  return h;
}
