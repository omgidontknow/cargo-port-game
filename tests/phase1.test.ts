import { describe, expect, test } from 'vitest';
import { GameLoop } from '../src/game/loop';
import { loadSave, makeSave, parseSave } from '../src/game/save';
import { makeBot } from '../src/game/bots';
import { stintReport } from '../src/sim/stint';
import { checkDigitOk, EXPECTED } from '../src/sim/landside';
import { Truck } from '../src/sim/types';
import { cardSummary, decisionReviewHtml } from '../src/view/consoles';

function untilAtGate(g: GameLoop, pred: (k: Truck) => boolean, maxMin = 120): Truck {
  const end = g.sim.t + maxMin * 60;
  while (g.sim.t < end) {
    const at = g.sim.landside!.trucks.filter((x) => x.state === 'atGate' && !x.decision);
    const k = at.find(pred);
    if (k) return k;
    for (const x of at) { const e = EXPECTED[x.gcase]; if (x.ocr && x.ocr.read !== x.box) g.command({ type: 'GATE', truck: x.id, action: 'FIX' }); g.command({ type: 'GATE', truck: x.id, action: e.action, reason: e.reason ?? undefined }); }
    g.sim.step();
  }
  throw new Error('no matching truck reached the gate');
}

describe('Phase 1: gate stint', () => {
  test('the player is in charge from the stint start; the auto clerk stops deciding', () => {
    const g = new GameLoop('gate-stint', 1);
    expect(g.sim.stintActive).toBe(true);
    const k = untilAtGate(g, () => true);
    expect(k.decision).toBeNull();
    for (let i = 0; i < 600; i++) g.sim.step(); // 5 min: the auto clerk would have decided by now
    expect(k.decision).toBeNull();
  });

  test('admitting a held box is a wrong admit, penalised and explained in the debrief', () => {
    const g = new GameLoop('gate-stint', 2);
    const k = untilAtGate(g, (x) => x.gcase === 'CUSTOMS_HOLD' || x.gcase === 'LINE_HOLD');
    g.command({ type: 'GATE', truck: k.id, action: 'ADMIT' });
    g.sim.step();
    expect(k.decision?.kind).toBe('wrongAdmit');
    const r = stintReport(g.sim)!;
    expect(r.penalties.some((p) => p.points > 0)).toBe(true);
    expect(r.mistakes.join(' ')).toContain(k.plate);
  });

  test('a wrong decision keeps a snapshot of the card and the review shows the comparison', () => {
    const g = new GameLoop('gate-stint', 2);
    const k = untilAtGate(g, (x) => x.gcase === 'SEAL_MISMATCH');
    const doorSeal = k.docs.sealOnDoor!, docSeal = k.docs.sealDoc!;
    g.command({ type: 'GATE', truck: k.id, action: 'ADMIT' });
    g.sim.step();
    const e = g.sim.landside!.decisions.find((x) => x.truck === k.id)!;
    expect(e.d.correct).toBe(false);
    expect(e.d.shown.docs.sealOnDoor).toBe(doorSeal);
    const html = decisionReviewHtml(e.d, false);
    expect(html).toContain(doorSeal);
    expect(html).toContain(docSeal);
    expect(html).toContain('Seal: door camera vs booking');
    expect(html).toContain('Trouble ticket: seal discrepancy');
  });

  test('the card summary flags each problem and holds back checks a misread makes impossible', () => {
    const g = new GameLoop('gate-stint', 3);
    const ls = g.sim.landside!;
    const want: Record<string, RegExp> = {
      CLEAN: /(All|System) checks pass/, SEAL_MISMATCH: /^✓ System checks pass\. Now check the seal by eye\.$/, NO_VGM: /1 problem: no VGM/, NO_BOOKING: /1 problem: no booking/,
      OCR_MISREAD: /check digit.*camera image/, CUSTOMS_HOLD: /customs hold/, LINE_HOLD: /line hold/, NOT_AVAILABLE: /box not here/, NO_APPOINTMENT: /no appointment/,
    };
    const seen = new Set<string>();
    const end = g.sim.t + 4 * 3600;
    while (g.sim.t < end && seen.size < Object.keys(want).length) {
      for (const x of ls.trucks.filter((k) => k.state === 'atGate' && !k.decision)) {
        const hidden = x.gcase !== 'OCR_MISREAD' && x.ocr && x.ocr.read !== x.box; // misread hiding a second problem
        if (hidden) expect(cardSummary(ls.shown(x)), 'misread + ' + x.gcase).toMatch(/check digit.*camera image/);
        else if (want[x.gcase]) { expect(cardSummary(ls.shown(x)), x.gcase).toMatch(want[x.gcase]); seen.add(x.gcase); }
        const e = EXPECTED[x.gcase];
        if (x.ocr && x.ocr.read !== x.box) g.command({ type: 'GATE', truck: x.id, action: 'FIX' });
        g.command({ type: 'GATE', truck: x.id, action: e.action, reason: e.reason ?? undefined });
      }
      g.sim.step();
    }
    expect([...seen].sort()).toEqual(Object.keys(want).sort());
  });

  test('the expected handling refuses holds and tickets fixable problems', () => {
    expect(EXPECTED.CUSTOMS_HOLD.action).toBe('REFUSE');
    expect(EXPECTED.CLEAN.action).toBe('ADMIT');
    expect(EXPECTED.SEAL_MISMATCH.action).toBe('TROUBLE');
  });

  test('an OCR misread fails the check digit and can be corrected', () => {
    const g = new GameLoop('gate-stint', 3);
    const k = untilAtGate(g, (x) => x.gcase === 'OCR_MISREAD', 240);
    expect(checkDigitOk(k.ocr!.read)).toBe(false);
    expect(checkDigitOk(k.box)).toBe(true);
    g.command({ type: 'GATE', truck: k.id, action: 'FIX' });
    g.sim.step();
    expect(k.ocr!.read).toBe(k.box);
  });

  test('good bot scores well; careless bot scores worse', () => {
    const play = (kind: 'good' | 'fuzz') => {
      const g = new GameLoop('gate-stint', 2); const bot = makeBot(kind, 2);
      while (!g.sim.stintEnded) { bot.step(g.sim, (c) => g.command(c)); g.sim.step(); }
      return stintReport(g.sim)!;
    };
    const good = play('good'), fuzz = play('fuzz');
    expect(good.grade).toMatch(/[AB]/);
    expect(fuzz.score).toBeLessThan(good.score);
  });
});

describe('Phase 1: yard stint', () => {
  test('RS orders are validated: outside the zone and nonsense moves are rejected', () => {
    const g = new GameLoop('yard-stint', 1);
    g.sim.step();
    const r = g.sim.rs[0];
    expect(r.manual).toBe(true);
    expect(g.sim.validateRsOrder(r, { k: 'shift', from: { bay: 0, row: 0 }, to: { bay: 0, row: 0 } }, true)).toBe('same stack');
    expect(g.sim.validateRsOrder(r, { k: 'shift', from: { bay: 0, row: 0 }, to: { bay: 30, row: 0 } }, true)).toMatch(/outside/);
    g.command({ type: 'RS_ORDER', rs: 0, order: { k: 'shift', from: { bay: 0, row: 0 }, to: { bay: 0, row: 0 } } });
    g.sim.step();
    expect(g.sim.lastReject?.msg).toBe('same stack');
  });

  test('good bot finishes the stint with a debrief', () => {
    const g = new GameLoop('yard-stint', 2); const bot = makeBot('good', 2);
    while (!g.sim.stintEnded) { bot.step(g.sim, (c) => g.command(c)); g.sim.step(); }
    const r = stintReport(g.sim)!;
    expect(r.role).toBe('yard');
    expect(r.over).toBe(true);
    expect(r.score).toBeGreaterThan(60);
  });

  test('save and resume mid-stint restores the exact state', () => {
    const g = new GameLoop('yard-stint', 4); const bot = makeBot('good', 4);
    for (let i = 0; i < 2400; i++) { bot.step(g.sim, (c) => g.command(c)); g.sim.step(); }
    const h = loadSave(parseSave(JSON.stringify(makeSave(g))));
    expect(h.sim.fingerprint()).toBe(g.sim.fingerprint());
    const b1 = makeBot('good', 4), b2 = makeBot('good', 4);
    for (let i = 0; i < 1200; i++) { b1.step(g.sim, (c) => g.command(c)); g.sim.step(); b2.step(h.sim, (c) => h.command(c)); h.sim.step(); }
    expect(h.sim.fingerprint()).toBe(g.sim.fingerprint());
  });
});

describe('Dev: send trucks (E1)', () => {
  test('DEV_TRUCKS sends trucks with the asked-for problem, and replays identically', () => {
    const g = new GameLoop('gate-stint', 2);
    const before = g.sim.landside!.trucks.length;
    g.command({ type: 'DEV_TRUCKS', n: 1, gcase: 'NO_VGM' });
    g.command({ type: 'DEV_TRUCKS', n: 1, gcase: 'CUSTOMS_HOLD' });
    g.command({ type: 'DEV_TRUCKS', n: 5 });
    g.sim.step();
    const fresh = g.sim.landside!.trucks.slice(before);
    expect(fresh.length).toBe(7);
    expect(fresh[0].gcase).toBe('NO_VGM'); expect(fresh[0].kind).toBe('DROP');
    expect(fresh[1].gcase).toBe('CUSTOMS_HOLD'); expect(fresh[1].kind).toBe('PICK');
    for (let i = 0; i < 1200; i++) g.sim.step();
    const r = GameLoop.replay(g.scenarioId, g.seed, g.log, g.sim.tick);
    expect(JSON.stringify(r.sim.landside!.trucks.map((k) => [k.id, k.state, k.gcase]))).toBe(JSON.stringify(g.sim.landside!.trucks.map((k) => [k.id, k.state, k.gcase])));
  });
});

describe('Guided first shift (D6)', () => {
  test('once the player takes over, problems arrive in the teaching order', () => {
    const g = new GameLoop('gate-first', 1);
    const script = g.sim.scenario.landside!.script!;
    const known = new Set(g.sim.landside!.trucks.map((k) => k.id));
    const seen: string[] = [];
    const end = g.sim.t + 50 * 60;
    while (g.sim.t < end) {
      for (const k of g.sim.landside!.trucks) if (!known.has(k.id)) { known.add(k.id); seen.push(k.gcase); }
      for (const x of g.sim.landside!.trucks.filter((k) => k.state === 'atGate' && !k.decision)) {
        const e = EXPECTED[x.gcase];
        if (x.ocr && x.ocr.read !== x.box) g.command({ type: 'GATE', truck: x.id, action: 'FIX' });
        g.command({ type: 'GATE', truck: x.id, action: e.action, reason: e.reason ?? undefined });
      }
      g.sim.step();
    }
    expect(seen.length).toBeGreaterThan(5);
    expect(seen).toEqual(script.slice(0, seen.length).map((e) => e.replace('OCR_MISREAD+', '')));
  });
});

describe('Typed OCR correction (C3)', () => {
  test('typing the right number fixes the read; a typo is kept and admitting it is an inventory error', () => {
    const g = new GameLoop('gate-stint', 1);
    const k = untilAtGate(g, (x) => x.gcase === 'OCR_MISREAD');
    g.command({ type: 'GATE', truck: k.id, action: 'FIX', value: 'abcd1234567' }); g.sim.step();
    expect(k.ocr!.read).toBe('ABCD1234567'); expect(k.ocr!.fixed).toBe(false);
    g.command({ type: 'GATE', truck: k.id, action: 'FIX', value: k.box.slice(0, 4) + ' ' + k.box.slice(4) }); g.sim.step();
    expect(k.ocr!.read).toBe(k.box); expect(k.ocr!.fixed).toBe(true);
    expect(cardSummary(g.sim.landside!.shown(k))).toContain('checks pass');
    const k2 = untilAtGate(g, (x) => x.kind === 'DROP' && x.gcase === 'CLEAN' && x.id !== k.id);
    const typo = k2.box.slice(0, 10) + String((Number(k2.box[10]) + 1) % 10);
    g.command({ type: 'GATE', truck: k2.id, action: 'FIX', value: typo });
    g.command({ type: 'GATE', truck: k2.id, action: 'ADMIT' }); g.sim.step();
    expect(k2.decision!.kind).toBe('inventory');
  });
});

describe('OCR misread hiding a second problem', () => {
  test('after the correction the real problem shows, and the expected call says both', () => {
    const g = new GameLoop('gate-stint', 4);
    g.command({ type: 'DEV_TRUCKS', n: 1, gcase: 'NO_VGM', misread: true });
    g.sim.step();
    const k = untilAtGate(g, (x) => x.gcase === 'NO_VGM' && !!x.ocr?.wasMisread);
    expect(cardSummary(g.sim.landside!.shown(k))).toMatch(/check digit/);
    g.command({ type: 'GATE', truck: k.id, action: 'FIX', value: k.box }); g.sim.step();
    expect(cardSummary(g.sim.landside!.shown(k))).toMatch(/1 problem: no VGM/);
    g.command({ type: 'GATE', truck: k.id, action: 'TROUBLE', reason: 'NO_VGM' }); g.sim.step();
    expect(k.decision!.correct).toBe(true);
    expect(k.decision!.expected).toBe('Correct the box number, then trouble ticket: no VGM');
  });
});
