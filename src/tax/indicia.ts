/**
 * Facts from KYC, payout and login data that may contradict a claim of foreign
 * status. The numbered indicia lists in the regulations bind financial
 * institutions; Mochi uses them as a checklist for the general standard of
 * Treas. Reg. 1.1441-7(b): would a reasonably prudent person question the claim?
 */
export interface AccountFacts {
  usCitizenshipOrResidenceDocument: boolean;
  usResidenceAddress: boolean;
  usMailingAddress: boolean;
  usBirthplace: boolean;
  usPhone: boolean;
  /** At least one non-U.S. phone number is also on file. */
  foreignPhone: boolean;
  usPayoutAccount: boolean;
  /** The person or entity on line 1 is organized in the U.S. according to KYB. */
  usRegistration: boolean;
  /** A U.S. LLC that receives the payouts and is disregarded into the foreign line 1 owner. */
  usDisregardedEntity: boolean;
  /** Residence country from KYC/KYB differs from the form. */
  residenceCountryMismatch: boolean;
}

export type Evidence =
  | "written-explanation"
  | "non-us-passport-or-national-id"
  | "foreign-residence-document"
  | "certificate-of-loss-of-nationality-or-explanation"
  | "new-form-or-corrected-profile"
  | "single-owner-and-no-election-statement"
  | "form-w9";

export interface IndiciaResult {
  outcome: "clear" | "cure-required" | "not-foreign";
  findings: { fact: keyof AccountFacts; evidence: Evidence[] }[];
}

const CURES: readonly [keyof AccountFacts, Evidence[]][] = [
  ["usResidenceAddress", ["written-explanation", "non-us-passport-or-national-id", "foreign-residence-document"]],
  ["usMailingAddress", ["written-explanation", "foreign-residence-document"]],
  ["usBirthplace", ["non-us-passport-or-national-id", "certificate-of-loss-of-nationality-or-explanation"]],
  ["usPayoutAccount", ["written-explanation", "foreign-residence-document"]],
  ["usDisregardedEntity", ["single-owner-and-no-election-statement", "foreign-residence-document"]],
  ["residenceCountryMismatch", ["new-form-or-corrected-profile"]],
];

export function assessIndicia(f: AccountFacts): IndiciaResult {
  if (f.usCitizenshipOrResidenceDocument) {
    return {
      outcome: "not-foreign",
      findings: [{ fact: "usCitizenshipOrResidenceDocument", evidence: ["form-w9"] }],
    };
  }
  if (f.usRegistration) {
    return { outcome: "not-foreign", findings: [{ fact: "usRegistration", evidence: ["form-w9"] }] };
  }
  const findings = CURES.filter(([fact]) => f[fact]).map(([fact, evidence]) => ({
    fact,
    evidence: [...evidence],
  }));
  if (f.usPhone && !f.foreignPhone) {
    findings.push({ fact: "usPhone", evidence: ["written-explanation"] });
  }
  return { outcome: findings.length === 0 ? "clear" : "cure-required", findings };
}
