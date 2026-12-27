import type { Sim } from '../sim/sim';
import type { Vehicle } from '../sim/traffic';
import { formatContainerNumber } from '../sim/iso6346';
import { craneQueue, craneStatus, PORTAL_HALF } from './cranes';
const clock = (t: number) => { const m = Math.floor(t / 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/** Tap-for-info on the map: find what is under a tap, and describe it in plain words. View-only. */
export type Pick =
  | { kind: 'truck'; id: number }
  | { kind: 'tractor'; id: number }
  | { kind: 'rs'; id: number }
  | { kind: 'crane'; id: number }
  | { kind: 'stack'; bay: number; row: number }
  | { kind: 'stand'; id: number };

const box = (id: string | null | undefined) => (id ? formatContainerNumber(id) : '');
/** A crane's wait reason, with why its next load isn't on its way yet (TR3; yard-caused waits are "waiting for yard", Q7). */
const waitText = (sim: Sim, c: Sim['cranes'][number]) => {
  const lw = c.waitReason?.startsWith('waiting for tractor') ? sim.loadWait(c) : null;
  return lw === 'noTP' ? 'waiting for yard: its next load\'s tractor has no free TP yet' : lw === 'handover' ? 'waiting for yard: its next load\'s tractor is at the TP, waiting for the box' : lw === 'noBox' ? 'waiting for tractor: its next export box is not in the yard yet' : c.waitReason;
};
const mins = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min`);

function vehDist(sim: Sim, v: Vehicle, x: number, y: number): number {
  const sp = sim.traffic.pose(v, 4).spine;
  return Math.min(...sp.map((p) => Math.hypot(p.x - x, p.y - y)));
}

/** What is at world point (x, y)? `tol` is the tap tolerance in metres. */
export function pickAt(sim: Sim, x: number, y: number, tol: number): Pick | null {
  let best: { p: Pick; d: number } | null = null;
  const take = (p: Pick, d: number) => { if (d <= tol && (!best || d < best.d)) best = { p, d }; };
  for (const t of sim.tractors) take({ kind: 'tractor', id: t.id }, vehDist(sim, t.veh, x, y));
  for (const k of sim.landside?.trucks ?? []) if (k.veh) take({ kind: 'truck', id: k.id }, vehDist(sim, k.veh, x, y));
  const ay = sim.yard.g.aisleY;
  for (const r of sim.rs) take({ kind: 'rs', id: r.id }, Math.hypot(Math.max(0, Math.abs(r.x - x) - 2.2), Math.max(0, Math.abs(ay - y) - 4.5)));
  if (best) return (best as { p: Pick }).p;
  // Things with an area: tapping inside counts.
  const L = sim.layout;
  for (const c of sim.cranes) if (Math.abs(c.x - x) < PORTAL_HALF && y > -46 && y < L.laneY.railLand + 1) return { kind: 'crane', id: c.id };
  const yd = sim.yard;
  for (let b = 0; b < yd.g.bays; b++) for (let r = 0; r < yd.g.rows; r++) {
    if (Math.abs(yd.bayX(b) - x) <= 6.1 && Math.abs(yd.rowY(r) - y) <= 1.5) return { kind: 'stack', bay: b, row: r };
  }
  for (const st of L.net.stands) {
    if (st.kind !== 'gate' && st.kind !== 'trouble' && st.kind !== 'hold' && st.kind !== 'yard') continue;
    const pts = L.net.links[st.link].line.pts;
    const a = pts[0], b = pts[pts.length - 1];
    const x0 = Math.min(a.x, b.x) - 3, x1 = Math.max(a.x, b.x) + 3, y0 = Math.min(a.y, b.y) - 3, y1 = Math.max(a.y, b.y) + 3;
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return { kind: 'stand', id: st.id };
  }
  return null;
}

function blockedLine(sim: Sim, v: Vehicle): string {
  if (!v.blockedBy) return '';
  const held = sim.t - v.blockedSince;
  const why = v.blockedBy.startsWith('queue') ? 'waiting its turn at a junction'
    : v.blockedBy.startsWith('space') ? 'waiting for the road ahead to clear' : v.blockedBy;
  return `<div class="${held >= 120 ? 'bad' : 'dim'}">Held up ${mins(held)}: ${why}</div>`;
}

/** Describe the picked thing, or null if it has gone (e.g. the truck left). */
export function inspectHtml(sim: Sim, p: Pick, tstate: Record<string, string>): string | null {
  switch (p.kind) {
    case 'truck': {
      const k = sim.landside?.trucks.find((t) => t.id === p.id);
      if (!k || !k.veh) return null;
      return `<b>Road truck ${k.plate}</b><div class="dim">${k.haulier}</div>
        <div>${k.kind === 'DROP' ? `Dropping off ${box(k.box)}` : `Collecting ${box(k.box)}`}${k.load && k.kind === 'PICK' ? ' (on board)' : ''}</div>
        <div>Now: ${tstate[k.state] ?? k.state} · ${mins(sim.t - k.stateSince)}</div>
        <div class="dim">In the terminal ${k.tGate ? mins(sim.t - k.tGate) : '–'}${k.decision ? ` · gate: ${k.decision.action.toLowerCase()}` : ''}</div>
        ${blockedLine(sim, k.veh)}`;
    }
    case 'tractor': {
      const t = sim.tractors.find((x) => x.id === p.id);
      if (!t) return null;
      const LEG: Record<string, string> = {
        idle: 'idle', toPool: 'going to the holding area', inPool: 'waiting for work', toPickup: 'going to collect a box', toYard: 'going to the yard to collect a box (transfer point not yet taken)', atPickup: 'collecting a box',
        toCrane: 'driving to the ship crane', atCrane: 'under the ship crane', toDrop: 'taking a box to the yard', atDrop: 'dropping at the yard', toQueue: 'going to the yard queue (no transfer point free yet)', inQueue: 'parked in the yard queue, waiting for a free transfer point',
      };
      // Owner (2026-12-27): name the crane it is going to or waiting under (its job's crane), and the bay.
      const w = t.wi >= 0 ? sim.wis[t.wi] : null;
      const cr = w && w.crane >= 0 ? sim.cranes[w.crane] : null;
      const call = w ? sim.calls[w.call] : null;
      const bay = call && w ? call.bays[w.bay] : null;
      const at = cr ? `${cr.name}${bay ? `, bay ${String(bay.bayNo).padStart(2, '0')}` : ''}` : '';
      const leg = at && t.leg === 'toCrane' ? `driving to ${at}` : at && t.leg === 'atCrane' ? `under ${at}` : LEG[t.leg] ?? t.leg;
      return `<b>Terminal tractor ${t.name}</b><div class="dim">Moves boxes between the ship and the yard</div>
        <div>Now: ${leg} · ${mins(sim.t - t.legSince)}</div>${cr && w && t.leg !== 'toCrane' && t.leg !== 'atCrane' ? `<div class="dim">${w.kind === 'DSCH' ? 'From' : 'For'} ${at}${call ? ` (${call.name})` : ''}</div>` : ''}
        <div>${t.load ? `Carrying ${box(t.load)}` : 'Empty'}</div>${t.waitReason ? `<div class="dim">${t.waitReason}</div>` : ''}
        ${blockedLine(sim, t.veh)}`;
    }
    case 'rs': {
      const r = sim.rs.find((x) => x.id === p.id);
      if (!r) return null;
      return `<b>Reach stacker ${r.name}</b><div class="dim">Lifts boxes on and off the yard stacks</div>
        <div>Now: ${r.current ? ({ take: 'taking a box off a vehicle', give: 'loading a box onto a vehicle', shift: 'moving a box between stacks' } as const)[r.current.k] : r.job ? r.job.label : 'idle'}${r.manual ? ' (yours)' : ''}</div>
        <div>${r.load ? `Holding ${box(r.load)}` : 'Empty'}</div>${r.lastError ? `<div class="bad">${r.lastError}</div>` : ''}`;
    }
    case 'crane': {
      const c = sim.cranes[p.id];
      if (!c) return null;
      const w = c.wi >= 0 ? sim.wis[c.wi] : null;
      const act = c.program?.current?.label;
      // Several cranes (step A): its queue of bays, moves, rate and the long crane.
      let multi = '';
      if (sim.cranes.length > 1) {
        const left = sim.movesLeft(c), long = sim.longCrane();
        const hrs = c.stats.tFirst >= 0 ? (sim.t - c.stats.tFirst) / 3600 : 0;
        const down = c.downUntil >= 0 ? `<div class="bad">Broken down. Engineer's estimate: back about ${clock(c.downGuess)}</div>` : '';
        multi = `${down}<div>Bays to do: ${craneQueue(sim, c) || '<span class="dim">none</span>'}</div>
          <div>${c.stats.moves} moves done, ${left} to go${hrs > 0.2 ? ` · ${(c.stats.moves / hrs).toFixed(0)} moves/h` : ''}${long && long.id === c.id && left > 0 ? ' · <b>long crane</b> (sets when the ship finishes)' : ''}</div>
          <div class="dim">Tractors with it: ${sim.holding(c)} (needs about ${Math.ceil(sim.tractorsNeeded(c))})</div>`;
      }
      return `<b>Ship-to-shore crane ${c.name}</b><div class="dim">Lifts boxes between the ship and the quay</div>
        <div>Now: ${craneStatus(sim, c).text}${w ? ` · ${w.kind.toLowerCase().replace('_', ' ')} #${w.seq + 1}` : ''}${act && !c.railWait ? ` · ${act}` : ''}</div>
        ${c.waitReason && c.downUntil < 0 ? `<div class="bad">${waitText(sim, c)}</div>` : ''}
        <div>${c.load === 'HATCH' ? 'Carrying a hatch cover' : c.load ? `Carrying ${box(c.load)}` : 'Empty'}</div>${multi}`;
    }
    case 'stack': {
      const st = sim.yard.stacks[p.bay][p.row];
      const list = [...st].reverse().map((id, i) => `<div>${i === 0 ? 'Top' : `Tier ${st.length - i}`}: ${box(id)}</div>`).join('');
      return `<b>Yard stack: bay ${p.bay + 1}, row ${p.row + 1}</b><div class="dim">${st.length} of ${sim.yard.maxTiers[p.row]} high</div>${list || '<div class="dim">Empty</div>'}`;
    }
    case 'stand': {
      const st = sim.layout.net.stands[p.id];
      const who = sim.landside?.trucks.find((k) => k.stand === p.id && k.veh);
      const WHAT: Record<string, string> = {
        gate: 'In-gate lane: the clerk checks each truck here', trouble: 'Trouble window bay: problems are sorted out here',
        hold: 'Holding bay: admitted trucks wait here for a yard slot', yard: 'Transfer point (TP): the reach stacker lifts boxes on or off vehicles here',
      };
      return `<b>${st.name}</b><div class="dim">${WHAT[st.kind] ?? st.kind}</div><div>${who ? `Booked: ${who.plate} (${tstate[who.state] ?? who.state})` : 'Free'}</div>`;
    }
  }
}
