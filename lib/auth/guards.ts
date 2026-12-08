import "server-only";
import { redirect } from "next/navigation";
import {
  getCurrentSession,
  hasPlatformRole,
  isShopMember,
  hasActiveAccount,
  type AppSession,
} from "./session";

export const FOUNDER_ROLES = ["founder_ceo", "founder_cto"] as const;

/**
 * Valid platform administrative roles seeded in the foundation and founder governance schemas.
 */
export const VALID_ADMIN_ROLES = [
  "founder_ceo",
  "founder_cto",
  "super_admin",
  "platform.admin",
  "platform_admin",
  "ops_admin",
  "verification_admin",
  "moderation_admin",
  "support_admin",
  "finance_admin",
  "strategy_admin",
  "marketing_admin",
] as const;

export type ValidAdminRole = (typeof VALID_ADMIN_ROLES)[number];

export interface AuthorizationDecision {
  allowed: boolean;
  reason?: "unauthenticated" | "account_inactive" | "forbidden" | "unauthorized_shop" | "no_active_shop";
}

/**
 * Pure server-side authorization boundary check for Customer Portal.
 */
export function validateCustomerAccess(session: AppSession | null): AuthorizationDecision {
  if (!session) {
    return { allowed: false, reason: "unauthenticated" };
  }
  if (!hasActiveAccount(session)) {
    return { allowed: false, reason: "account_inactive" };
  }
  return { allowed: true };
}

/**
 * Pure server-side authorization boundary check for Jeweller/Seller Portal.
 */
export function validateSellerAccess(
  session: AppSession | null,
  targetShopId?: string
): AuthorizationDecision {
  if (!session) {
    return { allowed: false, reason: "unauthenticated" };
  }
  if (!hasActiveAccount(session)) {
    return { allowed: false, reason: "account_inactive" };
  }
  if (targetShopId) {
    if (!isShopMember(session, targetShopId)) {
      return { allowed: false, reason: "unauthorized_shop" };
    }
  } else {
    const hasActiveMembership = session.shopMemberships.some((m) => m.status === "active");
    if (!hasActiveMembership) {
      return { allowed: false, reason: "no_active_shop" };
    }
  }
  return { allowed: true };
}

/**
 * Pure server-side authorization boundary check for Platform Administration Portal.
 */
export function validateAdminAccess(
  session: AppSession | null,
  requiredRole?: ValidAdminRole
): AuthorizationDecision {
  if (!session) {
    return { allowed: false, reason: "unauthenticated" };
  }
  if (!hasActiveAccount(session)) {
    return { allowed: false, reason: "account_inactive" };
  }
  if (requiredRole) {
    if (!hasPlatformRole(session, requiredRole)) {
      return { allowed: false, reason: "forbidden" };
    }
  } else {
    const hasAnyAdminRole = VALID_ADMIN_ROLES.some((role) => hasPlatformRole(session, role));
    const hasDbAdminPerms =
      (session.platformRoles?.length ?? 0) > 0 &&
      (session.platformPermissions?.length ?? 0) > 0;
    if (!hasAnyAdminRole && !hasDbAdminPerms) {
      return { allowed: false, reason: "forbidden" };
    }
  }
  return { allowed: true };
}

/**
 * Server-side authorization guard for Customer Portal routes.
 * Enforces:
 * 1. Valid authenticated Supabase Auth session.
 * 2. Active profile account status ("active").
 *
 * Redirects unauthenticated requests to /login.
 * Redirects inactive or suspended accounts to /login?error=account_inactive.
 */
export async function requireCustomerSession(
  returnUrl: string = "/customer/account"
): Promise<AppSession> {
  const session = await getCurrentSession();
  const decision = validateCustomerAccess(session);

  if (!decision.allowed) {
    if (decision.reason === "unauthenticated") {
      redirect(`/login?returnUrl=${encodeURIComponent(returnUrl)}`);
    } else {
      redirect(`/login?error=${decision.reason}&returnUrl=${encodeURIComponent(returnUrl)}`);
    }
  }

  return session!;
}

/**
 * Server-side authorization guard for Jeweller/Seller Portal routes.
 * Enforces:
 * 1. Valid authenticated Supabase Auth session.
 * 2. Active profile account status ("active").
 * 3. Active shop membership (cannot access seller portal with ordinary customer identity).
 * 4. Specific shop boundary if targetShopId is provided.
 *
 * Redirects unauthenticated requests to /seller/login.
 * Redirects unauthorized requests to /seller/login with safe error codes.
 */
export async function requireSellerSession(
  returnUrl: string = "/seller/dashboard",
  targetShopId?: string
): Promise<AppSession> {
  const session = await getCurrentSession();
  const decision = validateSellerAccess(session, targetShopId);

  if (!decision.allowed) {
    if (decision.reason === "unauthenticated") {
      redirect(`/seller/login?returnUrl=${encodeURIComponent(returnUrl)}`);
    } else {
      redirect(`/seller/login?error=${decision.reason}&returnUrl=${encodeURIComponent(returnUrl)}`);
    }
  }

  return session!;
}

/**
 * Enforces live active membership for a specific target showroom (`targetShopId`).
 * Immediately denies access if the user's membership in `targetShopId` was revoked.
 */
export async function requireShopMembership(
  targetShopId: string,
  returnUrl: string = "/seller/dashboard"
): Promise<AppSession> {
  return requireSellerSession(returnUrl, targetShopId);
}

/**
 * Server-side authorization guard for Platform Administration routes.
 * Enforces:
 * 1. Valid authenticated Supabase Auth session.
 * 2. Active profile account status ("active").
 * 3. Valid active platform administrative role.
 *
 * Ordinary authenticated customer/seller accounts are strictly rejected.
 * Redirects unauthenticated requests to /admin/login.
 * Redirects unauthorized requests to /admin/login with safe forbidden error.
 */
export async function requireAdminSession(
  returnUrl: string = "/admin",
  requiredRole?: ValidAdminRole
): Promise<AppSession> {
  const session = await getCurrentSession();
  const decision = validateAdminAccess(session, requiredRole);

  if (!decision.allowed) {
    if (decision.reason === "unauthenticated") {
      redirect(`/admin/login?returnUrl=${encodeURIComponent(returnUrl)}`);
    } else {
      redirect(`/admin/login?error=${decision.reason}&returnUrl=${encodeURIComponent(returnUrl)}`);
    }
  }

  return session!;
}
