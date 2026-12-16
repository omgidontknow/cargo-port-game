import { Actions, KEY_BINDINGS, parseActionAttr } from './actions';

/**
 * Wires DOM input to actions. Buttons use data-action="id[:arg]" and work for mouse and touch alike.
 * The canvas gets pointer-based pan (one finger / mouse drag), pinch and wheel zoom.
 */
export function bindDom(actions: Actions, root: HTMLElement, canvas: HTMLCanvasElement): void {
  // Buttons are matched by their data-action at pointer-down and pointer-up rather than by DOM node, so a
  // panel that re-renders between the two (the TOS panels refresh several times a second) never eats a tap.
  const actionAt = (target: EventTarget | null): HTMLElement | null => {
    const el = (target as HTMLElement | null)?.closest?.('[data-action]') as HTMLElement | null;
    // Watch view: look, don't touch (its own tabs sit outside the .watch box).
    return el && !(el as HTMLButtonElement).disabled && !el.closest('.watch') ? el : null;
  };
  let down: { attr: string; x: number; y: number } | null = null;
  // A tap on nothing in particular (panel background, empty space) deselects: "click away".
  const BLANK_SKIP = 'button, input, select, textarea, a, label, [role="button"], [data-term], canvas, #info, #tip, #dev, #sheet, dialog';
  let blank: { x: number; y: number } | null = null;
  root.addEventListener('pointerdown', (e) => {
    const el = actionAt(e.target);
    down = el ? { attr: el.dataset.action!, x: e.clientX, y: e.clientY } : null;
    blank = !el && !(e.target as HTMLElement | null)?.closest?.(BLANK_SKIP) ? { x: e.clientX, y: e.clientY } : null;
  });
  root.addEventListener('pointerup', (e) => {
    const b = blank;
    blank = null;
    if (b && Math.hypot(e.clientX - b.x, e.clientY - b.y) <= 12 && window.getSelection()?.isCollapsed !== false) actions.trigger('ui.deselect', {}, e.pointerType || 'pointer');
    const d = down;
    down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) return;
    const el = actionAt(document.elementFromPoint(e.clientX, e.clientY));
    if (!el || el.dataset.action !== d.attr) return;
    // A press that ends with text selected inside the element (double-click a word, long-press on a phone) is for
    // copying, not choosing.
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.anchorNode && el.contains(sel.anchorNode)) return;
    const { id, args } = parseActionAttr(d.attr);
    actions.trigger(id, args, e.pointerType || 'pointer');
  });
  // Keyboard activation of a focused button (Enter/Space) arrives as a click with detail 0.
  root.addEventListener('click', (e) => {
    if ((e as MouseEvent).detail !== 0) return;
    const el = actionAt(e.target);
    if (!el) return;
    const { id, args } = parseActionAttr(el.dataset.action!);
    actions.trigger(id, args, 'keyboard');
  });

  window.addEventListener('keydown', (e) => {
    // Rows drawn as role="button" (so their text can be selected) activate with Enter or Space like buttons.
    const t = e.target as HTMLElement;
    if ((e.key === 'Enter' || e.key === ' ') && t.getAttribute?.('role') === 'button' && t.dataset.action) {
      e.preventDefault();
      const { id, args } = parseActionAttr(t.dataset.action);
      actions.trigger(id, args, 'keyboard');
      return;
    }
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const b = KEY_BINDINGS[e.key];
    if (!b) return;
    e.preventDefault();
    const { id, args } = parseActionAttr(b);
    actions.trigger(id, args, 'keyboard');
  });

  // Pointer pan + pinch zoom (mouse and touch use the same code path).
  const pts = new Map<number, { x: number; y: number }>();
  let pinchDist = 0;
  // A tap is a short press that barely moved, with one finger: it asks "what is this?".
  let tap: { x: number; y: number; t: number; id: number } | null = null;
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinchDist = 0;
    tap = pts.size === 1 ? { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId } : null;
  });
  const end = (e: PointerEvent) => {
    if (e.type === 'pointerup' && tap && tap.id === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 8 && e.timeStamp - tap.t < 600) {
      const r = canvas.getBoundingClientRect();
      actions.trigger('view.tap', { x: e.clientX - r.left, y: e.clientY - r.top }, e.pointerType);
    }
    tap = null;
    pts.delete(e.pointerId); pinchDist = 0;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const r = canvas.getBoundingClientRect();
    if (pts.size === 1) {
      actions.trigger('view.pan', { n: -(e.clientX - p.x), m: -(e.clientY - p.y), s: 'px' }, e.pointerType);
    } else if (pts.size === 2) {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0) actions.trigger('view.zoom', { n: d / pinchDist, x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }, 'touch');
      pinchDist = d;
      return;
    }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    // Gentle, proportional zoom: trackpads send many small deltas, mouse wheels a few big ones.
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const n = Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.0022);
    actions.trigger('view.zoom', { n, x: e.clientX - r.left, y: e.clientY - r.top }, 'wheel');
  }, { passive: false });
}
