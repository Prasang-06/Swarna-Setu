import "server-only";
import { getServerEnv } from "@/lib/env.server";
import { logger } from "@/lib/logger";
import type { InviteDeliveryReport, StandardShopRole } from "./types";

export interface InvitationDispatchPayload {
  invitationId: string;
  shopId: string;
  shopDisplayName: string;
  invitedEmail: string;
  role: Exclude<StandardShopRole, "OWNER">;
  invitedByName: string;
  expiresAt: Date;
  acceptUrl: string;
  rawToken: string;
}

export type InvitationDeliveryTransport = (
  payload: InvitationDispatchPayload
) => Promise<InviteDeliveryReport>;

let customDeliveryTransport: InvitationDeliveryTransport | null = null;

/**
 * Registers or clears an injectable outbound email transport (primarily for
 * automated verification harnesses). Server responses and logs still never
 * expose raw tokens or accept URLs.
 */
export function setInvitationDeliveryTransport(
  transport: InvitationDeliveryTransport | null
): void {
  customDeliveryTransport = transport;
}

export function resolvePublicAppBaseUrl(): string {
  const env = getServerEnv();
  const configured =
    env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  return configured.replace(/\/+$/, "");
}

export function buildInvitationAcceptUrl(rawToken: string): string {
  const baseUrl = resolvePublicAppBaseUrl();
  return `${baseUrl}/seller/accept-invite?token=${encodeURIComponent(rawToken)}`;
}

export function isOutboundEmailConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.RESEND_API_KEY && env.TEAM_INVITE_FROM_EMAIL);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Attempts real outbound invitation delivery when configured.
 * STRICT RULE: Never simulates "sent" delivery if no provider is configured,
 * and NEVER logs raw tokens or full invitation links.
 */
export async function dispatchInvitationEmail(
  params: Omit<InvitationDispatchPayload, "acceptUrl">
): Promise<InviteDeliveryReport> {
  const attemptedAt = new Date().toISOString();
  const acceptUrl = buildInvitationAcceptUrl(params.rawToken);
  const fullPayload: InvitationDispatchPayload = {
    ...params,
    acceptUrl,
  };

  if (customDeliveryTransport) {
    try {
      return await customDeliveryTransport(fullPayload);
    } catch (error) {
      logger.warn("Invitation custom delivery transport failed", {
        invitationId: params.invitationId,
        shopId: params.shopId,
        errorMessage: error instanceof Error ? error.message : "Unknown delivery error",
      });
      return {
        status: "failed",
        provider: "custom_transport",
        attemptedAt,
        message: "Invitation recorded, but outbound email dispatch failed.",
      };
    }
  }

  const env = getServerEnv();
  if (env.RESEND_API_KEY && env.TEAM_INVITE_FROM_EMAIL) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.TEAM_INVITE_FROM_EMAIL,
          to: [params.invitedEmail],
          subject: `Showroom team invitation: ${params.shopDisplayName} (${params.role})`,
          html: `<p>You have been invited by <strong>${escapeHtml(params.invitedByName)}</strong> to join <strong>${escapeHtml(params.shopDisplayName)}</strong> on AURIVON as <strong>${escapeHtml(params.role)}</strong>.</p><p>Accept your invitation before ${escapeHtml(params.expiresAt.toUTCString())}:</p><p><a href="${escapeHtml(acceptUrl)}">Accept Showroom Invitation</a></p>`,
        }),
      });
      clearTimeout(timeout);

      if (res.ok) {
        logger.info("Sent showroom team invitation email", {
          invitationId: params.invitationId,
          shopId: params.shopId,
          provider: "resend",
        });
        return {
          status: "sent",
          provider: "resend",
          attemptedAt,
          message: "Invitation email dispatched to the invitee.",
        };
      }

      logger.warn("Resend invitation email API returned non-OK status", {
        invitationId: params.invitationId,
        shopId: params.shopId,
        status: res.status,
      });
      return {
        status: "failed",
        provider: "resend",
        attemptedAt,
        message: `Invitation created, but email provider returned HTTP ${res.status}.`,
      };
    } catch (error) {
      logger.warn("Resend invitation dispatch failed cleanly", {
        invitationId: params.invitationId,
        shopId: params.shopId,
        errorMessage: error instanceof Error ? error.message : "Network error",
      });
      return {
        status: "failed",
        provider: "resend",
        attemptedAt,
        message: "Invitation created, but outbound email delivery failed.",
      };
    }
  }

  // Honest fallback: never simulate success when no outbound email provider is configured
  logger.info("Team invitation persisted; outbound email delivery unavailable", {
    invitationId: params.invitationId,
    shopId: params.shopId,
    deliveryStatus: "provider_unavailable",
  });

  return {
    status: "provider_unavailable",
    provider: null,
    attemptedAt,
    message:
      "Outbound email delivery provider is not configured in this environment. Invitation saved safely in PENDING state without simulated delivery.",
  };
}

