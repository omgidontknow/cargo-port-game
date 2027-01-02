/** The Acts (play in order); data only. Part of SCENARIOS (src/sim/scenarios.ts), in menu order. */
import type { Scenario } from '../scenarios';

/** The first-split Act's berth window, minutes after work starts (INVENTED, calibrated with bot players, A-050). */
const LASTBOX_FEEDER = 75;

export const ACTS: Scenario[] = [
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
    blurb: 'A series of ships, the first ones small. You drive both RS1 and RS2, and they share all of Block A: who takes which job, and are the next ship\'s boxes ready when she comes?',
    // Owner (2027-01-01): a series of ships, the first ones small so the next comes soon; the next ships' exports
    // come in by truck during the shift (INVENTED sizes, gap and truck rate, A-073).
    tractors: 6, reachStackers: 2, rsShare: true, discharge: 36, load: 36, calls: 4, callGapMinutes: 0, vessel: 'feeder300',
    yardSeries: { preNext: 0.5, rate: 19, sizes: [[20, 20], [30, 30]] },
    transhipLoop: false, instantLandside: false, backgroundImports: 30,
    landside: { trucksPerHour: 10, exportShare: 0.6, problemMix: 'normal', bookAhead: [20, 90] },
    stint: {
      role: 'yard', title: 'Yard operator', start: 20 * 60, length: 7 * 3600, speed: 10, rs: 0, rsAll: true,
      brief: [
        'You drive both reach stackers, RS1 and RS2. They share all of Block A, bays 01-16, and its four transfer points.',
        'Every vehicle at a TP is a job either machine can do: pick RS1 or RS2 at the top of the console, then give it the job.',
        'They get in each other\'s way: two machines never work the same bay or the bays next to it at once, and neither can drive past one that is lifting. The one that comes second waits ("waits for RS2").',
        'Keep them apart: one on the crane\'s side, one on the trucks? Or both on whatever is oldest? There is more than one good answer.',
        'Ships come one after another: a small feeder first, then bigger ones. Trucks bring the next ships\' export boxes all shift: stack them so each ship\'s boxes are on top and together when she comes, and keep the trucks moving.',
        'Each ship has a berth window: her last box by a set time (her moves at 19 an hour, from her first move). The This ship card shows her forecast against it, and every ship on time counts in your score.',
        'The crane is king: a tractor waiting for you means the ship waits too.',
      ],
    },
  },
  {
    id: 'yard-four-stint', group: 'act', name: 'Act I · 3c  Yard operator: four reach stackers, one TP each',
    blurb: 'The same series of ships as 3b, with four machines: each keeps to its own quarter of Block A and its own transfer point. You drive all four.',
    // Owner (2027-01-01): 3c with four machines, each tied (optionally) to one TP; the other way is in pairs, below
    // (SIMPLIFIED: real blocks often have one machine per block; A-074).
    tractors: 8, reachStackers: 4, discharge: 48, load: 48, calls: 4, callGapMinutes: 0, vessel: 'feeder300',
    yardSeries: { preNext: 0.5, rate: 25, sizes: [[24, 24], [40, 40]] },
    transhipLoop: false, instantLandside: false, backgroundImports: 30,
    landside: { trucksPerHour: 14, exportShare: 0.6, problemMix: 'normal', bookAhead: [20, 90] },
    stint: {
      role: 'yard', title: 'Yard operator', start: 20 * 60, length: 7 * 3600, speed: 10, rs: 0, rsAll: true,
      variants: [{ id: 'yard-four-stint', label: 'One TP each' }, { id: 'yard-halves-stint', label: 'In pairs' }],
      brief: [
        'You drive four reach stackers, each in its own quarter of Block A (four bays) with its own transfer point: RS1 at TP4, RS2 at TP3, RS3 at TP2, RS4 at TP1.',
        'A vehicle at a TP is a job for that TP\'s machine only. Tap the job, a stack or a dig-out and its machine takes your orders.',
        'The machines never meet, but they don\'t help each other: one quarter can be swamped while the next stands idle. Use the quiet ones to dig out what is due.',
        'Or work them in pairs: two machines share each half of the block and its two TPs (the switch above Start).',
        'Ships come one after another: a small feeder first, then bigger ones. Trucks bring the next ships\' export boxes all shift: stack them so each ship\'s boxes are on top and together when she comes, and keep the trucks moving.',
        'Each ship has a berth window: her last box by a set time (her moves at 25 an hour, from her first move). The This ship card shows her forecast against it, and every ship on time counts in your score.',
        'The crane is king: a tractor waiting for you means the ship waits too.',
      ],
    },
  },
  {
    id: 'yard-halves-stint', group: 'act', name: 'Act I · 3c  Yard operator: four reach stackers in pairs',
    blurb: 'The same series of ships as 3b, with four machines in two pairs: each pair shares half of Block A and its two transfer points. You drive all four.',
    // As 3c above, but two machines per half (rsShare): each pair shares its half as 3b's pair shares the block.
    tractors: 8, reachStackers: 4, rsShare: true, discharge: 48, load: 48, calls: 4, callGapMinutes: 0, vessel: 'feeder300',
    yardSeries: { preNext: 0.5, rate: 25, sizes: [[24, 24], [40, 40]] },
    transhipLoop: false, instantLandside: false, backgroundImports: 30,
    landside: { trucksPerHour: 14, exportShare: 0.6, problemMix: 'normal', bookAhead: [20, 90] },
    stint: {
      role: 'yard', title: 'Yard operator', start: 20 * 60, length: 7 * 3600, speed: 10, rs: 0, rsAll: true,
      variants: [{ id: 'yard-four-stint', label: 'One TP each' }, { id: 'yard-halves-stint', label: 'In pairs' }],
      brief: [
        'You drive four reach stackers in two pairs. RS1 and RS2 share bays 01-08 with TP3 and TP4; RS3 and RS4 share bays 09-16 with TP1 and TP2.',
        'A vehicle at a TP is a job for either machine of its pair. Tap a machine, then give it the job; tapping a job or stack in the other half picks that half\'s machine.',
        'Machines of a pair get in each other\'s way, as in 3b: never the same bay or the bays next to it at once, and neither drives past one that is lifting.',
        'Or give each machine its own TP (the switch above Start).',
        'Ships come one after another: a small feeder first, then bigger ones. Trucks bring the next ships\' export boxes all shift: stack them so each ship\'s boxes are on top and together when she comes, and keep the trucks moving.',
        'Each ship has a berth window: her last box by a set time (her moves at 25 an hour, from her first move). The This ship card shows her forecast against it, and every ship on time counts in your score.',
        'The crane is king: a tractor waiting for you means the ship waits too.',
      ],
    },
  },
  {
    id: 'yard-twin-stint', group: 'act', name: 'Act I · 3d  Yard operator: two berths',
    blurb: 'Two berths working at once, a crane on each ship, and four reach stackers across two blocks. Their ships overlap: whose boxes first?',
    // Owner (2027-01-02): yard scenarios with more ships and cranes, ships overlapping in time at neighbouring berths.
    terminal: 'coldharbour-2b',
    // reachStackers is per block on the two-block yard: 2 → four machines, one per half block, two TPs each.
    tractors: 12, fleets: [6, 6], reachStackers: 2, discharge: 48, load: 48, calls: 6, callGapMinutes: 0, vessel: 'feeder300',
    cranes: 2, berthCranes: [1, 1], callBerths: [1], tractorMode: 'pooled',
    yardSeries: { preNext: 0.5, rate: 22, sizes: [[20, 20], [20, 20], [30, 30], [30, 30]] },
    transhipLoop: false, instantLandside: false, backgroundImports: 40,
    landside: { trucksPerHour: 14, exportShare: 0.6, problemMix: 'normal', bookAhead: [20, 90] },
    stint: {
      role: 'yard', title: 'Yard operator', start: 20 * 60, length: 7 * 3600, speed: 10, rs: 0, rsAll: true,
      brief: [
        'Tonight both berths are working, a crane on each ship, and the yard feeds them both. Block A sits behind berth 1 and Block B behind berth 2, but either ship\'s boxes can be in either block.',
        'You drive four reach stackers, two in each block, each in its own half with its own two transfer points: RS1 and RS2 in Block A, RS3 and RS4 in Block B.',
        'The ships overlap: one comes in while the other is still working, so both cranes want boxes at once. A tractor waiting at your TP holds up its crane, whichever berth it came from.',
        'Trucks bring the next ships\' export boxes all shift. Stack each ship\'s boxes on top and together before she comes in: the Next ships card shows each berth\'s next ship and how many of her boxes are buried.',
        'Each ship has a berth window: her last box by a set time (her moves at 22 an hour, from her first move). Each berth\'s card shows its ship\'s forecast against it, and every ship on time counts in your score.',
        'The crane is king, and tonight there are two.',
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
  {
    id: 'quay-busy', group: 'act', name: 'Act I · 9  Quay controller: a busy neighbour',
    blurb: 'Two cranes on your ship at berth 1, four next door at berth 2, where one ship sails and the next comes in while you work. You need a third crane: when do you take STS3, and what does it cost berth 2?',
    // Owner (2027-01-02): new quay scenarios, several cranes, ships overlapping in time at neighbouring berths. Six
    // cranes, three a berth. Berth 2's Halsey Point sails part-way through your night; the Grey Plover arrives early
    // and waits at anchor till the berth is clear (INVENTED set-up, A-080).
    terminal: 'coldharbour-2b',
    tractors: 16, fleets: [8, 8], reachStackers: 4, discharge: 80, load: 80, calls: 0, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10,
    landside: { trucksPerHour: 6, exportShare: 0.5, problemMix: 'normal', bookAhead: [20, 90] },
    cranes: 6, berthCranes: [2, 4], craneReturn: true, tractorMode: 'pooled', holdShare: [0.7, 0.4],
    schedule: [
      { name: 'MV Saltholm Trader', line: 'Tidewater Feeders', berth: 0, eta: 0, sailBy: 270 },
      { name: 'MV Halsey Point', line: 'Kestrel Shipping', berth: 1, eta: -120, alongside: -120, sailBy: 160, discharge: 30, load: 30 },
      { name: 'MV Grey Plover', line: 'Kestrel Shipping', berth: 1, eta: 200, arrive: 165, sailBy: 430, discharge: 55, load: 55 },
    ],
    cards: true, playerSplit: true, lateBox: { after: 80 * 60, minutes: 40 },
    randomBreaks: { perHour: 0.03, min: 15, max: 35 },
    stint: {
      role: 'quay', title: 'Quay controller', start: 5 * 60, length: 9 * 3600, speed: 30, endsWithShip: true, labourBudget: 70,
      brief: [
        'Tonight Coldharbour has both berths working. Yours is berth 1: the MV Saltholm Trader for Tidewater, 80 boxes off and 80 on, last box by 04:10. STS1 and STS2 are yours.',
        'Berth 2 has four cranes, STS3 to STS6, and two ships tonight. The MV Halsey Point berthed at 22:00 and has 60 moves left, last box by 02:20. Once she sails, the MV Grey Plover comes in: due 03:20, last box by 06:50.',
        'Two cranes will not get the Saltholm Trader out on time. STS3, the crane next to you, can come over (Call STS3 over on its lane): now, which slows the Halsey Point, or once her bays are done, which is free but later for you.',
        'When the Grey Plover is in, berth 2 will ask for its crane back. Give it back, or keep it and let her start short. The clock waits while you plan your split.',
        'The supervisor still calls you for the usual things: a late export box, a breakdown. No answer in time: the safe default.',
        'Graded on your ship in her window, labour, service to the line, calls answered, and berth 2: how late your choices made its ships.',
      ],
    },
  },
  {
    id: 'mgr-busy', group: 'act', name: 'Act I · 10  Shift manager: back to back',
    blurb: 'Five ships through two berths in one night, six cranes and five gangs. Ships come early and late and queue at anchor: the next one is always waiting on the one before.',
    // Owner (2027-01-02): ships overlapping in time. Two alongside at the start, three more due, ETAs moved by noise,
    // so the berths' turnarounds overlap and a ship can wait at anchor (INVENTED set-up, A-080).
    terminal: 'coldharbour-2b',
    tractors: 16, fleets: [8, 8], reachStackers: 4, discharge: 60, load: 60, calls: 0, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 10,
    landside: { trucksPerHour: 6, exportShare: 0.5, problemMix: 'normal', bookAhead: [20, 90] },
    cranes: 6, berthCranes: [3, 3], tractorMode: 'pooled', holdShare: [0.7, 0.4], etaNoise: 25,
    seat: 'manager', cards: true, gangs: [4, 5], parked: [2, 5],
    randomBreaks: { perHour: 0.02, min: 15, max: 35 },
    schedule: [
      { name: 'MV Ardent Tern', line: 'Northwind Lines', berth: 0, eta: -60, alongside: -60, sailBy: 190, discharge: 45, load: 45 },
      { name: 'MV Halsey Point', line: 'Kestrel Shipping', berth: 1, eta: -90, alongside: -90, sailBy: 160, discharge: 35, load: 35 },
      { name: 'MV Grey Plover', line: 'Kestrel Shipping', berth: 1, eta: 150, sailBy: 400, discharge: 50, load: 50 },
      { name: 'MV Kittiwake Bay', line: 'Tidewater Feeders', berth: 0, eta: 160, sailBy: 430, discharge: 60, load: 60 },
      { name: 'MV Norrland Star', line: 'Northwind Lines', berth: 1, eta: 360, sailBy: 600, discharge: 40, load: 40 },
    ],
    stint: {
      role: 'quay', title: 'Shift manager', start: 5 * 60, length: 11 * 3600, speed: 30, endsWithShip: true, labourBudget: 90,
      brief: [
        'A busy night on both berths: five ships, six cranes. Four gangs are ordered till the 04:00 shift change, five after it. STS3 and STS6 start without gangs.',
        'Berth 1: the MV Ardent Tern for Northwind, 45 off and 45 on, last box by 02:50. Then the MV Kittiwake Bay for Tidewater, due 02:40, 60 off and 60 on, last box by 06:50.',
        'Berth 2: the MV Halsey Point for Kestrel, 35 off and 35 on, last box by 02:20. Then the MV Grey Plover, due 02:30, 50 off and 50 on, last box by 06:20. Then the MV Norrland Star for Northwind, due 06:00, 40 off and 40 on, last box by 09:40.',
        'Ships don\'t keep to their ETAs. A ship that comes in while her berth is still busy waits at anchor, and her window keeps running: every minute a berth runs over is a minute off the next ship.',
        'Send a gang from one crane to another, call one out on overtime, hand an end crane across, lend tractors, or step in at a berth to run it yourself. A call that comes to you shows what each answer does to both ships. No answer: nothing changes.',
        'Graded on every ship against her window, labour (overtime counts ×1.5), boxes left behind and calls answered.',
      ],
    },
  },
];
