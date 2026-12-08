import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

import type { SerializedProduct } from "@/actions/catalogue";
import {
  formatMaterialDisplayLabel,
  normalizeProductMaterial,
  resolveCompareAtDiscount,
  resolvePricingMetalBucket,
} from "@/lib/catalogue/materials";
import { resolveProductPurchasePolicy } from "@/lib/catalogue/purchasing";
import {
  evaluateDeliveryEligibilityCore,
  isBeforeIstCutoff,
} from "@/lib/fulfilment/delivery-eligibility";
import {
  getCourierAdapter,
} from "@/lib/fulfilment/courier/registry";
import { listThirdPartyPartnerStatuses } from "@/lib/fulfilment/partners";
import {
  parseDiscoverySearchParams,
  buildDiscoverySearchParams,
  buildAppliedFilterChips,
} from "@/lib/discovery/schemas";
import { PRICE_BUDGET_TIERS } from "@/lib/discovery/navigation";
import {
  reserveInventoryAtomic,
  commitReservedInventoryOnPayment,
  restockCancelledOrderInventory,
} from "@/lib/inventory/atomic";

function makeProduct(overrides: Partial<SerializedProduct> = {}): SerializedProduct {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    shopId: "22222222-2222-4222-8222-222222222222",
    categoryId: "33333333-3333-4333-8333-333333333333",
    title: "Oxidised Jhumka Earrings",
    slug: "oxidised-jhumka-earrings",
    description: "Lightweight everyday oxidised fashion jhumkas",
    sku: "OXD-JHM-001",
    grossWeight: null,
    netWeight: null,
    status: "active",
    availabilityStatus: "in_stock",
    stockMode: "standard",
    trackInventory: true,
    fulfilmentOptions: "both",
    deliveryLeadDays: 1,
    purchaseMode: null,
    materialType: "oxidised",
    compareAtPrice: 799,
    fixedPriceInr: 499,
    sameDayEligible: true,
    prepTimeMinutes: 60,
    inStock: true,
    hasInventoryRecord: true,
    attributes: {},
    pricing: {},
    metadata: {},
    pricingSummary: {
      pricingMode: "manual_fixed",
      isManualPrice: true,
      isStaleRate: false,
      isManualRateSource: false,
      isHolidayOrWeekendRate: false,
      isRateUnavailable: false,
      rateUnavailableReason: null,
      currency: "INR",
      metalType: "fashion",
      purityCode: null,
      purityDisplayLabel: "Fashion Jewellery",
      metalFinishNote: "Oxidised Silver Tone",
      netMetalWeight: null,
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
      otherChargesLabel: null,
      preTaxTotal: "499.00",
      taxRatePercent: "3.00",
      taxLabel: "GST (3%)",
      taxDisplayMode: "inclusive",
      taxAmount: "0.00",
      estimatedTotal: "499.00",
      displayPriceLabel: "₹499",
      priceSourceBadge: "Fixed Price",
      calculatedAt: "2026-12-08T10:00:00.000Z",
      lineItems: [],
    },
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    shop: {
      id: "22222222-2222-4222-8222-222222222222",
      slug: "nagpur-fashion-house",
      displayName: "Sitabuldi Fashion Atelier",
      verificationStatus: "verified",
      locality: "Nagpur",
      deliveryEnabled: true,
      sameDayConfigured: true,
    },
    ...overrides,
  };
}

describe("Module 15 — Material Taxonomy, Pricing & Independent Purchase Mode", () => {
  it("normalizes artificial, fashion, oxidised, gold-plated, sterling silver, and gold accurately", () => {
    expect(normalizeProductMaterial("Artificial Jewellery")).toBe("artificial");
    expect(normalizeProductMaterial("Brass")).toBe("imitation");
    expect(normalizeProductMaterial("Oxidized Silver")).toBe("oxidised");
    expect(normalizeProductMaterial("Rose Gold Plated")).toBe("gold_plated");
    expect(normalizeProductMaterial("925 Sterling")).toBe("sterling_silver");
    expect(normalizeProductMaterial("22K Gold")).toBe("gold");
    expect(formatMaterialDisplayLabel("gold_plated")).toBe("Gold-Plated");
    expect(resolvePricingMetalBucket("oxidised")).toBe("fashion");
    expect(resolvePricingMetalBucket("sterling_silver")).toBe("silver");
    expect(resolvePricingMetalBucket("gold")).toBe("gold");
  });

  it("prevents fake compare-at discounts when compareAtPrice <= unitPrice", () => {
    expect(resolveCompareAtDiscount(499, 499)).toBeNull();
    expect(resolveCompareAtDiscount(499, 399)).toBeNull();
    expect(resolveCompareAtDiscount(null, 999)).toBeNull();
    const valid = resolveCompareAtDiscount(499, 999);
    expect(valid).toEqual({
      compareAtPrice: 999,
      savingsInr: 500,
      discountPercent: 50,
    });
  });

  it("keeps material type strictly independent of purchaseMode across artificial and gold", () => {
    // 1. Artificial item ready-to-buy -> Direct Buy
    const artificialDirect = resolveProductPurchasePolicy(
      makeProduct({ materialType: "artificial", purchaseMode: "direct_buy" })
    );
    expect(artificialDirect.canDirectBuy).toBe(true);
    expect(artificialDirect.canRequestQuotation).toBe(false);
    expect(artificialDirect.compareAtDiscount?.discountPercent).toBe(38);

    // 2. Artificial custom item -> Quotation Required (NOT hardcoded direct buy!)
    const artificialCustom = resolveProductPurchasePolicy(
      makeProduct({
        materialType: "artificial",
        purchaseMode: "quote_only",
      })
    );
    expect(artificialCustom.canDirectBuy).toBe(false);
    expect(artificialCustom.canRequestQuotation).toBe(true);
    expect(artificialCustom.primaryAction).toBe("quote_only");

    // 3. Gold item with explicit Direct Buy -> Direct Buy allowed when seller configured price & stock
    const goldDirect = resolveProductPurchasePolicy(
      makeProduct({
        materialType: "gold",
        purchaseMode: "direct_buy",
        grossWeight: 5.2,
        netWeight: 5.0,
        compareAtPrice: null,
        pricingSummary: {
          ...makeProduct().pricingSummary!,
          pricingMode: "manual_fixed",
          metalType: "gold",
          purityCode: "916",
          purityDisplayLabel: "22K Gold (916)",
          estimatedTotal: "42000.00",
        },
      })
    );
    expect(goldDirect.isGoldMaterial).toBe(true);
    expect(goldDirect.canDirectBuy).toBe(true);

    // 4. Gold item with default quote-first / both
    const goldQuoteDefault = resolveProductPurchasePolicy(
      makeProduct({
        materialType: "gold",
        purchaseMode: null,
        pricingSummary: {
          ...makeProduct().pricingSummary!,
          pricingMode: "dynamic_metal",
          metalType: "gold",
          purityCode: "916",
          estimatedTotal: "42000.00",
        },
      })
    );
    expect(goldQuoteDefault.canRequestQuotation).toBe(true);
    expect(goldQuoteDefault.canDirectBuy).toBe(false);
  });
});

describe("Module 15 — Same-Day & Hyperlocal Nagpur Delivery Eligibility Engine", () => {
  const baseSettings = {
    isEnabled: true,
    rateType: "flat_rate" as const,
    baseCharge: 60,
    freeShippingThreshold: 1499,
    serviceablePincodes: ["440001", "440010", "440012"],
    allowAllPincodes: false,
    handlingDays: 2,
    courierPartner: "manual_dispatch",
    sameDayEnabled: true,
    sameDayCutoffTime: "16:00",
    sameDayFee: 99,
    sameDayFreeThreshold: 1999,
    sameDayPrepMinutes: 90,
    sameDayPincodes: ["440001", "440010"],
    deliverySuspended: false,
  };

  const baseInputProduct = {
    status: "active",
    availabilityStatus: "in_stock",
    stockMode: "standard",
    fulfilmentOptions: "both",
    sameDayEligible: true,
    prepTimeMinutes: 60,
    deliveryLeadDays: 1,
    purchaseMode: "direct_buy",
    inStock: true,
  };

  it("evaluates IST cutoff accurately regardless of host UTC timezone", () => {
    // 09:00 UTC = 14:30 IST (before 16:00 IST cutoff)
    const before = isBeforeIstCutoff("16:00", new Date("2026-12-08T09:00:00.000Z"));
    expect(before.isBefore).toBe(true);
    expect(before.currentIstHHMM).toBe("14:30");

    // 11:00 UTC = 16:30 IST (after 16:00 IST cutoff)
    const after = isBeforeIstCutoff("16:00", new Date("2026-12-08T11:00:00.000Z"));
    expect(after.isBefore).toBe(false);
    expect(after.currentIstHHMM).toBe("16:30");
  });

  it("returns SAME_DAY_AVAILABLE when ready stock, Nagpur PIN, partner & IST cutoff all pass", () => {
    const res = evaluateDeliveryEligibilityCore({
      product: baseInputProduct,
      shop: { displayName: "Sitabuldi Fashion Atelier", deliveryEnabled: true },
      shopSettings: baseSettings,
      destinationPincode: "440001",
      orderSubtotal: 499,
      partnerConfigured: true,
      now: new Date("2026-12-08T09:00:00.000Z"), // 14:30 IST
    });
    expect(res.status).toBe("SAME_DAY_AVAILABLE");
    expect(res.sameDayAvailable).toBe(true);
    expect(res.shippingFee).toBe(99);
  });

  it("falls back to STANDARD_DELIVERY after IST cut-off time passes", () => {
    const res = evaluateDeliveryEligibilityCore({
      product: baseInputProduct,
      shop: { displayName: "Sitabuldi Fashion Atelier", deliveryEnabled: true },
      shopSettings: baseSettings,
      destinationPincode: "440001",
      orderSubtotal: 499,
      partnerConfigured: true,
      now: new Date("2026-12-08T11:30:00.000Z"), // 17:00 IST
    });
    expect(res.status).toBe("STANDARD_DELIVERY");
    expect(res.sameDayAvailable).toBe(false);
    expect(res.reasonCode).toBe("AFTER_SAME_DAY_CUTOFF");
  });

  it("rejects out-of-stock, unserviceable PIN codes, and handles suspended dispatch cleanly", () => {
    const oos = evaluateDeliveryEligibilityCore({
      product: { ...baseInputProduct, availabilityStatus: "out_of_stock", inStock: false },
      shop: { displayName: "Sitabuldi Fashion Atelier", deliveryEnabled: true },
      shopSettings: baseSettings,
      destinationPincode: "440001",
    });
    expect(oos.status).toBe("DELIVERY_UNAVAILABLE");
    expect(oos.reasonCode).toBe("OUT_OF_STOCK");

    const badPin = evaluateDeliveryEligibilityCore({
      product: baseInputProduct,
      shop: { displayName: "Sitabuldi Fashion Atelier", deliveryEnabled: true },
      shopSettings: baseSettings,
      destinationPincode: "400001",
    });
    expect(badPin.status).toBe("DELIVERY_UNAVAILABLE");
    expect(badPin.reasonCode).toBe("PIN_NOT_SERVICEABLE");

    const suspended = evaluateDeliveryEligibilityCore({
      product: baseInputProduct,
      shop: { displayName: "Sitabuldi Fashion Atelier", deliveryEnabled: true },
      shopSettings: { ...baseSettings, deliverySuspended: true, suspensionReason: "Rain pause" },
      destinationPincode: "440001",
    });
    expect(suspended.status).toBe("SHOP_COLLECTION");
    expect(suspended.reasonCode).toBe("DELIVERY_SUSPENDED");
  });

  it("blocks mock_courier in production unless explicitly allowed, and keeps unconfigured partners fail-closed", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_MOCK_COURIER", "");

    expect(() => getCourierAdapter("mock_courier")).toThrow(/Mock courier dispatch is disabled/);
    expect(() => getCourierAdapter("borzo_local")).toThrow(/requires valid environment API credentials/);

    const partners = listThirdPartyPartnerStatuses();
    const borzo = partners.find((p) => p.providerId === "borzo_local");
    const mock = partners.find((p) => p.providerId === "mock_courier");
    expect(borzo?.isConfigured).toBe(false);
    expect(mock?.isEnvironmentAllowed).toBe(false);

    vi.unstubAllEnvs();
  });
});

describe("Module 15 — Atomic Inventory Reservation, Commit & Restock Safety", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prevents oversell via conditional SQL reservation and throws ConflictError when concurrent buyer exhausts stock", async () => {
    const fakeTx: any = {
      productInventory: {
        findFirst: vi.fn().mockResolvedValue({
          id: "inv-1",
          quantityOnHand: 1,
          quantityReserved: 0,
        }),
        findUnique: vi.fn().mockResolvedValue({
          quantityOnHand: 1,
          quantityReserved: 1,
        }),
      },
      // Simulate 0 rows updated because another concurrent transaction reserved the last unit
      $queryRawUnsafe: vi.fn().mockResolvedValue([]),
      inventoryMovement: { create: vi.fn() },
      product: { update: vi.fn() },
    };

    await expect(
      reserveInventoryAtomic(fakeTx, {
        shopId: "shop-1",
        productId: "prod-1",
        productTitle: "Oxidised Jhumka",
        quantity: 1,
        referenceCode: "ORD-TEST-001",
      })
    ).rejects.toThrow(/Insufficient ready stock/);
  });

  it("blocks automatic restocking once an order is dispatched without return confirmation", async () => {
    const txNoReturn: any = {
      order: {
        findUnique: vi.fn().mockResolvedValue({
          id: "ord-1",
          shopId: "shop-1",
          orderNumber: "ORD-20261208-ABC",
          inventoryCommittedAt: new Date(),
          inventoryReleasedAt: null,
          items: [{ productId: "prod-1", quantity: 2, selectedAttributes: {} }],
          shipments: [{ status: "dispatched" }],
        }),
      },
      productInventory: { findFirst: vi.fn() },
    };

    const blocked = await restockCancelledOrderInventory(txNoReturn, {
      orderId: "ord-1",
      shopId: "shop-1",
      orderNumber: "ORD-20261208-ABC",
      reason: "Customer asked to cancel after dispatch",
    });

    expect(blocked.restocked).toBe(false);
    expect(blocked.blockedReason).toMatch(/dispatched or delivered/);
    expect(txNoReturn.productInventory.findFirst).not.toHaveBeenCalled();
  });

  it("commits reserved inventory idempotently upon payment capture", async () => {
    const txIdempotent: any = {
      order: {
        findUnique: vi.fn().mockResolvedValue({
          id: "ord-paid",
          shopId: "shop-1",
          orderNumber: "ORD-PAID-1",
          inventoryCommittedAt: new Date("2026-12-08T10:00:00Z"),
          items: [],
        }),
      },
    };
    const res = await commitReservedInventoryOnPayment(txIdempotent, {
      orderId: "ord-paid",
      referenceCode: "PAY-1",
    });
    expect(res).toEqual({ committed: false, alreadyCommitted: true });
  });
});

describe("Module 15 — Discovery Budget Tiers, Filters & Search Query Serialization", () => {
  it("exposes Under ₹499 and Under ₹999 fashion budget tiers ahead of higher tiers", () => {
    expect(PRICE_BUDGET_TIERS[0]?.label).toBe("Under ₹499");
    expect(PRICE_BUDGET_TIERS[0]?.maxPrice).toBe(499);
    expect(PRICE_BUDGET_TIERS[1]?.label).toBe("Under ₹999");
    expect(PRICE_BUDGET_TIERS[1]?.maxPrice).toBe(999);
  });

  it("parses and serializes sameDay, directBuy, city, and popularity sort filters safely", () => {
    const state = parseDiscoverySearchParams({
      q: "OXD-JHM-001",
      sameDay: "1",
      directBuy: "1",
      city: "Nagpur",
      maxPrice: "999",
      sort: "popularity",
    });
    expect(state.search).toBe("OXD-JHM-001");
    expect(state.sameDayOnly).toBe(true);
    expect(state.directBuyOnly).toBe(true);
    expect(state.city).toBe("Nagpur");
    expect(state.maxPrice).toBe(999);
    expect(state.sort).toBe("popularity");

    const urlParams = buildDiscoverySearchParams(state);
    expect(urlParams.get("sameDay")).toBe("1");
    expect(urlParams.get("directBuy")).toBe("1");
    expect(urlParams.get("city")).toBe("Nagpur");
    expect(urlParams.get("sort")).toBe("popularity");

    const chips = buildAppliedFilterChips(state, {});
    expect(chips.some((c) => c.key === "sameDayOnly")).toBe(true);
    expect(chips.some((c) => c.key === "directBuyOnly")).toBe(true);
    expect(chips.some((c) => c.key === "city" && c.valueLabel === "Nagpur")).toBe(true);
  });
});
