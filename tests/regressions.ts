import type { Breaks } from './helpers/run';
/**
 * Regression seeds: every run the soak or the deep sweep ever caught failing, kept for good (owner, 2026-12-16:
 * "soaks keep finding issues"). The quick soak and CI replay them all; add one before fixing a new failure.
 */
/** quayBot (C6): the quay controller bot plays the Act (split, calls), run to the end of the stint; tractorMode overrides the scenario's. */
export interface Regression { scenario: string; seed: number; hours: number; fuzz: boolean; fuzzRate?: number; breaks?: Breaks; quayBot?: 'fuzz' | 'best' | 'leave'; tractorMode?: 'pooled' | 'fixed'; found: string; what: string }

export const REGRESSIONS: Regression[] = [
  { scenario: 'soak-cranes', seed: 4, hours: 7 * 24, fuzz: true, found: '2026-12-16', what: 'T4 blocked 3 h: two cranes waiting on the rail for each other after a bay moved anywhere' },
  { scenario: 'soak-cranes', seed: 8, hours: 7 * 24, fuzz: true, found: '2026-12-16', what: 'rail: three-crane inversion (outer cranes each needing a bay beyond the middle one)' },
  { scenario: 'soak-cranes', seed: 10, hours: 7 * 24, fuzz: true, found: '2026-12-16', what: 'rail starvation with convoys off: a crane pushed aside as it finished a bay never got its turn (T12 blocked 3 h)' },
  { scenario: 'soak-fixed', seed: 10, hours: 7 * 24, fuzz: true, found: '2026-12-16', what: 'stall: a crane due to break down was never pushed aside; the gap between ships counted as a stall' },
  { scenario: 'soak-cranes', seed: 6, hours: 7 * 24, fuzz: true, found: '2026-12-17', what: 'stall: nothing moved for 901 s (rail rework R4, CI soak)' },
  { scenario: 'soak-cranes', seed: 110, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-17', what: 'deep sweep: T3 blocked 3 h (also on main; quay road safe-spot rule)' },
  { scenario: 'soak-cranes', seed: 114, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-17', what: 'deep sweep: T6 blocked 3 h (also on main; quay road safe-spot rule)' },
  { scenario: 'soak-cranes', seed: 134, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-17', what: 'deep sweep: rail early warning (also on main; quay road safe-spot rule)' },
  { scenario: 'soak-fixed', seed: 139, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-17', what: 'deep sweep: T1 blocked 3 h (also on main; quay road safe-spot rule)' },
  { scenario: 'soak-cranes', seed: 146, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-17', what: 'deep sweep: T3 blocked 3 h (also on main; quay road safe-spot rule)' },
  { scenario: 'soak-cranes', seed: 150, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-17', what: 'deep sweep: T8 blocked 3 h (also on main; quay road safe-spot rule)' },
  { scenario: 'soak-cranes', seed: 162, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-17', what: 'deep sweep: T11 blocked 3 h (also on main; quay road safe-spot rule)' },
  { scenario: 'soak-cranes', seed: 1003, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-18', what: 'sweep #1: rail: STS1 and STS2 reserved moves overlap at 1d 13:58' },
  { scenario: 'soak-cranes', seed: 1012, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-18', what: 'sweep #1: safe spot: T2 queued on the shared road for STS1 at 4d 13:49; again 2026-12-18 after the held-crane fix: STS1 waiting for STS3 not yet on the quay read as idle (checker gap)' },
  { scenario: 'soak-fixed', seed: 1404, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-18', what: 'sweep #3: rail: STS1 waiting 110 min for STS3, idle 1 min at 2d 16:30' },
  { scenario: 'soak-cranes', seed: 1411, hours: 7 * 24, fuzz: true, fuzzRate: 4, found: '2026-12-18', what: 'sweep #3: rail: STS1 waiting 102 min for STS2, idle 1 min at 0d 08:30' },
  { scenario: 'soak-fixed', seed: 2, hours: 7 * 24, fuzz: true, breaks: { rate: 0.001, min: 5, max: 40 }, found: '2026-12-18', what: 'CI soak: stall at 6d 16:17: fixed tractors 5/5/1 with 10 tractors, STS3 never got one' },
  { scenario: 'quay-feeder', seed: 4, hours: 12, fuzz: false, quayBot: 'fuzz', found: '2026-12-23', what: 'C6 bot soak: rail early warning on STS2 held by the lashers (a held crane read as an unexplained rail wait: checker gap)' },
  { scenario: 'quay-feeder', seed: 1, hours: 12, fuzz: false, quayBot: 'fuzz', tractorMode: 'fixed', found: '2026-12-23', what: 'C6 bot soak: same, fixed tractors' },
  { scenario: 'quay-night', seed: 1, hours: 12, fuzz: false, quayBot: 'fuzz', found: '2026-12-23', what: 'C6 bot soak: container count one short while a restowed box sat on the apron (checker gap)' },
  { scenario: 'quay-feeder', seed: 7, hours: 12, fuzz: false, quayBot: 'fuzz', found: '2026-12-23', what: 'C6 bot soak: stall, nothing moved for 901 s (pooled and fixed)' },
  { scenario: 'sb-uneven', seed: 3, hours: 16, fuzz: false, quayBot: 'leave', found: '2026-12-23', what: 'C6 bot soak: gang-shift call still open after bay 9 is finished' },
  { scenario: 'sb-three', seed: 6, hours: 16, fuzz: true, quayBot: 'fuzz', found: '2026-12-23', what: 'C6 bot soak: gang-shift call still open after bay 3 is finished' },
  { scenario: 'soak-berths', seed: 21, hours: 48, fuzz: true, fuzzRate: 4, found: '2026-12-24', what: 'D3 quick soak: exception at 1d 04:06, a ship at a berth with no cranes left after hand-overs' },
  { scenario: 'soak-berths', seed: 27, hours: 48, fuzz: true, fuzzRate: 4, found: '2026-12-24', what: 'D3 fuzz: stall, nothing moved for 901 s at 1d 16:40 (checker gap: berth 2 waiting for her ship to be unlashed)' },
  { scenario: 'quay-two', seed: 2, hours: 12, fuzz: false, quayBot: 'fuzz', found: '2026-12-24', what: 'D5 bot run: exception at 03:14, RS pick: box not on top (the Grey Plover\'s exports placed mid-run onto a stack being picked); before that, the split gave berth 1 bays to STS3 at berth 2 (114 jobs never done), and a bay was given to a crane leaving for berth 2' },
  { scenario: 'shift-manager', seed: 1, hours: 8, fuzz: false, quayBot: 'fuzz', found: '2026-12-27', what: "E4 golden runs: 'split: STS2 would lose the move in hand' at 04:55: moving a bay took the berth's last ship's done jobs at the same position number off the crane's list" },
  { scenario: 'yard-two', seed: 1, hours: 7 * 24, fuzz: false, found: '2026-12-28', what: '#88 CI soak: stall, nothing moved for 901 s: the test scenario filled the yard (imports only, no transhipment loop; also without sharing). Scenario fixed' },
  { scenario: 'yard-two', seed: 2, hours: 7 * 24, fuzz: true, found: '2026-12-28', what: '#88 CI soak: same, with dev fuzz' },
  { scenario: 'yard-two', seed: 3, hours: 7 * 24, fuzz: false, found: '2026-12-28', what: '#88 CI soak: same' },
  { scenario: 'yard-two', seed: 11, hours: 24, fuzz: true, found: '2026-12-28', what: '#88 quick soak: stall, nothing moved for 901 s: a loop plus a gate ran out of H boxes (the test scenario again, not the YM rules). Scenario now as the soak' },
];
