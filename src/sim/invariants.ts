import { boxFeet } from './vessel';
import { TIDE_OPEN } from './quay/tide';
import { polyDist } from './geometry';
import type { Sim } from './sim';
import { CRANE_GAP, TRACTOR_LENGTH, queueRoomNeeded } from './sim';
import { posRange } from './quay/forecast';

/** Last time every crane was stopped for a real reason, per sim (the stall check's clock). */
const stoppedAt = new WeakMap<object, number>();
/** When each crane was last seen stopped (broken down or waiting its turn on the rail), per sim. */
const craneStoppedSeen = new WeakMap<object, number[]>();

/**
 * Invariants (docs/07 §3). Checked every tick in tests and dev builds. Any violation fails the build.
 */
export interface InvariantOptions {
  /** Max seconds a tractor may be blocked "in traffic" (no real-world reason) before it counts as a deadlock. */
  maxTrafficWait: number;
  /** Max seconds with work outstanding and nothing moving anywhere. */
  maxStall: number;
  geometry: boolean;
}

export const DEFAULT_INVARIANTS: InvariantOptions = { maxTrafficWait: 10 * 60, maxStall: 15 * 60, geometry: true };

/** Since when each crane has waited its turn with no real reason, per sim (the rail early warning). */
const stuckSeen = new WeakMap<object, Map<number, number>>();

/** When the checker first saw each crane idle, per sim (for the rail-wait check). */
const idleSeen = new WeakMap<object, Map<number, number>>();
const waitSeen = new WeakMap<Sim, Map<number, { by: number; since: number }>>();

export function checkInvariants(sim: Sim, opt: InvariantOptions = DEFAULT_INVARIANTS): string[] {
  const errs: string[] = [];
  const net = sim.layout.net;
  const tr = sim.traffic;

  // 0. Berths (D0): calls[i].id is i; a berth's ship is a real call it alone holds; every crane works exactly one berth, whose list holds it.
  sim.calls.forEach((c, i) => { if (c.id !== i) errs.push(`call ${c.name}: id ${c.id} at index ${i}`); });
  const atBerth = new Set<number>();
  for (const b of sim.berths) {
    if (b.call >= 0 && !sim.calls[b.call]) errs.push(`${b.name}: no call ${b.call}`);
    if (b.call >= 0) { if (atBerth.has(b.call)) errs.push(`${b.name}: call ${b.call} at two berths`); atBerth.add(b.call); }
    for (const cr of b.cranes) if (cr.berth !== b.id) errs.push(`${cr.name}: listed at ${b.name} but works berth ${cr.berth}`);
  }
  for (const cr of sim.cranes) if (sim.berths[cr.berth]?.cranes.filter((c) => c === cr).length !== 1) errs.push(`${cr.name}: not listed once at its berth`);
  // E0: no more gangs held than on the quay (a crane whose gang is leaving after its bay in hand still counts).
  if (sim.pool && sim.tick > 1) {
    const held = sim.cranes.filter((c) => c.active || c.joinAt >= 0).length;
    const leaving = sim.cranes.filter((c) => c.gangTo !== undefined && c.gangTo !== -1).length;
    const on = sim.pool.size + sim.pool.callouts.length;
    if (held - leaving > on) errs.push(`gangs: ${held - leaving} held, only ${on} on the quay`);
    for (const c of sim.cranes) if (c.gangTo !== undefined && c.gangTo >= 0 && (sim.cranes[c.gangTo].active || sim.cranes[c.gangTo].joinAt >= 0)) errs.push(`gangs: ${c.name}'s gang heading for ${sim.cranes[c.gangTo].name}, which has one`);
  }
  // E1: a tide-bound ship lets go only inside her tide's window.
  for (const c of sim.calls) if (c.tide && c.tLetGo >= 0 && (c.tLetGo > c.sailBy + 60 || c.tLetGo < c.sailBy - TIDE_OPEN - 60)) errs.push(`${c.name}: let go at ${c.tLetGo}, outside her tide (${c.sailBy - TIDE_OPEN}-${c.sailBy})`);
  // D6: a ship not yet alongside has had no work; each ship's times run in order (all fast, first move, last move,
  // let go, sailed), and her move count agrees with them.
  for (const c of sim.calls) {
    if (c.status === 'approaching' && (c.moves > 0 || c.tFirstMove >= 0)) errs.push(`${c.name}: worked before she berthed`);
    if ((c.moves > 0) !== (c.tFirstMove >= 0)) errs.push(`${c.name}: ${c.moves} moves but first move at ${c.tFirstMove}`);
    if (c.tFirstMove >= 0 && (c.tLastMove < c.tFirstMove || (c.tAllFast >= 0 && c.tFirstMove < c.tAllFast))) errs.push(`${c.name}: times out of order (all fast ${c.tAllFast}, first ${c.tFirstMove}, last ${c.tLastMove})`);
    if (c.tLetGo >= 0 && c.tLetGo < c.tLastMove) errs.push(`${c.name}: let go before her last box`);
    if (c.status === 'gone' && c.tDeparted < c.tLetGo) errs.push(`${c.name}: sailed before she let go`);
  }
  // Every KPI is a number (D4: a counter array sized for four yard zones read NaN on the eight-zone yard).
  for (const [k, v] of Object.entries(sim.kpi)) if (Array.isArray(v) ? v.some((x) => !Number.isFinite(x)) : typeof v === 'number' && Number.isNaN(v)) errs.push(`kpi ${k} is not a number`);
  // D3: a crane works only its berth's ship (its work in hand, and the jobs still in its queue); a tractor only for
  // its own berth's cranes; a ship's cranes are her berth's.
  for (const cr of sim.cranes) {
    const call = sim.berths[cr.berth].call;
    if (cr.wi >= 0 && sim.wis[cr.wi].call !== call) errs.push(`${cr.name} (berth ${cr.berth + 1}) works another berth's ship (${sim.calls[sim.wis[cr.wi].call]?.name})`);
    for (let i = cr.seqIdx; i < cr.seq.length; i++) if (sim.wis[cr.seq[i]].call !== call) { errs.push(`${cr.name} (berth ${cr.berth + 1}) has a job for another berth's ship queued`); break; }
  }
  for (const t of sim.tractors) {
    if (t.wi < 0) continue;
    const w = sim.wis[t.wi];
    if (w.crane >= 0 && sim.cranes[w.crane].berth !== t.berth) errs.push(`${t.name} (berth ${t.berth + 1}'s fleet) works for ${sim.cranes[w.crane].name} at berth ${sim.cranes[w.crane].berth + 1}`);
  }

  // 1. Cells: every cell under a vehicle body is owned by that vehicle; owners are real vehicles.
  for (const v of tr.vehicles) {
    if (!Number.isFinite(v.s) || !Number.isFinite(v.v)) errs.push(`${v.name}: NaN position/speed`);
    if (v.v < 0) errs.push(`${v.name}: negative speed`);
    const rear = v.s - v.len;
    for (const c of v.cells) {
      if (c.s1 > rear + 1e-6 && c.s0 < v.s - 1e-6) {
        const owner = net.cells[c.cell].owner;
        if (owner !== v.id) errs.push(`${v.name}: body in cell ${net.cells[c.cell].name} owned by ${owner}`);
      }
    }
  }
  // 2. Geometric double-check: no two vehicle bodies closer than their widths.
  if (opt.geometry) {
    const poses = tr.vehicles.map((v) => tr.pose(v, 5));
    for (const p of poses) if (p.front.x < sim.layout.bounds[0] - 40 || p.front.x > sim.layout.bounds[2] + 24 || p.front.y < -60 || p.front.y > 360) errs.push('vehicle outside world');
    for (let i = 0; i < tr.vehicles.length; i++) for (let j = i + 1; j < tr.vehicles.length; j++) {
      const a = tr.vehicles[i], b = tr.vehicles[j];
      const fa = poses[i].front, fb = poses[j].front;
      if (Math.abs(fa.x - fb.x) > a.len + b.len || Math.abs(fa.y - fb.y) > a.len + b.len) continue; // broad phase
      const d = polyDist(poses[i].spine, poses[j].spine);
      if (d < (a.width + b.width) / 2 + 0.2) errs.push(`overlap ${a.name}/${b.name} d=${d.toFixed(2)} at t=${sim.t}`);
    }
  }
  // Reach stackers never overlap. One per zone: apart along the aisle. Two in a zone (#88): their bodies as drawn,
  // lengthwise when driving (11 x 4.4 m) or turned to the stacks (4.4 x 9 m), each at its sideways offset.
  for (let i = 0; i < sim.rs.length; i++) for (let j = i + 1; j < sim.rs.length; j++) {
    const a = sim.rs[i], b = sim.rs[j];
    if (a.zone !== b.zone) { if (Math.abs(a.x - b.x) < 5.5) errs.push(`RS overlap ${a.name}/${b.name}`); continue; }
    const hx = (r: typeof a) => 5.5 - 3.3 * (r.turn ?? 0), hy = (r: typeof a) => 2.2 + 2.3 * (r.turn ?? 0);
    if (Math.abs(a.x - b.x) < hx(a) + hx(b) - 0.05 && Math.abs((a.lat ?? 0) - (b.lat ?? 0)) < hy(a) + hy(b) - 0.05) errs.push(`RS overlap ${a.name}/${b.name} at t=${sim.t.toFixed(1)} (x ${a.x.toFixed(1)}/${b.x.toFixed(1)})`);
  }

  // 3. Containers: each in exactly one place, consistent with its loc; count conserved.
  const seen = new Map<string, string>();
  const mark = (id: string, where: string) => {
    if (seen.has(id)) errs.push(`container ${id} in two places: ${seen.get(id)} and ${where}`);
    seen.set(id, where);
    const c = sim.containers.get(id);
    if (!c) errs.push(`unknown container ${id} at ${where}`);
  };
  for (const call of sim.calls) {
    if (call.status === 'gone') continue;
    call.bays.forEach((bay, b) => {
      bay.hold.forEach((st, r) => st.forEach((id, t) => { mark(id, `ship${call.id}`); const l = sim.containers.get(id)?.loc; if (!l || l.k !== 'ship' || l.bay !== b || l.row !== r || l.tier !== t || l.deck) errs.push(`loc mismatch ${id}`); }));
      bay.deck.forEach((st, r) => st.forEach((id, t) => { mark(id, `ship${call.id}`); const l = sim.containers.get(id)?.loc; if (!l || l.k !== 'ship' || l.bay !== b || l.row !== r || l.tier !== t || !l.deck) errs.push(`loc mismatch ${id}`); }));
      // Physical: deck boxes only when the hatch cover is on; hold not reachable otherwise (checked in crane).
      if (bay.hatch !== 'closed' && bay.deck.some((s) => s.length > 0)) errs.push(`deck boxes without hatch cover bay ${bay.bayNo}`);
      // Both 20' bays of a position share one hatch cover; every box is the size of its bay.
      if (call.bays.some((o) => o.pos === bay.pos && o.hatch !== bay.hatch)) errs.push(`hatch out of step in position of bay ${bay.bayNo}`);
      for (const sec of [bay.hold, bay.deck]) for (const st of sec) for (const id of st) { const c = sim.containers.get(id); if (c && boxFeet(c.iso) !== bay.size) errs.push(`${c.iso} box in ${bay.size}' bay ${bay.bayNo}`); }
      for (const st of bay.hold) if (st.length > call.holdTiers) errs.push('hold stack too high');
      for (const st of bay.deck) if (st.length > call.deckTiers) errs.push('deck stack too high');
    });
  }
  sim.yard.stacks.forEach((bay, b) => bay.forEach((st, r) => {
    if (st.length > sim.yard.maxTiers[r]) errs.push(`yard stack ${b}/${r} too high`);
    st.forEach((id, t) => { mark(id, 'yard'); const l = sim.containers.get(id)?.loc; if (!l || l.k !== 'yard' || l.bay !== b || l.row !== r || l.tier !== t) errs.push(`yard loc mismatch ${id}`); });
  }));
  for (const t of sim.tractors) if (t.load) { mark(t.load, t.name); const l = sim.containers.get(t.load)?.loc; if (!l || l.k !== 'tractor' || l.id !== t.id) errs.push(`tractor loc mismatch ${t.load}`); }
  if (sim.landside) for (const k of sim.landside.trucks) if (k.load) { mark(k.load, k.plate); const l = sim.containers.get(k.load)?.loc; if (!l || l.k !== 'truck' || l.id !== k.id) errs.push(`truck loc mismatch ${k.load}`); }
  for (const cr of sim.cranes) if (cr.load && cr.load !== 'HATCH') { mark(cr.load, cr.name); const l = sim.containers.get(cr.load)?.loc; if (!l || l.k !== 'sts' || l.id !== cr.id) errs.push(`crane loc mismatch ${cr.load}`); }
  // Rail (step A): cranes stay in order west to east, a portal's width apart, and never sweep into each other.
  for (let k = 1; k < sim.cranes.length; k++) {
    const a = sim.cranes[k - 1], b = sim.cranes[k];
    if (b.x - a.x < CRANE_GAP - 0.01) errs.push(`rail: ${a.name} and ${b.name} only ${(b.x - a.x).toFixed(1)} m apart`);
    // In convoy (BACKLOG #26) the follower's move overlaps where the leader is now; where they stop must not.
    const convoy = a.convoy === b.id && b.target > b.x || b.convoy === a.id && a.target < a.x;
    if (convoy ? b.target - a.target < CRANE_GAP - 0.01 : Math.min(b.x, b.target) - Math.max(a.x, a.target) < CRANE_GAP - 0.01) errs.push(`rail: ${a.name} and ${b.name} reserved moves overlap`);
  }
  // Fix 4 (RAIL_RULES §1): a crane that has started Working a position may gantry anywhere in it, so its neighbours keep
  // G from the whole position (a crane still closing up behind a leader, RR8, is exempt: RR8 keeps it G back).
  sim.cranes.forEach((cr, i) => {
    if (!cr.railPos || cr.railMove?.kind === 'behind') return;
    const nx = sim.railView(cr).next;
    if (!nx || `${nx.lo}|${nx.hi}` !== cr.railPos) return;
    const a = sim.cranes[i - 1], b = sim.cranes[i + 1];
    if (a && nx.lo - a.x < CRANE_GAP - 0.01) errs.push(`rail: ${a.name} within ${(nx.lo - a.x).toFixed(1)} m of ${cr.name}'s bay position (fix 4)`);
    if (b && b.x - nx.hi < CRANE_GAP - 0.01) errs.push(`rail: ${b.name} within ${(b.x - nx.hi).toFixed(1)} m of ${cr.name}'s bay position (fix 4)`);
  });
  // A rail wait is real while the other crane works or is broken down; waiting on an idle crane, or on each other, is a bug.
  // "Idle" counts from when the checker first saw the blocker idle: the waiting crane re-checks the rail on its next
  // tick, so a blocker that finishes its last move this tick is not yet a bug.
  let idle = idleSeen.get(sim);
  if (!idle) { idle = new Map(); idleSeen.set(sim, idle); }
  for (const b of sim.cranes) {
    // A crane not on the quay yet is stopped, not idle (rail rules: absent; regression soak-cranes seed 1012).
    const isIdle = b.active && !b.program && b.downUntil < 0 && b.seqIdx >= b.seq.length;
    if (!isIdle) idle.delete(b.id); else if (!idle.has(b.id)) idle.set(b.id, sim.t);
  }
  // "Idle" also counts only while the crane has been waiting on that blocker without a break (sweep #3, seed 1411: held
  // for a minute, it was not waiting; on release the blocker was asked to finish its move aside, 0.25 mm, that tick).
  let waitOn = waitSeen.get(sim);
  if (!waitOn) { waitOn = new Map(); waitSeen.set(sim, waitOn); }
  for (const cr of sim.cranes) {
    const w = waitOn.get(cr.id);
    if (!cr.railWait) waitOn.delete(cr.id);
    else if (!w || w.by !== cr.railWait.by) waitOn.set(cr.id, { by: cr.railWait.by, since: sim.t });
  }
  for (const cr of sim.cranes) {
    if (!cr.railWait) continue;
    const b = sim.cranes[cr.railWait.by], waited = sim.t - cr.railWait.since;
    const idleFor = idle.has(b.id) ? sim.t - Math.max(idle.get(b.id)!, waitOn.get(cr.id)!.since) : -1;
    if (b.railWait?.by === cr.id && waited > 120 && sim.t - b.railWait.since > 120) errs.push(`rail: ${cr.name} and ${b.name} waiting for each other`);
    else if (waited > 120 && idleFor > 60) errs.push(`rail: ${cr.name} waiting ${(waited / 60).toFixed(0)} min for ${b.name}, idle ${(idleFor / 60).toFixed(0)} min`);
  }
  // Early warning (rail rework R5, owner: "why wait an hour for a crane not broken and with nothing in the way"):
  // every crane waiting its turn follows the chain of who it waits for. The wait is real only if the chain ends at a
  // crane that is Stopped (broken, held, not here), Working or Moving. A chain that ends anywhere else (an idle crane,
  // nobody, a loop) for 15 min means a rule or its wiring is broken: name the crane now, not a tractor 3 h later.
  let stuckAt = stuckSeen.get(sim);
  if (!stuckAt) { stuckAt = new Map(); stuckSeen.set(sim, stuckAt); }
  const orders = sim.railOrders;
  // Held by the lashers (A-052): standing at its next bay till the gear is replaced, a real reason to stand (the stall
  // check below). On the rail it is Working there, so the rail checks need no exception for it.
  const held = (i: number): boolean => { const cr = sim.cranes[i], id = cr.seq[cr.seqIdx]; return !cr.program && id !== undefined && sim.lashHeld(sim.wis[id]); };
  const realWait = (i: number): boolean => {
    const seen = new Set<number>([i]);
    let cur = i;
    for (;;) {
      const r = orders[cur]?.reason;
      const next = !r || r.k === 'impossible' ? -1 : r.k === 'aside' ? r.for : r.by;
      if (next < 0 || seen.has(next)) return false;
      const st = orders[next]?.state;
      if (st === 'stopped' || st === 'working' || st === 'moving') return true;
      seen.add(next); cur = next;
    }
  };
  for (const cr of sim.cranes) {
    const o = orders[cr.id];
    const waitingOnRail = !cr.program || cr.program.current?.label === 'wait for rail';
    const stuck = !!o && o.T !== null && o.state === 'free' && waitingOnRail && !realWait(cr.id);
    if (!stuck) { stuckAt.delete(cr.id); continue; }
    if (!stuckAt.has(cr.id)) stuckAt.set(cr.id, sim.t);
    const f = sim.t - stuckAt.get(cr.id)!;
    if (f > 15 * 60) errs.push(`rail: ${cr.name} waiting its turn ${(f / 60).toFixed(0)} min with nothing broken down, working or moving in its way (${o.granted ? 'granted' : 'not granted'}${o.reason ? `, reason ${o.reason.k}` : ''}: RR4/RR5)`);
  }
  // A ship only finishes when all its work is done (overnight audit): no work instruction of the call still open once
  // it is lashing up to sail.
  const fc = sim.calls[sim.activeCall];
  if (fc && fc.status === 'finishing') {
    const open = sim.wis.filter((w) => w.call === fc.id && w.status !== 'DONE').length;
    if (open) errs.push(`${fc.name} finishing with ${open} jobs not done`);
  }
  // A breakdown ends when its time is up (overnight audit): one that overruns by a minute would hide a stopped crane
  // from the stall and blocked checks, which treat a broken-down crane as a real reason to wait.
  for (const cr of sim.cranes) if (cr.downUntil >= 0 && sim.t > cr.downUntil + 60) errs.push(`${cr.name}: breakdown should have ended ${((sim.t - cr.downUntil) / 60).toFixed(0)} min ago`);
  // G5 (RAIL_RULES): no crane ever asks for a position the rail can't give it.
  sim.railOrders.forEach((o, i) => { if (o.reason?.k === 'impossible') errs.push(`rail: ${sim.cranes[i].name} asks for a position beyond the rail's reach (RR5a)`); });
  // Split (step B): every bay is within the crane's reach on the rail. (Any order of bays is allowed; that cranes
  // never wait for each other for good is the rail check above: cranes take turns, see src/sim/quay/rail.ts.)
  const sc = sim.calls[sim.activeCall];
  if (sc && sc.status === 'working' && sim.cranes.length > 1 && sim.tick % 20 === 0) {
    const n = sim.cranes.length;
    for (const cr of sim.cranes) {
      const ps = sim.cranePositions(cr, cr.seqIdx).filter((p) => cr.seq.slice(cr.seqIdx).some((id) => sim.wis[id].status !== 'DONE' && sc.bays[sim.wis[id].bay].pos === p));
      if (!ps.length) continue;
      const reachLo = sim.railCfg.min + cr.id * CRANE_GAP, reachHi = sim.railCfg.max - (n - 1 - cr.id) * CRANE_GAP;
      for (const p of ps) { const r = posRange(sc, p); if (r.lo < reachLo - 0.01 || r.hi > reachHi + 0.01) errs.push(`split: ${cr.name} can't reach position ${p}`); }
    }
  }
  for (const r of sim.rs) if (r.load) mark(r.load, r.name);
  // Restow via the quay (A-051): boxes landed on the apron under the crane, until they go back aboard.
  if (sim.restow) for (const id of sim.restow.apron) { mark(id, 'apron'); if (sim.containers.get(id)?.loc.k !== 'apron') errs.push(`apron loc mismatch ${id}`); }
  if (seen.size !== sim.containers.size) errs.push(`container count: ${sim.containers.size} known, ${seen.size} located`);
  if (sim.kpi.createdBoxes - sim.kpi.departedBoxes !== sim.containers.size) errs.push(`conservation: created ${sim.kpi.createdBoxes} - departed ${sim.kpi.departedBoxes} != ${sim.containers.size}`);

  // 4. Progress: no tractor blocked in traffic for long without a real-world reason; no global stall.
  // Wait-for chains: a blocked vehicle waits for the owner of a cell (or the head of a box queue). A chain that
  // ends at a vehicle parked at its stop (waiting for the clerk, a crane, a reach stacker) is a real-world queue.
  // A cycle is a deadlock; a long wait behind a vehicle that is free to move is a bug.
  const byId = new Map(tr.vehicles.map((v) => [v.id, v]));
  const blocker = (v: typeof tr.vehicles[number]): number => {
    if (!v.blockedBy || v.blockedCell < 0) return -1;
    const cell = net.cells[v.blockedCell];
    if (cell.owner !== -1 && cell.owner !== v.id) return cell.owner;
    const h = cell.queue[0];
    if (h !== undefined && h !== v.id) return h;
    return -2; // the cell was freed later in this same tick (its owner moved on): it is taken on the next tick
  };
  // Queue room (owner, R6): every bay of the ship alongside leaves room in the lane, before the shared road, for the
  // queue limit of tractors (computed from the limit, tractor length and gap, so it follows any change to them).
  if (sim.cranes.length > 1) {
    const call = sim.calls[sim.activeCall];
    if (call && call.x === call.berthX) {
      const need = queueRoomNeeded();
      for (let b = 0; b < call.bays.length; b++) {
        const room = call.berthX + call.bays[b].dx - sim.layout.serviceStartX + TRACTOR_LENGTH / 2;
        if (room < need - 1e-6) { errs.push(`queue room: bay ${b} of ${call.name} leaves ${room.toFixed(1)} m, ${need.toFixed(1)} m needed`); break; }
      }
    }
  }
  // Safe spot (rail rework R6): with several cranes, no tractor waits on the shared road (outside its crane's lane and
  // the holding area) behind a tractor bound for the same crane: it was let out with nowhere to wait.
  if (sim.cranes.length > 1) {
    const lanes = new Set(sim.cranes.map((c) => c.lane));
    for (const t of sim.tractors) {
      const v = t.veh;
      if (t.leg !== 'toCrane' || !v.blockedBy || v.blockedBy.startsWith('release') || sim.t - v.blockedSince < 120) continue;
      // Only once let out of the holding area: on its way there from the yard it is in ordinary yard traffic (sweep #1, seed 1012).
      if (t.wi < 0 || sim.wis[t.wi].order > sim.cranes[sim.wis[t.wi].crane].releasedThrough) continue;
      const cur = tr.currentLink(v);
      if (lanes.has(cur) || sim.layout.poolStandLinks.has(cur)) continue;
      const b = blocker(v), bt = b >= 0 ? sim.tractors[b] : undefined;
      const crane = sim.wis[t.wi].crane;
      const same = (x: typeof bt) => !!x && x.wi >= 0 && sim.wis[x.wi].crane === crane;
      // The front of its crane's queue must be in the lane (the lane is full). A queue whose front is giving way at a
      // road merge is ordinary traffic and clears (soak-cranes seed 162 after TR13: ~2 min behind a burst leaving holding).
      let head = bt;
      for (let k = 0; same(head) && k < sim.tractors.length; k++) { const nb = blocker(head!.veh); const n = nb >= 0 ? sim.tractors[nb] : undefined; if (!same(n)) break; head = n; }
      if (same(bt) && tr.currentLink(head!.veh) === sim.cranes[crane].lane)
        errs.push(`safe spot: ${t.name} queued on the shared road for ${sim.cranes[sim.wis[t.wi].crane].name} (${v.blockedBy})`);
    }
  }
  const lastStopped = craneStoppedSeen.get(sim) ?? sim.cranes.map(() => -Infinity);
  craneStoppedSeen.set(sim, lastStopped);
  sim.cranes.forEach((c, k) => { if (sim.craneStopped(c)) lastStopped[k] = sim.t; });
  for (const v of tr.vehicles) {
    if (!v.blockedBy) continue;
    const waited = sim.t - v.blockedSince;
    // Waiting for a release order is a real queue, but not for ever (overnight audit, 2026-12-18): it gets the same
    // 3 h limit, counted like a lane queue from when its crane last stopped.
    if (v.blockedBy.startsWith('release')) {
      const rt = v.id < sim.tractors.length ? sim.tractors[v.id] : undefined;
      const rc = rt && rt.wi >= 0 ? sim.cranes[sim.wis[rt.wi].crane] : undefined;
      const rCounted = rc && lastStopped[rc.id] >= v.blockedSince ? sim.t - lastStopped[rc.id] : waited;
      if (rCounted > opt.maxTrafficWait * 18) errs.push(`${v.name} waiting for a release order for ${waited.toFixed(0)}s`);
      continue;
    }
    // A tractor queued in its own crane's lane while that crane is stopped (broken down, or waiting its turn on the
    // rail) waits as long as the crane does: the rail and stall checks watch the crane (rail rework R6).
    const own = v.id < sim.tractors.length ? sim.tractors[v.id] : undefined;
    const ownCrane = own && own.wi >= 0 && (own.leg === 'toCrane' || own.leg === 'atCrane') ? sim.cranes[sim.wis[own.wi].crane] : undefined;
    // Once the crane goes again, the queue's wait counts from then (seed 150: a crane granted the rail after 3 h).
    const inLane = !!ownCrane && tr.currentLink(v) === ownCrane.lane;
    const counted = inLane && lastStopped[ownCrane!.id] >= v.blockedSince ? sim.t - lastStopped[ownCrane!.id] : waited;
    if (counted > opt.maxTrafficWait * 18) { errs.push(`${v.name} blocked for ${waited.toFixed(0)}s (${v.blockedBy})`); continue; }
    const seen = new Set<number>([v.id]);
    let cur = v, cycle = false, end = v, freed = false;
    for (let i = 0; i < 200; i++) {
      const b = blocker(cur);
      if (b === -2) { freed = true; end = cur; break; }
      if (b < 0) { end = cur; break; }
      if (seen.has(b)) { cycle = true; break; }
      seen.add(b);
      cur = byId.get(b)!;
      if (!cur) break;
      end = cur;
    }
    if (cycle && waited > 120) errs.push(`deadlock: ${v.name} in a wait cycle for ${waited.toFixed(0)}s`);
    else if (!cycle && waited > opt.maxTrafficWait) {
      const legit = freed || end !== v && (!end.blockedBy ? (tr.atStop(end) || end.v > 0) : end.blockedBy.startsWith('release'));
      if (!legit && end === v && waited > opt.maxTrafficWait) errs.push(`${v.name} stuck in traffic for ${waited.toFixed(0)}s (${v.blockedBy})`);
      else if (!legit && end !== v) errs.push(`${v.name} stuck for ${waited.toFixed(0)}s behind ${end.name}, which could move (${v.blockedBy})`);
    }
  }
  const call = sim.calls[sim.activeCall];
  // A crane that waits on the rail behind a broken-down or held crane is held up for a real reason too, and so is a
  // crane not on the quay yet (it may already hold bays under your split, BACKLOG #36).
  // (D3: a crane whose berth's ship isn't being worked yet, alongside or unlashing, waits for her: a real reason.)
  const stopped = (c: typeof sim.cranes[number], depth = 0): boolean =>
    !c.active || c.downUntil >= 0 || c.seqIdx >= c.seq.length || held(c.id) || sim.calls[sim.berths[c.berth].call]?.status !== 'working' || (!!c.railWait && depth < sim.cranes.length && stopped(sim.cranes[c.railWait.by], depth + 1));
  // A crane with no tractor because every tractor is queued for a crane stopped for a real reason waits for that crane
  // too (sweep #1, seed 1003: a bay given to the third crane while the other two, one broken down, held all twelve; a
  // queued tractor can't back out of a one-way lane). Owner question in the overnight report.
  const starved = (c: typeof sim.cranes[number]): boolean => {
    if (c.waitReason !== 'waiting for tractor') return false;
    // Its own berth's fleet (D3: one fleet per berth).
    const fleet = sim.tractors.filter((t) => t.berth === c.berth);
    if (fleet.some((t) => t.wi < 0)) return false;
    return fleet.every((t) => { const o = sim.cranes[sim.wis[t.wi].crane]; return o !== c && stopped(o); });
  };
  // Time with every crane stopped for a real reason doesn't count towards a stall (the clock starts when one could move).
  // Finished cranes are no reason on their own (overnight audit): a ship still working with every crane finished and
  // nothing moving is stuck, so at least one crane must be stopped for a real reason.
  const finished = (c: typeof sim.cranes[number]) => c.active && c.downUntil < 0 && !c.railWait && c.seqIdx >= c.seq.length;
  const allStopped = sim.cranes.every((c) => stopped(c) || starved(c)) && !sim.cranes.every(finished);
  if (allStopped) stoppedAt.set(sim, sim.t);
  const since = Math.max(sim.lastProgressT, stoppedAt.get(sim) ?? -Infinity);
  if (call && call.status === 'working' && !allStopped && sim.t - since > opt.maxStall) errs.push(`stall: nothing moved for ${(sim.t - since).toFixed(0)}s`);

  // 5. Stands: a booked stand is booked by a tractor that is there or going there.
  for (const st of net.stands) {
    const cell = net.cells[net.links[st.link].cells[0].cell];
    if (cell.owner !== -1 && st.bookedBy !== cell.owner) errs.push(`stand ${st.name} occupied by ${cell.owner} but booked by ${st.bookedBy}`);
  }
  // C6: the supervisor's calls. Every call can be answered (its default among its answers); none stays open past its
  // expiry (the default applies then); none stays open once the bay it is about is finished; every closed call
  // carries an answer it offered.
  const cc = sim.calls[sim.activeCall];
  for (const c of sim.cards) {
    if (!c.options.length || !c.options.some((o) => o.id === c.def)) errs.push(`call ${c.id} (${c.kind}): its default is not one of its answers`);
    if (c.status === 'open') {
      if (sim.t > c.expires + 2) errs.push(`call ${c.id} (${c.kind}) still open ${Math.round(sim.t - c.expires)} s past its expiry`);
      if (c.pos >= 0 && cc && cc.status === 'working') {
        const at = sim.wis.filter((w) => w.call === cc.id && cc.bays[w.bay].pos === c.pos);
        if (at.length && at.every((w) => w.status === 'DONE')) errs.push(`call ${c.id} (${c.kind}) still open after bay ${c.pos} is finished`);
      }
    } else if ((c.status === 'answered' || c.status === 'expired') && !c.options.some((o) => o.id === c.answer)) errs.push(`call ${c.id} (${c.kind}) closed with an answer it never offered`);
  }
  return errs;
}
