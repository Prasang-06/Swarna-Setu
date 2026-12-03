"use server";

import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import {
  assertPlatformPermission,
  buildFounderAuditAttribution,
  sanitizeAuditMetadata,
} from "@/lib/admin/permissions";
import { VALID_ADMIN_ROLES } from "@/lib/auth/guards";

export interface AdminPaymentRecordDTO {
  id: string;
  paymentReference: string;
  orderId: string;
  orderNumber: string;
  shopName: string;
  customerName: string;
  customerEmail: string | null;
  amount: string;
  currency: string;
  provider: string;
  providerPaymentId: string | null;
  status: string;
  capturedAt: string | null;
  createdAt: string;
}

export interface AdminRefundRequestDTO {
  id: string;
  orderId: string;
  orderNumber: string;
  paymentId: string | null;
  paymentReference: string | null;
  shopName: string;
  requesterName: string;
  amount: string;
  reason: string;
  status: string;
  adminNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface AdminRoleAssignmentDTO {
  id: string;
  userId: string;
  displayName: string | null;
  email: string | null;
  accountStatus: string;
  roleCode: string;
  assignedAt: string;
}

export interface AdminSecurityTelemetryDTO {
  databaseConnected: boolean;
  dbLatencyMs: number | null;
  activeAdminsCount: number;
  suspendedAccountsCount: number;
  pendingOutboxCount: number;
  failedOutboxCount: number;
  openDisputesCount: number;
  pendingCancellationsCount: number;
  environmentPosture: {
    nodeEnv: string;
    paymentGatewayConfigured: boolean;
    paymentWebhookSecretConfigured: boolean;
    courierWebhookSecretConfigured: boolean;
    cronSecretConfigured: boolean;
    turnstileConfigured: boolean;
  };
  maintenanceStates: Array<{
    portalCode: string;
    isMaintenance: boolean;
    message: string | null;
  }>;
}

function handleOpError<T>(err: unknown): ActionResponse<T> {
  if (err instanceof AppError) {
    return errorResponse(err.code, err.message, err.issues);
  }
  const mapped = mapDatabaseError(err);
  return errorResponse(mapped.code, mapped.message, mapped.issues);
}

export async function listAdminPaymentsAndRefundsAction(): Promise<
  ActionResponse<{
    payments: AdminPaymentRecordDTO[];
    refundRequests: AdminRefundRequestDTO[];
  }>
> {
  try {
    await assertPlatformPermission(["payments.read", "orders.read", "disputes.manage"]);

    const [payments, refunds] = await Promise.all([
      db.payment.findMany({
        take: 60,
        orderBy: { createdAt: "desc" },
        include: {
          order: { select: { orderNumber: true } },
          shop: { select: { displayName: true } },
          customer: { select: { displayName: true, email: true } },
        },
      }),
      db.orderRefundRequest.findMany({
        take: 60,
        orderBy: { createdAt: "desc" },
        include: {
          order: { select: { orderNumber: true } },
          payment: { select: { paymentReference: true } },
          shop: { select: { displayName: true } },
          requester: { select: { displayName: true } },
        },
      }),
    ]);

    return successResponse({
      payments: payments.map((p) => ({
        id: p.id,
        paymentReference: p.paymentReference,
        orderId: p.orderId,
        orderNumber: p.order.orderNumber,
        shopName: p.shop.displayName,
        customerName: p.customer.displayName || "Customer",
        customerEmail: p.customer.email,
        amount: p.amount.toString(),
        currency: p.currency,
        provider: p.provider,
        providerPaymentId: p.providerPaymentId,
        status: p.status,
        capturedAt: p.capturedAt ? p.capturedAt.toISOString() : null,
        createdAt: p.createdAt.toISOString(),
      })),
      refundRequests: refunds.map((r) => ({
        id: r.id,
        orderId: r.orderId,
        orderNumber: r.order.orderNumber,
        paymentId: r.paymentId,
        paymentReference: r.payment?.paymentReference ?? null,
        shopName: r.shop.displayName,
        requesterName: r.requester.displayName || "Requester",
        amount: r.amount.toString(),
        reason: r.reason,
        status: r.status,
        adminNotes: r.adminNotes,
        reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleOpError(err);
  }
}

const reviewRefundSchema = z.object({
  refundId: z.string().uuid("Invalid refund request identifier."),
  decision: z.enum(["approved", "rejected"]),
  adminNotes: z.string().trim().min(5, "Provide administrative review notes (min 5 chars).").max(500),
});

export async function reviewAdminRefundRequestAction(rawInput: {
  refundId: string;
  decision: "approved" | "rejected";
  adminNotes: string;
}): Promise<ActionResponse<{ status: string }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission(
      ["disputes.manage", "orders.manage", "department.finance.manage"],
      {
        requireSensitiveAuth: true,
        actionLabel: "Refund Escalation Review",
      }
    );
    const parsed = reviewRefundSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid refund review payload.");
    }

    const input = parsed.data;
    const existing = await db.orderRefundRequest.findUnique({
      where: { id: input.refundId },
      include: {
        order: { select: { orderNumber: true, totalAmount: true } },
        payment: { select: { amount: true, status: true } },
      },
    });
    if (!existing) {
      throw new NotFoundError("Refund request");
    }
    if (existing.status !== "requested") {
      throw new ConflictError(`Refund request has already been reviewed (${existing.status}).`);
    }

    if (input.decision === "approved") {
      const capturedPayments = await db.payment.findMany({
        where: { orderId: existing.orderId, status: { in: ["captured", "refunded"] } },
        select: { amount: true },
      });
      const capturedTotal = capturedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
      const priorApprovedRefunds = await db.orderRefundRequest.findMany({
        where: { orderId: existing.orderId, status: "approved", id: { not: existing.id } },
        select: { amount: true },
      });
      const priorRefundSum = priorApprovedRefunds.reduce((sum, r) => sum + Number(r.amount), 0);
      const maxAllowable =
        capturedTotal > 0 ? capturedTotal : Number(existing.order.totalAmount);

      if (priorRefundSum + Number(existing.amount) > maxAllowable + 0.01) {
        throw new ConflictError(
          "Financial integrity check failed: approved refund total exceeds captured payment amount for this order."
        );
      }
    }

    const now = new Date();
    await db.$transaction(async (tx) => {
      await tx.orderRefundRequest.update({
        where: { id: existing.id },
        data: {
          status: input.decision,
          reviewedByAdminId: session.user.id,
          adminNotes: input.adminNotes,
          reviewedAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          shopId: existing.shopId,
          action: "admin.refund.reviewed",
          entityType: "order_refund_request",
          entityId: existing.id,
          reason: `${input.decision} refund for ${existing.order.orderNumber}: ${input.adminNotes}`,
          beforeState: sanitizeAuditMetadata({ status: existing.status }),
          afterState: sanitizeAuditMetadata(
            buildFounderAuditAttribution(session, {
              status: input.decision,
              amount: existing.amount.toString(),
            })
          ),
        },
      });
    });

    return successResponse({ status: input.decision });
  } catch (err) {
    return handleOpError(err);
  }
}

export async function listAdminPlatformRolesAction(): Promise<
  ActionResponse<{
    assignments: AdminRoleAssignmentDTO[];
    rolePermissions: Array<{ roleCode: string; permissions: string[] }>;
  }>
> {
  try {
    await assertPlatformPermission(["admin.users.manage", "audit.read"]);

    const [assignments, rolePerms] = await Promise.all([
      db.platformRoleAssignment.findMany({
        where: { revokedAt: null },
        orderBy: { assignedAt: "desc" },
        include: {
          user: {
            select: {
              displayName: true,
              email: true,
              accountStatus: true,
            },
          },
        },
      }),
      db.platformRolePermission.findMany({
        include: { permission: { select: { code: true } } },
        orderBy: { roleCode: "asc" },
      }),
    ]);

    const rpMap = new Map<string, string[]>();
    for (const rp of rolePerms) {
      const arr = rpMap.get(rp.roleCode) ?? [];
      arr.push(rp.permission.code);
      rpMap.set(rp.roleCode, arr);
    }

    return successResponse({
      assignments: assignments.map((a) => ({
        id: a.id,
        userId: a.userId,
        displayName: a.user.displayName,
        email: a.user.email,
        accountStatus: a.user.accountStatus,
        roleCode: a.roleCode,
        assignedAt: a.assignedAt.toISOString(),
      })),
      rolePermissions: Array.from(rpMap.entries()).map(([roleCode, permissions]) => ({
        roleCode,
        permissions: permissions.sort(),
      })),
    });
  } catch (err) {
    return handleOpError(err);
  }
}

const grantRoleSchema = z.object({
  email: z.string().trim().email("Valid user email is required."),
  roleCode: z.enum(VALID_ADMIN_ROLES),
  reason: z.string().trim().min(5, "Audit reason required (min 5 chars).").max(300),
});

export async function assignPlatformRoleAction(rawInput: {
  email: string;
  roleCode: string;
  reason: string;
}): Promise<ActionResponse<{ assigned: boolean }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission("admin.users.manage", {
      requireSensitiveAuth: true,
      actionLabel: "Platform Role Assignment",
    });
    const parsed = grantRoleSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid role assignment input.");
    }

    const input = parsed.data;
    const target = await db.profile.findFirst({
      where: { email: input.email.toLowerCase() },
    });
    if (!target) {
      throw new NotFoundError("No platform profile matched that email address.");
    }
    if (target.accountStatus !== "active") {
      throw new ForbiddenError("Cannot assign administrative roles to a suspended or inactive profile.");
    }

    await db.$transaction(async (tx) => {
      await tx.platformRoleAssignment.upsert({
        where: {
          userId_roleCode: {
            userId: target.id,
            roleCode: input.roleCode,
          },
        },
        update: {
          revokedAt: null,
          assignedBy: session.user.id,
          assignedAt: new Date(),
        },
        create: {
          userId: target.id,
          roleCode: input.roleCode,
          assignedBy: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action: "admin.role.assigned",
          entityType: "platform_role_assignment",
          entityId: target.id,
          reason: `${input.roleCode} granted to ${target.email || target.id}: ${input.reason}`,
          afterState: sanitizeAuditMetadata(
            buildFounderAuditAttribution(session, {
              targetUserId: target.id,
              roleCode: input.roleCode,
            })
          ),
        },
      });
    });

    return successResponse({ assigned: true });
  } catch (err) {
    return handleOpError(err);
  }
}

export async function revokePlatformRoleAction(rawInput: {
  assignmentId: string;
  reason: string;
}): Promise<ActionResponse<{ revoked: boolean }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission("admin.users.manage", {
      requireSensitiveAuth: true,
      actionLabel: "Platform Role Revocation",
    });
    if (!rawInput.reason || rawInput.reason.trim().length < 5) {
      throw new ValidationError("Provide an audit reason (min 5 characters).");
    }

    const existing = await db.platformRoleAssignment.findUnique({
      where: { id: rawInput.assignmentId },
    });
    if (!existing || existing.revokedAt) {
      throw new NotFoundError("Active role assignment");
    }
    if (
      existing.userId === session.user.id &&
      (existing.roleCode === "super_admin" ||
        existing.roleCode === "founder_ceo" ||
        existing.roleCode === "founder_cto")
    ) {
      throw new ForbiddenError("Administrators and Founders cannot revoke their own primary authority assignment.");
    }

    await db.$transaction(async (tx) => {
      await tx.platformRoleAssignment.update({
        where: { id: existing.id },
        data: { revokedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action: "admin.role.revoked",
          entityType: "platform_role_assignment",
          entityId: existing.userId,
          reason: `Revoked ${existing.roleCode}: ${rawInput.reason.trim()}`,
          afterState: sanitizeAuditMetadata(
            buildFounderAuditAttribution(session, {
              targetUserId: existing.userId,
              revokedRoleCode: existing.roleCode,
            })
          ),
        },
      });
    });

    return successResponse({ revoked: true });
  } catch (err) {
    return handleOpError(err);
  }
}

export async function getAdminSecurityMonitoringAction(): Promise<
  ActionResponse<AdminSecurityTelemetryDTO>
> {
  try {
    await assertPlatformPermission(["audit.read", "platform.admin"]);

    const start = Date.now();
    await db.$queryRawUnsafe("SELECT 1");
    const dbLatencyMs = Date.now() - start;

    const [
      activeAdminsCount,
      suspendedAccountsCount,
      pendingOutboxCount,
      failedOutboxCount,
      openDisputesCount,
      pendingCancellationsCount,
      maintenanceStates,
    ] = await Promise.all([
      db.platformRoleAssignment.count({ where: { revokedAt: null } }),
      db.profile.count({ where: { accountStatus: { not: "active" } } }),
      db.notificationOutbox.count({ where: { status: "pending" } }),
      db.notificationOutbox.count({ where: { status: { in: ["failed", "dead_letter"] } } }),
      db.orderDispute.count({ where: { status: { in: ["open", "under_review", "escalated"] } } }),
      db.orderCancellationRequest.count({ where: { status: "pending_review" } }),
      db.portalMaintenanceState.findMany({ orderBy: { portalCode: "asc" } }),
    ]);

    return successResponse({
      databaseConnected: true,
      dbLatencyMs,
      activeAdminsCount,
      suspendedAccountsCount,
      pendingOutboxCount,
      failedOutboxCount,
      openDisputesCount,
      pendingCancellationsCount,
      environmentPosture: {
        nodeEnv: process.env.NODE_ENV || "development",
        paymentGatewayConfigured: Boolean(
          process.env.PAYMENT_PROVIDER_KEY?.trim() && process.env.PAYMENT_PROVIDER_SECRET?.trim()
        ),
        paymentWebhookSecretConfigured: Boolean(process.env.PAYMENT_WEBHOOK_SECRET?.trim()),
        courierWebhookSecretConfigured: Boolean(process.env.COURIER_WEBHOOK_SECRET?.trim()),
        cronSecretConfigured: Boolean(process.env.CRON_SECRET?.trim()),
        turnstileConfigured: Boolean(
          process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() &&
            process.env.TURNSTILE_SECRET_KEY?.trim()
        ),
      },
      maintenanceStates: maintenanceStates.map((m) => ({
        portalCode: m.portalCode,
        isMaintenance: m.isMaintenance,
        message: m.message,
      })),
    });
  } catch (err) {
    return handleOpError(err);
  }
}

export interface AdminQuotationRecordDTO {
  id: string;
  quotationNumber: string;
  versionNumber: number;
  shopId: string;
  shopName: string;
  customerName: string;
  customerEmail: string | null;
  productTitle: string;
  pricingMode: string;
  status: string;
  currency: string;
  adjustedTotal: string;
  issuedAt: string;
  validUntil: string;
  convertedToOrderId: string | null;
}

export interface AdminDisputeRecordDTO {
  id: string;
  orderId: string;
  orderNumber: string;
  shopId: string;
  shopName: string;
  openerName: string;
  initiatorRole: string;
  disputeCategory: string;
  claimDetails: string;
  status: string;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

/**
 * Lists quotations across all jeweller showrooms for Central Governance oversight.
 */
export async function listAdminQuotationsAction(): Promise<ActionResponse<AdminQuotationRecordDTO[]>> {
  try {
    await assertPlatformPermission(["orders.read", "orders.manage", "platform.admin"]);

    const rows = await db.quotation.findMany({
      orderBy: { issuedAt: "desc" },
      take: 100,
      include: {
        shop: { select: { displayName: true } },
        customer: { select: { displayName: true, email: true } },
        product: { select: { title: true } },
      },
    });

    return successResponse(
      rows.map((q) => ({
        id: q.id,
        quotationNumber: q.quotationNumber,
        versionNumber: q.versionNumber,
        shopId: q.shopId,
        shopName: q.shop.displayName,
        customerName: q.customer?.displayName || q.customer?.email || "Customer",
        customerEmail: q.customer?.email ?? null,
        productTitle: q.product?.title || "Custom / Showroom Quotation",
        pricingMode: q.pricingMode,
        status: q.status,
        currency: q.currency,
        adjustedTotal: q.adjustedTotal.toString(),
        issuedAt: q.issuedAt.toISOString(),
        validUntil: q.validUntil.toISOString(),
        convertedToOrderId: q.convertedToOrderId ?? null,
      }))
    );
  } catch (err) {
    return handleOpError(err);
  }
}

/**
 * Lists order disputes across all jeweller showrooms for Central Governance triage and resolution.
 */
export async function listAdminDisputesAction(): Promise<ActionResponse<AdminDisputeRecordDTO[]>> {
  try {
    await assertPlatformPermission(["disputes.manage", "orders.read", "platform.admin"]);

    const rows = await db.orderDispute.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        order: { select: { orderNumber: true } },
        shop: { select: { displayName: true } },
        opener: { select: { displayName: true, email: true } },
      },
    });

    return successResponse(
      rows.map((d) => ({
        id: d.id,
        orderId: d.orderId,
        orderNumber: d.order.orderNumber,
        shopId: d.shopId,
        shopName: d.shop.displayName,
        openerName: d.opener.displayName || d.opener.email || "User",
        initiatorRole: d.initiatorRole,
        disputeCategory: d.disputeCategory,
        claimDetails: d.claimDetails,
        status: d.status,
        resolutionNotes: d.resolutionNotes ?? null,
        resolvedAt: d.resolvedAt ? d.resolvedAt.toISOString() : null,
        createdAt: d.createdAt.toISOString(),
      }))
    );
  } catch (err) {
    return handleOpError(err);
  }
}
