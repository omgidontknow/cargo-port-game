import { describe, expect, test } from 'vitest';
import { checkDigit, isValidContainerNumber, makeContainerNumber, formatContainerNumber } from '../src/sim/iso6346';
import { Rng } from '../src/sim/rng';

describe('ISO 6346 container numbers', () => {
  test('known check digits', () => {
    expect(checkDigit('CSQU305438')).toBe(3); // ISO 6346 worked example
    expect(isValidContainerNumber('CSQU3054383')).toBe(true);
    expect(isValidContainerNumber('CSQU 305438 3')).toBe(true);
  });
  test('mis-keyed numbers are caught', () => {
    expect(isValidContainerNumber('CSQU3054384')).toBe(false);
    expect(isValidContainerNumber('CSQU3054833')).toBe(false); // transposed digits
    expect(isValidContainerNumber('CSQ3054383')).toBe(false);
  });
  test('generated numbers are valid', () => {
    const r = Rng.create(1);
    for (let i = 0; i < 500; i++) expect(isValidContainerNumber(makeContainerNumber('NWL', r.int(0, 999999)))).toBe(true);
    expect(formatContainerNumber('CSQU3054383')).toBe('CSQU 305438 3');
  });
});

describe('RNG', () => {
  test('same seed, same stream; forks independent and stable', () => {
    const a = Rng.create(42), b = Rng.create(42);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
    const f1 = Rng.create(42).fork('x').next();
    const p = Rng.create(42); p.next(); p.next();
    expect(p.fork('x').next()).toBe(f1);
    expect(Rng.create(43).next()).not.toBe(Rng.create(42).next());
  });
});
