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
      // #87: the careless player drags a queued order now and then, to a random place or machine (valid or not).
      if (kind === 'fuzz') for (const r of sim.rs) if (r.manual && r.orders.length && rng.next() < 0.01) {
        const t = rng.pick(sim.rs);
        send({ type: 'RS_PLACE', rs: r.id, index: rng.int(0, r.orders.length - 1), to: t.id, at: rng.int(0, t.orders.length) });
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

/**
 * Quay controller bots (step C, C6), for the soak. They send only the commands the lanes and the call cards send.
 * - fuzz: a random split, random answers after a random wait (some left to lapse), the odd bay moved at random;
 * - best: the even split, then every call answered at once with the answer whose preview finishes first (ties, within
 *   5 min: the one with less labour, then the default); answers with no preview are skipped (FORECAST_SPEC FC3); an answer with
 *   a hidden cost (short-shipping's claim) only if no other one finishes inside the berth window;
 * - leave: the even split, then every call left to the supervisor's default.
 * `sent` records each answer (card id, option, tick) so the soak can check that it was applied.
 */
export interface QuayBot extends Bot { sent: { id: number; option: string; t: number }[] }

/** Finishes this close count as a tie for the best bot: well inside every ± a call shows, so a player wouldn't chase them. */
const TIE = 5 * 60;

export function makeQuayBot(kind: 'fuzz' | 'best' | 'leave', seed: number): QuayBot {
  const rng = Rng.create(`qbot${kind}${seed}`);
  const due = new Map<number, number>();
  let splitTries = 0;
  const sent: QuayBot['sent'] = [];
  return {
    sent,
    step(sim, send) {
      const call = sim.calls[sim.activeCall];
      if (!call) return;
      // The split, once the bay list is in (the lanes' planner).
      if (sim.playerSplit && !sim.splitSent && sim.workFrom >= 0 && (call.status === 'approaching' || call.status === 'alongside')) {
        if (sim.t < sim.workFrom - 20 * 60 || sim.tick % 20 !== 0) return;
        let groups = sim.evenGroups();
        if (kind === 'fuzz' && splitTries < 3) {
          const pos = [...sim.workByPos().keys()].sort((a, b) => a - b);
          const own = sim.quayCranes;
          const cuts = own.slice(1).map(() => rng.int(0, pos.length)).sort((a, b) => a - b);
          groups = sim.cranes.map(() => [] as number[]);
          own.forEach((cr, k) => { groups[cr.id] = pos.slice(k === 0 ? 0 : cuts[k - 1], k === cuts.length ? pos.length : cuts[k]); });
        }
        splitTries++;
        send({ type: 'PLAN_SPLIT', groups });
        return;
      }
      if (call.status !== 'working') return;
      for (const c of sim.cards) {
        if (c.status !== 'open' || kind === 'leave') continue;
        if (kind === 'best') {
          let ok = c.options.filter((o) => o.finish !== null);
          if (!ok.length) continue;
          // A sensible player pays a cost the finish doesn't show (a short-shipped box's claim) only when they must:
          // skip those answers if one without that cost still finishes inside the berth window.
          const dl = call.deadline;
          const free = ok.filter((o) => !o.cost);
          if (dl >= 0 && free.some((o) => o.finish! <= dl)) ok = free;
          const pick = ok.reduce((b, o) => (o.finish! < b.finish! - TIE || (Math.abs(o.finish! - b.finish!) <= TIE && ((o.labour ?? 0) < (b.labour ?? 0) - 0.5 || (Math.abs((o.labour ?? 0) - (b.labour ?? 0)) <= 0.5 && o.id === c.def))) ? o : b));
          if (sent.some((x) => x.id === c.id)) continue;
          sent.push({ id: c.id, option: pick.id, t: sim.tick });
          send({ type: 'ANSWER_CARD', id: c.id, option: pick.id });
          continue;
        }
        // fuzz: think for a while (sometimes past the call's expiry: the default then applies), then any answer.
        if (!due.has(c.id)) due.set(c.id, sim.t + rng.next() * Math.max(60, (c.expires - c.t) * 1.3));
        if (sim.t < due.get(c.id)! || sent.some((x) => x.id === c.id)) continue;
        const o = rng.pick(c.options);
        sent.push({ id: c.id, option: o.id, t: sim.tick });
        send({ type: 'ANSWER_CARD', id: c.id, option: o.id });
      }
      // fuzz: now and then move a bay that hasn't started, anywhere in a crane's order (as a drag on the lanes).
      if (kind === 'fuzz' && sim.cranes.length > 1 && rng.next() < 0.0003) {
        const pos = [...sim.workByPos().keys()];
        if (pos.length) send({ type: 'MOVE_POS', pos: rng.pick(pos), crane: rng.int(0, sim.cranes.length - 1), at: rng.next() < 0.5 ? rng.int(0, 4) : undefined });
      }
    },
  };
}
