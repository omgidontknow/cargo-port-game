import { expect, test } from 'vitest';
import { Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { makeQuayBot } from '../src/game/bots';
import { checkInvariants } from '../src/sim/invariants';
import { incomingFree, lastBox, plansIncoming } from '../src/sim/quay/forecast';

// BACKLOG #79: plan a crane of the next berth before calling it over (now, or when free there). #85: bays for a
// crane whose gang is on its way.
const send = (sim: Sim, cmd: Parameters<Sim['dispatch']>[0]): string => {
  const n = sim.events.length;
  sim.dispatch(cmd);
  sim.step();
  return sim.events.slice(n).map((e) => e.msg).join(' / ');
};
function runTo(sim: Sim, t: number, each?: (s: Sim) => void): string[] {
  const bot = makeQuayBot('leave', 1);
  const errs: string[] = [];
  while (sim.t < t) {
    each?.(sim);
    bot.step(sim, (c) => sim.dispatch(c));
    sim.step();
    if (sim.tick % 600 === 0) errs.push(...checkInvariants(sim));
  }
  return errs;
}
/** STS2's untouched bays, east end first (the ones STS3 can take). */
const spare = (sim: Sim) => { const c2 = sim.cranes[1]; return sim.cranePositions(c2, c2.seqIdx).filter((p) => sim.movable(c2, p)).sort((a, b) => b - a); };

test('bays planned for STS3 before the call become its plan when it joins (called now)', () => {
  const sim = new Sim(scenarioById('quay-two'), 1);
  runTo(sim, 30 * 60);
  const pos = spare(sim)[0];
  expect(send(sim, { type: 'PLAN_INCOMING', crane: 2, pos: [pos] })).toMatch(/planned for STS3 once it comes/);
  expect(sim.cranes[2].planned).toEqual([pos]);
  // The what-if: STS3 takes it, so STS2's lane loses it, and the forecast is a real time.
  const pl = plansIncoming(sim, sim.cranes[2], [pos], incomingFree(sim, sim.cranes[2], true));
  expect(pl[2].chips.map((c) => c.pos)).toEqual([pos]);
  expect(pl[1].chips.some((c) => c.pos === pos)).toBe(false);
  expect(Number.isFinite(lastBox(pl))).toBe(true);
  send(sim, { type: 'CALL_CRANE', crane: 2 });
  expect(sim.cranes[2].handTo).toBe(0);
  const errs = runTo(sim, 150 * 60);
  expect(errs).toEqual([]);
  expect(sim.cranes[2].berth).toBe(0);
  expect(sim.events.some((e) => /STS3 joins .*takes your planned bays/.test(e.msg))).toBe(true);
  // It works that bay (in its list, or done by it), and your split stands.
  const call = sim.calls[sim.berths[0].call];
  expect(sim.wis.some((w) => w.call === call.id && w.crane === 2 && call.bays[w.bay].pos === pos)).toBe(true);
  expect(sim.splitOverride).toBe(true);
});

test('called when free, STS3 keeps its bays at berth 2 and comes once they are done; a call can be taken back', () => {
  const sim = new Sim(scenarioById('quay-two'), 1);
  runTo(sim, 30 * 60);
  const before = sim.cranePositions(sim.cranes[2], sim.cranes[2].seqIdx).length;
  expect(send(sim, { type: 'CALL_CRANE', crane: 2, when: 'free' })).toMatch(/STS3 to come to berth 1 once its bays at berth 2 are done/);
  expect(sim.cranes[2].handTo ?? -1).toBe(-1);
  expect(send(sim, { type: 'CALL_CRANE', crane: 2, when: 'free' })).toMatch(/already called/);
  runTo(sim, 35 * 60);
  expect(sim.cranes[2].berth).toBe(1);
  expect(sim.cranePositions(sim.cranes[2], sim.cranes[2].seqIdx).length).toBeGreaterThan(0);
  expect(before).toBeGreaterThan(0);
  // Taken back, then called again: it goes when its last bay there is done.
  expect(send(sim, { type: 'CANCEL_CALL', crane: 2 })).toMatch(/call for STS3 taken back/);
  expect(sim.pendingHands.some((h) => h.crane === 2)).toBe(false);
  send(sim, { type: 'CALL_CRANE', crane: 2, when: 'free' });
  let leftAt = -1;
  // Until it goes, it keeps working its bays at berth 2; it goes once it has none left there.
  let arrived = false, lastBays = -1;
  const errs = runTo(sim, 4 * 3600, (s) => {
    const c = s.cranes[2];
    if (leftAt < 0 && (c.handTo === 0 || c.berth === 0)) { leftAt = s.t; expect(lastBays).toBe(0); }
    if (leftAt < 0) lastBays = c.seq.length - c.seqIdx;
    if (c.berth === 0) arrived = true;
  });
  expect(errs).toEqual([]);
  expect(leftAt).toBeGreaterThan(0);
  expect(arrived).toBe(true);
  expect(sim.events.some((e) => /Controller: STS3 to berth 1 once its bay in hand is done/.test(e.msg))).toBe(true);
});

test('a started bay can\'t be planned for an incoming crane; a crane that can\'t come can\'t be planned', () => {
  const sim = new Sim(scenarioById('quay-two'), 1);
  runTo(sim, 30 * 60);
  const c1 = sim.cranes[0];
  const started = sim.cranePositions(c1, c1.seqIdx).find((p) => !sim.movable(c1, p))!;
  expect(started).toBeDefined();
  expect(send(sim, { type: 'PLAN_INCOMING', crane: 2, pos: [started] })).toMatch(/already started/);
  expect(send(sim, { type: 'PLAN_INCOMING', crane: 3, pos: [spare(sim)[0]] })).toMatch(/can't come/);
});

test('#85: a bay given to a crane whose gang is on its way is worked by it when it joins, without a re-split', () => {
  const sim = new Sim(scenarioById('quay-night'), 1);
  // Act I · 5: STS3 is in maintenance, due back later; give it a bay before then.
  let given = -1;
  const errs = runTo(sim, 5 * 3600, (s) => {
    const c3 = s.cranes[2];
    if (given >= 0 || s.calls[s.activeCall]?.status !== 'working' || c3.active || c3.joinAt < 0) return;
    const c2 = s.cranes[1];
    const ps = s.cranePositions(c2, c2.seqIdx).filter((p) => s.movable(c2, p));
    if (ps.length < 2) return;
    const pos = Math.max(...ps);
    expect(s.canMovePos(pos, 2)).toMatch(/not working this ship/); // the sim's own rules: no
    expect(s.canMovePos(pos, 2, undefined, true)).toBeNull(); // the player: yes
    s.dispatch({ type: 'MOVE_POS', pos, crane: 2 });
    given = pos;
  });
  expect(errs).toEqual([]);
  expect(given).toBeGreaterThanOrEqual(0);
  expect(sim.events.some((e) => /STS3 joins .*works the bays you gave it/.test(e.msg))).toBe(true);
  const call = sim.calls[sim.activeCall];
  expect(sim.wis.some((w) => w.call === call.id && w.crane === 2 && call.bays[w.bay].pos === given && w.status === 'DONE')).toBe(true);
});

test('#83: in the manager seat, a neighbour\'s crane is called to the berth you stepped into', () => {
  const sim = new Sim(scenarioById('mgr-night'), 1);
  // Step in at a berth with a ship being worked and a neighbour whose end crane could come.
  let done = false;
  while (!done && sim.t < 4 * 3600) {
    sim.step();
    if (sim.tick % 600) continue;
    for (const b of sim.berths) {
      const call = sim.calls[b.call];
      if (!call || call.status !== 'working') continue;
      for (const n of [sim.berths[b.id - 1], sim.berths[b.id + 1]]) {
        if (!n || n.cranes.length < 2) continue;
        const cr = n.id < b.id ? n.cranes[n.cranes.length - 1] : n.cranes[0];
        if (cr.handTo !== undefined && cr.handTo >= 0) continue;
        expect(send(sim, { type: 'CALL_CRANE', crane: cr.id, to: b.id, when: 'free' })).toMatch(/step in at/);
        send(sim, { type: 'STEP_IN', berth: b.id });
        expect(send(sim, { type: 'CALL_CRANE', crane: cr.id, to: b.id, when: 'free' })).toMatch(new RegExp(`${cr.name} to come to ${b.name.toLowerCase()}`));
        expect(sim.pendingHands.some((h) => h.crane === cr.id && h.to === b.id && h.free)).toBe(true);
        done = true; break;
      }
      if (done) break;
    }
  }
  expect(done).toBe(true);
});
