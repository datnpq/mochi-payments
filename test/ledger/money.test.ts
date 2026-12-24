import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bps, convert, mulDiv, parseDecimal } from '../../src/ledger/money.ts';
import { chargebackStanding, fxSpreadBps } from '../../src/ledger/terms.ts';

test('rounds half-up on integers', () => {
  assert.equal(mulDiv(1n, 1n, 2n), 1n);
  assert.equal(mulDiv(-1n, 1n, 2n), -1n);
  assert.equal(mulDiv(1n, 1n, 3n), 0n);
  assert.equal(bps(3_000n, 450), 135n);
  assert.equal(bps(3_300n, 450), 149n); // 148.5
  assert.throws(() => mulDiv(1n, 1n, 0n), RangeError);
});

test('stays exact beyond the range of a JavaScript number', () => {
  assert.equal(bps(900_719_925_474_099_300_01n, 10_000), 900_719_925_474_099_300_01n);
});

test('parses decimals exactly and rejects extra precision', () => {
  assert.equal(parseDecimal('26000.5', 10), 260_005_000_000_000n);
  assert.equal(parseDecimal('1.100', 1), 11n);
  assert.throws(() => parseDecimal('0.0000001', 6), /more than 6 decimals/);
  assert.throws(() => parseDecimal('1e3', 6), /Not a decimal/);
});

test('converts between currencies with different minor units', () => {
  assert.equal(convert(217_800n, 'USD', 'VND', '26000'), 56_628_000n);
  assert.equal(convert(10_000n, 'USD', 'INR', '85.1234'), 851_234n);
  assert.equal(convert(1_000n, 'JPY', 'USD', '0.0065'), 650n);
});

test('applies the contractual thresholds at their exact boundaries', () => {
  assert.equal(fxSpreadBps(999_999n), 100);
  assert.equal(fxSpreadBps(1_000_000n), 80);
  assert.equal(chargebackStanding(4, 100), 'warning');          // above 0.75% but fewer than 5
  assert.equal(chargebackStanding(5, 1_000), 'warning');        // exactly 0.50%
  assert.equal(chargebackStanding(6, 800), 'warning');          // exactly 0.75% is not above it
  assert.equal(chargebackStanding(7, 900), 'termination_review');
  assert.equal(chargebackStanding(4, 1_000), 'ok');
  assert.equal(chargebackStanding(0, 0), 'ok');
  assert.equal(chargebackStanding(5, 0), 'termination_review');
});
