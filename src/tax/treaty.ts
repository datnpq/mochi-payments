import type { CountryCode, Issue } from "./types.ts";
import { issue } from "./types.ts";

export type RoyaltyKind = "copyright" | "patent-or-know-how" | "industrial-equipment";
export type LobTest =
  | "ownership-and-base-erosion"
  | "active-trade-or-business"
  | "publicly-traded"
  | "discretionary-determination"
  | "no-lob-article"
  | "other";

export type TreatyEntry =
  | { country: CountryCode; status: "in-force"; royalties: TreatyRoyalties }
  | { country: CountryCode; status: "signed-not-in-force" | "none"; note: string };

export interface TreatyRoyalties {
  article: string;
  /** Maximum U.S. rate in basis points, from IRS Tax Treaty Table 1 (Rev. May 2023). */
  rateBps: Readonly<Record<RoyaltyKind, number>>;
  /** Article shown for line 14b; null where the treaty has no LOB article. */
  lobArticle: string | null;
  /** Tests offered self-serve. Everything else goes to manual review. */
  lobTests: readonly LobTest[];
}

const TABLE: readonly TreatyEntry[] = [
  {
    country: "VN",
    status: "signed-not-in-force",
    note: "Signed July 7, 2015. Not in force on 2026-12-24.",
  },
  {
    country: "IN",
    status: "in-force",
    royalties: {
      article: "12",
      rateBps: { copyright: 1500, "patent-or-know-how": 1500, "industrial-equipment": 1000 },
      lobArticle: "24",
      lobTests: ["ownership-and-base-erosion", "active-trade-or-business", "publicly-traded"],
    },
  },
  {
    country: "ID",
    status: "in-force",
    royalties: {
      article: "13(2)",
      rateBps: { copyright: 1000, "patent-or-know-how": 1000, "industrial-equipment": 1000 },
      lobArticle: "28",
      lobTests: ["ownership-and-base-erosion", "publicly-traded"],
    },
  },
  {
    country: "PH",
    status: "in-force",
    royalties: {
      article: "13(2)",
      rateBps: { copyright: 1500, "patent-or-know-how": 1500, "industrial-equipment": 1500 },
      lobArticle: null,
      lobTests: ["no-lob-article"],
    },
  },
  {
    country: "TH",
    status: "in-force",
    royalties: {
      article: "12(2)",
      rateBps: { copyright: 500, "patent-or-know-how": 1500, "industrial-equipment": 800 },
      lobArticle: "18",
      lobTests: ["ownership-and-base-erosion", "active-trade-or-business", "publicly-traded"],
    },
  },
  { country: "SG", status: "none", note: "No comprehensive income tax treaty." },
  { country: "MY", status: "none", note: "No comprehensive income tax treaty." },
  { country: "HK", status: "none", note: "No comprehensive income tax treaty." },
];

export function treatyFor(country: CountryCode): TreatyEntry | null {
  return TABLE.find((t) => t.country === country) ?? null;
}

export interface TreatyClaim {
  residenceCountry: CountryCode;
  claimedCountry: CountryCode;
  payee: "individual" | "entity";
  royaltyKind: RoyaltyKind;
  hasUsTin: boolean;
  hasForeignTin: boolean;
  /** Entities only. */
  lobTest?: LobTest;
}

export type TreatyResult =
  | { allowed: true; rateBps: number; article: string; lobArticle: string | null }
  | { allowed: false; issues: Issue[] };

/**
 * Royalty claims only. Business-profits claims, fees for included services and
 * countries outside the table go to manual review.
 */
export function evaluateTreatyClaim(c: TreatyClaim): TreatyResult {
  const issues: Issue[] = [];
  const entry = treatyFor(c.claimedCountry);
  if (c.claimedCountry !== c.residenceCountry) {
    issues.push(
      issue(
        "TREATY_COUNTRY_MISMATCH",
        "review",
        "treatyCountry",
        "The treaty country must be the country where you are a tax resident.",
      ),
    );
  }
  if (!entry) {
    issues.push(
      issue(
        "TREATY_NOT_CONFIGURED",
        "review",
        "treatyCountry",
        "We need to check this treaty by hand. Send the claim for review.",
      ),
    );
  } else if (entry.status !== "in-force") {
    issues.push(
      issue(
        "TREATY_NOT_AVAILABLE",
        "error",
        "treatyCountry",
        c.claimedCountry === "VN"
          ? "The United States and Vietnam signed an income tax treaty, but it is not in force. You cannot claim a treaty rate."
          : "The United States has no income tax treaty in force with this country. You cannot claim a treaty rate.",
      ),
    );
  }
  if (!c.hasUsTin && !c.hasForeignTin) {
    issues.push(
      issue(
        "TREATY_TIN_REQUIRED",
        "error",
        "foreignTin",
        "Enter a tax identification number. A treaty claim is not valid without one.",
      ),
    );
  }
  if (entry?.status === "in-force" && c.payee === "entity") {
    if (!c.lobTest) {
      issues.push(
        issue(
          "TREATY_LOB_REQUIRED",
          "error",
          "lobTest",
          "Choose the limitation on benefits test your company meets.",
        ),
      );
    } else if (!entry.royalties.lobTests.includes(c.lobTest)) {
      issues.push(
        issue(
          "TREATY_LOB_REVIEW",
          "review",
          "lobTest",
          "We need to check this limitation on benefits test by hand.",
        ),
      );
    }
  }
  if (issues.length > 0 || entry?.status !== "in-force") return { allowed: false, issues };
  return {
    allowed: true,
    rateBps: entry.royalties.rateBps[c.royaltyKind],
    article: entry.royalties.article,
    lobArticle: entry.royalties.lobArticle,
  };
}
