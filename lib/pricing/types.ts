import { z } from "zod";

export const PRICING_MODES = ["dynamic_metal", "manual_fixed", "quote_only"] as const;
export type PricingMode = (typeof PRICING_MODES)[number];

export const METAL_TYPES = [
  "gold",
  "silver",
  "platinum",
  "diamond",
  "gemstone",
  "fashion",
  "other",
] as const;
export type ProductMetalType = (typeof METAL_TYPES)[number];

export const RATE_METALS = ["gold", "silver", "platinum"] as const;
export type RateMetalType = (typeof RATE_METALS)[number];

export const RATE_TYPES = ["AM", "PM", "SPOT"] as const;
export type RateType = (typeof RATE_TYPES)[number];

export const PREFERRED_RATE_TYPES = ["PLATFORM_DEFAULT", "AM", "PM", "SPOT"] as const;
export type PreferredRateType = (typeof PREFERRED_RATE_TYPES)[number];

export const WEIGHT_UNITS = ["1g", "10g", "100g", "1kg"] as const;
export type RateWeightUnit = (typeof WEIGHT_UNITS)[number];

export const MAKING_CHARGE_TYPES = ["percentage", "per_gram", "flat"] as const;
export type MakingChargeType = (typeof MAKING_CHARGE_TYPES)[number];

export const WASTAGE_TYPES = ["none", "percentage", "per_gram"] as const;
export type WastageType = (typeof WASTAGE_TYPES)[number];

export const RATE_VALIDATION_STATUSES = ["valid", "stale", "invalid", "superseded"] as const;
export type RateValidationStatus = (typeof RATE_VALIDATION_STATUSES)[number];

export const QUOTATION_STATUSES = [
  "draft",
  "issued",
  "revised",
  "superseded",
  "accepted",
  "declined",
  "expired",
  "withdrawn",
  "cancelled",
  "revision_requested",
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export function isRateLinkedBullionMetal(metalType?: string | null): metalType is RateMetalType {
  return metalType === "gold" || metalType === "silver" || metalType === "platinum";
}

/**
 * Canonicalizes karat/millesimal strings into standardized purity codes without guessing finishes.
 * Preserves unknown/custom codes (e.g. "995", "925") so new purities work cleanly.
 */
export function canonicalizePurityCode(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const compact = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!compact) return null;

  if (compact === "999" || compact === "24K" || compact === "24KT" || compact === "9995" || compact === "999FINE") {
    return "999";
  }
  if (compact === "995" || compact === "23K" || compact === "23KT" || compact === "9950") {
    return "995";
  }
  if (compact === "916" || compact === "22K" || compact === "22KT" || compact === "916HALLMARK") {
    return "916";
  }
  if (compact === "750" || compact === "18K" || compact === "18KT") {
    return "750";
  }
  if (compact === "585" || compact === "14K" || compact === "14KT") {
    return "585";
  }
  if (compact === "925" || compact === "STERLING") {
    return "925";
  }
  if (compact === "950" || compact === "PT950") {
    return "950";
  }

  return raw.trim().toUpperCase().slice(0, 20);
}

export function formatPurityDisplayLabel(metalType?: string | null, purityCode?: string | null): string {
  const norm = canonicalizePurityCode(purityCode);
  const metalLabel = metalType ? metalType.charAt(0).toUpperCase() + metalType.slice(1) : "Jewellery";
  if (!norm) return metalLabel;

  if (metalType === "gold" || !metalType) {
    switch (norm) {
      case "999":
        return "24K Gold (999)";
      case "995":
        return "23K+ Gold (995)";
      case "916":
        return "22K Gold (916)";
      case "750":
        return "18K Gold (750)";
      case "585":
        return "14K Gold (585)";
      default:
        return `${norm} Gold`;
    }
  }

  if (metalType === "silver") {
    if (norm === "999") return "Fine Silver (999)";
    if (norm === "925") return "Sterling Silver (925)";
    return `Silver ${norm}`;
  }

  return `${metalLabel} (${norm})`;
}

/**
 * Unresolved pricing business rules remain configurable via `platform_settings['pricing.policy']`.
 */
export const pricingPolicySchema = z.object({
  activeProviderCode: z.enum(["none", "ibja_licensed", "custom_json"]).default("none"),
  providerLicenseConfirmed: z.boolean().default(false),
  rateSelectionSession: z.enum(["LATEST", "AM", "PM", "SPOT"]).default("LATEST"),
  staleAfterHours: z.number().min(1).max(720).default(36),
  weekendHolidayMaxCarryHours: z.number().min(12).max(240).default(84),
  allowWeekendHolidayCarryForward: z.boolean().default(true),
  holidayDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).default([]),
  defaultCurrency: z.string().default("INR"),
  cityAdjustment: z
    .object({
      enabled: z.boolean().default(false),
      cityName: z.string().default("Nagpur"),
      defaultAdjustmentPerGramInr: z.string().default("0.00"),
      policyStatus: z.string().default("pending_founder_approval"),
    })
    .default({
      enabled: false,
      cityName: "Nagpur",
      defaultAdjustmentPerGramInr: "0.00",
      policyStatus: "pending_founder_approval",
    }),
  taxRule: z
    .object({
      profileCode: z.string().default("IN_GOLD_GST_DEFAULT"),
      taxLabel: z.string().default("GST (Configurable Reference)"),
      taxRatePercent: z.string().default("3.00"),
      displayMode: z.enum(["exclusive", "inclusive"]).default("exclusive"),
      taxAdvisorApproved: z.boolean().default(false),
    })
    .default({
      profileCode: "IN_GOLD_GST_DEFAULT",
      taxLabel: "GST (Configurable Reference)",
      taxRatePercent: "3.00",
      displayMode: "exclusive",
      taxAdvisorApproved: false,
    }),
  wastagePolicy: z
    .object({
      enabled: z.boolean().default(true),
      allowedTypes: z.array(z.enum(WASTAGE_TYPES)).default(["none", "percentage", "per_gram"]),
      defaultType: z.enum(WASTAGE_TYPES).default("none"),
      maxPercentLimit: z.number().min(0).max(100).nullable().default(null),
    })
    .default({
      enabled: true,
      allowedTypes: ["none", "percentage", "per_gram"],
      defaultType: "none",
      maxPercentLimit: null,
    }),
  quotationPolicy: z
    .object({
      defaultValidityHours: z.number().min(1).max(720).default(24),
      maxValidityHours: z.number().min(1).max(720).default(168),
      allowManualAdjustment: z.boolean().default(true),
      requireAdjustmentReason: z.boolean().default(true),
      maxNegativeDeltaPercent: z.number().min(0).max(100).nullable().default(null),
      maxPositiveDeltaPercent: z.number().min(0).max(500).nullable().default(null),
      lockPricesOnIssue: z.boolean().default(true),
    })
    .default({
      defaultValidityHours: 24,
      maxValidityHours: 168,
      allowManualAdjustment: true,
      requireAdjustmentReason: true,
      maxNegativeDeltaPercent: null,
      maxPositiveDeltaPercent: null,
      lockPricesOnIssue: true,
    }),
  manualOverridePolicy: z
    .object({
      allowSellerManualPrice: z.boolean().default(true),
      requireOverrideReason: z.boolean().default(true),
      maxDeltaFromCalculatedPercent: z.number().min(0).max(500).nullable().default(null),
    })
    .default({
      allowSellerManualPrice: true,
      requireOverrideReason: true,
      maxDeltaFromCalculatedPercent: null,
    }),
  supportedPurities: z.array(z.string()).default(["999", "916", "750", "585", "995"]),
  supportedMetals: z.array(z.string()).default(["gold", "silver"]),
});

export type PricingPolicyConfig = z.infer<typeof pricingPolicySchema>;

export const DEFAULT_PRICING_POLICY: PricingPolicyConfig = pricingPolicySchema.parse({});

export interface GoldRateRecordDTO {
  id: string;
  metalType: RateMetalType;
  purityCode: string;
  currency: string;
  providerCode: string;
  sourceType: "provider" | "manual_admin";
  rateType: RateType;
  originalValue: string;
  originalUnit: RateWeightUnit;
  ratePerGram: string;
  effectiveDate: string; // YYYY-MM-DD
  marketSessionLabel: string | null;
  fetchedAt: string;
  validUntil: string | null;
  isManualFallback: boolean;
  isHolidayOrWeekend: boolean;
  validationStatus: RateValidationStatus;
  rejectionReason: string | null;
  sourceReference: string | null;
  notes: string | null;
  isStale: boolean;
  ageHours: number;
  freshnessLabel: string;
  createdAt: string;
}

export interface PriceBreakdownLineItem {
  key: string;
  label: string;
  detail: string;
  amount: string;
}

export interface PublicPriceSummaryDTO {
  pricingMode: PricingMode;
  isManualPrice: boolean;
  isStaleRate: boolean;
  isManualRateSource: boolean;
  isHolidayOrWeekendRate: boolean;
  isRateUnavailable: boolean;
  rateUnavailableReason: string | null;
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
  displayPriceLabel: string;
  priceSourceBadge: string;
  calculatedAt: string | null;
  lineItems: PriceBreakdownLineItem[];
}

export interface SellerPricingProfileDTO {
  id: string;
  productId: string;
  shopId: string;
  pricingMode: PricingMode;
  metalType: ProductMetalType;
  purityCode: string | null;
  metalFinishNote: string | null;
  netMetalWeight: string | null;
  makingChargeType: MakingChargeType;
  makingChargeValue: string;
  wastageType: WastageType;
  wastageValue: string;
  stoneValue: string;
  otherCharges: string;
  otherChargesLabel: string | null;
  manualSellingPrice: string | null;
  manualOverrideReason: string | null;
  manualSetBy: string | null;
  manualSetAt: string | null;
  preferredRateType: PreferredRateType;
  localPremiumPerGram: string;
  taxProfileCode: string | null;
  currency: string;
  isPricingActive: boolean;
  updatedAt: string;
  calculatedDynamicTotal: string | null;
  publicSummary: PublicPriceSummaryDTO | null;
}

export interface QuotationDTO {
  id: string;
  quotationGroupId: string;
  quotationNumber: string;
  versionNumber: number;
  enquiryId: string;
  customRequestId?: string | null;
  shopId: string;
  productId: string | null;
  customerId: string | null;
  rateRecordId: string | null;
  priceSnapshotId: string | null;
  status: QuotationStatus;
  effectiveStatus: QuotationStatus; // Reflects expiry without mutating stored row
  isExpired: boolean;
  pricingMode: "dynamic_metal" | "manual_fixed" | "custom_quote";
  isManualAdjustment: boolean;
  currency: string;
  rateSnapshot: Record<string, unknown>;
  inputsSnapshot: Record<string, unknown>;
  breakdownSnapshot: Record<string, unknown>;
  calculatedPreTax: string;
  calculatedTax: string;
  calculatedTotal: string;
  adjustedPreTax: string | null;
  adjustedTax: string | null;
  adjustedTotal: string;
  adjustmentDelta: string;
  adjustmentReason: string | null;
  validityHours: string;
  issuedAt: string;
  validUntil: string;
  sellerNotes: string | null;
  proposedDesignDetails?: string | null;
  acceptedAt?: string | null;
  declinedAt?: string | null;
  withdrawnAt?: string | null;
  revisionRequestedAt?: string | null;
  customerResponseMessage?: string | null;
  version?: number;
  supersededById: string | null;
  createdAt: string;
  productTitle?: string | null;
  shopName?: string | null;
  shopSlug?: string | null;
  enquiryReferenceNumber?: string | null;
  customRequestReferenceNumber?: string | null;
  statusHistory?: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    actorRole: string;
    actorName: string | null;
    message: string | null;
    createdAt: string;
  }>;
}

const decimalStringSchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v), "Must be a valid decimal number.");

const nonNegativeDecimalSchema = decimalStringSchema.refine(
  (v) => Number(v) >= 0 && !v.startsWith("-"),
  "Must be non-negative."
);

export const productPricingProfileInputSchema = z
  .object({
    pricingMode: z.enum(PRICING_MODES),
    metalType: z.enum(METAL_TYPES),
    purityCode: z.string().trim().max(20).optional().nullable(),
    metalFinishNote: z.string().trim().max(200).optional().nullable(),
    netMetalWeight: decimalStringSchema.optional().nullable(),
    makingChargeType: z.enum(MAKING_CHARGE_TYPES).default("percentage"),
    makingChargeValue: nonNegativeDecimalSchema.default("0"),
    wastageType: z.enum(WASTAGE_TYPES).default("none"),
    wastageValue: nonNegativeDecimalSchema.default("0"),
    stoneValue: nonNegativeDecimalSchema.default("0"),
    otherCharges: nonNegativeDecimalSchema.default("0"),
    otherChargesLabel: z.string().trim().max(120).optional().nullable(),
    manualSellingPrice: decimalStringSchema.optional().nullable(),
    manualOverrideReason: z.string().trim().max(400).optional().nullable(),
    preferredRateType: z.enum(PREFERRED_RATE_TYPES).default("PLATFORM_DEFAULT"),
    localPremiumPerGram: decimalStringSchema.default("0"),
    taxProfileCode: z.string().trim().max(60).optional().nullable(),
    isPricingActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.netMetalWeight && Number(data.netMetalWeight) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["netMetalWeight"],
        message: "Net metal weight must be greater than zero.",
      });
    }

    if (data.pricingMode === "dynamic_metal") {
      if (!isRateLinkedBullionMetal(data.metalType)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["metalType"],
          message:
            "Dynamic bullion pricing is restricted to rate-linked metals (gold, silver, platinum). Use Manual Fixed Price or Quote Only for diamond/gemstone/fashion pieces.",
        });
      }
      if (!data.purityCode || data.purityCode.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["purityCode"],
          message: "Purity code (e.g. 916, 750, 999) is required for dynamic metal pricing.",
        });
      }
      if (!data.netMetalWeight || Number(data.netMetalWeight) <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["netMetalWeight"],
          message: "Net metal weight in grams is required for dynamic metal pricing.",
        });
      }
    }

    if (data.pricingMode === "manual_fixed") {
      if (!data.manualSellingPrice || Number(data.manualSellingPrice) <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["manualSellingPrice"],
          message: "Manual selling price must be greater than zero.",
        });
      }
    }
  });

export type ProductPricingProfileInput = z.infer<typeof productPricingProfileInputSchema>;

export const manualGoldRateInputSchema = z.object({
  metalType: z.enum(RATE_METALS).default("gold"),
  purityCode: z.string().trim().min(2).max(20),
  rateType: z.enum(RATE_TYPES).default("SPOT"),
  originalValue: decimalStringSchema.refine((v) => Number(v) > 0, "Rate value must be positive."),
  originalUnit: z.enum(WEIGHT_UNITS).default("10g"),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Effective date must be YYYY-MM-DD."),
  marketSessionLabel: z.string().trim().max(80).optional().nullable(),
  isHolidayOrWeekend: z.boolean().default(false),
  sourceReference: z.string().trim().max(240).optional().nullable(),
  notes: z.string().trim().min(3, "Admin note/audit reason is required for manual rate entry.").max(500),
  supersedeExistingSlot: z.boolean().default(true),
});

export type ManualGoldRateInput = z.infer<typeof manualGoldRateInputSchema>;

export const quotationIssueInputSchema = z.object({
  enquiryId: z.string().uuid("Valid enquiry identifier is required."),
  pricingMode: z.enum(["dynamic_metal", "manual_fixed", "custom_quote"]),
  metalType: z.enum(METAL_TYPES).default("gold"),
  purityCode: z.string().trim().max(20).optional().nullable(),
  metalFinishNote: z.string().trim().max(200).optional().nullable(),
  netMetalWeight: decimalStringSchema.optional().nullable(),
  makingChargeType: z.enum(MAKING_CHARGE_TYPES).default("percentage"),
  makingChargeValue: nonNegativeDecimalSchema.default("0"),
  wastageType: z.enum(WASTAGE_TYPES).default("none"),
  wastageValue: nonNegativeDecimalSchema.default("0"),
  stoneValue: nonNegativeDecimalSchema.default("0"),
  otherCharges: nonNegativeDecimalSchema.default("0"),
  otherChargesLabel: z.string().trim().max(120).optional().nullable(),
  localPremiumPerGram: decimalStringSchema.default("0"),
  manualAdjustedTotal: decimalStringSchema.optional().nullable(),
  adjustmentReason: z.string().trim().max(400).optional().nullable(),
  validityHours: z.number().min(1).max(720).optional(),
  sellerNotes: z.string().trim().max(1000).optional().nullable(),
  allowStaleRateOverride: z.boolean().default(false),
});

export type QuotationIssueInput = z.infer<typeof quotationIssueInputSchema>;

