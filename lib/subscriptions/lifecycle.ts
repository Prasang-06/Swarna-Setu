// =============================================================================
// AURIVON — MODULE 11: SUBSCRIPTIONS & MONETISATION ARCHITECTURE
// Subscription State Machine & Lifecycle Transitions
// =============================================================================

import "server-only";
import type { Prisma } from "@prisma/client";
import { ValidationError, ConflictError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import type {
  SubscriptionStatus,
  BillingInterval,
} from "./types";

/**
 * Validated explicit state transition matrix.
 * Unauthorized or invalid transitions are strictly rejected.
 */
export const ALLOWED_SUBSCRIPTION_TRANSITIONS: Record<
  SubscriptionStatus,
  readonly SubscriptionStatus[]
> = {
  pending: ["trialing", "active", "cancelled", "expired"],
  trialing: ["active", "past_due", "cancelled", "expired"],
  active: ["past_due", "cancelled", "suspended", "expired"],
  past_due: ["grace_period", "active", "suspended", "cancelled"],
  grace_period: ["active", "suspended", "cancelled", "expired"],
  suspended: ["active", "cancelled", "expired"],
  cancelled: ["active", "expired"],
  expired: ["active", "pending"],
};

export function isValidSubscriptionTransition(
  currentStatus: SubscriptionStatus,
  targetStatus: SubscriptionStatus
): boolean {
  if (currentStatus === targetStatus) {
    return true;
  }
  const permitted = ALLOWED_SUBSCRIPTION_TRANSITIONS[currentStatus];
  return permitted ? permitted.includes(targetStatus) : false;
}

export function assertValidSubscriptionTransition(
  currentStatus: SubscriptionStatus,
  targetStatus: SubscriptionStatus
): void {
  if (!isValidSubscriptionTransition(currentStatus, targetStatus)) {
    throw new ConflictError(
      `Invalid subscription state transition from '${currentStatus}' to '${targetStatus}'.`
    );
  }
}

/**
 * Calculates start and end timestamps in UTC based on billing interval.
 */
export function calculateSubscriptionPeriodDates(
  interval: BillingInterval,
  startDate: Date = new Date()
): { periodStart: Date; periodEnd: Date } {
  const periodStart = new Date(startDate.getTime());
  const periodEnd = new Date(startDate.getTime());

  switch (interval) {
    case "monthly":
      periodEnd.setMonth(periodEnd.getMonth() + 1);
      break;
    case "quarterly":
      periodEnd.setMonth(periodEnd.getMonth() + 3);
      break;
    case "annual":
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
      break;
    case "lifetime":
      periodEnd.setFullYear(periodEnd.getFullYear() + 100);
      break;
    case "custom":
    default:
      periodEnd.setDate(periodEnd.getDate() + 30);
      break;
  }

  return { periodStart, periodEnd };
}

/**
 * Calculates grace period end date from grace period days configuration.
 */
export function calculateGracePeriodEnd(
  dueDate: Date,
  gracePeriodDays: number = 7
): Date {
  const graceEnd = new Date(dueDate.getTime());
  graceEnd.setDate(graceEnd.getDate() + Math.max(0, gracePeriodDays));
  return graceEnd;
}

export interface RecordSubscriptionHistoryParams {
  subscriptionId: string;
  shopId: string;
  fromStatus: string | null;
  toStatus: string;
  fromPlanId?: string | null;
  toPlanId?: string | null;
  reason: string;
  actorId?: string | null;
  actorType?: "system" | "admin" | "seller";
  metadata?: Record<string, unknown>;
}

/**
 * Appends an auditable record to subscription_history within an existing transaction.
 */
export async function recordSubscriptionHistory(
  tx: Prisma.TransactionClient,
  params: RecordSubscriptionHistoryParams
): Promise<void> {
  await tx.subscriptionHistory.create({
    data: {
      subscriptionId: params.subscriptionId,
      shopId: params.shopId,
      fromStatus: params.fromStatus,
      toStatus: params.toStatus,
      fromPlanId: params.fromPlanId || null,
      toPlanId: params.toPlanId || null,
      reason: params.reason,
      actorId: params.actorId || null,
      actorType: params.actorType || "system",
      metadata: (params.metadata || {}) as Prisma.InputJsonValue,
    },
  });

  logger.info("Subscription history recorded", {
    subscriptionId: params.subscriptionId,
    shopId: params.shopId,
    from: params.fromStatus,
    to: params.toStatus,
    actorType: params.actorType,
  });
}
