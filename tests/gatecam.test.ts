import { describe, expect, it } from 'vitest';
import { Rng } from '../src/sim/rng';
import { charConfidence, misreadConditions, mismatchSeal, randomConditions } from '../src/sim/gatecam';
import { isValidContainerNumber, makeContainerNumber } from '../src/sim/iso6346';

const boxes = Array.from({ length: 400 }, (_, i) => makeContainerNumber(['NWL', 'TDW', 'KST'][i % 3], 100000 + i * 137));

describe('gate camera conditions (A-028)', () => {
  it('is deterministic from the seed', () => {
    const a = new Rng('cam'), b = new Rng('cam');
    for (const box of boxes.slice(0, 20)) expect(misreadConditions(a, box, isValidContainerNumber)).toEqual(misreadConditions(b, box, isValidContainerNumber));
  });

  it('misreads the least legible character, letters included, and always breaks the check digit', () => {
    const r = new Rng('mis');
    let letters = 0, cd = 0;
    const why = new Set<string>();
    for (const box of boxes) {
      const { cam, read } = misreadConditions(r, box, isValidContainerNumber);
      expect(read).toMatch(/^[A-Z]{4}\d{7}$/);
      expect(read).not.toBe(box);
      expect(isValidContainerNumber(read)).toBe(false);
      const diff = [...read].findIndex((ch, i) => ch !== box[i]);
      expect(cam.cause?.slot).toBe(diff);
      const conf = charConfidence(cam);
      expect(conf[diff]).toBeLessThan(0.75); // a visible cause sits on it
      if (diff < 4) letters++;
      if (diff === 10) cd++;
      why.add(cam.cause!.why);
    }
    expect(letters).toBeGreaterThan(60);
    expect(cd).toBeGreaterThan(5);
    expect([...why].sort()).toEqual(['bar', 'dent', 'glare', 'mud', 'peel']);
  });

  it('keeps a clean read legible', () => {
    const r = new Rng('clean');
    for (let i = 0; i < 300; i++) expect(Math.min(...charConfidence(randomConditions(r)))).toBeGreaterThan(0.45);
  });

  it('makes seal mismatches mostly near misses', () => {
    const r = new Rng('seal');
    let near = 0;
    for (let i = 0; i < 200; i++) {
      const booked = `NWL${1000000 + i * 4111}`;
      const door = mismatchSeal(r, booked);
      expect(door).not.toBe(booked);
      expect(door).toMatch(/^NWL\d{7}$/);
      if ([...door].filter((c, j) => c !== booked[j]).length <= 2) near++;
    }
    expect(near).toBeGreaterThan(120);
  });
});
