/** The yard operator's actions (reach stacker orders, housekeeping, queue edits). Moved out of main.ts (tidy 2026-12-29), unchanged. */
import type { Command } from '../sim/sim';
import { buriedDue } from '../sim/due';
import { yardRs, yardTapStack } from './consoles';
import { wholeBlock, rsForZone } from './yard';
import { actions, game, info, renderer, setInfo, laneUi, yardUi } from './state';

/** What the handlers send and redraw (main.ts owns sending and the render caches). */
export interface YardHooks {
  send: (c: Command) => void;
  sendChecked: (c: Command) => void;
  renderPanel: (force?: boolean) => void;
  renderInfo: () => void;
  renderLanes: (force?: boolean) => void;
}

export function registerYardActions({ send, sendChecked, renderPanel, renderInfo, renderLanes }: YardHooks): void {
  const myRs = () => yardRs(game.sim, yardUi);
  // 3c: the console shows every machine's bays, so a job, stack or dig-out in another zone picks that zone's machine
  // (a stack picked to move from stays only if it is in the same zone).
  const pickZone = (zone: number | undefined) => {
    const sim = game.sim;
    if (zone === undefined || zone < 0 || !wholeBlock(sim) || sim.rs[myRs()].zone === zone) return;
    yardUi.rs = rsForZone(sim, myRs(), zone); yardUi.qsel = null;
    if (yardUi.src && sim.yard.zoneOfBay(yardUi.src.bay) !== zone) yardUi.src = null;
  };
  // #88: pick the reach stacker your orders go to (a shared zone), from the console or by tapping it on the map.
  actions.on('yard.rs', (a) => { if (a.n === undefined) return; yardUi.rs = a.n; yardUi.qsel = null; renderPanel(true); });
  actions.on('yard.job', (a) => { if (a.n !== undefined) pickZone(game.sim.layout.net.stands[a.n]?.zone); yardUi.job = yardUi.job === a.n ? null : a.n ?? null; yardUi.src = null; renderPanel(true); });
  actions.on('yard.stack', (a) => {
    if (game.sim.scenario.stint?.role !== 'yard') return;
    const [bay, row] = (a.s ?? '').split('-').map(Number);
    if (wholeBlock(game.sim) && game.sim.yard.zoneOfBay(bay) !== game.sim.rs[myRs()].zone) {
      // A job picked in another zone can't use this stack; keep it only if it is this stack's zone.
      const jz = yardUi.job !== null ? game.sim.layout.net.stands[yardUi.job]?.zone : undefined;
      if (jz !== game.sim.yard.zoneOfBay(bay)) yardUi.job = null;
      pickZone(game.sim.yard.zoneOfBay(bay));
    }
    const o = yardTapStack(game.sim, yardUi, { bay, row });
    if (o) send({ type: 'RS_ORDER', rs: myRs(), order: o }); else renderPanel(true);
  });
  // Housekeeping: start digging out a box that's due soon (its stack's top box is the one to move).
  actions.on('yard.dig', (a) => {
    if (game.sim.scenario.stint?.role !== 'yard') return;
    const [bay, row] = (a.s ?? '').split('-').map(Number);
    pickZone(game.sim.yard.zoneOfBay(bay));
    yardUi.job = null;
    yardUi.src = yardUi.src && yardUi.src.bay === bay && yardUi.src.row === row ? null : { bay, row };
    // The box's truck, when it's on the map: select it too (info card + highlight), so you can see how close it is.
    if (yardUi.src) {
      const sim = game.sim, zone = sim.rs[myRs()].zone;
      const b = buriedDue(sim, zone).find((x) => x.bay === bay && x.row === row);
      const k = b && (b.c.truckRef ?? -1) >= 0 ? sim.landside?.truck(b.c.truckRef!) : undefined;
      if (k?.veh) { setInfo({ kind: 'truck', id: k.id }); renderInfo(); }
    } else if (info?.kind === 'truck') { setInfo(null); renderInfo(); }
    renderPanel(true);
  });
  actions.on('ui.deselect', () => {
    if (laneUi.sel !== null) { laneUi.sel = null; renderer.hl.ship = undefined; renderLanes(true); }
    if (yardUi.job === null && !yardUi.src && !yardUi.qsel && !yardUi.focus) return;
    yardUi.job = null; yardUi.src = null; yardUi.qsel = null; yardUi.focus = null; renderPanel(true);
  });
  actions.on('yard.clear', () => { yardUi.job = null; yardUi.src = null; yardUi.qsel = null; renderPanel(true); });
  actions.on('yard.undo', () => send({ type: 'RS_CANCEL', rs: myRs() }));
  // #97: queue buttons name their machine ("rs_i"; i = -1 for the move in progress); a bare number is the picked machine's.
  const rsI = (a: { n?: number; s?: string }): [number, number] | null => {
    if (a.s !== undefined) { const [m, i] = a.s.split('_').map(Number); return Number.isFinite(m) && Number.isFinite(i) ? [m, i] : null; }
    return a.n !== undefined ? [myRs(), a.n] : null;
  };
  actions.on('yard.qsel', (a) => {
    const p = rsI(a), r = p ? game.sim.rs[p[0]] : undefined;
    if (!p || !r) return;
    const o = p[1] === -1 ? (r.program ? r.current ?? undefined : undefined) : r.orders[p[1]];
    yardUi.qsel = !o || yardUi.qsel === o ? null : o;
    renderPanel(true);
  });
  actions.on('yard.cancel', (a) => { const p = rsI(a); if (p) send({ type: 'RS_CANCEL', rs: p[0], index: p[1] }); });
  actions.on('yard.up', (a) => { const p = rsI(a); if (p) send({ type: 'RS_MOVE', rs: p[0], index: p[1], by: -1 }); });
  actions.on('yard.down', (a) => { const p = rsI(a); if (p) send({ type: 'RS_MOVE', rs: p[0], index: p[1], by: 1 }); });
  // #87: give a queued order to the other machine (the button: end of its queue), or drop it at a place (a drag).
  actions.on('yard.give', (a) => { const [m, i, t] = (a.s ?? '').split('_').map(Number); if ([m, i, t].every(Number.isFinite)) sendChecked({ type: 'RS_PLACE', rs: m, index: i, to: t, at: game.sim.rs[t]?.orders.length ?? 0 }); });
  actions.on('yard.place', (a) => { const [rs, i, t, at] = (a.s ?? '').split('-').map(Number); if ([rs, i, t, at].every(Number.isFinite)) sendChecked({ type: 'RS_PLACE', rs, index: i, to: t, at }); });
  // #107 (M7 stations view): the holding area's release rule, and calling one truck forward.
  actions.on('hold.rule', (a) => { if (a.s === 'ship' || a.s === 'first') send({ type: 'TRUCK_RULE', rule: a.s }); });
  actions.on('hold.call', (a) => { if (a.n !== undefined) sendChecked({ type: 'TRUCK_CALL', truck: a.n }); });
  actions.on('yard.slots', () => { yardUi.slots = !yardUi.slots; renderPanel(true); });
  actions.on('yard.trace', (a) => {
    const tr = game.sim.traces[a.n ?? -1];
    if (!tr) return;
    const same = yardUi.focus && yardUi.focus.bay === tr.bay && yardUi.focus.row === tr.row;
    yardUi.focus = same ? null : { bay: tr.bay, row: tr.row };
    renderPanel(true);
  });
}
