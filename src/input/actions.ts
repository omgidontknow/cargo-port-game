/**
 * Input is separate from actions: keyboard, mouse buttons and touch all trigger the same named actions.
 * Handlers are registered by the game (sim commands via GameLoop.command, or view-only changes).
 */
export type ActionId =
  | 'time.togglePause' | 'time.speed' | 'time.skip' | 'time.step' | 'time.minute'
  | 'ui.menu' | 'ui.deselect' | 'ui.map' | 'ui.pulse' | 'ui.bigMap' | 'view.zoom' | 'view.pan' | 'view.fit' | 'view.all' | 'view.mode' | 'view.tap' | 'view.infoClose' | 'radio.go'
  | 'view.watch' | 'view.watchRs' | 'quay.lanes' | 'quay.selectBay' | 'quay.moveBay' | 'quay.nextBay' | 'quay.handBack' | 'quay.feedFirst' | 'quay.callCrane' | 'quay.callFree' | 'quay.cancelCall' | 'quay.clearPlan' | 'quay.releaseCrane' | 'quay.sendCrane' | 'quay.tractorMode' | 'quay.tractors' | 'quay.answer' | 'quay.callMode' | 'plan.bay' | 'plan.give' | 'plan.send' | 'plan.drop' | 'plan.clear' | 'ui.calls'
  | 'mgr.crane' | 'mgr.gangTo' | 'mgr.free' | 'mgr.callout' | 'mgr.hand' | 'mgr.lend' | 'mgr.stepIn' | 'mgr.handBack'
  | 'game.restart' | 'game.new' | 'save.export' | 'save.import'
  | 'overlay.toggle'
  | 'dev.toggleMenu' | 'dev.copyState' | 'dev.loadFixture' | 'dev.autoplay' | 'dev.light' | 'dev.plain' | 'dev.trucks' | 'dev.crane'
  | 'stint.begin' | 'stint.again' | 'stint.variant' | 'stint.continue' | 'stint.debrief' | 'debrief.whatif'
  | 'codex.open' | 'codex.close'
  | 'gate.select' | 'gate.fix' | 'gate.fixApply' | 'gate.fixCancel' | 'gate.admit' | 'gate.trouble' | 'gate.refuse' | 'gate.review' | 'gate.reviewClose' | 'gate.answer'
  | 'yard.job' | 'yard.stack' | 'yard.clear' | 'yard.undo' | 'yard.slots' | 'yard.trace' | 'yard.dig' | 'yard.cancel' | 'yard.up' | 'yard.down' | 'yard.qsel' | 'yard.rs' | 'yard.give' | 'yard.place'
  | 'view.stations' | 'hold.rule' | 'hold.call';

export interface ActionArgs {
  /** Numeric argument: speed, zoom factor, etc. */
  n?: number;
  /** Second numeric argument (e.g. pan dy, zoom anchor y). */
  m?: number;
  /** Extra numbers (zoom anchor x/y). */
  x?: number;
  y?: number;
  /** String argument: overlay name, fixture id, rung id. */
  s?: string;
}

export type Handler = (args: ActionArgs) => void;

export class Actions {
  private handlers = new Map<ActionId, Handler>();
  /** Every triggered action, newest last (dev menu / tests). */
  readonly history: { id: ActionId; args: ActionArgs; source: string }[] = [];

  on(id: ActionId, h: Handler): void { this.handlers.set(id, h); }

  trigger(id: ActionId, args: ActionArgs = {}, source = 'code'): boolean {
    const h = this.handlers.get(id);
    this.history.push({ id, args, source });
    if (this.history.length > 200) this.history.shift();
    if (!h) return false;
    h(args);
    return true;
  }
}

/** Parse a data-action attribute like "time.speed:30" or "overlay.toggle:paths". */
export function parseActionAttr(attr: string): { id: ActionId; args: ActionArgs } {
  const [id, arg, arg2] = attr.split(':');
  const args: ActionArgs = {};
  if (arg !== undefined) { if (/^-?\d+(\.\d+)?$/.test(arg)) args.n = Number(arg); else args.s = arg; }
  if (arg2 !== undefined && /^-?\d+(\.\d+)?$/.test(arg2)) args.n = Number(arg2); // "dev.trucks:NO_VGM:3": s + n
  return { id: id as ActionId, args };
}

/** Default keyboard bindings. Key = KeyboardEvent.key. */
export const KEY_BINDINGS: Record<string, string> = {
  ' ': 'time.togglePause',
  '1': 'time.speed:1', '2': 'time.speed:5', '3': 'time.speed:10', '4': 'time.speed:30', '5': 'time.speed:300',
  '.': 'time.step', ',': 'time.minute',
  '+': 'view.zoom:1.25', '=': 'view.zoom:1.25', '-': 'view.zoom:0.8', '0': 'view.fit', '9': 'view.all', v: 'view.mode', V: 'view.mode', s: 'view.stations', S: 'view.stations',
  ArrowLeft: 'view.pan:-40', ArrowRight: 'view.pan:40',
  '`': 'dev.toggleMenu',
  a: 'gate.admit', f: 'gate.fix', Escape: 'yard.clear',
};
