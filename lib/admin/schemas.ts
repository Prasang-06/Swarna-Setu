import { z } from "zod";

export const UUID_SCHEMA = z.string().uuid("A valid UUID identifier is required.");

export const SHOWROOM_GOVERNANCE_DECISIONS = [
  "approve",
  "reject",
  "request_info",
  "restrict",
  "suspend",
  "reinstate",
] as const;

export type ShowroomGovernanceDecision = (typeof SHOWROOM_GOVERNANCE_DECISIONS)[number];

export const showroomGovernanceInputSchema = z.object({
  shopId: UUID_SCHEMA,
  decision: z.enum(SHOWROOM_GOVERNANCE_DECISIONS),
  reason: z
    .string()
    .trim()
    .min(5, "A clear administrative reason (minimum 5 characters) is required.")
    .max(1000, "Administrative reason cannot exceed 1000 characters."),
  expectedUpdatedAt: z.string().datetime().optional(),
  allowWithoutPhysicalBranch: z.boolean().optional(),
});

export interface ShowroomTransitionOutcome {
  valid: boolean;
  error?: string;
  nextVerificationStatus?: "under_review" | "verified" | "rejected" | "suspended";
  nextSellingStatus?: "active" | "pending" | "restricted" | "suspended";
  nextApplicationState?: "under_review" | "verified" | "rejected" | "suspended";
  auditAction?: string;
}

/**
 * Validates showroom governance state transitions server-side.
 * Enforces structured lifecycle transitions rather than arbitrary jumps.
 */
export function resolveShowroomGovernanceTransition(
  currentVerification: string,
  currentSelling: string,
  decision: ShowroomGovernanceDecision
): ShowroomTransitionOutcome {
  switch (decision) {
    case "approve": {
      if (currentVerification === "suspended") {
        return {
          valid: false,
          error: "Suspended showrooms must be reinstated via 'reinstate', not directly approved.",
        };
      }
      if (currentVerification === "verified" && currentSelling === "active") {
        return {
          valid: false,
          error: "Showroom is already verified and active.",
        };
      }
      return {
        valid: true,
        nextVerificationStatus: "verified",
        nextSellingStatus: "active",
        nextApplicationState: "verified",
        auditAction: "shop.verification.approved",
      };
    }

    case "reject": {
      if (currentVerification === "verified") {
        return {
          valid: false,
          error: "Already verified showrooms cannot be rejected; use 'restrict' or 'suspend' instead.",
        };
      }
      if (currentVerification === "suspended") {
        return {
          valid: false,
          error: "Suspended showrooms cannot transition to rejected.",
        };
      }
      return {
        valid: true,
        nextVerificationStatus: "rejected",
        nextSellingStatus: "suspended",
        nextApplicationState: "rejected",
        auditAction: "shop.verification.rejected",
      };
    }

    case "request_info": {
      if (currentVerification === "verified" || currentVerification === "suspended") {
        return {
          valid: false,
          error: "Additional information can only be requested for pending, submitted, under-review, or rejected onboarding applications.",
        };
      }
      return {
        valid: true,
        nextVerificationStatus: "under_review",
        nextSellingStatus: "pending",
        nextApplicationState: "under_review",
        auditAction: "shop.verification.info_requested",
      };
    }

    case "restrict": {
      if (currentVerification !== "verified") {
        return {
          valid: false,
          error: "Only verified showrooms can be placed into restricted selling mode.",
        };
      }
      if (currentSelling === "restricted") {
        return {
          valid: false,
          error: "Showroom selling status is already restricted.",
        };
      }
      return {
        valid: true,
        nextVerificationStatus: "verified",
        nextSellingStatus: "restricted",
        nextApplicationState: "verified",
        auditAction: "shop.governance.restricted",
      };
    }

    case "suspend": {
      if (currentVerification === "suspended" && currentSelling === "suspended") {
        return {
          valid: false,
          error: "Showroom is already suspended.",
        };
      }
      return {
        valid: true,
        nextVerificationStatus: "suspended",
        nextSellingStatus: "suspended",
        nextApplicationState: "suspended",
        auditAction: "shop.governance.suspended",
      };
    }

    case "reinstate": {
      if (
        currentVerification !== "suspended" &&
        currentSelling !== "restricted" &&
        currentSelling !== "suspended"
      ) {
        return {
          valid: false,
          error: "Only suspended or restricted showrooms can be reinstated.",
        };
      }
      if (currentVerification === "rejected") {
        return {
          valid: false,
          error: "Rejected onboarding applications must go through approval review rather than reinstatement.",
        };
      }
      return {
        valid: true,
        nextVerificationStatus: "verified",
        nextSellingStatus: "active",
        nextApplicationState: "verified",
        auditAction: "shop.governance.reinstated",
      };
    }
  }
}

export const PRODUCT_MODERATION_DECISIONS = [
  "approve",
  "reject",
  "request_corrections",
  "deactivate",
  "archive",
] as const;

export type ProductModerationDecision = (typeof PRODUCT_MODERATION_DECISIONS)[number];

export const productModerationInputSchema = z.object({
  productId: UUID_SCHEMA,
  decision: z.enum(PRODUCT_MODERATION_DECISIONS),
  reason: z.string().trim().max(1000).optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
});

export const accountStatusGovernanceSchema = z.object({
  targetUserId: UUID_SCHEMA,
  nextStatus: z.enum(["active", "suspended"]),
  reason: z
    .string()
    .trim()
    .min(5, "A clear administrative reason (minimum 5 characters) is required.")
    .max(1000),
  expectedUpdatedAt: z.string().datetime().optional(),
});

export const adminContentModerationSchema = z.discriminatedUnion("entityType", [
  z.object({
    entityType: z.literal("product"),
    entityId: UUID_SCHEMA,
    field: z.enum(["title", "description", "remove_image"]),
    updatedValue: z.string().trim().max(5000).optional(),
    imageId: UUID_SCHEMA.optional(),
    reason: z
      .string()
      .trim()
      .min(5, "A clear content moderation reason (minimum 5 characters) is required.")
      .max(1000),
    expectedUpdatedAt: z.string().datetime().optional(),
  }),
  z.object({
    entityType: z.literal("shop"),
    entityId: UUID_SCHEMA,
    field: z.enum(["displayName", "description", "clear_logo", "clear_banner"]),
    updatedValue: z.string().trim().max(5000).optional(),
    reason: z
      .string()
      .trim()
      .min(5, "A clear content moderation reason (minimum 5 characters) is required.")
      .max(1000),
    expectedUpdatedAt: z.string().datetime().optional(),
  }),
]);

export type AdminContentModerationInput = z.infer<typeof adminContentModerationSchema>;

export const assignEngagementReportSchema = z.object({
  reportId: UUID_SCHEMA,
  assignedAdminId: UUID_SCHEMA.nullable(),
  reason: z.string().trim().max(500).optional(),
});

export const updatePortalMaintenanceSchema = z.object({
  portalCode: z.enum(["customer", "jeweller", "admin"]),
  isMaintenance: z.boolean(),
  message: z.string().trim().max(500).nullable().optional(),
  reason: z
    .string()
    .trim()
    .min(5, "A clear operational reason (minimum 5 characters) is required.")
    .max(1000),
});

export const ALLOWED_ADMIN_SETTING_KEYS = [
  "platform.info",
  "catalogue.inventory_policy",
  "onboarding.kyc_policy",
  "homepage.merchandising",
] as const;

export const updateAdminSettingSchema = z.object({
  key: z.enum(ALLOWED_ADMIN_SETTING_KEYS),
  value: z.record(z.unknown()),
  reason: z
    .string()
    .trim()
    .min(5, "A clear administrative reason (minimum 5 characters) is required.")
    .max(1000),
});

