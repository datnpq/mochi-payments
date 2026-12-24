/**
 * Every dated rule of the Lemon Squeezy (LS) migration lives here.
 *
 * LS publishes a date, not an instant: it "will stop processing transactions on March 31, 2027".
 * The time zone is not stated, so two bounds are used, each conservative for its question:
 *  - do not rely on LS to bill anything at or after LS_LAST_RELIABLE_BILLING;
 *  - do not assume LS is unable to bill until LS_BILLING_CERTAINLY_OVER (end of 31 March at UTC-12).
 */
export const LS_STOP_DATE = '2027-03-31';
export const LS_LAST_RELIABLE_BILLING = new Date('2027-03-31T00:00:00.000Z');
export const LS_BILLING_CERTAINLY_OVER = new Date('2027-04-01T12:00:00.000Z');
/** Internal freeze: all LS cancellations confirmed by this instant, one week before the stop. */
export const LS_CANCEL_FREEZE = new Date('2027-03-24T00:00:00.000Z');

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** Do not start an LS cancel this close to a renewal: the renewal may already be in flight. */
export const CANCEL_LEAD_MS = 24 * HOUR_MS;
/** Minimum buyer notice before the first charge under the new merchant name. Matches LS's own 14 days. */
export const BUYER_NOTICE_MS = 14 * DAY_MS;
export const EXPORT_TTL_DAYS = 30;
export const STRIPE_EXPORT_BUSINESS_DAYS = 10;
/** Planning assumptions, not published SLAs. */
export const LS_REVIEW_BUSINESS_DAYS = 5;
export const IMPORT_AND_TEST_BUSINESS_DAYS = 5;
export const CUTOVER_WINDOW_DAYS = 7;

/** US federal holidays inside the window (Christmas, New Year, MLK Day, Presidents' Day). */
const US_HOLIDAYS = new Set(['2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15']);

export function parseDay(day: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`invalid day: ${day}`);
  const d = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || isoDay(d) !== day) throw new Error(`invalid day: ${day}`);
  return d;
}
export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function addDays(day: string, n: number): string {
  return isoDay(new Date(parseDay(day).getTime() + n * DAY_MS));
}
export function daysBetween(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / DAY_MS);
}
export function isBusinessDay(day: string): boolean {
  const dow = parseDay(day).getUTCDay();
  return dow !== 0 && dow !== 6 && !US_HOLIDAYS.has(day);
}
/** The day `n` business days after (n > 0) or before (n < 0) `day`; `day` itself is not counted. */
export function addBusinessDays(day: string, n: number): string {
  const step = n < 0 ? -1 : 1;
  let left = Math.abs(n);
  let cur = day;
  while (left > 0) {
    cur = addDays(cur, step);
    if (isBusinessDay(cur)) left -= 1;
  }
  return cur;
}

export interface CardRouteDeadlines {
  lsFormSubmittedBy: string;
  sellerApprovesStripeEmailBy: string;
  exportReadyBy: string;
  importTestedBy: string;
  buyerNoticeSentBy: string;
  cutoverStartsBy: string;
  allLsCancelsConfirmedBy: string;
  lsStops: string;
  exportExpiresIfReadyOnLastDay: string;
}

/** Last dates that still work for the saved-card route, computed backwards from the LS stop. */
export function lastSafeCardRoute(): CardRouteDeadlines {
  const allLsCancelsConfirmedBy = isoDay(LS_CANCEL_FREEZE);
  const cutoverStartsBy = addDays(allLsCancelsConfirmedBy, -CUTOVER_WINDOW_DAYS);
  const buyerNoticeSentBy = addDays(cutoverStartsBy, -BUYER_NOTICE_MS / DAY_MS);
  const importTestedBy = addBusinessDays(buyerNoticeSentBy, -1);
  const exportReadyBy = addBusinessDays(importTestedBy, -IMPORT_AND_TEST_BUSINESS_DAYS);
  const sellerApprovesStripeEmailBy = addBusinessDays(exportReadyBy, -STRIPE_EXPORT_BUSINESS_DAYS);
  const lsFormSubmittedBy = addBusinessDays(sellerApprovesStripeEmailBy, -LS_REVIEW_BUSINESS_DAYS);
  return {
    lsFormSubmittedBy,
    sellerApprovesStripeEmailBy,
    exportReadyBy,
    importTestedBy,
    buyerNoticeSentBy,
    cutoverStartsBy,
    allLsCancelsConfirmedBy,
    lsStops: LS_STOP_DATE,
    exportExpiresIfReadyOnLastDay: addDays(exportReadyBy, EXPORT_TTL_DAYS),
  };
}
