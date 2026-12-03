// =============================================================================
// AURIVON — MODULE 11: SUBSCRIPTIONS & MONETISATION ARCHITECTURE
// Flexible Server-Side Entitlement Resolution & Enforcement Engine
// =============================================================================

import "server-only";
import { db } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import {
  type PlanEntitlements,
  type ShopEntitlementUsage,
  type SubscriptionStatus,
  DEFAULT_PLAN_ENTITLEMENTS,
} from "./types";

/**
 * Checks platform settings to determine if strict entitlement limits are enforced.
 * Defaults to true for production safety while supporting founder policy toggles.
 */
export async function isEntitlementEnforcementActive(): Promise<boolean> {
  try {
    const setting = await db.platformSetting.findUnique({
      where: { key: "subscription.enforcement" },
    });
    if (setting && typeof setting.value === "object" && setting.value !== null) {
      const val = setting.value as Record<string, unknown>;
      if (typeof val.enabled === "boolean") {
        return val.enabled;
      }
    }
  } catch (err) {
    logger.warn("Could not read subscription.enforcement setting, falling back to default enforcement", {
      error: String(err),
    });
  }
  return true;
}

/**
 * Resolves the effective entitlements for a shop based on its current subscription,
 * including any plan-level entitlements and shop-specific custom overrides.
 */
export async function resolveShopEntitlements(
  shopId: string
): Promise<{
  entitlements: PlanEntitlements;
  status: SubscriptionStatus;
  isSuspended: boolean;
  isInGracePeriod: boolean;
}> {
  const currentSub = await db.shopSubscription.findFirst({
    where: { shopId },
    orderBy: { createdAt: "desc" },
    include: { plan: true },
  });

  if (!currentSub || !currentSub.plan) {
    return {
      entitlements: { ...DEFAULT_PLAN_ENTITLEMENTS },
      status: "pending",
      isSuspended: false,
      isInGracePeriod: false,
    };
  }

  const baseEntitlements = (currentSub.plan.entitlements || {}) as Partial<PlanEntitlements>;
  const customOverrides = (currentSub.customEntitlements || {}) as Partial<PlanEntitlements>;

  const merged: PlanEntitlements = {
    ...DEFAULT_PLAN_ENTITLEMENTS,
    ...baseEntitlements,
    ...customOverrides,
  };

  const status = currentSub.status as SubscriptionStatus;
  const isSuspended = status === "suspended";
  const isInGracePeriod = status === "grace_period";

  return {
    entitlements: merged,
    status,
    isSuspended,
    isInGracePeriod,
  };
}

/**
 * Returns real-time usage metrics against configured limits for a shop.
 * Non-destructive: only counts active records; never modifies or deletes existing items.
 */
export async function getShopEntitlementUsage(
  shopId: string
): Promise<ShopEntitlementUsage> {
  const [resolved, activeListings, activeStaff, activeBranches, pendingInvites] =
    await Promise.all([
      resolveShopEntitlements(shopId),
      db.product.count({
        where: { shopId, status: "active" },
      }),
      db.shopMembership.count({
        where: { shopId, status: "active" },
      }),
      db.shopBranch.count({
        where: { shopId, status: "active" },
      }),
      db.shopInvitation.count({
        where: { shopId, status: "pending" },
      }),
    ]);

  const totalStaffAllocated = activeStaff + pendingInvites;

  const usage = {
    activeListings,
    staffAccounts: totalStaffAllocated,
    branches: activeBranches,
  };

  const remaining = {
    activeListings: Math.max(0, resolved.entitlements.maxActiveListings - usage.activeListings),
    staffAccounts: Math.max(0, resolved.entitlements.maxStaffAccounts - usage.staffAccounts),
    branches: Math.max(0, resolved.entitlements.maxBranches - usage.branches),
  };

  return {
    entitlements: resolved.entitlements,
    usage,
    remaining,
    isSuspended: resolved.isSuspended,
    isInGracePeriod: resolved.isInGracePeriod,
    status: resolved.status,
  };
}

/**
 * Validates whether a shop can publish or create an active product listing.
 * Strictly prevents quota bypass via direct server actions or API calls.
 */
export async function assertCanCreateProduct(shopId: string): Promise<void> {
  const enforcementActive = await isEntitlementEnforcementActive();
  if (!enforcementActive) return;

  const usage = await getShopEntitlementUsage(shopId);

  if (usage.isSuspended) {
    throw new ForbiddenError(
      "Your showroom subscription is suspended. Active jewellery listings cannot be created or published."
    );
  }

  if (usage.status === "expired") {
    throw new ForbiddenError(
      "Your showroom subscription has expired. Please renew your subscription to publish new listings."
    );
  }

  if (usage.usage.activeListings >= usage.entitlements.maxActiveListings) {
    throw new ForbiddenError(
      `Product listing limit reached (${usage.usage.activeListings}/${usage.entitlements.maxActiveListings} active items). Upgrade your subscription plan to publish more items.`
    );
  }
}

/**
 * Validates whether a shop can invite additional staff members.
 */
export async function assertCanInviteStaff(shopId: string): Promise<void> {
  const enforcementActive = await isEntitlementEnforcementActive();
  if (!enforcementActive) return;

  const usage = await getShopEntitlementUsage(shopId);

  if (usage.isSuspended || usage.status === "expired") {
    throw new ForbiddenError(
      "Your showroom subscription is not active. Staff invitations are currently restricted."
    );
  }

  if (usage.usage.staffAccounts >= usage.entitlements.maxStaffAccounts) {
    throw new ForbiddenError(
      `Staff accounts limit reached (${usage.usage.staffAccounts}/${usage.entitlements.maxStaffAccounts}). Upgrade your subscription plan to invite more team members.`
    );
  }
}

/**
 * Validates whether a shop can create additional showroom branches.
 */
export async function assertCanCreateBranch(shopId: string): Promise<void> {
  const enforcementActive = await isEntitlementEnforcementActive();
  if (!enforcementActive) return;

  const usage = await getShopEntitlementUsage(shopId);

  if (usage.isSuspended || usage.status === "expired") {
    throw new ForbiddenError(
      "Your showroom subscription is not active. Branch creation is currently restricted."
    );
  }

  if (usage.usage.branches >= usage.entitlements.maxBranches) {
    throw new ForbiddenError(
      `Showroom branch limit reached (${usage.usage.branches}/${usage.entitlements.maxBranches}). Upgrade your subscription plan to register additional branches.`
    );
  }
}

/**
 * Validates whether a shop has access to bulk catalogue CSV/JSON import.
 */
export async function assertCanBulkImport(shopId: string): Promise<void> {
  const enforcementActive = await isEntitlementEnforcementActive();
  if (!enforcementActive) return;

  const usage = await getShopEntitlementUsage(shopId);

  if (usage.isSuspended || usage.status === "expired") {
    throw new ForbiddenError(
      "Your showroom subscription is not active. Bulk catalogue import is restricted."
    );
  }

  if (!usage.entitlements.allowBulkImport) {
    throw new ForbiddenError(
      "Bulk catalogue import is not available on your current plan. Upgrade to Standard Atelier or Heritage Enterprise to unlock bulk management tools."
    );
  }
}
