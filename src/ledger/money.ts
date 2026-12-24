/** Integer money arithmetic. No floating point anywhere. */

/** ISO 4217 minor-unit exponents; mirrors the `currencies` table. */
export const CURRENCY_EXPONENT = {
  USD: 2, EUR: 2, GBP: 2, AUD: 2, CAD: 2, SGD: 2, HKD: 2,
  JPY: 0, KRW: 0, VND: 0, IDR: 2, INR: 2, PHP: 2, THB: 2, MYR: 2,
} as const;

export type Currency = keyof typeof CURRENCY_EXPONENT;

export function assertCurrency(code: string): asserts code is Currency {
  if (!Object.hasOwn(CURRENCY_EXPONENT, code)) throw new RangeError(`Unsupported currency ${code}`);
}

/** value * numerator / denominator, rounded half-up (half away from zero for negative results). */
export function mulDiv(value: bigint, numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError('denominator must be positive');
  const product = value * numerator;
  const magnitude = product < 0n ? -product : product;
  const rounded = (2n * magnitude + denominator) / (2n * denominator);
  return product < 0n ? -rounded : rounded;
}

/** Basis points of an amount: bps(3000n, 450) === 135n. */
export function bps(amount: bigint, basisPoints: number): bigint {
  if (!Number.isInteger(basisPoints) || basisPoints < 0) throw new RangeError('basis points must be a non-negative integer');
  return mulDiv(amount, BigInt(basisPoints), 10_000n);
}

/** Parses a non-negative decimal string exactly into an integer scaled by 10^scale. */
export function parseDecimal(text: string, scale: number): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new RangeError(`Not a decimal number: ${text}`);
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  if (fraction.length > scale) throw new RangeError(`${text} has more than ${scale} decimals`);
  return BigInt(match[1]! + fraction.padEnd(scale, '0'));
}

const RATE_SCALE = 10; // matches numeric(24,10)

/**
 * Converts minor units using a rate quoted as major units of `to` per one major unit of `from`.
 * convert(217_800n, 'USD', 'VND', '26000') === 56_628_000n
 */
export function convert(amountMinor: bigint, from: Currency, to: Currency, rate: string): bigint {
  const scaledRate = parseDecimal(rate, RATE_SCALE);
  if (scaledRate === 0n) throw new RangeError('rate must be positive');
  return mulDiv(
    amountMinor,
    scaledRate * 10n ** BigInt(CURRENCY_EXPONENT[to]),
    10n ** BigInt(CURRENCY_EXPONENT[from] + RATE_SCALE),
  );
}
