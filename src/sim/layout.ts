import { corner, sCurve, Vec } from './geometry';
import { Network, Stand } from './network';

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
  serviceStartX: number;
  firstPoolBox: number; // decision point: crane-bound tractors either continue or wait here
  releaseBox: number; // passing this box = released to the crane in order
  quayBox: number;
  poolStandLinks: Set<number>;
  block: BlockGeom;
  laneY: { service: number; through: number; hatch: number; railSea: number; railLand: number; road: number };
  /** Truck (landside) network, when the scenario has external trucks. */
  land: LandsideGeom | null;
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
  gateX: number; troubleY: number;
}

export interface BlockGeom {
  x0: number; bays: number; bayPitch: number; rows: number; rowY0: number; rowPitch: number;
  aisleY: number; zones: { x0: number; x1: number }[];
}

export interface LayoutOptions { zones: number; tractors: number; landside?: boolean }

const ROAD_Y = 90;
const STAND_Y = 97;
const SERVICE_Y = 17;
const THROUGH_Y = 25;
const XW = 0; // west connector
const XE = 440; // east connector
const BOX_SPEED = 3.0;
const LANE_SPEED = 7.0;
const STAND_LEN = 24;
const TRUCK_X = 430; // northbound truck road east of the block
const EXIT_X = 176; // southbound truck exit west of the block
const IN_Y = 215; // public road in (westbound) and in-gate
const OUT_Y = 150; // out road (westbound)

export function buildLayout(opts: LayoutOptions): Layout {
  const net = new Network();
  const block: BlockGeom = {
    x0: 190, bays: 16, bayPitch: 12.5, rows: 3, rowY0: 114.5, rowPitch: 2.6, aisleY: 106,
    zones: opts.zones === 2 ? [{ x0: 190, x1: 290 }, { x0: 290, x1: 390 }] : [{ x0: 190, x1: 390 }],
  };
  const zoneOf = (x: number) => block.zones.findIndex((z) => x >= z.x0 && x < z.x1);

  // --- Quay: west box splits connector into service + through lanes.
  const nWestTop = net.node({ x: XW, y: 45 });
  const nSvcStart = net.node({ x: 20, y: SERVICE_Y });
  const nThrStart = net.node({ x: 20, y: THROUGH_Y });
  const qw = net.box('QW', [
    { from: nWestTop, to: nSvcStart, pts: corner({ x: XW, y: 45 }, { x: XW, y: SERVICE_Y }, { x: 20, y: SERVICE_Y }, 16) },
    { from: nWestTop, to: nThrStart, pts: corner({ x: XW, y: 45 }, { x: XW, y: THROUGH_Y }, { x: 20, y: THROUGH_Y }, 16) },
  ], BOX_SPEED);
  const nSvcEnd = net.node({ x: 410, y: SERVICE_Y });
  const nThrEnd = net.node({ x: 410, y: THROUGH_Y });
  const service = net.lane(nSvcStart, nSvcEnd, [{ x: 20, y: SERVICE_Y }, { x: 410, y: SERVICE_Y }], 10, 'service', 'service', LANE_SPEED, 5000);
  net.lane(nThrStart, nThrEnd, [{ x: 20, y: THROUGH_Y }, { x: 410, y: THROUGH_Y }], 20, 'through', 'through', LANE_SPEED);
  const nEastTop = net.node({ x: XE, y: 45 });
  net.box('QE', [
    { from: nSvcEnd, to: nEastTop, pts: corner({ x: 410, y: SERVICE_Y }, { x: XE, y: SERVICE_Y }, { x: XE, y: 45 }, 16) },
    { from: nThrEnd, to: nEastTop, pts: corner({ x: 410, y: THROUGH_Y }, { x: XE, y: THROUGH_Y }, { x: XE, y: 45 }, 16) },
  ], BOX_SPEED);

  // --- East connector down to the yard road (turning west).
  const nRoadE = net.node({ x: 407, y: ROAD_Y });
  let nTruckIn = -1;
  if (!opts.landside) {
    net.lane(nEastTop, nRoadE, [{ x: XE, y: 45 }, ...corner({ x: XE, y: 72 }, { x: XE, y: ROAD_Y }, { x: 422, y: ROAD_Y }, 10), { x: 407, y: ROAD_Y }], 10, 'lane', 'eastConn', LANE_SPEED);
  } else {
    // Yard entry box: tractors from the quay and trucks from the gate merge onto the yard road.
    const nConnEnd = net.node({ x: XE, y: 78 });
    net.lane(nEastTop, nConnEnd, [{ x: XE, y: 45 }, { x: XE, y: 78 }], 11, 'lane', 'eastConn', LANE_SPEED);
    nTruckIn = net.node({ x: TRUCK_X, y: 112 });
    net.box('YE', [
      { from: nConnEnd, to: nRoadE, pts: [...corner({ x: XE, y: 78 }, { x: XE, y: ROAD_Y }, { x: 425, y: ROAD_Y }, 10), { x: 407, y: ROAD_Y }] },
      { from: nTruckIn, to: nRoadE, pts: [{ x: TRUCK_X, y: 112 }, ...corner({ x: TRUCK_X, y: 100 }, { x: TRUCK_X, y: ROAD_Y }, { x: 420, y: ROAD_Y }, 10), { x: 407, y: ROAD_Y }] },
    ], BOX_SPEED);
  }

  // --- Yard stations (one stand each, landward of the road).
  let entry = nRoadE;
  let x = 407;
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
  for (const cx of [365, 315, 265, 215]) station(cx, [STAND_Y - ROAD_Y], 'yard', 13);

  // Truck exit: after the last transfer point, trucks leave the yard road southward to the out road.
  let nYardExit = -1;
  if (opts.landside) {
    const nOn = net.node({ x: 172, y: ROAD_Y });
    nYardExit = net.node({ x: EXIT_X, y: 106 });
    net.box('YX', [
      { from: entry, to: nOn, pts: [{ x, y: ROAD_Y }, { x: 172, y: ROAD_Y }] },
      { from: entry, to: nYardExit, pts: [{ x, y: ROAD_Y }, ...corner({ x: 186, y: ROAD_Y }, { x: EXIT_X, y: ROAD_Y }, { x: EXIT_X, y: 100 }, 10), { x: EXIT_X, y: 106 }], penalty: 1000 },
    ], BOX_SPEED);
    entry = nOn; x = 172;
  }

  // Pool / holding area: stands on both sides of the road (always >= tractor count).
  const poolStations = Math.max(2, Math.ceil(opts.tractors / 4));
  const poolBoxes: { div: number; mer: number }[] = [];
  let pcx = opts.landside ? 130 : 140;
  for (let i = 0; i < poolStations; i++) {
    poolBoxes.push(station(pcx, [-7, 7, -14, 14], 'pool', 20));
    pcx -= 64;
  }
  if (x < 25) throw new Error('pool does not fit');
  // Road continues to the west connector and up to the quay.
  net.lane(entry, nWestTop, [{ x, y: ROAD_Y }, ...corner({ x: 18, y: ROAD_Y }, { x: XW, y: ROAD_Y }, { x: XW, y: 72 }, 10), { x: XW, y: 45 }], 10, 'lane', 'westConn', LANE_SPEED);


  const land = opts.landside ? buildLandside(net, nTruckIn, nYardExit) : null;

  return {
    land,
    net, serviceLink: service.id, serviceStartX: 20,
    firstPoolBox: poolBoxes[0].div, releaseBox: poolBoxes[poolBoxes.length - 1].mer, quayBox: qw.cell,
    poolStandLinks: new Set(net.stands.filter((s) => s.kind === 'pool').map((s) => s.link)),
    block,
    laneY: { service: SERVICE_Y, through: THROUGH_Y, hatch: 9, railSea: 4, railLand: 34, road: ROAD_Y },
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
  net.box(`${tag}.in`, [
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
  return { exit, exitPt: at(e), ids, through: through.id };
}

/**
 * Coldharbour landside (Phase 1): trucks arrive from the east on the public road, queue for the in-gate,
 * drive north past the trouble window to the yard entry, share the transfer points with tractors, leave
 * the yard road west of the block and drive out through the out-gate to the west.
 *
 *   y=112..215 x=430  northbound truck road (trouble window station on it)
 *   y=215 x=600..440   public road in + in-gate (2 lanes, westbound)
 *   y=150 x=420..-100  out road (westbound) with the out-gate OCR portal
 *   x=176 y=106..150   truck exit from the yard road (southbound)
 */
function buildLandside(net: Network, nTruckIn: number, nYardExit: number): LandsideGeom {
  const W = { x: -1, y: 0 }, N = { x: 0, y: -1 };
  // Public road in (trucks queue here, off the terminal) and the in-gate.
  const nSpawn = net.node({ x: 640, y: IN_Y });
  const nGateLine = net.node({ x: 540, y: IN_Y });
  const spawn = net.lane(nSpawn, nGateLine, [{ x: 640, y: IN_Y }, { x: 540, y: IN_Y }], 12, 'lane', 'pubIn', LANE_SPEED);
  const gate = axisStation(net, nGateLine, { x: 540, y: IN_Y }, W, { x: 0, y: 1 }, [-6.5, 6.5], 12, 'gate', 'ingate', ['Gate 1', 'Gate 2']);
  // Gate -> turn north onto the truck road.
  const nNorth = net.node({ x: TRUCK_X, y: 203 });
  net.lane(gate.exit, nNorth, [gate.exitPt, { x: 442, y: IN_Y }, ...corner({ x: 442, y: IN_Y }, { x: TRUCK_X, y: IN_Y }, { x: TRUCK_X, y: 203 }, 10)], 12, 'lane', 'gateRoad', LANE_SPEED);
  // Trouble window parking: four stands either side of the truck road.
  const tr = axisStation(net, nNorth, { x: TRUCK_X, y: 203 }, N, { x: 1, y: 0 }, [7, -7, 14, -14], 12, 'trouble', 'trouble', ['TW1', 'TW2', 'TW3', 'TW4']);
  // Refusal diverge: refused trucks turn west onto the out road, the rest continue to the yard.
  const yRef = 203 - 12 - STAND_LEN - 12; // = tr.exitPt.y
  const nOn = net.node({ x: TRUCK_X, y: yRef - 12 });
  const nOutStart = net.node({ x: 414, y: OUT_Y });
  net.box('REF', [
    { from: tr.exit, to: nOn, pts: [{ x: TRUCK_X, y: yRef }, { x: TRUCK_X, y: yRef - 12 }] },
    { from: tr.exit, to: nOutStart, pts: [{ x: TRUCK_X, y: yRef }, ...corner({ x: TRUCK_X, y: yRef - 2 }, { x: TRUCK_X, y: OUT_Y }, { x: 420, y: OUT_Y }, 10), { x: 414, y: OUT_Y }], penalty: 1000 },
  ], BOX_SPEED);
  const yardLine = net.lane(nOn, nTruckIn, [{ x: TRUCK_X, y: yRef - 12 }, { x: TRUCK_X, y: 112 }], 11, 'lane', 'yardLine', LANE_SPEED);
  // Out road with the yard-exit merge and the out-gate portal.
  const nMergeIn = net.node({ x: 192, y: OUT_Y });
  net.lane(nOutStart, nMergeIn, [{ x: 414, y: OUT_Y }, { x: 192, y: OUT_Y }], 12, 'lane', 'outRoad', LANE_SPEED);
  const nExitDown = net.node({ x: EXIT_X, y: 134 });
  net.lane(nYardExit, nExitDown, [{ x: EXIT_X, y: 106 }, { x: EXIT_X, y: 134 }], 10, 'lane', 'yardExit', LANE_SPEED);
  const nMerged = net.node({ x: 164, y: OUT_Y });
  net.box('OM', [
    { from: nMergeIn, to: nMerged, pts: [{ x: 192, y: OUT_Y }, { x: 164, y: OUT_Y }] },
    { from: nExitDown, to: nMerged, pts: [{ x: EXIT_X, y: 134 }, ...corner({ x: EXIT_X, y: 140 }, { x: EXIT_X, y: OUT_Y }, { x: 166, y: OUT_Y }, 10), { x: 164, y: OUT_Y }] },
  ], BOX_SPEED);
  const nGateOut = net.node({ x: 60, y: OUT_Y });
  const outGate = net.lane(nMerged, nGateOut, [{ x: 164, y: OUT_Y }, { x: 60, y: OUT_Y }], 12, 'lane', 'outGate', LANE_SPEED);
  const nGone = net.node({ x: -100, y: OUT_Y });
  const despawn = net.lane(nGateOut, nGone, [{ x: 60, y: OUT_Y }, { x: -100, y: OUT_Y }], 12, 'lane', 'pubOut', LANE_SPEED);
  return {
    spawnLink: spawn.id, gateStands: gate.ids, troubleStands: tr.ids, troubleThrough: tr.through, yardLineLink: yardLine.id,
    outGateLink: outGate.id, outGateStopS: 164 - 100, despawnLink: despawn.id, gateX: 540 - 12 - STAND_LEN / 2, troubleY: 203 - 12 - STAND_LEN / 2,
  };
}
