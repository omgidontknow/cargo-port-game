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
    return el && !(el as HTMLButtonElement).disabled ? el : null;
  };
  let down: { attr: string; x: number; y: number } | null = null;
  root.addEventListener('pointerdown', (e) => {
    const el = actionAt(e.target);
    down = el ? { attr: el.dataset.action!, x: e.clientX, y: e.clientY } : null;
  });
  root.addEventListener('pointerup', (e) => {
    const d = down;
    down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) return;
    const el = actionAt(document.elementFromPoint(e.clientX, e.clientY));
    if (!el || el.dataset.action !== d.attr) return;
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
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinchDist = 0; });
  const end = (e: PointerEvent) => { pts.delete(e.pointerId); pinchDist = 0; };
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
    actions.trigger('view.zoom', { n: e.deltaY < 0 ? 1.15 : 1 / 1.15, x: e.clientX - r.left, y: e.clientY - r.top }, 'wheel');
  }, { passive: false });
}
