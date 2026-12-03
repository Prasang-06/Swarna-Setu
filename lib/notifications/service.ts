import "server-only";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { Prisma } from "@prisma/client";
import {
  sendOutboundNotificationEmail,
  sendEngagementNotificationEmail,
  resolvePublicBaseUrl,
} from "./provider";
import { renderMarketplaceEmail } from "./templates";
import {
  MarketplaceNotificationEvent,
  NotificationCategory,
  SerializedNotificationPreference,
  OutboxProcessingResult,
} from "./types";

export const ENGAGEMENT_NOTIFICATION_EVENTS = [
  "new_enquiry",
  "new_custom_request",
  "seller_response",
  "quotation_issued",
  "quotation_revised",
  "quotation_accepted",
  "quotation_declined",
  "quotation_revision_requested",
  "quotation_withdrawn",
] as const;

export type EngagementNotificationEvent =
  (typeof ENGAGEMENT_NOTIFICATION_EVENTS)[number];

export function resolveNotificationCategory(
  eventType: MarketplaceNotificationEvent | EngagementNotificationEvent | string
): NotificationCategory {
  switch (eventType) {
    case "new_enquiry":
    case "seller_response":
      return "enquiry";

    case "new_custom_request":
      return "custom_request";

    case "quotation_issued":
    case "quotation_revised":
    case "quotation_accepted":
    case "quotation_declined":
    case "quotation_revision_requested":
    case "quotation_withdrawn":
      return "quotation";

    case "order_created":
    case "order_status_changed":
    case "order_ready_for_collection":
    case "order_collected":
    case "order_cancelled":
    case "order_dispute_opened":
      return "order";

    case "order_payment_confirmed":
    case "order_refund_issued":
    case "subscription_activated":
    case "subscription_renewal_approaching":
    case "subscription_payment_success":
    case "subscription_payment_failed":
    case "subscription_grace_period":
    case "subscription_cancelled":
    case "subscription_expired":
    case "subscription_upgraded":
    case "subscription_downgraded":
      return "payment";

    case "subscription_suspended":
      return "moderation";

    case "inventory_low_stock":
    case "inventory_out_of_stock":
      return "inventory";

    case "showroom_application_submitted":
    case "showroom_application_approved":
    case "showroom_application_rejected":
    case "showroom_application_revision_required":
    case "showroom_kyc_approved":
    case "showroom_kyc_rejected":
    case "showroom_staff_invited":
    case "product_created_review":
    case "product_approved":
    case "product_rejected":
    case "account_suspended":
    case "account_activated":
    case "showroom_suspended":
      return "moderation";

    case "security_alert":
    case "login_new_device":
    case "password_changed":
      return "security";

    case "admin_broadcast":
      return "broadcast";

    default:
      return "enquiry";
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
  );
}

function sanitizePreviewText(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

export async function getUserNotificationPreferences(
  userId: string
): Promise<SerializedNotificationPreference> {
  const existing = await db.notificationPreference.findUnique({
    where: { userId },
  });

  if (existing) {
    return {
      userId: existing.userId,
      inAppEnabled: existing.inAppEnabled,
      emailEnabled: existing.emailEnabled,
      enquiryUpdates: existing.enquiryUpdates,
      customRequestUpdates: existing.customRequestUpdates,
      quotationUpdates: existing.quotationUpdates,
      orderUpdates: existing.orderUpdates,
      paymentUpdates: existing.paymentUpdates,
      inventoryAlerts: existing.inventoryAlerts,
      moderationAlerts: existing.moderationAlerts,
      securityAlerts: true, // Mandatory security alerts are always locked to true
      updatedAt: existing.updatedAt.toISOString(),
    };
  }

  return {
    userId,
    inAppEnabled: true,
    emailEnabled: true,
    enquiryUpdates: true,
    customRequestUpdates: true,
    quotationUpdates: true,
    orderUpdates: true,
    paymentUpdates: true,
    inventoryAlerts: true,
    moderationAlerts: true,
    securityAlerts: true,
    updatedAt: new Date().toISOString(),
  };
}

export interface DispatchMarketplaceNotificationParams {
  recipientUserId: string;
  recipientShopId?: string | null;
  eventType: MarketplaceNotificationEvent | EngagementNotificationEvent | string;
  category?: NotificationCategory;
  entityType: string;
  entityId: string;
  title: string;
  safePreview: string;
  targetPath: string;
  idempotencyBaseKey: string;
  additionalDetails?: Record<string, string>;
}

/**
 * Dispatches an idempotent in-app notification and queues an email in the outbox.
 * Fails closed on suspended accounts.
 * Security alerts are mandatory and cannot be disabled by ordinary preference opt-outs.
 * Best effort: exceptions never crash caller's primary transaction.
 */
export async function dispatchMarketplaceNotification(
  params: DispatchMarketplaceNotificationParams
): Promise<void> {
  try {
    const profile = await db.profile.findUnique({
      where: { id: params.recipientUserId },
      select: { id: true, displayName: true, email: true, accountStatus: true },
    });

    if (!profile || profile.accountStatus !== "active") {
      return;
    }

    const category =
      params.category ?? resolveNotificationCategory(params.eventType);
    const prefs = await getUserNotificationPreferences(params.recipientUserId);

    // Security alerts are mandatory and bypass all opt-out toggles
    const isSecurityAlert = category === "security";

    const isCategoryInAppEnabled = (() => {
      if (isSecurityAlert) return true;
      if (!prefs.inAppEnabled) return false;
      switch (category) {
        case "enquiry":
          return prefs.enquiryUpdates;
        case "custom_request":
          return prefs.customRequestUpdates;
        case "quotation":
          return prefs.quotationUpdates;
        case "order":
          return prefs.orderUpdates;
        case "payment":
          return prefs.paymentUpdates;
        case "inventory":
          return prefs.inventoryAlerts;
        case "moderation":
          return prefs.moderationAlerts;
        case "broadcast":
          return true;
        default:
          return true;
      }
    })();

    const isCategoryEmailEnabled = (() => {
      if (isSecurityAlert) return true;
      if (!prefs.emailEnabled) return false;
      switch (category) {
        case "enquiry":
          return prefs.enquiryUpdates;
        case "custom_request":
          return prefs.customRequestUpdates;
        case "quotation":
          return prefs.quotationUpdates;
        case "order":
          return prefs.orderUpdates;
        case "payment":
          return prefs.paymentUpdates;
        case "inventory":
          return prefs.inventoryAlerts;
        case "moderation":
          return prefs.moderationAlerts;
        case "broadcast":
          return true;
        default:
          return true;
      }
    })();

    const safeTitle = sanitizePreviewText(params.title).slice(0, 120);
    const safePreview = sanitizePreviewText(params.safePreview);

    // 1. In-app notification creation
    const inAppKey = `${params.idempotencyBaseKey}:${params.recipientUserId}:in_app`;
    const inAppStatus = isCategoryInAppEnabled ? "stored" : "skipped_preference";

    let createdNotificationId: string | null = null;

    try {
      const createdNotification = await db.notification.create({
        data: {
          recipientUserId: params.recipientUserId,
          recipientShopId: params.recipientShopId ?? null,
          eventType: params.eventType,
          entityType: params.entityType,
          entityId: params.entityId,
          title: safeTitle,
          safePreview,
          targetPath: params.targetPath,
          idempotencyKey: inAppKey,
          deliveryChannel: "in_app",
          deliveryStatus: inAppStatus,
        },
      });
      createdNotificationId = createdNotification.id;
    } catch (err) {
      if (!isUniqueConstraintError(err)) {
        logger.warn("Failed to persist in-app notification", {
          eventType: params.eventType,
          entityId: params.entityId,
          errorMessage: err instanceof Error ? err.message : "DB write failed",
        });
      }
    }

    // 2. Email outbox persistence
    if (!profile.email) {
      return;
    }

    const outboxKey = `${params.idempotencyBaseKey}:${params.recipientUserId}:outbox`;
    const existingOutbox = await db.notificationOutbox.findUnique({
      where: { idempotencyKey: outboxKey },
      select: { id: true },
    });
    if (existingOutbox) {
      return;
    }

    const rendered = renderMarketplaceEmail({
      recipientName: profile.displayName || "AURIVON Member",
      eventType: params.eventType,
      title: safeTitle,
      safePreview,
      targetPath: params.targetPath,
      additionalDetails: params.additionalDetails,
    });

    const outboxStatus = isCategoryEmailEnabled ? "pending" : "skipped_preference";

    try {
      await db.notificationOutbox.create({
        data: {
          notificationId: createdNotificationId,
          recipientUserId: params.recipientUserId,
          recipientEmail: profile.email,
          recipientName: profile.displayName || null,
          eventType: params.eventType,
          category,
          subject: rendered.subject,
          bodyHtml: rendered.html,
          bodyText: rendered.text,
          status: outboxStatus,
          provider: "mock_adapter",
          nextRetryAt: isCategoryEmailEnabled ? new Date() : null,
          idempotencyKey: outboxKey,
        },
      });
    } catch (err) {
      if (!isUniqueConstraintError(err)) {
        logger.warn("Failed to persist outbox notification", {
          outboxKey,
          errorMessage: err instanceof Error ? err.message : "DB write failed",
        });
      }
    }

    // 3. Email delivery ledger channel for backwards compatibility
    const emailKey = `${params.idempotencyBaseKey}:${params.recipientUserId}:email`;
    if (!isCategoryEmailEnabled) {
      try {
        await db.notification.create({
          data: {
            recipientUserId: params.recipientUserId,
            recipientShopId: params.recipientShopId ?? null,
            eventType: params.eventType,
            entityType: params.entityType,
            entityId: params.entityId,
            title: safeTitle,
            safePreview,
            targetPath: params.targetPath,
            idempotencyKey: emailKey,
            deliveryChannel: "email",
            deliveryStatus: "skipped_preference",
            providerName: null,
          },
        });
      } catch (err) {
        if (!isUniqueConstraintError(err)) {
          logger.warn("Failed to persist skipped email notification", { emailKey });
        }
      }
    } else {
      const delivery = await sendOutboundNotificationEmail({
        recipientEmail: profile.email,
        recipientName: profile.displayName || "AURIVON Member",
        eventType: params.eventType,
        subject: rendered.subject,
        safePreview,
        bodyHtml: rendered.html,
        bodyText: rendered.text,
      });

      try {
        await db.notification.create({
          data: {
            recipientUserId: params.recipientUserId,
            recipientShopId: params.recipientShopId ?? null,
            eventType: params.eventType,
            entityType: params.entityType,
            entityId: params.entityId,
            title: safeTitle,
            safePreview,
            targetPath: params.targetPath,
            idempotencyKey: emailKey,
            deliveryChannel: "email",
            deliveryStatus: delivery.status,
            providerName: delivery.providerName,
            providerError: delivery.errorMessage,
          },
        });
      } catch (err) {
        if (!isUniqueConstraintError(err)) {
          logger.warn("Failed to persist email delivery ledger notification", {
            emailKey,
            errorMessage: err instanceof Error ? err.message : "DB write failed",
          });
        }
      }
    }
  } catch (err) {
    logger.warn("Notification dispatch encountered unexpected error", {
      eventType: params.eventType,
      entityId: params.entityId,
      errorMessage: err instanceof Error ? err.message : "Unknown error",
    });
  }
}

/**
 * Backwards compatibility alias for Module 07 calls.
 */
export async function dispatchUserNotification(
  params: DispatchMarketplaceNotificationParams
): Promise<void> {
  return dispatchMarketplaceNotification(params);
}

/**
 * Finds active showroom staff members with designated permissions.
 */
export async function resolveShopStaffNotificationRecipients(
  shopId: string,
  permissionCodes: string[]
): Promise<string[]> {
  const memberships = await db.shopMembership.findMany({
    where: {
      shopId,
      status: "active",
      revokedAt: null,
      user: {
        accountStatus: "active",
      },
      OR: [
        { role: "owner" },
        {
          permissions: {
            some: {
              permission: {
                code: {
                  in: permissionCodes,
                },
              },
            },
          },
        },
      ],
    },
    select: {
      userId: true,
    },
  });

  return Array.from(new Set(memberships.map((m) => m.userId)));
}

/**
 * Backwards compatible helper for showroom engagement notifications.
 */
export async function resolvePermittedShopNotificationRecipients(
  shopId: string
): Promise<string[]> {
  return resolveShopStaffNotificationRecipients(shopId, [
    "enquiries.read",
    "enquiries.manage",
    "enquiries.assign",
    "quotations.read",
    "quotations.manage",
  ]);
}

export async function dispatchShopEngagementNotifications(
  params: Omit<DispatchMarketplaceNotificationParams, "recipientUserId" | "recipientShopId"> & {
    shopId: string;
  }
): Promise<void> {
  const recipients = await resolvePermittedShopNotificationRecipients(params.shopId);
  await Promise.all(
    recipients.map((userId) =>
      dispatchMarketplaceNotification({
        ...params,
        recipientUserId: userId,
        recipientShopId: params.shopId,
      })
    )
  );
}

export async function dispatchShopStaffNotification(
  shopId: string,
  permissionCodes: string[],
  params: Omit<DispatchMarketplaceNotificationParams, "recipientUserId" | "recipientShopId">
): Promise<void> {
  const recipients = await resolveShopStaffNotificationRecipients(
    shopId,
    permissionCodes
  );
  await Promise.all(
    recipients.map((userId) =>
      dispatchMarketplaceNotification({
        ...params,
        recipientUserId: userId,
        recipientShopId: shopId,
      })
    )
  );
}

/**
 * Processes queued outbound email entries in `notification_outbox` with exponential backoff.
 */
export async function processOutboxQueue(options?: {
  batchSize?: number;
  maxAttempts?: number;
}): Promise<OutboxProcessingResult> {
  const batchSize = options?.batchSize ?? 20;
  const maxAttempts = options?.maxAttempts ?? 3;
  const now = new Date();

  // Find pending or failed messages ready for dispatch
  const pendingEntries = await db.notificationOutbox.findMany({
    where: {
      status: { in: ["pending", "failed"] },
      attempts: { lt: maxAttempts },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    orderBy: [{ nextRetryAt: "asc" }, { createdAt: "asc" }],
    take: batchSize,
  });

  let deliveredCount = 0;
  let failedCount = 0;
  let deadLetterCount = 0;
  let skippedCount = 0;

  for (const entry of pendingEntries) {
    if (entry.status === "skipped_preference") {
      skippedCount++;
      continue;
    }

    // Atomically transition to 'sending'
    await db.notificationOutbox.update({
      where: { id: entry.id },
      data: { status: "sending", lastAttemptAt: new Date() },
    });

    try {
      const delivery = await sendOutboundNotificationEmail({
        recipientEmail: entry.recipientEmail,
        recipientName: entry.recipientName || "AURIVON Member",
        eventType: entry.eventType,
        subject: entry.subject,
        bodyHtml: entry.bodyHtml,
        bodyText: entry.bodyText,
      });

      if (delivery.status === "sent") {
        await db.notificationOutbox.update({
          where: { id: entry.id },
          data: {
            status: "delivered",
            deliveredAt: new Date(),
            provider: delivery.providerName || "mock_adapter",
            attempts: entry.attempts + 1,
            lastError: null,
          },
        });
        deliveredCount++;
      } else {
        const nextAttempts = entry.attempts + 1;
        const isDeadLetter = nextAttempts >= maxAttempts;
        // Bounded exponential backoff: 2^attempts minutes (e.g. 2m, 4m, 8m)
        const backoffMinutes = Math.pow(2, nextAttempts);
        const nextRetry = isDeadLetter
          ? null
          : new Date(Date.now() + backoffMinutes * 60 * 1000);

        await db.notificationOutbox.update({
          where: { id: entry.id },
          data: {
            status: isDeadLetter ? "dead_letter" : "failed",
            attempts: nextAttempts,
            nextRetryAt: nextRetry,
            provider: delivery.providerName || "mock_adapter",
            lastError: delivery.errorMessage || "Delivery failed",
          },
        });

        if (isDeadLetter) {
          deadLetterCount++;
        } else {
          failedCount++;
        }
      }
    } catch (err) {
      const nextAttempts = entry.attempts + 1;
      const isDeadLetter = nextAttempts >= maxAttempts;
      const backoffMinutes = Math.pow(2, nextAttempts);
      const nextRetry = isDeadLetter
        ? null
        : new Date(Date.now() + backoffMinutes * 60 * 1000);

      await db.notificationOutbox.update({
        where: { id: entry.id },
        data: {
          status: isDeadLetter ? "dead_letter" : "failed",
          attempts: nextAttempts,
          nextRetryAt: nextRetry,
          lastError: err instanceof Error ? err.message : "Dispatch error",
        },
      });

      if (isDeadLetter) {
        deadLetterCount++;
      } else {
        failedCount++;
      }
    }
  }

  return {
    totalExamined: pendingEntries.length,
    deliveredCount,
    failedCount,
    deadLetterCount,
    skippedCount,
  };
}
