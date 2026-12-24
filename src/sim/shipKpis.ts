import type { Sim } from './sim';
import type { VesselCall } from './types';

/**
 * Per-ship KPIs (step D, D2), as 02_DOMAIN_REFERENCE §11 defines them:
 * - BMPH, berth moves per hour: all moves on the ship ÷ time at berth (all fast to let go; so far, while alongside). REAL.
 * - Port stay (vessel turnaround): arrival off the port to departure, with the wait at anchor reported separately. REAL.
 * - On time: let go by the berth window's end (sailBy). REAL in principle; the window itself comes from the scenario.
 * Times are sim seconds; -1 = not yet.
 */
export interface ShipKpi {
  id: number; name: string; line: string; berth: number;
  eta: number; arrived: number; anchorWait: number; allFast: number; firstMove: number; lastMove: number; letGo: number; departed: number;
  moves: number; bmph: number; atBerth: number; portStay: number; sailBy: number;
  /** true/false once known (let go, or past sailBy still alongside); null with no window or still in time. */
  onTime: boolean | null;
  /** Minutes late against the window (negative: early); null until let go or past sailBy. */
  lateMin: number | null;
}

export function shipKpi(sim: Sim, c: VesselCall): ShipKpi {
  const now = sim.t;
  const allFast = c.tAllFast;
  const atBerth = allFast < 0 ? 0 : (c.tLetGo >= 0 ? c.tLetGo : now) - allFast;
  const done = c.tDeparted >= 0;
  let onTime: boolean | null = null, lateMin: number | null = null;
  if (c.sailBy >= 0) {
    if (c.tLetGo >= 0) { onTime = c.tLetGo <= c.sailBy + 1e-9; lateMin = Math.round((c.tLetGo - c.sailBy) / 60); }
    else if (now > c.sailBy) { onTime = false; lateMin = Math.round((now - c.sailBy) / 60); }
  }
  return {
    id: c.id, name: c.name, line: c.line, berth: c.berth,
    eta: c.eta, arrived: c.tArrived, anchorWait: Math.max(0, c.tApproach - c.tArrived), allFast, firstMove: c.tFirstMove, lastMove: c.tLastMove,
    letGo: c.tLetGo, departed: c.tDeparted,
    moves: c.moves, bmph: atBerth > 0 ? c.moves / (atBerth / 3600) : 0, atBerth,
    portStay: (done ? c.tDeparted : now) - c.tArrived, sailBy: c.sailBy, onTime, lateMin,
  };
}

/** Every ship so far, in order of arrival. */
export function shipKpis(sim: Sim): ShipKpi[] { return sim.calls.map((c) => shipKpi(sim, c)); }
