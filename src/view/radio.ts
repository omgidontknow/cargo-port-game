import type { Sim } from '../sim/sim';
import type { HealthSample, Level, RadioCall } from '../sim/radio';
import { hhmm } from './consoles';

/**
 * Radio and health strip (impact part 2). Pure HTML builders over read-only sim state; taps go through
 * the `radio.go` action. Health thresholds are INVENTED for colour only (A-031).
 */
const term = (key: string, label: string) => `<span class="term" data-term="${key}">${label}</span>`;

interface Gauge {
  key: keyof Omit<HealthSample, 't'>;
  label: string;
  unit: string;
  /** Amber and red from here. */
  warn: number; bad: number;
  /** Sparkline top (at least). */
  top: number;
  roles: string[];
  show: (sim: Sim) => boolean;
  fmt?: (v: number) => string;
}

const GAUGES: Gauge[] = [
  { key: 'queue', label: 'Gate queue', unit: 'trucks', warn: 3, bad: 6, top: 8, roles: ['gate'], show: (s) => !!s.landside },
  { key: 'turn', label: term('TurnTime', 'Turn time'), unit: 'min', warn: 30, bad: 45, top: 60, roles: ['gate', 'yard'], show: (s) => !!s.landside, fmt: (v) => (v < 0 ? '–' : v.toFixed(0)) },
  { key: 'craneWait', label: 'Crane waiting', unit: '%', warn: 25, bad: 50, top: 100, roles: ['yard'], show: (s) => s.scenario.calls > 0 },
  { key: 'tpWait', label: term('TP', 'Waiting at TPs'), unit: 'vehicles', warn: 1.5, bad: 3, top: 4, roles: ['yard'], show: () => true, fmt: (v) => v.toFixed(1) },
  { key: 'fill', label: 'Yard fill', unit: '%', warn: 80, bad: 90, top: 100, roles: ['yard'], show: () => true, fmt: (v) => v.toFixed(0) },
];

const lvl = (g: Gauge, v: number): Level => (v < 0 ? 'info' : v >= g.bad ? 'bad' : v >= g.warn ? 'warn' : 'good');

function spark(g: Gauge, hs: HealthSample[]): string {
  const W = 84, H = 22;
  const vals = hs.map((h) => h[g.key]);
  const top = Math.max(g.top, ...vals);
  const n = 30;
  const pts: string[] = [];
  vals.forEach((v, i) => {
    if (v < 0) return;
    const x = (W * (i + n - vals.length)) / (n - 1), y = H - 1 - ((H - 2) * v) / top;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  const wy = H - 1 - ((H - 2) * g.warn) / top;
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
    <line x1="0" x2="${W}" y1="${wy.toFixed(1)}" y2="${wy.toFixed(1)}" class="sw"/>
    ${pts.length > 1 ? `<polyline points="${pts.join(' ')}"/>` : ''}</svg>`;
}

/** Terminal health: one tile per gauge, the role's own first and marked. */
export function healthHtml(sim: Sim): string {
  const role = sim.scenario.stint?.role ?? '';
  const hs = sim.radio.health.slice(-30);
  if (!hs.length) return '';
  const now = hs[hs.length - 1];
  const gs = GAUGES.filter((g) => g.show(sim)).sort((a, b) => Number(b.roles.includes(role)) - Number(a.roles.includes(role)));
  const tiles = gs.map((g) => {
    const v = now[g.key];
    const mine = role && g.roles.includes(role);
    const extra = g.key === 'queue' && now.outside > 0 ? `<div class="hx">${now.outside} on the public road</div>` : '';
    return `<div class="hg lv-${lvl(g, v)}${mine ? ' mine' : ''}"><div class="hl">${g.label}</div>
      <div class="hv">${g.fmt ? g.fmt(v) : Math.round(v)}<small> ${g.unit}</small>${extra}</div>${spark(g, hs)}</div>`;
  }).join('');
  return `<h3>Terminal health <span class="dim">· last 30 min</span></h3><div class="health">${tiles}</div>`;
}

const ICON: Record<Level, string> = { good: '✓', info: 'ℹ', warn: '!', bad: '‼' };

function callHtml(c: RadioCall, cls = ''): string {
  const go = c.at ? ` data-action="radio.go:${c.id}" title="Show on the map"` : '';
  return `<div class="rc lv-${c.level}${c.at ? ' go' : ''}${cls}"${go}><span class="ri">${ICON[c.level]}</span><span class="rt">${hhmm(c.t)}</span><b>${c.who}</b> ${c.msg}${c.at ? '<span class="rg">◎</span>' : ''}</div>`;
}

/** Radio log in the panel, newest first. */
export function radioHtml(sim: Sim): string {
  const calls = [...sim.radio.calls].reverse().slice(0, 10);
  const rows = calls.map((c) => callHtml(c)).join('') || '<div class="dim">Quiet on the radio.</div>';
  return `<h3>Radio <span class="dim">· tap a call to see it on the map</span></h3><div class="radio">${rows}</div>`;
}

/** Map overlay: the newest calls from the last 90 game seconds. */
export function tickerHtml(sim: Sim): string {
  const recent = sim.radio.calls.filter((c) => sim.t - c.t <= 90).slice(-2).reverse();
  return recent.map((c) => callHtml(c)).join('');
}
