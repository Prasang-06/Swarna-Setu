"use server";

import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { assertOperationPermission, assertShopMember } from "@/lib/auth/action-auth";
import { isShopOwner, type AppSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  bulkProductLifecycleSchema,
  duplicateProductOptionsSchema,
  normalizeSku,
  productCreateSchema,
  productImageInputSchema,
  productLifecycleTransitionSchema,
  productUpdateSchema,
  reorderProductImagesSchema,
  resolveStockModeAndTracking,
  SKU_FORMAT_REGEX,
  validateNormalizedSku,
  validatePhysicalWeights,
  type ProductImageInput,
  type ProductStatus,
  type ShopCatalogueCapabilities,
} from "@/lib/catalogue/schemas";
import {
  buildLifecycleTimestampUpdate,
  canSellerTransitionStatus,
  validateProductForPublication,
} from "@/lib/catalogue/lifecycle";
import {
  normalizeFulfilmentOption,
  normalizePurchaseMode,
  type ProductFulfilmentOption,
  type ProductPurchaseMode,
} from "@/lib/catalogue/purchasing";
import {
  normalizeProductMaterial,
  type ProductMaterialType,
} from "@/lib/catalogue/materials";
import {
  replaceProductVariants,
  syncManualFixedPriceForProduct,
} from "@/lib/catalogue/variants-pricing-sync";
import {
  hasValidImageMagicBytes,
  isOwnedProductMediaObjectPath,
  validateProductImageAttachment,
} from "@/lib/catalogue/media-security";
import {
  attachImageMatchPreviewToImportResult,
  validateCatalogueImport,
  type ImportPreviewResult,
  type StagedProductRecord,
} from "@/lib/catalogue/csv-import";
import { validateCatalogueSpreadsheet } from "@/lib/catalogue/spreadsheet-import";
import { getCatalogueInventoryPolicy } from "@/lib/inventory/policy";
import { computeInventorySummary, serializeInventoryItem } from "@/lib/inventory/service";
import type {
  CatalogueInventoryPolicyConfig,
  ProductInventorySummaryDTO,
} from "@/lib/inventory/types";
import { ActionResponse, successResponse, errorResponse } from "@/lib/types/action-response";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { assertCanCreateProduct, assertCanBulkImport } from "@/lib/subscriptions/entitlements";
import {
  AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import { trackTrustedServerAnalyticsEvent } from "@/lib/analytics/events";
import {
  type Product,
  type ProductImage,
  type ProductInventory,
  type ProductPriceSnapshot,
  type ProductPricingProfile,
  Prisma,
} from "@prisma/client";
import {
  extractPublicPriceSummary,
  recalculateProductPriceSnapshot,
  serializeSellerPricingProfile,
} from "@/lib/pricing/recalculation-service";
import {
  canonicalizePurityCode,
  type PublicPriceSummaryDTO,
  type SellerPricingProfileDTO,
} from "@/lib/pricing/types";
import { executePublicCatalogueQuery } from "@/lib/discovery/server";
import { normalizeSearchQuery, normalizeSortOption } from "@/lib/discovery/schemas";
import {
  getProductExistingAttributeRecords,
  loadPublicTaxonomyTreeWithCounts,
  loadTaxonomyCatalog,
  persistValidatedAttributeValues,
  resolveEffectiveAttributesForNode,
  serializeProductTaxonomyData,
  type TaxonomyCatalogContext,
} from "@/lib/taxonomy/server";
import { getDescendantCategoryIds, resolveProductTaxonomy } from "@/lib/taxonomy/tree";
import type {
  PricingOverlapHint,
  ProductTaxonomyDTO,
  SerializedProductAttributeValue,
  TaxonomyLevel,
} from "@/lib/taxonomy/types";
import { validateProductAttributes } from "@/lib/taxonomy/validator";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRODUCT_MEDIA_BUCKET = "product-images";
const PRODUCT_VIDEO_BUCKET = "product-videos";
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
const ALLOWED_IMAGE_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const ALLOWED_VIDEO_MIME: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

function resolveActorRole(session: AppSession, shopId: string): string {
  const m = session.shopMemberships.find((row) => row.shopId === shopId && row.status === "active");
  return m?.role ?? "shop_member";
}

async function computeShopCatalogueCapabilities(
  session: AppSession,
  shopId: string
): Promise<ShopCatalogueCapabilities> {
  if (isShopOwner(session, shopId)) {
    return {
      canRead: true,
      canCreate: true,
      canUpdate: true,
      canArchive: true,
      canImport: true,
      canReadInventory: true,
      canUpdateInventory: true,
      canReadPricing: true,
      canManagePricing: true,
    };
  }

  const membership = session.shopMemberships.find(
    (m) => m.shopId === shopId && m.status === "active"
  );
  if (!membership) {
    return {
      canRead: false,
      canCreate: false,
      canUpdate: false,
      canArchive: false,
      canImport: false,
      canReadInventory: false,
      canUpdateInventory: false,
      canReadPricing: false,
      canManagePricing: false,
    };
  }

  const grants = UUID_REGEX.test(membership.id)
    ? await db.shopMembershipPermission.findMany({
        where: { membershipId: membership.id },
        select: { permission: { select: { code: true } } },
      })
    : [];

  const grantedCodes = new Set(grants.map((g) => g.permission.code));
  const isBaselineReader = membership.role === "staff" || membership.role === "manager";

  return {
    canRead: isBaselineReader || grantedCodes.has("catalogue.read"),
    canCreate: grantedCodes.has("catalogue.create"),
    canUpdate: grantedCodes.has("catalogue.update"),
    canArchive: grantedCodes.has("catalogue.archive"),
    canImport: grantedCodes.has("catalogue.import"),
    canReadInventory: isBaselineReader || grantedCodes.has("inventory.read"),
    canUpdateInventory: grantedCodes.has("inventory.update"),
    canReadPricing: grantedCodes.has("pricing.read"),
    canManagePricing: grantedCodes.has("pricing.manage"),
  };
}

async function assertUniqueNormalizedSku(
  tx: Prisma.TransactionClient,
  shopId: string,
  normalizedSku: string | null,
  excludeProductId?: string
): Promise<void> {
  if (!normalizedSku) return;
  const dupes = await tx.$queryRawUnsafe<Array<{ id: string; title: string }>>(
    `SELECT id, title
     FROM public.products
     WHERE shop_id = $1::uuid
       AND sku IS NOT NULL
       AND lower(btrim(sku)) = lower($2)
       AND ($3::uuid IS NULL OR id <> $3::uuid)
     LIMIT 1`,
    shopId,
    normalizedSku,
    excludeProductId ?? null
  );
  if (dupes.length > 0) {
    throw new ConflictError(
      `SKU '${normalizedSku}' is already assigned to '${dupes[0].title}' in this showroom.`,
      [
        {
          field: "sku",
          code: "DUPLICATE_SKU",
          message: "SKU must be unique per showroom (case-insensitive).",
        },
      ]
    );
  }
}

async function generateUniqueDuplicateSku(
  tx: Prisma.TransactionClient,
  shopId: string,
  sourceSku: string | null | undefined
): Promise<string | null> {
  const norm = normalizeSku(sourceSku);
  if (!norm) return null;

  for (let idx = 1; idx <= 20; idx += 1) {
    const suffix = idx === 1 ? "-COPY" : `-COPY-${idx}`;
    const maxBaseLen = Math.max(2, 64 - suffix.length);
    const candidate = `${norm.slice(0, maxBaseLen)}${suffix}`;
    if (!SKU_FORMAT_REGEX.test(candidate)) continue;
    const dup = await tx.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM public.products WHERE shop_id = $1::uuid AND lower(btrim(sku)) = lower($2) LIMIT 1`,
      shopId,
      candidate
    );
    if (dup.length === 0) return candidate;
  }

  const randSuffix = `-C${randomUUID().slice(0, 6).toUpperCase()}`;
  const fallback = `${norm.slice(0, 64 - randSuffix.length)}${randSuffix}`;
  return SKU_FORMAT_REGEX.test(fallback) ? fallback : null;
}

export interface SerializedProductVariant {
  id: string;
  productId: string;
  sku: string | null;
  title: string;
  optionName: string | null;
  optionValue: string;
  priceInr: number | null;
  compareAtPrice: number | null;
  grossWeight: number | null;
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
  inStock?: boolean;
}

/**
 * Serializes Prisma Product entity into a plain JSON object safe for
 * Next.js Server Action boundary transmission.
 */
export interface SerializedProduct {
  id: string;
  shopId: string;
  categoryId: string | null;
  title: string;
  slug: string | null;
  description: string | null;
  sku: string | null;
  grossWeight: number | null;
  netWeight: number | null;
  status: string;
  availabilityStatus: string;
  stockMode: string;
  trackInventory: boolean;
  fulfilmentOptions?: ProductFulfilmentOption;
  deliveryLeadDays?: number | null;
  maxDeliveryRadiusKm?: number | null;
  purchaseMode?: ProductPurchaseMode | null;
  customisationAvailable?: boolean | null;
  materialType?: ProductMaterialType | null;
  compareAtPrice?: number | null;
  fixedPriceInr?: number | null;
  sameDayEligible?: boolean;
  prepTimeMinutes?: number | null;
  isFeatured?: boolean;
  featuredRank?: number | null;
  styleTags?: string[];
  occasionTags?: string[];
  variants?: SerializedProductVariant[];
  inStock?: boolean;
  hasInventoryRecord?: boolean;
  publishedAt?: string | null;
  inactiveAt?: string | null;
  archivedAt?: string | null;
  submittedForReviewAt?: string | null;
  rejectedAt?: string | null;
  statusReason?: string | null;
  updatedBy?: string | null;
  attributes: Record<string, unknown>;
  pricing: Record<string, unknown>;
  metadata: Record<string, unknown>;
  pricingSummary?: PublicPriceSummaryDTO | null;
  sellerPricing?: SellerPricingProfileDTO | null;
  inventorySummary?: ProductInventorySummaryDTO | null;
  taxonomy?: ProductTaxonomyDTO;
  typedAttributes?: SerializedProductAttributeValue[];
  legacyIncompatibleAttributes?: SerializedProductAttributeValue[];
  pricingOverlapHints?: PricingOverlapHint[];
  createdAt: string;
  updatedAt: string;
  category?: {
    id: string;
    name: string;
    slug: string;
    parentId?: string | null;
    taxonomyLevel?: TaxonomyLevel;
  } | null;
  images?: SerializedProductImage[];
  shop?: {
    id: string;
    slug: string;
    displayName: string;
    verificationStatus: string;
    locality?: string | null;
    address?: string | null;
    contactPhone?: string | null;
    contactEmail?: string | null;
    deliveryEnabled?: boolean;
    sameDayConfigured?: boolean;
  };
}

export interface SerializedProductImage {
  id: string;
  productId: string;
  storagePath: string;
  altText: string | null;
  sortOrder: number;
  isPrimary: boolean;
  createdAt: string;
}

export interface SerializedProductVideo {
  id: string;
  title: string;
  storagePath: string;
  mimeType: string;
  createdAt: string;
}

export interface SerializedCategory {
  id: string;
  name: string;
  slug: string;
  parentId?: string | null;
  taxonomyLevel?: TaxonomyLevel;
  description?: string | null;
  imageUrl?: string | null;
  sortOrder: number;
  productCount: number;
  isActive?: boolean;
}

type PublicPricingProfileSubset = Pick<
  ProductPricingProfile,
  | "pricingMode"
  | "metalType"
  | "purityCode"
  | "metalFinishNote"
  | "netMetalWeight"
  | "manualSellingPrice"
  | "otherChargesLabel"
  | "currency"
  | "updatedAt"
>;

type AttributeValueRowWithDef = Prisma.ProductAttributeValueGetPayload<{
  include: {
    attribute: {
      include: {
        options: true;
      };
    };
  };
}>;

type InventoryRowWithBranch = ProductInventory & {
  branch?: { id: string; name: string; status: string } | null;
};

type ProductWithRelations = Product & {
  images?: ProductImage[];
  variants?: Array<{
    id: string;
    productId: string;
    sku: string | null;
    title: string;
    optionName: string | null;
    optionValue: string;
    priceInr: Prisma.Decimal | null;
    compareAtPrice: Prisma.Decimal | null;
    grossWeight: Prisma.Decimal | null;
    isDefault: boolean;
    isActive: boolean;
    sortOrder: number;
  }>;
  category?: {
    id: string;
    name: string;
    slug: string;
    parentId?: string | null;
    taxonomyLevel?: string;
  } | null;
  attributeValues?: AttributeValueRowWithDef[];
  priceSnapshots?: ProductPriceSnapshot[];
  pricingProfile?: ProductPricingProfile | PublicPricingProfileSubset | null;
  inventoryItems?: Array<
    InventoryRowWithBranch | { quantityOnHand: number; quantityReserved: number }
  >;
  shop?: {
    id: string;
    slug: string;
    displayName: string;
    verificationStatus: string;
    locality?: string | null;
    address?: string | null;
    contactPhone?: string | null;
    contactEmail?: string | null;
    deliveryEnabled?: boolean;
    deliverySettings?: { isEnabled: boolean; rateType: string } | null;
  };
};

const PRODUCT_ATTRIBUTE_VALUES_INCLUDE = {
  include: {
    attribute: {
      include: {
        options: {
          orderBy: [{ sortOrder: "asc" as const }, { label: "asc" as const }],
        },
      },
    },
  },
} satisfies Prisma.Product$attributeValuesArgs;

const PUBLIC_PRICING_PROFILE_SELECT = {
  pricingMode: true,
  metalType: true,
  purityCode: true,
  metalFinishNote: true,
  netMetalWeight: true,
  manualSellingPrice: true,
  otherChargesLabel: true,
  currency: true,
  updatedAt: true,
} as const;

function serializeProduct(
  product: ProductWithRelations,
  options: {
    includeSellerPricing?: boolean;
    taxonomyContext?: TaxonomyCatalogContext;
    publicOnly?: boolean;
    inventoryPolicy?: CatalogueInventoryPolicyConfig;
  } = {}
): SerializedProduct {
  const pricingSummary =
    product.priceSnapshots || product.pricingProfile
      ? extractPublicPriceSummary({
          priceSnapshots: product.priceSnapshots,
          pricingProfile: product.pricingProfile,
        })
      : null;

  const fullProfile =
    options.includeSellerPricing &&
    product.pricingProfile &&
    "id" in product.pricingProfile
      ? serializeSellerPricingProfile(
          product.pricingProfile as ProductPricingProfile,
          product.priceSnapshots?.[0] ?? null
        )
      : undefined;

  const taxonomyExtra = options.taxonomyContext
    ? serializeProductTaxonomyData(
        {
          categoryId: product.categoryId,
          netWeight: product.netWeight,
          grossWeight: product.grossWeight,
          attributeValues: product.attributeValues,
          pricingProfile:
            product.pricingProfile && "metalType" in product.pricingProfile
              ? {
                  metalType: product.pricingProfile.metalType,
                  purityCode: product.pricingProfile.purityCode,
                  metalFinishNote: product.pricingProfile.metalFinishNote,
                  netMetalWeight: product.pricingProfile.netMetalWeight,
                }
              : null,
        },
        options.taxonomyContext,
        {
          publicOnly: options.publicOnly ?? false,
          includePricingOverlapHints: !options.publicOnly,
        }
      )
    : undefined;

  let inventorySummary: ProductInventorySummaryDTO | null | undefined;
  if (!options.publicOnly && options.inventoryPolicy) {
    const items = (product.inventoryItems ?? [])
      .filter((row): row is InventoryRowWithBranch => "id" in row)
      .map((row) => serializeInventoryItem(row, options.inventoryPolicy!));
    inventorySummary = computeInventorySummary(
      {
        trackInventory: product.trackInventory,
        stockMode: product.stockMode,
        availabilityStatus: product.availabilityStatus,
      },
      items,
      options.inventoryPolicy
    );
  }

  const rawMeta = (product.metadata as Record<string, unknown> | null) ?? {};
  const explicitPurchaseMode = normalizePurchaseMode(
    product.purchaseMode ?? rawMeta.purchaseMode
  );
  const customisationAvailable =
    typeof product.customisable === "boolean"
      ? product.customisable
      : typeof rawMeta.customisationAvailable === "boolean"
        ? rawMeta.customisationAvailable
        : null;
  const materialType =
    normalizeProductMaterial(product.materialType) ??
    normalizeProductMaterial(product.pricingProfile?.metalType) ??
    normalizeProductMaterial((product.attributes as Record<string, unknown> | null)?.metalType);
  const styleTags = Array.isArray(product.styleTags)
    ? (product.styleTags as unknown[]).filter((t): t is string => typeof t === "string")
    : [];
  const occasionTags = Array.isArray(product.occasionTags)
    ? (product.occasionTags as unknown[]).filter((t): t is string => typeof t === "string")
    : [];
  const hasInventoryRows = Array.isArray(product.inventoryItems);
  const hasInventoryRecord = hasInventoryRows ? product.inventoryItems!.length > 0 : undefined;
  const inStock = hasInventoryRows
    ? product.inventoryItems!.some((row) => row.quantityOnHand - row.quantityReserved > 0)
    : undefined;

  const shopDeliveryConfigured = product.shop
    ? Boolean(
        product.shop.deliveryEnabled &&
          (!("deliverySettings" in product.shop) ||
            !product.shop.deliverySettings ||
            (product.shop.deliverySettings.isEnabled &&
              product.shop.deliverySettings.rateType !== "unconfigured" &&
              product.shop.deliverySettings.rateType !== "pending_quotation"))
      )
    : undefined;

  return {
    id: product.id,
    shopId: product.shopId,
    categoryId: product.categoryId,
    title: product.title,
    slug: product.slug,
    description: product.description,
    sku: product.sku,
    grossWeight: product.grossWeight ? Number(product.grossWeight) : null,
    netWeight: product.netWeight ? Number(product.netWeight) : null,
    status: product.status,
    availabilityStatus: product.availabilityStatus,
    stockMode: product.stockMode,
    trackInventory: options.publicOnly ? product.stockMode === "standard" : product.trackInventory,
    fulfilmentOptions: normalizeFulfilmentOption(product.fulfilmentOptions),
    deliveryLeadDays: product.deliveryLeadDays ?? null,
    ...(options.publicOnly ? {} : { maxDeliveryRadiusKm: product.maxDeliveryRadiusKm ?? null }),
    purchaseMode: explicitPurchaseMode,
    customisationAvailable,
    materialType,
    compareAtPrice: product.compareAtPrice ? Number(product.compareAtPrice) : null,
    fixedPriceInr: product.fixedPriceInr ? Number(product.fixedPriceInr) : null,
    sameDayEligible: Boolean(product.sameDayEligible),
    prepTimeMinutes: product.prepTimeMinutes ?? null,
    isFeatured: Boolean(product.isFeatured),
    featuredRank: product.featuredRank ?? null,
    styleTags,
    occasionTags,
    variants: (product.variants ?? [])
      .filter((v) => v.isActive)
      .map((v) => ({
        id: v.id,
        productId: v.productId,
        sku: v.sku,
        title: v.title,
        optionName: v.optionName,
        optionValue: v.optionValue,
        priceInr: v.priceInr ? Number(v.priceInr) : null,
        compareAtPrice: v.compareAtPrice ? Number(v.compareAtPrice) : null,
        grossWeight: v.grossWeight ? Number(v.grossWeight) : null,
        isDefault: v.isDefault,
        isActive: v.isActive,
        sortOrder: v.sortOrder,
      })),
    ...(inStock !== undefined ? { inStock } : {}),
    ...(hasInventoryRecord !== undefined ? { hasInventoryRecord } : {}),
    ...(options.publicOnly
      ? {}
      : {
          publishedAt: product.publishedAt?.toISOString() ?? null,
          inactiveAt: product.inactiveAt?.toISOString() ?? null,
          archivedAt: product.archivedAt?.toISOString() ?? null,
          submittedForReviewAt: product.submittedForReviewAt?.toISOString() ?? null,
          rejectedAt: product.rejectedAt?.toISOString() ?? null,
          statusReason: product.statusReason ?? null,
          updatedBy: product.updatedBy ?? null,
          ...(inventorySummary !== undefined ? { inventorySummary } : {}),
        }),
    attributes: (product.attributes as Record<string, unknown>) ?? {},
    pricing: options.publicOnly ? {} : ((product.pricing as Record<string, unknown>) ?? {}),
    metadata: options.publicOnly ? {} : rawMeta,
    pricingSummary,
    ...(fullProfile !== undefined ? { sellerPricing: fullProfile } : {}),
    ...(taxonomyExtra
      ? {
          taxonomy: taxonomyExtra.taxonomy,
          typedAttributes: taxonomyExtra.typedAttributes,
          ...(options.publicOnly
            ? {}
            : {
                legacyIncompatibleAttributes: taxonomyExtra.legacyIncompatibleAttributes,
              }),
          ...(taxonomyExtra.pricingOverlapHints !== undefined
            ? { pricingOverlapHints: taxonomyExtra.pricingOverlapHints }
            : {}),
        }
      : {}),
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
    category: product.category
      ? {
          id: product.category.id,
          name: product.category.name,
          slug: product.category.slug,
          ...(product.category.parentId !== undefined
            ? { parentId: product.category.parentId }
            : {}),
          ...(product.category.taxonomyLevel
            ? { taxonomyLevel: product.category.taxonomyLevel as TaxonomyLevel }
            : {}),
        }
      : null,
    images: product.images?.map((img) => ({
      id: img.id,
      productId: img.productId,
      storagePath: img.storagePath,
      altText: img.altText,
      sortOrder: img.sortOrder,
      isPrimary: img.isPrimary,
      createdAt: img.createdAt.toISOString(),
    })),
    shop: product.shop
      ? {
          id: product.shop.id,
          slug: product.shop.slug,
          displayName: product.shop.displayName,
          verificationStatus: product.shop.verificationStatus,
          locality: product.shop.locality,
          address: product.shop.address,
          contactPhone: product.shop.contactPhone,
          contactEmail: product.shop.contactEmail,
          deliveryEnabled: shopDeliveryConfigured,
        }
      : undefined,
  };
}

function generateSafeSlug(title: string): string {
  const base = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const suffix = Math.random().toString(36).substring(2, 7);
  return `${base || "jewel"}-${suffix}`;
}

async function ensurePrivateMediaBucket(): Promise<void> {
  const supabaseAdmin = createAdminClient();
  const { data: existing, error: getErr } = await supabaseAdmin.storage.getBucket(PRODUCT_MEDIA_BUCKET);
  if (!getErr && existing) {
    return;
  }
  const { error: createErr } = await supabaseAdmin.storage.createBucket(PRODUCT_MEDIA_BUCKET, {
    public: false,
    fileSizeLimit: MAX_MEDIA_BYTES,
    allowedMimeTypes: Object.keys(ALLOWED_IMAGE_MIME),
  });
  if (createErr && !/already exists/i.test(createErr.message)) {
    throw new AppError("Could not initialize private media storage bucket.", "STORAGE_ERROR", 500);
  }
}

/**
 * Lists active categories with live rolled-up counts (node + descendants) of active products in active showrooms.
 */
export async function listPublicCategoriesAction(): Promise<ActionResponse<SerializedCategory[]>> {
  try {
    const { flatWithCounts } = await loadPublicTaxonomyTreeWithCounts(db);

    return successResponse(
      flatWithCounts.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        parentId: c.parentId,
        taxonomyLevel: c.taxonomyLevel,
        description: c.description,
        imageUrl: c.imageUrl,
        sortOrder: c.sortOrder,
        productCount: c.productCount ?? 0,
        isActive: c.isActive,
      }))
    );
  } catch (error) {
    logger.error("Failed to list categories", error);
    return errorResponse("QUERY_FAILED", "Failed to load jewellery categories.");
  }
}

/**
 * Returns granular showroom catalogue/inventory/pricing capabilities for the signed-in member.
 */
export async function getShopCatalogueCapabilitiesAction(
  shopId: string
): Promise<ActionResponse<ShopCatalogueCapabilities>> {
  try {
    const session = await assertShopMember(shopId);
    const caps = await computeShopCatalogueCapabilities(session, shopId);
    return successResponse(caps);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Creates a new jewellery catalogue item within the authorized showroom boundary.
 */
export async function createProductAction(
  shopId: string,
  input: unknown
): Promise<ActionResponse<SerializedProduct>> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.create");
    const actorRole = resolveActorRole(session, shopId);
    await assertCanCreateProduct(shopId);

    const rawInputObj =
      input && typeof input === "object" && !Array.isArray(input)
        ? (input as Record<string, unknown>)
        : {};

    const parseResult = productCreateSchema.safeParse(input);
    if (!parseResult.success) {
      const issues = parseResult.error.issues.map((i) => ({
        field: i.path.join("."),
        code: "INVALID_FIELD",
        message: i.message,
      }));
      throw new ValidationError("Product data validation failed.", issues);
    }

    const {
      title,
      description,
      categoryId,
      sku,
      grossWeight,
      netWeight,
      status,
      availabilityStatus: parsedAvailability,
      stockMode: parsedStockMode,
      trackInventory: parsedTrackInventory,
      fulfilmentOptions,
      deliveryLeadDays,
      maxDeliveryRadiusKm,
      purchaseMode,
      customisationAvailable,
      materialType,
      compareAtPrice,
      fixedPriceInr,
      sameDayEligible,
      prepTimeMinutes,
      styleTags,
      occasionTags,
      lowStockThreshold,
      variants,
      initialStockQuantity,
      statusReason,
      attributes,
      attributeValues,
      pricing,
      metadata,
    } = parseResult.data;

    if (status === "rejected") {
      throw new ValidationError("Sellers cannot create products directly in 'rejected' state.", [
        { field: "status", code: "INVALID_LIFECYCLE_STATE", message: "Rejected status is admin-only." },
      ]);
    }

    const skuValidation = validateNormalizedSku(sku);
    if (!skuValidation.ok) {
      throw new ValidationError(skuValidation.error || "Invalid SKU format.", [
        { field: "sku", code: "INVALID_SKU_FORMAT", message: skuValidation.error || "Invalid SKU." },
      ]);
    }

    const weightCheck = validatePhysicalWeights(grossWeight, netWeight);
    if (!weightCheck.valid) {
      throw new ValidationError(weightCheck.message || "Net weight cannot exceed gross weight.", [
        {
          field: "netWeight",
          code: "INVALID_WEIGHT_RELATION",
          message: weightCheck.message || "Net weight cannot exceed gross weight.",
        },
      ]);
    }

    const modeTracking = resolveStockModeAndTracking({
      stockMode: rawInputObj.stockMode !== undefined ? parsedStockMode : undefined,
      trackInventory: rawInputObj.trackInventory !== undefined ? parsedTrackInventory : undefined,
      availabilityStatus: parsedAvailability,
    });

    let effectiveAvailability = parsedAvailability;
    if (rawInputObj.stockMode !== undefined && rawInputObj.availabilityStatus === undefined) {
      if (modeTracking.stockMode === "made_to_order") effectiveAvailability = "made_to_order";
      else if (modeTracking.stockMode === "custom_order") effectiveAvailability = "custom_order";
      else if (modeTracking.stockMode === "on_enquiry") effectiveAvailability = "on_enquiry";
    }

    const [policy, taxonomyCtx, shopRecord] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
      db.shop.findUnique({
        where: { id: shopId },
        select: { verificationStatus: true, sellingStatus: true },
      }),
    ]);

    if (!shopRecord) {
      throw new NotFoundError("Showroom");
    }

    let categoryActive = true;
    let categoryHasInactiveAncestor = false;
    if (categoryId) {
      const targetCat = taxonomyCtx.nodeMap.get(categoryId);
      if (!targetCat) {
        throw new ValidationError("Selected jewellery category does not exist.", [
          { field: "categoryId", code: "NOT_FOUND", message: "Category not found." },
        ]);
      }
      const taxPath = resolveProductTaxonomy(categoryId, taxonomyCtx.nodeMap);
      categoryActive = targetCat.isActive;
      categoryHasInactiveAncestor = taxPath.hasInactiveNode;
      if (!targetCat.isActive || taxPath.hasInactiveNode) {
        throw new ValidationError(
          "Selected jewellery category (or a parent category) is inactive and cannot be assigned to a new listing.",
          [{ field: "categoryId", code: "INACTIVE_CATEGORY", message: "Category is inactive." }]
        );
      }
    }

    if (status === "active") {
      if (policy.requireModerationBeforePublish) {
        throw new ValidationError(
          "Platform policy requires moderation review before publishing. Create this listing as 'draft' or 'pending_review'.",
          [{ field: "status", code: "MODERATION_REQUIRED", message: "Moderation review is required before publication." }]
        );
      }

      const pubGate = validateProductForPublication(
        {
          title,
          categoryId,
          grossWeight,
          netWeight,
          imageCount: 0,
          shop: shopRecord,
          categoryIsActive: categoryActive,
          categoryHasInactiveAncestor,
        },
        policy
      );
      if (!pubGate.valid) {
        throw new ValidationError(
          pubGate.issues[0]?.message || "Product does not satisfy publication policy requirements.",
          pubGate.issues
        );
      }
    }

    const effectiveAttributes = resolveEffectiveAttributesForNode(
      categoryId ?? null,
      taxonomyCtx.nodeMap,
      taxonomyCtx.bindings,
      taxonomyCtx.defMap,
      { includeInactiveDefinitions: true }
    );

    const attrValidation = validateProductAttributes({
      categoryId: categoryId ?? null,
      effectiveAttributes,
      allDefinitions: taxonomyCtx.definitions,
      existingValues: [],
      submittedAttributeValues: attributeValues,
      legacyAttributesBag: attributes,
      enforceRequired: Boolean(categoryId),
      tolerantOfUnchangedInactive: false,
    });

    if (!attrValidation.valid) {
      throw new ValidationError(
        attrValidation.issues[0]?.message || "Product attribute validation failed.",
        attrValidation.issues
      );
    }

    const slug = generateSafeSlug(title);
    const lifecycleTimestamps = buildLifecycleTimestampUpdate({
      nextStatus: status,
      previousStatus: "draft",
      actorId: session.user.id,
      reason: statusReason ?? null,
    });

    const mergedMetadata: Record<string, unknown> = { ...(metadata ?? {}) };
    if (purchaseMode !== undefined) {
      if (purchaseMode === null) {
        delete mergedMetadata.purchaseMode;
      } else {
        mergedMetadata.purchaseMode = purchaseMode;
      }
    }
    if (customisationAvailable !== undefined) {
      if (customisationAvailable === null) {
        delete mergedMetadata.customisationAvailable;
      } else {
        mergedMetadata.customisationAvailable = customisationAvailable;
      }
    }

    const resolvedMaterialType = normalizeProductMaterial(
      materialType ??
        (typeof attributes?.metalType === "string" ? attributes.metalType : null) ??
        null
    );

    if (
      compareAtPrice !== undefined &&
      compareAtPrice !== null &&
      fixedPriceInr !== undefined &&
      fixedPriceInr !== null &&
      compareAtPrice <= fixedPriceInr
    ) {
      throw new ValidationError(
        "Compare-at price must be greater than selling price.",
        [
          {
            field: "compareAtPrice",
            code: "INVALID_COMPARE_AT_PRICE",
            message: "Compare-at price must exceed fixed selling price.",
          },
        ]
      );
    }

    const effectiveAvailFinal =
      modeTracking.trackInventory && initialStockQuantity === 0
        ? "out_of_stock"
        : effectiveAvailability;

    const product = await db.$transaction(async (tx) => {
      await assertUniqueNormalizedSku(tx, shopId, skuValidation.normalized);

      const created = await tx.product.create({
        data: {
          shopId,
          title,
          slug,
          description: description ?? null,
          categoryId: categoryId ?? null,
          sku: skuValidation.normalized,
          grossWeight:
            grossWeight !== undefined && grossWeight !== null
              ? new Prisma.Decimal(grossWeight)
              : null,
          netWeight:
            netWeight !== undefined && netWeight !== null ? new Prisma.Decimal(netWeight) : null,
          status,
          availabilityStatus: effectiveAvailFinal,
          stockMode: modeTracking.stockMode,
          trackInventory: modeTracking.trackInventory,
          fulfilmentOptions,
          deliveryLeadDays: deliveryLeadDays ?? null,
          maxDeliveryRadiusKm: maxDeliveryRadiusKm ?? null,
          materialType: resolvedMaterialType,
          purchaseMode: purchaseMode ?? null,
          compareAtPrice:
            compareAtPrice !== undefined && compareAtPrice !== null
              ? new Prisma.Decimal(compareAtPrice.toFixed(2))
              : null,
          fixedPriceInr:
            fixedPriceInr !== undefined && fixedPriceInr !== null
              ? new Prisma.Decimal(fixedPriceInr.toFixed(2))
              : null,
          sameDayEligible: Boolean(sameDayEligible),
          prepTimeMinutes: prepTimeMinutes ?? null,
          customisable: Boolean(customisationAvailable),
          styleTags: (styleTags ?? []) as Prisma.InputJsonValue,
          occasionTags: (occasionTags ?? []) as Prisma.InputJsonValue,
          publishedAt: lifecycleTimestamps.publishedAt,
          inactiveAt: lifecycleTimestamps.inactiveAt,
          archivedAt: lifecycleTimestamps.archivedAt,
          submittedForReviewAt: lifecycleTimestamps.submittedForReviewAt,
          rejectedAt: lifecycleTimestamps.rejectedAt,
          statusReason: lifecycleTimestamps.statusReason,
          updatedBy: session.user.id,
          attributes: attrValidation.derivedLegacyJson as Prisma.InputJsonValue,
          pricing: pricing as Prisma.InputJsonValue,
          metadata: mergedMetadata as Prisma.InputJsonValue,
        },
        select: { id: true },
      });

      await persistValidatedAttributeValues(tx, created.id, attrValidation);

      if (
        fixedPriceInr !== undefined &&
        fixedPriceInr !== null &&
        fixedPriceInr > 0 &&
        purchaseMode !== "quote_only"
      ) {
        await syncManualFixedPriceForProduct(tx, {
          productId: created.id,
          shopId,
          actorId: session.user.id,
          fixedPriceInr,
          materialType: resolvedMaterialType,
        });
      }

      const primaryBranch = await tx.shopBranch.findFirst({
        where: { shopId, status: "active" },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        select: { id: true },
      });

      const resolvedThreshold =
        lowStockThreshold !== undefined && lowStockThreshold !== null
          ? lowStockThreshold
          : policy.lowStockThresholdDefault;

      if (variants && variants.length > 0) {
        await replaceProductVariants(tx, {
          productId: created.id,
          shopId,
          actorId: session.user.id,
          variants,
          defaultLowStockThreshold: resolvedThreshold,
          branchId: primaryBranch?.id ?? null,
        });
      }

      if (
        modeTracking.trackInventory &&
        initialStockQuantity !== undefined &&
        initialStockQuantity !== null
      ) {
        const inv = await tx.productInventory.create({
          data: {
            shopId,
            productId: created.id,
            branchId: primaryBranch?.id ?? null,
            quantityOnHand: initialStockQuantity,
            quantityReserved: 0,
            lowStockThreshold: resolvedThreshold,
          },
        });
        if (initialStockQuantity > 0) {
          await tx.inventoryMovement.create({
            data: {
              shopId,
              productId: created.id,
              inventoryItemId: inv.id,
              branchId: primaryBranch?.id ?? null,
              movementType: "initial_seed",
              quantityDelta: initialStockQuantity,
              reservedDelta: 0,
              beforeOnHand: 0,
              afterOnHand: initialStockQuantity,
              beforeReserved: 0,
              afterReserved: 0,
              reason: "Opening stock entered during listing creation",
              referenceCode: skuValidation.normalized || undefined,
              actorId: session.user.id,
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole,
          action: "product.create",
          entityType: "product",
          entityId: created.id,
          shopId,
          reason: `Created catalogue item '${title}' (${status})`,
          afterState: {
            title,
            sku: skuValidation.normalized,
            status,
            stockMode: modeTracking.stockMode,
          },
        },
      });

      return tx.product.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          category: { select: { id: true, name: true, slug: true, parentId: true, taxonomyLevel: true } },
          images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }] },
          variants: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
          attributeValues: PRODUCT_ATTRIBUTE_VALUES_INCLUDE,
          pricingProfile: true,
          priceSnapshots: { where: { isCurrent: true }, take: 1 },
          inventoryItems: { include: { branch: { select: { id: true, name: true, status: true } } } },
        },
      });
    });

    logger.info("Product created successfully", {
      productId: product.id,
      shopId,
      userId: session.user.id,
    });

    return successResponse(
      serializeProduct(product, {
        taxonomyContext: taxonomyCtx,
        inventoryPolicy: policy,
      })
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    logger.error("Failed to create product", mapped, { shopId });
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Updates an existing catalogue item within the authorized showroom boundary.
 * Enforces atomic tenant scoping, normalized SKU uniqueness, physical net<=gross checks,
 * lifecycle transition matrix, configurable publication gates, and typed attributes.
 */
export async function updateProductAction(
  shopId: string,
  productId: string,
  input: unknown
): Promise<ActionResponse<SerializedProduct>> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.update");
    const actorRole = resolveActorRole(session, shopId);

    if (!productId || !UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const rawInputObj =
      input && typeof input === "object" && !Array.isArray(input)
        ? (input as Record<string, unknown>)
        : {};

    const parseResult = productUpdateSchema.safeParse(input);
    if (!parseResult.success) {
      const issues = parseResult.error.issues.map((i) => ({
        field: i.path.join("."),
        code: "INVALID_FIELD",
        message: i.message,
      }));
      throw new ValidationError("Product update validation failed.", issues);
    }

    const data = parseResult.data;

    let normalizedSkuUpdate: string | null | undefined = undefined;
    if (data.sku !== undefined) {
      const skuCheck = validateNormalizedSku(data.sku);
      if (!skuCheck.ok) {
        throw new ValidationError(skuCheck.error || "Invalid SKU format.", [
          { field: "sku", code: "INVALID_SKU_FORMAT", message: skuCheck.error || "Invalid SKU." },
        ]);
      }
      normalizedSkuUpdate = skuCheck.normalized;
    }

    const [policy, taxonomyCtx] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
    ]);

    const existingPrecheck = await db.product.findFirst({
      where: { id: productId, shopId },
      select: { id: true, status: true },
    });
    if (!existingPrecheck) {
      throw new NotFoundError(`Product (${productId}) in authorized showroom`);
    }

    if (data.status === "archived" && existingPrecheck.status !== "archived") {
      await assertOperationPermission(shopId, "catalogue.archive");
    }

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.product.findFirst({
        where: { id: productId, shopId },
        include: {
          shop: { select: { verificationStatus: true, sellingStatus: true } },
          _count: { select: { images: true } },
        },
      });

      if (!existing) {
        throw new NotFoundError(`Product (${productId}) in authorized showroom`);
      }

      if (normalizedSkuUpdate !== undefined) {
        await assertUniqueNormalizedSku(tx, shopId, normalizedSkuUpdate, productId);
      }

      const effectiveTitle = data.title !== undefined ? data.title : existing.title;
      const effectiveGrossWeight =
        data.grossWeight !== undefined
          ? data.grossWeight
          : existing.grossWeight !== null
            ? Number(existing.grossWeight)
            : null;
      const effectiveNetWeight =
        data.netWeight !== undefined
          ? data.netWeight
          : existing.netWeight !== null
            ? Number(existing.netWeight)
            : null;

      const weightCheck = validatePhysicalWeights(effectiveGrossWeight, effectiveNetWeight);
      if (!weightCheck.valid) {
        throw new ValidationError(weightCheck.message || "Net weight cannot exceed gross weight.", [
          {
            field: "netWeight",
            code: "INVALID_WEIGHT_RELATION",
            message: weightCheck.message || "Net weight cannot exceed gross weight.",
          },
        ]);
      }

      const nextCategoryId =
        data.categoryId !== undefined ? data.categoryId ?? null : existing.categoryId;
      const categoryChanged =
        data.categoryId !== undefined && nextCategoryId !== existing.categoryId;

      let categoryIsActive = true;
      let categoryHasInactiveAncestor = false;
      if (nextCategoryId) {
        const targetCat = taxonomyCtx.nodeMap.get(nextCategoryId);
        if (!targetCat) {
          throw new ValidationError("Selected jewellery category does not exist.", [
            { field: "categoryId", code: "NOT_FOUND", message: "Category not found." },
          ]);
        }
        const taxPath = resolveProductTaxonomy(nextCategoryId, taxonomyCtx.nodeMap);
        categoryIsActive = targetCat.isActive;
        categoryHasInactiveAncestor = taxPath.hasInactiveNode;
        if (categoryChanged && (!targetCat.isActive || taxPath.hasInactiveNode)) {
          throw new ValidationError(
            "Selected jewellery category (or a parent category) is inactive and cannot be newly assigned.",
            [{ field: "categoryId", code: "INACTIVE_CATEGORY", message: "Category is inactive." }]
          );
        }
      }

      const statusChanging = data.status !== undefined && data.status !== existing.status;
      if (statusChanging && data.status) {
        const transitionCheck = canSellerTransitionStatus(
          existing.status as ProductStatus,
          data.status,
          policy
        );
        if (!transitionCheck.allowed) {
          throw new ConflictError(
            transitionCheck.reason || "Lifecycle status transition is not permitted.",
            [
              {
                field: "status",
                code: "INVALID_LIFECYCLE_TRANSITION",
                message: transitionCheck.reason || "Transition not permitted.",
              },
            ]
          );
        }

        if (data.status === "active") {
          const pubGate = validateProductForPublication(
            {
              title: effectiveTitle,
              categoryId: nextCategoryId,
              grossWeight: effectiveGrossWeight,
              netWeight: effectiveNetWeight,
              imageCount: existing._count.images,
              shop: existing.shop,
              categoryIsActive,
              categoryHasInactiveAncestor,
            },
            policy,
            { allowExistingInactiveCategory: !categoryChanged }
          );
          if (!pubGate.valid) {
            throw new ValidationError(
              pubGate.issues[0]?.message || "Product failed publication gate requirements.",
              pubGate.issues
            );
          }
        }
      }

      const updateData: Prisma.ProductUpdateInput = {
        updater: { connect: { id: session.user.id } },
      };

      if (data.title !== undefined) updateData.title = data.title;
      if (data.description !== undefined) updateData.description = data.description ?? null;
      if (data.categoryId !== undefined) {
        updateData.category = data.categoryId
          ? { connect: { id: data.categoryId } }
          : { disconnect: true };
      }
      if (normalizedSkuUpdate !== undefined) updateData.sku = normalizedSkuUpdate;
      if (data.grossWeight !== undefined) {
        updateData.grossWeight =
          data.grossWeight !== null ? new Prisma.Decimal(data.grossWeight) : null;
      }
      if (data.netWeight !== undefined) {
        updateData.netWeight = data.netWeight !== null ? new Prisma.Decimal(data.netWeight) : null;
      }
      if (data.availabilityStatus !== undefined) {
        updateData.availabilityStatus = data.availabilityStatus;
      }
      if (data.fulfilmentOptions !== undefined) {
        updateData.fulfilmentOptions = data.fulfilmentOptions;
      }
      if (data.deliveryLeadDays !== undefined) {
        updateData.deliveryLeadDays = data.deliveryLeadDays ?? null;
      }
      if (data.maxDeliveryRadiusKm !== undefined) {
        updateData.maxDeliveryRadiusKm = data.maxDeliveryRadiusKm ?? null;
      }
      if (rawInputObj.stockMode !== undefined || rawInputObj.trackInventory !== undefined) {
        const resolvedMode = resolveStockModeAndTracking({
          stockMode:
            rawInputObj.stockMode !== undefined
              ? data.stockMode
              : (existing.stockMode as "standard" | "made_to_order" | "custom_order" | "on_enquiry" | "unquantified"),
          trackInventory:
            rawInputObj.trackInventory !== undefined ? data.trackInventory : existing.trackInventory,
          availabilityStatus: data.availabilityStatus,
        });
        updateData.stockMode = resolvedMode.stockMode;
        updateData.trackInventory = resolvedMode.trackInventory;
        if (rawInputObj.stockMode !== undefined && rawInputObj.availabilityStatus === undefined) {
          if (resolvedMode.stockMode === "made_to_order") updateData.availabilityStatus = "made_to_order";
          else if (resolvedMode.stockMode === "custom_order") updateData.availabilityStatus = "custom_order";
          else if (resolvedMode.stockMode === "on_enquiry") updateData.availabilityStatus = "on_enquiry";
        }
      }

      if (statusChanging && data.status) {
        const ts = buildLifecycleTimestampUpdate({
          nextStatus: data.status,
          previousStatus: existing.status as ProductStatus,
          actorId: session.user.id,
          reason: data.statusReason ?? null,
          existing: {
            publishedAt: existing.publishedAt,
            inactiveAt: existing.inactiveAt,
            archivedAt: existing.archivedAt,
            submittedForReviewAt: existing.submittedForReviewAt,
            rejectedAt: existing.rejectedAt,
            statusReason: existing.statusReason,
          },
        });
        updateData.status = data.status;
        updateData.publishedAt = ts.publishedAt;
        updateData.inactiveAt = ts.inactiveAt;
        updateData.archivedAt = ts.archivedAt;
        updateData.submittedForReviewAt = ts.submittedForReviewAt;
        updateData.rejectedAt = ts.rejectedAt;
        updateData.statusReason = ts.statusReason;
      } else if (data.statusReason !== undefined) {
        updateData.statusReason = data.statusReason ?? null;
      }

      if (data.pricing !== undefined) updateData.pricing = data.pricing as Prisma.InputJsonValue;
      if (data.materialType !== undefined) {
        updateData.materialType = data.materialType ? normalizeProductMaterial(data.materialType) : null;
      }
      if (data.purchaseMode !== undefined) {
        updateData.purchaseMode = data.purchaseMode ?? null;
      }
      if (data.customisationAvailable !== undefined) {
        updateData.customisable = Boolean(data.customisationAvailable);
      }
      if (data.compareAtPrice !== undefined) {
        updateData.compareAtPrice =
          data.compareAtPrice !== null
            ? new Prisma.Decimal(Number(data.compareAtPrice).toFixed(2))
            : null;
      }
      if (data.fixedPriceInr !== undefined) {
        updateData.fixedPriceInr =
          data.fixedPriceInr !== null
            ? new Prisma.Decimal(Number(data.fixedPriceInr).toFixed(2))
            : null;
      }
      if (data.sameDayEligible !== undefined) {
        updateData.sameDayEligible = data.sameDayEligible;
      }
      if (data.prepTimeMinutes !== undefined) {
        updateData.prepTimeMinutes = data.prepTimeMinutes ?? null;
      }
      if (data.styleTags !== undefined) {
        updateData.styleTags = data.styleTags as Prisma.InputJsonValue;
      }
      if (data.occasionTags !== undefined) {
        updateData.occasionTags = data.occasionTags as Prisma.InputJsonValue;
      }

      const nextEffectiveFixedPrice =
        data.fixedPriceInr !== undefined
          ? data.fixedPriceInr
          : existing.fixedPriceInr !== null
            ? Number(existing.fixedPriceInr)
            : null;
      const nextEffectiveCompareAt =
        data.compareAtPrice !== undefined
          ? data.compareAtPrice
          : existing.compareAtPrice !== null
            ? Number(existing.compareAtPrice)
            : null;
      if (
        nextEffectiveCompareAt !== null &&
        nextEffectiveFixedPrice !== null &&
        nextEffectiveCompareAt <= nextEffectiveFixedPrice
      ) {
        throw new ValidationError("Compare-at price must be greater than selling price.", [
          {
            field: "compareAtPrice",
            code: "INVALID_COMPARE_AT_PRICE",
            message: "Compare-at price must exceed selling price.",
          },
        ]);
      }
      if (
        data.metadata !== undefined ||
        data.purchaseMode !== undefined ||
        data.customisationAvailable !== undefined
      ) {
        const baseMeta =
          data.metadata !== undefined
            ? { ...data.metadata }
            : { ...((existing.metadata as Record<string, unknown> | null) ?? {}) };
        if (data.purchaseMode !== undefined) {
          if (data.purchaseMode === null) {
            delete baseMeta.purchaseMode;
          } else {
            baseMeta.purchaseMode = data.purchaseMode;
          }
        }
        if (data.customisationAvailable !== undefined) {
          if (data.customisationAvailable === null) {
            delete baseMeta.customisationAvailable;
          } else {
            baseMeta.customisationAvailable = data.customisationAvailable;
          }
        }
        updateData.metadata = baseMeta as Prisma.InputJsonValue;
      }

      const attributesTouched =
        data.attributeValues !== undefined ||
        (data.attributes !== undefined && Object.keys(data.attributes).length > 0) ||
        Boolean(data.removeLegacyAttributeIds && data.removeLegacyAttributeIds.length > 0);
      const activating = data.status === "active" && existing.status !== "active";

      if (categoryChanged || attributesTouched || activating) {
        const existingAttrRecords = await getProductExistingAttributeRecords(tx, productId);
        const effectiveAttributes = resolveEffectiveAttributesForNode(
          nextCategoryId,
          taxonomyCtx.nodeMap,
          taxonomyCtx.bindings,
          taxonomyCtx.defMap,
          { includeInactiveDefinitions: true }
        );

        const enforceRequired =
          Boolean(nextCategoryId) &&
          (categoryChanged || attributesTouched || activating);

        const mergedLegacyBag =
          data.attributes !== undefined
            ? data.attributes
            : ((existing.attributes as Record<string, unknown>) ?? {});

        const attrValidation = validateProductAttributes({
          categoryId: nextCategoryId,
          effectiveAttributes,
          allDefinitions: taxonomyCtx.definitions,
          existingValues: existingAttrRecords,
          submittedAttributeValues: data.attributeValues,
          legacyAttributesBag: mergedLegacyBag,
          removeLegacyAttributeIds: data.removeLegacyAttributeIds,
          enforceRequired,
          tolerantOfUnchangedInactive: true,
        });

        if (!attrValidation.valid) {
          throw new ValidationError(
            attrValidation.issues[0]?.message || "Product attribute validation failed.",
            attrValidation.issues
          );
        }

        await persistValidatedAttributeValues(tx, productId, attrValidation);
        updateData.attributes = attrValidation.derivedLegacyJson as Prisma.InputJsonValue;
      } else if (data.attributes !== undefined) {
        updateData.attributes = data.attributes as Prisma.InputJsonValue;
      }

      if (
        data.fixedPriceInr !== undefined &&
        data.fixedPriceInr !== null &&
        data.fixedPriceInr > 0 &&
        data.purchaseMode !== "quote_only"
      ) {
        await syncManualFixedPriceForProduct(tx, {
          productId,
          shopId,
          actorId: session.user.id,
          fixedPriceInr: data.fixedPriceInr,
          materialType: data.materialType ?? existing.materialType,
          reason: "Updated fixed INR price via product form",
        });
      }

      if (data.variants !== undefined) {
        const primaryBranch = await tx.shopBranch.findFirst({
          where: { shopId, status: "active" },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          select: { id: true },
        });
        await replaceProductVariants(tx, {
          productId,
          shopId,
          actorId: session.user.id,
          variants: data.variants,
          defaultLowStockThreshold: data.lowStockThreshold ?? policy.lowStockThresholdDefault,
          branchId: primaryBranch?.id ?? null,
        });
      }

      const saved = await tx.product.update({
        where: { id: productId },
        data: updateData,
        include: {
          category: { select: { id: true, name: true, slug: true, parentId: true, taxonomyLevel: true } },
          images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }] },
          variants: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
          attributeValues: PRODUCT_ATTRIBUTE_VALUES_INCLUDE,
          pricingProfile: true,
          priceSnapshots: {
            where: { isCurrent: true },
            take: 1,
          },
          inventoryItems: { include: { branch: { select: { id: true, name: true, status: true } } } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole,
          action: statusChanging ? "product.lifecycle_transition" : "product.update",
          entityType: "product",
          entityId: productId,
          shopId,
          reason:
            data.statusReason?.trim() ||
            (statusChanging
              ? `Status changed from '${existing.status}' to '${saved.status}'`
              : `Updated catalogue details for '${saved.title}'`),
          beforeState: {
            status: existing.status,
            title: existing.title,
            sku: existing.sku,
            availabilityStatus: existing.availabilityStatus,
            stockMode: existing.stockMode,
          },
          afterState: {
            status: saved.status,
            title: saved.title,
            sku: saved.sku,
            availabilityStatus: saved.availabilityStatus,
            stockMode: saved.stockMode,
          },
        },
      });

      return saved;
    });

    logger.info("Product updated successfully", {
      productId: updated.id,
      shopId,
      userId: session.user.id,
    });

    return successResponse(
      serializeProduct(updated, {
        taxonomyContext: taxonomyCtx,
        inventoryPolicy: policy,
      })
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    logger.error("Failed to update product", mapped, { shopId, productId });
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Transitions a product's lifecycle status atomically with policy & permission checks.
 */
export async function transitionProductLifecycleAction(
  shopId: string,
  productId: string,
  input: unknown
): Promise<ActionResponse<SerializedProduct>> {
  try {
    const parsed = productLifecycleTransitionSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid lifecycle transition payload.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const { nextStatus, reason } = parsed.data;
    const permissionCode = nextStatus === "archived" ? "catalogue.archive" : "catalogue.update";
    const session = await assertOperationPermission(shopId, permissionCode);
    const actorRole = resolveActorRole(session, shopId);

    if (!productId || !UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const [policy, taxonomyCtx] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
    ]);

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.product.findFirst({
        where: { id: productId, shopId },
        include: {
          shop: { select: { verificationStatus: true, sellingStatus: true } },
          _count: { select: { images: true } },
        },
      });
      if (!existing) {
        throw new NotFoundError(`Product (${productId}) in authorized showroom`);
      }

      const check = canSellerTransitionStatus(
        existing.status as ProductStatus,
        nextStatus,
        policy
      );
      if (!check.allowed) {
        throw new ConflictError(check.reason || "Lifecycle transition is not permitted.", [
          {
            field: "status",
            code: "INVALID_LIFECYCLE_TRANSITION",
            message: check.reason || "Transition denied.",
          },
        ]);
      }

      if (nextStatus === "active") {
        const catNode = existing.categoryId ? taxonomyCtx.nodeMap.get(existing.categoryId) : null;
        const catPath = existing.categoryId
          ? resolveProductTaxonomy(existing.categoryId, taxonomyCtx.nodeMap)
          : null;

        const pubGate = validateProductForPublication(
          {
            title: existing.title,
            categoryId: existing.categoryId,
            grossWeight: existing.grossWeight !== null ? Number(existing.grossWeight) : null,
            netWeight: existing.netWeight !== null ? Number(existing.netWeight) : null,
            imageCount: existing._count.images,
            shop: existing.shop,
            categoryIsActive: catNode?.isActive ?? true,
            categoryHasInactiveAncestor: catPath?.hasInactiveNode ?? false,
          },
          policy,
          { allowExistingInactiveCategory: true }
        );
        if (!pubGate.valid) {
          throw new ValidationError(
            pubGate.issues[0]?.message || "Product failed publication gate requirements.",
            pubGate.issues
          );
        }

        if (existing.categoryId) {
          const existingAttrRecords = await getProductExistingAttributeRecords(tx, productId);
          const effectiveAttributes = resolveEffectiveAttributesForNode(
            existing.categoryId,
            taxonomyCtx.nodeMap,
            taxonomyCtx.bindings,
            taxonomyCtx.defMap,
            { includeInactiveDefinitions: true }
          );
          const attrCheck = validateProductAttributes({
            categoryId: existing.categoryId,
            effectiveAttributes,
            allDefinitions: taxonomyCtx.definitions,
            existingValues: existingAttrRecords,
            legacyAttributesBag: (existing.attributes as Record<string, unknown>) ?? {},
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

      const ts = buildLifecycleTimestampUpdate({
        nextStatus,
        previousStatus: existing.status as ProductStatus,
        actorId: session.user.id,
        reason: reason ?? null,
        existing: {
          publishedAt: existing.publishedAt,
          inactiveAt: existing.inactiveAt,
          archivedAt: existing.archivedAt,
          submittedForReviewAt: existing.submittedForReviewAt,
          rejectedAt: existing.rejectedAt,
          statusReason: existing.statusReason,
        },
      });

      const saved = await tx.product.update({
        where: { id: productId },
        data: {
          status: nextStatus,
          publishedAt: ts.publishedAt,
          inactiveAt: ts.inactiveAt,
          archivedAt: ts.archivedAt,
          submittedForReviewAt: ts.submittedForReviewAt,
          rejectedAt: ts.rejectedAt,
          statusReason: ts.statusReason,
          updatedBy: session.user.id,
        },
        include: {
          category: { select: { id: true, name: true, slug: true, parentId: true, taxonomyLevel: true } },
          images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }] },
          attributeValues: PRODUCT_ATTRIBUTE_VALUES_INCLUDE,
          pricingProfile: true,
          priceSnapshots: { where: { isCurrent: true }, take: 1 },
          inventoryItems: { include: { branch: { select: { id: true, name: true, status: true } } } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole,
          action: nextStatus === "archived" ? "product.archive" : "product.lifecycle_transition",
          entityType: "product",
          entityId: productId,
          shopId,
          reason:
            reason?.trim() || `Product status transitioned from '${existing.status}' to '${nextStatus}'`,
          beforeState: { status: existing.status, statusReason: existing.statusReason },
          afterState: { status: nextStatus, statusReason: ts.statusReason },
        },
      });

      return saved;
    });

    if (nextStatus === "active") {
      void trackTrustedServerAnalyticsEvent({
        eventName: "product_published",
        shopId,
        productId,
        userId: session.user.id,
        metadata: { nextStatus },
      });
    }

    return successResponse(
      serializeProduct(updated, {
        taxonomyContext: taxonomyCtx,
        inventoryPolicy: policy,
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
 * Non-destructively archives a showroom product (preserves enquiries, quotations, and inventory ledger).
 */
export async function archiveProductAction(
  shopId: string,
  productId: string,
  reason?: string
): Promise<ActionResponse<SerializedProduct>> {
  return transitionProductLifecycleAction(shopId, productId, {
    nextStatus: "archived",
    reason: reason ?? "Archived from active showroom catalogue",
  });
}

/**
 * Restores an archived (or paused) product back into 'draft' or 'inactive' non-destructively.
 */
export async function restoreProductAction(
  shopId: string,
  productId: string,
  targetStatus: "draft" | "inactive" = "draft",
  reason?: string
): Promise<ActionResponse<SerializedProduct>> {
  return transitionProductLifecycleAction(shopId, productId, {
    nextStatus: targetStatus,
    reason: reason ?? `Restored from archive to ${targetStatus}`,
  });
}

/**
 * Permanently deletes a draft product ONLY when zero historical enquiries, quotations,
 * or inventory movements exist. Rejects referenced or non-draft records cleanly.
 */
export async function deleteUnreferencedDraftAction(
  shopId: string,
  productId: string
): Promise<ActionResponse<{ deletedId: string }>> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.archive");
    const actorRole = resolveActorRole(session, shopId);

    if (!productId || !UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const ownedStoragePathsToCleanup: string[] = [];

    await db.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, shopId },
        include: { images: true },
      });
      if (!product) {
        throw new NotFoundError(`Product (${productId}) in authorized showroom`);
      }

      if (product.status !== "draft") {
        throw new ConflictError(
          `Cannot delete listing in '${product.status}' state. Only unreferenced 'draft' products can be permanently deleted; use Archive instead.`,
          [
            {
              field: "status",
              code: "ONLY_DRAFT_DELETABLE",
              message: "Only draft listings may be deleted.",
            },
          ]
        );
      }

      const [enquiryCount, quotationCount, movementCount] = await Promise.all([
        tx.enquiry.count({ where: { productId } }),
        tx.quotation.count({ where: { productId } }),
        tx.inventoryMovement.count({ where: { productId } }),
      ]);

      if (enquiryCount > 0 || quotationCount > 0 || movementCount > 0) {
        throw new ConflictError(
          "This draft is referenced by historical enquiries, quotations, or inventory movements and cannot be deleted. Archive it instead to preserve audit history.",
          [
            {
              field: "id",
              code: "PRODUCT_HAS_HISTORICAL_REFERENCES",
              message: "Historical records reference this product.",
            },
          ]
        );
      }

      for (const img of product.images) {
        const ownedKey = isOwnedProductMediaObjectPath(shopId, productId, img.storagePath);
        if (ownedKey) {
          ownedStoragePathsToCleanup.push(img.storagePath);
        }
      }

      await tx.product.delete({ where: { id: productId } });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole,
          action: "product.delete_draft",
          entityType: "product",
          entityId: productId,
          shopId,
          reason: `Deleted unreferenced draft '${product.title}'`,
          beforeState: {
            title: product.title,
            sku: product.sku,
            status: product.status,
          },
        },
      });
    });

    if (ownedStoragePathsToCleanup.length > 0) {
      try {
        const supabaseAdmin = createAdminClient();
        for (const fullPath of ownedStoragePathsToCleanup) {
          const refCount = await db.productImage.count({ where: { storagePath: fullPath } });
          if (refCount === 0) {
            const objPath = fullPath.replace(/^\/api\/media\//, "");
            await supabaseAdmin.storage.from(PRODUCT_MEDIA_BUCKET).remove([objPath]).catch(() => {});
          }
        }
      } catch {
        // Non-blocking storage cleanup
      }
    }

    return successResponse({ deletedId: productId });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Safely duplicates an existing showroom product into a new 'draft' listing.
 * Generates a fresh UUID, safe slug, non-colliding SKU, copies physical attributes and images,
 * and strictly isolates pricing profiles, price snapshots, quotations, enquiries, and stock ledger.
 */
export async function duplicateProductAction(
  shopId: string,
  productId: string,
  options: unknown = {}
): Promise<ActionResponse<SerializedProduct>> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.create");
    const actorRole = resolveActorRole(session, shopId);
    await assertCanCreateProduct(shopId);

    if (!productId || !UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const parsedOpts = duplicateProductOptionsSchema.safeParse(options ?? {});
    if (!parsedOpts.success) {
      throw new ValidationError("Invalid duplication options.");
    }

    const { copyImages, customTitle } = parsedOpts.data;
    const newProductId = randomUUID();
    const copiedStorageObjects: string[] = [];

    const [policy, taxonomyCtx] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
    ]);

    const sourceProduct = await db.product.findFirst({
      where: { id: productId, shopId },
      include: {
        images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }] },
        attributeValues: true,
      },
    });

    if (!sourceProduct) {
      throw new NotFoundError(`Product (${productId}) in authorized showroom`);
    }

    // Prepare independent media copies outside TX so storage objects belong to newProductId
    const preparedImages: Array<{
      storagePath: string;
      altText: string | null;
      sortOrder: number;
      isPrimary: boolean;
    }> = [];

    if (copyImages && sourceProduct.images.length > 0) {
      const supabaseAdmin = createAdminClient();
      for (const img of sourceProduct.images) {
        const ownedSrcPath = isOwnedProductMediaObjectPath(shopId, productId, img.storagePath);
        if (ownedSrcPath) {
          const extMatch = ownedSrcPath.match(/\.(jpg|jpeg|png|webp)$/i);
          const ext = extMatch?.[1]?.toLowerCase() ?? "jpg";
          const dstObjectPath = `shops/${shopId}/products/${newProductId}/${randomUUID()}.${ext}`;
          try {
            const { error: copyErr } = await supabaseAdmin.storage
              .from(PRODUCT_MEDIA_BUCKET)
              .copy(ownedSrcPath, dstObjectPath);
            if (!copyErr) {
              copiedStorageObjects.push(dstObjectPath);
              preparedImages.push({
                storagePath: `/api/media/${dstObjectPath}`,
                altText: img.altText,
                sortOrder: img.sortOrder,
                isPrimary: img.isPrimary,
              });
            }
          } catch {
            // Skip copying unreachable storage blob cleanly
          }
        } else {
          const check = validateProductImageAttachment(shopId, newProductId, img.storagePath);
          if (check.valid && check.normalizedPath) {
            preparedImages.push({
              storagePath: check.normalizedPath,
              altText: img.altText,
              sortOrder: img.sortOrder,
              isPrimary: img.isPrimary,
            });
          }
        }
      }
    }

    try {
      const duplicated = await db.$transaction(async (tx) => {
        const nextTitle = (customTitle || `${sourceProduct.title} (Copy)`).slice(0, 200);
        const nextSku = await generateUniqueDuplicateSku(tx, shopId, sourceProduct.sku);

        const nextAvailability =
          sourceProduct.stockMode === "made_to_order"
            ? "made_to_order"
            : sourceProduct.stockMode === "custom_order"
              ? "custom_order"
              : sourceProduct.stockMode === "on_enquiry"
                ? "on_enquiry"
                : "available";

        const created = await tx.product.create({
          data: {
            id: newProductId,
            shopId,
            categoryId: sourceProduct.categoryId,
            title: nextTitle,
            slug: generateSafeSlug(nextTitle),
            description: sourceProduct.description,
            sku: nextSku,
            grossWeight: sourceProduct.grossWeight,
            netWeight: sourceProduct.netWeight,
            status: "draft",
            availabilityStatus: nextAvailability,
            stockMode: sourceProduct.stockMode,
            trackInventory: sourceProduct.trackInventory,
            fulfilmentOptions: sourceProduct.fulfilmentOptions,
            deliveryLeadDays: sourceProduct.deliveryLeadDays,
            maxDeliveryRadiusKm: sourceProduct.maxDeliveryRadiusKm,
            updatedBy: session.user.id,
            attributes: (sourceProduct.attributes as Prisma.InputJsonValue) ?? {},
            pricing: {},
            metadata: (sourceProduct.metadata as Prisma.InputJsonValue) ?? {},
          },
          select: { id: true },
        });

        if (sourceProduct.attributeValues.length > 0) {
          await tx.productAttributeValue.createMany({
            data: sourceProduct.attributeValues.map((av) => ({
              productId: created.id,
              attributeId: av.attributeId,
              valueText: av.valueText,
              valueNumber: av.valueNumber,
              valueBoolean: av.valueBoolean,
              valueJson: (av.valueJson as Prisma.InputJsonValue) ?? undefined,
              valueUnit: av.valueUnit,
              valueDate: av.valueDate,
            })),
          });
        }

        if (preparedImages.length > 0) {
          const hasPrimary = preparedImages.some((i) => i.isPrimary);
          await tx.productImage.createMany({
            data: preparedImages.map((img, idx) => ({
              productId: created.id,
              storagePath: img.storagePath,
              altText: img.altText,
              sortOrder: img.sortOrder,
              isPrimary: hasPrimary ? img.isPrimary : idx === 0,
            })),
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: session.user.id,
            actorRole,
            action: "product.duplicate",
            entityType: "product",
            entityId: created.id,
            shopId,
            reason: `Duplicated listing '${sourceProduct.title}' (${sourceProduct.id}) into new draft`,
            beforeState: { sourceProductId: sourceProduct.id, sourceSku: sourceProduct.sku },
            afterState: { duplicatedProductId: created.id, duplicatedSku: nextSku, status: "draft" },
          },
        });

        return tx.product.findUniqueOrThrow({
          where: { id: created.id },
          include: {
            category: { select: { id: true, name: true, slug: true, parentId: true, taxonomyLevel: true } },
            images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }] },
            attributeValues: PRODUCT_ATTRIBUTE_VALUES_INCLUDE,
            inventoryItems: { include: { branch: { select: { id: true, name: true, status: true } } } },
          },
        });
      });

      return successResponse(
        serializeProduct(duplicated, {
          taxonomyContext: taxonomyCtx,
          inventoryPolicy: policy,
        })
      );
    } catch (txErr) {
      if (copiedStorageObjects.length > 0) {
        try {
          const supabaseAdmin = createAdminClient();
          await supabaseAdmin.storage.from(PRODUCT_MEDIA_BUCKET).remove(copiedStorageObjects);
        } catch {
          // ignore cleanup failure
        }
      }
      throw txErr;
    }
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Executes bulk lifecycle transitions across selected products strictly within shopId,
 * reporting per-item failures cleanly without violating tenant boundaries.
 */
export async function bulkProductLifecycleAction(
  shopId: string,
  input: unknown
): Promise<
  ActionResponse<{
    succeededIds: string[];
    failedItems: Array<{ productId: string; code: string; message: string }>;
  }>
> {
  try {
    const parsed = bulkProductLifecycleSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid bulk lifecycle payload.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const { nextStatus, reason } = parsed.data;
    const uniqueIds = Array.from(new Set(parsed.data.productIds));
    const permissionCode = nextStatus === "archived" ? "catalogue.archive" : "catalogue.update";
    const session = await assertOperationPermission(shopId, permissionCode);
    const actorRole = resolveActorRole(session, shopId);

    const [policy, taxonomyCtx] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
    ]);

    const succeededIds: string[] = [];
    const failedItems: Array<{ productId: string; code: string; message: string }> = [];

    for (const pid of uniqueIds) {
      try {
        await db.$transaction(async (tx) => {
          const existing = await tx.product.findFirst({
            where: { id: pid, shopId },
            include: {
              shop: { select: { verificationStatus: true, sellingStatus: true } },
              _count: { select: { images: true } },
            },
          });

          if (!existing) {
            throw new NotFoundError("Product in authorized showroom");
          }

          if (existing.status === nextStatus) {
            return;
          }

          const check = canSellerTransitionStatus(
            existing.status as ProductStatus,
            nextStatus,
            policy
          );
          if (!check.allowed) {
            throw new ConflictError(check.reason || "Lifecycle transition is not permitted.");
          }

          if (nextStatus === "active") {
            const catNode = existing.categoryId
              ? taxonomyCtx.nodeMap.get(existing.categoryId)
              : null;
            const catPath = existing.categoryId
              ? resolveProductTaxonomy(existing.categoryId, taxonomyCtx.nodeMap)
              : null;
            const pubGate = validateProductForPublication(
              {
                title: existing.title,
                categoryId: existing.categoryId,
                grossWeight: existing.grossWeight !== null ? Number(existing.grossWeight) : null,
                netWeight: existing.netWeight !== null ? Number(existing.netWeight) : null,
                imageCount: existing._count.images,
                shop: existing.shop,
                categoryIsActive: catNode?.isActive ?? true,
                categoryHasInactiveAncestor: catPath?.hasInactiveNode ?? false,
              },
              policy,
              { allowExistingInactiveCategory: true }
            );
            if (!pubGate.valid) {
              throw new ValidationError(
                pubGate.issues[0]?.message || "Product failed publication gate requirements.",
                pubGate.issues
              );
            }
          }

          const ts = buildLifecycleTimestampUpdate({
            nextStatus,
            previousStatus: existing.status as ProductStatus,
            actorId: session.user.id,
            reason: reason ?? null,
            existing: {
              publishedAt: existing.publishedAt,
              inactiveAt: existing.inactiveAt,
              archivedAt: existing.archivedAt,
              submittedForReviewAt: existing.submittedForReviewAt,
              rejectedAt: existing.rejectedAt,
              statusReason: existing.statusReason,
            },
          });

          await tx.product.update({
            where: { id: pid },
            data: {
              status: nextStatus,
              publishedAt: ts.publishedAt,
              inactiveAt: ts.inactiveAt,
              archivedAt: ts.archivedAt,
              submittedForReviewAt: ts.submittedForReviewAt,
              rejectedAt: ts.rejectedAt,
              statusReason: ts.statusReason,
              updatedBy: session.user.id,
            },
          });
        });

        succeededIds.push(pid);
      } catch (itemErr) {
        const appErr =
          itemErr instanceof AppError ? itemErr : mapDatabaseError(itemErr);
        failedItems.push({
          productId: pid,
          code: appErr.code,
          message: appErr.message,
        });
      }
    }

    if (succeededIds.length > 0) {
      await db.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole,
          action: "catalogue.bulk_lifecycle",
          entityType: "shop",
          entityId: shopId,
          shopId,
          reason:
            reason?.trim() ||
            `Bulk transition to '${nextStatus}' (${succeededIds.length} succeeded, ${failedItems.length} failed)`,
          afterState: {
            nextStatus,
            succeededIds,
            failedCount: failedItems.length,
          },
        },
      });
    }

    return successResponse({ succeededIds, failedItems });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Attaches a digital photo asset reference to a showroom product after tenant/URL security validation.
 * Atomically ensures at most one primary photo when isPrimary is true.
 */
export async function attachProductImageAction(
  shopId: string,
  productId: string,
  input: ProductImageInput
): Promise<ActionResponse<SerializedProductImage>> {
  try {
    await assertOperationPermission(shopId, "catalogue.update");

    if (!productId || !UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const parseResult = productImageInputSchema.safeParse(input);
    if (!parseResult.success) {
      throw new ValidationError("Invalid image input parameter.");
    }

    const { storagePath, altText, sortOrder, isPrimary } = parseResult.data;
    const mediaCheck = validateProductImageAttachment(shopId, productId, storagePath);
    if (!mediaCheck.valid || !mediaCheck.normalizedPath) {
      throw new ValidationError(
        mediaCheck.message || "Media storage path failed security validation.",
        [
          {
            field: "storagePath",
            code: "INVALID_MEDIA_PATH",
            message: mediaCheck.message || "Disallowed media path.",
          },
        ]
      );
    }
    const safeStoragePath = mediaCheck.normalizedPath;

    const img = await db.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, shopId },
      });

      if (!product) {
        throw new NotFoundError(`Product (${productId}) in authorized showroom`);
      }

      const existingCount = await tx.productImage.count({ where: { productId } });
      const effectivePrimary = Boolean(isPrimary) || existingCount === 0;

      if (effectivePrimary) {
        await tx.productImage.updateMany({
          where: { productId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      return tx.productImage.create({
        data: {
          productId,
          storagePath: safeStoragePath,
          altText: altText ?? null,
          sortOrder: sortOrder ?? existingCount,
          isPrimary: effectivePrimary,
        },
      });
    });

    return successResponse({
      id: img.id,
      productId: img.productId,
      storagePath: img.storagePath,
      altText: img.altText,
      sortOrder: img.sortOrder,
      isPrimary: img.isPrimary,
      createdAt: img.createdAt.toISOString(),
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
 * Uploads an image file securely into the private Supabase Storage bucket
 * and attaches an authorized /api/media/... path to the product.
 * Policy-neutral under Decision 13 (private bucket + authorized route).
 */
export async function uploadProductImageAction(
  shopId: string,
  productId: string,
  formData: FormData
): Promise<ActionResponse<SerializedProductImage>> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.update");

    if (!productId || !UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const product = await db.product.findFirst({
      where: { id: productId, shopId },
      select: { id: true, title: true },
    });

    if (!product) {
      throw new NotFoundError(`Product (${productId}) in authorized showroom`);
    }

    const rawFile = formData.get("file");
    if (!rawFile || !(rawFile instanceof File)) {
      throw new ValidationError("Please select an image file to upload.");
    }

    const ext = ALLOWED_IMAGE_MIME[rawFile.type];
    if (!ext) {
      throw new ValidationError("Only JPEG, PNG, and WebP images are supported.");
    }

    if (rawFile.size <= 0 || rawFile.size > MAX_MEDIA_BYTES) {
      throw new ValidationError("Image size must be between 1 byte and 5 MB.");
    }

    const arrayBuffer = await rawFile.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    if (!hasValidImageMagicBytes(bytes, rawFile.type)) {
      throw new ValidationError("Uploaded file signature does not match the declared image format.");
    }

    await ensurePrivateMediaBucket();

    const objectPath = `shops/${shopId}/products/${productId}/${randomUUID()}.${ext}`;
    const supabaseAdmin = createAdminClient();
    const { error: uploadErr } = await supabaseAdmin.storage
      .from(PRODUCT_MEDIA_BUCKET)
      .upload(objectPath, bytes, {
        contentType: rawFile.type,
        upsert: false,
      });

    if (uploadErr) {
      logger.error("Supabase storage upload failure", uploadErr, { shopId, productId });
      throw new AppError("Failed to upload image to storage.", "STORAGE_UPLOAD_FAILED", 500);
    }

    const altTextRaw = formData.get("altText");
    const altText =
      typeof altTextRaw === "string" && altTextRaw.trim() ? altTextRaw.trim().slice(0, 255) : product.title;
    const isPrimary = formData.get("isPrimary") === "true";

    const attached = await attachProductImageAction(shopId, productId, {
      storagePath: `/api/media/${objectPath}`,
      altText,
      sortOrder: 0,
      isPrimary,
    });

    if (!attached.success) {
      await supabaseAdmin.storage.from(PRODUCT_MEDIA_BUCKET).remove([objectPath]).catch(() => {});
      return attached;
    }

    logger.info("Uploaded private product image", {
      shopId,
      productId,
      imageId: attached.data.id,
      userId: session.user.id,
    });

    return attached;
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Sets one image as primary inside an atomic shop-scoped transaction.
 */
export async function setPrimaryProductImageAction(
  shopId: string,
  productId: string,
  imageId: string
): Promise<ActionResponse<{ imageId: string; isPrimary: boolean }>> {
  try {
    await assertOperationPermission(shopId, "catalogue.update");

    await db.$transaction(async (tx) => {
      const target = await tx.productImage.findFirst({
        where: { id: imageId, productId, product: { shopId } },
      });
      if (!target) {
        throw new NotFoundError("Product image in authorized showroom");
      }

      await tx.productImage.updateMany({
        where: { productId },
        data: { isPrimary: false },
      });

      await tx.productImage.update({
        where: { id: imageId },
        data: { isPrimary: true },
      });
    });

    return successResponse({ imageId, isPrimary: true });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Reorders product gallery images atomically within the authorized showroom product.
 */
export async function reorderProductImagesAction(
  shopId: string,
  productId: string,
  orderedImageIds: string[]
): Promise<ActionResponse<SerializedProductImage[]>> {
  try {
    await assertOperationPermission(shopId, "catalogue.update");

    const parsed = reorderProductImagesSchema.safeParse({ orderedImageIds });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid image order list.");
    }

    const updatedImages = await db.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, shopId },
        select: { id: true },
      });
      if (!product) {
        throw new NotFoundError(`Product (${productId}) in authorized showroom`);
      }

      const existing = await tx.productImage.findMany({
        where: { productId },
        orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
      });
      const existingMap = new Map(existing.map((i) => [i.id, i]));
      const dedupedOrder = Array.from(new Set(parsed.data.orderedImageIds)).filter((id) =>
        existingMap.has(id)
      );
      if (dedupedOrder.length !== parsed.data.orderedImageIds.length) {
        throw new ValidationError("One or more image IDs do not belong to this product.");
      }

      const remainder = existing.map((i) => i.id).filter((id) => !dedupedOrder.includes(id));
      const finalOrder = [...dedupedOrder, ...remainder];

      for (let idx = 0; idx < finalOrder.length; idx += 1) {
        await tx.productImage.update({
          where: { id: finalOrder[idx] },
          data: { sortOrder: idx },
        });
      }

      return tx.productImage.findMany({
        where: { productId },
        orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
      });
    });

    return successResponse(
      updatedImages.map((img) => ({
        id: img.id,
        productId: img.productId,
        storagePath: img.storagePath,
        altText: img.altText,
        sortOrder: img.sortOrder,
        isPrimary: img.isPrimary,
        createdAt: img.createdAt.toISOString(),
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
 * Deletes an image record and removes underlying private storage object ONLY when owned
 * by this showroom product and zero other DB rows reference the same path.
 */
export async function removeProductImageAction(
  shopId: string,
  productId: string,
  imageId: string
): Promise<ActionResponse<{ deletedId: string }>> {
  try {
    await assertOperationPermission(shopId, "catalogue.update");

    const { deleted, remainingRefCount } = await db.$transaction(async (tx) => {
      const target = await tx.productImage.findFirst({
        where: { id: imageId, productId, product: { shopId } },
      });
      if (!target) {
        throw new NotFoundError("Product image in authorized showroom");
      }

      await tx.productImage.delete({ where: { id: imageId } });

      if (target.isPrimary) {
        const nextFirst = await tx.productImage.findFirst({
          where: { productId },
          orderBy: { sortOrder: "asc" },
        });
        if (nextFirst) {
          await tx.productImage.update({
            where: { id: nextFirst.id },
            data: { isPrimary: true },
          });
        }
      }

      const refs = await tx.productImage.count({
        where: { storagePath: target.storagePath },
      });

      return { deleted: target, remainingRefCount: refs };
    });

    const ownedObjectPath = isOwnedProductMediaObjectPath(shopId, productId, deleted.storagePath);
    if (ownedObjectPath && remainingRefCount === 0) {
      try {
        const supabaseAdmin = createAdminClient();
        await supabaseAdmin.storage.from(PRODUCT_MEDIA_BUCKET).remove([ownedObjectPath]);
      } catch {
        // Non-blocking storage cleanup
      }
    }

    return successResponse({ deletedId: imageId });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

async function ensurePrivateVideoBucket(): Promise<void> {
  const supabaseAdmin = createAdminClient();
  const { data: existing, error: getErr } = await supabaseAdmin.storage.getBucket(PRODUCT_VIDEO_BUCKET);
  if (!getErr && existing) {
    return;
  }
  const { error: createErr } = await supabaseAdmin.storage.createBucket(PRODUCT_VIDEO_BUCKET, {
    public: false,
    fileSizeLimit: MAX_VIDEO_BYTES,
    allowedMimeTypes: Object.keys(ALLOWED_VIDEO_MIME),
  });
  if (createErr && !/already exists/i.test(createErr.message)) {
    throw new AppError("Could not initialize private product video storage bucket.", "STORAGE_ERROR", 500);
  }
}

function readShowcaseVideosFromMetadata(metadata: unknown): SerializedProductVideo[] {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return [];
  const rawList = (metadata as Record<string, unknown>).showcaseVideos;
  if (!Array.isArray(rawList)) return [];
  return rawList.filter((item): item is SerializedProductVideo => {
    if (!item || typeof item !== "object") return false;
    const v = item as Record<string, unknown>;
    return typeof v.id === "string" && typeof v.storagePath === "string" && typeof v.title === "string";
  });
}

function hasValidVideoMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === "video/webm") {
    return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  }
  if (mimeType === "video/mp4" || mimeType === "video/quicktime") {
    // ISO Base Media container header ("ftyp", "moov", "free", "wide", or "mdat" at offset 4)
    const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    return ["ftyp", "moov", "free", "wide", "mdat"].includes(box);
  }
  return false;
}

/**
 * Uploads a product showcase video (MP4 / WebM / MOV, max 25 MB) to private storage
 * and stores its reference inside product.metadata.showcaseVideos.
 */
export async function uploadProductVideoAction(
  shopId: string,
  productId: string,
  formData: FormData
): Promise<ActionResponse<SerializedProductVideo>> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.update");
    if (!productId || !UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const product = await db.product.findFirst({
      where: { id: productId, shopId },
      select: { id: true, title: true, metadata: true },
    });
    if (!product) {
      throw new NotFoundError(`Product (${productId}) in authorized showroom`);
    }

    const rawFile = formData.get("file");
    if (!rawFile || !(rawFile instanceof File)) {
      throw new ValidationError("Please select a video file to upload.");
    }
    const ext = ALLOWED_VIDEO_MIME[rawFile.type];
    if (!ext) {
      throw new ValidationError("Only MP4, WebM, and MOV product videos are supported.");
    }
    if (rawFile.size <= 0 || rawFile.size > MAX_VIDEO_BYTES) {
      throw new ValidationError("Video size must be between 1 byte and 25 MB.");
    }

    const bytes = new Uint8Array(await rawFile.arrayBuffer());
    if (!hasValidVideoMagicBytes(bytes, rawFile.type)) {
      throw new ValidationError("Uploaded file header does not match a valid video container.");
    }

    await ensurePrivateVideoBucket();

    const objectPath = `shops/${shopId}/products/${productId}/${randomUUID()}.${ext}`;
    const supabaseAdmin = createAdminClient();
    const { error: uploadErr } = await supabaseAdmin.storage
      .from(PRODUCT_VIDEO_BUCKET)
      .upload(objectPath, bytes, {
        contentType: rawFile.type,
        upsert: false,
      });

    if (uploadErr) {
      logger.error("Product video upload failure", uploadErr, { shopId, productId });
      throw new AppError("Failed to upload video to storage.", "STORAGE_UPLOAD_FAILED", 500);
    }

    const titleRaw = formData.get("title");
    const entry: SerializedProductVideo = {
      id: randomUUID(),
      title: typeof titleRaw === "string" && titleRaw.trim() ? titleRaw.trim().slice(0, 120) : `${product.title} Showcase`,
      storagePath: `/api/media/${objectPath}`,
      mimeType: rawFile.type,
      createdAt: new Date().toISOString(),
    };

    const existingVideos = readShowcaseVideosFromMetadata(product.metadata);
    const baseMeta =
      product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
        ? (product.metadata as Record<string, unknown>)
        : {};

    await db.product.update({
      where: { id: product.id },
      data: {
        metadata: {
          ...baseMeta,
          showcaseVideos: [...existingVideos, entry].slice(0, 6),
        } as unknown as Prisma.InputJsonValue,
        updatedBy: session.user.id,
      },
    });

    return successResponse(entry);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Attaches an authorized HTTPS showcase video link or /api/media/... path to product metadata.
 */
export async function attachProductVideoUrlAction(
  shopId: string,
  productId: string,
  input: { url: string; title?: string }
): Promise<ActionResponse<SerializedProductVideo>> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.update");
    if (!productId || !UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const cleanUrl = (input.url || "").trim();
    const isMediaPath = cleanUrl.startsWith(`/api/media/shops/${shopId}/products/${productId}/`);
    let isValidHttps = false;
    try {
      const parsed = new URL(cleanUrl);
      isValidHttps = parsed.protocol === "https:";
    } catch {
      isValidHttps = false;
    }

    if (!isMediaPath && !isValidHttps) {
      throw new ValidationError("Provide an HTTPS video URL or authorized showroom /api/media/ path.");
    }

    const product = await db.product.findFirst({
      where: { id: productId, shopId },
      select: { id: true, title: true, metadata: true },
    });
    if (!product) {
      throw new NotFoundError(`Product (${productId}) in authorized showroom`);
    }

    const entry: SerializedProductVideo = {
      id: randomUUID(),
      title: input.title?.trim() ? input.title.trim().slice(0, 120) : `${product.title} Video`,
      storagePath: cleanUrl,
      mimeType: cleanUrl.toLowerCase().endsWith(".webm") ? "video/webm" : "video/mp4",
      createdAt: new Date().toISOString(),
    };

    const existingVideos = readShowcaseVideosFromMetadata(product.metadata);
    const baseMeta =
      product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
        ? (product.metadata as Record<string, unknown>)
        : {};

    await db.product.update({
      where: { id: product.id },
      data: {
        metadata: {
          ...baseMeta,
          showcaseVideos: [...existingVideos, entry].slice(0, 6),
        } as unknown as Prisma.InputJsonValue,
        updatedBy: session.user.id,
      },
    });

    return successResponse(entry);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Removes a showcase video from product metadata and deletes owned private video storage objects.
 */
export async function removeProductVideoAction(
  shopId: string,
  productId: string,
  videoId: string
): Promise<ActionResponse<{ removedId: string }>> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.update");
    if (!productId || !UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const product = await db.product.findFirst({
      where: { id: productId, shopId },
      select: { id: true, metadata: true },
    });
    if (!product) {
      throw new NotFoundError(`Product (${productId}) in authorized showroom`);
    }

    const existingVideos = readShowcaseVideosFromMetadata(product.metadata);
    const target = existingVideos.find((v) => v.id === videoId);
    if (!target) {
      throw new NotFoundError("Product showcase video");
    }

    const baseMeta =
      product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
        ? (product.metadata as Record<string, unknown>)
        : {};

    await db.product.update({
      where: { id: product.id },
      data: {
        metadata: {
          ...baseMeta,
          showcaseVideos: existingVideos.filter((v) => v.id !== videoId),
        } as unknown as Prisma.InputJsonValue,
        updatedBy: session.user.id,
      },
    });

    const prefix = `/api/media/shops/${shopId}/products/${productId}/`;
    if (target.storagePath.startsWith(prefix)) {
      const objectPath = target.storagePath.slice("/api/media/".length);
      try {
        const supabaseAdmin = createAdminClient();
        await supabaseAdmin.storage.from(PRODUCT_VIDEO_BUCKET).remove([objectPath]);
      } catch {
        // Non-blocking storage cleanup
      }
    }

    return successResponse({ removedId: videoId });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export interface ListProductsOptions {
  page?: number;
  limit?: number;
  status?: string;
  availabilityStatus?: string;
  stockFilter?: "all" | "low_stock" | "out_of_stock" | "in_stock" | "non_tracked";
  categoryId?: string;
  includeDescendantCategories?: boolean;
  search?: string;
  sortBy?: "updated_at" | "created_at" | "title" | "gross_weight";
  sortOrder?: "asc" | "desc";
}

export interface PaginatedProducts {
  products: SerializedProduct[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  capabilities?: ShopCatalogueCapabilities;
  policy?: CatalogueInventoryPolicyConfig;
}

/**
 * Lists products strictly within the authorized showroom boundary with server-side filters,
 * stock alert screening, sorting, pagination, and capability flags.
 */
export async function listShopProductsAction(
  shopId: string,
  options: ListProductsOptions = {}
): Promise<ActionResponse<PaginatedProducts>> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.read");

    const [capabilities, policy, taxonomyCtx] = await Promise.all([
      computeShopCatalogueCapabilities(session, shopId),
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
    ]);

    const includeSellerPricing = capabilities.canReadPricing;

    const page = Math.max(1, options.page || 1);
    const limit = Math.min(100, Math.max(1, options.limit || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.ProductWhereInput = {
      shopId,
    };

    if (options.status && options.status !== "all") {
      where.status = options.status;
    }

    if (options.availabilityStatus && options.availabilityStatus !== "all") {
      where.availabilityStatus = options.availabilityStatus;
    }

    if (options.categoryId && options.categoryId !== "all") {
      if (options.includeDescendantCategories !== false) {
        const descIds = getDescendantCategoryIds(options.categoryId, taxonomyCtx.nodes, {
          includeSelf: true,
          activeOnly: false,
        });
        where.categoryId = descIds.length > 0 ? { in: descIds } : options.categoryId;
      } else {
        where.categoryId = options.categoryId;
      }
    }

    if (options.search && options.search.trim()) {
      const q = options.search.trim();
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { sku: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
        {
          attributeValues: {
            some: {
              valueText: { contains: q, mode: "insensitive" },
            },
          },
        },
      ];
    }

    if (options.stockFilter && options.stockFilter !== "all") {
      if (options.stockFilter === "non_tracked") {
        where.OR = undefined;
        where.AND = [
          ...(options.search?.trim()
            ? [
                {
                  OR: [
                    { title: { contains: options.search.trim(), mode: "insensitive" as const } },
                    { sku: { contains: options.search.trim(), mode: "insensitive" as const } },
                    { description: { contains: options.search.trim(), mode: "insensitive" as const } },
                    {
                      attributeValues: {
                        some: {
                          valueText: { contains: options.search.trim(), mode: "insensitive" as const },
                        },
                      },
                    },
                  ],
                },
              ]
            : []),
          {
            OR: [{ trackInventory: false }, { stockMode: { not: "standard" } }],
          },
        ];
      } else {
        const invRows = await db.product.findMany({
          where: { shopId, trackInventory: true, stockMode: "standard" },
          select: {
            id: true,
            trackInventory: true,
            stockMode: true,
            availabilityStatus: true,
            inventoryItems: {
              include: { branch: { select: { id: true, name: true, status: true } } },
            },
          },
        });
        const matchingIds: string[] = [];
        for (const row of invRows) {
          const serializedItems = row.inventoryItems.map((i) => serializeInventoryItem(i, policy));
          const sum = computeInventorySummary(row, serializedItems, policy);
          if (options.stockFilter === "low_stock" && sum.isLowStock) matchingIds.push(row.id);
          else if (options.stockFilter === "out_of_stock" && sum.isOutOfStock) matchingIds.push(row.id);
          else if (options.stockFilter === "in_stock" && !sum.isOutOfStock) matchingIds.push(row.id);
        }
        where.id = { in: matchingIds };
      }
    }

    const dir: Prisma.SortOrder = options.sortOrder === "asc" ? "asc" : "desc";
    let orderBy: Prisma.ProductOrderByWithRelationInput = { updatedAt: dir };
    if (options.sortBy === "created_at") orderBy = { createdAt: dir };
    else if (options.sortBy === "title") orderBy = { title: dir };
    else if (options.sortBy === "gross_weight") orderBy = { grossWeight: dir };

    const [total, products] = await Promise.all([
      db.product.count({ where }),
      db.product.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          category: { select: { id: true, name: true, slug: true, parentId: true, taxonomyLevel: true } },
          images: {
            orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
          },
          variants: {
            where: { isActive: true },
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          },
          attributeValues: PRODUCT_ATTRIBUTE_VALUES_INCLUDE,
          pricingProfile: true,
          priceSnapshots: {
            where: { isCurrent: true },
            take: 1,
          },
          inventoryItems: {
            include: { branch: { select: { id: true, name: true, status: true } } },
          },
          shop: {
            select: {
              id: true,
              slug: true,
              displayName: true,
              verificationStatus: true,
              locality: true,
              deliveryEnabled: true,
              deliverySettings: {
                select: { isEnabled: true, rateType: true },
              },
            },
          },
        },
      }),
    ]);

    return successResponse({
      products: products.map((p) =>
        serializeProduct(p, {
          includeSellerPricing,
          taxonomyContext: taxonomyCtx,
          publicOnly: false,
          inventoryPolicy: policy,
        })
      ),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      capabilities,
      policy,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    logger.error("Failed to list products", mapped, { shopId });
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Public discovery: Reads an active product by UUID or slug with safe public attributes,
 * hierarchical taxonomy breadcrumb, and images (zero private stock counts or internal notes).
 */
export async function getPublicProductByIdAction(
  productIdOrSlug: string
): Promise<ActionResponse<SerializedProduct>> {
  try {
    const clean = decodeURIComponent(productIdOrSlug || "").trim();
    if (!clean) {
      throw new NotFoundError("Active jewellery item");
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const trailingUuidMatch = clean.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);

    const orFilters: Prisma.ProductWhereInput[] = [{ slug: clean }];
    if (uuidRegex.test(clean)) {
      orFilters.unshift({ id: clean });
    } else if (trailingUuidMatch?.[1]) {
      orFilters.push({ id: trailingUuidMatch[1] });
    }

    const [policy, taxonomyCtx, product] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
      db.product.findFirst({
        where: {
          OR: orFilters,
          status: "active",
          shop: {
            sellingStatus: "active",
            verificationStatus: "verified",
          },
        },
        include: {
          category: { select: { id: true, name: true, slug: true, parentId: true, taxonomyLevel: true } },
          images: {
            orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
          },
          variants: {
            where: { isActive: true },
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          },
          attributeValues: PRODUCT_ATTRIBUTE_VALUES_INCLUDE,
          pricingProfile: {
            select: PUBLIC_PRICING_PROFILE_SELECT,
          },
          priceSnapshots: {
            where: { isCurrent: true },
            take: 1,
          },
          inventoryItems: {
            select: {
              quantityOnHand: true,
              quantityReserved: true,
            },
          },
          shop: {
            select: {
              id: true,
              slug: true,
              displayName: true,
              verificationStatus: true,
              locality: true,
              address: true,
              contactPhone: true,
              contactEmail: true,
              deliveryEnabled: true,
              deliverySettings: {
                select: {
                  isEnabled: true,
                  rateType: true,
                },
              },
            },
          },
        },
      }),
    ]);

    if (!product) {
      throw new NotFoundError("Active jewellery item");
    }

    if (
      !policy.allowPublicDisplayWhenOutOfStock &&
      product.availabilityStatus === "out_of_stock"
    ) {
      throw new NotFoundError("Active jewellery item");
    }

    return successResponse(
      serializeProduct(product, {
        taxonomyContext: taxonomyCtx,
        publicOnly: true,
      })
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    return errorResponse("NOT_FOUND", "Requested product is unavailable.");
  }
}

/**
 * Public discovery: Lists public catalogue products filtered by hierarchical category/subcategory slug,
 * typed public attributes, shop, or search query.
 */
export async function listPublicCatalogueAction(params: {
  categorySlug?: string;
  subcategorySlug?: string;
  productTypeSlug?: string;
  attributeFilters?: Record<string, string | string[] | boolean>;
  shopId?: string;
  search?: string;
  sort?: string;
  page?: number;
  limit?: number;
} = {}): Promise<ActionResponse<PaginatedProducts>> {
  try {
    const cleanSearch = normalizeSearchQuery(params.search);
    const result = await executePublicCatalogueQuery(db, {
      categorySlug: params.categorySlug,
      subcategorySlug: params.subcategorySlug,
      productTypeSlug: params.productTypeSlug,
      attributeFilters: params.attributeFilters ?? {},
      shopId: params.shopId,
      search: cleanSearch,
      sort: normalizeSortOption(params.sort, Boolean(cleanSearch)),
      page: params.page || 1,
      limit: params.limit || 24,
    });

    return successResponse({
      products: result.products,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    return errorResponse("QUERY_FAILED", "Failed to retrieve catalogue listings.");
  }
}

async function enrichImportPreviewWithShopSkuChecks(
  shopId: string,
  preview: ImportPreviewResult
): Promise<ImportPreviewResult> {
  const candidateSkus = preview.stagedRecords
    .map((r) => normalizeSku(r.sku))
    .filter((s): s is string => Boolean(s));

  if (candidateSkus.length === 0) {
    return preview;
  }

  const existingRows = await db.product.findMany({
    where: { shopId, sku: { not: null } },
    select: { sku: true, title: true },
  });

  const existingMap = new Map<string, string>();
  for (const row of existingRows) {
    const norm = normalizeSku(row.sku);
    if (norm) existingMap.set(norm, row.title);
  }

  const nextErrors = [...preview.rowErrors];
  const nextFailedRows = [...preview.failedRows];
  let addedDuplicates = 0;

  const nextStaged = preview.stagedRecords.filter((rec) => {
    const norm = normalizeSku(rec.sku);
    if (!norm) return true;
    const conflictTitle = existingMap.get(norm);
    if (conflictTitle) {
      const err: ImportPreviewResult["rowErrors"][number] = {
        rowIndex: rec.rowIndex,
        field: "sku",
        error: `SKU '${norm}' already exists in showroom ('${conflictTitle}').`,
        rawValue: rec.sku,
        sku: norm,
        title: rec.title,
      };
      nextErrors.push(err);
      addedDuplicates += 1;
      nextFailedRows.push({
        rowIndex: rec.rowIndex,
        rawRecord: {
          title: rec.title,
          sku: norm,
          categoryName: rec.categoryLabel || "",
          subcategory: rec.subcategoryLabel || "",
          metalType: typeof rec.attributes?.metalType === "string" ? rec.attributes.metalType : "",
          purity: typeof rec.attributes?.purity === "string" ? rec.attributes.purity : "",
          grossWeight: rec.grossWeight != null ? String(rec.grossWeight) : "",
          netWeight: rec.netWeight != null ? String(rec.netWeight) : "",
          price: rec.price != null ? String(rec.price) : "",
          pricingMode: rec.pricingMode || "",
          stockQuantity: rec.initialStockQuantity != null ? String(rec.initialStockQuantity) : "",
          availabilityStatus: rec.availabilityStatus,
          purchaseMode: rec.purchaseMode || "",
          fulfilmentOptions: rec.fulfilmentOptions || "collect_only",
          customisationAvailable:
            typeof rec.customisationAvailable === "boolean"
              ? rec.customisationAvailable
                ? "Yes"
                : "No"
              : "",
          imageFilenames: (rec.imageFilenames ?? []).join(", "),
          status: rec.status,
          description: rec.description || "",
        },
        errors: [err],
      });
      return false;
    }
    return true;
  });

  nextErrors.sort((a, b) => a.rowIndex - b.rowIndex);
  nextFailedRows.sort((a, b) => a.rowIndex - b.rowIndex);

  return {
    ...preview,
    totalRows: preview.totalRows,
    validCount: nextStaged.length,
    errorCount: nextErrors.length,
    duplicateSkuCount: preview.duplicateSkuCount + addedDuplicates,
    isAllValid: nextErrors.length === 0,
    stagedRecords: nextStaged,
    rowErrors: nextErrors,
    failedRows: nextFailedRows,
  };
}

/**
 * Validates a CSV string (or options) of catalogue rows for bulk import preview.
 */
export async function validateBulkCatalogueImportAction(
  shopId: string,
  csvContent: string,
  options: { availableImageFilenames?: string[]; forceDraft?: boolean } = {}
): Promise<ActionResponse<ImportPreviewResult>> {
  try {
    await assertOperationPermission(shopId, "catalogue.import");

    if (!csvContent || typeof csvContent !== "string") {
      throw new ValidationError("CSV content is required for preview validation.");
    }

    const basePreview = validateCatalogueImport(csvContent, {
      forceDraft: options.forceDraft,
    });
    const skuChecked = await enrichImportPreviewWithShopSkuChecks(shopId, basePreview);
    const preview =
      options.availableImageFilenames && options.availableImageFilenames.length > 0
        ? attachImageMatchPreviewToImportResult(skuChecked, options.availableImageFilenames)
        : skuChecked;

    logger.info("Bulk catalogue import preview generated", {
      shopId,
      totalRows: preview.totalRows,
      validCount: preview.validCount,
      errorCount: preview.errorCount,
    });

    return successResponse(preview);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    logger.error("Bulk catalogue preview validation error", error, { shopId });
    return errorResponse("PREVIEW_VALIDATION_FAILED", "Failed to validate CSV import file.");
  }
}

/**
 * Validates an uploaded `.csv` or base64 `.xlsx` spreadsheet plus optional uploaded image filenames.
 */
export async function validateBulkSpreadsheetImportAction(
  shopId: string,
  input: {
    csvContent?: string;
    xlsxBase64?: string;
    availableImageFilenames?: string[];
    forceDraft?: boolean;
  }
): Promise<ActionResponse<ImportPreviewResult>> {
  try {
    await assertOperationPermission(shopId, "catalogue.import");

    const xlsxBytes = input.xlsxBase64
      ? new Uint8Array(Buffer.from(input.xlsxBase64, "base64"))
      : undefined;

    if (!xlsxBytes && (!input.csvContent || typeof input.csvContent !== "string")) {
      throw new ValidationError("Upload a valid CSV or XLSX spreadsheet to preview.");
    }

    const basePreview = validateCatalogueSpreadsheet(
      { csvText: input.csvContent, xlsxBytes },
      { forceDraft: input.forceDraft }
    );
    const skuChecked = await enrichImportPreviewWithShopSkuChecks(shopId, basePreview);
    const preview =
      input.availableImageFilenames && input.availableImageFilenames.length > 0
        ? attachImageMatchPreviewToImportResult(skuChecked, input.availableImageFilenames)
        : skuChecked;

    return successResponse(preview);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    logger.error("Spreadsheet preview validation error", error, { shopId });
    return errorResponse(
      "PREVIEW_VALIDATION_FAILED",
      error instanceof Error ? error.message : "Failed to parse spreadsheet."
    );
  }
}

function mapImportMetalType(
  rawClassification?: string | null
): "gold" | "silver" | "platinum" | "diamond" | "gemstone" | "fashion" | "other" {
  switch (rawClassification) {
    case "gold":
    case "silver":
    case "platinum":
    case "diamond":
    case "gemstone":
    case "fashion":
      return rawClassification;
    default:
      return "other";
  }
}

async function persistBulkStagedProductBatch(params: {
  shopId: string;
  actorId: string;
  actorRole: string;
  records: StagedProductRecord[];
  forceDraft?: boolean;
  auditReason: string;
  policy: Awaited<ReturnType<typeof getCatalogueInventoryPolicy>>;
  taxonomyCtx: TaxonomyCatalogContext;
  shopRecord: { verificationStatus: string; sellingStatus: string };
  catBySlug: Map<string, string>;
  catByName: Map<string, string>;
  primaryBranchId: string | null;
}): Promise<{
  createdProductIds: string[];
  createdProducts: Array<{ id: string; sku: string | null; title: string }>;
}> {
  const {
    shopId,
    actorId,
    actorRole,
    records,
    forceDraft,
    auditReason,
    policy,
    taxonomyCtx,
    shopRecord,
    catBySlug,
    catByName,
    primaryBranchId,
  } = params;

  return db.$transaction(async (tx) => {
    const createdProductIds: string[] = [];
    const createdProducts: Array<{ id: string; sku: string | null; title: string }> = [];

    for (const rec of records) {
      const targetStatus: ProductStatus = forceDraft ? "draft" : rec.status;
      if (targetStatus === "rejected") {
        throw new ValidationError(`Row '${rec.title}' cannot import directly in 'rejected' state.`);
      }

      const rawAttrs = (rec.attributes || {}) as Record<string, unknown>;
      const productTypeLabel = (
        rec.productTypeLabel ||
        (typeof rawAttrs.productTypeLabel === "string" ? rawAttrs.productTypeLabel : "")
      )
        .trim()
        .toLowerCase();
      const subcategoryLabel = (
        rec.subcategoryLabel ||
        (typeof rawAttrs.subcategoryLabel === "string" ? rawAttrs.subcategoryLabel : "")
      )
        .trim()
        .toLowerCase();
      const categoryLabel = (
        rec.categoryLabel ||
        (typeof rawAttrs.categoryLabel === "string" ? rawAttrs.categoryLabel : "")
      )
        .trim()
        .toLowerCase();

      let resolvedCategoryId: string | null = null;
      if (rec.categoryId) {
        const explicitNode = taxonomyCtx.nodeMap.get(rec.categoryId);
        const explicitPath = explicitNode
          ? resolveProductTaxonomy(explicitNode.id, taxonomyCtx.nodeMap)
          : null;
        if (!explicitNode || !explicitNode.isActive || explicitPath?.hasInactiveNode) {
          throw new ValidationError(
            `Product '${rec.title}' references an inactive or non-existent category.`
          );
        }
        resolvedCategoryId = explicitNode.id;
      } else {
        for (const labelCandidate of [productTypeLabel, subcategoryLabel, categoryLabel]) {
          if (!labelCandidate) continue;
          const matched = catBySlug.get(labelCandidate) ?? catByName.get(labelCandidate) ?? null;
          if (matched) {
            resolvedCategoryId = matched;
            break;
          }
        }
      }

      if (targetStatus === "active") {
        if (policy.requireModerationBeforePublish) {
          throw new ValidationError(
            `Row '${rec.title}': Platform policy requires moderation review before publishing. Import as 'draft' or 'pending_review'.`
          );
        }
        const pubCheck = validateProductForPublication(
          {
            title: rec.title,
            categoryId: resolvedCategoryId,
            grossWeight: rec.grossWeight ?? null,
            netWeight: rec.netWeight ?? null,
            imageCount: 0,
            shop: shopRecord,
            categoryIsActive: true,
            categoryHasInactiveAncestor: false,
          },
          policy
        );
        if (!pubCheck.valid) {
          throw new ValidationError(
            `Row '${rec.title}': ${pubCheck.issues[0]?.message || "Publication policy check failed."}`,
            pubCheck.issues
          );
        }
      }

      const cleanAttributes: Record<string, unknown> = { ...rawAttrs };
      delete cleanAttributes.categoryLabel;
      delete cleanAttributes.subcategoryLabel;
      delete cleanAttributes.productTypeLabel;

      const effectiveAttributes = resolveEffectiveAttributesForNode(
        resolvedCategoryId,
        taxonomyCtx.nodeMap,
        taxonomyCtx.bindings,
        taxonomyCtx.defMap,
        { includeInactiveDefinitions: true }
      );

      const attrValidation = validateProductAttributes({
        categoryId: resolvedCategoryId,
        effectiveAttributes,
        allDefinitions: taxonomyCtx.definitions,
        existingValues: [],
        legacyAttributesBag: cleanAttributes,
        enforceRequired: Boolean(resolvedCategoryId),
        tolerantOfUnchangedInactive: false,
      });

      if (!attrValidation.valid) {
        throw new ValidationError(
          `Row '${rec.title}': ${attrValidation.issues[0]?.message || "Attribute validation failed."}`,
          attrValidation.issues
        );
      }

      const normalizedSku = normalizeSku(rec.sku);
      await assertUniqueNormalizedSku(tx, shopId, normalizedSku);

      const modeTracking = resolveStockModeAndTracking({
        stockMode: rec.stockMode,
        trackInventory: rec.trackInventory,
        availabilityStatus: rec.availabilityStatus,
      });

      const effectiveAvailFinal =
        modeTracking.trackInventory && rec.initialStockQuantity === 0
          ? "out_of_stock"
          : rec.availabilityStatus;

      const ts = buildLifecycleTimestampUpdate({
        nextStatus: targetStatus,
        previousStatus: "draft",
        actorId,
      });

      const mergedMetadata: Record<string, unknown> = { ...(rec.metadata || {}) };
      if (rec.purchaseMode) mergedMetadata.purchaseMode = rec.purchaseMode;
      if (typeof rec.customisationAvailable === "boolean") {
        mergedMetadata.customisationAvailable = rec.customisationAvailable;
      }
      if (rec.imageFilenames && rec.imageFilenames.length > 0) {
        mergedMetadata.declaredImageFilenames = rec.imageFilenames;
      }

      const created = await tx.product.create({
        data: {
          shopId,
          categoryId: resolvedCategoryId,
          title: rec.title,
          slug: generateSafeSlug(rec.title),
          description: rec.description ?? null,
          sku: normalizedSku,
          grossWeight: rec.grossWeight != null ? new Prisma.Decimal(rec.grossWeight) : null,
          netWeight: rec.netWeight != null ? new Prisma.Decimal(rec.netWeight) : null,
          status: targetStatus,
          availabilityStatus: effectiveAvailFinal,
          stockMode: modeTracking.stockMode,
          trackInventory: modeTracking.trackInventory,
          fulfilmentOptions: normalizeFulfilmentOption(rec.fulfilmentOptions),
          materialType: rec.materialType ?? null,
          purchaseMode: rec.purchaseMode ?? null,
          compareAtPrice:
            rec.compareAtPrice != null ? new Prisma.Decimal(rec.compareAtPrice) : null,
          fixedPriceInr:
            rec.fixedPriceInr != null
              ? new Prisma.Decimal(rec.fixedPriceInr)
              : rec.price != null
                ? new Prisma.Decimal(rec.price)
                : null,
          sameDayEligible: Boolean(rec.sameDayEligible),
          customisable: Boolean(rec.customisationAvailable),
          styleTags: (rec.styleTags ?? []) as Prisma.InputJsonValue,
          occasionTags: (rec.occasionTags ?? []) as Prisma.InputJsonValue,
          publishedAt: ts.publishedAt,
          inactiveAt: ts.inactiveAt,
          archivedAt: ts.archivedAt,
          submittedForReviewAt: ts.submittedForReviewAt,
          rejectedAt: ts.rejectedAt,
          updatedBy: actorId,
          attributes: attrValidation.derivedLegacyJson as Prisma.InputJsonValue,
          pricing: (rec.pricing || {}) as Prisma.InputJsonValue,
          metadata: mergedMetadata as Prisma.InputJsonValue,
        },
        select: { id: true, sku: true, title: true },
      });

      await persistValidatedAttributeValues(tx, created.id, attrValidation);

      // Persist Pricing Profile & Snapshot when pricing data was supplied in spreadsheet
      if (rec.pricingMode || (rec.price != null && rec.price > 0)) {
        const effectivePricingMode =
          rec.pricingMode ?? (rec.price != null && rec.price > 0 ? "manual_fixed" : "quote_only");
        const metalType = mapImportMetalType(rec.metalClassification);
        const purityRaw =
          typeof cleanAttributes.purity === "string" ? cleanAttributes.purity : null;
        const canonicalPurity = canonicalizePurityCode(purityRaw);
        const weightVal = rec.netWeight ?? rec.grossWeight ?? null;

        const profile = await tx.productPricingProfile.create({
          data: {
            productId: created.id,
            shopId,
            pricingMode: effectivePricingMode,
            metalType,
            purityCode: canonicalPurity,
            netMetalWeight: weightVal != null ? new Prisma.Decimal(weightVal) : null,
            makingChargeType: "fixed",
            makingChargeValue: new Prisma.Decimal(0),
            wastageType: "none",
            wastageValue: new Prisma.Decimal(0),
            stoneValue: new Prisma.Decimal(0),
            otherCharges: new Prisma.Decimal(0),
            manualSellingPrice:
              effectivePricingMode === "manual_fixed" && rec.price != null
                ? new Prisma.Decimal(rec.price)
                : null,
            manualOverrideReason:
              effectivePricingMode === "manual_fixed" ? "Bulk spreadsheet catalogue import" : null,
            manualSetBy: effectivePricingMode === "manual_fixed" ? actorId : null,
            manualSetAt: effectivePricingMode === "manual_fixed" ? new Date() : null,
            preferredRateType: "PLATFORM_DEFAULT",
            localPremiumPerGram: new Prisma.Decimal(0),
            currency: "INR",
          },
        });

        await recalculateProductPriceSnapshot(tx, profile);
      }

      // Create opening stock record & audited ledger movement if quantity was specified
      if (
        modeTracking.trackInventory &&
        rec.initialStockQuantity !== undefined &&
        rec.initialStockQuantity !== null
      ) {
        const inv = await tx.productInventory.create({
          data: {
            shopId,
            productId: created.id,
            branchId: primaryBranchId,
            quantityOnHand: rec.initialStockQuantity,
            quantityReserved: 0,
            lowStockThreshold: rec.lowStockThreshold ?? policy.lowStockThresholdDefault,
          },
        });

        if (rec.initialStockQuantity > 0) {
          await tx.inventoryMovement.create({
            data: {
              shopId,
              productId: created.id,
              inventoryItemId: inv.id,
              branchId: primaryBranchId,
              movementType: "initial_seed",
              quantityDelta: rec.initialStockQuantity,
              reservedDelta: 0,
              beforeOnHand: 0,
              afterOnHand: rec.initialStockQuantity,
              beforeReserved: 0,
              afterReserved: 0,
              reason: "Opening stock entered during bulk spreadsheet import",
              referenceCode: normalizedSku || undefined,
              actorId,
            },
          });
        }
      }

      createdProductIds.push(created.id);
      createdProducts.push({
        id: created.id,
        sku: created.sku,
        title: created.title,
      });
    }

    await tx.auditLog.create({
      data: {
        actorId,
        actorRole,
        action: "catalogue.bulk_import",
        entityType: "shop",
        entityId: shopId,
        shopId,
        reason: auditReason,
        afterState: { importedCount: createdProductIds.length },
      },
    });

    return { createdProductIds, createdProducts };
  });
}

async function loadBulkImportContext(shopId: string) {
  const [policy, taxonomyCtx, shopRecord, primaryBranch] = await Promise.all([
    getCatalogueInventoryPolicy(db),
    loadTaxonomyCatalog(db, {
      includeInactiveCategories: true,
      includeInactiveAttributes: true,
    }),
    db.shop.findUnique({
      where: { id: shopId },
      select: { verificationStatus: true, sellingStatus: true },
    }),
    db.shopBranch.findFirst({
      where: { shopId, status: "active" },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      select: { id: true },
    }),
  ]);

  if (!shopRecord) {
    throw new NotFoundError("Showroom");
  }

  const catBySlug = new Map<string, string>();
  const catByName = new Map<string, string>();
  for (const node of taxonomyCtx.nodes) {
    const pathInfo = resolveProductTaxonomy(node.id, taxonomyCtx.nodeMap);
    if (!node.isActive || pathInfo.hasInactiveNode) continue;
    catBySlug.set(node.slug.toLowerCase(), node.id);
    if (!catByName.has(node.name.toLowerCase())) {
      catByName.set(node.name.toLowerCase(), node.id);
    }
  }

  return {
    policy,
    taxonomyCtx,
    shopRecord,
    catBySlug,
    catByName,
    primaryBranchId: primaryBranch?.id ?? null,
  };
}

/**
 * Commits a batch of validated staged records (max 50 per batch) cleanly so large
 * catalogues (hundreds/thousands of SKUs) process reliably with live progress feedback.
 */
export async function executeBulkCatalogueImportBatchAction(
  shopId: string,
  input: {
    records: StagedProductRecord[];
    forceDraft?: boolean;
    batchNumber?: number;
    totalBatches?: number;
  }
): Promise<
  ActionResponse<{
    importedCount: number;
    createdProductIds: string[];
    createdProducts: Array<{ id: string; sku: string | null; title: string }>;
  }>
> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.import");
    const actorRole = resolveActorRole(session, shopId);
    await assertCanBulkImport(shopId);

    if (!Array.isArray(input.records) || input.records.length === 0) {
      throw new ValidationError("Batch must include at least one validated product row.");
    }
    if (input.records.length > 50) {
      throw new ValidationError("Each import batch is capped at 50 rows for transactional safety.");
    }

    const ctx = await loadBulkImportContext(shopId);
    const batchLabel =
      input.batchNumber && input.totalBatches
        ? ` (batch ${input.batchNumber}/${input.totalBatches})`
        : "";

    const result = await persistBulkStagedProductBatch({
      shopId,
      actorId: session.user.id,
      actorRole,
      records: input.records,
      forceDraft: input.forceDraft,
      auditReason: `Bulk spreadsheet import committed ${input.records.length} products${batchLabel}`,
      ...ctx,
    });

    return successResponse({
      importedCount: result.createdProductIds.length,
      createdProductIds: result.createdProductIds,
      createdProducts: result.createdProducts,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    logger.error("Bulk catalogue batch import execution error", mapped, { shopId });
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Validates and commits valid CSV/XLSX catalogue rows into PostgreSQL in safe 25-row
 * atomic batches, creating pricing snapshots, inventory opening balances, and taxonomy attributes.
 */
export async function executeBulkCatalogueImportAction(
  shopId: string,
  csvContentOrInput: string | { csvContent?: string; xlsxBase64?: string; forceDraft?: boolean }
): Promise<
  ActionResponse<{
    importedCount: number;
    errorCount: number;
    createdProductIds: string[];
    createdProducts: Array<{ id: string; sku: string | null; title: string }>;
    preview: ImportPreviewResult;
  }>
> {
  try {
    const session = await assertOperationPermission(shopId, "catalogue.import");
    const actorRole = resolveActorRole(session, shopId);
    await assertCanBulkImport(shopId);

    const isStringInput = typeof csvContentOrInput === "string";
    const csvContent = isStringInput ? csvContentOrInput : csvContentOrInput.csvContent;
    const xlsxBytes =
      !isStringInput && csvContentOrInput.xlsxBase64
        ? new Uint8Array(Buffer.from(csvContentOrInput.xlsxBase64, "base64"))
        : undefined;
    const forceDraft = !isStringInput ? Boolean(csvContentOrInput.forceDraft) : false;

    if (!xlsxBytes && (!csvContent || typeof csvContent !== "string")) {
      throw new ValidationError("CSV or XLSX content is required for bulk import.");
    }

    const basePreview = validateCatalogueSpreadsheet(
      { csvText: csvContent, xlsxBytes },
      { forceDraft }
    );
    const preview = await enrichImportPreviewWithShopSkuChecks(shopId, basePreview);
    if (preview.stagedRecords.length === 0) {
      throw new ValidationError(
        preview.errorCount > 0
          ? preview.rowErrors[0]?.error || "No valid rows found to import. Please fix the validation errors."
          : "Spreadsheet contains no data rows to import.",
        preview.rowErrors.slice(0, 10).map((e) => ({
          field: e.field,
          code: "CSV_ROW_ERROR",
          message: `Row ${e.rowIndex}: ${e.error}`,
        }))
      );
    }

    const ctx = await loadBulkImportContext(shopId);
    const CHUNK_SIZE = 25;
    const createdProductIds: string[] = [];
    const createdProducts: Array<{ id: string; sku: string | null; title: string }> = [];

    for (let i = 0; i < preview.stagedRecords.length; i += CHUNK_SIZE) {
      const slice = preview.stagedRecords.slice(i, i + CHUNK_SIZE);
      const batchResult = await persistBulkStagedProductBatch({
        shopId,
        actorId: session.user.id,
        actorRole,
        records: slice,
        forceDraft,
        auditReason: `Bulk CSV/XLSX import committed ${slice.length} products (${preview.errorCount} rows skipped overall)`,
        ...ctx,
      });
      createdProductIds.push(...batchResult.createdProductIds);
      createdProducts.push(...batchResult.createdProducts);
    }

    logger.info("Bulk catalogue import committed", {
      shopId,
      userId: session.user.id,
      importedCount: createdProductIds.length,
    });

    return successResponse({
      importedCount: createdProductIds.length,
      errorCount: preview.errorCount,
      createdProductIds,
      createdProducts,
      preview,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    logger.error("Bulk catalogue import execution error", mapped, { shopId });
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
