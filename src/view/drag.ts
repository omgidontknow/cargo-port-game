/**
 * Drags in the side panel (mouse and touch; a short press stays a tap, handled as an action): a bay chip to a crane's
 * lane (step B, and planning the split in Act I · 4), and a reach stacker's queued order to a new place (#87).
 * Moved out of main.ts (tidy 2026-12-29), unchanged. A drop sends the same named action as the buttons do.
 */
import { actions, atFoc, game, laneUi, planUi, yardUi } from './state';
import type { YardUi } from './consoles';
import { canPlanFor, dropAt } from './lanes';
import { planDropAt, planWanted, type PlanUi } from './plan';

/** What the drags redraw while they run (main.ts owns the render caches). */
export interface DragHooks { renderLanes: (force?: boolean) => void; renderPanel: (force?: boolean) => void }
let renderLanes: DragHooks['renderLanes'] = () => {};
let renderPanel: DragHooks['renderPanel'] = () => {};

export function wireDrags(h: DragHooks): void {
  renderLanes = h.renderLanes; renderPanel = h.renderPanel;
  wireLaneDrag();
  wireQueueDrag();
}

/** Dragging a bay chip to the neighbouring crane's lane (mouse and touch; a short press is a tap, handled as an action). */
/** The bay chip being dragged, if any (read by main.ts: redraws hold off while one is pressed). */
export let laneDrag: { pos: number; x0: number; y0: number; on: boolean; ghost: HTMLElement | null; id: number } | null = null;
function laneDragEnd(drop: boolean): void {
  const d = laneDrag;
  laneDrag = null;
  d?.ghost?.remove();
  const to = laneUi.drag, pto = planUi.drag;
  laneUi.drag = null; planUi.drag = null;
  if (d?.on && drop && pto) actions.trigger('plan.drop', { n: pto.to, m: pto.pos, x: pto.at }, 'drag');
  else if (d?.on && drop && to) actions.trigger('quay.moveBay', { n: to.to, m: to.pos, x: to.at }, 'drag');
  else renderLanes(true);
}
function wireLaneDrag(): void {
  const host = document.getElementById('panel')!;
  host.addEventListener('pointerdown', (e) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>('#lanes .chip.mv, #lanes .pbay.mv');
    if (!chip || e.button > 0) return;
    laneDrag = { pos: Number(chip.dataset.pos), x0: e.clientX, y0: e.clientY, on: false, ghost: null, id: e.pointerId };
  });
  addEventListener('pointermove', (e) => {
    const d = laneDrag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 10) return;
      d.on = true;
      const src = document.querySelector<HTMLElement>(`#lanes .chip[data-pos="${d.pos}"], #lanes .pbay[data-pos="${d.pos}"]`);
      const g = (src?.cloneNode(true) as HTMLElement | undefined) ?? document.createElement('div');
      g.className = 'chip ghost'; g.removeAttribute('data-action'); g.removeAttribute('style'); g.removeAttribute('title');
      if (src) g.style.setProperty('--c', getComputedStyle(src).getPropertyValue('--c'));
      document.body.appendChild(g); d.ghost = g;
      laneUi.sel = null; planUi.sel = null;
    }
    e.preventDefault();
    d.ghost!.style.left = `${e.clientX - 28}px`; d.ghost!.style.top = `${e.clientY - 16}px`;
    // Planning the split (Act I · 4): any crane's lane, or back to the bays to plan.
    if (planWanted(game.sim)) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const ship = el?.closest<HTMLElement>('#lanes .pship');
      const ptr = el?.closest<HTMLElement>('#lanes .lane')?.querySelector<HTMLElement>('.track');
      const pk = ship ? -1 : ptr ? Number(ptr.dataset.crane) : null;
      let pn: PlanUi['drag'] = null;
      if (pk === -1) pn = { pos: d.pos, to: -1 };
      else if (pk !== null && !game.sim.planReach(game.sim.cranes[pk], d.pos)) {
        const rc = ptr!.getBoundingClientRect();
        pn = { pos: d.pos, to: pk, at: planDropAt(pk, d.pos, Math.max(0, Math.min(1, (e.clientX - rc.left) / rc.width))) };
      }
      if (pn?.to !== planUi.drag?.to || pn?.at !== planUi.drag?.at) { planUi.drag = pn; renderLanes(true); }
      return;
    }
    const tr = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('#lanes .lane')?.querySelector<HTMLElement>('.track');
    const k = tr ? Number(tr.dataset.crane) : -1;
    // Where along that lane: the drop point picks the place in that crane's order (its own lane: a reorder).
    let next: { pos: number; to: number; at: number } | null = null;
    if (k >= 0) {
      const rc = tr!.getBoundingClientRect();
      const at = atFoc(() => dropAt(game.sim, k, d.pos, Math.max(0, Math.min(1, (e.clientX - rc.left) / rc.width))));
      if (atFoc(() => game.sim.canMovePos(d.pos, k, at, true)) === null || atFoc(() => canPlanFor(game.sim, k, d.pos))) next = { pos: d.pos, to: k, at };
    }
    if (next?.to !== laneUi.drag?.to || next?.at !== laneUi.drag?.at) { laneUi.drag = next; renderLanes(true); }
  }, { passive: false });
  addEventListener('pointerup', (e) => { if (laneDrag && e.pointerId === laneDrag.id) laneDragEnd(true); });
  addEventListener('pointercancel', (e) => { if (laneDrag && e.pointerId === laneDrag.id) laneDragEnd(false); });
}

/** #87: dragging a reach stacker's queued order to a new place in its queue, or to the other machine you drive
 *  (mouse and touch). A short press stays a tap (the order's own actions). The drop place shows as a gap. */
let qDrag: { rs: number; i: number; x0: number; y0: number; on: boolean; ghost: HTMLElement | null; id: number } | null = null;
function qDragEnd(drop: boolean): void {
  const d = qDrag, to = yardUi.drag;
  qDrag = null; yardUi.drag = null;
  d?.ghost?.remove();
  // The click that follows a drag is not a tap on the order.
  if (d?.on) addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
  if (d?.on && drop && to && !to.err) {
    // `at` counts places in the list as it is; in its own list, the order's own place comes out first.
    const at = to.to === d.rs && to.at > d.i ? to.at - 1 : to.at;
    if (to.to !== d.rs || at !== d.i) { actions.trigger('yard.place', { s: `${d.rs}-${d.i}-${to.to}-${at}` }, 'drag'); return; }
  }
  renderPanel(true);
}
function wireQueueDrag(): void {
  addEventListener('pointerdown', (e) => {
    const li = (e.target as HTMLElement).closest?.<HTMLElement>(':is(#pc, #stations) .qlist .q.mv');
    if (!li || e.button > 0 || (e.target as HTMLElement).closest('button')) return;
    qDrag = { rs: Number(li.dataset.rs), i: Number(li.dataset.i), x0: e.clientX, y0: e.clientY, on: false, ghost: null, id: e.pointerId };
  });
  addEventListener('pointermove', (e) => {
    const d = qDrag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 8) return;
      d.on = true;
      const src = document.querySelector<HTMLElement>(`:is(#pc, #stations) .qlist .q[data-rs="${d.rs}"][data-i="${d.i}"]`);
      const g = document.createElement('div');
      g.className = 'q qghost'; g.textContent = src?.querySelector('.qt')?.textContent ?? '';
      document.body.appendChild(g); d.ghost = g;
      getSelection()?.removeAllRanges();
    }
    e.preventDefault();
    d.ghost!.style.left = `${e.clientX + 10}px`; d.ghost!.style.top = `${e.clientY - 14}px`;
    // Which list, and which place in it: before the row under the pointer (after it past its middle); else the end.
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const list = el?.closest<HTMLElement>(':is(#pc, #stations) :is(.rscol, .nowcard)')?.querySelector<HTMLElement>('.qlist');
    let next: YardUi['drag'] = null;
    if (list) {
      const to = Number(list.dataset.rsq);
      const rows = [...list.querySelectorAll<HTMLElement>('.q[data-i]')];
      let at = rows.length;
      for (const row of rows) { const rc = row.getBoundingClientRect(); if (e.clientY < rc.top + rc.height / 2) { at = Number(row.dataset.i); break; } }
      const sim = game.sim, from = sim.rs[d.rs], tgt = sim.rs[to];
      const err = !tgt ? 'no such machine' : !tgt.manual ? `${tgt.name} is not yours to drive` : sim.rsPlaceError(from, d.i, tgt);
      next = { rs: d.rs, i: d.i, to, at, err };
    }
    const cur = yardUi.drag;
    if (next?.to !== cur?.to || next?.at !== cur?.at || next?.err !== cur?.err) { yardUi.drag = next; renderPanel(true); }
  }, { passive: false });
  addEventListener('pointerup', (e) => { if (qDrag && e.pointerId === qDrag.id) qDragEnd(true); });
  addEventListener('pointercancel', (e) => { if (qDrag && e.pointerId === qDrag.id) qDragEnd(false); });
}
