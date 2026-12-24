import assert from "node:assert/strict";
import { test } from "node:test";
import { ATTESTATIONS, attestationIntact, currentAttestation, ESIGN_CONSENT } from "../../src/tax/attestations.ts";
import { ageOn, parseIsoDate, toUsFormDate } from "../../src/tax/dates.ts";
import { assessIndicia, type AccountFacts } from "../../src/tax/indicia.ts";
import {
  expiryDate,
  isChangeInCircumstances,
  isExpired,
  reminderDates,
  replacementDueBy,
} from "../../src/tax/validity.ts";
import { canonicalJson, SignatureError, signForm, verifySignature, type SignRequest } from "../../src/tax/signature.ts";
import { payoutGate, transition } from "../../src/tax/state-machine.ts";
import {
  applyBps,
  decideWithholding,
  informationReturn,
  type WithholdingInput,
  type YearTotals,
} from "../../src/tax/withholding.ts";

test("dates", () => {
  assert.equal(parseIsoDate("2026-02-29"), null);
  assert.equal(toUsFormDate("2026-12-24"), "12-24-2026");
  assert.equal(ageOn("2008-12-25", "2026-12-24"), 17);
  assert.equal(ageOn("2008-12-24", "2026-12-24"), 18);
});

test("W-8 validity runs to the end of the third following year", () => {
  // Example in Treas. Reg. 1.1441-1(e)(4)(ii)(A).
  assert.equal(expiryDate("W-8BEN", "2015-09-30"), "2018-12-31");
  assert.equal(expiryDate("W-8BEN-E", "2026-12-31"), "2029-12-31");
  assert.equal(expiryDate("W-8BEN-E", "2027-01-01"), "2030-12-31");
  assert.equal(expiryDate("W-9", "2026-12-24"), null);
  assert.equal(isExpired("W-8BEN", "2015-09-30", "2018-12-31"), false);
  assert.equal(isExpired("W-8BEN", "2015-09-30", "2019-01-01"), true);
  assert.deepEqual(reminderDates("W-8BEN", "2026-12-24"), ["2029-10-02", "2029-11-01", "2029-12-01", "2029-12-24"]);
  assert.equal(replacementDueBy("2027-01-15"), "2027-02-14");
});

test("change in circumstances", () => {
  const move = (toCountry: string, hasTreatyClaim: boolean): boolean =>
    isChangeInCircumstances("W-8BEN", { fromCountry: "IN", toCountry, hasTreatyClaim });
  assert.equal(move("SG", false), false);
  assert.equal(move("SG", true), true);
  assert.equal(move("US", false), true);
  assert.equal(isChangeInCircumstances("W-9", { tinChanged: true, hasTreatyClaim: false }), true);
});

test("attestation texts are pinned", () => {
  const pinned: Record<string, string> = {
    "w8ben-2021-10-v1": "260fa139e49ccc185588b7921a0727fedaac5c881fd1861daabec4cbe896eaa6",
    "w8bene-2021-10-v1": "b78b45c2fab918443fa356726595032547200ffca79fdbc8a8a11acbca78e3b4",
    "w9-2024-03-v1": "35cf126bd9cb87781ba6c32a3626064868132b8a068c218f3bc8f7897ef1d3cc",
    "w9-2024-03-item2-struck-v1": "58382686d70417cfb9da6637be92751fe42ac393687d7e4ae5a73e4321cde191",
  };
  assert.deepEqual(Object.fromEntries(ATTESTATIONS.map((a) => [a.id, a.sha256])), pinned);
  assert.ok(ATTESTATIONS.every(attestationIntact));
  assert.equal(attestationIntact({ ...ATTESTATIONS[0]!, text: "changed" }), false);
  assert.equal(currentAttestation("W-9", "2026-12-24").id, "w9-2024-03-v1");
  assert.throws(() => currentAttestation("W-9", "2023-01-01"));
});

const formData = { form: "W-8BEN" as const, name: "Nguyen Van Mau", citizenship: "VN" };
const request: SignRequest = {
  submissionId: "3f1a9d1e-6b0a-4b6e-8a53-0f6f0a1b2c3d",
  merchantId: "5b2f1c7a-1d2e-4f30-9a4b-5c6d7e8f9a0b",
  userId: "7c3e2d8b-2e3f-4a41-8b5c-6d7e8f9a0b1c",
  sessionId: "session-0123456789",
  signerLegalName: "Nguyen Van Mau",
  typedName: "nguyen van  mau",
  signerTitle: "Self",
  capacityConfirmed: true,
  attestationId: "w8ben-2021-10-v1",
  esignConsentId: ESIGN_CONSENT.id,
  esignConsentAt: "2026-12-24T03:00:00Z",
  stepUpMethod: "totp",
  stepUpAt: "2026-12-24T03:04:00Z",
  formLastChangedAt: "2026-12-24T03:03:00Z",
  signedAt: "2026-12-24T03:05:00Z",
  ip: "203.0.113.7",
  userAgent: "test",
  displayLanguage: "en+vi",
};

test("signature record is complete and tamper-evident", () => {
  const record = signForm(request, formData);
  assert.equal(record.signatureStatement, "Electronically signed by Nguyen Van Mau on 2026-12-24T03:05:00Z (UTC)");
  assert.equal(verifySignature(record, formData), true);
  assert.equal(verifySignature(record, { ...formData, citizenship: "US" }), false);
  assert.equal(verifySignature({ ...record, ip: "203.0.113.8" }, formData), false);
  assert.equal(verifySignature({ ...record, recordSha256: "zz" }, formData), false);
  assert.equal(canonicalJson({ b: 1, a: [null], c: undefined }), '{"a":[null],"b":1}');
});

test("signature is refused when a legal condition is missing", () => {
  const cases: [Partial<SignRequest>, string][] = [
    [{ capacityConfirmed: false }, "CAPACITY"],
    [{ typedName: "Someone Else" }, "NAME_MISMATCH"],
    [{ esignConsentAt: "2026-12-24T03:06:00Z" }, "CONSENT_ORDER"],
    [{ stepUpAt: "2026-12-24T02:49:59Z" }, "STEP_UP"],
    [{ formLastChangedAt: "2026-12-24T03:05:01Z" }, "NOT_FINAL_ENTRY"],
    [{ attestationId: "w9-2024-03-v1" }, "ATTESTATION_FORM"],
    [{ esignConsentId: "old" }, "CONSENT_VERSION"],
  ];
  for (const [change, code] of cases) {
    assert.throws(
      () => signForm({ ...request, ...change }, formData),
      (e: unknown) => e instanceof SignatureError && e.code === code,
      code,
    );
  }
  const w9 = { form: "W-9" as const, irsNotifiedUnderreporting: true };
  assert.throws(
    () => signForm({ ...request, attestationId: "w9-2024-03-v1" }, w9),
    (e: unknown) => e instanceof SignatureError && e.code === "W9_ITEM_2",
  );
  assert.ok(signForm({ ...request, attestationId: "w9-2024-03-item2-struck-v1", capacityConfirmed: false }, w9));
});

test("indicia", () => {
  const clear: AccountFacts = {
    usCitizenshipOrResidenceDocument: false,
    usResidenceAddress: false,
    usMailingAddress: false,
    usBirthplace: false,
    usPhone: false,
    foreignPhone: true,
    usPayoutAccount: false,
    usRegistration: false,
    usDisregardedEntity: false,
    residenceCountryMismatch: false,
  };
  assert.equal(assessIndicia(clear).outcome, "clear");
  assert.equal(assessIndicia({ ...clear, usPhone: true }).outcome, "clear");
  assert.equal(assessIndicia({ ...clear, usPhone: true, foreignPhone: false }).outcome, "cure-required");
  assert.equal(assessIndicia({ ...clear, usBirthplace: true }).outcome, "cure-required");
  assert.equal(assessIndicia({ ...clear, usDisregardedEntity: true }).outcome, "cure-required");
  assert.equal(assessIndicia({ ...clear, usCitizenshipOrResidenceDocument: true }).outcome, "not-foreign");
});

const payment: WithholdingInput = {
  documentation: "valid-w8",
  payeeKind: "individual",
  character: "copyrighted-article-sale",
  amountCents: 100_000n,
  usSourceBps: null,
  treatyRateBps: null,
  tinStatus: "ok",
  reportable: false,
  presumedForeign: false,
};
const run = (change: Partial<WithholdingInput>): string => {
  const d = decideWithholding({ ...payment, ...change });
  assert.equal(d.netCents + d.withheldCents, payment.amountCents);
  return `${d.action} ${d.regime} ${d.rateBps} ${d.withheldCents}`;
};

test("withholding matrix", () => {
  assert.equal(run({}), "pay none 0 0");
  assert.equal(run({ character: "unclassified" }), "hold none 0 0");
  assert.equal(run({ character: "cloud-or-other-service", usSourceBps: 0 }), "pay none 0 0");
  assert.equal(run({ character: "cloud-or-other-service" }), "hold chapter-3 3000 30000");
  assert.equal(run({ character: "copyright-license", usSourceBps: 4000 }), "pay chapter-3 3000 12000");
  assert.equal(run({ character: "copyright-license", usSourceBps: 4000, treatyRateBps: 1500 }), "pay chapter-3 1500 6000");
  assert.equal(run({ character: "copyright-license" }), "pay chapter-3 3000 30000");
  assert.equal(run({ documentation: "valid-w9", reportable: true }), "pay none 0 0");
  assert.equal(run({ documentation: "valid-w9", reportable: true, tinStatus: "irs-notice-unresolved" }), "pay backup 2400 24000");
  assert.equal(run({ documentation: "valid-w9", tinStatus: "missing" }), "pay none 0 0");
  assert.equal(run({ documentation: "none", reportable: true, character: "cloud-or-other-service" }), "hold backup 2400 24000");
  // A treaty rate never applies without a valid form.
  assert.equal(
    run({ documentation: "none", payeeKind: "corporation", presumedForeign: true, character: "copyright-license", treatyRateBps: 1000 }),
    "hold chapter-3 3000 30000",
  );
  assert.equal(applyBps(1n, 5000), 1n);
  assert.equal(applyBps(105n, 3000), 32n);
  assert.throws(() => applyBps(-1n, 3000));
});

test("information returns", () => {
  const base: YearTotals = {
    year: 2026,
    documentation: "valid-w9",
    payeeKind: "individual",
    character: "cloud-or-other-service",
    paidCents: 200_000n,
    usSourceCents: 0n,
    backupWithheldCents: 0n,
  };
  const ret = (c: Partial<YearTotals>): string => informationReturn({ ...base, ...c });
  assert.equal(ret({}), "1099-NEC");
  assert.equal(ret({ paidCents: 199_999n }), "none");
  assert.equal(ret({ paidCents: 5_000n, backupWithheldCents: 1_200n }), "1099-NEC");
  assert.equal(ret({ payeeKind: "corporation" }), "none");
  assert.equal(ret({ character: "copyrighted-article-sale", paidCents: 9_000_000n }), "none");
  assert.equal(ret({ character: "copyright-license", paidCents: 1_000n }), "1099-MISC");
  assert.equal(ret({ documentation: "valid-w8" }), "none");
  assert.equal(ret({ documentation: "valid-w8", usSourceCents: 1n }), "1042-S");
  assert.throws(() => ret({ year: 2027 }), /2027/);
});

test("state machine", () => {
  const path = ["START", "FORM_READY", "SIGNED_NEEDS_REVIEW", "REVIEW_NEEDS_INFO", "INFO_PROVIDED", "REVIEW_APPROVED"] as const;
  const end = path.reduce<ReturnType<typeof transition>>((s, e) => transition(s, e), "NOT_STARTED");
  assert.equal(end, "VALID");
  assert.equal(payoutGate(end), "OPEN");
  const changed = transition(end, "CHANGE_IN_CIRCUMSTANCES");
  assert.equal(payoutGate(changed), "PAUSED");
  assert.equal(transition(changed, "REPLACEMENT_OVERDUE"), "INVALID");
  assert.throws(() => transition("NOT_STARTED", "REVIEW_APPROVED"));
  assert.throws(() => transition("INVALID", "REVIEW_APPROVED"));
});
