"use server";

import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertAuthenticatedUser } from "@/lib/auth/action-auth";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { loadTaxonomyCatalog } from "@/lib/taxonomy/server";
import { buildTaxonomyTree } from "@/lib/taxonomy/tree";
import type { TaxonomyTreeDTO } from "@/lib/taxonomy/types";
import {
  CUSTOM_REQUEST_MAX_ATTACHMENTS,
  PRIVATE_CUSTOM_REFERENCES_BUCKET,
  buildCustomRequestAttachmentRetrievalPath,
  buildCustomRequestAttachmentStoragePath,
  validateCustomReferenceImageBuffer,
  type ValidatedCustomRefFile,
} from "@/lib/engagement/attachments";
import { customJewelleryRequestInputSchema } from "@/lib/engagement/schemas";
import {
  assertValidCustomRequestTransition,
  type CustomRequestWorkflowStatus,
} from "@/lib/engagement/state-machine";
import {
  computeEnquirySubmissionHash,
  enforceCustomRequestRateLimit,
  generateCustomRequestReference,
  generateEnquiryReferenceNumber,
} from "@/lib/engagement/rate-limit";
import {
  assertHoneypotClean,
  enforceDuplicatePayloadThrottle,
} from "@/lib/security/anti-spam";
import { trackTrustedServerAnalyticsEvent } from "@/lib/analytics/events";
import { dispatchShopEngagementNotifications } from "@/lib/notifications/service";
import type {
  PaginatedResult,
  SerializedCustomJewelleryRequest,
  SerializedCustomRequestAttachment,
} from "@/lib/engagement/types";
import { Prisma } from "@prisma/client";

export interface CustomRequestStudioOptions {
  taxonomyTree: TaxonomyTreeDTO;
  verifiedShowrooms: Array<{
    id: string;
    slug: string;
    displayName: string;
    locality: string | null;
  }>;
  metalSuggestions: string[];
  puritySuggestions: string[];
  occasionSuggestions: string[];
}

export async function getCustomRequestStudioOptionsAction(): Promise<
  ActionResponse<CustomRequestStudioOptions>
> {
  try {
    const [catalog, showrooms] = await Promise.all([
      loadTaxonomyCatalog(),
      db.shop.findMany({
        where: {
          sellingStatus: "active",
          verificationStatus: "verified",
        },
        select: {
          id: true,
          slug: true,
          displayName: true,
          locality: true,
        },
        orderBy: { displayName: "asc" },
      }),
    ]);

    const taxonomyTree = buildTaxonomyTree(catalog.nodes);

    return successResponse({
      taxonomyTree,
      verifiedShowrooms: showrooms,
      metalSuggestions: [
        "Gold (Yellow)",
        "Gold (Rose)",
        "Gold (White)",
        "Platinum",
        "Silver",
        "Mixed / Need Guidance",
      ],
      puritySuggestions: [
        "22K BIS Hallmark (916)",
        "18K Gold (750)",
        "24K Fine Gold (999)",
        "14K Gold (585)",
        "925 Sterling Silver",
        "950 Platinum",
        "Not sure — advise me",
      ],
      occasionSuggestions: [
        "Bridal / Wedding",
        "Engagement / Ring Ceremony",
        "Festive / Heirloom",
        "Daily Elegance",
        "Anniversary / Gift",
      ],
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

const CUSTOM_REQUEST_INCLUDE = {
  category: { select: { name: true } },
  subcategory: { select: { name: true } },
  productType: { select: { name: true } },
  attachments: {
    where: { status: "uploaded" },
    orderBy: { createdAt: "asc" as const },
  },
  enquiries: {
    orderBy: { createdAt: "desc" as const },
    include: {
      shop: { select: { id: true, displayName: true, slug: true } },
    },
  },
  statusHistory: {
    orderBy: { createdAt: "asc" as const },
    include: { actor: { select: { displayName: true } } },
  },
} as const;

type LoadedCustomRequestRow = Prisma.CustomJewelleryRequestGetPayload<{
  include: typeof CUSTOM_REQUEST_INCLUDE;
}>;

function serializeCustomRequestRow(
  r: LoadedCustomRequestRow
): SerializedCustomJewelleryRequest {
  return {
    id: r.id,
    referenceNumber: r.referenceNumber,
    customerId: r.customerId,
    categoryId: r.categoryId,
    categoryName: r.category?.name ?? null,
    subcategoryId: r.subcategoryId,
    subcategoryName: r.subcategory?.name ?? null,
    productTypeId: r.productTypeId,
    productTypeName: r.productType?.name ?? null,
    jewelleryType: r.jewelleryType,
    metalPreference: r.metalPreference,
    purityPreference: r.purityPreference,
    stonePreference: r.stonePreference,
    designDescription: r.designDescription,
    occasion: r.occasion,
    approxWeightGrams: r.approxWeightGrams
      ? Number(r.approxWeightGrams.toString())
      : null,
    weightNotes: r.weightNotes,
    budgetMin: r.budgetMin ? Number(r.budgetMin.toString()) : null,
    budgetMax: r.budgetMax ? Number(r.budgetMax.toString()) : null,
    budgetLabel: r.budgetLabel,
    currency: r.currency,
    preferredContact: r.preferredContact,
    additionalRequirements: r.additionalRequirements,
    isPartial: r.isPartial,
    status: r.status,
    version: r.version,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    attachments: r.attachments.map((att) => ({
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
    linkedEnquiries: r.enquiries.map((e) => ({
      id: e.id,
      referenceNumber: e.referenceNumber,
      shopId: e.shopId,
      shopName: e.shop?.displayName || "Verified Showroom",
      shopSlug: e.shop?.slug || "",
      status: e.status,
      createdAt: e.createdAt.toISOString(),
    })),
    statusHistory: r.statusHistory.map((h) => ({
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
}

function buildCustomEnquirySummaryMessage(params: {
  referenceNumber: string;
  designDescription: string;
  jewelleryType?: string | null;
  metalPreference?: string | null;
  purityPreference?: string | null;
  stonePreference?: string | null;
  occasion?: string | null;
  approxWeightGrams?: number | null;
  weightNotes?: string | null;
  budgetMin?: number | null;
  budgetMax?: number | null;
  budgetLabel?: string | null;
  isPartial?: boolean;
  attachmentCount: number;
}): string {
  const parts: string[] = [
    `Custom Request ${params.referenceNumber}${params.isPartial ? " (Exploratory Consultation)" : ""}`,
  ];
  if (params.jewelleryType) parts.push(`Style: ${params.jewelleryType}`);
  if (params.metalPreference || params.purityPreference) {
    parts.push(
      `Metal/Purity: ${[params.metalPreference, params.purityPreference]
        .filter(Boolean)
        .join(" · ")}`
    );
  }
  if (params.stonePreference) parts.push(`Stones: ${params.stonePreference}`);
  if (params.occasion) parts.push(`Occasion: ${params.occasion}`);
  if (params.approxWeightGrams) {
    parts.push(`Approx Weight: ~${params.approxWeightGrams}g`);
  } else if (params.weightNotes) {
    parts.push(`Weight Notes: ${params.weightNotes}`);
  }
  if (params.budgetLabel) {
    parts.push(`Budget Idea: ${params.budgetLabel}`);
  } else if (params.budgetMin != null || params.budgetMax != null) {
    parts.push(
      `Budget Range: ₹${params.budgetMin ?? 0} – ₹${params.budgetMax ?? "Flexible"}`
    );
  }
  if (params.attachmentCount > 0) {
    parts.push(`Reference Photos Attached: ${params.attachmentCount}`);
  }
  parts.push(`Design Vision: ${params.designDescription}`);
  return parts.join("\n");
}

/**
 * Creates a custom jewellery request integrated with Module 05A taxonomy,
 * supporting partial/exploratory briefs, multi-image uploads into `private-custom-references`,
 * and direct routing to 1–3 verified showrooms (creating linked `enquiries`).
 * Accepts either structured JSON or FormData (`payload` JSON string + `files`).
 */
export async function createCustomJewelleryRequestAction(
  rawInputOrFormData: unknown
): Promise<ActionResponse<SerializedCustomJewelleryRequest>> {
  const uploadedPathsToCleanup: string[] = [];

  try {
    const session = await assertAuthenticatedUser();
    const customerId = session.user.id;

    let rawPayload: unknown = rawInputOrFormData;
    const rawFiles: File[] = [];

    if (
      typeof FormData !== "undefined" &&
      rawInputOrFormData instanceof FormData
    ) {
      const payloadJson = rawInputOrFormData.get("payload");
      if (typeof payloadJson !== "string") {
        throw new ValidationError("Missing custom request payload data.");
      }
      try {
        rawPayload = JSON.parse(payloadJson);
      } catch {
        throw new ValidationError("Invalid JSON custom request payload.");
      }
      const entries = rawInputOrFormData.getAll("files");
      for (const item of entries) {
        if (item instanceof File && item.size > 0) {
          rawFiles.push(item);
        }
      }
    }

    const rawObj = (rawPayload && typeof rawPayload === "object" ? rawPayload : {}) as Record<
      string,
      unknown
    >;
    assertHoneypotClean(rawObj.website, "custom_request_submit");

    const parsed = customJewelleryRequestInputSchema.safeParse(rawPayload);
    if (!parsed.success) {
      throw new ValidationError(
        "Custom request validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const data = parsed.data;
    if (data.customerId && data.customerId !== customerId) {
      throw new ForbiddenError(
        "Client payload cannot attribute a custom request to another user."
      );
    }

    if (rawFiles.length > CUSTOM_REQUEST_MAX_ATTACHMENTS) {
      throw new ValidationError(
        `Maximum ${CUSTOM_REQUEST_MAX_ATTACHMENTS} design reference images allowed per request.`
      );
    }

    await enforceCustomRequestRateLimit({ customerId });
    enforceDuplicatePayloadThrottle("custom_request", [
      customerId,
      data.designDescription,
      data.shopIds.join(","),
    ]);

    // Validate selected Module 05A taxonomy nodes if provided
    const taxonomyIdsToCheck = [
      data.categoryId,
      data.subcategoryId,
      data.productTypeId,
    ].filter((id): id is string => Boolean(id));

    let categoryDisplayLabel = data.jewelleryType ?? null;
    if (taxonomyIdsToCheck.length > 0) {
      const foundCategories = await db.category.findMany({
        where: { id: { in: taxonomyIdsToCheck }, isActive: true },
        select: { id: true, name: true, parentId: true, taxonomyLevel: true },
      });
      if (foundCategories.length !== new Set(taxonomyIdsToCheck).size) {
        throw new ValidationError(
          "One or more selected jewellery taxonomy categories are unavailable or inactive."
        );
      }
      if (!categoryDisplayLabel) {
        const preferredNode =
          foundCategories.find((c) => c.id === data.productTypeId) ||
          foundCategories.find((c) => c.id === data.subcategoryId) ||
          foundCategories.find((c) => c.id === data.categoryId);
        categoryDisplayLabel = preferredNode?.name ?? null;
      }
    }

    // Verify selected target showrooms
    const uniqueShopIds = Array.from(new Set(data.shopIds));
    const verifiedShops =
      uniqueShopIds.length > 0
        ? await db.shop.findMany({
            where: {
              id: { in: uniqueShopIds },
              sellingStatus: "active",
              verificationStatus: "verified",
            },
            select: { id: true, displayName: true, slug: true },
          })
        : [];

    if (verifiedShops.length !== uniqueShopIds.length) {
      throw new ValidationError(
        "Only active, platform-verified Nagpur showrooms can receive custom jewellery requests."
      );
    }

    // Validate all image binary headers BEFORE creating storage objects or DB rows
    const preparedFiles: Array<{
      buffer: Buffer;
      validated: ValidatedCustomRefFile;
      caption: string | null;
    }> = [];

    for (const f of rawFiles) {
      const arrayBuf = await f.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const check = validateCustomReferenceImageBuffer({
        buffer,
        declaredMimeType: f.type,
        originalFileName: f.name,
      });
      if (!check.ok) {
        throw new ValidationError(check.message, [
          { field: "files", code: check.code, message: check.message },
        ]);
      }
      preparedFiles.push({
        buffer,
        validated: check.data,
        caption: null,
      });
    }

    const customRequestId = randomUUID();
    const requestRef = generateCustomRequestReference();

    // Upload files to private-custom-references bucket
    const uploadedAttachmentsMeta: Array<{
      storageObjectPath: string;
      retrievalPath: string;
      validated: ValidatedCustomRefFile;
      caption: string | null;
    }> = [];

    if (preparedFiles.length > 0) {
      const supabaseAdmin = createAdminClient();
      for (const fileItem of preparedFiles) {
        const storagePath = buildCustomRequestAttachmentStoragePath(
          customerId,
          customRequestId,
          fileItem.validated.extension
        );
        const { error: uploadErr } = await supabaseAdmin.storage
          .from(PRIVATE_CUSTOM_REFERENCES_BUCKET)
          .upload(storagePath, fileItem.buffer, {
            contentType: fileItem.validated.mimeType,
            cacheControl: "3600",
            upsert: false,
          });
        if (uploadErr) {
          throw new AppError(
            `Failed to securely store design reference image '${fileItem.validated.sanitizedFileName}': ${uploadErr.message}`,
            "STORAGE_UPLOAD_FAILED",
            500
          );
        }
        uploadedPathsToCleanup.push(storagePath);
        uploadedAttachmentsMeta.push({
          storageObjectPath: storagePath,
          retrievalPath: buildCustomRequestAttachmentRetrievalPath(storagePath),
          validated: fileItem.validated,
          caption: fileItem.caption,
        });
      }
    }

    const customerDisplayName =
      session.profile?.displayName?.trim() ||
      session.user.email?.split("@")[0] ||
      "AURIVON Customer";
    const customerEmail =
      session.profile?.email?.trim() || session.user.email?.trim() || "";
    const customerPhone =
      data.customerPhone?.trim() || session.profile?.phone || null;

    if (!customerEmail) {
      throw new ValidationError(
        "Your profile must include an email address to track custom design quotations."
      );
    }

    const summaryMessage = buildCustomEnquirySummaryMessage({
      referenceNumber: requestRef,
      designDescription: data.designDescription,
      jewelleryType: categoryDisplayLabel,
      metalPreference: data.metalPreference,
      purityPreference: data.purityPreference,
      stonePreference: data.stonePreference,
      occasion: data.occasion,
      approxWeightGrams: data.approxWeightGrams ?? null,
      weightNotes: data.weightNotes,
      budgetMin: data.budgetMin ?? null,
      budgetMax: data.budgetMax ?? null,
      budgetLabel: data.budgetLabel,
      isPartial: data.isPartial,
      attachmentCount: uploadedAttachmentsMeta.length,
    });

    const createdEnquiriesForNotify: Array<{ id: string; shopId: string; referenceNumber: string }> =
      [];

    const createdRequest = await db.$transaction(async (tx) => {
      await tx.customJewelleryRequest.create({
        data: {
          id: customRequestId,
          referenceNumber: requestRef,
          customerId,
          categoryId: data.categoryId ?? null,
          subcategoryId: data.subcategoryId ?? null,
          productTypeId: data.productTypeId ?? null,
          jewelleryType: categoryDisplayLabel,
          metalPreference: data.metalPreference ?? null,
          purityPreference: data.purityPreference ?? null,
          stonePreference: data.stonePreference ?? null,
          designDescription: data.designDescription,
          occasion: data.occasion ?? null,
          approxWeightGrams:
            data.approxWeightGrams !== null && data.approxWeightGrams !== undefined
              ? new Prisma.Decimal(data.approxWeightGrams.toFixed(3))
              : null,
          weightNotes: data.weightNotes ?? null,
          budgetMin:
            data.budgetMin !== null && data.budgetMin !== undefined
              ? new Prisma.Decimal(data.budgetMin.toFixed(2))
              : null,
          budgetMax:
            data.budgetMax !== null && data.budgetMax !== undefined
              ? new Prisma.Decimal(data.budgetMax.toFixed(2))
              : null,
          budgetLabel: data.budgetLabel ?? null,
          currency: "INR",
          preferredContact: data.preferredContact,
          additionalRequirements: data.additionalRequirements ?? null,
          isPartial: data.isPartial,
          status: "submitted",
          version: 1,
        },
      });

      if (uploadedAttachmentsMeta.length > 0) {
        await tx.customRequestAttachment.createMany({
          data: uploadedAttachmentsMeta.map((att) => ({
            customRequestId,
            customerId,
            storageBucket: PRIVATE_CUSTOM_REFERENCES_BUCKET,
            storageObjectPath: att.storageObjectPath,
            retrievalPath: att.retrievalPath,
            originalFileName: att.validated.sanitizedFileName,
            mimeType: att.validated.mimeType,
            fileSizeBytes: att.validated.fileSizeBytes,
            sha256Checksum: att.validated.sha256Checksum,
            caption: att.caption,
            status: "uploaded",
          })),
        });
      }

      await tx.enquiryStatusHistory.create({
        data: {
          entityType: "custom_request",
          customRequestId,
          fromStatus: null,
          toStatus: "submitted",
          actorId: customerId,
          actorRole: "customer",
          reason: data.isPartial
            ? "Exploratory bespoke jewellery brief saved & submitted"
            : "Custom jewellery request submitted",
        },
      });

      for (const shop of verifiedShops) {
        const enqRef = generateEnquiryReferenceNumber();
        const submissionHash = computeEnquirySubmissionHash({
          customerId,
          shopId: shop.id,
          customRequestId,
          enquiryType: "custom_design",
          message: summaryMessage,
        });
        const enq = await tx.enquiry.create({
          data: {
            referenceNumber: enqRef,
            shopId: shop.id,
            customRequestId,
            customerId,
            customerName: customerDisplayName,
            customerEmail,
            customerPhone,
            enquiryType: "custom_design",
            subject: `Custom Request (${requestRef}): ${categoryDisplayLabel || "Bespoke Piece"}`,
            message: summaryMessage,
            submissionHash,
            status: "pending",
            version: 1,
            metadata: {
              customRequestRef: requestRef,
              preferredContact: data.preferredContact,
              isPartial: data.isPartial,
            },
          },
        });

        await tx.enquiryStatusHistory.create({
          data: {
            entityType: "enquiry",
            enquiryId: enq.id,
            fromStatus: null,
            toStatus: "pending",
            actorId: customerId,
            actorRole: "customer",
            reason: `Linked from Custom Jewellery Request ${requestRef}`,
          },
        });

        createdEnquiriesForNotify.push({
          id: enq.id,
          shopId: shop.id,
          referenceNumber: enqRef,
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: customerId,
          actorRole: "customer",
          action: "custom_request.create",
          entityType: "custom_jewellery_request",
          entityId: customRequestId,
          reason: `Custom jewellery request ${requestRef} created (${verifiedShops.length} showrooms selected)`,
          afterState: {
            referenceNumber: requestRef,
            isPartial: data.isPartial,
            attachmentCount: uploadedAttachmentsMeta.length,
            routedShopCount: verifiedShops.length,
          },
        },
      });

      return tx.customJewelleryRequest.findUniqueOrThrow({
        where: { id: customRequestId },
        include: CUSTOM_REQUEST_INCLUDE,
      });
    });

    // Clear cleanup list once committed cleanly
    uploadedPathsToCleanup.length = 0;

    for (const linkedEnq of createdEnquiriesForNotify) {
      await dispatchShopEngagementNotifications({
        shopId: linkedEnq.shopId,
        eventType: "new_custom_request",
        entityType: "custom_request",
        entityId: linkedEnq.id,
        title: `New Bespoke Request ${requestRef}`,
        safePreview: `A customer submitted a custom jewellery brief (${requestRef}) for your showroom on AURIVON. Sign in to review design specifications.`,
        targetPath: "/seller/dashboard?section=enquiries",
        idempotencyBaseKey: `new_custom_request:${linkedEnq.id}`,
      });
    }

    void trackTrustedServerAnalyticsEvent({
      eventName: "custom_request_submitted",
      userId: customerId,
      categoryId: data.categoryId ?? null,
      metadata: {
        routedShops: createdEnquiriesForNotify.length,
        isPartial: data.isPartial,
      },
    });

    return successResponse(serializeCustomRequestRow(createdRequest));
  } catch (error) {
    if (uploadedPathsToCleanup.length > 0) {
      try {
        const supabaseAdmin = createAdminClient();
        await supabaseAdmin.storage
          .from(PRIVATE_CUSTOM_REFERENCES_BUCKET)
          .remove(uploadedPathsToCleanup);
      } catch {
        // Best-effort orphan file cleanup
      }
    }

    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Routes an existing custom jewellery request to additional verified showrooms (up to 3 total).
 */
export async function routeCustomRequestToShowroomsAction(
  customRequestId: string,
  shopIds: string[]
): Promise<ActionResponse<SerializedCustomJewelleryRequest>> {
  try {
    const session = await assertAuthenticatedUser();
    const customerId = session.user.id;
    const uniqueTargets = Array.from(new Set(shopIds));

    if (uniqueTargets.length === 0 || uniqueTargets.length > 3) {
      throw new ValidationError("Select between 1 and 3 verified showrooms.");
    }

    const request = await db.customJewelleryRequest.findFirst({
      where: { id: customRequestId, customerId },
      include: {
        attachments: { where: { status: "uploaded" }, select: { id: true } },
        enquiries: { select: { shopId: true } },
      },
    });
    if (!request) {
      throw new NotFoundError("Custom jewellery request");
    }

    if (request.status === "cancelled" || request.status === "completed") {
      throw new ValidationError(
        `Cannot route a custom request in status '${request.status}'.`
      );
    }

    const existingShopIds = new Set(request.enquiries.map((e) => e.shopId));
    const newShopIds = uniqueTargets.filter((sid) => !existingShopIds.has(sid));
    if (newShopIds.length === 0) {
      throw new ValidationError(
        "This bespoke request has already been routed to the selected showroom(s)."
      );
    }
    if (existingShopIds.size + newShopIds.length > 5) {
      throw new ValidationError(
        "A custom request may be sent to at most 5 verified showrooms."
      );
    }

    const verifiedShops = await db.shop.findMany({
      where: {
        id: { in: newShopIds },
        sellingStatus: "active",
        verificationStatus: "verified",
      },
      select: { id: true, displayName: true },
    });
    if (verifiedShops.length !== newShopIds.length) {
      throw new ValidationError(
        "Only active, platform-verified showrooms can receive custom requests."
      );
    }

    const customerDisplayName =
      session.profile?.displayName?.trim() ||
      session.user.email?.split("@")[0] ||
      "AURIVON Customer";
    const customerEmail =
      session.profile?.email?.trim() || session.user.email?.trim() || "";

    const summaryMessage = buildCustomEnquirySummaryMessage({
      referenceNumber: request.referenceNumber,
      designDescription: request.designDescription,
      jewelleryType: request.jewelleryType,
      metalPreference: request.metalPreference,
      purityPreference: request.purityPreference,
      stonePreference: request.stonePreference,
      occasion: request.occasion,
      approxWeightGrams: request.approxWeightGrams
        ? Number(request.approxWeightGrams.toString())
        : null,
      weightNotes: request.weightNotes,
      budgetMin: request.budgetMin ? Number(request.budgetMin.toString()) : null,
      budgetMax: request.budgetMax ? Number(request.budgetMax.toString()) : null,
      budgetLabel: request.budgetLabel,
      isPartial: request.isPartial,
      attachmentCount: request.attachments.length,
    });

    const createdEnquiries: Array<{ id: string; shopId: string }> = [];

    const reloaded = await db.$transaction(async (tx) => {
      for (const shop of verifiedShops) {
        const enqRef = generateEnquiryReferenceNumber();
        const submissionHash = computeEnquirySubmissionHash({
          customerId,
          shopId: shop.id,
          customRequestId: request.id,
          enquiryType: "custom_design",
          message: summaryMessage,
        });

        const enq = await tx.enquiry.create({
          data: {
            referenceNumber: enqRef,
            shopId: shop.id,
            customRequestId: request.id,
            customerId,
            customerName: customerDisplayName,
            customerEmail,
            customerPhone: session.profile?.phone ?? null,
            enquiryType: "custom_design",
            subject: `Custom Request (${request.referenceNumber}): ${request.jewelleryType || "Bespoke Piece"}`,
            message: summaryMessage,
            submissionHash,
            status: "pending",
            version: 1,
          },
        });
        await tx.enquiryStatusHistory.create({
          data: {
            entityType: "enquiry",
            enquiryId: enq.id,
            fromStatus: null,
            toStatus: "pending",
            actorId: customerId,
            actorRole: "customer",
            reason: `Routed Custom Jewellery Request ${request.referenceNumber}`,
          },
        });
        createdEnquiries.push({ id: enq.id, shopId: shop.id });
      }

      return tx.customJewelleryRequest.findUniqueOrThrow({
        where: { id: customRequestId },
        include: CUSTOM_REQUEST_INCLUDE,
      });
    });

    for (const linked of createdEnquiries) {
      await dispatchShopEngagementNotifications({
        shopId: linked.shopId,
        eventType: "new_custom_request",
        entityType: "custom_request",
        entityId: linked.id,
        title: `New Bespoke Request ${request.referenceNumber}`,
        safePreview: `A customer routed a custom jewellery request (${request.referenceNumber}) to your showroom on AURIVON.`,
        targetPath: "/seller/dashboard?section=enquiries",
        idempotencyBaseKey: `new_custom_request:${linked.id}`,
      });
    }

    return successResponse(serializeCustomRequestRow(reloaded));
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Uploads a single validated private reference image to an existing custom request owned by caller.
 */
export async function uploadCustomRequestAttachmentAction(
  customRequestId: string,
  formData: FormData
): Promise<ActionResponse<SerializedCustomRequestAttachment>> {
  let uploadedObjectPath: string | null = null;
  try {
    const session = await assertAuthenticatedUser();

    const request = await db.customJewelleryRequest.findFirst({
      where: { id: customRequestId, customerId: session.user.id },
      select: { id: true, status: true },
    });
    if (!request) {
      throw new ForbiddenError(
        "You do not have permission to attach design references to this custom request."
      );
    }
    if (request.status === "cancelled" || request.status === "completed") {
      throw new ValidationError(
        `Cannot upload references to a custom request in status '${request.status}'.`
      );
    }

    const activeCount = await db.customRequestAttachment.count({
      where: { customRequestId, status: "uploaded" },
    });
    if (activeCount >= CUSTOM_REQUEST_MAX_ATTACHMENTS) {
      throw new ValidationError(
        `Maximum ${CUSTOM_REQUEST_MAX_ATTACHMENTS} design reference images allowed.`
      );
    }

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      throw new ValidationError("Please select an image file to upload.");
    }
    const captionRaw = formData.get("caption");
    const caption =
      typeof captionRaw === "string" && captionRaw.trim().length > 0
        ? captionRaw.trim().slice(0, 180)
        : null;

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const validated = validateCustomReferenceImageBuffer({
      buffer,
      declaredMimeType: fileEntry.type,
      originalFileName: fileEntry.name,
    });
    if (!validated.ok) {
      throw new ValidationError(validated.message, [
        { field: "file", code: validated.code, message: validated.message },
      ]);
    }

    const storagePath = buildCustomRequestAttachmentStoragePath(
      session.user.id,
      customRequestId,
      validated.data.extension
    );
    const retrievalPath = buildCustomRequestAttachmentRetrievalPath(storagePath);

    const supabaseAdmin = createAdminClient();
    const { error: uploadErr } = await supabaseAdmin.storage
      .from(PRIVATE_CUSTOM_REFERENCES_BUCKET)
      .upload(storagePath, buffer, {
        contentType: validated.data.mimeType,
        cacheControl: "3600",
        upsert: false,
      });

    if (uploadErr) {
      throw new AppError(
        `Private attachment upload failed: ${uploadErr.message}`,
        "STORAGE_UPLOAD_FAILED",
        500
      );
    }
    uploadedObjectPath = storagePath;

    const created = await db.customRequestAttachment.create({
      data: {
        customRequestId,
        customerId: session.user.id,
        storageBucket: PRIVATE_CUSTOM_REFERENCES_BUCKET,
        storageObjectPath: storagePath,
        retrievalPath,
        originalFileName: validated.data.sanitizedFileName,
        mimeType: validated.data.mimeType,
        fileSizeBytes: validated.data.fileSizeBytes,
        sha256Checksum: validated.data.sha256Checksum,
        caption,
        status: "uploaded",
      },
    });
    uploadedObjectPath = null;

    return successResponse({
      id: created.id,
      customRequestId: created.customRequestId,
      retrievalPath: created.retrievalPath,
      originalFileName: created.originalFileName,
      mimeType: created.mimeType,
      fileSizeBytes: created.fileSizeBytes,
      caption: created.caption,
      status: created.status,
      createdAt: created.createdAt.toISOString(),
    });
  } catch (error) {
    if (uploadedObjectPath) {
      try {
        const supabaseAdmin = createAdminClient();
        await supabaseAdmin.storage
          .from(PRIVATE_CUSTOM_REFERENCES_BUCKET)
          .remove([uploadedObjectPath]);
      } catch {
        // Non-fatal
      }
    }

    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Permitted attachment removal by the owning customer.
 * Marks row as `removed` and deletes the private storage object.
 */
export async function removeCustomRequestAttachmentAction(
  attachmentId: string
): Promise<ActionResponse<{ id: string; status: string }>> {
  try {
    const session = await assertAuthenticatedUser();

    const attachment = await db.customRequestAttachment.findFirst({
      where: {
        id: attachmentId,
        customerId: session.user.id,
        status: "uploaded",
      },
      include: {
        customRequest: { select: { status: true } },
      },
    });
    if (!attachment) {
      throw new NotFoundError("Uploaded design reference");
    }

    if (
      attachment.customRequest.status === "completed" ||
      attachment.customRequest.status === "accepted"
    ) {
      throw new ValidationError(
        "Design references linked to an accepted or completed bespoke piece cannot be removed."
      );
    }

    await db.$transaction(async (tx) => {
      await tx.customRequestAttachment.update({
        where: { id: attachment.id },
        data: {
          status: "removed",
          removedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "customer",
          action: "custom_request.attachment.remove",
          entityType: "custom_request_attachment",
          entityId: attachment.id,
          reason: `Customer removed design reference ${attachment.originalFileName}`,
        },
      });
    });

    try {
      const supabaseAdmin = createAdminClient();
      await supabaseAdmin.storage
        .from(PRIVATE_CUSTOM_REFERENCES_BUCKET)
        .remove([attachment.storageObjectPath]);
    } catch {
      // Best-effort cleanup; DB status is already 'removed'
    }

    return successResponse({ id: attachment.id, status: "removed" });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function listCustomerCustomRequestsAction(params?: {
  page?: number;
  limit?: number;
  status?: string;
  search?: string;
}): Promise<ActionResponse<PaginatedResult<SerializedCustomJewelleryRequest>>> {
  try {
    const session = await assertAuthenticatedUser();
    const page = Math.max(1, params?.page ?? 1);
    const limit = Math.min(50, Math.max(5, params?.limit ?? 10));
    const skip = (page - 1) * limit;
    const cleanSearch = params?.search?.trim();

    const where: Prisma.CustomJewelleryRequestWhereInput = {
      customerId: session.user.id,
      ...(params?.status && params.status !== "all"
        ? { status: params.status }
        : {}),
      ...(cleanSearch
        ? {
            OR: [
              { referenceNumber: { contains: cleanSearch, mode: "insensitive" } },
              { jewelleryType: { contains: cleanSearch, mode: "insensitive" } },
              { designDescription: { contains: cleanSearch, mode: "insensitive" } },
              { occasion: { contains: cleanSearch, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [totalCount, rows] = await Promise.all([
      db.customJewelleryRequest.count({ where }),
      db.customJewelleryRequest.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: CUSTOM_REQUEST_INCLUDE,
      }),
    ]);

    return successResponse({
      items: rows.map(serializeCustomRequestRow),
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

export async function updateCustomerCustomRequestStatusAction(
  customRequestId: string,
  nextStatus: CustomRequestWorkflowStatus,
  expectedVersion?: number,
  reason?: string
): Promise<ActionResponse<SerializedCustomJewelleryRequest>> {
  try {
    const session = await assertAuthenticatedUser();

    if (nextStatus !== "cancelled") {
      throw new ForbiddenError(
        "Customers may only cancel open custom jewellery requests directly."
      );
    }

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.customJewelleryRequest.findFirst({
        where: { id: customRequestId, customerId: session.user.id },
      });
      if (!existing) {
        throw new NotFoundError("Custom jewellery request");
      }

      if (
        expectedVersion !== undefined &&
        existing.version !== expectedVersion
      ) {
        throw new ValidationError(
          "Concurrent update detected on custom request. Please refresh."
        );
      }

      assertValidCustomRequestTransition(existing.status, nextStatus);

      const res = await tx.customJewelleryRequest.updateMany({
        where: {
          id: existing.id,
          customerId: session.user.id,
          status: existing.status,
          version: existing.version,
        },
        data: {
          status: nextStatus,
          version: { increment: 1 },
        },
      });
      if (res.count !== 1) {
        throw new ValidationError("Concurrent modification blocked cancellation.");
      }

      await tx.enquiryStatusHistory.create({
        data: {
          entityType: "custom_request",
          customRequestId: existing.id,
          fromStatus: existing.status,
          toStatus: nextStatus,
          actorId: session.user.id,
          actorRole: "customer",
          reason: reason?.trim() || "Cancelled by customer",
        },
      });

      return tx.customJewelleryRequest.findUniqueOrThrow({
        where: { id: existing.id },
        include: CUSTOM_REQUEST_INCLUDE,
      });
    });

    return successResponse(serializeCustomRequestRow(updated));
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
