/**
 * Equipment cycles as a list of timed actions (docs/03 §3: cycles composed of real motions).
 * Deterministic: advanced only by the fixed tick.
 */
export interface Action {
  label: string;
  /** Duration in seconds; ignored for waits. */
  dur: number;
  /** For waits: checked every tick; the action ends when it returns true. */
  until?: () => boolean;
  /** Called with progress 0..1 (eased per motion profile) every tick, for positions. */
  update?: (f: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  /** Reason shown while waiting (KPI attribution). */
  waitReason?: string;
}

export class Program {
  idx = 0;
  t = 0;
  started = false;
  constructor(public actions: Action[]) {}
  get current(): Action | undefined { return this.actions[this.idx]; }
  get done(): boolean { return this.idx >= this.actions.length; }

  /** Advance by dt; returns seconds spent waiting this tick (for KPIs). */
  step(dt: number): { waited: number; reason: string | null } {
    let remaining = dt;
    let waited = 0;
    let reason: string | null = null;
    let guard = 0;
    while (remaining > 1e-9 && !this.done && guard++ < 100) {
      const a = this.actions[this.idx];
      if (!this.started) { a.onStart?.(); this.started = true; this.t = 0; }
      if (a.until) {
        if (a.until()) { a.onEnd?.(); this.next(); continue; }
        waited += remaining; reason = a.waitReason ?? a.label; remaining = 0; break;
      }
      const need = a.dur - this.t;
      if (remaining >= need) {
        remaining -= need;
        a.update?.(1);
        a.onEnd?.();
        this.next();
      } else {
        this.t += remaining;
        remaining = 0;
        a.update?.(a.dur > 0 ? this.t / a.dur : 1);
      }
    }
    return { waited, reason };
  }
  private next(): void { this.idx++; this.started = false; this.t = 0; }
}

/** Time to travel d with max speed v and accel a (symmetric trapezoid). */
export function trapTime(d: number, v: number, a: number): number {
  d = Math.abs(d);
  if (d < 1e-9) return 0;
  if (d <= (v * v) / a) return 2 * Math.sqrt(d / a);
  return d / v + v / a;
}

/** Fraction of distance covered at time fraction f of a trapezoid move. */
export function trapFrac(f: number, d: number, v: number, a: number): number {
  d = Math.abs(d);
  if (d < 1e-9) return 1;
  const T = trapTime(d, v, a);
  const t = f * T;
  if (d <= (v * v) / a) {
    const half = T / 2;
    const pos = t <= half ? 0.5 * a * t * t : d - 0.5 * a * (T - t) * (T - t);
    return pos / d;
  }
  const ta = v / a;
  let pos: number;
  if (t < ta) pos = 0.5 * a * t * t;
  else if (t > T - ta) pos = d - 0.5 * a * (T - t) * (T - t);
  else pos = 0.5 * a * ta * ta + v * (t - ta);
  return pos / d;
}
