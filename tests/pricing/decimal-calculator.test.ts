import { describe, it, expect } from "vitest";
import {
  absDec,
  addDec,
  cmpDec,
  divDec,
  formatInrCurrency,
  mulDec,
  parseDecimal,
  pctOf,
  roundHalfUp,
  subDec,
  toFixedString,
  toPlainString,
} from "@/lib/pricing/decimal";
import { calculateJewelleryPrice } from "@/lib/pricing/calculator";
import { DEFAULT_PRICING_POLICY, type GoldRateRecordDTO, type PricingPolicyConfig } from "@/lib/pricing/types";

function makeRate(overrides: Partial<GoldRateRecordDTO> = {}): GoldRateRecordDTO {
  return {
    id: "rate-916-001",
    metalType: "gold",
    purityCode: "916",
    currency: "INR",
    providerCode: "manual_admin_fallback",
    sourceType: "manual_admin",
    rateType: "SPOT",
    originalValue: "70000.0000",
    originalUnit: "10g",
    ratePerGram: "7000.0000",
    effectiveDate: "2026-11-09",
    marketSessionLabel: "Manual Fallback (SPOT)",
    fetchedAt: "2026-11-09T06:00:00.000Z",
    validUntil: null,
    isManualFallback: true,
    isHolidayOrWeekend: false,
    validationStatus: "valid",
    rejectionReason: null,
    sourceReference: "Test fixture",
    notes: "Unit test fixture",
    isStale: false,
    ageHours: 1,
    freshnessLabel: "Admin Manual Fallback",
    createdAt: "2026-11-09T06:00:00.000Z",
    ...overrides,
  };
}

describe("Exact Fixed-Point Decimal Engine (lib/pricing/decimal.ts)", () => {
  it("avoids IEEE-754 floating-point drift on 0.1 + 0.2 and high-precision bullion math", () => {
    expect(toFixedString(addDec("0.1", "0.2"), 2)).toBe("0.30");
    expect(toFixedString(subDec("100.00", "99.90"), 2)).toBe("0.10");

    // 43.875g * 6854.3219/g = 300733.3733625 -> HALF_UP to 2 decimals = 300733.37
    const product = mulDec("43.875", "6854.3219");
    expect(toPlainString(product)).toBe("300733.3733625");
    expect(toFixedString(product, 2)).toBe("300733.37");
  });

  it("performs symmetric HALF_UP commercial rounding", () => {
    expect(toFixedString(roundHalfUp("10.005", 2), 2)).toBe("10.01");
    expect(toFixedString(roundHalfUp("-10.005", 2), 2)).toBe("-10.01");
    expect(toFixedString(roundHalfUp("10.0049", 2), 2)).toBe("10.00");
    expect(toFixedString(absDec("-125.50"), 2)).toBe("125.50");
  });

  it("performs exact division, percentage computation, and comparison safely", () => {
    // 76543 / 10 = 7654.3000
    expect(toFixedString(divDec("76543", "10", 6), 4)).toBe("7654.3000");
    // 3% of 103400 = 3102.00
    expect(toFixedString(pctOf("103400", "3", 2), 2)).toBe("3102.00");
    expect(cmpDec("7000.00", "7000")).toBe(0);
    expect(cmpDec("7000.01", "7000")).toBe(1);
    expect(cmpDec("6999.99", "7000")).toBe(-1);
    expect(() => divDec("100", "0")).toThrow(/Division by zero/);
  });

  it("formats INR values using authentic Indian Lakh/Crore digit grouping", () => {
    expect(formatInrCurrency("1234567.5")).toBe("₹12,34,567.50");
    expect(formatInrCurrency("485000.00")).toBe("₹4,85,000");
    expect(formatInrCurrency(null)).toBe("—");
  });
});

describe("Jewellery Pricing Calculation Engine (lib/pricing/calculator.ts)", () => {
  it("applies purity-specific per-gram rate directly WITHOUT double-multiplying by purity (22K 916)", () => {
    const rate = makeRate({ purityCode: "916", ratePerGram: "7000.0000" });
    const result = calculateJewelleryPrice(
      {
        pricingMode: "dynamic_metal",
        metalType: "gold",
        purityCode: "22K",
        netMetalWeight: "10.000",
        makingChargeType: "percentage",
        makingChargeValue: "0",
        wastageType: "none",
        wastageValue: "0",
        stoneValue: "0",
        otherCharges: "0",
      },
      rate,
      DEFAULT_PRICING_POLICY
    );

    // Must be 10 * 7000 = 70000, NEVER 10 * 7000 * 0.916
    expect(result.purityCode).toBe("916");
    expect(result.metalValue).toBe("70000.00");
    expect(result.makingCharges).toBe("0.00");
    expect(result.preTaxTotal).toBe("70000.00");
    expect(result.taxAmount).toBe("2100.00");
    expect(result.estimatedTotal).toBe("72100.00");
  });

  it("computes metal and % making charges strictly on net metal weight, excluding stone charges", () => {
    const rate = makeRate({ purityCode: "916", ratePerGram: "7000.0000" });
    const result = calculateJewelleryPrice(
      {
        pricingMode: "dynamic_metal",
        metalType: "gold",
        purityCode: "916",
        netMetalWeight: "10.000",
        makingChargeType: "percentage",
        makingChargeValue: "12",
        wastageType: "percentage",
        wastageValue: "2",
        stoneValue: "25000",
        otherCharges: "1500",
        otherChargesLabel: "BIS HUID Certification",
      },
      rate,
      DEFAULT_PRICING_POLICY
    );

    // Metal = 70,000; Making = 12% of 70,000 = 8,400; Wastage = 2% of 70,000 = 1,400;
    // Stone = 25,000 (excluded from metal/making base); Other = 1,500
    // Pre-tax = 106,300.00; 3% GST = 3,189.00; Total = 109,489.00
    expect(result.metalValue).toBe("70000.00");
    expect(result.makingCharges).toBe("8400.00");
    expect(result.wastageCharges).toBe("1400.00");
    expect(result.stoneValue).toBe("25000.00");
    expect(result.otherCharges).toBe("1500.00");
    expect(result.preTaxTotal).toBe("106300.00");
    expect(result.taxAmount).toBe("3189.00");
    expect(result.estimatedTotal).toBe("109489.00");
  });

  it("supports per-gram and flat making charges as well as wastage policy gating", () => {
    const rate = makeRate({ purityCode: "750", ratePerGram: "5750.0000" });
    const policyNoWastage: PricingPolicyConfig = {
      ...DEFAULT_PRICING_POLICY,
      wastagePolicy: {
        enabled: false,
        allowedTypes: ["none"],
        defaultType: "none",
        maxPercentLimit: null,
      },
    };

    const result = calculateJewelleryPrice(
      {
        pricingMode: "dynamic_metal",
        metalType: "gold",
        purityCode: "18K",
        metalFinishNote: "Rose Gold Finish over 18K Alloy",
        netMetalWeight: "4.560",
        makingChargeType: "per_gram",
        makingChargeValue: "950",
        wastageType: "per_gram",
        wastageValue: "200", // Must be ignored when wastagePolicy.enabled = false
        stoneValue: "50000",
        otherCharges: "0",
      },
      rate,
      policyNoWastage
    );

    // Metal: 4.560 * 5750 = 26,220.00
    // Making: 4.560 * 950 = 4,332.00
    // Wastage disabled by policy -> 0.00
    // Pre-tax = 26220 + 4332 + 50000 = 80552.00
    // GST 3% = 2416.56
    // Total = 82968.56
    expect(result.purityCode).toBe("750");
    expect(result.metalFinishNote).toBe("Rose Gold Finish over 18K Alloy");
    expect(result.metalValue).toBe("26220.00");
    expect(result.makingCharges).toBe("4332.00");
    expect(result.wastageCharges).toBe("0.00");
    expect(result.preTaxTotal).toBe("80552.00");
    expect(result.taxAmount).toBe("2416.56");
    expect(result.estimatedTotal).toBe("82968.56");
  });

  it("handles tax-inclusive policy mode cleanly without losing paisa precision", () => {
    const rate = makeRate({ purityCode: "916", ratePerGram: "7000.0000" });
    const inclusivePolicy: PricingPolicyConfig = {
      ...DEFAULT_PRICING_POLICY,
      taxRule: {
        ...DEFAULT_PRICING_POLICY.taxRule,
        taxRatePercent: "3.00",
        displayMode: "inclusive",
      },
    };

    const result = calculateJewelleryPrice(
      {
        pricingMode: "dynamic_metal",
        metalType: "gold",
        purityCode: "916",
        netMetalWeight: "10.000",
        makingChargeType: "flat",
        makingChargeValue: "3000",
        wastageType: "none",
        wastageValue: "0",
        stoneValue: "0",
        otherCharges: "0",
      },
      rate,
      inclusivePolicy
    );

    // Combined gross = 70000 + 3000 = 73000.00
    // preTax = 73000 / 1.03 = 70873.79, tax = 2126.21 (sum = 73000.00)
    expect(result.estimatedTotal).toBe("73000.00");
    expect(result.preTaxTotal).toBe("70873.79");
    expect(result.taxAmount).toBe("2126.21");
    expect(toFixedString(addDec(result.preTaxTotal!, result.taxAmount!), 2)).toBe("73000.00");
  });

  it("applies city adjustment only when explicitly enabled by policy", () => {
    const rate = makeRate({ purityCode: "916", ratePerGram: "7000.0000" });
    const cityPolicy: PricingPolicyConfig = {
      ...DEFAULT_PRICING_POLICY,
      cityAdjustment: {
        enabled: true,
        cityName: "Nagpur",
        defaultAdjustmentPerGramInr: "50.00",
        policyStatus: "approved",
      },
    };

    const res = calculateJewelleryPrice(
      {
        pricingMode: "dynamic_metal",
        metalType: "gold",
        purityCode: "916",
        netMetalWeight: "2.000",
        makingChargeType: "flat",
        makingChargeValue: "0",
        wastageType: "none",
        wastageValue: "0",
        stoneValue: "0",
        otherCharges: "0",
        localPremiumPerGram: "25.00",
      },
      rate,
      cityPolicy
    );

    expect(res.applicableRatePerGram).toBe("7075.0000");
    expect(res.metalValue).toBe("14150.00");
  });

  it("prevents applying a wrong metal or wrong purity rate directly", () => {
    const gold999Rate = makeRate({ metalType: "gold", purityCode: "999", ratePerGram: "7600.0000" });
    expect(() =>
      calculateJewelleryPrice(
        {
          pricingMode: "dynamic_metal",
          metalType: "gold",
          purityCode: "916",
          netMetalWeight: "10.000",
          makingChargeType: "flat",
          makingChargeValue: "0",
          wastageType: "none",
          wastageValue: "0",
          stoneValue: "0",
          otherCharges: "0",
        },
        gold999Rate
      )
    ).toThrow(/Purity mismatch prevented/);

    const silverRate = makeRate({ metalType: "silver", purityCode: "999", ratePerGram: "95.0000" });
    expect(() =>
      calculateJewelleryPrice(
        {
          pricingMode: "dynamic_metal",
          metalType: "gold",
          purityCode: "999",
          netMetalWeight: "10.000",
          makingChargeType: "flat",
          makingChargeValue: "0",
          wastageType: "none",
          wastageValue: "0",
          stoneValue: "0",
          otherCharges: "0",
        },
        silverRate
      )
    ).toThrow(/Metal mismatch prevented/);
  });

  it("isolates non-bullion products (diamond/gemstone/fashion) from gold rate requirements", () => {
    const res = calculateJewelleryPrice(
      {
        pricingMode: "dynamic_metal",
        metalType: "diamond",
        makingChargeType: "flat",
        makingChargeValue: "12000",
        wastageType: "none",
        wastageValue: "0",
        stoneValue: "150000",
        otherCharges: "3000",
        otherChargesLabel: "GIA Lab Certification",
      },
      null,
      DEFAULT_PRICING_POLICY
    );

    expect(res.isRateUnavailable).toBe(false);
    expect(res.metalValue).toBe("0.00");
    expect(res.preTaxTotal).toBe("165000.00");
    expect(res.taxAmount).toBe("4950.00");
    expect(res.estimatedTotal).toBe("169950.00");
  });

  it("isolates public fixed prices while retaining internal dynamic estimate for seller/audit", () => {
    const rate = makeRate({ purityCode: "916", ratePerGram: "7200.0000" });
    const res = calculateJewelleryPrice(
      {
        pricingMode: "manual_fixed",
        metalType: "gold",
        purityCode: "916",
        netMetalWeight: "10.000",
        makingChargeType: "percentage",
        makingChargeValue: "10",
        wastageType: "none",
        wastageValue: "0",
        stoneValue: "0",
        otherCharges: "0",
        manualSellingPrice: "92500.00",
      },
      rate,
      DEFAULT_PRICING_POLICY
    );

    // Public summary must NEVER expose internal dynamic total or breakdown costs
    expect(res.isManualPrice).toBe(true);
    expect(res.publicSummary.isManualPrice).toBe(true);
    expect(res.publicSummary.estimatedTotal).toBe("92500.00");
    expect(res.publicSummary.priceSourceBadge).toBe("Seller Fixed Price");
    expect(res.publicSummary.applicableRatePerGram).toBeNull();
    expect(res.publicSummary.metalValue).toBeNull();
    expect(res.publicSummary.makingCharges).toBeNull();
    expect("calculatedDynamicTotal" in res.publicSummary).toBe(false);

    // Internal seller/audit benchmark reference IS preserved
    // 10 * 7200 = 72000 + 7200 = 79200 + 3% GST (2376) = 81576.00
    expect(res.calculatedDynamicTotal).toBe("81576.00");
  });

  it("fails closed when a dynamic bullion product has no available rate or is quote_only", () => {
    const missingRateRes = calculateJewelleryPrice(
      {
        pricingMode: "dynamic_metal",
        metalType: "gold",
        purityCode: "916",
        netMetalWeight: "12.000",
        makingChargeType: "percentage",
        makingChargeValue: "10",
        wastageType: "none",
        wastageValue: "0",
        stoneValue: "0",
        otherCharges: "0",
      },
      null,
      DEFAULT_PRICING_POLICY
    );
    expect(missingRateRes.isRateUnavailable).toBe(true);
    expect(missingRateRes.estimatedTotal).toBeNull();
    expect(missingRateRes.publicSummary.displayPriceLabel).toBe("Rate Unavailable — Enquiry Only");

    const quoteOnlyRes = calculateJewelleryPrice(
      {
        pricingMode: "quote_only",
        metalType: "gold",
        purityCode: "916",
        netMetalWeight: "20.000",
        makingChargeType: "percentage",
        makingChargeValue: "10",
        wastageType: "none",
        wastageValue: "0",
        stoneValue: "0",
        otherCharges: "0",
      },
      null,
      DEFAULT_PRICING_POLICY
    );
    expect(quoteOnlyRes.pricingMode).toBe("quote_only");
    expect(quoteOnlyRes.estimatedTotal).toBeNull();
    expect(quoteOnlyRes.publicSummary.displayPriceLabel).toBe("Quotation on Showroom Enquiry");
  });
});

