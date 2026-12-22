/**
 * Step C, C4: the night-shift Act (quay controller). Its stint ends with the ship's last box; the debrief grades
 * time, labour, service and calls answered, and lists each call with what the forecast said.
 */
import { describe, expect, it } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { SCENARIOS, scenarioById } from '../src/sim/scenarios';
import { stintReport } from '../src/sim/stint';
import { labourPaid } from '../src/sim/quay/labour';

function play(seed: number, answer: 'none' | 'default'): Sim {
  const s = createSim(scenarioById('quay-night'), seed);
  planEven(s);
  const done = new Set<number>();
  while (!s.stintEnded && s.t < 12 * 3600) {
    s.step();
    if (answer === 'none') continue;
    for (const c of s.cards) if (c.status === 'open' && !done.has(c.id)) { done.add(c.id); s.dispatch({ type: 'ANSWER_CARD', id: c.id, option: c.def }); }
  }
  return s;
}

/** A bot controller's split: the even split by moves, sent as soon as the bay list is in. */
function planEven(s: Sim): void {
  while (s.workFrom < 0) s.step();
  s.dispatch({ type: 'PLAN_SPLIT', groups: s.evenGroups() });
  s.step();
}

describe('C4 night-shift Act', () => {
  it('is the fifth Act, with calls, a quay stint that ends with the ship, and a labour budget', () => {
    const acts = SCENARIOS.filter((x) => x.group === 'act');
    expect(acts.map((x) => x.id).indexOf('quay-night')).toBe(4);
    const sc = scenarioById('quay-night');
    expect(sc.name).toMatch(/^Act I · 5/);
    expect(sc.cards).toBe(true);
    expect(sc.stint?.role).toBe('quay');
    expect(sc.stint?.endsWithShip).toBe(true);
    expect(sc.stint?.labourBudget).toBeGreaterThan(0);
  });

  it('the stint ends with the last box, not before (must fail if it ends on the clock)', () => {
    const s = createSim(scenarioById('quay-night'), 1);
    planEven(s);
    while (s.calls[0]?.status !== 'working') s.step();
    s.run(3600);
    expect(s.stintEnded).toBe(false);
    while (!s.stintEnded && s.t < 12 * 3600) s.step();
    const c = s.calls[0];
    expect(s.stintEnded).toBe(true);
    expect(c.status).not.toBe('working');
    expect(s.t - c.tLastMove).toBeLessThan(60);
  });

  it('the debrief: four grades, the calls listed, labour against the budget', () => {
    const s = play(1, 'default');
    const r = stintReport(s)!;
    expect(r.role).toBe('quay');
    expect(r.over).toBe(true);
    expect(r.dims.map((d) => d.key)).toEqual(['time', 'labour', 'service', 'calls']);
    const decided = s.cards.filter((c) => c.status === 'answered' || c.status === 'expired');
    expect(decided.length).toBeGreaterThan(0);
    expect(r.calls.length).toBe(decided.length);
    expect(r.calls.join(' ')).toMatch(/Forecast then: ship ~\d\d:\d\d/);
    // Answered (even with the default): no points lost for calls.
    expect(r.dims.find((d) => d.key === 'calls')!.score).toBe(100);
    const labour = labourPaid(s.kpi);
    const lab = r.dims.find((d) => d.key === 'labour')!.score;
    if (labour > s.scenario.stint!.labourBudget!) expect(lab).toBeLessThan(100); else expect(lab).toBe(100);
    expect(r.lines.find((l) => l.label === 'Cost of the night')!.value).toMatch(/^£\d/);
  });

  it('calls left unanswered cost points (must fail if attention is free)', () => {
    const s = play(1, 'none');
    const r = stintReport(s)!;
    const missed = s.cards.filter((c) => c.status === 'expired').length;
    expect(missed).toBeGreaterThan(0);
    expect(r.dims.find((d) => d.key === 'calls')!.score).toBeLessThan(100);
    expect(r.calls.some((c) => /no answer: default/.test(c))).toBe(true);
  });

  it('no split, no work: the gangs stand by and the supervisor asks (must fail if the sim splits for you)', () => {
    const s = createSim(scenarioById('quay-night'), 1);
    s.run(90 * 60);
    expect(s.calls[0].status).toBe('alongside');
    expect(s.calls[0].moves).toBe(0);
    expect(s.cranes.every((c) => c.seq.length === 0)).toBe(true);
    expect(s.radio.calls.some((m) => /no crane split/.test(m.msg))).toBe(true);
    // Sent late: work starts at once, and the window has not moved.
    const dl = s.calls[0].deadline;
    s.dispatch({ type: 'PLAN_SPLIT', groups: s.evenGroups() });
    s.run(120);
    expect(s.calls[0].status).toBe('working');
    expect(s.calls[0].deadline).toBe(dl);
  });

  it('a split must give every bay to exactly one crane it can reach', () => {
    const s = createSim(scenarioById('quay-night'), 1);
    while (s.workFrom < 0) s.step();
    const g = s.evenGroups();
    const short = g.map((l, i) => (i === 0 ? l.slice(1) : l));
    expect(s.planSplit(short)).toMatch(/not given to a crane/);
    const twice = g.map((l, i) => (i === 1 ? [...l, g[0][0]] : l));
    expect(s.planSplit(twice)).toMatch(/two cranes/);
    expect(s.planSplit([[...g[0], 99], g[1], g[2]])).toMatch(/no work at position 99/);
    expect(s.planSplit([g[0], g[1]])).toMatch(/one list per crane/);
    expect(s.splitSent).toBe(false);
    expect(s.planSplit(g)).toBeNull();
    expect(s.splitSent).toBe(true);
  });

  it('the supervisor moves no bays all night: STS3 joins with none, a breakdown is reported, not re-split', () => {
    const s = createSim(scenarioById('quay-night'), 1);
    planEven(s);
    const split = () => s.cranes.map((c) => s.cranePositions(c).join(',')).join('|');
    while (s.calls[0].status !== 'working') s.step();
    const at0 = split();
    expect(s.cranes[2].seq.length).toBe(0);
    s.run(3 * 3600);
    // STS1 broke down 70 min in and STS3 joined at 2 h: nothing moved between cranes.
    expect(s.splits.length).toBe(0);
    expect(s.cranes[2].seq.length).toBe(0);
    expect(s.cards.some((c) => c.kind === 'breakdown')).toBe(false);
    expect(s.radio.calls.some((m) => /STS1 down.*Its bays wait/.test(m.msg))).toBe(true);
    expect(s.radio.calls.some((m) => /STS3's gang is on\. No bays/.test(m.msg))).toBe(true);
    // Each crane's bays are those it was given (less the ones done).
    const now = s.cranes.map((c) => s.cranePositions(c));
    at0.split('|').forEach((g, i) => { for (const p of now[i]) expect(g.split(',').map(Number)).toContain(p); });
    s.dispatch({ type: 'SPLIT_AUTO' });
    s.step();
    expect(s.lastReject?.msg).toMatch(/yours tonight/);
  });

  it('the rest of the port runs: trucks come through the gate during the shift', () => {
    const s = createSim(scenarioById('quay-night'), 1);
    planEven(s);
    s.run(3 * 3600);
    expect(s.landside!.stats.admitted).toBeGreaterThan(5);
  });

  it('STS3 is on another ship at berth 2: on time if left, late (and a service penalty) if pulled off early', () => {
    const left = createSim(scenarioById('quay-night'), 1);
    planEven(left);
    expect(left.berth2).toMatchObject({ ship: 'MV Kestrel Bay', crane: 2, delay: 0 });
    left.run(3 * 3600);
    expect(left.berth2!.delay).toBe(0);
    const pulled = createSim(scenarioById('quay-night'), 1);
    planEven(pulled);
    pulled.run(30 * 60);
    pulled.dispatch({ type: 'CALL_CRANE', crane: 2 }); pulled.step();
    expect(pulled.lastReject).toBeFalsy();
    const lateBy = pulled.berth2!.done - (pulled.t - 1);
    expect(Math.abs(pulled.berth2!.delay - lateBy)).toBeLessThan(5);
    pulled.run(3600);
    const pens = stintReport(pulled)!.penalties.filter((p) => p.what.includes('berth 2'));
    expect(pens.length).toBe(1);
    expect(pens[0].points).toBeGreaterThan(0);
    expect(stintReport(left)!.penalties.some((p) => p.what.includes('berth 2'))).toBe(false);
  });

});

describe('Act I · 4 first split (small feeder)', () => {
  const sc = scenarioById('quay-feeder');
  it('comes before the night shift, two cranes, the player plans the split', () => {
    const acts = SCENARIOS.filter((x) => x.group === 'act').map((x) => x.id);
    expect(acts.indexOf('quay-feeder')).toBe(acts.indexOf('quay-night') - 1);
    expect(sc.name).toMatch(/^Act I · 4/);
    expect(sc.cranes).toBe(2);
    expect(sc.playerSplit).toBe(true);
  });
  it('a good split makes the window and a poor one does not (seeds 1-3)', () => {
    for (const seed of [1, 2, 3]) {
      const fin = (k: number) => {
        const s = createSim(sc, seed);
        while (s.workFrom < 0) s.step();
        const pos = [...s.workByPos().keys()].sort((a, b) => a - b);
        s.dispatch({ type: 'PLAN_SPLIT', groups: [pos.slice(0, k), pos.slice(k)] }); s.step();
        while (!s.stintEnded && s.t < 6 * 3600) s.step();
        return stintReport(s)!.penalties.find((p) => p.what.startsWith('Last box'))?.points ?? 0;
      };
      expect(fin(3)).toBe(0);
      expect(fin(1)).toBeGreaterThan(0);
    }
  });
});

describe('Restow via the quay (QUAY_EVENTS_PLAN §1)', () => {
  it('found ahead of its bay, shifted off and back on, ship finishes with the boxes back on board', () => {
    const s = createSim(scenarioById('quay-night'), 1);
    planEven(s);
    const rs = s.restow!;
    expect(rs.boxes.length).toBe(2);
    // Not on the bay list: no discharge instruction for them before the lashers find them.
    expect(s.wis.some((w) => w.container && rs.boxes.includes(w.container))).toBe(false);
    while (!rs.revealed && s.t < 8 * 3600) s.step();
    expect(rs.revealed).toBe(true);
    const card = s.cards.find((c) => c.kind === 'restow')!;
    expect(card.options.map((o) => o.id)).toEqual(['now', 'later', 'give']);
    while (!s.stintEnded && s.t < 12 * 3600) { s.step(); for (const c of s.cards) if (c.status === 'open') s.dispatch({ type: 'ANSWER_CARD', id: c.id, option: c.def }); }
    expect(s.kpi.restows).toBe(4);
    expect(rs.apron.length).toBe(0);
    for (const id of rs.boxes) expect(s.containers.get(id)!.loc.k === 'ship' || s.containers.get(id)!.loc.k === 'gone').toBe(true);
    expect(stintReport(s)!.lines.some((l) => l.label === 'Restows')).toBe(true);
  });
  it('giving the bay to the neighbour moves its restows with it', () => {
    const s = createSim(scenarioById('quay-night'), 1);
    planEven(s);
    const rs = s.restow!;
    while (!rs.revealed) s.step();
    const card = s.cards.find((c) => c.kind === 'restow')!;
    s.dispatch({ type: 'ANSWER_CARD', id: card.id, option: 'give' }); s.step();
    for (const id of rs.wis) expect(s.wis[id].crane).toBe(card.other);
  });
});

