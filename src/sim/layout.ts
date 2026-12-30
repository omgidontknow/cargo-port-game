import { corner, sCurve, Vec } from './geometry';
import { Network, Stand } from './network';
import { COLDHARBOUR, type TerminalDesc } from './terminal';

/**
 * Coldharbour Phase 0 layout (metres; x along the quay, y increasing landward, water at y < 0).
 *
 *  water ~~~~~~~~~~~~~~~~ ship ~~~~~~~~~~~~~~~~~~~~
 *  y=0   quay wall
 *  y=4   STS waterside rail ... hatch cover landing (y~9)
 *  y=17  crane SERVICE lane (W->E)  - only crane-bound tractors, in work-instruction order
 *  y=25  THROUGH lane (W->E)
 *  y=34  STS landside rail
 *  y=90  yard road (E->W) with tractor stands; pool stands (holding area) at the west end
 *  y=97  yard stands, y~106 reach stacker aisle, y~114+ container block (rows 1..3)
 *
 * One-way loop: yard road W -> west connector -> quay lanes E -> east connector -> yard road.
 */
export interface Layout {
  net: Network;
  serviceLink: number;
  /** One working lane per crane (STS1's is `serviceLink`), REAL in principle, one-per-crane SIMPLIFIED (A-035). */
  craneLanes: number[];
  /** Yard queue buffer stands (A-033), head of the queue served first; off the quay past the rail end. */
  bufferStands: number[];
  /** The yard queue's entry box: the last point before the yard road where a tractor can still turn into a queue bay. */
  bufferBox: number;
  serviceStartX: number;
  firstPoolBox: number; // decision point: crane-bound tractors either continue or wait here
  releaseBox: number; // passing this box = released to the crane in order
  quayBox: number;
  poolStandLinks: Set<number>;
  block: BlockGeom;
  laneY: { service: number; through: number; hatch: number; railSea: number; railLand: number; road: number; cranes: number[] };
  /** Truck (landside) network, when the scenario has external trucks. */
  land: LandsideGeom | null;
  /** World extent to show: [x0, y0, x1, y1] (camera fit and clamp). */
  bounds: [number, number, number, number];
  /** The description it was built from (D1), the rail ends, and the berths' ship x. */
  terminal: TerminalDesc;
  rail: { min: number; max: number };
  berths: { name: string; x: number }[];
}

/** Landside road links/stands used by external trucks (Phase 1). */
export interface LandsideGeom {
  spawnLink: number; // public road in; trucks queue here for the in-gate
  gateStands: number[]; // in-gate lanes (stand ids)
  troubleStands: number[]; // trouble window parking
  troubleThrough: number; // through lane of the trouble station
  yardLineLink: number; // last lane before the yard entry box (stop line: wait for a TP)
  outGateLink: number; // out road lane with the OCR portal
  outGateStopS: number;
  despawnLink: number; // public road out; trucks vanish at its end
  holdStands: number[]; // holding area: admitted trucks wait here for a transfer point
  colX: number; gateY: number; troubleY: number; holdY: number; outY: number; outGateX: number;
  fenceY: number; fenceX0: number; // terminal fence: south edge and west edge (landside layouts)
}

export interface BlockGeom {
  x0: number; bays: number; bayPitch: number; rows: number; rowY0: number; rowPitch: number;
  /** The blocks making up the yard, west to east (D1): first bay's x, bays, letter. Bays are numbered on across them. */
  parts: { x0: number; bays: number; name: string }[];
  aisleY: number; zones: { x0: number; x1: number }[];
}

export interface LayoutOptions { zones: number; tractors: number; landside?: boolean; cranes?: number }

const ROAD_Y = 90;
const STAND_Y = 97;
const SERVICE_Y = 17;
const THROUGH_Y = 25;
const CRANE_LANE_PITCH = 4; // m between working lanes under the crane (INVENTED, ~3.5–4 m lanes)
const BOX_SPEED = 3.0;
const LANE_SPEED = 7.0;
const STAND_LEN = 24;
/** Diverge/merge box length of the yard queue buffer, m: it must fit between the quay and the yard road (INVENTED). */
const BUF_BOX = 8;

export function buildLayout(opts: LayoutOptions, T: TerminalDesc = COLDHARBOUR): Layout {
  const net = new Network();
  const q = T.quay, XW = q.west, XE = q.east, LX0 = q.laneX0, LX1 = q.laneX1;
  const TRUCK_X = T.truckX, EXIT_X = T.exitX;
  // Reach-stacker zones: 1, 2 or 4 per block, each block split evenly.
  const nz = opts.zones >= 4 ? 4 : opts.zones === 2 ? 2 : 1;
  const zoneEdges = (bx: number, bw: number) => Array.from({ length: nz }, (_, i) => ({ x0: bx + (i * bw) / nz, x1: bx + ((i + 1) * bw) / nz }));
  const block: BlockGeom = {
    x0: T.blocks[0].x0, bays: T.blocks.reduce((a, b) => a + b.bays, 0), bayPitch: 12.5,
    parts: T.blocks.map((b, i) => ({ x0: b.x0, bays: b.bays, name: String.fromCharCode(65 + i) })), rows: 3, rowY0: 114.5, rowPitch: 2.6, aisleY: 106,
    // 1, 2 or 4 reach-stacker zones (four for the multi-crane scenarios: one transfer point each).
    zones: T.blocks.flatMap((b) => zoneEdges(b.x0, b.bays * 12.5)),
  };
  const zoneOf = (x: number) => block.zones.findIndex((z) => x >= z.x0 && x < z.x1);

  // --- Quay: the west box splits the connector into the crane lanes and the through lane. STS1's lane is at
  // y 17 (as with one crane); more cranes get lanes landward of it, and the through lane moves landward to suit.
  const nCranes = Math.max(1, opts.cranes ?? 1);
  const laneYs = Array.from({ length: nCranes }, (_, k) => SERVICE_Y + k * CRANE_LANE_PITCH);
  const throughY = nCranes <= 2 ? THROUGH_Y : SERVICE_Y + nCranes * CRANE_LANE_PITCH + 0.5;
  const nWestTop = net.node({ x: XW, y: 45 });
  const svcStart = laneYs.map((y) => net.node({ x: LX0, y }));
  const nThrStart = net.node({ x: LX0, y: throughY });
  const westIn = (y: number, to: number) => ({ from: nWestTop, to, pts: corner({ x: XW, y: 45 }, { x: XW, y }, { x: LX0, y }, 16) });
  const qw = net.box('QW', [westIn(laneYs[0], svcStart[0]), westIn(throughY, nThrStart), ...laneYs.slice(1).map((y, k) => westIn(y, svcStart[k + 1]))], BOX_SPEED);
  const svcEnd = laneYs.map((y) => net.node({ x: LX1, y }));
  const nThrEnd = net.node({ x: LX1, y: throughY });
  const lanes = laneYs.map((y, k) => net.lane(svcStart[k], svcEnd[k], [{ x: LX0, y }, { x: LX1, y }], 10, 'service', k === 0 ? 'service' : `service${k}`, LANE_SPEED, 5000));
  const service = lanes[0];
  net.lane(nThrStart, nThrEnd, [{ x: LX0, y: throughY }, { x: LX1, y: throughY }], 20, 'through', 'through', LANE_SPEED);
  const nEastTop = net.node({ x: XE, y: 45 });
  const eastOut = (from: number, y: number) => ({ from, to: nEastTop, pts: corner({ x: LX1, y }, { x: XE, y }, { x: XE, y: 45 }, 16) });
  net.box('QE', [eastOut(svcEnd[0], laneYs[0]), eastOut(nThrEnd, throughY), ...laneYs.slice(1).map((y, k) => eastOut(svcEnd[k + 1], y))], BOX_SPEED);

  // --- East connector: past the east end of the crane rail it runs through the yard queue buffer (A-033): four
  // parallel stands where laden tractors with no transfer point yet wait their turn, off the crane lanes, and a
  // through lane for tractors that have one. Then down to the yard road (turning west).
  const S = { x: 0, y: 1 }, E = { x: 1, y: 0 };
  const buf = axisStation(net, nEastTop, { x: XE, y: 45 }, S, E, [-6.5, 6.5, -13, 13], BUF_BOX, 'buffer', 'buffer', ['Q1', 'Q2', 'Q3', 'Q4']);
  const yBuf = buf.exitPt.y;
  // The yard road's east end: 33 m short of the rail's end, or the first transfer point's entry if that lies further
  // east (the two-berth Coldharbour's TP1 does, by 3 m: the road and the station were drawn 3 m apart).
  const tpIn = Math.max(-Infinity, ...T.blocks.flatMap((b) => b.tps)) + 13 + STAND_LEN / 2;
  const RX = Math.max(XE - 33, tpIn);
  const nRoadE = net.node({ x: RX, y: ROAD_Y });
  let nTruckIn = -1;
  if (!opts.landside) {
    net.lane(buf.exit, nRoadE, [{ x: XE, y: yBuf }, ...corner({ x: XE, y: yBuf }, { x: XE, y: ROAD_Y }, { x: XE - 18, y: ROAD_Y }, ROAD_Y - yBuf), { x: RX, y: ROAD_Y }], 10, 'lane', 'eastConn', LANE_SPEED);
  } else {
    // Yard entry box: tractors from the quay and trucks from the gate merge onto the yard road.
    nTruckIn = net.node({ x: TRUCK_X, y: 112 });
    net.box('YE', [
      { from: buf.exit, to: nRoadE, pts: [...corner({ x: XE, y: yBuf }, { x: XE, y: ROAD_Y }, { x: XE - 15, y: ROAD_Y }, ROAD_Y - yBuf), { x: RX, y: ROAD_Y }] },
      { from: nTruckIn, to: nRoadE, pts: [{ x: TRUCK_X, y: 112 }, ...corner({ x: TRUCK_X, y: 100 }, { x: TRUCK_X, y: ROAD_Y }, { x: TRUCK_X - 10, y: ROAD_Y }, 10), { x: RX, y: ROAD_Y }] },
    ], BOX_SPEED);
  }

  // --- Yard stations (one stand each, landward of the road).
  let entry = nRoadE;
  let x = RX;
  const station = (cx: number, offsets: number[], kind: 'yard' | 'pool', boxLen: number) => {
    const half = boxLen + STAND_LEN / 2;
    const xIn = cx + half;
    if (x > xIn + 0.01) {
      const n = net.node({ x: xIn, y: ROAD_Y });
      net.lane(entry, n, [{ x, y: ROAD_Y }, { x: xIn, y: ROAD_Y }], 12, 'lane', `road${Math.round(x)}`, LANE_SPEED);
      entry = n;
    }
    const xa = cx + STAND_LEN / 2, xb = cx - STAND_LEN / 2, xOut = cx - half;
    const roadA = net.node({ x: xa, y: ROAD_Y });
    const roadB = net.node({ x: xb, y: ROAD_Y });
    const exit = net.node({ x: xOut, y: ROAD_Y });
    const sa = offsets.map((o) => net.node({ x: xa, y: ROAD_Y + o }));
    const sb = offsets.map((o) => net.node({ x: xb, y: ROAD_Y + o }));
    const tag = `${kind}${Math.round(cx)}`;
    const div = net.box(`${tag}.in`, [
      { from: entry, to: roadA, pts: [{ x: xIn, y: ROAD_Y }, { x: xa, y: ROAD_Y }] },
      ...offsets.map((o, i) => ({ from: entry, to: sa[i], pts: sCurve({ x: xIn, y: ROAD_Y }, { x: xa, y: ROAD_Y + o }, 12), penalty: 1000 })),
    ], BOX_SPEED);
    net.lane(roadA, roadB, [{ x: xa, y: ROAD_Y }, { x: xb, y: ROAD_Y }], STAND_LEN, 'lane', `${tag}.road`, LANE_SPEED);
    const standLinks = offsets.map((o, i) => net.lane(sa[i], sb[i], [{ x: xa, y: ROAD_Y + o }, { x: xb, y: ROAD_Y + o }], STAND_LEN, 'stand', `${tag}.stand${i}`, BOX_SPEED));
    const mer = net.box(`${tag}.out`, [
      { from: roadB, to: exit, pts: [{ x: xb, y: ROAD_Y }, { x: xOut, y: ROAD_Y }] },
      ...offsets.map((o, i) => ({ from: sb[i], to: exit, pts: sCurve({ x: xb, y: ROAD_Y + o }, { x: xOut, y: ROAD_Y }, 12) })),
    ], BOX_SPEED);
    standLinks.forEach((l) => net.addStand({
      name: kind === 'yard' ? `TP${net.stands.filter((s) => s.kind === 'yard').length + 1}` : `P${net.stands.filter((s) => s.kind === 'pool').length + 1}`,
      link: l.id, stopS: (STAND_LEN + 17.5) / 2, kind, zone: kind === 'yard' ? zoneOf(cx) : -1, x: cx,
    }));
    entry = exit;
    x = xOut;
    return { div: div.cell, mer: mer.cell };
  };

  // Yard: four transfer points (TP), two per reach-stacker zone in the 2-RS layout.
  for (const cx of T.blocks.flatMap((b) => b.tps).sort((a, b) => b - a)) station(cx, [STAND_Y - ROAD_Y], 'yard', 13);

  // Truck exit: after the last transfer point, trucks leave the yard road southward to the out road.
  let nYardExit = -1;
  if (opts.landside) {
    const nOn = net.node({ x: EXIT_X - 4, y: ROAD_Y });
    nYardExit = net.node({ x: EXIT_X, y: 106 });
    net.box('YX', [
      { from: entry, to: nOn, pts: [{ x, y: ROAD_Y }, { x: EXIT_X - 4, y: ROAD_Y }] },
      { from: entry, to: nYardExit, pts: [{ x, y: ROAD_Y }, ...corner({ x: EXIT_X + 10, y: ROAD_Y }, { x: EXIT_X, y: ROAD_Y }, { x: EXIT_X, y: 100 }, 10), { x: EXIT_X, y: 106 }], penalty: 1000 },
    ], BOX_SPEED);
    entry = nOn; x = EXIT_X - 4;
  }

  // Pool / holding area: stands on both sides of the road (always >= tractor count).
  // Up to 8 tractors: two stations of four; more (multi-crane scenarios): a third row each side.
  // Two berths' fleets (D3, over 12 tractors): a fourth row each side.
  const perStation = opts.tractors > 12 ? 8 : opts.tractors > 8 ? 6 : 4;
  const poolStations = Math.max(2, Math.ceil(opts.tractors / perStation));
  const poolBoxes: { div: number; mer: number }[] = [];
  let pcx = opts.landside ? T.poolX.landside : T.poolX.quayOnly;
  for (let i = 0; i < poolStations; i++) {
    poolBoxes.push(station(pcx, perStation === 8 ? [-7, 7, -14, 14, -21, 21, -28, 28] : perStation === 6 ? [-7, 7, -14, 14, -21, 21] : [-7, 7, -14, 14], 'pool', 20));
    pcx -= 64;
  }
  if (x < 25) throw new Error('pool does not fit');
  // Road continues to the west connector and up to the quay.
  net.lane(entry, nWestTop, [{ x, y: ROAD_Y }, ...corner({ x: XW + 18, y: ROAD_Y }, { x: XW, y: ROAD_Y }, { x: XW, y: 72 }, 10), { x: XW, y: 45 }], 10, 'lane', 'westConn', LANE_SPEED);


  const land = opts.landside ? buildLandside(net, nTruckIn, nYardExit, TRUCK_X, EXIT_X) : null;

  return {
    land,
    bounds: land ? T.bounds.landside : T.bounds.quayOnly,
    terminal: T, rail: { min: q.railMin, max: q.railMax }, berths: T.berths,
    bufferStands: buf.ids, bufferBox: buf.inCell,
    net, serviceLink: service.id, craneLanes: lanes.map((l) => l.id), serviceStartX: LX0,
    firstPoolBox: poolBoxes[0].div, releaseBox: poolBoxes[poolBoxes.length - 1].mer, quayBox: qw.cell,
    poolStandLinks: new Set(net.stands.filter((s) => s.kind === 'pool').map((s) => s.link)),
    block,
    laneY: { service: SERVICE_Y, through: throughY, hatch: 9, railSea: 4, railLand: 34, road: ROAD_Y, cranes: laneYs },
  };
}

/**
 * A station along an axis-aligned road: diverge box, through lane, parallel stand lanes, merge box.
 * `dir` = unit travel direction, `nrm` = unit normal (stand side for positive offsets).
 */
function axisStation(net: Network, entry: number, p0: Vec, dir: Vec, nrm: Vec, offsets: number[], boxLen: number, kind: Stand['kind'], tag: string, names: string[]) {
  const at = (d: number, o = 0): Vec => ({ x: p0.x + dir.x * d + nrm.x * o, y: p0.y + dir.y * d + nrm.y * o });
  const a = boxLen, b = boxLen + STAND_LEN, e = b + boxLen;
  const roadA = net.node(at(a)), roadB = net.node(at(b)), exit = net.node(at(e));
  const sa = offsets.map((o) => net.node(at(a, o)));
  const sb = offsets.map((o) => net.node(at(b, o)));
  const inBox = net.box(`${tag}.in`, [
    { from: entry, to: roadA, pts: [at(0), at(a)] },
    ...offsets.map((o, i) => ({ from: entry, to: sa[i], pts: sCurve(at(0), at(a, o), 12), penalty: 1000 })),
  ], BOX_SPEED);
  const through = net.lane(roadA, roadB, [at(a), at(b)], STAND_LEN, 'lane', `${tag}.road`, LANE_SPEED);
  const ids: number[] = [];
  offsets.forEach((o, i) => {
    const l = net.lane(sa[i], sb[i], [at(a, o), at(b, o)], STAND_LEN, 'stand', `${tag}.stand${i}`, BOX_SPEED);
    ids.push(net.addStand({ name: names[i], link: l.id, stopS: (STAND_LEN + 17.5) / 2, kind, zone: -1, x: at(a + STAND_LEN / 2, o).x }).id);
  });
  net.box(`${tag}.out`, [
    { from: roadB, to: exit, pts: [at(b), at(e)] },
    ...offsets.map((o, i) => ({ from: sb[i], to: exit, pts: sCurve(at(b, o), at(e), 12) })),
  ], BOX_SPEED);
  return { exit, exitPt: at(e), ids, through: through.id, inCell: inBox.cell };
}

/**
 * Coldharbour landside (Phase 1, re-laid 2026-12-13): the land side sits SOUTH of the yard, opposite the quay, as
 * at most real terminals. Trucks arrive from the south on the public road, pass the in-gate, the trouble window
 * and a holding area, then enter the yard road from the east. They leave the yard road west of the block, drive
 * south and west through the out-gate.
 *
 *   y=322 x=-45..430   public road in from the west, outside the fence, turning north at x=430 (#110; trucks queue here)
 *   x=430 y=322..300   up to the gate
 *   x=430 y=300..252   in-gate: 2 lanes
 *   x=430 y=244..196   trouble window: 6 parking bays either side of a through lane
 *   y=196..184         REF: refused trucks turn west onto the out road
 *   x=430 y=184..136   holding area: 4 bays where admitted trucks wait for a transfer point
 *   x=430 y=136..112   yard line into the yard entry box
 *   y=186 x=412..60    out road and out-gate (OCR portal at x=100); public road out to the west
 *   x=176 y=106..170   truck exit from the yard road (southbound)
 */
const OUT_Y = 186;
const FENCE_Y = 296;
/** #110: the public road in, outside the fence: from off the map in the west to the gate's column. */
const IN_Y = FENCE_Y + 26, IN_X0 = -45;
function buildLandside(net: Network, nTruckIn: number, nYardExit: number, COL_X: number, EXIT_X: number): LandsideGeom {
  const N = { x: 0, y: -1 }, E = { x: 1, y: 0 };
  // #110: the public road in comes from the west along the outside of the fence and turns north into the gate, so the
  // queue of trucks waiting for the gate lies along the bottom of the map where it can be seen (it was 52 m long).
  const nSpawn = net.node({ x: IN_X0, y: IN_Y });
  const nGateLine = net.node({ x: COL_X, y: 300 });
  const spawn = net.lane(nSpawn, nGateLine, [{ x: IN_X0, y: IN_Y }, ...corner({ x: COL_X - 20, y: IN_Y }, { x: COL_X, y: IN_Y }, { x: COL_X, y: IN_Y - 20 }, 12), { x: COL_X, y: 300 }], 12, 'lane', 'pubIn', LANE_SPEED);
  const gate = axisStation(net, nGateLine, { x: COL_X, y: 300 }, N, E, [-6.5, 6.5], 12, 'gate', 'ingate', ['Gate 1', 'Gate 2']);
  const nTr = net.node({ x: COL_X, y: 244 });
  net.lane(gate.exit, nTr, [gate.exitPt, { x: COL_X, y: 244 }], 8, 'lane', 'gateApron', LANE_SPEED);
  const tr = axisStation(net, nTr, { x: COL_X, y: 244 }, N, E, [-7, 7, -14, 14, -21, 21], 12, 'trouble', 'trouble', ['TW1', 'TW2', 'TW3', 'TW4', 'TW5', 'TW6']);
  // Refusal diverge (y=196): refused trucks turn west onto the out road; admitted ones go on to the holding area.
  const yRef = tr.exitPt.y;
  const nHoldIn = net.node({ x: COL_X, y: yRef - 12 });
  const nOutStart = net.node({ x: COL_X - 18, y: OUT_Y });
  net.box('REF', [
    { from: tr.exit, to: nHoldIn, pts: [{ x: COL_X, y: yRef }, { x: COL_X, y: yRef - 12 }] },
    { from: tr.exit, to: nOutStart, pts: [...corner({ x: COL_X, y: yRef }, { x: COL_X, y: OUT_Y }, { x: COL_X - 10, y: OUT_Y }, 10), { x: COL_X - 18, y: OUT_Y }], penalty: 1000 },
  ], BOX_SPEED);
  const hold = axisStation(net, nHoldIn, { x: COL_X, y: yRef - 12 }, N, E, [-7, 7, -14, 14], 12, 'hold', 'hold', ['H1', 'H2', 'H3', 'H4']);
  const yardLine = net.lane(hold.exit, nTruckIn, [hold.exitPt, { x: COL_X, y: 112 }], 12, 'lane', 'yardLine', LANE_SPEED);
  // Out road with the yard-exit merge, the out-gate portal and the public road out.
  const nMergeIn = net.node({ x: EXIT_X + 16, y: OUT_Y });
  net.lane(nOutStart, nMergeIn, [{ x: COL_X - 18, y: OUT_Y }, { x: EXIT_X + 16, y: OUT_Y }], 12, 'lane', 'outRoad', LANE_SPEED);
  const nExitDown = net.node({ x: EXIT_X, y: 170 });
  net.lane(nYardExit, nExitDown, [{ x: EXIT_X, y: 106 }, { x: EXIT_X, y: 170 }], 12, 'lane', 'yardExit', LANE_SPEED);
  const nMerged = net.node({ x: EXIT_X - 12, y: OUT_Y });
  net.box('OM', [
    { from: nMergeIn, to: nMerged, pts: [{ x: EXIT_X + 16, y: OUT_Y }, { x: EXIT_X - 12, y: OUT_Y }] },
    { from: nExitDown, to: nMerged, pts: [{ x: EXIT_X, y: 170 }, ...corner({ x: EXIT_X, y: 176 }, { x: EXIT_X, y: OUT_Y }, { x: EXIT_X - 10, y: OUT_Y }, 10), { x: EXIT_X - 12, y: OUT_Y }] },
  ], BOX_SPEED);
  const nGateOut = net.node({ x: 60, y: OUT_Y });
  const outGate = net.lane(nMerged, nGateOut, [{ x: EXIT_X - 12, y: OUT_Y }, { x: 60, y: OUT_Y }], 12, 'lane', 'outGate', LANE_SPEED);
  const nGone = net.node({ x: -45, y: OUT_Y });
  const despawn = net.lane(nGateOut, nGone, [{ x: 60, y: OUT_Y }, { x: -45, y: OUT_Y }], 12, 'lane', 'pubOut', LANE_SPEED);
  return {
    spawnLink: spawn.id, gateStands: gate.ids, troubleStands: tr.ids, troubleThrough: tr.through, holdStands: hold.ids, yardLineLink: yardLine.id,
    outGateLink: outGate.id, outGateStopS: EXIT_X - 12 - 100, despawnLink: despawn.id,
    colX: COL_X, gateY: 300 - 12 - STAND_LEN / 2, troubleY: 244 - 12 - STAND_LEN / 2, holdY: yRef - 24 - STAND_LEN / 2,
    outY: OUT_Y, outGateX: 100, fenceY: FENCE_Y, fenceX0: -14,
  };
}
