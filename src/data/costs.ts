/**
 * Cost rates, in pounds (owner, 2026-12-21: costs are kept in the sim from now on, in £, because the cost of
 * running the port matters in later phases). Every rate is tagged; see ASSUMPTIONS A-048. None is sourced yet:
 * treat them as placeholders of the right order, to be replaced by sourced or owner-given figures.
 */
import { OVERTIME_RATE, SHIFT_HOURS } from '../sim/quay/labour';

/**
 * One crane gang for one hour, £. INVENTED (unverified): a gang of about 8 (crane driver, dockers, lashers,
 * checker) at roughly £35–40 an hour each, wages and on-costs. Gangs are paid by the whole shift (REAL, A-047),
 * so the sim charges SHIFT_HOURS of this when a gang is booked.
 */
export const GANG_HOUR_GBP = 300;

/** One gang-shift, £ (a whole shift, REAL that it is paid whole; the rate INVENTED). */
export const GANG_SHIFT_GBP = GANG_HOUR_GBP * SHIFT_HOURS;

/** One gang-hour of overtime, £ (the ×1.5 premium is INVENTED, A-047). */
export const OVERTIME_HOUR_GBP = GANG_HOUR_GBP * OVERTIME_RATE;

/**
 * A short-shipped export box, £: what the line claims from the terminal (re-booking it on a later ship, and its
 * cargo owner's complaint). REAL that lines can claim; the amount INVENTED (unverified, varies by contract).
 */
export const SHORT_SHIP_CLAIM_GBP = 1500;
