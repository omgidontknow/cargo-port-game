import type { GateCase } from './types';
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
  vessel?: 'feeder500' | 'feeder700';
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

/** The first-split Act's berth window, minutes after work starts (INVENTED, calibrated with bot players, A-050). */
const LASTBOX_FEEDER = 75;

export const SCENARIOS: Scenario[] = [
  {
    id: 'default', group: 'test', name: 'Test: One crane, one ship (Phase 0)',
    blurb: 'A feeder berths at Coldharbour. One STS crane, five tractors, two reach stackers in the yard.',
    tractors: 5, reachStackers: 2, discharge: 48, load: 48, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 20,
  },
  {
    id: 'starved', group: 'test', name: 'Test: Crane starvation (one reach stacker)',
    blurb: 'Same ship, but only one reach stacker. Watch the crane wait for tractors that are waiting for the yard.',
    tractors: 5, reachStackers: 1, discharge: 48, load: 48, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 20,
  },
  {
    id: 'yard-two', group: 'test', name: 'Test: Two reach stackers sharing Block A (#88)',
    blurb: 'Ships back to back (as the soak), but both reach stackers work all of Block A together, keeping out of each other\'s way (YARD_RULES YM1-YM4).',
    // The soak's set-up (a transhipment loop: each ship's discharge is the next one's load), so it runs for days:
    // with imports and a gate the yard filled up, and a loop plus a gate ran out of a weight class (both with or
    // without sharing). Trucks with two machines are tested in Act I · 3b (harness and quick soak, with bots).
    tractors: 6, reachStackers: 2, rsShare: true, discharge: 40, load: 40, calls: Infinity, callGapMinutes: 45,
    transhipLoop: true, instantLandside: false, backgroundImports: 20,
  },
  {
    id: 'soak', group: 'test', name: 'Test: Soak, back-to-back transhipment calls',
    blurb: 'Test harness: ships keep calling; each discharges transhipment boxes for the next.',
    tractors: 6, reachStackers: 2, discharge: 40, load: 40, calls: Infinity, callGapMinutes: 45,
    transhipLoop: true, instantLandside: false, backgroundImports: 20,
  },
  {
    id: 'crane-only', group: 'test', name: 'Test: Crane own cycle (instant landside)',
    blurb: 'Test harness: boxes are supplied and taken away instantly, so only the crane cycle limits the rate.',
    tractors: 0, reachStackers: 2, discharge: 48, load: 48, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: true, backgroundImports: 0,
  },
  {
    id: 'feeder700', group: 'test', name: 'Test: Feeder 700, mixed 20/40 ft bays (one crane)',
    blurb: 'Test harness: a 170 m feeder with 20 ft and 40 ft bays (01, 03, 06 …), worked by STS1 alone.',
    tractors: 6, reachStackers: 2, discharge: 70, load: 70, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 20, vessel: 'feeder700',
  },
  {
    id: 'three-crane', group: 'test', name: 'Test: Three-crane feeder',
    blurb: 'A 170 m feeder with mixed 20 ft and 40 ft bays. STS1 and STS2 work her from the start; STS3 joins two hours in. Tractors pooled.',
    tractors: 12, reachStackers: 4, discharge: 90, load: 90, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10, vessel: 'feeder700',
    cranes: 3, craneJoins: [{ crane: 2, after: 2 * 3600 }], tractorMode: 'pooled', lastBoxBy: 315,
  },
  {
    id: 'two-berth', group: 'test', name: 'Test: Two-berth terminal (one ship)',
    blurb: 'The two-berth Coldharbour (step D): a quay 200 m longer, berth 2 empty for now, and block B east of block A. The three-crane feeder at berth 1, her export boxes in both blocks.',
    terminal: 'coldharbour-2b',
    tractors: 12, reachStackers: 2, discharge: 90, load: 90, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10, vessel: 'feeder700',
    cranes: 3, craneJoins: [{ crane: 2, after: 2 * 3600 }], tractorMode: 'pooled', lastBoxBy: 330,
  },
  {
    id: 'two-ships', group: 'test', name: 'Test: Two berths, two ships at once',
    blurb: 'The two-berth Coldharbour (step D, D3): three cranes and eight tractors per berth, a ship at each berth and more on the schedule. Berth 2 is run by its own supervisor; you watch berth 1.',
    terminal: 'coldharbour-2b',
    tractors: 16, fleets: [8, 8], reachStackers: 4, discharge: 40, load: 40, calls: 0, callGapMinutes: 60,
    transhipLoop: true, instantLandside: false, backgroundImports: 10,
    cranes: 6, berthCranes: [3, 3], tractorMode: 'pooled', etaNoise: 20,
    schedule: [
      { name: 'MV Ardent Tern', line: 'Northwind Lines', berth: 0, eta: 0, sailBy: 200 },
      { name: 'MV Halsey Point', line: 'Kestrel Shipping', berth: 1, eta: 20, sailBy: 220 },
      { name: 'MV Saltholm Trader', line: 'Tidewater Feeders', berth: 0, eta: 180, sailBy: 400 },
      { name: 'MV Grey Plover', line: 'Kestrel Shipping', berth: 1, eta: 230, sailBy: 450 },
    ],
  },
  {
    id: 'shift-manager', group: 'sandbox', name: 'Sandbox: Shift manager (four gangs, six cranes, a tide)',
    blurb: 'Step E work in progress: you are the shift manager over both berths. Four gangs for six cranes: STS3 and STS6 start parked. The MV Halsey Point at berth 2 is tide-bound. Move gangs, call one out, hand a crane over, lend tractors; step in at a berth to take its calls and split.',
    terminal: 'coldharbour-2b',
    tractors: 16, fleets: [8, 8], reachStackers: 4, discharge: 40, load: 40, calls: 0, callGapMinutes: 60,
    transhipLoop: true, instantLandside: false, backgroundImports: 10,
    cranes: 6, berthCranes: [3, 3], tractorMode: 'pooled', etaNoise: 20,
    seat: 'manager', cards: true, gangs: [4], parked: [2, 5],
    schedule: [
      { name: 'MV Ardent Tern', line: 'Northwind Lines', berth: 0, eta: 0, sailBy: 200 },
      { name: 'MV Halsey Point', line: 'Kestrel Shipping', berth: 1, eta: 20, sailBy: 210, tide: { sailShort: 15 } },
      { name: 'MV Saltholm Trader', line: 'Tidewater Feeders', berth: 0, eta: 180, sailBy: 400 },
      { name: 'MV Grey Plover', line: 'Kestrel Shipping', berth: 1, eta: 230, sailBy: 450 },
    ],
  },
  {
    id: 'schedule', group: 'test', name: 'Test: Ships on a schedule (anchorage)',
    blurb: 'Four feeders on the berth schedule (step D). Some arrive while the berth is still busy and wait at anchor. Arrivals move about ±20 min around their ETA. Two cranes; each ship loads what the one before discharged.',
    tractors: 10, reachStackers: 4, discharge: 40, load: 40, calls: 0, callGapMinutes: 60,
    transhipLoop: true, instantLandside: false, backgroundImports: 10,
    cranes: 2, tractorMode: 'pooled', etaNoise: 20,
    schedule: [
      { name: 'MV Ardent Tern', line: 'Northwind Lines', eta: 0, sailBy: 190 },
      { name: 'MV Saltholm Trader', line: 'Tidewater Feeders', eta: 135, sailBy: 360 },
      { name: 'MV Grey Plover', line: 'Kestrel Shipping', eta: 300, sailBy: 540 },
      { name: 'MV Brennmark', line: 'Northwind Lines', eta: 510, sailBy: 720 },
    ],
  },
  {
    id: 'crowded-rail', group: 'test', name: 'Test: Crowded rail (three cranes, seven bays)',
    blurb: 'Three cranes on a Feeder 500: too many cranes for the ship. Watch them wait for each other.',
    tractors: 10, reachStackers: 4, discharge: 70, load: 70, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 20,
    cranes: 3, tractorMode: 'pooled', lastBoxBy: 225,
  },
  {
    id: 'breakdown', group: 'test', name: 'Test: Breakdown (STS2 down for an hour, about 01:00)',
    blurb: 'Three cranes on the Feeder 700, tractors fixed to cranes. Work starts about 00:25; STS2 breaks down 30 min later, after the move it is on (about 01:00), for an hour.',
    tractors: 12, reachStackers: 4, discharge: 90, load: 90, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10, vessel: 'feeder700',
    cranes: 3, tractorMode: 'fixed', craneBreaks: [{ crane: 1, after: 30 * 60, minutes: 60 }], lastBoxBy: 315,
  },
  {
    id: 'uneven-ship', group: 'test', name: 'Test: Uneven ship (two cranes, slow end)',
    blurb: 'Two cranes on the Feeder 700. The west end is all hold work under hatch covers; the east end all deck boxes. Same box count each end, not the same time.',
    tractors: 10, reachStackers: 4, discharge: 90, load: 90, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10, vessel: 'feeder700',
    cranes: 2, tractorMode: 'pooled', holdShare: [1, 0], lastBoxBy: 315,
  },
  {
    id: 'soak-cranes', group: 'test', name: 'Test: Soak, three cranes, ships back to back (pooled)',
    blurb: 'Test harness: Feeder 700 calls one after another; STS3 joins an hour in and STS2 breaks down every call.',
    tractors: 12, reachStackers: 4, discharge: 60, load: 60, calls: Infinity, callGapMinutes: 45,
    transhipLoop: true, instantLandside: false, backgroundImports: 10, vessel: 'feeder700',
    cranes: 3, craneJoins: [{ crane: 2, after: 3600 }], craneBreaks: [{ crane: 1, after: 40 * 60, minutes: 30 }], tractorMode: 'pooled',
  },
  {
    id: 'soak-berths', group: 'test', name: 'Test: Soak, two berths, ships back to back',
    blurb: 'Test harness (D3): the two-berth Coldharbour, three cranes and eight tractors per berth, ships back to back at both berths; STS3 and STS4 change berth every few hours and STS5 breaks down every call.',
    terminal: 'coldharbour-2b',
    tractors: 16, fleets: [8, 8], reachStackers: 4, discharge: 50, load: 50, calls: Infinity, callGapMinutes: 40,
    transhipLoop: true, instantLandside: false, backgroundImports: 10,
    cranes: 6, berthCranes: [3, 3], tractorMode: 'pooled', callBerths: [1],
    craneBreaks: [{ crane: 4, after: 40 * 60, minutes: 30 }],
    handovers: Array.from({ length: 28 }, (_, i) => ({ crane: i % 4 < 2 ? 3 : 2, to: i % 2 === 0 ? (i % 4 < 2 ? 0 : 1) : (i % 4 < 2 ? 1 : 0), at: (2 + i * 5.5) * 3600 })),
  },
  {
    id: 'soak-fixed', group: 'test', name: 'Test: Soak, crowded rail, ships back to back (fixed tractors)',
    blurb: 'Test harness: three cranes on a Feeder 500, tractors fixed to cranes, calls one after another.',
    tractors: 10, reachStackers: 4, discharge: 45, load: 45, calls: Infinity, callGapMinutes: 45,
    transhipLoop: true, instantLandside: false, backgroundImports: 10,
    cranes: 3, tractorMode: 'fixed',
  },
  {
    id: 'gate-first', group: 'act', name: 'Act I · 1  Gate clerk: first shift (guided)',
    blurb: 'A quiet evening. Problems come one at a time, and everything is explained as you meet it.',
    tractors: 0, reachStackers: 2, discharge: 0, load: 0, calls: 0, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 80,
    landside: {
      trucksPerHour: 15, exportShare: 0.5, problemMix: 'normal',
      // INVENTED teaching order (D6): easy first, one new problem at a time, the commonest ones twice.
      script: ['CLEAN', 'CLEAN', 'OCR_MISREAD', 'CLEAN', 'SEAL_MISMATCH', 'CLEAN', 'CUSTOMS_HOLD', 'NO_BOOKING', 'CLEAN', 'TERMINAL_HOLD', 'NO_VGM', 'LINE_HOLD', 'CLEAN', 'NO_APPOINTMENT', 'OCR_MISREAD+NO_VGM', 'NOT_AVAILABLE'],
    },
    stint: {
      role: 'gate', title: 'Gate clerk: first shift', start: 6 * 60, length: 60 * 60, speed: 5, guided: true,
      brief: [
        'Welcome to Coldharbour. Tonight you are the in-gate clerk: every truck stops at a gate lane and waits for you to let it in.',
        'Each truck shows a card: what the gate camera read off the box, and what our system knows about it. ✓ means a check passed, ✗ means a problem.',
        'You have three choices. <b>Admit</b>: all good, let it in. <b>Trouble ticket</b>: a problem the office window can sort out. <b>Refuse</b>: only someone else (customs, the shipping line, the haulier) can fix it.',
        'This first shift is gentle. Problems arrive one at a time, each one is explained the first time you meet it, and "What should I do?" tells you the answer if you are stuck.',
        'Plain-English explanations are on. You can switch them off at the top.',
      ],
    },
  },
  {
    id: 'gate-stint', group: 'act', name: 'Act I · 2  Gate clerk: night shift',
    blurb: 'No ship tonight. Trucks keep coming: drop exports, collect imports. You run the in-gate.',
    tractors: 0, reachStackers: 2, discharge: 0, load: 0, calls: 0, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 80,
    landside: { trucksPerHour: 30, exportShare: 0.5, problemMix: 'stint' },
    stint: {
      role: 'gate', title: 'Gate clerk', start: 8 * 60, length: 60 * 60, speed: 5,
      brief: [
        'You are the in-gate clerk at Coldharbour tonight. Every truck stops at a gate lane and waits for you.',
        'Drop-offs (exports): check the OCR read of the box number (the check digit flags misreads), the booking, the VGM and the seal on the door.',
        'Pick-ups (imports): check the box is in the yard and released by customs, the line and the terminal.',
        'Admit clean trucks. Send fixable problems to the trouble window. Refuse what cannot be fixed tonight.',
        'Keep the queue moving, but never admit a box that should not come in or go out.',
      ],
    },
  },
  {
    id: 'yard-stint', group: 'act', name: 'Act I · 3  Yard operator: reach stacker',
    blurb: 'A feeder is working and trucks are coming through the gate. You drive RS1 in Block A, bays 01-08.',
    tractors: 5, reachStackers: 2, discharge: 48, load: 48, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 30,
    // A truck wave lands 20-35 min into the stint, while the crane is busy (INVENTED size and timing, A-031).
    landside: { trucksPerHour: 14, exportShare: 0.5, problemMix: 'normal', peaks: [{ from: 52 * 60, to: 67 * 60, mult: 3 }], bookAhead: [20, 90] },
    stint: {
      role: 'yard', title: 'Yard operator', start: 32 * 60, length: 60 * 60, speed: 5, rs: 0,
      brief: [
        'You drive reach stacker RS1 in Block A, bays 01-08. RS2 (automatic) runs bays 09-16.',
        'Tractors bring discharged boxes and fetch boxes for loading. Trucks drop exports and collect imports.',
        'Pick a job, then tap where the box goes. Buried boxes must be dug out first: every box you move out of the way is a rehandle.',
        'Stack with the future in mind: exports for the next ship should not sit under imports, and heavy exports are loaded first.',
        'The crane is king: a tractor waiting for you means the ship waits too.',
        'Listen to the radio. The planner will warn you before the trucks come in a wave: use the quiet before it to tidy up.',
      ],
    },
  },
  {
    id: 'yard-two-stint', group: 'act', name: 'Act I · 3b  Yard operator: two reach stackers',
    blurb: 'Same feeder, same truck wave, but you drive both RS1 and RS2, and they share all of Block A. Who takes which job?',
    tractors: 5, reachStackers: 2, rsShare: true, discharge: 48, load: 48, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 30,
    // The same wave as Act I · 3, a bit bigger: two machines can take more (INVENTED size and timing, A-031, A-067).
    landside: { trucksPerHour: 16, exportShare: 0.5, problemMix: 'normal', peaks: [{ from: 52 * 60, to: 67 * 60, mult: 3 }], bookAhead: [20, 90] },
    stint: {
      role: 'yard', title: 'Yard operator', start: 32 * 60, length: 60 * 60, speed: 5, rs: 0, rsAll: true,
      brief: [
        'You drive both reach stackers, RS1 and RS2. They share all of Block A, bays 01-16, and its four transfer points.',
        'Every vehicle at a TP is a job either machine can do: pick RS1 or RS2 at the top of the console, then give it the job.',
        'They get in each other\'s way: two machines never work the same bay or the bays next to it at once, and neither can drive past one that is lifting. The one that comes second waits ("waits for RS2").',
        'Keep them apart: one on the crane\'s side, one on the trucks? Or both on whatever is oldest? There is more than one good answer.',
        'The crane is king: a tractor waiting for you means the ship waits too. Listen to the radio for the truck wave.',
      ],
    },
  },
  {
    id: 'yard-halves-stint', group: 'act', name: 'Act I · 3c  Yard operator: two reach stackers, half a block each',
    blurb: 'Same feeder, same truck wave as 3b, but each machine keeps to its own half of Block A, with its own transfer points. You drive both.',
    // As Act I · 3b, but the usual layout (one zone per machine): the owner's comparison (2026-12-28).
    tractors: 5, reachStackers: 2, discharge: 48, load: 48, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 30,
    landside: { trucksPerHour: 16, exportShare: 0.5, problemMix: 'normal', peaks: [{ from: 52 * 60, to: 67 * 60, mult: 3 }], bookAhead: [20, 90] },
    stint: {
      role: 'yard', title: 'Yard operator', start: 32 * 60, length: 60 * 60, speed: 5, rs: 0, rsAll: true,
      brief: [
        'You drive both reach stackers. RS1 works Block A bays 01-08 with TP3 and TP4; RS2 works bays 09-16 with TP1 and TP2.',
        'Each half is its own: a vehicle at TP1 is a job for RS2 only. Pick RS1 or RS2 at the top of the console (or tap it on the map); the jobs and bays below are that machine\'s.',
        'The machines never meet, but they don\'t help each other either: one half can be swamped while the other stands idle.',
        'Compare with Act I · 3b, where both share the whole block. Which works the wave better?',
        'The crane is king: a tractor waiting for you means the ship waits too. Listen to the radio for the truck wave.',
      ],
    },
  },
  {
    id: 'quay-feeder', group: 'act', name: 'Act I · 4  Quay controller: first split',
    blurb: 'The MV Wren, a small feeder, comes alongside at berth 1 just after midnight. Two cranes, under an hour of work: plan the split and watch it play out.',
    // The owner's first quay level (2026-12-22, QUAY_LADDER Q1): a short ship, so the split's effect shows fast.
    // Two cranes, the Feeder 500, an uneven ship (one end heavier in the hold), one late export box, no breakdowns.
    tractors: 8, reachStackers: 4, discharge: 16, load: 16, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10,
    landside: { trucksPerHour: 6, exportShare: 0.5, problemMix: 'normal', bookAhead: [20, 90] }, vessel: 'feeder500', shipName: 'MV Wren',
    cranes: 2, tractorMode: 'pooled', holdShare: [0.9, 0.2],
    cards: true, playerSplit: true, lateBox: { after: 20 * 60, minutes: 25 }, lashHold: { after: 15 * 60, minutes: 35 }, lastBoxBy: LASTBOX_FEEDER,
    stint: {
      role: 'quay', title: 'Quay controller', start: 5 * 60, length: 4 * 3600, speed: 10, endsWithShip: true, labourBudget: 16,
      brief: [
        'Your first night as quay controller. The MV Wren, a small feeder, comes alongside berth 1: 16 boxes off, 16 on. Two cranes, STS1 and STS2, about an hour of work.',
        'Your job: plan the crane split, meaning which crane works which bays, and in what order. Drag each bay onto a crane\'s lane. While you drag, the lanes show what that plan does to her last box.',
        'Look at the bays, not just the box counts: boxes in the hold, under a hatch cover, take longer than boxes on deck. Her west end is heavier in the hold.',
        'The clock waits while you plan; sending the split starts the gangs. Then watch it play out: the lanes show each crane\'s forecast against what really happens.',
        'The supervisor may call you about a late export box, or a bay the lashers have to hold. You can still drag bays that haven\'t started on the lanes.',
        'Graded on finishing inside her berth window, service (no boxes left behind) and calls answered. Two gangs are paid the shift either way, so labour is not the test tonight.',
      ],
    },
  },
  {
    id: 'quay-night', group: 'act', name: 'Act I · 5  Quay controller: night shift',
    blurb: 'The MV Ardent Tern, a 170 m feeder, berths just after midnight. STS1 and STS2 work her; STS3 is on call. You run the quay until her last box.',
    // The three-crane feeder with a west end heavier in the hold (an uneven ship), the supervisor's calls, one
    // breakdown you will get, one late export box, and a small chance of more breakdowns (INVENTED rates, A-049).
    tractors: 12, reachStackers: 4, discharge: 90, load: 90, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10,
    // The rest of the port runs as usual: night trucks through the (automatic) gate, so the reach stackers serve
    // the gate as well as the ship (INVENTED rate, A-049).
    landside: { trucksPerHour: 8, exportShare: 0.5, problemMix: 'normal', bookAhead: [20, 90] }, vessel: 'feeder700',
    cranes: 3, craneJoins: [{ crane: 2, after: 2 * 3600, maint: true }], tractorMode: 'pooled', holdShare: [0.8, 0.45],
    cards: true, playerSplit: true, craneBreaks: [{ crane: 0, after: 70 * 60, minutes: 50 }], lateBox: { after: 100 * 60, minutes: 70 }, restow: { pos: 7, boxes: 2 },
    randomBreaks: { perHour: 0.05, min: 15, max: 45 }, lastBoxBy: 290,
    stint: {
      role: 'quay', title: 'Quay controller', start: 5 * 60, length: 10 * 3600, speed: 30, endsWithShip: true, labourBudget: 40,
      brief: [
        'You are the quay controller at berth 1 tonight. The MV Ardent Tern, a 170 m feeder, comes alongside just after midnight: 90 boxes off, 90 on. The rest of the port runs as usual: trucks through the gate, reach stackers serving both.',
        'First, plan the crane split: which crane works which bays. Her bay list is in; the gangs come on at 00:25 and can\'t start without it. The clock waits while you plan; sending the split starts it.',
        'STS1 and STS2 work her from the start. STS3 is in for planned maintenance that is running over: the engineers say about 02:25, and they may be wrong either way. You can call it off sooner (Call STS3), but the job is then left unfinished and it may break down later tonight. A gang is paid the whole 8 h shift, with or without bays to work.',
        'The ship is finished when her slowest crane is (the long crane). Her berth window, the time her last box must be done by, shows on the plan and the lanes.',
        'The split stays yours all night: the berth supervisor reports breakdowns and repairs but moves no bays. Drag bays between cranes on the lanes, Feed first, call or release a crane, pooled or fixed tractors.',
        'The supervisor will still call you for some decisions: a late export box, a restow the lashers find, gangs running past the 04:00 shift change, a crane held up by its neighbour, a slow yard. No answer in time: the safe default.',
        'Gangs are paid by the whole shift and overtime at ×1.5, so finishing on time and paying for as few gangs as you need pull against each other. Graded on: on time, labour, service to the line (no boxes left behind) and calls answered.',
      ],
    },
  },
  {
    id: 'quay-two', group: 'act', name: 'Act I · 6  Quay controller: two feeders',
    blurb: 'Two feeders at once on the two-berth quay. Yours, the MV Saltholm Trader, is at berth 1; the MV Halsey Point, alongside since the evening, works berth 2. Who gets STS3, and when? Then a third ship turns up early.',
    // Step D, D5 (QUAY_LADDER Q3). Four cranes on one rail: STS1-2 at berth 1, STS3-4 at berth 2. STS3 is the crane
    // facing you: call it over (it leaves after its bay in hand) and her ship slows; the MV Grey Plover, due 04:00,
    // comes in at 01:50 for berth 2 while she is still busy (scripted, INVENTED, A-060).
    terminal: 'coldharbour-2b',
    tractors: 16, fleets: [10, 6], reachStackers: 4, discharge: 75, load: 75, calls: 0, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10,
    landside: { trucksPerHour: 6, exportShare: 0.5, problemMix: 'normal', bookAhead: [20, 90] },
    cranes: 4, berthCranes: [2, 2], craneReturn: true, tractorMode: 'pooled', holdShare: [0.7, 0.4],
    schedule: [
      { name: 'MV Saltholm Trader', line: 'Tidewater Feeders', berth: 0, eta: 0, sailBy: 240 },
      { name: 'MV Halsey Point', line: 'Kestrel Shipping', berth: 1, eta: -150, alongside: -150, sailBy: 200, discharge: 35, load: 35 },
      { name: 'MV Grey Plover', line: 'Kestrel Shipping', berth: 1, eta: 240, arrive: 110, sailBy: 420, discharge: 40, load: 40 },
    ],
    cards: true, playerSplit: true, lateBox: { after: 60 * 60, minutes: 45 },
    randomBreaks: { perHour: 0.03, min: 15, max: 35 },
    stint: {
      role: 'quay', title: 'Quay controller', start: 5 * 60, length: 9 * 3600, speed: 30, endsWithShip: true, labourBudget: 30,
      brief: [
        'Tonight Coldharbour has two berths working. Yours is berth 1: the MV Saltholm Trader, a feeder for Tidewater, 75 boxes off and 75 on. Berth 2\'s own supervisor is working the MV Halsey Point for Kestrel Shipping: she berthed at 21:30 and has 70 moves left, due to sail by 03:20.',
        'Four cranes share one rail. STS1 and STS2 are yours; STS3 and STS4 are on the Halsey Point. Plan your split first: the clock waits while you plan.',
        'Two cranes will not get the Saltholm Trader out inside her window. STS3, the crane next to you, can come over (Call STS3 over on its lane): it finishes the bay in hand, booms up and travels. The sooner it comes, the sooner you finish, and the later the Halsey Point does: her line counts that.',
        'Later, the MV Grey Plover is due for berth 2. Ships don\'t always keep to their ETA. If she comes early, berth 2 will ask for a crane back: send one, or keep it and let her wait at anchor.',
        'The supervisor still calls you for the usual things: a late export box, a breakdown. No answer in time: the safe default.',
        'Graded on your ship in her window, labour, service to the line, calls answered, and the other berth: how late your choices made the Halsey Point and the Grey Plover.',
      ],
    },
  },
  {
    id: 'mgr-short', group: 'act', name: 'Act I · 7  Shift manager: gangs are short',
    blurb: 'Your first night as shift manager. Two feeders, four cranes, and only three gangs ordered. Where do the gangs go, and is an overtime gang worth it?',
    // Step E, E4 (STEP_E_PLAN Q4). Two berths, two cranes each; three gangs: STS4 starts parked. The berth supervisors
    // run their ships; you move gangs, call one out, hand a crane over or lend tractors (INVENTED set-up, A-064).
    terminal: 'coldharbour-2b',
    tractors: 16, fleets: [8, 8], reachStackers: 4, discharge: 60, load: 60, calls: 0, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10,
    landside: { trucksPerHour: 6, exportShare: 0.5, problemMix: 'normal', bookAhead: [20, 90] },
    cranes: 4, berthCranes: [2, 2], tractorMode: 'pooled', holdShare: [0.7, 0.4],
    seat: 'manager', cards: true, gangs: [3, 0], parked: [3],
    schedule: [
      { name: 'MV Saltholm Trader', line: 'Tidewater Feeders', berth: 0, eta: -30, alongside: -30, sailBy: 260 },
      { name: 'MV Halsey Point', line: 'Kestrel Shipping', berth: 1, eta: -30, alongside: -30, sailBy: 250, discharge: 50, load: 50 },
    ],
    stint: {
      role: 'quay', title: 'Shift manager', start: 5 * 60, length: 7 * 3600, speed: 30, endsWithShip: true, labourBudget: 28,
      brief: [
        'Tonight you are the shift manager: the whole quay is yours, both berths. Each berth has its own supervisor who runs the ship (the split, the calls). You run what they share: the gangs, the cranes and the tractors.',
        'Berth 1 has the MV Saltholm Trader for Tidewater, 60 boxes off and 60 on, last box by 04:00. Berth 2 has the MV Halsey Point for Kestrel, 50 off and 50 on, last box by 03:50. Both are alongside and working.',
        'Four cranes, but only three gangs were ordered for the night: STS1 and STS2 on the Saltholm Trader, STS3 on the Halsey Point, STS4 parked. A crane works only with a gang. None are ordered for the 04:00 shift: a crane still working then is on overtime.',
        'Your levers, on the gang row at the top: send a gang from one crane to another (it finishes its bay in hand, then walks over, about 15 min); call out an overtime gang from home (about 45 min to get in, paid at least 4 h at ×1.5); hand an end crane to the other berth; lend tractors.',
        'When a ship is running late with a crane standing idle, the call comes to you with what each answer does to both ships. No answer: nothing changes. Step in at a berth if you want its split and calls yourself.',
        'Graded on both ships against their windows, labour (gang-hours, overtime counts ×1.5), boxes left behind and calls answered.',
      ],
    },
  },
  {
    id: 'mgr-night', group: 'act', name: 'Act I · 8  Shift manager: the whole quay',
    blurb: 'The whole quay over a night: a window ship on berth 1, a tide-bound feeder on berth 2, a third ship due, four gangs for six cranes. Then a gang goes home sick and a crane breaks down.',
    // Step E, E4 (STEP_E_PLAN Q6). Six cranes, three a berth; four gangs, five from the 04:00 shift. The MV Halsey
    // Point must catch her tide (her line sails her short, or she misses it: 12 h); the MV Grey Plover is due at berth
    // 2 once she has gone. A gang goes home sick at 01:30; STS2 breaks down (INVENTED set-up, A-064).
    terminal: 'coldharbour-2b',
    tractors: 16, fleets: [8, 8], reachStackers: 4, discharge: 60, load: 60, calls: 0, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10,
    landside: { trucksPerHour: 6, exportShare: 0.5, problemMix: 'normal', bookAhead: [20, 90] },
    cranes: 6, berthCranes: [3, 3], tractorMode: 'pooled', holdShare: [0.7, 0.4], etaNoise: 20,
    seat: 'manager', cards: true, gangs: [4, 5], parked: [2, 5], sickGang: { at: 90 * 60 },
    craneBreaks: [{ crane: 1, after: 100 * 60, minutes: 45 }],
    schedule: [
      { name: 'MV Ardent Tern', line: 'Northwind Lines', berth: 0, eta: -30, alongside: -30, sailBy: 270, discharge: 70, load: 70 },
      { name: 'MV Halsey Point', line: 'Kestrel Shipping', berth: 1, eta: -30, alongside: -30, sailBy: 210, discharge: 50, load: 50, tide: { sailShort: 10 } },
      { name: 'MV Grey Plover', line: 'Kestrel Shipping', berth: 1, eta: 240, sailBy: 420, discharge: 35, load: 35 },
    ],
    stint: {
      role: 'quay', title: 'Shift manager', start: 5 * 60, length: 9 * 3600, speed: 30, endsWithShip: true, labourBudget: 78,
      brief: [
        'The whole quay tonight, both berths and six cranes. Four gangs are ordered till the 04:00 shift change, five after it.',
        'Berth 1: the MV Ardent Tern for Northwind, 70 off and 70 on, last box by 04:10. Berth 2: the MV Halsey Point for Kestrel, 50 off and 50 on. She is tide-bound: her last box must be aboard by 03:10 for the 03:30 tide. If she isn\'t done, Kestrel sail her short (up to 10 exports left behind) or she misses the tide and waits 12 h.',
        'Once the Halsey Point has gone, the MV Grey Plover comes in to berth 2 (due about 04:00), 35 off and 35 on, last box by 06:40.',
        'STS3 and STS6 start without gangs. Send a gang to a crane, call one out on overtime, hand an end crane across, lend tractors, or step in at a berth to run it yourself. Things will go wrong tonight.',
        'A call that comes to you shows what each answer does to both ships. No answer: nothing changes.',
        'Graded on every ship against her window (the tide for the Halsey Point), labour, boxes left behind and calls answered.',
      ],
    },
  },
];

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
