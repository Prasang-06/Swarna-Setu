"use server";

import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import {
  assertAuthenticatedUser,
  assertAnyShopOperationPermission,
} from "@/lib/auth/action-auth";
import { ActionResponse, successResponse, errorResponse } from "@/lib/types/action-response";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import {
  assertValidCustomRequestTransition,
  assertValidEnquiryTransition,
  type EnquiryWorkflowStatus,
} from "@/lib/engagement/state-machine";
import {
  addInternalNoteInputSchema,
  assignEnquiryMemberInputSchema,
  productEnquiryInputSchema,
  submitEngagementReportInputSchema,
  updateEnquiryStatusInputSchema,
} from "@/lib/engagement/schemas";
import {
  computeEnquirySubmissionHash,
  enforceEnquiryDuplicateAndRateLimit,
  generateEnquiryReferenceNumber,
} from "@/lib/engagement/rate-limit";
import { assertHoneypotClean } from "@/lib/security/anti-spam";
import { trackTrustedServerAnalyticsEvent } from "@/lib/analytics/events";
import {
  dispatchShopEngagementNotifications,
  dispatchUserNotification,
} from "@/lib/notifications/service";
import type {
  AssignableShowroomMember,
  PaginatedResult,
  SerializedCustomJewelleryRequest,
  SerializedInternalNote,
  SerializedStatusHistoryEntry,
} from "@/lib/engagement/types";
import type { Prisma } from "@prisma/client";

export interface SerializedEnquiry {
  id: string;
  referenceNumber: string;
  shopId: string;
  productId: string | null;
  customRequestId?: string | null;
  customerId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  enquiryType: string;
  status: string;
  subject: string | null;
  message: string;
  assignedMembershipId?: string | null;
  assignedMember?: {
    membershipId: string;
    userId: string;
    displayName: string;
    email: string | null;
    role: string;
  } | null;
  lastRespondedAt?: string | null;
  closedAt?: string | null;
  version: number;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  product?: {
    id: string;
    title: string;
    slug: string | null;
    sku?: string | null;
  } | null;
  shop?: {
    id: string;
    displayName: string;
    slug: string;
  };
  customRequest?: Pick<
    SerializedCustomJewelleryRequest,
    | "id"
    | "referenceNumber"
    | "categoryId"
    | "categoryName"
    | "subcategoryId"
    | "subcategoryName"
    | "productTypeId"
    | "productTypeName"
    | "jewelleryType"
    | "metalPreference"
    | "purityPreference"
    | "stonePreference"
    | "designDescription"
    | "occasion"
    | "approxWeightGrams"
    | "weightNotes"
    | "budgetMin"
    | "budgetMax"
    | "budgetLabel"
    | "currency"
    | "preferredContact"
    | "additionalRequirements"
    | "isPartial"
    | "status"
    | "attachments"
  > | null;
  statusHistory?: SerializedStatusHistoryEntry[];
  /** Present ONLY in Seller/Admin serialized payloads. NEVER included in Customer responses. */
  internalNotes?: SerializedInternalNote[];
}

const ENQUIRY_CUSTOM_REQ_SELECT = {
  id: true,
  referenceNumber: true,
  categoryId: true,
  subcategoryId: true,
  productTypeId: true,
  jewelleryType: true,
  metalPreference: true,
  purityPreference: true,
  stonePreference: true,
  designDescription: true,
  occasion: true,
  approxWeightGrams: true,
  weightNotes: true,
  budgetMin: true,
  budgetMax: true,
  budgetLabel: true,
  currency: true,
  preferredContact: true,
  additionalRequirements: true,
  isPartial: true,
  status: true,
  category: { select: { name: true } },
  subcategory: { select: { name: true } },
  productType: { select: { name: true } },
  attachments: {
    where: { status: "uploaded" },
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      customRequestId: true,
      retrievalPath: true,
      originalFileName: true,
      mimeType: true,
      fileSizeBytes: true,
      caption: true,
      status: true,
      createdAt: true,
    },
  },
} as const;

type LoadedEnquiryRow = Prisma.EnquiryGetPayload<{
  include: {
    product: { select: { id: true; title: true; slug: true; sku: true } };
    shop: { select: { id: true; displayName: true; slug: true } };
    assignedMember: {
      include: {
        user: { select: { id: true; displayName: true; email: true } };
      };
    };
    customRequest: { select: typeof ENQUIRY_CUSTOM_REQ_SELECT };
    statusHistory: {
      orderBy: { createdAt: "asc" };
      include: {
        actor: { select: { displayName: true } };
      };
    };
  };
}> & {
  internalNotes?: Array<
    Prisma.EnquiryInternalNoteGetPayload<{
      include: {
        author: { select: { displayName: true } };
      };
    }>
  >;
};

function serializeEnquiryRow(
  e: LoadedEnquiryRow,
  options: { includeInternalNotes: boolean }
): SerializedEnquiry {
  const base: SerializedEnquiry = {
    id: e.id,
    referenceNumber: e.referenceNumber,
    shopId: e.shopId,
    productId: e.productId,
    customRequestId: e.customRequestId ?? null,
    customerId: e.customerId,
    customerName: e.customerName,
    customerEmail: e.customerEmail,
    customerPhone: e.customerPhone,
    enquiryType: e.enquiryType,
    status: e.status,
    subject: e.subject ?? null,
    message: e.message,
    assignedMembershipId: e.assignedMembershipId ?? null,
    assignedMember: e.assignedMember
      ? {
          membershipId: e.assignedMember.id,
          userId: e.assignedMember.userId,
          displayName: e.assignedMember.user?.displayName || "Team Member",
          email: e.assignedMember.user?.email ?? null,
          role: e.assignedMember.role,
        }
      : null,
    lastRespondedAt: e.lastRespondedAt ? e.lastRespondedAt.toISOString() : null,
    closedAt: e.closedAt ? e.closedAt.toISOString() : null,
    version: e.version,
    metadata: (e.metadata as Record<string, unknown>) ?? {},
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
    product: e.product ?? null,
    shop: e.shop ?? undefined,
    customRequest: e.customRequest
      ? {
          id: e.customRequest.id,
          referenceNumber: e.customRequest.referenceNumber,
          categoryId: e.customRequest.categoryId,
          categoryName: e.customRequest.category?.name ?? null,
          subcategoryId: e.customRequest.subcategoryId,
          subcategoryName: e.customRequest.subcategory?.name ?? null,
          productTypeId: e.customRequest.productTypeId,
          productTypeName: e.customRequest.productType?.name ?? null,
          jewelleryType: e.customRequest.jewelleryType,
          metalPreference: e.customRequest.metalPreference,
          purityPreference: e.customRequest.purityPreference,
          stonePreference: e.customRequest.stonePreference,
          designDescription: e.customRequest.designDescription,
          occasion: e.customRequest.occasion,
          approxWeightGrams: e.customRequest.approxWeightGrams
            ? Number(e.customRequest.approxWeightGrams.toString())
            : null,
          weightNotes: e.customRequest.weightNotes,
          budgetMin: e.customRequest.budgetMin
            ? Number(e.customRequest.budgetMin.toString())
            : null,
          budgetMax: e.customRequest.budgetMax
            ? Number(e.customRequest.budgetMax.toString())
            : null,
          budgetLabel: e.customRequest.budgetLabel,
          currency: e.customRequest.currency,
          preferredContact: e.customRequest.preferredContact,
          additionalRequirements: e.customRequest.additionalRequirements,
          isPartial: e.customRequest.isPartial,
          status: e.customRequest.status,
          attachments: e.customRequest.attachments.map((att) => ({
            id: att.id,
            customRequestId: att.customRequestId,
            retrievalPath: att.retrievalPath,
            originalFileName: att.originalFileName,
            mimeType: att.mimeType,
            fileSizeBytes: att.fileSizeBytes,
            caption: att.caption,
            status: att.status,
            createdAt: att.createdAt.toISOString(),
          })),
        }
      : null,
    statusHistory: (e.statusHistory ?? []).map((h) => ({
      id: h.id,
      entityType: h.entityType as "enquiry" | "custom_request",
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      actorId: h.actorId,
      actorName: h.actor?.displayName ?? null,
      actorRole: h.actorRole,
      reason: h.reason,
      createdAt: h.createdAt.toISOString(),
    })),
  };

  if (options.includeInternalNotes) {
    base.internalNotes = (e.internalNotes ?? []).map((n) => ({
      id: n.id,
      enquiryId: n.enquiryId,
      shopId: n.shopId,
      authorId: n.authorId,
      authorName: n.author?.displayName ?? "Showroom Team",
      noteBody: n.noteBody,
      createdAt: n.createdAt.toISOString(),
    }));
  }

  return base;
}

/**
 * Submits a customer enquiry for an eligible product or showroom consultation.
 * Enforces authenticated active account session, server-derived customerId,
 * verified showroom & active product validation, and duplicate/rate-limit protection.
 */
export async function submitEnquiryAction(
  input: unknown
): Promise<ActionResponse<SerializedEnquiry>> {
  try {
    const session = await assertAuthenticatedUser();
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    assertHoneypotClean(raw.website, "enquiry_submit");

    const parseResult = productEnquiryInputSchema.safeParse(raw);
    if (!parseResult.success) {
      const issues = parseResult.error.issues.map((i) => ({
        field: i.path.join("."),
        code: "INVALID_FIELD",
        message: i.message,
      }));
      throw new ValidationError("Enquiry validation failed.", issues);
    }

    const parsed = parseResult.data;

    // Prevent spoofed identity fields on server action invocation
    if (
      (parsed.customerId && parsed.customerId !== session.user.id) ||
      (parsed.userId && parsed.userId !== session.user.id)
    ) {
      throw new ForbiddenError(
        "Access denied. Client payload cannot attribute an enquiry to another user."
      );
    }

    const customerId = session.user.id;
    const customerName =
      parsed.customerName?.trim() ||
      session.profile?.displayName?.trim() ||
      session.user.email?.split("@")[0] ||
      "AURIVON Customer";
    const customerEmail =
      parsed.customerEmail?.trim() ||
      session.profile?.email?.trim() ||
      session.user.email?.trim() ||
      "";

    if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      throw new ValidationError("A valid contact email address is required.");
    }

    const shop = await db.shop.findUnique({
      where: { id: parsed.shopId },
      select: {
        id: true,
        sellingStatus: true,
        verificationStatus: true,
        displayName: true,
        slug: true,
      },
    });

    if (
      !shop ||
      shop.sellingStatus !== "active" ||
      shop.verificationStatus !== "verified"
    ) {
      throw new NotFoundError("Active verified showroom");
    }

    let productInfo: { id: string; title: string; slug: string | null } | null = null;
    if (parsed.productId) {
      const product = await db.product.findFirst({
        where: {
          id: parsed.productId,
          shopId: parsed.shopId,
          status: "active",
        },
        select: { id: true, title: true, slug: true },
      });
      if (!product) {
        throw new NotFoundError("Active product in selected showroom");
      }
      productInfo = product;
    }

    const submissionHash = computeEnquirySubmissionHash({
      customerId,
      shopId: parsed.shopId,
      productId: parsed.productId ?? null,
      enquiryType: parsed.enquiryType,
      message: parsed.message,
    });

    await enforceEnquiryDuplicateAndRateLimit({
      customerId,
      shopId: parsed.shopId,
      submissionHash,
    });

    const referenceNumber = generateEnquiryReferenceNumber();
    const derivedSubject =
      parsed.subject ||
      (productInfo
        ? `${parsed.enquiryType === "custom_design" ? "Custom Modification" : "Product Enquiry"}: ${productInfo.title}`
        : `Showroom Consultation: ${shop.displayName}`);

    const created = await db.$transaction(async (tx) => {
      const enq = await tx.enquiry.create({
        data: {
          referenceNumber,
          shopId: parsed.shopId,
          productId: parsed.productId ?? null,
          customerId,
          customerName,
          customerEmail,
          customerPhone: parsed.customerPhone ?? session.profile?.phone ?? null,
          enquiryType: parsed.enquiryType,
          subject: derivedSubject,
          message: parsed.message,
          submissionHash,
          metadata: parsed.metadata as Prisma.InputJsonValue,
          status: "pending",
          version: 1,
        },
        include: {
          product: { select: { id: true, title: true, slug: true, sku: true } },
          shop: { select: { id: true, displayName: true, slug: true } },
          assignedMember: {
            include: { user: { select: { id: true, displayName: true, email: true } } },
          },
          customRequest: { select: ENQUIRY_CUSTOM_REQ_SELECT },
          statusHistory: {
            orderBy: { createdAt: "asc" },
            include: { actor: { select: { displayName: true } } },
          },
        },
      });

      const initialHist = await tx.enquiryStatusHistory.create({
        data: {
          entityType: "enquiry",
          enquiryId: enq.id,
          fromStatus: null,
          toStatus: "pending",
          actorId: customerId,
          actorRole: "customer",
          reason: "Enquiry submitted by customer",
        },
        include: { actor: { select: { displayName: true } } },
      });

      await tx.auditLog.create({
        data: {
          actorId: customerId,
          actorRole: "customer",
          action: "enquiry.submit",
          entityType: "enquiry",
          entityId: enq.id,
          shopId: parsed.shopId,
          reason: `Customer submitted enquiry ${referenceNumber}`,
          afterState: {
            referenceNumber,
            enquiryType: parsed.enquiryType,
            productId: parsed.productId ?? null,
          },
        },
      });

      return { ...enq, statusHistory: [initialHist] };
    });

    await dispatchShopEngagementNotifications({
      shopId: parsed.shopId,
      eventType:
        parsed.enquiryType === "custom_design"
          ? "new_custom_request"
          : "new_enquiry",
      entityType: "enquiry",
      entityId: created.id,
      title: `New Enquiry ${referenceNumber}`,
      safePreview: `A customer submitted ${
        productInfo ? `an enquiry regarding "${productInfo.title}"` : "a showroom enquiry"
      } (${referenceNumber}) on AURIVON. Sign in to review details.`,
      targetPath: "/seller/dashboard?section=enquiries",
      idempotencyBaseKey: `enquiry_created:${created.id}`,
    });

    logger.info("Enquiry submitted successfully", {
      enquiryId: created.id,
      referenceNumber,
      shopId: parsed.shopId,
      enquiryType: parsed.enquiryType,
    });

    void trackTrustedServerAnalyticsEvent({
      eventName: "enquiry_initiated",
      shopId: parsed.shopId,
      productId: parsed.productId ?? null,
      userId: customerId,
      metadata: {
        enquiryType: parsed.enquiryType,
      },
    });

    return successResponse(
      serializeEnquiryRow(created as LoadedEnquiryRow, {
        includeInternalNotes: false,
      })
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Lists enquiries submitted by the current authenticated customer.
 * Explicitly excludes seller internal notes and sensitive internal fields.
 */
export async function listCustomerEnquiriesAction(): Promise<
  ActionResponse<SerializedEnquiry[]>
> {
  try {
    const session = await assertAuthenticatedUser();

    const enquiries = await db.enquiry.findMany({
      where: { customerId: session.user.id },
      orderBy: { createdAt: "desc" },
      include: {
        product: { select: { id: true, title: true, slug: true, sku: true } },
        shop: { select: { id: true, displayName: true, slug: true } },
        assignedMember: {
          include: { user: { select: { id: true, displayName: true, email: true } } },
        },
        customRequest: { select: ENQUIRY_CUSTOM_REQ_SELECT },
        statusHistory: {
          orderBy: { createdAt: "asc" },
          include: { actor: { select: { displayName: true } } },
        },
      },
    });

    return successResponse(
      enquiries.map((e) =>
        serializeEnquiryRow(e as LoadedEnquiryRow, {
          includeInternalNotes: false,
        })
      )
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Paginated, searchable customer enquiry feed for Customer Account & Engagement Hub.
 * Strictly strips internal seller notes.
 */
export async function listCustomerEnquiriesWorkspaceAction(params?: {
  page?: number;
  limit?: number;
  status?: string;
  enquiryType?: string;
  search?: string;
}): Promise<ActionResponse<PaginatedResult<SerializedEnquiry>>> {
  try {
    const session = await assertAuthenticatedUser();
    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(5, params?.limit ?? 10));
    const skip = (page - 1) * limit;
    const cleanSearch = params?.search?.trim();

    const where: Prisma.EnquiryWhereInput = {
      customerId: session.user.id,
      ...(params?.status && params.status !== "all"
        ? { status: params.status }
        : {}),
      ...(params?.enquiryType && params.enquiryType !== "all"
        ? { enquiryType: params.enquiryType }
        : {}),
      ...(cleanSearch
        ? {
            OR: [
              { referenceNumber: { contains: cleanSearch, mode: "insensitive" } },
              { subject: { contains: cleanSearch, mode: "insensitive" } },
              { message: { contains: cleanSearch, mode: "insensitive" } },
              { shop: { displayName: { contains: cleanSearch, mode: "insensitive" } } },
              { product: { title: { contains: cleanSearch, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [totalCount, rows] = await Promise.all([
      db.enquiry.count({ where }),
      db.enquiry.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          product: { select: { id: true, title: true, slug: true, sku: true } },
          shop: { select: { id: true, displayName: true, slug: true } },
          assignedMember: {
            include: { user: { select: { id: true, displayName: true, email: true } } },
          },
          customRequest: { select: ENQUIRY_CUSTOM_REQ_SELECT },
          statusHistory: {
            orderBy: { createdAt: "asc" },
            include: { actor: { select: { displayName: true } } },
          },
        },
      }),
    ]);

    return successResponse({
      items: rows.map((e) =>
        serializeEnquiryRow(e as LoadedEnquiryRow, {
          includeInternalNotes: false,
        })
      ),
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

/**
 * Lists enquiries received by a showroom.
 * Fails closed unless caller holds showroom Owner role OR explicit enquiry/quotation permission.
 */
export async function listShopEnquiriesAction(
  shopId: string
): Promise<ActionResponse<SerializedEnquiry[]>> {
  try {
    await assertAnyShopOperationPermission(shopId, [
      "enquiries.read",
      "enquiries.manage",
      "enquiries.assign",
      "quotations.read",
      "quotations.manage",
    ]);

    const enquiries = await db.enquiry.findMany({
      where: { shopId },
      orderBy: { createdAt: "desc" },
      include: {
        product: { select: { id: true, title: true, slug: true, sku: true } },
        shop: { select: { id: true, displayName: true, slug: true } },
        assignedMember: {
          include: { user: { select: { id: true, displayName: true, email: true } } },
        },
        customRequest: { select: ENQUIRY_CUSTOM_REQ_SELECT },
        statusHistory: {
          orderBy: { createdAt: "asc" },
          include: { actor: { select: { displayName: true } } },
        },
        internalNotes: {
          orderBy: { createdAt: "desc" },
          include: { author: { select: { displayName: true } } },
        },
      },
    });

    return successResponse(
      enquiries.map((e) =>
        serializeEnquiryRow(e as LoadedEnquiryRow, {
          includeInternalNotes: true,
        })
      )
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Full Seller Enquiries Workspace with unanswered vs completed counts, pagination,
 * assignable RBAC-eligible team roster, and capability flags.
 */
export async function listShopEnquiriesWorkspaceAction(
  shopId: string,
  params?: {
    bucket?: "all" | "unanswered" | "completed";
    status?: string;
    enquiryType?: string;
    assignedMembershipId?: string;
    search?: string;
    page?: number;
    limit?: number;
  }
): Promise<
  ActionResponse<
    PaginatedResult<SerializedEnquiry> & {
      counts: {
        all: number;
        unanswered: number;
        completed: number;
      };
      assignableMembers: AssignableShowroomMember[];
      capabilities: {
        canManageEnquiries: boolean;
        canAssignEnquiries: boolean;
        canManageQuotations: boolean;
      };
    }
  >
> {
  try {
    const session = await assertAnyShopOperationPermission(shopId, [
      "enquiries.read",
      "enquiries.manage",
      "enquiries.assign",
      "quotations.read",
      "quotations.manage",
    ]);

    const membership = session.shopMemberships.find(
      (m) => m.shopId === shopId && m.status === "active"
    );
    const isOwner = membership?.role === "owner";
    let grantedSet = new Set<string>();
    if (!isOwner && membership) {
      const perms = await db.shopMembershipPermission.findMany({
        where: { membershipId: membership.id },
        select: { permission: { select: { code: true } } },
      });
      grantedSet = new Set(perms.map((p) => p.permission.code));
    }

    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(5, params?.limit ?? 15));
    const skip = (page - 1) * limit;
    const cleanSearch = params?.search?.trim();

    const bucketFilter: Prisma.EnquiryWhereInput =
      params?.bucket === "unanswered"
        ? { status: { in: ["pending", "in_review"] } }
        : params?.bucket === "completed"
        ? { status: { in: ["responded", "quoted", "closed"] } }
        : {};

    const where: Prisma.EnquiryWhereInput = {
      shopId,
      ...bucketFilter,
      ...(params?.status && params.status !== "all"
        ? { status: params.status }
        : {}),
      ...(params?.enquiryType && params.enquiryType !== "all"
        ? { enquiryType: params.enquiryType }
        : {}),
      ...(params?.assignedMembershipId
        ? params.assignedMembershipId === "unassigned"
          ? { assignedMembershipId: null }
          : { assignedMembershipId: params.assignedMembershipId }
        : {}),
      ...(cleanSearch
        ? {
            OR: [
              { referenceNumber: { contains: cleanSearch, mode: "insensitive" } },
              { customerName: { contains: cleanSearch, mode: "insensitive" } },
              { customerEmail: { contains: cleanSearch, mode: "insensitive" } },
              { subject: { contains: cleanSearch, mode: "insensitive" } },
              { message: { contains: cleanSearch, mode: "insensitive" } },
              { product: { title: { contains: cleanSearch, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [allCount, unansweredCount, completedCount, totalCount, rows, teamRows] =
      await Promise.all([
        db.enquiry.count({ where: { shopId } }),
        db.enquiry.count({
          where: { shopId, status: { in: ["pending", "in_review"] } },
        }),
        db.enquiry.count({
          where: { shopId, status: { in: ["responded", "quoted", "closed"] } },
        }),
        db.enquiry.count({ where }),
        db.enquiry.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip,
          take: limit,
          include: {
            product: { select: { id: true, title: true, slug: true, sku: true } },
            shop: { select: { id: true, displayName: true, slug: true } },
            assignedMember: {
              include: {
                user: { select: { id: true, displayName: true, email: true } },
              },
            },
            customRequest: { select: ENQUIRY_CUSTOM_REQ_SELECT },
            statusHistory: {
              orderBy: { createdAt: "asc" },
              include: { actor: { select: { displayName: true } } },
            },
            internalNotes: {
              orderBy: { createdAt: "desc" },
              include: { author: { select: { displayName: true } } },
            },
          },
        }),
        db.shopMembership.findMany({
          where: {
            shopId,
            status: "active",
            revokedAt: null,
            user: { accountStatus: "active" },
            OR: [
              { role: "owner" },
              {
                permissions: {
                  some: {
                    permission: {
                      code: {
                        in: [
                          "enquiries.read",
                          "enquiries.manage",
                          "enquiries.assign",
                          "quotations.read",
                          "quotations.manage",
                        ],
                      },
                    },
                  },
                },
              },
            ],
          },
          include: {
            user: { select: { id: true, displayName: true, email: true } },
            permissions: { select: { permission: { select: { code: true } } } },
          },
          orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
        }),
      ]);

    const assignableMembers: AssignableShowroomMember[] = teamRows.map((m) => ({
      membershipId: m.id,
      userId: m.userId,
      displayName: m.user?.displayName || m.user?.email || "Team Member",
      email: m.user?.email ?? null,
      role: m.role,
      permissions: m.permissions.map((p) => p.permission.code),
    }));

    return successResponse({
      items: rows.map((e) =>
        serializeEnquiryRow(e as LoadedEnquiryRow, {
          includeInternalNotes: true,
        })
      ),
      totalCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
      counts: {
        all: allCount,
        unanswered: unansweredCount,
        completed: completedCount,
      },
      assignableMembers,
      capabilities: {
        canManageEnquiries:
          isOwner ||
          grantedSet.has("enquiries.manage") ||
          grantedSet.has("quotations.manage"),
        canAssignEnquiries:
          isOwner ||
          grantedSet.has("enquiries.assign") ||
          grantedSet.has("enquiries.manage"),
        canManageQuotations: isOwner || grantedSet.has("quotations.manage"),
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Updates the workflow status of an enquiry using validated state transitions,
 * optimistic concurrency locking, status history ledger, and customer notification.
 */
export async function updateEnquiryStatusAction(
  shopId: string,
  enquiryId: string,
  status: EnquiryWorkflowStatus,
  sellerResponse?: string,
  expectedVersion?: number,
  reason?: string
): Promise<
  ActionResponse<{
    id: string;
    status: string;
    version: number;
    sellerResponse?: string;
    updatedAt: string;
  }>
> {
  try {
    const session = await assertAnyShopOperationPermission(shopId, [
      "enquiries.manage",
      "quotations.manage",
    ]);

    const parsedInput = updateEnquiryStatusInputSchema.safeParse({
      status,
      sellerResponse: sellerResponse ?? null,
      expectedVersion,
      reason: reason ?? null,
    });
    if (!parsedInput.success) {
      throw new ValidationError(
        "Enquiry status update validation failed.",
        parsedInput.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const now = new Date();
    const cleanNote = parsedInput.data.sellerResponse ?? undefined;

    const result = await db.$transaction(async (tx) => {
      const existing = await tx.enquiry.findFirst({
        where: { id: enquiryId, shopId },
        include: {
          shop: { select: { displayName: true } },
          customRequest: { select: { id: true, status: true } },
        },
      });
      if (!existing) {
        throw new NotFoundError("Enquiry in authorized showroom");
      }

      if (
        parsedInput.data.expectedVersion !== undefined &&
        existing.version !== parsedInput.data.expectedVersion
      ) {
        throw new ValidationError(
          "This enquiry was updated by another team member. Refresh and try again."
        );
      }

      assertValidEnquiryTransition(existing.status, parsedInput.data.status);

      const prevMeta = (existing.metadata as Record<string, unknown>) ?? {};
      const nextMeta: Record<string, unknown> = { ...prevMeta };
      if (cleanNote && cleanNote.length > 0) {
        nextMeta.sellerResponse = cleanNote;
        nextMeta.respondedAt = now.toISOString();
        nextMeta.respondedBy = session.user.id;
      }

      const respondedTransition =
        Boolean(cleanNote && cleanNote.length > 0) ||
        parsedInput.data.status === "responded" ||
        parsedInput.data.status === "quoted";

      const updateCount = await tx.enquiry.updateMany({
        where: {
          id: enquiryId,
          shopId,
          status: existing.status,
          version: existing.version,
        },
        data: {
          status: parsedInput.data.status,
          metadata: nextMeta as Prisma.InputJsonValue,
          lastRespondedAt: respondedTransition ? now : existing.lastRespondedAt,
          closedAt: parsedInput.data.status === "closed" ? now : existing.closedAt,
          version: { increment: 1 },
          updatedAt: now,
        },
      });

      if (updateCount.count !== 1) {
        throw new ValidationError(
          "Concurrent update detected on this enquiry. Please refresh and retry."
        );
      }

      const updated = await tx.enquiry.findUniqueOrThrow({
        where: { id: enquiryId },
      });

      await tx.enquiryStatusHistory.create({
        data: {
          entityType: "enquiry",
          enquiryId: existing.id,
          fromStatus: existing.status,
          toStatus: parsedInput.data.status,
          actorId: session.user.id,
          actorRole: "shop_member",
          reason:
            parsedInput.data.reason ||
            (cleanNote ? "Showroom responded to enquiry" : `Status updated to ${parsedInput.data.status}`),
        },
      });

      // Keep linked custom jewellery request synchronized when moving into review
      if (
        existing.customRequest &&
        parsedInput.data.status === "in_review" &&
        existing.customRequest.status === "submitted"
      ) {
        assertValidCustomRequestTransition(
          existing.customRequest.status,
          "under_review"
        );
        await tx.customJewelleryRequest.update({
          where: { id: existing.customRequest.id },
          data: { status: "under_review", version: { increment: 1 } },
        });
        await tx.enquiryStatusHistory.create({
          data: {
            entityType: "custom_request",
            customRequestId: existing.customRequest.id,
            fromStatus: existing.customRequest.status,
            toStatus: "under_review",
            actorId: session.user.id,
            actorRole: "shop_member",
            reason: `Showroom ${existing.shop.displayName} began reviewing request`,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "shop_member",
          action: "enquiry.status_update",
          entityType: "enquiry",
          entityId: existing.id,
          shopId,
          reason: parsedInput.data.reason || `Enquiry status -> ${parsedInput.data.status}`,
          beforeState: { status: existing.status, version: existing.version },
          afterState: {
            status: parsedInput.data.status,
            version: updated.version,
            hasSellerResponse: Boolean(cleanNote),
          },
        },
      });

      return {
        updated,
        shopDisplayName: existing.shop.displayName,
        referenceNumber: existing.referenceNumber,
        customerId: existing.customerId,
      };
    });

    if (result.customerId) {
      await dispatchUserNotification({
        recipientUserId: result.customerId,
        recipientShopId: shopId,
        eventType: "seller_response",
        entityType: "enquiry",
        entityId: enquiryId,
        title: `Update on Enquiry ${result.referenceNumber}`,
        safePreview: `${result.shopDisplayName} updated your enquiry (${result.referenceNumber}) to '${result.updated.status}'. Sign in to view their message.`,
        targetPath: `/customer/bookings?enquiry=${enquiryId}`,
        idempotencyBaseKey: `seller_response:${enquiryId}:v${result.updated.version}`,
      });
    }

    const updatedMeta = (result.updated.metadata as Record<string, unknown>) ?? {};
    return successResponse({
      id: result.updated.id,
      status: result.updated.status,
      version: result.updated.version,
      sellerResponse:
        typeof updatedMeta.sellerResponse === "string"
          ? updatedMeta.sellerResponse
          : undefined,
      updatedAt: result.updated.updatedAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Adds an internal seller-only note on an enquiry.
 * Strictly hidden from customer APIs, DTOs, and PostgreSQL customer RLS.
 */
export async function addEnquiryInternalNoteAction(
  shopId: string,
  rawInput: unknown
): Promise<ActionResponse<SerializedInternalNote>> {
  try {
    const session = await assertAnyShopOperationPermission(shopId, [
      "enquiries.manage",
      "quotations.manage",
    ]);

    const parsed = addInternalNoteInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Internal note validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const created = await db.$transaction(async (tx) => {
      const enquiry = await tx.enquiry.findFirst({
        where: { id: parsed.data.enquiryId, shopId },
        select: { id: true, referenceNumber: true },
      });
      if (!enquiry) {
        throw new NotFoundError("Enquiry in authorized showroom");
      }

      const note = await tx.enquiryInternalNote.create({
        data: {
          enquiryId: enquiry.id,
          shopId,
          authorId: session.user.id,
          noteBody: parsed.data.noteBody,
        },
        include: {
          author: { select: { displayName: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "shop_member",
          action: "enquiry.internal_note.create",
          entityType: "enquiry_internal_note",
          entityId: note.id,
          shopId,
          reason: `Internal team note added to ${enquiry.referenceNumber}`,
        },
      });

      return note;
    });

    return successResponse({
      id: created.id,
      enquiryId: created.enquiryId,
      shopId: created.shopId,
      authorId: created.authorId,
      authorName: created.author?.displayName ?? "Showroom Team",
      noteBody: created.noteBody,
      createdAt: created.createdAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Assigns an enquiry to an active, RBAC-authorized showroom member of the SAME shop.
 * Rejects unpermitted STAFF/MANAGER, revoked members, suspended profiles, or cross-shop IDs.
 */
export async function assignEnquiryMemberAction(
  shopId: string,
  rawInput: unknown
): Promise<
  ActionResponse<{
    id: string;
    assignedMembershipId: string | null;
    assignedMemberName: string | null;
    version: number;
  }>
> {
  try {
    const session = await assertAnyShopOperationPermission(shopId, [
      "enquiries.assign",
      "enquiries.manage",
    ]);

    const parsed = assignEnquiryMemberInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Enquiry assignment validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const res = await db.$transaction(async (tx) => {
      const enquiry = await tx.enquiry.findFirst({
        where: { id: parsed.data.enquiryId, shopId },
        select: { id: true, referenceNumber: true, assignedMembershipId: true, version: true },
      });
      if (!enquiry) {
        throw new NotFoundError("Enquiry in authorized showroom");
      }

      if (
        parsed.data.expectedVersion !== undefined &&
        enquiry.version !== parsed.data.expectedVersion
      ) {
        throw new ValidationError(
          "Enquiry assignment conflicted with a concurrent edit. Please refresh and retry."
        );
      }

      let assignedMemberName: string | null = null;
      if (parsed.data.assignedMembershipId) {
        const targetMember = await tx.shopMembership.findFirst({
          where: {
            id: parsed.data.assignedMembershipId,
            shopId,
            status: "active",
            revokedAt: null,
            user: { accountStatus: "active" },
          },
          include: {
            user: { select: { id: true, displayName: true, email: true } },
            permissions: { select: { permission: { select: { code: true } } } },
          },
        });

        if (!targetMember) {
          throw new ValidationError(
            "Target assignee must be an active member of this showroom."
          );
        }

        const isTargetPermitted =
          targetMember.role === "owner" ||
          targetMember.permissions.some((p) =>
            [
              "enquiries.read",
              "enquiries.manage",
              "enquiries.assign",
              "quotations.read",
              "quotations.manage",
            ].includes(p.permission.code)
          );

        if (!isTargetPermitted) {
          throw new ForbiddenError(
            `Team member (${targetMember.role}) cannot be assigned enquiries without explicit enquiry or quotation permission.`
          );
        }

        assignedMemberName =
          targetMember.user?.displayName ||
          targetMember.user?.email ||
          "Assigned Team Member";
      }

      const now = new Date();
      const updated = await tx.enquiry.updateMany({
        where: {
          id: enquiry.id,
          shopId,
          version: enquiry.version,
        },
        data: {
          assignedMembershipId: parsed.data.assignedMembershipId,
          assignedBy: parsed.data.assignedMembershipId ? session.user.id : null,
          assignedAt: parsed.data.assignedMembershipId ? now : null,
          version: { increment: 1 },
        },
      });

      if (updated.count !== 1) {
        throw new ValidationError("Concurrent modification prevented enquiry assignment.");
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "shop_member",
          action: "enquiry.assign",
          entityType: "enquiry",
          entityId: enquiry.id,
          shopId,
          reason: parsed.data.assignedMembershipId
            ? `Assigned ${enquiry.referenceNumber} to ${assignedMemberName}`
            : `Unassigned ${enquiry.referenceNumber}`,
          beforeState: { assignedMembershipId: enquiry.assignedMembershipId },
          afterState: { assignedMembershipId: parsed.data.assignedMembershipId },
        },
      });

      return {
        id: enquiry.id,
        assignedMembershipId: parsed.data.assignedMembershipId,
        assignedMemberName,
        version: enquiry.version + 1,
      };
    });

    return successResponse(res);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Customer or permitted showroom member flags a problematic interaction for Admin review.
 */
export async function submitEngagementReportAction(
  rawInput: unknown
): Promise<ActionResponse<{ id: string; status: string }>> {
  try {
    const session = await assertAuthenticatedUser();
    const parsed = submitEngagementReportInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Report submission validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    let shopId: string | null = null;
    let reporterRole: "customer" | "seller" = "customer";

    if (parsed.data.enquiryId) {
      const enq = await db.enquiry.findUnique({
        where: { id: parsed.data.enquiryId },
        select: { id: true, shopId: true, customerId: true },
      });
      if (!enq) {
        throw new NotFoundError("Enquiry");
      }
      shopId = enq.shopId;
      if (enq.customerId === session.user.id) {
        reporterRole = "customer";
      } else {
        await assertAnyShopOperationPermission(enq.shopId, [
          "enquiries.read",
          "enquiries.manage",
          "quotations.read",
          "quotations.manage",
        ]);
        reporterRole = "seller";
      }
    } else if (parsed.data.customRequestId) {
      const cjr = await db.customJewelleryRequest.findUnique({
        where: { id: parsed.data.customRequestId },
        select: { id: true, customerId: true },
      });
      if (!cjr || cjr.customerId !== session.user.id) {
        throw new ForbiddenError("You can only report your own custom requests.");
      }
      reporterRole = "customer";
    }

    const report = await db.$transaction(async (tx) => {
      const created = await tx.enquiryReport.create({
        data: {
          enquiryId: parsed.data.enquiryId ?? null,
          customRequestId: parsed.data.customRequestId ?? null,
          shopId,
          reportedBy: session.user.id,
          reporterRole,
          reasonCategory: parsed.data.reasonCategory,
          details: parsed.data.details,
          status: "open",
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: reporterRole,
          action: "engagement.report.submit",
          entityType: "enquiry_report",
          entityId: created.id,
          shopId,
          reason: `Engagement report submitted (${parsed.data.reasonCategory})`,
        },
      });

      return created;
    });

    return successResponse({ id: report.id, status: report.status });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
