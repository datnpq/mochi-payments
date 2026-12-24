/** Published commercial terms. Per-merchant fee and reserve values live on the merchants row. */
export const TERMS = {
  pendingDays: 7,
  minPayoutUsdMinor: 5_000n,
  chargebackFeeUsdMinor: 1_500n,
  fxSpreadBps: 100,
  fxSpreadHighVolumeBps: 80,
  fxHighVolumeUsdMinor: 1_000_000n, // US$10,000 paid out in the prior calendar month
} as const;

export function fxSpreadBps(priorMonthPayoutUsdMinor: bigint): 80 | 100 {
  return priorMonthPayoutUsdMinor >= TERMS.fxHighVolumeUsdMinor ? TERMS.fxSpreadHighVolumeBps : TERMS.fxSpreadBps;
}

export type ChargebackStanding = 'ok' | 'warning' | 'termination_review';

/** Contract thresholds: warning at >= 0.50%; suspension or termination right at > 0.75% with >= 5 chargebacks. */
export function chargebackStanding(chargebacks: number, successfulTransactions: number): ChargebackStanding {
  const scaled = chargebacks * 10_000;
  if (chargebacks >= 5 && scaled > 75 * successfulTransactions) return 'termination_review';
  if (chargebacks > 0 && scaled >= 50 * successfulTransactions) return 'warning';
  return 'ok';
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}
