import assert from "node:assert/strict";
import { test } from "node:test";
import { validateForeignTin, validateUsTin, type UsTinKind } from "../../src/tax/tin.ts";

test("U.S. TIN formats", () => {
  const cases: [UsTinKind, string, boolean][] = [
    ["SSN", "212-34-5678", true],
    ["SSN", "000-34-5678", false],
    ["SSN", "666-34-5678", false],
    ["SSN", "912-70-5678", false],
    ["SSN", "212-00-5678", false],
    ["SSN", "212-34-0000", false],
    ["SSN", "078-05-1120", false],
    ["ITIN", "912-70-5678", true],
    ["ITIN", "912-65-5678", true],
    ["ITIN", "912-66-5678", false],
    ["ITIN", "912-89-5678", false],
    ["ITIN", "912-93-5678", false],
    ["ITIN", "212-70-5678", false],
    ["EIN", "98-1234567", true],
    ["EIN", "00-1234567", false],
    ["EIN", "12-345678", false],
    ["EIN", "11-1111111", false],
  ];
  for (const [kind, raw, ok] of cases) {
    assert.equal(validateUsTin(kind, raw).issues.length === 0, ok, `${kind} ${raw}`);
  }
});

const check = (country: string, payee: "individual" | "entity", raw: string): string =>
  validateForeignTin({ country, payee, raw }).issues.map((i) => `${i.code}:${i.severity}`).join() || "ok";

test("foreign TIN formats", () => {
  const cases: [string, "individual" | "entity", string, string][] = [
    ["VN", "individual", "001095012345", "ok"],
    ["VN", "individual", "8012345678", "VN_LEGACY_TIN:review"],
    ["VN", "individual", "00109501234", "VN_PIN_INVALID:error"],
    ["VN", "entity", "0300588569", "ok"],
    ["VN", "entity", "0300588568", "VN_MST_CHECK_DIGIT:review"],
    ["VN", "entity", "0300588569-001", "VN_DEPENDENT_UNIT:review"],
    ["VN", "entity", "0300588569000", "VN_MST_INVALID:error"],
    ["VN", "entity", "001095012345", "VN_MST_INVALID:error"],
    ["IN", "individual", "abcpd1234e", "ok"],
    ["IN", "individual", "ABCCD1234E", "IN_PAN_INVALID:error"],
    ["IN", "entity", "ABCCD1234E", "ok"],
    ["IN", "entity", "ABCFD1234E", "IN_PAN_NOT_COMPANY:review"],
    ["IN", "entity", "ABCXD1234E", "IN_PAN_INVALID:error"],
    ["ID", "individual", "3174012304950001", "ok"],
    ["ID", "entity", "0012345678901000", "ok"],
    ["ID", "entity", "01.234.567.8-901.000", "ID_LEGACY_NPWP:error"],
    ["PH", "individual", "123-456-789", "ok"],
    ["PH", "entity", "123-456-789-00000", "ok"],
    ["PH", "entity", "123-456-78", "PH_TIN_INVALID:error"],
    ["TH", "individual", "1101700230708", "ok"],
    ["TH", "individual", "1101700230705", "TH_TIN_INVALID:error"],
    ["SG", "entity", "201912345K", "FTIN_FORMAT_UNCHECKED:warning"],
    ["VN", "individual", "000000000000", "FTIN_INVALID:error"],
  ];
  for (const [country, payee, raw, expected] of cases) {
    assert.equal(check(country, payee, raw), expected, `${country} ${payee} ${raw}`);
  }
});

test("a dependent-unit code is stored with its hyphen", () => {
  assert.equal(
    validateForeignTin({ country: "VN", payee: "entity", raw: "0300588569 001" }).normalized,
    "0300588569-001",
  );
});
