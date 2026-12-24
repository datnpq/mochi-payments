import type { ManualForm, SelfServeForm } from "./types.ts";

/** Answers from the "Who are you" screens. `unsure` is always a valid answer. */
export type YesNo = "yes" | "no" | "unsure";

export interface IndividualAnswers {
  payee: "individual";
  usCitizen: YesNo;
  usGreenCard: YesNo;
  /** Meets the substantial presence test, or elected to be a U.S. resident. */
  usTaxResident: YesNo;
  /** Sells for itself, not as nominee or agent for somebody else. */
  isBeneficialOwner: YesNo;
  /** Income is effectively connected with a U.S. trade or business. */
  usTradeOrBusiness: YesNo;
  /** Personally performs services for this income while in the U.S. */
  servicesPerformedInUs: YesNo;
}

/** Classification for U.S. federal tax purposes, not the local-law name. */
export type EntityClassification =
  | "corporation"
  | "partnership"
  | "disregarded"
  | "simple-or-grantor-trust"
  | "complex-trust-or-estate"
  | "government-or-exempt"
  | "unsure";

export type OwnerOfDisregarded =
  | "us-person"
  | "foreign-individual"
  | "foreign-corporation"
  | "other-or-unsure";

export interface EntityAnswers {
  payee: "entity";
  organizedInUs: YesNo;
  classification: EntityClassification;
  /** Required when classification is `disregarded`. */
  owner?: OwnerOfDisregarded;
  isBeneficialOwner: YesNo;
  usTradeOrBusiness: YesNo;
  isFinancialInstitution: YesNo;
  /** A fiscally transparent entity claiming a treaty rate in its own name. */
  hybridTreatyClaim: YesNo;
}

export type SelectionAnswers = IndividualAnswers | EntityAnswers;

export type FormDecision =
  | {
      route: "self-serve";
      form: SelfServeForm;
      /** Whose name goes on line 1. */
      line1: "payee" | "owner";
      reason: string;
    }
  | { route: "manual"; likelyForm: ManualForm | null; reason: string };

const manual = (likelyForm: ManualForm | null, reason: string): FormDecision => ({
  route: "manual",
  likelyForm,
  reason,
});
const serve = (
  form: SelfServeForm,
  reason: string,
  line1: "payee" | "owner" = "payee",
): FormDecision => ({ route: "self-serve", form, line1, reason });

export function selectForm(a: SelectionAnswers): FormDecision {
  return a.payee === "individual" ? selectIndividual(a) : selectEntity(a);
}

function selectIndividual(a: IndividualAnswers): FormDecision {
  // U.S. status is tested first: a U.S. citizen files a W-9 wherever they live.
  const us = [a.usCitizen, a.usGreenCard, a.usTaxResident];
  if (us.includes("yes")) return serve("W-9", "us-person");
  if (us.includes("unsure")) return manual(null, "us-status-unclear");
  if (a.isBeneficialOwner !== "yes") {
    return manual(a.isBeneficialOwner === "no" ? "W-8IMY" : null, "not-beneficial-owner");
  }
  if (a.usTradeOrBusiness !== "no") {
    return manual(a.usTradeOrBusiness === "yes" ? "W-8ECI" : null, "us-trade-or-business");
  }
  if (a.servicesPerformedInUs !== "no") {
    return manual(a.servicesPerformedInUs === "yes" ? "8233" : null, "services-in-us");
  }
  return serve("W-8BEN", "foreign-individual");
}

function selectEntity(a: EntityAnswers): FormDecision {
  // A disregarded entity is invisible: its owner's status decides.
  if (a.classification === "disregarded") {
    if (a.hybridTreatyClaim !== "no") return manual(null, "hybrid-treaty-claim");
    if (a.owner === "us-person") return serve("W-9", "disregarded-us-owner", "owner");
    if (a.owner !== "foreign-individual" && a.owner !== "foreign-corporation") {
      return manual(null, "disregarded-owner-unclear");
    }
    const problem = foreignEntityProblem(a);
    if (problem) return problem;
    return a.owner === "foreign-individual"
      ? serve("W-8BEN", "disregarded-foreign-individual", "owner")
      : serve("W-8BEN-E", "disregarded-foreign-corporation", "owner");
  }
  if (a.organizedInUs === "yes") return serve("W-9", "us-entity");
  if (a.organizedInUs === "unsure") return manual(null, "us-status-unclear");
  if (a.classification === "unsure") return manual(null, "classification-unclear");
  if (a.classification === "government-or-exempt") return manual("W-8EXP", "government-or-exempt");
  if (a.classification === "partnership" || a.classification === "simple-or-grantor-trust") {
    return a.hybridTreatyClaim === "no"
      ? manual("W-8IMY", "flow-through")
      : manual(null, "hybrid-treaty-claim");
  }
  if (a.classification === "complex-trust-or-estate") return manual(null, "trust-or-estate");
  const problem = foreignEntityProblem(a);
  if (problem) return problem;
  return serve("W-8BEN-E", "foreign-corporation");
}

function foreignEntityProblem(a: EntityAnswers): FormDecision | null {
  if (a.isBeneficialOwner !== "yes") {
    return manual(a.isBeneficialOwner === "no" ? "W-8IMY" : null, "not-beneficial-owner");
  }
  if (a.usTradeOrBusiness !== "no") {
    return manual(a.usTradeOrBusiness === "yes" ? "W-8ECI" : null, "us-trade-or-business");
  }
  if (a.isFinancialInstitution !== "no") return manual(null, "financial-institution");
  return null;
}

export type LocalLegalForm =
  | "vn-llc"
  | "vn-jsc"
  | "vn-private-enterprise"
  | "vn-household-business"
  | "vn-partnership";

/**
 * Default classification of common Vietnamese forms under Treas. Reg.
 * 301.7701-3(b)(2), assuming no Form 8832 election. Shown as a suggestion that
 * the vendor confirms; it never sets the answer silently.
 */
export function suggestVietnamClassification(form: LocalLegalForm): {
  payee: "individual" | "entity";
  classification: EntityClassification | null;
  why: string;
} {
  switch (form) {
    case "vn-llc":
    case "vn-jsc":
      return {
        payee: "entity",
        classification: "corporation",
        why: "All members have limited liability, so the default is an association taxed as a corporation.",
      };
    case "vn-private-enterprise":
      return {
        payee: "entity",
        classification: "disregarded",
        why: "One owner with unlimited liability, so the default is a disregarded entity.",
      };
    case "vn-household-business":
      return {
        payee: "individual",
        classification: null,
        why: "Usually not separate from the individual owner. If several household members own it, use manual review.",
      };
    case "vn-partnership":
      return {
        payee: "entity",
        classification: "partnership",
        why: "General partners have unlimited liability, so the default is a partnership.",
      };
  }
}
