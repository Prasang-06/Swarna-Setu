import { createHash, randomBytes } from "node:crypto";
import { DEFAULT_INVITATION_EXPIRY_HOURS } from "./roles";

/**
 * Cryptographic CSPRNG staff invitation token generator.
 * Produces 256 bits of entropy encoded in URL-safe base64url (43 chars).
 * Raw tokens MUST NEVER be stored in PostgreSQL, written to audit logs, or logged.
 */
export function generateInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Non-reversible SHA-256 hex digest persisted in `public.shop_invitations.token_hash`.
 */
export function hashInvitationToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function computeInvitationExpiry(
  hours: number = DEFAULT_INVITATION_EXPIRY_HOURS,
  now: Date = new Date()
): Date {
  const clampedHours = Math.max(1, Math.min(24 * 14, Math.floor(hours)));
  return new Date(now.getTime() + clampedHours * 60 * 60 * 1000);
}

