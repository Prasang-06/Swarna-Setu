import "server-only";
import { db } from "@/lib/db";
import { Prisma, type ProductPriceSnapshot, type ProductPricingProfile } from "@prisma/client";
import { calculateJewelleryPrice, PRICING_ENGINE_VERSION } from "./calculator";
import { formatInrCurrency } from "./decimal";
import { getEffectiveRateForPurity } from "./gold-rate-service";
import { getPricingPolicy } from "./policy";
import {
  canonicalizePurityCode,
  formatPurityDisplayLabel,
  isRateLinkedBullionMetal,
  type MakingChargeType,
  type PreferredRateType,
  type PriceBreakdownLineItem,
  type PricingMode,
  type PricingPolicyConfig,
  type ProductMetalType,
  type PublicPriceSummaryDTO,
  type SellerPricingProfileDTO,
  type WastageType,
} from "./types";

type PrismaClientLike = typeof db | Prisma.TransactionClient;

/**
 * Projects a stored `ProductPriceSnapshot` + optional profile metadata into a strict,
 * zero-leak `PublicPriceSummaryDTO` (never exposing seller internal `calculatedDynamicTotal`
 * when `isManualPrice` is true, nor private `manualOverrideReason` / `localPremiumPerGram`).
 */
export function snapshotToPublicSummary(
  snapshot: ProductPriceSnapshot,
  profile?: Pick<ProductPricingProfile, "metalFinishNote" | "otherChargesLabel"> | null
): PublicPriceSummaryDTO {
  const rawBreakdown = (snapshot.breakdownJson as Record<string, unknown>) ?? {};
  const lineItems: PriceBreakdownLineItem[] = Array.isArray(rawBreakdown.lineItems)
    ? (rawBreakdown.lineItems as PriceBreakdownLineItem[])
    : [];

  const metalType = (snapshot.metalType || "gold") as ProductMetalType;
  const purityCode = snapshot.purityCode ?? null;
  const purityDisplayLabel = formatPurityDisplayLabel(metalType, purityCode);
  const isManualPrice = snapshot.isManualPrice;
  const pricingMode = snapshot.pricingMode as PricingMode;

  let displayPriceLabel = "Quotation on Showroom Enquiry";
  if (pricingMode === "manual_fixed" || isManualPrice) {
    displayPriceLabel = formatInrCurrency(
      snapshot.manualSellingPrice?.toString() ?? snapshot.estimatedTotal?.toString(),
      { currency: snapshot.currency }
    );
  } else if (pricingMode === "dynamic_metal") {
    displayPriceLabel = snapshot.isRateUnavailable
      ? "Rate Unavailable — Enquiry Only"
      : formatInrCurrency(snapshot.estimatedTotal?.toString(), { currency: snapshot.currency });
  }

  const rateSourceBadge =
    typeof rawBreakdown.priceSourceBadge === "string"
      ? rawBreakdown.priceSourceBadge
      : isManualPrice
        ? "Seller Fixed Price"
        : pricingMode === "quote_only"
          ? "Quotation on Enquiry"
          : snapshot.isRateUnavailable
            ? "Benchmark Rate Pending"
            : snapshot.isManualRateSource
              ? snapshot.isStaleRate
                ? "Admin Fallback Rate · Stale Rate"
                : "Admin Fallback Rate"
              : snapshot.isStaleRate
                ? "Authorised Rate-Linked · Stale Rate"
                : "Authorised Rate-Linked";

  return {
    pricingMode,
    isManualPrice,
    isStaleRate: snapshot.isStaleRate,
    isManualRateSource: snapshot.isManualRateSource,
    isHolidayOrWeekendRate: Boolean(rawBreakdown.isHolidayOrWeekendRate),
    isRateUnavailable: snapshot.isRateUnavailable,
    rateUnavailableReason:
      typeof rawBreakdown.rateUnavailableReason === "string"
        ? rawBreakdown.rateUnavailableReason
        : null,
    currency: snapshot.currency,
    metalType,
    purityCode,
    purityDisplayLabel,
    metalFinishNote:
      profile?.metalFinishNote ??
      (typeof rawBreakdown.metalFinishNote === "string" ? rawBreakdown.metalFinishNote : null),
    netMetalWeight: snapshot.netMetalWeight ? snapshot.netMetalWeight.toString() : null,
    applicableRatePerGram: isManualPrice
      ? null
      : snapshot.applicableRatePerGram
        ? snapshot.applicableRatePerGram.toString()
        : null,
    rateEffectiveDate: isManualPrice
      ? null
      : snapshot.rateEffectiveDate
        ? snapshot.rateEffectiveDate.toISOString().slice(0, 10)
        : null,
    rateFetchedAt: isManualPrice
      ? null
      : snapshot.rateFetchedAt
        ? snapshot.rateFetchedAt.toISOString()
        : null,
    rateType: isManualPrice ? null : snapshot.rateType,
    rateProviderCode: isManualPrice ? null : snapshot.rateProviderCode,
    metalValue: isManualPrice ? null : snapshot.metalValue ? snapshot.metalValue.toString() : null,
    makingCharges: isManualPrice
      ? null
      : snapshot.makingCharges
        ? snapshot.makingCharges.toString()
        : null,
    makingChargeRuleLabel: isManualPrice
      ? null
      : typeof rawBreakdown.makingChargeRuleLabel === "string"
        ? rawBreakdown.makingChargeRuleLabel
        : null,
    wastageCharges: isManualPrice
      ? null
      : snapshot.wastageCharges
        ? snapshot.wastageCharges.toString()
        : null,
    wastageRuleLabel: isManualPrice
      ? null
      : typeof rawBreakdown.wastageRuleLabel === "string"
        ? rawBreakdown.wastageRuleLabel
        : null,
    stoneValue: isManualPrice ? null : snapshot.stoneValue ? snapshot.stoneValue.toString() : null,
    otherCharges: isManualPrice
      ? null
      : snapshot.otherCharges
        ? snapshot.otherCharges.toString()
        : null,
    otherChargesLabel:
      profile?.otherChargesLabel ??
      (typeof rawBreakdown.otherChargesLabel === "string" ? rawBreakdown.otherChargesLabel : null),
    preTaxTotal: isManualPrice
      ? snapshot.manualSellingPrice?.toString() ?? null
      : snapshot.preTaxTotal
        ? snapshot.preTaxTotal.toString()
        : null,
    taxRatePercent: isManualPrice
      ? null
      : snapshot.taxRatePercent
        ? snapshot.taxRatePercent.toString()
        : null,
    taxLabel:
      typeof rawBreakdown.taxLabel === "string" ? rawBreakdown.taxLabel : "GST (Configurable Reference)",
    taxDisplayMode: rawBreakdown.taxDisplayMode === "inclusive" ? "inclusive" : "exclusive",
    taxAmount: isManualPrice ? null : snapshot.taxAmount ? snapshot.taxAmount.toString() : null,
    estimatedTotal: snapshot.estimatedTotal ? snapshot.estimatedTotal.toString() : null,
    displayPriceLabel,
    priceSourceBadge: rateSourceBadge,
    calculatedAt: snapshot.calculatedAt.toISOString(),
    lineItems,
  };
}

/**
 * Fallback builder when a product has a `ProductPricingProfile` but no generated snapshot yet.
 */
export function buildPendingProfilePublicSummary(
  profile: Pick<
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
  >
): PublicPriceSummaryDTO {
  const purityDisplayLabel = formatPurityDisplayLabel(profile.metalType, profile.purityCode);
  if (profile.pricingMode === "manual_fixed" && profile.manualSellingPrice) {
    const manualStr = profile.manualSellingPrice.toString();
    return {
      pricingMode: "manual_fixed",
      isManualPrice: true,
      isStaleRate: false,
      isManualRateSource: false,
      isHolidayOrWeekendRate: false,
      isRateUnavailable: false,
      rateUnavailableReason: null,
      currency: profile.currency,
      metalType: profile.metalType as ProductMetalType,
      purityCode: profile.purityCode,
      purityDisplayLabel,
      metalFinishNote: profile.metalFinishNote,
      netMetalWeight: profile.netMetalWeight ? profile.netMetalWeight.toString() : null,
      applicableRatePerGram: null,
      rateEffectiveDate: null,
      rateFetchedAt: null,
      rateType: null,
      rateProviderCode: null,
      metalValue: null,
      makingCharges: null,
      makingChargeRuleLabel: null,
      wastageCharges: null,
      wastageRuleLabel: null,
      stoneValue: null,
      otherCharges: null,
      otherChargesLabel: profile.otherChargesLabel,
      preTaxTotal: manualStr,
      taxRatePercent: null,
      taxLabel: "GST (Configurable Reference)",
      taxDisplayMode: "exclusive",
      taxAmount: null,
      estimatedTotal: manualStr,
      displayPriceLabel: formatInrCurrency(manualStr, { currency: profile.currency }),
      priceSourceBadge: "Seller Fixed Price",
      calculatedAt: profile.updatedAt.toISOString(),
      lineItems: [
        {
          key: "manual_fixed",
          label: "Showroom Fixed Price",
          detail: "Set directly by verified showroom",
          amount: manualStr,
        },
      ],
    };
  }

  const isQuoteOnly = profile.pricingMode === "quote_only";
  return {
    pricingMode: profile.pricingMode as PricingMode,
    isManualPrice: false,
    isStaleRate: false,
    isManualRateSource: false,
    isHolidayOrWeekendRate: false,
    isRateUnavailable: !isQuoteOnly,
    rateUnavailableReason: isQuoteOnly
      ? null
      : `Awaiting active ${purityDisplayLabel} benchmark rate entry.`,
    currency: profile.currency,
    metalType: profile.metalType as ProductMetalType,
    purityCode: profile.purityCode,
    purityDisplayLabel,
    metalFinishNote: profile.metalFinishNote,
    netMetalWeight: profile.netMetalWeight ? profile.netMetalWeight.toString() : null,
    applicableRatePerGram: null,
    rateEffectiveDate: null,
    rateFetchedAt: null,
    rateType: null,
    rateProviderCode: null,
    metalValue: null,
    makingCharges: null,
    makingChargeRuleLabel: null,
    wastageCharges: null,
    wastageRuleLabel: null,
    stoneValue: null,
    otherCharges: null,
    otherChargesLabel: profile.otherChargesLabel,
    preTaxTotal: null,
    taxRatePercent: null,
    taxLabel: null,
    taxDisplayMode: "exclusive",
    taxAmount: null,
    estimatedTotal: null,
    displayPriceLabel: isQuoteOnly ? "Quotation on Showroom Enquiry" : "Rate Pending — Enquiry Only",
    priceSourceBadge: isQuoteOnly ? "Quotation on Enquiry" : "Benchmark Rate Pending",
    calculatedAt: null,
    lineItems: [],
  };
}

/**
 * Extracts a safe public price summary from a product joined with current snapshots & profile metadata.
 * Excludes any private seller overrides or dynamic cost references on fixed-price items.
 */
export function extractPublicPriceSummary(product: {
  priceSnapshots?: ProductPriceSnapshot[];
  pricingProfile?: Pick<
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
  > | null;
}): PublicPriceSummaryDTO | null {
  const snap = product.priceSnapshots?.[0];
  if (snap) {
    return snapshotToPublicSummary(snap, product.pricingProfile ?? null);
  }
  if (product.pricingProfile) {
    return buildPendingProfilePublicSummary(product.pricingProfile);
  }
  return null;
}

export function serializeSellerPricingProfile(
  profile: ProductPricingProfile,
  currentSnapshot?: ProductPriceSnapshot | null
): SellerPricingProfileDTO {
  return {
    id: profile.id,
    productId: profile.productId,
    shopId: profile.shopId,
    pricingMode: profile.pricingMode as PricingMode,
    metalType: profile.metalType as ProductMetalType,
    purityCode: profile.purityCode,
    metalFinishNote: profile.metalFinishNote,
    netMetalWeight: profile.netMetalWeight ? profile.netMetalWeight.toString() : null,
    makingChargeType: profile.makingChargeType as MakingChargeType,
    makingChargeValue: profile.makingChargeValue.toString(),
    wastageType: profile.wastageType as WastageType,
    wastageValue: profile.wastageValue.toString(),
    stoneValue: profile.stoneValue.toString(),
    otherCharges: profile.otherCharges.toString(),
    otherChargesLabel: profile.otherChargesLabel,
    manualSellingPrice: profile.manualSellingPrice ? profile.manualSellingPrice.toString() : null,
    manualOverrideReason: profile.manualOverrideReason,
    manualSetBy: profile.manualSetBy,
    manualSetAt: profile.manualSetAt ? profile.manualSetAt.toISOString() : null,
    preferredRateType: profile.preferredRateType as PreferredRateType,
    localPremiumPerGram: profile.localPremiumPerGram.toString(),
    taxProfileCode: profile.taxProfileCode,
    currency: profile.currency,
    isPricingActive: profile.isPricingActive,
    updatedAt: profile.updatedAt.toISOString(),
    calculatedDynamicTotal: currentSnapshot?.calculatedDynamicTotal
      ? currentSnapshot.calculatedDynamicTotal.toString()
      : null,
    publicSummary: currentSnapshot
      ? snapshotToPublicSummary(currentSnapshot, profile)
      : buildPendingProfilePublicSummary(profile),
  };
}

/**
 * Recalculates and persists a new current `ProductPriceSnapshot` for a single product.
 * Marks previous snapshots `isCurrent = false` without touching issued `quotations`.
 */
export async function recalculateProductPriceSnapshot(
  client: PrismaClientLike,
  profile: ProductPricingProfile,
  policyOverride?: PricingPolicyConfig
): Promise<ProductPriceSnapshot> {
  const policy = policyOverride ?? (await getPricingPolicy(client));
  const canonicalPurity = canonicalizePurityCode(profile.purityCode);

  const effectiveRate =
    profile.pricingMode !== "quote_only" &&
    isRateLinkedBullionMetal(profile.metalType) &&
    canonicalPurity
      ? await getEffectiveRateForPurity(
          {
            metalType: profile.metalType,
            purityCode: canonicalPurity,
            preferredRateType: profile.preferredRateType as PreferredRateType,
            policy,
          },
          client
        )
      : null;

  const calc = calculateJewelleryPrice(
    {
      pricingMode: profile.pricingMode as PricingMode,
      metalType: profile.metalType as ProductMetalType,
      purityCode: canonicalPurity,
      metalFinishNote: profile.metalFinishNote,
      netMetalWeight: profile.netMetalWeight?.toString() ?? null,
      makingChargeType: profile.makingChargeType as MakingChargeType,
      makingChargeValue: profile.makingChargeValue.toString(),
      wastageType: profile.wastageType as WastageType,
      wastageValue: profile.wastageValue.toString(),
      stoneValue: profile.stoneValue.toString(),
      otherCharges: profile.otherCharges.toString(),
      otherChargesLabel: profile.otherChargesLabel,
      manualSellingPrice: profile.manualSellingPrice?.toString() ?? null,
      localPremiumPerGram: profile.localPremiumPerGram.toString(),
      currency: profile.currency,
    },
    effectiveRate,
    policy
  );

  // Deactivate previous active snapshot first to satisfy uq_product_price_snapshots_current
  await client.productPriceSnapshot.updateMany({
    where: { productId: profile.productId, isCurrent: true },
    data: { isCurrent: false },
  });

  const safeBreakdownJson = {
    pricingMode: calc.publicSummary.pricingMode,
    isManualPrice: calc.publicSummary.isManualPrice,
    isHolidayOrWeekendRate: calc.publicSummary.isHolidayOrWeekendRate,
    rateUnavailableReason: calc.publicSummary.rateUnavailableReason,
    metalFinishNote: calc.publicSummary.metalFinishNote,
    makingChargeRuleLabel: calc.publicSummary.makingChargeRuleLabel,
    wastageRuleLabel: calc.publicSummary.wastageRuleLabel,
    otherChargesLabel: calc.publicSummary.otherChargesLabel,
    taxLabel: calc.publicSummary.taxLabel,
    taxDisplayMode: calc.publicSummary.taxDisplayMode,
    priceSourceBadge: calc.publicSummary.priceSourceBadge,
    lineItems: calc.publicSummary.lineItems,
  };

  return client.productPriceSnapshot.create({
    data: {
      productId: profile.productId,
      shopId: profile.shopId,
      pricingProfileId: profile.id,
      rateRecordId: calc.rateRecordId,
      pricingMode: calc.pricingMode,
      isManualPrice: calc.isManualPrice,
      isStaleRate: calc.isStaleRate,
      isManualRateSource: calc.isManualRateSource,
      isRateUnavailable: calc.isRateUnavailable,
      currency: calc.currency,
      applicableRatePerGram: calc.applicableRatePerGram
        ? new Prisma.Decimal(calc.applicableRatePerGram)
        : null,
      rateEffectiveDate: calc.rateEffectiveDate
        ? new Date(`${calc.rateEffectiveDate}T00:00:00.000Z`)
        : null,
      rateFetchedAt: calc.rateFetchedAt ? new Date(calc.rateFetchedAt) : null,
      rateType: calc.rateType,
      rateProviderCode: calc.rateProviderCode,
      metalType: calc.metalType,
      purityCode: calc.purityCode,
      netMetalWeight: calc.netMetalWeight ? new Prisma.Decimal(calc.netMetalWeight) : null,
      metalValue: calc.metalValue ? new Prisma.Decimal(calc.metalValue) : null,
      makingCharges: calc.makingCharges ? new Prisma.Decimal(calc.makingCharges) : null,
      wastageCharges: calc.wastageCharges ? new Prisma.Decimal(calc.wastageCharges) : null,
      stoneValue: calc.stoneValue ? new Prisma.Decimal(calc.stoneValue) : null,
      otherCharges: calc.otherCharges ? new Prisma.Decimal(calc.otherCharges) : null,
      preTaxTotal: calc.preTaxTotal ? new Prisma.Decimal(calc.preTaxTotal) : null,
      taxRatePercent: calc.taxRatePercent ? new Prisma.Decimal(calc.taxRatePercent) : null,
      taxAmount: calc.taxAmount ? new Prisma.Decimal(calc.taxAmount) : null,
      estimatedTotal: calc.estimatedTotal ? new Prisma.Decimal(calc.estimatedTotal) : null,
      manualSellingPrice: calc.manualSellingPrice ? new Prisma.Decimal(calc.manualSellingPrice) : null,
      calculatedDynamicTotal: calc.calculatedDynamicTotal
        ? new Prisma.Decimal(calc.calculatedDynamicTotal)
        : null,
      breakdownJson: safeBreakdownJson as unknown as Prisma.InputJsonValue,
      engineVersion: PRICING_ENGINE_VERSION,
      isCurrent: true,
    },
  });
}

/**
 * Batch-recalculates active product pricing profiles affected by updated rates or platform policy.
 * - `dynamic_metal` products get updated `estimatedTotal`.
 * - `manual_fixed` products preserve `manualSellingPrice` / `estimatedTotal` while refreshing
 *   internal `calculatedDynamicTotal`.
 * - Issued `quotations` are NEVER modified.
 */
export async function recalculateProductsForRateScope(
  client: PrismaClientLike,
  scope: { metalType?: string; purityCode?: string } = {}
): Promise<{ recalculatedCount: number }> {
  const policy = await getPricingPolicy(client);
  const where: Prisma.ProductPricingProfileWhereInput = {
    isPricingActive: true,
    pricingMode: { in: ["dynamic_metal", "manual_fixed"] },
  };
  if (scope.metalType) {
    where.metalType = scope.metalType;
  }
  if (scope.purityCode) {
    where.purityCode = canonicalizePurityCode(scope.purityCode) ?? scope.purityCode;
  }

  const profiles = await client.productPricingProfile.findMany({ where });
  let count = 0;

  for (const profile of profiles) {
    await recalculateProductPriceSnapshot(client, profile, policy);
    count += 1;
  }

  return { recalculatedCount: count };
}
