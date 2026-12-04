"use server";

import "server-only";
import { randomUUID } from "node:crypto";
import type { Shop, ShopOperatingHour } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { assertOperationPermission, assertShopMember } from "@/lib/auth/action-auth";
import { isShopOwner } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { ActionResponse, successResponse, errorResponse } from "@/lib/types/action-response";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { AppError, NotFoundError, ValidationError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import { extractPublicPriceSummary } from "@/lib/pricing/recalculation-service";
import type { PublicPriceSummaryDTO } from "@/lib/pricing/types";
import { getCatalogueInventoryPolicy } from "@/lib/inventory/policy";
import { loadTaxonomyCatalog, serializeProductTaxonomyData } from "@/lib/taxonomy/server";
import { resolveActiveHierarchyCategories } from "@/lib/discovery/server";
import type {
  ProductTaxonomyDTO,
  SerializedProductAttributeValue,
  TaxonomyLevel,
} from "@/lib/taxonomy/types";
import type { OperatingHourEntryDTO, ShopBrandingMediaKind } from "@/lib/shops/types";
import { normalizeOperatingHoursForDisplay, shopProfileUpdateSchema } from "@/lib/shops/profile-schemas";
import { sanitizePublicMediaUrl } from "@/lib/media/url";
import {
  BRAND_MEDIA_ALLOWED_MIME_TYPES,
  MAX_ALLOWED_BRAND_MEDIA_BYTES,
  MAX_BRAND_MEDIA_BYTES,
  PUBLIC_JEWELLERY_MEDIA_BUCKET,
  buildShopBrandingObjectPath,
  isOwnedShopBrandingObjectPath,
  validateBrandingImageBuffer,
} from "@/lib/shops/media-validation";

export interface SerializedShop {
  id: string;
  slug: string;
  displayName: string;
  legalName?: string | null;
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
  updatedAt?: string;
  operatingHours?: OperatingHourEntryDTO[];
  branches?: Array<{
    id: string;
    name: string;
    address: string | null;
    locality: string | null;
    city: string | null;
    state: string | null;
    pincode: string | null;
    latitude: number | null;
    longitude: number | null;
    contactPhone: string | null;
    isPrimary: boolean;
  }>;
  canEditProfile?: boolean;
  ownerRepName?: string | null;
  actorMembershipRole?: string | null;
  productCount?: number;
  activeBranchCount?: number;
  statusHistory?: Array<{
    id: string;
    oldStatus: string | null;
    newStatus: string;
    reason: string | null;
    createdAt: string;
  }>;
  products?: Array<{
    id: string;
    title: string;
    slug: string | null;
    description: string | null;
    grossWeight: number | null;
    netWeight: number | null;
    status: string;
    availabilityStatus: string;
    stockMode?: string;
    attributes: Record<string, unknown>;
    pricingSummary?: PublicPriceSummaryDTO | null;
    taxonomy?: ProductTaxonomyDTO;
    typedAttributes?: SerializedProductAttributeValue[];
    category?: {
      id: string;
      name: string;
      slug: string;
      parentId?: string | null;
      taxonomyLevel?: TaxonomyLevel;
    } | null;
    images: Array<{ storagePath: string; isPrimary: boolean; altText?: string | null }>;
  }>;
}

export interface ShopBrandingMutationResult {
  kind: ShopBrandingMediaKind;
  publicUrl: string | null;
  shop: SerializedShop;
}

function serializeShopBase(
  shop: Shop & { operatingHours?: ShopOperatingHour[] },
  options: { includePrivateFields?: boolean; canEditProfile?: boolean } = {}
): SerializedShop {
  return {
    id: shop.id,
    slug: shop.slug,
    displayName: shop.displayName,
    ...(options.includePrivateFields ? { legalName: shop.legalName } : {}),
    description: shop.description,
    logoUrl: sanitizePublicMediaUrl(shop.logoUrl),
    bannerUrl: sanitizePublicMediaUrl(shop.bannerUrl),
    contactEmail: shop.contactEmail,
    contactPhone: shop.contactPhone,
    address: shop.address,
    locality: shop.locality,
    website: shop.website,
    verificationStatus: shop.verificationStatus,
    sellingStatus: shop.sellingStatus,
    updatedAt: shop.updatedAt.toISOString(),
    operatingHours: normalizeOperatingHoursForDisplay(shop.operatingHours),
    ...(options.canEditProfile !== undefined ? { canEditProfile: options.canEditProfile } : {}),
  };
}

function mapZodProfileIssues(issues: z.ZodIssue[]) {
  return issues.map((issue) => {
    const field =
      issue.path.length > 0
        ? issue.path.join(".")
        : issue.code === "unrecognized_keys" && "keys" in issue && Array.isArray(issue.keys)
        ? issue.keys.join(", ")
        : "profile";
    return {
      field,
      code: "INVALID_FIELD",
      message: issue.message,
    };
  });
}

async function ensurePublicBrandingBucket(): Promise<void> {
  const supabaseAdmin = createAdminClient();
  const { data: existing } = await supabaseAdmin.storage.getBucket(PUBLIC_JEWELLERY_MEDIA_BUCKET);

  if (!existing) {
    const { error } = await supabaseAdmin.storage.createBucket(PUBLIC_JEWELLERY_MEDIA_BUCKET, {
      public: true,
      fileSizeLimit: MAX_ALLOWED_BRAND_MEDIA_BYTES,
      allowedMimeTypes: [...BRAND_MEDIA_ALLOWED_MIME_TYPES],
    });
    if (error && !/already exists/i.test(error.message)) {
      throw new AppError(
        `Public branding storage bucket initialization failed: ${error.message}`,
        "STORAGE_INIT_FAILED",
        500
      );
    }
  }
}

function parseMediaKind(rawKind: unknown): ShopBrandingMediaKind {
  if (rawKind === "logo" || rawKind === "banner") {
    return rawKind;
  }
  throw new ValidationError("Branding image kind must be 'logo' or 'banner'.", [
    {
      field: "kind",
      code: "INVALID_FIELD",
      message: "Specify 'logo' or 'banner' for the showroom branding asset.",
    },
  ]);
}

/**
 * Public discovery: Retrieves a verified active showroom profile by slug including its active products.
 */
export async function getPublicShopBySlugAction(
  slug: string
): Promise<ActionResponse<SerializedShop>> {
  try {
    const [policy, taxonomyCtx] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
    ]);

    const { activeChainIds } = resolveActiveHierarchyCategories(taxonomyCtx);
    const productVisibilityWhere = {
      status: "active",
      OR: [{ categoryId: null }, { categoryId: { in: activeChainIds } }],
      ...(!policy.allowPublicDisplayWhenOutOfStock
        ? { availabilityStatus: { not: "out_of_stock" } }
        : {}),
    };

    const shop = await db.shop.findUnique({
      where: { slug },
      include: {
        operatingHours: {
          orderBy: { dayOrder: "asc" },
        },
        branches: {
          where: { status: "active" },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          select: {
            id: true,
            name: true,
            address: true,
            locality: true,
            city: true,
            state: true,
            pincode: true,
            latitude: true,
            longitude: true,
            contactPhone: true,
            isPrimary: true,
          },
        },
        products: {
          where: productVisibilityWhere,
          orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
          take: 50,
          include: {
            category: {
              select: {
                id: true,
                name: true,
                slug: true,
                parentId: true,
                taxonomyLevel: true,
              },
            },
            attributeValues: {
              include: {
                attribute: {
                  include: {
                    options: { orderBy: [{ sortOrder: "asc" }, { label: "asc" }] },
                  },
                },
              },
            },
            images: {
              orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
              take: 5,
            },
            pricingProfile: {
              select: {
                pricingMode: true,
                metalType: true,
                purityCode: true,
                metalFinishNote: true,
                netMetalWeight: true,
                manualSellingPrice: true,
                otherChargesLabel: true,
                currency: true,
                updatedAt: true,
              },
            },
            priceSnapshots: {
              where: { isCurrent: true },
              take: 1,
            },
          },
        },
      },
    });

    if (!shop || shop.sellingStatus !== "active" || shop.verificationStatus !== "verified") {
      throw new NotFoundError("Showroom");
    }

    const totalEligibleProducts = await db.product.count({
      where: {
        shopId: shop.id,
        ...productVisibilityWhere,
      },
    });

    return successResponse({
      ...serializeShopBase(shop),
      branches: shop.branches.map((b) => ({
        id: b.id,
        name: b.name,
        address: b.address,
        locality: b.locality,
        city: b.city,
        state: b.state,
        pincode: b.pincode,
        latitude: b.latitude !== null ? Number(b.latitude) : null,
        longitude: b.longitude !== null ? Number(b.longitude) : null,
        contactPhone: b.contactPhone,
        isPrimary: b.isPrimary,
      })),
      activeBranchCount: shop.branches.length,
      productCount: totalEligibleProducts,
      products: shop.products.map((p) => {
        const taxExtra = serializeProductTaxonomyData(
          {
            categoryId: p.categoryId,
            netWeight: p.netWeight,
            grossWeight: p.grossWeight,
            attributeValues: p.attributeValues,
          },
          taxonomyCtx,
          { publicOnly: true }
        );
        return {
          id: p.id,
          title: p.title,
          slug: p.slug,
          description: p.description,
          grossWeight: p.grossWeight ? Number(p.grossWeight) : null,
          netWeight: p.netWeight ? Number(p.netWeight) : null,
          status: p.status,
          availabilityStatus: p.availabilityStatus,
          stockMode: p.stockMode,
          attributes: (p.attributes as Record<string, unknown>) ?? {},
          pricingSummary: extractPublicPriceSummary({
            priceSnapshots: p.priceSnapshots,
            pricingProfile: p.pricingProfile,
          }),
          taxonomy: taxExtra.taxonomy,
          typedAttributes: taxExtra.typedAttributes,
          category: p.category
            ? {
                id: p.category.id,
                name: p.category.name,
                slug: p.category.slug,
                parentId: p.category.parentId,
                taxonomyLevel: p.category.taxonomyLevel as TaxonomyLevel,
              }
            : null,
          images: p.images.map((img) => ({
            storagePath: img.storagePath,
            isPrimary: img.isPrimary,
            altText: img.altText,
          })),
        };
      }),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    return errorResponse("NOT_FOUND", "Showroom could not be found.");
  }
}

/**
 * Public discovery: Lists all verified active showrooms for marketplace discovery.
 */
export async function listPublicShopsAction(): Promise<ActionResponse<SerializedShop[]>> {
  try {
    const [policy, taxonomyCtx] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: false,
      }),
    ]);
    const { activeChainIds } = resolveActiveHierarchyCategories(taxonomyCtx);

    const shops = await db.shop.findMany({
      where: {
        sellingStatus: "active",
        verificationStatus: "verified",
      },
      orderBy: { displayName: "asc" },
      include: {
        operatingHours: {
          orderBy: { dayOrder: "asc" },
        },
        branches: {
          where: { status: "active" },
          select: { id: true },
        },
        _count: {
          select: {
            products: {
              where: {
                status: "active",
                OR: [{ categoryId: null }, { categoryId: { in: activeChainIds } }],
                ...(!policy.allowPublicDisplayWhenOutOfStock
                  ? { availabilityStatus: { not: "out_of_stock" } }
                  : {}),
              },
            },
          },
        },
      },
    });

    return successResponse(
      shops.map((s) => ({
        ...serializeShopBase(s),
        productCount: s._count.products,
        activeBranchCount: s.branches.length,
      }))
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    return errorResponse("QUERY_FAILED", "Failed to retrieve showrooms.");
  }
}

/**
 * Jeweller Portal: Loads authenticated member's showroom details including
 * operating hours, non-active verification status, edit capability, and status history.
 */
export async function getSellerShopWorkspaceAction(
  shopId: string
): Promise<ActionResponse<SerializedShop>> {
  try {
    const session = await assertShopMember(shopId);

    let canEditProfile = isShopOwner(session, shopId);
    if (!canEditProfile) {
      try {
        await assertOperationPermission(shopId, "shop.profile.edit");
        canEditProfile = true;
      } catch {
        canEditProfile = false;
      }
    }

    const shop = await db.shop.findUnique({
      where: { id: shopId },
      include: {
        operatingHours: {
          orderBy: { dayOrder: "asc" },
        },
        onboardingApplication: {
          select: { contactPersonName: true },
        },
        memberships: {
          where: { status: "active", role: "owner", revokedAt: null },
          take: 1,
          select: {
            user: { select: { displayName: true } },
          },
        },
        statusHistory: {
          orderBy: { createdAt: "desc" },
          take: 15,
        },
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

    if (!shop) {
      throw new NotFoundError("Showroom");
    }

    const activeActorMembership = session.shopMemberships.find(
      (m) => m.shopId === shopId && m.status === "active"
    );
    const ownerRepName =
      shop.onboardingApplication?.contactPersonName ||
      shop.memberships[0]?.user?.displayName ||
      null;

    return successResponse({
      ...serializeShopBase(shop, { includePrivateFields: true, canEditProfile }),
      ownerRepName,
      actorMembershipRole: activeActorMembership?.role ?? null,
      productCount: shop._count.products,
      activeBranchCount: shop._count.branches,
      statusHistory: shop.statusHistory.map((h) => ({
        id: h.id,
        oldStatus: h.oldStatus,
        newStatus: h.newStatus,
        reason: h.reason,
        createdAt: h.createdAt.toISOString(),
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
 * Jeweller Portal: Updates the showroom profile and weekly operating hours.
 * Guarded strictly by `shop.profile.edit`. Preserves slug, verificationStatus, and sellingStatus.
 */
export async function updateShopProfileAction(
  shopId: string,
  input: unknown
): Promise<ActionResponse<SerializedShop>> {
  try {
    const session = await assertOperationPermission(shopId, "shop.profile.edit");

    const parseResult = shopProfileUpdateSchema.safeParse(input);
    if (!parseResult.success) {
      throw new ValidationError(
        "Showroom profile validation failed. Please review the highlighted fields.",
        mapZodProfileIssues(parseResult.error.issues)
      );
    }

    const validated = parseResult.data;
    const hasOperatingHours = validated.operatingHours !== undefined;
    const profilePatch: Record<string, string | null> = {};

    if (validated.displayName !== undefined) profilePatch.displayName = validated.displayName;
    if (validated.legalName !== undefined) profilePatch.legalName = validated.legalName;
    if (validated.description !== undefined) profilePatch.description = validated.description;
    if (validated.contactEmail !== undefined) profilePatch.contactEmail = validated.contactEmail;
    if (validated.contactPhone !== undefined) profilePatch.contactPhone = validated.contactPhone;
    if (validated.address !== undefined) profilePatch.address = validated.address;
    if (validated.locality !== undefined) profilePatch.locality = validated.locality;
    if (validated.website !== undefined) profilePatch.website = validated.website;

    if (Object.keys(profilePatch).length === 0 && !hasOperatingHours) {
      throw new ValidationError("Provide at least one showroom profile field or schedule to update.");
    }

    const membership = session.shopMemberships.find(
      (m) => m.shopId === shopId && m.status === "active"
    );

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.shop.findUnique({
        where: { id: shopId },
        include: {
          operatingHours: {
            orderBy: { dayOrder: "asc" },
          },
        },
      });

      if (!existing) {
        throw new NotFoundError("Showroom");
      }

      if (Object.keys(profilePatch).length > 0) {
        await tx.shop.update({
          where: { id: shopId },
          data: profilePatch,
        });
      } else {
        await tx.shop.update({
          where: { id: shopId },
          data: { updatedAt: new Date() },
        });
      }

      if (validated.operatingHours) {
        for (const entry of validated.operatingHours) {
          await tx.shopOperatingHour.upsert({
            where: {
              shopId_dayOfWeek: {
                shopId,
                dayOfWeek: entry.dayOfWeek,
              },
            },
            update: {
              dayOrder: entry.dayOrder,
              isOpen: entry.isOpen,
              openTime: entry.isOpen ? entry.openTime : null,
              closeTime: entry.isOpen ? entry.closeTime : null,
            },
            create: {
              shopId,
              dayOfWeek: entry.dayOfWeek,
              dayOrder: entry.dayOrder,
              isOpen: entry.isOpen,
              openTime: entry.isOpen ? entry.openTime : null,
              closeTime: entry.isOpen ? entry.closeTime : null,
            },
          });
        }
      }

      const fresh = await tx.shop.findUnique({
        where: { id: shopId },
        include: {
          operatingHours: {
            orderBy: { dayOrder: "asc" },
          },
        },
      });

      if (!fresh) {
        throw new NotFoundError("Showroom");
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: membership?.role || "shop_member",
          action: "shop.profile.edit",
          entityType: "shop",
          entityId: shopId,
          shopId,
          reason: "Showroom storefront profile & operating hours updated via Jeweller Portal",
          beforeState: {
            displayName: existing.displayName,
            legalName: existing.legalName,
            description: existing.description,
            contactEmail: existing.contactEmail,
            contactPhone: existing.contactPhone,
            address: existing.address,
            locality: existing.locality,
            website: existing.website,
            operatingHours: existing.operatingHours.map((h) => ({
              dayOfWeek: h.dayOfWeek,
              isOpen: h.isOpen,
              openTime: h.openTime,
              closeTime: h.closeTime,
            })),
          },
          afterState: {
            displayName: fresh.displayName,
            legalName: fresh.legalName,
            description: fresh.description,
            contactEmail: fresh.contactEmail,
            contactPhone: fresh.contactPhone,
            address: fresh.address,
            locality: fresh.locality,
            website: fresh.website,
            ...(hasOperatingHours
              ? {
                  operatingHours: fresh.operatingHours.map((h) => ({
                    dayOfWeek: h.dayOfWeek,
                    isOpen: h.isOpen,
                    openTime: h.openTime,
                    closeTime: h.closeTime,
                  })),
                }
              : {}),
          },
        },
      });

      return fresh;
    });

    logger.info("Showroom storefront profile updated", {
      shopId,
      userId: session.user.id,
    });

    return successResponse(
      serializeShopBase(updated, { includePrivateFields: true, canEditProfile: true })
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
 * Jeweller Portal: Uploads a validated & cropped storefront branding asset (logo or hero banner)
 * into the public Supabase Storage bucket `public-jewellery-media` under tenant-isolated prefix
 * `shops/{shopId}/branding/...`, persists the URL atomically, and cleans up replaced assets safely.
 */
export async function uploadShopBrandingImageAction(
  shopId: string,
  formData: FormData
): Promise<ActionResponse<ShopBrandingMutationResult>> {
  try {
    const session = await assertOperationPermission(shopId, "shop.profile.edit");
    const kind = parseMediaKind(formData.get("kind"));

    const rawFile = formData.get("file");
    if (!rawFile || !(rawFile instanceof File)) {
      throw new ValidationError("Select a JPEG, PNG, or WebP branding image to upload.", [
        {
          field: kind,
          code: "INVALID_FILE",
          message: "No valid image file was received.",
        },
      ]);
    }

    if (rawFile.size <= 0) {
      throw new ValidationError("Uploaded branding image file cannot be empty.", [
        { field: kind, code: "EMPTY_FILE", message: "Image file cannot be empty." },
      ]);
    }

    if (rawFile.size >= MAX_BRAND_MEDIA_BYTES) {
      throw new ValidationError("Branding image size must be strictly below 5 MB.", [
        {
          field: kind,
          code: "FILE_TOO_LARGE",
          message: "Branding image size must be strictly below 5 MB.",
        },
      ]);
    }

    const bytes = new Uint8Array(await rawFile.arrayBuffer());
    const validation = validateBrandingImageBuffer({
      bytes,
      declaredMimeType: rawFile.type,
      originalFileName: rawFile.name,
    });

    if (!validation.ok) {
      throw new ValidationError(validation.message, [
        {
          field: kind,
          code: validation.code,
          message: validation.message,
        },
      ]);
    }

    const existingShop = await db.shop.findUnique({
      where: { id: shopId },
      select: { id: true },
    });
    if (!existingShop) {
      throw new NotFoundError("Showroom");
    }

    await ensurePublicBrandingBucket();

    const uniqueToken = randomUUID().replace(/-/g, "");
    const objectPath = buildShopBrandingObjectPath(
      shopId,
      kind,
      uniqueToken,
      validation.data.extension
    );

    const supabaseAdmin = createAdminClient();
    const { error: uploadErr } = await supabaseAdmin.storage
      .from(PUBLIC_JEWELLERY_MEDIA_BUCKET)
      .upload(objectPath, bytes, {
        contentType: validation.data.mimeType,
        cacheControl: "3600",
        upsert: false,
      });

    if (uploadErr) {
      logger.error("Failed to upload storefront branding asset to Supabase Storage", uploadErr, {
        shopId,
        kind,
      });
      throw new AppError("Failed to upload storefront image to storage.", "STORAGE_UPLOAD_FAILED", 500);
    }

    const { data: urlData } = supabaseAdmin.storage
      .from(PUBLIC_JEWELLERY_MEDIA_BUCKET)
      .getPublicUrl(objectPath);
    const publicUrl = urlData?.publicUrl;

    if (!publicUrl) {
      await supabaseAdmin.storage.from(PUBLIC_JEWELLERY_MEDIA_BUCKET).remove([objectPath]).catch(() => {});
      throw new AppError("Could not resolve public URL for branding asset.", "STORAGE_URL_FAILED", 500);
    }

    const membership = session.shopMemberships.find(
      (m) => m.shopId === shopId && m.status === "active"
    );

    let previousObjectPath: string | null = null;
    let updatedShop: Shop & { operatingHours: ShopOperatingHour[] };

    try {
      updatedShop = await db.$transaction(async (tx) => {
        const current = await tx.shop.findUnique({
          where: { id: shopId },
        });
        if (!current) {
          throw new NotFoundError("Showroom");
        }

        previousObjectPath = kind === "logo" ? current.logoObjectPath : current.bannerObjectPath;
        const previousUrl = kind === "logo" ? current.logoUrl : current.bannerUrl;

        const saved = await tx.shop.update({
          where: { id: shopId },
          data:
            kind === "logo"
              ? { logoUrl: publicUrl, logoObjectPath: objectPath }
              : { bannerUrl: publicUrl, bannerObjectPath: objectPath },
          include: {
            operatingHours: {
              orderBy: { dayOrder: "asc" },
            },
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: session.user.id,
            actorRole: membership?.role || "shop_member",
            action: "shop.branding.upload",
            entityType: "shop",
            entityId: shopId,
            shopId,
            reason: `Uploaded showroom ${kind} branding image`,
            beforeState: {
              kind,
              url: previousUrl,
              hasStoredAsset: Boolean(previousObjectPath),
            },
            afterState: {
              kind,
              url: publicUrl,
              mimeType: validation.data.mimeType,
              fileSizeBytes: validation.data.fileSizeBytes,
              fileName: validation.data.sanitizedFileName,
            },
          },
        });

        return saved;
      });
    } catch (txError) {
      await supabaseAdmin.storage.from(PUBLIC_JEWELLERY_MEDIA_BUCKET).remove([objectPath]).catch(() => {});
      throw txError;
    }

    if (
      previousObjectPath &&
      previousObjectPath !== objectPath &&
      isOwnedShopBrandingObjectPath(shopId, previousObjectPath)
    ) {
      await supabaseAdmin.storage
        .from(PUBLIC_JEWELLERY_MEDIA_BUCKET)
        .remove([previousObjectPath])
        .catch((cleanupErr) => {
          logger.error("Failed to remove replaced branding asset object", cleanupErr, {
            shopId,
            kind,
          });
        });
    }

    logger.info("Uploaded storefront branding image", {
      shopId,
      kind,
      userId: session.user.id,
      mimeType: validation.data.mimeType,
      sizeBytes: validation.data.fileSizeBytes,
    });

    return successResponse({
      kind,
      publicUrl,
      shop: serializeShopBase(updatedShop, { includePrivateFields: true, canEditProfile: true }),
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
 * Jeweller Portal: Removes the showroom's logo or hero banner from PostgreSQL and safely
 * deletes only tenant-owned branding objects from `public-jewellery-media`.
 */
export async function removeShopBrandingImageAction(
  shopId: string,
  kindInput: ShopBrandingMediaKind
): Promise<ActionResponse<ShopBrandingMutationResult>> {
  try {
    const session = await assertOperationPermission(shopId, "shop.profile.edit");
    const kind = parseMediaKind(kindInput);

    const membership = session.shopMemberships.find(
      (m) => m.shopId === shopId && m.status === "active"
    );

    let previousObjectPath: string | null = null;

    const updatedShop = await db.$transaction(async (tx) => {
      const current = await tx.shop.findUnique({
        where: { id: shopId },
      });
      if (!current) {
        throw new NotFoundError("Showroom");
      }

      previousObjectPath = kind === "logo" ? current.logoObjectPath : current.bannerObjectPath;
      const previousUrl = kind === "logo" ? current.logoUrl : current.bannerUrl;

      const saved = await tx.shop.update({
        where: { id: shopId },
        data:
          kind === "logo"
            ? { logoUrl: null, logoObjectPath: null }
            : { bannerUrl: null, bannerObjectPath: null },
        include: {
          operatingHours: {
            orderBy: { dayOrder: "asc" },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: membership?.role || "shop_member",
          action: "shop.branding.remove",
          entityType: "shop",
          entityId: shopId,
          shopId,
          reason: `Removed showroom ${kind} branding image`,
          beforeState: {
            kind,
            url: previousUrl,
            hasStoredAsset: Boolean(previousObjectPath),
          },
          afterState: {
            kind,
            url: null,
          },
        },
      });

      return saved;
    });

    if (previousObjectPath && isOwnedShopBrandingObjectPath(shopId, previousObjectPath)) {
      const supabaseAdmin = createAdminClient();
      await supabaseAdmin.storage
        .from(PUBLIC_JEWELLERY_MEDIA_BUCKET)
        .remove([previousObjectPath])
        .catch((cleanupErr) => {
          logger.error("Failed to delete removed branding asset object", cleanupErr, {
            shopId,
            kind,
          });
        });
    }

    logger.info("Removed storefront branding image", {
      shopId,
      kind,
      userId: session.user.id,
    });

    return successResponse({
      kind,
      publicUrl: null,
      shop: serializeShopBase(updatedShop, { includePrivateFields: true, canEditProfile: true }),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
