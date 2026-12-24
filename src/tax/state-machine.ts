export type TaxProfileState =
  | "NOT_STARTED"
  | "COLLECTING"
  | "AWAITING_SIGNATURE"
  | "IN_REVIEW"
  | "ACTION_REQUIRED"
  | "VALID"
  | "CHANGE_REPORTED"
  | "INVALID";

export type TaxProfileEvent =
  | "START"
  | "FORM_READY"
  | "EDIT"
  | "SIGNED_CLEAN"
  | "SIGNED_NEEDS_REVIEW"
  | "ROUTED_TO_MANUAL"
  | "REVIEW_APPROVED"
  | "REVIEW_NEEDS_INFO"
  | "REVIEW_REJECTED"
  | "INFO_PROVIDED"
  | "CHANGE_IN_CIRCUMSTANCES"
  | "REPLACEMENT_OVERDUE"
  | "EXPIRED"
  | "FOUND_UNRELIABLE";

const TRANSITIONS: Readonly<
  Record<TaxProfileState, Readonly<Partial<Record<TaxProfileEvent, TaxProfileState>>>>
> = {
  NOT_STARTED: { START: "COLLECTING" },
  COLLECTING: { FORM_READY: "AWAITING_SIGNATURE", ROUTED_TO_MANUAL: "IN_REVIEW" },
  AWAITING_SIGNATURE: {
    EDIT: "COLLECTING",
    SIGNED_CLEAN: "VALID",
    SIGNED_NEEDS_REVIEW: "IN_REVIEW",
  },
  IN_REVIEW: {
    REVIEW_APPROVED: "VALID",
    REVIEW_NEEDS_INFO: "ACTION_REQUIRED",
    REVIEW_REJECTED: "INVALID",
  },
  ACTION_REQUIRED: {
    INFO_PROVIDED: "IN_REVIEW",
    // A changed form must be signed again, so it goes back to the start of collection.
    EDIT: "COLLECTING",
    REVIEW_REJECTED: "INVALID",
  },
  VALID: {
    CHANGE_IN_CIRCUMSTANCES: "CHANGE_REPORTED",
    EXPIRED: "INVALID",
    FOUND_UNRELIABLE: "INVALID",
  },
  CHANGE_REPORTED: { REPLACEMENT_OVERDUE: "INVALID", EXPIRED: "INVALID", FOUND_UNRELIABLE: "INVALID" },
  INVALID: { START: "COLLECTING" },
};

/**
 * A profile describes one form version. A renewal is a new profile in
 * COLLECTING that supersedes the old one when it becomes VALID, so an existing
 * valid form keeps working while the vendor renews.
 */
export function transition(state: TaxProfileState, event: TaxProfileEvent): TaxProfileState {
  const next = TRANSITIONS[state][event];
  if (!next) throw new Error(`Event ${event} is not allowed in state ${state}`);
  return next;
}

export type PayoutGate = "OPEN" | "PAUSED";

/** Payouts run only on a form Mochi may rely on. A reported change pauses them at once. */
export function payoutGate(state: TaxProfileState): PayoutGate {
  return state === "VALID" ? "OPEN" : "PAUSED";
}
