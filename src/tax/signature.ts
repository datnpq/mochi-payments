import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { SelfServeForm } from "./types.ts";
import { attestationById, attestationIntact, ESIGN_CONSENT, type Attestation } from "./attestations.ts";

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json | undefined };

/** Deterministic JSON: keys sorted, undefined members dropped. */
export function canonicalJson(value: Json | undefined): string {
  if (value === undefined) throw new TypeError("Cannot serialize undefined");
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new TypeError("Non-finite number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((v: Json) => canonicalJson(v)).join(",")}]`;
  const record = value as { readonly [key: string]: Json | undefined };
  const members = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`);
  return `{${members.join(",")}}`;
}

export const sha256 = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");

/** A second factor must have been checked within this time before signing. */
export const STEP_UP_MAX_AGE_MS = 15 * 60 * 1000;

const instant = z.iso.datetime();
const digest = z.string().regex(/^[0-9a-f]{64}$/);

const signRequestSchema = z.strictObject({
  submissionId: z.uuid(),
  merchantId: z.uuid(),
  userId: z.uuid(),
  sessionId: z.string().min(16),
  signerLegalName: z.string().trim().min(1),
  typedName: z.string().trim().min(1),
  /** Title for an entity signer; "Self" for an individual. */
  signerTitle: z.string().trim().min(1),
  capacityConfirmed: z.boolean(),
  attestationId: z.string(),
  esignConsentId: z.string(),
  esignConsentAt: instant,
  stepUpMethod: z.enum(["totp", "passkey", "sms-otp"]),
  stepUpAt: instant,
  formLastChangedAt: instant,
  signedAt: instant,
  ip: z.union([z.ipv4(), z.ipv6()]),
  userAgent: z.string().max(1000),
  displayLanguage: z.enum(["en", "en+vi"]),
});
export type SignRequest = z.infer<typeof signRequestSchema>;

export interface SignatureRecord extends SignRequest {
  form: SelfServeForm;
  formRevision: string;
  attestationSha256: string;
  /** Hash of the canonical form data exactly as it was shown for signature. */
  formDataSha256: string;
  /** Printed in the signature block; a typed name alone is not a signature. */
  signatureStatement: string;
  recordSha256: string;
}

export class SignatureError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SignatureError";
    this.code = code;
  }
}

const sameName = (a: string, b: string): boolean => {
  const norm = (s: string): string => s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("en");
  return norm(a) === norm(b);
};

export function signForm(
  request: SignRequest,
  formData: { form: SelfServeForm } & { readonly [key: string]: Json | undefined },
): SignatureRecord {
  const r = signRequestSchema.parse(request);
  const fail = (code: string, message: string): never => {
    throw new SignatureError(code, message);
  };
  const attestation: Attestation = attestationById(r.attestationId);
  if (!attestationIntact(attestation)) fail("ATTESTATION_ALTERED", "Attestation text does not match its hash.");
  if (attestation.form !== formData.form) fail("ATTESTATION_FORM", "Attestation belongs to another form.");
  const signedDay = r.signedAt.slice(0, 10);
  if (signedDay < attestation.effectiveFrom || (attestation.retiredOn !== null && signedDay >= attestation.retiredOn)) {
    fail("ATTESTATION_NOT_CURRENT", "Attestation is not in use on the signing date.");
  }
  if (formData.form === "W-9") {
    const struck = attestation.variant === "item-2-struck";
    if (struck !== (formData["irsNotifiedUnderreporting"] === true)) {
      fail("W9_ITEM_2", "The certification does not match the answer about IRS notices.");
    }
  }
  if (r.esignConsentId !== ESIGN_CONSENT.id) fail("CONSENT_VERSION", "Electronic signature consent is out of date.");
  if (attestation.capacityText !== null && !r.capacityConfirmed) {
    fail("CAPACITY", "The signer must confirm the capacity to sign.");
  }
  if (!sameName(r.typedName, r.signerLegalName)) fail("NAME_MISMATCH", "The typed name does not match the signer.");
  const signed = Date.parse(r.signedAt);
  if (Date.parse(r.esignConsentAt) > signed) fail("CONSENT_ORDER", "Consent must come before the signature.");
  const stepUpAge = signed - Date.parse(r.stepUpAt);
  if (stepUpAge < 0 || stepUpAge > STEP_UP_MAX_AGE_MS) fail("STEP_UP", "Confirm your identity again, then sign.");
  // The signature must be the final entry in the submission.
  if (Date.parse(r.formLastChangedAt) > signed) fail("NOT_FINAL_ENTRY", "The form changed after it was signed.");

  const unsealed = {
    ...r,
    form: formData.form,
    formRevision: attestation.formRevision,
    attestationSha256: attestation.sha256,
    formDataSha256: sha256(canonicalJson(formData)),
    signatureStatement: `Electronically signed by ${r.signerLegalName} on ${r.signedAt} (UTC)`,
  };
  return { ...unsealed, recordSha256: sha256(canonicalJson(unsealed)) };
}

const equalDigests = (a: string, b: string): boolean =>
  digest.safeParse(a).success &&
  digest.safeParse(b).success &&
  timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));

/**
 * Detects an accidental or naive change to a stored record. A hash is not a
 * secret: protection against a privileged attacker comes from the write-once
 * storage and the KMS signature described in the specification.
 */
export function verifySignature(record: SignatureRecord, formData: { readonly [key: string]: Json | undefined }): boolean {
  const { recordSha256, ...unsealed } = record;
  return (
    equalDigests(recordSha256, sha256(canonicalJson(unsealed))) &&
    equalDigests(record.formDataSha256, sha256(canonicalJson(formData))) &&
    equalDigests(record.attestationSha256, attestationById(record.attestationId).sha256)
  );
}
