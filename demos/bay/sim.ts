/**
 * Crane-seat demo (Phase 2 exploration, branch preview only): "STS1, bay 10". One crane, one bay, seen end-on.
 * Its own tiny model, nothing shared with src/. Deterministic from a seed (fixed 0.5 s step, seeded RNG).
 *
 * The crane works by itself. The player is the crane's driver/foreman and makes the calls the seat makes:
 * where the hatch cover goes, how a restow goes, whether to wait for a late box, and whether to dual cycle
 * the hold (load a box into a row that's been emptied, then take a discharge back on the same tractor).
 * The supervisor wants the bay finished by a time so STS1 can move on: a forecast shows if you'll make it.
 *
 * REAL: deck off -> hatch off -> hold out -> hold in -> hatch on -> deck on (domain §6.3); hatch covers land on
 * the apron or a nearby hatch (§6.2); restows on board or via the quay (§6.3); heavy low, light high (§6.5);
 * dual cycling (loading and discharging in one crane cycle) is a real technique that cuts empty trolley moves
 * and tractor trips, but it needs the loads to arrive in step with the discharges.
 * SIMPLIFIED: a box may go in any planned slot of its weight class, bottom-up; one hold load per emptied row.
 * INVENTED: all times (trolley 3 m/s, hoist 1.5 m/s, tractors 4-5 min away), the late box and its delay, the target.
 */

export type Cls = 'H' | 'M' | 'L';
export interface Box { id: string; pod: 'CLD' | 'SAL'; cls?: Cls; out: boolean; n: number } // out: discharge here; n: load order
export type Spot = { k: 'deck' | 'hold'; r: number; t: number };
export interface Tractor { id: number; name: string; at: 'away' | 'queue' | 'lane'; lane: number; tLeft: number; box: Box | null; late: boolean; trips: number }
export type Target = { k: 'apron' } | { k: 'bay12' } | { k: 'cell'; s: Spot } | { k: 'tractor'; id: number } | { k: 'wait' };
export interface Prompt { kind: 'restow' | 'hatch' | 'late'; title: string; text: string; targets: Target[]; at: number }
export interface Pt { x: number; z: number }
export interface Move { pre: Pt; from: Pt; to: Pt; t: number; dur: number; lock: number; box: Box | 'HATCH' | null; label: string; gantry: number; dual: boolean; done: () => void }
export interface Note { t: number; who: string; msg: string; lv: 'good' | 'info' | 'warn' | 'bad' }
export type Phase = 'deckOut' | 'hatchOff' | 'holdOut' | 'holdIn' | 'hatchOn' | 'deckIn' | 'done';
export type WaitCause = 'tractor' | 'late' | 'deciding' | 'lanes';

export const DT = 0.5;
export const START = 22 * 3600;
/** The supervisor's target for bay 10 (STS1 is due on bay 12 after it). INVENTED, tuned so good play makes it. */
export const TARGET = START + 68 * 60;
export const DECK_ROWS = 7, HOLD_ROWS = 6, DECK_TIERS = 2, HOLD_TIERS = 3;
export const QUAY_X = 31, LANES = [36, 40.5, 45], APRON_X = 50.5;
export const TROLLEY = 3, HOIST = 1.5, Z_SAFE = 17;
const GANTRY_S = 40;
export const REST: Pt = { x: 34.5, z: Z_SAFE };

export const REALISM = [
  ['REAL', 'Bay order: deck off, hatch cover off, hold out, hold in, hatch cover on, deck on.'],
  ['REAL', 'Hatch covers land on the quay apron or on a nearby hatch; a cover on the apron blocks a lane under the crane.'],
  ['REAL', 'A box for a later port on top of one for here is a restow: shift it on board, or land it and put it back.'],
  ['REAL', 'Dual cycling: load into an emptied row, then take a discharge back on the same trip. Fewer empty moves and tractor trips.'],
  ['SIMPLIFIED', 'Any load box can go in any planned slot of its weight class (heavy low, light high).'],
  ['INVENTED', 'All times and speeds, the late box, and the supervisor\'s target.'],
] as const;

export function cellPt(s: Spot): Pt {
  if (s.k === 'deck') return { x: 20 + (s.r - 3) * 2.6, z: 1.0 + s.t * 2.6 };
  return { x: 20 + (s.r - 2.5) * 2.6, z: -10.5 + s.t * 2.6 };
}
const LANE_Z = 1.6; // chassis bed height
export const lanePt = (l: number): Pt => ({ x: LANES[l], z: LANE_Z });

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export type Cmd = { c: 'choose'; tg: Target } | { c: 'dual'; on: boolean };

export class BaySim {
  t = START;
  deck: (Box | null)[][] = []; // [row][tier]
  hold: (Box | null)[][] = [];
  plan = new Map<string, Cls>(); // planned load slots "k:r:t" -> class
  hatch: 'closed' | 'apron' | 'bay12' | 'crane' = 'closed';
  apron: Box | 'HATCH' | null = null;
  tractors: Tractor[] = [];
  loads: Box[] = []; // load sequence still to be fetched
  move: Move | null = null;
  sp: Pt = { ...REST }; // where the spreader is between moves
  prompt: Prompt | null = null;
  notes: Note[] = [];
  phase: Phase = 'deckOut';
  moves = 0; dualMoves = 0; extra: string[] = [];
  waits: Record<WaitCause, number> = { tractor: 0, late: 0, deciding: 0, lanes: 0 };
  strict = true; // load only the next box in sequence (until the player says otherwise)
  dual = false; // dual cycle the hold (player's toggle)
  salReload = false; // the SAL box waits on the apron to go back on board
  decided = { restow: '', hatch: '', late: '', dual: '' };
  log: { t: number; cmd: Cmd }[] = [];
  doneAt = 0;
  private r: () => number;
  private lateSent = false;
  lateBox: Box | null = null;

  constructor(readonly seed = 1) {
    this.r = rng(seed * 7919 + 13);
    let n = 0;
    const box = (out: boolean, pod: Box['pod'] = 'CLD', cls?: Cls): Box => ({ id: `${out ? 'IMP' : 'EXP'}${String(++n).padStart(2, '0')}`, pod, cls, out, n });
    for (let r = 0; r < DECK_ROWS; r++) this.deck.push(Array(DECK_TIERS).fill(null));
    for (let r = 0; r < HOLD_ROWS; r++) this.hold.push(Array(HOLD_TIERS).fill(null));
    // On board on arrival: deck rows 1-6 one high, row 0 two high with a Saltholm box on top (the restow);
    // the hold full, three high.
    for (let r = 1; r < DECK_ROWS; r++) this.deck[r][0] = box(true);
    this.deck[0][0] = box(true); this.deck[0][1] = { id: 'SAL01', pod: 'SAL', out: false, n: 0 };
    for (let r = 0; r < HOLD_ROWS; r++) for (let t = 0; t < HOLD_TIERS; t++) this.hold[r][t] = box(true);
    // Load plan: hold tier 1 heavy, tiers 2-3 medium; deck tier 1 light (rows 1-6).
    for (let r = 0; r < HOLD_ROWS; r++) { this.plan.set(`hold:${r}:0`, 'H'); this.plan.set(`hold:${r}:1`, 'M'); this.plan.set(`hold:${r}:2`, 'M'); }
    for (let r = 1; r < DECK_ROWS; r++) this.plan.set(`deck:${r}:0`, 'L');
    const seqCls: Cls[] = [...Array<Cls>(6).fill('H'), ...Array<Cls>(12).fill('M'), ...Array<Cls>(6).fill('L')];
    this.loads = seqCls.map((c, k) => ({ id: `${c}${String(k + 1).padStart(2, '0')}`, pod: 'CLD', cls: c, out: false, n: k + 1 }));
    this.lateBox = this.loads[2 + Math.floor(this.r() * 2)]; // H03 or H04
    ['T1', 'T2', 'T3', 'T4', 'T5'].forEach((name, i) => this.tractors.push({ id: i, name, at: 'away', lane: -1, tLeft: 15 + i * 45, box: null, late: false, trips: 0 }));
    this.say('Supervisor', `STS1, bay 10 tonight: I need you off it by ${clockB(TARGET)}, bay 12 is next. Five tractors on you.`, 'info');
    this.say('Foreman', 'Deck off, hatch off, hold out, hold in, hatch on, deck on. Shout if anything is in the way.', 'info');
  }

  say(who: string, msg: string, lv: Note['lv'] = 'info'): void { this.notes.push({ t: this.t, who, msg, lv }); }

  /** Where the player sent the hatch cover (it lifts once the crane gets to it). */
  hatchTo: 'apron' | 'bay12' | null = null;
  /** Lane 3 runs under the apron's edge: shut while the cover is there or on its way there. */
  laneClosed(l: number): boolean { return l === 2 && (this.apron === 'HATCH' || (this.hatchTo === 'apron' && this.phase === 'hatchOff')); }

  /** Boxes still to come off (not yet handed to a tractor). */
  disLeft(k?: 'deck' | 'hold'): number {
    let n = 0;
    for (const col of k === 'deck' ? this.deck : k === 'hold' ? this.hold : [...this.deck, ...this.hold]) for (const b of col) if (b?.out) n++;
    return n;
  }

  /** Crane moves still to do, and roughly how long they take with no waiting (deck ~75 s, hold ~125 s (tractor-bound), cover ~110 s). */
  left(): { n: number; s: number } {
    const empty = (cols: (Box | null)[][], k: 'deck' | 'hold') => [...this.plan.keys()].filter((key) => key.startsWith(k)).filter((key) => { const [, r, t] = key.split(':').map(Number); return !cols[r][t]; }).length;
    const rolled = this.extra.filter((e) => e.startsWith('rolled')).length;
    const deck = this.disLeft('deck') + Math.max(0, empty(this.deck, 'deck') - rolled) + (this.deck[0][1]?.pod === 'SAL' && !this.decided.restow ? 1 : 0) + (this.salReload ? 1 : 0);
    const hold = this.disLeft('hold') + empty(this.hold, 'hold');
    const covers = this.phase === 'deckOut' || this.phase === 'hatchOff' ? 2 : this.phase === 'holdOut' || this.phase === 'holdIn' || this.phase === 'hatchOn' ? 1 : 0;
    const gantry = this.hatchTo === 'bay12' ? GANTRY_S * 2 : 0;
    return { n: deck + hold + covers, s: deck * 75 + hold * 125 + covers * (110 + gantry) };
  }
  movesLeft(): number { return this.left().n; }
  /** Est. seconds of the moves done so far (to compare with the time they really took). */
  private estDone = 0;

  /** When the bay will be finished at the pace so far: the moves left, scaled by how the moves so far went (waits included). */
  forecast(): number {
    if (this.phase === 'done') return this.doneAt;
    const ratio = this.moves >= 4 ? Math.max(0.9, Math.min(2.5, (this.t - START) / this.estDone)) : 1.1; // INVENTED first guess
    return this.t + this.left().s * ratio;
  }

  command(cmd: Cmd): string {
    const out = this.apply(cmd);
    if (out) this.log.push({ t: this.t, cmd });
    return out;
  }
  private apply(cmd: Cmd): string {
    if (this.phase === 'done') return '';
    if (cmd.c === 'dual') {
      if (this.dual === cmd.on) return '';
      this.dual = cmd.on;
      this.decided.dual = cmd.on ? (this.phase === 'deckOut' || this.phase === 'hatchOff' ? 'on from the start of the hold' : 'on part way') : 'off';
      this.say('Foreman', cmd.on ? 'Dual cycling the hold: tractors bring a load and take a discharge back.' : 'Single cycling: tractors come empty while there are discharges.', 'info');
      return cmd.on ? 'Dual cycling the hold.' : 'Single cycling.';
    }
    return this.choose(cmd.tg);
  }

  // ---------------------------------------------------------------- step
  step(): void {
    if (this.phase === 'done') return;
    this.t += DT;
    this.stepTractors();
    if (this.prompt) { this.waits.deciding += DT; return; }
    if (this.move) {
      this.move.t += DT;
      if (this.move.t >= this.move.dur) { const m = this.move; this.move = null; this.sp = { ...m.to }; m.done(); }
      return;
    }
    const why = this.next();
    if (why !== true) this.waits[why] += DT;
  }
  run(seconds: number): void { for (let k = 0; k < seconds / DT && this.phase !== 'done'; k++) this.step(); }

  private stepTractors(): void {
    for (const tr of this.tractors) {
      if (tr.at === 'away') {
        tr.tLeft -= DT;
        if (tr.late && !this.lateSent && tr.tLeft < 400) { this.lateSent = true; this.say(tr.name, `Stuck behind a reach stacker in block B with ${tr.box?.id}. Five, maybe eight minutes.`, 'warn'); }
        if (tr.tLeft <= 0) { tr.at = 'queue'; tr.late = false; }
      }
      // An empty tractor under the crane with nothing left to come off goes for a load (not if the crane has its box).
      if (tr.at === 'lane' && !tr.box && this.disLeft() === 0 && this.move?.box !== null) { this.sendAway(tr); continue; }
      if (tr.at === 'queue') {
        const used = new Set(this.tractors.filter((o) => o.at === 'lane').map((o) => o.lane));
        for (let l = 0; l < LANES.length; l++) if (!used.has(l) && !this.laneClosed(l)) { tr.at = 'lane'; tr.lane = l; break; }
      }
    }
  }

  /** Is the hold open for dual cycling now? */
  private dualNow(): boolean { return this.dual && this.phase === 'holdOut'; }

  /** Send a tractor away; it comes back empty while discharges remain, else with the next load box. */
  private sendAway(tr: Tractor): void {
    tr.at = 'away'; tr.lane = -1; tr.box = null; tr.trips++;
    tr.tLeft = 230 + this.r() * 70;
    const next = this.loads[0];
    if (!next) return;
    if (this.dualNow() || (this.dual && this.phase === 'hatchOff')) {
      // Dual: bring a hold load if there'll be an emptied row for it (rows count as they're emptied).
      if (next.cls === 'L') return;
      const coming = this.tractors.filter((o) => o.box && !o.box.out && o.box.cls === next.cls).length;
      if (this.freeSlots('hold', next.cls!, true).length - coming <= 0) return;
    } else {
      const empties = this.tractors.filter((o) => o !== tr && !o.box).length;
      if (this.disLeft() > empties) return;
    }
    tr.box = this.loads.shift()!;
    if (tr.box === this.lateBox) { tr.late = true; tr.tLeft += 330 + this.r() * 240; }
  }

  present(): Tractor[] { return this.tractors.filter((o) => o.at === 'lane'); }

  /** Start the crane's next move. True if it did; otherwise why it waits. */
  private next(): true | WaitCause {
    switch (this.phase) {
      case 'deckOut': {
        const top = this.topBox('deck');
        if (!top) { this.phase = 'hatchOff'; return true; }
        const b = this.deck[top.r][top.t]!;
        if (!b.out) { if (!this.decided.restow) this.askRestow(top); return 'deciding'; }
        return this.discharge(top);
      }
      case 'hatchOff': {
        if (!this.hatchTo) { this.askHatch(); return 'deciding'; }
        // A tractor in lane 3 pulls out before the cover lands on the apron beside it.
        const inLane3 = this.tractors.find((o) => o.at === 'lane' && o.lane === 2);
        if (this.hatchTo === 'apron' && inLane3) { inLane3.at = 'queue'; inLane3.lane = -1; this.say(inLane3.name, 'Pulling out of lane 3 for the hatch cover.', 'info'); }
        const to = this.hatchTo;
        this.hatch = 'crane';
        this.startMove({ x: 20, z: 0.2 }, to === 'apron' ? { x: APRON_X, z: 0.4 } : { x: 20, z: 6 }, 'HATCH', to === 'apron' ? 'Hatch cover to the apron' : 'Hatch cover to bay 12', () => {
          if (to === 'apron') { this.apron = 'HATCH'; this.hatch = 'apron'; } else this.hatch = 'bay12';
          this.phase = 'holdOut'; this.moves++;
        }, to === 'bay12' ? GANTRY_S * 2 : 0);
        return true;
      }
      case 'holdOut': {
        const top = this.topBox('hold');
        if (!top) { this.phase = 'holdIn'; return true; }
        if (this.dual) { const l = this.tryLoad('hold'); if (l === true) return true; }
        return this.discharge(top);
      }
      case 'holdIn': return this.load('hold');
      case 'hatchOn': return this.hatchOn();
      case 'deckIn': return this.load('deck');
    }
    return 'tractor';
  }

  private topBox(k: 'deck' | 'hold'): Spot | null {
    const cols = k === 'deck' ? this.deck : this.hold;
    let best: Spot | null = null;
    // Row by row from the landside (shorter trolley travel first), top box of each row.
    for (let r = cols.length - 1; r >= 0 && !best; r--) {
      let top = -1;
      for (let t = cols[r].length - 1; t >= 0; t--) if (cols[r][t]) { top = t; break; }
      if (top < 0) continue;
      // A box that stays on board is skipped unless a box for here is under it (then it's the restow).
      if (!cols[r][top]!.out && !cols[r].slice(0, top).some((x) => x?.out)) continue;
      best = { k, r, t: top };
    }
    return best;
  }

  /** Empty leg (hoist up, trolley over) + lock + loaded leg (hoist, gantry, trolley, lower) + unlock. */
  private startMove(from: Pt, to: Pt, box: Move['box'], label: string, done: () => void, gantry = 0, dual = false): void {
    const pre = { ...this.sp }, lock = 5 + this.r() * 5;
    const dur = (Z_SAFE - pre.z) / HOIST + Math.abs(from.x - pre.x) / TROLLEY + (Z_SAFE - from.z) / HOIST + lock
      + (Z_SAFE - from.z) / HOIST + gantry + Math.abs(to.x - from.x) / TROLLEY + (Z_SAFE - to.z) / HOIST + 5;
    const est = box === 'HATCH' ? 110 + gantry : from.z < 0 || to.z < 0 ? 125 : 75;
    this.move = { pre, from, to, t: 0, dur, lock, box, label, gantry, dual, done: () => { this.estDone += est; done(); } };
  }

  private discharge(s: Spot): true | WaitCause {
    const tr = this.present().find((o) => !o.box);
    if (!tr) {
      const here = this.present();
      if (here.length < this.lanesOpen()) return 'tractor';
      // Every lane holds a load that can't go in yet: one pulls out and goes round so a discharge can come off.
      const out = here.find((o) => o.box && !o.box.out && !this.freeSlots(s.k, o.box.cls!).length);
      if (out) { out.at = 'away'; out.lane = -1; out.tLeft = 75; this.say(out.name, `Can't get ${out.box!.id} on yet; going round to free the lane.`, 'info'); }
      return 'lanes';
    }
    const cols = s.k === 'deck' ? this.deck : this.hold;
    const b = cols[s.r][s.t]!;
    cols[s.r][s.t] = null;
    tr.box = b; // reserved: the tractor waits for this box
    const dual = this.sp.z < 0 && s.k === 'hold'; // straight after a hold load: the dual cycle's second half
    this.startMove(cellPt(s), lanePt(tr.lane), b, `${b.id} to ${tr.name}`, () => {
      this.moves++; if (dual) this.dualMoves++;
      this.sendAway(tr);
      if (s.k === 'hold' && !this.topBox('hold')) this.phase = 'holdIn';
    }, 0, dual);
    return true;
  }
  private lanesOpen(): number { return LANES.length - (this.apron === 'HATCH' ? 1 : 0); }

  /** Planned slots of a class that can take a box now (bottom-up, only in rows with nothing left to come off). */
  freeSlots(k: 'deck' | 'hold', cls: Cls, ahead = false): Spot[] {
    const cols = k === 'deck' ? this.deck : this.hold;
    const out: Spot[] = [];
    for (let r = 0; r < cols.length; r++) {
      // Rows with boxes for here still in them are shut (looking ahead for dispatch: shut if more than one is left).
      if (cols[r].filter((x) => x?.out).length > (ahead ? 1 : 0)) continue;
      for (let t = 0; t < cols[r].length; t++) {
        if (cols[r][t] || this.plan.get(`${k}:${r}:${t}`) !== cls) continue;
        // Bottom-up: the slot below must be filled (or, looking ahead for dispatch, be an earlier load slot).
        if (t > 0 && !cols[r][t - 1] && !(ahead && this.plan.has(`${k}:${r}:${t - 1}`))) continue;
        out.push({ k, r, t });
      }
    }
    return out;
  }

  /** Try to load one box from a tractor here into the bay. */
  private tryLoad(k: 'deck' | 'hold'): true | WaitCause {
    const cols = k === 'deck' ? this.deck : this.hold;
    const here = this.present().filter((o) => o.box && !o.box.out && o.box.pod === 'CLD');
    // The next box in the plan's sequence: the earliest one not yet on board.
    const want = here.map((o) => o.box!).concat(this.tractors.filter((o) => o.at !== 'lane' && o.box && !o.box.out).map((o) => o.box!)).sort((a, b) => a.n - b.n)[0];
    let pick: Tractor | undefined;
    if (this.strict) pick = here.find((o) => o.box === want && this.freeSlots(k, o.box.cls!).length > 0);
    else pick = here.find((o) => this.freeSlots(k, o.box!.cls!).length > 0);
    if (!pick) {
      // The wanted box is queued behind the crane with no lane free: a tractor in a lane pulls out and goes round.
      const queued = this.tractors.find((o) => o.at === 'queue' && o.box === want);
      if (queued) {
        const out = here.find((o) => o.box !== want);
        if (out) { out.at = 'away'; out.lane = -1; out.tLeft = 75; this.say(out.name, `Pulling out to let ${queued.name} under; going round.`, 'info'); }
      }
      const late = this.tractors.find((o) => o.late && o.box === want);
      if (late && here.length && !this.decided.late) this.askLate(late, here, k);
      return late ? 'late' : here.length >= this.lanesOpen() ? 'lanes' : 'tractor';
    }
    const slot = this.freeSlots(k, pick.box!.cls!)[0];
    const b = pick.box!, tr = pick;
    const keep = this.dualNow() && k === 'hold' && this.disLeft('hold') > 0; // dual: the tractor stays for a discharge
    this.startMove(lanePt(tr.lane), cellPt(slot), b, `${b.id} on board`, () => {
      cols[slot.r][slot.t] = b; this.moves++;
      if (keep && tr.at === 'lane') { /* stays empty under the crane for the discharge */ } else if (tr.at === 'lane') this.sendAway(tr);
    }, 0, keep);
    tr.box = null; // lifted off the chassis
    return true;
  }

  private load(k: 'deck' | 'hold'): true | WaitCause {
    const cols = k === 'deck' ? this.deck : this.hold;
    const planned = [...this.plan.keys()].filter((key) => key.startsWith(k)).length;
    const filled = cols.reduce((a, c, r) => a + c.filter((b, t) => b && this.plan.has(`${k}:${r}:${t}`)).length, 0);
    const rolled = k === 'deck' ? this.extra.filter((e) => e.startsWith('rolled')).length : 0;
    if (filled + rolled >= planned) {
      if (k === 'deck' && this.salReload) return this.reloadSal();
      this.phase = k === 'hold' ? 'hatchOn' : 'done';
      if (this.phase === 'done') this.finish();
      return true;
    }
    return this.tryLoad(k);
  }

  private reloadSal(): true {
    const s: Spot = !this.deck[0][0] ? { k: 'deck', r: 0, t: 0 } : { k: 'deck', r: 0, t: 1 };
    const b = this.apron as Box;
    this.startMove({ x: APRON_X, z: 0.4 }, cellPt(s), b, 'SAL01 back on board', () => { this.apron = null; this.deck[s.r][s.t] = b; this.salReload = false; this.moves++; });
    return true;
  }

  private hatchOn(): true {
    const from = this.hatch === 'apron' ? { x: APRON_X, z: 0.4 } : { x: 20, z: 6 };
    const g = this.hatch === 'bay12' ? GANTRY_S * 2 : 0;
    this.startMove(from, { x: 20, z: 0.2 }, 'HATCH', this.hatch === 'bay12' ? 'Hatch cover back from bay 12' : 'Hatch cover back on', () => {
      if (this.apron === 'HATCH') this.apron = null;
      this.hatch = 'closed'; this.phase = 'deckIn'; this.moves++;
      this.stepTractors();
    }, g);
    this.hatch = 'crane';
    return true;
  }

  // ---------------------------------------------------------------- decisions
  private askRestow(s: Spot): void {
    const targets: Target[] = [];
    for (let r = 1; r < DECK_ROWS; r++) if (!this.deck[r][0]) targets.push({ k: 'cell', s: { k: 'deck', r, t: 0 } });
    if (!this.apron) targets.push({ k: 'apron' });
    this.prompt = {
      kind: 'restow', at: this.t, title: 'Restow: SAL01 is on top of a box for here',
      text: `SAL01 goes on to Saltholm, but it sits on ${this.deck[s.r][s.t - 1]?.id ?? 'a box'} for Coldharbour. Shift it to an empty deck slot (1 move, but that slot was planned for an export, which then rolls to another bay), or land it on the apron (2 moves: off now, back on at the very end, and it holds the apron till then).`,
      targets,
    };
  }

  private askHatch(): void {
    const targets: Target[] = [{ k: 'bay12' }];
    if (!this.apron) targets.unshift({ k: 'apron' });
    this.prompt = {
      kind: 'hatch', at: this.t, title: 'Hatch cover: where does it go?',
      text: this.apron ? 'The apron is taken by SAL01, so the cover can only go on bay 12\'s hatch. The crane gantries there and back (~1½ min more), and bay 12 can\'t open its hold until it\'s gone.' : 'On the apron: quick, but lane 3 is shut until the cover goes back, so only two tractors fit under the crane. On bay 12\'s hatch: all lanes stay open, but the crane gantries there and back (~1½ min more).',
      targets,
    };
  }

  private askLate(late: Tractor, here: Tractor[], k: 'deck' | 'hold'): void {
    const ok = here.filter((o) => this.freeSlots(k, o.box!.cls!).length > 0);
    this.prompt = {
      kind: 'late', at: this.t, title: `${late.box!.id} is late`,
      text: `${late.name} is stuck with ${late.box!.id}, the next box in the load plan. Wait, to keep the plan's order (the crane stands until it comes), or load a box that's here now (same weight class, another slot: the planner updates the bay plan, and asks you not to make a habit of it).`,
      targets: [{ k: 'wait' }, ...ok.map((o): Target => ({ k: 'tractor', id: o.id }))],
    };
  }

  /** The player's answer: one of the prompt's targets. */
  private choose(tg: Target): string {
    const p = this.prompt;
    if (!p || !p.targets.some((x) => JSON.stringify(x) === JSON.stringify(tg))) return '';
    this.prompt = null;
    if (p.kind === 'restow') {
      const s = { k: 'deck' as const, r: 0, t: 1 };
      const b = this.deck[0][1]!;
      this.deck[0][1] = null;
      if (tg.k === 'cell') {
        this.decided.restow = 'shifted on board';
        this.startMove(cellPt(s), cellPt(tg.s), b, 'SAL01 shifted on board', () => { this.deck[tg.s.r][tg.s.t] = b; this.moves++; });
        this.extra.push('rolled: a light export rolled to bay 12 (its slot here holds SAL01): one more move for STS1 there');
        const li = this.loads.map((x) => x.cls).lastIndexOf('L'); if (li >= 0) this.loads.splice(li, 1);
        this.say('Planner', 'Noted: SAL01 in your slot. I\'ll roll one light export to bay 12.', 'info');
        return 'Shifting SAL01 on board.';
      }
      this.decided.restow = 'via the quay';
      this.startMove(cellPt(s), { x: APRON_X, z: 0.4 }, b, 'SAL01 to the apron', () => { this.apron = b; this.salReload = true; this.moves++; });
      return 'Landing SAL01 on the apron.';
    }
    if (p.kind === 'hatch') {
      this.decided.hatch = tg.k === 'apron' ? 'apron' : 'bay 12';
      this.hatchTo = tg.k === 'apron' ? 'apron' : 'bay12';
      if (tg.k === 'bay12') this.extra.push('hatch cover on bay 12: STS1 lifts it off again before bay 12\'s hold opens');
      return tg.k === 'apron' ? 'Cover to the apron: lane 3 shut.' : 'Cover to bay 12\'s hatch.';
    }
    // late
    if (tg.k === 'wait') { this.decided.late = 'waited for it'; this.say('Foreman', 'Holding for the late box.', 'info'); return 'Waiting for the late box.'; }
    this.decided.late = 'loaded what was here'; this.strict = false;
    this.extra.push('bay plan changed: the planner re-sends bay 10\'s plan to the ship (late box in another slot)');
    this.say('Planner', 'Fine, I\'ll update the bay plan as they go on.', 'info');
    return 'Loading the boxes that are here.';
  }

  private finish(): void {
    this.doneAt = this.t;
    const m = Math.round((TARGET - this.t) / 60);
    this.say('Foreman', `Bay 10 done at ${clockB(this.t)}: ${this.moves} moves. ${m >= 0 ? `${m} min to spare.` : `${-m} min past the supervisor's time.`}`, m >= 0 ? 'good' : 'bad');
  }

  /** Debrief numbers. */
  score(): { margin: number; moves: number; dualMoves: number; trips: number; waits: Record<WaitCause, number>; total: number } {
    const margin = Math.round((TARGET - this.doneAt) / 60);
    const trips = this.tractors.reduce((a, t) => a + t.trips, 0);
    // INVENTED scoring: time against target first, then tractor trips (fuel, other cranes' supply), then knock-ons.
    const time = Math.max(0, Math.min(600, 450 + margin * 15));
    const tr = Math.max(0, Math.min(250, (55 - trips) * 25));
    const knock = 150 - this.extra.length * 50;
    return { margin, moves: this.moves, dualMoves: this.dualMoves, trips, waits: this.waits, total: Math.max(0, Math.round(time + tr + knock)) };
  }
}

export function clockB(t: number): string {
  const m = Math.floor(t / 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
