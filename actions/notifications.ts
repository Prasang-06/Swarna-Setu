"use server";

import "server-only";
import { db } from "@/lib/db";
import { assertAuthenticatedUser } from "@/lib/auth/action-auth";
import { assertPlatformPermission, sanitizeAuditMetadata } from "@/lib/admin/permissions";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import { AppError, ValidationError } from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import {
  notificationPreferencesInputSchema,
  adminBroadcastInputSchema,
  processOutboxInputSchema,
  retryOutboxInputSchema,
} from "@/lib/notifications/schemas";
import {
  getUserNotificationPreferences,
  processOutboxQueue,
  dispatchMarketplaceNotification,
} from "@/lib/notifications/service";
import type {
  SerializedNotification,
  SerializedNotificationPreference,
  SerializedOutboxEntry,
  SerializedAdminBroadcast,
  OutboxProcessingResult,
} from "@/lib/notifications/types";
import { randomUUID } from "crypto";

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

export async function listMyNotificationsAction(params?: {
  page?: number;
  limit?: number;
  unreadOnly?: boolean;
}): Promise<
  ActionResponse<PaginatedResult<SerializedNotification> & { unreadCount: number }>
> {
  try {
    const session = await assertAuthenticatedUser();
    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(5, params?.limit ?? 15));
    const skip = (page - 1) * limit;

    const where = {
      recipientUserId: session.user.id,
      deliveryChannel: "in_app",
      deliveryStatus: { not: "skipped_preference" },
      ...(params?.unreadOnly ? { readAt: null } : {}),
    };

    const [totalCount, unreadCount, rows] = await Promise.all([
      db.notification.count({ where }),
      db.notification.count({
        where: {
          recipientUserId: session.user.id,
          deliveryChannel: "in_app",
          deliveryStatus: { not: "skipped_preference" },
          readAt: null,
        },
      }),
      db.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
    ]);

    return successResponse({
      items: rows.map((r) => ({
        id: r.id,
        eventType: r.eventType,
        entityType: r.entityType,
        entityId: r.entityId,
        title: r.title,
        safePreview: r.safePreview,
        targetPath: r.targetPath,
        deliveryChannel: r.deliveryChannel,
        deliveryStatus: r.deliveryStatus,
        readAt: r.readAt ? r.readAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
      })),
      totalCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
      unreadCount,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function markNotificationReadAction(
  notificationId: string
): Promise<ActionResponse<{ id: string; readAt: string }>> {
  try {
    const session = await assertAuthenticatedUser();
    const now = new Date();
    const res = await db.notification.updateMany({
      where: {
        id: notificationId,
        recipientUserId: session.user.id,
        readAt: null,
      },
      data: { readAt: now },
    });

    if (res.count === 0) {
      const existing = await db.notification.findFirst({
        where: { id: notificationId, recipientUserId: session.user.id },
        select: { id: true, readAt: true },
      });
      if (!existing) {
        throw new ValidationError("Notification not found.");
      }
      return successResponse({
        id: existing.id,
        readAt: (existing.readAt ?? now).toISOString(),
      });
    }

    return successResponse({
      id: notificationId,
      readAt: now.toISOString(),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function markAllNotificationsReadAction(): Promise<
  ActionResponse<{ markedCount: number }>
> {
  try {
    const session = await assertAuthenticatedUser();
    const res = await db.notification.updateMany({
      where: {
        recipientUserId: session.user.id,
        deliveryChannel: "in_app",
        readAt: null,
      },
      data: { readAt: new Date() },
    });

    return successResponse({ markedCount: res.count });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function getMyNotificationPreferencesAction(): Promise<
  ActionResponse<SerializedNotificationPreference>
> {
  try {
    const session = await assertAuthenticatedUser();
    const prefs = await getUserNotificationPreferences(session.user.id);
    return successResponse(prefs);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function updateMyNotificationPreferencesAction(
  rawInput: unknown
): Promise<ActionResponse<SerializedNotificationPreference>> {
  try {
    const session = await assertAuthenticatedUser();
    const parsed = notificationPreferencesInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Notification preference validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    // Enforce mandatory security alerts: always true
    const saved = await db.notificationPreference.upsert({
      where: { userId: session.user.id },
      create: {
        userId: session.user.id,
        inAppEnabled: parsed.data.inAppEnabled,
        emailEnabled: parsed.data.emailEnabled,
        enquiryUpdates: parsed.data.enquiryUpdates,
        customRequestUpdates: parsed.data.customRequestUpdates,
        quotationUpdates: parsed.data.quotationUpdates,
        orderUpdates: parsed.data.orderUpdates,
        paymentUpdates: parsed.data.paymentUpdates,
        inventoryAlerts: parsed.data.inventoryAlerts,
        moderationAlerts: parsed.data.moderationAlerts,
        securityAlerts: true,
      },
      update: {
        inAppEnabled: parsed.data.inAppEnabled,
        emailEnabled: parsed.data.emailEnabled,
        enquiryUpdates: parsed.data.enquiryUpdates,
        customRequestUpdates: parsed.data.customRequestUpdates,
        quotationUpdates: parsed.data.quotationUpdates,
        orderUpdates: parsed.data.orderUpdates,
        paymentUpdates: parsed.data.paymentUpdates,
        inventoryAlerts: parsed.data.inventoryAlerts,
        moderationAlerts: parsed.data.moderationAlerts,
        securityAlerts: true,
      },
    });

    return successResponse({
      userId: saved.userId,
      inAppEnabled: saved.inAppEnabled,
      emailEnabled: saved.emailEnabled,
      enquiryUpdates: saved.enquiryUpdates,
      customRequestUpdates: saved.customRequestUpdates,
      quotationUpdates: saved.quotationUpdates,
      orderUpdates: saved.orderUpdates,
      paymentUpdates: saved.paymentUpdates,
      inventoryAlerts: saved.inventoryAlerts,
      moderationAlerts: saved.moderationAlerts,
      securityAlerts: true,
      updatedAt: saved.updatedAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function processNotificationOutboxAction(
  rawInput?: unknown
): Promise<ActionResponse<OutboxProcessingResult>> {
  try {
    await assertPlatformPermission(["notifications.manage", "platform.admin"]);
    const parsed = processOutboxInputSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new ValidationError("Invalid outbox processing arguments.");
    }

    const result = await processOutboxQueue(parsed.data);
    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function listAdminOutboxDeliveriesAction(params?: {
  status?: string;
  eventType?: string;
  page?: number;
  limit?: number;
}): Promise<ActionResponse<PaginatedResult<SerializedOutboxEntry>>> {
  try {
    await assertPlatformPermission(["notifications.read", "platform.admin"]);

    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(5, params?.limit ?? 20));
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (params?.status) {
      where.status = params.status;
    }
    if (params?.eventType) {
      where.eventType = params.eventType;
    }

    const [totalCount, rows] = await Promise.all([
      db.notificationOutbox.count({ where }),
      db.notificationOutbox.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
    ]);

    return successResponse({
      items: rows.map((r) => ({
        id: r.id,
        notificationId: r.notificationId,
        recipientUserId: r.recipientUserId,
        recipientEmail: r.recipientEmail,
        recipientName: r.recipientName,
        eventType: r.eventType,
        category: r.category,
        subject: r.subject,
        status: r.status as SerializedOutboxEntry["status"],
        provider: r.provider,
        attempts: r.attempts,
        maxAttempts: r.maxAttempts,
        nextRetryAt: r.nextRetryAt ? r.nextRetryAt.toISOString() : null,
        lastAttemptAt: r.lastAttemptAt ? r.lastAttemptAt.toISOString() : null,
        deliveredAt: r.deliveredAt ? r.deliveredAt.toISOString() : null,
        lastError: r.lastError,
        idempotencyKey: r.idempotencyKey,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
      totalCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function adminRetryFailedOutboxAction(
  rawInput: unknown
): Promise<ActionResponse<{ id: string; status: string }>> {
  try {
    const adminCtx = await assertPlatformPermission([
      "notifications.manage",
      "platform.admin",
    ]);
    const parsed = retryOutboxInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError("Invalid outbox retry request.");
    }

    const entry = await db.notificationOutbox.findUnique({
      where: { id: parsed.data.outboxId },
    });
    if (!entry) {
      throw new ValidationError("Notification outbox entry not found.");
    }

    await db.notificationOutbox.update({
      where: { id: entry.id },
      data: {
        status: "pending",
        attempts: 0,
        nextRetryAt: new Date(),
        lastError: null,
      },
    });

    // Audit log
    await db.auditLog.create({
      data: {
        actorId: adminCtx.session.user.id,
        actorRole: adminCtx.primaryRole,
        action: "outbox.retry",
        entityType: "notification_outbox",
        entityId: entry.id,
        reason: "Administrative retry of failed outbox delivery",
        afterState: sanitizeAuditMetadata({
          outboxId: entry.id,
          recipientEmail: entry.recipientEmail,
          eventType: entry.eventType,
        }) ?? {},
      },
    });

    return successResponse({ id: entry.id, status: "pending" });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function createAdminBroadcastAction(
  rawInput: unknown
): Promise<ActionResponse<SerializedAdminBroadcast>> {
  try {
    const adminCtx = await assertPlatformPermission([
      "notifications.manage",
      "platform.admin",
    ]);

    const parsed = adminBroadcastInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Broadcast validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const { targetAudience, title, message, targetPath } = parsed.data;

    // Resolve target audience users
    let recipientUsers: { id: string }[] = [];
    if (targetAudience === "all_users") {
      recipientUsers = await db.profile.findMany({
        where: { accountStatus: "active" },
        select: { id: true },
      });
    } else if (targetAudience === "customers_only") {
      recipientUsers = await db.profile.findMany({
        where: {
          accountStatus: "active",
          memberships: { none: {} },
        },
        select: { id: true },
      });
    } else if (targetAudience === "sellers_only") {
      recipientUsers = await db.profile.findMany({
        where: {
          accountStatus: "active",
          memberships: { some: { status: "active" } },
        },
        select: { id: true },
      });
    }

    const totalRecipients = recipientUsers.length;

    // Create broadcast record
    const broadcast = await db.adminBroadcast.create({
      data: {
        initiatorAdminId: adminCtx.session.user.id,
        targetAudience,
        title,
        message,
        targetPath: targetPath ?? null,
        totalRecipients,
        deliveredCount: totalRecipients,
      },
    });

    // Record audit log
    await db.auditLog.create({
      data: {
        actorId: adminCtx.session.user.id,
        actorRole: adminCtx.primaryRole,
        action: "broadcast.create",
        entityType: "admin_broadcast",
        entityId: broadcast.id,
        reason: `Platform broadcast published: ${title}`,
        afterState: sanitizeAuditMetadata({
          broadcastId: broadcast.id,
          targetAudience,
          title,
          totalRecipients,
        }) ?? {},
      },
    });

    // Fan out in-app notifications
    const broadcastRunId = randomUUID().slice(0, 8);
    const resolvedPath = targetPath || "/";

    await Promise.all(
      recipientUsers.map((u) =>
        dispatchMarketplaceNotification({
          recipientUserId: u.id,
          eventType: "admin_broadcast",
          category: "broadcast",
          entityType: "admin_broadcast",
          entityId: broadcast.id,
          title,
          safePreview: message.slice(0, 220),
          targetPath: resolvedPath,
          idempotencyBaseKey: `broadcast:${broadcast.id}:${broadcastRunId}`,
        })
      )
    );

    return successResponse({
      id: broadcast.id,
      initiatorAdminId: broadcast.initiatorAdminId,
      targetAudience: broadcast.targetAudience as SerializedAdminBroadcast["targetAudience"],
      title: broadcast.title,
      message: broadcast.message,
      targetPath: broadcast.targetPath,
      totalRecipients: broadcast.totalRecipients,
      deliveredCount: broadcast.deliveredCount,
      createdAt: broadcast.createdAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
