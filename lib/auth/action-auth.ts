import "server-only";
import { getCurrentSession, hasActiveAccount, isShopMember, isShopOwner, type AppSession } from "./session";
import { db } from "@/lib/db";
import { ForbiddenError, TenantIsolationError, UnauthorizedError } from "@/lib/errors/app-error";
import {
  NON_OWNER_BASELINE_READ_OPERATIONS,
  OWNER_ONLY_OPERATIONS,
} from "@/lib/team/roles";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reusable server-side authentication and authorization assertion utilities
 * designed specifically for Server Actions and API Route Handlers.
 *
 * STRICT SECURITY INVARIANT:
 * These assertions must be invoked independently at the beginning of every
 * Server Action and API handler. Middleware and page-level guards alone
 * do NOT protect Server Actions from direct invocation.
 */

/**
 * Asserts that the caller has a valid, active Supabase Auth session and active account profile.
 * Fails closed with UnauthorizedError or ForbiddenError.
 */
export async function assertAuthenticatedUser(): Promise<AppSession> {
  const session = await getCurrentSession();

  if (!session || !session.user) {
    throw new UnauthorizedError("Authentication required. Please sign in to proceed.");
  }

  if (!hasActiveAccount(session)) {
    throw new ForbiddenError("Your user account is suspended or inactive. Access is denied.");
  }

  return session;
}

/**
 * Asserts that the caller has an active membership in the specified target shop.
 * Enforces strict tenant boundary isolation: prevents members of Shop A from
 * accessing or mutating Shop B's resources.
 */
export async function assertShopMember(targetShopId: string): Promise<AppSession> {
  if (!targetShopId || typeof targetShopId !== "string") {
    throw new TenantIsolationError("A valid target showroom boundary identifier is required.");
  }

  const session = await assertAuthenticatedUser();

  if (!isShopMember(session, targetShopId)) {
    throw new TenantIsolationError(
      `Access denied. You do not possess an active membership for showroom ID: ${targetShopId}`
    );
  }

  return session;
}

/**
 * Asserts that the caller is registered as an OWNER of the specified target shop.
 * Required for administrative showroom actions like staff invitation or critical profile updates.
 */
export async function assertShopOwner(targetShopId: string): Promise<AppSession> {
  const session = await assertShopMember(targetShopId);

  if (!isShopOwner(session, targetShopId)) {
    throw new ForbiddenError(
      "Operation restricted. This action requires verified Showroom Owner authority."
    );
  }

  return session;
}

/**
 * Operation-level authorization check for granular showroom operations.
 *
 * SECURITY INVARIANT (Fail-Closed Non-Owner Boundary):
 * Active shop membership alone NEVER implies mutation authority.
 * - Showroom `owner` holds baseline showroom operational authority.
 * - `staff` holds strictly read-only baseline rights for safe catalogue/order/inventory views.
 * - ALL other roles (e.g., `manager`, `accountant`) and ALL write/pricing/quotation operations
 *   for non-owners require an explicit active grant row in `shop_membership_permissions`.
 */
export async function assertOperationPermission(
  targetShopId: string,
  permissionCode: string
): Promise<AppSession> {
  const session = await assertShopMember(targetShopId);

  if (isShopOwner(session, targetShopId)) {
    return session;
  }

  const membership = session.shopMemberships.find(
    (m) => m.shopId === targetShopId && m.status === "active"
  );

  if (!membership) {
    throw new TenantIsolationError("No active membership found for the specified showroom.");
  }

  // Team invitations, role changes, and membership revocations are strictly owner-only.
  if (OWNER_ONLY_OPERATIONS.has(permissionCode)) {
    throw new ForbiddenError(
      `Access denied. '${permissionCode}' is strictly reserved for verified Showroom Owners.`
    );
  }

  // Strictly limit non-owner (`MANAGER` and `STAFF`) implicit access to safe read-only baseline operations.
  // Under Open Decision 08, neither MANAGER nor STAFF implicitly gains write, pricing, quotation,
  // KYC, PII enquiry, branch management, or administrative permissions without an explicit grant.
  if (
    (membership.role === "staff" || membership.role === "manager") &&
    NON_OWNER_BASELINE_READ_OPERATIONS.has(permissionCode)
  ) {
    return session;
  }

  // Require an explicit permission assignment in PostgreSQL for all other non-owner role/operation pairs.
  if (UUID_REGEX.test(membership.id) && UUID_REGEX.test(targetShopId)) {
    try {
      const explicitGrant = await db.shopMembershipPermission.findFirst({
        where: {
          membershipId: membership.id,
          permission: {
            code: permissionCode,
          },
          membership: {
            shopId: targetShopId,
            userId: session.user.id,
            status: "active",
            revokedAt: null,
          },
        },
        select: { id: true },
      });

      if (explicitGrant) {
        return session;
      }
    } catch {
      // Fail closed if database permission lookup fails.
    }
  }

  throw new ForbiddenError(
    `Access denied. Your showroom role ('${membership.role}') lacks authority for '${permissionCode}'.`
  );
}

/**
 * Grants access when the caller is either Showroom Owner OR holds at least one
 * explicitly permitted operational right from `permissionCodes`.
 * Still fails closed for unpermitted MANAGER/STAFF members.
 */
export async function assertAnyShopOperationPermission(
  targetShopId: string,
  permissionCodes: string[]
): Promise<AppSession> {
  const session = await assertShopMember(targetShopId);

  if (isShopOwner(session, targetShopId)) {
    return session;
  }

  const membership = session.shopMemberships.find(
    (m) => m.shopId === targetShopId && m.status === "active"
  );

  if (!membership) {
    throw new TenantIsolationError("No active membership found for the specified showroom.");
  }

  const candidateCodes = permissionCodes.filter((c) => !OWNER_ONLY_OPERATIONS.has(c));
  if (candidateCodes.length === 0) {
    throw new ForbiddenError(
      "Access denied. This operation is strictly reserved for verified Showroom Owners."
    );
  }

  if (
    (membership.role === "staff" || membership.role === "manager") &&
    candidateCodes.some((c) => NON_OWNER_BASELINE_READ_OPERATIONS.has(c))
  ) {
    return session;
  }

  if (UUID_REGEX.test(membership.id) && UUID_REGEX.test(targetShopId)) {
    try {
      const explicitGrant = await db.shopMembershipPermission.findFirst({
        where: {
          membershipId: membership.id,
          permission: {
            code: { in: candidateCodes },
          },
          membership: {
            shopId: targetShopId,
            userId: session.user.id,
            status: "active",
            revokedAt: null,
          },
        },
        select: { id: true },
      });

      if (explicitGrant) {
        return session;
      }
    } catch {
      // Fail closed on DB permission lookup error.
    }
  }

  throw new ForbiddenError(
    `Access denied. Your showroom role ('${membership.role}') lacks authority for [${permissionCodes.join(", ")}].`
  );
}

