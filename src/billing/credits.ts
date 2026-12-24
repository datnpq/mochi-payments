import { parseDecimal } from '../ledger/money.ts';

/**
 * Credit amounts are integers in picocredits (10^-12 credit). A price of one credit per million
 * tokens is 10^6 picocredits per token, so tokens x price is an exact integer and nothing is
 * rounded, whatever the number of calls.
 */
export const PICO_PER_CREDIT = 10n ** 12n;

/** '19.5' credits -> picocredits. */
export const credits = (amount: string): bigint => parseDecimal(amount, 12);

/** Price quoted in credits per one million tokens -> picocredits per token. At most six decimals. */
export const perMillionTokens = (price: string): bigint => parseDecimal(price, 6);

/** Exact decimal string for display and APIs. */
export function formatCredits(pico: bigint): string {
  const sign = pico < 0n ? '-' : '';
  const digits = (pico < 0n ? -pico : pico).toString().padStart(13, '0');
  const fraction = digits.slice(-12).replace(/0+$/, '');
  return `${sign}${digits.slice(0, -12)}${fraction ? `.${fraction}` : ''}`;
}

export interface ModelPrice {
  inputPico: bigint;
  cachedInputPico: bigint;
  cacheWritePico: bigint;
  outputPico: bigint;
  /** Flat price per API call; used alone for non-token products. */
  requestPico: bigint;
}

/**
 * Token buckets must not overlap. Some model APIs report cached tokens inside the input count;
 * subtract them before calling. Reasoning tokens count as output.
 */
export interface Usage {
  inputTokens?: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  outputTokens?: number;
}

export function normalizeUsage(usage: Usage): Required<Usage> {
  const count = (value: number | undefined, name: string) => {
    const n = value ?? 0;
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${name} must be a non-negative integer`);
    return n;
  };
  return {
    inputTokens: count(usage.inputTokens, 'inputTokens'),
    cachedInputTokens: count(usage.cachedInputTokens, 'cachedInputTokens'),
    cacheWriteTokens: count(usage.cacheWriteTokens, 'cacheWriteTokens'),
    outputTokens: count(usage.outputTokens, 'outputTokens'),
  };
}

export function usageCost(usage: Usage, price: ModelPrice): bigint {
  const u = normalizeUsage(usage);
  return BigInt(u.inputTokens) * price.inputPico
    + BigInt(u.cachedInputTokens) * price.cachedInputPico
    + BigInt(u.cacheWriteTokens) * price.cacheWritePico
    + BigInt(u.outputTokens) * price.outputPico
    + price.requestPico;
}
