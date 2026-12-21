/**
 * The cost ledger in £ (A-048): every cost logged as it happens, by kind; money agrees with gang-hours.
 */
import { describe, expect, it } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { labourPaid } from '../src/sim/quay/labour';
import { costForCall, costTotal } from '../src/sim/ledger';
import { GANG_HOUR_GBP, GANG_SHIFT_GBP, SHORT_SHIP_CLAIM_GBP } from '../src/data/costs';

const working = (s: Sim) => s.calls[s.activeCall]?.status === 'working';
function toEnd(s: Sim, max = 14 * 3600): void {
  while (!working(s) && s.t < max) s.run(60);
  while (working(s) && s.t < max) s.run(60);
}

describe('Cost ledger (£)', () => {
  it('every gang booked is one entry of a whole shift, and money matches gang-hours (no calls)', () => {
    const s = createSim(scenarioById('three-crane'), 1);
    toEnd(s);
    const shifts = s.ledger.entries.filter((e) => e.kind === 'gangShift');
    expect(shifts.length).toBe(s.kpi.gangShifts);
    expect(shifts.length).toBeGreaterThan(0);
    for (const e of shifts) { expect(e.gbp).toBe(GANG_SHIFT_GBP); expect(e.crane).toBeGreaterThanOrEqual(0); expect(e.call).toBe(0); }
    const labour = s.ledger.total.gangShift + s.ledger.total.overtime;
    expect(labour).toBeCloseTo(labourPaid(s.kpi) * GANG_HOUR_GBP, 6);
    expect(costTotal(s.ledger)).toBeCloseTo(labour, 6);
    expect(costForCall(s.ledger, 0)).toBeCloseTo(costTotal(s.ledger), 6);
  });

  it('overtime: one growing entry per crane per spell, charged at the overtime rate', () => {
    const s = createSim(scenarioById('sb-three'), 1);
    let c;
    while (!(c = s.cards.find((x) => x.kind === 'gangShift' && x.status === 'open')) && s.t < 10 * 3600) s.step();
    expect(c).toBeTruthy();
    s.dispatch({ type: 'ANSWER_CARD', id: c!.id, option: 'overtime' }); s.step();
    toEnd(s);
    const ot = s.ledger.entries.filter((e) => e.kind === 'overtime');
    expect(ot.length).toBeGreaterThan(0);
    expect(new Set(ot.map((e) => e.crane)).size).toBe(ot.length); // one spell each
    expect(s.ledger.total.overtime).toBeCloseTo((s.kpi.overtime / 3600) * GANG_HOUR_GBP * 1.5, 6);
    expect(ot.reduce((a, e) => a + e.gbp, 0)).toBeCloseTo(s.ledger.total.overtime, 6);
    // Money still agrees with gang-hours.
    expect(s.ledger.total.gangShift + s.ledger.total.overtime).toBeCloseTo(labourPaid(s.kpi) * GANG_HOUR_GBP, 6);
  });

  it('a short-shipped box is charged the line\'s claim (must fail if short-shipping is free)', () => {
    const s = createSim({ ...scenarioById('three-crane'), cards: true, lateBox: { after: 40 * 60, minutes: 90 } }, 1);
    let c;
    while (!(c = s.cards.find((x) => x.kind === 'lateBox' && x.status === 'open')) && s.t < 8 * 3600) s.step();
    expect(c).toBeTruthy();
    s.dispatch({ type: 'ANSWER_CARD', id: c!.id, option: 'shortship' }); s.step();
    const e = s.ledger.entries.filter((x) => x.kind === 'shortShip');
    expect(e.length).toBe(1);
    expect(e[0].gbp).toBeGreaterThan(0);
    expect(e[0].gbp).toBe(SHORT_SHIP_CLAIM_GBP);
    expect(s.ledger.total.shortShip).toBe(SHORT_SHIP_CLAIM_GBP);
  });

  it('is deterministic: the same seed and commands give the same ledger', () => {
    const a = createSim(scenarioById('sb-breakdown'), 3), b = createSim(scenarioById('sb-breakdown'), 3);
    toEnd(a); toEnd(b);
    expect(JSON.stringify(a.ledger)).toBe(JSON.stringify(b.ledger));
  });
});
