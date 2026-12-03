import {
  addDec,
  cmpDec,
  divDec,
  formatInrCurrency,
  maxDec,
  mulDec,
  parseDecimal,
  pctOf,
  roundHalfUp,
  subDec,
  toFixedString,
  toPlainString,
  tryParseDecimal,
  ZERO_DEC,
} from "./decimal";
import {
  canonicalizePurityCode,
  DEFAULT_PRICING_POLICY,
  formatPurityDisplayLabel,
  isRateLinkedBullionMetal,
  type GoldRateRecordDTO,
  type MakingChargeType,
  type PriceBreakdownLineItem,
  type PricingMode,
  type PricingPolicyConfig,
  type ProductMetalType,
  type PublicPriceSummaryDTO,
  type WastageType,
} from "./types";

export const PRICING_ENGINE_VERSION = "1.0.0";

export interface PricingCalculationInput {
  pricingMode: PricingMode;
  metalType: ProductMetalType;
  purityCode?: string | null;
  metalFinishNote?: string | null;
  netMetalWeight?: string | number | null;
  makingChargeType: MakingChargeType;
  makingChargeValue: string | number;
  wastageType: WastageType;
  wastageValue: string | number;
  stoneValue: string | number;
  otherCharges: string | number;
  otherChargesLabel?: string | null;
  manualSellingPrice?: string | number | null;
  localPremiumPerGram?: string | number | null;
  currency?: string;
}

export interface PricingCalculationResult {
  pricingMode: PricingMode;
  isManualPrice: boolean;
  isStaleRate: boolean;
  isManualRateSource: boolean;
  isHolidayOrWeekendRate: boolean;
  isRateUnavailable: boolean;
  rateUnavailableReason: string | null;
  rateRecordId: string | null;
  currency: string;
  metalType: ProductMetalType;
  purityCode: string | null;
  purityDisplayLabel: string;
  metalFinishNote: string | null;
  netMetalWeight: string | null;
  applicableRatePerGram: string | null;
  rateEffectiveDate: string | null;
  rateFetchedAt: string | null;
  rateType: string | null;
  rateProviderCode: string | null;
  metalValue: string | null;
  makingCharges: string | null;
  makingChargeRuleLabel: string | null;
  wastageCharges: string | null;
  wastageRuleLabel: string | null;
  stoneValue: string | null;
  otherCharges: string | null;
  otherChargesLabel: string | null;
  preTaxTotal: string | null;
  taxRatePercent: string | null;
  taxLabel: string | null;
  taxDisplayMode: "exclusive" | "inclusive";
  taxAmount: string | null;
  estimatedTotal: string | null;
  manualSellingPrice: string | null;
  calculatedDynamicTotal: string | null;
  lineItems: PriceBreakdownLineItem[];
  publicSummary: PublicPriceSummaryDTO;
}

function buildDynamicEstimate(params: {
  input: PricingCalculationInput;
  purityCode: string | null;
  purityDisplayLabel: string;
  rate: GoldRateRecordDTO | null;
  policy: PricingPolicyConfig;
  currency: string;
}): {
  canComputeDynamic: boolean;
  unavailableReason: string | null;
  applicableRatePerGram: string | null;
  metalValue: string | null;
  makingCharges: string | null;
  makingChargeRuleLabel: string | null;
  wastageCharges: string | null;
  wastageRuleLabel: string | null;
  stoneValue: string;
  otherCharges: string;
  preTaxTotal: string | null;
  taxRatePercent: string;
  taxAmount: string | null;
  calculatedDynamicTotal: string | null;
  netWeightStr: string | null;
  lineItems: PriceBreakdownLineItem[];
} {
  const { input, purityCode, purityDisplayLabel, rate, policy, currency } = params;

  const netWeightDec = tryParseDecimal(input.netMetalWeight ?? null);
  const netWeightStr = netWeightDec && cmpDec(netWeightDec, ZERO_DEC) > 0 ? toFixedString(netWeightDec, 3) : null;
  const stoneDec = roundHalfUp(tryParseDecimal(input.stoneValue) ?? ZERO_DEC, 2);
  const otherDec = roundHalfUp(tryParseDecimal(input.otherCharges) ?? ZERO_DEC, 2);
  const taxRateDec = parseDecimal(policy.taxRule.taxRatePercent || "3.00");
  const taxRateStr = toFixedString(taxRateDec, 3);

  const isBullion = isRateLinkedBullionMetal(input.metalType);

  if (isBullion && !rate) {
    return {
      canComputeDynamic: false,
      unavailableReason: `No valid benchmark ${input.metalType} rate is currently available for ${purityDisplayLabel}.`,
      applicableRatePerGram: null,
      metalValue: null,
      makingCharges: null,
      makingChargeRuleLabel: null,
      wastageCharges: null,
      wastageRuleLabel: null,
      stoneValue: toFixedString(stoneDec, 2),
      otherCharges: toFixedString(otherDec, 2),
      preTaxTotal: null,
      taxRatePercent: taxRateStr,
      taxAmount: null,
      calculatedDynamicTotal: null,
      netWeightStr,
      lineItems: [],
    };
  }

  if (isBullion && rate) {
    if (rate.metalType !== input.metalType) {
      throw new Error(
        `Metal mismatch prevented: cannot apply '${rate.metalType}' rate to '${input.metalType}' product.`
      );
    }
    const reqPurity = canonicalizePurityCode(purityCode);
    const ratePurity = canonicalizePurityCode(rate.purityCode);
    if (reqPurity && ratePurity && reqPurity !== ratePurity) {
      throw new Error(
        `Purity mismatch prevented: cannot apply '${ratePurity}' rate directly to '${reqPurity}' without explicit conversion.`
      );
    }
  }

  // Non-gold / non-bullion products (diamond, gemstone, fashion, other) never force gold rate math.
  if (!isBullion) {
    const makingValDec = tryParseDecimal(input.makingChargeValue) ?? ZERO_DEC;
    const makingChargesDec =
      input.makingChargeType === "flat"
        ? roundHalfUp(makingValDec, 2)
        : input.makingChargeType === "per_gram" && netWeightDec
          ? roundHalfUp(mulDec(netWeightDec, makingValDec), 2)
          : ZERO_DEC;
    const makingRuleLabel =
      input.makingChargeType === "flat"
        ? "Craftsmanship / Making (Flat)"
        : input.makingChargeType === "per_gram"
          ? `Making (₹${toPlainString(makingValDec)}/g)`
          : "Making (Flat/Craft)";

    const preTaxDec = roundHalfUp(addDec(addDec(makingChargesDec, stoneDec), otherDec), 2);
    const taxResult = computeTax(preTaxDec, taxRateDec, policy.taxRule.displayMode);

    const lineItems: PriceBreakdownLineItem[] = [];
    if (cmpDec(stoneDec, ZERO_DEC) > 0) {
      lineItems.push({
        key: "stone",
        label: "Diamond / Gemstone Value",
        detail: "Certified stones & setting",
        amount: toFixedString(stoneDec, 2),
      });
    }
    if (cmpDec(makingChargesDec, ZERO_DEC) > 0) {
      lineItems.push({
        key: "making",
        label: "Making & Craftsmanship",
        detail: makingRuleLabel,
        amount: toFixedString(makingChargesDec, 2),
      });
    }
    if (cmpDec(otherDec, ZERO_DEC) > 0) {
      lineItems.push({
        key: "other",
        label: input.otherChargesLabel || "Certification / Other Charges",
        detail: "Fixed surcharge",
        amount: toFixedString(otherDec, 2),
      });
    }
    lineItems.push({
      key: "tax",
      label: policy.taxRule.taxLabel,
      detail: `${toPlainString(taxRateDec)}% (${policy.taxRule.displayMode})`,
      amount: toFixedString(taxResult.taxAmountDec, 2),
    });

    return {
      canComputeDynamic: true,
      unavailableReason: null,
      applicableRatePerGram: null,
      metalValue: "0.00",
      makingCharges: toFixedString(makingChargesDec, 2),
      makingChargeRuleLabel: makingRuleLabel,
      wastageCharges: "0.00",
      wastageRuleLabel: null,
      stoneValue: toFixedString(stoneDec, 2),
      otherCharges: toFixedString(otherDec, 2),
      preTaxTotal: toFixedString(taxResult.preTaxDec, 2),
      taxRatePercent: taxRateStr,
      taxAmount: toFixedString(taxResult.taxAmountDec, 2),
      calculatedDynamicTotal: toFixedString(taxResult.totalDec, 2),
      netWeightStr,
      lineItems,
    };
  }

  if (!netWeightDec || cmpDec(netWeightDec, ZERO_DEC) <= 0) {
    return {
      canComputeDynamic: false,
      unavailableReason: "Net metal weight is required for dynamic bullion price calculation.",
      applicableRatePerGram: rate ? toFixedString(rate.ratePerGram, 4) : null,
      metalValue: null,
      makingCharges: null,
      makingChargeRuleLabel: null,
      wastageCharges: null,
      wastageRuleLabel: null,
      stoneValue: toFixedString(stoneDec, 2),
      otherCharges: toFixedString(otherDec, 2),
      preTaxTotal: null,
      taxRatePercent: taxRateStr,
      taxAmount: null,
      calculatedDynamicTotal: null,
      netWeightStr: null,
      lineItems: [],
    };
  }

  // Rate is already purity-specific (e.g., 916 = per-gram 22K rate; NEVER multiply by purity again).
  const baseRateDec = parseDecimal(rate!.ratePerGram);
  const cityAdjDec = policy.cityAdjustment.enabled
    ? tryParseDecimal(policy.cityAdjustment.defaultAdjustmentPerGramInr) ?? ZERO_DEC
    : ZERO_DEC;
  const shopPremiumDec = tryParseDecimal(input.localPremiumPerGram ?? "0") ?? ZERO_DEC;

  const effectiveRateDec = maxDec(ZERO_DEC, roundHalfUp(addDec(addDec(baseRateDec, cityAdjDec), shopPremiumDec), 4));

  // Metal value strictly uses netMetalWeight (excluding diamond/stone weight).
  const metalValueDec = roundHalfUp(mulDec(netWeightDec, effectiveRateDec), 2);

  // Making charges
  const makingValDec = tryParseDecimal(input.makingChargeValue) ?? ZERO_DEC;
  let makingChargesDec = ZERO_DEC;
  let makingRuleLabel = "";
  if (input.makingChargeType === "percentage") {
    makingChargesDec = pctOf(metalValueDec, makingValDec, 2);
    makingRuleLabel = `${toPlainString(makingValDec)}% of metal value`;
  } else if (input.makingChargeType === "per_gram") {
    makingChargesDec = roundHalfUp(mulDec(netWeightDec, makingValDec), 2);
    makingRuleLabel = `${formatInrCurrency(makingValDec, { currency })}/g × ${toPlainString(netWeightDec)}g`;
  } else {
    makingChargesDec = roundHalfUp(makingValDec, 2);
    makingRuleLabel = "Flat craftsmanship charge";
  }

  // Wastage (configurable policy gated)
  const wastageAllowed =
    policy.wastagePolicy.enabled && policy.wastagePolicy.allowedTypes.includes(input.wastageType);
  const wastageValDec = wastageAllowed ? (tryParseDecimal(input.wastageValue) ?? ZERO_DEC) : ZERO_DEC;
  let wastageChargesDec = ZERO_DEC;
  let wastageRuleLabel: string | null = null;
  if (wastageAllowed && input.wastageType === "percentage" && cmpDec(wastageValDec, ZERO_DEC) > 0) {
    wastageChargesDec = pctOf(metalValueDec, wastageValDec, 2);
    wastageRuleLabel = `${toPlainString(wastageValDec)}% of metal value`;
  } else if (wastageAllowed && input.wastageType === "per_gram" && cmpDec(wastageValDec, ZERO_DEC) > 0) {
    wastageChargesDec = roundHalfUp(mulDec(netWeightDec, wastageValDec), 2);
    wastageRuleLabel = `${formatInrCurrency(wastageValDec, { currency })}/g wastage`;
  }

  // Pre-tax subtotal & tax
  let preTaxTotalDec = addDec(metalValueDec, makingChargesDec);
  preTaxTotalDec = addDec(preTaxTotalDec, wastageChargesDec);
  preTaxTotalDec = addDec(preTaxTotalDec, stoneDec);
  preTaxTotalDec = addDec(preTaxTotalDec, otherDec);
  preTaxTotalDec = roundHalfUp(preTaxTotalDec, 2);

  const taxResult = computeTax(preTaxTotalDec, taxRateDec, policy.taxRule.displayMode);

  const lineItems: PriceBreakdownLineItem[] = [
    {
      key: "metal",
      label: `${purityDisplayLabel} Value`,
      detail: `${toPlainString(netWeightDec)}g net × ${formatInrCurrency(effectiveRateDec, { currency })}/g`,
      amount: toFixedString(metalValueDec, 2),
    },
    {
      key: "making",
      label: "Making Charges",
      detail: makingRuleLabel,
      amount: toFixedString(makingChargesDec, 2),
    },
  ];

  if (cmpDec(wastageChargesDec, ZERO_DEC) > 0 && wastageRuleLabel) {
    lineItems.push({
      key: "wastage",
      label: "Wastage",
      detail: wastageRuleLabel,
      amount: toFixedString(wastageChargesDec, 2),
    });
  }
  if (cmpDec(stoneDec, ZERO_DEC) > 0) {
    lineItems.push({
      key: "stone",
      label: "Stone / Diamond Value",
      detail: "Billed separately from net gold weight",
      amount: toFixedString(stoneDec, 2),
    });
  }
  if (cmpDec(otherDec, ZERO_DEC) > 0) {
    lineItems.push({
      key: "other",
      label: input.otherChargesLabel || "Other / Certification Charges",
      detail: "Hallmark / certification / handling",
      amount: toFixedString(otherDec, 2),
    });
  }
  lineItems.push({
    key: "tax",
    label: policy.taxRule.taxLabel,
    detail: `${toPlainString(taxRateDec)}% (${policy.taxRule.displayMode})`,
    amount: toFixedString(taxResult.taxAmountDec, 2),
  });

  return {
    canComputeDynamic: true,
    unavailableReason: null,
    applicableRatePerGram: toFixedString(effectiveRateDec, 4),
    metalValue: toFixedString(metalValueDec, 2),
    makingCharges: toFixedString(makingChargesDec, 2),
    makingChargeRuleLabel: makingRuleLabel,
    wastageCharges: toFixedString(wastageChargesDec, 2),
    wastageRuleLabel,
    stoneValue: toFixedString(stoneDec, 2),
    otherCharges: toFixedString(otherDec, 2),
    preTaxTotal: toFixedString(taxResult.preTaxDec, 2),
    taxRatePercent: taxRateStr,
    taxAmount: toFixedString(taxResult.taxAmountDec, 2),
    calculatedDynamicTotal: toFixedString(taxResult.totalDec, 2),
    netWeightStr,
    lineItems,
  };
}

function computeTax(
  amountDec: ReturnType<typeof parseDecimal>,
  taxRatePercentDec: ReturnType<typeof parseDecimal>,
  mode: "exclusive" | "inclusive"
) {
  if (mode === "inclusive") {
    const divisor = addDec("100", taxRatePercentDec);
    const preTaxDec = roundHalfUp(divDec(mulDec(amountDec, "100"), divisor, 6), 2);
    const taxAmountDec = roundHalfUp(subDec(amountDec, preTaxDec), 2);
    return {
      preTaxDec,
      taxAmountDec,
      totalDec: roundHalfUp(amountDec, 2),
    };
  }

  const taxAmountDec = pctOf(amountDec, taxRatePercentDec, 2);
  const totalDec = roundHalfUp(addDec(amountDec, taxAmountDec), 2);
  return {
    preTaxDec: roundHalfUp(amountDec, 2),
    taxAmountDec,
    totalDec,
  };
}

function buildSourceBadge(params: {
  pricingMode: PricingMode;
  rate: GoldRateRecordDTO | null;
  isRateUnavailable: boolean;
}): string {
  if (params.pricingMode === "quote_only") return "Quotation on Enquiry";
  if (params.pricingMode === "manual_fixed") return "Seller Fixed Price";
  if (params.isRateUnavailable || !params.rate) return "Benchmark Rate Pending";
  const parts: string[] = [];
  parts.push(params.rate.isManualFallback ? "Admin Fallback Rate" : "Authorised Rate-Linked");
  if (params.rate.isHolidayOrWeekend) parts.push("Holiday/Weekend Carry-Forward");
  if (params.rate.isStale) parts.push("Stale Rate");
  return parts.join(" · ");
}

/**
 * Deterministic jewellery price calculator supporting:
 * 1. Dynamic bullion-linked pricing (`dynamic_metal`)
 * 2. Seller-set fixed manual price (`manual_fixed`) retaining internal dynamic estimate alongside
 * 3. Quote-only pieces (`quote_only`)
 * 4. Explicit non-gold and stone-weight protection
 */
export function calculateJewelleryPrice(
  input: PricingCalculationInput,
  rate: GoldRateRecordDTO | null,
  policy: PricingPolicyConfig = DEFAULT_PRICING_POLICY
): PricingCalculationResult {
  const currency = input.currency || policy.defaultCurrency || "INR";
  const purityCode = canonicalizePurityCode(input.purityCode);
  const purityDisplayLabel = formatPurityDisplayLabel(input.metalType, purityCode);
  const metalFinishNote = input.metalFinishNote?.trim() || null;

  if (input.pricingMode === "quote_only") {
    const netWeightDec = tryParseDecimal(input.netMetalWeight ?? null);
    const netWeightStr = netWeightDec && cmpDec(netWeightDec, ZERO_DEC) > 0 ? toFixedString(netWeightDec, 3) : null;
    const summary: PublicPriceSummaryDTO = {
      pricingMode: "quote_only",
      isManualPrice: false,
      isStaleRate: false,
      isManualRateSource: false,
      isHolidayOrWeekendRate: false,
      isRateUnavailable: false,
      rateUnavailableReason: null,
      currency,
      metalType: input.metalType,
      purityCode,
      purityDisplayLabel,
      metalFinishNote,
      netMetalWeight: netWeightStr,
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
      otherChargesLabel: input.otherChargesLabel || null,
      preTaxTotal: null,
      taxRatePercent: null,
      taxLabel: null,
      taxDisplayMode: policy.taxRule.displayMode,
      taxAmount: null,
      estimatedTotal: null,
      displayPriceLabel: "Quotation on Showroom Enquiry",
      priceSourceBadge: "Quotation on Enquiry",
      calculatedAt: new Date().toISOString(),
      lineItems: [],
    };

    return {
      pricingMode: "quote_only",
      isManualPrice: false,
      isStaleRate: false,
      isManualRateSource: false,
      isHolidayOrWeekendRate: false,
      isRateUnavailable: false,
      rateUnavailableReason: null,
      rateRecordId: null,
      currency,
      metalType: input.metalType,
      purityCode,
      purityDisplayLabel,
      metalFinishNote,
      netMetalWeight: netWeightStr,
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
      otherChargesLabel: input.otherChargesLabel || null,
      preTaxTotal: null,
      taxRatePercent: null,
      taxLabel: null,
      taxDisplayMode: policy.taxRule.displayMode,
      taxAmount: null,
      estimatedTotal: null,
      manualSellingPrice: null,
      calculatedDynamicTotal: null,
      lineItems: [],
      publicSummary: summary,
    };
  }

  const dyn = buildDynamicEstimate({
    input,
    purityCode,
    purityDisplayLabel,
    rate,
    policy,
    currency,
  });

  if (input.pricingMode === "manual_fixed") {
    const manualDec = tryParseDecimal(input.manualSellingPrice ?? null);
    if (!manualDec || cmpDec(manualDec, ZERO_DEC) <= 0) {
      throw new Error("Manual selling price must be greater than zero when pricingMode is manual_fixed.");
    }
    const manualPriceStr = toFixedString(roundHalfUp(manualDec, 2), 2);
    const displayLabel = formatInrCurrency(manualPriceStr, { currency });

    const manualLineItems: PriceBreakdownLineItem[] = [
      {
        key: "manual_fixed",
        label: "Showroom Fixed Price",
        detail: "Set directly by verified showroom",
        amount: manualPriceStr,
      },
    ];

    const summary: PublicPriceSummaryDTO = {
      pricingMode: "manual_fixed",
      isManualPrice: true,
      isStaleRate: false,
      isManualRateSource: false,
      isHolidayOrWeekendRate: false,
      isRateUnavailable: false,
      rateUnavailableReason: null,
      currency,
      metalType: input.metalType,
      purityCode,
      purityDisplayLabel,
      metalFinishNote,
      netMetalWeight: dyn.netWeightStr,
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
      otherChargesLabel: input.otherChargesLabel || null,
      preTaxTotal: manualPriceStr,
      taxRatePercent: null,
      taxLabel: policy.taxRule.taxLabel,
      taxDisplayMode: policy.taxRule.displayMode,
      taxAmount: null,
      estimatedTotal: manualPriceStr,
      displayPriceLabel: displayLabel,
      priceSourceBadge: "Seller Fixed Price",
      calculatedAt: new Date().toISOString(),
      lineItems: manualLineItems,
    };

    return {
      pricingMode: "manual_fixed",
      isManualPrice: true,
      isStaleRate: Boolean(rate?.isStale),
      isManualRateSource: Boolean(rate?.isManualFallback),
      isHolidayOrWeekendRate: Boolean(rate?.isHolidayOrWeekend),
      isRateUnavailable: false,
      rateUnavailableReason: dyn.canComputeDynamic ? null : dyn.unavailableReason,
      rateRecordId: dyn.canComputeDynamic && rate ? rate.id : null,
      currency,
      metalType: input.metalType,
      purityCode,
      purityDisplayLabel,
      metalFinishNote,
      netMetalWeight: dyn.netWeightStr,
      applicableRatePerGram: dyn.applicableRatePerGram,
      rateEffectiveDate: rate?.effectiveDate ?? null,
      rateFetchedAt: rate?.fetchedAt ?? null,
      rateType: rate?.rateType ?? null,
      rateProviderCode: rate?.providerCode ?? null,
      metalValue: dyn.metalValue,
      makingCharges: dyn.makingCharges,
      makingChargeRuleLabel: dyn.makingChargeRuleLabel,
      wastageCharges: dyn.wastageCharges,
      wastageRuleLabel: dyn.wastageRuleLabel,
      stoneValue: dyn.stoneValue,
      otherCharges: dyn.otherCharges,
      otherChargesLabel: input.otherChargesLabel || null,
      preTaxTotal: dyn.preTaxTotal,
      taxRatePercent: dyn.taxRatePercent,
      taxLabel: policy.taxRule.taxLabel,
      taxDisplayMode: policy.taxRule.displayMode,
      taxAmount: dyn.taxAmount,
      estimatedTotal: manualPriceStr,
      manualSellingPrice: manualPriceStr,
      // Seller keeps internal benchmark reference while public sees Seller Fixed Price
      calculatedDynamicTotal: dyn.calculatedDynamicTotal,
      lineItems: manualLineItems,
      publicSummary: summary,
    };
  }

  // dynamic_metal mode
  const isUnavailable = !dyn.canComputeDynamic;
  const displayPriceLabel = isUnavailable
    ? "Rate Unavailable — Enquiry Only"
    : formatInrCurrency(dyn.calculatedDynamicTotal, { currency });

  const sourceBadge = buildSourceBadge({
    pricingMode: "dynamic_metal",
    rate,
    isRateUnavailable: isUnavailable,
  });

  const summary: PublicPriceSummaryDTO = {
    pricingMode: "dynamic_metal",
    isManualPrice: false,
    isStaleRate: Boolean(!isUnavailable && rate?.isStale),
    isManualRateSource: Boolean(!isUnavailable && rate?.isManualFallback),
    isHolidayOrWeekendRate: Boolean(!isUnavailable && rate?.isHolidayOrWeekend),
    isRateUnavailable: isUnavailable,
    rateUnavailableReason: dyn.unavailableReason,
    currency,
    metalType: input.metalType,
    purityCode,
    purityDisplayLabel,
    metalFinishNote,
    netMetalWeight: dyn.netWeightStr,
    applicableRatePerGram: dyn.applicableRatePerGram,
    rateEffectiveDate: rate?.effectiveDate ?? null,
    rateFetchedAt: rate?.fetchedAt ?? null,
    rateType: rate?.rateType ?? null,
    rateProviderCode: rate?.providerCode ?? null,
    metalValue: dyn.metalValue,
    makingCharges: dyn.makingCharges,
    makingChargeRuleLabel: dyn.makingChargeRuleLabel,
    wastageCharges: dyn.wastageCharges,
    wastageRuleLabel: dyn.wastageRuleLabel,
    stoneValue: dyn.stoneValue,
    otherCharges: dyn.otherCharges,
    otherChargesLabel: input.otherChargesLabel || null,
    preTaxTotal: dyn.preTaxTotal,
    taxRatePercent: dyn.taxRatePercent,
    taxLabel: policy.taxRule.taxLabel,
    taxDisplayMode: policy.taxRule.displayMode,
    taxAmount: dyn.taxAmount,
    estimatedTotal: dyn.calculatedDynamicTotal,
    displayPriceLabel,
    priceSourceBadge: sourceBadge,
    calculatedAt: new Date().toISOString(),
    lineItems: dyn.lineItems,
  };

  return {
    pricingMode: "dynamic_metal",
    isManualPrice: false,
    isStaleRate: Boolean(!isUnavailable && rate?.isStale),
    isManualRateSource: Boolean(!isUnavailable && rate?.isManualFallback),
    isHolidayOrWeekendRate: Boolean(!isUnavailable && rate?.isHolidayOrWeekend),
    isRateUnavailable: isUnavailable,
    rateUnavailableReason: dyn.unavailableReason,
    rateRecordId: !isUnavailable && rate ? rate.id : null,
    currency,
    metalType: input.metalType,
    purityCode,
    purityDisplayLabel,
    metalFinishNote,
    netMetalWeight: dyn.netWeightStr,
    applicableRatePerGram: dyn.applicableRatePerGram,
    rateEffectiveDate: rate?.effectiveDate ?? null,
    rateFetchedAt: rate?.fetchedAt ?? null,
    rateType: rate?.rateType ?? null,
    rateProviderCode: rate?.providerCode ?? null,
    metalValue: dyn.metalValue,
    makingCharges: dyn.makingCharges,
    makingChargeRuleLabel: dyn.makingChargeRuleLabel,
    wastageCharges: dyn.wastageCharges,
    wastageRuleLabel: dyn.wastageRuleLabel,
    stoneValue: dyn.stoneValue,
    otherCharges: dyn.otherCharges,
    otherChargesLabel: input.otherChargesLabel || null,
    preTaxTotal: dyn.preTaxTotal,
    taxRatePercent: dyn.taxRatePercent,
    taxLabel: policy.taxRule.taxLabel,
    taxDisplayMode: policy.taxRule.displayMode,
    taxAmount: dyn.taxAmount,
    estimatedTotal: dyn.calculatedDynamicTotal,
    manualSellingPrice: null,
    calculatedDynamicTotal: dyn.calculatedDynamicTotal,
    lineItems: dyn.lineItems,
    publicSummary: summary,
  };
}
