"use server";

import "server-only";
import { db } from "@/lib/db";
import {
  assertNotShowroomAffiliate,
  assertPlatformPermission,
  sanitizeAuditMetadata,
} from "@/lib/admin/permissions";
import {
  accountStatusGovernanceSchema,
  adminContentModerationSchema,
  assignEngagementReportSchema,
  productModerationInputSchema,
  resolveShowroomGovernanceTransition,
  showroomGovernanceInputSchema,
  updateAdminSettingSchema,
  updatePortalMaintenanceSchema,
  UUID_SCHEMA,
  type AdminContentModerationInput,
  type ProductModerationDecision,
  type ShowroomGovernanceDecision,
} from "@/lib/admin/schemas";
import { assertShopActivationBranchEligibility, MIN_ACTIVE_BRANCHES_FOR_ACTIVATION } from "@/lib/branches/eligibility";
import { buildLifecycleTimestampUpdate, validateProductForPublication } from "@/lib/catalogue/lifecycle";
import type { ProductStatus } from "@/lib/catalogue/schemas";
import { getCatalogueInventoryPolicy } from "@/lib/inventory/policy";
import {
  getProductExistingAttributeRecords,
  loadTaxonomyCatalog,
  resolveEffectiveAttributesForNode,
} from "@/lib/taxonomy/server";
import { resolveProductTaxonomy } from "@/lib/taxonomy/tree";
import { validateProductAttributes } from "@/lib/taxonomy/validator";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import {
  DEFAULT_HOMEPAGE_SECTION_CONFIG,
  HOMEPAGE_MERCHANDISING_SETTING_KEY,
  normalizeHomepageSectionConfig,
} from "@/lib/discovery/merchandising-config";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { logger } from "@/lib/logger";
import type { PaginatedResult } from "@/lib/engagement/types";
import type { Prisma } from "@prisma/client";

// =============================================================================
// DTO TYPES
// =============================================================================

export interface AdminShowroomDetailDTO {
  id: string;
  slug: string;
  displayName: string;
  legalName: string | null;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  address: string | null;
  locality: string | null;
  website: string | null;
  verificationStatus: string;
  sellingStatus: string;
  updatedAt: string;
  createdAt: string;
  activeBranchCount: number;
  branchEligible: boolean;
  onboardingApplication: {
    id: string;
    applicationState: string;
    legalBusinessName: string | null;
    tradeName: string | null;
    businessEntityType: string | null;
    gstinNumber: string | null;
    panNumber: string | null;
    bisHallmarkLicense: string | null;
    registeredAddressLine1: string | null;
    locality: string | null;
    city: string | null;
    state: string | null;
    pincode: string | null;
    contactPersonName: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
    businessSummary: string | null;
    onboardingNotes: string | null;
    adminReviewNotes: string | null;
    declarationAccepted: boolean;
    submittedAt: string | null;
    lastReviewedAt: string | null;
    lastReviewerName: string | null;
  } | null;
  kycDocuments: Array<{
    id: string;
    documentType: string;
    documentTitle: string | null;
    documentReference: string | null;
    retrievalPath: string;
    originalFileName: string;
    mimeType: string;
    fileSizeBytes: number;
    status: string;
    createdAt: string;
  }>;
  branches: Array<{
    id: string;
    name: string;
    address: string | null;
    locality: string | null;
    city: string | null;
    phone: string | null;
    isPrimary: boolean;
    status: string;
  }>;
  memberships: Array<{
    id: string;
    userId: string;
    displayName: string | null;
    email: string | null;
    accountStatus: string;
    role: string;
    status: string;
    joinedAt: string;
  }>;
  statusHistory: Array<{
    id: string;
    oldStatus: string | null;
    newStatus: string;
    reason: string | null;
    actorName: string | null;
    createdAt: string;
  }>;
  auditHistory: Array<{
    id: string;
    action: string;
    actorName: string | null;
    actorRole: string | null;
    reason: string | null;
    createdAt: string;
  }>;
}

export interface AdminProductModerationDetailDTO {
  id: string;
  title: string;
  slug: string | null;
  description: string | null;
  sku: string | null;
  status: string;
  statusReason: string | null;
  availabilityStatus: string;
  stockMode: string;
  trackInventory: boolean;
  grossWeight: number | null;
  netWeight: number | null;
  updatedAt: string;
  createdAt: string;
  shop: {
    id: string;
    displayName: string;
    slug: string;
    verificationStatus: string;
    sellingStatus: string;
  };
  category: {
    id: string;
    name: string;
    slug: string;
  } | null;
  images: Array<{
    id: string;
    storagePath: string;
    altText: string | null;
    isPrimary: boolean;
    sortOrder: number;
  }>;
  attributes: Array<{
    code: string;
    label: string;
    valueDisplay: string;
  }>;
  diagnosticFlags: string[];
  openReportCount: number;
  moderationHistory: Array<{
    id: string;
    action: string;
    actorName: string | null;
    actorRole: string | null;
    reason: string | null;
    beforeState: Record<string, unknown> | null;
    afterState: Record<string, unknown> | null;
    createdAt: string;
  }>;
}

export interface AdminCustomerDirectoryItem {
  id: string;
  displayName: string | null;
  email: string | null;
  phone: string | null;
  accountStatus: string;
  enquiryCount: number;
  customRequestCount: number;
  reportCount: number;
  updatedAt: string;
  createdAt: string;
}

export interface AdminCustomerDetailDTO {
  id: string;
  displayName: string | null;
  email: string | null;
  phone: string | null;
  accountStatus: string;
  updatedAt: string;
  createdAt: string;
  recentEnquiries: Array<{
    id: string;
    referenceNumber: string;
    shopName: string;
    enquiryType: string;
    status: string;
    createdAt: string;
  }>;
  recentCustomRequests: Array<{
    id: string;
    referenceNumber: string;
    jewelleryType: string | null;
    status: string;
    createdAt: string;
  }>;
  auditHistory: Array<{
    id: string;
    action: string;
    actorName: string | null;
    actorRole: string | null;
    reason: string | null;
    createdAt: string;
  }>;
}

export interface AdminSellerDirectoryItem {
  id: string;
  displayName: string | null;
  email: string | null;
  phone: string | null;
  accountStatus: string;
  memberships: Array<{
    id: string;
    shopId: string;
    shopName: string;
    shopSlug: string;
    shopVerificationStatus: string;
    shopSellingStatus: string;
    role: string;
    status: string;
  }>;
  updatedAt: string;
  createdAt: string;
}

export interface AdminSellerDetailDTO extends AdminSellerDirectoryItem {
  auditHistory: Array<{
    id: string;
    action: string;
    actorName: string | null;
    actorRole: string | null;
    reason: string | null;
    createdAt: string;
  }>;
}

export interface AdminContentModerationItem {
  entityType: "shop" | "product";
  entityId: string;
  shopId: string;
  shopName: string;
  title: string;
  description: string | null;
  status: string;
  mediaPreviewUrl: string | null;
  secondaryMediaUrl: string | null;
  images?: Array<{ id: string; storagePath: string; isPrimary: boolean }>;
  updatedAt: string;
}

export interface AdminAuditSearchItem {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string;
  shopId: string | null;
  shopName: string | null;
  reason: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminPlatformSettingsWorkspaceDTO {
  settings: Array<{
    key: string;
    value: Record<string, unknown>;
    description: string | null;
    updatedAt: string;
    updatedByName: string | null;
    editable: boolean;
  }>;
  maintenanceStates: Array<{
    portalCode: "customer" | "jeweller" | "admin";
    isMaintenance: boolean;
    message: string | null;
    updatedAt: string;
    updatedByName: string | null;
  }>;
  rolePermissionMatrix: Array<{
    roleCode: string;
    permissions: string[];
  }>;
  callerPermissions: string[];
}

export interface AssignableAdminOption {
  id: string;
  displayName: string;
  email: string | null;
  roles: string[];
}

function handleActionError<T>(error: unknown): ActionResponse<T> {
  if (error instanceof AppError) {
    return errorResponse(error.code, error.message, error.issues);
  }
  const mapped = mapDatabaseError(error);
  return errorResponse(mapped.code, mapped.message, mapped.issues);
}

// =============================================================================
// 1. SHOWROOM VERIFICATION & GOVERNANCE
// =============================================================================

export async function getAdminShowroomDetailAction(
  shopId: string
): Promise<ActionResponse<AdminShowroomDetailDTO>> {
  try {
    await assertPlatformPermission(["shops.read", "shops.verify", "shops.manage"]);
    const idCheck = UUID_SCHEMA.safeParse(shopId);
    if (!idCheck.success) {
      throw new ValidationError("Invalid showroom identifier.");
    }

    const shop = await db.shop.findUnique({
      where: { id: shopId },
      include: {
        onboardingApplication: {
          include: {
            reviewer: { select: { displayName: true } },
          },
        },
        kycDocuments: {
          where: { status: "uploaded" },
          orderBy: { createdAt: "desc" },
        },
        branches: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        },
        memberships: {
          orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
          include: {
            user: { select: { displayName: true, email: true, accountStatus: true } },
          },
        },
        statusHistory: {
          orderBy: { createdAt: "desc" },
          take: 25,
          include: {
            actor: { select: { displayName: true } },
          },
        },
      },
    });

    if (!shop) {
      throw new NotFoundError("Showroom");
    }

    const auditHistory = await db.auditLog.findMany({
      where: { shopId },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: {
        actor: { select: { displayName: true } },
      },
    });

    const activeBranchCount = shop.branches.filter((b) => b.status === "active").length;

    return successResponse({
      id: shop.id,
      slug: shop.slug,
      displayName: shop.displayName,
      legalName: shop.legalName,
      description: shop.description,
      logoUrl: shop.logoUrl,
      bannerUrl: shop.bannerUrl,
      contactEmail: shop.contactEmail,
      contactPhone: shop.contactPhone,
      address: shop.address,
      locality: shop.locality,
      website: shop.website,
      verificationStatus: shop.verificationStatus,
      sellingStatus: shop.sellingStatus,
      updatedAt: shop.updatedAt.toISOString(),
      createdAt: shop.createdAt.toISOString(),
      activeBranchCount,
      branchEligible: activeBranchCount >= MIN_ACTIVE_BRANCHES_FOR_ACTIVATION,
      onboardingApplication: shop.onboardingApplication
        ? {
            id: shop.onboardingApplication.id,
            applicationState: shop.onboardingApplication.applicationState,
            legalBusinessName: shop.onboardingApplication.legalBusinessName,
            tradeName: shop.onboardingApplication.tradeDisplayName,
            businessEntityType: shop.onboardingApplication.businessEntityType,
            gstinNumber: shop.onboardingApplication.gstin,
            panNumber: shop.onboardingApplication.pan,
            bisHallmarkLicense: shop.onboardingApplication.bisHallmarkLicense,
            registeredAddressLine1: shop.onboardingApplication.registeredAddressLine1,
            locality: shop.onboardingApplication.locality,
            city: shop.onboardingApplication.city,
            state: shop.onboardingApplication.state,
            pincode: shop.onboardingApplication.pincode,
            contactPersonName: shop.onboardingApplication.contactPersonName,
            contactPhone: shop.onboardingApplication.contactPhone,
            contactEmail: shop.onboardingApplication.contactEmail,
            businessSummary: shop.onboardingApplication.businessSummary,
            onboardingNotes: shop.onboardingApplication.onboardingNotes,
            adminReviewNotes: shop.onboardingApplication.adminReviewNotes,
            declarationAccepted: shop.onboardingApplication.declarationAccepted,
            submittedAt: shop.onboardingApplication.submittedAt?.toISOString() ?? null,
            lastReviewedAt: shop.onboardingApplication.lastReviewedAt?.toISOString() ?? null,
            lastReviewerName: shop.onboardingApplication.reviewer?.displayName ?? null,
          }
        : null,
      kycDocuments: shop.kycDocuments.map((d) => ({
        id: d.id,
        documentType: d.documentType,
        documentTitle: d.documentTitle,
        documentReference: d.documentReference,
        retrievalPath: d.retrievalPath,
        originalFileName: d.originalFileName,
        mimeType: d.mimeType,
        fileSizeBytes: d.fileSizeBytes,
        status: d.status,
        createdAt: d.createdAt.toISOString(),
      })),
      branches: shop.branches.map((b) => ({
        id: b.id,
        name: b.name,
        address: b.address,
        locality: b.locality,
        city: b.city,
        phone: b.contactPhone,
        isPrimary: b.isPrimary,
        status: b.status,
      })),
      memberships: shop.memberships.map((m) => ({
        id: m.id,
        userId: m.userId,
        displayName: m.user.displayName,
        email: m.user.email,
        accountStatus: m.user.accountStatus,
        role: m.role,
        status: m.status,
        joinedAt: m.joinedAt.toISOString(),
      })),
      statusHistory: shop.statusHistory.map((h) => ({
        id: h.id,
        oldStatus: h.oldStatus,
        newStatus: h.newStatus,
        reason: h.reason,
        actorName: h.actor?.displayName ?? null,
        createdAt: h.createdAt.toISOString(),
      })),
      auditHistory: auditHistory.map((a) => ({
        id: a.id,
        action: a.action,
        actorName: a.actor?.displayName ?? null,
        actorRole: a.actorRole,
        reason: a.reason,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

/**
 * Executes a validated showroom governance transition (approve, reject, request_info,
 * restrict, suspend, reinstate) with mandatory audit reason, non-self-verification check,
 * optimistic concurrency protection, and atomic audit logging.
 */
export async function executeShowroomGovernanceDecisionAction(rawInput: {
  shopId: string;
  decision: ShowroomGovernanceDecision;
  reason: string;
  expectedUpdatedAt?: string;
  allowWithoutPhysicalBranch?: boolean;
}): Promise<
  ActionResponse<{
    id: string;
    verificationStatus: string;
    sellingStatus: string;
    updatedAt: string;
  }>
> {
  try {
    const parsed = showroomGovernanceInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid showroom governance input.",
        parsed.error.issues
      );
    }

    const input = parsed.data;
    const isVerificationDecision =
      input.decision === "approve" ||
      input.decision === "reject" ||
      input.decision === "request_info";

    const { session, primaryRole } = await assertPlatformPermission(
      isVerificationDecision ? "shops.verify" : ["shops.manage", "shops.verify"]
    );

    const existing = await db.shop.findUnique({
      where: { id: input.shopId },
    });
    if (!existing) {
      throw new NotFoundError("Showroom");
    }

    // Absolute non-self-verification invariant
    await assertNotShowroomAffiliate(db, input.shopId, session.user.id);

    const transition = resolveShowroomGovernanceTransition(
      existing.verificationStatus,
      existing.sellingStatus,
      input.decision
    );
    if (!transition.valid || !transition.nextVerificationStatus || !transition.nextSellingStatus) {
      throw new ValidationError(transition.error || "Invalid showroom state transition.");
    }

    const result = await db.$transaction(async (tx) => {
      await assertNotShowroomAffiliate(tx, input.shopId, session.user.id);

      if (
        (input.decision === "approve" || input.decision === "reinstate") &&
        !input.allowWithoutPhysicalBranch
      ) {
        await assertShopActivationBranchEligibility(tx, input.shopId);
      }

      const updateWhere: Prisma.ShopWhereInput = { id: input.shopId };
      if (input.expectedUpdatedAt) {
        updateWhere.updatedAt = new Date(input.expectedUpdatedAt);
      }

      const now = new Date();
      const updatedBatch = await tx.shop.updateMany({
        where: updateWhere,
        data: {
          verificationStatus: transition.nextVerificationStatus,
          sellingStatus: transition.nextSellingStatus,
          updatedAt: now,
        },
      });

      if (updatedBatch.count === 0) {
        throw new ConflictError(
          "This showroom was concurrently modified by another administrator. Refresh and retry."
        );
      }

      await tx.shopOnboardingApplication.updateMany({
        where: { shopId: input.shopId },
        data: {
          applicationState: transition.nextApplicationState ?? transition.nextVerificationStatus,
          adminReviewNotes: input.reason,
          lastReviewedBy: session.user.id,
          lastReviewedAt: now,
        },
      });

      await tx.shopStatusHistory.create({
        data: {
          shopId: input.shopId,
          oldStatus: existing.verificationStatus,
          newStatus: transition.nextVerificationStatus!,
          reason: `[${input.decision.toUpperCase()}] ${input.reason}`,
          actorId: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action: transition.auditAction ?? "shop.governance.update",
          entityType: "shop",
          entityId: input.shopId,
          shopId: input.shopId,
          reason: input.reason,
          beforeState: sanitizeAuditMetadata({
            verificationStatus: existing.verificationStatus,
            sellingStatus: existing.sellingStatus,
          }),
          afterState: sanitizeAuditMetadata({
            verificationStatus: transition.nextVerificationStatus,
            sellingStatus: transition.nextSellingStatus,
            decision: input.decision,
            ...(input.allowWithoutPhysicalBranch ? { branchRequirementOverridden: true } : {}),
          }),
        },
      });

      return {
        id: input.shopId,
        verificationStatus: transition.nextVerificationStatus!,
        sellingStatus: transition.nextSellingStatus!,
        updatedAt: now.toISOString(),
      };
    });

    logger.info("Showroom governance decision executed", {
      shopId: input.shopId,
      decision: input.decision,
      adminId: session.user.id,
    });

    return successResponse(result);
  } catch (error) {
    return handleActionError(error);
  }
}

// =============================================================================
// 2. PRODUCT CATALOGUE MODERATION
// =============================================================================

export async function getAdminProductModerationDetailAction(
  productId: string
): Promise<ActionResponse<AdminProductModerationDetailDTO>> {
  try {
    await assertPlatformPermission(["moderation.read", "moderation.manage", "catalogue.manage"]);
    const idCheck = UUID_SCHEMA.safeParse(productId);
    if (!idCheck.success) {
      throw new ValidationError("Invalid product identifier.");
    }

    const product = await db.product.findUnique({
      where: { id: productId },
      include: {
        shop: {
          select: {
            id: true,
            displayName: true,
            slug: true,
            verificationStatus: true,
            sellingStatus: true,
          },
        },
        category: { select: { id: true, name: true, slug: true } },
        images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }] },
        attributeValues: {
          include: { attribute: { select: { code: true, label: true } } },
        },
      },
    });

    if (!product) {
      throw new NotFoundError("Product");
    }

    const [openReportCount, moderationHistory] = await Promise.all([
      db.enquiryReport.count({
        where: {
          status: { in: ["open", "under_review"] },
          enquiry: { productId },
        },
      }),
      db.auditLog.findMany({
        where: { entityType: "product", entityId: productId },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: { actor: { select: { displayName: true } } },
      }),
    ]);

    const diagnosticFlags: string[] = [];
    if (product.images.length === 0) {
      diagnosticFlags.push("No product photographs uploaded");
    }
    if (!product.categoryId) {
      diagnosticFlags.push("Uncategorised listing");
    }
    if (!product.grossWeight && !product.netWeight) {
      diagnosticFlags.push("Missing jewellery metal weights");
    }
    if (!product.description || product.description.trim().length < 20) {
      diagnosticFlags.push("Short or missing product description");
    }
    if (product.shop.sellingStatus !== "active") {
      diagnosticFlags.push(`Showroom selling status is '${product.shop.sellingStatus}'`);
    }
    if (openReportCount > 0) {
      diagnosticFlags.push(`${openReportCount} open customer/seller report(s) linked`);
    }

    const attributes = product.attributeValues.map((av) => {
      let valueDisplay = "—";
      if (av.valueText !== null) valueDisplay = av.valueText;
      else if (av.valueNumber !== null) {
        valueDisplay = av.valueUnit ? `${av.valueNumber.toString()} ${av.valueUnit}` : av.valueNumber.toString();
      } else if (av.valueBoolean !== null) {
        valueDisplay = av.valueBoolean ? "Yes" : "No";
      } else if (av.valueDate !== null) {
        valueDisplay = av.valueDate.toISOString().slice(0, 10);
      } else if (av.valueJson !== null) {
        valueDisplay = JSON.stringify(av.valueJson);
      }
      return {
        code: av.attribute.code,
        label: av.attribute.label,
        valueDisplay,
      };
    });

    return successResponse({
      id: product.id,
      title: product.title,
      slug: product.slug,
      description: product.description,
      sku: product.sku,
      status: product.status,
      statusReason: product.statusReason,
      availabilityStatus: product.availabilityStatus,
      stockMode: product.stockMode,
      trackInventory: product.trackInventory,
      grossWeight: product.grossWeight ? Number(product.grossWeight) : null,
      netWeight: product.netWeight ? Number(product.netWeight) : null,
      updatedAt: product.updatedAt.toISOString(),
      createdAt: product.createdAt.toISOString(),
      shop: product.shop,
      category: product.category,
      images: product.images.map((img) => ({
        id: img.id,
        storagePath: img.storagePath,
        altText: img.altText,
        isPrimary: img.isPrimary,
        sortOrder: img.sortOrder,
      })),
      attributes,
      diagnosticFlags,
      openReportCount,
      moderationHistory: moderationHistory.map((h) => ({
        id: h.id,
        action: h.action,
        actorName: h.actor?.displayName ?? null,
        actorRole: h.actorRole,
        reason: h.reason,
        beforeState: (h.beforeState as Record<string, unknown> | null) ?? null,
        afterState: (h.afterState as Record<string, unknown> | null) ?? null,
        createdAt: h.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

/**
 * Executes a product catalogue moderation decision (approve, reject, request_corrections,
 * deactivate, archive) preserving the existing 6-state lifecycle and NEVER altering
 * inventory quantities, pricing profiles, bullion snapshots, or weights.
 */
export async function executeProductModerationDecisionAction(rawInput: {
  productId: string;
  decision: ProductModerationDecision;
  reason?: string;
  expectedUpdatedAt?: string;
}): Promise<ActionResponse<{ id: string; status: string; statusReason: string | null; updatedAt: string }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission([
      "moderation.manage",
      "catalogue.manage",
    ]);

    const parsed = productModerationInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid product moderation input.",
        parsed.error.issues
      );
    }

    const input = parsed.data;
    const trimmedReason = input.reason?.trim() ?? "";

    if (input.decision !== "approve" && trimmedReason.length < 5) {
      throw new ValidationError(
        "A clear moderation reason (minimum 5 characters) is required for rejections, correction requests, deactivations, and archives."
      );
    }

    const product = await db.product.findUnique({
      where: { id: input.productId },
      include: {
        shop: { select: { verificationStatus: true, sellingStatus: true } },
        _count: { select: { images: true } },
      },
    });
    if (!product) {
      throw new NotFoundError("Product");
    }

    if (product.status === "archived" && (input.decision === "approve" || input.decision === "request_corrections")) {
      throw new ValidationError(
        "Archived products cannot be directly approved or sent for corrections."
      );
    }

    const nextStatusMap: Record<ProductModerationDecision, ProductStatus> = {
      approve: "active",
      reject: "rejected",
      request_corrections: "draft",
      deactivate: "inactive",
      archive: "archived",
    };

    const nextStatus = nextStatusMap[input.decision];
    const effectiveReason =
      input.decision === "request_corrections"
        ? `[CORRECTIONS REQUESTED] ${trimmedReason}`
        : trimmedReason || `Approved for publication by ${primaryRole}`;

    if (nextStatus === "active") {
      const [policy, taxonomyCtx] = await Promise.all([
        getCatalogueInventoryPolicy(db),
        loadTaxonomyCatalog(db, {
          includeInactiveCategories: true,
          includeInactiveAttributes: true,
        }),
      ]);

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
        const existingAttrRecords = await getProductExistingAttributeRecords(db, input.productId);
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
      nextStatus,
      previousStatus: product.status as ProductStatus,
      actorId: session.user.id,
      reason: effectiveReason,
      existing: {
        publishedAt: product.publishedAt,
        inactiveAt: product.inactiveAt,
        archivedAt: product.archivedAt,
        submittedForReviewAt: product.submittedForReviewAt,
        rejectedAt: product.rejectedAt,
        statusReason: product.statusReason,
      },
    });

    const now = new Date();
    const auditActionMap: Record<ProductModerationDecision, string> = {
      approve: "product.moderation.approved",
      reject: "product.moderation.rejected",
      request_corrections: "product.moderation.corrections_requested",
      deactivate: "product.moderation.deactivated",
      archive: "product.moderation.archived",
    };

    await db.$transaction(async (tx) => {
      const updateWhere: Prisma.ProductWhereInput = { id: input.productId };
      if (input.expectedUpdatedAt) {
        updateWhere.updatedAt = new Date(input.expectedUpdatedAt);
      }

      const updated = await tx.product.updateMany({
        where: updateWhere,
        data: {
          status: nextStatus,
          publishedAt: lifecycleTimestamps.publishedAt,
          inactiveAt: lifecycleTimestamps.inactiveAt,
          archivedAt: lifecycleTimestamps.archivedAt,
          submittedForReviewAt: lifecycleTimestamps.submittedForReviewAt,
          rejectedAt: lifecycleTimestamps.rejectedAt,
          statusReason: effectiveReason,
          updatedBy: session.user.id,
          updatedAt: now,
        },
      });

      if (updated.count === 0) {
        throw new ConflictError(
          "This product listing was concurrently updated. Refresh and retry."
        );
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action: auditActionMap[input.decision],
          entityType: "product",
          entityId: input.productId,
          shopId: product.shopId,
          reason: effectiveReason,
          beforeState: sanitizeAuditMetadata({
            status: product.status,
            statusReason: product.statusReason,
          }),
          afterState: sanitizeAuditMetadata({
            status: nextStatus,
            statusReason: effectiveReason,
            decision: input.decision,
          }),
        },
      });
    });

    return successResponse({
      id: input.productId,
      status: nextStatus,
      statusReason: effectiveReason,
      updatedAt: now.toISOString(),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

// =============================================================================
// 3. CUSTOMER & SELLER ACCOUNT GOVERNANCE
// =============================================================================

export async function listAdminCustomersAction(params?: {
  search?: string;
  status?: string;
  page?: number;
  limit?: number;
}): Promise<ActionResponse<PaginatedResult<AdminCustomerDirectoryItem>>> {
  try {
    await assertPlatformPermission(["users.read", "users.manage"]);

    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(1, params?.limit ?? 15));
    const search = params?.search?.trim();

    const where: Prisma.ProfileWhereInput = {
      platformRoleAssignments: { none: { revokedAt: null } },
      memberships: { none: { revokedAt: null } },
    };
    if (params?.status && params.status !== "all") {
      where.accountStatus = params.status;
    }
    if (search) {
      where.OR = [
        { displayName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
      ];
    }

    const [totalCount, profiles] = await Promise.all([
      db.profile.count({ where }),
      db.profile.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          displayName: true,
          email: true,
          phone: true,
          accountStatus: true,
          updatedAt: true,
          createdAt: true,
          _count: {
            select: {
              enquiries: true,
              customJewelleryRequests: true,
              submittedEnquiryReports: true,
            },
          },
        },
      }),
    ]);

    return successResponse({
      items: profiles.map((p) => ({
        id: p.id,
        displayName: p.displayName,
        email: p.email,
        phone: p.phone,
        accountStatus: p.accountStatus,
        enquiryCount: p._count.enquiries,
        customRequestCount: p._count.customJewelleryRequests,
        reportCount: p._count.submittedEnquiryReports,
        updatedAt: p.updatedAt.toISOString(),
        createdAt: p.createdAt.toISOString(),
      })),
      totalCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

export async function getAdminCustomerDetailAction(
  userId: string
): Promise<ActionResponse<AdminCustomerDetailDTO>> {
  try {
    await assertPlatformPermission(["users.read", "users.manage"]);
    const idCheck = UUID_SCHEMA.safeParse(userId);
    if (!idCheck.success) {
      throw new ValidationError("Invalid customer identifier.");
    }

    const profile = await db.profile.findUnique({
      where: { id: userId },
      select: {
        id: true,
        displayName: true,
        email: true,
        phone: true,
        accountStatus: true,
        updatedAt: true,
        createdAt: true,
        enquiries: {
          orderBy: { createdAt: "desc" },
          take: 15,
          select: {
            id: true,
            referenceNumber: true,
            enquiryType: true,
            status: true,
            createdAt: true,
            shop: { select: { displayName: true } },
          },
        },
        customJewelleryRequests: {
          orderBy: { createdAt: "desc" },
          take: 15,
          select: {
            id: true,
            referenceNumber: true,
            jewelleryType: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });

    if (!profile) {
      throw new NotFoundError("Customer profile");
    }

    const auditHistory = await db.auditLog.findMany({
      where: { entityType: "profile", entityId: userId },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { actor: { select: { displayName: true } } },
    });

    return successResponse({
      id: profile.id,
      displayName: profile.displayName,
      email: profile.email,
      phone: profile.phone,
      accountStatus: profile.accountStatus,
      updatedAt: profile.updatedAt.toISOString(),
      createdAt: profile.createdAt.toISOString(),
      recentEnquiries: profile.enquiries.map((e) => ({
        id: e.id,
        referenceNumber: e.referenceNumber,
        shopName: e.shop.displayName,
        enquiryType: e.enquiryType,
        status: e.status,
        createdAt: e.createdAt.toISOString(),
      })),
      recentCustomRequests: profile.customJewelleryRequests.map((c) => ({
        id: c.id,
        referenceNumber: c.referenceNumber,
        jewelleryType: c.jewelleryType,
        status: c.status,
        createdAt: c.createdAt.toISOString(),
      })),
      auditHistory: auditHistory.map((a) => ({
        id: a.id,
        action: a.action,
        actorName: a.actor?.displayName ?? null,
        actorRole: a.actorRole,
        reason: a.reason,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

export async function listAdminSellersAction(params?: {
  search?: string;
  status?: string;
  page?: number;
  limit?: number;
}): Promise<ActionResponse<PaginatedResult<AdminSellerDirectoryItem>>> {
  try {
    await assertPlatformPermission(["users.read", "users.manage", "shops.read"]);

    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(1, params?.limit ?? 15));
    const search = params?.search?.trim();

    const where: Prisma.ProfileWhereInput = {
      memberships: { some: {} },
    };
    if (params?.status && params.status !== "all") {
      where.accountStatus = params.status;
    }
    if (search) {
      where.OR = [
        { displayName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        {
          memberships: {
            some: {
              shop: { displayName: { contains: search, mode: "insensitive" } },
            },
          },
        },
      ];
    }

    const [totalCount, profiles] = await Promise.all([
      db.profile.count({ where }),
      db.profile.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          displayName: true,
          email: true,
          phone: true,
          accountStatus: true,
          updatedAt: true,
          createdAt: true,
          memberships: {
            orderBy: [{ status: "asc" }, { joinedAt: "desc" }],
            select: {
              id: true,
              shopId: true,
              role: true,
              status: true,
              shop: {
                select: {
                  displayName: true,
                  slug: true,
                  verificationStatus: true,
                  sellingStatus: true,
                },
              },
            },
          },
        },
      }),
    ]);

    return successResponse({
      items: profiles.map((p) => ({
        id: p.id,
        displayName: p.displayName,
        email: p.email,
        phone: p.phone,
        accountStatus: p.accountStatus,
        memberships: p.memberships.map((m) => ({
          id: m.id,
          shopId: m.shopId,
          shopName: m.shop.displayName,
          shopSlug: m.shop.slug,
          shopVerificationStatus: m.shop.verificationStatus,
          shopSellingStatus: m.shop.sellingStatus,
          role: m.role,
          status: m.status,
        })),
        updatedAt: p.updatedAt.toISOString(),
        createdAt: p.createdAt.toISOString(),
      })),
      totalCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

export async function getAdminSellerDetailAction(
  userId: string
): Promise<ActionResponse<AdminSellerDetailDTO>> {
  try {
    await assertPlatformPermission(["users.read", "users.manage", "shops.read"]);
    const idCheck = UUID_SCHEMA.safeParse(userId);
    if (!idCheck.success) {
      throw new ValidationError("Invalid seller identifier.");
    }

    const profile = await db.profile.findUnique({
      where: { id: userId },
      select: {
        id: true,
        displayName: true,
        email: true,
        phone: true,
        accountStatus: true,
        updatedAt: true,
        createdAt: true,
        memberships: {
          orderBy: [{ status: "asc" }, { joinedAt: "desc" }],
          select: {
            id: true,
            shopId: true,
            role: true,
            status: true,
            shop: {
              select: {
                displayName: true,
                slug: true,
                verificationStatus: true,
                sellingStatus: true,
              },
            },
          },
        },
      },
    });

    if (!profile) {
      throw new NotFoundError("Seller account");
    }

    const auditHistory = await db.auditLog.findMany({
      where: { entityType: "profile", entityId: userId },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: { actor: { select: { displayName: true } } },
    });

    return successResponse({
      id: profile.id,
      displayName: profile.displayName,
      email: profile.email,
      phone: profile.phone,
      accountStatus: profile.accountStatus,
      memberships: profile.memberships.map((m) => ({
        id: m.id,
        shopId: m.shopId,
        shopName: m.shop.displayName,
        shopSlug: m.shop.slug,
        shopVerificationStatus: m.shop.verificationStatus,
        shopSellingStatus: m.shop.sellingStatus,
        role: m.role,
        status: m.status,
      })),
      updatedAt: profile.updatedAt.toISOString(),
      createdAt: profile.createdAt.toISOString(),
      auditHistory: auditHistory.map((a) => ({
        id: a.id,
        action: a.action,
        actorName: a.actor?.displayName ?? null,
        actorRole: a.actorRole,
        reason: a.reason,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

/**
 * Suspends or reinstates a customer or seller account with mandatory reason,
 * self-suspension guard, optimistic concurrency control, and immutable audit log.
 * Because `getCurrentSession()` and PostgreSQL RLS functions query live `account_status`,
 * existing active sessions are blocked immediately on the next request.
 */
export async function updateAdminAccountStatusAction(rawInput: {
  targetUserId: string;
  nextStatus: "active" | "suspended";
  reason: string;
  expectedUpdatedAt?: string;
}): Promise<ActionResponse<{ id: string; accountStatus: string; updatedAt: string }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission("users.manage");

    const parsed = accountStatusGovernanceSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid account governance input.",
        parsed.error.issues
      );
    }

    const input = parsed.data;
    if (input.targetUserId === session.user.id) {
      throw new ForbiddenError("You cannot suspend or modify your own active administrator account status.");
    }

    const profile = await db.profile.findUnique({
      where: { id: input.targetUserId },
      include: {
        platformRoleAssignments: {
          where: { revokedAt: null },
          select: { roleCode: true },
        },
      },
    });
    if (!profile) {
      throw new NotFoundError("Target user profile");
    }

    // Prevent non-super-admins from suspending a super_admin
    const targetIsSuperAdmin = profile.platformRoleAssignments.some(
      (r) => r.roleCode === "super_admin"
    );
    if (targetIsSuperAdmin && !session.platformRoles.includes("super_admin")) {
      throw new ForbiddenError("Only a super_admin can modify a super_admin account.");
    }

    if (profile.accountStatus === input.nextStatus) {
      throw new ValidationError(`Account is already '${input.nextStatus}'.`);
    }

    const now = new Date();
    await db.$transaction(async (tx) => {
      const updateWhere: Prisma.ProfileWhereInput = { id: input.targetUserId };
      if (input.expectedUpdatedAt) {
        updateWhere.updatedAt = new Date(input.expectedUpdatedAt);
      }

      const updated = await tx.profile.updateMany({
        where: updateWhere,
        data: {
          accountStatus: input.nextStatus,
          updatedAt: now,
        },
      });

      if (updated.count === 0) {
        throw new ConflictError(
          "This account was concurrently modified by another administrator. Refresh and retry."
        );
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action:
            input.nextStatus === "suspended"
              ? "user.account.suspended"
              : "user.account.reinstated",
          entityType: "profile",
          entityId: input.targetUserId,
          reason: input.reason,
          beforeState: sanitizeAuditMetadata({ accountStatus: profile.accountStatus }),
          afterState: sanitizeAuditMetadata({ accountStatus: input.nextStatus }),
        },
      });
    });

    return successResponse({
      id: input.targetUserId,
      accountStatus: input.nextStatus,
      updatedAt: now.toISOString(),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

// =============================================================================
// 4. ENGAGEMENT REPORT ASSIGNMENT (Module 07 + Module 08 Integration)
// =============================================================================

export async function listAdminAssignableAdminsAction(): Promise<
  ActionResponse<AssignableAdminOption[]>
> {
  try {
    await assertPlatformPermission("reports.manage");

    const eligibleRoles = await db.platformRolePermission.findMany({
      where: {
        permission: { code: { in: ["reports.manage", "platform.admin"] } },
      },
      select: { roleCode: true },
    });
    const roleCodes = Array.from(new Set(["super_admin", ...eligibleRoles.map((r) => r.roleCode)]));

    const assignments = await db.platformRoleAssignment.findMany({
      where: {
        roleCode: { in: roleCodes },
        revokedAt: null,
        user: { accountStatus: "active" },
      },
      include: {
        user: { select: { id: true, displayName: true, email: true } },
      },
    });

    const map = new Map<string, AssignableAdminOption>();
    for (const a of assignments) {
      const existing = map.get(a.user.id);
      if (existing) {
        if (!existing.roles.includes(a.roleCode)) existing.roles.push(a.roleCode);
      } else {
        map.set(a.user.id, {
          id: a.user.id,
          displayName: a.user.displayName || a.user.email || "Administrator",
          email: a.user.email,
          roles: [a.roleCode],
        });
      }
    }

    return successResponse(Array.from(map.values()));
  } catch (error) {
    return handleActionError(error);
  }
}

export async function assignAdminEngagementReportAction(rawInput: {
  reportId: string;
  assignedAdminId: string | null;
  reason?: string;
}): Promise<ActionResponse<{ reportId: string; assignedAdminId: string | null }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission("reports.manage");

    const parsed = assignEngagementReportSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid report assignment input.",
        parsed.error.issues
      );
    }

    const input = parsed.data;
    const report = await db.enquiryReport.findUnique({
      where: { id: input.reportId },
    });
    if (!report) {
      throw new NotFoundError("Engagement report");
    }

    if (input.assignedAdminId) {
      const assigneeRoles = await db.platformRoleAssignment.findMany({
        where: {
          userId: input.assignedAdminId,
          revokedAt: null,
          user: { accountStatus: "active" },
        },
        select: { roleCode: true },
      });
      if (assigneeRoles.length === 0) {
        throw new ValidationError("Assignee must be an active platform administrator.");
      }
      const roleCodes = assigneeRoles.map((r) => r.roleCode);
      const isSuper = roleCodes.includes("super_admin");
      if (!isSuper) {
        const hasPerm = await db.platformRolePermission.findFirst({
          where: {
            roleCode: { in: roleCodes },
            permission: { code: { in: ["reports.manage", "platform.admin"] } },
          },
          select: { id: true },
        });
        if (!hasPerm) {
          throw new ValidationError(
            "Target administrator does not hold 'reports.manage' permission."
          );
        }
      }
    }

    const now = new Date();
    await db.$transaction(async (tx) => {
      await tx.enquiryReport.update({
        where: { id: input.reportId },
        data: {
          assignedAdminId: input.assignedAdminId,
          assignedAt: input.assignedAdminId ? now : null,
          status: report.status === "open" && input.assignedAdminId ? "under_review" : report.status,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action: "engagement.report.assigned",
          entityType: "enquiry_report",
          entityId: input.reportId,
          shopId: report.shopId,
          reason:
            input.reason?.trim() ||
            (input.assignedAdminId ? "Report assigned to moderator" : "Report unassigned"),
          beforeState: sanitizeAuditMetadata({ assignedAdminId: report.assignedAdminId }),
          afterState: sanitizeAuditMetadata({ assignedAdminId: input.assignedAdminId }),
        },
      });
    });

    return successResponse({
      reportId: input.reportId,
      assignedAdminId: input.assignedAdminId,
    });
  } catch (error) {
    return handleActionError(error);
  }
}

// =============================================================================
// 5. ADMINISTRATIVE CONTENT GOVERNANCE
// =============================================================================

export async function listAdminContentGovernanceItemsAction(params?: {
  entityType?: "shop" | "product";
  search?: string;
  page?: number;
  limit?: number;
}): Promise<ActionResponse<PaginatedResult<AdminContentModerationItem>>> {
  try {
    await assertPlatformPermission([
      "content.moderate",
      "moderation.read",
      "moderation.manage",
      "shops.read",
    ]);

    const entityType = params?.entityType ?? "product";
    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(1, params?.limit ?? 12));
    const search = params?.search?.trim();

    if (entityType === "shop") {
      const where: Prisma.ShopWhereInput = search
        ? {
            OR: [
              { displayName: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } },
              { slug: { contains: search, mode: "insensitive" } },
            ],
          }
        : {};

      const [totalCount, shops] = await Promise.all([
        db.shop.count({ where }),
        db.shop.findMany({
          where,
          orderBy: { updatedAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
          select: {
            id: true,
            displayName: true,
            description: true,
            logoUrl: true,
            bannerUrl: true,
            verificationStatus: true,
            sellingStatus: true,
            updatedAt: true,
          },
        }),
      ]);

      return successResponse({
        items: shops.map((s) => ({
          entityType: "shop",
          entityId: s.id,
          shopId: s.id,
          shopName: s.displayName,
          title: s.displayName,
          description: s.description,
          status: `${s.verificationStatus} / ${s.sellingStatus}`,
          mediaPreviewUrl: s.logoUrl,
          secondaryMediaUrl: s.bannerUrl,
          updatedAt: s.updatedAt.toISOString(),
        })),
        totalCount,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(totalCount / limit)),
      });
    }

    const where: Prisma.ProductWhereInput = search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
            { shop: { displayName: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {};

    const [totalCount, products] = await Promise.all([
      db.product.count({ where }),
      db.product.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          shopId: true,
          title: true,
          description: true,
          status: true,
          updatedAt: true,
          shop: { select: { displayName: true } },
          images: {
            orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
            select: { id: true, storagePath: true, isPrimary: true },
          },
        },
      }),
    ]);

    return successResponse({
      items: products.map((p) => ({
        entityType: "product",
        entityId: p.id,
        shopId: p.shopId,
        shopName: p.shop.displayName,
        title: p.title,
        description: p.description,
        status: p.status,
        mediaPreviewUrl: p.images[0]?.storagePath ?? null,
        secondaryMediaUrl: null,
        images: p.images,
        updatedAt: p.updatedAt.toISOString(),
      })),
      totalCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

/**
 * Controlled administrative content moderation on whitelisted public fields only.
 * Records actor, mandatory reason, and exact before/after metadata in immutable `audit_logs`.
 * Strictly refuses arbitrary DB writes or mutation of pricing, stock, weights, slugs, or ownership.
 */
export async function moderateAdminContentAction(
  rawInput: AdminContentModerationInput
): Promise<ActionResponse<{ entityType: string; entityId: string; field: string; updatedAt: string }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission("content.moderate");

    const parsed = adminContentModerationSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid content moderation input.",
        parsed.error.issues
      );
    }

    const input = parsed.data;
    const now = new Date();

    if (input.entityType === "product") {
      const product = await db.product.findUnique({
        where: { id: input.entityId },
        include: { images: true },
      });
      if (!product) {
        throw new NotFoundError("Product");
      }

      if (input.field === "remove_image") {
        if (!input.imageId) {
          throw new ValidationError("Target product image ID is required to remove an image.");
        }
        const targetImg = product.images.find((i) => i.id === input.imageId);
        if (!targetImg) {
          throw new NotFoundError("Product image");
        }

        await db.$transaction(async (tx) => {
          await tx.productImage.delete({
            where: { id: targetImg.id },
          });

          await tx.product.update({
            where: { id: product.id },
            data: { updatedBy: session.user.id, updatedAt: now },
          });

          await tx.auditLog.create({
            data: {
              actorId: session.user.id,
              actorRole: primaryRole,
              action: "content.moderate.product_image_removed",
              entityType: "product",
              entityId: product.id,
              shopId: product.shopId,
              reason: input.reason,
              beforeState: sanitizeAuditMetadata({
                removedImageId: targetImg.id,
                storagePath: targetImg.storagePath,
                isPrimary: targetImg.isPrimary,
              }),
              afterState: sanitizeAuditMetadata({
                removedImageId: targetImg.id,
                deleted: true,
              }),
            },
          });
        });

        return successResponse({
          entityType: "product",
          entityId: product.id,
          field: input.field,
          updatedAt: now.toISOString(),
        });
      }

      if (input.field === "title" && (!input.updatedValue || input.updatedValue.length < 3)) {
        throw new ValidationError("Moderated product title must be at least 3 characters.");
      }

      const nextValue = input.updatedValue ?? "";
      const beforeValue = input.field === "title" ? product.title : product.description;

      await db.$transaction(async (tx) => {
        const updateWhere: Prisma.ProductWhereInput = { id: product.id };
        if (input.expectedUpdatedAt) {
          updateWhere.updatedAt = new Date(input.expectedUpdatedAt);
        }

        const updated = await tx.product.updateMany({
          where: updateWhere,
          data:
            input.field === "title"
              ? { title: nextValue, updatedBy: session.user.id, updatedAt: now }
              : { description: nextValue || null, updatedBy: session.user.id, updatedAt: now },
        });

        if (updated.count === 0) {
          throw new ConflictError("Product was concurrently modified. Refresh and retry.");
        }

        await tx.auditLog.create({
          data: {
            actorId: session.user.id,
            actorRole: primaryRole,
            action: `content.moderate.product.${input.field}`,
            entityType: "product",
            entityId: product.id,
            shopId: product.shopId,
            reason: input.reason,
            beforeState: sanitizeAuditMetadata({ [input.field]: beforeValue }),
            afterState: sanitizeAuditMetadata({ [input.field]: nextValue || null }),
          },
        });
      });

      return successResponse({
        entityType: "product",
        entityId: product.id,
        field: input.field,
        updatedAt: now.toISOString(),
      });
    }

    // Shop content moderation
    const shop = await db.shop.findUnique({
      where: { id: input.entityId },
    });
    if (!shop) {
      throw new NotFoundError("Showroom");
    }

    if (input.field === "displayName" && (!input.updatedValue || input.updatedValue.length < 2)) {
      throw new ValidationError("Moderated showroom display name must be at least 2 characters.");
    }

    const shopUpdateData: Prisma.ShopUpdateManyMutationInput = { updatedAt: now };
    let beforeState: Record<string, unknown> = {};
    let afterState: Record<string, unknown> = {};

    if (input.field === "displayName") {
      shopUpdateData.displayName = input.updatedValue!;
      beforeState = { displayName: shop.displayName };
      afterState = { displayName: input.updatedValue! };
    } else if (input.field === "description") {
      shopUpdateData.description = input.updatedValue || null;
      beforeState = { description: shop.description };
      afterState = { description: input.updatedValue || null };
    } else if (input.field === "clear_logo") {
      shopUpdateData.logoUrl = null;
      shopUpdateData.logoObjectPath = null;
      beforeState = { logoUrl: shop.logoUrl, logoObjectPath: shop.logoObjectPath };
      afterState = { logoUrl: null, logoObjectPath: null };
    } else if (input.field === "clear_banner") {
      shopUpdateData.bannerUrl = null;
      shopUpdateData.bannerObjectPath = null;
      beforeState = { bannerUrl: shop.bannerUrl, bannerObjectPath: shop.bannerObjectPath };
      afterState = { bannerUrl: null, bannerObjectPath: null };
    }

    await db.$transaction(async (tx) => {
      const updateWhere: Prisma.ShopWhereInput = { id: shop.id };
      if (input.expectedUpdatedAt) {
        updateWhere.updatedAt = new Date(input.expectedUpdatedAt);
      }

      const updated = await tx.shop.updateMany({
        where: updateWhere,
        data: shopUpdateData,
      });

      if (updated.count === 0) {
        throw new ConflictError("Showroom was concurrently modified. Refresh and retry.");
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action: `content.moderate.shop.${input.field}`,
          entityType: "shop",
          entityId: shop.id,
          shopId: shop.id,
          reason: input.reason,
          beforeState: sanitizeAuditMetadata(beforeState),
          afterState: sanitizeAuditMetadata(afterState),
        },
      });
    });

    return successResponse({
      entityType: "shop",
      entityId: shop.id,
      field: input.field,
      updatedAt: now.toISOString(),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

// =============================================================================
// 6. SEARCHABLE, PAGINATED AUDIT LOG EXPLORER
// =============================================================================

export async function searchAdminAuditLogsAction(params?: {
  search?: string;
  action?: string;
  entityType?: string;
  shopId?: string;
  actorId?: string;
  page?: number;
  limit?: number;
}): Promise<ActionResponse<PaginatedResult<AdminAuditSearchItem>>> {
  try {
    await assertPlatformPermission("audit.read");

    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(100, Math.max(1, params?.limit ?? 25));
    const search = params?.search?.trim();

    const where: Prisma.AuditLogWhereInput = {};
    if (params?.action && params.action !== "all") {
      where.action = { contains: params.action, mode: "insensitive" };
    }
    if (params?.entityType && params.entityType !== "all") {
      where.entityType = params.entityType;
    }
    if (params?.shopId && UUID_SCHEMA.safeParse(params.shopId).success) {
      where.shopId = params.shopId;
    }
    if (params?.actorId && UUID_SCHEMA.safeParse(params.actorId).success) {
      where.actorId = params.actorId;
    }
    if (search) {
      where.OR = [
        { action: { contains: search, mode: "insensitive" } },
        { entityType: { contains: search, mode: "insensitive" } },
        { entityId: { contains: search, mode: "insensitive" } },
        { reason: { contains: search, mode: "insensitive" } },
        { actor: { displayName: { contains: search, mode: "insensitive" } } },
        { actor: { email: { contains: search, mode: "insensitive" } } },
        { shop: { displayName: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [totalCount, logs] = await Promise.all([
      db.auditLog.count({ where }),
      db.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          actor: { select: { displayName: true, email: true } },
          shop: { select: { displayName: true } },
        },
      }),
    ]);

    return successResponse({
      items: logs.map((l) => ({
        id: l.id,
        actorId: l.actorId,
        actorName: l.actor?.displayName ?? null,
        actorEmail: l.actor?.email ?? null,
        actorRole: l.actorRole,
        action: l.action,
        entityType: l.entityType,
        entityId: l.entityId,
        shopId: l.shopId,
        shopName: l.shop?.displayName ?? null,
        reason: l.reason,
        beforeState: (l.beforeState as Record<string, unknown> | null) ?? null,
        afterState: (l.afterState as Record<string, unknown> | null) ?? null,
        createdAt: l.createdAt.toISOString(),
      })),
      totalCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

// =============================================================================
// 7. PLATFORM SETTINGS, PORTAL MAINTENANCE & PERMISSIONS MATRIX
// =============================================================================

export async function getAdminPlatformSettingsWorkspaceAction(): Promise<
  ActionResponse<AdminPlatformSettingsWorkspaceDTO>
> {
  try {
    const { permissions } = await assertPlatformPermission([
      "platform.settings.manage",
      "audit.read",
    ]);

    const [settings, maintenanceRows, rolePermRows] = await Promise.all([
      db.platformSetting.findMany({
        where: { isSecret: false },
        orderBy: { key: "asc" },
        include: { updater: { select: { displayName: true } } },
      }),
      db.portalMaintenanceState.findMany({
        orderBy: { portalCode: "asc" },
        include: { updater: { select: { displayName: true } } },
      }),
      db.platformRolePermission.findMany({
        include: { permission: { select: { code: true } } },
        orderBy: [{ roleCode: "asc" }],
      }),
    ]);

    const matrixMap = new Map<string, string[]>();
    for (const rp of rolePermRows) {
      const list = matrixMap.get(rp.roleCode) ?? [];
      list.push(rp.permission.code);
      matrixMap.set(rp.roleCode, list);
    }

    const canEdit =
      permissions.has("platform.settings.manage") || permissions.has("platform.admin");

    const portalCodes: Array<"customer" | "jeweller" | "admin"> = [
      "customer",
      "jeweller",
      "admin",
    ];
    const maintMap = new Map(maintenanceRows.map((m) => [m.portalCode, m]));

    const settingsRows = settings.map((s) => ({
      key: s.key,
      value: (s.value as Record<string, unknown>) ?? {},
      description: s.description,
      updatedAt: s.updatedAt.toISOString(),
      updatedByName: s.updater?.displayName ?? null,
      editable:
        canEdit &&
        (s.key === "platform.info" ||
          s.key === "catalogue.inventory_policy" ||
          s.key === "onboarding.kyc_policy" ||
          s.key === HOMEPAGE_MERCHANDISING_SETTING_KEY),
    }));

    if (!settingsRows.some((s) => s.key === HOMEPAGE_MERCHANDISING_SETTING_KEY)) {
      settingsRows.push({
        key: HOMEPAGE_MERCHANDISING_SETTING_KEY,
        value: DEFAULT_HOMEPAGE_SECTION_CONFIG as unknown as Record<string, unknown>,
        description:
          "Configures homepage merchandising sections and featured multi-shop collection order.",
        updatedAt: new Date(0).toISOString(),
        updatedByName: null,
        editable: canEdit,
      });
      settingsRows.sort((a, b) => a.key.localeCompare(b.key));
    }

    return successResponse({
      settings: settingsRows,
      maintenanceStates: portalCodes.map((code) => {
        const row = maintMap.get(code);
        return {
          portalCode: code,
          isMaintenance: row?.isMaintenance ?? false,
          message: row?.message ?? null,
          updatedAt: row?.updatedAt.toISOString() ?? new Date().toISOString(),
          updatedByName: row?.updater?.displayName ?? null,
        };
      }),
      rolePermissionMatrix: Array.from(matrixMap.entries()).map(([roleCode, perms]) => ({
        roleCode,
        permissions: perms.sort(),
      })),
      callerPermissions: Array.from(permissions).sort(),
    });
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateAdminPortalMaintenanceAction(rawInput: {
  portalCode: "customer" | "jeweller" | "admin";
  isMaintenance: boolean;
  message?: string | null;
  reason: string;
}): Promise<ActionResponse<{ portalCode: string; isMaintenance: boolean; message: string | null }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission("platform.settings.manage", {
      requireSensitiveAuth: true,
      actionLabel: "Portal Maintenance Settings",
    });

    const parsed = updatePortalMaintenanceSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid maintenance update input.",
        parsed.error.issues
      );
    }

    const input = parsed.data;
    const existing = await db.portalMaintenanceState.findUnique({
      where: { portalCode: input.portalCode },
    });

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.portalMaintenanceState.upsert({
        where: { portalCode: input.portalCode },
        update: {
          isMaintenance: input.isMaintenance,
          message: input.message ?? null,
          updatedBy: session.user.id,
        },
        create: {
          portalCode: input.portalCode,
          isMaintenance: input.isMaintenance,
          message: input.message ?? null,
          updatedBy: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action: "platform.maintenance.updated",
          entityType: "portal_maintenance_state",
          entityId: input.portalCode,
          reason: input.reason,
          beforeState: sanitizeAuditMetadata({
            isMaintenance: existing?.isMaintenance ?? false,
            message: existing?.message ?? null,
          }),
          afterState: sanitizeAuditMetadata({
            isMaintenance: next.isMaintenance,
            message: next.message,
          }),
        },
      });

      return next;
    });

    return successResponse({
      portalCode: updated.portalCode,
      isMaintenance: updated.isMaintenance,
      message: updated.message,
    });
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateAdminPlatformSettingAction(rawInput: {
  key:
    | "platform.info"
    | "catalogue.inventory_policy"
    | "onboarding.kyc_policy"
    | "homepage.merchandising";
  value: Record<string, unknown>;
  reason: string;
}): Promise<ActionResponse<{ key: string; updatedAt: string }>> {
  try {
    const { session, primaryRole } = await assertPlatformPermission("platform.settings.manage", {
      requireSensitiveAuth: true,
      actionLabel: "Platform Configuration Update",
    });

    const parsed = updateAdminSettingSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid platform setting input.",
        parsed.error.issues
      );
    }

    const input = parsed.data;
    const existing = await db.platformSetting.findUnique({
      where: { key: input.key },
    });
    if (existing?.isSecret) {
      throw new NotFoundError("Platform setting");
    }
    if (!existing && input.key !== HOMEPAGE_MERCHANDISING_SETTING_KEY) {
      throw new NotFoundError("Platform setting");
    }

    const normalizedInputValue =
      input.key === HOMEPAGE_MERCHANDISING_SETTING_KEY
        ? (normalizeHomepageSectionConfig(input.value) as unknown as Record<string, unknown>)
        : input.value;

    const sanitizedValue = sanitizeAuditMetadata(normalizedInputValue) as Prisma.InputJsonValue;
    const now = new Date();

    await db.$transaction(async (tx) => {
      await tx.platformSetting.upsert({
        where: { key: input.key },
        update: {
          value: sanitizedValue,
          updatedBy: session.user.id,
          updatedAt: now,
        },
        create: {
          key: input.key,
          value: sanitizedValue,
          description:
            "Configures homepage merchandising sections and featured multi-shop collection order.",
          isSecret: false,
          updatedBy: session.user.id,
          updatedAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: primaryRole,
          action: "platform.setting.updated",
          entityType: "platform_setting",
          entityId: input.key,
          reason: input.reason,
          beforeState: sanitizeAuditMetadata(existing?.value ?? DEFAULT_HOMEPAGE_SECTION_CONFIG),
          afterState: sanitizedValue,
        },
      });
    });

    return successResponse({
      key: input.key,
      updatedAt: now.toISOString(),
    });
  } catch (error) {
    return handleActionError(error);
  }
}
