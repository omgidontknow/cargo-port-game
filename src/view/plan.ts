/**
 * Act I · 4: the controller plans the crane split before work starts (owner, 2026-12-22: "player must plan the
 * split"). The bay list comes in as she approaches; tap a bay, then the crane that works it. The forecast for the
 * draft is the planner's own (the same one the lanes use). Sending it is a command (PLAN_SPLIT); the draft is view
 * state only. Once work starts the lanes take over.
 */
import type { Sim } from '../sim/sim';
import { draftPlans, lastBox, spreadNow } from '../sim/quay/forecast';
import { stripFrame, type Frame } from './lanes';
import { labourAhead, labourPaid } from '../sim/quay/labour';
import { posLabel } from '../sim/vessel';
import { CRANE_TINT } from './cranes';
import { CRANE_GAP } from '../sim/sim';
import { shiftChanges } from '../data/shifts';
import { hhmm } from '../sim/quay/supervisor';

const term = (key: string, label: string) => `<span class="term" data-term="${key}" title="">${label}</span>`;

export interface PlanUi {
  /** Crane id -> positions, west to east (the draft). Null until the bay list is in. */
  groups: number[][] | null;
  sel: number | null;
  /** While dragging a bay over a lane (`to`: crane, -1 = back to the bays to plan; `at`: place in its order). */
  drag: { pos: number; to: number; at?: number } | null;
}

/** The planning panel shows from the bay list's arrival until work starts. */
export function planWanted(sim: Sim): boolean {
  const call = sim.calls[sim.activeCall];
  return sim.playerSplit && !!call && sim.workFrom >= 0 && (call.status === 'approaching' || call.status === 'alongside');
}

/** The draft as the sim holds it (once sent) or empty. */
export function planInit(sim: Sim): number[][] {
  return sim.cranes.map((cr) => (sim.splitSent ? sim.cranePositions(cr) : []));
}

/** Give position `pos` to crane `to` (-1: take it back), keeping each crane's bays west to east. */
export function planGive(groups: number[][], pos: number, to: number, at?: number): number[][] {
  const g = groups.map((l) => l.filter((p) => p !== pos));
  if (to < 0) return g;
  // Dropped at a place in its order; tapped: in place west to east among the bays it has.
  const k = at !== undefined ? Math.max(0, Math.min(at, g[to].length)) : (() => { const i = g[to].findIndex((p) => p > pos); return i < 0 ? g[to].length : i; })();
  g[to] = [...g[to].slice(0, k), pos, ...g[to].slice(k)];
  return g;
}

/** The last drawn time line (without a drag), for where a drop lands. */
let geo: { T0: number; span: number; mids: { pos: number; mid: number }[][] } | null = null;
/** Where a drop at `frac` (0..1 across crane `crane`'s track) puts bay `pos` in that crane's order. */
export function planDropAt(crane: number, pos: number, frac: number): number {
  if (!geo) return Number.MAX_SAFE_INTEGER;
  const t = geo.T0 + frac * geo.span;
  return (geo.mids[crane] ?? []).filter((c) => c.pos !== pos && c.mid < t).length;
}

const mins = (s: number) => Math.round(s / 60);
const signed = (m: number) => (m > 0 ? `+${m}` : m < 0 ? `−${-m}` : '±0');
/** The time line's scale per ship, fixed once shown (as on the lanes), so two drafts compare at a glance. */

/**
 * The plan as crane lanes (owner: "the split planner should look like the normal lanes, otherwise it's not possible to
 * compare different plans"): each crane's bays on the time line at the planner's forecast for the draft, with the
 * waits, the joining crane, the window and the shift change. Bays with no crane yet wait in a strip above.
 */
/** The planner's own time line needs: from just before the gangs come on to past the window and the latest finish. */
export function planNeeds(sim: Sim, ui: PlanUi): { T0: number; far: number } {
  const call = sim.calls[sim.activeCall];
  const ends = draftPlans(sim, ui.groups ?? planInit(sim)).map((p) => p.end).filter(Number.isFinite);
  const T0 = Math.min(sim.t, sim.workFrom - 15 * 60);
  return { T0, far: Math.max(T0 + 4 * 3600, ...(call.deadline > 0 ? [call.deadline + 20 * 60] : []), ...ends.map((e) => e + 15 * 60)) };
}

/** `frame`: a time line shared with the other berth's lanes shown with the planner (owner: "align the timings"). */
export function planHtml(sim: Sim, ui: PlanUi, frame?: Frame): string {
  const call = sim.calls[sim.activeCall];
  const base = ui.groups ?? planInit(sim);
  // Dragging: the lanes show the draft with the bay dropped there (the what-if), against the draft as it is.
  const groups = ui.drag ? planGive(base, ui.drag.pos, ui.drag.to, ui.drag.at) : base;
  const baseLast = ui.drag ? lastBox(draftPlans(sim, base)) : NaN;
  const byPos = sim.workByPos();
  const owner = new Map<number, number>();
  groups.forEach((g, c) => g.forEach((p) => owner.set(p, c)));
  const left = [...byPos.keys()].filter((p) => !owner.has(p));
  const moves = (p: number) => (byPos.get(p) ?? []).filter((id) => sim.wis[id].kind === 'DSCH' || sim.wis[id].kind === 'LOAD');
  const plans = draftPlans(sim, groups);
  const last = lastBox(plans);
  const full = !left.length && Number.isFinite(last);
  const lvOf = (t: number) => (call.deadline < 0 || !Number.isFinite(t) ? 'info' : call.deadline - t >= 15 * 60 ? 'good' : t <= call.deadline ? 'warn' : 'bad');

  let h = `<h3 class="lnh">${term('CraneSplit', 'Crane split')} <span class="who mine">yours to plan</span><span class="grow"></span></h3>`;
  // The draft against the split already sent (if it differs): the comparison the owner asked for.
  const sent = sim.splitSent ? planInit(sim) : null;
  const differs = !!sent && sent.some((g, c) => g.join() !== groups[c].join());
  const sentLast = differs ? lastBox(draftPlans(sim, sent!)) : NaN;
  if (full) {
    const spare = call.deadline > 0 ? mins(call.deadline - last) : 0;
    const lab = labourPaid(sim.kpi) + labourAhead(sim, plans);
    const vs = differs && Number.isFinite(sentLast) ? ` <span class="dim">(sent split ~${hhmm(sentLast)}: <b class="${last < sentLast ? 'gain' : last > sentLast ? 'loss' : ''}">${signed(mins(last - sentLast))} min</b>)</span>` : '';
    h += `<div class="lsum lv-${lvOf(last)}"><span>last box ~${hhmm(last)} <small>±${mins(spreadNow(sim, last))}</small>${call.deadline > 0 ? ` · by ${hhmm(call.deadline)} <b>${spare >= 0 ? `${spare} min spare` : `${-spare} min late`}</b>` : ''}${vs}</span><span class="lab" title="Gang-hours this split would pay: each gang a whole 8 h shift, overtime at ×1.5">${term('GangHour', 'labour')} ~${Math.round(lab)} gang-h</span></div>`;
  } else {
    h += `<div class="lsum lv-info"><span>${left.length} of ${byPos.size} bays still to give to a crane${call.deadline > 0 ? ` · window: last box by ${hhmm(call.deadline)}` : ''}</span></div>`;
  }
  const start = hhmm(sim.workFrom);
  h += `<div class="pstat">${sim.splitSent
    ? `Split sent. You can change it and send again until the gangs start at ${start}; after that, on the lanes.`
    : call.status === 'alongside' && sim.t >= sim.workFrom
      ? `<b class="bad">The gangs are standing by (and paid): no split, no work.</b>`
      : `Gangs on at ${start}. No split, no work. Drag each bay onto the lane of the crane to work it.`}</div>`;

  // Bays with no crane yet, west to east.
  {
    h += `<div class="pship${ui.drag?.to === -1 ? ' drop' : ''}" data-crane="-1"><span class="pend">W</span>`;
    for (const p of left) {
      const mv = moves(p), off = mv.filter((id) => sim.wis[id].kind === 'DSCH').length, hold = mv.filter((id) => !sim.wis[id].deck).length;
      h += `<div class="pbay mv${ui.sel === p ? ' sel' : ''}" role="button" data-pos="${p}" data-action="plan.bay:${p}" title="Bay ${posLabel(call, p)}: ${mv.length} moves (${off} off, ${mv.length - off} on), ${hold} in the hold"><b>${posLabel(call, p)}</b><small>${mv.length}</small></div>`;
    }
    if (!left.length) h += '<span class="pend grow">All bays planned · drop one here to take it back</span>';
    h += '<span class="pend">E</span></div>';
  }

  // The time line: from just before the gangs come on to past the window and the latest finish.
  // The fixed window every strip shows (owner), or the one shared with the strips beside it.
  const { T0, T1 } = frame ?? stripFrame(Math.min(sim.t, sim.workFrom - 15 * 60));
  const span = T1 - T0;
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - T0) / (T1 - T0)) * 100));
  const dlIn = call.deadline > 0 && call.deadline >= T0 && call.deadline <= T1;
  const shs = shiftChanges(T0, T1);
  const near = (t: number, u: number, f: number) => Math.abs(t - u) <= f * (T1 - T0);
  h += '<div class="laxis">';
  for (let t = Math.ceil((T0 + 0.04 * (T1 - T0)) / 3600) * 3600; t < T1 - 0.04 * (T1 - T0); t += 3600) if ((call.deadline < 0 || !near(t, call.deadline, 0.11)) && !shs.some((u) => near(t, u, 0.09))) h += `<span style="left:${pct(t)}%">${hhmm(t)}</span>`;
  // A shift change close to the window: both labels, each off the far side of its line (as on the lanes).
  const dlNear = (u: number) => call.deadline > 0 && near(u, call.deadline, 0.12);
  for (const u of shs) h += `<span class="sh${dlNear(u) ? (u > call.deadline ? ' ar' : ' al') : ''}" style="left:${pct(u)}%" title="">${term('Shift', `shift ${hhmm(u)}`)}</span>`;
  const dlSide = shs.filter(dlNear).map((u) => (u > call.deadline ? ' al' : ' ar'))[0] ?? '';
  if (dlIn) h += `<span class="dl${dlSide}" style="left:${pct(call.deadline)}%" title="">${term('BerthWindow', `by ${hhmm(call.deadline)}`)}</span>`;
  h += '</div>';

  // The berth is taken but no bay can be worked yet (BACKLOG #74).
  const along = call.status === 'alongside';
  const deadFrom = Math.max(T0, along ? (call.tAllFast >= 0 ? call.tAllFast : sim.t) : Math.max(sim.t, call.tApproach));
  const dead = sim.workFrom > deadFrom ? {
    from: deadFrom,
    lab: along ? `alongside · no work till ${start}` : `berthing · no work till ${start}`,
    tip: `${call.name} ${along ? 'is alongside' : 'is coming alongside'} but no bay can be worked until ${start}: lines made fast, gangway down, lashers unlashing, then the gangs come on.`,
  } : null;
  const isLongEnd = full ? last : NaN;
  for (const cr of sim.quayCranes) {
    const g = groups[cr.id], pl = plans[cr.id];
    const n = g.reduce((a, p) => a + moves(p).length, 0);
    const tint = `--c:${CRANE_TINT[cr.id % CRANE_TINT.length]}`;
    const isLong = Number.isFinite(pl.end) && pl.end === isLongEnd && plans.filter((q) => q.chips.length).length > 1;
    const from = cr.joinAt >= 0 ? sim.maint?.crane === cr.id ? `maintenance, engineers say ~${hhmm(cr.joinAt)}` : `${term('Gang', 'gang on')} ${hhmm(cr.joinAt)}` : `from ${start}`;
    const fc = g.length ? `${isLong ? `<b class="lg">${term('LongCrane', 'long')}</b> ` : ''}${n} moves · done ~${Number.isFinite(pl.end) ? hhmm(pl.end) : '–'}` : cr.joinAt >= 0 ? 'no bays: its gang stands idle (paid)' : 'no bays';
    const give = ui.sel !== null && !sim.planReach(cr, ui.sel) && owner.get(ui.sel) !== cr.id;
    h += `<div class="lane${give || ui.drag?.to === cr.id ? ' drop' : ''}" style="${tint}"><div class="lhd"><b class="nm">${cr.name}</b><span class="st">${from}</span><span class="fc${isLong ? ' long' : ''}">${fc}</span></div>`;
    h += `<div class="track" data-crane="${cr.id}"${give ? ` data-action="plan.give:${cr.id}" title="Give bay ${posLabel(call, ui.sel!)} to ${cr.name}"` : ''}>`;
    let right = 0;
    // BACKLOG #74 (owner): the stretch where the ship has the berth (or is coming alongside) but no bay can be
    // worked yet: lines made fast, gangway, lashers unlashing, until the gangs come on. REAL: cargo work starts after
    // all fast and the lashers' release (02_DOMAIN_REFERENCE); the length is the scenario's (SIMPLIFIED).
    if (dead && sim.workFrom > dead.from) {
      const l = pct(dead.from), r = pct(sim.workFrom);
      if (r - l >= 0.5) h += `<div class="band dead" style="left:${l}%;width:${r - l}%" title="${dead.tip}"><span>${r - l >= 22 ? dead.lab : r - l >= 9 ? 'no work yet' : ''}</span></div>`;
    }
    if (cr.joinAt >= 0) {
      const l = pct(sim.workFrom), r = Math.max(l + 4, pct(cr.joinAt));
      h += `<div class="band" style="left:${l}%;width:${r - l}%" title="${cr.name}: ${sim.maint?.crane === cr.id ? 'in planned maintenance (overrunning); the engineers expect it back at' : 'its gang comes on at'} ${hhmm(cr.joinAt)}"><span>${r - l >= 9 ? `${sim.maint?.crane === cr.id ? 'maint. till' : 'joins'} ${hhmm(cr.joinAt)}` : hhmm(cr.joinAt)}</span></div>`;
      right = r;
    }
    for (const c of pl.chips) {
      const l = Math.max(pct(c.start), right), r = Math.max(pct(c.end), l + 0.8);
      right = r;
      const tiny = r - l < 7 ? ' tiny' : '';
      h += `<div class="chip mv${tiny}${ui.sel === c.pos ? ' sel' : ''}${ui.drag?.pos === c.pos ? ' pv' : ''}" role="button" data-pos="${c.pos}" data-action="plan.bay:${c.pos}" style="left:${l}%;width:${r - l}%" title="Bay ${c.label} · ${c.moves} moves · ~${hhmm(c.start)}–${hhmm(c.end)} · tap to give it to another crane"><b>${c.label}</b><small>${c.moves}</small></div>`;
    }
    for (const w of pl.waits) {
      const l = pct(w.start), r = pct(w.end);
      if (r - l < 0.5) continue;
      const nm = sim.cranes[w.by]?.name ?? '';
      h += `<div class="band wt" style="left:${l}%;width:${r - l}%" title="${cr.name} waits ~${mins(w.end - w.start)} min for ${nm} to clear the rail (cranes keep ${CRANE_GAP} m apart)"><span>${r - l >= 9 ? `waits ${nm}` : ''}</span></div>`;
    }
    for (const f of pl.feed) {
      const l = pct(f.start), r = pct(f.end);
      if (r - l < 0.5) continue;
      h += `<div class="band wt" style="left:${l}%;width:${r - l}%" title="${cr.name}'s loads wait ~${mins(f.end - f.start)} min for the yard (RS${f.zone + 1}'s zone)"><span>${r - l >= 9 ? `yard RS${f.zone + 1}` : ''}</span></div>`;
    }
    for (const u of shs) h += `<i class="vl sh" style="left:${pct(u)}%"></i>`;
    if (dlIn) h += `<i class="vl dl" style="left:${pct(call.deadline)}%"></i>`;
    if (full && last <= T1) h += `<i class="vl lb lv-${lvOf(last)}" style="left:${pct(last)}%"></i>`;
    if (Number.isFinite(pl.end) && pl.end > T1 && pl.chips.length) h += `<span class="ovf" title="${cr.name}'s bays run past this strip: done ~${hhmm(pl.end)}">→ ${hhmm(pl.end)}</span>`;
    h += `<i class="vl now" style="left:${pct(sim.workFrom)}%" title="Gangs on ${start}"></i></div></div>`;
  }

  if (!ui.drag) geo = { T0, span, mids: plans.map((p) => p.chips.map((c) => ({ pos: c.pos, mid: (c.start + c.end) / 2 }))) };

  // A bay selected: each crane it could go to, with what that does to the last box (the comparison, before you choose).
  if (ui.drag) {
    const d = Number.isFinite(last) && Number.isFinite(baseLast) ? mins(last - baseLast) : null;
    h += `<div class="lsel">${ui.drag.to < 0 ? `Drop here: bay ${posLabel(call, ui.drag.pos)} back to the bays to plan` : `Drop here: bay ${posLabel(call, ui.drag.pos)} to ${sim.cranes[ui.drag.to].name}${Number.isFinite(last) ? `: last box ~${hhmm(last)}${d !== null ? ` (${signed(d)} min)` : ''}` : ''}`}</div>`;
  } else if (ui.sel !== null && byPos.has(ui.sel)) {
    const p = ui.sel, mv = moves(p);
    const btns = sim.quayCranes.map((cr) => {
      const why = sim.planReach(cr, p);
      if (owner.get(p) === cr.id) return `<button class="pgive on" style="--c:${CRANE_TINT[cr.id % CRANE_TINT.length]}" disabled>${cr.name} (now)</button>`;
      const f = lastBox(draftPlans(sim, planGive(groups, p, cr.id)));
      const fills = left.length === (owner.has(p) ? 0 : 1);
      const d = full && Number.isFinite(f) ? mins(f - last) : null;
      const txt = Number.isFinite(f) && (full || fills) ? `${cr.name}: last box ~${hhmm(f)}${d !== null ? ` (${signed(d)} min)` : ''}` : cr.name;
      return `<button data-action="plan.give:${cr.id}" style="--c:${CRANE_TINT[cr.id % CRANE_TINT.length]}" class="pgive${d !== null && d < 0 ? ' gain' : d !== null && d > 0 ? ' loss' : ''}"${why ? ` disabled title="${why}"` : ''}>${txt}</button>`;
    }).join('');
    h += `<div class="lsel">Bay ${posLabel(call, p)} (${mv.length} moves): ${btns}${owner.has(p) ? '<button class="small" data-action="plan.give:-1">Take back</button>' : ''}<button class="small" data-action="plan.bay:${p}">Done</button></div>`;
  } else {
    h += `<div class="lhint"><span><b class="grip">⠿</b> drag a bay onto a crane's lane (or along it to reorder), or tap it to compare cranes.</span>Lines: <i class="k now"></i>gangs on <i class="k lb"></i>last box${call.deadline > 0 ? ' <i class="k dl"></i>window' : ''}${shs.length ? ' <i class="k sh"></i>shift change' : ''}</div>`;
  }
  h += `<div class="psend"><button class="primary" data-action="plan.send"${left.length ? ' disabled title="Give every bay to a crane first"' : ''}>${sim.splitSent ? 'Send the new split' : 'Send the split'}</button>${groups.some((x) => x.length) ? '<button class="small" data-action="plan.clear">Clear</button>' : ''}</div>`;
  return h;
}
