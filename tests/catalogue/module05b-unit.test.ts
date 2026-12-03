import { describe, it, expect } from "vitest";
import {
  normalizeSku,
  validateNormalizedSku,
  validatePhysicalWeights,
  resolveStockModeAndTracking,
} from "@/lib/catalogue/schemas";
import {
  canSellerTransitionStatus,
  validateProductForPublication,
  buildLifecycleTimestampUpdate,
} from "@/lib/catalogue/lifecycle";
import {
  isOwnedProductMediaObjectPath,
  validateProductImageAttachment,
  hasValidImageMagicBytes,
} from "@/lib/catalogue/media-security";
import { parseCsvText, validateCatalogueImport } from "@/lib/catalogue/csv-import";
import {
  parseCatalogueInventoryPolicy,
  DEFAULT_CATALOGUE_INVENTORY_POLICY,
} from "@/lib/inventory/policy";
import {
  serializeInventoryItem,
  deriveAvailabilityStatusFromSummary,
  computeInventorySummary,
} from "@/lib/inventory/service";
import {
  inventoryAdjustmentInputSchema,
  branchTransferInputSchema,
  catalogueInventoryPolicyUpdateSchema,
} from "@/lib/inventory/schemas";
import type { CatalogueInventoryPolicyConfig } from "@/lib/inventory/types";

const BASE_POLICY: CatalogueInventoryPolicyConfig = { ...DEFAULT_CATALOGUE_INVENTORY_POLICY };

describe("Module 05B Unit Suite: Catalogue & Inventory Domain Logic", () => {
  describe("SKU Normalization & Physical Weight Validation", () => {
    it("normalizes whitespace and casing for valid SKUs and treats empty strings as null", () => {
      expect(normalizeSku("  aur-ngp-01  ")).toBe("AUR-NGP-01");
      expect(normalizeSku("   ")).toBeNull();
      expect(normalizeSku(null)).toBeNull();
      expect(normalizeSku(undefined)).toBeNull();

      expect(validateNormalizedSku("  gold_22k/ring-09.a ")).toEqual({
        ok: true,
        normalized: "GOLD_22K/RING-09.A",
      });
      expect(validateNormalizedSku("")).toEqual({
        ok: true,
        normalized: null,
      });
    });

    it("rejects malformed, single-character, or disallowed-symbol SKUs", () => {
      expect(validateNormalizedSku("A").ok).toBe(false);
      expect(validateNormalizedSku("-ABC123").ok).toBe(false);
      expect(validateNormalizedSku(".ABC123").ok).toBe(false);
      expect(validateNormalizedSku("ABC 123").ok).toBe(false);
      expect(validateNormalizedSku("A".repeat(65)).ok).toBe(false);
    });

    it("enforces netWeight <= grossWeight while allowing optional nulls", () => {
      expect(validatePhysicalWeights(12.5, 11.2)).toEqual({ valid: true });
      expect(validatePhysicalWeights(12.5, 12.5)).toEqual({ valid: true });
      expect(validatePhysicalWeights(null, 5.0)).toEqual({ valid: true });
      expect(validatePhysicalWeights(10.0, null)).toEqual({ valid: true });

      const invalid = validatePhysicalWeights(10.0, 10.5);
      expect(invalid.valid).toBe(false);
      expect(invalid.message).toMatch(/Net weight cannot exceed gross weight/i);
    });
  });

  describe("Stock Mode & Inventory Tracking Resolution", () => {
    it("maps stockMode and availabilityStatus consistently to trackInventory flags", () => {
      expect(resolveStockModeAndTracking({})).toEqual({
        stockMode: "standard",
        trackInventory: true,
      });
      expect(resolveStockModeAndTracking({ stockMode: "standard", trackInventory: false })).toEqual({
        stockMode: "unquantified",
        trackInventory: false,
      });
      expect(resolveStockModeAndTracking({ stockMode: "made_to_order", trackInventory: true })).toEqual({
        stockMode: "made_to_order",
        trackInventory: false,
      });
      expect(resolveStockModeAndTracking({ availabilityStatus: "custom_order" })).toEqual({
        stockMode: "custom_order",
        trackInventory: false,
      });
      expect(resolveStockModeAndTracking({ availabilityStatus: "on_enquiry" })).toEqual({
        stockMode: "on_enquiry",
        trackInventory: false,
      });
    });
  });

  describe("6-State Product Lifecycle State Machine & Publication Gates", () => {
    const strictModerationPolicy: CatalogueInventoryPolicyConfig = {
      ...BASE_POLICY,
      requireModerationBeforePublish: true,
      requireCategoryForPublish: true,
      requireImageForPublish: true,
    };

    it("prevents sellers from setting 'rejected' and restricts direct publish when moderation is mandatory", () => {
      expect(canSellerTransitionStatus("draft", "rejected", BASE_POLICY).allowed).toBe(false);
      expect(canSellerTransitionStatus("draft", "active", BASE_POLICY).allowed).toBe(true);
      expect(canSellerTransitionStatus("draft", "active", strictModerationPolicy).allowed).toBe(false);
      expect(canSellerTransitionStatus("pending_review", "active", strictModerationPolicy).allowed).toBe(
        false
      );
      expect(canSellerTransitionStatus("pending_review", "inactive", strictModerationPolicy).allowed).toBe(
        false
      );
      expect(canSellerTransitionStatus("pending_review", "draft", strictModerationPolicy).allowed).toBe(
        true
      );
    });

    it("requires restore from archive or resubmission from rejected before activation", () => {
      expect(canSellerTransitionStatus("archived", "active", BASE_POLICY).allowed).toBe(false);
      expect(canSellerTransitionStatus("archived", "pending_review", BASE_POLICY).allowed).toBe(false);
      expect(canSellerTransitionStatus("archived", "draft", BASE_POLICY).allowed).toBe(true);
      expect(canSellerTransitionStatus("archived", "inactive", BASE_POLICY).allowed).toBe(true);

      expect(canSellerTransitionStatus("rejected", "active", BASE_POLICY).allowed).toBe(false);
      expect(canSellerTransitionStatus("rejected", "draft", BASE_POLICY).allowed).toBe(true);
      expect(canSellerTransitionStatus("rejected", "pending_review", BASE_POLICY).allowed).toBe(true);
    });

    it("evaluates configurable publication gates cleanly", () => {
      const failed = validateProductForPublication(
        {
          title: "Kundan Bridal Choker",
          categoryId: null,
          grossWeight: 20,
          netWeight: 22,
          imageCount: 0,
          shop: { verificationStatus: "rejected", sellingStatus: "suspended" },
          categoryIsActive: true,
        },
        strictModerationPolicy
      );

      expect(failed.valid).toBe(false);
      const codes = failed.issues.map((i) => i.code);
      expect(codes).toContain("SHOP_SUSPENDED_OR_REJECTED");
      expect(codes).toContain("INVALID_WEIGHT_RELATION");
      expect(codes).toContain("CATEGORY_REQUIRED_FOR_PUBLISH");
      expect(codes).toContain("IMAGE_REQUIRED_FOR_PUBLISH");

      const inactiveCat = validateProductForPublication(
        {
          title: "Kundan Choker",
          categoryId: "11111111-1111-1111-1111-111111111111",
          grossWeight: 22,
          netWeight: 20,
          imageCount: 1,
          shop: { verificationStatus: "verified", sellingStatus: "active" },
          categoryIsActive: false,
          categoryHasInactiveAncestor: false,
        },
        strictModerationPolicy
      );
      expect(inactiveCat.valid).toBe(false);
      expect(inactiveCat.issues[0]?.code).toBe("INACTIVE_CATEGORY");

      const existingInactiveAllowed = validateProductForPublication(
        {
          title: "Kundan Choker",
          categoryId: "11111111-1111-1111-1111-111111111111",
          grossWeight: 22,
          netWeight: 20,
          imageCount: 1,
          shop: { verificationStatus: "verified", sellingStatus: "active" },
          categoryIsActive: false,
          categoryHasInactiveAncestor: true,
        },
        strictModerationPolicy,
        { allowExistingInactiveCategory: true }
      );
      expect(existingInactiveAllowed.valid).toBe(true);
    });

    it("computes deterministic lifecycle timestamps and statusReason preservation", () => {
      const actorId = "22222222-2222-2222-2222-222222222222";
      const reviewTs = buildLifecycleTimestampUpdate({
        nextStatus: "pending_review",
        previousStatus: "draft",
        actorId,
        reason: "Ready for moderation",
      });
      expect(reviewTs.submittedForReviewAt).toBeInstanceOf(Date);
      expect(reviewTs.rejectedAt).toBeNull();

      const rejTs = buildLifecycleTimestampUpdate({
        nextStatus: "rejected",
        previousStatus: "pending_review",
        actorId,
        reason: "Blurred hallmark image",
        existing: {
          publishedAt: null,
          inactiveAt: null,
          archivedAt: null,
          submittedForReviewAt: reviewTs.submittedForReviewAt,
          rejectedAt: null,
          statusReason: null,
        },
      });
      expect(rejTs.rejectedAt).toBeInstanceOf(Date);
      expect(rejTs.statusReason).toBe("Blurred hallmark image");

      const backToDraftTs = buildLifecycleTimestampUpdate({
        nextStatus: "draft",
        previousStatus: "rejected",
        actorId,
        existing: {
          publishedAt: null,
          inactiveAt: null,
          archivedAt: null,
          submittedForReviewAt: reviewTs.submittedForReviewAt,
          rejectedAt: rejTs.rejectedAt,
          statusReason: rejTs.statusReason,
        },
      });
      expect(backToDraftTs.statusReason).toBe("Blurred hallmark image");

      const activeTs = buildLifecycleTimestampUpdate({
        nextStatus: "active",
        previousStatus: "pending_review",
        actorId,
      });
      expect(activeTs.publishedAt).toBeInstanceOf(Date);
      expect(activeTs.rejectedAt).toBeNull();
      expect(activeTs.archivedAt).toBeNull();
    });
  });

  describe("Product Media Path Security & Magic Byte Verification", () => {
    const shopId = "11111111-1111-4111-8111-111111111111";
    const otherShopId = "22222222-2222-4222-8222-222222222222";
    const productId = "33333333-3333-4333-8333-333333333333";

    it("accepts only own showroom product media paths or allowlisted HTTPS URLs", () => {
      const ownPath = `/api/media/shops/${shopId}/products/${productId}/hero-01.webp`;
      expect(isOwnedProductMediaObjectPath(shopId, productId, ownPath)).toBe(
        `shops/${shopId}/products/${productId}/hero-01.webp`
      );
      expect(validateProductImageAttachment(shopId, productId, ownPath)).toEqual({
        valid: true,
        normalizedPath: ownPath,
      });

      const unsplash = "https://images.unsplash.com/photo-1611652022419-a9419f74343d?w=800";
      expect(validateProductImageAttachment(shopId, productId, unsplash).valid).toBe(true);
    });

    it("blocks cross-shop paths, KYC paths, traversal sequences, and unsafe schemes", () => {
      const crossShop = `/api/media/shops/${otherShopId}/products/${productId}/stolen.jpg`;
      expect(isOwnedProductMediaObjectPath(shopId, productId, crossShop)).toBeNull();
      expect(validateProductImageAttachment(shopId, productId, crossShop).valid).toBe(false);

      expect(
        validateProductImageAttachment(shopId, productId, `/api/kyc/shops/${shopId}/pan.jpg`).valid
      ).toBe(false);
      expect(
        validateProductImageAttachment(
          shopId,
          productId,
          `/api/media/shops/${shopId}/../${otherShopId}/products/${productId}/a.jpg`
        ).valid
      ).toBe(false);
      expect(validateProductImageAttachment(shopId, productId, "javascript:alert(1)").valid).toBe(
        false
      );
      expect(validateProductImageAttachment(shopId, productId, "data:image/png;base64,abc").valid).toBe(
        false
      );
      expect(
        validateProductImageAttachment(shopId, productId, "http://images.unsplash.com/a.jpg").valid
      ).toBe(false);
      expect(
        validateProductImageAttachment(shopId, productId, "https://evil.example.com/payload.png").valid
      ).toBe(false);
    });

    it("validates JPEG, PNG, and WebP file signatures accurately", () => {
      const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
      const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
      const webpBytes = new Uint8Array([
        0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
      ]);
      const fakeBytes = new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x3e, 0, 0, 0, 0, 0, 0, 0]);

      expect(hasValidImageMagicBytes(jpegBytes, "image/jpeg")).toBe(true);
      expect(hasValidImageMagicBytes(jpegBytes, "image/png")).toBe(false);
      expect(hasValidImageMagicBytes(pngBytes, "image/png")).toBe(true);
      expect(hasValidImageMagicBytes(webpBytes, "image/webp")).toBe(true);
      expect(hasValidImageMagicBytes(fakeBytes, "image/png")).toBe(false);
      expect(hasValidImageMagicBytes(new Uint8Array([0xff, 0xd8, 0xff]), "image/jpeg")).toBe(false);
    });
  });

  describe("CSV Bulk Import Parser & Validation Rules", () => {
    it("parses quoted cells, normalizes stockMode & SKUs, and flags intra-CSV duplicates & weight violations", () => {
      const csv = [
        "title,sku,grossWeight,netWeight,stockMode,status,purity,metalType",
        '"Heritage Necklace, Antique", aur-ngp-101 ,32.5,30.0,standard,draft,22K,Gold',
        "Bridal Bangle,AUR-NGP-101,18.0,17.0,made_to_order,draft,22K,Gold",
        "Heavy Ring,aur-ngp-102,5.0,6.2,standard,draft,18K,Gold",
      ].join("\n");

      const parsed = parseCsvText(csv);
      expect(parsed).toHaveLength(3);
      expect(parsed[0].title).toBe("Heritage Necklace, Antique");

      const preview = validateCatalogueImport(csv);
      expect(preview.totalRows).toBe(3);
      expect(preview.validCount).toBe(1);
      expect(preview.errorCount).toBe(2);
      expect(preview.isAllValid).toBe(false);

      expect(preview.stagedRecords[0].sku).toBe("AUR-NGP-101");
      expect(preview.stagedRecords[0].stockMode).toBe("standard");
      expect(preview.stagedRecords[0].trackInventory).toBe(true);

      expect(preview.rowErrors[0]).toMatchObject({
        rowIndex: 3,
        field: "sku",
      });
      expect(preview.rowErrors[0].error).toMatch(/Duplicate SKU 'AUR-NGP-101'/i);

      expect(preview.rowErrors[1]).toMatchObject({
        rowIndex: 4,
        field: "netWeight",
      });
    });

    it("resolves non-tracked stock modes accurately in CSV staging", () => {
      const csv = [
        "title,sku,stockMode,availabilityStatus",
        "Bespoke Jadau Haathphool,JAD-001,made_to_order,made_to_order",
        "Bespoke Crown,CRN-002,on_enquiry,on_enquiry",
      ].join("\n");

      const preview = validateCatalogueImport(csv);
      expect(preview.isAllValid).toBe(true);
      expect(preview.stagedRecords[0].trackInventory).toBe(false);
      expect(preview.stagedRecords[1].stockMode).toBe("on_enquiry");
      expect(preview.stagedRecords[1].trackInventory).toBe(false);
    });
  });

  describe("Inventory Calculations, Policy Parsing & Input Schemas", () => {
    it("parses platform policy safely with fallback defaults", () => {
      expect(parseCatalogueInventoryPolicy(null)).toEqual(DEFAULT_CATALOGUE_INVENTORY_POLICY);
      expect(
        parseCatalogueInventoryPolicy({
          lowStockThresholdDefault: -5,
          requireModerationBeforePublish: "invalid",
          requireCategoryForPublish: true,
        })
      ).toEqual({
        ...DEFAULT_CATALOGUE_INVENTORY_POLICY,
        lowStockThresholdDefault: 2,
        requireModerationBeforePublish: false,
        requireCategoryForPublish: true,
      });
    });

    it("computes multi-location inventory summaries and derives product availability states", () => {
      const now = new Date("2026-11-10T10:00:00Z");
      const shopId = "11111111-1111-4111-8111-111111111111";
      const productId = "33333333-3333-4333-8333-333333333333";

      const unassigned = serializeInventoryItem(
        {
          id: "44444444-4444-4444-8444-444444444444",
          shopId,
          productId,
          branchId: null,
          quantityOnHand: 3,
          quantityReserved: 2,
          quantityAvailable: 1,
          lowStockThreshold: 1,
          binLocation: "SAFE-A",
          updatedBy: null,
          createdAt: now,
          updatedAt: now,
        },
        BASE_POLICY
      );
      expect(unassigned.isLowStock).toBe(true);
      expect(unassigned.isOutOfStock).toBe(false);

      const branchItem = serializeInventoryItem(
        {
          id: "55555555-5555-4555-8555-555555555555",
          shopId,
          productId,
          branchId: "66666666-6666-4666-8666-666666666666",
          quantityOnHand: 2,
          quantityReserved: 2,
          quantityAvailable: 0,
          lowStockThreshold: null,
          binLocation: "VITRINE-1",
          updatedBy: null,
          createdAt: now,
          updatedAt: now,
          branch: {
            id: "66666666-6666-4666-8666-666666666666",
            name: "Dharampeth Flagship",
            status: "active",
          },
        },
        BASE_POLICY
      );
      expect(branchItem.isOutOfStock).toBe(true);
      expect(branchItem.effectiveLowStockThreshold).toBe(2);

      const summary = computeInventorySummary(
        { trackInventory: true, stockMode: "standard", availabilityStatus: "in_stock" },
        [unassigned, branchItem],
        BASE_POLICY
      );
      expect(summary.totalOnHand).toBe(5);
      expect(summary.totalReserved).toBe(4);
      expect(summary.totalAvailable).toBe(1);
      expect(summary.branchCount).toBe(1);
      expect(summary.unassignedAvailable).toBe(1);
      expect(summary.isLowStock).toBe(true);
      expect(summary.derivedAvailabilityStatus).toBe("low_stock");

      expect(
        deriveAvailabilityStatusFromSummary({
          stockMode: "standard",
          trackInventory: true,
          totalOnHand: 3,
          totalReserved: 3,
          totalAvailable: 0,
          isLowStock: false,
        })
      ).toBe("reserved");

      expect(
        deriveAvailabilityStatusFromSummary({
          stockMode: "standard",
          trackInventory: true,
          totalOnHand: 0,
          totalReserved: 0,
          totalAvailable: 0,
          isLowStock: false,
        })
      ).toBe("out_of_stock");

      expect(
        deriveAvailabilityStatusFromSummary({
          stockMode: "unquantified",
          trackInventory: false,
          totalOnHand: 0,
          totalReserved: 0,
          totalAvailable: 0,
          isLowStock: false,
        })
      ).toBeNull();
    });

    it("enforces mandatory reasons on adjustment, transfer, and policy Zod schemas", () => {
      expect(
        inventoryAdjustmentInputSchema.safeParse({
          action: "restock",
          quantity: 5,
          reason: "x",
        }).success
      ).toBe(false);

      expect(
        branchTransferInputSchema.safeParse({
          fromBranchId: null,
          toBranchId: "66666666-6666-4666-8666-666666666666",
          quantity: 0,
          reason: "Move stock",
        }).success
      ).toBe(false);

      expect(
        catalogueInventoryPolicyUpdateSchema.safeParse({
          lowStockThresholdDefault: 3,
          requireModerationBeforePublish: false,
          requireCategoryForPublish: false,
          requireImageForPublish: false,
          allowPublicDisplayWhenOutOfStock: true,
          autoDeriveAvailabilityFromInventory: true,
          reason: "OK",
        }).success
      ).toBe(false);
    });
  });
});

