/**
 * Freeze an on-screen element as an image: its DOM is cloned with every computed style inlined, wrapped in an
 * SVG <foreignObject>, and returned as a data URL. Done synchronously, so the picture is exactly what was on
 * screen at that instant, even if the panel re-renders a moment later. View-only; kept in memory, not in saves.
 */
const SKIP = new Set(['transition', 'animation', 'cursor', 'pointer-events', 'will-change']);

function inline(src: Element, dst: Element): void {
  const cs = getComputedStyle(src);
  let css = '';
  for (let i = 0; i < cs.length; i++) {
    const p = cs[i];
    if (SKIP.has(p) || p.startsWith('transition') || p.startsWith('animation')) continue;
    css += `${p}:${cs.getPropertyValue(p)};`;
  }
  (dst as HTMLElement).setAttribute('style', css);
  for (let i = 0; i < src.children.length; i++) inline(src.children[i], dst.children[i]);
}

export function snapshotElement(el: HTMLElement): { url: string; w: number; h: number } | null {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  const clone = el.cloneNode(true) as HTMLElement;
  inline(el, clone);
  clone.style.margin = '0';
  const bg = getComputedStyle(document.body).backgroundColor || '#11161a';
  const w = Math.ceil(r.width), h = Math.ceil(r.height);
  const xhtml = new XMLSerializer().serializeToString(clone);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="background:${bg};width:${w}px;height:${h}px">${xhtml}</div></foreignObject></svg>`;
  return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, w, h };
}
