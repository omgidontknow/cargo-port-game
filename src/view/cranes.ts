/** Shared crane drawing bits for both maps (view-only). */
import type { Crane, Sim } from '../sim/sim';
import { posLabel } from '../sim/vessel';

/** Half the portal width along the quay (A-035): the sim's value, so the drawing matches the rail limits. */
export { PORTAL_HALF } from '../sim/sim';
/** Each crane's own colour band when there are several (never a status colour). */
export const CRANE_TINT = ['#b9a3e3', '#d8c38a', '#8fc1b9', '#e3a3c8'];

const GOOD = '#5cc98a', WARN = '#f2b134', BAD = '#ef5b52', INFO = '#6cb6ff', DIM = '#8a959c';

/** Short form for the map tag (a few characters, so neighbouring cranes' tags don't collide). */
/**
 * Is the crane's boom raised? REAL: booms are up while a ship comes alongside or leaves, and idle booms are topped
 * up; they come down once she is secured (A-057). Down over the ship being worked, and over the ship at berth 2.
 */
export function boomUp(sim: Sim, c: Crane): boolean {
  if (sim.berth2?.crane === c.id && sim.t < sim.berth2.done + sim.berth2.delay && !c.active) return false;
  const call = sim.callOf(c);
  return !call || !(call.status === 'alongside' || call.status === 'working' || call.status === 'finishing');
}

export function craneTag(sim: Sim, c: Crane): { text: string; color: string } {
  const st = craneStatus(sim, c);
  const t = st.text
    .replace(/^waiting: (STS\d) in the way$/, '⇆ $1').replace(/^waiting: (STS\d)$/, '⇆ $1')
    .replace(/^waiting: /, '⏳ ').replace(/^working bay /, '▶ ').replace(/^gantry to bay /, '→ ')
    .replace('broken down', '✖ down').replace('moving aside', '→ aside').replace('joins later', 'later').replace(/^on the .* \(berth 2\)$/, 'berth 2');
  return { text: t, color: st.color };
}

/** What a crane is doing, in a few words, with a status colour. */
export function craneStatus(sim: Sim, c: Crane): { text: string; color: string } {
  if (c.downUntil >= 0) return { text: 'broken down', color: BAD };
  const call = sim.calls[sim.activeCall];
  if (c.yielding) return { text: c.railWait ? `waiting: ${sim.cranes[c.railWait.by].name}` : 'moving aside', color: c.railWait ? WARN : INFO };
  if (!c.active && sim.berth2?.crane === c.id && sim.t < sim.berth2.done) return { text: `on the ${sim.berth2.ship} (berth 2)`, color: INFO };
  if (!c.active) return { text: c.joinAt >= 0 ? 'joins later' : 'parked', color: DIM };
  if (!c.program) return { text: c.seqIdx >= c.seq.length && c.seq.length ? 'finished' : 'idle', color: DIM };
  if (c.railWait) return { text: `waiting: ${sim.cranes[c.railWait.by].name} in the way`, color: WARN };
  const w = c.waitReason ?? '';
  if (w.startsWith('waiting for tractor')) {
    const lw = sim.loadWait(c);
    return { text: lw === 'noTP' ? 'waiting: yard (no free TP)' : lw === 'handover' ? 'waiting: yard (box)' : lw === 'noBox' ? 'waiting: box not in yard' : 'waiting: tractor', color: WARN };
  }
  if (w.startsWith('waiting for yard')) return { text: 'waiting: yard', color: WARN };
  const act = c.program.current?.label ?? '';
  if (act.startsWith('gantry')) return { text: act, color: INFO };
  const wi = c.wi >= 0 ? sim.wis[c.wi] : null;
  const where = wi && call ? ` bay ${String(call.bays[wi.bay].bayNo).padStart(2, '0')}` : '';
  return { text: `working${where}`, color: GOOD };
}

/** A crane's bay positions still to do, as labels ("01·03 06 …"). */
export function craneQueue(sim: Sim, c: Crane): string {
  const call = sim.calls[sim.activeCall];
  if (!call) return '';
  return sim.cranePositions(c, c.seqIdx).map((p) => posLabel(call, p)).join(' ');
}
