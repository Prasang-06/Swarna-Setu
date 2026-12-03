"use server";

import "server-only";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import {
  assertBaselineAdminAccess,
  assertFounderAuthority,
  assertPlatformPermission,
  buildFounderAuditAttribution,
  sanitizeAuditMetadata,
} from "@/lib/admin/permissions";
import {
  DEPARTMENT_CODES,
  DEPARTMENT_MAP,
  DEPARTMENTS,
  type DepartmentCode,
  type FounderFunctionalRole,
  type FounderRoleCode,
} from "@/lib/admin/founder-authority";

export interface DepartmentWorkflowDTO {
  id: string;
  departmentCode: DepartmentCode;
  title: string;
  workflowType: string;
  status: string;
  priority: string;
  assignedHeadRole: string | null;
  assignedHeadName: string | null;
  headAvailable: boolean;
  activeOwnerName: string | null;
  summary: string;
  reportMetrics: Record<string, unknown>;
  takenOverById: string | null;
  takenOverByName: string | null;
  takenOverByRole: string | null;
  takenOverFunctionalRole: string | null;
  takenOverAt: string | null;
  overrideReason: string | null;
  resolutionNotes: string | null;
  resolvedById: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentSummaryCardDTO {
  code: DepartmentCode;
  label: string;
  headTitle: string;
  summary: string;
  canRead: boolean;
  canManage: boolean;
  canOverride: boolean;
  metrics: Array<{ label: string; value: string | number; tone?: "default" | "gold" | "green" | "red" | "blue" }>;
  openWorkflowCount: number;
  takenOverCount: number;
  workflows: DepartmentWorkflowDTO[];
}

export interface PaymentReconciliationSummaryDTO {
  executedAt: string;
  executedById: string;
  executedByRole: string;
  functionalRole: FounderFunctionalRole | null;
  capturedPaymentsCount: number;
  capturedPaymentsTotalInr: number;
  approvedRefundsCount: number;
  approvedRefundsTotalInr: number;
  pendingRefundRequestsCount: number;
  pendingManualSettlementsCount: number;
  unverifiedWebhookEventsCount: number;
  refundCeilingAnomaliesCount: number;
  subscriptionInvoiceMismatchCount: number;
  integrityStatus: "healthy" | "attention_required";
}

export interface FounderDepartmentsWorkspaceDTO {
  caller: {
    userId: string;
    displayName: string;
    email: string | null;
    isFounder: boolean;
    founderRoleCode: FounderRoleCode | null;
    functionalRole: FounderFunctionalRole | null;
    founderTitle: "Co-Founder & CEO" | "Co-Founder & CTO" | null;
    requiresCfoOrCeoApprovalForFounderActions: false;
    authAssurance: {
      aal: "aal1" | "aal2";
      hasMfa: boolean;
      isFreshAuth: boolean;
      lastSignInAt: string | null;
    };
  };
  departments: DepartmentSummaryCardDTO[];
  reconciliationSnapshot: {
    capturedPaymentsTotalInr: number;
    approvedRefundsTotalInr: number;
    pendingRefundRequestsCount: number;
    pendingManualSettlementsCount: number;
    unverifiedWebhookEventsCount: number;
  };
}

function handleFounderError<T>(err: unknown): ActionResponse<T> {
  if (err instanceof AppError) {
    return errorResponse(err.code, err.message, err.issues);
  }
  const mapped = mapDatabaseError(err);
  return errorResponse(mapped.code, mapped.message, mapped.issues);
}

function serializeWorkflow(row: {
  id: string;
  departmentCode: string;
  title: string;
  workflowType: string;
  status: string;
  priority: string;
  assignedHeadRole: string | null;
  headAvailable: boolean;
  summary: string;
  reportMetrics: unknown;
  takenOverById: string | null;
  takenOverByRole: string | null;
  takenOverFunctionalRole: string | null;
  takenOverAt: Date | null;
  overrideReason: string | null;
  resolutionNotes: string | null;
  resolvedById: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  assignedHead?: { displayName: string | null; email: string | null } | null;
  activeOwner?: { displayName: string | null; email: string | null } | null;
  takenOverBy?: { displayName: string | null; email: string | null } | null;
  resolvedBy?: { displayName: string | null; email: string | null } | null;
}): DepartmentWorkflowDTO {
  return {
    id: row.id,
    departmentCode: row.departmentCode as DepartmentCode,
    title: row.title,
    workflowType: row.workflowType,
    status: row.status,
    priority: row.priority,
    assignedHeadRole: row.assignedHeadRole,
    assignedHeadName: row.assignedHead?.displayName || row.assignedHead?.email || null,
    headAvailable: row.headAvailable,
    activeOwnerName: row.activeOwner?.displayName || row.activeOwner?.email || null,
    summary: row.summary,
    reportMetrics:
      row.reportMetrics && typeof row.reportMetrics === "object" && !Array.isArray(row.reportMetrics)
        ? (row.reportMetrics as Record<string, unknown>)
        : {},
    takenOverById: row.takenOverById,
    takenOverByName: row.takenOverBy?.displayName || row.takenOverBy?.email || null,
    takenOverByRole: row.takenOverByRole,
    takenOverFunctionalRole: row.takenOverFunctionalRole,
    takenOverAt: row.takenOverAt ? row.takenOverAt.toISOString() : null,
    overrideReason: row.overrideReason,
    resolutionNotes: row.resolutionNotes,
    resolvedById: row.resolvedById,
    resolvedByName: row.resolvedBy?.displayName || row.resolvedBy?.email || null,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Loads the complete Six-Department Executive & Operational Workspace scoped strictly
 * to the caller's verified database permissions. Both `founder_ceo` (Arya Gurav) and
 * `founder_cto` (Prasang Borkute) independently receive identical access to all 6 departments
 * while retaining distinct CEO/CTO functional identities.
 */
export async function getFounderDepartmentsWorkspaceAction(): Promise<
  ActionResponse<FounderDepartmentsWorkspaceDTO>
> {
  try {
    const ctx = await assertBaselineAdminAccess();
    const { session, permissions, founder } = ctx;
    const hasGlobalOrgAccess =
      founder.isFounder ||
      session.platformRoles.includes("super_admin") ||
      permissions.has("platform.admin");

    const canAccessDept = (perm: string) => hasGlobalOrgAccess || permissions.has(perm);
    const readableDepts = DEPARTMENTS.filter((d) => canAccessDept(d.readPermission)).map((d) => d.code);

    const [
      totalShops,
      pendingKycShops,
      activeProducts,
      pendingModerationProducts,
      totalUsers,
      openDisputes,
      pendingCancellations,
      pendingRefunds,
      capturedPaymentsAgg,
      approvedRefundsAgg,
      pendingManualSettlements,
      unverifiedWebhookEvents,
      activeSubscriptions,
      failedOutbox,
      pendingOutbox,
      activeAdminAssignments,
      recentAuditCount,
      pageViewCount,
      wishlistCount,
      enquiriesCount,
      workflows,
    ] = await Promise.all([
      db.shop.count(),
      db.shop.count({ where: { verificationStatus: { in: ["submitted", "under_review"] } } }),
      db.product.count({ where: { status: "active" } }),
      db.product.count({ where: { status: "pending_review" } }),
      db.profile.count(),
      db.orderDispute.count({ where: { status: { in: ["open", "under_review", "escalated"] } } }),
      db.orderCancellationRequest.count({ where: { status: "pending_review" } }),
      db.orderRefundRequest.count({ where: { status: "requested" } }),
      db.payment.aggregate({ where: { status: "captured" }, _sum: { amount: true }, _count: true }),
      db.orderRefundRequest.aggregate({ where: { status: "approved" }, _sum: { amount: true }, _count: true }),
      db.subscriptionPayment.count({ where: { settlementType: "manual_bank_transfer", status: "pending" } }),
      db.paymentEvent.count({ where: { signatureVerified: false } }),
      db.shopSubscription.count({ where: { status: "active" } }),
      db.notificationOutbox.count({ where: { status: { in: ["failed", "dead_letter"] } } }),
      db.notificationOutbox.count({ where: { status: "pending" } }),
      db.platformRoleAssignment.count({ where: { revokedAt: null } }),
      db.auditLog.count(),
      db.analyticsEvent.count({ where: { eventName: "page_view" } }),
      db.customerWishlistItem.count(),
      db.enquiry.count(),
      readableDepts.length > 0
        ? db.departmentWorkflow.findMany({
            where: { departmentCode: { in: readableDepts } },
            orderBy: [{ status: "asc" }, { createdAt: "desc" }],
            take: 120,
            include: {
              assignedHead: { select: { displayName: true, email: true } },
              activeOwner: { select: { displayName: true, email: true } },
              takenOverBy: { select: { displayName: true, email: true } },
              resolvedBy: { select: { displayName: true, email: true } },
            },
          })
        : Promise.resolve([]),
    ]);

    const capturedInr = Number(capturedPaymentsAgg._sum.amount ?? 0);
    const refundedInr = Number(approvedRefundsAgg._sum.amount ?? 0);

    const metricsByDept: Record<DepartmentCode, DepartmentSummaryCardDTO["metrics"]> = {
      executive: [
        { label: "Verified + Total Shops", value: totalShops, tone: "blue" },
        { label: "Platform Users", value: totalUsers },
        { label: "Active Subscriptions", value: activeSubscriptions, tone: "green" },
        { label: "Captured GOV (INR)", value: Math.round(capturedInr), tone: "gold" },
      ],
      finance: [
        { label: "Captured Payments (INR)", value: Math.round(capturedInr), tone: "green" },
        { label: "Approved Refunds (INR)", value: Math.round(refundedInr), tone: "default" },
        { label: "Pending Refunds", value: pendingRefunds, tone: pendingRefunds > 0 ? "red" : "green" },
        { label: "Pending Settlements", value: pendingManualSettlements, tone: pendingManualSettlements > 0 ? "gold" : "green" },
      ],
      operations: [
        { label: "Pending KYC", value: pendingKycShops, tone: pendingKycShops > 0 ? "gold" : "green" },
        { label: "Moderation Queue", value: pendingModerationProducts },
        { label: "Open Disputes", value: openDisputes, tone: openDisputes > 0 ? "red" : "green" },
        { label: "Pending Cancellations", value: pendingCancellations },
      ],
      marketing: [
        { label: "Storefront Views", value: pageViewCount, tone: "blue" },
        { label: "Customer Enquiries", value: enquiriesCount, tone: "gold" },
        { label: "Active Wishlists", value: wishlistCount, tone: "green" },
        { label: "Active Listings", value: activeProducts },
      ],
      strategy: [
        { label: "Active Showrooms", value: totalShops, tone: "blue" },
        { label: "Paid / Active Plans", value: activeSubscriptions, tone: "green" },
        { label: "Active SKUs", value: activeProducts },
        { label: "Enquiries Volume", value: enquiriesCount, tone: "gold" },
      ],
      technology: [
        { label: "Active Admin Grants", value: activeAdminAssignments, tone: "blue" },
        { label: "Outbox Backlog", value: pendingOutbox },
        { label: "Failed Outbox Jobs", value: failedOutbox, tone: failedOutbox > 0 ? "red" : "green" },
        { label: "Immutable Audit Rows", value: recentAuditCount, tone: "green" },
      ],
    };

    const departments: DepartmentSummaryCardDTO[] = DEPARTMENTS.map((dept) => {
      const canRead = canAccessDept(dept.readPermission);
      const canManage = canAccessDept(dept.managePermission);
      const canOverride = founder.isFounder && (hasGlobalOrgAccess || permissions.has("founder.override"));
      const deptWorkflows = canRead
        ? workflows.filter((w) => w.departmentCode === dept.code).map(serializeWorkflow)
        : [];

      return {
        code: dept.code,
        label: dept.label,
        headTitle: dept.headTitle,
        summary: dept.summary,
        canRead,
        canManage,
        canOverride,
        metrics: canRead ? metricsByDept[dept.code] : [],
        openWorkflowCount: deptWorkflows.filter((w) => w.status === "open" || w.status === "awaiting_head").length,
        takenOverCount: deptWorkflows.filter((w) => w.status === "taken_over").length,
        workflows: deptWorkflows,
      };
    });

    return successResponse({
      caller: {
        userId: session.user.id,
        displayName: session.profile?.displayName ?? session.user.email?.split("@")[0] ?? "Administrator",
        email: session.profile?.email ?? session.user.email ?? null,
        isFounder: founder.isFounder,
        founderRoleCode: founder.roleCode,
        functionalRole: founder.functionalRole,
        founderTitle: founder.title,
        requiresCfoOrCeoApprovalForFounderActions: false,
        authAssurance: {
          aal: session.authAssurance?.aal ?? "aal1",
          hasMfa: session.authAssurance?.hasMfa ?? false,
          isFreshAuth: session.authAssurance?.isFreshAuth ?? false,
          lastSignInAt: session.authAssurance?.lastSignInAt ?? null,
        },
      },
      departments,
      reconciliationSnapshot: {
        capturedPaymentsTotalInr: Math.round(capturedInr * 100) / 100,
        approvedRefundsTotalInr: Math.round(refundedInr * 100) / 100,
        pendingRefundRequestsCount: pendingRefunds,
        pendingManualSettlementsCount: pendingManualSettlements,
        unverifiedWebhookEventsCount: unverifiedWebhookEvents,
      },
    });
  } catch (err) {
    return handleFounderError(err);
  }
}

const createDepartmentWorkflowSchema = z.object({
  departmentCode: z.enum(DEPARTMENT_CODES),
  title: z.string().trim().min(4, "Workflow/report title must be at least 4 characters.").max(180),
  workflowType: z
    .enum([
      "report",
      "escalation",
      "settlement_review",
      "refund_escalation",
      "operational_takeover",
      "security_action",
      "strategy_initiative",
    ])
    .default("report"),
  priority: z.enum(["low", "normal", "high", "critical"]).default("normal"),
  assignedHeadRole: z.string().trim().min(2).max(60).optional().nullable(),
  headAvailable: z.boolean().default(true),
  summary: z.string().trim().min(5, "Workflow summary must be at least 5 characters.").max(2000),
  reportMetrics: z.record(z.unknown()).optional(),
});

/**
 * Logs a department report or operational escalation item that can be reviewed
 * cross-departmentally or taken over by either Founder independently.
 */
export async function createDepartmentWorkflowReportAction(
  rawInput: unknown
): Promise<ActionResponse<DepartmentWorkflowDTO>> {
  try {
    const parsed = createDepartmentWorkflowSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid department workflow input.");
    }

    const input = parsed.data;
    const dept = DEPARTMENT_MAP[input.departmentCode];
    const ctx = await assertPlatformPermission([dept.managePermission, dept.readPermission, "founder.override"]);

    const created = await db.$transaction(async (tx) => {
      const workflow = await tx.departmentWorkflow.create({
        data: {
          departmentCode: input.departmentCode,
          title: input.title,
          workflowType: input.workflowType,
          status: input.headAvailable ? "open" : "awaiting_head",
          priority: input.priority,
          assignedHeadRole: input.assignedHeadRole ?? dept.headTitle,
          headAvailable: input.headAvailable,
          summary: input.summary,
          reportMetrics: (sanitizeAuditMetadata(input.reportMetrics ?? {}) ?? {}) as Prisma.InputJsonValue,
          createdById: ctx.session.user.id,
        },
        include: {
          assignedHead: { select: { displayName: true, email: true } },
          activeOwner: { select: { displayName: true, email: true } },
          takenOverBy: { select: { displayName: true, email: true } },
          resolvedBy: { select: { displayName: true, email: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: ctx.session.user.id,
          actorRole: ctx.primaryRole,
          action: "department.workflow.created",
          entityType: "department_workflow",
          entityId: workflow.id,
          reason: `[${input.departmentCode}] ${input.title}`,
          afterState: sanitizeAuditMetadata(
            buildFounderAuditAttribution(ctx.session, {
              departmentCode: input.departmentCode,
              workflowType: input.workflowType,
              headAvailable: input.headAvailable,
            })
          ),
        },
      });

      return workflow;
    });

    return successResponse(serializeWorkflow(created));
  } catch (err) {
    return handleFounderError(err);
  }
}

const founderOverrideSchema = z.object({
  workflowId: z.string().uuid("Invalid department workflow ID."),
  reason: z.string().trim().min(5, "Founder Override requires an audit justification (min 5 chars).").max(500),
});

/**
 * Executes an independent Founder Override on any department workflow across
 * Executive, Finance, Operations, Marketing, Strategy, or Technology without
 * requiring the department head, CFO, or the other co-founder to be online.
 */
export async function founderOverrideDepartmentWorkflowAction(
  rawInput: unknown
): Promise<ActionResponse<DepartmentWorkflowDTO>> {
  try {
    const parsed = founderOverrideSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid Founder Override input.");
    }

    const ctx = await assertFounderAuthority({
      requireSensitiveAuth: true,
      requireExplicitAssurance: true,
      actionLabel: "Founder Override",
    });

    const input = parsed.data;
    const existing = await db.departmentWorkflow.findUnique({
      where: { id: input.workflowId },
    });
    if (!existing) {
      throw new NotFoundError("Department workflow");
    }
    if (existing.status === "closed" || existing.status === "resolved") {
      throw new ConflictError("Resolved or closed workflows cannot be overridden.");
    }

    const now = new Date();
    const updated = await db.$transaction(async (tx) => {
      const next = await tx.departmentWorkflow.update({
        where: { id: existing.id },
        data: {
          status: "taken_over",
          activeOwnerId: ctx.session.user.id,
          takenOverById: ctx.session.user.id,
          takenOverByRole: ctx.founder.roleCode,
          takenOverFunctionalRole: ctx.founder.functionalRole,
          takenOverAt: now,
          overrideReason: input.reason,
        },
        include: {
          assignedHead: { select: { displayName: true, email: true } },
          activeOwner: { select: { displayName: true, email: true } },
          takenOverBy: { select: { displayName: true, email: true } },
          resolvedBy: { select: { displayName: true, email: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: ctx.session.user.id,
          actorRole: ctx.primaryRole,
          action: "founder.department.override",
          entityType: "department_workflow",
          entityId: existing.id,
          reason: `[${existing.departmentCode}] Founder Override (${ctx.founder.title}): ${input.reason}`,
          beforeState: sanitizeAuditMetadata({
            status: existing.status,
            headAvailable: existing.headAvailable,
            activeOwnerId: existing.activeOwnerId,
          }),
          afterState: sanitizeAuditMetadata(
            buildFounderAuditAttribution(ctx.session, {
              departmentCode: existing.departmentCode,
              status: "taken_over",
              takenOverById: ctx.session.user.id,
              takenOverByRole: ctx.founder.roleCode,
              takenOverFunctionalRole: ctx.founder.functionalRole,
              cfoOrCeoCoApprovalRequired: false,
            })
          ),
        },
      });

      return next;
    });

    return successResponse(serializeWorkflow(updated));
  } catch (err) {
    return handleFounderError(err);
  }
}

const resolveDepartmentWorkflowSchema = z.object({
  workflowId: z.string().uuid("Invalid department workflow ID."),
  resolutionNotes: z.string().trim().min(5, "Resolution notes required (min 5 chars).").max(1000),
});

/**
 * Resolves a department workflow (including overridden workflows) with immutable per-actor attribution.
 */
export async function resolveDepartmentWorkflowAction(
  rawInput: unknown
): Promise<ActionResponse<DepartmentWorkflowDTO>> {
  try {
    const parsed = resolveDepartmentWorkflowSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid workflow resolution input.");
    }

    const input = parsed.data;
    const existing = await db.departmentWorkflow.findUnique({
      where: { id: input.workflowId },
    });
    if (!existing) {
      throw new NotFoundError("Department workflow");
    }

    const dept = DEPARTMENT_MAP[existing.departmentCode as DepartmentCode];
    if (!dept) {
      throw new ForbiddenError("Unsupported department code on workflow.");
    }

    const ctx = await assertPlatformPermission([dept.managePermission, "founder.override"], {
      requireSensitiveAuth: true,
      actionLabel: "Resolve Department Workflow",
    });

    if (existing.status === "resolved" || existing.status === "closed") {
      throw new ConflictError("This department workflow is already resolved.");
    }

    const now = new Date();
    const updated = await db.$transaction(async (tx) => {
      const next = await tx.departmentWorkflow.update({
        where: { id: existing.id },
        data: {
          status: "resolved",
          resolutionNotes: input.resolutionNotes,
          resolvedById: ctx.session.user.id,
          resolvedAt: now,
        },
        include: {
          assignedHead: { select: { displayName: true, email: true } },
          activeOwner: { select: { displayName: true, email: true } },
          takenOverBy: { select: { displayName: true, email: true } },
          resolvedBy: { select: { displayName: true, email: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: ctx.session.user.id,
          actorRole: ctx.primaryRole,
          action: "department.workflow.resolved",
          entityType: "department_workflow",
          entityId: existing.id,
          reason: `[${existing.departmentCode}] Resolved: ${input.resolutionNotes}`,
          beforeState: sanitizeAuditMetadata({ status: existing.status }),
          afterState: sanitizeAuditMetadata(
            buildFounderAuditAttribution(ctx.session, {
              departmentCode: existing.departmentCode,
              status: "resolved",
              resolvedById: ctx.session.user.id,
            })
          ),
        },
      });

      return next;
    });

    return successResponse(serializeWorkflow(updated));
  } catch (err) {
    return handleFounderError(err);
  }
}

/**
 * Executes a financial transaction integrity & payment reconciliation check across
 * order payments, approved refunds, webhook verification, and showroom subscription settlements.
 * Requires fresh authentication or MFA (AAL2) and logs immutable founder attribution.
 */
export async function runFounderPaymentReconciliationAction(): Promise<
  ActionResponse<PaymentReconciliationSummaryDTO>
> {
  try {
    const ctx = await assertPlatformPermission(["payments.reconcile", "department.finance.manage"], {
      requireSensitiveAuth: true,
      requireExplicitAssurance: true,
      actionLabel: "Payment Reconciliation",
    });

    const [
      capturedPayments,
      approvedRefunds,
      pendingRefundRequestsCount,
      pendingManualSettlementsCount,
      unverifiedWebhookEventsCount,
      capturedSubPayments,
    ] = await Promise.all([
      db.payment.findMany({
        where: { status: "captured" },
        select: { id: true, orderId: true, amount: true },
      }),
      db.orderRefundRequest.findMany({
        where: { status: "approved" },
        select: { id: true, orderId: true, paymentId: true, amount: true },
      }),
      db.orderRefundRequest.count({ where: { status: "requested" } }),
      db.subscriptionPayment.count({
        where: { settlementType: "manual_bank_transfer", status: "pending" },
      }),
      db.paymentEvent.count({ where: { signatureVerified: false } }),
      db.subscriptionPayment.findMany({
        where: { status: "captured" },
        include: { invoice: { select: { status: true } } },
      }),
    ]);

    const capturedByOrder = new Map<string, number>();
    let capturedPaymentsTotalInr = 0;
    for (const p of capturedPayments) {
      const amt = Number(p.amount);
      capturedPaymentsTotalInr += amt;
      capturedByOrder.set(p.orderId, (capturedByOrder.get(p.orderId) ?? 0) + amt);
    }

    const refundedByOrder = new Map<string, number>();
    let approvedRefundsTotalInr = 0;
    for (const r of approvedRefunds) {
      const amt = Number(r.amount);
      approvedRefundsTotalInr += amt;
      refundedByOrder.set(r.orderId, (refundedByOrder.get(r.orderId) ?? 0) + amt);
    }

    let refundCeilingAnomaliesCount = 0;
    for (const [orderId, refSum] of refundedByOrder.entries()) {
      const capSum = capturedByOrder.get(orderId) ?? 0;
      if (refSum > capSum + 0.01) {
        refundCeilingAnomaliesCount += 1;
      }
    }

    const subscriptionInvoiceMismatchCount = capturedSubPayments.filter(
      (sp) => sp.invoice.status !== "paid"
    ).length;

    const integrityStatus =
      refundCeilingAnomaliesCount === 0 && subscriptionInvoiceMismatchCount === 0
        ? "healthy"
        : "attention_required";

    const executedAt = new Date().toISOString();
    const summary: PaymentReconciliationSummaryDTO = {
      executedAt,
      executedById: ctx.session.user.id,
      executedByRole: ctx.primaryRole,
      functionalRole: ctx.founder.functionalRole,
      capturedPaymentsCount: capturedPayments.length,
      capturedPaymentsTotalInr: Math.round(capturedPaymentsTotalInr * 100) / 100,
      approvedRefundsCount: approvedRefunds.length,
      approvedRefundsTotalInr: Math.round(approvedRefundsTotalInr * 100) / 100,
      pendingRefundRequestsCount,
      pendingManualSettlementsCount,
      unverifiedWebhookEventsCount,
      refundCeilingAnomaliesCount,
      subscriptionInvoiceMismatchCount,
      integrityStatus,
    };

    await db.auditLog.create({
      data: {
        actorId: ctx.session.user.id,
        actorRole: ctx.primaryRole,
        action: "founder.finance.reconciliation_run",
        entityType: "payment_reconciliation",
        entityId: executedAt,
        reason: `Payment reconciliation executed (${integrityStatus}) by ${ctx.founder.title ?? ctx.primaryRole}`,
        afterState: sanitizeAuditMetadata(buildFounderAuditAttribution(ctx.session, summary as unknown as Record<string, unknown>)),
      },
    });

    return successResponse(summary);
  } catch (err) {
    return handleFounderError(err);
  }
}
