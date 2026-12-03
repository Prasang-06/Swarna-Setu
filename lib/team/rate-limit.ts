import "server-only";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors/app-error";

export class RateLimitError extends AppError {
  constructor(message: string) {
    super(message, "RATE_LIMITED", 429);
  }
}

export const TEAM_INVITE_HOURLY_SHOP_LIMIT = 20;
export const TEAM_INVITE_RESEND_COOLDOWN_MS = 30_000;
export const TEAM_ACCEPT_FAILURE_WINDOW_MS = 15 * 60 * 1000;
export const TEAM_ACCEPT_FAILURE_LIMIT = 15;

const failedAcceptAttempts = new Map<string, number[]>();

/**
 * Enforces database-backed per-shop hourly invitation creation quota so owners
 * or compromised sessions cannot flood invitations.
 */
export async function enforceShopInviteCreationRateLimit(
  shopId: string,
  now: Date = new Date()
): Promise<void> {
  const windowStart = new Date(now.getTime() - 60 * 60 * 1000);
  const recentCount = await db.shopInvitation.count({
    where: {
      shopId,
      createdAt: { gte: windowStart },
    },
  });

  if (recentCount >= TEAM_INVITE_HOURLY_SHOP_LIMIT) {
    throw new RateLimitError(
      `Invitation rate limit exceeded (max ${TEAM_INVITE_HOURLY_SHOP_LIMIT} invitations per showroom per hour). Please wait before sending more.`
    );
  }
}

/**
 * Prevents rapid repeated resend/token-rotation spam on the same pending invitation.
 */
export function enforceInviteResendCooldown(
  lastUpdatedAt: Date,
  now: Date = new Date()
): void {
  const elapsedMs = now.getTime() - lastUpdatedAt.getTime();
  if (elapsedMs < TEAM_INVITE_RESEND_COOLDOWN_MS) {
    const remainingSec = Math.ceil((TEAM_INVITE_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
    throw new RateLimitError(
      `Please wait ${remainingSec}s before rotating and resending this invitation.`
    );
  }
}

/**
 * Bounded per-user acceptance failure throttle to frustrate brute-force token guessing.
 */
export function enforceAcceptanceAttemptRateLimit(
  actorKey: string,
  now: Date = new Date()
): void {
  const nowMs = now.getTime();
  const timestamps = (failedAcceptAttempts.get(actorKey) ?? []).filter(
    (ts) => nowMs - ts < TEAM_ACCEPT_FAILURE_WINDOW_MS
  );
  if (timestamps.length === 0) {
    failedAcceptAttempts.delete(actorKey);
    return;
  }
  failedAcceptAttempts.set(actorKey, timestamps);

  if (timestamps.length >= TEAM_ACCEPT_FAILURE_LIMIT) {
    throw new RateLimitError(
      "Too many failed invitation acceptance attempts. Please try again later."
    );
  }
}

export function recordAcceptanceFailure(actorKey: string, now: Date = new Date()): void {
  const nowMs = now.getTime();
  const recent = (failedAcceptAttempts.get(actorKey) ?? []).filter(
    (ts) => nowMs - ts < TEAM_ACCEPT_FAILURE_WINDOW_MS
  );
  recent.push(nowMs);
  failedAcceptAttempts.set(actorKey, recent);

  // Bound map size safely under heavy traffic
  if (failedAcceptAttempts.size > 5000) {
    const firstKey = failedAcceptAttempts.keys().next().value;
    if (firstKey) failedAcceptAttempts.delete(firstKey);
  }
}

export function clearAcceptanceFailures(actorKey: string): void {
  failedAcceptAttempts.delete(actorKey);
}

export function resetTeamRateLimitersForTests(): void {
  failedAcceptAttempts.clear();
}

