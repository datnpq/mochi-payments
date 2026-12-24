import assert from "node:assert/strict";
import { test } from "node:test";
import {
  selectForm,
  suggestVietnamClassification,
  type EntityAnswers,
  type IndividualAnswers,
} from "../../src/tax/form-selection.ts";
import { evaluateTreatyClaim } from "../../src/tax/treaty.ts";
import { validateW8Ben, validateW8Bene, validateW9 } from "../../src/tax/schemas.ts";

const TODAY = "2026-12-24";
const person: IndividualAnswers = {
  payee: "individual",
  usCitizen: "no",
  usGreenCard: "no",
  usTaxResident: "no",
  isBeneficialOwner: "yes",
  usTradeOrBusiness: "no",
  servicesPerformedInUs: "no",
};
const company: EntityAnswers = {
  payee: "entity",
  organizedInUs: "no",
  classification: "corporation",
  isBeneficialOwner: "yes",
  usTradeOrBusiness: "no",
  isFinancialInstitution: "no",
  hybridTreatyClaim: "no",
};
const formOf = (a: IndividualAnswers | EntityAnswers): string => {
  const d = selectForm(a);
  return d.route === "manual" ? `manual:${d.likelyForm ?? "?"}` : `${d.form}:${d.line1}`;
};

test("individual form selection", () => {
  assert.equal(formOf(person), "W-8BEN:payee");
  assert.equal(formOf({ ...person, usCitizen: "yes" }), "W-9:payee");
  assert.equal(formOf({ ...person, usGreenCard: "yes" }), "W-9:payee");
  assert.equal(formOf({ ...person, usTaxResident: "yes" }), "W-9:payee");
  // U.S. status wins over an ECI answer.
  assert.equal(formOf({ ...person, usCitizen: "yes", usTradeOrBusiness: "yes" }), "W-9:payee");
  assert.equal(formOf({ ...person, usTaxResident: "unsure" }), "manual:?");
  assert.equal(formOf({ ...person, usTradeOrBusiness: "yes" }), "manual:W-8ECI");
  assert.equal(formOf({ ...person, isBeneficialOwner: "no" }), "manual:W-8IMY");
  assert.equal(formOf({ ...person, servicesPerformedInUs: "yes" }), "manual:8233");
});

test("entity form selection", () => {
  assert.equal(formOf(company), "W-8BEN-E:payee");
  assert.equal(formOf({ ...company, organizedInUs: "yes" }), "W-9:payee");
  assert.equal(formOf({ ...company, classification: "partnership" }), "manual:W-8IMY");
  assert.equal(formOf({ ...company, classification: "simple-or-grantor-trust" }), "manual:W-8IMY");
  assert.equal(formOf({ ...company, usTradeOrBusiness: "yes" }), "manual:W-8ECI");
  assert.equal(formOf({ ...company, isFinancialInstitution: "yes" }), "manual:?");
  assert.equal(formOf({ ...company, classification: "unsure" }), "manual:?");
  const dre: EntityAnswers = { ...company, classification: "disregarded" };
  assert.equal(formOf(dre), "manual:?");
  assert.equal(formOf({ ...dre, owner: "us-person" }), "W-9:owner");
  assert.equal(formOf({ ...dre, owner: "foreign-corporation" }), "W-8BEN-E:owner");
  // A U.S. LLC wholly owned by a Vietnamese founder: the owner files W-8BEN.
  assert.equal(formOf({ ...dre, organizedInUs: "yes", owner: "foreign-individual" }), "W-8BEN:owner");
});

test("Vietnamese legal forms get the default U.S. classification", () => {
  assert.equal(suggestVietnamClassification("vn-llc").classification, "corporation");
  assert.equal(suggestVietnamClassification("vn-private-enterprise").classification, "disregarded");
  assert.equal(suggestVietnamClassification("vn-household-business").payee, "individual");
  assert.equal(suggestVietnamClassification("vn-partnership").classification, "partnership");
});

const claim = {
  payee: "individual" as const,
  royaltyKind: "copyright" as const,
  hasUsTin: false,
  hasForeignTin: true,
};
const rate = (country: string, extra = {}): number | string[] => {
  const r = evaluateTreatyClaim({ ...claim, residenceCountry: country, claimedCountry: country, ...extra });
  return r.allowed ? r.rateBps : r.issues.map((i) => `${i.code}:${i.severity}`);
};

test("treaty claims", () => {
  assert.deepEqual(rate("VN"), ["TREATY_NOT_AVAILABLE:error"]);
  for (const c of ["SG", "MY", "HK"]) assert.deepEqual(rate(c), ["TREATY_NOT_AVAILABLE:error"]);
  assert.equal(rate("IN"), 1500);
  assert.equal(rate("ID"), 1000);
  assert.equal(rate("PH"), 1500);
  assert.equal(rate("TH"), 500);
  assert.deepEqual(rate("DE"), ["TREATY_NOT_CONFIGURED:review"]);
  assert.deepEqual(rate("IN", { hasForeignTin: false }), ["TREATY_TIN_REQUIRED:error"]);
  assert.deepEqual(rate("IN", { payee: "entity" }), ["TREATY_LOB_REQUIRED:error"]);
  assert.equal(rate("IN", { payee: "entity", lobTest: "active-trade-or-business" }), 1500);
  // Indonesia's treaty has no active-trade test on the self-serve list.
  assert.deepEqual(rate("ID", { payee: "entity", lobTest: "active-trade-or-business" }), ["TREATY_LOB_REVIEW:review"]);
  assert.equal(rate("PH", { payee: "entity", lobTest: "no-lob-article" }), 1500);
  // A Vietnam resident cannot borrow another country's treaty.
  assert.deepEqual(rate("VN", { claimedCountry: "TH" }), ["TREATY_COUNTRY_MISMATCH:review"]);
});

const vnAddress = { line1: "12 Ly Thuong Kiet", city: "Ha Noi", country: "VN" };
const w8ben = {
  form: "W-8BEN",
  name: "Nguyen Van Mau",
  citizenship: "VN",
  residence: vnAddress,
  foreignTin: { kind: "provided", value: "001 095 012 345" },
  birthDate: "1995-04-02",
};
const codes = (r: { issues: { code: string }[] }): string[] => r.issues.map((i) => i.code);

test("W-8BEN validation", () => {
  const ok = validateW8Ben(w8ben, TODAY);
  assert.equal(ok.status, "ready");
  assert.deepEqual(ok.issues, []);
  const cases: [object, string, string][] = [
    [{ citizenship: "US" }, "invalid", "US_CITIZEN_ON_W8"],
    [{ residence: { ...vnAddress, country: "US" } }, "invalid", "RESIDENCE_IN_US"],
    [{ residence: { ...vnAddress, line1: "PO Box 99" } }, "invalid", "RESIDENCE_PO_BOX"],
    [{ mailing: { ...vnAddress, country: "US" } }, "review", "MAILING_IN_US"],
    [{ birthDate: "1996-04-02" }, "review", "VN_PIN_BIRTH_YEAR"],
    [{ birthDate: "2027-01-01" }, "invalid", "BIRTH_DATE_INVALID"],
    [{ birthDate: "2001-02-29" }, "invalid", "FIELD_INVALID"],
    [{ foreignTin: { kind: "provided", value: "8012345678" } }, "review", "VN_LEGACY_TIN"],
    [{ foreignTin: { kind: "not-legally-required", explanation: "None" } }, "review", "FTIN_WAIVER_REVIEW"],
    [{ treaty: { country: "VN", royaltyKind: "copyright" } }, "invalid", "TREATY_NOT_AVAILABLE"],
    [{ usTin: { kind: "SSN", value: "212-34-5678" } }, "review", "SSN_ON_W8"],
    [{ extra: 1 }, "invalid", "FIELD_INVALID"],
  ];
  for (const [change, status, code] of cases) {
    const r = validateW8Ben({ ...w8ben, ...change }, TODAY);
    assert.equal(r.status, status, code);
    assert.ok(codes(r).includes(code), `${code} in ${codes(r).join()}`);
  }
  const japan = validateW8Ben(
    {
      ...w8ben,
      residence: { line1: "1-1 Chiyoda", city: "Tokyo", country: "JP" },
      foreignTin: { kind: "not-legally-required", explanation: "On the IRS list" },
    },
    TODAY,
  );
  assert.equal(japan.status, "ready");
});

const w8bene = {
  form: "W-8BEN-E",
  name: "Cong ty TNHH Phan Mem Mau",
  countryOfOrganization: "VN",
  chapter3Status: "corporation",
  chapter4: {
    status: "active-nffe",
    notFinancialInstitution: true,
    incomeUnder50: true,
    assetsUnder50: true,
    hasPrecedingYear: true,
  },
  residence: vnAddress,
  foreignTin: { kind: "provided", value: "0300588569" },
};

test("W-8BEN-E validation", () => {
  assert.equal(validateW8Bene(w8bene, TODAY).status, "ready");
  const active = w8bene.chapter4;
  const cases: [object, string, string][] = [
    [{ chapter4: { ...active, incomeUnder50: false } }, "invalid", "FIELD_INVALID"],
    [{ chapter4: { ...active, hasPrecedingYear: false } }, "review", "NFFE_NO_PRECEDING_YEAR"],
    [{ chapter4: { status: "other" } }, "review", "CHAPTER4_OTHER"],
    [{ chapter4: { status: "passive-nffe", certifies40a: true, usOwners: [] } }, "review", "PASSIVE_NFFE"],
    [{ chapter4: { status: "excepted-start-up", formedOn: "2027-01-01", certifiesPartXix: true } }, "invalid", "START_UP_DATE"],
    [{ countryOfOrganization: "US" }, "invalid", "US_ENTITY_ON_W8"],
    [{ countryOfOrganization: "SG" }, "review", "ORGANIZATION_RESIDENCE_DIFFER"],
    [{ giin: "nope" }, "invalid", "FIELD_INVALID"],
  ];
  for (const [change, status, code] of cases) {
    const r = validateW8Bene({ ...w8bene, ...change }, TODAY);
    assert.equal(r.status, status, code);
    assert.ok(codes(r).includes(code), `${code} in ${codes(r).join()}`);
  }
});

const w9 = {
  form: "W-9",
  name: "Sample Software LLC",
  classification: "llc",
  llcTaxedAs: "P",
  address: { line1: "1 Main St", city: "Dover", region: "DE", postalCode: "19901", country: "US" },
  tin: { kind: "EIN", value: "12-3456789" },
  irsNotifiedUnderreporting: false,
};

test("W-9 validation", () => {
  assert.equal(validateW9(w9).status, "ready");
  const person9 = { ...w9, classification: "individual", llcTaxedAs: undefined, tin: { kind: "SSN", value: "212345678" } };
  assert.equal(validateW9(person9).status, "ready");
  // A U.S. citizen living in Vietnam keeps the foreign address on a W-9.
  assert.equal(validateW9({ ...person9, address: vnAddress }).status, "ready");
  assert.ok(codes(validateW9({ ...w9, llcTaxedAs: undefined })).includes("LLC_CODE_REQUIRED"));
  assert.ok(codes(validateW9({ ...w9, tin: { kind: "SSN", value: "212345678" } })).includes("EIN_REQUIRED"));
  assert.ok(codes(validateW9({ ...person9, exemptPayeeCode: "5" })).includes("EXEMPT_CODE_INDIVIDUAL"));
  assert.equal(validateW9({ ...w9, exemptPayeeCode: "14" }).status, "invalid");
  assert.equal(validateW9({ ...w9, tin: { kind: "EIN", value: "Applied For" } }).status, "invalid");
});
