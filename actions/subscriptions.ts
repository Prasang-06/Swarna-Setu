"use server";

import "server-only";
import { db } from "@/lib/db";
import {
  assertAuthenticatedUser,
  assertShopMember,
  assertShopOwner,
} from "@/lib/auth/action-auth";
import {
  assertPlatformPermission,
  buildFounderAuditAttribution,
  sanitizeAuditMetadata,
} from "@/lib/admin/permissions";
import {
  CreatePlanSchema,
  UpdatePlanSchema,
  SubscribePlanSchema,
  CancelSubscriptionSchema,
  SubmitManualSettlementSchema,
  ReviewManualSettlementSchema,
  AdminSubscriptionAdjustmentSchema,
  AdminStatusOverrideSchema,
} from "@/lib/subscriptions/schemas";
import {
  listAvailablePlans,
  listAllPlansForAdmin,
  createSubscriptionPlan,
  updateSubscriptionPlan,
  getShopCurrentSubscription,
  requestShopSubscription,
  cancelShopSubscription,
  submitManualSettlementProof,
  reviewManualSettlement,
  applyAdminAdjustment,
  adminOverrideSubscriptionStatus,
  getShopInvoices,
  getShopPayments,
  getShopSubscriptionHistory,
  listAllSubscriptionsForAdmin,
  listPendingSettlementsForAdmin,
  processSubscriptionRenewals,
} from "@/lib/subscriptions/service";
import { getShopEntitlementUsage } from "@/lib/subscriptions/entitlements";
import {
  ActionResponse,
  errorResponse,
  successResponse,
} from "@/lib/types/action-response";
import { AppError, ForbiddenError } from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import type {
  SerializedSubscriptionPlan,
  SerializedShopSubscription,
  SerializedSubscriptionInvoice,
  SerializedSubscriptionPayment,
  SerializedSubscriptionHistory,
  SerializedSubscriptionAdjustment,
  ShopEntitlementUsage,
} from "@/lib/subscriptions/types";

// =============================================================================
// SELLER / JEWELLER ACTIONS
// =============================================================================

export interface ShopSubscriptionWorkspaceData {
  subscription: SerializedShopSubscription | null;
  plans: SerializedSubscriptionPlan[];
  entitlements: ShopEntitlementUsage;
  invoices: SerializedSubscriptionInvoice[];
  payments: SerializedSubscriptionPayment[];
  history: SerializedSubscriptionHistory[];
}

/**
 * Loads the complete subscription workspace for an authenticated showroom member.
 */
export async function getShopSubscriptionWorkspaceAction(
  shopId: string
): Promise<ActionResponse<ShopSubscriptionWorkspaceData>> {
  try {
    await assertShopMember(shopId);

    const [subscription, plans, entitlements, invoices, payments, history] =
      await Promise.all([
        getShopCurrentSubscription(shopId),
        listAvailablePlans(),
        getShopEntitlementUsage(shopId),
        getShopInvoices(shopId),
        getShopPayments(shopId),
        getShopSubscriptionHistory(shopId),
      ]);

    return successResponse({
      subscription,
      plans,
      entitlements,
      invoices,
      payments,
      history,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Subscribes to or switches a subscription plan for a showroom.
 * Restricted to verified showroom owners to protect financial commitments.
 */
export async function requestShopSubscriptionAction(
  input: unknown
): Promise<
  ActionResponse<{
    subscription: SerializedShopSubscription;
    invoice: SerializedSubscriptionInvoice;
  }>
> {
  try {
    const parsed = SubscribePlanSchema.parse(input);
    const session = await assertShopOwner(parsed.shopId);

    const result = await requestShopSubscription(
      parsed.shopId,
      parsed.planId,
      parsed.billingInterval,
      session.user.id
    );

    return successResponse(result);
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Requests cancellation of the current subscription.
 * Restricted to verified showroom owners.
 */
export async function cancelShopSubscriptionAction(
  input: unknown
): Promise<ActionResponse<SerializedShopSubscription>> {
  try {
    const parsed = CancelSubscriptionSchema.parse(input);
    const session = await assertShopOwner(parsed.shopId);

    const result = await cancelShopSubscription(
      parsed.shopId,
      parsed.reason,
      parsed.cancelAtPeriodEnd,
      session.user.id
    );

    return successResponse(result);
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Submits manual payment settlement reference / proof for a subscription invoice.
 */
export async function submitManualSettlementAction(
  input: unknown
): Promise<ActionResponse<SerializedSubscriptionPayment>> {
  try {
    const parsed = SubmitManualSettlementSchema.parse(input);
    const session = await assertShopMember(parsed.shopId);
    const activeMembership = session.shopMemberships.find(
      (m) => m.shopId === parsed.shopId && m.status === "active"
    );
    if (
      !activeMembership ||
      (activeMembership.role !== "owner" && activeMembership.role !== "manager")
    ) {
      throw new ForbiddenError(
        "Only showroom owners or managers can submit subscription settlement proofs."
      );
    }

    const result = await submitManualSettlementProof(
      parsed.shopId,
      parsed.invoiceId,
      {
        amount: parsed.amount,
        settlementType: parsed.settlementType as any,
        manualReference: parsed.manualReference,
        manualNotes: parsed.manualNotes,
      },
      session.user.id
    );

    return successResponse(result);
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

// =============================================================================
// PLATFORM ADMIN ACTIONS
// =============================================================================

export interface AdminSubscriptionWorkspaceData {
  plans: SerializedSubscriptionPlan[];
  subscriptions: SerializedShopSubscription[];
  pendingSettlements: (SerializedSubscriptionPayment & { shopName?: string })[];
}

/**
 * Loads administrative subscription overview.
 * Requires `subscriptions.read` permission.
 */
export async function getAdminSubscriptionWorkspaceAction(): Promise<
  ActionResponse<AdminSubscriptionWorkspaceData>
> {
  try {
    await assertPlatformPermission("subscriptions.read");

    const [plans, subscriptions, pendingSettlements] = await Promise.all([
      listAllPlansForAdmin(),
      listAllSubscriptionsForAdmin(),
      listPendingSettlementsForAdmin(),
    ]);

    return successResponse({
      plans,
      subscriptions,
      pendingSettlements,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Creates a new subscription plan.
 * Requires `subscriptions.manage` permission.
 */
export async function createSubscriptionPlanAction(
  input: unknown
): Promise<ActionResponse<SerializedSubscriptionPlan>> {
  try {
    const adminCtx = await assertPlatformPermission("subscriptions.manage");
    const parsed = CreatePlanSchema.parse(input);

    const plan = await createSubscriptionPlan(
      {
        code: parsed.code,
        name: parsed.name,
        description: parsed.description,
        billingInterval: parsed.billingInterval,
        currency: parsed.currency,
        price: parsed.price,
        introductoryPrice: parsed.introductoryPrice,
        trialPeriodDays: parsed.trialPeriodDays,
        gracePeriodDays: parsed.gracePeriodDays,
        status: parsed.status,
        isPublic: parsed.isPublic,
        entitlements: parsed.entitlements,
        metadata: parsed.metadata,
      },
      adminCtx.session.user.id
    );

    return successResponse(plan);
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Updates an existing subscription plan.
 * Requires `subscriptions.manage` permission.
 */
export async function updateSubscriptionPlanAction(
  planId: string,
  input: unknown
): Promise<ActionResponse<SerializedSubscriptionPlan>> {
  try {
    const adminCtx = await assertPlatformPermission("subscriptions.manage");
    const parsed = UpdatePlanSchema.parse(input);

    const plan = await updateSubscriptionPlan(
      planId,
      {
        name: parsed.name,
        description: parsed.description,
        price: parsed.price,
        introductoryPrice: parsed.introductoryPrice,
        trialPeriodDays: parsed.trialPeriodDays,
        gracePeriodDays: parsed.gracePeriodDays,
        status: parsed.status,
        isPublic: parsed.isPublic,
        entitlements: parsed.entitlements,
        metadata: parsed.metadata,
      },
      adminCtx.session.user.id
    );

    return successResponse(plan);
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Reviews a submitted manual settlement proof (confirm or reject).
 * Requires `billing.manage` permission.
 */
export async function reviewManualSettlementAction(
  input: unknown
): Promise<
  ActionResponse<{
    payment: SerializedSubscriptionPayment;
    subscription: SerializedShopSubscription;
  }>
> {
  try {
    const adminCtx = await assertPlatformPermission(["billing.manage", "department.finance.manage"], {
      requireSensitiveAuth: true,
      actionLabel: "Manual Settlement Verification",
    });
    const parsed = ReviewManualSettlementSchema.parse(input);

    const result = await reviewManualSettlement(
      parsed.paymentId,
      parsed.decision,
      parsed.notes,
      adminCtx.session.user.id
    );

    await db.auditLog.create({
      data: {
        actorId: adminCtx.session.user.id,
        actorRole: adminCtx.primaryRole,
        shopId: result.payment.shopId,
        action: "admin.settlement.reviewed",
        entityType: "subscription_payment",
        entityId: result.payment.id,
        reason: `Settlement ${parsed.decision} (${result.payment.paymentReference}): ${parsed.notes || "Verified"}`,
        afterState: sanitizeAuditMetadata(
          buildFounderAuditAttribution(adminCtx.session, {
            decision: parsed.decision,
            paymentStatus: result.payment.status,
            amount: result.payment.amount,
          })
        ),
      },
    });

    return successResponse(result);
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Applies an authorized administrative adjustment (e.g. grace period extension, fee waiver).
 * Requires `billing.manage` permission.
 */
export async function applyAdminAdjustmentAction(
  input: unknown
): Promise<ActionResponse<SerializedSubscriptionAdjustment>> {
  try {
    const adminCtx = await assertPlatformPermission(["billing.manage", "department.finance.manage"], {
      requireSensitiveAuth: true,
      actionLabel: "Subscription Adjustment",
    });
    const parsed = AdminSubscriptionAdjustmentSchema.parse(input);

    const result = await applyAdminAdjustment(
      parsed.shopId,
      parsed.subscriptionId,
      {
        adjustmentType: parsed.adjustmentType,
        reason: parsed.reason,
        details: parsed.details,
      },
      adminCtx.session.user.id
    );

    await db.auditLog.create({
      data: {
        actorId: adminCtx.session.user.id,
        actorRole: adminCtx.primaryRole,
        shopId: parsed.shopId,
        action: "admin.subscription.adjustment",
        entityType: "subscription_adjustment",
        entityId: result.id,
        reason: `${parsed.adjustmentType}: ${parsed.reason}`,
        afterState: sanitizeAuditMetadata(
          buildFounderAuditAttribution(adminCtx.session, {
            subscriptionId: parsed.subscriptionId,
            adjustmentType: parsed.adjustmentType,
          })
        ),
      },
    });

    return successResponse(result);
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Overrides a shop's subscription status administratively.
 * Requires `subscriptions.manage` permission.
 */
export async function adminOverrideSubscriptionStatusAction(
  input: unknown
): Promise<ActionResponse<SerializedShopSubscription>> {
  try {
    const adminCtx = await assertPlatformPermission(
      ["subscriptions.manage", "department.finance.manage"],
      {
        requireSensitiveAuth: true,
        actionLabel: "Subscription Status Override",
      }
    );
    const parsed = AdminStatusOverrideSchema.parse(input);

    const result = await adminOverrideSubscriptionStatus(
      parsed.shopId,
      parsed.subscriptionId,
      parsed.targetStatus,
      parsed.reason,
      adminCtx.session.user.id
    );

    return successResponse(result);
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Triggers background subscription renewal, grace period, and suspension checks.
 * Requires `subscriptions.manage` permission.
 */
export async function triggerSubscriptionRenewalJobAction(): Promise<
  ActionResponse<{
    processedCount: number;
    pastDueCount: number;
    gracePeriodCount: number;
    suspendedCount: number;
  }>
> {
  try {
    await assertPlatformPermission("subscriptions.manage");
    const result = await processSubscriptionRenewals();
    return successResponse(result);
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    const mapped = mapDatabaseError(err);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

