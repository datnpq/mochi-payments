import type { IsoDate, SelfServeForm } from "./types.ts";
import { addDays, isBefore, requireIsoDate } from "./dates.ts";

/** Days before expiry on which Mochi sends a renewal reminder. */
export const RENEWAL_REMINDER_DAYS = [90, 60, 30, 7] as const;

/**
 * Last day on which a signed form can be relied on, absent a change in
 * circumstances. W-8: last day of the third calendar year after the year of
 * signing (Treas. Reg. 1.1441-1(e)(4)(ii)(A)). W-9: no fixed expiry.
 */
export function expiryDate(form: SelfServeForm, signedOn: IsoDate): IsoDate | null {
  const { y } = requireIsoDate(signedOn);
  return form === "W-9" ? null : `${y + 3}-12-31`;
}

export function isExpired(form: SelfServeForm, signedOn: IsoDate, today: IsoDate): boolean {
  const last = expiryDate(form, signedOn);
  return last !== null && isBefore(last, today);
}

export function reminderDates(form: SelfServeForm, signedOn: IsoDate): IsoDate[] {
  const last = expiryDate(form, signedOn);
  return last === null ? [] : RENEWAL_REMINDER_DAYS.map((d) => addDays(last, -d));
}

export interface ChangeFacts {
  fromCountry?: string;
  toCountry?: string;
  becameUsPerson?: boolean;
  nameChanged?: boolean;
  tinChanged?: boolean;
  entityClassificationChanged?: boolean;
  chapter4StatusChanged?: boolean;
  startedUsTradeOrBusiness?: boolean;
  hasTreatyClaim: boolean;
}

/** True where the change makes a certification on file incorrect. */
export function isChangeInCircumstances(form: SelfServeForm, c: ChangeFacts): boolean {
  if (c.nameChanged || c.tinChanged || c.entityClassificationChanged) return true;
  const moved =
    c.fromCountry !== undefined && c.toCountry !== undefined && c.fromCountry !== c.toCountry;
  if (form === "W-9") return false;
  if (c.becameUsPerson || c.startedUsTradeOrBusiness || c.chapter4StatusChanged) return true;
  // A move between two foreign countries matters only for a treaty claim.
  return moved && (c.toCountry === "US" || c.hasTreatyClaim);
}

/** The payee certifies that a new form will follow within 30 days. */
export function replacementDueBy(changedOn: IsoDate): IsoDate {
  return addDays(changedOn, 30);
}
