// =============================================================================
// AURIVON — MODULE 15 / 09B: CENTRAL SAME-DAY & DELIVERY ELIGIBILITY ENGINE
// Zero fabrication: Same-day delivery is offered ONLY when product ready stock,
// shop configuration, zone/PIN coverage, IST cut-off time, and delivery partner
// availability all pass strictly.
// =============================================================================

import type { DeliveryEligibilityResult, DeliveryRateType } from "./types";

export interface DeliveryEligibilityInput {
  product: {
    status: string;
    availabilityStatus: string;
    stockMode: string;
    fulfilmentOptions: string;
    sameDayEligible: boolean;
    prepTimeMinutes?: number | null;
    deliveryLeadDays?: number | null;
    purchaseMode?: string | null;
    inStock?: boolean;
  };
  shop: {
    displayName: string;
    deliveryEnabled: boolean;
    deliveryMinOrderValue?: number | null;
    deliveryMaxOrderValue?: number | null;
  };
  shopSettings: {
    isEnabled: boolean;
    rateType: DeliveryRateType | string;
    baseCharge: number | null;
    freeShippingThreshold: number | null;
    serviceablePincodes: string[];
    allowAllPincodes: boolean;
    handlingDays: number;
    courierPartner: string | null;
    sameDayEnabled: boolean;
    sameDayCutoffTime: string | null;
    sameDayFee: number | null;
    sameDayFreeThreshold: number | null;
    sameDayPrepMinutes: number;
    sameDayPincodes: string[];
    deliverySuspended: boolean;
    suspensionReason?: string | null;
  } | null;
  destinationPincode?: string | null;
  orderSubtotal?: number | null;
  zones?: Array<{
    zoneName: string;
    pincodes: string[];
    sameDaySupported: boolean;
    isActive: boolean;
  }>;
  partnerConfigured?: boolean;
  now?: Date;
}

const NON_READY_STOCK_STATUSES = new Set([
  "out_of_stock",
  "unavailable",
  "reserved",
  "made_to_order",
  "custom_order",
  "on_enquiry",
]);

const CUSTOM_MODES = new Set(["made_to_order", "custom_order", "on_enquiry"]);

/**
 * Computes current wall-clock time in India Standard Time (Asia/Kolkata) and checks
 * whether the current minute-of-day is strictly before the configured cutoff HH:MM.
 */
export function isBeforeIstCutoff(
  cutoffHHMM: string | null | undefined,
  now: Date = new Date()
): { isBefore: boolean; formattedCutoff: string; currentIstHHMM: string } {
  const cleanCutoff =
    cutoffHHMM && /^([01]\d|2[0-3]):[0-5]\d$/.test(cutoffHHMM.trim())
      ? cutoffHHMM.trim()
      : "16:00";

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minStr = parts.find((p) => p.type === "minute")?.value ?? "00";
  const currentMinutes = Number(hourStr) * 60 + Number(minStr);
  const [cutH, cutM] = cleanCutoff.split(":").map(Number);
  const cutoffMinutes = cutH * 60 + cutM;

  return {
    isBefore: currentMinutes < cutoffMinutes,
    formattedCutoff: cleanCutoff,
    currentIstHHMM: `${hourStr}:${minStr}`,
  };
}

function computeStandardFee(
  settings: NonNullable<DeliveryEligibilityInput["shopSettings"]>,
  orderSubtotal: number | null | undefined
): number | null {
  if (settings.rateType === "unconfigured" || settings.rateType === "pending_quotation") {
    return null;
  }
  if (settings.rateType === "free") return 0;
  if (
    settings.freeShippingThreshold !== null &&
    orderSubtotal !== null &&
    orderSubtotal !== undefined &&
    orderSubtotal >= settings.freeShippingThreshold
  ) {
    return 0;
  }
  return settings.baseCharge !== null ? Number(settings.baseCharge) : null;
}

function computeSameDayFee(
  settings: NonNullable<DeliveryEligibilityInput["shopSettings"]>,
  orderSubtotal: number | null | undefined
): number {
  if (
    settings.sameDayFreeThreshold !== null &&
    orderSubtotal !== null &&
    orderSubtotal !== undefined &&
    orderSubtotal >= settings.sameDayFreeThreshold
  ) {
    return 0;
  }
  if (settings.sameDayFee !== null && settings.sameDayFee !== undefined) {
    return Number(settings.sameDayFee);
  }
  return settings.baseCharge !== null ? Number(settings.baseCharge) : 0;
}

/**
 * Pure deterministic delivery eligibility evaluator used by product cards, PDP PIN checker,
 * shopping cart, and checkout validation.
 */
export function evaluateDeliveryEligibilityCore(
  input: DeliveryEligibilityInput
): DeliveryEligibilityResult {
  const {
    product,
    shop,
    shopSettings,
    destinationPincode,
    orderSubtotal,
    zones = [],
    partnerConfigured = true,
    now = new Date(),
  } = input;

  const pin = destinationPincode ? destinationPincode.trim() : null;
  const collectionAvailable = product.fulfilmentOptions !== "deliver_only";
  const cutoffCheck = isBeforeIstCutoff(shopSettings?.sameDayCutoffTime, now);

  if (product.status !== "active" && product.status !== "published") {
    return {
      status: "DELIVERY_UNAVAILABLE",
      eligible: false,
      sameDayAvailable: false,
      standardDeliveryAvailable: false,
      collectionAvailable: false,
      shippingFee: null,
      sameDayFee: null,
      cutoffTimeIst: cutoffCheck.formattedCutoff,
      isBeforeCutoff: cutoffCheck.isBefore,
      prepTimeMinutes: null,
      estimatedWindowLabel: "Unavailable",
      destinationPincode: pin,
      zoneName: null,
      partnerName: null,
      message: "This item is currently inactive.",
      reasonCode: "PRODUCT_INACTIVE",
    };
  }

  if (
    CUSTOM_MODES.has(product.stockMode) ||
    CUSTOM_MODES.has(product.availabilityStatus) ||
    product.purchaseMode === "quote_only"
  ) {
    return {
      status: "SELLER_CONFIRMATION_REQUIRED",
      eligible: false,
      sameDayAvailable: false,
      standardDeliveryAvailable: false,
      collectionAvailable,
      shippingFee: null,
      sameDayFee: null,
      cutoffTimeIst: cutoffCheck.formattedCutoff,
      isBeforeCutoff: cutoffCheck.isBefore,
      prepTimeMinutes: null,
      estimatedWindowLabel: "Confirmed on quotation",
      destinationPincode: pin,
      zoneName: null,
      partnerName: null,
      message: "Made-to-order or quoted jewellery timelines are confirmed directly by the showroom.",
      reasonCode: "QUOTATION_REQUIRED",
    };
  }

  if (product.availabilityStatus === "out_of_stock" || product.inStock === false) {
    return {
      status: "DELIVERY_UNAVAILABLE",
      eligible: false,
      sameDayAvailable: false,
      standardDeliveryAvailable: false,
      collectionAvailable: false,
      shippingFee: null,
      sameDayFee: null,
      cutoffTimeIst: cutoffCheck.formattedCutoff,
      isBeforeCutoff: cutoffCheck.isBefore,
      prepTimeMinutes: null,
      estimatedWindowLabel: "Out of stock",
      destinationPincode: pin,
      zoneName: null,
      partnerName: null,
      message: "Currently out of stock for immediate dispatch.",
      reasonCode: "OUT_OF_STOCK",
    };
  }

  if (product.fulfilmentOptions === "collect_only") {
    return {
      status: "SHOP_COLLECTION",
      eligible: true,
      sameDayAvailable: false,
      standardDeliveryAvailable: false,
      collectionAvailable: true,
      shippingFee: 0,
      sameDayFee: null,
      cutoffTimeIst: null,
      isBeforeCutoff: false,
      prepTimeMinutes: product.prepTimeMinutes ?? null,
      estimatedWindowLabel: "Ready for showroom collection",
      destinationPincode: pin,
      zoneName: null,
      partnerName: null,
      message: `Available for in-person inspection and collection at ${shop.displayName}.`,
      reasonCode: "COLLECT_ONLY",
    };
  }

  if (!shop.deliveryEnabled || !shopSettings || !shopSettings.isEnabled) {
    return {
      status: collectionAvailable ? "SHOP_COLLECTION" : "DELIVERY_UNAVAILABLE",
      eligible: collectionAvailable,
      sameDayAvailable: false,
      standardDeliveryAvailable: false,
      collectionAvailable,
      shippingFee: collectionAvailable ? 0 : null,
      sameDayFee: null,
      cutoffTimeIst: null,
      isBeforeCutoff: false,
      prepTimeMinutes: null,
      estimatedWindowLabel: collectionAvailable ? "Showroom collection only" : "Unavailable",
      destinationPincode: pin,
      zoneName: null,
      partnerName: null,
      message: collectionAvailable
        ? `${shop.displayName} has not enabled home delivery; available for showroom collection.`
        : `Home delivery is currently unavailable for ${shop.displayName}.`,
      reasonCode: "SHOP_DELIVERY_DISABLED",
    };
  }

  if (shopSettings.deliverySuspended) {
    return {
      status: collectionAvailable ? "SHOP_COLLECTION" : "DELIVERY_UNAVAILABLE",
      eligible: collectionAvailable,
      sameDayAvailable: false,
      standardDeliveryAvailable: false,
      collectionAvailable,
      shippingFee: collectionAvailable ? 0 : null,
      sameDayFee: null,
      cutoffTimeIst: cutoffCheck.formattedCutoff,
      isBeforeCutoff: false,
      prepTimeMinutes: null,
      estimatedWindowLabel: "Delivery paused",
      destinationPincode: pin,
      zoneName: null,
      partnerName: shopSettings.courierPartner,
      message:
        shopSettings.suspensionReason ||
        "Home delivery is temporarily suspended by the showroom or operations team.",
      reasonCode: "DELIVERY_SUSPENDED",
    };
  }

  const standardFee = computeStandardFee(shopSettings, orderSubtotal);
  if (standardFee === null && !shopSettings.sameDayEnabled) {
    return {
      status: collectionAvailable ? "SHOP_COLLECTION" : "DELIVERY_UNAVAILABLE",
      eligible: collectionAvailable,
      sameDayAvailable: false,
      standardDeliveryAvailable: false,
      collectionAvailable,
      shippingFee: null,
      sameDayFee: null,
      cutoffTimeIst: cutoffCheck.formattedCutoff,
      isBeforeCutoff: cutoffCheck.isBefore,
      prepTimeMinutes: null,
      estimatedWindowLabel: "Rates pending",
      destinationPincode: pin,
      zoneName: null,
      partnerName: shopSettings.courierPartner,
      message: "Showroom delivery charges are awaiting configuration.",
      reasonCode: "RATES_UNCONFIGURED",
    };
  }

  if (
    orderSubtotal !== null &&
    orderSubtotal !== undefined &&
    shop.deliveryMinOrderValue &&
    orderSubtotal < shop.deliveryMinOrderValue
  ) {
    return {
      status: "DELIVERY_UNAVAILABLE",
      eligible: collectionAvailable,
      sameDayAvailable: false,
      standardDeliveryAvailable: false,
      collectionAvailable,
      shippingFee: null,
      sameDayFee: null,
      cutoffTimeIst: cutoffCheck.formattedCutoff,
      isBeforeCutoff: cutoffCheck.isBefore,
      prepTimeMinutes: null,
      estimatedWindowLabel: `Min order ₹${shop.deliveryMinOrderValue}`,
      destinationPincode: pin,
      zoneName: null,
      partnerName: shopSettings.courierPartner,
      message: `Minimum order value for home delivery is ₹${shop.deliveryMinOrderValue.toLocaleString("en-IN")}.`,
      reasonCode: "MIN_ORDER_NOT_MET",
    };
  }

  if (
    orderSubtotal !== null &&
    orderSubtotal !== undefined &&
    shop.deliveryMaxOrderValue &&
    orderSubtotal > shop.deliveryMaxOrderValue
  ) {
    return {
      status: collectionAvailable ? "SHOP_COLLECTION" : "DELIVERY_UNAVAILABLE",
      eligible: collectionAvailable,
      sameDayAvailable: false,
      standardDeliveryAvailable: false,
      collectionAvailable,
      shippingFee: null,
      sameDayFee: null,
      cutoffTimeIst: cutoffCheck.formattedCutoff,
      isBeforeCutoff: cutoffCheck.isBefore,
      prepTimeMinutes: null,
      estimatedWindowLabel: "High-value showroom collection",
      destinationPincode: pin,
      zoneName: null,
      partnerName: shopSettings.courierPartner,
      message: `High-value items above ₹${shop.deliveryMaxOrderValue.toLocaleString("en-IN")} require insured showroom collection.`,
      reasonCode: "MAX_INSURED_VALUE_EXCEEDED",
    };
  }

  const matchedZone = pin
    ? zones.find((z) => z.isActive && z.pincodes.includes(pin)) ?? null
    : null;

  if (pin) {
    const isStandardPinAllowed =
      shopSettings.allowAllPincodes ||
      shopSettings.serviceablePincodes.includes(pin) ||
      shopSettings.sameDayPincodes.includes(pin) ||
      Boolean(matchedZone);

    if (!isStandardPinAllowed) {
      return {
        status: "DELIVERY_UNAVAILABLE",
        eligible: false,
        sameDayAvailable: false,
        standardDeliveryAvailable: false,
        collectionAvailable,
        shippingFee: null,
        sameDayFee: null,
        cutoffTimeIst: cutoffCheck.formattedCutoff,
        isBeforeCutoff: cutoffCheck.isBefore,
        prepTimeMinutes: null,
        estimatedWindowLabel: "PIN unserviceable",
        destinationPincode: pin,
        zoneName: null,
        partnerName: shopSettings.courierPartner,
        message: `Delivery is not yet serviceable for PIN code ${pin}.`,
        reasonCode: "PIN_NOT_SERVICEABLE",
      };
    }
  }

  const isReadyStock =
    product.stockMode === "standard" && !NON_READY_STOCK_STATUSES.has(product.availabilityStatus);

  const hasZoneOrShopSameDayCoverage = pin
    ? shopSettings.sameDayPincodes.includes(pin) ||
      Boolean(matchedZone?.sameDaySupported)
    : shopSettings.sameDayPincodes.length > 0 || zones.some((z) => z.isActive && z.sameDaySupported);

  const prepMins = product.prepTimeMinutes ?? shopSettings.sameDayPrepMinutes ?? 90;
  const effectiveDays = (product.deliveryLeadDays ?? shopSettings.handlingDays ?? 2) + 2;

  const canSameDay =
    isReadyStock &&
    product.sameDayEligible &&
    shopSettings.sameDayEnabled &&
    partnerConfigured &&
    hasZoneOrShopSameDayCoverage &&
    cutoffCheck.isBefore;

  if (canSameDay) {
    const sameDayFee = computeSameDayFee(shopSettings, orderSubtotal);
    return {
      status: "SAME_DAY_AVAILABLE",
      eligible: true,
      sameDayAvailable: true,
      standardDeliveryAvailable: standardFee !== null,
      collectionAvailable,
      shippingFee: sameDayFee,
      sameDayFee,
      cutoffTimeIst: cutoffCheck.formattedCutoff,
      isBeforeCutoff: true,
      prepTimeMinutes: prepMins,
      estimatedWindowLabel: `Same-day delivery today (order before ${cutoffCheck.formattedCutoff} IST)`,
      destinationPincode: pin,
      zoneName: matchedZone?.zoneName ?? null,
      partnerName: shopSettings.courierPartner || "Authorized Hyperlocal Partner",
      message: `Eligible for same-day delivery today (${prepMins} min prep · order before ${cutoffCheck.formattedCutoff} IST).`,
      reasonCode: "SAME_DAY_ELIGIBLE",
    };
  }

  if (standardFee !== null) {
    const cutoffMissedReason =
      isReadyStock &&
      product.sameDayEligible &&
      shopSettings.sameDayEnabled &&
      hasZoneOrShopSameDayCoverage &&
      !cutoffCheck.isBefore
        ? `Same-day cut-off (${cutoffCheck.formattedCutoff} IST) has passed for today; `
        : "";

    return {
      status: "STANDARD_DELIVERY",
      eligible: true,
      sameDayAvailable: false,
      standardDeliveryAvailable: true,
      collectionAvailable,
      shippingFee: standardFee,
      sameDayFee:
        product.sameDayEligible && shopSettings.sameDayEnabled
          ? computeSameDayFee(shopSettings, orderSubtotal)
          : null,
      cutoffTimeIst: cutoffCheck.formattedCutoff,
      isBeforeCutoff: cutoffCheck.isBefore,
      prepTimeMinutes: prepMins,
      estimatedWindowLabel: `Estimated ${effectiveDays}–${effectiveDays + 1} days`,
      destinationPincode: pin,
      zoneName: matchedZone?.zoneName ?? null,
      partnerName: shopSettings.courierPartner || "Authorized Courier Dispatch",
      message: `${cutoffMissedReason}Standard insured delivery available${pin ? ` to PIN ${pin}` : ""} in ${effectiveDays}–${effectiveDays + 1} days.`,
      reasonCode: cutoffMissedReason ? "AFTER_SAME_DAY_CUTOFF" : "STANDARD_ELIGIBLE",
    };
  }

  return {
    status: collectionAvailable ? "SHOP_COLLECTION" : "DELIVERY_UNAVAILABLE",
    eligible: collectionAvailable,
    sameDayAvailable: false,
    standardDeliveryAvailable: false,
    collectionAvailable,
    shippingFee: collectionAvailable ? 0 : null,
    sameDayFee: null,
    cutoffTimeIst: cutoffCheck.formattedCutoff,
    isBeforeCutoff: cutoffCheck.isBefore,
    prepTimeMinutes: null,
    estimatedWindowLabel: collectionAvailable ? "Showroom collection" : "Unavailable",
    destinationPincode: pin,
    zoneName: matchedZone?.zoneName ?? null,
    partnerName: null,
    message: collectionAvailable
      ? "Available for showroom collection."
      : "Delivery options unavailable.",
    reasonCode: "COLLECTION_FALLBACK",
  };
}
