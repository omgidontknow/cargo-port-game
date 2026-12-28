/** Shared little UI helpers (text and times). */
/** Shared little UI helpers. */
export const term = (key: string, label?: string) => `<span class="term" data-term="${key}">${label ?? key}</span>`;
export const mins = (sec: number) => `${Math.max(0, sec / 60).toFixed(sec < 600 ? 1 : 0)} min`;
export const hhmmss = (t: number) => `${String(Math.floor(t / 3600) % 24).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const hhmm = (t: number) => { const d = ((Math.floor(t) % 86400) + 86400) % 86400; return `${String(Math.floor(d / 3600)).padStart(2, '0')}:${String(Math.floor((d % 3600) / 60)).padStart(2, '0')}`; };
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
/** Plain-English helper (dev switch): a short everyday explanation under a line. */
export const plainLine = (on: boolean, text: string) => (on ? `<div class="plain">${text}</div>` : '');
