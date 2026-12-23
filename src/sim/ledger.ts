/**
 * The port's cost ledger, in pounds: every cost the sim incurs, as it happens, by kind (owner, 2026-12-21).
 * Headless and deterministic like the rest of the sim. The player sees gang-hours for now (labour.ts); money comes
 * on screen with the economy. Rates: src/data/costs.ts (A-048).
 *
 * Kinds today: a gang booked for a shift, overtime, a short-shipped box's claim. Later phases add equipment,
 * energy, penalties, claims and revenue here, not in their own counters.
 */
import type { Sim } from './sim';

export type CostKind = 'gangShift' | 'overtime' | 'shortShip';

export const COST_KINDS: { kind: CostKind; label: string }[] = [
  { kind: 'gangShift', label: 'Gangs (whole shifts)' },
  { kind: 'overtime', label: 'Overtime' },
  { kind: 'shortShip', label: "Short-shipped boxes (line's claim)" },
];

export interface CostEntry {
  /** When it was incurred (sim s). Overtime: when it started; its amount grows while it runs. */
  t: number;
  kind: CostKind;
  gbp: number;
  /** What for, in a few words ("STS2 gang, 04:00 shift"). */
  what: string;
  /** The vessel call it is charged to (-1: none). */
  call: number;
  /** The crane it is for (-1: none). */
  crane: number;
}

export interface Ledger {
  entries: CostEntry[];
  /** Running totals by kind (£). */
  total: Record<CostKind, number>;
  /** Per crane: its open overtime entry (index into entries), or -1. */
  openOvertime: number[];
}

export function newLedger(cranes: number): Ledger {
  return { entries: [], total: { gangShift: 0, overtime: 0, shortShip: 0 }, openOvertime: new Array(cranes).fill(-1) };
}

/** Charge a cost (one entry). */
export function charge(sim: Sim, kind: CostKind, gbp: number, what: string, crane = -1): void {
  // The crane's ship when it is about a crane (D0), else the ship at your berth.
  const b = crane >= 0 && sim.cranes[crane] ? sim.berths[sim.cranes[crane].berth].call : sim.activeCall;
  const call = sim.calls[b] ? b : -1;
  sim.ledger.entries.push({ t: sim.t, kind, gbp, what, call, crane });
  sim.ledger.total[kind] += gbp;
}

/** Add to a crane's running overtime (one entry per spell of overtime, growing while it lasts). */
export function chargeOvertime(sim: Sim, crane: number, gbp: number, what: string): void {
  const L = sim.ledger;
  let i = L.openOvertime[crane] ?? -1;
  if (i < 0) { charge(sim, 'overtime', 0, what, crane); i = L.entries.length - 1; L.openOvertime[crane] = i; }
  L.entries[i].gbp += gbp;
  L.total.overtime += gbp;
}

/** The crane's overtime spell is over (a new gang was booked, or it stopped). */
export function closeOvertime(sim: Sim, crane: number): void { sim.ledger.openOvertime[crane] = -1; }

/** Everything spent so far (£). */
export function costTotal(L: Ledger): number {
  return COST_KINDS.reduce((a, k) => a + L.total[k.kind], 0);
}

/** Spent on one vessel call (£). */
export function costForCall(L: Ledger, call: number): number {
  return L.entries.reduce((a, e) => a + (e.call === call ? e.gbp : 0), 0);
}
