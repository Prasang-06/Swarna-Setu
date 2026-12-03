// =============================================================================
// AURIVON — MODULE 11: SUBSCRIPTIONS & MONETISATION ARCHITECTURE
// Core Subscription Service & Orchestration Layer
// =============================================================================

import "server-only";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  ValidationError,
  NotFoundError,
  ConflictError,
  ForbiddenError,
} from "@/lib/errors/app-error";
import { dispatchShopStaffNotification } from "@/lib/notifications/service";
import {
  calculateSubscriptionPeriodDates,
  calculateGracePeriodEnd,
  assertValidSubscriptionTransition,
  recordSubscriptionHistory,
} from "./lifecycle";
import {
  createSubscriptionInvoice,
  generateSubscriptionPaymentRef,
} from "./billing";
import type {
  SerializedSubscriptionPlan,
  SerializedShopSubscription,
  SerializedSubscriptionInvoice,
  SerializedSubscriptionPayment,
  SerializedSubscriptionHistory,
  SerializedSubscriptionAdjustment,
  PlanEntitlements,
  PlanStatus,
  SubscriptionStatus,
  BillingInterval,
  AdjustmentType,
} from "./types";

// -----------------------------------------------------------------------------
// SERIALIZERS
// -----------------------------------------------------------------------------

export function serializePlan(raw: any): SerializedSubscriptionPlan {
  return {
    id: raw.id,
    code: raw.code,
    name: raw.name,
    description: raw.description,
    billingInterval: raw.billingInterval as BillingInterval,
    currency: raw.currency,
    price: Number(raw.price),
    introductoryPrice: raw.introductoryPrice ? Number(raw.introductoryPrice) : null,
    trialPeriodDays: raw.trialPeriodDays,
    gracePeriodDays: raw.gracePeriodDays,
    status: raw.status,
    isPublic: raw.isPublic,
    version: raw.version,
    entitlements: (raw.entitlements || {}) as PlanEntitlements,
    metadata: (raw.metadata || {}) as Record<string, unknown>,
    createdAt: raw.createdAt.toISOString(),
    updatedAt: raw.updatedAt.toISOString(),
  };
}

export function serializeSubscription(raw: any): SerializedShopSubscription {
  return {
    id: raw.id,
    shopId: raw.shopId,
    planId: raw.planId,
    status: raw.status as SubscriptionStatus,
    billingInterval: raw.billingInterval as BillingInterval,
    currentPeriodStart: raw.currentPeriodStart.toISOString(),
    currentPeriodEnd: raw.currentPeriodEnd.toISOString(),
    trialEndsAt: raw.trialEndsAt ? raw.trialEndsAt.toISOString() : null,
    gracePeriodEndsAt: raw.gracePeriodEndsAt ? raw.gracePeriodEndsAt.toISOString() : null,
    cancelledAt: raw.cancelledAt ? raw.cancelledAt.toISOString() : null,
    cancelAtPeriodEnd: raw.cancelAtPeriodEnd,
    endedAt: raw.endedAt ? raw.endedAt.toISOString() : null,
    customEntitlements: raw.customEntitlements
      ? (raw.customEntitlements as Partial<PlanEntitlements>)
      : null,
    autoRenew: raw.autoRenew,
    createdAt: raw.createdAt.toISOString(),
    updatedAt: raw.updatedAt.toISOString(),
    plan: raw.plan ? serializePlan(raw.plan) : undefined,
  };
}

export function serializeInvoice(raw: any): SerializedSubscriptionInvoice {
  return {
    id: raw.id,
    invoiceNumber: raw.invoiceNumber,
    subscriptionId: raw.subscriptionId,
    shopId: raw.shopId,
    amount: Number(raw.amount),
    currency: raw.currency,
    periodStart: raw.periodStart.toISOString(),
    periodEnd: raw.periodEnd.toISOString(),
    dueDate: raw.dueDate.toISOString(),
    status: raw.status,
    paidAt: raw.paidAt ? raw.paidAt.toISOString() : null,
    billingReason: raw.billingReason,
    notes: raw.notes,
    createdAt: raw.createdAt.toISOString(),
    updatedAt: raw.updatedAt.toISOString(),
  };
}

export function serializePayment(raw: any): SerializedSubscriptionPayment {
  return {
    id: raw.id,
    invoiceId: raw.invoiceId,
    subscriptionId: raw.subscriptionId,
    shopId: raw.shopId,
    paymentReference: raw.paymentReference,
    amount: Number(raw.amount),
    currency: raw.currency,
    provider: raw.provider,
    providerPaymentId: raw.providerPaymentId,
    status: raw.status,
    settlementType: raw.settlementType,
    manualReference: raw.manualReference,
    manualNotes: raw.manualNotes,
    manualVerifiedBy: raw.manualVerifiedBy,
    manualVerifiedAt: raw.manualVerifiedAt ? raw.manualVerifiedAt.toISOString() : null,
    failureReason: raw.failureReason,
    idempotencyKey: raw.idempotencyKey,
    createdAt: raw.createdAt.toISOString(),
    updatedAt: raw.updatedAt.toISOString(),
  };
}

export function serializeHistory(raw: any): SerializedSubscriptionHistory {
  return {
    id: raw.id,
    subscriptionId: raw.subscriptionId,
    shopId: raw.shopId,
    fromStatus: raw.fromStatus,
    toStatus: raw.toStatus,
    fromPlanId: raw.fromPlanId,
    toPlanId: raw.toPlanId,
    reason: raw.reason,
    actorId: raw.actorId,
    actorType: raw.actorType,
    metadata: (raw.metadata || {}) as Record<string, unknown>,
    createdAt: raw.createdAt.toISOString(),
  };
}

export function serializeAdjustment(raw: any): SerializedSubscriptionAdjustment {
  return {
    id: raw.id,
    subscriptionId: raw.subscriptionId,
    shopId: raw.shopId,
    adjustmentType: raw.adjustmentType,
    reason: raw.reason,
    details: (raw.details || {}) as Record<string, unknown>,
    authorizedBy: raw.authorizedBy,
    createdAt: raw.createdAt.toISOString(),
  };
}

// -----------------------------------------------------------------------------
// PLAN OPERATIONS
// -----------------------------------------------------------------------------

export async function listAvailablePlans(): Promise<SerializedSubscriptionPlan[]> {
  const plans = await db.subscriptionPlan.findMany({
    where: { status: "active", isPublic: true },
    orderBy: { price: "asc" },
  });
  return plans.map(serializePlan);
}

export async function listAllPlansForAdmin(): Promise<SerializedSubscriptionPlan[]> {
  const plans = await db.subscriptionPlan.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
  return plans.map(serializePlan);
}

export async function getSubscriptionPlanById(
  planId: string
): Promise<SerializedSubscriptionPlan> {
  const plan = await db.subscriptionPlan.findUnique({
    where: { id: planId },
  });
  if (!plan) {
    throw new NotFoundError("Subscription plan not found.");
  }
  return serializePlan(plan);
}

export async function createSubscriptionPlan(
  input: {
    code: string;
    name: string;
    description?: string;
    billingInterval?: BillingInterval;
    currency?: string;
    price: number;
    introductoryPrice?: number | null;
    trialPeriodDays?: number;
    gracePeriodDays?: number;
    status?: PlanStatus;
    isPublic?: boolean;
    entitlements?: Partial<PlanEntitlements>;
    metadata?: Record<string, unknown>;
  },
  actorId: string
): Promise<SerializedSubscriptionPlan> {
  const existing = await db.subscriptionPlan.findUnique({
    where: { code: input.code },
  });
  if (existing) {
    throw new ConflictError(`Plan code '${input.code}' already exists.`);
  }

  const plan = await db.subscriptionPlan.create({
    data: {
      code: input.code,
      name: input.name,
      description: input.description || null,
      billingInterval: input.billingInterval || "monthly",
      currency: input.currency || "INR",
      price: input.price,
      introductoryPrice: input.introductoryPrice ?? null,
      trialPeriodDays: input.trialPeriodDays ?? 0,
      gracePeriodDays: input.gracePeriodDays ?? 7,
      status: input.status || "draft",
      isPublic: input.isPublic ?? true,
      entitlements: (input.entitlements || {}) as any,
      metadata: (input.metadata || {}) as any,
    },
  });

  logger.info("Admin created subscription plan", {
    planId: plan.id,
    code: plan.code,
    actorId,
  });

  return serializePlan(plan);
}

export async function updateSubscriptionPlan(
  planId: string,
  input: {
    name?: string;
    description?: string | null;
    price?: number;
    introductoryPrice?: number | null;
    trialPeriodDays?: number;
    gracePeriodDays?: number;
    status?: "draft" | "active" | "inactive" | "archived";
    isPublic?: boolean;
    entitlements?: Partial<PlanEntitlements>;
    metadata?: Record<string, unknown>;
  },
  actorId: string
): Promise<SerializedSubscriptionPlan> {
  const existing = await db.subscriptionPlan.findUnique({
    where: { id: planId },
  });
  if (!existing) {
    throw new NotFoundError("Subscription plan not found.");
  }

  const updated = await db.subscriptionPlan.update({
    where: { id: planId },
    data: {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.price !== undefined && { price: input.price }),
      ...(input.introductoryPrice !== undefined && { introductoryPrice: input.introductoryPrice }),
      ...(input.trialPeriodDays !== undefined && { trialPeriodDays: input.trialPeriodDays }),
      ...(input.gracePeriodDays !== undefined && { gracePeriodDays: input.gracePeriodDays }),
      ...(input.status !== undefined && { status: input.status }),
      ...(input.isPublic !== undefined && { isPublic: input.isPublic }),
      ...(input.entitlements !== undefined && {
        entitlements: {
          ...((existing.entitlements as object) || {}),
          ...input.entitlements,
        } as any,
      }),
      ...(input.metadata !== undefined && {
        metadata: {
          ...((existing.metadata as object) || {}),
          ...input.metadata,
        } as any,
      }),
      version: existing.version + 1,
    },
  });

  logger.info("Admin updated subscription plan", {
    planId,
    actorId,
    version: updated.version,
  });

  return serializePlan(updated);
}

// -----------------------------------------------------------------------------
// SHOP SUBSCRIPTION OPERATIONS
// -----------------------------------------------------------------------------

export async function getShopCurrentSubscription(
  shopId: string
): Promise<SerializedShopSubscription | null> {
  const sub = await db.shopSubscription.findFirst({
    where: { shopId },
    orderBy: { createdAt: "desc" },
    include: { plan: true },
  });
  return sub ? serializeSubscription(sub) : null;
}

export async function requestShopSubscription(
  shopId: string,
  planId: string,
  billingInterval: BillingInterval = "monthly",
  actorUserId: string
): Promise<{
  subscription: SerializedShopSubscription;
  invoice: SerializedSubscriptionInvoice;
}> {
  const plan = await db.subscriptionPlan.findUnique({
    where: { id: planId },
  });
  if (!plan) {
    throw new NotFoundError("Subscription plan not found.");
  }
  if (plan.status !== "active") {
    throw new ConflictError("This subscription plan is not currently available for new enrolments.");
  }

  const existingSub = await db.shopSubscription.findFirst({
    where: { shopId },
    orderBy: { createdAt: "desc" },
  });

  const now = new Date();
  const hasTrial = (plan.trialPeriodDays || 0) > 0 && !existingSub;
  const initialStatus: SubscriptionStatus = hasTrial ? "trialing" : "pending";

  const { periodStart, periodEnd } = calculateSubscriptionPeriodDates(billingInterval, now);
  const trialEndsAt = hasTrial
    ? new Date(now.getTime() + plan.trialPeriodDays * 86400000)
    : null;

  // Amount to invoice: introductoryPrice if eligible, else plan price
  const invoiceAmount = Number(
    !existingSub && plan.introductoryPrice !== null
      ? plan.introductoryPrice
      : plan.price
  );

  const result = await db.$transaction(async (tx) => {
    let sub;
    if (existingSub) {
      assertValidSubscriptionTransition(
        existingSub.status as SubscriptionStatus,
        initialStatus
      );
      sub = await tx.shopSubscription.update({
        where: { id: existingSub.id },
        data: {
          planId,
          status: initialStatus,
          billingInterval,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          trialEndsAt,
          gracePeriodEndsAt: null,
          cancelledAt: null,
          cancelAtPeriodEnd: false,
          endedAt: null,
        },
        include: { plan: true },
      });

      await recordSubscriptionHistory(tx, {
        subscriptionId: sub.id,
        shopId,
        fromStatus: existingSub.status,
        toStatus: initialStatus,
        fromPlanId: existingSub.planId,
        toPlanId: planId,
        reason: `Subscribed to plan ${plan.name} (${billingInterval})`,
        actorId: actorUserId,
        actorType: "seller",
      });
    } else {
      sub = await tx.shopSubscription.create({
        data: {
          shopId,
          planId,
          status: initialStatus,
          billingInterval,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          trialEndsAt,
          autoRenew: true,
        },
        include: { plan: true },
      });

      await recordSubscriptionHistory(tx, {
        subscriptionId: sub.id,
        shopId,
        fromStatus: null,
        toStatus: initialStatus,
        fromPlanId: null,
        toPlanId: planId,
        reason: `Initial subscription request for ${plan.name}`,
        actorId: actorUserId,
        actorType: "seller",
      });
    }

    // Create corresponding subscription invoice
    const dueDate = new Date(now.getTime() + 7 * 86400000);
    const invoice = await createSubscriptionInvoice(tx, {
      subscriptionId: sub.id,
      shopId,
      amount: invoiceAmount,
      currency: plan.currency,
      periodStart,
      periodEnd,
      dueDate,
      billingReason: existingSub ? "recurring_renewal" : "initial_activation",
      notes: `Invoice for ${plan.name} (${billingInterval})`,
    });

    return { sub, invoice };
  });

  return {
    subscription: serializeSubscription(result.sub),
    invoice: serializeInvoice(result.invoice),
  };
}

export async function cancelShopSubscription(
  shopId: string,
  reason: string,
  cancelAtPeriodEnd: boolean = true,
  actorUserId: string
): Promise<SerializedShopSubscription> {
  const currentSub = await db.shopSubscription.findFirst({
    where: { shopId },
    orderBy: { createdAt: "desc" },
    include: { plan: true },
  });

  if (!currentSub) {
    throw new NotFoundError("Active subscription not found for this showroom.");
  }

  const currentStatus = currentSub.status as SubscriptionStatus;
  const targetStatus: SubscriptionStatus = cancelAtPeriodEnd ? currentStatus : "cancelled";

  if (!cancelAtPeriodEnd) {
    assertValidSubscriptionTransition(currentStatus, "cancelled");
  }

  const updated = await db.$transaction(async (tx) => {
    const res = await tx.shopSubscription.update({
      where: { id: currentSub.id },
      data: {
        cancelledAt: new Date(),
        cancelAtPeriodEnd,
        ...(targetStatus === "cancelled" && {
          status: "cancelled",
          endedAt: new Date(),
        }),
      },
      include: { plan: true },
    });

    await recordSubscriptionHistory(tx, {
      subscriptionId: currentSub.id,
      shopId,
      fromStatus: currentStatus,
      toStatus: res.status,
      reason: `Cancellation requested: ${reason} (effective: ${
        cancelAtPeriodEnd ? "end of current billing period" : "immediate"
      })`,
      actorId: actorUserId,
      actorType: "seller",
    });

    return res;
  });

  // Notify showroom staff of cancellation request
  void dispatchShopStaffNotification(shopId, [], {
    eventType: "subscription_cancelled",
    entityType: "shop_subscription",
    entityId: updated.id,
    title: "Subscription Cancellation Scheduled",
    safePreview: `Subscription cancellation has been scheduled (${
      cancelAtPeriodEnd ? "effective at period end" : "immediate"
    }).`,
    targetPath: "/seller/dashboard?tab=subscription",
    idempotencyBaseKey: `sub_cancel_${updated.id}_${Date.now()}`,
  });

  return serializeSubscription(updated);
}

// -----------------------------------------------------------------------------
// MANUAL SETTLEMENT SUBMISSION & REVIEW WORKFLOW
// -----------------------------------------------------------------------------

export async function submitManualSettlementProof(
  shopId: string,
  invoiceId: string,
  input: {
    amount: number;
    settlementType?: "manual_bank_transfer" | "test_gateway";
    manualReference: string;
    manualNotes?: string;
  },
  actorUserId: string
): Promise<SerializedSubscriptionPayment> {
  const invoice = await db.subscriptionInvoice.findUnique({
    where: { id: invoiceId },
    include: { subscription: true },
  });

  if (!invoice || invoice.shopId !== shopId) {
    throw new NotFoundError("Subscription invoice not found for this showroom.");
  }

  if (invoice.status === "paid") {
    throw new ConflictError("This invoice has already been settled and marked as paid.");
  }

  const paymentRef = generateSubscriptionPaymentRef();

  const payment = await db.subscriptionPayment.create({
    data: {
      invoiceId,
      subscriptionId: invoice.subscriptionId,
      shopId,
      paymentReference: paymentRef,
      amount: input.amount,
      currency: invoice.currency,
      provider: "manual_bank_transfer",
      status: "pending",
      settlementType: input.settlementType || "manual_bank_transfer",
      manualReference: input.manualReference,
      manualNotes: input.manualNotes || null,
      idempotencyKey: `manual_settlement_${invoiceId}_${paymentRef}`,
    },
  });

  logger.info("Showroom submitted manual settlement proof for subscription", {
    shopId,
    invoiceId,
    paymentRef,
    actorUserId,
  });

  return serializePayment(payment);
}

export async function reviewManualSettlement(
  paymentId: string,
  decision: "confirm" | "reject",
  notes: string | undefined,
  adminUserId: string
): Promise<{
  payment: SerializedSubscriptionPayment;
  subscription: SerializedShopSubscription;
}> {
  const payment = await db.subscriptionPayment.findUnique({
    where: { id: paymentId },
    include: { invoice: true, subscription: { include: { plan: true } } },
  });

  if (!payment) {
    throw new NotFoundError("Subscription payment record not found.");
  }

  if (payment.status === "captured") {
    throw new ConflictError("This payment has already been verified and captured.");
  }

  const isApproved = decision === "confirm";
  const now = new Date();

  const result = await db.$transaction(async (tx) => {
    const updatedPayment = await tx.subscriptionPayment.update({
      where: { id: paymentId },
      data: {
        status: isApproved ? "captured" : "failed",
        failureReason: isApproved ? null : notes || "Manual settlement proof rejected by finance administrator.",
        manualVerifiedBy: adminUserId,
        manualVerifiedAt: now,
      },
    });

    let updatedSub = payment.subscription;

    if (isApproved) {
      await tx.subscriptionInvoice.update({
        where: { id: payment.invoiceId },
        data: {
          status: "paid",
          paidAt: now,
        },
      });

      // Transition subscription to active
      if (payment.subscription.status !== "active") {
        assertValidSubscriptionTransition(
          payment.subscription.status as SubscriptionStatus,
          "active"
        );

        updatedSub = await tx.shopSubscription.update({
          where: { id: payment.subscriptionId },
          data: {
            status: "active",
            cancelledAt: null,
            cancelAtPeriodEnd: false,
            endedAt: null,
          },
          include: { plan: true },
        });

        await recordSubscriptionHistory(tx, {
          subscriptionId: payment.subscriptionId,
          shopId: payment.shopId,
          fromStatus: payment.subscription.status,
          toStatus: "active",
          reason: `Manual settlement approved by finance admin (${payment.paymentReference}). Notes: ${notes || "None"}`,
          actorId: adminUserId,
          actorType: "admin",
        });
      }
    }

    return { updatedPayment, updatedSub };
  });

  // Dispatch notification
  if (isApproved) {
    void dispatchShopStaffNotification(payment.shopId, [], {
      eventType: "subscription_payment_success",
      entityType: "subscription_payment",
      entityId: payment.id,
      title: "Subscription Settlement Confirmed",
      safePreview: `Your subscription settlement for ${payment.invoice.invoiceNumber} has been verified and confirmed.`,
      targetPath: "/seller/dashboard?tab=subscription",
      idempotencyBaseKey: `sub_pay_ok_${payment.id}`,
    });
  } else {
    void dispatchShopStaffNotification(payment.shopId, [], {
      eventType: "subscription_payment_failed",
      entityType: "subscription_payment",
      entityId: payment.id,
      title: "Subscription Settlement Rejected",
      safePreview: `Your manual settlement submission was not approved: ${notes || "Review required"}.`,
      targetPath: "/seller/dashboard?tab=subscription",
      idempotencyBaseKey: `sub_pay_fail_${payment.id}`,
    });
  }

  return {
    payment: serializePayment(result.updatedPayment),
    subscription: serializeSubscription(result.updatedSub),
  };
}

// -----------------------------------------------------------------------------
// ADMIN ADJUSTMENTS & STATUS OVERRIDES
// -----------------------------------------------------------------------------

export async function applyAdminAdjustment(
  shopId: string,
  subscriptionId: string,
  input: {
    adjustmentType: AdjustmentType;
    reason: string;
    details?: Record<string, unknown>;
  },
  adminUserId: string
): Promise<SerializedSubscriptionAdjustment> {
  const sub = await db.shopSubscription.findUnique({
    where: { id: subscriptionId },
  });

  if (!sub || sub.shopId !== shopId) {
    throw new NotFoundError("Shop subscription not found.");
  }

  const result = await db.$transaction(async (tx) => {
    const adj = await tx.subscriptionAdjustment.create({
      data: {
        subscriptionId,
        shopId,
        adjustmentType: input.adjustmentType,
        reason: input.reason,
        details: (input.details || {}) as any,
        authorizedBy: adminUserId,
      },
    });

    if (input.adjustmentType === "grace_extension") {
      const extraDays = Number(input.details?.additionalDays || 7);
      const currentGrace = sub.gracePeriodEndsAt ? new Date(sub.gracePeriodEndsAt) : new Date();
      currentGrace.setDate(currentGrace.getDate() + extraDays);

      await tx.shopSubscription.update({
        where: { id: subscriptionId },
        data: {
          gracePeriodEndsAt: currentGrace,
          status: "grace_period",
        },
      });

      await recordSubscriptionHistory(tx, {
        subscriptionId,
        shopId,
        fromStatus: sub.status,
        toStatus: "grace_period",
        reason: `Administrative grace period extension granted (+${extraDays} days): ${input.reason}`,
        actorId: adminUserId,
        actorType: "admin",
      });
    }

    return adj;
  });

  return serializeAdjustment(result);
}

export async function adminOverrideSubscriptionStatus(
  shopId: string,
  subscriptionId: string,
  targetStatus: SubscriptionStatus,
  reason: string,
  adminUserId: string
): Promise<SerializedShopSubscription> {
  const sub = await db.shopSubscription.findUnique({
    where: { id: subscriptionId },
    include: { plan: true },
  });

  if (!sub || sub.shopId !== shopId) {
    throw new NotFoundError("Shop subscription not found.");
  }

  assertValidSubscriptionTransition(sub.status as SubscriptionStatus, targetStatus);

  const updated = await db.$transaction(async (tx) => {
    const res = await tx.shopSubscription.update({
      where: { id: subscriptionId },
      data: {
        status: targetStatus,
        ...(targetStatus === "suspended" && { endedAt: null }),
        ...(targetStatus === "cancelled" && { endedAt: new Date(), cancelledAt: new Date() }),
        ...(targetStatus === "active" && { endedAt: null, cancelledAt: null, cancelAtPeriodEnd: false }),
      },
      include: { plan: true },
    });

    await recordSubscriptionHistory(tx, {
      subscriptionId,
      shopId,
      fromStatus: sub.status,
      toStatus: targetStatus,
      reason: `Administrative status override: ${reason}`,
      actorId: adminUserId,
      actorType: "admin",
    });

    return res;
  });

  // Notify showroom staff
  void dispatchShopStaffNotification(shopId, [], {
    eventType: targetStatus === "suspended" ? "subscription_suspended" : "subscription_activated",
    entityType: "shop_subscription",
    entityId: updated.id,
    title: `Subscription Status Updated: ${targetStatus.toUpperCase()}`,
    safePreview: `Administrative action updated your showroom subscription status to ${targetStatus}: ${reason}`,
    targetPath: "/seller/dashboard?tab=subscription",
    idempotencyBaseKey: `sub_admin_override_${updated.id}_${Date.now()}`,
  });

  return serializeSubscription(updated);
}

// -----------------------------------------------------------------------------
// LISTING & INVOICE QUERIES
// -----------------------------------------------------------------------------

export async function getShopInvoices(
  shopId: string
): Promise<SerializedSubscriptionInvoice[]> {
  const invoices = await db.subscriptionInvoice.findMany({
    where: { shopId },
    orderBy: { createdAt: "desc" },
  });
  return invoices.map(serializeInvoice);
}

export async function getShopPayments(
  shopId: string
): Promise<SerializedSubscriptionPayment[]> {
  const payments = await db.subscriptionPayment.findMany({
    where: { shopId },
    orderBy: { createdAt: "desc" },
  });
  return payments.map(serializePayment);
}

export async function getShopSubscriptionHistory(
  shopId: string
): Promise<SerializedSubscriptionHistory[]> {
  const history = await db.subscriptionHistory.findMany({
    where: { shopId },
    orderBy: { createdAt: "desc" },
  });
  return history.map(serializeHistory);
}

export async function listAllSubscriptionsForAdmin(): Promise<SerializedShopSubscription[]> {
  const subs = await db.shopSubscription.findMany({
    orderBy: { createdAt: "desc" },
    include: { plan: true },
  });
  return subs.map(serializeSubscription);
}

export async function listPendingSettlementsForAdmin(): Promise<
  (SerializedSubscriptionPayment & { shopName?: string })[]
> {
  const payments = await db.subscriptionPayment.findMany({
    where: { status: "pending", settlementType: "manual_bank_transfer" },
    include: { shop: { select: { displayName: true } } },
    orderBy: { createdAt: "desc" },
  });

  return payments.map((p) => ({
    ...serializePayment(p),
    shopName: p.shop.displayName,
  }));
}

// -----------------------------------------------------------------------------
// WORKER / CRON: SUBSCRIPTION RENEWAL & GRACE PERIOD PROCESSING
// -----------------------------------------------------------------------------

export async function processSubscriptionRenewals(
  asOfDate: Date = new Date()
): Promise<{
  processedCount: number;
  pastDueCount: number;
  gracePeriodCount: number;
  suspendedCount: number;
}> {
  let pastDueCount = 0;
  let gracePeriodCount = 0;
  let suspendedCount = 0;

  // 1. Find active/trialing subscriptions whose current period has ended
  const expiredPeriods = await db.shopSubscription.findMany({
    where: {
      status: { in: ["active", "trialing"] },
      currentPeriodEnd: { lte: asOfDate },
    },
    include: { plan: true },
  });

  for (const sub of expiredPeriods) {
    if (sub.cancelAtPeriodEnd) {
      await db.$transaction(async (tx) => {
        await tx.shopSubscription.update({
          where: { id: sub.id },
          data: { status: "cancelled", endedAt: asOfDate },
        });
        await recordSubscriptionHistory(tx, {
          subscriptionId: sub.id,
          shopId: sub.shopId,
          fromStatus: sub.status,
          toStatus: "cancelled",
          reason: "Cancellation executed at period end as requested by subscriber",
          actorType: "system",
        });
      });
      continue;
    }

    // Move to past_due, calculate grace period
    const graceEnd = calculateGracePeriodEnd(
      asOfDate,
      sub.plan.gracePeriodDays || 7
    );

    await db.$transaction(async (tx) => {
      await tx.shopSubscription.update({
        where: { id: sub.id },
        data: {
          status: "grace_period",
          gracePeriodEndsAt: graceEnd,
        },
      });

      await recordSubscriptionHistory(tx, {
        subscriptionId: sub.id,
        shopId: sub.shopId,
        fromStatus: sub.status,
        toStatus: "grace_period",
        reason: `Period ended; entered grace period until ${graceEnd.toISOString()}`,
        actorType: "system",
      });

      // Generate renewal invoice
      const { periodStart, periodEnd } = calculateSubscriptionPeriodDates(
        sub.billingInterval as BillingInterval,
        asOfDate
      );
      await createSubscriptionInvoice(tx, {
        subscriptionId: sub.id,
        shopId: sub.shopId,
        amount: Number(sub.plan.price),
        currency: sub.plan.currency,
        periodStart,
        periodEnd,
        dueDate: graceEnd,
        billingReason: "recurring_renewal",
        notes: `Renewal invoice for ${sub.plan.name}`,
      });
    });

    pastDueCount++;
    gracePeriodCount++;

    void dispatchShopStaffNotification(sub.shopId, [], {
      eventType: "subscription_grace_period",
      entityType: "shop_subscription",
      entityId: sub.id,
      title: "Subscription Renewal Due — Grace Period Active",
      safePreview: `Your subscription is due for renewal. A grace period is active until ${graceEnd.toLocaleDateString()}.`,
      targetPath: "/seller/dashboard?tab=subscription",
      idempotencyBaseKey: `sub_grace_${sub.id}_${asOfDate.toISOString().slice(0, 10)}`,
    });
  }

  // 2. Find subscriptions in grace_period whose grace period has ended
  const expiredGrace = await db.shopSubscription.findMany({
    where: {
      status: "grace_period",
      gracePeriodEndsAt: { lte: asOfDate },
    },
  });

  for (const sub of expiredGrace) {
    await db.$transaction(async (tx) => {
      await tx.shopSubscription.update({
        where: { id: sub.id },
        data: { status: "suspended" },
      });

      await recordSubscriptionHistory(tx, {
        subscriptionId: sub.id,
        shopId: sub.shopId,
        fromStatus: "grace_period",
        toStatus: "suspended",
        reason: "Grace period expired without verified payment; selling capability suspended.",
        actorType: "system",
      });
    });

    suspendedCount++;

    void dispatchShopStaffNotification(sub.shopId, [], {
      eventType: "subscription_suspended",
      entityType: "shop_subscription",
      entityId: sub.id,
      title: "Showroom Subscription Suspended",
      safePreview: "Grace period expired without verified settlement. Catalogue visibility and new listings suspended.",
      targetPath: "/seller/dashboard?tab=subscription",
      idempotencyBaseKey: `sub_suspend_${sub.id}_${asOfDate.toISOString().slice(0, 10)}`,
    });
  }

  return {
    processedCount: expiredPeriods.length + expiredGrace.length,
    pastDueCount,
    gracePeriodCount,
    suspendedCount,
  };
}
