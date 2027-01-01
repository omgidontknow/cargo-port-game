import type { Sim } from './sim';
import type { Container, WeightClass } from './types';

/**
 * When a box is due to leave the yard, as the yard operator could know it (A-032):
 * - exports for the ship being worked: from the crane's load sequence. Slots are planned by weight class
 *   (pre-stow), so any box of the class the next load slot needs could be taken: all of them are "soon";
 * - imports: from the truck appointment system (VBS) once a haulier books a collection; unknown before;
 * - a box a vehicle is already waiting for, or being fetched for, is "now".
 */
export type DueKind = 'now' | 'soon' | 'later' | 'unknown';
/** `stage` (trucks here now, #112): how close the truck is to its box, 0 = at a TP … 3 = queuing outside;
 *  `since` = when it arrived. The housekeeping list puts the nearest truck first. */
export interface Due { k: DueKind; label: string; stage?: number; since?: number }

/** Load moves ahead that count as "soon" (INVENTED, A-032). */
export const SOON_LOADS = 6;
/** A booked collection whose window starts within this many seconds is "soon" (INVENTED, A-032). */
export const SOON_TRUCK = 30 * 60;

/** The next unbound load moves the yard will be asked for: weight classes in order, and per crane. */
export type Loads = WeightClass[] & { by?: { crane: string; k: WeightClass[] }[] };

/** One crane's next unbound load moves, in its order (the active call only). */
function craneLoads(sim: Sim, cr: { seq: number[]; seqIdx: number }, n: number): WeightClass[] {
  const out: WeightClass[] = [];
  for (let i = cr.seqIdx; i < cr.seq.length && out.length < n; i++) {
    const wi = sim.wis[cr.seq[i]];
    if (wi.kind === 'LOAD' && wi.status !== 'DONE' && wi.category && wi.container === null) out.push(wi.category);
  }
  return out;
}

/** Weight classes of the next unbound load moves (the active call only). With several cranes working at once, their
 *  lists are interleaved one move each in turn (SIMPLIFIED, A-035: cranes taken as working at the same pace), and
 *  `by` keeps each crane's own list so a cue can say which crane wants the box. */
export function nextLoads(sim: Sim, n = 12): Loads {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status === 'gone' || call.status === 'departing') return [];
  if (sim.cranes.length === 1) return craneLoads(sim, sim.cranes[0], n);
  const by = sim.cranes.filter((c) => c.active && c.downUntil < 0).map((c) => ({ crane: c.name, k: craneLoads(sim, c, n) }));
  const out: Loads = [];
  for (let i = 0; out.length < n && by.some((b) => i < b.k.length); i++) for (const b of by) if (i < b.k.length && out.length < n) out.push(b.k[i]);
  out.by = by;
  return out;
}

const win = (t: number) => {
  const f = (x: number) => `${String(Math.floor(x / 3600) % 24).padStart(2, '0')}:${String(Math.floor((x % 3600) / 60)).padStart(2, '0')}`;
  return `${f(t)}–${f(t + 3600)}`;
};

/** `loads` = nextLoads(sim) (pass it in when asking about many boxes). */
export function dueOut(sim: Sim, c: Container, loads: Loads = nextLoads(sim)): Due {
  if (c.flow === 'IMP') {
    const ref = c.truckRef ?? -1;
    const k = ref >= 0 ? sim.landside?.truck(ref) : undefined;
    if (k) {
      const st = k.state;
      const [stage, where] = st === 'atTP' || st === 'toTP' ? [0, `its truck is at ${sim.layout.net.stands[k.stand]?.name ?? 'a TP'}`]
        : st === 'outside' || st === 'toGateLine' || st === 'atGateLine' || st === 'toGate' || st === 'atGate' ? [3, 'its truck is queuing at the gate']
        : st.includes('Trouble') ? [2, 'its truck is at the trouble window']
        : st === 'toHold' ? [1, 'its truck is driving to the holding area']
        : st === 'atHold' || st === 'waitHold' ? [1, 'its truck is in the holding area']
        : [1, 'its truck is in the terminal'];
      return { k: 'now', label: where, stage, since: k.tArrive };
    }
    if (c.pickupSlot !== undefined) {
      const k = c.pickupSlot - sim.t <= SOON_TRUCK ? 'soon' : 'later';
      return { k, label: `truck booked ${win(c.pickupSlot)}` };
    }
    return { k: 'unknown', label: 'no truck booked yet' };
  }
  if (c.boundWi >= 0) return { k: 'now', label: 'the crane needs it now' };
  const call = sim.calls[sim.activeCall];
  const thisShip = call && call.status !== 'gone' && call.status !== 'departing' && c.outCall === call.id;
  if (!thisShip) return { k: 'later', label: 'next ship' };
  const i = loads.indexOf(c.wclass);
  if (i < 0) return { k: 'later', label: `this ship (no ${c.wclass} slot left in the next ${loads.length} loads)` };
  const k: DueKind = i < SOON_LOADS ? 'soon' : 'later';
  if (!loads.by) return { k, label: `this ship: next ${c.wclass} load in ${i === 0 ? 'the next move' : `${i + 1} moves`}` };
  // Several cranes: name the one that wants this class first (fewest of its own moves away).
  let best = { crane: '', j: Infinity };
  for (const b of loads.by) { const j = b.k.indexOf(c.wclass); if (j >= 0 && j < best.j) best = { crane: b.crane, j }; }
  return { k, label: `this ship: next ${c.wclass} load on ${best.crane} in ${best.j === 0 ? 'its next move' : `${best.j + 1} of its moves`}` };
}

/** Boxes in a zone that are due now or soon but have boxes on top: housekeeping candidates, most urgent first. */
export function buriedDue(sim: Sim, zone: number | number[]): { c: Container; bay: number; row: number; tier: number; above: number; due: Due }[] {
  const loads = nextLoads(sim);
  // A class is covered when enough boxes of it are on top somewhere for the next few loads: then the buried ones can wait.
  const need = new Map<WeightClass, number>();
  for (const w of loads.slice(0, SOON_LOADS)) need.set(w, (need.get(w) ?? 0) + 1);
  const free = new Map<WeightClass, number>();
  const call = sim.calls[sim.activeCall];
  for (const bay of sim.yard.stacks) for (const st of bay) {
    const top = st.length ? sim.containers.get(st[st.length - 1]) : undefined;
    if (top && top.flow !== 'IMP' && call && top.outCall === call.id && top.boundWi < 0) free.set(top.wclass, (free.get(top.wclass) ?? 0) + 1);
  }
  const covered = (c: Container) => c.flow !== 'IMP' && c.boundWi < 0 && (free.get(c.wclass) ?? 0) >= (need.get(c.wclass) ?? 0);
  const out: { c: Container; bay: number; row: number; tier: number; above: number; due: Due }[] = [];
  for (const bay of (Array.isArray(zone) ? zone : [zone]).flatMap((z) => sim.yard.baysInZone(z))) for (let row = 0; row < sim.yard.g.rows; row++) {
    const st = sim.yard.stacks[bay][row];
    for (let tier = 0; tier < st.length - 1; tier++) {
      const c = sim.containers.get(st[tier])!;
      const due = dueOut(sim, c, loads);
      if ((due.k === 'now' || due.k === 'soon') && !covered(c)) out.push({ c, bay, row, tier, above: st.length - 1 - tier, due });
    }
  }
  const rank = (d: Due) => (d.k === 'now' ? 0 : 1);
    // #112: trucks here now go nearest first (at a TP, holding, trouble window, at the gate), then first come.
  return out.sort((a, b) => rank(a.due) - rank(b.due) || (a.due.stage ?? 9) - (b.due.stage ?? 9) || (a.due.since ?? 0) - (b.due.since ?? 0)
    || (a.c.pickupSlot ?? 0) - (b.c.pickupSlot ?? 0) || a.above - b.above || a.c.id.localeCompare(b.c.id));
}
