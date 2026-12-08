// =============================================================================
// AURIVON — MODULE 15: SHARED PRODUCT PRICING & VARIANT PERSISTENCE HELPERS
// Keeps createProductAction, updateProductAction, and bulk import DRY & safe.
// =============================================================================

import "server-only";
import { Prisma } from "@prisma/client";
import type { ProductVariantInput } from "./schemas";
import { normalizeSku } from "./schemas";
import { normalizeProductMaterial, resolvePricingMetalBucket } from "./materials";

export async function syncManualFixedPriceForProduct(
  tx: Prisma.TransactionClient,
  params: {
    productId: string;
    shopId: string;
    actorId: string;
    fixedPriceInr: number;
    materialType?: string | null;
    reason?: string;
  }
): Promise<void> {
  const { productId, shopId, actorId, fixedPriceInr, materialType, reason } = params;
  if (!Number.isFinite(fixedPriceInr) || fixedPriceInr <= 0) return;

  const metalType = resolvePricingMetalBucket(normalizeProductMaterial(materialType));
  const priceDec = new Prisma.Decimal(fixedPriceInr.toFixed(2));
  const existingProfile = await tx.productPricingProfile.findUnique({
    where: { productId },
    select: { id: true, pricingMode: true, metalType: true, currency: true },
  });

  // Preserve dynamic bullion gold profiles unless caller explicitly owns manual_fixed
  const profile = existingProfile
    ? await tx.productPricingProfile.update({
        where: { id: existingProfile.id },
        data: {
          pricingMode: "manual_fixed",
          metalType,
          manualSellingPrice: priceDec,
          manualOverrideReason: reason || "Fixed INR price set via product configuration",
          manualSetBy: actorId,
          manualSetAt: new Date(),
          updatedBy: actorId,
          isPricingActive: true,
        },
        select: { id: true, currency: true, metalType: true, purityCode: true, netMetalWeight: true },
      })
    : await tx.productPricingProfile.create({
        data: {
          productId,
          shopId,
          pricingMode: "manual_fixed",
          metalType,
          manualSellingPrice: priceDec,
          manualOverrideReason: reason || "Fixed INR price set during product creation",
          manualSetBy: actorId,
          manualSetAt: new Date(),
          updatedBy: actorId,
          currency: "INR",
          isPricingActive: true,
        },
        select: { id: true, currency: true, metalType: true, purityCode: true, netMetalWeight: true },
      });

  await tx.productPriceSnapshot.updateMany({
    where: { productId, isCurrent: true },
    data: { isCurrent: false },
  });

  await tx.productPriceSnapshot.create({
    data: {
      productId,
      shopId,
      pricingProfileId: profile.id,
      pricingMode: "manual_fixed",
      isManualPrice: true,
      isStaleRate: false,
      isManualRateSource: false,
      isRateUnavailable: false,
      currency: profile.currency || "INR",
      metalType: profile.metalType,
      purityCode: profile.purityCode,
      netMetalWeight: profile.netMetalWeight,
      manualSellingPrice: priceDec,
      estimatedTotal: priceDec,
      breakdownJson: {
        pricingMode: "manual_fixed",
        isManualPrice: true,
        currency: profile.currency || "INR",
        manualSellingPrice: fixedPriceInr.toFixed(2),
      },
      isCurrent: true,
    },
  });
}

export async function replaceProductVariants(
  tx: Prisma.TransactionClient,
  params: {
    productId: string;
    shopId: string;
    actorId: string;
    variants: ProductVariantInput[];
    defaultLowStockThreshold: number;
    branchId?: string | null;
  }
): Promise<void> {
  const { productId, shopId, actorId, variants, defaultLowStockThreshold, branchId = null } = params;

  const existingVariants = await tx.productVariant.findMany({
    where: { productId, shopId },
    select: { id: true },
  });
  const keepIds = new Set(variants.map((v) => v.id).filter((id): id is string => Boolean(id)));
  const removeIds = existingVariants.map((e) => e.id).filter((id) => !keepIds.has(id));

  if (removeIds.length > 0) {
    await tx.productVariant.updateMany({
      where: { id: { in: removeIds }, shopId },
      data: { isActive: false },
    });
  }

  let hasDefault = variants.some((v) => v.isDefault);

  for (let i = 0; i < variants.length; i++) {
    const v = variants[i];
    const isDefault = v.isDefault || (!hasDefault && i === 0);
    if (isDefault) hasDefault = true;

    const cleanSku = normalizeSku(v.sku ?? null);
    const dataPayload = {
      sku: cleanSku,
      title: v.title.trim(),
      optionName: v.optionName?.trim() || null,
      optionValue: v.optionValue.trim(),
      priceInr:
        v.priceInr !== undefined && v.priceInr !== null
          ? new Prisma.Decimal(Number(v.priceInr).toFixed(2))
          : null,
      compareAtPrice:
        v.compareAtPrice !== undefined && v.compareAtPrice !== null
          ? new Prisma.Decimal(Number(v.compareAtPrice).toFixed(2))
          : null,
      grossWeight:
        v.grossWeight !== undefined && v.grossWeight !== null
          ? new Prisma.Decimal(Number(v.grossWeight).toFixed(3))
          : null,
      isDefault,
      isActive: v.isActive ?? true,
      sortOrder: v.sortOrder ?? i,
    };

    let variantId: string;
    if (v.id && existingVariants.some((e) => e.id === v.id)) {
      const updated = await tx.productVariant.update({
        where: { id: v.id },
        data: dataPayload,
        select: { id: true },
      });
      variantId = updated.id;
    } else {
      const created = await tx.productVariant.create({
        data: {
          ...dataPayload,
          productId,
          shopId,
        },
        select: { id: true },
      });
      variantId = created.id;
    }

    if (typeof v.stockQuantity === "number" && Number.isInteger(v.stockQuantity) && v.stockQuantity >= 0) {
      const existingInv = await tx.productInventory.findFirst({
        where: { productId, shopId, variantId },
        select: { id: true, quantityOnHand: true, quantityReserved: true, branchId: true },
      });
      if (!existingInv) {
        const inv = await tx.productInventory.create({
          data: {
            shopId,
            productId,
            branchId,
            variantId,
            quantityOnHand: v.stockQuantity,
            quantityReserved: 0,
            lowStockThreshold: defaultLowStockThreshold,
            updatedBy: actorId,
          },
          select: { id: true },
        });
        if (v.stockQuantity > 0) {
          await tx.inventoryMovement.create({
            data: {
              shopId,
              productId,
              inventoryItemId: inv.id,
              branchId,
              movementType: "initial_seed",
              quantityDelta: v.stockQuantity,
              reservedDelta: 0,
              beforeOnHand: 0,
              afterOnHand: v.stockQuantity,
              beforeReserved: 0,
              afterReserved: 0,
              reason: `Opening stock for variant '${v.title}'`,
              referenceCode: cleanSku || undefined,
              actorId,
            },
          });
        }
      } else if (existingInv.quantityOnHand !== v.stockQuantity) {
        const delta = v.stockQuantity - existingInv.quantityOnHand;
        await tx.productInventory.update({
          where: { id: existingInv.id },
          data: {
            quantityOnHand: Math.max(existingInv.quantityReserved, v.stockQuantity),
            updatedBy: actorId,
          },
        });
        await tx.inventoryMovement.create({
          data: {
            shopId,
            productId,
            inventoryItemId: existingInv.id,
            branchId: existingInv.branchId,
            movementType: "manual_adjustment",
            quantityDelta: delta,
            reservedDelta: 0,
            beforeOnHand: existingInv.quantityOnHand,
            afterOnHand: Math.max(existingInv.quantityReserved, v.stockQuantity),
            beforeReserved: existingInv.quantityReserved,
            afterReserved: existingInv.quantityReserved,
            reason: `Updated variant '${v.title}' stock from product form`,
            referenceCode: cleanSku || undefined,
            actorId,
          },
        });
      }
    }
  }
}
