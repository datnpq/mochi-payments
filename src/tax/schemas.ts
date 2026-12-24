import { z } from "zod";
import type { IsoDate, Issue } from "./types.ts";
import { blocks, issue, needsReview } from "./types.ts";
import { ageOn, isBefore, parseIsoDate } from "./dates.ts";
import {
  NO_FTIN_JURISDICTIONS,
  validateForeignTin,
  validateUsTin,
  type TinResult,
} from "./tin.ts";
import { evaluateTreatyClaim, type LobTest, type RoyaltyKind } from "./treaty.ts";

const text = (max: number, message: string) => z.string().trim().min(1, message).max(max, `Use ${max} characters or fewer.`);
const country = z.string().regex(/^[A-Z]{2}$/, "Choose a country.");
const isoDate = z.string().refine((v) => parseIsoDate(v) !== null, "Enter a real date.");

export const addressSchema = z.strictObject({
  line1: text(120, "Enter your street address."),
  line2: z.string().trim().max(120).optional(),
  city: text(80, "Enter a city or town."),
  region: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(20).optional(),
  country,
});
export type Address = z.infer<typeof addressSchema>;

const foreignTin = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("provided"), value: text(30, "Enter your tax number.") }),
  z.strictObject({ kind: z.literal("not-legally-required"), explanation: text(500, "Tell us why.") }),
]);

const treatyClaim = z.strictObject({
  country,
  royaltyKind: z.enum(["copyright", "patent-or-know-how", "industrial-equipment"]),
  lobTest: z
    .enum([
      "ownership-and-base-erosion",
      "active-trade-or-business",
      "publicly-traded",
      "discretionary-determination",
      "no-lob-article",
      "other",
    ])
    .optional(),
});

export const w8benSchema = z.strictObject({
  form: z.literal("W-8BEN"),
  name: text(100, "Enter your full legal name."),
  citizenship: country,
  residence: addressSchema,
  mailing: addressSchema.optional(),
  usTin: z.strictObject({ kind: z.enum(["SSN", "ITIN"]), value: z.string() }).optional(),
  foreignTin,
  /** Name of a disregarded entity owned by the individual; goes to line 7. */
  disregardedEntityName: z.string().trim().max(100).optional(),
  birthDate: isoDate,
  treaty: treatyClaim.optional(),
});
export type W8Ben = z.infer<typeof w8benSchema>;

const usOwner = z.strictObject({
  name: text(100, "Enter the owner's name."),
  address: addressSchema,
  tin: z.string(),
});

export const w8beneSchema = z.strictObject({
  form: z.literal("W-8BEN-E"),
  name: text(150, "Enter the company's full legal name."),
  countryOfOrganization: country,
  /** Line 3: a disregarded entity that receives the payment. */
  disregardedEntityName: z.string().trim().max(150).optional(),
  chapter3Status: z.literal("corporation"),
  chapter4: z.discriminatedUnion("status", [
    z.strictObject({
      status: z.literal("active-nffe"),
      notFinancialInstitution: z.literal(true, "Confirm this statement or choose another status."),
      incomeUnder50: z.literal(true, "Confirm this statement or choose another status."),
      assetsUnder50: z.literal(true, "Confirm this statement or choose another status."),
      hasPrecedingYear: z.boolean(),
    }),
    z.strictObject({
      status: z.literal("excepted-start-up"),
      formedOn: isoDate,
      certifiesPartXix: z.literal(true, "Confirm this statement or choose another status."),
    }),
    z.strictObject({
      status: z.literal("passive-nffe"),
      certifies40a: z.literal(true, "Confirm this statement or choose another status."),
      usOwners: z.array(usOwner).max(20),
    }),
    z.strictObject({ status: z.literal("other") }),
  ]),
  residence: addressSchema,
  mailing: addressSchema.optional(),
  usTin: z.string().optional(),
  giin: z
    .string()
    .regex(/^[A-Z0-9]{6}\.[A-Z0-9]{5}\.[A-Z]{2}\.\d{3}$/, "Enter the 19-character GIIN with its periods.")
    .optional(),
  foreignTin,
  treaty: treatyClaim.optional(),
});
export type W8Bene = z.infer<typeof w8beneSchema>;

export const w9Schema = z.strictObject({
  form: z.literal("W-9"),
  name: text(150, "Enter the name shown on your income tax return."),
  businessName: z.string().trim().max(150).optional(),
  classification: z.enum([
    "individual",
    "c-corporation",
    "s-corporation",
    "partnership",
    "trust-or-estate",
    "llc",
    "other",
  ]),
  /** How an LLC that is not disregarded is taxed. */
  llcTaxedAs: z.enum(["C", "S", "P"]).optional(),
  otherDescription: z.string().trim().max(100).optional(),
  exemptPayeeCode: z.string().regex(/^([1-9]|1[0-3])$/, "Enter a code from 1 to 13, or leave this blank.").optional(),
  address: addressSchema,
  tin: z.strictObject({ kind: z.enum(["SSN", "ITIN", "EIN"]), value: z.string() }),
  /** The payee was notified by the IRS that it is subject to backup withholding for underreporting. */
  irsNotifiedUnderreporting: z.boolean(),
});
export type W9 = z.infer<typeof w9Schema>;

export type TaxForm = W8Ben | W8Bene | W9;
export type Outcome<T> =
  | { status: "invalid"; issues: Issue[] }
  | { status: "review" | "ready"; data: T; issues: Issue[] };

function fromZod(error: z.ZodError): Issue[] {
  return error.issues.map((i) =>
    issue("FIELD_INVALID", "error", i.path.map(String).join("."), i.message),
  );
}

const finish = <T>(data: T, issues: Issue[]): Outcome<T> =>
  blocks(issues)
    ? { status: "invalid", issues }
    : { status: needsReview(issues) ? "review" : "ready", data, issues };

const PO_BOX =
  /\b(p\.?\s*o\.?\s*box|post\s+office\s+box|c\/o|in[\s-]care[\s-]of)\b|h[oòộ]p\s+th[uư]/iu;

function addressIssues(residence: Address, mailing: Address | undefined): Issue[] {
  const out: Issue[] = [];
  if (PO_BOX.test(`${residence.line1} ${residence.line2 ?? ""}`)) {
    out.push(
      issue(
        "RESIDENCE_PO_BOX",
        "error",
        "residence.line1",
        "Use the street address where you are a tax resident. A P.O. box or in-care-of address is not accepted here.",
      ),
    );
  }
  if (residence.country === "US") {
    out.push(
      issue(
        "RESIDENCE_IN_US",
        "error",
        "residence.country",
        "A U.S. permanent address conflicts with this form. Go back and check your U.S. tax status, or contact us for a review.",
      ),
    );
  }
  if (mailing?.country === "US") {
    out.push(
      issue(
        "MAILING_IN_US",
        "review",
        "mailing.country",
        "You gave a U.S. mailing address. We will ask you to explain it and send a document.",
      ),
    );
  }
  return out;
}

function foreignTinIssues(
  f: W8Ben["foreignTin"],
  residenceCountry: string,
  payee: "individual" | "entity",
  birthDate?: IsoDate,
): Issue[] {
  if (f.kind === "provided") {
    return validateForeignTin({
      country: residenceCountry,
      payee,
      raw: f.value,
      ...(birthDate === undefined ? {} : { birthDate }),
    }).issues;
  }
  return NO_FTIN_JURISDICTIONS.has(residenceCountry)
    ? []
    : [
        issue(
          "FTIN_WAIVER_REVIEW",
          "review",
          "foreignTin",
          "Your country issues tax numbers. We will review your explanation before you can be paid.",
        ),
      ];
}

function treatyIssues(
  t: { country: string; royaltyKind: RoyaltyKind; lobTest?: LobTest | undefined } | undefined,
  residenceCountry: string,
  payee: "individual" | "entity",
  hasUsTin: boolean,
  hasForeignTin: boolean,
): Issue[] {
  if (!t) return [];
  const r = evaluateTreatyClaim({
    residenceCountry,
    claimedCountry: t.country,
    payee,
    royaltyKind: t.royaltyKind,
    hasUsTin,
    hasForeignTin,
    ...(t.lobTest === undefined ? {} : { lobTest: t.lobTest }),
  });
  return r.allowed ? [] : r.issues;
}

export function validateW8Ben(input: unknown, today: IsoDate): Outcome<W8Ben> {
  const parsed = w8benSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid", issues: fromZod(parsed.error) };
  const d = parsed.data;
  const issues = addressIssues(d.residence, d.mailing);
  if (d.citizenship === "US") {
    issues.push(
      issue(
        "US_CITIZEN_ON_W8",
        "error",
        "citizenship",
        "U.S. citizens use Form W-9, even when they live outside the United States.",
      ),
    );
  }
  if (!isBefore(d.birthDate, today) || ageOn(d.birthDate, today) > 120) {
    issues.push(issue("BIRTH_DATE_INVALID", "error", "birthDate", "Enter your date of birth."));
  } else if (ageOn(d.birthDate, today) < 18) {
    issues.push(
      issue("PAYEE_IS_MINOR", "review", "birthDate", "A parent or guardian must sign. We will contact you."),
    );
  }
  if (d.usTin) issues.push(...validateUsTin(d.usTin.kind, d.usTin.value).issues);
  if (d.usTin?.kind === "SSN") {
    issues.push(
      issue(
        "SSN_ON_W8",
        "review",
        "usTin",
        "You have a Social Security number. We need to confirm that you are not a U.S. person.",
      ),
    );
  }
  issues.push(...foreignTinIssues(d.foreignTin, d.residence.country, "individual", d.birthDate));
  issues.push(
    ...treatyIssues(
      d.treaty,
      d.residence.country,
      "individual",
      d.usTin !== undefined,
      d.foreignTin.kind === "provided",
    ),
  );
  return finish(d, issues);
}

export function validateW8Bene(input: unknown, today: IsoDate): Outcome<W8Bene> {
  const parsed = w8beneSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid", issues: fromZod(parsed.error) };
  const d = parsed.data;
  const issues = addressIssues(d.residence, d.mailing);
  if (d.countryOfOrganization === "US") {
    issues.push(
      issue("US_ENTITY_ON_W8", "error", "countryOfOrganization", "A company organized in the United States uses Form W-9."),
    );
  } else if (d.countryOfOrganization !== d.residence.country && d.residence.country !== "US") {
    issues.push(
      issue(
        "ORGANIZATION_RESIDENCE_DIFFER",
        "review",
        "residence.country",
        "The company is organized in one country and tax resident in another. We will ask for a document.",
      ),
    );
  }
  issues.push(...chapter4Issues(d.chapter4, today));
  if (d.usTin !== undefined) issues.push(...validateUsTin("EIN", d.usTin).issues);
  issues.push(...foreignTinIssues(d.foreignTin, d.residence.country, "entity"));
  issues.push(
    ...treatyIssues(
      d.treaty,
      d.residence.country,
      "entity",
      d.usTin !== undefined,
      d.foreignTin.kind === "provided",
    ),
  );
  return finish(d, issues);
}

function chapter4Issues(c: W8Bene["chapter4"], today: IsoDate): Issue[] {
  const review = (code: string, message: string): Issue[] => [
    issue(code, "review", "chapter4", message),
  ];
  switch (c.status) {
    case "active-nffe":
      return c.hasPrecedingYear
        ? []
        : review(
            "NFFE_NO_PRECEDING_YEAR",
            "The active business test uses last year's income. Because the company is new, we will confirm the right status with you.",
          );
    case "excepted-start-up":
      return [
        ...(isBefore(today, c.formedOn)
          ? [issue("START_UP_DATE", "error", "chapter4.formedOn", "The formation date cannot be in the future.")]
          : []),
        ...review(
          "START_UP_STATUS",
          "Start-up status is only for a company that is not yet operating and was formed less than 24 months before payment. We will confirm it with you.",
        ),
      ];
    case "passive-nffe": {
      const bad = c.usOwners.some(
        (o) =>
          blocks(validateUsTin("SSN", o.tin).issues) &&
          blocks(validateUsTin("ITIN", o.tin).issues) &&
          blocks(validateUsTin("EIN", o.tin).issues),
      );
      return [
        ...(bad
          ? [issue("US_OWNER_TIN", "error", "chapter4.usOwners", "Enter a valid U.S. tax number for each owner.")]
          : []),
        ...review("PASSIVE_NFFE", "We will confirm the company's ownership before you can be paid."),
      ];
    }
    case "other":
      return review("CHAPTER4_OTHER", "Our tax team will help you choose the right status.");
  }
}

export function validateW9(input: unknown): Outcome<W9> {
  const parsed = w9Schema.safeParse(input);
  if (!parsed.success) return { status: "invalid", issues: fromZod(parsed.error) };
  const d = parsed.data;
  const issues: Issue[] = [...w9Tin(d).issues];
  const add = (code: string, field: string, message: string): number =>
    issues.push(issue(code, "error", field, message));

  if (d.classification === "llc" && !d.llcTaxedAs) {
    add("LLC_CODE_REQUIRED", "llcTaxedAs", "Choose how the LLC is taxed. If it has one owner and made no election, enter the owner's details instead.");
  }
  if (d.classification !== "llc" && d.llcTaxedAs) {
    add("LLC_CODE_NOT_ALLOWED", "llcTaxedAs", "Only an LLC chooses a tax classification here.");
  }
  if (d.classification === "other" && !d.otherDescription) {
    add("OTHER_DESCRIPTION", "otherDescription", "Describe the entity.");
  }
  if (d.classification !== "individual" && d.tin.kind !== "EIN") {
    add("EIN_REQUIRED", "tin", "Enter the EIN of the entity named on line 1.");
  }
  if (d.classification === "individual" && d.exemptPayeeCode) {
    add("EXEMPT_CODE_INDIVIDUAL", "exemptPayeeCode", "Individuals, including sole proprietors, are generally not exempt from backup withholding. Leave this blank.");
  }
  if (d.exemptPayeeCode && d.irsNotifiedUnderreporting) {
    issues.push(
      issue("EXEMPT_AND_NOTIFIED", "review", "exemptPayeeCode", "You said the entity is exempt and also that the IRS notified it. We will check this with you."),
    );
  }
  return finish(d, issues);
}

export function w9Tin(d: Pick<W9, "tin">): TinResult {
  return validateUsTin(d.tin.kind, d.tin.value, "tin");
}
