/**
 * Regression seeds: every run the soak or the deep sweep ever caught failing, kept for good (owner, 2026-12-16:
 * "soaks keep finding issues"). The quick soak and CI replay them all; add one before fixing a new failure.
 */
export interface Regression { scenario: string; seed: number; hours: number; fuzz: boolean; fuzzRate?: number; found: string; what: string }

export const REGRESSIONS: Regression[] = [
  { scenario: 'soak-cranes', seed: 4, hours: 7 * 24, fuzz: true, found: '2026-12-16', what: 'T4 blocked 3 h: two cranes waiting on the rail for each other after a bay moved anywhere' },
  { scenario: 'soak-cranes', seed: 8, hours: 7 * 24, fuzz: true, found: '2026-12-16', what: 'rail: three-crane inversion (outer cranes each needing a bay beyond the middle one)' },
  { scenario: 'soak-cranes', seed: 10, hours: 7 * 24, fuzz: true, found: '2026-12-16', what: 'rail starvation with convoys off: a crane pushed aside as it finished a bay never got its turn (T12 blocked 3 h)' },
  { scenario: 'soak-fixed', seed: 10, hours: 7 * 24, fuzz: true, found: '2026-12-16', what: 'stall: a crane due to break down was never pushed aside; the gap between ships counted as a stall' },
  { scenario: 'soak-cranes', seed: 6, hours: 7 * 24, fuzz: true, found: '2026-12-17', what: 'stall: nothing moved for 901 s (rail rework R4, CI soak)' },
];
