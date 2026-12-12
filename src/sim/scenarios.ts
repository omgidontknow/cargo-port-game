export interface Scenario {
  id: string;
  name: string;
  blurb: string;
  tractors: number;
  reachStackers: 1 | 2;
  discharge: number;
  load: number;
  /** Number of vessel calls; Infinity = keep calling (soak). */
  calls: number;
  callGapMinutes: number;
  /** Soak harness: discharged boxes are transhipment boxes for the next call, so the yard stays in steady state. */
  transhipLoop: boolean;
  /** Test harness: landside handover is instant (no tractors), to measure the crane's own cycle. */
  instantLandside: boolean;
  /** Import boxes already in the yard from earlier ships. */
  backgroundImports: number;
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'default', name: 'Phase 0: one ship, two reach stackers',
    blurb: 'A feeder berths at Coldharbour. One STS crane, five tractors, two reach stackers in the yard.',
    tractors: 5, reachStackers: 2, discharge: 48, load: 48, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 20,
  },
  {
    id: 'starved', name: 'Crane starvation: one reach stacker',
    blurb: 'Same ship, but only one reach stacker. Watch the crane wait for tractors that are waiting for the yard.',
    tractors: 5, reachStackers: 1, discharge: 48, load: 48, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: false, backgroundImports: 20,
  },
  {
    id: 'soak', name: 'Soak: back-to-back transhipment calls',
    blurb: 'Test harness: ships keep calling; each discharges transhipment boxes for the next.',
    tractors: 6, reachStackers: 2, discharge: 40, load: 40, calls: Infinity, callGapMinutes: 45,
    transhipLoop: true, instantLandside: false, backgroundImports: 20,
  },
  {
    id: 'crane-only', name: 'Test: crane own cycle (instant landside)',
    blurb: 'Test harness: boxes are supplied and taken away instantly, so only the crane cycle limits the rate.',
    tractors: 0, reachStackers: 2, discharge: 48, load: 48, calls: 1, callGapMinutes: 60,
    transhipLoop: false, instantLandside: true, backgroundImports: 0,
  },
];

export function scenarioById(id: string): Scenario {
  const s = SCENARIOS.find((x) => x.id === id);
  if (!s) throw new Error(`unknown scenario ${id}`);
  return s;
}
