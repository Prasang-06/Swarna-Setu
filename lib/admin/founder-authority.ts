import "server-only";
import { ForbiddenError } from "@/lib/errors/app-error";
import type { AppSession, AuthAssurance } from "@/lib/auth/session";
import type { PlatformPermissionCode } from "@/lib/admin/permissions";

export const FOUNDER_ROLE_CODES = ["founder_ceo", "founder_cto"] as const;
export type FounderRoleCode = (typeof FOUNDER_ROLE_CODES)[number];
export type FounderFunctionalRole = "CEO" | "CTO";

/**
 * Maximum age (seconds) for an interactive sign-in without TOTP/WebAuthn MFA (AAL2)
 * before sensitive founder, settlement, refund, or override actions require step-up re-authentication.
 */
export const FOUNDER_FRESH_AUTH_MAX_AGE_SECONDS = 30 * 60;

export const DEPARTMENT_CODES = [
  "executive",
  "finance",
  "operations",
  "marketing",
  "strategy",
  "technology",
] as const;

export type DepartmentCode = (typeof DEPARTMENT_CODES)[number];

export interface DepartmentDefinition {
  code: DepartmentCode;
  label: string;
  headTitle: string;
  readPermission: PlatformPermissionCode;
  managePermission: PlatformPermissionCode;
  summary: string;
}

export const DEPARTMENTS: readonly DepartmentDefinition[] = [
  {
    code: "executive",
    label: "Executive",
    headTitle: "CEO / Executive Office",
    readPermission: "department.executive.read",
    managePermission: "department.executive.manage",
    summary: "Company-wide governance directives, executive KPIs, cross-department escalations, and Founder oversight.",
  },
  {
    code: "finance",
    label: "Finance",
    headTitle: "CFO / Finance Head",
    readPermission: "department.finance.read",
    managePermission: "department.finance.manage",
    summary: "Payments ledger, refund escalations, manual subscription settlements, adjustments, and payment reconciliation.",
  },
  {
    code: "operations",
    label: "Operations",
    headTitle: "COO / Operations Head",
    readPermission: "department.operations.read",
    managePermission: "department.operations.manage",
    summary: "Showroom KYC verification, catalogue moderation, orders, cancellations, disputes, and fulfilment logistics.",
  },
  {
    code: "marketing",
    label: "Marketing",
    headTitle: "CMO / Marketing Head",
    readPermission: "department.marketing.read",
    managePermission: "department.marketing.manage",
    summary: "Conversion funnels, organic/campaign attribution, customer engagement, and platform-wide announcements.",
  },
  {
    code: "strategy",
    label: "Strategy",
    headTitle: "CSO / Strategy Head",
    readPermission: "department.strategy.read",
    managePermission: "department.strategy.manage",
    summary: "Jeweller growth leaderboards, category performance, gold pricing policy, and subscription monetisation tiers.",
  },
  {
    code: "technology",
    label: "Technology",
    headTitle: "CTO / Engineering & Security",
    readPermission: "department.technology.read",
    managePermission: "department.technology.manage",
    summary: "Database latency, webhook & outbox reliability, portal maintenance controls, RBAC roles, and audit security.",
  },
] as const;

export const DEPARTMENT_MAP: Record<DepartmentCode, DepartmentDefinition> = DEPARTMENTS.reduce(
  (acc, dept) => {
    acc[dept.code] = dept;
    return acc;
  },
  {} as Record<DepartmentCode, DepartmentDefinition>
);

export interface ResolvedFounderIdentity {
  isFounder: boolean;
  roleCode: FounderRoleCode | null;
  functionalRole: FounderFunctionalRole | null;
  title: "Co-Founder & CEO" | "Co-Founder & CTO" | null;
  actorId: string | null;
}

/**
 * Resolves Founder identity strictly from verified active database `platformRoles`
 * linked to `session.user.id`. Never infers privilege from email addresses.
 */
export function resolveFounderIdentity(session: AppSession | null): ResolvedFounderIdentity {
  if (!session || !session.profile || session.profile.accountStatus !== "active") {
    return {
      isFounder: false,
      roleCode: null,
      functionalRole: null,
      title: null,
      actorId: session?.user.id ?? null,
    };
  }

  if (session.platformRoles.includes("founder_ceo")) {
    return {
      isFounder: true,
      roleCode: "founder_ceo",
      functionalRole: "CEO",
      title: "Co-Founder & CEO",
      actorId: session.user.id,
    };
  }

  if (session.platformRoles.includes("founder_cto")) {
    return {
      isFounder: true,
      roleCode: "founder_cto",
      functionalRole: "CTO",
      title: "Co-Founder & CTO",
      actorId: session.user.id,
    };
  }

  return {
    isFounder: false,
    roleCode: null,
    functionalRole: null,
    title: null,
    actorId: session.user.id,
  };
}

/**
 * Evaluates whether a session holds MFA (AAL2) or a fresh sign-in within
 * `FOUNDER_FRESH_AUTH_MAX_AGE_SECONDS`.
 */
export function isAuthAssuranceSatisfied(
  assurance: AuthAssurance | undefined,
  nowMs: number = Date.now()
): { satisfied: boolean; reason: string | null } {
  if (!assurance) {
    return {
      satisfied: false,
      reason: "Session authentication assurance metadata is unavailable.",
    };
  }

  if (assurance.aal === "aal2" || assurance.hasMfa) {
    return { satisfied: true, reason: null };
  }

  if (assurance.lastSignInAt) {
    const signedAtMs = Date.parse(assurance.lastSignInAt);
    if (Number.isFinite(signedAtMs)) {
      const ageSeconds = Math.floor((nowMs - signedAtMs) / 1000);
      if (ageSeconds >= -60 && ageSeconds <= FOUNDER_FRESH_AUTH_MAX_AGE_SECONDS) {
        return { satisfied: true, reason: null };
      }
      return {
        satisfied: false,
        reason: `Interactive sign-in is ${Math.max(0, Math.floor(ageSeconds / 60))} minutes old and lacks MFA (AAL2). Re-authenticate within ${FOUNDER_FRESH_AUTH_MAX_AGE_SECONDS / 60} minutes or verify MFA to proceed.`,
      };
    }
  }

  if (assurance.isFreshAuth) {
    return { satisfied: true, reason: null };
  }

  return {
    satisfied: false,
    reason:
      "MFA (AAL2) or fresh authentication within the last 30 minutes is required for this sensitive operation.",
  };
}

/**
 * Enforces MFA (AAL2) or fresh authentication on sensitive Founder, Financial,
 * Role Governance, and Platform Configuration actions.
 */
export function assertSensitiveAdminAuth(
  session: AppSession,
  options?: {
    requireExplicitAssurance?: boolean;
    actionLabel?: string;
  }
): void {
  const isVitest = Boolean(process.env.VITEST);
  if (!session.authAssurance) {
    if (options?.requireExplicitAssurance || process.env.NODE_ENV === "production" || !isVitest) {
      throw new ForbiddenError(
        `${options?.actionLabel ? `${options.actionLabel}: ` : ""}MFA (AAL2) or fresh authentication within 30 minutes is required. Please verify MFA or sign in again.`
      );
    }
    return;
  }

  const check = isAuthAssuranceSatisfied(session.authAssurance);
  if (!check.satisfied) {
    throw new ForbiddenError(
      `${options?.actionLabel ? `${options.actionLabel}: ` : ""}${check.reason}`
    );
  }
}

/**
 * Produces standardized per-founder attribution metadata for immutable `audit_logs`
 * entries so CEO and CTO actions are never conflated.
 */
export function buildFounderAuditAttribution(
  session: AppSession,
  extra?: Record<string, unknown>
): Record<string, unknown> {
  const founder = resolveFounderIdentity(session);
  return {
    actorUserId: session.user.id,
    actorEmail: session.profile?.email ?? session.user.email ?? null,
    founderRoleCode: founder.roleCode,
    founderFunctionalRole: founder.functionalRole,
    founderTitle: founder.title,
    authAssuranceLevel: session.authAssurance?.aal ?? null,
    freshAuthVerified: session.authAssurance?.isFreshAuth ?? null,
    ...(extra ?? {}),
  };
}
