import { ValidationError } from "@/lib/errors/app-error";

export const ENQUIRY_STATUSES = [
  "pending",
  "in_review",
  "responded",
  "quoted",
  "closed",
] as const;
export type EnquiryWorkflowStatus = (typeof ENQUIRY_STATUSES)[number];

export const CUSTOM_REQUEST_STATUSES = [
  "submitted",
  "under_review",
  "quotation_sent",
  "revision_requested",
  "accepted",
  "declined",
  "completed",
  "cancelled",
] as const;
export type CustomRequestWorkflowStatus = (typeof CUSTOM_REQUEST_STATUSES)[number];

export const QUOTATION_WORKFLOW_STATUSES = [
  "draft",
  "issued",
  "revised",
  "superseded",
  "accepted",
  "declined",
  "expired",
  "withdrawn",
  "cancelled",
  "revision_requested",
] as const;
export type QuotationWorkflowStatus = (typeof QUOTATION_WORKFLOW_STATUSES)[number];

export const ENQUIRY_TRANSITIONS: Record<EnquiryWorkflowStatus, ReadonlySet<EnquiryWorkflowStatus>> = {
  pending: new Set(["in_review", "responded", "quoted", "closed"]),
  in_review: new Set(["in_review", "responded", "quoted", "closed"]),
  responded: new Set(["in_review", "responded", "quoted", "closed"]),
  quoted: new Set(["in_review", "responded", "quoted", "closed"]),
  closed: new Set(),
};

export const CUSTOM_REQUEST_TRANSITIONS: Record<
  CustomRequestWorkflowStatus,
  ReadonlySet<CustomRequestWorkflowStatus>
> = {
  submitted: new Set(["submitted", "under_review", "quotation_sent", "declined", "cancelled"]),
  under_review: new Set(["under_review", "quotation_sent", "declined", "cancelled"]),
  quotation_sent: new Set([
    "quotation_sent",
    "revision_requested",
    "accepted",
    "declined",
    "cancelled",
  ]),
  revision_requested: new Set(["under_review", "quotation_sent", "declined", "cancelled"]),
  accepted: new Set(["completed"]),
  declined: new Set(),
  completed: new Set(),
  cancelled: new Set(),
};

export const QUOTATION_TRANSITIONS: Record<
  QuotationWorkflowStatus,
  ReadonlySet<QuotationWorkflowStatus>
> = {
  draft: new Set(["draft", "issued", "withdrawn", "cancelled"]),
  issued: new Set([
    "accepted",
    "declined",
    "revision_requested",
    "withdrawn",
    "superseded",
    "expired",
    "cancelled",
  ]),
  revision_requested: new Set([
    "superseded",
    "revised",
    "withdrawn",
    "declined",
    "cancelled",
  ]),
  revised: new Set(),
  superseded: new Set(),
  accepted: new Set(),
  declined: new Set(),
  expired: new Set(["superseded", "withdrawn"]),
  withdrawn: new Set(),
  cancelled: new Set(),
};

export function assertValidEnquiryTransition(
  fromStatus: string,
  toStatus: EnquiryWorkflowStatus
): void {
  const from = fromStatus as EnquiryWorkflowStatus;
  const allowed = ENQUIRY_TRANSITIONS[from];
  if (!allowed || !allowed.has(toStatus)) {
    throw new ValidationError(
      `Invalid enquiry status transition from '${fromStatus}' to '${toStatus}'.`
    );
  }
}

export function assertValidCustomRequestTransition(
  fromStatus: string,
  toStatus: CustomRequestWorkflowStatus
): void {
  const from = fromStatus as CustomRequestWorkflowStatus;
  const allowed = CUSTOM_REQUEST_TRANSITIONS[from];
  if (!allowed || !allowed.has(toStatus)) {
    throw new ValidationError(
      `Invalid custom jewellery request transition from '${fromStatus}' to '${toStatus}'.`
    );
  }
}

export function assertValidQuotationTransition(
  fromStatus: string,
  toStatus: QuotationWorkflowStatus
): void {
  const from = fromStatus as QuotationWorkflowStatus;
  const allowed = QUOTATION_TRANSITIONS[from];
  if (!allowed || !allowed.has(toStatus)) {
    throw new ValidationError(
      `Invalid quotation transition from '${fromStatus}' to '${toStatus}'.`
    );
  }
}

export function isEnquiryUnansweredStatus(status: string): boolean {
  return status === "pending" || status === "in_review";
}

export function resolveQuotationLifecycleState(
  status: string,
  validUntil: Date,
  now: Date = new Date()
): {
  effectiveStatus: QuotationWorkflowStatus;
  isExpired: boolean;
  canCustomerRespond: boolean;
  canSellerRevise: boolean;
  canSellerWithdraw: boolean;
} {
  const isExpiredByTime = now.getTime() > validUntil.getTime();
  const isExpired = status === "expired" || (status === "issued" && isExpiredByTime);
  const effectiveStatus: QuotationWorkflowStatus =
    status === "issued" && isExpiredByTime
      ? "expired"
      : (status as QuotationWorkflowStatus);

  return {
    effectiveStatus,
    isExpired,
    canCustomerRespond: status === "issued" && !isExpiredByTime,
    canSellerRevise:
      status === "draft" ||
      status === "issued" ||
      status === "revision_requested" ||
      status === "expired",
    canSellerWithdraw:
      status === "draft" || status === "issued" || status === "revision_requested",
  };
}

