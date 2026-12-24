/** Shared vocabulary of the tax-onboarding module. No I/O in this directory. */

export type SelfServeForm = "W-9" | "W-8BEN" | "W-8BEN-E";
/** Forms Mochi accepts only through manual review. */
export type ManualForm = "W-8IMY" | "W-8ECI" | "W-8EXP" | "8233";

/** ISO 3166-1 alpha-2, upper case. */
export type CountryCode = string;

/** Calendar date, YYYY-MM-DD, without a time zone. */
export type IsoDate = string;

export type Severity = "error" | "review" | "warning";

export interface Issue {
  /** Stable code; the UI maps it to English copy and Vietnamese help text. */
  code: string;
  severity: Severity;
  field: string;
  message: string;
}

export const issue = (
  code: string,
  severity: Severity,
  field: string,
  message: string,
): Issue => ({ code, severity, field, message });

export const blocks = (issues: readonly Issue[]): boolean =>
  issues.some((i) => i.severity === "error");

export const needsReview = (issues: readonly Issue[]): boolean =>
  issues.some((i) => i.severity === "review");
