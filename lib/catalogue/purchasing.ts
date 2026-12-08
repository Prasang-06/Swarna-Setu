import type { SerializedProduct } from "@/actions/catalogue";
import { getProductAttribute } from "./formatters";
import {
  isFashionCategoryMaterial,
  normalizeProductMaterial,
  resolveCompareAtDiscount,
  type CompareAtDiscountInfo,
} from "./materials";

export type ProductPurchaseMode = "direct_buy" | "quote_only" | "both";
export type ProductFulfilmentOption = "collect_only" | "deliver_only" | "both";

export interface PurchasePolicyResolution {
  canDirectBuy: boolean;
  canRequestQuotation: boolean;
  primaryAction: "direct_buy" | "quote_only" | "unavailable";
  effectivePurchaseMode: ProductPurchaseMode | "unavailable";
  isGoldMaterial: boolean;
  isCustomOrMadeToOrder: boolean;
  isOutOfStock: boolean;
  isUnavailableStatus: boolean;
  hasConfirmedPrice: boolean;
  unitPrice: number | null;
  compareAtDiscount: CompareAtDiscountInfo | null;
  currency: string;
  supportsCollection: boolean;
  supportsDelivery: boolean;
  fulfilmentOptions: ProductFulfilmentOption;
  deliveryBlockedReason: string | null;
  directBuyDisabledReason: string | null;
}

const NON_PURCHASABLE_AVAILABILITY = new Set([
  "out_of_stock",
  "unavailable",
  "reserved",
]);

const CUSTOM_AVAILABILITY_OR_STOCK = new Set([
  "made_to_order",
  "custom_order",
  "on_enquiry",
]);

const NON_GOLD_KEYWORDS =
  /\b(fashion|imitation|artificial|alloy|brass|copper|oxidised|oxidized|silver|sterling|925|rhodium|steel|terracotta|beads|plated|gold[- ]plated|rose[- ]gold[- ]finish)\b/i;

const GOLD_PURITY_OR_METAL =
  /\b(gold|24k|24kt|22k|22kt|18k|18kt|14k|14kt|23k|916|750|585|999|995|bis 916|bis 750|bis 999|bis 585)\b/i;

export function normalizePurchaseMode(raw: unknown): ProductPurchaseMode | null {
  if (typeof raw !== "string") return null;
  const clean = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (
    clean === "direct_buy" ||
    clean === "direct_purchase" ||
    clean === "direct" ||
    clean === "buy_now"
  ) {
    return "direct_buy";
  }
  if (
    clean === "quote_only" ||
    clean === "quotation_required" ||
    clean === "quotation" ||
    clean === "quote" ||
    clean === "enquiry_only" ||
    clean === "inquiry_only"
  ) {
    return "quote_only";
  }
  if (clean === "both" || clean === "hybrid" || clean === "direct_and_quote") {
    return "both";
  }
  return null;
}

export function normalizeFulfilmentOption(raw: unknown): ProductFulfilmentOption {
  if (typeof raw !== "string") return "collect_only";
  const clean = raw.trim().toLowerCase().replace(/[\s&-]+/g, "_");
  if (
    clean === "collect_only" ||
    clean === "shop_collect" ||
    clean === "shop_and_collect" ||
    clean === "collection_only" ||
    clean === "pickup_only"
  ) {
    return "collect_only";
  }
  if (
    clean === "deliver_only" ||
    clean === "delivery_only" ||
    clean === "shop_deliver" ||
    clean === "shop_and_deliver" ||
    clean === "home_delivery"
  ) {
    return "deliver_only";
  }
  if (clean === "both" || clean === "collect_and_deliver" || clean === "all") {
    return "both";
  }
  return "collect_only";
}

/**
 * Determines whether a product represents fine gold / bullion-tier showroom jewellery
 * (which defaults to quotation/showroom-first unless explicitly configured for direct purchase)
 * versus artificial, fashion, silver, or other non-gold jewellery.
 */
export function isGoldMaterialProduct(
  product: Pick<
    SerializedProduct,
    "title" | "description" | "attributes" | "typedAttributes" | "pricingSummary" | "category" | "taxonomy" | "materialType"
  >
): boolean {
  const canonicalMaterial = normalizeProductMaterial(product.materialType);
  if (canonicalMaterial) {
    if (canonicalMaterial === "gold") {
      return true;
    }
    if (isFashionCategoryMaterial(canonicalMaterial)) {
      return false;
    }
  }

  const metalFromPricing = product.pricingSummary?.metalType?.toLowerCase();
  if (metalFromPricing === "fashion" || metalFromPricing === "silver" || metalFromPricing === "other") {
    return false;
  }
  if (metalFromPricing === "gold") {
    return true;
  }

  const attrMetal = (
    getProductAttribute(product, "metal_type") ||
    getProductAttribute(product, "metalType") ||
    ""
  ).trim();
  const attrPurity = (getProductAttribute(product, "purity") || "").trim();
  const combinedAttrs = `${attrMetal} ${attrPurity}`.trim();

  if (combinedAttrs) {
    if (NON_GOLD_KEYWORDS.test(combinedAttrs)) {
      return false;
    }
    if (GOLD_PURITY_OR_METAL.test(combinedAttrs)) {
      return true;
    }
  }

  const taxonomySlugText = [
    product.category?.slug || "",
    product.taxonomy?.displayPath || "",
    ...(product.taxonomy?.path?.map((n) => n.slug) ?? []),
  ]
    .join(" ")
    .toLowerCase();

  if (NON_GOLD_KEYWORDS.test(taxonomySlugText)) {
    return false;
  }

  // If pricing is diamond/platinum/gemstone without gold metal attributes, treat as non-gold unless gold is indicated
  if (metalFromPricing === "diamond" || metalFromPricing === "platinum" || metalFromPricing === "gemstone") {
    return GOLD_PURITY_OR_METAL.test(`${product.title} ${combinedAttrs}`);
  }

  // Fall back to title inspection for legacy unprofiled listings
  if (NON_GOLD_KEYWORDS.test(product.title)) {
    return false;
  }
  if (GOLD_PURITY_OR_METAL.test(product.title)) {
    return true;
  }

  return false;
}

export function isCustomOrMadeToOrderProduct(
  product: Pick<SerializedProduct, "availabilityStatus" | "stockMode">
): boolean {
  return (
    CUSTOM_AVAILABILITY_OR_STOCK.has(product.availabilityStatus) ||
    CUSTOM_AVAILABILITY_OR_STOCK.has(product.stockMode)
  );
}

export function isProductCustomisationAvailable(
  product: Pick<SerializedProduct, "availabilityStatus" | "stockMode" | "customisationAvailable" | "metadata">
): boolean {
  if (typeof product.customisationAvailable === "boolean") {
    return product.customisationAvailable;
  }
  if (typeof product.metadata?.customisationAvailable === "boolean") {
    return product.metadata.customisationAvailable;
  }
  return isCustomOrMadeToOrderProduct(product);
}

/**
 * Resolves customer-facing purchase actions, pricing readiness, and fulfilment eligibility
 * while giving strict precedence to seller explicit product configuration over material defaults.
 */
export function resolveProductPurchasePolicy(
  product: SerializedProduct
): PurchasePolicyResolution {
  const isGoldMaterial = isGoldMaterialProduct(product);
  const isCustomOrMadeToOrder = isCustomOrMadeToOrderProduct(product);

  const isLifecycleActive = product.status === "active" || product.status === "published";
  const isExplicitlyOos = product.availabilityStatus === "out_of_stock";
  const isUnavailableStatus =
    !isLifecycleActive || NON_PURCHASABLE_AVAILABILITY.has(product.availabilityStatus);

  // `inStock` is an optional boolean projected from ProductInventory on DB queries (never leaking counts).
  // `hasInventoryRecord === false` indicates tracked standard stock has no inventory row configured yet.
  const outOfTrackedStock =
    product.inStock === false ||
    (product.trackInventory !== false && product.hasInventoryRecord === false);

  const isOutOfStock = isExplicitlyOos || outOfTrackedStock;

  const ps = product.pricingSummary ?? null;
  const currency = ps?.currency || "INR";
  const rawPrice =
    ps && ps.pricingMode !== "quote_only" && !(ps.isRateUnavailable && !ps.isManualPrice)
      ? Number(ps.estimatedTotal)
      : product.fixedPriceInr !== null && product.fixedPriceInr !== undefined
        ? Number(product.fixedPriceInr)
        : NaN;
  const unitPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : null;
  const hasConfirmedPrice = unitPrice !== null;
  const compareAtDiscount = resolveCompareAtDiscount(
    unitPrice,
    product.compareAtPrice ?? null
  );

  const explicitPurchaseMode = normalizePurchaseMode(
    product.purchaseMode ??
      (typeof product.metadata?.purchaseMode === "string" ? product.metadata.purchaseMode : null)
  );

  // Fulfilment eligibility calculation (strictly non-fabricating)
  const fulfilmentOptions = normalizeFulfilmentOption(product.fulfilmentOptions);
  const shopDeliveryConfigured = Boolean(product.shop?.deliveryEnabled);
  const supportsCollection =
    fulfilmentOptions === "collect_only" || fulfilmentOptions === "both";
  const wantsDelivery =
    fulfilmentOptions === "deliver_only" || fulfilmentOptions === "both";
  const supportsDelivery = wantsDelivery && shopDeliveryConfigured;

  let deliveryBlockedReason: string | null = null;
  if (fulfilmentOptions === "collect_only") {
    deliveryBlockedReason = "Configured for showroom collection only.";
  } else if (wantsDelivery && !shopDeliveryConfigured) {
    deliveryBlockedReason =
      "Home delivery is currently disabled or unconfigured for this showroom.";
  }

  // 1. Check hard blockers that forbid direct purchase regardless of seller toggle
  if (!isLifecycleActive) {
    return {
      canDirectBuy: false,
      canRequestQuotation: false,
      primaryAction: "unavailable",
      effectivePurchaseMode: "unavailable",
      isGoldMaterial,
      isCustomOrMadeToOrder,
      isOutOfStock,
      isUnavailableStatus: true,
      hasConfirmedPrice,
      unitPrice,
      compareAtDiscount,
      currency,
      supportsCollection,
      supportsDelivery,
      fulfilmentOptions,
      deliveryBlockedReason,
      directBuyDisabledReason: "This listing is currently inactive.",
    };
  }

  if (isCustomOrMadeToOrder) {
    return {
      canDirectBuy: false,
      canRequestQuotation: true,
      primaryAction: "quote_only",
      effectivePurchaseMode: "quote_only",
      isGoldMaterial,
      isCustomOrMadeToOrder: true,
      isOutOfStock: false,
      isUnavailableStatus: false,
      hasConfirmedPrice,
      unitPrice,
      compareAtDiscount,
      currency,
      supportsCollection,
      supportsDelivery,
      fulfilmentOptions,
      deliveryBlockedReason,
      directBuyDisabledReason: "Crafted to order — request a formal showroom quotation.",
    };
  }

  if (isOutOfStock || isUnavailableStatus) {
    const disabledLabel = isExplicitlyOos || outOfTrackedStock
      ? "Out of stock"
      : product.availabilityStatus === "reserved"
        ? "Currently reserved"
        : "Currently unavailable";
    return {
      canDirectBuy: false,
      canRequestQuotation: !isExplicitlyOos,
      primaryAction: isExplicitlyOos ? "unavailable" : "quote_only",
      effectivePurchaseMode: isExplicitlyOos ? "unavailable" : "quote_only",
      isGoldMaterial,
      isCustomOrMadeToOrder: false,
      isOutOfStock,
      isUnavailableStatus: true,
      hasConfirmedPrice,
      unitPrice,
      compareAtDiscount,
      currency,
      supportsCollection,
      supportsDelivery,
      fulfilmentOptions,
      deliveryBlockedReason,
      directBuyDisabledReason: disabledLabel,
    };
  }

  if (ps?.pricingMode === "quote_only" || !hasConfirmedPrice) {
    return {
      canDirectBuy: false,
      canRequestQuotation: true,
      primaryAction: "quote_only",
      effectivePurchaseMode: "quote_only",
      isGoldMaterial,
      isCustomOrMadeToOrder: false,
      isOutOfStock: false,
      isUnavailableStatus: false,
      hasConfirmedPrice: false,
      unitPrice: null,
      compareAtDiscount: null,
      currency,
      supportsCollection,
      supportsDelivery,
      fulfilmentOptions,
      deliveryBlockedReason,
      directBuyDisabledReason:
        ps?.pricingMode === "quote_only"
          ? "Configured for quotation on showroom enquiry."
          : "Confirmed price is required before direct checkout.",
    };
  }

  // If product is deliver_only and shop hasn't enabled/configured delivery, no valid fulfilment path exists
  if (!supportsCollection && !supportsDelivery) {
    return {
      canDirectBuy: false,
      canRequestQuotation: true,
      primaryAction: "quote_only",
      effectivePurchaseMode: "quote_only",
      isGoldMaterial,
      isCustomOrMadeToOrder: false,
      isOutOfStock: false,
      isUnavailableStatus: false,
      hasConfirmedPrice,
      unitPrice,
      compareAtDiscount,
      currency,
      supportsCollection: false,
      supportsDelivery: false,
      fulfilmentOptions,
      deliveryBlockedReason,
      directBuyDisabledReason:
        deliveryBlockedReason || "Delivery configuration is unavailable for this piece.",
    };
  }

  // 2. Seller explicit purchase mode takes precedence over material defaults
  if (explicitPurchaseMode === "quote_only") {
    return {
      canDirectBuy: false,
      canRequestQuotation: true,
      primaryAction: "quote_only",
      effectivePurchaseMode: "quote_only",
      isGoldMaterial,
      isCustomOrMadeToOrder: false,
      isOutOfStock: false,
      isUnavailableStatus: false,
      hasConfirmedPrice: true,
      unitPrice,
      compareAtDiscount,
      currency,
      supportsCollection,
      supportsDelivery,
      fulfilmentOptions,
      deliveryBlockedReason,
      directBuyDisabledReason: "Seller requires a showroom quotation for this piece.",
    };
  }

  if (explicitPurchaseMode === "direct_buy") {
    return {
      canDirectBuy: true,
      canRequestQuotation: false,
      primaryAction: "direct_buy",
      effectivePurchaseMode: "direct_buy",
      isGoldMaterial,
      isCustomOrMadeToOrder: false,
      isOutOfStock: false,
      isUnavailableStatus: false,
      hasConfirmedPrice: true,
      unitPrice,
      compareAtDiscount,
      currency,
      supportsCollection,
      supportsDelivery,
      fulfilmentOptions,
      deliveryBlockedReason,
      directBuyDisabledReason: null,
    };
  }

  if (explicitPurchaseMode === "both") {
    return {
      canDirectBuy: true,
      canRequestQuotation: true,
      primaryAction: "direct_buy",
      effectivePurchaseMode: "both",
      isGoldMaterial,
      isCustomOrMadeToOrder: false,
      isOutOfStock: false,
      isUnavailableStatus: false,
      hasConfirmedPrice: true,
      unitPrice,
      compareAtDiscount,
      currency,
      supportsCollection,
      supportsDelivery,
      fulfilmentOptions,
      deliveryBlockedReason,
      directBuyDisabledReason: null,
    };
  }

  // 3. Sensible defaults when seller did not set an explicit purchaseMode
  if (isGoldMaterial) {
    return {
      canDirectBuy: false,
      canRequestQuotation: true,
      primaryAction: "quote_only",
      effectivePurchaseMode: "quote_only",
      isGoldMaterial: true,
      isCustomOrMadeToOrder: false,
      isOutOfStock: false,
      isUnavailableStatus: false,
      hasConfirmedPrice: true,
      unitPrice,
      compareAtDiscount,
      currency,
      supportsCollection,
      supportsDelivery,
      fulfilmentOptions,
      deliveryBlockedReason,
      directBuyDisabledReason:
        "Fine gold pieces follow showroom quotation & inspection by default.",
    };
  }

  // Ready-to-buy artificial / imitation / fashion / silver / non-gold with valid price & stock
  return {
    canDirectBuy: true,
    canRequestQuotation: false,
    primaryAction: "direct_buy",
    effectivePurchaseMode: "direct_buy",
    isGoldMaterial: false,
    isCustomOrMadeToOrder: false,
    isOutOfStock: false,
    isUnavailableStatus: false,
    hasConfirmedPrice: true,
    unitPrice,
    compareAtDiscount,
    currency,
    supportsCollection,
    supportsDelivery,
    fulfilmentOptions,
    deliveryBlockedReason,
    directBuyDisabledReason: null,
  };
}
