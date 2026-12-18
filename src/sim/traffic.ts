import { Vec } from './geometry';
import { Network } from './network';

/**
 * Vehicle motion on the lane graph with space reservation (docs/07 §2).
 * Correct by construction:
 *  - a vehicle's body only ever lies in cells it owns;
 *  - it reserves cells ahead before moving and releases them once its rear has cleared;
 *  - a junction box is reserved together with enough space beyond it to clear the box completely,
 *    so nobody ever stops inside a junction ("yellow box");
 *  - junction boxes grant entry first-come-first-served.
 */

export interface RouteCell { cell: number; s0: number; s1: number; li: number }

export interface Vehicle {
  id: number;
  name: string;
  len: number;
  width: number;
  route: number[]; // link ids
  linkStart: number[]; // route-s at start of each link
  cells: RouteCell[];
  s: number; // front position along route
  v: number;
  firstHeld: number; // index into cells
  nextIdx: number; // first unreserved index
  stopS: number; // front stop position along route (Infinity = drive to route end)
  vmax: number;
  /** Set while blocked: why (for the progress invariant and the UI). */
  blockedBy: string | null;
  blockedSince: number;
  /** Cell we are waiting for while blocked (-1 if none), for the deadlock check. */
  blockedCell: number;
}

export interface TrafficHooks {
  /** Called before reserving a box cell. Return true if the vehicle's route was changed (retry). */
  beforeBox?(v: Vehicle, cell: number): boolean;
  /** Return false to forbid entering this box now (e.g. release order). Give a reason string. */
  mayEnterBox?(v: Vehicle, cell: number): true | string;
  /** Called after a box has been acquired. */
  onBoxAcquired?(v: Vehicle, cell: number): void;
}

export interface TrafficParams { accel: number; decel: number; gap: number; dt: number }

export class Traffic {
  vehicles: Vehicle[] = [];
  constructor(public net: Network, public p: TrafficParams) {}

  /** Place a vehicle stationary on a link with its front at stopS. Reserves the cells under its body. */
  spawn(id: number, name: string, len: number, width: number, vmax: number, link: number, frontS: number): Vehicle {
    const v: Vehicle = {
      id, name, len, width, route: [link], linkStart: [0], cells: [], s: frontS, v: 0, firstHeld: 0, nextIdx: 0,
      stopS: frontS, vmax, blockedBy: null, blockedSince: 0, blockedCell: -1,
    };
    this.buildCells(v);
    // Reserve cells overlapping the body.
    let first = -1;
    for (let i = 0; i < v.cells.length; i++) {
      const c = v.cells[i];
      if (c.s1 > frontS - len && c.s0 < frontS) {
        const cell = this.net.cells[c.cell];
        if (cell.owner !== -1) throw new Error(`spawn overlap at ${cell.name}`);
        cell.owner = id;
        if (first < 0) first = i;
        v.nextIdx = i + 1;
      }
    }
    v.firstHeld = first;
    this.vehicles.push(v);
    return v;
  }

  private buildCells(v: Vehicle): void {
    v.cells = [];
    v.linkStart = [];
    let off = 0;
    v.route.forEach((lid, li) => {
      v.linkStart.push(off);
      for (const c of this.net.links[lid].cells) v.cells.push({ cell: c.cell, s0: off + c.s0, s1: off + c.s1, li });
      off += this.net.links[lid].line.length;
    });
  }

  routeLength(v: Vehicle): number { const li = v.route.length - 1; return v.linkStart[li] + this.net.links[v.route[li]].line.length; }

  /** Index of the route link containing route-s (front). */
  linkIndexAt(v: Vehicle, s: number): number {
    let li = 0;
    while (li + 1 < v.route.length && v.linkStart[li + 1] <= s) li++;
    // A front exactly at a link boundary belongs to the earlier link.
    if (li > 0 && v.linkStart[li] === s) li--;
    return li;
  }

  currentLink(v: Vehicle): number { return v.route[this.linkIndexAt(v, v.s)]; }

  /** Whether `reroute` may be called now: nothing reserved beyond the end of the current link. */
  canReroute(v: Vehicle): boolean {
    const fi = this.linkIndexAt(v, v.s);
    const curEnd = v.linkStart[fi] + this.net.links[v.route[fi]].line.length;
    return !(v.nextIdx > 0 && v.cells[v.nextIdx - 1].s1 > curEnd + 1e-6);
  }

  /**
   * Replace everything after the link the front is on. Only valid when nothing is reserved
   * beyond the end of the current link. `stopOnLast` = front stop on the last link (default: its end).
   */
  reroute(v: Vehicle, linksAfterCurrent: number[], stopOnLast?: number, stopOnCurrent?: number): void {
    const fi = this.linkIndexAt(v, v.s);
    const curEnd = v.linkStart[fi] + this.net.links[v.route[fi]].line.length;
    if (v.nextIdx > 0 && v.cells[v.nextIdx - 1].s1 > curEnd + 1e-6) throw new Error(`${v.name}: reroute with space reserved beyond current link`);
    const ti = v.cells[v.firstHeld].li; // tail starts at the link holding our rearmost cell
    const shift = v.linkStart[ti];
    const dropCells = v.cells.findIndex((c) => c.li === ti);
    v.route = [...v.route.slice(ti, fi + 1), ...linksAfterCurrent];
    v.s -= shift;
    const firstHeld = v.firstHeld - dropCells;
    const nextIdx = v.nextIdx - dropCells;
    this.buildCells(v);
    v.firstHeld = firstHeld;
    v.nextIdx = nextIdx;
    if (stopOnCurrent !== undefined) {
      v.stopS = v.linkStart[fi - ti] + stopOnCurrent;
    } else {
      const last = v.route.length - 1;
      v.stopS = v.linkStart[last] + (stopOnLast ?? this.net.links[v.route[last]].line.length);
    }
  }

  /** Take a vehicle off the network (it has left the terminal). Frees its cells and queue places. */
  remove(v: Vehicle): void {
    for (const c of this.net.cells) {
      if (c.owner === v.id) c.owner = -1;
      const qi = c.queue.indexOf(v.id);
      if (qi >= 0) c.queue.splice(qi, 1);
    }
    this.vehicles.splice(this.vehicles.indexOf(v), 1);
  }

  atStop(v: Vehicle): boolean { return v.v === 0 && Math.abs(v.s - v.stopS) < 0.05; }

  step(now: number, hooks: TrafficHooks): void {
    for (const v of this.vehicles) this.stepVehicle(v, now, hooks);
  }

  private coverageEnd(v: Vehicle): number { return v.nextIdx > 0 ? v.cells[v.nextIdx - 1].s1 : v.s; }

  private stepVehicle(v: Vehicle, now: number, hooks: TrafficHooks): void {
    const { accel, decel, gap, dt } = this.p;
    const net = this.net;
    const target = Math.min(v.stopS, this.routeLength(v));
    if (v.s >= target - 1e-6 && v.v === 0) { v.s = Math.min(v.s, target); this.clearBlocked(v); return; }

    const look = v.s + (v.v * v.v) / (2 * decel) + v.v * dt * 2 + gap + 3;
    let blocked: string | null = null;
    let blockedCell = -1;
    let guard = 0;
    while (v.nextIdx < v.cells.length && guard++ < 50) {
      const cov = this.coverageEnd(v);
      if (cov >= Math.min(look, target) - 1e-9 && cov >= v.s) break;
      if (cov >= target) break;
      const rc = v.cells[v.nextIdx];
      const cell = net.cells[rc.cell];
      if (cell.kind === 'box') {
        // Run = box (and any chained boxes) + lane cells until the whole body clears the last box.
        // Every box in the run passes the hooks (decision points / release gates).
        let k = v.nextIdx;
        let lastBoxEnd = rc.s1;
        const need: number[] = [];
        let rerouted = false;
        while (k < v.cells.length) {
          const c = v.cells[k];
          const isBox = net.cells[c.cell].kind === 'box';
          if (isBox) {
            if (hooks.beforeBox && hooks.beforeBox(v, c.cell)) { rerouted = true; break; }
            const may = hooks.mayEnterBox ? hooks.mayEnterBox(v, c.cell) : true;
            if (may !== true) {
              // Refused: wait without keeping a place in the queue, so others may pass (soak-cranes seed 10, rail rework R6).
              blocked = may; const qi = cell.queue.indexOf(v.id); if (qi >= 0) cell.queue.splice(qi, 1); break;
            }
            lastBoxEnd = c.s1;
          }
          need.push(k);
          const clearPoint = lastBoxEnd + v.len + gap + 0.5;
          if (!isBox && (c.s1 >= clearPoint || c.s1 >= target)) break;
          k++;
        }
        if (rerouted) continue;
        if (blocked) break;
        const allFree = need.every((i) => { const o = net.cells[v.cells[i].cell].owner; return o === -1 || o === v.id; });
        const q = cell.queue;
        if (!q.includes(v.id)) q.push(v.id);
        if (allFree && q[0] === v.id) {
          for (const i of need) net.cells[v.cells[i].cell].owner = v.id;
          q.shift();
          v.nextIdx = need[need.length - 1] + 1;
          for (const i of need) if (net.cells[v.cells[i].cell].kind === 'box') hooks.onBoxAcquired?.(v, v.cells[i].cell);
        } else {
          blocked = q[0] !== v.id ? `queue:${cell.name}` : `space:${cell.name}`;
          blockedCell = rc.cell;
          if (q[0] === v.id) { const busy = need.find((i) => { const o = net.cells[v.cells[i].cell].owner; return o !== -1 && o !== v.id; }); if (busy !== undefined) blockedCell = v.cells[busy].cell; }
          break;
        }
      } else {
        if (cell.owner === -1 || cell.owner === v.id) { cell.owner = v.id; v.nextIdx++; }
        else { blocked = `space:${cell.name}`; blockedCell = rc.cell; break; }
      }
    }

    const limit = Math.min(this.coverageEnd(v) - (this.coverageEnd(v) >= target ? 0 : gap), target);
    // Speed limits of cells ahead (slow down before boxes/curves).
    let vCap = v.vmax;
    for (let i = v.firstHeld; i < v.nextIdx; i++) {
      const c = v.cells[i];
      const lim = net.cells[c.cell].speedLimit;
      if (c.s1 <= v.s - v.len) continue; // behind body
      if (c.s0 <= v.s) vCap = Math.min(vCap, lim); // under the body
      else vCap = Math.min(vCap, Math.sqrt(lim * lim + 2 * decel * (c.s0 - v.s)));
    }
    const room = Math.max(0, limit - v.s);
    const vStop = Math.sqrt(2 * decel * room);
    let vNew = Math.min(vCap, v.v + accel * dt, vStop);
    vNew = Math.max(0, vNew);
    let sNew = v.s + ((v.v + vNew) / 2) * dt;
    if (sNew >= limit) { sNew = Math.max(v.s, limit); if (room < 0.05) vNew = 0; }
    if (vNew < 0.05 && limit - sNew < 0.05) { vNew = 0; }
    v.s = sNew;
    v.v = vNew;
    if (v.v === 0 && Math.abs(v.s - target) < 0.05) v.s = target;

    // Release cells fully behind the rear.
    const rear = v.s - v.len;
    while (v.firstHeld < v.nextIdx - 1 && v.cells[v.firstHeld].s1 <= rear - 0.01) {
      const c = net.cells[v.cells[v.firstHeld].cell];
      if (c.owner === v.id) c.owner = -1;
      v.firstHeld++;
    }

    if (v.v === 0 && v.s < target - 0.05) {
      const reason = blocked ?? 'space';
      const kind = (r: string | null) => (r ? r.split(':')[0] : null);
      if (!v.blockedBy || kind(v.blockedBy) !== kind(reason)) v.blockedSince = now;
      v.blockedBy = reason;
      v.blockedCell = blockedCell;
    } else this.clearBlocked(v);
  }

  private clearBlocked(v: Vehicle): void { v.blockedBy = null; v.blockedCell = -1; }

  /** World pose of the vehicle front and its body spine (rear..front), for rendering and geometry checks. */
  pose(v: Vehicle, samples = 6): { front: Vec; heading: number; spine: Vec[] } {
    // Spine inset by half the width at each end, so a capsule of radius width/2 matches the body ends.
    const spine: Vec[] = [];
    const r = v.width / 2, L = v.len - 2 * r;
    for (let i = 0; i <= samples; i++) spine.push(this.pointAt(v, v.s - r - L + (L * i) / samples).p);
    const f = this.pointAt(v, v.s);
    return { front: f.p, heading: f.heading, spine };
  }

  pointAt(v: Vehicle, s: number): { p: Vec; heading: number } {
    let li = 0;
    while (li + 1 < v.route.length && v.linkStart[li + 1] <= s) li++;
    return this.net.links[v.route[li]].line.at(s - v.linkStart[li]);
  }
}
