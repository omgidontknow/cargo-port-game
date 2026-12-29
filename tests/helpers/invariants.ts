import { createSim, type Sim } from '../../src/sim/sim';
import { scenarioById } from '../../src/sim/scenarios';
import { checkInvariants } from '../../src/sim/invariants';

/** Step for `secs`, checking every tick; returns the first violations (empty: none). */
export function run(sim: Sim, secs: number, each?: (sim: Sim) => void): string[] {
  const end = sim.t + secs;
  while (sim.t < end) {
    sim.step();
    each?.(sim);
    const v = checkInvariants(sim);
    if (v.length) return v;
  }
  return [];
}

/** A multi-crane sim with its ship being worked. */
export function working(id = 'three-crane', seed = 1): Sim {
  const sim = createSim(scenarioById(id), seed);
  while (sim.calls[sim.activeCall]?.status !== 'working') sim.step();
  run(sim, 15 * 60);
  return sim;
}
