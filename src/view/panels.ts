/** The side panel's tables (step C, C3: out of main.ts): trucks, the event log, tractors, reach stackers, work instructions. */
import type { Sim } from '../sim/sim';
import { formatContainerNumber } from '../sim/iso6346';
import { term } from './fmt';

/** Game clock, not wrapped at 24 h. */
export function hhmmss(t: number): string { const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; }
export const LEG: Record<string, string> = { idle: 'idle', toPool: '→ pool', inPool: 'parked', toPickup: '→ pick up', toYard: '→ yard (pick up)', atPickup: 'at TP (loading)', toCrane: '→ crane', atCrane: 'under crane', toDrop: '→ yard', atDrop: 'at TP (unloading)', toQueue: 'yard queue', inQueue: 'yard queue (first)' };

export const TSTATE: Record<string, string> = {
  outside: 'queuing outside', toGateLine: '→ gate', atGateLine: 'waiting for a lane', toGate: '→ gate lane', atGate: 'at the gate',
  waitTrouble: 'waiting for trouble bay', toTrouble: '→ trouble window', atTrouble: 'at trouble window', waitHold: 'admitted, waiting for space', toHold: '→ holding area',
  atHold: 'holding: waiting for a TP', toTP: '→ TP', atTP: 'at TP', toOutGate: '→ out-gate', atOutGate: 'out-gate', leaving: 'leaving',
};


export function truckTable(sim: Sim): string {
  const ls = sim.landside!;
  const st = ls.stats;
  const turn = st.turnN ? (st.turnSum / st.turnN / 60).toFixed(0) : '–';
  const rows = ls.trucks.filter((k) => k.state !== 'outside').map((k) => `<tr><td>${k.plate}</td><td>${k.kind === 'DROP' ? 'drop' : 'pick'}</td><td>${TSTATE[k.state] ?? k.state}</td><td>${k.load ? formatContainerNumber(k.load) : ''}</td></tr>`).join('');
  return `<h3>Trucks in the terminal</h3>
    <div class="dim">${st.gateOut} through the out-gate · average ${term('TurnTime', 'turn time')} ${turn} min · ${st.troubleTickets} ${term('Trouble', 'trouble tickets')}</div>
    <table>${rows || '<tr><td class="dim">none</td></tr>'}</table>`;
}

export function logHtml(sim: Sim, kinds?: string[]): string {
  const ev = [...sim.events].reverse().filter((e) => !kinds || kinds.includes(e.kind)).slice(0, 80);
  const rows = ev.map((e) => `<div class="k-${e.kind}"><span class="t">${hhmmss(e.t)}</span>${e.msg.replace(/([A-Z]{4})(\d{6})(\d)/g, '$1 $2 $3')}</div>`).join('');
  return `<h3>Event log (${term('COARRI')}, ${term('CODECO')}…)</h3><div class="log">${rows}</div>`;
}

/** Debug tables for the non-stint scenarios; the ship and KPIs live in the terminal bar over the map. */
export function vesselInfo(sim: Sim): string {
  const tractorRows = sim.tractors.map((t) => {
    const wi = t.wi >= 0 ? sim.wis[t.wi] : null;
    return `<tr><td>${t.name}</td><td>${LEG[t.leg] ?? t.leg}</td><td>${wi ? `${wi.kind} #${wi.seq + 1}` : ''}</td><td>${t.load ? formatContainerNumber(t.load) : ''}</td><td class="warn" title="${t.waitReason ?? ''}">${t.waitReason ?? ''}</td></tr>`;
  }).join('');
  const rsRows = sim.rs.map((r) => `<tr><td>${r.name}</td><td>${r.job ? r.job.label.replace(/[A-Z]{4}\d{7}/, (m) => formatContainerNumber(m)) : 'idle'}</td><td>${r.program?.current?.label ?? ''}</td></tr>`).join('');
  // Every crane's list, in its own work order; with several cranes, a heading row per crane.
  const multi = sim.cranes.length > 1;
  const wiRows = sim.cranes.map((cr) => {
    const rows = cr.seq.map((id) => {
      const w = sim.wis[id];
      const che = w.tractor >= 0 ? sim.tractors[w.tractor].name : '';
      const cls = w.status === 'DONE' ? 'done' : id === cr.wi ? 'active' : '';
      return `<tr class="${cls}"><td>${w.seq + 1}</td><td>${w.kind}</td><td>${w.container ? formatContainerNumber(w.container) : w.kind.startsWith('HATCH') ? '(hatch cover)' : w.category ? `class ${w.category}` : ''}</td><td>${w.from}</td><td>${w.to}</td><td>${cr.name}${che ? ' · ' + che : ''}</td><td>${w.status}</td></tr>`;
    }).join('');
    if (!multi || !rows) return rows;
    const left = cr.seq.length - Math.min(cr.seqIdx, cr.seq.length);
    return `<tr class="crh"><th colspan="7">${cr.name} · ${left} of ${cr.seq.length} to do</th></tr>${rows}`;
  }).join('');
  return `
    ${sim.tractors.length ? `<h3>Tractors</h3><table class="trk"><colgroup><col class="c-id"><col class="c-do"><col class="c-wi"><col class="c-box"><col></colgroup><tr><th></th><th>doing</th><th>${term('WI')}</th><th>box</th><th>waiting</th></tr>${tractorRows}</table>` : ''}
    <h3>Yard: ${term('RS', 'reach stackers')}</h3>
    <table>${rsRows}</table>
    <div class="dim" style="margin-top:4px">Yard ${sim.yard.count()}/${sim.yard.capacity()} slots (${((sim.yard.count() / sim.yard.capacity()) * 100).toFixed(0)}%) · positions like ${term('Yardpos', 'A-05-2-3')} · tractors park at ${term('TP', 'TPs')} and wait in the ${term('Pool', 'pool')}</div>
    ${wiRows ? `<h3>Crane work instructions (${term('WI', 'WI')} list)</h3>
    <div class="wis"><table><tr><th>#</th><th>type</th><th>container</th><th>from</th><th>to</th><th>CHE</th><th>status</th></tr>${wiRows}</table></div>
    <div class="dim" style="margin-top:4px">Ship positions are ${term('Bay', 'bay-row-tier')}; ${term('Hatch', 'hatch covers')} come off before the hold is worked.</div>` : ''}`;
}
