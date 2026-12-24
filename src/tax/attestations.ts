import { createHash } from "node:crypto";
import type { IsoDate, SelfServeForm } from "./types.ts";

/**
 * Perjury certifications copied from the IRS forms named in `formRevision`.
 * The wording is controlled text: Treas. Reg. 1.1441-1(e)(4)(vi) requires a
 * substitute W-8 to carry an identical penalties-of-perjury statement. Never
 * edit an entry. When the IRS revises a form, append a new entry and set
 * `retiredOn` on the old one, so that signed records keep resolving.
 */
export interface Attestation {
  id: string;
  form: SelfServeForm;
  formRevision: string;
  variant: "standard" | "item-2-struck";
  effectiveFrom: IsoDate;
  retiredOn: IsoDate | null;
  text: string;
  /** Text next to the capacity checkbox; null where the form has none. */
  capacityText: string | null;
  sha256: string;
}

const W8BEN = `Under penalties of perjury, I declare that I have examined the information on this form and to the best of my knowledge and belief it is true, correct, and complete. I further certify under penalties of perjury that:
• I am the individual that is the beneficial owner (or am authorized to sign for the individual that is the beneficial owner) of all the income or proceeds to which this form relates or am using this form to document myself for chapter 4 purposes;
• The person named on line 1 of this form is not a U.S. person;
• This form relates to:
(a) income not effectively connected with the conduct of a trade or business in the United States;
(b) income effectively connected with the conduct of a trade or business in the United States but is not subject to tax under an applicable income tax treaty;
(c) the partner's share of a partnership's effectively connected taxable income; or
(d) the partner's amount realized from the transfer of a partnership interest subject to withholding under section 1446(f);
• The person named on line 1 of this form is a resident of the treaty country listed on line 9 of the form (if any) within the meaning of the income tax treaty between the United States and that country; and
• For broker transactions or barter exchanges, the beneficial owner is an exempt foreign person as defined in the instructions.
Furthermore, I authorize this form to be provided to any withholding agent that has control, receipt, or custody of the income of which I am the beneficial owner or any withholding agent that can disburse or make payments of the income of which I am the beneficial owner. I agree that I will submit a new form within 30 days if any certification made on this form becomes incorrect.`;

const W8BENE = `Under penalties of perjury, I declare that I have examined the information on this form and to the best of my knowledge and belief it is true, correct, and complete. I further certify under penalties of perjury that:
• The entity identified on line 1 of this form is the beneficial owner of all the income or proceeds to which this form relates, is using this form to certify its status for chapter 4 purposes, or is submitting this form for purposes of section 6050W or 6050Y;
• The entity identified on line 1 of this form is not a U.S. person;
• This form relates to: (a) income not effectively connected with the conduct of a trade or business in the United States, (b) income effectively connected with the conduct of a trade or business in the United States but is not subject to tax under an income tax treaty, (c) the partner's share of a partnership's effectively connected taxable income, or (d) the partner's amount realized from the transfer of a partnership interest subject to withholding under section 1446(f); and
• For broker transactions or barter exchanges, the beneficial owner is an exempt foreign person as defined in the instructions.
Furthermore, I authorize this form to be provided to any withholding agent that has control, receipt, or custody of the income of which the entity on line 1 is the beneficial owner or any withholding agent that can disburse or make payments of the income of which the entity on line 1 is the beneficial owner. I agree that I will submit a new form within 30 days if any certification on this form becomes incorrect.`;

const W9_ITEM_1 =
  "1. The number shown on this form is my correct taxpayer identification number (or I am waiting for a number to be issued to me); and";
const W9_ITEM_2 =
  "2. I am not subject to backup withholding because (a) I am exempt from backup withholding, or (b) I have not been notified by the Internal Revenue Service (IRS) that I am subject to backup withholding as a result of a failure to report all interest or dividends, or (c) the IRS has notified me that I am no longer subject to backup withholding; and";
/** "defined in the instructions" may replace "defined below": Instr. for Requester of Form W-9 (Rev. 3-2024). */
const W9_ITEM_3 = "3. I am a U.S. citizen or other U.S. person (defined in the instructions); and";
const W9_ITEM_4 =
  "4. The FATCA code(s) entered on this form (if any) indicating that I am exempt from FATCA reporting is correct.";
const W9_LEAD = "Under penalties of perjury, I certify that:";

const hash = (text: string, capacity: string | null): string =>
  createHash("sha256")
    .update(JSON.stringify([text, capacity]), "utf8")
    .digest("hex");

const define = (a: Omit<Attestation, "sha256">): Attestation =>
  Object.freeze({ ...a, sha256: hash(a.text, a.capacityText) });

export const ATTESTATIONS: readonly Attestation[] = Object.freeze([
  define({
    id: "w8ben-2021-10-v1",
    form: "W-8BEN",
    formRevision: "Rev. October 2021",
    variant: "standard",
    effectiveFrom: "2021-10-01",
    retiredOn: null,
    text: W8BEN,
    capacityText:
      "I certify that I have the capacity to sign for the person identified on line 1 of this form.",
  }),
  define({
    id: "w8bene-2021-10-v1",
    form: "W-8BEN-E",
    formRevision: "Rev. October 2021",
    variant: "standard",
    effectiveFrom: "2021-10-01",
    retiredOn: null,
    text: W8BENE,
    capacityText:
      "I certify that I have the capacity to sign for the entity identified on line 1 of this form.",
  }),
  define({
    id: "w9-2024-03-v1",
    form: "W-9",
    formRevision: "Rev. March 2024",
    variant: "standard",
    effectiveFrom: "2024-03-01",
    retiredOn: null,
    text: [W9_LEAD, W9_ITEM_1, W9_ITEM_2, W9_ITEM_3, W9_ITEM_4].join("\n"),
    capacityText: null,
  }),
  define({
    id: "w9-2024-03-item2-struck-v1",
    form: "W-9",
    formRevision: "Rev. March 2024",
    variant: "item-2-struck",
    effectiveFrom: "2024-03-01",
    retiredOn: null,
    text: [
      W9_LEAD,
      W9_ITEM_1,
      "2. [Item 2 crossed out by the payee: the IRS has notified the payee that the payee is currently subject to backup withholding because of a failure to report all interest and dividends.]",
      W9_ITEM_3,
      W9_ITEM_4,
    ].join("\n"),
    capacityText: null,
  }),
]);

/** Must be shown next to the W-9 certification on a substitute form with one signature line. */
export const W9_CONSENT_NOTICE =
  "The IRS does not require your consent to any provision of this document other than the certifications required to avoid backup withholding.";

/**
 * Shown and accepted on its own screen before the certification. Nothing may
 * sit between a W-8 perjury statement and the signature.
 */
export const ESIGN_CONSENT = Object.freeze({
  id: "esign-consent-v1",
  text: `I agree to complete and sign my U.S. tax form electronically with Mochi Payments Inc. and to receive the signed copy electronically. I understand that:
• My electronic signature has the same legal effect as my handwritten signature.
• I can ask for a paper copy at no charge, or complete the official IRS form on paper instead, by writing to tax@mochipayments.com.
• I can withdraw this consent before I sign by closing this page. Withdrawing it later does not affect a form I already signed.
• I need a current web browser, an email address, and a way to open and save PDF files.
• I will keep my email address up to date in my account settings.
This consent covers this tax form, its renewals, and notices about it. It does not cover IRS Forms 1099 or 1042-S, for which Mochi asks separately.`,
});

export function attestationById(id: string): Attestation {
  const found = ATTESTATIONS.find((a) => a.id === id);
  if (!found) throw new Error(`Unknown attestation: ${id}`);
  return found;
}

export function currentAttestation(
  form: SelfServeForm,
  on: IsoDate,
  variant: Attestation["variant"] = "standard",
): Attestation {
  const found = ATTESTATIONS.filter(
    (a) =>
      a.form === form &&
      a.variant === variant &&
      a.effectiveFrom <= on &&
      (a.retiredOn === null || on < a.retiredOn),
  ).at(-1);
  if (!found) throw new Error(`No ${variant} attestation for ${form} on ${on}`);
  return found;
}

/** Recomputes the hash, so a changed text cannot pass under an old id. */
export function attestationIntact(a: Attestation): boolean {
  return hash(a.text, a.capacityText) === a.sha256;
}
