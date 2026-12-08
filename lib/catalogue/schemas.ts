import { z } from "zod";
import { PRODUCT_MATERIAL_TYPES } from "./materials";

/**
 * Policy-Configurable Validation Schemas for Jewellery Product Catalogue (Module 05A + 05B).
 *
 * GOVERNANCE INVARIANTS:
 * 1. grossWeight is optional to accommodate non-weight items (gift cards, watches).
 * 2. netWeight cannot exceed grossWeight when both are specified.
 * 3. status defaults to 'draft' and validates against the 6-state lifecycle enum.
 * 4. sku is trimmed + uppercased; shop-scoped normalized uniqueness is enforced at both app & PG layers.
 * 5. attributes and pricing remain backward-compatible alongside typed Module 05A attributes & pricing profiles.
 */

export const productStatusEnum = z.enum([
  "draft",
  "pending_review",
  "rejected",
  "active",
  "inactive",
  "archived",
]);
export type ProductStatus = z.infer<typeof productStatusEnum>;

export const productAvailabilityEnum = z.enum([
  "available",
  "unavailable",
  "out_of_stock",
  "reserved",
  "made_to_order",
  "in_stock",
  "low_stock",
  "custom_order",
  "on_enquiry",
]);
export type ProductAvailability = z.infer<typeof productAvailabilityEnum>;

export const productStockModeEnum = z.enum([
  "standard",
  "made_to_order",
  "custom_order",
  "on_enquiry",
  "unquantified",
]);
export type ProductStockModeSchema = z.infer<typeof productStockModeEnum>;

export const productFulfilmentEnum = z.enum([
  "collect_only",
  "deliver_only",
  "both",
]);
export type ProductFulfilmentSchema = z.infer<typeof productFulfilmentEnum>;

export const productPurchaseModeEnum = z.enum([
  "direct_buy",
  "quote_only",
  "both",
]);
export type ProductPurchaseModeSchema = z.infer<typeof productPurchaseModeEnum>;

export const SKU_FORMAT_REGEX = /^[A-Za-z0-9][A-Za-z0-9._/-]{1,63}$/;

export function normalizeSku(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.toUpperCase();
}

export function validateNormalizedSku(raw: string | null | undefined): {
  ok: boolean;
  normalized: string | null;
  error?: string;
} {
  const normalized = normalizeSku(raw);
  if (normalized === null) {
    return { ok: true, normalized: null };
  }
  if (normalized.length < 2 || normalized.length > 64 || !SKU_FORMAT_REGEX.test(normalized)) {
    return {
      ok: false,
      normalized: null,
      error:
        "SKU must be 2-64 characters, start with a letter or digit, and use only letters, digits, '.', '_', '/', or '-'.",
    };
  }
  return { ok: true, normalized };
}

export function validatePhysicalWeights(
  grossWeight?: number | null,
  netWeight?: number | null
): { valid: boolean; message?: string } {
  if (
    typeof grossWeight === "number" &&
    typeof netWeight === "number" &&
    Number.isFinite(grossWeight) &&
    Number.isFinite(netWeight) &&
    netWeight > grossWeight
  ) {
    return {
      valid: false,
      message: "Net weight cannot exceed gross weight.",
    };
  }
  return { valid: true };
}

export function resolveStockModeAndTracking(input: {
  stockMode?: ProductStockModeSchema;
  trackInventory?: boolean;
  availabilityStatus?: ProductAvailability;
}): { stockMode: ProductStockModeSchema; trackInventory: boolean } {
  let mode: ProductStockModeSchema =
    input.stockMode ??
    (input.availabilityStatus === "made_to_order"
      ? "made_to_order"
      : input.availabilityStatus === "custom_order"
        ? "custom_order"
        : input.availabilityStatus === "on_enquiry"
          ? "on_enquiry"
          : input.trackInventory === false
            ? "unquantified"
            : "standard");

  if (mode === "standard" && input.trackInventory === false) {
    mode = "unquantified";
  }

  const trackInventory = mode === "standard";
  return { stockMode: mode, trackInventory };
}

const attributeEntryInputSchema = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.array(z.string()),
  z.null(),
  z.object({
    value: z.union([z.string(), z.number().finite(), z.boolean(), z.array(z.string()), z.null()]),
    unit: z.string().trim().max(24).optional().nullable(),
  }),
]);

export const productMaterialEnum = z.enum(PRODUCT_MATERIAL_TYPES);
export type ProductMaterialSchema = z.infer<typeof productMaterialEnum>;

export const productVariantInputSchema = z.object({
  id: z.string().uuid().optional(),
  sku: z.string().trim().max(64).optional().nullable(),
  title: z.string().trim().min(1, "Variant title is required.").max(120),
  optionName: z.string().trim().max(60).optional().nullable(),
  optionValue: z.string().trim().min(1, "Variant option value is required.").max(80),
  priceInr: z
    .number({ invalid_type_error: "Variant price must be a valid number." })
    .positive("Variant price must be greater than zero.")
    .optional()
    .nullable(),
  compareAtPrice: z
    .number({ invalid_type_error: "Variant compare-at price must be a valid number." })
    .positive("Variant compare-at price must be greater than zero.")
    .optional()
    .nullable(),
  grossWeight: z
    .number()
    .positive("Variant weight must be greater than zero.")
    .optional()
    .nullable(),
  stockQuantity: z.number().int().min(0).max(100000).optional().nullable(),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(0),
});

export type ProductVariantInput = z.infer<typeof productVariantInputSchema>;

export const productCreateSchema = z.object({
  title: z
    .string({ required_error: "Product title is required." })
    .trim()
    .min(2, "Product title must be at least 2 characters.")
    .max(200, "Product title cannot exceed 200 characters."),
  description: z.string().trim().max(5000, "Description cannot exceed 5000 characters.").optional(),
  categoryId: z.string().uuid("Invalid category identifier format.").optional().nullable(),
  sku: z.string().trim().max(100, "SKU cannot exceed 100 characters.").optional().nullable(),
  grossWeight: z
    .number({ invalid_type_error: "Gross weight must be a valid number." })
    .positive("Gross weight must be greater than zero.")
    .optional()
    .nullable(),
  netWeight: z
    .number({ invalid_type_error: "Net weight must be a valid number." })
    .positive("Net weight must be greater than zero.")
    .optional()
    .nullable(),
  status: productStatusEnum.default("draft"),
  availabilityStatus: productAvailabilityEnum.default("available"),
  stockMode: productStockModeEnum.default("standard"),
  trackInventory: z.boolean().default(true),
  fulfilmentOptions: productFulfilmentEnum.default("collect_only"),
  deliveryLeadDays: z.number().int().min(0).max(90).optional().nullable(),
  maxDeliveryRadiusKm: z.number().int().min(1).max(5000).optional().nullable(),
  purchaseMode: productPurchaseModeEnum.optional().nullable(),
  customisationAvailable: z.boolean().optional().nullable(),
  materialType: productMaterialEnum.optional().nullable(),
  compareAtPrice: z
    .number({ invalid_type_error: "Compare-at price must be a valid number." })
    .positive("Compare-at price must be greater than zero.")
    .optional()
    .nullable(),
  fixedPriceInr: z
    .number({ invalid_type_error: "Selling price must be a valid number." })
    .positive("Selling price must be greater than zero.")
    .optional()
    .nullable(),
  sameDayEligible: z.boolean().optional(),
  prepTimeMinutes: z.number().int().min(0).max(10080).optional().nullable(),
  styleTags: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
  occasionTags: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
  lowStockThreshold: z.number().int().min(0).max(10000).optional().nullable(),
  variants: z.array(productVariantInputSchema).max(50).optional(),
  initialStockQuantity: z.number().int().min(0).max(100000).optional().nullable(),
  statusReason: z.string().trim().max(500).optional().nullable(),
  attributes: z.record(z.unknown()).default({}),
  attributeValues: z.record(attributeEntryInputSchema).optional(),
  removeLegacyAttributeIds: z.array(z.string().uuid("Invalid attribute ID format.")).optional(),
  pricing: z.record(z.unknown()).default({}),
  metadata: z.record(z.unknown()).default({}),
});

export type ProductCreateInput = z.infer<typeof productCreateSchema>;

export const productUpdateSchema = productCreateSchema.partial();
export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;

export const productImageInputSchema = z.object({
  storagePath: z.string().min(1, "Storage path is required."),
  altText: z.string().max(255).optional().nullable(),
  sortOrder: z.number().int().default(0),
  isPrimary: z.boolean().default(false),
});

export type ProductImageInput = z.infer<typeof productImageInputSchema>;

export const productLifecycleTransitionSchema = z.object({
  nextStatus: productStatusEnum,
  reason: z.string().trim().max(500, "Reason cannot exceed 500 characters.").optional().nullable(),
});

export const bulkProductLifecycleSchema = z.object({
  productIds: z
    .array(z.string().uuid("Each product identifier must be a valid UUID."))
    .min(1, "Select at least one product.")
    .max(100, "Bulk operations are limited to 100 products at a time."),
  nextStatus: productStatusEnum,
  reason: z.string().trim().max(500).optional().nullable(),
});

export const duplicateProductOptionsSchema = z.object({
  copyImages: z.boolean().default(true),
  customTitle: z.string().trim().min(2).max(200).optional(),
});

export const reorderProductImagesSchema = z.object({
  orderedImageIds: z
    .array(z.string().uuid("Invalid image identifier."))
    .min(1, "At least one image ID is required.")
    .max(50, "Cannot reorder more than 50 images at once."),
});

export interface ShopCatalogueCapabilities {
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canArchive: boolean;
  canImport: boolean;
  canReadInventory: boolean;
  canUpdateInventory: boolean;
  canReadPricing: boolean;
  canManagePricing: boolean;
}
