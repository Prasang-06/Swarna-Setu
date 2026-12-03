// =============================================================================
// AURIVON — MODULE 09B: SHIPPING & SERVICEABILITY ENGINE
// Strict Non-Fabricating Shipping Calculator & Eligibility Guard
// =============================================================================

import "server-only";
import { db } from "@/lib/db";
import { ValidationError } from "@/lib/errors/app-error";
import type { ShippingCalculationResult, ShopDeliverySettingDTO } from "./types";

export interface CalculateOrderShippingParams {
  shopId: string;
  destinationPincode: string;
  orderSubtotal: number;
  items?: Array<{ weightGrams?: number | null; quantity: number }>;
}

export function serializeShopDeliverySettings(row: any): ShopDeliverySettingDTO {
  return {
    id: row.id,
    shopId: row.shopId,
    isEnabled: row.isEnabled,
    rateType: row.rateType,
    baseCharge: row.baseCharge !== null ? Number(row.baseCharge) : null,
    freeShippingThreshold: row.freeShippingThreshold !== null ? Number(row.freeShippingThreshold) : null,
    serviceablePincodes: Array.isArray(row.serviceablePincodes) ? (row.serviceablePincodes as string[]) : [],
    allowAllPincodes: row.allowAllPincodes,
    handlingDays: row.handlingDays,
    courierPartner: row.courierPartner,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Validates delivery eligibility and calculates applicable shipping fees based on
 * genuine showroom configuration. Never fabricates zero or invented rates.
 */
export async function calculateOrderShipping(
  params: CalculateOrderShippingParams
): Promise<ShippingCalculationResult> {
  const { shopId, destinationPincode, orderSubtotal } = params;

  // 1. Verify showroom delivery enablement
  const shop = await db.shop.findUnique({
    where: { id: shopId },
    select: {
      id: true,
      displayName: true,
      deliveryEnabled: true,
      deliveryMinOrderValue: true,
      deliveryMaxOrderValue: true,
      deliverySettings: true,
    },
  });

  if (!shop) {
    throw new ValidationError("Showroom not found.");
  }

  if (!shop.deliveryEnabled) {
    throw new ValidationError(
      `Showroom '${shop.displayName}' currently does not offer home delivery. Please select showroom collection.`
    );
  }

  if (shop.deliveryMinOrderValue && orderSubtotal < Number(shop.deliveryMinOrderValue)) {
    throw new ValidationError(
      `Minimum order value for home delivery from this showroom is ₹${Number(shop.deliveryMinOrderValue).toLocaleString("en-IN")}. Current subtotal: ₹${orderSubtotal.toLocaleString("en-IN")}.`
    );
  }

  if (shop.deliveryMaxOrderValue && orderSubtotal > Number(shop.deliveryMaxOrderValue)) {
    throw new ValidationError(
      `Order subtotal (₹${orderSubtotal.toLocaleString("en-IN")}) exceeds the maximum insured courier limit of ₹${Number(shop.deliveryMaxOrderValue).toLocaleString("en-IN")}. For high-value jewellery safety, please choose showroom collection.`
    );
  }

  // 2. Resolve delivery configuration
  const settings = shop.deliverySettings;
  if (!settings || !settings.isEnabled) {
    throw new ValidationError(
      `Home delivery configuration for '${shop.displayName}' is currently unavailable or disabled. Please select showroom collection.`
    );
  }

  // 3. Serviceability check
  const pincodes = Array.isArray(settings.serviceablePincodes)
    ? (settings.serviceablePincodes as string[])
    : [];

  if (!settings.allowAllPincodes) {
    if (pincodes.length === 0) {
      throw new ValidationError(
        `Showroom '${shop.displayName}' has not configured serviceable delivery PIN codes. Please select showroom collection.`
      );
    }
    if (!pincodes.includes(destinationPincode)) {
      throw new ValidationError(
        `Delivery is currently not available to PIN code ${destinationPincode} for showroom '${shop.displayName}'.`
      );
    }
  }

  // 4. Rate calculation (Zero fabrication rule)
  if (settings.rateType === "unconfigured" || settings.rateType === "pending_quotation") {
    throw new ValidationError(
      `Shipping charges for '${shop.displayName}' are pending quotation or unconfigured. Please contact the showroom or choose showroom collection.`
    );
  }

  let finalShippingCharge = 0;

  if (settings.rateType === "free") {
    finalShippingCharge = 0;
  } else if (
    settings.freeShippingThreshold !== null &&
    orderSubtotal >= Number(settings.freeShippingThreshold)
  ) {
    finalShippingCharge = 0;
  } else if (settings.rateType === "flat_rate") {
    if (settings.baseCharge === null) {
      throw new ValidationError(
        `Showroom '${shop.displayName}' has flat-rate delivery enabled without a configured base charge amount.`
      );
    }
    finalShippingCharge = Number(settings.baseCharge);
  } else {
    // Other tiered rates require explicit base charge
    if (settings.baseCharge === null) {
      throw new ValidationError(
        `Showroom '${shop.displayName}' has not configured a valid shipping rate.`
      );
    }
    finalShippingCharge = Number(settings.baseCharge);
  }

  const estimatedDays = (settings.handlingDays || 2) + 3; // handling days + standard transit

  return {
    isAvailable: true,
    shippingCharge: finalShippingCharge,
    rateType: settings.rateType as any,
    estimatedDays,
    courierName: settings.courierPartner || "Authorized Jeweller Dispatch",
  };
}
