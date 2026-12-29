/** The ship's plan: crane splits, bay moves, joining cranes and the vessel lifecycle. Methods of Sim (src/sim/sim.ts), moved here unchanged; installed on Sim.prototype. */
import EQ from '../../data/equipment.json';
import { bestSplit, cranePlans, type CranePlan } from '../quay/forecast';
import { bayPos, baysAt, posLabel, OUTER_TRACK } from '../vessel';
import type { Tractor, VesselCall, WI } from '../types';
import { canWork } from '../quay/rail';
import { V, DT, LASH_MIN_AHEAD } from './constants';

/** How far ahead of a bay's planned start the lashers find a restow (INVENTED, A-051). */
export const RESTOW_AHEAD = 40 * 60;

import { hhmm } from '../quay/supervisor';
import { raiseLashHold, raiseLateBox, raiseRestow } from '../quay/cards';
import { shiftIndex } from '../../data/shifts';
import type { Sim, Crane, Berth } from '../sim';
import { charge, chargeOvertime, closeOvertime } from '../ledger';
import { TIDE_OPEN, tideTick } from '../quay/tide';
import { GANG_SHIFT_GBP, OVERTIME_HOUR_GBP, SHORT_SHIP_CLAIM_GBP } from '../../data/costs';

/**
 * The planner's forecast and the cranes by finish, worked out again only when their inputs change (BACKLOG #51).
 * Written only by the sim's step (updateForecast), so a view reading it never changes what the sim sees; per sim,
 * outside its saved state (saves replay the commands, which rebuild it).
 */
type FcMemo = { key: string; plans: CranePlan[]; order: number[] };
/** The stored forecast, one per berth (D3): read and written for the sim's current berth. */
const fcStore = new WeakMap<Sim, Map<number, FcMemo>>();
const fcMemo = {
  get: (sim: Sim): FcMemo | undefined => fcStore.get(sim)?.get(sim.cur),
  set: (sim: Sim, m: FcMemo): void => { let b = fcStore.get(sim); if (!b) fcStore.set(sim, (b = new Map())); b.set(sim.cur, m); },
};

export class ShipPlanSystem {
  /** Bay positions in a crane's queue, in order. */
  cranePositions(this: Sim, cr: Crane, from = 0): number[] {
    const out: number[] = [];
    for (let i = from; i < cr.seq.length; i++) { const w = this.wis[cr.seq[i]], p = this.calls[w.call].bays[w.bay].pos; if (out[out.length - 1] !== p) out.push(p); }
    return out;
  }

  /** Untouched = no tractor, not started; such instructions may be renumbered or moved. */
  untouched(this: Sim, w: WI): boolean { return w.tractor === -1 && w.status === 'PLANNED'; }

  /**
   * Number a crane's queue: positions in the queue, and tractor-order numbers for the untouched tail, following on
   * from the last order already given out (orders must stay consecutive: the holding area releases them strictly).
   */
  renumber(this: Sim, cr: Crane): void {
    let next = cr.orderBase;
    cr.seq.forEach((id, i) => {
      const w = this.wis[id];
      w.crane = cr.id; w.seq = i;
      if (w.kind !== 'DSCH' && w.kind !== 'LOAD') return;
      if (this.untouched(w)) w.order = next++;
      else next = w.order + 1;
    });
    cr.nextOrder = next;
  }

  /** Moves left for a crane (discharge and load, not hatch covers). */
  movesLeft(this: Sim, cr: Crane): number {
    let n = 0;
    for (let i = cr.seqIdx; i < cr.seq.length; i++) { const w = this.wis[cr.seq[i]]; if (w.order >= 0 && w.status !== 'DONE') n++; }
    return n;
  }

  /**
   * The long crane (REAL, BACKLOG #46): the working crane with the latest forecast finish, which sets when the ship
   * finishes. It counts gantry moves, hatch covers, rail waits, the yard, a breakdown or a late joiner, which moves left
   * alone missed. The forecast the lanes show (forecastNow: with the supervisor's expected re-split while a crane is
   * down or joining, #51). Exact; whoever uses it decides whether to damp a change. Worked out again when the forecast's inputs change
   * (a move done or started, a breakdown, a repair, a join, a split, the tractor mode, a re-forecast) and at least every
   * minute (a crane waiting longer than planned slides later), not every tick: the forecast costs ~10-20 steps (updateForecast).
   * Ties go to the lower number. No ship working, or no finish known: the crane with most moves left, as before.
   */
  longCrane(this: Sim): Crane | null {
    const id = this.longOrder()[0] ?? -1;
    return id >= 0 ? this.cranes[id] : null;
  }

  /**
   * For the tractor rules (BACKLOG #50, owner 2026-12-19): of the cranes that can take tractors (on the quay, with
   * work, not broken down), the one with the latest forecast finish. The long crane itself stays exact (it may be the
   * broken one); a short wait on the rail doesn't count, so the choice doesn't flicker with every rail turn.
   */
  longestWorking(this: Sim): Crane | null {
    for (const id of this.longOrder()) { const c = this.cranes[id]; if (c.active && c.downUntil < 0 && this.movesLeft(c) > 0) return c; }
    return null;
  }

  /** Cranes with work, latest forecast finish first (see longCrane); the stored order once the sim has worked it out. */
  longOrder(this: Sim): number[] {
    return fcMemo.get(this)?.order ?? this.findLong(cranePlans(this));
  }

  /**
   * The forecast the player sees (the lanes, the Ship tile) and the sim uses (the long crane): the split as it stands,
   * plus the supervisor's expected re-split while a crane is down or joining (BACKLOG #51). Stored by the sim; before
   * the first step, the current split's forecast (no re-split memory touched).
   */
  forecastNow(this: Sim): CranePlan[] {
    return fcMemo.get(this)?.plans ?? cranePlans(this);
  }

  /**
   * Once a tick, at a fixed point of the step (before dispatch): work the forecast and the long crane out again if
   * their inputs changed. The only caller of the forecast with the supervisor's expected re-split, whose sticky memory
   * this keeps in step with the sim (it used to move with screen redraws), so replays stay exact.
   */
  updateForecast(this: Sim): void {
    const key = this.longKey();
    const m = fcMemo.get(this);
    if (m && m.key === key) return;
    const plans = cranePlans(this, null, true);
    // The long crane is ranked on the same forecast the lanes show (FORECAST_SPEC FC10, BACKLOG #52).
    fcMemo.set(this, { key, plans, order: this.findLong(plans) });
  }

  /** Active cranes with work by forecast finish, latest first (ties: lower number); no forecast: by moves left. */
  findLong(this: Sim, plans: CranePlan[]): number[] {
    const live = this.quayCranes.filter((c) => c.active && this.movesLeft(c) > 0);
    const call = this.calls[this.activeCall];
    const end = this.cranes.map(() => -Infinity);
    if (call && call.status === 'working') for (const p of plans) if (Number.isFinite(p.end)) end[p.crane] = p.end;
    const withEnd = live.filter((c) => Number.isFinite(end[c.id]));
    if (withEnd.length) {
      const rest = live.filter((c) => !Number.isFinite(end[c.id])).sort((a, b) => this.movesLeft(b) - this.movesLeft(a) || a.id - b.id);
      return [...withEnd.sort((a, b) => end[b.id] - end[a.id] || a.id - b.id), ...rest].map((c) => c.id);
    }
    const act = this.quayCranes.filter((c) => c.active).sort((a, b) => this.movesLeft(b) - this.movesLeft(a) || a.id - b.id);
    return act.map((c) => c.id);
  }

  /** What the forecast and the long crane depend on (see updateForecast). */
  longKey(this: Sim): string {
    let k = `${this.activeCall}|${this.calls[this.activeCall]?.status}|${Math.floor(this.t / 60)}|${this.planTimesAt}|${this.tractorMode}|${this.fixedPlan?.join(',') ?? ''}|${this.splits.length}|${this.supervisor ? 1 : 0}${this.splitOverride ? 1 : 0}`;
    for (const cr of this.cranes) {
      let h = 0;
      for (let i = cr.seqIdx; i < cr.seq.length; i++) h = (h * 31 + cr.seq[i] + 1) | 0;
      k += `|${cr.active ? 1 : 0},${cr.downUntil},${cr.joinAt},${cr.seqIdx},${cr.seq.length},${h},${cr.wi}`;
    }
    return k;
  }

  /** Whole positions a crane hasn't touched (no tractor sent, not in hand): these can change crane. */
  movable(this: Sim, cr: Crane, pos: number): boolean {
    const call = this.calls[this.activeCall];
    // This ship's work only: a crane that worked the berth's last ship still has her (done) jobs on its list (E4 fix).
    const ids = cr.seq.filter((id) => this.wis[id].call === call.id && call.bays[this.wis[id].bay].pos === pos);
    // Next to the bay a crane is working is fine (owner, 2026-12-16): the cranes wait for each other on the rail.
    return ids.length > 0 && !ids.some((id) => !this.untouched(this.wis[id]) || cr.seq.indexOf(id) < cr.seqIdx || id === cr.wi);
  }

  /**
   * Give each crane the positions in `groups` (same order as `cranes`), keeping the work in hand where it is.
   * Every position with work left must be in exactly one group. Returns whether anything moved.
   */
  applySplit(this: Sim, cranes: Crane[], groups: number[][]): boolean {
    const posOf = (id: number) => { const w = this.wis[id]; return this.calls[w.call].bays[w.bay].pos; };
    const byPos = new Map<number, number[]>();
    for (const cr of this.quayCranes) for (const id of cr.seq.slice(cr.seqIdx)) {
      const p = posOf(id);
      if (!byPos.has(p)) byPos.set(p, []);
      byPos.get(p)!.push(id);
    }
    const given = groups.flat();
    if (given.length !== byPos.size || new Set(given).size !== given.length || given.some((p) => !byPos.has(p))) throw new Error('split: positions missing or given twice');
    if (this.quayCranes.some((cr) => !cranes.includes(cr) && cr.seqIdx < cr.seq.length)) throw new Error('split: a crane left out still has work');
    let changed = false;
    cranes.forEach((cr, i) => {
      const old = cr.seq.slice(cr.seqIdx);
      // Moves already given to tractors keep their place at the front: the lane under the crane takes them in order.
      const mine = new Set(groups[i].flatMap((p) => byPos.get(p)!));
      let cut = old.length;
      while (cut > 0 && (!mine.has(old[cut - 1]) || this.untouched(this.wis[old[cut - 1]])) && old[cut - 1] !== cr.wi) cut--;
      const head = old.slice(0, cut).filter((id) => mine.has(id)), inHead = new Set(head);
      const tail = head.concat(groups[i].flatMap((p) => byPos.get(p)!).filter((id) => !inHead.has(id)));
      if (tail.length === old.length && tail.every((id, k) => id === old[k])) return;
      if (cr.wi >= 0 && !cr.yielding && tail[0] !== cr.wi) throw new Error(`split: ${cr.name} would lose the move in hand`);
      cr.seq = cr.seq.slice(0, cr.seqIdx).concat(tail);
      changed = true;
    });
    if (changed) for (const cr of cranes) this.renumber(cr);
    return changed;
  }

  /** Re-split the ship between the working cranes (planner's best split). Returns positions that changed crane. */
  replan(this: Sim): { pos: number; from: number; to: number }[] {
    const call = this.calls[this.activeCall];
    if (!call || call.status !== 'working') return [];
    const { cranes, result } = bestSplit(this);
    if (!Number.isFinite(result.finish)) return [];
    const owner = new Map<number, number>();
    for (const cr of this.quayCranes) for (const id of cr.seq.slice(cr.seqIdx)) owner.set(call.bays[this.wis[id].bay].pos, cr.id);
    if (!this.applySplit(cranes, result.groups)) return [];
    const moved: { pos: number; from: number; to: number }[] = [];
    cranes.forEach((cr, i) => { for (const p of result.groups[i]) if (owner.get(p) !== cr.id) moved.push({ pos: p, from: owner.get(p)!, to: cr.id }); });
    return moved;
  }

  /** Why bay position `pos` can't go to crane `to` (at `at` in its bays left) now; null: it can. Pure (the lanes use it). */
  /** `joining`: the player may also give bays to a crane whose gang is on its way (BACKLOG #85); the sim's own rules don't. */
  canMovePos(this: Sim, pos: number, to: number, at?: number, joining = false): string | null {
    const call = this.calls[this.activeCall];
    const dst = this.cranes[to];
    if (!call || call.status !== 'working') return 'no ship being worked';
    if (!dst) return 'no such crane';
    const src = this.quayCranes.find((c) => this.cranePositions(c, c.seqIdx).includes(pos));
    if (!src) return `bay position ${pos} is not in any crane's queue`;
    if (src === dst && at === undefined) return `${posLabel(call, pos)} is already ${dst.name}'s`;
    // BACKLOG #85: a crane whose gang is on its way (joining later) can be given bays: it starts them when it joins.
    if (!dst.active && !(joining && dst.joinAt >= 0)) return `${dst.name} is not working this ship`;
    if (dst !== src && dst.handTo !== undefined && dst.handTo >= 0) return `${dst.name} is going to ${this.berths[dst.handTo].name.toLowerCase()} after its bay in hand`;
    if (!this.movable(src, pos)) return `${posLabel(call, pos)} is already started (tractors are on their way for its boxes)`;
    // RR5a (REAL): the cranes beyond it must still fit on the rail between it and the rail end.
    const xs = baysAt(call, pos).map((b) => call.berthX + call.bays[b].dx), n = this.cranes.length;
    if (!canWork(dst.id, n, { lo: Math.min(...xs), hi: Math.max(...xs) }, this.railCfg)) {
      const east = Math.max(...xs) > (this.railCfg.min + this.railCfg.max) / 2;
      const others = this.quayCranes.filter((c) => (east ? c.id > dst.id : c.id < dst.id)).map((c) => c.name);
      return `${others.join(' and ')} can't get out of the way: the rail ends ${east ? 'east' : 'west'} of ${posLabel(call, pos)}`;
    }
    // Anywhere (owner, 2026-12-16: "move wherever, with impact visible"): cranes that need the same stretch of rail
    // take turns (railYields), so any order can be worked; the forecast shows the waits.
    return null;
  }

  movePosition(this: Sim, pos: number, to: number, player = false, at?: number): string | null {
    const err = this.canMovePos(pos, to, at, player);
    if (err) return err;
    const call = this.calls[this.activeCall];
    const src = this.quayCranes.find((c) => this.cranePositions(c, c.seqIdx).includes(pos))!, dst = this.cranes[to];
    this.shiftPosition(src, dst, pos, at);
    if (player) this.splitOverride = true;
    this.log('ops', `${player ? 'Controller' : 'Dev'}: bay ${posLabel(call, pos)} ${src === dst ? `moved in ${dst.name}'s order` : `moved from ${src.name} to ${dst.name}`}`);
    return null;
  }

  /** What a move would do to each crane's bays left (instruction ids, in order), for the forecast's preview. Pure. */
  previewMove(this: Sim, pos: number, to: number, at?: number): number[][] | null {
    const src = this.quayCranes.find((c) => this.cranePositions(c, c.seqIdx).includes(pos)), dst = this.cranes[to];
    if (!src || !dst || this.canMovePos(pos, to, at, true)) return null;
    const m = this.planMove(src, dst, pos, at);
    return this.cranes.map((cr) => (cr === dst ? m.d : cr === src ? m.s : cr.seq).slice(cr.seqIdx).filter((id) => this.wis[id].status !== 'DONE'));
  }

  /**
   * D5: every crane's queue if `cr` were handed over now (handCrane's moves: its untouched bays to the nearest crane
   * staying), or null if some bay could not go. Pure: the queues are swapped in and put back.
   */
  previewHand(this: Sim, cr: Crane): number[][] | null {
    const saved = this.cranes.map((c) => c.seq);
    try {
      const mates = this.quayCranes.filter((c) => c !== cr && c.active && !(c.downUntil >= 0 && this.t < c.downUntil)).sort((a, b) => Math.abs(a.id - cr.id) - Math.abs(b.id - cr.id));
      for (const pos of this.cranePositions(cr, cr.seqIdx)) {
        if (!this.movable(cr, pos)) continue;
        const m = mates.find((c) => this.canMovePos(pos, c.id) === null);
        if (!m) return null;
        const mv = this.planMove(cr, m, pos);
        cr.seq = mv.s; m.seq = mv.d;
      }
      return this.cranes.map((c) => c.seq.slice(c.seqIdx).filter((id) => this.wis[id].status !== 'DONE'));
    } finally { this.cranes.forEach((c, k) => { c.seq = saved[k]; }); }
  }

  /**
   * The two queues after moving position `pos` from src to dst. With `at`: before dst's at-th bay left (never ahead
   * of bays it has started). Without: in place among dst's untouched bays, west to east (behind a crane that has
   * started: at the end). Pure.
   */
  planMove(this: Sim, src: Crane, dst: Crane, pos: number, at?: number): { s: number[]; d: number[] } {
    const posOf = (id: number) => { const w = this.wis[id]; return this.calls[w.call].bays[w.bay].pos; };
    // This ship's jobs at that bay only: a crane's list keeps the berth's last ship's (done) jobs, some at the same
    // position number, and they stay where they are (E4 fix; moving them shrank the list behind its place).
    const call = this.calls[this.activeCall];
    const here = (id: number) => this.wis[id].call === call.id && posOf(id) === pos;
    const ids = src.seq.filter(here);
    const s = src.seq.filter((id) => !here(id));
    const base = dst === src ? s : dst.seq;
    let cut = base.length;
    while (cut > dst.seqIdx && this.untouched(this.wis[base[cut - 1]]) && base[cut - 1] !== dst.wi) cut--;
    const head = base.slice(0, cut), tail = base.slice(cut);
    // A position already started stays first.
    const started = head.length ? posOf(head[head.length - 1]) : -1;
    const keep = tail.filter((id) => posOf(id) === started);
    const rest = tail.filter((id) => posOf(id) !== started);
    const groups = (xs: number[]) => [...new Set(xs.map(posOf))].map((p) => xs.filter((id) => posOf(id) === p));
    const cands: number[][] = [];
    if (at !== undefined) {
      const before = new Set(base.slice(dst.seqIdx).filter((id) => this.wis[id].status !== 'DONE').map(posOf)).size - new Set(rest.map(posOf)).size;
      const g = groups(rest), k = Math.max(0, Math.min(g.length, at - before));
      cands.push(head.concat(keep, ...g.slice(0, k), ids, ...g.slice(k)));
    } else {
      // Behind a crane that has started (west of where it is working): it comes back for it at the end of its run.
      if (started >= 0 && pos < started) cands.push(head.concat(keep, rest, ids));
      else {
        const all = rest.concat(ids);
        const order = [...new Set(all.map(posOf))].sort((a, b) => a - b);
        cands.push(head.concat(keep, ...order.map((p) => all.filter((id) => posOf(id) === p))));
      }
    }
    return { s: dst === src ? cands[0] : s, d: cands[0] };
  }

  /** Apply a move (checked by canMovePos, or the supervisor-off join's own end-bay rule). */
  shiftPosition(this: Sim, src: Crane, dst: Crane, pos: number, at?: number): void {
    const m = this.planMove(src, dst, pos, at);
    src.seq = m.s; dst.seq = m.d;
    this.renumber(src);
    if (dst !== src) this.renumber(dst);
  }

  /** The supervisor gives positions to a crane (a crane joining under the player's split); untouched ones only. */
  giveBays(this: Sim, j: Crane, positions: number[]): number[] {
    const given: number[] = [];
    for (const pos of [...positions].sort((a, b) => a - b)) {
      const src = this.quayCranes.find((c) => this.cranePositions(c, c.seqIdx).includes(pos));
      if (!src || src === j || !this.movable(src, pos)) continue;
      this.shiftPosition(src, j, pos);
      given.push(pos);
    }
    return given;
  }

  /** A crane joins the ship: the supervisor re-splits, so it takes untouched positions from its neighbours. */
  joinCrane(this: Sim, j: Crane): void {
    const call = this.callOf(j)!, mates = this.berths[j.berth].cranes;
    j.active = true; j.joinAt = -1;
    // BACKLOG #79: bays the controller planned for it before it came over, those still untouched, in that order.
    if (j.planned && j.planTo === j.berth) {
      const want = j.planned, got: number[] = [];
      j.planned = undefined; j.planTo = undefined;
      for (const pos of want) {
        const src = this.quayCranes.find((c) => c !== j && this.cranePositions(c, c.seqIdx).includes(pos));
        if (!src || !this.movable(src, pos) || this.canMovePos(pos, j.id, got.length) !== null) continue;
        this.shiftPosition(src, j, pos, got.length); got.push(pos);
      }
      if (got.length) {
        this.splitOverride = true;
        const miss = want.filter((p) => !got.includes(p));
        this.log('ops', `${j.name} joins ${call.name}: takes your planned bays ${got.map((p) => posLabel(call, p)).join(' ')}${miss.length ? ` (${miss.map((p) => posLabel(call, p)).join(' ')} already started or done)` : ''}`);
        return;
      }
    }
    // BACKLOG #85: bays you gave it while its gang was on the way: your split stands, nothing re-split.
    if (this.splitOverride && this.cranePositions(j, j.seqIdx).length) {
      this.log('ops', `${j.name} joins ${call.name}: works the bays you gave it, ${this.cranePositions(j, j.seqIdx).map((p) => posLabel(call, p)).join(' ')}`);
      return;
    }
    if (this.supervisor) { this.splitDue.push({ why: 'join', crane: j.id }); return; }
    for (let guard = 0; guard < 40; guard++) {
      // Step A's rule (supervisor off): take end positions from the busier neighbour until about even by moves.
      const west = [...mates].reverse().find((c) => c.id < j.id && c.active);
      const east = mates.find((c) => c.id > j.id && c.active);
      const opts: { c: Crane; pos: number }[] = [];
      // The ends that face the joining crane, by place on the ship (a bay handed back west sits last in work order).
      if (west) { const ps = this.cranePositions(west, west.seqIdx), e = Math.max(...ps); if (ps.length > 1 && this.movable(west, e)) opts.push({ c: west, pos: e }); }
      if (east) { const ps = this.cranePositions(east, east.seqIdx), w = Math.min(...ps); if (ps.length > 1 && this.movable(east, w)) opts.push({ c: east, pos: w }); }
      if (!opts.length) break;
      opts.sort((a, b) => this.movesLeft(b.c) - this.movesLeft(a.c) || a.c.id - b.c.id);
      const { c, pos } = opts[0];
      const pm = this.wis.filter((w) => w.call === call.id && w.crane === c.id && call.bays[w.bay].pos === pos && w.order >= 0).length;
      if (this.movesLeft(j) + pm > this.movesLeft(c)) break;
      this.shiftPosition(c, j, pos);
    }
    const ps = this.cranePositions(j);
    this.log('ops', `${j.name} joins ${call.name}${ps.length ? `: takes bays ${ps.map((p) => posLabel(call, p)).join(' ')}` : ' (no bays free to take)'}`);
  }

  /**
   * Player (step C, C1): stand a crane's gang down. Only a crane with no bays left (move them to its neighbours
   * first); it parks where it is (the rail moves a parked crane aside as needed) and is called back with CALL_CRANE.
   * REAL: a gang is paid for the whole shift, so a crane kept on (even with no bays) past a shift change costs a gang
   * from the next shift; releasing it before then saves that. Its hours and idle hours are also kept (C1, A-045).
   */
  /**
   * D3: hand crane `id` over to berth `to` (the next berth along: cranes can't pass each other on the rail, so only
   * the end crane facing it can go). Its untouched bays go to the nearest crane staying (that berth's supervisor then
   * re-splits); it finishes the bay in hand, then leaves (switchBerth). REAL: cranes on one rail serve neighbouring
   * berths and are moved between ships (02_DOMAIN_REFERENCE §2); SIMPLIFIED: only as a hand-over, decided by a person.
   */
  handCrane(this: Sim, id: number, to: number, who: string): string | null {
    const cr = this.cranes[id];
    if (!cr) return 'no such crane';
    const from = this.berths[cr.berth], dst = this.berths[to];
    if (!dst || to === cr.berth) return 'no such berth';
    if (Math.abs(to - cr.berth) !== 1) return `${cr.name} can't pass the cranes between it and ${dst.name.toLowerCase()}`;
    const end = to > cr.berth ? from.cranes[from.cranes.length - 1] : from.cranes[0];
    if (end !== cr) return `only ${end.name}, at the ${to > cr.berth ? 'east' : 'west'} end of ${from.name.toLowerCase()}, can go to ${dst.name.toLowerCase()}: the cranes can't pass each other`;
    if (cr.handTo !== undefined && cr.handTo >= 0) return `${cr.name} is already on its way to ${this.berths[cr.handTo].name.toLowerCase()}`;
    if (cr.downUntil >= 0 || cr.breakPending > 0) return `${cr.name} is broken down`;
    const mates = from.cranes.filter((c) => c !== cr && c.active && !(c.downUntil >= 0 && this.t < c.downUntil));
    const call = this.calls[from.call];
    const working = !!call && call.status !== 'gone' && cr.active;
    // A berth keeps at least one crane (her next ship needs one to start; SIMPLIFIED).
    if (from.cranes.length <= 1) return `${cr.name} is ${from.name.toLowerCase()}'s last crane`;
    if (working && !mates.length && this.movesLeft(cr) > 0) return `${cr.name} is the last crane working the ${call.name}`;
    // Its bays nobody has touched go to the nearest crane staying, nearest first.
    const left: number[] = [];
    if (working) {
      const near = [...mates].sort((a, b) => Math.abs(a.id - cr.id) - Math.abs(b.id - cr.id));
      for (const pos of this.cranePositions(cr, cr.seqIdx)) {
        if (!this.movable(cr, pos)) continue;
        const m = near.find((c) => this.canMovePos(pos, c.id) === null);
        if (!m) { left.push(pos); continue; }
        this.shiftPosition(cr, m, pos);
      }
      if (left.length) return `${cr.name}'s ${left.map((p) => posLabel(call, p)).join(', ')} can't go to another crane`;
      if (this.supervisor && !this.playerSplit) this.splitDue.push({ why: 'hand', crane: -1 });
    }
    cr.handTo = to;
    if (this.favour === cr.id) this.favour = -1;
    this.log('ops', `${who}: ${cr.name} to ${dst.name.toLowerCase()}${working ? ` once its bay in hand is done; its other bays go to ${from.name.toLowerCase()}'s other cranes` : ''}`);
    this.radio.announce(from.id === 0 ? 'Supervisor' : `${from.name} supervisor`, `${cr.name} going to ${dst.name.toLowerCase()}${working ? ' after this bay' : ''}.`, 'info', cr);
    return null;
  }

  /** D3: the crane leaves its berth for handTo: boom up, it gantries there under the rail rules and joins her ship. */
  switchBerth(this: Sim, cr: Crane): void {
    const from = this.berths[cr.berth], to = this.berths[cr.handTo!];
    // D5: its share of the berth's tractors go with it (the crane's gang brings its drivers), each once its trip is done.
    const fleet = this.tractors.filter((t) => t.berth === from.id && !(t.follow !== undefined && t.follow >= 0));
    const share = Math.min(fleet.length - 1, Math.round(fleet.length / Math.max(1, from.cranes.length)));
    // Free tractors first, then those on a trip for this crane, then the rest.
    const rank = (t: Tractor) => (t.wi < 0 ? 0 : this.wis[t.wi].crane === cr.id ? 1 : 2);
    const goes = [...fleet].sort((a, b) => rank(a) - rank(b) || b.id - a.id).slice(0, Math.max(0, share));
    for (const t of goes) t.follow = to.id;
    if (goes.length) this.log('ops', `${goes.map((t) => t.name).join(', ')} go with ${cr.name} to ${to.name.toLowerCase()}`);
    from.cranes = from.cranes.filter((c) => c !== cr);
    to.cranes = [...to.cranes, cr].sort((a, b) => a.id - b.id);
    // Out of the old berth's way, once it can: to the line between the two berths (D5: it used to stay put with no bays).
    const line = (from.berthX + to.berthX) / 2;
    cr.parkTo = (to.id < from.id ? cr.x > line : cr.x < line) ? line : -1;
    cr.berth = to.id; cr.handTo = -1; cr.transit = true;
    cr.seq = []; cr.seqIdx = 0; cr.orderBase = cr.nextOrder;
    cr.active = false; cr.joinAt = -1;
    this.log('crane', `${cr.name} boom up, moving from ${from.name.toLowerCase()} to ${to.name.toLowerCase()}`);
    this.inBerth(to.id, () => {
      const call = this.calls[to.call];
      if (call && (call.status === 'approaching' || call.status === 'alongside' || call.status === 'working')) this.joinCrane(cr);
    });
  }

  releaseCrane(this: Sim, id: number): string | null {
    const cr = this.cranes[id], call = cr && this.callOf(cr);
    if (!cr) return 'no such crane';
    if (!call || call.status !== 'working') return 'no ship being worked';
    if (!cr.active) return `${cr.name} is not working this ship`;
    if (cr.seqIdx < cr.seq.length || (cr.program && !cr.yielding)) return `${cr.name} still has bays: move them to another crane first`;
    if (!this.berths[cr.berth].cranes.some((c) => c !== cr && c.active)) return `${cr.name} is the last crane on the ship`;
    cr.active = false; cr.joinAt = -1;
    if (this.favour === cr.id) this.favour = -1;
    closeOvertime(this, cr.id);
    this.log('ops', `Controller: ${cr.name} released, its gang stood down at ${hhmm(this.t)}`);
    return null;
  }

  /**
   * The scripted late box (step C, A-046): at lateAt, the last load of the long crane's next untouched bay is held
   * back (its box still at the gate) till lateBox.until; tractors aren't sent for it (nextUnassigned), so its crane
   * waits with the bay open, unless the controller short-ships it or moves the bay. SIMPLIFIED: the hold is on the
   * load job (loads take any box of their class from the yard); the box itself is not modelled at the gate.
   */
  /**
   * The restow surprise (QUAY_EVENTS_PLAN §1): found by restowTick ahead of the bay (or, as a safety, when the crane is about to start it), the lashers
   * report the boxes for a later port on top. Each becomes two crane moves via the quay: off to the apron before the
   * bay's work, back on board after it. Until then the bay list (and so the forecast) doesn't know.
   */
  restowCheck(this: Sim, cr: Crane, force = false): void {
    const rs = this.restow;
    if (!rs || rs.revealed || !rs.boxes.length) return;
    const call = this.calls[this.activeCall];
    const posAt = (i: number) => call.bays[this.wis[cr.seq[i]].bay].pos;
    let i = cr.seqIdx;
    if (!force) {
      // Safety: the crane is about to start the bay and the lashers haven't reported yet (restowTick runs each minute).
      if (posAt(i) !== rs.pos) return;
    } else {
      while (i < cr.seq.length && posAt(i) !== rs.pos) i++;
      if (i >= cr.seq.length) return;
    }
    const first = i;
    let last = first;
    while (last + 1 < cr.seq.length && posAt(last + 1) === rs.pos) last++;
    rs.revealed = true;
    const mk = (kind: 'RESTOW_OFF' | 'RESTOW_ON', id: string | null, row: number, tier: number): number => {
      const w: WI = { id: this.wis.length, kind, call: call.id, crane: cr.id, seq: -1, order: -1, bay: rs.bay, row, tier, deck: true, container: id, category: null,
        status: 'PLANNED', tractor: -1, rs: -1, from: kind === 'RESTOW_OFF' ? bayPos(call, rs.bay, row, tier, true) : 'apron', to: kind === 'RESTOW_OFF' ? 'apron' : `deck ${posLabel(call, rs.pos)}`, tDone: -1 };
      this.wis.push(w); rs.wis.push(w.id);
      return w.id;
    };
    // Off: highest first (each is on top of its stack). On: the same rows, put back once the bay's own work is done.
    const where = rs.boxes.map((id) => { const l = this.containers.get(id)!.loc; return l.k === 'ship' ? { id, row: l.row, tier: l.tier } : null; }).filter((x): x is { id: string; row: number; tier: number } => !!x).sort((a, b) => b.tier - a.tier);
    const offs = where.map((b) => mk('RESTOW_OFF', b.id, b.row, b.tier));
    const ons = [...where].reverse().map((b) => mk('RESTOW_ON', null, b.row, -1));
    cr.seq.splice(last + 1, 0, ...ons);
    cr.seq.splice(first, 0, ...offs);
    this.renumber(cr);
    this.refreshPlanTimes();
    const n = offs.length;
    this.log('vessel', `Lashers at ${posLabel(call, rs.pos)}: ${n} box${n === 1 ? '' : 'es'} for Brennmark on deck, not on the bay list; restow via the quay (+${2 * n} moves for ${cr.name})`);
    // With cards on, the card is the one message (it says the same and asks what to do); no radio duplicate.
    if (!this.cardsOn) this.radio.announce('Lashing gang', `Bay ${posLabel(call, rs.pos)}: ${n} box${n === 1 ? '' : 'es'} for Brennmark sitting on top, not on our list. ${n === 1 ? 'It has' : 'They have'} to come off to the quay and go back on after: ${2 * n} more moves for ${cr.name}.`, 'warn', cr);
    if (this.cardsOn) raiseRestow(this, cr, rs.pos, n);
  }

  /** The lashers work ahead of the cranes: the restow is found about RESTOW_AHEAD before its bay's planned start. */
  restowTick(this: Sim): void {
    const rs = this.restow;
    if (!rs || rs.revealed || this.t < this.restowNext) return;
    this.restowNext = this.t + 60;
    const call = this.calls[this.activeCall];
    if (!call || call.status !== 'working') return;
    for (const p of this.forecastNow()) {
      const chip = p.chips.find((c) => c.pos === rs.pos);
      if (chip && chip.start - this.t <= RESTOW_AHEAD) { this.restowCheck(this.cranes[p.crane], true); return; }
    }
  }

  /**
   * The lashing hold (QUAY_EVENTS_PLAN §1): about LASH_AHEAD before its bay's planned start, the lashers find damaged
   * gear; the bay can't be worked until it is replaced (truth: lashHold.minutes from then; the lashers' guess ±30%).
   */
  lashTick(this: Sim): void {
    const call = this.calls[this.activeCall];
    if (!call || call.status !== 'working') return;
    if (this.lashAt >= 0 && this.t >= this.lashAt && !this.lashHold) {
      this.lashAt = -1;
      this.lashHold = { pos: -1, minutes: this.scenario.lashHold!.minutes, found: -1, until: -1, guess: -1, waited: 0, lifted: false };
    }
    const h = this.lashHold;
    if (!h || h.lifted) return;
    if (h.found >= 0) {
      if (this.t >= h.until) {
        h.lifted = true;
        this.log('vessel', `Lashing gear at ${posLabel(call, h.pos)} replaced: the bay can be worked`);
        this.radio.announce('Lashing gang', `Bay ${posLabel(call, h.pos)}: new gear's in, all lashed and checked. She's yours.`, 'good', null);
      }
      return;
    }
    if (this.t >= this.lashNext) {
      this.lashNext = this.t + 60;
      let best = null as { cr: Crane; pos: number; start: number } | null;
      // On the crane forecast to finish last (the one the ship waits for), its next bay far enough ahead.
      for (const p of [...this.forecastNow()].sort((x, y) => y.end - x.end)) {
        const cr = this.cranes[p.crane];
        const untouched = (pos: number) => this.wis.every((w) => w.call !== call.id || call.bays[w.bay].pos !== pos || (w.status === 'PLANNED' && w.tractor === -1));
        // Not the late box's bay: one call per bay.
        const latePos = this.lateBox ? call.bays[this.wis[this.lateBox.wi].bay].pos : -1;
        // Rather not its last bay, so "work it last" is a real choice (pre-positioned cranes run a few minutes ahead).
        const ok = (c: (typeof p.chips)[number]) => c.start >= this.t + LASH_MIN_AHEAD && c.pos !== latePos && untouched(c.pos);
        const chip = p.chips.slice(0, -1).find(ok) ?? p.chips.find(ok);
        if (chip) { best = { cr, pos: chip.pos, start: chip.start }; break; }
      }
      if (best) {
        const cr = best.cr;
        h.pos = best.pos;
        h.found = this.t;
        h.until = this.t + h.minutes * 60;
        h.guess = this.t + h.minutes * 60 * (0.7 + 0.6 * this.rngOps.next());
        const g = Math.max(5, Math.round((h.guess - this.t) / 300) * 5);
        this.log('vessel', `Lashers at ${posLabel(call, h.pos)}: damaged lashing gear, bay held about ${g} min while it is replaced`);
        // With cards on, the card is the one message (it says the same and asks what to do); no radio duplicate.
        if (!this.cardsOn) this.radio.announce('Lashing gang', `Bay ${posLabel(call, h.pos)}: a twistlock's sheared and two bars are bent. Nobody works that bay till we've swapped them: about ${g} minutes.`, 'warn', cr);
        if (this.cardsOn) raiseLashHold(this, cr, h.pos, g);
        return;
      }
    }
  }

  /** Is this instruction's position held by the lashers right now? */
  lashHeld(this: Sim, w: WI): boolean {
    const h = this.lashHold;
    return !!h && h.found >= 0 && !h.lifted && this.calls[w.call].bays[w.bay].pos === h.pos;
  }

  lateBoxTick(this: Sim): void {
    const call = this.calls[this.activeCall];
    if (this.lateBox && this.t >= this.lateBox.until) {
      const w = this.wis[this.lateBox.wi];
      this.lateBox = null;
      if (w.status !== 'DONE') this.log('gate', `Late export box for ${posLabel(call, call.bays[w.bay].pos)} gated in: on its way to ${this.cranes[w.crane].name}`);
    }
    if (this.lateAt < 0 || this.t < this.lateAt || !call || call.status !== 'working') return;
    this.lateAt = -1;
    const order = [this.longCrane(), ...this.quayCranes].filter((c): c is Crane => !!c && c.active);
    for (const cr of order) {
      for (const pos of this.cranePositions(cr, cr.seqIdx)) {
        if (!this.movable(cr, pos)) continue;
        if (this.lashHold && this.lashHold.found >= 0 && !this.lashHold.lifted && this.lashHold.pos === pos) continue; // one call per bay
        const loads = cr.seq.slice(cr.seqIdx).filter((id) => this.wis[id].kind === 'LOAD' && call.bays[this.wis[id].bay].pos === pos && this.untouched(this.wis[id]));
        if (!loads.length) continue;
        const wi = loads[loads.length - 1];
        this.lateBox = { wi, until: this.t + this.scenario.lateBox!.minutes * 60 };
        this.log('gate', `Export box for ${posLabel(call, pos)} (${cr.name}) still on its way to the terminal: ETA ${hhmm(this.lateBox.until)}`);
        if (this.cardsOn) raiseLateBox(this, cr, pos);
        return;
      }
    }
  }

  /** Leave a load behind (short-ship): its job is dropped from its crane's order; the slot sails empty. */
  shortShip(this: Sim, id: number): void {
    const w = this.wis[id], cr = this.cranes[w.crane], call = this.calls[w.call];
    cr.seq = cr.seq.filter((x) => x !== id);
    w.status = 'DONE'; w.tDone = this.t; w.shortShipped = true;
    this.renumber(cr);
    if (this.lateBox?.wi === id) this.lateBox = null;
    this.kpi.shortShipped++;
    charge(this, 'shortShip', SHORT_SHIP_CLAIM_GBP, `export box short-shipped, ${posLabel(call, call.bays[w.bay].pos)}`, w.crane);
    this.log('ops', `Controller: export box for ${posLabel(call, call.bays[w.bay].pos)} short-shipped (left behind)`);
  }

  /** Gang hours (C1): every crane working the ship is paid; with no bays left, the time is idle. */
  gangTick(this: Sim): void {
    for (const cr of this.cranes) {
      const call = this.callOf(cr);
      if (!call || call.status !== 'working' || !cr.active) continue;
      cr.stats.gang += DT; this.kpi.gang += DT;
      const sh = shiftIndex(this.t);
      // Overtime (C2): past the shift change its gang works on (paid as overtime) till then; then a new gang is booked.
      // E0: with a gang pool the shift's gangs are paid as a whole (poolTick), and the next shift's relieve them.
      if (this.pool) { cr.gangShift = sh; }
      else if (cr.gangShift !== sh && this.t < cr.overtimeUntil) {
        cr.stats.overtime += DT; this.kpi.overtime += DT;
        chargeOvertime(this, cr.id, (OVERTIME_HOUR_GBP * DT) / 3600, `${cr.name} gang, overtime from ${hhmm(this.t)}`);
      } else if (cr.gangShift !== sh) {
        cr.gangShift = sh; cr.stats.shifts++; this.kpi.gangShifts++;
        closeOvertime(this, cr.id);
        charge(this, 'gangShift', GANG_SHIFT_GBP, `${cr.name} gang, shift from ${hhmm(this.t)}`, cr.id);
      }
      if (cr.seqIdx >= cr.seq.length && !(cr.program && !cr.yielding)) { cr.stats.gangIdle += DT; this.kpi.gangIdle += DT; }
    }
  }

  vesselLifecycle(this: Sim): void {
    if (this.expected.length || this.anchorage.length) this.scheduleTick();
    for (const b of this.berths) this.inBerth(b.id, () => this.berthLifecycle(b));
  }

  /**
   * Ships on a schedule (D2): a ship arriving off the port goes to anchor; the first at anchor for a free berth (no
   * ship, or hers gone) weighs anchor and comes in. REAL: ships wait at anchor when no berth is free
   * (02_DOMAIN_REFERENCE §2); first come, first served is SIMPLIFIED (real berth allocation weighs windows and lines).
   */
  scheduleTick(this: Sim): void {
    while (this.expected.length && this.t >= this.expected[0].at - 1e-9) {
      const e = this.expected.shift()!, b = this.berths[e.visit.berth ?? 0];
      this.anchorage.push({ i: e.i, visit: e.visit, arrived: this.t });
      const late = Math.round((this.t - e.visit.eta * 60) / 60);
      const busy = this.calls[b.call] && this.calls[b.call].status !== 'gone';
      if (busy) this.log('vessel', `${e.visit.name} arrived off Coldharbour${late ? ` (${Math.abs(late)} min ${late > 0 ? 'late' : 'early'})` : ''}: ${b.name.toLowerCase()} busy, anchored to wait`);
    }
    for (const b of this.berths) {
      if (this.calls[b.call] && this.calls[b.call].status !== 'gone') continue;
      const k = this.anchorage.findIndex((a) => (a.visit.berth ?? 0) === b.id);
      if (k < 0) continue;
      const a = this.anchorage.splice(k, 1)[0];
      if (this.t > a.arrived + 1e-9) this.log('vessel', `${a.visit.name}: anchor up after ${Math.round((this.t - a.arrived) / 60)} min, coming in to ${b.name.toLowerCase()}`);
      this.createCall(this.calls.length, this.t, b.id, { v: a.visit, arrived: a.arrived });
    }
  }

  /** One berth's ship: arrival, all fast, work, last box, sailing, and the next ship's arrival (D0: per berth). */
  berthLifecycle(this: Sim, b: Berth): void {
    // The call's id is its place in the list when she arrives (D3: two berths' ships interleave).
    if (b.pending && this.t >= b.pending.arriveAt) this.createCall(this.calls.length, b.pending.arriveAt, b.id);
    const call = this.calls[b.call];
    if (!call) return;
    const since = this.t - call.statusSince;
    const set = (s: VesselCall['status']) => { call.status = s; call.statusSince = this.t; };
    switch (call.status) {
      case 'approaching': {
        // She comes up the outer track, clear of any ship alongside, stops off her berth, and the tugs push her
        // sideways onto it (REAL: tug-assisted berthing, 02_DOMAIN_REFERENCE §2; timings INVENTED as in step A).
        const T = 15 * 60;
        const f = Math.min(1, since / T);
        const fa = Math.min(1, f / 0.7), fb = Math.max(0, (f - 0.7) / 0.3);
        call.x = call.berthX + 520 * (1 - fa) * (1 - fa);
        call.dy = OUTER_TRACK * (1 - fb * fb * (3 - 2 * fb));
        if (f >= 1) { call.x = call.berthX; call.dy = 0; call.tAllFast = this.t; set('alongside'); this.log('vessel', `${call.name}: all fast at ${b.name.toLowerCase()}. Lashers unlashing.`); }
        break;
      }
      case 'alongside':
        // Act I · 4: no split, no work. The gangs stand by (paid) and the supervisor asks for the plan.
        if (this.playerSplit && !this.splitSent) {
          if (this.t >= this.planNagAt) {
            this.planNagAt = this.t + 10 * 60;
            this.radio.announce('Supervisor', this.t >= this.workFrom ? `Gangs standing by at berth 1: still no crane split.` : `Bay list is in. I need your crane split before ${hhmm(this.workFrom)}.`, this.t >= this.workFrom ? 'warn' : 'info', null);
          }
          break;
        }
        if (since >= 10 * 60) { set('working'); this.lastProgressT = this.t; this.log('vessel', `${call.name}: operations started`); }
        break;
      case 'working':
        tideTick(this, call);
        if (b.cranes.every((c) => c.seqIdx >= c.seq.length && !(c.program && !c.yielding))) {
          for (const c of b.cranes) c.joinAt = -1;
          const hrs = (call.tLastMove - call.tFirstMove) / 3600;
          this.kpi.lastCallGcr = hrs > 0 ? call.moves / hrs : 0;
          set('finishing');
          this.log('vessel', `${call.name}: last box. ${call.moves} moves, GCR ${this.kpi.lastCallGcr.toFixed(1)}. Lashing, final BAPLIE sent.`);
        }
        break;
      case 'finishing':
        // E1: a tide-bound ship sails only inside her tide's window: finished early, she waits alongside for it.
        if (call.tide && this.t < call.sailBy - TIDE_OPEN) break;
        // ...and never after it closes: her lashing check and pilot overlap the last moves (SIMPLIFIED, A-062).
        if (since >= 20 * 60 || (call.tide && this.t >= call.sailBy - 60)) { set('departing'); call.tLetGo = this.t; this.log('vessel', `${call.name}: let go, departing`); }
        break;
      case 'departing': {
        // Tugs pull her off the berth onto the outer track, then she leaves west along it.
        const T = 12 * 60;
        const f = Math.min(1, since / T);
        const fa = Math.min(1, f / 0.3), fb = Math.max(0, (f - 0.3) / 0.7);
        call.dy = OUTER_TRACK * fa * fa * (3 - 2 * fa);
        call.x = call.berthX - 600 * fb * fb;
        if (f >= 1) {
          set('gone');
          call.tDeparted = this.t;
          for (const bay of call.bays) for (const sec of [bay.hold, bay.deck]) for (const st of sec) for (const id of st) this.depart(id);
          for (const bay of call.bays) for (const sec of [bay.hold, bay.deck]) for (const st of sec) st.length = 0;
          this.kpi.callsCompleted++;
          if (this.kpi.callsCompleted < this.scenario.calls) b.pending = { id: call.id + 1, arriveAt: this.t + this.scenario.callGapMinutes * 60 };
        }
        break;
      }
      default: break;
    }
  }

  depart(this: Sim, id: string): void {
    const c = this.containers.get(id);
    if (!c) return;
    c.loc = { k: 'gone' };
    this.containers.delete(id);
    this.kpi.departedBoxes++;
  }

  // ---------------------------------------------------------------- STS crane
  spread(this: Sim): number {
    const sd = V(EQ.sts.operatorSpread);
    return Math.max(0.75, Math.min(1.5, this.rngOps.normal(1, sd)));
  }
}
