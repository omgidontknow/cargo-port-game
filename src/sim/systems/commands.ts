/** Player and manager commands: applyCommand and the handlers it calls (one per Command type), rejects and the incoming-crane checks. Methods of Sim (src/sim/sim.ts), moved here unchanged; installed on Sim.prototype. */
import type { Command, Crane, Sim } from '../sim';
import type { Tractor } from '../types';
import { posLabel } from '../vessel';
import { hhmm } from '../quay/supervisor';
import { answerCard, handBackCards } from '../quay/cards';
import { taken, callOut, freeGangs, GANG_WALK, moveGang } from '../quay/gangs';
import { MAINT_FAIL_ODDS } from './constants';

export class CommandSystem {
  applyCommand(this: Sim, c: Command): void {
    // D3: the player sits at berth 1. A command for another berth's crane is refused (handing a crane over is its own
    // command); a dev command runs in that crane's berth.
    const ck = 'crane' in c && typeof c.crane === 'number' ? this.cranes[c.crane] : undefined;
    if (this.manager) return this.applyManager(c, ck);
    if (ck && ck.berth !== 0) {
      // Calling the next berth's end crane over (D3): a hand-over to your berth, decided there.
      if (c.type === 'CALL_CRANE' || c.type === 'PLAN_INCOMING' || c.type === 'CANCEL_CALL') { this.commandLog.push({ t: this.t, cmd: c }); const err = this.incomingCommand(c, ck, c.to ?? 0); return err ? this.reject(err) : undefined; }
      if (!c.type.startsWith('DEV_')) { this.commandLog.push({ t: this.t, cmd: c }); return this.reject(`${ck.name} works ${this.berths[ck.berth].name.toLowerCase()}: not yours`); }
      return this.inBerth(ck.berth, () => this.applyCommandHere(c));
    }
    this.applyCommandHere(c);
  }

  /**
   * E2, the shift manager's seat: the quay-wide commands run in the berth they're about; a berth's own commands (its
   * split, tractors, calls) only where you have stepped in.
   */
  applyManager(this: Sim, c: Command, ck: Crane | undefined): void {
    const log = () => this.commandLog.push({ t: this.t, cmd: c });
    if (c.type === 'STEP_IN' || c.type === 'HAND_BACK') { log(); const err = c.type === 'STEP_IN' ? this.stepIn(c.berth) : this.handBerthBack(c.berth); return err ? this.reject(err) : undefined; }
    if (c.type === 'HAND_CRANE') { log(); const err = ck ? this.inBerth(ck.berth, () => this.handCrane(ck.id, c.to, 'Shift manager')) : 'no such crane'; return err ? this.reject(err) : undefined; }
    // BACKLOG #79 / #83: a neighbouring berth's end crane, for the berth you've stepped into (`to`, the one on screen).
    if ((c.type === 'PLAN_INCOMING' || c.type === 'CANCEL_CALL' || (c.type === 'CALL_CRANE' && c.to !== undefined && ck && ck.berth !== c.to)) && ck) {
      log();
      const to = c.to ?? -1;
      if (!this.berths[to]) return this.reject('which berth? step in at one first');
      if (!this.steppedIn.has(to)) return this.reject(`step in at ${this.berths[to].name.toLowerCase()} first: its supervisor has it`);
      const err = this.incomingCommand(c, ck, to);
      return err ? this.reject(err) : undefined;
    }
    if (c.type === 'LEND_TRACTORS') { log(); const err = this.lendTractors(c.from, c.to, c.n, 'Shift manager'); return err ? this.reject(err) : undefined; }
    if (c.type === 'GANG_MOVE' || c.type === 'GANG_CALLOUT' || c.type.startsWith('DEV_') && !ck) return this.applyCommandHere(c);
    // A gang to a parked crane: the manager's, at any berth.
    if (c.type === 'CALL_CRANE' && ck && this.pool) return this.inBerth(ck.berth, () => this.applyCommandHere(c));
    if (c.type === 'ANSWER_CARD') { const k = this.cards[c.id]; return this.inBerth(k ? k.berth : 0, () => this.applyCommandHere(c)); }
    const b = ck ? ck.berth : 'berth' in c && typeof c.berth === 'number' ? c.berth : -1;
    if (c.type.startsWith('DEV_') && ck) return this.inBerth(ck.berth, () => this.applyCommandHere(c));
    if (b < 0 || !this.berths[b]) { log(); return this.reject('which berth? step in at one first'); }
    if (!this.steppedIn.has(b)) { log(); return this.reject(`step in at ${this.berths[b].name.toLowerCase()} first: its supervisor has it`); }
    this.inBerth(b, () => this.applyCommandHere(c));
  }

  /** E2: take a berth over from its supervisor. Its calls come to you; its split stays as it is till you change it. */
  stepIn(this: Sim, b: number): string | null {
    const berth = this.berths[b];
    if (!berth || !berth.cranes.length) return 'no such berth';
    if (this.steppedIn.has(b)) return `you're already at ${berth.name.toLowerCase()}`;
    this.steppedIn.add(b);
    this.log('ops', `Shift manager: stepping in at ${berth.name.toLowerCase()}; its calls come to you`);
    this.radio.announce(`${berth.name} supervisor`, `You have ${berth.name.toLowerCase()}. I'll bring you its calls.`, 'info', null);
    return null;
  }

  /** E2: hand a berth back. Its supervisor answers its open calls as it would have, and takes the split again. */
  handBerthBack(this: Sim, b: number): string | null {
    const berth = this.berths[b];
    if (!berth || !this.steppedIn.has(b)) return `you're not at ${berth ? berth.name.toLowerCase() : 'that berth'}`;
    this.inBerth(b, () => {
      handBackCards(this);
      if (this.splitOverride) { this.splitOverride = false; this.splitDue.push({ why: 'hand', crane: -1 }); }
    });
    this.steppedIn.delete(b);
    this.log('ops', `Shift manager: ${berth.name.toLowerCase()} handed back to its supervisor`);
    this.radio.announce(`${berth.name} supervisor`, `I have ${berth.name.toLowerCase()} again.`, 'info', null);
    return null;
  }

  /**
   * E2: lend n of one berth's tractors to the other's fleet. Free ones first, then those whose trip ends soonest; each
   * goes once its trip is done (as with a crane handed over). A berth working a ship keeps one for each working crane.
   */
  lendTractors(this: Sim, from: number, to: number, n: number, who: string): string | null {
    const a = this.berths[from], b = this.berths[to];
    if (!a || !b || from === to) return 'no such berth';
    const fleet = this.tractors.filter((t) => t.berth === from && !(t.follow !== undefined && t.follow >= 0));
    const call = this.calls[a.call];
    const keep = call && call.status === 'working' ? a.cranes.filter((c) => c.active).length : 0;
    const k = Math.min(Math.max(0, Math.floor(n)), fleet.length - keep);
    if (k <= 0) return `${a.name.toLowerCase()} has no tractors to spare (${fleet.length} for ${keep} working crane${keep === 1 ? '' : 's'})`;
    const rank = (t: Tractor) => (t.wi < 0 ? 0 : t.load === null ? 1 : 2);
    const goes = [...fleet].sort((x, y) => rank(x) - rank(y) || y.id - x.id).slice(0, k);
    for (const t of goes) t.follow = to;
    this.log('ops', `${who}: ${goes.map((t) => t.name).join(', ')} lent to ${b.name.toLowerCase()} (each once its trip is done)`);
    return null;
  }

  applyCommandHere(this: Sim, c: Command): void {
    this.commandLog.push({ t: this.t, cmd: c });
    if (c.type === 'RS_ORDER') {
      const r = this.rs[c.rs];
      if (!r) return this.reject('no such reach stacker');
      const err = this.validateRsOrder(r, c.order, true);
      if (err) return this.reject(err);
      r.orders.push(c.order);
    }
    if (c.type === 'RS_CANCEL') {
      const r = this.rs[c.rs];
      // The order in progress can't be cancelled (the machine may be holding a box); queued ones can, any of them.
      if (r && c.index === undefined) r.orders.pop();
      else if (r && c.index !== undefined && c.index >= 0 && c.index < r.orders.length) r.orders.splice(c.index, 1);
    }
    if (c.type === 'RS_MOVE') {
      // Reordering is the player's call: an order that no longer fits when its turn comes is cancelled with a message.
      const r = this.rs[c.rs];
      const j = c.index + Math.sign(c.by);
      if (r && c.index >= 0 && c.index < r.orders.length && j >= 0 && j < r.orders.length) [r.orders[c.index], r.orders[j]] = [r.orders[j], r.orders[c.index]];
    }
    if (c.type === 'RS_PLACE') {
      // #87: drag an order to a new place, or to the other machine you drive (YM4: orders move only when you move them).
      const r = this.rs[c.rs], t = this.rs[c.to];
      if (!r || !t) return this.reject('no such reach stacker');
      const err = this.rsPlaceError(r, c.index, t);
      if (err) return this.reject(err);
      if (t !== r && !t.manual) return this.reject(`${t.name} is not yours to drive`);
      const [o] = r.orders.splice(c.index, 1);
      t.orders.splice(Math.max(0, Math.min(t.orders.length, Math.floor(c.at))), 0, o);
    }
    if (c.type === 'TRUCK_RULE') this.truckRule = c.rule === 'ship' ? 'ship' : 'first';
    if (c.type === 'TRUCK_CALL') {
      const k = this.landside?.trucks.find((x) => x.id === c.truck);
      if (!k || (k.state !== 'atHold' && k.state !== 'toHold' && k.state !== 'waitHold')) return this.reject('that truck is not waiting in the holding area');
      k.called = true;
    }
    if (c.type === 'GATE') {
      const err = this.landside ? this.landside.decide(c.truck, c.action, c.reason ?? null, 'player', c.value) : 'no gate';
      if (err) this.reject(err);
    }
    if (c.type === 'DEV_BREAK') {
      const cr = this.cranes[c.crane];
      if (!cr) return this.reject('no such crane');
      if (cr.downUntil >= 0 || cr.breakPending > 0) return this.reject(`${cr.name} is already down`);
      cr.breakPending = Math.max(1, Math.min(600, c.minutes));
      this.log('ops', `Dev: ${cr.name} will break down after its current move`);
    }
    if (c.type === 'DEV_CALL_CRANE' || c.type === 'CALL_CRANE') {
      const cr = this.cranes[c.crane];
      const call = cr && this.callOf(cr);
      if (!cr || cr.active) return this.reject(cr ? `${cr.name} is already working` : 'no such crane');
      if (!call || call.status !== 'working') return this.reject('no ship being worked');
      if (this.pool && c.type === 'CALL_CRANE') {
        // E0: a gang from the pool walks to it (none free: move one or call one out).
        if (taken(this, cr)) return this.reject(`${cr.name}'s gang is on its way`);
        if (freeGangs(this) <= 0) return this.reject('no gang free: move one from another crane, or call one out');
        cr.joinAt = this.t + GANG_WALK;
        this.log('ops', `Controller: a free gang to ${cr.name}, in ~${hhmm(cr.joinAt)}`);
        return;
      }
      if (c.type === 'CALL_CRANE') this.log('ops', `Controller: ${cr.name} called to ${call.name}; its gang is on from ${hhmm(this.t)}`);
      const m = this.maint;
      if (m && m.crane === cr.id && m.pulled < 0 && this.t < m.truth) {
        m.pulled = this.t;
        this.log('ops', `Controller: ${cr.name} called off maintenance ~${Math.round((m.truth - this.t) / 60)} min before it was done; the job is left unfinished`);
        this.radio.announce('Engineer', `${cr.name} is yours, but we hadn't finished: we'll come back to it after the ship. Until then it may let you down.`, 'warn', cr);
        if (m.failRoll < MAINT_FAIL_ODDS) { this.pendingBreaks.push({ crane: cr.id, at: this.t + m.failAfter, minutes: m.failMin }); m.failed = true; }
      }
      this.joinCrane(cr);
    }
    if (c.type === 'DEV_HAND_CRANE') {
      const err = this.handCrane(c.crane, c.to, 'Dev');
      if (err) return this.reject(err);
    }
    if (c.type === 'RELEASE_CRANE' && c.to !== undefined && c.to !== this.cranes[c.crane]?.berth) {
      const err = this.handCrane(c.crane, c.to, 'Controller');
      if (err) return this.reject(err);
      return;
    }
    if (c.type === 'RELEASE_CRANE') {
      const err = this.releaseCrane(c.crane);
      if (err) return this.reject(err);
    }
    if (c.type === 'GANG_MOVE') {
      const err = moveGang(this, c.from, c.to, 'Shift manager');
      if (err) return this.reject(err);
    }
    if (c.type === 'GANG_CALLOUT') {
      const err = callOut(this, c.target, 'Shift manager');
      if (err) return this.reject(err);
    }
    if (c.type === 'ANSWER_CARD') {
      if (!this.cardsOnAll || (!this.cardsOn && this.cards[c.id]?.kind !== 'gangShort')) return this.reject('calls are off');
      const err = answerCard(this, c.id, c.option);
      if (err) return this.reject(err);
    }
    if (c.type === 'DEV_CARDS') {
      this.cardsOn = c.on;
      if (!c.on) for (const k of this.cards) if (k.status === 'open') k.status = 'lapsed';
      this.log('ops', `Dev: supervisor's calls ${c.on ? 'on' : 'off'}`);
    }
    if (c.type === 'FEED_FIRST') {
      if (this.tractorMode !== 'pooled') return this.reject('feed first needs pooled tractors (fixed: give the crane more with +)');
      const cr = c.crane >= 0 ? this.cranes[c.crane] : null;
      if (c.crane >= 0 && (!cr || !cr.active)) return this.reject(cr ? `${cr.name} is not working this ship` : 'no such crane');
      this.favour = cr ? cr.id : -1;
      this.log('ops', `Controller: ${cr ? `feed ${cr.name} first` : 'feed the long crane first (as usual)'}`);
    }
    if (c.type === 'DEV_MOVE_POS' || c.type === 'MOVE_POS') {
      const err = this.movePosition(c.pos, c.crane, c.type === 'MOVE_POS', c.type === 'MOVE_POS' ? c.at : undefined);
      if (err) return this.reject(err);
    }
    if (c.type === 'DEV_SUPERVISOR') {
      this.supervisor = c.on;
      this.log('ops', `Dev: berth supervisor ${c.on ? 'on' : 'off'}`);
      if (c.on && !this.splitOverride) this.splitDue.push({ why: 'hand', crane: -1 });
    }
    if (c.type === 'PLAN_SPLIT') {
      const err = this.planSplit(c.groups);
      if (err) return this.reject(err);
    }
    if (c.type === 'SPLIT_AUTO') {
      if (this.playerSplit) return this.reject('the split is yours tonight: change it on the lanes');
      if (!this.splitOverride) return this.reject('the supervisor already has the split');
      this.splitOverride = false;
      this.log('ops', 'Controller: split handed back to the supervisor');
      this.splitDue.push({ why: 'hand', crane: -1 });
    }
    if (c.type === 'TRACTOR_MODE') {
      // Into fixed: a tractor busy for a crane stays with that crane (changes come only between trips).
      if (c.mode === 'fixed' && this.tractorMode !== 'fixed') for (const t of this.fleet) t.fixedTo = t.wi >= 0 ? this.wis[t.wi].crane : -1;
      this.tractorMode = c.mode;
      if (c.favour !== undefined) this.favour = c.favour;
      if (c.sizes !== undefined) this.fixedPlan = c.sizes.length ? c.sizes.slice(0, this.cranes.length) : null;
      this.log('ops', `Controller: tractors ${c.mode === 'pooled' ? `pooled${this.favour >= 0 ? `, favouring ${this.cranes[this.favour]?.name}` : ''}` : `fixed to cranes${this.fixedPlan ? ` (${this.fixedPlan.join('/')})` : ''}`}`);
    }
    if (c.type === 'DEV_TRUCKS') {
      if (!this.landside) { this.reject('no gate in this scenario'); return; }
      for (let i = 0; i < Math.max(1, Math.min(10, c.n)); i++) {
        const err = this.landside.devTruck(c.gcase, c.misread);
        if (err) { this.reject(err); break; }
      }
    }
  }

  reject(this: Sim, msg: string): void { this.lastReject = { t: this.t, msg }; this.log('cmd', `Not possible: ${msg}`); }

  /**
   * BACKLOG #79: the controller of berth `to` and the next berth's end crane: call it over now (D3's hand-over), once
   * it has no bays left there ("when free"), take a "when free" call back, or plan its bays here before it comes.
   */
  incomingCommand(this: Sim, c: Command, cr: Crane, to: number): string | null {
    const from = this.berths[cr.berth], dst = this.berths[to];
    if (!from || !dst || Math.abs(cr.berth - to) !== 1) return `${cr.name} can't come to ${dst ? dst.name.toLowerCase() : 'that berth'}`;
    const pend = this.pendingHands.find((h) => h.crane === cr.id && h.to === to && h.free);
    const coming = !!pend || cr.handTo === to;
    if (c.type === 'CANCEL_CALL') {
      if (!pend) return cr.handTo === to ? `${cr.name} is already on its way` : `${cr.name} wasn't called`;
      this.pendingHands = this.pendingHands.filter((h) => h !== pend);
      this.log('ops', `Controller: call for ${cr.name} taken back`);
      return null;
    }
    if (c.type === 'PLAN_INCOMING') {
      const end = to > cr.berth ? from.cranes[from.cranes.length - 1] : from.cranes[0];
      if (!coming && (end !== cr || from.cranes.length < 2)) return `${cr.name} can't come to ${dst.name.toLowerCase()}`;
      const err = this.inBerth(to, () => {
        const call = this.calls[this.activeCall];
        if (!call || call.status !== 'working') return 'no ship being worked';
        for (const pos of c.pos) {
          const src = this.quayCranes.find((k) => this.cranePositions(k, k.seqIdx).includes(pos));
          if (!src) return `bay position ${pos} is not in any crane's queue`;
          if (!this.movable(src, pos)) return `${posLabel(call, pos)} is already started (tractors are on their way for its boxes)`;
        }
        return null;
      });
      if (err) return err;
      cr.planned = [...new Set(c.pos)]; cr.planTo = to;
      this.inBerth(to, () => { const call = this.calls[this.activeCall]; this.log('ops', `Controller: planned for ${cr.name} once it comes: ${cr.planned!.length ? cr.planned!.map((p) => posLabel(call, p)).join(' ') : 'no bays'}`); });
      return null;
    }
    if (c.type !== 'CALL_CRANE') return 'not a call';
    if (coming) return `${cr.name} is already called`;
    if (c.when !== 'free') { const err = this.inBerth(cr.berth, () => this.handCrane(cr.id, to, 'Controller')); if (!err && pend) this.pendingHands = this.pendingHands.filter((h) => h !== pend); return err; }
    // When free: the same rules as a hand-over, checked now (end crane, not its berth's last), then it waits for its bays.
    const end = to > cr.berth ? from.cranes[from.cranes.length - 1] : from.cranes[0];
    if (end !== cr) return `only ${end.name} can come: the cranes can't pass each other`;
    if (from.cranes.length < 2) return `${cr.name} is ${from.name.toLowerCase()}'s last crane`;
    if (cr.downUntil >= 0 || cr.breakPending > 0) return `${cr.name} is broken down`;
    this.pendingHands.push({ crane: cr.id, to, at: this.t, free: true });
    this.log('ops', `Controller: ${cr.name} to come to ${dst.name.toLowerCase()} once its bays at ${from.name.toLowerCase()} are done`);
    this.radio.announce(`${from.name} supervisor`, `${cr.name} comes to you when it's done here.`, 'info', cr);
    return null;
  }
}
