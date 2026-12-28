import { expect, test } from 'vitest';
import { runChecked } from './helpers/run';

// #88 quick: two reach stackers in one zone, a day each, careless bot in Act I · 3b and dev fuzz on the test scenario.
test('yard-two seed 11: 24 h fuzz, zero violations', () => {
  const { violations } = runChecked('yard-two', 11, { hours: 24, fuzz: true });
  expect(violations).toEqual([]);
});
test('yard-two-stint seed 12: 12 h careless bot in both seats, zero violations', () => {
  const { violations } = runChecked('yard-two-stint', 12, { hours: 12, bot: 'fuzz' });
  expect(violations).toEqual([]);
});

test('yard-halves-stint (Act I · 3c) seed 13: 12 h careless bot in both seats, zero violations', () => {
  const { violations } = runChecked('yard-halves-stint', 13, { hours: 12, bot: 'fuzz' });
  expect(violations).toEqual([]);
}, 600000);
