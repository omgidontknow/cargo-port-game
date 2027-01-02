import type { GateCase } from './types';
import { TEST_RUNS } from './scenarios/test-runs';
import { ACTS } from './scenarios/acts';
/** External trucks through the gate (Phase 1). */
export interface LandsideConfig {
  trucksPerHour: number;
  /** Share of visits that drop an export (the rest collect an import). */
  exportShare: number;
  /** 'normal' ~ real trouble rates (~5%); 'stint' = a bad night with many problems (INVENTED, A-021). */
  problemMix: 'normal' | 'stint';
  /** Guided shift: once the player takes over, arrivals follow this list of problems in order, then the mix. */
  /** 'OCR_MISREAD+NO_VGM' = a misread that hides a second problem. */
  script?: (GateCase | `OCR_MISREAD+${GateCase}`)[];
  /** Truck waves: between `from` and `to` (game s) arrivals run at `mult` × the base rate (SIMPLIFIED, A-031). */
  peaks?: { from: number; to: number; mult: number }[];
  /** VBS bookings made this many minutes [min, max] before the truck arrives; a collection reserves its box then (A-032). Unset: trucks decide on arrival. */
  bookAhead?: [number, number];
}

/** A hands-on stint: the player takes one seat for a fixed stretch of game time (docs/01 §3 Act I). */
export interface StintConfig {
  role: 'gate' | 'yard' | 'quay';
  title: string;
  /** Game seconds simulated before the player takes over (warm-up, everything automatic). */
  start: number;
  /** Stint length in game seconds; then the debrief. */
  length: number;
  /** Suggested game speed. */
  speed: number;
  /** Yard stint: the reach stacker the player drives (by index). */
  rs?: number;
  /** The player drives every reach stacker in the yard, not only `rs`: #88 two in one shared zone (YM1, Act I · 3b),
   *  or one in each half of the block (Act I · 3c). */
  rsAll?: boolean;
  /** Other ways to play the same Act (3c: each machine tied to a TP, or in pairs): the brief offers a switch. */
  variants?: { id: string; label: string }[];
  /** First shift: plain-English helper on, problems introduced one at a time (D6). */
  guided?: boolean;
  /** Quay stint: it ends when the ship's last box is done (`length` is only a cap). */
  endsWithShip?: boolean;
  /** Quay stint: gang-hours the shift should need (INVENTED, from measured runs; the debrief's labour grade). */
  labourBudget?: number;
  brief: string[];
}

/** One ship on the schedule (D2). Times in minutes from the start. */
export interface ShipVisit {
  name: string;
  line?: string;
  berth?: number;
  /** Planned arrival off the port, and when she should sail by (the berth window's end). */
  eta: number;
  /** D5: when she really arrives (min), scripted (an Act's early ship); else ETA plus the scenario's noise. */
  arrive?: number;
  /**
   * D5 (owner): already alongside and working when the game starts, berthed this many minutes before (negative).
   * Her moves are what she has left. Two ships don't arrive together: one is part-way through when the other comes.
   */
  alongside?: number;
  /** E1: tide-bound (sailBy is her tide's close), and her line's sail-short rule: at most this many exports left, every import off (A-062). */
  tide?: { sailShort: number };
  sailBy: number;
  discharge?: number;
  load?: number;
}

export interface Scenario {
  id: string;
  name: string;
  blurb: string;
  tractors: number;
  /** D3: berths besides berth 1 that also get ships back to back (`calls`, `callGapMinutes`). */
  callBerths?: number[];
  /** D3: scripted hand-overs: crane `crane` goes to berth `to` at `at` (game seconds), as a dev hand-over. */
  handovers?: { crane: number; to: number; at: number }[];
  /** D3: cranes per berth, west to east (they add up to `cranes`); default: all at berth 1. */
  berthCranes?: number[];
  /** D5: a berth with no ship to work sends a borrowed end crane back to a neighbour short of its own (`berthCranes`). */
  craneReturn?: boolean;
  /** E0: gangs ordered per shift for the whole quay, from the first shift on (the last number repeats). Unset: one gang per crane, as before. */
  gangs?: number[];
  /** E0: cranes that start the game without a gang (parked). */
  parked?: number[];
  /** D3: tractors per berth's fleet (they add up to `tractors`); default: all in berth 1's. */
  fleets?: number[];
  reachStackers: 1 | 2 | 4;
  /** #88 (YARD_RULES YM1): two reach stackers share each zone (half as many zones), both working all its bays and TPs. */
  rsShare?: boolean;
  /**
   * Yard Acts with a series of ships (owner, 2027-01-01): the next ships' exports come in by truck during the shift.
   * A new ship pre-stacks only the part of her load the trucks have not brought (it came before the shift), and the
   * first ship also pre-stacks `preNext` of the second ship's load, so "next ship" boxes are in the yard from the start.
   */
  yardSeries?: { preNext: number; /** #116: the crane rate (moves/h) her berth window is set from (default 22) */ rate?: number; /** boxes off and on per ship, by call (owner: the first ships smaller, so the next comes sooner); later ships use discharge/load */ sizes?: [number, number][] };
  discharge: number;
  load: number;
  /** Number of vessel calls; Infinity = keep calling (soak). 0 with a schedule: the schedule's ships instead. */
  calls: number;
  /**
   * Ships on a schedule (step D, D2): each arrives at her ETA (moved by etaNoise), berths if her berth is free, else
   * waits at anchor (first come, first served) until it is. Cargo defaults to the scenario's.
   */
  schedule?: ShipVisit[];
  /** Arrival noise: standard deviation of the actual arrival around the ETA, minutes (INVENTED size, A-055). */
  etaNoise?: number;
  callGapMinutes: number;
  /** Soak harness: discharged boxes are transhipment boxes for the next call, so the yard stays in steady state. */
  transhipLoop: boolean;
  /** Test harness: landside handover is instant (no tractors), to measure the crane's own cycle. */
  instantLandside: boolean;
  /** Import boxes already in the yard from earlier ships. */
  backgroundImports: number;
  landside?: LandsideConfig;
  stint?: StintConfig;
  /**
   * E2: your seat. Default: the quay controller at berth 1 (its calls, split and cranes are yours). 'manager': the
   * shift manager over the whole quay: gangs, cranes between berths and tractors; each berth's supervisor runs it
   * until you step in there (its calls and split are then yours till you hand it back).
   */
  seat?: 'manager';
  /** E2: the berths you start stepped in at (manager seat). */
  steppedIn?: number[];
  /**
   * E4: a gang goes home sick at `at` (sim seconds): one gang fewer for the rest of that shift. SIMPLIFIED (A-064):
   * gangs are interchangeable, so the crane with least work left stops; the next shift is full again.
   */
  sickGang?: { at: number };
  /** E2: with a gang pool, the manager NPC moves gangs (default on; off for tests of the pool alone). */
  npcManager?: boolean;
  /** Ship class: Feeder 500 (default; seven 40' positions) or Feeder 700 (~170 m, ten positions, mixed 20'/40'). */
  vessel?: 'feeder500' | 'feeder700' | 'feeder300';
  /** The first ship's name, when the brief names her (default: from the name list). */
  shipName?: string;
  /** The terminal it is played on (step D, D1: a TerminalDesc id in src/sim/terminal.ts); default Coldharbour as played since Phase 0. */
  terminal?: string;
  /** STS cranes on the rail (default 1). STS1 is the westmost; each crane works its own lane. */
  cranes?: number;
  /** Cranes that join later: seconds after work starts (until then parked east, off the ship). */
  craneJoins?: { crane: number; after: number; maint?: boolean }[];
  /*  `maint`: why it joins late (Act I · 5, owner BACKLOG #69): it is in for planned maintenance that is overrunning.
      `after` is the engineers' estimate; the real finish is seeded around it (A-058). Calling it early leaves the
      job unfinished: it may fail again later in the night. */
  /** Tractor dispatch: pooled (share by weight, the long crane favoured) or fixed (dedicated per crane; not to be confused with labour gangs). */
  tractorMode?: 'pooled' | 'fixed';
  /** Test: a crane breaks down `after` seconds into the work, for `minutes` (the engineer guesses ±30%). */
  craneBreaks?: { crane: number; after: number; minutes: number }[];
  /** Share of each bay's boxes in the hold, west end to east end (default ~0.6 everywhere). */
  holdShare?: [number, number];
  /** Berth window: the last box must be off/on this many minutes after work starts (INVENTED targets, from measured runs). */
  lastBoxBy?: number;
  /**
   * What it is for (owner, 2026-12-21): an Act level (played in order, with a brief, score and debrief), a sandbox
   * (free play: every control, no score) or a test run (what the checks run; read-only in the game).
   */
  group: 'act' | 'sandbox' | 'test';
  /** The supervisor brings decisions to you as calls (cards, step C). Off: it decides alone (step B). */
  cards?: boolean;
  /**
   * The controller plans the crane split (Act I · 4, owner 2026-12-22): the bay list comes in as she approaches, work
   * starts only once the plan is sent, and the supervisor never re-splits (it reports; the lanes are yours).
   */
  playerSplit?: boolean;
  /**
   * Scripted late box (step C): `after` s into the work, one export box for the long crane's next bay is still at the
   * gate, for `minutes` (every export is otherwise in the yard before work starts, #60).
   */
  lateBox?: { after: number; minutes: number };
  /**
   * Restow surprise (QUAY_EVENTS_PLAN §1): `boxes` boxes for a later port sit on deck on top of the bay at worked position
   * index `pos` (0 = westmost). The bay list (MOVINS) doesn't show them; the lashers report them as the bay comes up next,
   * and each is shifted via the quay: landed on the apron, then put back on board after the bay's own work.
   */
  restow?: { pos: number; boxes: number };
  /**
   * Lashing hold (QUAY_EVENTS_PLAN §1): `after` seconds into the work, the lashers find damaged gear at the next bay
   * due to be worked (at least LASH_MIN_AHEAD away) and hold it `minutes` from then.
   */
  lashHold?: { after: number; minutes: number };
  /**
   * Random breakdowns (step C, seeded): each working crane breaks down at this rate per hour of work, for min–max
   * minutes (truth; the engineer guesses ±30%). Their own RNG stream, so nothing else in the run changes.
   */
  randomBreaks?: { perHour: number; min: number; max: number };
}


/** Every scenario, in menu order: the test runs (scenarios/test-runs.ts), the Acts (scenarios/acts.ts), then the sandboxes below. */
export const SCENARIOS: Scenario[] = [...TEST_RUNS, ...ACTS];

/**
 * Sandbox ships (free play, every control, no score): the quay test ships, for trying the controls as they are built
 * (step B lanes, step C controls). Same set-up as their test run, so the checks need not run them twice.
 */
function sandbox(base: string, id: string, name: string, blurb: string): Scenario {
  // Sandboxes have the supervisor's calls (step C, C3); the test runs they copy don't (their baselines stay).
  return { ...SCENARIOS.find((x) => x.id === base)!, id, name, blurb, group: 'sandbox', cards: true };
}
SCENARIOS.push(
  sandbox('three-crane', 'sb-three', 'Sandbox: Three-crane feeder', 'Free play. A 170 m feeder: STS1 and STS2 from the start, STS3 due two hours in (or call it sooner). Move bays, feed a crane first, switch tractors pooled or fixed, call and release cranes. No score.'),
  sandbox('breakdown', 'sb-breakdown', 'Sandbox: Breakdown, fixed tractors', 'Free play. Three cranes on the Feeder 700, tractors fixed to cranes (− / + on each lane); STS2 breaks down 30 min after work starts (about 01:00, after the move it is on), for an hour. No score.'),
  sandbox('uneven-ship', 'sb-uneven', 'Sandbox: Uneven ship, two cranes', 'Free play. The west end is all hold work, the east end all deck boxes: the even split is not even in time. Re-split it yourself. No score.'),
  sandbox('two-ships', 'sb-two', 'Sandbox: Two berths, two ships', 'Free play (step D). Two feeders at once on the two-berth Coldharbour: you run berth 1, berth 2\'s supervisor runs hers, and more ships are on the berth schedule. Call STS4 over from berth 2 when you need it (her ship slows down), or send STS3 there once it runs out of bays. No score.'),
);

/** The menu's groups, in order (owner, 2026-12-21). */
export const SCENARIO_GROUPS: { group: Scenario['group']; label: string }[] = [
  { group: 'act', label: 'Acts (play in order)' },
  { group: 'sandbox', label: 'Sandbox (free play, no score)' },
  { group: 'test', label: 'Test runs (read-only)' },
];

export function scenarioById(id: string): Scenario {
  const s = SCENARIOS.find((x) => x.id === id);
  if (!s) throw new Error(`unknown scenario ${id}`);
  return s;
}
