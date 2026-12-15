/**
 * "Work bay 10" demo sim (Phase 2 plan 2b, owner question Q2). One crane, one bay, seen end-on.
 * The crane works on its own; you make the three calls a crane driver and foreman make:
 * where the hatch cover goes, how a restow goes, and whether to wait for a late box.
 *
 * REAL: deck off -> hatch off -> hold out -> hold in -> hatch on -> deck on (domain §6.3); hatch covers land on
 * the apron or a nearby hatch (§6.2); restows on board or via the quay (§6.3); heavy low, light high (§6.5).
 * SIMPLIFIED: a box may go in any planned slot of its weight class, bottom-up.
 * INVENTED: all times (trolley 3 m/s, hoist 1.5 m/s, tractors 4-5 min away), the late box and its delay.
 */

export type Cls = 'H' | 'M' | 'L';
export interface Box { id: string; pod: 'CLD' | 'SAL'; cls?: Cls; out: boolean; n: number } // out: discharge here; n: load order
export type Spot = { k: 'deck' | 'hold'; r: number; t: number };
export interface Tractor { id: number; name: string; at: 'away' | 'queue' | 'lane'; lane: number; tLeft: number; box: Box | null; late: boolean }
export type Target = { k: 'apron' } | { k: 'bay14' } | { k: 'cell'; s: Spot } | { k: 'tractor'; id: number } | { k: 'wait' };
export interface Prompt { kind: 'restow' | 'hatch' | 'late'; title: string; text: string; targets: Target[] }
export interface Move { from: Pt; to: Pt; t: number; dur: number; box: Box | 'HATCH' | null; label: string; gantry: number; done: () => void }
export interface Pt { x: number; z: number }
export interface Note { t: number; who: string; msg: string; lv: 'good' | 'info' | 'warn' | 'bad' }

export const DECK_ROWS = 7, HOLD_ROWS = 5, DECK_TIERS = 2, HOLD_TIERS = 2;
export const QUAY_X = 31, LANES = [36, 40.5, 45], APRON_X = 50.5;
const TROLLEY = 3, HOIST = 1.5, LOCK = 6, Z_SAFE = 17, GANTRY_S = 40;

export function cellPt(s: Spot): Pt {
  if (s.k === 'deck') return { x: 20 + (s.r - 3) * 2.6, z: 1.0 + s.t * 2.6 };
  return { x: 20 + (s.r - 2) * 2.6, z: -10.5 + s.t * 2.6 };
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class BaySim {
  t = 0;
  deck: (Box | null)[][] = []; // [row][tier]
  hold: (Box | null)[][] = [];
  plan = new Map<string, Cls>(); // planned load slots "k:r:t" -> class
  hatch: 'closed' | 'apron' | 'bay14' | 'crane' = 'closed';
  apron: Box | 'HATCH' | null = null;
  tractors: Tractor[] = [];
  loads: Box[] = []; // load sequence still to be fetched
  move: Move | null = null;
  prompt: Prompt | null = null;
  notes: Note[] = [];
  phase: 'deckOut' | 'hatchOff' | 'holdOut' | 'holdIn' | 'hatchOn' | 'deckIn' | 'done' = 'deckOut';
  craneWait = 0; promptWait = 0; moves = 0; extra: string[] = [];
  strict = true; // load only the next box in sequence (until the player says otherwise)
  salReload = false; // the SAL box waits on the apron to go back on board
  decided = { restow: '', hatch: '', late: '' };
  private r: () => number;
  private lateSent = false;
  lateBox: Box | null = null;
  private seq = 0;

  constructor(seed = 1) {
    this.r = rng(seed);
    let n = 0;
    const box = (out: boolean, pod: Box['pod'] = 'CLD', cls?: Cls): Box => ({ id: `${out ? 'IMP' : 'EXP'}${String(++n).padStart(2, '0')}`, pod, cls, out, n });
    for (let r = 0; r < DECK_ROWS; r++) this.deck.push(Array(DECK_TIERS).fill(null));
    for (let r = 0; r < HOLD_ROWS; r++) this.hold.push(Array(HOLD_TIERS).fill(null));
    // On board on arrival: deck rows 1-6 one high, row 0 two high with a Saltholm box on top (the restow);
    // hold rows 0-4 tier 1, rows 1-3 tier 2.
    for (let r = 1; r < DECK_ROWS; r++) this.deck[r][0] = box(true);
    this.deck[0][0] = box(true); this.deck[0][1] = { id: 'SAL01', pod: 'SAL', out: false, n: 0 };
    for (let r = 0; r < HOLD_ROWS; r++) this.hold[r][0] = box(true);
    for (let r = 1; r < 4; r++) this.hold[r][1] = box(true);
    // Load plan: hold tier 1 heavy, tier 2 medium; deck tier 1 light (rows 0-5).
    for (let r = 0; r < HOLD_ROWS; r++) { this.plan.set(`hold:${r}:0`, 'H'); this.plan.set(`hold:${r}:1`, 'M'); }
    for (let r = 1; r < DECK_ROWS; r++) this.plan.set(`deck:${r}:0`, 'L');
    const seqCls: Cls[] = ['H', 'H', 'H', 'H', 'H', 'M', 'M', 'M', 'M', 'M', 'L', 'L', 'L', 'L', 'L', 'L'];
    this.loads = seqCls.map((c) => box(false, 'CLD', c));
    let k = 0;
    this.loads.forEach((b) => { b.n = ++k; b.id = `${b.cls}${String(k).padStart(2, '0')}`; });
    this.lateBox = this.loads[2];
    ['T1', 'T2', 'T3', 'T4'].forEach((name, i) => this.tractors.push({ id: i, name, at: 'away', lane: -1, tLeft: 15 + i * 45, box: null, late: false }));
    this.say('Foreman', 'Bay 10: deck off, hatch off, hold out, hold in, hatch on, deck on. Four tractors on this crane.', 'info');
  }

  say(who: string, msg: string, lv: Note['lv'] = 'info'): void { this.notes.push({ t: this.t, who, msg, lv }); if (this.notes.length > 30) this.notes.shift(); }

  laneClosed(l: number): boolean { return l === 2 && this.apron === 'HATCH'; }

  /** Discharges not yet handed to a tractor. */
  private disLeft(): number {
    let n = 0;
    for (const col of [...this.deck, ...this.hold]) for (const b of col) if (b?.out) n++;
    return n;
  }

  // ---------------------------------------------------------------- step
  step(dt: number): void {
    if (this.phase === 'done') return;
    this.t += dt;
    this.stepTractors(dt);
    if (this.prompt) { this.promptWait += dt; this.craneWait += dt; return; }
    if (this.move) {
      this.move.t += dt;
      if (this.move.t >= this.move.dur) { const m = this.move; this.move = null; m.done(); }
      return;
    }
    if (!this.next()) this.craneWait += dt;
  }

  private stepTractors(dt: number): void {
    for (const tr of this.tractors) {
      if (tr.at === 'away') {
        tr.tLeft -= dt;
        if (tr.late && !this.lateSent && tr.tLeft < 400) { this.lateSent = true; this.say(tr.name, `stuck behind a truck at block B with ${tr.box?.id}. Five, maybe eight minutes.`, 'warn'); }
        if (tr.tLeft <= 0) { tr.at = 'queue'; tr.late = false; }
      }
      if (tr.at === 'queue') {
        const used = new Set(this.tractors.filter((o) => o.at === 'lane').map((o) => o.lane));
        for (let l = 0; l < LANES.length; l++) if (!used.has(l) && !this.laneClosed(l)) { tr.at = 'lane'; tr.lane = l; break; }
      }
    }
  }

  /** Send a tractor away; it comes back empty while discharges remain, else with the next load box. */
  private sendAway(tr: Tractor): void {
    tr.at = 'away'; tr.lane = -1; tr.box = null;
    tr.tLeft = 230 + this.r() * 70;
    const empties = this.tractors.filter((o) => o !== tr && !o.box).length;
    if (this.disLeft() > empties) return;
    const b = this.loads.shift();
    if (!b) return;
    tr.box = b; this.seq++;
    if (b === this.lateBox) { tr.late = true; tr.tLeft += 330 + this.r() * 120; }
  }

  private present(): Tractor[] { return this.tractors.filter((o) => o.at === 'lane'); }

  /** Start the crane's next move if it can. Returns false if the crane must wait. */
  private next(): boolean {
    switch (this.phase) {
      case 'deckOut': {
        const top = this.topBox('deck');
        if (!top) { this.phase = 'hatchOff'; return true; }
        const b = this.deck[top.r][top.t]!;
        if (!b.out) {
          if (!this.decided.restow) { this.askRestow(top); return false; }
          return false;
        }
        return this.discharge(top);
      }
      case 'hatchOff':
        if (!this.decided.hatch) { this.askHatch(); return false; }
        return false;
      case 'holdOut': {
        const top = this.topBox('hold');
        if (!top) { this.phase = 'holdIn'; return true; }
        return this.discharge(top);
      }
      case 'holdIn': return this.load('hold');
      case 'hatchOn': return this.hatchOn();
      case 'deckIn': return this.load('deck');
    }
    return false;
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

  private moveTime(a: Pt, b: Pt, gantry = 0): number {
    return LOCK * 2 + (Z_SAFE - a.z) / HOIST + Math.abs(b.x - a.x) / TROLLEY + (Z_SAFE - b.z) / HOIST + gantry;
  }

  private startMove(from: Pt, to: Pt, box: Move['box'], label: string, done: () => void, gantry = 0): void {
    this.move = { from, to, t: 0, dur: this.moveTime(from, to, gantry), box, label, gantry, done };
  }

  private laneZ = 1.6; // chassis bed height
  private discharge(s: Spot): boolean {
    const tr = this.present().find((o) => !o.box);
    if (!tr) return false;
    const cols = s.k === 'deck' ? this.deck : this.hold;
    const b = cols[s.r][s.t]!;
    cols[s.r][s.t] = null;
    tr.box = b; // reserved: the tractor waits for this box
    this.startMove(cellPt(s), { x: LANES[tr.lane], z: this.laneZ }, b, `${b.id} to ${tr.name}`, () => { this.moves++; this.sendAway(tr); if (s.k === 'hold' && !this.topBox('hold')) this.phase = 'holdIn'; });
    return true;
  }

  /** Planned slots of a class that can take a box now (bottom-up). */
  private freeSlots(k: 'deck' | 'hold', cls: Cls): Spot[] {
    const cols = k === 'deck' ? this.deck : this.hold;
    const out: Spot[] = [];
    for (let r = 0; r < cols.length; r++) for (let t = 0; t < cols[r].length; t++) {
      if (cols[r][t] || this.plan.get(`${k}:${r}:${t}`) !== cls) continue;
      if (t > 0 && !cols[r][t - 1]) continue;
      out.push({ k, r, t });
    }
    return out;
  }

  private load(k: 'deck' | 'hold'): boolean {
    const cols = k === 'deck' ? this.deck : this.hold;
    const planned = [...this.plan.entries()].filter(([key]) => key.startsWith(k)).length;
    const filled = cols.reduce((a, c, r) => a + c.filter((b, t) => b && this.plan.has(`${k}:${r}:${t}`)).length, 0);
    const rolled = k === 'deck' ? this.extra.filter((e) => e.startsWith('rolled')).length : 0;
    if (filled + rolled >= planned) {
      if (k === 'deck' && this.salReload) return this.reloadSal();
      this.phase = k === 'hold' ? 'hatchOn' : 'done';
      if (this.phase === 'done') this.finish();
      return true;
    }
    const here = this.present().filter((o) => o.box && !o.box.out && o.box.pod === 'CLD');
    // The next box in the plan's sequence: the earliest one not yet on board.
    const want = here.map((o) => o.box!).concat(this.tractors.filter((o) => o.at !== 'lane' && o.box && !o.box.out).map((o) => o.box!)).sort((a, b) => a.n - b.n)[0];
    let pick: Tractor | undefined;
    if (this.strict) pick = here.find((o) => o.box === want);
    else pick = here.find((o) => this.freeSlots(k, o.box!.cls!).length > 0);
    if (!pick) {
      // The wanted box is queued behind the crane with no lane free: a tractor in a lane pulls out and goes round.
      const queued = this.tractors.find((o) => o.at === 'queue' && o.box === want);
      if (queued) {
        const out = here.find((o) => o.box !== want);
        if (out) { out.at = 'away'; out.lane = -1; out.tLeft = 75; this.say(out.name, `pulling out to let ${queued.name} under; going round.`, 'info'); }
      }
      const late = this.tractors.find((o) => o.late && o.box === want);
      if (late && here.length && !this.decided.late) this.askLate(late, here, k);
      return false;
    }
    const slot = this.freeSlots(k, pick.box!.cls!)[0];
    if (!slot) return false;
    const b = pick.box!;
    this.startMove({ x: LANES[pick.lane], z: this.laneZ }, cellPt(slot), b, `${b.id} on board`, () => {
      cols[slot.r][slot.t] = b; this.moves++;
      pick!.box = null; this.sendAway(pick!);
    });
    pick.box = null; // lifted off the chassis
    // keep it drawn on the spreader; the tractor waits for the crane to clear before leaving
    pick.at = 'lane';
    return true;
  }

  private reloadSal(): boolean {
    const s: Spot = !this.deck[0][0] ? { k: 'deck', r: 0, t: 0 } : { k: 'deck', r: 0, t: 1 };
    const b = this.apron as Box;
    this.startMove({ x: APRON_X, z: 0.4 }, cellPt(s), b, 'SAL01 back on board', () => { this.apron = null; this.deck[s.r][s.t] = b; this.salReload = false; this.moves++; });
    return true;
  }

  private hatchOn(): boolean {
    const from = this.hatch === 'apron' ? { x: APRON_X, z: 0.4 } : { x: 20, z: 6 };
    const g = this.hatch === 'bay14' ? GANTRY_S * 2 : 0;
    this.startMove(from, { x: 20, z: 0.2 }, 'HATCH', this.hatch === 'bay14' ? 'Hatch cover back from bay 14' : 'Hatch cover back on', () => {
      if (this.apron === 'HATCH') this.apron = null;
      this.hatch = 'closed'; this.phase = 'deckIn';
      this.stepTractors(0);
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
      kind: 'restow', title: 'Restow: SAL01 is on top of a box for here',
      text: `SAL01 goes on to Saltholm, but it sits on ${this.deck[s.r][s.t - 1]?.id ?? 'a box'} for Coldharbour. Tap an empty deck slot to shift it on board (1 move; that slot was planned for an export, which then rolls to another bay), or tap the apron to land it (2 moves: off now, back on at the end; it holds the apron).`,
      targets,
    };
  }

  private askHatch(): void {
    const targets: Target[] = [{ k: 'bay14' }];
    if (!this.apron) targets.unshift({ k: 'apron' });
    this.prompt = {
      kind: 'hatch', title: 'Hatch cover: where does it go?',
      text: this.apron ? 'The apron is taken by SAL01, so the cover can only go on bay 14\'s hatch (free now; bay 14 needs 2 extra moves later to open its hold).' : 'Tap the apron (lane 3 is shut until the cover goes back) or bay 14\'s hatch (lanes stay open; bay 14 needs 2 extra moves later, and the crane gantries there and back).',
      targets,
    };
  }

  private askLate(late: Tractor, here: Tractor[], k: 'deck' | 'hold'): void {
    const ok = here.filter((o) => this.freeSlots(k, o.box!.cls!).length > 0);
    this.prompt = {
      kind: 'late', title: `${late.box!.id} is late`,
      text: `${late.name} is stuck with ${late.box!.id}, the next box in the plan. Tap Wait to keep the plan's order (the crane stands until it comes), or tap a tractor that's here to load its box now (same weight class, another slot; the planner updates the bay plan).`,
      targets: [{ k: 'wait' }, ...ok.map((o): Target => ({ k: 'tractor', id: o.id }))],
    };
  }

  /** The player's answer: one of the prompt's targets. */
  choose(tg: Target): string {
    const p = this.prompt;
    if (!p || !p.targets.some((x) => JSON.stringify(x) === JSON.stringify(tg))) return '';
    this.prompt = null;
    if (p.kind === 'restow') {
      const s = { k: 'deck' as const, r: 0, t: 1 };
      const b = this.deck[0][1]!;
      this.deck[0][1] = null;
      if (tg.k === 'cell') {
        this.decided.restow = 'on board';
        this.startMove(cellPt(s), cellPt(tg.s), b, 'SAL01 shifted on board', () => { this.deck[tg.s.r][tg.s.t] = b; this.moves++; });
        this.extra.push('rolled: an L export rolled to another bay (its slot holds SAL01)');
        const li = this.loads.map((x) => x.cls).lastIndexOf('L'); if (li >= 0) this.loads.splice(li, 1);
        this.say('Planner', 'Noted: SAL01 in your slot, I\'ll roll one light export to bay 14.', 'info');
        return 'Shifting SAL01 on board.';
      }
      this.decided.restow = 'via the quay';
      this.startMove(cellPt(s), { x: APRON_X, z: 0.4 }, b, 'SAL01 to the apron', () => { this.apron = b; this.salReload = true; this.moves++; });
      this.extra.push('restow via the quay: 1 extra move to put SAL01 back');
      return 'Landing SAL01 on the apron.';
    }
    if (p.kind === 'hatch') {
      this.decided.hatch = tg.k === 'apron' ? 'apron' : 'bay 14';
      const g = tg.k === 'bay14' ? GANTRY_S * 2 : 0;
      this.hatch = 'crane';
      this.startMove({ x: 20, z: 0.2 }, tg.k === 'apron' ? { x: APRON_X, z: 0.4 } : { x: 20, z: 6 }, 'HATCH', tg.k === 'apron' ? 'Hatch cover to the apron' : 'Hatch cover to bay 14', () => {
        if (tg.k === 'apron') { this.apron = 'HATCH'; this.hatch = 'apron'; } else this.hatch = 'bay14';
        this.phase = 'holdOut';
      }, g);
      if (tg.k === 'bay14') this.extra.push('hatch cover on bay 14: 2 extra moves there before its hold opens');
      return tg.k === 'apron' ? 'Cover to the apron: lane 3 shut.' : 'Cover to bay 14\'s hatch.';
    }
    // late
    if (tg.k === 'wait') { this.decided.late = 'waited'; this.say('Foreman', 'Holding for the late box.', 'info'); return 'Waiting for the late box.'; }
    this.decided.late = 'loaded what was here'; this.strict = false;
    this.say('Planner', 'Fine, I\'ll update the bay plan as they go on.', 'info');
    return 'Loading the boxes that are here.';
  }

  private finish(): void {
    this.say('Foreman', `Bay 10 done at ${clockB(this.t)}: ${this.moves} moves, crane waiting ${Math.round(this.craneWait / 60)} min.`, 'good');
  }
}

export function clockB(t: number): string {
  const m = Math.floor(t / 60) + 2 * 60;
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
