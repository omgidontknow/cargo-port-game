/** Selection-safe DOM writes (owner rule: all UI text selectable; step C, C3: out of main.ts). */
/**
 * Text in the UI is always selectable (owner rule). Panels re-render often, so a part is not redrawn while the
 * pointer is pressed in it or while a text selection sits in it; it catches up as soon as the selection goes.
 */
let pressed: HTMLElement | null = null;
addEventListener('pointerdown', (e) => { pressed = e.target as HTMLElement; }, true);
addEventListener('pointerup', () => { setTimeout(() => { pressed = null; }, 0); }, true);
addEventListener('pointercancel', () => { pressed = null; }, true);
export function held(el: Element): boolean {
  if (pressed && el.contains(pressed)) return true;
  const s = getSelection();
  return !!s && !s.isCollapsed && ((!!s.anchorNode && el.contains(s.anchorNode)) || (!!s.focusNode && el.contains(s.focusNode)));
}
/** Write text only when it changed and the player isn't selecting in it. */
export function putText(el: HTMLElement, t: string): void { if (el.textContent !== t && !held(el)) el.textContent = t; }


/**
 * Replace only the top-level parts of `el` whose HTML changed, so a ticking timer in the lane list doesn't
 * re-create the truck card (which would drop a text selection or a half-finished tap).
 */
const partCache = new WeakMap<HTMLElement, string[]>();
export function patchChildren(el: HTMLElement, html: string, force = false): void {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const next = [...tpl.content.children] as HTMLElement[];
  const nextHtml = next.map((n) => n.outerHTML);
  const old = partCache.get(el);
  if (force || !old || old.length !== next.length || el.children.length !== next.length) {
    el.replaceChildren(...next);
  } else {
    // Leave a part alone while the player has text selected in it (copying a box number); it catches up after.
    nextHtml.forEach((h, i) => {
      if (h === old[i]) return;
      if (held(el.children[i])) { nextHtml[i] = old[i]; return; }
      el.children[i].replaceWith(next[i]);
    });
  }
  partCache.set(el, nextHtml);
}

