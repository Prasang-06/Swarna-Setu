import type {
  DbAssignableTeamRole,
  InvitationState,
  StandardShopRole,
} from "./types";

export const STANDARD_SHOP_ROLES = ["OWNER", "MANAGER", "STAFF"] as const;

export const INVITATION_STATES = ["PENDING", "ACCEPTED", "EXPIRED", "REVOKED"] as const;

export const DEFAULT_INVITATION_EXPIRY_HOURS = 72;

export const DECISION_08_OPEN_NOTICE =
  "Role & permission governance policy (Decision 08) remains open. Only the Showroom Owner can invite staff, assign roles, or revoke access. Manager and Staff roles default strictly to non-sensitive baseline read access unless explicit permissions are granted by policy.";

/**
 * Baseline read-only permissions allowed for non-owner active shop members (`MANAGER` / `STAFF`).
 * Write, pricing, quotation, PII enquiry, KYC, branch-write, and team management rights
 * ALWAYS fail closed unless explicitly granted (or restricted exclusively to OWNER).
 */
export const NON_OWNER_BASELINE_READ_OPERATIONS = new Set<string>([
  "catalogue.read",
  "orders.read",
  "inventory.read",
]);

/**
 * Operations reserved strictly for verified Showroom Owners (`OWNER`).
 * Non-owners cannot obtain implicit or self-escalated access to these operations.
 */
export const OWNER_ONLY_OPERATIONS = new Set<string>([
  "team.manage",
  "staff.invite",
  "staff.role_change",
  "staff.revoke",
]);

/**
 * Maps PostgreSQL `shop_memberships.role` values onto the standardized 04D role model.
 * Legacy specialty staff codes (`catalogue_staff`, `order_staff`, `finance_staff`) map
 * conservatively to `STAFF` without elevating privileges.
 */
export function toStandardShopRole(dbRole: string | null | undefined): StandardShopRole {
  const normalized = (dbRole ?? "").trim().toLowerCase();
  if (normalized === "owner") return "OWNER";
  if (normalized === "manager") return "MANAGER";
  return "STAFF";
}

/**
 * Validates and converts an assignable team role (`MANAGER` or `STAFF`) into PostgreSQL
 * `shop_memberships.role` / `shop_invitations.role` representation.
 * Rejects `OWNER` or unapproved role names.
 */
export function parseAssignableTeamRole(input: string): DbAssignableTeamRole | null {
  const normalized = (input ?? "").trim().toUpperCase();
  if (normalized === "MANAGER") return "manager";
  if (normalized === "STAFF") return "staff";
  return null;
}

export function normalizeEmailAddress(email: string): string {
  return email.trim().toLowerCase();
}

export function resolveEffectiveInvitationStatus(
  rawStatus: string,
  expiresAt: Date,
  now: Date = new Date()
): InvitationState {
  const clean = rawStatus.trim().toUpperCase();
  if (clean === "ACCEPTED") return "ACCEPTED";
  if (clean === "REVOKED") return "REVOKED";
  if (clean === "EXPIRED") return "EXPIRED";
  if (clean === "PENDING") {
    return now.getTime() >= expiresAt.getTime() ? "EXPIRED" : "PENDING";
  }
  return "EXPIRED";
}

