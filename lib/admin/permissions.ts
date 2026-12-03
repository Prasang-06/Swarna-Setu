import "server-only";
import { db } from "@/lib/db";
import { assertAuthenticatedUser } from "@/lib/auth/action-auth";
import { VALID_ADMIN_ROLES } from "@/lib/auth/guards";
import { ForbiddenError } from "@/lib/errors/app-error";
import {
  assertSensitiveAdminAuth,
  buildFounderAuditAttribution,
  resolveFounderIdentity,
  type ResolvedFounderIdentity,
} from "@/lib/admin/founder-authority";
import type { AppSession } from "@/lib/auth/session";
import type { Prisma, PrismaClient } from "@prisma/client";

export type PlatformPermissionCode =
  | "platform.admin"
  | "admin.users.manage"
  | "audit.read"
  | "shops.read"
  | "shops.verify"
  | "shops.manage"
  | "users.read"
  | "users.manage"
  | "catalogue.manage"
  | "moderation.read"
  | "moderation.manage"
  | "reports.read"
  | "reports.manage"
  | "content.moderate"
  | "platform.settings.manage"
  | "orders.read"
  | "orders.manage"
  | "payments.read"
  | "payments.reconcile"
  | "disputes.manage"
  | "notifications.read"
  | "notifications.manage"
  | "subscriptions.read"
  | "subscriptions.manage"
  | "billing.manage"
  | "analytics.read"
  | "analytics.platform.read"
  | "analytics.financial.read"
  | "analytics.export"
  | "founder.override"
  | "department.executive.read"
  | "department.executive.manage"
  | "department.finance.read"
  | "department.finance.manage"
  | "department.operations.read"
  | "department.operations.manage"
  | "department.marketing.read"
  | "department.marketing.manage"
  | "department.strategy.read"
  | "department.strategy.manage"
  | "department.technology.read"
  | "department.technology.manage";

export interface AuthorizedAdminContext {
  session: AppSession;
  permissions: Set<string>;
  primaryRole: string;
  founder: ResolvedFounderIdentity;
}

const SENSITIVE_AUDIT_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "accesstoken",
  "access_token",
  "refreshtoken",
  "refresh_token",
  "secret",
  "clientsecret",
  "client_secret",
  "apikey",
  "api_key",
  "service_role_key",
  "servicerolekey",
  "authorization",
  "cookie",
  "sessiontoken",
  "session_token",
  "privatekey",
  "private_key",
  "tokenhash",
  "token_hash",
]);

/**
 * Recursively strips sensitive credential keys before writing any metadata to `audit_logs`.
 */
export function sanitizeAuditMetadata(
  value: unknown
): Prisma.InputJsonValue | undefined {
  if (value === undefined) return undefined;
  if (value === null) return undefined;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeAuditMetadata(item))
      .filter((item): item is Prisma.InputJsonValue => item !== undefined);
  }
  if (typeof value === "object") {
    const out: Record<string, Prisma.InputJsonValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const normalized = k.toLowerCase().replace(/[^a-z0-9_]/g, "");
      if (SENSITIVE_AUDIT_KEYS.has(normalized)) {
        out[k] = "[REDACTED]";
        continue;
      }
      const cleaned = sanitizeAuditMetadata(v);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Resolves the caller's live effective platform permission codes from PostgreSQL.
 * Strictly fails closed when account is inactive/suspended or holds no active platform roles.
 */
export async function resolveEffectivePlatformPermissions(
  session: AppSession
): Promise<Set<string>> {
  if (!session.profile || session.profile.accountStatus !== "active") {
    return new Set();
  }
  if (!session.platformRoles || session.platformRoles.length === 0) {
    return new Set();
  }

  const rows = await db.platformRolePermission.findMany({
    where: {
      roleCode: { in: session.platformRoles },
    },
    select: {
      permission: { select: { code: true } },
    },
  });

  const permissions = new Set<string>();
  for (const row of rows) {
    permissions.add(row.permission.code);
  }
  return permissions;
}

function resolvePrimaryPlatformRole(session: AppSession): string {
  const founder = resolveFounderIdentity(session);
  if (founder.roleCode) {
    return founder.roleCode;
  }
  return (
    session.platformRoles.find((r) =>
      (VALID_ADMIN_ROLES as readonly string[]).includes(r)
    ) ??
    session.platformRoles[0] ??
    "platform_admin"
  );
}

/**
 * Asserts that the caller is an active platform administrator holding at least one
 * of the explicitly required permission codes.
 *
 * Least-privilege & Founder Authority enforcement:
 * - Never grants write access merely because the caller holds an unrelated role.
 * - Grants identical organization-wide authority independently to `founder_ceo` and `founder_cto`.
 * - Preserves individual Founder identity (`primaryRole = "founder_ceo" | "founder_cto"`) for audit attribution.
 * - Never checks email addresses for privilege resolution.
 * - Fails closed when permissions are missing or the user account is suspended.
 */
export async function assertPlatformPermission(
  required: PlatformPermissionCode | PlatformPermissionCode[],
  options?: {
    allowPlatformAdminOverride?: boolean;
    requireSensitiveAuth?: boolean;
    requireExplicitAssurance?: boolean;
    actionLabel?: string;
  }
): Promise<AuthorizedAdminContext> {
  const session = await assertAuthenticatedUser();
  const allowPlatformAdminOverride = options?.allowPlatformAdminOverride ?? true;

  if (!session.platformRoles || session.platformRoles.length === 0) {
    throw new ForbiddenError("Platform administrative authority is required for this action.");
  }

  const permissions = await resolveEffectivePlatformPermissions(session);
  const requiredList = Array.isArray(required) ? required : [required];

  const founder = resolveFounderIdentity(session);
  const isSuperAdmin = session.platformRoles.includes("super_admin");
  const hasPlatformAdmin =
    allowPlatformAdminOverride &&
    (founder.isFounder || isSuperAdmin || permissions.has("platform.admin"));

  const hasExplicitPermission = requiredList.some((perm) => permissions.has(perm));

  if (!hasExplicitPermission && !hasPlatformAdmin) {
    throw new ForbiddenError(
      `Insufficient platform permissions. Required: ${requiredList.join(" or ")}.`
    );
  }

  if (options?.requireSensitiveAuth) {
    assertSensitiveAdminAuth(session, {
      requireExplicitAssurance: options.requireExplicitAssurance,
      actionLabel: options.actionLabel,
    });
  }

  return {
    session,
    permissions,
    primaryRole: resolvePrimaryPlatformRole(session),
    founder,
  };
}

/**
 * Asserts that the caller holds Founder Authority (`founder_ceo` or `founder_cto`),
 * optionally enforcing MFA (AAL2) or fresh interactive authentication.
 */
export async function assertFounderAuthority(options?: {
  requireSensitiveAuth?: boolean;
  requireExplicitAssurance?: boolean;
  actionLabel?: string;
}): Promise<AuthorizedAdminContext> {
  const ctx = await assertPlatformPermission("founder.override", {
    allowPlatformAdminOverride: false,
    requireSensitiveAuth: options?.requireSensitiveAuth ?? true,
    requireExplicitAssurance: options?.requireExplicitAssurance ?? true,
    actionLabel: options?.actionLabel ?? "Founder Authority",
  });

  if (!ctx.founder.isFounder) {
    throw new ForbiddenError(
      "Founder Authority (founder_ceo or founder_cto) assigned in platform_role_assignments is required for this action."
    );
  }

  return ctx;
}

/**
 * Asserts baseline authenticated platform admin access (read-only console entry).
 * Requires at least one active seeded/DB platform role with at least one permission.
 */
export async function assertBaselineAdminAccess(): Promise<AuthorizedAdminContext> {
  const session = await assertAuthenticatedUser();
  if (!session.platformRoles || session.platformRoles.length === 0) {
    throw new ForbiddenError("Administrative authority is required for this action.");
  }
  const permissions = await resolveEffectivePlatformPermissions(session);
  const founder = resolveFounderIdentity(session);
  if (
    permissions.size === 0 &&
    !founder.isFounder &&
    !session.platformRoles.includes("super_admin")
  ) {
    throw new ForbiddenError("No active platform administrative permissions are assigned to this account.");
  }

  return {
    session,
    permissions,
    primaryRole: resolvePrimaryPlatformRole(session),
    founder,
  };
}

export { buildFounderAuditAttribution };

/**
 * Enforces the absolute non-self-verification invariant:
 * A showroom owner, active/historical member, or onboarding applicant must NEVER
 * approve, reject, suspend, or otherwise alter verification/selling status of their own showroom.
 */
export async function assertNotShowroomAffiliate(
  tx: Prisma.TransactionClient | PrismaClient,
  shopId: string,
  actorUserId: string
): Promise<void> {
  const [membership, application] = await Promise.all([
    tx.shopMembership.findFirst({
      where: {
        shopId,
        userId: actorUserId,
      },
      select: { id: true, role: true, status: true },
    }),
    tx.shopOnboardingApplication.findUnique({
      where: { shopId },
      select: { applicantUserId: true },
    }),
  ]);

  if (membership || application?.applicantUserId === actorUserId) {
    throw new ForbiddenError(
      "Conflict of interest: Showroom owners, members, and onboarding applicants cannot verify or modify the governance status of their own showroom."
    );
  }
}

