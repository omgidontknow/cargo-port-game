/**
 * Step E, E2: the shift manager's gang decisions (STEP_E_PLAN §3). A berth whose ship is forecast past her window
 * (or her tide) with a crane standing for want of a gang asks for one: send a free gang, move one from a crane at
 * the other berth, or call one out on overtime. Each answer is previewed on both ships.
 *
 * In the controller's seat (or a week left to run) the manager NPC decides by simple rules; in the manager's seat
 * the calls come to you as cards, the NPC's pick marked "the usual call"; unanswered, nothing changes (owner: your call,
 * not the computer's). REAL: the shift (operations) manager allocates
 * gangs and cranes between berths and orders overtime (02_DOMAIN_REFERENCE §3, §8). INVENTED (A-063): the rules and
 * thresholds below.
 */
import type { Crane, Sim } from '../sim';
import type { VesselCall } from '../types';
import { CALLOUT_MIN, CALLOUT_TRAVEL, GANG_WALK, callOut, freeGangs, moveGang, taken } from './gangs';
import { cranePlansHanded, lastBox, plansFresh, plansWithGang, spreadNow } from './forecast';
import { hhmm } from './supervisor';
import { nextShiftChange } from '../../data/shifts';
import { OVERTIME_HOUR_GBP } from '../../data/costs';
import { tideOutcome, tideText } from './tide';
import type { Card, CardOption } from './cards';

/** The manager looks this often (s). */
export const MGR_CHECK = 5 * 60;
/** A berth is late when her forecast is past her deadline by more than this (s). */
export const MGR_MARGIN = 5 * 60;
/** A move or a call-out must bring her last box forward at least this much (s). */
export const MGR_GAIN = 10 * 60;
/** After acting for a berth, the manager leaves it this long before acting for it again (s). */
export const MGR_COOLDOWN = 20 * 60;
/** A manager's call left unanswered this long lapses to "leave it" (s). */
export const MGR_EXPIRES = 10 * 60;

export interface MgrState { next: number; quietUntil: number[] }

export interface GangChoice {
  id: string;
  kind: 'free' | 'move' | 'callout' | 'leave';
  target: number;
  from: number;
  /** When the gang would start at the target crane. */
  at: number;
  /** Her last box (the berth asking), forecast. */
  finish: number;
  /** The other berth's ship, if a gang leaves it: her last box before and after, and her deadline. */
  theirs: { b: number; before: number; after: number; deadline: number } | null;
  /** £ on top of what's already paid (a call-out's minimum). */
  cost: number;
}

interface View { b: number; call: VesselCall; finish: number; deadline: number; slack: number }

function view(sim: Sim, b: number): View | null {
  const berth = sim.berths[b], call = sim.calls[berth.call];
  if (!call || call.status !== 'working') return null;
  const finish = sim.inBerth(b, () => lastBox(plansFresh(sim)));
  const deadline = call.deadline >= 0 ? call.deadline : Infinity;
  return { b, call, finish, deadline, slack: deadline - finish };
}

const usable = (sim: Sim, c: Crane) => !taken(sim, c) && !(c.downUntil >= 0 && sim.t < c.downUntil) && c.breakPending <= 0 && !(c.handTo !== undefined && c.handTo >= 0) && !c.transit;

/** The choices for berth v's ship (best first by her finish), and leave-it. */
export function gangChoices(sim: Sim, v: View): GangChoice[] {
  const out: GangChoice[] = [];
  const parked = sim.berths[v.b].cranes.filter((c) => usable(sim, c));
  if (!parked.length) return out;
  const best = (at: number) => {
    let pick: { cr: Crane; finish: number } | null = null;
    for (const cr of parked) {
      const f = sim.inBerth(v.b, () => lastBox(plansWithGang(sim, cr, at)));
      if (Number.isFinite(f) && (!pick || f < pick.finish)) pick = { cr, finish: f };
    }
    return pick;
  };
  if (freeGangs(sim) > 0) {
    const at = sim.t + GANG_WALK, p = best(at);
    if (p) out.push({ id: 'free', kind: 'free', target: p.cr.id, from: -1, at, finish: p.finish, theirs: null, cost: 0 });
  }
  // A gang from a crane at another berth: the one whose ship can spare it best.
  for (const o of sim.berths) {
    if (o.id === v.b) continue;
    const ov = view(sim, o.id);
    for (const d of o.cranes) {
      if (!d.active || (d.gangTo !== undefined && d.gangTo !== -1) || (d.downUntil >= 0 && sim.t < d.downUntil)) continue;
      let at = sim.t + GANG_WALK, after = -Infinity;
      if (ov) {
        const hp = sim.inBerth(o.id, () => cranePlansHanded(sim, d));
        if (!hp) continue;
        const mine = hp.find((p) => p.crane === d.id);
        at = Math.max(sim.t, mine && Number.isFinite(mine.end) ? mine.end : sim.t) + GANG_WALK;
        after = lastBox(hp);
        if (!Number.isFinite(after)) continue;
      }
      const p = best(at);
      if (!p) continue;
      out.push({ id: `move:${d.id}`, kind: 'move', target: p.cr.id, from: d.id, at, finish: p.finish, theirs: ov ? { b: o.id, before: ov.finish, after, deadline: ov.deadline } : null, cost: 0 });
    }
  }
  // An overtime gang, if it gets in before the shift change.
  const at = sim.t + CALLOUT_TRAVEL;
  if (at < nextShiftChange(sim.t)) {
    const p = best(at);
    if (p) out.push({ id: 'callout', kind: 'callout', target: p.cr.id, from: -1, at, finish: p.finish, theirs: null, cost: Math.round(OVERTIME_HOUR_GBP * CALLOUT_MIN / 3600) });
  }
  out.sort((a, b) => a.finish - b.finish);
  out.push({ id: 'leave', kind: 'leave', target: -1, from: -1, at: -1, finish: v.finish, theirs: null, cost: 0 });
  return out;
}

/**
 * The NPC's pick: a free gang whenever it helps; else a gang moved if the ship it leaves still makes her window
 * (or has none and loses less than this one gains); else a call-out only if she would miss her window or tide and
 * it saves enough. Else leave it.
 */
export function npcPick(v: View, cs: GangChoice[]): GangChoice | null {
  const gain = (c: GangChoice) => v.finish - c.finish;
  const late = v.slack < -MGR_MARGIN;
  const free = cs.find((c) => c.kind === 'free' && gain(c) >= 60);
  if (free) return free;
  if (!late) return null;
  const spare = cs.filter((c) => c.kind === 'move' && gain(c) >= MGR_GAIN && (!c.theirs || (Number.isFinite(c.theirs.deadline)
    ? c.theirs.after <= c.theirs.deadline - MGR_MARGIN : c.theirs.after - c.theirs.before < gain(c))));
  if (spare.length) return spare[0];
  const co = cs.find((c) => c.kind === 'callout' && gain(c) >= MGR_GAIN);
  return co ?? null;
}

function act(sim: Sim, c: GangChoice, who: string): string | null {
  if (c.kind === 'leave') return null;
  if (c.kind === 'move') return moveGang(sim, c.from, c.target, who);
  if (c.kind === 'callout') return callOut(sim, c.target, who);
  const cr = sim.cranes[c.target];
  if (taken(sim, cr)) return `${cr.name} already has a gang`;
  if (freeGangs(sim) <= 0) return 'no gang free now';
  cr.joinAt = sim.t + GANG_WALK;
  sim.log('ops', `${who}: a free gang to ${cr.name}, in ~${hhmm(cr.joinAt)}`);
  return null;
}

/** Once a tick (pool on): the NPC acts, or (manager seat) raises the call; an unanswered call is left as it is. */
export function managerTick(sim: Sim): void {
  if (!sim.pool || (sim.scenario.npcManager === false && !sim.manager)) return;
  const m = sim.mgr;
  for (const k of sim.cards) if (k.status === 'open' && k.kind === 'gangShort') {
    if (stale(sim, k)) { k.status = 'lapsed'; continue; }
    if (sim.t >= k.expires) applyGangCard(sim, k, k.def, false);
  }
  if (sim.t < m.next) return;
  m.next = sim.t + MGR_CHECK;
  const views = sim.berths.map((b) => view(sim, b.id)).filter((v): v is View => !!v).sort((a, b) => a.slack - b.slack);
  for (const v of views) {
    if (sim.t < (m.quietUntil[v.b] ?? -Infinity)) continue;
    if (sim.manager && sim.cards.some((k) => k.status === 'open' && k.kind === 'gangShort')) return;
    const late = v.slack < -MGR_MARGIN;
    if (!late && freeGangs(sim) <= 0) continue;
    const cs = gangChoices(sim, v);
    if (cs.length < 2) continue;
    const pick = npcPick(v, cs);
    if (sim.manager && sim.cardsAll) { if (late || pick) raiseGangCard(sim, v, cs, pick); return; }
    if (!pick) continue;
    const err = act(sim, pick, 'Shift manager');
    if (err) { sim.log('ops', `Shift manager: can't ${pick.kind} for ${v.call.name}: ${err}`); continue; }
    m.quietUntil[v.b] = sim.t + MGR_COOLDOWN;
    return; // one move a look: the next look sees its effect in the forecast
  }
}

function stale(sim: Sim, k: Card): boolean {
  const call = sim.calls[sim.berths[k.berth].call];
  return !call || call.status !== 'working' || sim.berths[k.berth].cranes.every((c) => !usable(sim, c));
}

const ship = (n: string) => n.replace(/^MV /, '');

function theirsText(sim: Sim, c: GangChoice): string | undefined {
  if (!c.theirs) return c.kind === 'move' ? `${sim.cranes[c.from].name} has no ship to work` : undefined;
  const o = sim.berths[c.theirs.b], call = sim.calls[o.call];
  const win = Number.isFinite(c.theirs.deadline) ? ` (last box by ${hhmm(c.theirs.deadline)})` : '';
  return `${o.name}: ${ship(call.name)} last box ~${hhmm(c.theirs.before)} → ~${hhmm(c.theirs.after)}${win}`;
}

function raiseGangCard(sim: Sim, v: View, cs: GangChoice[], pick: GangChoice | null): void {
  const key = `gangShort:${v.b}:${Math.floor(sim.t / 1800)}`;
  if (sim.cardKeys.has(key)) return;
  sim.cardKeys.add(key);
  const berth = sim.berths[v.b];
  const label = (c: GangChoice) => c.kind === 'free' ? `Send the free gang to ${sim.cranes[c.target].name}`
    : c.kind === 'move' ? `${sim.cranes[c.from].name}'s gang to ${sim.cranes[c.target].name}`
    : c.kind === 'callout' ? `Call out a gang for ${sim.cranes[c.target].name}` : 'Leave it';
  const detail = (c: GangChoice) => c.kind === 'free' ? `a gang paid for and standing: it walks over, on at ~${hhmm(c.at)}`
    : c.kind === 'move' ? `it finishes its bay in hand, walks over: on at ~${hhmm(c.at)}`
    : c.kind === 'callout' ? `in at ~${hhmm(c.at)}, paid at least ${CALLOUT_MIN / 3600} h at overtime rate`
    : `${berth.name.toLowerCase()} works on with the gangs it has`;
  // Owner (2026-12-27): your call, not the computer's. Unanswered, nothing changes ("leave it"); the usual pick is marked.
  const options: CardOption[] = cs.slice(0, 4).concat(cs.length > 4 ? [cs[cs.length - 1]] : []).map((c) => ({
    id: c.id, label: label(c), detail: `${pick && c.id === pick.id ? 'the usual call: ' : ''}${detail(c)}`, finish: Number.isFinite(c.finish) ? c.finish : null, labour: null,
    ...(c.cost ? { cost: `£${c.cost.toLocaleString('en-GB')} overtime` } : {}),
    ...(theirsText(sim, c) ? { theirs: theirsText(sim, c) } : {}),
  }));
  const tide = v.call.tide ? sim.inBerth(v.b, () => tideText(tideOutcome(sim, v.call, plansFresh(sim)), v.call)) : '';
  const due = Number.isFinite(v.deadline) ? `last box due ${hhmm(v.deadline)}` : 'no window';
  const target = pick ?? cs[0];
  const card: Card = {
    id: sim.cards.length, kind: 'gangShort', t: sim.t, berth: v.b, crane: target.target >= 0 ? target.target : berth.cranes[0].id,
    cranes: [...new Set(cs.flatMap((c) => [c.target, c.from]).filter((k) => k >= 0))], pos: -1, other: -1,
    title: `${berth.name} needs a gang.`,
    text: `${v.call.name}: forecast ~${hhmm(v.finish)}, ${due}${tide ? `: ${tide}` : ''}. ${sim.berths[v.b].cranes.filter((c) => usable(sim, c)).map((c) => c.name).join(', ')} stand${sim.berths[v.b].cranes.filter((c) => usable(sim, c)).length === 1 ? 's' : ''} with no gang.`,
    options, def: 'leave', weighty: v.slack < -MGR_MARGIN, spread: Number.isFinite(v.finish) ? sim.inBerth(v.b, () => spreadNow(sim, v.finish)) : 0,
    expires: sim.t + MGR_EXPIRES, status: 'open', answer: null, tAnswer: -1, key,
  };
  sim.cards.push(card);
  sim.log('ops', `${berth.name} asks the shift manager: ${card.title}`);
  sim.radio.announce(`${berth.name} supervisor`, `${card.title} ${card.text}`, card.weighty ? 'warn' : 'info', sim.cranes[card.crane] ?? null);
}

/** Answer a manager's gang call (you, or its default when it expires). */
export function applyGangCard(sim: Sim, k: Card, option: string, byYou: boolean): void {
  k.status = byYou ? 'answered' : 'expired';
  k.answer = option; k.tAnswer = sim.t;
  const o = k.options.find((x) => x.id === option);
  sim.log('ops', `${byYou ? 'Shift manager' : 'No answer from the shift manager'}: ${k.title} ${o?.label ?? option}`);
  sim.mgr.quietUntil[k.berth] = sim.t + MGR_COOLDOWN;
  if (option === 'leave') return;
  const v = view(sim, k.berth);
  if (!v) return;
  // Re-pick from the choices now (the gang it named, to the best crane now).
  const c = gangChoices(sim, v).find((x) => x.id === option);
  const err = c ? act(sim, c, byYou ? 'Shift manager' : 'Shift manager (default)') : 'no longer possible';
  if (err) sim.log('ops', `Shift manager: can't: ${err}`);
}

export const newMgr = (): MgrState => ({ next: 0, quietUntil: [] });
