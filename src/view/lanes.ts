/**
 * Crane lanes (step B, B5 + B7): each crane's bays on a time line, as the planner's forecast sees them, against the
 * berth window. Read-only HTML over sim state. Taps go through named actions (`quay.selectBay`, `quay.moveBay`, `quay.nextBay`,
 * `quay.handBack`, `quay.lanes`); the drag itself is wired in main.ts and ends in the same `quay.moveBay` action.
 */
import { CRANE_GAP, MAINT_FAIL_ODDS, type Crane, type Sim } from '../sim/sim';
import { cranePlans, cranePlansHanded, forecastPlans, incomingAt, incomingFree, lastBox, plansIncoming, spreadNow, type CranePlan } from '../sim/quay/forecast';
import { hhmm } from '../sim/quay/supervisor';
import { posLabel } from '../sim/vessel';
import { CRANE_TINT, craneStatus } from './cranes';
import { nextShiftChange, shiftChanges } from '../data/shifts';
import { labourPaid } from '../sim/quay/labour';
import { costTotal } from '../sim/ledger';

export interface LaneUi {
  /** Watch view: read only (no drag, no taps, no hand back). */
  watch?: boolean;
  /** D4: another berth's lanes (read only): its heading in place of "Crane lanes". */
  title?: string;
  /** Unfolded (desktop default) or one summary line (phone default). */
  open: boolean;
  /** Selected bay position (tap-then-tap; also outlined on the map). */
  sel: number | null;
  /** While dragging over a lane that takes the bay: the what-if (`at`: where in that crane's bays left). */
  drag: { pos: number; to: number; at?: number } | null;
  /** A time line shared with the lanes shown beside these (the other berth's, owner: "align the timings"). */
  frame?: Frame;
}

/** A time line: from T0 to T1 (game seconds). */
export interface Frame { T0: number; T1: number }

/** How far the lanes' time line must reach for this berth's ship: past the window and the latest forecast. */
function laneFar(sim: Sim, call: { deadline: number }, shown: { end: number; avail: number }[]): number {
  const ends = shown.map((p) => p.end).filter(Number.isFinite);
  return Math.max(sim.t + 2 * 3600, ...(call.deadline > 0 ? [call.deadline + 20 * 60] : []), ...ends.map((e) => e + 15 * 60), ...shown.map((p) => p.avail + 10 * 60));
}

/** The current berth's lanes' own time line needs (start, and how far it must reach). */
export function laneNeeds(sim: Sim): { T0: number; far: number } | null {
  const call = sim.calls[sim.activeCall];
  return call ? { T0: sim.t - 1800, far: laneFar(sim, call, plansNow(sim)) } : null;
}

/** The time line each berth's editable lanes were last drawn on (for placing a dropped bay). */
const drawn = new Map<number, Frame>();
/**
 * Every strip shows one fixed window of time (owner, 2026-12-28: "strip should represent a fixed window of time"):
 * half an hour back and five and a half ahead, sliding with the clock, never rescaled. Work past the right edge is
 * marked there ("→ 05:10") instead of the strip widening.
 */
export const STRIP_SPAN = 6 * 3600;
export function stripFrame(T0: number): Frame { return { T0, T1: T0 + STRIP_SPAN }; }

/** The forecast for this tick (the lanes and the Ship tile share it). */
/** (Per berth: the current berth's ship, D4.) */
const memo = new Map<number, { sim: Sim; tick: number; plans: CranePlan[] }>();
export function plansNow(sim: Sim): CranePlan[] {
  let m = memo.get(sim.cur);
  if (!m || m.sim !== sim || m.tick !== sim.tick) memo.set(sim.cur, m = { sim, tick: sim.tick, plans: forecastPlans(sim) });
  return m.plans;
}

/** Shown when several cranes work a ship (not in the clerk / yard stints; the quay controller's stint is all lanes). */
export function lanesWanted(sim: Sim): boolean {
  const st = sim.scenario.stint;
  return (!st || st.role === 'quay') && sim.cranes.length > 1 && sim.calls[sim.activeCall]?.status === 'working';
}

/** Other cranes a bay position may go to now (in place, west to east). */
export function targets(sim: Sim, pos: number): number[] {
  return sim.quayCranes.filter((c) => sim.canMovePos(pos, c.id, undefined, true) === null).map((c) => c.id);
}

/** Can this bay be dragged at all: to another crane, or along its own crane's lane (reorder)? */
export function draggable(sim: Sim, pos: number): boolean {
  const own = sim.quayCranes.find((c) => sim.cranePositions(c, c.seqIdx).includes(pos));
  return !!own && (targets(sim, pos).length > 0 || sim.canMovePos(pos, own.id, 0) === null);
}

/**
 * Where a drop at `frac` (0..1 across a crane's track) puts bay `pos` in that crane's bays left: before the first bay
 * whose middle (on the current forecast, without the drag) is right of the pointer.
 */
export function dropAt(sim: Sim, crane: number, pos: number, frac: number): number {
  const f = drawn.get(sim.cur);
  if (!f) return Number.MAX_SAFE_INTEGER;
  const t = f.T0 + frac * (f.T1 - f.T0);
  // BACKLOG #79: a crane of the next berth: its place among the bays planned for it (on their what-if times).
  const inc = sim.cranes[crane]?.berth !== sim.cur ? incoming(sim).find((i) => i.cr.id === crane) : undefined;
  const chips = inc ? (inc.planned.length ? plansIncoming(sim, inc.cr, inc.planned, inc.free)[crane].chips : []) : plansNow(sim)[crane].chips;
  return chips.filter((c) => c.pos !== pos && (c.start + c.end) / 2 < t).length;
}

const mins = (s: number) => Math.round(s / 60);
const term = (key: string, label: string) => `<span class="term" data-term="${key}" title="">${label}</span>`;
const signed = (m: number) => (m > 0 ? `+${m}` : m < 0 ? `−${-m}` : '±0');

/** Slack against the window: good (15 min or more spare), warn (under 15), bad (late). */
export function slackLevel(last: number, deadline: number): 'good' | 'warn' | 'bad' | 'info' {
  if (deadline < 0 || !Number.isFinite(last)) return 'info';
  const s = deadline - last;
  return s < 0 ? 'bad' : s < 15 * 60 ? 'warn' : 'good';
}

/** The forecast's ± for a time, s (FORECAST_SPEC FC13, worked out on the sim side). */
export function spreadSecs(sim: Sim, t: number): number { return spreadNow(sim, t); }

export function spread(sim: Sim, last: number): string {
  const m = mins(spreadSecs(sim, last));
  return `<span class="spr" title="How sure: the forecast is usually within this. It firms up as the ship nears done."> ±${m}</span>`;
}

const WEIGHT: Record<string, string> = { L: 'light', M: 'medium', H: 'heavy' };
/** "medium 40 ft" from a forecast load kind ("M|40"). */
export function loadKind(load: string): string { const [w, ft] = load.split('|'); return `${WEIGHT[w] ?? w} ${ft} ft`; }

/** Why a load is marked (R2): the yard has too few boxes of its kind for the loads still to fetch. */
function boxGap(nm: string, load: string, bay: string): string {
  return `The yard has no ${loadKind(load)} export box left for ${nm}'s load at bay ${bay}: those there go to earlier loads. Trucks bring exports in, and nobody knows when the next one that fits will arrive.`;
}

/** The "or later" mark (FORECAST_SPEC R2): a crane's next export box of a kind isn't in the yard, so no time is known. */
export function laterMark(sim: Sim, p: CranePlan, ship = false): string {
  const s = p.short;
  if (!s) return '';
  const call = sim.calls[sim.activeCall], nm = sim.cranes[p.crane].name;
  const why = `${boxGap(nm, s.load, call ? posLabel(call, s.pos) : '?')} The forecast assumes it is here in time`;
  return `<b class="ltr" title="${why}, so ${ship ? 'the ship' : nm} may finish later.">+</b>`;
}

/** "last box ~03:40 · by 04:00" for the Ship tile and the lanes' summary. */
export function lastBoxText(sim: Sim, last = lastBox(plansNow(sim)), plans = plansNow(sim)): string {
  const call = sim.calls[sim.activeCall];
  if (!call) return '';
  const long = Number.isFinite(last) ? plans.find((p) => p.end === last && p.short) : undefined;
  const lb = last === Infinity ? 'last box: no crane can reach some bays' : Number.isFinite(last) ? `last box ~${hhmm(last)}${long ? laterMark(sim, long, true) : ''}${spread(sim, last)}` : 'last box done';
  if (call.deadline < 0 || !Number.isFinite(last)) return lb;
  const s = mins(call.deadline - last);
  return `${lb} · by ${hhmm(call.deadline)} <span class="slk">${s >= 0 ? `${s} min spare` : `${-s} min late`}</span>`;
}

/**
 * The shift change the lanes talk about (each crane keeps its own gang, A-037). Ahead: the next change, and which
 * cranes would still be working after it (each needs a gang from the next shift); "maybe" when the forecast's ±
 * straddles it. Passed: the last change during this ship, and the cranes that carried on past it.
 */
export interface ShiftView { at: number; past: boolean; over: number[]; maybe: number[] }
export function shiftView(sim: Sim, plans: CranePlan[]): ShiftView | null {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status !== 'working') return null;
  const next = nextShiftChange(sim.t);
  const working = plans.filter((p) => p.chips.length && Number.isFinite(p.end));
  const over: number[] = [], maybe: number[] = [];
  for (const p of working) {
    const sp = spreadSecs(sim, p.end);
    if (p.end > next + sp) over.push(p.crane); else if (p.end > next - sp) maybe.push(p.crane);
  }
  const start = call.tFirstMove > 0 ? call.tFirstMove : sim.t;
  const passed = shiftChanges(start, sim.t).pop();
  if (over.length || maybe.length || passed === undefined) return { at: next, past: false, over, maybe };
  // Already past a change: who carried on after it (still working, or finished moves after it).
  const after = new Set(working.map((p) => p.crane));
  for (const w of sim.wis) if (w.call === call.id && w.status === 'DONE' && w.tDone > passed && w.crane >= 0) after.add(w.crane);
  return { at: passed, past: true, over: [...after].sort((a, b) => a - b), maybe: [] };
}

const gangs = (n: number) => `${n} gang${n === 1 ? '' : 's'}`;

/** "shift 04:00: STS2 runs over · +1 gang" for the lanes' summary and the Ship tile. */
export function shiftText(sim: Sim, v: ShiftView | null, base?: ShiftView | null): string {
  if (!v) return '';
  const t = hhmm(v.at), sh = term('Shift', `shift ${t}`);
  if (v.past) return v.over.length ? `<span class="sht">${sh}: ${gangs(v.over.length)} carried over</span>` : '';
  const names = (ids: number[]) => ids.map((k) => sim.cranes[k].name).join(', ');
  const d = base ? v.over.length - base.over.length : 0;
  const delta = d ? ` <b class="dd">${d > 0 ? '+' : '−'}${gangs(Math.abs(d))}</b>` : '';
  if (!v.over.length && !v.maybe.length) return `<span class="sht lv-good">${sh}: all cranes done before it</span>${delta}`;
  const bits = [v.over.length ? `${names(v.over)} run${v.over.length === 1 ? 's' : ''} over · +${gangs(v.over.length)}` : '', v.maybe.length ? `${names(v.maybe)} maybe` : ''].filter(Boolean);
  return `<span class="sht lv-${v.over.length ? 'warn' : 'info'}" title="Gangs are ordered and paid per shift: a crane still working after ${t} needs a gang from the next shift">${sh}: ${bits.join(' · ')}</span>${delta}`;
}

/**
 * The player's controls on a crane's lane (step C, C1): Call a parked or joining crane; Release one with no bays left
 * (its gang stands down); with pooled tractors, Feed first; with fixed tractors, − / + its number of tractors.
 */
function craneControls(sim: Sim, cr: Crane, p: CranePlan): string {
  if (sim.calls[sim.activeCall]?.status !== 'working') return '';
  const mt = sim.maint?.crane === cr.id && sim.maint.pulled < 0 && sim.t < sim.maint.truth ? sim.maint : null;
  if (!cr.active && mt) return `<span class="lct"><button class="small" data-action="quay.callCrane:${cr.id}" title="Call ${cr.name} off its maintenance now (engineers' estimate ~${hhmm(cr.joinAt)}). The job is left unfinished: about a ${Math.round(MAINT_FAIL_ODDS * 100)}% chance it breaks down later tonight. Its gang is paid from now.">Call ${cr.name} off maintenance (risky)</button></span>`;
  if (!cr.active) return `<span class="lct"><button class="small" data-action="quay.callCrane:${cr.id}" title="Call ${cr.name}'s gang now: it takes bays from its neighbours, and its gang is paid from now until you release it or the last box">Call ${cr.name}</button></span>`;
  const busy = cr.seqIdx < cr.seq.length || (!!cr.program && !cr.yielding);
  if (!busy && !p.chips.length) {
    const idle = Math.round(cr.stats.gangIdle / 60);
    const to = sendTo(sim, cr);
    const send = to ? `<button class="small" data-action="quay.sendCrane:${cr.id}>${to.id}" title="Hand ${cr.name} over to ${to.name.toLowerCase()}${sim.calls[to.call] && sim.calls[to.call].status !== 'gone' ? ` and the ${sim.calls[to.call].name}` : ''}: it booms up, travels along the rail and its gang goes with it. Only the end crane next to that berth can go (cranes can't pass each other).">To ${to.name.toLowerCase()}</button>` : '';
    return `<span class="lct"><span class="gi" title="Its gang is paid while it waits with no bays">${idle ? `gang idle ${idle} min` : 'no bays'}</span>${send}<button class="small" data-action="quay.releaseCrane:${cr.id}" title="Stand ${cr.name}'s gang down: it parks and costs nothing more. You can call it back (a new call).">Release</button></span>`;
  }
  if (sim.tractorMode === 'pooled') {
    const on = sim.favour === cr.id;
    return `<span class="lct"><button class="small${on ? ' on' : ''}" data-action="quay.feedFirst:${on ? -1 : cr.id}" aria-pressed="${on}" title="${on ? `${cr.name} is fed first: a bigger share of the pooled tractors, up to its need. Tap to go back to feeding the long crane first.` : `Feed ${cr.name} first: it gets a bigger share of the pooled tractors, up to its need (the others get fewer). The forecast doesn't model this, so the lanes won't show its effect in advance.`}">${on ? 'Fed first' : 'Feed first'}</button></span>`;
  }
  const want = sim.fixedWant();
  const n = want ? want[cr.id] : sim.tractors.filter((t) => t.fixedTo === cr.id).length;
  return `<span class="lct tn" title="Fixed tractors: ${cr.name}'s own tractors. + takes one from the crane with most; − gives one to the long crane. Once a crane finishes, the long crane gets its need first and the rest are shared by need.">${'tractors'} <button class="small" data-action="quay.tractors:minus:${cr.id}" aria-label="One tractor fewer for ${cr.name}">−</button><b>${n}</b><button class="small" data-action="quay.tractors:plus:${cr.id}" aria-label="One more tractor for ${cr.name}">+</button></span>`;
}

/** D4: the next berth this crane could be handed over to (it's the end crane facing it, and not its berth's last). */
function sendTo(sim: Sim, cr: Crane): Sim['berths'][number] | null {
  const own = sim.berths[cr.berth];
  if (!own || own.cranes.length < 2 || (cr.handTo !== undefined && cr.handTo >= 0)) return null;
  if (own.cranes[own.cranes.length - 1] === cr && sim.berths[cr.berth + 1]) return sim.berths[cr.berth + 1];
  if (own.cranes[0] === cr && cr.berth > 0) return sim.berths[cr.berth - 1];
  return null;
}

/** D4: the neighbouring berths' end cranes facing this berth, which Call would hand over (not their berth's last). */
function callable(sim: Sim): Crane[] {
  const b = sim.cur, out: Crane[] = [];
  const w = sim.berths[b - 1], e = sim.berths[b + 1];
  if (w && w.cranes.length > 1) out.push(w.cranes[w.cranes.length - 1]);
  if (e && e.cranes.length > 1) out.push(e.cranes[0]);
  return out.filter((c) => !(c.handTo !== undefined && c.handTo >= 0));
}

/** BACKLOG #79: a neighbouring berth's end crane, as it stands with this berth. */
export interface Incoming { cr: Crane; state: 'idle' | 'free' | 'coming'; planned: number[]; free: number }
export function incoming(sim: Sim): Incoming[] {
  const b = sim.cur, out: Incoming[] = [];
  for (const n of [sim.berths[b - 1], sim.berths[b + 1]]) {
    if (!n) continue;
    const cr = n.id < b ? n.cranes[n.cranes.length - 1] : n.cranes[0];
    if (!cr) continue;
    const coming = cr.handTo === b, pend = sim.pendingHands.some((h) => h.crane === cr.id && h.to === b && h.free);
    if (!coming && !pend && (n.cranes.length < 2 || (cr.handTo !== undefined && cr.handTo >= 0))) continue;
    const state = coming ? 'coming' : pend ? 'free' : 'idle';
    out.push({ cr, state, planned: cr.planTo === b ? cr.planned ?? [] : [], free: incomingFree(sim, cr, state === 'coming') });
  }
  return out;
}
/** BACKLOG #79: can bay `pos` be planned for incoming crane `crane` (it's still untouched here)? */
export function canPlanFor(sim: Sim, crane: number, pos: number): boolean {
  if (!incoming(sim).some((i) => i.cr.id === crane)) return false;
  const own = sim.quayCranes.find((c) => sim.cranePositions(c, c.seqIdx).includes(pos));
  return !!own && sim.movable(own, pos);
}
/** BACKLOG #79: the plan for incoming crane `crane` with `pos` put at `at` (moved there if already in it). */
export function planWith(sim: Sim, crane: number, pos: number, at?: number): number[] {
  const i = incoming(sim).find((x) => x.cr.id === crane);
  const pl = (i?.planned ?? []).filter((p) => p !== pos);
  pl.splice(Math.max(0, Math.min(at ?? pl.length, pl.length)), 0, pos);
  return pl;
}

/**
 * BACKLOG #73 (owner): the next ship due at this berth (sim.cur), for the lanes of a berth the computer runs: her
 * arrival as announced (ETA; never the true time, which the player can't know), or, at anchor, "after the last box";
 * and her window's end. Null when none is due.
 */
export function nextShip(sim: Sim): { name: string; at: number; anchored: boolean; sail: number } | null {
  const a = sim.anchorage.find((x) => (x.visit.berth ?? 0) === sim.cur);
  if (a) {
    const last = lastBox(plansNow(sim));
    return { name: a.visit.name, at: Number.isFinite(last) ? Math.max(sim.t, last) : sim.t, anchored: true, sail: a.visit.sailBy * 60 };
  }
  const e = sim.expected.find((x) => (x.visit.berth ?? 0) === sim.cur);
  return e ? { name: e.visit.name, at: e.visit.eta * 60, anchored: false, sail: e.visit.sailBy * 60 } : null;
}
const shipNm = (n: string) => n.replace(/^MV /, '');


export function lanesHtml(sim: Sim, ui: LaneUi): string {
  const call = sim.calls[sim.activeCall];
  if (!call) return '';
  const plans = plansNow(sim), last = lastBox(plans);
  // Read-only: the Watch view, and test runs (owner, 2026-12-21: what the checks run, to watch, not to play).
  const ro = !!ui.watch || sim.scenario.group === 'test';
  const mine = sim.splitOverride;
  const fold = ui.watch ? '' : `<button class="lfold" data-action="quay.lanes" aria-label="${ui.open ? 'Fold' : 'Show'} the crane lanes" title="${ui.open ? 'Fold' : 'Show'} the crane lanes">${ui.open ? '▴' : '▾'}</button>`;
  const who = mine
    ? `<span class="who mine" title="You moved a bay: the supervisor suggests on the radio instead of moving bays">Your split</span>${ro || sim.playerSplit ? '' : '<button class="small" data-action="quay.handBack" title="The berth supervisor takes the split back (and re-splits if that is quicker)">Hand back</button>'}`
    : !sim.supervisor ? '<span class="who" title="Dev: the berth supervisor is off; the ship is split evenly by moves (step A)">Even split</span>'
    : `<span class="who" title="The berth supervisor splits the ship between the cranes and re-splits when a crane breaks down, comes back or joins">Supervisor's split</span>`;
  const lv = slackLevel(last, call.deadline);
  const tm = ro || call.status !== 'working' || sim.cranes.length < 2 ? '' : `<button class="small tmode" data-action="quay.tractorMode:${sim.tractorMode === 'pooled' ? 'fixed' : 'pooled'}" title="${sim.tractorMode === 'pooled' ? 'Pooled: any tractor serves any crane (the long crane, or the one you feed first, gets a bigger share). Tap for fixed tractors per crane.' : 'Fixed: each crane has its own tractors (− / + on its lane). Tap for pooled tractors.'}">${term('Pooled', `tractors ${sim.tractorMode}`)}</button>`;
  let h = `<h3 class="lnh">${ui.title ?? term('CraneSplit', 'Crane lanes')} ${who}<span class="grow"></span>${tm}${fold}</h3>`;
  const sv0 = shiftView(sim, plans);
  h += `<div class="lsum lv-${lv}"><span>${lastBoxText(sim, last, plans)}</span>%%SHIFT%%<span class="lab" title="Gang-hours paid so far for this ship: every gang ordered (a whole 8 h shift each) plus overtime at ×1.5. Costs so far: £${Math.round(costTotal(sim.ledger)).toLocaleString('en-GB')} (placeholder rates).">${term('GangHour', 'labour')} ${Math.round(labourPaid(sim.kpi))} gang-h</span><span class="rf" title="The planner re-forecasts every 10 minutes, and when a crane breaks down, is repaired or joins. In between, bays only move as work gets done.">re-forecast ${hhmm(sim.planTimesAt)}</span></div>`;
  if (!ui.open && !ui.watch) {
    // Folded (the phone's default): the next berth's end crane still shows, so a call-over is one tap away.
    const co = ro || call.status !== 'working' ? [] : callable(sim);
    for (const cr of co) h += `<div class="lsum lco"><span>${cr.name} is at ${sim.berths[cr.berth].name.toLowerCase()}</span><button class="small" data-action="quay.callCrane:${cr.id}" title="Ask for ${cr.name} from ${sim.berths[cr.berth].name.toLowerCase()}: it finishes the bay in hand there, its other bays go to its mates (that ship slows down), then it booms up and comes to you with its gang.">Call ${cr.name} over</button></div>`;
    return h.replace('%%SHIFT%%', shiftText(sim, sv0));
  }

  // What-if (dragging over a lane that takes the bay, or a bay selected with one place to go).
  // BACKLOG #79: with bays planned for a crane of the next berth (or one being dragged to it), the lanes show the
  // what-if of it coming over and taking them.
  const incs = ro || call.status !== 'working' ? [] : incoming(sim);
  const inc = incs.find((i) => ui.drag?.to === i.cr.id) ?? incs.find((i) => i.planned.length);
  const incPlan = inc ? (ui.drag?.to === inc.cr.id ? planWith(sim, inc.cr.id, ui.drag.pos, ui.drag.at) : inc.planned) : [];
  const pv = inc && (incPlan.length || ui.drag) ? plansIncoming(sim, inc.cr, incPlan, inc.free, ui.drag && ui.drag.to !== inc.cr.id ? ui.drag : null) : ui.drag ? cranePlans(sim, ui.drag) : null;
  const shown = pv ?? plans;
  const pvLast = pv ? lastBox(pv) : last;
  const sv = pv ? shiftView(sim, pv) : sv0;
  h = h.replace('%%SHIFT%%', shiftText(sim, sv, pv ? sv0 : null));
  // The axis: the fixed window (half an hour back, 5½ h ahead), or the one shared with the strips shown beside it.
  const { T0, T1 } = ui.frame ?? stripFrame(sim.t - 1800);
  if (!ro) drawn.set(sim.cur, { T0, T1 });
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - T0) / (T1 - T0)) * 100));
  // The window line only where it falls on the strip (past the right edge it would sit falsely at the edge).
  const dlIn = call.deadline > 0 && call.deadline >= T0 && call.deadline <= T1;
  const step = T1 - T0 > 7 * 3600 ? 7200 : 3600;
  h += '<div class="laxis">';
  const shs = shiftChanges(T0, T1);
  const near = (t: number, u: number, f: number) => Math.abs(t - u) <= f * (T1 - T0);
  const nx = ui.watch ? nextShip(sim) : null;
  const nxIn = !!nx && nx.at >= T0 && nx.at <= T1, nxWin = !!nx && nx.sail > T0 && nx.sail <= T1;
  // Her label hangs off one side of her line (the right, or the left near the end), and clears the labels there.
  const nxLeft = !!nx && pct(nx.at) > 62;
  const byNx = (t: number) => !!nx && nxIn && (nxLeft ? t <= nx.at + 0.03 * (T1 - T0) && t >= nx.at - 0.34 * (T1 - T0) : t >= nx.at - 0.03 * (T1 - T0) && t <= nx.at + 0.34 * (T1 - T0));
  for (let t = Math.ceil((T0 + 0.04 * (T1 - T0)) / step) * step; t < T1 - 0.04 * (T1 - T0); t += step) if ((call.deadline < 0 || !near(t, call.deadline, 0.11)) && !shs.some((u) => near(t, u, 0.09)) && !byNx(t)) h += `<span style="left:${pct(t)}%">${hhmm(t)}</span>`;
  // A berth the computer runs: her next ship's arrival and window, when they fall on this time line (#73). Her
  // arrival label wins over a shift or window label at the same place (their lines still show).
  // A shift change close to the window: both labels show, each hanging off the far side of its own line (owner,
  // 2026-12-28: the shift line had no label when it fell next to "by 03:40").
  const dlNear = (u: number) => call.deadline > 0 && near(u, call.deadline, 0.12);
  for (const u of shs) if (!byNx(u)) h += `<span class="sh${dlNear(u) ? (u > call.deadline ? ' ar' : ' al') : ''}" style="left:${pct(u)}%" title="">${term('Shift', `shift ${hhmm(u)}`)}</span>`;
  const dlSide = shs.filter((u) => !byNx(u) && dlNear(u)).map((u) => (u > call.deadline ? ' al' : ' ar'))[0] ?? '';
  if (dlIn && !byNx(call.deadline)) h += `<span class="dl${dlSide}" style="left:${pct(call.deadline)}%" title="">${term('BerthWindow', `by ${hhmm(call.deadline)}`)}</span>`;
  if (nx && nxIn) h += `<span class="arr${nxLeft ? ' al' : ' ar'}" style="left:${pct(nx.at)}%" title="${nx.anchored ? `${nx.name} is at anchor, waiting for this berth: she comes in once the last box is off` : `${nx.name} is due at this berth: ETA ${hhmm(nx.at)} (as announced; ships can be early or late)`}">${nx.anchored ? '⚓ ' : ''}${shipNm(nx.name)} ${nx.anchored ? 'next' : `due ${hhmm(nx.at)}`}</span>`;
  if (nx && nxWin && !(nxIn && byNx(nx.sail)) && !(call.deadline > 0 && near(nx.sail, call.deadline, 0.12))) h += `<span class="arr" style="left:${pct(nx.sail)}%" title="${nx.name}'s window ends ${hhmm(nx.sail)}">her window ${hhmm(nx.sail)}</span>`;
  h += '</div>';

  const selT = ui.sel !== null ? targets(sim, ui.sel) : [];
  for (const cr of sim.quayCranes) {
    const p = shown[cr.id];
    if (!cr.active && cr.joinAt < 0 && !p.chips.length) {
      // Parked (not on this ship, or released): one line, with Call (step C, C1).
      if (!ro && call.status === 'working') h += `<div class="lane parked" style="--c:${CRANE_TINT[cr.id % CRANE_TINT.length]}"><div class="lhd"><b class="nm">${cr.name}</b><span class="st">${term('Gang', 'parked, no gang')}</span>${craneControls(sim, cr, p)}</div></div>`;
      continue;
    }
    const st = craneStatus(sim, cr);
    const down = cr.downUntil >= 0 && sim.t < cr.downUntil;
    const done = !p.chips.length ? (cr.active ? 'no bays left' : '') : `done ~${hhmm(p.end)}${Number.isFinite(p.end) ? laterMark(sim, p) : ''}`;
    const d = pv && Number.isFinite(plans[cr.id].end) && Number.isFinite(p.end) ? mins(p.end - plans[cr.id].end) : 0;
    const isLong = Number.isFinite(p.end) && p.end === lastBox(shown) && shown.filter((q) => q.chips.length).length > 1;
    const gang = sv && !sv.past ? (sv.over.includes(cr.id) ? 'over' : sv.maybe.includes(cr.id) ? 'maybe' : '') : '';
    const gtag = gang ? `<b class="og ${gang}" title="Still working after the ${hhmm(sv!.at)} shift change${gang === 'maybe' ? ' (within the forecast\'s ±)' : ''}: needs a gang from the next shift">${gang === 'maybe' ? 'maybe ' : ''}+1 gang</b> ` : '';
    const drop = ui.drag?.to === cr.id || (ui.sel !== null && selT.includes(cr.id));
    h += `<div class="lane${drop ? ' drop' : ''}" style="--c:${CRANE_TINT[cr.id % CRANE_TINT.length]}">`;
    h += `<div class="lhd"><b class="nm">${cr.name}</b><span class="st" style="color:${st.color}">${st.text}</span><span class="fc${isLong ? ' long' : ''}" title="${isLong ? 'Long crane: it finishes last, so it sets the last box' : 'Forecast finish of its bays'}">${gtag}${isLong ? `<b class="lg">${term('LongCrane', 'long')}</b> ` : ''}${done}${d ? ` <b class="dd">${signed(d)} min</b>` : ''}</span>${ro ? '' : craneControls(sim, cr, p)}</div>`;
    h += `<div class="track" data-crane="${cr.id}"${ui.sel !== null && selT.includes(cr.id) ? ` data-action="quay.moveBay:${cr.id}" title="Move bay ${posLabel(call, ui.sel)} to ${cr.name}"` : ''}>`;
    let right = 0;
    // Bays this crane has finished (owner: draw them faded in the half hour before now). View-only, from WI tDone.
    for (const g of doneRuns(sim, cr.id, p.chips[0]?.pos)) {
      if (g.end <= T0) continue;
      const l = pct(g.start), r = Math.max(l + 0.8, pct(g.end));
      // The bay it is still working: the faded part is its finished boxes, labelled once on the live chip.
      // (Unless the live chip is too short for its label: then the faded part carries it.)
      const c0 = p.chips[0], cont = g.end === sim.t && !!c0 && pct(c0.end) - pct(c0.start) >= 7;
      h += `<div class="chip done${r - l < 7 || cont ? ' tiny' : ''}${g.end === sim.t ? ' cont' : ''}" style="left:${l}%;width:${r - l}%" title="Bay ${g.label} · ${g.moves} move${g.moves === 1 ? '' : 's'} done · ${hhmm(g.start)}–${hhmm(g.lastBox)}"><b>${g.label}</b><small>${g.moves}</small></div>`;
    }
    if (down || (!cr.active && cr.joinAt >= 0)) {
      const l = pct(sim.t), r = Math.max(l + 4, pct(p.avail));
      const est = Math.max(5, Math.round((cr.downGuess - sim.t) / 300) * 5);
      const lab = down ? `being fixed · engineer ~${est} min` : sim.maint?.crane === cr.id ? `maintenance till ~${hhmm(cr.joinAt)}` : `joins ${hhmm(cr.joinAt)}`;
      // The strip may be short: the longest wording that fits (the full one stays in the tooltip).
      const w = r - l;
      const shown = !down ? (w >= 9 ? lab : hhmm(cr.joinAt)) : w >= 30 ? lab : w >= 14 ? `fixing ~${est} min` : w >= 7 ? `~${est}m` : '';
      h += `<div class="band${down ? ' bad' : ''}" style="left:${l}%;width:${w}%" title="${cr.name}: ${lab}"><span>${shown}</span></div>`;
      right = r;
    }
    // Waits for a neighbour to clear the rail (cranes keep 20 m apart): the cost of bays next to each other.
    for (const w of p.waits) {
      const l = pct(w.start), r = pct(w.end);
      if (r - l < 0.5) continue;
      const nm = sim.cranes[w.by]?.name ?? '';
      h += `<div class="band wt" style="left:${l}%;width:${r - l}%" title="${cr.name} waits ~${mins(w.end - w.start)} min for ${nm} to clear the rail (cranes keep ${CRANE_GAP} m apart)"><span>${r - l >= 9 ? `waits ${nm}` : ''}</span></div>`;
    }
    // A bay the lashers hold (QUAY_EVENTS_PLAN §1): the crane stands by till their guess.
    for (const hd of p.holds ?? []) {
      const l = pct(hd.start), r = pct(hd.end);
      if (r - l < 0.5) continue;
      h += `<div class="band lash" style="left:${l}%;width:${r - l}%" title="${cr.name} stands by at ${posLabel(call, hd.pos)} ~${mins(hd.end - hd.start)} min: the lashers are replacing damaged gear (their guess, till ~${hhmm(hd.end)})"><span>${r - l >= 12 ? 'held: lashing' : r - l >= 5 ? 'held' : ''}</span></div>`;
    }
    // Loads waiting on the yard feed (BACKLOG #37): their boxes all come from one zone, at its reach stacker's pace.
    for (const f of p.feed) {
      const l = pct(f.start), r = pct(f.end);
      if (r - l < 0.5) continue;
      h += `<div class="band wt" style="left:${l}%;width:${r - l}%" title="${cr.name}'s loads wait ~${mins(f.end - f.start)} min for the yard: their boxes come from RS${f.zone + 1}'s zone, one transfer point, about one box every ${Math.round(sim.planTimes.feed / 60 * 10) / 10} min"><span>${r - l >= 9 ? `yard RS${f.zone + 1}` : ''}</span></div>`;
    }
    // A load whose box isn't in the yard yet (R2): no time can be given for it, so a mark, not a band of made-up length.
    if (p.short && cr.active) {
      const why = `${boxGap(cr.name, p.short.load, posLabel(call, p.short.pos))} The forecast assumes it is here in time, so ${cr.name} may finish later.`;
      h += `<div class="band nb" style="left:${Math.min(pct(p.short.at), 90)}%" title="${why}"><span>box?</span></div>`;
    }
    p.chips.forEach((c, k) => {
      // True times (owner: a 1-box bay drawn 12% wide looked like 20 min and pushed the next bay late). A sliver too
      // narrow for its label hides it; the tooltip and tap still say which bay.
      // Never left of the now line (owner: the live bay leaked past it): what's before now is drawn faded as done.
      const l = Math.max(pct(c.start), pct(sim.t), right), r = Math.max(pct(c.end), l + 0.8);
      right = r;
      const tiny = r - l < 7 ? ' tiny' : '';
      // A crane not here yet: the bays the supervisor will give it when it joins (still its neighbours' until then).
      // (BACKLOG #85: bays you gave it while its gang is on the way are its own, and can be dragged.)
      const planned = !cr.active && !sim.cranePositions(cr, cr.seqIdx).includes(c.pos);
      const tg = planned || ro ? [] : targets(sim, c.pos);
      const dr = !planned && !ro && (tg.length > 0 || draggable(sim, c.pos));
      const moved = ui.drag?.pos === c.pos;
      const cur = k === 0 && cr.wi >= 0 && !down;
      // Locked in (owner, 2026-12-22): its boxes are on the way (or the crane is on it), so it stays where it is.
      const lk = !dr && !ro;
      // A restow still to finish on this bay (owner #67): an amber stripe, and the tooltip says so.
      const rsw = sim.restow?.revealed && sim.restow.pos === c.pos ? sim.restow.wis.filter((w) => sim.wis[w].status !== 'DONE').length : 0;
      const tip = `Bay ${c.label} · ${c.moves} move${c.moves === 1 ? '' : 's'}${rsw ? ` (incl. ${rsw} restow move${rsw === 1 ? '' : 's'}: Brennmark boxes off to the quay and back)` : ''} · ~${hhmm(c.start)}–${hhmm(c.end)}${dr ? ` · drag along ${cr.name}'s lane to reorder${tg.length ? `, or to ${tg.map((t) => sim.cranes[t].name).join(' or ')}` : ''}` : lk ? ` · locked in: ${cur ? `${cr.name} is working it` : 'its boxes are already on the way'}, so it stays where it is` : ''}`;
      if (planned) { h += `<div class="chip plan${tiny}" style="left:${l}%;width:${r - l}%" title="Bay ${c.label}: ${cr.name} takes it when it joins (the supervisor's plan) · ~${hhmm(c.start)}–${hhmm(c.end)}"><b>${c.label}</b><small>${c.moves}</small></div>`; return; }
      h += `<div class="chip${tiny}${dr ? ' mv' : ''}${lk ? ' lk' : ''}${cur ? ' cur' : ''}${rsw ? ' rst' : ''}${ui.sel === c.pos ? ' sel' : ''}${moved ? ' pv' : ''}" data-pos="${c.pos}"${ro ? '' : ` data-action="quay.selectBay:${c.pos}" role="button"`} style="left:${l}%;width:${r - l}%" title="${tip}">${dr ? '<i class="grip" aria-hidden="true">⠿</i>' : lk && !tiny ? '<i class="lock" aria-hidden="true"></i>' : ''}<b>${c.label}</b><small>${c.moves}</small></div>`;
    });
    for (const u of shs) h += `<i class="vl sh" style="left:${pct(u)}%"></i>`;
    if (dlIn) h += `<i class="vl dl" style="left:${pct(call.deadline)}%"></i>`;
    if (nx && nxIn) h += `<i class="vl arr" style="left:${pct(nx.at)}%"></i>`;
    if (nx && nxWin) h += `<i class="vl arrw" style="left:${pct(nx.sail)}%"></i>`;
    if (Number.isFinite(pvLast) && pvLast <= T1) h += `<i class="vl lb lv-${slackLevel(pvLast, call.deadline)}" style="left:${pct(pvLast)}%"></i>`;
    // Its work runs past the strip's right edge: say till when, at the edge (the strip doesn't rescale).
    if (Number.isFinite(p.end) && p.end > T1 && p.chips.length) h += `<span class="ovf" title="${cr.name}'s bays run past this strip: done ~${hhmm(p.end)}">→ ${hhmm(p.end)}</span>`;
    h += `<i class="vl now" style="left:${pct(sim.t)}%"></i></div></div>`;
  }
  // A neighbouring berth's end crane, to call over (D3 hand-over; BACKLOG #79: plan its bays first, call it now or
  // when it's free there). Its lane: hatched till it could be here, then the bays planned for it.
  for (const i of incs) {
    const cr = i.cr, nb = sim.berths[cr.berth], nbn = nb.name.toLowerCase();
    const theirs = sim.calls[nb.call];
    const nx2 = sim.inBerth(cr.berth, () => nextShip(sim));
    const nbTxt = nx2 ? ` · next: ${shipNm(nx2.name)} ${nx2.anchored ? 'at anchor' : `due ${hhmm(nx2.at)}`}, window ${hhmm(nx2.sail)}` : '';
    const planNow = inc === i ? incPlan : i.planned;
    const here = incomingAt(sim, cr, i.state === 'coming', planNow[0]);
    // What calling it now costs its berth, and what it gains you (with your plan, or the bays as they stand).
    const theirCost = i.state === 'coming' || !theirs || theirs.status !== 'working' ? 0 : sim.inBerth(cr.berth, () => {
      const a = lastBox(sim.forecastNow()), b = cranePlansHanded(sim, cr);
      return b && Number.isFinite(a) && Number.isFinite(lastBox(b)) ? Math.max(0, lastBox(b) - a) : 0;
    });
    const gain = (now: boolean) => (planNow.length ? last - lastBox(plansIncoming(sim, cr, planNow, incomingFree(sim, cr, now))) : 0);
    const gTxt = (g: number) => (planNow.length ? (g >= 60 ? `your last box ${mins(g)} min sooner` : g <= -60 ? `your last box ${mins(-g)} min later` : 'your last box about the same') : 'plan its bays first to see what it gains you');
    const st = i.state === 'coming' ? `on its way: finishing its bay in hand at ${nbn}, with you ~${hhmm(here)}`
      : i.state === 'free' ? `comes when free at ${nbn} (~${hhmm(i.free)}), with you ~${hhmm(here)}`
      : `at ${nbn}${theirs && theirs.status === 'working' ? `, on the ${theirs.name}` : ''} · free ~${hhmm(i.free)}, with you ~${hhmm(here)}${nbTxt}`;
    const bNow = `<button class="small" data-action="quay.callCrane:${cr.id}" title="${cr.name} finishes the bay in hand at ${nbn}, its other bays there go to its mates, then it comes over (~${hhmm(incomingAt(sim, cr, true, planNow[0]))}). ${nb.name}: ${theirCost >= 60 ? `last box ~${mins(theirCost)} min later` : 'no later'}. You: ${gTxt(gain(true))}.">Call now${theirCost >= 60 ? ` <small>${nb.name.replace('Berth ', 'B')} +${mins(theirCost)}m</small>` : ''}</button>`;
    const bFree = `<button class="small" data-action="quay.callFree:${cr.id}" title="${cr.name} finishes all its bays at ${nbn} first (~${hhmm(i.free)}), so that ship loses nothing, then comes over (~${hhmm(incomingAt(sim, cr, false, planNow[0]))}). You: ${gTxt(gain(false))}.">Call when free</button>`;
    const bCancel = `<button class="small" data-action="quay.cancelCall:${cr.id}" title="Take the call back: ${cr.name} stays at ${nbn}">Cancel</button>`;
    const btns = i.state === 'idle' ? bFree + bNow : i.state === 'free' ? bNow + bCancel : '';
    h += `<div class="lane other inc${i.state === 'idle' ? '' : ' called'}" style="--c:${CRANE_TINT[cr.id % CRANE_TINT.length]}"><div class="lhd"><b class="nm">${cr.name}</b><span class="st">${st}</span><span class="lct">${btns}</span></div>`;
    h += `<div class="track" data-crane="${cr.id}">`;
    const p = (pv ?? plans)[cr.id];
    const startAt = pv && planNow.length ? p.avail : i.free + 5 * 60;
    const bl = pct(sim.t), br = Math.max(bl + 4, pct(startAt));
    h += `<div class="band away" style="left:${bl}%;width:${br - bl}%" title="${cr.name} is at ${nbn} until ~${hhmm(i.free)}${i.state === 'idle' ? ' (if called when free)' : ''}, then booms up and comes over"><span>${br - bl >= 16 ? `at ${nbn}` : br - bl >= 8 ? nb.name.replace('Berth ', 'B') : ''}</span></div>`;
    if (pv && planNow.length) for (const c of p.chips) {
      const l = Math.max(pct(c.start), br), r = Math.max(pct(c.end), l + 0.8);
      const tiny = r - l < 7 ? ' tiny' : '';
      h += `<div class="chip inc mv${tiny}${ui.drag?.pos === c.pos ? ' pv' : ''}" data-pos="${c.pos}" style="left:${l}%;width:${r - l}%" title="Bay ${c.label} · ${c.moves} moves · planned for ${cr.name} once it comes (~${hhmm(c.start)}–${hhmm(c.end)}) · drag along to reorder, or back to a crane here"><i class="grip" aria-hidden="true"></i><b>${c.label}</b><small>${c.moves}</small></div>`;
    }
    else h += `<span class="inchint" style="left:${Math.min(br + 1, 60)}%">drag bays here to plan ${cr.name}'s work</span>`;
    for (const u of shs) h += `<i class="vl sh" style="left:${pct(u)}%"></i>`;
    if (dlIn) h += `<i class="vl dl" style="left:${pct(call.deadline)}%"></i>`;
    h += `<i class="vl now" style="left:${pct(sim.t)}%"></i></div></div>`;
  }

  // Selected bay: where it can go, with the what-if for each (tap-then-tap; also works with a keyboard).
  if (ui.sel !== null) {
    const owner = sim.quayCranes.find((c) => sim.cranePositions(c, c.seqIdx).includes(ui.sel!));
    const lab = posLabel(call, ui.sel);
    if (!owner) h += `<div class="lsel">Bay ${lab} is done.</div>`;
    else if (!selT.length && sim.canMovePos(ui.sel, owner.id, 0) !== null && !(incs.length && sim.movable(owner, ui.sel))) {
      const why = sim.quayCranes.filter((k) => k !== owner).map((k) => sim.canMovePos(ui.sel!, k.id)).filter(Boolean)[0] ?? sim.canMovePos(ui.sel, owner.id, 0) ?? 'no other crane';
      h += `<div class="lsel">Bay ${lab} (${owner.name}) stays: ${why}.</div>`;
    } else {
      // Next in its own crane's order (the first bay it hasn't started), then each other crane.
      const nextOwn = sim.canMovePos(ui.sel, owner.id, 0) === null && sim.cranePositions(owner, owner.seqIdx).indexOf(ui.sel) > 0 ? (() => {
        const f = lastBox(cranePlans(sim, { pos: ui.sel!, to: owner.id, at: 0 }));
        const d = Number.isFinite(f) && Number.isFinite(last) ? mins(f - last) : 0;
        return `<button data-action="quay.nextBay:${owner.id}" class="${d < 0 ? 'gain' : d > 0 ? 'loss' : ''}">${owner.name} next: last box ~${Number.isFinite(f) ? hhmm(f) : '–'} (${signed(d)} min)</button>`;
      })() : '';
      const btns = nextOwn + selT.map((k) => {
        const f = lastBox(cranePlans(sim, { pos: ui.sel!, to: k }));
        const d = Number.isFinite(f) && Number.isFinite(last) ? mins(f - last) : 0;
        return `<button data-action="quay.moveBay:${k}" class="${d < 0 ? 'gain' : d > 0 ? 'loss' : ''}">To ${sim.cranes[k].name}: last box ~${Number.isFinite(f) ? hhmm(f) : '–'} (${signed(d)} min)</button>`;
      }).join('') + incs.filter((i) => !i.planned.includes(ui.sel!) && sim.movable(owner, ui.sel!)).map((i) => {
        // BACKLOG #79 (tap-then-tap): plan it for a crane of the next berth.
        const f = lastBox(plansIncoming(sim, i.cr, [...i.planned, ui.sel!], i.free));
        const d = Number.isFinite(f) && Number.isFinite(last) ? mins(f - last) : 0;
        return `<button data-action="quay.moveBay:${i.cr.id}" class="${d < 0 ? 'gain' : d > 0 ? 'loss' : ''}">Plan for ${i.cr.name} (comes ~${hhmm(incomingAt(sim, i.cr, i.state === 'coming', ui.sel!))}): last box ~${Number.isFinite(f) ? hhmm(f) : '–'} (${signed(d)} min)</button>`;
      }).join('');
      h += `<div class="lsel">Bay ${lab} (${owner.name}) ${btns}<button data-action="quay.selectBay:${ui.sel}" class="small">Cancel</button></div>`;
    }
  } else if (pv && ui.drag) {
    const d = Number.isFinite(pvLast) && Number.isFinite(last) ? mins(pvLast - last) : 0;
    h += `<div class="lsel">Drop here: last box ~${hhmm(pvLast)} (${signed(d)} min)</div>`;
  } else if (pv && inc) {
    // BACKLOG #79: the lanes show the bays planned for the incoming crane; the line above stays the plan as it stands.
    const d = Number.isFinite(pvLast) && Number.isFinite(last) ? mins(pvLast - last) : 0;
    h += `<div class="lsel">With ${inc.cr.name}${inc.state === 'idle' ? ' called when free' : ''} and the bays planned for it: last box ~${Number.isFinite(pvLast) ? hhmm(pvLast) : '–'} (${signed(d)} min)${inc.state === 'idle' ? ', not called yet' : ''}. <button class="small" data-action="quay.clearPlan:${inc.cr.id}" title="Take the bays back off ${inc.cr.name}'s plan">Clear plan</button></div>`;
  } else {
    const any = !ro && shown.some((p) => p.chips.some((c) => draggable(sim, c.pos)));
    h += `<div class="lhint"><span>${any ? '<b class="grip">⠿</b> drag a bay along its lane or to another crane (or tap it). Tap any bay to see why it stays; solid bays are locked in.' : ro ? (ui.watch ? '' : 'Test run: read-only. Play this ship in a Sandbox scenario.') : 'Tap a bay to see why it stays.'}</span>Lines: <i class="k now"></i>now <i class="k lb"></i>last box${call.deadline > 0 ? ' <i class="k dl"></i>window' : ''}${shs.length ? ' <i class="k sh"></i>shift change' : ''}${nx && (nxIn || nxWin) ? ' <i class="k arr"></i>next ship' : ''}</div>`;
  }
  return h;
}

/**
 * A crane's finished work on the active ship, position by position, in the order it did it. Each run starts where the
 * one before ended (so the gantry counts in the bay, as on forecast chips); the run it is still working reaches now.
 */
function doneRuns(sim: Sim, crane: number, working?: number): { pos: number; label: string; start: number; end: number; lastBox: number; moves: number }[] {
  const call = sim.calls[sim.activeCall];
  if (!call) return [];
  const wis = sim.wis.filter((w) => w.call === sim.activeCall && w.crane === crane && w.status === 'DONE' && w.tDone >= 0).sort((a, b) => a.tDone - b.tDone);
  const out: { pos: number; label: string; start: number; end: number; lastBox: number; moves: number }[] = [];
  for (const w of wis) {
    const pos = call.bays[w.bay].pos, mv = w.kind === 'DSCH' || w.kind === 'LOAD' ? 1 : 0;
    const g = out[out.length - 1];
    if (g && g.pos === pos) { g.end = g.lastBox = w.tDone; g.moves += mv; continue; }
    out.push({ pos, label: posLabel(call, pos), start: g ? g.end : w.tDone, end: w.tDone, lastBox: w.tDone, moves: mv });
  }
  const last = out[out.length - 1];
  if (last && last.pos === working) last.end = sim.t;
  return out;
}
