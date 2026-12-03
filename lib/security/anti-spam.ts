import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { ValidationError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import { checkRateLimit, resolveClientIp } from "@/lib/security/rate-limiter";
import { RateLimitError } from "@/lib/team/rate-limit";

async function safeGetRequestIp(): Promise<string> {
  try {
    const hdrs = await headers();
    return resolveClientIp(hdrs);
  } catch {
    return "test-runtime";
  }
}

/**
 * Verifies an invisible form honeypot trap field is empty.
 * Rejects automated spam submissions with a generic validation error.
 */
export function assertHoneypotClean(honeypotValue: unknown, context: string): void {
  if (typeof honeypotValue === "string" && honeypotValue.trim().length > 0) {
    logger.warn("Automated form submission rejected by honeypot", { context });
    throw new ValidationError("Submission could not be processed. Please review the form and try again.");
  }
}

/**
 * Enforces sliding-window rate limiting across public and authentication endpoints.
 */
export async function enforceActionRateLimit(params: {
  namespace: string;
  keySuffix?: string;
  limit: number;
  windowMs: number;
  message: string;
}): Promise<void> {
  const ip = await safeGetRequestIp();
  const compositeKey = `${params.namespace}:${ip}${params.keySuffix ? `:${params.keySuffix}` : ""}`;
  const res = checkRateLimit(compositeKey, params.limit, params.windowMs);
  if (!res.success) {
    logger.warn("Rate limit triggered", {
      namespace: params.namespace,
      limit: params.limit,
    });
    throw new RateLimitError(params.message);
  }
}

/**
 * Suppresses accidental double-submits or scripted replay bursts for identical payloads.
 */
export function enforceDuplicatePayloadThrottle(
  namespace: string,
  parts: Array<string | null | undefined>,
  windowMs = 60_000,
  message = "This submission was already received moments ago. Please wait before submitting again."
): void {
  const digest = createHash("sha256")
    .update(parts.map((p) => (p ?? "").trim().toLowerCase()).join("|"))
    .digest("hex")
    .slice(0, 24);
  const res = checkRateLimit(`dedup:${namespace}:${digest}`, 1, windowMs);
  if (!res.success) {
    throw new RateLimitError(message);
  }
}

/**
 * Optional Cloudflare Turnstile verification when `TURNSTILE_SECRET_KEY` is configured.
 * Fails open with `{ configured: false }` when CAPTCHA credentials are intentionally unset.
 */
export async function verifyOptionalTurnstileToken(token?: string | null): Promise<{
  verified: boolean;
  configured: boolean;
}> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { verified: true, configured: false };
  }
  if (!token || !token.trim()) {
    return { verified: false, configured: true };
  }

  try {
    const ip = await safeGetRequestIp();
    const body = new URLSearchParams({
      secret,
      response: token.trim(),
      ...(ip && ip !== "test-runtime" ? { remoteip: ip } : {}),
    });
    const resp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
    });
    if (!resp.ok) {
      return { verified: false, configured: true };
    }
    const json = (await resp.json()) as { success?: boolean };
    return { verified: Boolean(json.success), configured: true };
  } catch (err) {
    logger.error("Turnstile verification request failed", err);
    return { verified: false, configured: true };
  }
}
