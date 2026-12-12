import { createSim, Sim, Command } from '../sim/sim';
import { scenarioById } from '../sim/scenarios';

export interface LoggedCommand { tick: number; cmd: Command }

/**
 * The deterministic game loop: one sim, a fixed tick, and a log of every command with the tick it was
 * applied on. Same scenario + seed + command log => same game. No DOM; usable headless.
 */
export class GameLoop {
  readonly sim: Sim;
  readonly log: LoggedCommand[] = [];
  speed = 5;
  paused = false;
  private acc = 0;

  constructor(readonly scenarioId: string, readonly seed: number) {
    const sc = scenarioById(scenarioId);
    this.sim = createSim(sc, seed);
    // Stints start with the terminal already running: warm up (everything automatic) until the player takes over.
    if (sc.stint) { this.speed = sc.stint.speed; while (this.sim.t < sc.stint.start - 1e-9) this.sim.step(); }
  }

  /** Rebuild a game by replaying its command log up to `tick`. */
  static replay(scenarioId: string, seed: number, log: LoggedCommand[], tick: number): GameLoop {
    const g = new GameLoop(scenarioId, seed);
    const cmds = [...log].sort((a, b) => a.tick - b.tick);
    let i = 0;
    while (g.sim.tick < tick) {
      while (i < cmds.length && cmds[i].tick === g.sim.tick) g.command(cmds[i++].cmd);
      g.sim.step();
    }
    while (i < cmds.length && cmds[i].tick === g.sim.tick) g.command(cmds[i++].cmd);
    return g;
  }

  /** The only way player input reaches the simulation. Applied at the start of the next tick. */
  command(cmd: Command): void {
    this.log.push({ tick: this.sim.tick, cmd });
    this.sim.dispatch(cmd);
  }

  /** Advance n ticks. `beforeLast` lets the view snapshot positions for interpolation. */
  stepTicks(n: number, beforeLast?: () => void, afterEach?: () => boolean): void {
    for (let i = 0; i < n; i++) {
      if (i === n - 1) beforeLast?.();
      this.sim.step();
      if (afterEach && !afterEach()) return;
    }
  }

  /** Advance by real seconds at the current speed. Returns ticks stepped. */
  advance(realDt: number, beforeLast?: () => void, afterEach?: () => boolean, maxTicks = 400): number {
    if (this.paused) return 0;
    this.acc += realDt * this.speed;
    let n = 0;
    while (this.acc >= this.sim.dt && n < maxTicks) { this.acc -= this.sim.dt; n++; }
    if (n >= maxTicks) this.acc = 0;
    if (n) this.stepTicks(n, beforeLast, afterEach);
    return n;
  }

  /** Fraction of the next tick already elapsed, for render interpolation. */
  get alpha(): number { return this.paused ? 1 : Math.min(1, this.acc / this.sim.dt); }
}
