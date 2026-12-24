import assert from 'node:assert/strict';
import { test } from 'node:test';
import { credits, formatCredits, normalizeUsage, perMillionTokens, usageCost } from '../../src/billing/credits.ts';

const price = {
  inputPico: perMillionTokens('3'), cachedInputPico: perMillionTokens('0.3'), cacheWritePico: perMillionTokens('3.75'),
  outputPico: perMillionTokens('15'), requestPico: 0n,
};

test('prices tokens exactly, below any currency unit', () => {
  assert.equal(formatCredits(usageCost({ inputTokens: 1 }, price)), '0.000003');
  assert.equal(formatCredits(usageCost({ inputTokens: 1_234, cachedInputTokens: 567, cacheWriteTokens: 89, outputTokens: 321 }, price)),
    '0.00902085');
});

test('a million one-token calls cost the same as one million-token call', () => {
  assert.equal(usageCost({ cachedInputTokens: 1 }, price) * 1_000_000n, usageCost({ cachedInputTokens: 1_000_000 }, price));
});

test('supports flat per-request prices', () => {
  assert.equal(usageCost({}, { ...price, requestPico: credits('0.02') }), credits('0.02'));
});

test('rejects invalid input instead of rounding it', () => {
  assert.throws(() => perMillionTokens('0.0000001'), RangeError);
  for (const inputTokens of [1.5, -1, Number.NaN, 2 ** 53]) assert.throws(() => normalizeUsage({ inputTokens }), RangeError);
});

test('formats without losing digits', () => {
  assert.equal(formatCredits(credits('19.500000000001')), '19.500000000001');
  assert.equal(formatCredits(0n), '0');
  assert.equal(formatCredits(-credits('1.5')), '-1.5');
});
