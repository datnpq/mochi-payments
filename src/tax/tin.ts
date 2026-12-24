import type { CountryCode, IsoDate, Issue } from "./types.ts";
import { issue } from "./types.ts";
import { requireIsoDate } from "./dates.ts";

/** Format checks only. They never prove that a number was issued to the payee. */
export interface TinResult {
  /** Canonical form for storage: separators removed, letters upper case. */
  normalized: string;
  issues: Issue[];
}

const clean = (raw: string): string => raw.replace(/[\s.\-\u2010-\u2015/]/g, "").toUpperCase();
const allSame = (s: string): boolean => /^(.)\1*$/.test(s);

const SSN_NEVER_VALID = new Set(["078051120", "123456789", "219099999"]);

export type UsTinKind = "SSN" | "ITIN" | "EIN";

export function validateUsTin(kind: UsTinKind, raw: string, field = "usTin"): TinResult {
  const n = clean(raw);
  const bad = (message: string): TinResult => ({
    normalized: n,
    issues: [issue(`${kind}_INVALID`, "error", field, message)],
  });
  if (!/^\d{9}$/.test(n) || allSame(n)) {
    return bad(`Enter all 9 digits of your ${kind}.`);
  }
  const area = Number(n.slice(0, 3));
  const group = Number(n.slice(3, 5));
  const serial = n.slice(5);
  if (kind === "SSN") {
    if (area === 0 || area === 666 || area >= 900 || group === 0 || serial === "0000") {
      return bad(
        area >= 900
          ? "This number is not an SSN. If it is an ITIN, choose ITIN."
          : "This SSN is not valid. Check the digits on your Social Security card.",
      );
    }
    if (SSN_NEVER_VALID.has(n)) return bad("This SSN is a published sample number. Enter your own.");
  }
  if (kind === "ITIN") {
    const groupOk =
      (group >= 50 && group <= 65) ||
      (group >= 70 && group <= 88) ||
      (group >= 90 && group <= 92) ||
      (group >= 94 && group <= 99);
    if (area < 900 || !groupOk) {
      return bad("This ITIN is not valid. An ITIN starts with 9. Check your IRS notice.");
    }
  }
  if (kind === "EIN" && n.startsWith("00")) {
    return bad("This EIN is not valid. Check your IRS notice (CP 575 or 147C).");
  }
  return { normalized: n, issues: [] };
}

/** Jurisdictions on the IRS list of those that do not issue FTINs, as reviewed 2026-08-17. */
export const NO_FTIN_JURISDICTIONS: ReadonlySet<CountryCode> = new Set(["AU", "BM", "VG", "JP", "KY"]);

export interface ForeignTinInput {
  country: CountryCode;
  payee: "individual" | "entity";
  raw: string;
  birthDate?: IsoDate;
}

export function validateForeignTin(input: ForeignTinInput): TinResult {
  const n = clean(input.raw);
  const err = (code: string, message: string): TinResult => ({
    normalized: n,
    issues: [issue(code, "error", "foreignTin", message)],
  });
  if (n === "" || allSame(n)) {
    return err("FTIN_INVALID", "Enter the tax number issued by your country of tax residence.");
  }
  switch (input.country) {
    case "VN":
      return input.payee === "individual" ? vnIndividual(n, input.birthDate) : vnEntity(n);
    case "IN":
      return india(n, input.payee);
    case "ID":
      return indonesia(n, input.payee);
    case "PH":
      return /^\d{9}(\d{3}|\d{4}|\d{5})?$/.test(n)
        ? { normalized: n, issues: [] }
        : err(
            "PH_TIN_INVALID",
            "Enter your 9-digit TIN. You may add the branch code after it.",
          );
    case "TH":
      return thailand(n);
    default:
      return /^[A-Z0-9]{4,20}$/.test(n)
        ? {
            normalized: n,
            issues: [
              issue(
                "FTIN_FORMAT_UNCHECKED",
                "warning",
                "foreignTin",
                "We cannot check this number's format. Make sure it matches your tax certificate.",
              ),
            ],
          }
        : err("FTIN_INVALID", "Enter 4 to 20 letters or digits, as shown on your tax certificate.");
  }
}

function vnIndividual(n: string, birthDate?: IsoDate): TinResult {
  if (/^\d{10}$/.test(n)) {
    // Still issued to individuals without a personal ID number, so not an outright error.
    return {
      normalized: n,
      issues: [
        issue(
          "VN_LEGACY_TIN",
          "review",
          "foreignTin",
          "Since July 1, 2025, Vietnam uses the 12-digit personal ID number (số định danh cá nhân) as the tax code. Enter that number. If you do not have one, continue and we will review your 10-digit tax code.",
        ),
      ],
    };
  }
  if (!/^\d{12}$/.test(n)) {
    return {
      normalized: n,
      issues: [
        issue(
          "VN_PIN_INVALID",
          "error",
          "foreignTin",
          "Enter the 12-digit personal ID number shown on your citizen or identity card.",
        ),
      ],
    };
  }
  const issues: Issue[] = [];
  if (birthDate) {
    // Digit 4 encodes century and sex; digits 5-6 are the birth year.
    const { y } = requireIsoDate(birthDate);
    const century = 1900 + 100 * Math.floor(Number(n[3]) / 2);
    if (century + Number(n.slice(4, 6)) !== y) {
      issues.push(
        issue(
          "VN_PIN_BIRTH_YEAR",
          "review",
          "foreignTin",
          "The birth year in this ID number does not match your date of birth. Check both.",
        ),
      );
    }
  }
  return { normalized: n, issues };
}

const VN_WEIGHTS = [31, 29, 23, 19, 17, 13, 7, 5, 3] as const;

export function vnCheckDigitOk(tenDigits: string): boolean {
  const sum = VN_WEIGHTS.reduce((acc, w, i) => acc + w * Number(tenDigits[i]), 0);
  return 10 - (sum % 11) === Number(tenDigits[9]);
}

function vnEntity(n: string): TinResult {
  if (!/^\d{10}(\d{3})?$/.test(n) || n.slice(10) === "000") {
    return {
      normalized: n,
      issues: [
        issue(
          "VN_MST_INVALID",
          "error",
          "foreignTin",
          "Enter the 10-digit enterprise tax code (mã số thuế), or 13 digits for a dependent unit.",
        ),
      ],
    };
  }
  const issues: Issue[] = [];
  if (!vnCheckDigitOk(n)) {
    // The check-digit algorithm is not published in the circular, so do not hard-fail.
    issues.push(
      issue(
        "VN_MST_CHECK_DIGIT",
        "review",
        "foreignTin",
        "This tax code looks mistyped. Compare it with your enterprise registration certificate.",
      ),
    );
  }
  if (n.length === 13) {
    issues.push(
      issue(
        "VN_DEPENDENT_UNIT",
        "review",
        "foreignTin",
        "This code belongs to a branch or dependent unit. The form must name the legal entity.",
      ),
    );
    return { normalized: `${n.slice(0, 10)}-${n.slice(10)}`, issues };
  }
  return { normalized: n, issues };
}

function india(n: string, payee: "individual" | "entity"): TinResult {
  const err = (message: string): TinResult => ({
    normalized: n,
    issues: [issue("IN_PAN_INVALID", "error", "foreignTin", message)],
  });
  if (!/^[A-Z]{3}[ABCEFGHJLPT][A-Z]\d{4}[A-Z]$/.test(n)) {
    return err("Enter your 10-character PAN, for example ABCPD1234E.");
  }
  const holder = n[3];
  if (payee === "individual" && holder !== "P") {
    return err("This PAN does not belong to an individual. Enter your personal PAN.");
  }
  if (payee === "entity" && holder === "P") {
    return err("This PAN belongs to an individual. Enter the company's PAN.");
  }
  if (payee === "entity" && holder !== "C") {
    return {
      normalized: n,
      issues: [
        issue(
          "IN_PAN_NOT_COMPANY",
          "review",
          "foreignTin",
          "This PAN is not a company PAN. We need to confirm which U.S. form applies.",
        ),
      ],
    };
  }
  return { normalized: n, issues: [] };
}

function indonesia(n: string, payee: "individual" | "entity"): TinResult {
  if (/^\d{15}$/.test(n)) {
    return {
      normalized: n,
      issues: [
        issue(
          "ID_LEGACY_NPWP",
          "error",
          "foreignTin",
          payee === "individual"
            ? "Indonesia replaced the 15-digit NPWP. Enter your 16-digit NIK."
            : "Indonesia replaced the 15-digit NPWP. Enter the 16-digit NPWP shown in Coretax.",
        ),
      ],
    };
  }
  if (!/^\d{16}$/.test(n)) {
    return {
      normalized: n,
      issues: [
        issue(
          "ID_NPWP_INVALID",
          "error",
          "foreignTin",
          payee === "individual"
            ? "Enter your 16-digit NIK, as shown on your KTP."
            : "Enter the company's 16-digit NPWP.",
        ),
      ],
    };
  }
  return { normalized: n, issues: [] };
}

function thailand(n: string): TinResult {
  let ok = /^\d{13}$/.test(n);
  if (ok) {
    let sum = 0;
    for (let i = 0; i < 12; i += 1) sum += (13 - i) * Number(n[i]);
    ok = (11 - (sum % 11)) % 10 === Number(n[12]);
  }
  return {
    normalized: n,
    issues: ok
      ? []
      : [
          issue(
            "TH_TIN_INVALID",
            "error",
            "foreignTin",
            "Enter your 13-digit Thai tax identification number. Check for a typing error.",
          ),
        ],
  };
}
