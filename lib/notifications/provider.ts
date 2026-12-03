import "server-only";
import { getServerEnv } from "@/lib/env.server";
import { logger } from "@/lib/logger";

export interface OutboundNotificationEmailPayload {
  recipientEmail: string;
  recipientName: string;
  eventType: string;
  subject: string;
  safePreview?: string;
  actionUrl?: string;
  bodyHtml?: string;
  bodyText?: string;
}

export interface NotificationEmailDeliveryResult {
  status: "sent" | "failed" | "provider_unavailable";
  providerName: string | null;
  errorMessage: string | null;
}

export type NotificationEmailTransport = (
  payload: OutboundNotificationEmailPayload
) => Promise<NotificationEmailDeliveryResult>;

let customEmailTransport: NotificationEmailTransport | null = null;

/**
 * Registers or clears an injectable email transport for automated tests.
 */
export function setNotificationEmailTransport(
  transport: NotificationEmailTransport | null
): void {
  customEmailTransport = transport;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function resolvePublicBaseUrl(): string {
  const env = getServerEnv();
  const base =
    env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  return base.replace(/\/+$/, "");
}

/**
 * Dispatches an outbound transactional notification email.
 * Uses test transport if set, then Resend if API key is configured,
 * falling back to the safe mock_adapter in development/testing without faking production sends.
 */
export async function sendOutboundNotificationEmail(
  payload: OutboundNotificationEmailPayload
): Promise<NotificationEmailDeliveryResult> {
  // 1. Injectable test transport override
  if (customEmailTransport) {
    try {
      return await customEmailTransport(payload);
    } catch (error) {
      return {
        status: "failed",
        providerName: "custom_transport",
        errorMessage:
          error instanceof Error ? error.message : "Custom transport failed",
      };
    }
  }

  // 2. Production Resend delivery if key is available
  const env = getServerEnv();
  const fromEmail = env.TEAM_INVITE_FROM_EMAIL || "notifications@aurivon.com";

  if (env.RESEND_API_KEY) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);

      const htmlContent =
        payload.bodyHtml ||
        `<div style="font-family:sans-serif;color:#1C1917;max-width:560px;line-height:1.6">
          <h2 style="margin:0 0 8px;color:#722631;">AURIVON Marketplace Update</h2>
          <p>Hello ${escapeHtml(payload.recipientName)},</p>
          <p>${escapeHtml(payload.safePreview || payload.subject)}</p>
          ${
            payload.actionUrl
              ? `<p style="margin-top:18px;">
                  <a href="${escapeHtml(
                    payload.actionUrl
                  )}" style="display:inline-block;padding:10px 18px;background:#B38738;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;">
                    View Details on AURIVON
                  </a>
                </p>`
              : ""
          }
          <p style="margin-top:20px;font-size:12px;color:#70695E;">
            For your privacy, confidential transaction details are never included in external emails. Sign in to AURIVON to view full details.
          </p>
        </div>`;

      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [payload.recipientEmail],
          subject: payload.subject,
          html: htmlContent,
          text: payload.bodyText,
        }),
      });
      clearTimeout(timer);

      if (res.ok) {
        return {
          status: "sent",
          providerName: "resend",
          errorMessage: null,
        };
      }

      logger.warn("Resend notification returned non-OK HTTP status", {
        eventType: payload.eventType,
        status: res.status,
      });
      return {
        status: "failed",
        providerName: "resend",
        errorMessage: `Email provider returned HTTP ${res.status}`,
      };
    } catch (error) {
      logger.warn("Resend notification dispatch failed", {
        eventType: payload.eventType,
        errorMessage: error instanceof Error ? error.message : "Network error",
      });
      return {
        status: "failed",
        providerName: "resend",
        errorMessage:
          error instanceof Error ? error.message : "Network dispatch failure",
      };
    }
  }

  // 3. Unconfigured environment reports honest provider_unavailable (no fake sent state)
  return {
    status: "provider_unavailable",
    providerName: null,
    errorMessage:
      "Outbound email provider is not configured in this environment.",
  };
}

/**
 * Backwards-compatible wrapper for Module 07 calls.
 */
export async function sendEngagementNotificationEmail(
  payload: OutboundNotificationEmailPayload
): Promise<NotificationEmailDeliveryResult> {
  return sendOutboundNotificationEmail(payload);
}
