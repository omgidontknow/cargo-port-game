import type { Sim } from '../sim/sim';
import type { HealthSample, Level } from '../sim/radio';
import { CRANE_TINT, craneStatus, craneTag } from './cranes';
import { lanesWanted, lastBoxText, plansNow, shiftText, shiftView, slackLevel } from './lanes';
import { lastBox } from '../sim/quay/forecast';

/**
 * Terminal bar over the map (BACKLOG #23): the ship, the old KPIs and the terminal health gauges merged
 * into one row of tiles. Read-only HTML over sim state; the only tap is `ui.pulse` (open or fold).
 * Colour thresholds are INVENTED for colour only (A-031).
 */
// title="" stops the tile's own tooltip showing over a term's pop-up (an empty title blocks the inherited one).
const term = (key: string, label: string) => `<span class="term" data-term="${key}" title="">${label}</span>`;

interface Tile {
  key: string;
  /** Tile heading (HTML). */
  label: string;
  /** Short name for the folded chip. */
  chip: string;
  value: string;
  unit: string;
  level: Level;
  /** Lines in a column beside the tile's own (the Vessel tile's cranes, BACKLOG #56). */
  side?: string[];
  roles: string[];
  spark: string;
  /** Lines under the value (HTML). */
  sub: string[];
  /** Hover text for the whole tile. */
  title?: string;
}

const lvl = (v: number, warn: number, bad: number): Level => (v < 0 ? 'info' : v >= bad ? 'bad' : v >= warn ? 'warn' : 'good');

/** Sparkline of the last 30 samples; `warn` draws the amber line. */
function spark(vals: number[], top: number, warn?: number): string {
  const W = 84, H = 20, n = 30;
  const max = Math.max(top, ...vals);
  const pts: string[] = [];
  vals.forEach((v, i) => {
    if (v < 0) return;
    const x = (W * (i + n - vals.length)) / (n - 1), y = H - 1 - ((H - 2) * v) / max;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  const wy = warn === undefined ? null : H - 1 - ((H - 2) * warn) / max;
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    ${wy === null ? '' : `<line x1="0" x2="${W}" y1="${wy.toFixed(1)}" y2="${wy.toFixed(1)}" class="sw"/>`}
    ${pts.length > 1 ? `<polyline points="${pts.join(' ')}"/>` : ''}</svg>`;
}

const STATUS: Record<string, string> = {
  approaching: 'on the way in', alongside: 'alongside', working: 'working', finishing: 'finishing', departing: 'sailing', gone: 'sailed',
};

/** Crane moves per hour over the 15 minutes before sample i (-1 when there's no such window). */
function rateAt(hs: HealthSample[], i: number, win = 15): number {
  const j = i - win;
  if (j < 0) return -1;
  return ((hs[i].moves - hs[j].moves) * 60) / ((hs[i].t - hs[j].t) / 60);
}

/** Several cranes (step A): one line each, with moves, rate and what it is doing; the long crane marked. */
function craneLines(sim: Sim): string[] {
  if (sim.cranes.length < 2 || sim.calls[sim.activeCall]?.status !== 'working') return [];
  const long = sim.longCrane();
  return sim.quayCranes.map((c) => {
    const n = c.seq.filter((id) => sim.wis[id].order >= 0).length;
    const hrs = c.stats.tFirst >= 0 ? (sim.t - c.stats.tFirst) / 3600 : 0;
    const st = craneStatus(sim, c), tag = craneTag(sim, c); // short form in the bar (#56); the full one on hover
    const isLong = long && long.id === c.id && sim.movesLeft(c) > 0;
    return `<span class="crl"><i style="background:${CRANE_TINT[c.id % CRANE_TINT.length]}"></i>${c.name}${isLong ? ' <b title="Long crane: it finishes last on the forecast, so it sets when the ship finishes">long</b>' : ''}<span class="crr"> ${c.stats.moves}/${n}${hrs > 0.2 ? ` · ${(c.stats.moves / hrs).toFixed(0)}/h` : ''} ·</span> <span style="color:${st.color}" title="${st.text}">${tag.text.replace(/^([▶→]) (\d)/, '$1 bay $2')}</span></span>`;
  });
}

function tiles(sim: Sim): Tile[] {
  const all = sim.radio.health;
  const hs = all.slice(-30);
  const now = hs[hs.length - 1];
  const out: Tile[] = [];
  const k = sim.kpi;
  const call = sim.calls[sim.activeCall];
  // Ships that keep coming (calls) or ships on a schedule (the multi-ship Acts, BACKLOG #81).
  if ((sim.scenario.calls > 0 || !!sim.scenario.schedule?.length) && call) {
    const total = sim.quayCranes.reduce((n, c) => n + c.seq.filter((id) => sim.wis[id].order >= 0).length, 0);
    const off = all.length - hs.length;
    const rates = hs.map((_, i) => rateAt(all, off + i));
    const working = call.status === 'working' || call.status === 'finishing';
    const rate = working ? rates[rates.length - 1] : -1;
    const pct = total ? Math.min(100, (100 * call.moves) / total) : 0;
    const waitMin = (k.craneWaitTractor + k.craneWaitYard) / 60;
    out.push({
      key: 'ship', chip: 'Vessel', roles: ['yard'],
      label: `Vessel <b>${call.name}</b> · ${STATUS[call.status] ?? call.status}`,
      value: rate < 0 ? '–' : rate.toFixed(0), unit: `moves/h ${term('GCR', 'GCR')}`,
      title: 'Crane moves per hour over the last 15 minutes (gross crane rate). Below: moves done of the plan; how much of the last minute the crane stood waiting, and its minutes waiting this shift.',
      level: working ? lvl(now.craneWait, 25, 50) : 'info',
      spark: spark(rates, 30),
      sub: [...(lanesWanted(sim) ? [`<span class="lbx lv-${slackLevel(lastBox(plansNow(sim)), call.deadline)}" title="The planner's forecast of the last box, and the berth window">${lastBoxText(sim)}</span>`, ...[shiftText(sim, shiftView(sim, plansNow(sim)))].filter(Boolean).map((x) => `<span class="lbx">${x}</span>`)] : []), `<span class="prog"><i style="width:${pct.toFixed(0)}%"></i></span>${call.moves}/${total || '–'} · waiting ${working ? `${now.craneWait.toFixed(0)}% · ` : ''}${waitMin.toFixed(0)} min`],
      side: craneLines(sim),
    });
  }
  if (sim.landside) {
    out.push({
      key: 'queue', chip: 'Gate', roles: ['gate'], label: 'Gate queue',
      value: String(now.queue), unit: 'trucks', level: lvl(now.queue, 3, 6),
      spark: spark(hs.map((h) => h.queue), 8, 3),
      sub: now.outside > 0 ? [`<span class="hx">${now.outside} on the public road</span>`] : [],
    });
    out.push({
      key: 'turn', chip: 'Turn', roles: ['gate', 'yard'], label: term('TurnTime', 'Turn time'),
      value: now.turn < 0 ? '–' : now.turn.toFixed(0), unit: 'min', level: lvl(now.turn, 30, 45),
      spark: spark(hs.map((h) => h.turn), 60, 30),
      sub: [], title: 'Average in-gate to out-gate time of trucks that left in the last 30 minutes',
    });
  }
  // BACKLOG #66 (owner): what terminals measure is the cranes' lost time by cause, in minutes (delay codes such as
  // "waiting for discharge" and "waiting for load"), not a count of vehicles waiting. The count stays as a line.
  if (sim.scenario.calls > 0 || !!sim.scenario.schedule?.length) {
    const base = sim.stintSnap?.kpi;
    const noTractor = (k.craneWaitTractor - (base?.craneWaitTractor ?? 0)) / 60, noBox = (k.craneWaitYard - (base?.craneWaitYard ?? 0)) / 60;
    out.push({
      key: 'tp', chip: 'Crane waits', roles: ['yard'], label: term('CraneWait', 'Crane waits'),
      value: (noTractor + noBox).toFixed(0), unit: 'min', level: lvl(now.craneWait, 25, 50),
      spark: spark(hs.map((h) => h.craneWait), 100, 25),
      sub: [`no tractor ${noTractor.toFixed(0)} · no box ${noBox.toFixed(0)}`, `at ${term('TP', 'TPs')} now ${now.tpWait.toFixed(1)}`],
      title: `Crane time lost to the yard${base ? ' this stint' : ''}: minutes the cranes stood ready with nothing to work, by cause. No tractor: none there to take or bring the box. No box: the box still on its way from the yard. The sparkline: share of crane time lost, last half hour. Last line: vehicles standing at the transfer points waiting for a reach stacker (last minute).`,
    });
  } else {
    out.push({
      key: 'tp', chip: 'TPs', roles: ['yard'], label: `Tractors queued at ${term('TP', 'TPs')}`,
      value: now.tpWait.toFixed(1), unit: 'now', level: lvl(now.tpWait, 1.5, 3),
      spark: spark(hs.map((h) => h.tpWait), 4, 1.5), sub: [], title: 'Vehicles standing at transfer points waiting for a reach stacker (last minute)',
    });
  }
  const rsUtil = sim.t > 0 ? (k.rsBusy / (sim.t * sim.rs.length)) * 100 : 0;
  out.push({
    key: 'yard', chip: 'Yard', roles: ['yard'], label: 'Yard fill',
    value: now.fill.toFixed(0), unit: '%', level: lvl(now.fill, 80, 90),
    spark: spark(hs.map((h) => h.fill), 100, 80),
    sub: [`${k.rehandles} ${term('Rehandle', k.rehandles === 1 ? 'rehandle' : 'rehandles')} · ${term('RS', 'RS')} ${rsUtil.toFixed(0)}%`], title: 'Yard fill; rehandles this shift; share of the shift the reach stackers were busy',
  });
  return out;
}

/** The bar: tiles when open, one row of chips when folded. The player's role comes first. */
export function pulseHtml(sim: Sim, open: boolean): string {
  if (!sim.radio.health.length) return '';
  const role = sim.scenario.stint?.role ?? '';
  const ts = tiles(sim).sort((a, b) => Number(b.roles.includes(role)) - Number(a.roles.includes(role)));
  const mine = (t: Tile) => (role && t.roles.includes(role) ? ' mine' : '');
  if (!open) {
    const chips = ts.map((t) => `<span class="pc lv-${t.level}${mine(t)}"><i></i>${t.chip} <b>${t.value}${t.unit === '%' ? '%' : ''}</b></span>`).join('');
    return `<button class="pchips" data-action="ui.pulse" title="Show the terminal bar">${chips}<span class="pmore">▾</span></button>`;
  }
  // The explanation covers the whole tile except the terms, which have their own pop-up.
  const tip = (t: Tile) => (t.title ? ` title="${t.title}"` : '');
  // BACKLOG #56: the Vessel tile's crane lines sit in a column beside its own lines, so the bar keeps one fixed height.
  // (Owner, 2026-12-20: the first crane line sits level with the first forecast line, so label and value span the tile.)
  const head = (t: Tile) => `<div class="pl">${t.label}</div>
    <div class="pr"><div class="pv">${t.value}<small> ${t.unit}</small></div>${t.spark ? `<span class="psw">${t.spark}</span>` : ''}</div>`;
  const lines = (xs: string[]) => xs.map((s) => `<div class="ps">${s}</div>`).join('');
  const body = ts.map((t) => `<div class="pt lv-${t.level}${mine(t)} k-${t.key}${t.key === 'ship' && sim.cranes.length > 1 ? ' fixh' : ''}"${tip(t)}>${head(t)}${t.side?.length
    ? `<div class="pcols"><div class="pmain">${lines(t.sub)}</div><div class="pside">${lines(t.side)}</div></div>` : lines(t.sub)}</div>`).join('');
  const cols = ts.map((t) => (t.key === 'ship' ? (t.side?.length ? 'minmax(0,3.6fr)' : 'minmax(0,1.9fr)') : 'minmax(0,1fr)')).join(' ');
  return `<div class="ptiles" style="--cols:${cols}">${body}</div><button class="pfold" data-action="ui.pulse" title="Fold the terminal bar" aria-label="Fold the terminal bar">▴</button>`;
}
