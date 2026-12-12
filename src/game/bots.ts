import type { Sim, Command } from '../sim/sim';
import { EXPECTED } from '../sim/landside';
import type { GateReason } from '../sim/types';
import { Rng } from '../sim/rng';

/**
 * Headless "players" for tests and the dev menu's autoplay. They only send commands, exactly like the UI.
 * - good: makes the correct gate decision after a short think, and drives a manual reach stacker with the
 *   automatic driver's choices;
 * - fuzz: sometimes makes wrong or random choices (to prove bad play can never break the simulation).
 */
export interface Bot { step(sim: Sim, send: (c: Command) => void): void }

const REASONS: GateReason[] = ['SEAL', 'NO_BOOKING', 'NO_VGM', 'TERMINAL_HOLD', 'CUSTOMS_HOLD', 'LINE_HOLD', 'NO_APPOINTMENT', 'NOT_AVAILABLE'];

export function makeBot(kind: 'good' | 'fuzz', seed: number): Bot {
  const rng = Rng.create(`bot${kind}${seed}`);
  const thinkSeconds = new Map<number, number>();
  return {
    step(sim, send) {
      const ls = sim.landside;
      if (ls?.manualGate) {
        for (const k of ls.trucks) {
          if (k.state !== 'atGate') continue;
          if (!thinkSeconds.has(k.id)) thinkSeconds.set(k.id, 15 + rng.next() * 40);
          if (sim.t - k.tGate < thinkSeconds.get(k.id)!) continue;
          thinkSeconds.delete(k.id);
          if (kind === 'fuzz' && rng.next() < 0.35) {
            const a = rng.pick(['ADMIT', 'TROUBLE', 'REFUSE', 'FIX'] as const);
            send({ type: 'GATE', truck: k.id, action: a, reason: rng.pick(REASONS) });
            continue;
          }
          if (k.ocr && !k.ocr.fixed && k.ocr.read !== k.box) send({ type: 'GATE', truck: k.id, action: 'FIX' });
          const e = EXPECTED[k.gcase === 'OCR_MISREAD' ? 'CLEAN' : k.gcase];
          send({ type: 'GATE', truck: k.id, action: e.action, reason: e.reason ?? undefined });
        }
      }
      for (const r of sim.rs) {
        if (!r.manual || r.program || r.orders.length) continue;
        if (kind === 'fuzz' && rng.next() < 0.02) {
          // A pointless shuffle now and then (valid or not: the sim must cope).
          const spots = sim.zoneSpots(r.zone);
          send({ type: 'RS_ORDER', rs: r.id, order: { k: 'shift', from: rng.pick(spots), to: rng.pick(spots) } });
          continue;
        }
        const o = sim.autoRsOrder(r);
        if (o) send({ type: 'RS_ORDER', rs: r.id, order: o });
      }
    },
  };
}
