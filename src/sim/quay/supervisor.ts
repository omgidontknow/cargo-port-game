/**
 * The berth supervisor (step B): an NPC who re-splits the ship between the cranes when something happens, and says
 * so on the radio. Plans on the planner's forecast, so it is blind to what a planner can't see (the yard, a jam, the
 * true repair time): imperfect in a learnable way (pillars §3.6). REAL: the shift / operations controller re-splits
 * live after a breakdown or a crane joining (domain §3). Thresholds INVENTED (A-036).
 */
import type { Crane, Sim } from '../sim';
import { posLabel } from '../vessel';
import { bestSplit, bestSplitPlans, cranePlans, lastBox } from './forecast';

/** A re-split must bring the ship's last box forward by at least this much (s). */
export const MIN_SAVING = 5 * 60;
/** After a re-split, drift checks wait this long (events don't). */
export const HOLD_OFF = 10 * 60;
/** How often the supervisor looks at the lanes for drift (s). */
export const CHECK_EVERY = 15 * 60;
/** Drift: the long crane forecast this much later than the next (s). */
export const DRIFT = 10 * 60;

export type SplitWhy = 'down' | 'repair' | 'join' | 'drift' | 'hand';

/** Time of day "03:25". */
export function hhmm(t: number): string {
  // A time before midnight of day one (a ship due at -30 min) reads 23:30, not "-1:-30" (owner, 2026-12-28).
  const d = ((Math.floor(t) % 86400) + 86400) % 86400;
  return `${String(Math.floor(d / 3600)).padStart(2, '0')}:${String(Math.floor((d % 3600) / 60)).padStart(2, '0')}`;
}

/** Called every tick (several cranes only). */
export function supervise(sim: Sim): void {
  const call = sim.calls[sim.activeCall];
  if (!call || call.status !== 'working') { sim.splitDue.length = 0; return; }
  // Act I · 4: the controller has the split all night. The supervisor reports what happened; it moves no bays.
  if (sim.playerSplit) { for (const d of sim.splitDue.splice(0)) report(sim, d.why, sim.cranes[d.crane] ?? null); return; }
  if (sim.splitDue.length) {
    sim.refreshPlanTimes();
    for (const due of sim.splitDue.splice(0)) consider(sim, due.why, sim.cranes[due.crane] ?? null);
    return;
  }
  if (sim.t < sim.nextSplitCheck) return;
  sim.nextSplitCheck = sim.t + CHECK_EVERY;
  if (sim.t - sim.lastSplitT < HOLD_OFF) return;
  // A breakdown call open: the controller is deciding; no drift re-split meanwhile.
  if (sim.cards.some((c) => c.status === 'open' && c.kind === 'breakdown')) return;
  const ends = cranePlans(sim).filter((p) => Number.isFinite(p.end)).map((p) => p.end).sort((a, b) => b - a);
  if (ends.length >= 2 && ends[0] - ends[1] > DRIFT) consider(sim, 'drift', null);
}

/** What the supervisor says when the split is the controller's (no suggestion: the lanes show the forecast). */
function report(sim: Sim, why: SplitWhy, cr: Crane | null): void {
  if (!cr) return;
  if (why === 'down') sim.radio.announce('Supervisor', `${cr.name} down, engineer says ~${Math.max(5, Math.round((cr.downGuess - sim.t) / 300) * 5)} min. Its bays wait unless you move them.`, 'warn', cr);
  else if (why === 'repair') sim.radio.announce('Supervisor', `${cr.name} back in service.`, 'info', cr);
  else if (why === 'join') sim.radio.announce('Supervisor', `${cr.name}'s gang is on.${cr.seq.length > cr.seqIdx ? '' : ' No bays for it yet: give it some on the lanes.'}`, cr.seq.length > cr.seqIdx ? 'info' : 'warn', cr);
}

/** Look at a fresh split; apply it if it saves enough (unless the player has the split), and say what happened. */
function consider(sim: Sim, why: SplitWhy, cr: Crane | null): void {
  if (!sim.supervisor) return;
  const call = sim.calls[sim.activeCall];
  const before = lastBox(cranePlans(sim));
  const { cranes, result } = bestSplit(sim);
  const saving = before - result.finish;
  const head = why === 'down' && cr ? `${cr.name} down, engineer says ~${Math.max(5, Math.round((cr.downGuess - sim.t) / 300) * 5)} min.`
    : why === 'repair' && cr ? `${cr.name} back in service.`
    : why === 'join' && cr ? `${cr.name} on.`
    : why === 'hand' ? 'Split back with me.'
    : (() => { const pl = cranePlans(sim).filter((p) => Number.isFinite(p.end)).sort((a, b) => b.end - a.end); return `${sim.cranes[pl[0].crane].name} running long (~${hhmm(pl[0].end)}).`; })();
  // Handed back: any saving at all is taken (the player asked for the supervisor's split).
  // BACKLOG #72 (owner, 2026-12-27): a crane joining takes bays only if the new split is no worse than leaving it
  // (under your split it still takes its share, #36: your split, your call).
  const worth = Number.isFinite(result.finish) && (why === 'join' ? sim.splitOverride || lastBox(bestSplitPlans(sim)) <= before : saving >= (why === 'hand' ? 1 : MIN_SAVING));
  if (!worth) {
    if (why === 'down' || why === 'join' || why === 'hand') sim.radio.announce('Supervisor', `${head} Split stays: ship ~${hhmm(before)}.`, why === 'down' ? 'warn' : 'info', cr);
    return;
  }
  // What would move, and to whom (a plan to say out loud).
  const owner = new Map<number, number>();
  for (const c of sim.quayCranes) for (const id of c.seq.slice(c.seqIdx)) owner.set(call.bays[sim.wis[id].bay].pos, c.id);
  const gets = new Map<number, number[]>();
  cranes.forEach((c, i) => { for (const p of result.groups[i]) if (owner.get(p) !== c.id) { if (!gets.has(c.id)) gets.set(c.id, []); gets.get(c.id)!.push(p); } });
  if (!gets.size) {
    if (why === 'join' && cr) sim.radio.announce('Supervisor', `${head} No bays free for ${cr.name} to take: ship ~${hhmm(before)}.`, 'info', cr);
    if (why === 'hand') sim.radio.announce('Supervisor', `${head} Split stays: ship ~${hhmm(before)}.`, 'info', null);
    return;
  }
  const what = [...gets.entries()].map(([to, ps]) => `${ps.map((p) => posLabel(call, p)).join(', ')} to ${sim.cranes[to].name}`).join('; ');
  if (sim.splitOverride) {
    // A crane joining under your split isn't left idle (BACKLOG #36): it takes its share; the rest of your split stays.
    const share = why === 'join' && cr ? gets.get(cr.id) ?? [] : [];
    const given = share.length ? sim.giveBays(cr!, share) : [];
    if (given.length) {
      const bays = given.map((p) => posLabel(call, p)).join(', ');
      sim.lastSplitT = sim.t;
      sim.splits.push({ t: sim.t, why, what: `${bays} to ${cr!.name}` });
      sim.log('ops', `Supervisor: ${cr!.name} joins your split, takes ${bays}`);
      sim.radio.announce('Supervisor', `${head} Your split stays; ${cr!.name} takes ${bays} so it isn't idle: ship ~${hhmm(lastBox(cranePlans(sim)))}.`, 'info', cr);
      return;
    }
    sim.radio.announce('Supervisor', `${head} I'd move ${what}: ship ~${hhmm(result.finish)}. Hand back the split?`, 'warn', cr);
    return;
  }
  sim.replan();
  sim.lastSplitT = sim.t;
  sim.splits.push({ t: sim.t, why, what });
  sim.log('ops', `Supervisor re-split (${why}): ${what}`);
  sim.radio.announce('Supervisor', `${head} Moving ${what}: ship ~${hhmm(lastBox(cranePlans(sim)))}.`, why === 'down' ? 'warn' : 'info', cr);
}
