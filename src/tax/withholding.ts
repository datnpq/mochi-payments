/**
 * Withholding and information-return decisions for a payment from Mochi, a U.S.
 * withholding agent, to a vendor. The payment is the purchase price Mochi owes
 * the vendor under the Merchant Agreement. Money is in U.S. cents.
 */

/**
 * U.S. tax character of what the vendor supplies to Mochi, set per product by
 * the tax team under Treas. Reg. 1.861-18 and 1.861-19. The commercial label
 * ("license") does not decide it.
 */
export type SupplyCharacter =
  | "copyrighted-article-sale"
  | "cloud-or-other-service"
  | "copyright-license"
  | "unclassified";

export type Documentation =
  | "valid-w9"
  | "valid-w8"
  /** Nothing on file, or the form is expired, rejected or known to be wrong. */
  | "none";

export interface WithholdingInput {
  documentation: Documentation;
  payeeKind: "individual" | "corporation" | "other-entity";
  character: SupplyCharacter;
  amountCents: bigint;
  /** U.S.-source share in basis points; null when it has not been established. */
  usSourceBps: number | null;
  /** From evaluateTreatyClaim, when a claim is on file and accepted. */
  treatyRateBps: number | null;
  /** W-9 payees only. */
  tinStatus: "ok" | "missing" | "irs-notice-unresolved";
  /** The payment is reportable once aggregated for the year; see informationReturn. */
  reportable: boolean;
  /** Undocumented payees only: the presumption rules point to a foreign entity. */
  presumedForeign: boolean;
}

export type Regime = "none" | "chapter-3" | "backup";

export interface WithholdingDecision {
  /** `hold` means: do not release the payout until a person or a new form resolves it. */
  action: "pay" | "hold";
  regime: Regime;
  rateBps: number;
  /** Part of the payment to which the rate applies. */
  baseCents: bigint;
  withheldCents: bigint;
  netCents: bigint;
  reason: string;
}

export const NRA_RATE_BPS = 3000;
export const BACKUP_RATE_BPS = 2400;

/** Half-up rounding on non-negative amounts. */
export function applyBps(amount: bigint, bps: number): bigint {
  if (amount < 0n) throw new RangeError("Amount must not be negative");
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new RangeError("Invalid rate");
  return (amount * BigInt(bps) + 5_000n) / 10_000n;
}

function decide(
  amountCents: bigint,
  action: "pay" | "hold",
  regime: Regime,
  rateBps: number,
  baseCents: bigint,
  reason: string,
): WithholdingDecision {
  const withheldCents = applyBps(baseCents, rateBps);
  return {
    action,
    regime,
    rateBps,
    baseCents,
    withheldCents,
    netCents: amountCents - withheldCents,
    reason,
  };
}

/**
 * Chapter 4 is not a branch here: payments for services, the use of property
 * and software licenses are excluded nonfinancial payments under Treas. Reg.
 * 1.1473-1(a)(4)(iii), so they are not withholdable payments. A payment of any
 * other kind must be classified by the tax team first (`unclassified`).
 */
export function decideWithholding(p: WithholdingInput): WithholdingDecision {
  const amount = p.amountCents;
  if (amount < 0n) throw new RangeError("Amount must not be negative");
  const none = (action: "pay" | "hold", reason: string): WithholdingDecision =>
    decide(amount, action, "none", 0, 0n, reason);

  if (p.character === "unclassified") return none("hold", "supply-not-classified");

  if (p.documentation === "valid-w9") {
    if (p.tinStatus === "ok" || !p.reportable) return none("pay", "us-payee-no-withholding");
    return decide(amount, "pay", "backup", BACKUP_RATE_BPS, amount, `backup-${p.tinStatus}`);
  }

  if (p.documentation === "valid-w8") return foreign(p, "pay", none);

  // No valid form. Mochi holds the payout; the figures are the statutory
  // position if the payment had to be made or were treated as made anyway.
  if (p.presumedForeign && p.payeeKind !== "individual") return foreign(p, "hold", none);
  return p.reportable
    ? decide(amount, "hold", "backup", BACKUP_RATE_BPS, amount, "undocumented-presumed-us")
    : none("hold", "undocumented-not-reportable");
}

function foreign(
  p: WithholdingInput,
  action: "pay" | "hold",
  none: (action: "pay" | "hold", reason: string) => WithholdingDecision,
): WithholdingDecision {
  if (p.character === "copyrighted-article-sale") {
    // Gain on a sale of property is not FDAP income: Treas. Reg. 1.1441-2(b)(2)(i).
    return none(action, "sale-not-fdap");
  }
  // Unknown source is treated as U.S. source until it is established.
  const sourceBps = p.usSourceBps ?? 10_000;
  const base = applyBps(p.amountCents, sourceBps);
  if (base === 0n) return none(action, "foreign-source");
  if (p.character === "cloud-or-other-service") {
    // U.S.-performed services suggest a U.S. trade or business, so a person must look at it.
    return decide(p.amountCents, "hold", "chapter-3", NRA_RATE_BPS, base, "us-source-services");
  }
  const treaty = p.documentation === "valid-w8" ? p.treatyRateBps : null;
  return decide(
    p.amountCents,
    action,
    "chapter-3",
    treaty === null ? NRA_RATE_BPS : Math.min(treaty, NRA_RATE_BPS),
    base,
    treaty === null ? "us-source-royalty" : "us-source-royalty-treaty",
  );
}

/** IRC 6041 floor per calendar year, in cents. Indexed after 2026; add each year when the IRS publishes it. */
const SECTION_6041_FLOOR_CENTS: Readonly<Record<number, bigint>> = { 2026: 200_000n };
/** IRC 6050N floor for royalties, in cents. */
const ROYALTY_FLOOR_CENTS = 1_000n;

export interface YearTotals {
  year: number;
  documentation: "valid-w9" | "valid-w8";
  payeeKind: WithholdingInput["payeeKind"];
  character: Exclude<SupplyCharacter, "unclassified">;
  paidCents: bigint;
  /** U.S.-source part of paidCents. */
  usSourceCents: bigint;
  backupWithheldCents: bigint;
}

export type InformationReturn = "none" | "1099-NEC" | "1099-MISC" | "1042-S";

/** Year-end return for the purchase price, on the position that Mochi is a buyer and reseller, not a TPSO. */
export function informationReturn(t: YearTotals): InformationReturn {
  if (t.documentation === "valid-w8") {
    return t.character !== "copyrighted-article-sale" && t.usSourceCents > 0n ? "1042-S" : "none";
  }
  // Payments for merchandise are excepted: Treas. Reg. 1.6041-3(c).
  if (t.character === "copyrighted-article-sale") return "none";
  const form = t.character === "copyright-license" ? "1099-MISC" : "1099-NEC";
  if (t.backupWithheldCents > 0n) return form;
  if (t.payeeKind === "corporation") return "none";
  if (form === "1099-MISC") return t.paidCents >= ROYALTY_FLOOR_CENTS ? form : "none";
  const floor = SECTION_6041_FLOOR_CENTS[t.year];
  if (floor === undefined) {
    throw new RangeError(`No section 6041 threshold configured for ${t.year}`);
  }
  return t.paidCents >= floor ? form : "none";
}
