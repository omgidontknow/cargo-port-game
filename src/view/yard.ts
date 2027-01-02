/** The yard operator's console (reach stacker): jobs, the block plan, the queue, causal traces. */
import { YARD_QUEUE_CAP, type Sim, type RsOrder, type Spot, type RS } from '../sim/sim';
import type { YardTrace } from '../sim/types';
import { slotHint } from '../sim/stint';
import { buriedDue, dueOut, nextLoads, SOON_LOADS } from '../sim/due';
import { formatContainerNumber as fmt } from '../sim/iso6346';
import type { Highlights } from './world';
import { term, mins, hhmm, plainLine } from './fmt';
import { CRANE_TINT } from './cranes';
// =====================================================================================================
// Yard operator console (reach stacker)
// =====================================================================================================
/** slots: show good/risky stacks for the box in hand (INVENTED aid). focus: a stack picked from a causal trace. */
export interface YardUi { /** #88: the machine being given orders, in a shared zone (Act I · 3b) */ rs?: number; job: number | null; src: Spot | null; plain: boolean; slots: boolean; focus: Spot | null; /** queued order picked to show on the plan (followed while it moves up the queue and runs) */ qsel?: RsOrder | null; /** game paused (said in the Now card) */ paused?: boolean; /** #87: an order being dragged: from machine `rs`'s queue place `i`, to `at` in `to`'s (before the drop; `err` = why not) */ drag?: { rs: number; i: number; to: number; at: number; err: string | null } | null }

/** One causal trace in words (pillars §6): the wait, the buried box, and who buried it. */
export function traceText(tr: YardTrace, shiftStart = 0): string {
  const n = tr.digs.length;
  const yours = (d: YardTrace['digs'][number]) => d.by === 'you' && d.t >= shiftStart;
  const before = (d: YardTrace['digs'][number]) => !yours(d) && (d.by === 'before' || d.t < shiftStart);
  let why: string;
  if (n === 1) {
    const d = tr.digs[0];
    why = yours(d) ? `you put ${fmt(d.box)} on it at ${hhmm(d.t)}` : before(d) ? `${fmt(d.box)} was already on it when your shift began` : `${d.by} put ${fmt(d.box)} on it at ${hhmm(d.t)}`;
  } else {
    const mine = tr.digs.filter(yours), old = tr.digs.filter(before).length, other = n - mine.length - old;
    const parts: string[] = [];
    if (mine.length) parts.push(`you put ${mine.length} there (first at ${hhmm(Math.min(...mine.map((d) => d.t)))})`);
    if (old) parts.push(`${old} ${old === 1 ? 'was' : 'were'} already there when your shift began`);
    if (other) parts.push(`${other} put there by ${[...new Set(tr.digs.filter((d) => !yours(d) && !before(d)).map((d) => d.by))].join(', ')}`);
    why = parts.join('; ');
  }
  return `<b>${tr.client}</b>${tr.forCrane ? ` (loading ${tr.crane ?? 'STS1'})` : ''} waited ${mins(tr.wait)} at ${tr.tp} ← ${fmt(tr.box)} was under ${n} box${n > 1 ? 'es' : ''} ← ${why}`;
}

interface Job { stand: number; name: string; vehicle: string; kind: 'drop' | 'collect'; box: string; ready: boolean; since: number; truck: boolean }

export function yardJobs(sim: Sim, rsId: number, zones: number[] = [sim.rs[rsId].zone]): Job[] {
  const out: Job[] = [];
  for (const st of sim.layout.net.stands) {
    if (st.kind !== 'yard' || !zones.includes(st.zone ?? -1)) continue;
    const c = sim.clientAt(st.id);
    if (!c) continue;
    const drop = sim.clientDrop(c), want = sim.clientWants(c);
    const ready = sim.clientReady(c);
    const since = c.kind === 'tractor' ? c.t.legSince : c.k.tTP;
    if (drop) out.push({ stand: st.id, name: st.name, vehicle: sim.clientName(c), kind: 'drop', box: drop, ready, since, truck: c.kind === 'truck' });
    if (want) out.push({ stand: st.id, name: st.name, vehicle: sim.clientName(c), kind: 'collect', box: want, ready, since, truck: c.kind === 'truck' });
  }
  return out.sort((a, b) => Number(b.ready) - Number(a.ready) || a.since - b.since);
}

const spotKey = (s: Spot) => `${s.bay}-${s.row}`;
const posOf = (s: Spot) => `A-${String(s.bay + 1).padStart(2, '0')}-${s.row + 1}`;

const ICON_CRANE = '<svg class="vic" viewBox="0 0 24 16" width="18" height="12" aria-hidden="true"><path d="M8 15V5M15 15V5M6 5h14M1 5h7M2 5v2" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M8 5l4-3.5L15 5" stroke="currentColor" stroke-width="1.4" fill="none"/><rect x="3.2" y="7" width="4" height="2.6" fill="currentColor"/></svg>';
const ICON_ROAD = '<svg class="vic" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M5 1.5L1.5 14.5M11 1.5l3.5 13" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M8 2.5v2M8 7v2.2M8 11.8v2.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

/**
 * #91: who is waiting at a TP, as a lozenge: a terminal tractor shows the crane it feeds (crane icon, that crane's
 * colour, as on the lanes), a road truck its full number plate (road icon, grey). Where space is short (the orders
 * lists) the text ends in '…' (full text on hover).
 */
export function vehicleBadge(sim: Sim, c: NonNullable<ReturnType<Sim['clientAt']>>): string {
  if (c.kind === 'truck') {
    return `<span class="vb trk" title="Road truck ${c.k.plate}, from outside the terminal">${ICON_ROAD}<span class="vt">${c.k.plate}</span></span>`;
  }
  const t = c.t, box = t.load ? sim.containers.get(t.load) : undefined;
  const wi = t.wi >= 0 ? sim.wis[t.wi] : box && box.boundWi >= 0 ? sim.wis[box.boundWi] : undefined;
  const cr = wi ? sim.cranes[wi.crane] : t.fixedTo >= 0 ? sim.cranes[t.fixedTo] : undefined;
  if (!cr) return `<span class="vb" title="Terminal tractor ${t.name}, working the ship">${ICON_CRANE}<span class="vt">${t.name}</span></span>`;
  return `<span class="vb" style="background:${CRANE_TINT[cr.id % CRANE_TINT.length]}" title="Terminal tractor ${t.name}, feeding ${cr.name}">${ICON_CRANE}<span class="vt">${t.name} (${cr.name})</span></span>`;
}

/** Orders lists (owner): a badge shows its full plate or crane when there is room, else only its icon (never a cut word).
 *  Run after each redraw and on resize; it only toggles a class, so it never redraws text. */
export function fitBadges(root: ParentNode): void {
  for (const vb of root.querySelectorAll<HTMLElement>('.qwho .vb')) {
    vb.classList.remove('ico');
    const vt = vb.querySelector<HTMLElement>('.vt');
    if (vt && vt.scrollWidth > vt.clientWidth + 1) vb.classList.add('ico');
  }
}

export function orderText(sim: Sim, o: RsOrder): string {
  if (o.k === 'take') return `${sim.layout.net.stands[o.stand].name} → ${posOf(o.to)}`;
  if (o.k === 'give') return `${posOf(o.from)} → ${sim.layout.net.stands[o.stand].name}`;
  return `rehandle ${posOf(o.from)} → ${posOf(o.to)}`;
}

/** #96: the machines whose orders change this machine's stacks: every machine in its zone (two in a shared zone). */
function zoneRs(sim: Sim, rsId: number): RS[] {
  const r = sim.rs[rsId];
  // 3c (owner, 2027-01-01): driving machines in several zones, the console shows them all. Orders only ever touch
  // their own zone's stacks, so counting every machine's orders per stack is the same as counting the zone's.
  if (wholeBlock(sim)) return [r, ...sim.rs.filter((m) => m !== r)];
  return [r, ...sim.rs.filter((m) => m !== r && m.zone === r.zone)];
}
/** 3c: the player drives every machine and they work different zones, so the console shows the whole block. */
export function wholeBlock(sim: Sim): boolean {
  return !!sim.scenario.stint?.rsAll && sim.rs.some((m) => m.zone !== sim.rs[0].zone);
}
/** The zones the console shows: the machine's own, or (3c) every machine's. */
export function shownZones(sim: Sim, rsId: number): number[] {
  return wholeBlock(sim) ? [...new Set(sim.rs.map((m) => m.zone))].sort((a, b) => a - b) : [sim.rs[rsId].zone];
}
/** The machine that takes orders for a zone: the one picked, if it works there, else the zone's first. */
export function rsForZone(sim: Sim, picked: number, zone: number): number {
  return sim.rs[picked]?.zone === zone ? picked : sim.rs.find((m) => m.zone === zone)?.id ?? picked;
}
/** Height a stack will have once the orders already queued (and the current ones) are done, by every machine in the zone. */
function heightAfterQueue(sim: Sim, rsId: number, s: Spot): number {
  let h = sim.yard.stacks[s.bay][s.row].length;
  for (const r of zoneRs(sim, rsId)) h += queueDelta(r, s);
  return h;
}
function queueDelta(r: RS, s: Spot): number {
  let h = 0;
  const same = (a: Spot) => a.bay === s.bay && a.row === s.row;
  const cur = r.program ? r.current : null;
  if (cur) {
    if ((cur.k === 'give' || cur.k === 'shift') && same(cur.from) && r.phase < 1) h--;
    if ((cur.k === 'take' || cur.k === 'shift') && same(cur.to) && r.phase < 2) h++;
  }
  for (const o of r.orders) {
    if ((o.k === 'give' || o.k === 'shift') && same(o.from)) h--;
    if ((o.k === 'take' || o.k === 'shift') && same(o.to)) h++;
  }
  return h;
}

type Slot = { id: string | null; plan: number; by?: number };
/**
 * The block as it will be once RS's current and queued orders are done: boxes not there yet are "planned"
 * (with the order number that lands them, 0 = the one in progress), and boxes that will be lifted away are listed.
 */
type Move = { id: string | null; from: Spot | null; to: Spot | null; stand: number | null };
function projectQueue(sim: Sim, rsId: number): { st: Map<string, Slot[]>; leave: Map<string, { n: number; by: number }>; moves: Map<string, Move> } {
  const st = new Map<string, Slot[]>();
  const leave = new Map<string, { n: number; by: number }>();
  const moves = new Map<string, Move>();
  // #96: every machine in the zone (yours first), each order numbered in its own machine's queue.
  for (const r of zoneRs(sim, rsId)) projectOne(sim, r, yardJobs(sim, r.id), st, leave, moves);
  return { st, leave, moves };
}
function projectOne(sim: Sim, r: RS, jobs: Job[], st: Map<string, Slot[]>, leave: Map<string, { n: number; by: number }>, moves: Map<string, Move>): void {
  const get = (s: Spot): Slot[] => {
    const k = spotKey(s);
    let a = st.get(k);
    if (!a) { a = sim.yard.stacks[s.bay][s.row].map((id) => ({ id, plan: -1 })); st.set(k, a); }
    return a;
  };
  const apply = (o: RsOrder, n: number, phase: number): void => {
    let moving: Slot | null = null;
    if (phase >= 1) moving = { id: r.load, plan: n, by: r.id };
    else if (o.k === 'take') moving = { id: jobs.find((j) => j.stand === o.stand && j.kind === 'drop')?.box ?? null, plan: n, by: r.id };
    else {
      moving = get(o.from).pop() ?? null;
      if (moving && moving.plan < 0 && moving.id) leave.set(moving.id, { n, by: r.id });
    }
    if (o.k !== 'give' && moving && phase < 2) get(o.to).push({ id: moving.id, plan: n, by: r.id });
    moves.set(`${r.id}:${n}`, { id: moving?.id ?? null, from: o.k === 'take' ? null : o.from, to: o.k === 'give' ? null : o.to, stand: o.k === 'shift' ? null : o.stand });
  };
  if (r.program && r.current) apply(r.current, 0, r.phase);
  r.orders.forEach((o, i) => apply(o, i + 1, 0));
}

/** The machine the player is giving orders to: the stint's, or (#88, a shared zone) the one picked in the console. */
export function yardRs(sim: Sim, ui: YardUi): number {
  const s = sim.scenario.stint, base = s?.rs ?? 0;
  if (!s?.rsAll || ui.rs === undefined) return base;
  return sim.rs[ui.rs] ? ui.rs : base;
}

/** M7 stations view: the console's parts, so the view can place each at its station (same HTML, same actions). */
/** A dig-out job for the stations view: where, how deep, whose truck, and how far the digging has got (one control). */
export interface DigItem { bay: number; row: number; pos: string; above: number; truck: number; imp: boolean; k: string; label: string; st: 'none' | 'now' | 'done' | 'part' | 'warn'; queued: number; left: number; on: boolean }
export interface YardPieces { /** the plan's bays, left to right */ bays: number[]; whole: boolean; digs: DigItem[]; tps: { name: string; stand: number; html: string; busy: boolean }[]; orders: string; plan: string; legend: string; loads: string; dues: string; traces: string; yq: string; slotsBtn: string }

export function yardConsoleHtml(sim: Sim, ui: YardUi, hl: Highlights, watch?: number, pieces?: Partial<YardPieces>): string {
  // Watch view: any reach stacker, read only, and the map's highlights left alone.
  const rsId = watch ?? yardRs(sim, ui);
  if (watch !== undefined) hl = {} as Highlights;
  const r = sim.rs[rsId];
  const whole = watch === undefined && wholeBlock(sim), zonesShown = whole ? shownZones(sim, rsId) : [r.zone];
  const jobs = yardJobs(sim, rsId, zonesShown);
  if (ui.job !== null && !jobs.some((j) => j.stand === ui.job)) ui.job = null;
  const job = jobs.find((j) => j.stand === ui.job) ?? null;
  const wanted = job?.kind === 'collect' ? sim.containers.get(job.box) : undefined;
  const wantedSpot = wanted && wanted.loc.k === 'yard' ? { bay: wanted.loc.bay, row: wanted.loc.row, tier: wanted.loc.tier } : null;

  // Highlights for the world view.
  hl.zone = r.zone;
  hl.rs = watch === undefined && sim.scenario.stint?.rsAll ? r.id : undefined;
  hl.vehicles = new Set();
  hl.stacks = [];
  if (job) { const c = sim.clientAt(job.stand); if (c) hl.vehicles.add(c.kind === 'tractor' ? c.t.id : c.k.id); }
  // A picked stack: highlight the trucks on the map that are coming for its boxes.
  if (ui.src) for (const id of sim.yard.stacks[ui.src.bay][ui.src.row]) {
    const c = sim.containers.get(id), k = c && (c.truckRef ?? -1) >= 0 ? sim.landside?.truck(c.truckRef!) : undefined;
    if (k?.veh) hl.vehicles.add(k.id);
  }
  if (wantedSpot) hl.stacks.push({ bay: wantedSpot.bay, row: wantedSpot.row, color: '#56b4e9' });
  if (ui.src) hl.stacks.push({ bay: ui.src.bay, row: ui.src.row, color: '#f0e442' });
  if (ui.focus) hl.stacks.push({ bay: ui.focus.bay, row: ui.focus.row, color: '#d55e00' });
  // The box in hand, for slot hints: the one a vehicle is dropping, or the top box of the stack being moved.
  let inHand: string | null = null;
  if (job?.kind === 'drop') inHand = job.box;
  else if (ui.src) { const st = sim.yard.stacks[ui.src.bay][ui.src.row]; inHand = st[st.length - 1] ?? null; }
  const showSlots = ui.slots && !!inHand;
  const shipCall = sim.calls[sim.activeCall];
  const thisShip = shipCall && shipCall.status !== 'gone' ? shipCall.id : -1;
  const t0 = sim.scenario.stint?.start ?? 0;
  const loads = nextLoads(sim);
  const buried = buriedDue(sim, zonesShown);
  const buriedIds = new Set(buried.map((b) => b.c.id));
  // BACKLOG #22: a load slot takes any export of its weight class for this ship, so say how many could go now (on top
  // of a stack) and how many are buried, per class the next loads want.
  const soonCls = [...new Set(loads.slice(0, SOON_LOADS))];
  const serve = new Map<string, { top: number; under: number }>(soonCls.map((k) => [k, { top: 0, under: 0 }]));
  sim.yard.stacks.forEach((bay) => bay.forEach((st) => st.forEach((id, t) => {
    const c = sim.containers.get(id);
    if (!c || c.flow === 'IMP' || c.outCall !== thisShip || c.boundWi >= 0) return;
    const e = serve.get(c.wclass);
    if (!e) return;
    if (t === st.length - 1) e.top++; else e.under++;
  })));
  const serveLine = soonCls.length ? `<div class="loads serve"><span class="dim">Each load takes any box of its class for this ship:</span> ${soonCls.map((k) => { const e = serve.get(k)!; return `<span class="${e.top ? '' : 'bad'}"><b>${k}</b> ${e.top} on top${e.under ? ` · ${e.under} buried` : ''}</span>`; }).join(' ')}</div>` : '';

  const proj = projectQueue(sim, rsId);
  const zone = zoneRs(sim, rsId);
  // #96: digging done by any machine in the zone counts for housekeeping and the jobs.
  const zoneOrders = zone.flatMap((m) => [...(m.program && m.current ? [{ o: m.current, now: true }] : []), ...m.orders.map((o) => ({ o, now: false }))]);
  // #97: the picked order may be on any machine you drive.
  const qOwner = ui.qsel ? zone.find((m) => (m.program && m.current === ui.qsel) || m.orders.includes(ui.qsel!)) : undefined;
  const qn = !ui.qsel || !qOwner ? -1 : qOwner.program && qOwner.current === ui.qsel ? 0 : qOwner.orders.indexOf(ui.qsel) + 1;
  if (qn < 0) ui.qsel = null;
  const qPast = !!qOwner?.current && ((qOwner.current.k === 'take' && qOwner.phase >= 1) || (qOwner.current.k === 'give' && qOwner.phase >= 2));
  const qmove = ui.qsel && qOwner && qn >= 0 ? proj.moves.get(`${qOwner.id}:${qn}`) ?? null : null;
  const landsWith = (by: number | undefined, n: number) => `${zone.length > 1 && by !== undefined ? `${sim.rs[by].name} ` : ''}${n ? `order ${n}` : 'the move in progress'}`;
  if (qmove) {
    for (const sp of [qmove.from, qmove.to]) if (sp) hl.stacks.push({ bay: sp.bay, row: sp.row, color: '#f0e442' });
    if (qmove.stand !== null && !(qn === 0 && qPast)) { const cl = sim.clientAt(qmove.stand); if (cl) hl.vehicles.add(cl.kind === 'tractor' ? cl.t.id : cl.k.id); }
  }
  // #102 + #95: who has a TP's job reads the same whichever machine is selected: every machine of the zone, the
  // selected one first, with its order queued ("✓ RS1 has it"), under way ("▶ RS1 on it"), or past the vehicle but
  // still on this job's box ("▶ RS1 carrying it" once lifted off; "✓ RS1 loaded it" once set on the truck). Past the
  // vehicle, only the same box counts: the next vehicle at that TP is a different job (YM4: a job stays with its machine).
  const mates = sim.rs.filter((m) => m !== r && m.zone === r.zone);
  const machines = whole ? zone : [r, ...mates];
  // When two machines both hold orders for one job (one digging it out, the other queued to take it), the one at
  // work on it wins, then the machine order: never which machine is selected (#102: the tag is the same from both).
  const stable = [...machines].sort((a, b) => sim.rs.indexOf(a) - sim.rs.indexOf(b));
  const whoHas = (j: Job): string | null => whoHasPass(j, true) ?? whoHasPass(j, false);
  const whoHasPass = (j: Job, nowOnly: boolean): string | null => {
    for (const m of stable) {
      const past = !!m.current && ((m.current.k === 'take' && m.phase >= 1) || (m.current.k === 'give' && m.phase >= 2));
      const all = [...(m.program && m.current ? [{ o: m.current, now: true }] : []), ...m.orders.map((o) => ({ o, now: false }))];
      for (const h of all) {
        if (nowOnly !== h.now) continue;
        if (!((h.o.k === 'take' && j.kind === 'drop' && h.o.stand === j.stand) || (h.o.k === 'give' && j.kind === 'collect' && h.o.stand === j.stand) || (h.o.k === 'shift' && h.o.for === j.stand))) continue;
        const where = h.o.k === 'take' ? `to ${posOf(h.o.to)}` : h.o.k === 'give' ? `from ${posOf((h.o as { from: Spot }).from)}` : 'digging it out';
        if (h.now && past) {
          if (h.o.k === 'take' && m.load === j.box) return `▶ ${m.name} carrying it|${m.name} has lifted this box off the vehicle and is taking it ${where}`;
          if (h.o.k === 'give' && sim.containers.get(j.box)?.loc.k !== 'yard') return `✓ ${m.name} loaded it|${m.name} has set this box on the vehicle`;
          continue; // the move in progress was for the vehicle before this one
        }
        return h.now ? `▶ ${m.name} on it|${m.name} is doing this job now (${where})` : `✓ ${m.name} has it|queued for ${m.name}, ${where}`;
      }
    }
    return null;
  };
  const covered = (j: Job): string | null => {
    const who = whoHas(j);
    if (who) return who;
    if (j.kind === 'collect') {
      const c = sim.containers.get(j.box);
      if (c && c.loc.k === 'yard') {
        const at = { bay: c.loc.bay, row: c.loc.row };
        // A queued move that lifts this very box (not onto this vehicle) takes it away: say so.
        const away = proj.leave.get(c.id);
        if (away !== undefined) return `⚠ moved away|${landsWith(away.by, away.n)} takes this box to another stack`;
        const stack = sim.yard.stacks[at.bay][at.row];
        if (stack[stack.length - 1] === c.id) {
          const landing = (proj.st.get(spotKey(at)) ?? []).some((x) => x.plan >= 0);
          return landing ? '⚠ box lands on it|a queued move lands a box on top of it' : null;
        }
        const above = heightAfterQueue(sim, rsId, at) - 1 - c.loc.tier;
        const digs = zoneOrders.filter(({ o }) => o.k === 'shift' && spotKey(o.from) === spotKey(at)).length;
        if (digs && above <= 0) return '◐ then tap its stack|on top once dug out: tap its stack to hand it over';
        if (digs) return `◐ digging: ${above} more|digging ordered: ${above} more to move`;
      }
    }
    return null;
  };
  /** Housekeeping row: are the moves that dig this box out underway or queued (and is anything queued to land on it)? */
  const digState = (b: { bay: number; row: number; tier: number; above: number }): string => {
    const at = { bay: b.bay, row: b.row };
    const digs = zoneOrders.filter(({ o }) => (o.k === 'shift' || o.k === 'give') && spotKey(o.from) === spotKey(at));
    const left = heightAfterQueue(sim, rsId, at) - 1 - b.tier;
    const now = digs.some((d) => d.now) ? '▶ digging now · ' : '';
    if (digs.length && left <= 0) return ` <span class="jobst">${now}✓ move(s) ordered: on top once done</span>`;
    if (digs.length) return ` <span class="jobst part">${now}◐ ${digs.length} move${digs.length > 1 ? 's' : ''} queued, ${left} more needed</span>`;
    if (left > b.above) return ` <span class="jobst warn2">⚠ a queued move lands a box on top</span>`;
    return '';
  };
  const tagged = jobs.map((j) => ({ j, cov: covered(j) }));
  // One fixed row per transfer point, in TP order, so the panel below never jumps as vehicles come and go.
  const flowOf = (j: Job): string => (sim.containers.get(j.box)?.flow === 'IMP' ? 'imp' : 'exp');
  // #91 + #92: one row per job in fixed columns (TP · vehicle · drop/collect · box · status · wait · tag), one line on
  // a desktop and two fixed lines on a phone; only the status is cut short (full text on hover), never the wait or tag.
  const statusOf = (j: Job): { text: string; cls: string } => {
    const c = sim.containers.get(j.box);
    if (!c) return { text: '', cls: '' };
    if (j.kind === 'collect') {
      if (c.flow !== 'IMP' && c.boundWi >= 0) return { text: 'the crane needs it now', cls: 'hot' };
      if (c.loc.k !== 'yard') return { text: 'on the move', cls: '' };
      const above = sim.yard.stacks[c.loc.bay][c.loc.row].length - 1 - c.loc.tier;
      return above > 0 ? { text: `under ${above} box${above > 1 ? 'es' : ''}`, cls: 'amb' } : { text: 'on top', cls: '' };
    }
    const d = dueOut(sim, c);
    return { text: d.label, cls: d.k === 'now' ? 'hot' : '' };
  };
  const jobRow = ({ j, cov }: { j: Job; cov: string | null }) => {
    const c = sim.containers.get(j.box), cl = sim.clientAt(j.stand);
    const st = statusOf(j), wait = j.ready ? sim.t - j.since : -1;
    const [tag, tagTip] = (cov ?? '').split('|');
    const kind = c ? (c.flow === 'IMP' ? 'import' : `export ${c.wclass}`) : '';
    return `<div role="button" tabindex="0" class="job selrow k-${j.kind === 'drop' ? 'drop' : 'collect'} ${j.stand === ui.job ? 'on' : ''} ${j.ready ? '' : 'arriving'} ${cov && (cov.startsWith('✓') || cov.startsWith('▶')) ? 'done' : ''}" data-action="yard.job:${j.stand}" title="${fmt(j.box)}">`
      + `<b class="jtp">${j.name}</b><span class="jv">${cl ? vehicleBadge(sim, cl) : j.vehicle}</span>`
      + `<span class="jk">${j.kind === 'drop' ? '↓ drop' : '↑ collect'}</span>`
      + `<span class="jb"><i class="b ${flowOf(j)} fl"></i>${kind}</span>`
      + `<span class="js ${st.cls}" title="${st.text}">${st.text}</span>`
      + `<span class="jw ${wait >= 600 ? 'hot' : wait >= 180 ? 'amb' : ''}">${wait >= 0 ? mins(wait) : 'on the way'}</span>`
      + `<span class="jg">${tag ? `<span class="jobst ${cov!.startsWith('◐') ? 'part' : cov!.startsWith('⚠') ? 'warn2' : / has it\|/.test(cov!) ? 'queued' : ''}" title="${tagTip ?? tag}">${tag}</span>` : ''}</span></div>`;
  };
  const tps = sim.layout.net.stands.filter((st) => st.kind === 'yard' && zonesShown.includes(st.zone ?? -1)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const jobRows = tps.map((st) => {
    const here = tagged.filter(({ j }) => j.stand === st.id);
    return here.length ? here.map(jobRow).join('') : `<div class="job empty"><b class="jtp">${st.name}</b><span class="dim">empty</span></div>`;
  }).join('');

  // Plan view of the zone: rows 1..3 from the aisle, bays left to right (as in the world view).
  const bays = zonesShown.flatMap((z) => sim.yard.baysInZone(z));
  // 3c: a line between the machines' zones (their first bays, after the first zone).
  const zoneStart = new Set(whole ? zonesShown.slice(1).map((z) => sim.yard.baysInZone(z)[0]) : []);
  const cells: string[] = [];
  for (let row = 0; row < sim.yard.g.rows; row++) {
    cells.push(`<span class="rl" title="Row ${row + 1}${row === 0 ? ': next to the aisle' : ''}"><small>Row</small>${row + 1}</span>`);
    for (const bay of bays) {
      const st = sim.yard.stacks[bay][row];
      const max = sim.yard.maxTiers[row];
      const tiers = [];
      const tips: string[] = [];
      // Show the stack as it is, with boxes still to come on top ("planned"); if that would overflow, show it as it will be.
      const fut = proj.st.get(`${bay}-${row}`);
      const coming = fut ? fut.filter((x) => x.plan >= 0) : [];
      const show: Slot[] = st.length + coming.length <= max ? [...st.map((id) => ({ id, plan: -1 })), ...coming] : fut!;
      // The box the selected collect job wants: its stack is marked, and the boxes on top of it (to dig off first).
      const liftHere = !!wantedSpot && wantedSpot.bay === bay && wantedSpot.row === row;
      for (let t = max - 1; t >= 0; t--) {
        const sl = show[t];
        const id = sl?.id;
        if (sl && sl.plan >= 0) {
          const pc = id ? sim.containers.get(id) : undefined;
          const ptxt = !pc ? '' : pc.flow === 'IMP' ? '' : pc.wclass;
          tips.push(`${pc ? fmt(pc.id) : 'a box'}${pc && pc.flow !== 'IMP' ? (pc.outCall === thisShip ? ' (export, this ship)' : ' (export, later ship)') : ''}: planned, lands with ${landsWith(sl.by, sl.plan)}`);
          tiers.push(`<i class="b plan ${!pc ? '' : pc.flow === 'IMP' ? 'imp' : pc.outCall === thisShip ? 'exp' : 'exp nx'} ${qmove && id && id === qmove.id ? 'qs' : ''}">${ptxt}</i>`);
          continue;
        }
        if (!sl) { tiers.push('<i class="e"></i>'); continue; }
        const lv = id ? proj.leave.get(id) : undefined;
        if (id && lv !== undefined) tips.push(`${fmt(id)}: leaving with ${landsWith(lv.by, lv.n)}`);
        const c = id ? sim.containers.get(id) : undefined;
        const want = id && wanted && id === wanted.id;
        const cls = !c ? '' : c.flow === 'IMP' ? 'imp' : c.outCall === thisShip ? 'exp' : 'exp nx';
        const mine = c?.yIn?.by === 'you' && c.yIn.t >= t0;
        const d = c ? dueOut(sim, c, loads) : null;
        // Exports: only flag the ones that matter (needed soon and buried); any box of a class can fill its slot.
        const flag = c && d && (c.flow === 'IMP' || d.k === 'now' || buriedIds.has(c.id));
        const dc = !flag ? '' : d?.k === 'now' ? 'dn' : d?.k === 'soon' ? 'ds' : '';
        const txt = !c ? '' : c.flow === 'IMP' ? (c.pickupSlot !== undefined ? String(Math.floor(c.pickupSlot / 3600) % 24).padStart(2, '0') : '') : c.wclass;
        if (c && d && d.k !== 'unknown') tips.push(`${fmt(c.id)}: ${d.label}`);
        tiers.push(c ? `<i class="b ${cls} ${want ? 'want' : ''} ${mine ? 'mine' : ''} ${dc} ${lv !== undefined ? 'lv' : ''} ${qmove && id === qmove.id ? 'qs' : ''} ${liftHere && t > wantedSpot!.tier ? 'dig' : ''}">${txt}</i>` : '<i class="e"></i>');
      }
      const s = { bay, row };
      const isSrc = ui.src && spotKey(ui.src) === spotKey(s);
      const full = heightAfterQueue(sim, rsId, s) >= max;
      const sh = showSlots && !isSrc && !full ? slotHint(sim, inHand!, bay, row) : null;
      const foc = ui.focus && spotKey(ui.focus) === spotKey(s);
      cells.push(`<button class="stk ${zoneStart.has(bay) ? 'zs' : ''} ${liftHere ? 'lift' : ''} ${isSrc ? 'src' : ''} ${full ? 'full' : ''} ${sh ?? ''} ${foc ? 'focus' : ''} ${qmove && ((qmove.from && spotKey(qmove.from) === spotKey(s)) || (qmove.to && spotKey(qmove.to) === spotKey(s))) ? 'qstk' : ''}" data-action="yard.stack:${bay}-${row}" title="${posOf(s)}${full ? ': full' : ''}${sh === 'good' ? ': good slot' : sh === 'risky' ? ': would bury a box' : ''}${tips.length ? '&#10;' + tips.join('&#10;') : ''}">${tiers.join('')}</button>`);
    }
  }
  if (pieces) pieces.tps = tps.map((st) => { const here = tagged.filter(({ j }) => j.stand === st.id); return { name: st.name, stand: st.id, busy: here.length > 0, html: here.map(jobRow).join('') }; });
  const head = '<span class="rl">Bay</span>' + bays.map((b) => `<span class="${wantedSpot && wantedSpot.bay === b ? 'hi' : ''}">${String(b + 1).padStart(2, '0')}</span>`).join('');
  // Idle with vehicles waiting is the player's call, not a stall: say so, and say when time is stopped.
  const waitingN = jobs.filter((j) => j.ready).length;
  // #87: who an order serves: the vehicle at its TP (a tractor feeds the crane; a truck is landside).
  const who = (o: RsOrder) => {
    const st = sim.rsFor(o);
    const c = st >= 0 ? sim.clientAt(st) : null;
    if (!c) return '';
    const vb = vehicleBadge(sim, c);
    return ` <span class="qwho" title="${vb.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().replace(/"/g, '&quot;')}">${vb}</span>`;
  };
  // #87: a machine's queue, one order a row (owner #92: no wrapping), draggable to a new place or to the other
  // machine you drive. The machine being given orders has the buttons (the keyboard and phone way to do the same).
  const dragging = watch === undefined ? ui.drag ?? null : null;
  const multiRs = watch === undefined && sim.rs.length > 1 && !!sim.scenario.stint?.rsAll;
  // #105 (owner): the move under way heads the list, set apart, with a lock where a queued order has its drag handle
  // (it can't be moved or cancelled once started) and the vehicle it serves; no "Now" / "Queued" labels.
  // #113 (owner): hovering a row shows its whole text, however much the row cuts off.
  const plain = (h: string) => h.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().replace(/"/g, '&quot;');
  const tip = (h: string, controls: boolean) => `title="${plain(h)}${controls ? '&#10;Tap to show this move on the block plan' : ''}"`;
  const nowItem = (m: RS, controls: boolean): string => {
    if (!m.program) {
      const w = m === r ? waitingN : 0;
      return m.hold ? `<li class="qstate">idle <span class="warn">· next order ${m.hold}</span></li>`
        : w && !m.orders.length ? `<li class="qstate">idle <span class="warn">· ${w} vehicle${w > 1 ? 's' : ''} waiting for your orders</span></li>` : '';
    }
    if (!m.current) return '<li class="qstate"><span class="warn">backing off to make room</span></li>';
    const lbl = m.program.current?.label ?? '', why = m.program.current?.waitReason;
    return `<li class="q qnow ${controls && ui.qsel === m.current ? 'on' : ''}"><i class="qlock" aria-hidden="true" title="Under way: it cannot be moved or cancelled"></i>`
      + `<span class="qt" ${controls ? `role="button" tabindex="0" data-action="yard.qsel:${m.id}_-1"` : ''} ${tip(`${orderText(sim, m.current)} · ${lbl}${why ? ` (${why})` : ''}${who(m.current)}`, controls)}>${orderText(sim, m.current)}</span>`
      + `<span class="qst" ${tip(`${lbl}${why ? ` (${why})` : ''}`, false)}>${lbl}${why ? ` <span class="warn">(${why})</span>` : ''}</span>${who(m.current)}</li>`;
  };
  const queueList = (m: RS, controls: boolean) => {
    const n = m.orders.length, mv = watch === undefined && m.manual;
    const head = nowItem(m, controls);
    const k = (i: number) => `${m.id}_${i}`; // #97: every button names its machine
    const rows = m.orders.map((o, i) => `<li class="q ${mv ? 'mv' : ''} ${controls && ui.qsel === o ? 'on' : ''} ${dragging && dragging.rs === m.id && dragging.i === i ? 'dragsrc' : ''}" data-rs="${m.id}" data-i="${i}">`
      + (mv ? '<span class="qh" aria-hidden="true" title="Drag to reorder, or to the other machine">⠿</span>' : '')
      + `<span class="qt" ${controls ? `role="button" tabindex="0" data-action="yard.qsel:${k(i)}"` : ''} ${tip(`${i + 1}. ${orderText(sim, o)}${who(o)}`, controls)}>${i + 1}. ${orderText(sim, o)}</span>${who(o)}`
      + (controls ? `<span class="qbtns">${n > 1 ? `<button class="qm" data-action="yard.up:${k(i)}" title="Do this one earlier" aria-label="Move order ${i + 1} up" ${i === 0 ? 'disabled' : ''}>▲</button><button class="qm" data-action="yard.down:${k(i)}" title="Do this one later" aria-label="Move order ${i + 1} down" ${i === n - 1 ? 'disabled' : ''}>▼</button>` : ''}`
        + (multiRs ? sim.rs.filter((t) => t !== m && t.manual && (!wholeBlock(sim) || t.zone === m.zone)).map((t) => { const e = sim.rsPlaceError(m, i, t); return `<button class="qm qg" data-action="yard.give:${k(i)}_${t.id}" ${e ? `disabled title="${e}"` : `title="Give this order to ${t.name} (end of its queue)"`} aria-label="Give order ${i + 1} to ${t.name}">→${t.name}</button>`; }).join('') : '')
        + `<button class="qx" data-action="yard.cancel:${k(i)}" title="Cancel this order" aria-label="Cancel order ${i + 1}">✕</button></span>` : '')
      + '</li>');
    if (dragging && dragging.to === m.id && !dragging.err) rows.splice(dragging.at, 0, '<li class="qdrop" aria-hidden="true"></li>');
    const no = dragging && dragging.to === m.id && dragging.err;
    return `<ol class="qlist ${no ? 'qno' : ''}" data-rsq="${m.id}">${head}${rows.join('') || (head ? '' : '<li class="qempty dim">No orders.</li>')}</ol>${no ? `<div class="warn small">${dragging!.err}</div>` : ''}`;
  };
  const queue = queueList(r, true);
  // #87: before you let go, who would wait longer: the vehicles whose orders move back.
  const dragFx = (() => {
    if (!dragging || dragging.err) return '';
    const from = sim.rs[dragging.rs], o = from?.orders[dragging.i], tgt = sim.rs[dragging.to];
    if (!o || !tgt) return '';
    const later: RsOrder[] = [];
    if (tgt === from) {
      if (dragging.at < dragging.i) later.push(...from.orders.slice(dragging.at, dragging.i));
      else if (dragging.at > dragging.i + 1) later.push(o);
    } else later.push(...tgt.orders.slice(dragging.at));
    if (!later.length) return `<div class="dragfx dim">${tgt === from ? 'Same place' : `Goes to ${tgt.name}; nothing waits longer there`}.</div>`;
    return `<div class="dragfx">Later than now: ${later.map((q) => `${orderText(sim, q)}${who(q)}`).join(', ')}</div>`;
  })();
  const traces = sim.traces.map((tr, i) => ({ tr, i })).filter((x) => x.tr.rs === rsId && x.tr.t >= t0).slice(-3).reverse();
  const traceRows = traces.length
    ? traces.map(({ tr, i }) => `<div role="button" tabindex="0" class="trace selrow ${ui.focus && ui.focus.bay === tr.bay && ui.focus.row === tr.row ? 'on' : ''}" data-action="yard.trace:${i}"><span class="dim">${hhmm(tr.t)}</span> ${traceText(tr, t0)}</div>`).join('')
    : '<div class="dim">Nothing yet. When a vehicle waits because its box was buried, the cause shows here.</div>';
  // #88: the machines you drive, side by side, each with its orders underneath (owner): both lists in view. Tap a
  // machine to give it orders (its list gets the controls). Below the jobs, in the same order as the machines stand
  // on the map, left to right (owner): in a shared zone they can pass each other, so the order follows them.
  const nowCard = `<div class="card nowcard">${queue}</div>`;
  // The other machine's orders: editable too (#97); tap its name to send new orders there.
  const otherCard = (m: RS) => `<div class="card nowcard ro">${queueList(m, m.manual)}</div>`;
  const multi = multiRs;
  // 3c: each machine's orders sit over its own bays (a pair splits its half), in the plan's columns.
  const colOf = (m: RS): string => {
    const zb = sim.yard.baysInZone(m.zone), pair = sim.rs.filter((x) => x.zone === m.zone).sort((a, b) => a.x - b.x || a.id - b.id);
    const k = pair.indexOf(m), per = zb.length / pair.length, c0 = bays.indexOf(zb[0]) + Math.round(k * per);
    return `--c0:${c0 + 2};--c1:${c0 + Math.round(per) + 2}`;
  };
  const ordersHtml = multi
    ? `<h3>${term('Orders', 'Orders')} <span class="dim">· ${whole ? 'all machines' : 'both machines'}</span></h3>
    ${plainLine(ui.plain, whole ? 'You drive every reach stacker. Each works its own bays (a pair shares its half) with its own transfer points. Tap a machine, a job or a stack to give that machine orders; the others keep working their own.' : mates.length ? 'Two reach stackers share these bays. Tap a machine to give it orders; the other keeps working its own. They never work the same bay or the bays next to it at once, and neither can drive past one that is lifting: the one that comes second waits.' : 'You drive both reach stackers, each in its own half of the block with its own transfer points. Tap a machine to give it orders: the jobs and the bays are that machine\'s. The other keeps working its own.')}
    <div class="rscols ${whole ? 'whole' : ''}" role="group" aria-label="Give orders to"${whole ? ` style="--bays:${bays.length}"` : ''}>${[...sim.rs].sort((a, b) => a.x - b.x || a.id - b.id).map((m) => `<div class="rscol ${m === r ? 'on' : ''}"${whole ? ` style="${colOf(m)}"` : ''}><button class="rsp ${m === r ? 'on' : ''}" data-action="yard.rs:${m.id}" aria-pressed="${m === r}" title="${m === r ? `Your orders go to ${m.name}` : `Give your orders to ${m.name}`}"><b>${m.name}</b>${m === r ? ' <span class="dim">· your orders go here</span>' : ' <span class="dim">· tap to give orders</span>'}</button>${m === r ? nowCard : otherCard(m)}</div>`).join('')}</div>${dragFx}`
    : `<h3>${r.name} ${term('Orders', 'orders')}</h3>
    ${plainLine(ui.plain, 'Orders are the moves you have given the reach stacker, done top to bottom. The top one, with a lock, is under way and cannot be changed. Tap one to see it on the block plan; drag one by its handle to change the order.')}
    ${nowCard}${dragFx}`;
  const loadsHtml = !loads.length ? '' : loads.by ? loads.by.filter((b) => b.k.length).map((b) => `<div class="loads"><span class="dim">${b.crane}'s next loads:</span> ${b.k.slice(0, 8).map((w, i) => `<i class="lw ${i < Math.ceil(SOON_LOADS / loads.by!.length) ? 'soon' : ''}">${w}</i>`).join('')}</div>`).join('')
      : `<div class="loads"><span class="dim">Crane's next loads:</span> ${loads.slice(0, 10).map((w, i) => `<i class="lw ${i < SOON_LOADS ? 'soon' : ''}">${w}</i>`).join('')}</div>`;
  const duesHtml = `<div class="dues">${buried.length ? buried.slice(0, 6).map((b) => `<div role="button" tabindex="0" class="due selrow ${b.due.k} ${ui.src && ui.src.bay === b.bay && ui.src.row === b.row ? 'on' : ''}" data-action="yard.dig:${b.bay}-${b.row}"><b>${posOf(b)}</b> ${fmt(b.c.id)} <span class="dim">${b.c.flow === 'IMP' ? 'import' : `export ${b.c.wclass}`}</span> · <span class="due-${b.due.k}">${b.due.label}</span> · <span class="warn">under ${b.above} box${b.above > 1 ? 'es' : ''}</span>${digState(b)}</div>`).join('') : '<div class="dim">Nothing due soon is buried. Well kept.</div>'}</div>`;
  // Stations view: the aisle beside row 1, with each machine of the zone at the bay it is at (it drives along there).
  const nearBay = (x: number) => bays.reduce((best, b, i) => (Math.abs(sim.yard.bayX(b) - x) < Math.abs(sim.yard.bayX(bays[best]) - x) ? i : best), 0);
  const aisle = '<span class="rl">Aisle</span>' + zone.map((m) => {
    const lbl = m.program?.current?.label ?? (m.orders.length ? 'starting' : 'idle');
    return `<span class="rsat ${m === r ? 'mine' : ''} ${m.load ? 'laden' : ''}" style="grid-column:${nearBay(m.x) + 2};grid-row:1" title="${m.name}: ${lbl}${m.load ? `, carrying ${fmt(m.load)}` : ''}">${m.name}</span>`;
  }).join('');
  const planHtml = `<div class="plan ${wantedSpot ? 'sel' : ''}" style="--bays:${bays.length}"><div class="bayhead">${head}</div><div class="aisle">${aisle}</div><div class="grid">${cells.join('')}</div></div>`;
  const legendHtml = `<div class="dim legendline"><i class="b imp"></i> import <i class="b exp">H</i> export, this ship <i class="b exp nx">H</i> export, later ship <i class="b imp">01</i> import, truck booked 01:00–02:00 <i class="b imp ds"></i> due soon <i class="b imp dn"></i> due now <i class="b imp mine"></i> you put it there <i class="b plan imp"></i><i class="b plan exp">H</i><i class="b plan exp nx">H</i> planned (import, this ship, later ship) <i class="b imp lv"></i> leaving <i class="b want"></i> box wanted${showSlots ? ' · <span class="okc">green</span> = good slot, <span class="riskc">amber</span> = would bury a box' : ''}</div>`;
  const slotsBtn = `<button class="small" data-action="yard.slots">${ui.slots ? 'Slot hints: on' : 'Slot hints: off'}</button>`;
  const yqHtml = `<span class="yq ${sim.yardQueue.length ? 'on' : ''}">${term('YardQueue', 'Yard queue')} ${sim.yardQueue.length}/${YARD_QUEUE_CAP}${sim.yardQueue.map((id, i) => { const t = sim.tractors[id]; const c = t.load ? sim.containers.get(t.load) : undefined; return ` <span class="yqt"><i class="b ${c?.flow === 'IMP' ? 'imp' : 'exp'} fl">↓</i>${t.name}${i === 0 ? ' <span class="dim">next</span>' : ''}</span>`; }).join('')}</span>`;
  // The same reading as digState, as data: digging under way, all moves ordered, some ordered, or a box landing on it.
  const digs: DigItem[] = buried.slice(0, 8).map((b) => {
    const at = { bay: b.bay, row: b.row };
    const q = zoneOrders.filter(({ o }) => (o.k === 'shift' || o.k === 'give') && spotKey(o.from) === spotKey(at));
    const left = heightAfterQueue(sim, rsId, at) - 1 - b.tier;
    const st: DigItem['st'] = q.length && left <= 0 ? (q.some((d) => d.now) ? 'now' : 'done') : q.length ? (q.some((d) => d.now) ? 'now' : 'part') : left > b.above ? 'warn' : 'none';
    return { bay: b.bay, row: b.row, pos: posOf(b), above: b.above, truck: b.c.truckRef ?? -1, imp: b.c.flow === 'IMP', k: b.due.k, label: b.due.label, st, queued: q.length, left: Math.max(0, left), on: !!ui.src && ui.src.bay === b.bay && ui.src.row === b.row };
  });
  if (pieces) Object.assign(pieces, { bays, whole, digs, orders: ordersHtml, plan: planHtml, legend: legendHtml, loads: loadsHtml, dues: duesHtml, traces: `<div class="traces">${traceRows}</div>`, yq: yqHtml, slotsBtn });
  const out = `
    <h3>${term('RS', 'Reach stacker')} ${r.name}${watch !== undefined && !r.manual ? ' <span class="dim">(automatic)</span>' : ''}${mates.length ? ` <span class="dim">(shares the block with ${mates.map((m) => m.name).join(', ')})</span>` : ''} · Block ${sim.yard.blockOf(bays[0])} bays ${String(sim.yard.bayNo(bays[0])).padStart(2, '0')}-${String(sim.yard.bayNo(bays[bays.length - 1])).padStart(2, '0')}</h3>
    ${plainLine(ui.plain, 'You drive the reach stacker: a big wheeled machine that lifts containers with a long arm. Road trucks and the terminal\'s own tractors park at transfer points (TP1–TP4) beside your stacks and wait for you.')}
    <h3 class="jobsh"><span>Jobs at your ${term('TP', 'transfer points')}</span><span class="yq ${sim.yardQueue.length ? 'on' : ''}">${term('YardQueue', 'Yard queue')} ${sim.yardQueue.length}/${YARD_QUEUE_CAP}${sim.yardQueue.map((id, i) => { const t = sim.tractors[id]; const c = t.load ? sim.containers.get(t.load) : undefined; return ` <span class="yqt"><i class="b ${c?.flow === 'IMP' ? 'imp' : 'exp'} fl">↓</i>${t.name}${i === 0 ? ' <span class="dim">next</span>' : ''}</span>`; }).join('')}</span></h3>
    ${plainLine(ui.plain, 'Vehicles waiting for you. "drop" = lift their box off and put it in a stack. "collect" = find their box and put it on their trailer. A crane badge in the crane\'s colour = a terminal tractor feeding that crane; a grey road badge = a road truck from outside. The small square is the box: blue import, orange export. Every minute they wait counts against you.')}
    <div class="jobs">${jobRows}</div>
    ${ordersHtml}
    <h3>Block plan <span class="dim">(row 1 = next to the aisle; boxes bottom to top)</span> <button class="small" data-action="yard.slots">${ui.slots ? 'Slot hints: on' : 'Slot hints: off'}</button></h3>
    <div class="plan" style="--bays:${bays.length}"><div class="bayhead">${head}</div><div class="grid">${cells.join('')}</div></div>
    <div class="dim legendline"><i class="b imp"></i> import <i class="b exp">H</i> export, this ship <i class="b exp nx">H</i> export, later ship <i class="b imp">01</i> import, truck booked 01:00–02:00 <i class="b imp ds"></i> due soon <i class="b imp dn"></i> due now <i class="b imp mine"></i> you put it there <i class="b plan imp"></i><i class="b plan exp">H</i><i class="b plan exp nx">H</i> planned (import, this ship, later ship) <i class="b imp lv"></i> leaving <i class="b want"></i> box wanted${showSlots ? ' · <span class="okc">green</span> = good slot, <span class="riskc">amber</span> = would bury a box' : ''}</div>
    <h3>Due out soon <span class="dim">· ${term('Housekeeping', 'housekeeping')}</span></h3>
    ${plainLine(ui.plain, 'Boxes that leave soon but have other boxes on top. Digging them out now, while it is quiet, saves a vehicle waiting later. Tap a line to start: then tap where the top box should go.')}
    ${!loads.length ? '' : loads.by ? loads.by.filter((b) => b.k.length).map((b) => `<div class="loads"><span class="dim">${b.crane}'s next loads:</span> ${b.k.slice(0, 8).map((w, i) => `<i class="lw ${i < Math.ceil(SOON_LOADS / loads.by!.length) ? 'soon' : ''}">${w}</i>`).join('')}</div>`).join('')
      : `<div class="loads"><span class="dim">Crane's next loads:</span> ${loads.slice(0, 10).map((w, i) => `<i class="lw ${i < SOON_LOADS ? 'soon' : ''}">${w}</i>`).join('')}</div>`}
    ${serveLine}
    <div class="dues">${buried.length ? buried.slice(0, 6).map((b) => `<div role="button" tabindex="0" class="due selrow ${b.due.k} ${ui.src && ui.src.bay === b.bay && ui.src.row === b.row ? 'on' : ''}" data-action="yard.dig:${b.bay}-${b.row}"><b>${posOf(b)}</b> ${fmt(b.c.id)} <span class="dim">${b.c.flow === 'IMP' ? 'import' : `export ${b.c.wclass}`}</span> · <span class="due-${b.due.k}">${b.due.label}</span> · <span class="warn">under ${b.above} box${b.above > 1 ? 'es' : ''}</span>${digState(b)}</div>`).join('') : '<div class="dim">Nothing due soon is buried. Well kept.</div>'}</div>
    <h3>What cost you time</h3>
    ${plainLine(ui.plain, 'Each line traces a wait back to its cause: which vehicle waited, which box was buried, and who put the box on top of it. Tap a line to see the stack.')}
    <div class="traces">${traceRows}</div>
    ${plainLine(ui.plain, 'A bird\'s-eye map of your stacks. Each square is one stack seen from the side: the bottom box went down first. To reach a box you must first move every box on top of it: each such move is a rehandle, which is wasted time. Tap a stack to put a box there, or to move its top box somewhere else.')}
    ${plainLine(ui.plain, 'Blue = imports: they leave by truck. Once a haulier books a collection in the appointment system, the box shows the hour of its slot (01 = 01:00–02:00); before that nobody knows when it goes. A pink edge = due soon, red = a vehicle is waiting for it now (or on its way). Exports get the pink edge only when the crane needs their weight class soon and none is on top elsewhere. Orange = exports for the ship that is working now; pale striped orange = exports for a later ship. H/M/L = heavy/medium/light. Heavy boxes are loaded onto the ship first, so they should sit on top. Try not to put imports on exports or the other way round.')}`;
  if (watch === undefined) return out;
  // Watch view: the same panel, minus the controls and the player's own "what cost you time".
  return out.slice(0, out.indexOf('<h3>What cost you time</h3>')).replace('Jobs at your', 'Jobs at its').replace(/vehicles? waiting for your orders/, (m) => m.replace(' for your orders', ''));
}

/** Turn a tap on a stack into reach-stacker orders. Returns the order to send, or null (selection changed). */
export function yardTapStack(sim: Sim, ui: YardUi, s: Spot): RsOrder | null {
  const rsId = yardRs(sim, ui);
  const jobs = yardJobs(sim, rsId);
  const job = jobs.find((j) => j.stand === ui.job) ?? null;
  if (ui.src) {
    if (spotKey(ui.src) === spotKey(s)) { ui.src = null; return null; }
    const o: RsOrder = { k: 'shift', from: ui.src, to: s };
    ui.src = null;
    return o;
  }
  if (job?.kind === 'drop') { ui.job = null; return { k: 'take', stand: job.stand, to: s }; }
  if (job?.kind === 'collect') {
    const c = sim.containers.get(job.box);
    if (c && c.loc.k === 'yard' && c.loc.bay === s.bay && c.loc.row === s.row) {
      const above = heightAfterQueue(sim, rsId, s) - 1 - c.loc.tier;
      if (above <= 0) { ui.job = null; return { k: 'give', from: s, stand: job.stand }; }
    }
  }
  if (sim.yard.stacks[s.bay][s.row].length || heightAfterQueue(sim, rsId, s) > 0) ui.src = s;
  return null;
}

