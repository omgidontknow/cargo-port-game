/**
 * Terminal descriptions (step D, D1): the parts of a terminal as data, which `buildLayout` turns into the road network,
 * the rail, the berths and the yard. Each scenario names one (`Scenario.terminal`; default COLDHARBOUR). The Acts keep
 * today's terminal, so their tuning and gates are unchanged; new scenarios can use another description.
 *
 * Metres: x along the quay (west to east), y landward from the quay wall (water at y < 0).
 */
export interface TerminalDesc {
  id: string;
  name: string;
  quay: {
    /** West and east connectors (the one-way loop's ends), x. */
    west: number; east: number;
    /** Where the lanes under the cranes start and end, x. */
    laneX0: number; laneX1: number;
    /** STS rail ends (crane centre limits), x. */
    railMin: number; railMax: number;
  };
  /** Berths along the quay, west to east: where a ship's stern is when all fast (her x), and the cranes' start. */
  berths: { name: string; x: number }[];
  /** Where the cranes start: STS1 over the first berth's ship, the rest parked a crane's width apart from the rail's east end. */
  cranePark: { first: number; spacing: number };
  /** Container blocks, west to east: first bay's x, bays, and the transfer points' centres (x, east to west). */
  blocks: { x0: number; bays: number; tps: number[] }[];
  /** Pool (holding area) first station's centre x: with no landside, and with one. */
  poolX: { quayOnly: number; landside: number };
  /** Truck road north from the gate (x) and the truck exit south from the yard road (x). */
  truckX: number; exitX: number;
  /** World extent to show [x0, y0, x1, y1]: without and with the landside. */
  bounds: { quayOnly: [number, number, number, number]; landside: [number, number, number, number] };
}

/** Coldharbour as played since Phase 0: one berth, one rail, one block of 16 bays, four transfer points. */
export const COLDHARBOUR: TerminalDesc = {
  id: 'coldharbour',
  name: 'Coldharbour',
  quay: { west: 0, east: 440, laneX0: 20, laneX1: 410, railMin: 20, railMax: 395 },
  berths: [{ name: 'Berth 1', x: 100 }],
  cranePark: { first: 125, spacing: 35 },
  blocks: [{ x0: 190, bays: 16, tps: [365, 315, 265, 215] }],
  poolX: { quayOnly: 140, landside: 130 },
  truckX: 430, exitX: 176,
  bounds: { quayOnly: [-20, -40, 456, 137], landside: [-20, -40, 462, 340] },
};

/**
 * Coldharbour with a second berth (step D): the quay, rail and lanes 200 m longer to the east, berth 2 at x 300, and
 * block B east of block A behind it with its own four transfer points. The pool, the west end and the gate's layout are
 * unchanged; the gate's road moves east with the quay's east end.
 * - Berth 2's ship starts 30 m east of where the longest ship at berth 1 ends (a 170 m Feeder 700 from x 100 ends at
 *   270). REAL minimum: the Singapore MPA's berthing clearance is 20 m between ships of 100–180 m LOA at container
 *   terminals (Hong Kong: 15 m at each end up to 200 m). The 30 m used is rounded up from it.
 * - Block B (x 410–610) leaves a 20 m cross aisle after block A (190–390). The aisle width is INVENTED (A-054).
 */
export const COLDHARBOUR_2B: TerminalDesc = {
  id: 'coldharbour-2b',
  name: 'Coldharbour (two berths)',
  quay: { west: 0, east: 640, laneX0: 20, laneX1: 610, railMin: 20, railMax: 595 },
  berths: [{ name: 'Berth 1', x: 100 }, { name: 'Berth 2', x: 300 }],
  cranePark: { first: 125, spacing: 35 },
  blocks: [{ x0: 190, bays: 16, tps: [365, 315, 265, 215] }, { x0: 410, bays: 16, tps: [585, 535, 485, 435] }],
  poolX: { quayOnly: 140, landside: 130 },
  truckX: 630, exitX: 176,
  bounds: { quayOnly: [-20, -40, 656, 137], landside: [-20, -40, 662, 340] },
};

export const TERMINALS: Record<string, TerminalDesc> = { [COLDHARBOUR.id]: COLDHARBOUR, [COLDHARBOUR_2B.id]: COLDHARBOUR_2B };
