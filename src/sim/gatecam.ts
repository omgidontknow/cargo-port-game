/**
 * Gate camera conditions (A-028, SIMPLIFIED): what the in-gate rear-door camera saw when the truck pulled up.
 * Light, rain, glare, dirt, peeling paint, dents, skew, where the number is painted, where the door lock bars
 * sit, and the state of the seal tag. The sim picks these (seeded) so the photo the view draws and the OCR
 * read the sim produces come from the same picture: a character hidden by a lock bar or washed out by glare
 * is the one the OCR gets wrong.
 *
 * The OCR "confidence" here is simulated from those conditions, not a real OCR engine run on the image.
 * Geometry is in door units: u across the door (0 = left edge, 1 = right edge), v down it (0 = top).
 */
import type { Rng } from './rng';

export type CamLight = 'night' | 'floodlit' | 'dawn' | 'rain';
export interface Spot { u: number; v: number; r: number }
export interface CamConditions {
  hue: number; // box paint colour (HSL hue)
  light: CamLight;
  glare: Spot | null; // floodlight glare on the doors
  dirt: number; // 0..1 overall grime
  mud: Spot[]; // heavy patches of dirt
  peel: number[]; // character slots (0..10) with flaking paint
  dent: Spot | null;
  skew: number; // degrees (truck not square to the camera)
  barOffset: number; // lock bars shifted from their nominal place (door make), in u
  markX: number; // left edge of the number, in u
  markY: number; // baseline of the number, in v
  scale: number; // character size relative to nominal
  seal: { dirt: number; angle: number; faded: boolean; glare: boolean };
  /** Why the OCR misread (the slot it got wrong, and the visible cause), if it did. */
  cause: { slot: number; why: 'bar' | 'glare' | 'mud' | 'peel' | 'dent' } | null;
}

/** Door aspect (height/width of the door area in the photo) for round spots. */
export const DOOR_ASPECT = 294 / 640;
/** Nominal width of one character of the number at scale 1, in u (bold 40 px monospace on a 640 px door). */
export const CHAR_W = 0.0377;
/** Lock bar positions on the doors at zero offset (the right door carries the number: bars 2 and 3). */
export const BARS = [0.16, 0.36, 0.64, 0.84];
const BAR_HALF = 0.0065; // half a bar's width, in u
/** Column of each of the 11 characters in "OWNR SSSSSS C" (spaces between the groups). */
export const SLOT_COL = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 12];

/** Characters OCR engines confuse, kept to the ISO 6346 grammar (letter for letter, digit for digit). */
export const LOOKALIKE: Record<string, string> = {
  '0': '8', '8': '3', '3': '8', '1': '7', '7': '1', '5': '6', '6': '5', '2': '7', '9': '8', '4': '1',
  N: 'M', M: 'N', W: 'V', V: 'W', L: 'I', I: 'L', T: 'I', D: 'O', O: 'D', Q: 'O', K: 'X', X: 'K',
  U: 'J', J: 'U', C: 'G', G: 'C', E: 'F', F: 'E', P: 'R', R: 'P', H: 'N', S: 'B', B: 'S',
};

/** Centre of character slot i (0..10), in door units. */
export function charCentre(c: CamConditions, i: number): { u: number; v: number } {
  const w = CHAR_W * c.scale;
  return { u: c.markX + (SLOT_COL[i] + 0.5) * w, v: c.markY - 0.048 * c.scale };
}
export function barsAt(c: CamConditions): number[] { return BARS.map((b) => b + c.barOffset); }

function spotHit(s: Spot, u: number, v: number): number {
  const d = Math.hypot(u - s.u, (v - s.v) * DOOR_ASPECT);
  return Math.max(0, 1 - d / s.r);
}

/** Simulated OCR confidence (0..1) for each of the 11 characters, from what the camera saw. */
export function charConfidence(c: CamConditions): number[] {
  const bars = barsAt(c);
  const w = CHAR_W * c.scale;
  const global = 0.985 - ({ night: 0.04, floodlit: 0, dawn: 0.02, rain: 0.08 } as const)[c.light] - 0.08 * c.dirt - 0.008 * Math.abs(c.skew);
  return SLOT_COL.map((_, i) => {
    const { u, v } = charCentre(c, i);
    let q = global;
    for (const b of bars) { const o = 1 - Math.abs(u - b) / (w / 2 + BAR_HALF); if (o > 0) q -= 0.55 * o; }
    if (c.glare) q -= 0.6 * spotHit(c.glare, u, v);
    for (const m of c.mud) q -= 0.55 * spotHit(m, u, v);
    if (c.dent) q -= 0.35 * spotHit(c.dent, u, v);
    if (c.peel.includes(i)) q -= 0.4;
    return Math.min(0.99, Math.max(0.03, q));
  });
}

/** Ordinary conditions for any truck (no deliberate misread cause). */
export function randomConditions(r: Rng): CamConditions {
  const light = (['night', 'night', 'floodlit', 'floodlit', 'dawn', 'rain'] as const)[r.int(0, 5)];
  const markX = 0.5 + r.next() * 0.04;
  const scale = Math.min(0.8 + r.next() * 0.15, (0.975 - markX) / (13 * CHAR_W));
  const c: CamConditions = {
    hue: [18, 205, 140, 0, 30, 215, 350, 95][r.int(0, 7)],
    light,
    glare: light === 'floodlit' || r.next() < 0.15 ? { u: 0.1 + r.next() * 0.8, v: 0.1 + r.next() * 0.5, r: 0.04 + r.next() * 0.05 } : null,
    dirt: r.next() * r.next(),
    mud: [],
    peel: [],
    dent: r.next() < 0.25 ? { u: 0.1 + r.next() * 0.8, v: 0.3 + r.next() * 0.6, r: 0.05 + r.next() * 0.06 } : null,
    skew: (r.next() - 0.5) * 6,
    barOffset: (r.next() - 0.5) * 0.03,
    markX, markY: 0.22 + r.next() * 0.04, scale,
    seal: { dirt: r.next() * r.next() * 0.8, angle: (r.next() - 0.5) * 10, faded: r.next() < 0.2, glare: r.next() < 0.2 },
    cause: null,
  };
  // Mud tends to sit low on the doors; only rarely near the number on a good read.
  const nm = r.next() < 0.35 ? r.int(1, 3) : 0;
  for (let k = 0; k < nm; k++) c.mud.push({ u: 0.05 + r.next() * 0.9, v: 0.55 + r.next() * 0.4, r: 0.03 + r.next() * 0.05 });
  // A clean read keeps every character comfortably legible: pull any natural hazard off the number.
  if (c.glare && Math.abs(c.glare.v - c.markY) < 0.15) c.glare.v = Math.min(0.9, c.markY + 0.2 + r.next() * 0.3);
  const conf = charConfidence(c);
  if (Math.min(...conf) < 0.55) c.barOffset = nudgeBarsClear(c);
  return c;
}

/** Move the bars so they sit between characters (a clean read). */
function nudgeBarsClear(c: CamConditions): number {
  let best = c.barOffset, bestQ = -1;
  for (let o = -0.02; o <= 0.02; o += 0.002) {
    const q = Math.min(...charConfidence({ ...c, barOffset: o }));
    if (q > bestQ) { bestQ = q; best = o; }
  }
  return best;
}

/**
 * Conditions for a truck the OCR misreads: plant a visible cause on one character, then the misread is the
 * lowest-confidence character whose look-alike breaks the check digit. Returns the conditions and the read.
 */
export function misreadConditions(r: Rng, box: string, checkOk: (id: string) => boolean): { cam: CamConditions; read: string } {
  const c = randomConditions(r);
  const eligible = SLOT_COL.map((_, i) => i).filter((i) => LOOKALIKE[box[i]]);
  // Letters about 40% of the time, the check digit now and then, else a serial digit.
  const letters = eligible.filter((i) => i < 4), digits = eligible.filter((i) => i >= 4 && i < 10);
  const roll = r.next();
  const pool = roll < 0.4 && letters.length ? letters : roll < 0.5 && eligible.includes(10) ? [10] : digits.length ? digits : eligible;
  const slot = pool[r.int(0, pool.length - 1)];
  const { u, v } = charCentre(c, slot);
  // Cause: a lock bar if one can sit on it (bars move only a little between door makes), else glare, mud, peel or a dent.
  const nearest = barsAt({ ...c, barOffset: 0 }).reduce((a, b) => (Math.abs(b - u) < Math.abs(a - u) ? b : a));
  const off = u - nearest;
  const causes: Array<'bar' | 'glare' | 'mud' | 'peel' | 'dent'> = ['glare', 'mud', 'peel', 'dent'];
  if (Math.abs(off) <= 0.025) causes.push('bar', 'bar', 'bar');
  const why = causes[r.int(0, causes.length - 1)];
  if (why === 'bar') c.barOffset = off;
  if (why === 'glare') c.glare = { u: u + (r.next() - 0.5) * 0.01, v: v + (r.next() - 0.5) * 0.02, r: 0.035 + r.next() * 0.015 };
  if (why === 'mud') c.mud.push({ u: u + (r.next() - 0.5) * 0.01, v: v + (r.next() - 0.5) * 0.03, r: 0.025 + r.next() * 0.01 });
  if (why === 'peel') c.peel.push(slot);
  if (why === 'dent') c.dent = { u, v: v + 0.02, r: 0.03 + r.next() * 0.01 };
  const conf = charConfidence(c);
  const order = eligible.slice().sort((a, b) => conf[a] - conf[b] || a - b);
  for (const i of order) {
    const read = box.slice(0, i) + LOOKALIKE[box[i]] + box.slice(i + 1);
    if (!checkOk(read)) {
      c.cause = { slot: i, why: i === slot ? why : causeAt(c, i) };
      return { cam: c, read };
    }
  }
  // Fallback (never expected): bump the check digit.
  const read = box.slice(0, 10) + String((Number(box[10]) + 1) % 10);
  c.cause = { slot: 10, why };
  return { cam: c, read };
}

/** The strongest visible cause on a character (for the review's explanation). */
function causeAt(c: CamConditions, i: number): 'bar' | 'glare' | 'mud' | 'peel' | 'dent' {
  const { u, v } = charCentre(c, i);
  const w = CHAR_W * c.scale;
  const s: Array<[number, 'bar' | 'glare' | 'mud' | 'peel' | 'dent']> = [
    [Math.max(0, ...barsAt(c).map((b) => 0.55 * (1 - Math.abs(u - b) / (w / 2 + BAR_HALF)))), 'bar'],
    [c.glare ? 0.6 * spotHit(c.glare, u, v) : 0, 'glare'],
    [Math.max(0, ...c.mud.map((m) => 0.55 * spotHit(m, u, v))), 'mud'],
    [c.peel.includes(i) ? 0.4 : 0, 'peel'],
    [c.dent ? 0.35 * spotHit(c.dent, u, v) : 0, 'dent'],
  ];
  return s.sort((a, b) => b[0] - a[0])[0][1];
}

/** A seal on the door that is not the booked one: usually a near miss, which is what makes the by-eye check hard. */
export function mismatchSeal(r: Rng, booked: string): string {
  const pre = booked.replace(/\d+$/, ''), num = booked.slice(pre.length);
  const roll = r.next();
  if (roll < 0.5) {
    const i = r.int(0, num.length - 1);
    const d = (Number(num[i]) + r.int(1, 9)) % 10;
    return pre + num.slice(0, i) + d + num.slice(i + 1);
  }
  if (roll < 0.75) {
    for (let t = 0; t < 10; t++) {
      const i = r.int(0, num.length - 2);
      if (num[i] !== num[i + 1]) return pre + num.slice(0, i) + num[i + 1] + num[i] + num.slice(i + 2);
    }
  }
  let n = num;
  while (n === num) n = String(r.int(1000000, 9999999));
  return pre + n;
}
