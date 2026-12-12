import { corner, sCurve } from './geometry';
import { Network } from './network';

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
}

export interface BlockGeom {
  x0: number; bays: number; bayPitch: number; rows: number; rowY0: number; rowPitch: number;
  aisleY: number; zones: { x0: number; x1: number }[];
}

export interface LayoutOptions { zones: number; tractors: number }

const ROAD_Y = 90;
const STAND_Y = 97;
const SERVICE_Y = 17;
const THROUGH_Y = 25;
const XW = 0; // west connector
const XE = 440; // east connector
const BOX_SPEED = 3.0;
const LANE_SPEED = 7.0;
const STAND_LEN = 24;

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
  net.lane(nEastTop, nRoadE, [{ x: XE, y: 45 }, ...corner({ x: XE, y: 72 }, { x: XE, y: ROAD_Y }, { x: 422, y: ROAD_Y }, 10), { x: 407, y: ROAD_Y }], 10, 'lane', 'eastConn', LANE_SPEED);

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

  // Pool / holding area: stands on both sides of the road (always >= tractor count).
  const poolStations = Math.max(2, Math.ceil(opts.tractors / 4));
  const poolBoxes: { div: number; mer: number }[] = [];
  let pcx = 140;
  for (let i = 0; i < poolStations; i++) {
    poolBoxes.push(station(pcx, [-7, 7, -14, 14], 'pool', 20));
    pcx -= 64;
  }
  if (x < 25) throw new Error('pool does not fit');
  // Road continues to the west connector and up to the quay.
  net.lane(entry, nWestTop, [{ x, y: ROAD_Y }, ...corner({ x: 18, y: ROAD_Y }, { x: XW, y: ROAD_Y }, { x: XW, y: 72 }, 10), { x: XW, y: 45 }], 10, 'lane', 'westConn', LANE_SPEED);


  return {
    net, serviceLink: service.id, serviceStartX: 20,
    firstPoolBox: poolBoxes[0].div, releaseBox: poolBoxes[poolBoxes.length - 1].mer, quayBox: qw.cell,
    poolStandLinks: new Set(net.stands.filter((s) => s.kind === 'pool').map((s) => s.link)),
    block,
    laneY: { service: SERVICE_Y, through: THROUGH_Y, hatch: 9, railSea: 4, railLand: 34, road: ROAD_Y },
  };
}
