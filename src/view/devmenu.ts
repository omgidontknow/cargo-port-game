/** The dev menu's step A/B section and the truck cases (step C, C3: out of main.ts). */
import type { Sim } from '../sim/sim';
import { posLabel } from '../sim/vessel';
import { craneStatus } from './cranes';
import { hhmm } from './fmt';

export const DEV_CASES: [string, string][] = [
  ['CLEAN', 'clean'], ['OCR_MISREAD', 'OCR misread'], ['SEAL_MISMATCH', 'seal differs'], ['NO_BOOKING', 'no booking'], ['NO_VGM', 'no VGM'],
  ['NO_APPOINTMENT', 'no appointment'], ['CUSTOMS_HOLD', 'customs hold'], ['LINE_HOLD', 'line hold'], ['TERMINAL_HOLD', 'storage unpaid'], ['NOT_AVAILABLE', 'box not here'],
];

/** Dev menu section for several cranes (step A): break, call, move a bay, tractor dispatch. */
export function devCranes(sim: Sim): string {
  if (sim.cranes.length < 2) return '';
  const call = sim.calls[sim.activeCall];
  const working = call?.status === 'working';
  const cr = sim.cranes.map((c) => `<div class="row"><b>${c.name}</b> <span class="dim">${craneStatus(sim, c).text}</span>
    ${c.downUntil < 0 ? `<button data-action="dev.crane:break/${c.id}/30">Break 30 min</button><button data-action="dev.crane:break/${c.id}/90">Break 90 min</button>` : ''}
    ${!c.active && working ? `<button data-action="dev.crane:call/${c.id}">Call now</button>` : ''}</div>`).join('');
  // Moving a bay: the end position of a crane's run to its neighbour (whole, untouched bays only; the sim checks).
  const moves: string[] = [];
  if (working) for (let i = 0; i + 1 < sim.cranes.length; i++) {
    const a = sim.cranes[i], b = sim.cranes[i + 1];
    if (!a.active || !b.active) continue;
    const pa = sim.cranePositions(a, a.seqIdx), pb = sim.cranePositions(b, b.seqIdx);
    if (pa.length > 1) moves.push(`<button data-action="dev.crane:move/${pa[pa.length - 1]}/${b.id}">${posLabel(call, pa[pa.length - 1])} ${a.name} → ${b.name}</button>`);
    if (pb.length > 1) moves.push(`<button data-action="dev.crane:move/${pb[0]}/${a.id}">${posLabel(call, pb[0])} ${b.name} → ${a.name}</button>`);
  }
  const m = sim.tractorMode;
  return `<h4>Cranes and tractors (step A)</h4>${cr}
    ${moves.length ? `<div class="row">${moves.join('')}</div>` : ''}
    <div class="row"><button data-action="dev.crane:pooled/-1" class="${m === 'pooled' && sim.favour < 0 ? 'on' : ''}">Pooled (favour the long crane)</button>${sim.cranes.map((c) => `<button data-action="dev.crane:pooled/${c.id}" class="${m === 'pooled' && sim.favour === c.id ? 'on' : ''}">Favour ${c.name}</button>`).join('')}<button data-action="dev.crane:fixed" class="${m === 'fixed' ? 'on' : ''}">Fixed tractors (even)</button></div>
    <div class="dim small">A breakdown starts after the crane's current move. A bay can move only if nobody has started it.</div>
    <h4>Berth supervisor (step B)</h4>
    <div class="row"><button data-action="dev.crane:sup/1" class="${sim.supervisor ? 'on' : ''}">Supervisor on</button><button data-action="dev.crane:sup/0" class="${sim.supervisor ? '' : 'on'}">Off (step A: even split, no re-splits)</button></div>
    <div class="dim small">${sim.splits.length ? sim.splits.slice(-5).map((x) => `${hhmm(x.t)} ${x.why}: ${x.what}`).join('<br>') : 'No re-splits yet.'}${sim.splitOverride ? '<br>The player has the split.' : ''}</div>`;
}
