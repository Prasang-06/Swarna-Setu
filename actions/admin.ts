"use server";

import "server-only";
import { db } from "@/lib/db";
import { assertAuthenticatedUser } from "@/lib/auth/action-auth";
import { validateAdminAccess, type ValidAdminRole } from "@/lib/auth/guards";
import { ActionResponse, successResponse, errorResponse } from "@/lib/types/action-response";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { AppError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import { trackTrustedServerAnalyticsEvent } from "@/lib/analytics/events";
import type { AppSession } from "@/lib/auth/session";
import {
  MIN_ACTIVE_BRANCHES_FOR_ACTIVATION,
  assertShopActivationBranchEligibility,
} from "@/lib/branches/eligibility";
import { buildLifecycleTimestampUpdate, validateProductForPublication } from "@/lib/catalogue/lifecycle";
import type { ProductStatus } from "@/lib/catalogue/schemas";
import { getCatalogueInventoryPolicy } from "@/lib/inventory/policy";
import { getProductExistingAttributeRecords, loadTaxonomyCatalog, resolveEffectiveAttributesForNode } from "@/lib/taxonomy/server";
import { resolveProductTaxonomy } from "@/lib/taxonomy/tree";
import { validateProductAttributes } from "@/lib/taxonomy/validator";
import { resolveQuotationLifecycleState } from "@/lib/engagement/state-machine";
import { reviewEngagementReportInputSchema } from "@/lib/engagement/schemas";
import type {
  PaginatedResult,
  SerializedEngagementReport,
  SerializedStatusHistoryEntry,
} from "@/lib/engagement/types";
import type { QuotationDTO, QuotationStatus } from "@/lib/pricing/types";
import {
  assertBaselineAdminAccess,
  assertNotShowroomAffiliate,
  assertPlatformPermission,
  sanitizeAuditMetadata,
} from "@/lib/admin/permissions";
import { dispatchShopStaffNotification } from "@/lib/notifications/service";
import type { Prisma } from "@prisma/client";

/**
 * Asserts that the caller is an active platform administrator.
 */
async function assertAdminSession(requiredRole?: ValidAdminRole): Promise<AppSession> {
  if (!requiredRole) {
    const ctx = await assertBaselineAdminAccess();
    return ctx.session;
  }

  const session = await assertAuthenticatedUser();
  const decision = validateAdminAccess(session, requiredRole);
  if (decision.allowed) {
    return session;
  }

  throw new ForbiddenError("Administrative authority is required for this action.");
}

async function assertAdminGovernanceModerationSession() {
  return await assertPlatformPermission(["reports.manage", "moderation.manage"]);
}

export interface AdminDashboardSummary {
  totalShops: number;
  pendingShops: number;
  verifiedShops: number;
  rejectedShops: number;
  suspendedShops: number;
  totalProducts: number;
  activeProducts: number;
  pendingReviewProducts: number;
  rejectedProducts: number;
  totalEnquiries: number;
  totalCustomRequests: number;
  openReports: number;
  totalUsers: number;
  suspendedUsers: number;
  recentAuditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    reason: string | null;
    createdAt: string;
  }>;
}

export interface AdminShopRecord {
  id: string;
  slug: string;
  displayName: string;
  legalName: string | null;
  verificationStatus: string;
  sellingStatus: string;
  locality: string | null;
  address: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  productCount: number;
  activeBranchCount: number;
  branchEligible: boolean;
  createdAt: string;
}

export interface AdminProductRecord {
  id: string;
  title: string;
  slug: string | null;
  sku: string | null;
  status: string;
  statusReason: string | null;
  availabilityStatus: string;
  stockMode: string;
  trackInventory: boolean;
  grossWeight: number | null;
  netWeight: number | null;
  createdAt: string;
  updatedAt: string;
  shop: {
    id: string;
    displayName: string;
    slug: string;
    sellingStatus: string;
  };
  category: {
    id: string;
    name: string;
  } | null;
  primaryImage: string | null;
}

export interface AdminEnquiryRecord {
  id: string;
  referenceNumber?: string;
  shopId: string;
  shopName: string;
  productTitle: string | null;
  customRequestId?: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  enquiryType: string;
  status: string;
  message: string;
  createdAt: string;
}

export interface AdminAuditLogRecord {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string;
  shopName: string | null;
  reason: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminUserRecord {
  id: string;
  displayName: string | null;
  email: string | null;
  phone: string | null;
  accountStatus: string;
  platformRoles: string[];
  shopMemberships: Array<{
    shopId: string;
    shopName: string;
    role: string;
    status: string;
  }>;
  createdAt: string;
}

/**
 * Retrieves aggregate metrics and recent audit trail for Platform Administration.
 */
export async function getAdminDashboardSummaryAction(): Promise<ActionResponse<AdminDashboardSummary>> {
  try {
    await assertBaselineAdminAccess();

    const [
      totalShops,
      pendingShops,
      verifiedShops,
      rejectedShops,
      suspendedShops,
      totalProducts,
      activeProducts,
      pendingReviewProducts,
      rejectedProducts,
      totalEnquiries,
      totalCustomRequests,
      openReports,
      totalUsers,
      suspendedUsers,
      recentLogs,
    ] = await Promise.all([
      db.shop.count(),
      db.shop.count({ where: { verificationStatus: { in: ["submitted", "under_review"] } } }),
      db.shop.count({ where: { verificationStatus: "verified" } }),
      db.shop.count({ where: { verificationStatus: "rejected" } }),
      db.shop.count({ where: { verificationStatus: "suspended" } }),
      db.product.count(),
      db.product.count({ where: { status: "active" } }),
      db.product.count({ where: { status: "pending_review" } }),
      db.product.count({ where: { status: "rejected" } }),
      db.enquiry.count(),
      db.customJewelleryRequest.count(),
      db.enquiryReport.count({ where: { status: { in: ["open", "under_review"] } } }),
      db.profile.count(),
      db.profile.count({ where: { accountStatus: "suspended" } }),
      db.auditLog.findMany({
        take: 10,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          reason: true,
          createdAt: true,
        },
      }),
    ]);

    return successResponse({
      totalShops,
      pendingShops,
      verifiedShops,
      rejectedShops,
      suspendedShops,
      totalProducts,
      activeProducts,
      pendingReviewProducts,
      rejectedProducts,
      totalEnquiries,
      totalCustomRequests,
      openReports,
      totalUsers,
      suspendedUsers,
      recentAuditLogs: recentLogs.map((l) => ({
        id: l.id,
        action: l.action,
        entityType: l.entityType,
        entityId: l.entityId,
        reason: l.reason,
        createdAt: l.createdAt.toISOString(),
      })),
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
 * Lists shops with full verification details for administrative review.
 */
export async function listAdminShopsAction(status?: string): Promise<ActionResponse<AdminShopRecord[]>> {
  try {
    await assertPlatformPermission(["shops.read", "shops.verify", "shops.manage"]);

    const where = status ? { verificationStatus: status } : {};
    const shops = await db.shop.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: {
            products: true,
            branches: {
              where: { status: "active" },
            },
          },
        },
      },
    });

    return successResponse(
      shops.map((s) => ({
        id: s.id,
        slug: s.slug,
        displayName: s.displayName,
        legalName: s.legalName,
        verificationStatus: s.verificationStatus,
        sellingStatus: s.sellingStatus,
        locality: s.locality,
        address: s.address,
        contactEmail: s.contactEmail,
        contactPhone: s.contactPhone,
        productCount: s._count.products,
        activeBranchCount: s._count.branches,
        branchEligible: s._count.branches >= MIN_ACTIVE_BRANCHES_FOR_ACTIVATION,
        createdAt: s.createdAt.toISOString(),
      }))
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
 * Approves, puts under review, rejects, or suspends a showroom and records an immutable audit log.
 */
export async function verifyShopAction(
  shopId: string,
  newStatus: "verified" | "rejected" | "suspended" | "under_review",
  reason: string,
  options?: { allowWithoutPhysicalBranch?: boolean }
): Promise<ActionResponse<{ id: string; verificationStatus: string; sellingStatus: string }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission("shops.verify");

    if (!reason || reason.trim().length < 3) {
      throw new ValidationError("A clear administrative audit reason (min. 3 characters) is required.");
    }

    const shop = await db.shop.findUnique({
      where: { id: shopId },
    });

    if (!shop) {
      throw new NotFoundError("Showroom target");
    }

    await assertNotShowroomAffiliate(db, shopId, session.user.id);

    const previousStatus = shop.verificationStatus;
    const nextSellingStatus =
      newStatus === "verified" ? "active" : newStatus === "under_review" ? "pending" : "suspended";

    await db.$transaction(async (tx) => {
      await assertNotShowroomAffiliate(tx, shopId, session.user.id);

      const allowWithoutPhysicalBranch = Boolean(options?.allowWithoutPhysicalBranch);
      if (newStatus === "verified" && !allowWithoutPhysicalBranch) {
        await assertShopActivationBranchEligibility(tx, shopId);
      }

      await tx.shop.update({
        where: { id: shopId },
        data: {
          verificationStatus: newStatus,
          sellingStatus: nextSellingStatus,
        },
      });

      await tx.shopOnboardingApplication.updateMany({
        where: { shopId },
        data: {
          applicationState: newStatus,
          adminReviewNotes: reason.trim(),
          lastReviewedBy: session.user.id,
          lastReviewedAt: new Date(),
        },
      });

      await tx.shopStatusHistory.create({
        data: {
          shopId,
          oldStatus: previousStatus,
          newStatus,
          reason: reason.trim(),
          actorId: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          action: "shop.verify",
          entityType: "shop",
          entityId: shopId,
          shopId,
          actorId: session.user.id,
          actorRole: primaryRole,
          reason: `Verification status changed from ${previousStatus} to ${newStatus}: ${reason.trim()}`,
          beforeState: sanitizeAuditMetadata({
            verificationStatus: previousStatus,
            sellingStatus: shop.sellingStatus,
          }),
          afterState: sanitizeAuditMetadata({
            verificationStatus: newStatus,
            sellingStatus: nextSellingStatus,
            ...(options?.allowWithoutPhysicalBranch ? { branchRequirementOverridden: true } : {}),
          }),
        },
      });
    });

    logger.info("Shop verification updated", {
      shopId,
      newStatus,
      adminId: session.user.id,
    });

    if (newStatus === "verified") {
      void trackTrustedServerAnalyticsEvent({
        eventName: "storefront_published",
        shopId,
        userId: session.user.id,
        metadata: { previousStatus },
      });
    }

    void dispatchShopStaffNotification(shopId, [], {
      eventType:
        newStatus === "verified"
          ? "showroom_application_approved"
          : "showroom_application_rejected",
      category: "moderation",
      entityType: "shop",
      entityId: shopId,
      title:
        newStatus === "verified"
          ? `Showroom Verified: ${shop.displayName}`
          : `Showroom Verification Update: ${shop.displayName}`,
      safePreview:
        newStatus === "verified"
          ? `Congratulations! ${shop.displayName} has been verified as an authentic showroom on AURIVON.`
          : `Showroom verification status updated to ${newStatus}. Reason: ${reason.trim()}`,
      targetPath: "/seller/dashboard",
      idempotencyBaseKey: `shop_verify:${shopId}:${newStatus}`,
    });

    return successResponse({
      id: shopId,
      verificationStatus: newStatus,
      sellingStatus: nextSellingStatus,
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
 * Lists products across all showrooms for administrative catalogue moderation.
 */
export async function listAdminProductsAction(): Promise<ActionResponse<AdminProductRecord[]>> {
  try {
    await assertPlatformPermission(["moderation.read", "moderation.manage", "catalogue.manage"]);

    const products = await db.product.findMany({
      orderBy: { updatedAt: "desc" },
      take: 200,
      include: {
        shop: { select: { id: true, displayName: true, slug: true, sellingStatus: true } },
        category: { select: { id: true, name: true } },
        images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 },
      },
    });

    return successResponse(
      products.map((p) => ({
        id: p.id,
        title: p.title,
        slug: p.slug,
        sku: p.sku,
        status: p.status,
        statusReason: p.statusReason ?? null,
        availabilityStatus: p.availabilityStatus,
        stockMode: p.stockMode,
        trackInventory: p.trackInventory,
        grossWeight: p.grossWeight ? Number(p.grossWeight) : null,
        netWeight: p.netWeight ? Number(p.netWeight) : null,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
        shop: p.shop,
        category: p.category,
        primaryImage: p.images[0]?.storagePath ?? null,
      }))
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
 * Moderates a product listing across all 6 lifecycle states with configurable publication checks and audit trail.
 */
export async function moderateProductAction(
  productId: string,
  newStatus: ProductStatus,
  reason?: string
): Promise<ActionResponse<{ id: string; status: string; statusReason: string | null }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission([
      "moderation.manage",
      "catalogue.manage",
    ]);

    const validStatuses: ProductStatus[] = [
      "draft",
      "pending_review",
      "rejected",
      "active",
      "inactive",
      "archived",
    ];
    if (!validStatuses.includes(newStatus)) {
      throw new ValidationError(`Unsupported moderation status '${newStatus}'.`);
    }

    if (newStatus === "rejected" && (!reason || reason.trim().length < 3)) {
      throw new ValidationError(
        "A clear moderation rejection reason (min. 3 characters) is required when rejecting a product."
      );
    }

    const product = await db.product.findUnique({
      where: { id: productId },
      include: {
        shop: { select: { verificationStatus: true, sellingStatus: true } },
        _count: { select: { images: true } },
      },
    });

    if (!product) {
      throw new NotFoundError("Product");
    }

    const [policy, taxonomyCtx] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
    ]);

    if (newStatus === "active") {
      const catNode = product.categoryId ? taxonomyCtx.nodeMap.get(product.categoryId) : null;
      const catPath = product.categoryId
        ? resolveProductTaxonomy(product.categoryId, taxonomyCtx.nodeMap)
        : null;

      const pubCheck = validateProductForPublication(
        {
          title: product.title,
          categoryId: product.categoryId,
          grossWeight: product.grossWeight ? Number(product.grossWeight) : null,
          netWeight: product.netWeight ? Number(product.netWeight) : null,
          imageCount: product._count.images,
          shop: product.shop,
          categoryIsActive: catNode?.isActive ?? true,
          categoryHasInactiveAncestor: catPath?.hasInactiveNode ?? false,
        },
        policy
      );
      if (!pubCheck.valid) {
        throw new ValidationError(
          pubCheck.issues[0]?.message || "Product does not satisfy publication policy gates.",
          pubCheck.issues
        );
      }

      if (product.categoryId) {
        const existingAttrRecords = await getProductExistingAttributeRecords(db, productId);
        const effectiveAttributes = resolveEffectiveAttributesForNode(
          product.categoryId,
          taxonomyCtx.nodeMap,
          taxonomyCtx.bindings,
          taxonomyCtx.defMap,
          { includeInactiveDefinitions: true }
        );
        const attrCheck = validateProductAttributes({
          categoryId: product.categoryId,
          effectiveAttributes,
          allDefinitions: taxonomyCtx.definitions,
          existingValues: existingAttrRecords,
          legacyAttributesBag: (product.attributes as Record<string, unknown>) ?? {},
          enforceRequired: true,
          tolerantOfUnchangedInactive: true,
        });
        if (!attrCheck.valid) {
          throw new ValidationError(
            attrCheck.issues[0]?.message || "Product attributes do not satisfy category requirements.",
            attrCheck.issues
          );
        }
      }
    }

    const lifecycleTimestamps = buildLifecycleTimestampUpdate({
      nextStatus: newStatus,
      previousStatus: product.status as ProductStatus,
      actorId: session.user.id,
      reason: reason ?? null,
      existing: {
        publishedAt: product.publishedAt,
        inactiveAt: product.inactiveAt,
        archivedAt: product.archivedAt,
        submittedForReviewAt: product.submittedForReviewAt,
        rejectedAt: product.rejectedAt,
        statusReason: product.statusReason,
      },
    });

    await db.$transaction(async (tx) => {
      await tx.product.update({
        where: { id: productId },
        data: {
          status: newStatus,
          publishedAt: lifecycleTimestamps.publishedAt,
          inactiveAt: lifecycleTimestamps.inactiveAt,
          archivedAt: lifecycleTimestamps.archivedAt,
          submittedForReviewAt: lifecycleTimestamps.submittedForReviewAt,
          rejectedAt: lifecycleTimestamps.rejectedAt,
          statusReason: lifecycleTimestamps.statusReason,
          updatedBy: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          action: "product.moderate",
          entityType: "product",
          entityId: productId,
          shopId: product.shopId,
          actorId: session.user.id,
          actorRole: primaryRole,
          reason: reason?.trim() || `Product status updated from ${product.status} to ${newStatus}`,
          beforeState: sanitizeAuditMetadata({ status: product.status, statusReason: product.statusReason }),
          afterState: sanitizeAuditMetadata({ status: newStatus, statusReason: lifecycleTimestamps.statusReason }),
        },
      });
    });

    if (newStatus === "active" || newStatus === "rejected") {
      void dispatchShopStaffNotification(product.shopId, ["catalogue.manage"], {
        eventType: newStatus === "active" ? "product_approved" : "product_rejected",
        category: "moderation",
        entityType: "product",
        entityId: productId,
        title:
          newStatus === "active"
            ? `Product Listing Approved: ${product.title}`
            : `Product Moderation Notice: ${product.title}`,
        safePreview:
          newStatus === "active"
            ? `Your product listing "${product.title}" has passed marketplace moderation and is now published.`
            : `Product "${product.title}" was rejected during moderation. Reason: ${lifecycleTimestamps.statusReason || "Policy requirements not met"}.`,
        targetPath: "/seller/products",
        idempotencyBaseKey: `product_mod:${productId}:${newStatus}`,
      });
    }

    return successResponse({
      id: productId,
      status: newStatus,
      statusReason: lifecycleTimestamps.statusReason,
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
 * Lists platform-wide customer enquiries for administrative inspection.
 */
export async function listAdminEnquiriesAction(): Promise<ActionResponse<AdminEnquiryRecord[]>> {
  try {
    await assertAdminSession();

    const enquiries = await db.enquiry.findMany({
      orderBy: { createdAt: "desc" },
      take: 150,
      include: {
        shop: { select: { displayName: true } },
        product: { select: { title: true } },
      },
    });

    return successResponse(
      enquiries.map((e) => ({
        id: e.id,
        referenceNumber: e.referenceNumber,
        shopId: e.shopId,
        shopName: e.shop.displayName,
        productTitle: e.product?.title ?? null,
        customRequestId: e.customRequestId ?? null,
        customerName: e.customerName,
        customerEmail: e.customerEmail,
        customerPhone: e.customerPhone,
        enquiryType: e.enquiryType,
        status: e.status,
        message: e.message,
        createdAt: e.createdAt.toISOString(),
      }))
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
 * Lists immutable audit logs with actor and shop details.
 */
export async function listAdminAuditLogsAction(
  limit: number = 100
): Promise<ActionResponse<AdminAuditLogRecord[]>> {
  try {
    await assertPlatformPermission("audit.read");

    const logs = await db.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: Math.min(200, Math.max(10, limit)),
      include: {
        actor: { select: { displayName: true, email: true } },
        shop: { select: { displayName: true } },
      },
    });

    return successResponse(
      logs.map((l) => ({
        id: l.id,
        actorId: l.actorId,
        actorName: l.actor?.displayName ?? null,
        actorEmail: l.actor?.email ?? null,
        actorRole: l.actorRole,
        action: l.action,
        entityType: l.entityType,
        entityId: l.entityId,
        shopName: l.shop?.displayName ?? null,
        reason: l.reason,
        beforeState: (l.beforeState as Record<string, unknown> | null) ?? null,
        afterState: (l.afterState as Record<string, unknown> | null) ?? null,
        createdAt: l.createdAt.toISOString(),
      }))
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
 * Lists user profiles with platform roles and active shop memberships.
 */
export async function listAdminUsersAction(): Promise<ActionResponse<AdminUserRecord[]>> {
  try {
    await assertPlatformPermission(["users.read", "users.manage"]);

    const profiles = await db.profile.findMany({
      orderBy: { createdAt: "desc" },
      take: 150,
      include: {
        platformRoleAssignments: {
          where: { revokedAt: null },
          select: { roleCode: true },
        },
        memberships: {
          where: { revokedAt: null },
          include: {
            shop: { select: { id: true, displayName: true } },
          },
        },
      },
    });

    return successResponse(
      profiles.map((p) => ({
        id: p.id,
        displayName: p.displayName,
        email: p.email,
        phone: p.phone,
        accountStatus: p.accountStatus,
        platformRoles: p.platformRoleAssignments.map((r) => r.roleCode),
        shopMemberships: p.memberships.map((m) => ({
          shopId: m.shopId,
          shopName: m.shop.displayName,
          role: m.role,
          status: m.status,
        })),
        createdAt: p.createdAt.toISOString(),
      }))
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
 * Activates or suspends a platform user account with immutable audit logging.
 */
export async function toggleAdminUserStatusAction(
  targetUserId: string,
  nextStatus: "active" | "suspended",
  reason: string
): Promise<ActionResponse<{ id: string; accountStatus: string }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission("users.manage");

    if (targetUserId === session.user.id) {
      throw new ForbiddenError("You cannot suspend your own active administrator account.");
    }

    if (!reason || reason.trim().length < 3) {
      throw new ValidationError("Audit reason is required when changing user account status.");
    }

    const profile = await db.profile.findUnique({ where: { id: targetUserId } });
    if (!profile) {
      throw new NotFoundError("Target user profile");
    }

    await db.$transaction(async (tx) => {
      await tx.profile.update({
        where: { id: targetUserId },
        data: { accountStatus: nextStatus },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action:
            nextStatus === "suspended"
              ? "user.account.suspended"
              : "user.account.reinstated",
          entityType: "profile",
          entityId: targetUserId,
          reason: reason.trim(),
          beforeState: sanitizeAuditMetadata({ accountStatus: profile.accountStatus }),
          afterState: sanitizeAuditMetadata({ accountStatus: nextStatus }),
        },
      });
    });

    return successResponse({ id: targetUserId, accountStatus: nextStatus });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

// =============================================================================
// ENGAGEMENT & CUSTOM JEWELLERY GOVERNANCE CONSOLE (Module 07)
// Strictly read-only inspection of enquiries, custom briefs, and quotation chains.
// Admin can review/moderate flagged `enquiry_reports` with immutable audit logs,
// and CANNOT edit or override seller quotation monetary snapshots.
// =============================================================================

export interface AdminEngagementAttachmentItem {
  id: string;
  retrievalPath: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  caption: string | null;
  createdAt: string;
}

export interface AdminEngagementEnquiryRecord {
  id: string;
  referenceNumber: string;
  shopId: string;
  shopName: string;
  shopSlug: string;
  productId: string | null;
  productTitle: string | null;
  customRequestId: string | null;
  customRequestReferenceNumber: string | null;
  customerId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  enquiryType: string;
  status: string;
  subject: string | null;
  message: string;
  assignedMembershipId: string | null;
  assignedMemberName: string | null;
  internalNoteCount: number;
  quotationCount: number;
  latestQuotationId: string | null;
  latestQuotationNumber: string | null;
  latestQuotationStatus: string | null;
  latestQuotationEffectiveStatus: string | null;
  latestQuotationTotal: string | null;
  lastRespondedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  customRequestSummary: {
    id: string;
    referenceNumber: string;
    jewelleryType: string | null;
    metalPreference: string | null;
    purityPreference: string | null;
    stonePreference: string | null;
    designDescription: string;
    budgetLabel: string | null;
    isPartial: boolean;
    status: string;
    attachments: AdminEngagementAttachmentItem[];
  } | null;
  statusHistory: SerializedStatusHistoryEntry[];
}

export interface AdminCustomRequestRecord {
  id: string;
  referenceNumber: string;
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  categoryName: string | null;
  subcategoryName: string | null;
  productTypeName: string | null;
  jewelleryType: string | null;
  metalPreference: string | null;
  purityPreference: string | null;
  stonePreference: string | null;
  designDescription: string;
  occasion: string | null;
  approxWeightGrams: number | null;
  weightNotes: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetLabel: string | null;
  currency: string;
  preferredContact: string | null;
  additionalRequirements: string | null;
  isPartial: boolean;
  status: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  attachments: AdminEngagementAttachmentItem[];
  linkedEnquiries: Array<{
    id: string;
    referenceNumber: string;
    shopId: string;
    shopName: string;
    shopSlug: string;
    status: string;
    createdAt: string;
  }>;
  statusHistory: SerializedStatusHistoryEntry[];
}

export interface AdminQuotationChainResult {
  enquiryId: string;
  enquiryReferenceNumber: string;
  customRequestId: string | null;
  customRequestReferenceNumber: string | null;
  shopId: string;
  shopName: string;
  readOnlyGovernanceNotice: string;
  quotations: QuotationDTO[];
}

/**
 * Paginated platform-wide enquiries console for Admin Engagement Governance.
 */
export async function listAdminEngagementWorkspaceAction(params?: {
  search?: string;
  status?: string;
  enquiryType?: string;
  page?: number;
  limit?: number;
}): Promise<ActionResponse<PaginatedResult<AdminEngagementEnquiryRecord>>> {
  try {
    await assertAdminSession();

    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(1, params?.limit ?? 15));
    const search = params?.search?.trim();

    const where: Prisma.EnquiryWhereInput = {};
    if (params?.status && params.status !== "all") {
      where.status = params.status;
    }
    if (params?.enquiryType && params.enquiryType !== "all") {
      where.enquiryType = params.enquiryType;
    }
    if (search) {
      where.OR = [
        { referenceNumber: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { customerEmail: { contains: search, mode: "insensitive" } },
        { subject: { contains: search, mode: "insensitive" } },
        { message: { contains: search, mode: "insensitive" } },
        { shop: { displayName: { contains: search, mode: "insensitive" } } },
        { customRequest: { referenceNumber: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [totalCount, rows] = await Promise.all([
      db.enquiry.count({ where }),
      db.enquiry.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          shop: { select: { displayName: true, slug: true } },
          product: { select: { title: true } },
          assignedMember: {
            select: {
              id: true,
              user: { select: { displayName: true, email: true } },
            },
          },
          customRequest: {
            include: {
              attachments: {
                where: { status: "uploaded" },
                orderBy: { createdAt: "asc" },
              },
            },
          },
          quotations: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: {
              id: true,
              quotationNumber: true,
              status: true,
              validUntil: true,
              adjustedTotal: true,
            },
          },
          _count: {
            select: {
              quotations: true,
              internalNotes: true,
            },
          },
          statusHistory: {
            orderBy: { createdAt: "asc" },
            include: { actor: { select: { displayName: true } } },
          },
        },
      }),
    ]);

    const now = new Date();
    const items: AdminEngagementEnquiryRecord[] = rows.map((e) => {
      const latestQuote = e.quotations[0] ?? null;
      const latestLifecycle = latestQuote
        ? resolveQuotationLifecycleState(latestQuote.status, latestQuote.validUntil, now)
        : null;

      return {
        id: e.id,
        referenceNumber: e.referenceNumber,
        shopId: e.shopId,
        shopName: e.shop.displayName,
        shopSlug: e.shop.slug,
        productId: e.productId,
        productTitle: e.product?.title ?? null,
        customRequestId: e.customRequestId,
        customRequestReferenceNumber: e.customRequest?.referenceNumber ?? null,
        customerId: e.customerId,
        customerName: e.customerName,
        customerEmail: e.customerEmail,
        customerPhone: e.customerPhone,
        enquiryType: e.enquiryType,
        status: e.status,
        subject: e.subject,
        message: e.message,
        assignedMembershipId: e.assignedMembershipId,
        assignedMemberName:
          e.assignedMember?.user?.displayName || e.assignedMember?.user?.email || null,
        internalNoteCount: e._count.internalNotes,
        quotationCount: e._count.quotations,
        latestQuotationId: latestQuote?.id ?? null,
        latestQuotationNumber: latestQuote?.quotationNumber ?? null,
        latestQuotationStatus: latestQuote?.status ?? null,
        latestQuotationEffectiveStatus: latestLifecycle?.effectiveStatus ?? null,
        latestQuotationTotal: latestQuote ? latestQuote.adjustedTotal.toString() : null,
        lastRespondedAt: e.lastRespondedAt ? e.lastRespondedAt.toISOString() : null,
        closedAt: e.closedAt ? e.closedAt.toISOString() : null,
        createdAt: e.createdAt.toISOString(),
        updatedAt: e.updatedAt.toISOString(),
        customRequestSummary: e.customRequest
          ? {
              id: e.customRequest.id,
              referenceNumber: e.customRequest.referenceNumber,
              jewelleryType: e.customRequest.jewelleryType,
              metalPreference: e.customRequest.metalPreference,
              purityPreference: e.customRequest.purityPreference,
              stonePreference: e.customRequest.stonePreference,
              designDescription: e.customRequest.designDescription,
              budgetLabel: e.customRequest.budgetLabel,
              isPartial: e.customRequest.isPartial,
              status: e.customRequest.status,
              attachments: e.customRequest.attachments.map((att) => ({
                id: att.id,
                retrievalPath: att.retrievalPath,
                originalFileName: att.originalFileName,
                mimeType: att.mimeType,
                fileSizeBytes: att.fileSizeBytes,
                caption: att.caption,
                createdAt: att.createdAt.toISOString(),
              })),
            }
          : null,
        statusHistory: e.statusHistory.map((h) => ({
          id: h.id,
          entityType: "enquiry",
          fromStatus: h.fromStatus,
          toStatus: h.toStatus,
          actorId: h.actorId,
          actorName: h.actor?.displayName ?? null,
          actorRole: h.actorRole,
          reason: h.reason,
          createdAt: h.createdAt.toISOString(),
        })),
      };
    });

    return successResponse({
      items,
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
 * Paginated custom jewellery requests ledger for Admin inspection.
 */
export async function listAdminCustomRequestsAction(params?: {
  search?: string;
  status?: string;
  page?: number;
  limit?: number;
}): Promise<ActionResponse<PaginatedResult<AdminCustomRequestRecord>>> {
  try {
    await assertAdminSession();

    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(1, params?.limit ?? 15));
    const search = params?.search?.trim();

    const where: Prisma.CustomJewelleryRequestWhereInput = {};
    if (params?.status && params.status !== "all") {
      where.status = params.status;
    }
    if (search) {
      where.OR = [
        { referenceNumber: { contains: search, mode: "insensitive" } },
        { designDescription: { contains: search, mode: "insensitive" } },
        { jewelleryType: { contains: search, mode: "insensitive" } },
        { metalPreference: { contains: search, mode: "insensitive" } },
        { customer: { displayName: { contains: search, mode: "insensitive" } } },
        { customer: { email: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [totalCount, rows] = await Promise.all([
      db.customJewelleryRequest.count({ where }),
      db.customJewelleryRequest.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          customer: { select: { displayName: true, email: true } },
          category: { select: { name: true } },
          subcategory: { select: { name: true } },
          productType: { select: { name: true } },
          attachments: {
            where: { status: "uploaded" },
            orderBy: { createdAt: "asc" },
          },
          enquiries: {
            orderBy: { createdAt: "asc" },
            include: {
              shop: { select: { id: true, displayName: true, slug: true } },
            },
          },
          statusHistory: {
            orderBy: { createdAt: "asc" },
            include: { actor: { select: { displayName: true } } },
          },
        },
      }),
    ]);

    const items: AdminCustomRequestRecord[] = rows.map((r) => ({
      id: r.id,
      referenceNumber: r.referenceNumber,
      customerId: r.customerId,
      customerName: r.customer?.displayName ?? null,
      customerEmail: r.customer?.email ?? null,
      categoryName: r.category?.name ?? null,
      subcategoryName: r.subcategory?.name ?? null,
      productTypeName: r.productType?.name ?? null,
      jewelleryType: r.jewelleryType,
      metalPreference: r.metalPreference,
      purityPreference: r.purityPreference,
      stonePreference: r.stonePreference,
      designDescription: r.designDescription,
      occasion: r.occasion,
      approxWeightGrams: r.approxWeightGrams ? Number(r.approxWeightGrams) : null,
      weightNotes: r.weightNotes,
      budgetMin: r.budgetMin ? Number(r.budgetMin) : null,
      budgetMax: r.budgetMax ? Number(r.budgetMax) : null,
      budgetLabel: r.budgetLabel,
      currency: r.currency,
      preferredContact: r.preferredContact,
      additionalRequirements: r.additionalRequirements,
      isPartial: r.isPartial,
      status: r.status,
      version: r.version,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      attachments: r.attachments.map((a) => ({
        id: a.id,
        retrievalPath: a.retrievalPath,
        originalFileName: a.originalFileName,
        mimeType: a.mimeType,
        fileSizeBytes: a.fileSizeBytes,
        caption: a.caption,
        createdAt: a.createdAt.toISOString(),
      })),
      linkedEnquiries: r.enquiries.map((e) => ({
        id: e.id,
        referenceNumber: e.referenceNumber,
        shopId: e.shopId,
        shopName: e.shop.displayName,
        shopSlug: e.shop.slug,
        status: e.status,
        createdAt: e.createdAt.toISOString(),
      })),
      statusHistory: r.statusHistory.map((h) => ({
        id: h.id,
        entityType: "custom_request",
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        actorId: h.actorId,
        actorName: h.actor?.displayName ?? null,
        actorRole: h.actorRole,
        reason: h.reason,
        createdAt: h.createdAt.toISOString(),
      })),
    }));

    return successResponse({
      items,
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
 * Strictly READ-ONLY inspection of the complete immutable quotation version chain
 * and pricing/rate snapshots for an enquiry. Platform administrators cannot edit or override quotations.
 */
export async function getAdminQuotationChainAction(
  enquiryId: string
): Promise<ActionResponse<AdminQuotationChainResult>> {
  try {
    await assertAdminSession();

    const enquiry = await db.enquiry.findUnique({
      where: { id: enquiryId },
      select: {
        id: true,
        referenceNumber: true,
        customRequestId: true,
        customRequest: { select: { referenceNumber: true } },
        shopId: true,
        shop: { select: { displayName: true } },
      },
    });
    if (!enquiry) {
      throw new NotFoundError("Enquiry");
    }

    const rows = await db.quotation.findMany({
      where: { enquiryId },
      orderBy: [{ versionNumber: "asc" }, { createdAt: "asc" }],
      include: {
        product: { select: { title: true } },
        shop: { select: { displayName: true, slug: true } },
        enquiry: { select: { referenceNumber: true } },
        customRequest: { select: { referenceNumber: true } },
        statusHistory: {
          orderBy: { createdAt: "asc" },
          include: { actor: { select: { displayName: true } } },
        },
      },
    });

    const now = new Date();
    const quotations: QuotationDTO[] = rows.map((q) => {
      const lifecycle = resolveQuotationLifecycleState(q.status, q.validUntil, now);
      return {
        id: q.id,
        quotationGroupId: q.quotationGroupId,
        quotationNumber: q.quotationNumber,
        versionNumber: q.versionNumber,
        enquiryId: q.enquiryId,
        customRequestId: q.customRequestId ?? null,
        shopId: q.shopId,
        productId: q.productId,
        customerId: q.customerId,
        rateRecordId: q.rateRecordId,
        priceSnapshotId: q.priceSnapshotId,
        status: q.status as QuotationStatus,
        effectiveStatus: lifecycle.effectiveStatus as QuotationStatus,
        isExpired: lifecycle.isExpired,
        pricingMode: q.pricingMode as QuotationDTO["pricingMode"],
        isManualAdjustment: q.isManualAdjustment,
        currency: q.currency,
        rateSnapshot: (q.rateSnapshotJson as Record<string, unknown>) ?? {},
        inputsSnapshot: (q.inputsSnapshotJson as Record<string, unknown>) ?? {},
        breakdownSnapshot: (q.breakdownSnapshotJson as Record<string, unknown>) ?? {},
        calculatedPreTax: q.calculatedPreTax.toString(),
        calculatedTax: q.calculatedTax.toString(),
        calculatedTotal: q.calculatedTotal.toString(),
        adjustedPreTax: q.adjustedPreTax ? q.adjustedPreTax.toString() : null,
        adjustedTax: q.adjustedTax ? q.adjustedTax.toString() : null,
        adjustedTotal: q.adjustedTotal.toString(),
        adjustmentDelta: q.adjustmentDelta.toString(),
        adjustmentReason: q.adjustmentReason,
        validityHours: q.validityHours.toString(),
        issuedAt: q.issuedAt.toISOString(),
        validUntil: q.validUntil.toISOString(),
        sellerNotes: q.sellerNotes,
        proposedDesignDetails: q.proposedDesignDetails ?? null,
        acceptedAt: q.acceptedAt ? q.acceptedAt.toISOString() : null,
        declinedAt: q.declinedAt ? q.declinedAt.toISOString() : null,
        withdrawnAt: q.withdrawnAt ? q.withdrawnAt.toISOString() : null,
        revisionRequestedAt: q.revisionRequestedAt
          ? q.revisionRequestedAt.toISOString()
          : null,
        customerResponseMessage: q.customerResponseMessage ?? null,
        version: q.version ?? 1,
        supersededById: q.supersededById,
        createdAt: q.createdAt.toISOString(),
        productTitle: q.product?.title ?? null,
        shopName: q.shop?.displayName ?? null,
        shopSlug: q.shop?.slug ?? null,
        enquiryReferenceNumber: q.enquiry?.referenceNumber ?? null,
        customRequestReferenceNumber: q.customRequest?.referenceNumber ?? null,
        statusHistory: q.statusHistory.map((h) => ({
          id: h.id,
          fromStatus: h.fromStatus,
          toStatus: h.toStatus,
          actorRole: h.actorRole,
          actorName: h.actor?.displayName ?? null,
          message: h.message,
          createdAt: h.createdAt.toISOString(),
        })),
      };
    });

    return successResponse({
      enquiryId: enquiry.id,
      enquiryReferenceNumber: enquiry.referenceNumber,
      customRequestId: enquiry.customRequestId,
      customRequestReferenceNumber: enquiry.customRequest?.referenceNumber ?? null,
      shopId: enquiry.shopId,
      shopName: enquiry.shop.displayName,
      readOnlyGovernanceNotice:
        "Read-only snapshot inspection. Platform administrators cannot alter seller pricing totals or bullion rate snapshots.",
      quotations,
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
 * Paginated list of customer/seller flagged engagement reports (`enquiry_reports`).
 */
export async function listAdminEngagementReportsAction(params?: {
  status?: string;
  page?: number;
  limit?: number;
}): Promise<ActionResponse<PaginatedResult<SerializedEngagementReport>>> {
  try {
    await assertPlatformPermission(["reports.read", "reports.manage"]);

    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(1, params?.limit ?? 15));

    const where: Prisma.EnquiryReportWhereInput = {};
    if (params?.status && params.status !== "all") {
      where.status = params.status;
    }

    const [totalCount, rows] = await Promise.all([
      db.enquiryReport.count({ where }),
      db.enquiryReport.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          enquiry: { select: { referenceNumber: true } },
          customRequest: { select: { referenceNumber: true } },
          shop: { select: { displayName: true } },
          reporter: { select: { displayName: true, email: true } },
          reviewer: { select: { displayName: true } },
          assignedAdmin: { select: { displayName: true } },
        },
      }),
    ]);

    const shopIds = Array.from(new Set(rows.map((r) => r.shopId).filter((id): id is string => Boolean(id))));
    const reporterIds = Array.from(new Set(rows.map((r) => r.reportedBy)));

    const [shopCounts, reporterCounts] = await Promise.all([
      shopIds.length > 0
        ? db.enquiryReport.groupBy({
            by: ["shopId"],
            where: { shopId: { in: shopIds } },
            _count: { id: true },
          })
        : Promise.resolve([]),
      reporterIds.length > 0
        ? db.enquiryReport.groupBy({
            by: ["reportedBy"],
            where: { reportedBy: { in: reporterIds } },
            _count: { id: true },
          })
        : Promise.resolve([]),
    ]);

    const shopCountMap = new Map(shopCounts.map((c) => [c.shopId, c._count.id]));
    const reporterCountMap = new Map(reporterCounts.map((c) => [c.reportedBy, c._count.id]));

    const items: SerializedEngagementReport[] = rows.map((r) => ({
      id: r.id,
      enquiryId: r.enquiryId,
      enquiryReferenceNumber: r.enquiry?.referenceNumber ?? null,
      customRequestId: r.customRequestId,
      customRequestReferenceNumber: r.customRequest?.referenceNumber ?? null,
      shopId: r.shopId,
      shopName: r.shop?.displayName ?? null,
      reportedBy: r.reportedBy,
      reporterName: r.reporter?.displayName ?? null,
      reporterEmail: r.reporter?.email ?? null,
      reporterRole: r.reporterRole,
      reasonCategory: r.reasonCategory,
      details: r.details,
      status: r.status,
      adminNotes: r.adminNotes,
      resolutionAction: r.resolutionAction,
      reviewedBy: r.reviewedBy,
      reviewerName: r.reviewer?.displayName ?? null,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      assignedAdminId: r.assignedAdminId ?? null,
      assignedAdminName: r.assignedAdmin?.displayName ?? null,
      assignedAt: r.assignedAt ? r.assignedAt.toISOString() : null,
      shopRepeatReportCount: r.shopId ? shopCountMap.get(r.shopId) ?? 1 : 0,
      reporterRepeatReportCount: reporterCountMap.get(r.reportedBy) ?? 1,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    return successResponse({
      items,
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
 * Reviews and moderates a flagged engagement report with immutable audit logging.
 */
export async function reviewAdminEngagementReportAction(rawInput: {
  reportId: string;
  status: "under_review" | "resolved" | "dismissed";
  resolutionAction?: string | null;
  adminNotes: string;
}): Promise<ActionResponse<SerializedEngagementReport>> {
  try {
    const { session, primaryRole } = await assertAdminGovernanceModerationSession();
    const parsed = reviewEngagementReportInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid report moderation input.",
        parsed.error.issues
      );
    }

    const input = parsed.data;
    const existing = await db.enquiryReport.findUnique({
      where: { id: input.reportId },
    });
    if (!existing) {
      throw new NotFoundError("Engagement report");
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.enquiryReport.update({
        where: { id: input.reportId },
        data: {
          status: input.status,
          resolutionAction: input.resolutionAction ?? null,
          adminNotes: input.adminNotes,
          reviewedBy: session.user.id,
          reviewedAt: new Date(),
        },
        include: {
          enquiry: { select: { referenceNumber: true } },
          customRequest: { select: { referenceNumber: true } },
          shop: { select: { displayName: true } },
          reporter: { select: { displayName: true, email: true } },
          reviewer: { select: { displayName: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action: "engagement.report.review",
          entityType: "enquiry_report",
          entityId: input.reportId,
          shopId: existing.shopId,
          reason: input.adminNotes,
          beforeState: {
            status: existing.status,
            resolutionAction: existing.resolutionAction,
          },
          afterState: {
            status: next.status,
            resolutionAction: next.resolutionAction,
          },
        },
      });

      return next;
    });

    return successResponse({
      id: updated.id,
      enquiryId: updated.enquiryId,
      enquiryReferenceNumber: updated.enquiry?.referenceNumber ?? null,
      customRequestId: updated.customRequestId,
      customRequestReferenceNumber: updated.customRequest?.referenceNumber ?? null,
      shopId: updated.shopId,
      shopName: updated.shop?.displayName ?? null,
      reportedBy: updated.reportedBy,
      reporterName: updated.reporter?.displayName ?? null,
      reporterEmail: updated.reporter?.email ?? null,
      reporterRole: updated.reporterRole,
      reasonCategory: updated.reasonCategory,
      details: updated.details,
      status: updated.status,
      adminNotes: updated.adminNotes,
      resolutionAction: updated.resolutionAction,
      reviewedBy: updated.reviewedBy,
      reviewerName: updated.reviewer?.displayName ?? null,
      reviewedAt: updated.reviewedAt ? updated.reviewedAt.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
