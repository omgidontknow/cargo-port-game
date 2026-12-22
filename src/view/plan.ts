/**
 * Act I · 4: the controller plans the crane split before work starts (owner, 2026-12-22: "player must plan the
 * split"). The bay list comes in as she approaches; tap a bay, then the crane that works it. The forecast for the
 * draft is the planner's own (the same one the lanes use). Sending it is a command (PLAN_SPLIT); the draft is view
 * state only. Once work starts the lanes take over.
 */
import type { Sim } from '../sim/sim';
import { draftPlans, lastBox, spreadNow } from '../sim/quay/forecast';
import { labourAhead, labourPaid } from '../sim/quay/labour';
import { posLabel } from '../sim/vessel';
import { CRANE_TINT } from './cranes';
import { hhmm } from '../sim/quay/supervisor';

const term = (key: string, label: string) => `<span class="term" data-term="${key}" title="">${label}</span>`;

export interface PlanUi {
  /** Crane id -> positions, west to east (the draft). Null until the bay list is in. */
  groups: number[][] | null;
  sel: number | null;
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
export function planGive(groups: number[][], pos: number, to: number): number[][] {
  const g = groups.map((l) => l.filter((p) => p !== pos));
  if (to >= 0) g[to] = [...g[to], pos].sort((a, b) => a - b);
  return g;
}

const mins = (s: number) => Math.round(s / 60);

export function planHtml(sim: Sim, ui: PlanUi): string {
  const call = sim.calls[sim.activeCall];
  const groups = ui.groups ?? planInit(sim);
  const byPos = sim.workByPos();
  const owner = new Map<number, number>();
  groups.forEach((g, c) => g.forEach((p) => owner.set(p, c)));
  const left = [...byPos.keys()].filter((p) => !owner.has(p));
  const moves = (p: number) => (byPos.get(p) ?? []).filter((id) => sim.wis[id].kind === 'DSCH' || sim.wis[id].kind === 'LOAD');
  const plans = draftPlans(sim, groups);
  const last = lastBox(plans);
  const full = !left.length && Number.isFinite(last);

  let h = `<h3 class="lnh">${term('CraneSplit', 'Crane split')} <span class="who mine">yours to plan</span><span class="grow"></span></h3>`;
  if (full) {
    const spare = call.deadline > 0 ? mins(call.deadline - last) : 0;
    const lv = call.deadline < 0 ? 'info' : spare >= 15 ? 'good' : spare >= 0 ? 'warn' : 'bad';
    const lab = labourPaid(sim.kpi) + labourAhead(sim, plans);
    h += `<div class="lsum lv-${lv}"><span>last box ~${hhmm(last)} <small>±${mins(spreadNow(sim, last))}</small>${call.deadline > 0 ? ` · by ${hhmm(call.deadline)} <b>${spare >= 0 ? `${spare} min spare` : `${-spare} min late`}</b>` : ''}</span><span class="lab" title="Gang-hours this split would pay: each gang a whole 8 h shift, overtime at ×1.5">${term('GangHour', 'labour')} ~${Math.round(lab)} gang-h</span></div>`;
  } else {
    h += `<div class="lsum lv-info"><span>${left.length} of ${byPos.size} bays still to give to a crane${call.deadline > 0 ? ` · window: last box by ${hhmm(call.deadline)}` : ''}</span></div>`;
  }
  const start = hhmm(sim.workFrom);
  h += `<div class="pstat">${sim.splitSent
    ? `Split sent. You can change it and send again until the gangs start at ${start}; after that, on the lanes.`
    : call.status === 'alongside' && sim.t >= sim.workFrom
      ? `<b class="bad">The gangs are standing by (and paid): no split, no work.</b>`
      : `Gangs on at ${start}. No split, no work. Tap a bay, then the crane to work it.`}</div>`;

  // The ship, west to east: one cell per bay position, in its crane's colour.
  h += '<div class="pship"><span class="pend">W</span>';
  for (const [p, ids] of byPos) {
    const c = owner.get(p);
    const mv = moves(p), off = mv.filter((id) => sim.wis[id].kind === 'DSCH').length, hold = mv.filter((id) => !sim.wis[id].deck).length;
    const tint = c !== undefined ? `--c:${CRANE_TINT[c % CRANE_TINT.length]}` : '';
    h += `<div class="pbay${c !== undefined ? ' given' : ''}${ui.sel === p ? ' sel' : ''}" role="button" data-action="plan.bay:${p}" style="${tint}" title="Bay ${posLabel(call, p)}: ${mv.length} moves (${off} off, ${mv.length - off} on), ${hold} in the hold${ids.length > mv.length ? ', hatch covers' : ''}${c !== undefined ? ` · ${sim.cranes[c].name}` : ' · no crane yet'}"><b>${posLabel(call, p)}</b><small>${mv.length}</small><i>${c !== undefined ? sim.cranes[c].name : '–'}</i></div>`;
  }
  h += '<span class="pend">E</span></div>';

  if (ui.sel !== null && byPos.has(ui.sel)) {
    const p = ui.sel, mv = moves(p);
    const btns = sim.cranes.map((cr) => {
      const why = sim.planReach(cr, p);
      const on = owner.get(p) === cr.id;
      return `<button data-action="plan.give:${cr.id}" style="--c:${CRANE_TINT[cr.id % CRANE_TINT.length]}" class="pgive${on ? ' on' : ''}"${why ? ` disabled title="${why}"` : ''}>${cr.name}</button>`;
    }).join('');
    h += `<div class="lsel">Bay ${posLabel(call, p)} (${mv.length} moves): ${btns}${owner.has(p) ? '<button class="small" data-action="plan.give:-1">Take back</button>' : ''}<button class="small" data-action="plan.bay:${p}">Done</button></div>`;
  }

  // Each crane: its bays, moves and forecast finish.
  for (const cr of sim.cranes) {
    const g = groups[cr.id], pl = plans[cr.id];
    const n = g.reduce((a, p) => a + moves(p).length, 0);
    const from = cr.joinAt >= 0 ? `${term('Gang', 'gang on')} ${hhmm(cr.joinAt)}` : `from ${start}`;
    h += `<div class="plane" style="--c:${CRANE_TINT[cr.id % CRANE_TINT.length]}"><b class="nm">${cr.name}</b><span class="st">${from}</span><span class="pb">${g.length ? g.map((p) => posLabel(call, p)).join(' · ') : 'no bays'}</span><span class="fc">${g.length ? `${n} moves · done ~${Number.isFinite(pl.end) ? hhmm(pl.end) : '–'}` : cr.joinAt >= 0 ? 'its gang stands idle (paid) if it joins with no bays' : ''}</span></div>`;
  }
  h += `<div class="psend"><button class="primary" data-action="plan.send"${left.length ? ' disabled title="Give every bay to a crane first"' : ''}>${sim.splitSent ? 'Send the new split' : 'Send the split'}</button>${groups.some((g) => g.length) ? '<button class="small" data-action="plan.clear">Clear</button>' : ''}</div>`;
  return h;
}
