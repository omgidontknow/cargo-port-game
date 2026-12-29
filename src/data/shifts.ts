/**
 * Dockworker shifts. REAL: gangs are ordered per shift and paid for the whole shift, so a crane still working after
 * a shift change needs a gang from the next shift (02_DOMAIN_REFERENCE §labour, [33]). INVENTED (A-037): the times,
 * 8 h shifts changing at 04:00, 12:00 and 20:00; each crane keeps its own gang (no pooling between cranes).
 */
export const SHIFT_CHANGE_HOURS = [4, 12, 20];

const DAY = 86400;

/** The shift changes in (a, b], sim time in seconds. */
export function shiftChanges(a: number, b: number): number[] {
  const out: number[] = [];
  // A forecast with work no crane can do ends at Infinity: a week's changes are plenty (and finite).
  b = Math.min(b, a + 7 * DAY);
  if (!Number.isFinite(a)) return out;
  for (let d = Math.floor(a / DAY) * DAY; d <= b; d += DAY) for (const h of SHIFT_CHANGE_HOURS) { const t = d + h * 3600; if (t > a && t <= b) out.push(t); }
  return out;
}

/** Which shift t falls in (consecutive whole numbers; shifts are 8 h, changing at 04:00, 12:00 and 20:00). */
export function shiftIndex(t: number): number { return Math.floor((t - 4 * 3600) / (8 * 3600)); }

/** The first shift change after t. */
export function nextShiftChange(t: number): number { return shiftChanges(t, t + DAY)[0]; }
