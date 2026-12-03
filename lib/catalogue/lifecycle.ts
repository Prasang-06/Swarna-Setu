import type { CatalogueInventoryPolicyConfig } from "@/lib/inventory/types";
import { validatePhysicalWeights, type ProductStatus } from "./schemas";

export interface PublicationGateIssue {
  field?: string;
  code: string;
  message: string;
}

export interface ProductPublicationContext {
  title: string | null | undefined;
  categoryId: string | null | undefined;
  grossWeight: number | null | undefined;
  netWeight: number | null | undefined;
  imageCount: number;
  shop: {
    verificationStatus: string;
    sellingStatus: string;
  };
  categoryIsActive?: boolean;
  categoryHasInactiveAncestor?: boolean;
}

/**
 * Evaluates whether a showroom seller can move a listing from `currentStatus` to `nextStatus`
 * under the active platform policy.
 */
export function canSellerTransitionStatus(
  currentStatus: ProductStatus,
  nextStatus: ProductStatus,
  policy: CatalogueInventoryPolicyConfig
): { allowed: boolean; reason?: string } {
  if (currentStatus === nextStatus) {
    return { allowed: true };
  }

  if (nextStatus === "rejected") {
    return {
      allowed: false,
      reason: "Only platform moderation administrators can set a listing to 'rejected'.",
    };
  }

  switch (currentStatus) {
    case "draft": {
      if (nextStatus === "active" && policy.requireModerationBeforePublish) {
        return {
          allowed: false,
          reason:
            "Platform policy requires moderation review before publishing. Submit this listing for review first.",
        };
      }
      return { allowed: true };
    }
    case "pending_review": {
      if (nextStatus === "active" && policy.requireModerationBeforePublish) {
        return {
          allowed: false,
          reason:
            "This listing is awaiting administrator moderation review and cannot be self-published.",
        };
      }
      if (nextStatus === "inactive" && policy.requireModerationBeforePublish) {
        return {
          allowed: false,
          reason:
            "Withdraw this listing to 'draft' or 'archived' while moderation review is pending.",
        };
      }
      return { allowed: true };
    }
    case "rejected": {
      if (nextStatus === "draft" || nextStatus === "pending_review" || nextStatus === "archived") {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason:
          "Rejected listings cannot be published directly. Move back to 'draft' or resubmit to 'pending_review' after addressing moderation notes.",
      };
    }
    case "active": {
      return { allowed: true };
    }
    case "inactive": {
      if (nextStatus === "active" && policy.requireModerationBeforePublish) {
        return {
          allowed: false,
          reason:
            "Platform policy requires moderation approval before re-publishing an inactive listing. Submit for review instead.",
        };
      }
      return { allowed: true };
    }
    case "archived": {
      if (nextStatus === "draft" || nextStatus === "inactive") {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason:
          "Archived listings must first be restored to 'draft' or 'inactive' before review or publication.",
      };
    }
  }
}

/**
 * Evaluates structural and configurable publication gates before a listing enters `active` state.
 */
export function validateProductForPublication(
  ctx: ProductPublicationContext,
  policy: CatalogueInventoryPolicyConfig,
  options: {
    allowExistingInactiveCategory?: boolean;
  } = {}
): { valid: boolean; issues: PublicationGateIssue[] } {
  const issues: PublicationGateIssue[] = [];

  if (ctx.shop.sellingStatus === "suspended" || ctx.shop.verificationStatus === "rejected") {
    issues.push({
      field: "shopId",
      code: "SHOP_SUSPENDED_OR_REJECTED",
      message: "Suspended or rejected showrooms cannot activate product listings.",
    });
  }

  if (!ctx.title || ctx.title.trim().length < 2) {
    issues.push({
      field: "title",
      code: "INVALID_TITLE",
      message: "A valid product title (at least 2 characters) is required before publishing.",
    });
  }

  const weightCheck = validatePhysicalWeights(ctx.grossWeight, ctx.netWeight);
  if (!weightCheck.valid) {
    issues.push({
      field: "netWeight",
      code: "INVALID_WEIGHT_RELATION",
      message: weightCheck.message || "Net weight cannot exceed gross weight.",
    });
  }

  if (policy.requireCategoryForPublish && !ctx.categoryId) {
    issues.push({
      field: "categoryId",
      code: "CATEGORY_REQUIRED_FOR_PUBLISH",
      message: "Active platform policy requires assigning a jewellery category before publishing.",
    });
  }

  if (
    ctx.categoryId &&
    !options.allowExistingInactiveCategory &&
    (ctx.categoryIsActive === false || ctx.categoryHasInactiveAncestor === true)
  ) {
    issues.push({
      field: "categoryId",
      code: "INACTIVE_CATEGORY",
      message: "Cannot publish a listing assigned to an inactive category or parent category.",
    });
  }

  if (policy.requireImageForPublish && ctx.imageCount < 1) {
    issues.push({
      field: "images",
      code: "IMAGE_REQUIRED_FOR_PUBLISH",
      message: "Active platform policy requires at least one product image before publishing.",
    });
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

/**
 * Computes consistent lifecycle timestamp columns & statusReason when transitioning state.
 */
export function buildLifecycleTimestampUpdate(params: {
  nextStatus: ProductStatus;
  previousStatus: ProductStatus;
  actorId: string;
  reason?: string | null;
  existing?: {
    publishedAt: Date | null;
    inactiveAt: Date | null;
    archivedAt: Date | null;
    submittedForReviewAt: Date | null;
    rejectedAt: Date | null;
    statusReason: string | null;
  };
}): {
  publishedAt: Date | null;
  inactiveAt: Date | null;
  archivedAt: Date | null;
  submittedForReviewAt: Date | null;
  rejectedAt: Date | null;
  statusReason: string | null;
  updatedBy: string;
} {
  const now = new Date();
  const cleanReason =
    params.reason !== undefined && params.reason !== null && params.reason.trim().length > 0
      ? params.reason.trim().slice(0, 500)
      : null;

  const base = {
    publishedAt: params.existing?.publishedAt ?? null,
    inactiveAt: params.existing?.inactiveAt ?? null,
    archivedAt: params.existing?.archivedAt ?? null,
    submittedForReviewAt: params.existing?.submittedForReviewAt ?? null,
    rejectedAt: params.existing?.rejectedAt ?? null,
    statusReason: params.existing?.statusReason ?? null,
    updatedBy: params.actorId,
  };

  if (params.nextStatus === "active") {
    return {
      ...base,
      publishedAt: now,
      inactiveAt: null,
      archivedAt: null,
      rejectedAt: null,
      statusReason: cleanReason,
    };
  }

  if (params.nextStatus === "pending_review") {
    return {
      ...base,
      submittedForReviewAt: now,
      archivedAt: null,
      rejectedAt: null,
      statusReason: cleanReason,
    };
  }

  if (params.nextStatus === "rejected") {
    return {
      ...base,
      rejectedAt: now,
      archivedAt: null,
      statusReason: cleanReason,
    };
  }

  if (params.nextStatus === "inactive") {
    return {
      ...base,
      inactiveAt: now,
      archivedAt: null,
      statusReason: cleanReason ?? (params.previousStatus === "archived" ? null : base.statusReason),
    };
  }

  if (params.nextStatus === "archived") {
    return {
      ...base,
      archivedAt: now,
      statusReason: cleanReason,
    };
  }

  // draft
  return {
    ...base,
    archivedAt: null,
    inactiveAt: null,
    statusReason: cleanReason ?? (params.previousStatus === "rejected" ? base.statusReason : null),
  };
}

