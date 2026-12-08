import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SerializedProduct } from "@/actions/catalogue";
import type { PublicPriceSummaryDTO } from "@/lib/pricing/types";
import {
  buildTaxonomyCountLookup,
  CURATED_COLLECTION_DEFINITIONS,
  FOOTER_NAVIGATION_COLUMNS,
  getCuratedCollectionDefinition,
  MATERIAL_DISCOVERY_TILES,
  MEGA_MENU_ITEMS,
  PRICE_BUDGET_TIERS,
  resolveConfiguredPublicSupport,
  SEARCH_INPUT_PLACEHOLDER,
} from "@/lib/discovery/navigation";
import {
  buildHomepageMerchandisingSlices,
  DEFAULT_HOMEPAGE_SECTION_CONFIG,
  diversifyAcrossShops,
  normalizeHomepageSectionConfig,
  productMatchesCuratedSlug,
  resolveEffectiveNumericPriceForTile,
} from "@/lib/discovery/merchandising-config";
import { buildDiscoverySearchParams, parseDiscoverySearchParams } from "@/lib/discovery/schemas";
import { buildSitemapEntries } from "@/lib/seo/sitemap";

function makeSummary(overrides: Partial<PublicPriceSummaryDTO> = {}): PublicPriceSummaryDTO {
  return {
    pricingMode: "manual_fixed",
    isManualPrice: true,
    isStaleRate: false,
    isManualRateSource: false,
    isHolidayOrWeekendRate: false,
    isRateUnavailable: false,
    rateUnavailableReason: null,
    currency: "INR",
    metalType: "silver",
    purityCode: "925",
    purityDisplayLabel: "925 Silver",
    metalFinishNote: null,
    netMetalWeight: "12.000",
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
    preTaxTotal: null,
    taxRatePercent: "3.00",
    taxLabel: "GST (3%)",
    taxDisplayMode: "exclusive",
    taxAmount: null,
    estimatedTotal: "18500.00",
    displayPriceLabel: "₹18,500",
    priceSourceBadge: "Seller Fixed Price",
    lineItems: [],
    calculatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function makeProduct(overrides: Partial<SerializedProduct> = {}): SerializedProduct {
  return {
    id: overrides.id ?? "11111111-1111-4111-8111-111111111111",
    shopId: overrides.shopId ?? "aaaa1111-1111-4111-8111-111111111111",
    categoryId: overrides.categoryId ?? null,
    title: overrides.title ?? "925 Sterling Daily Band",
    slug: overrides.slug ?? "925-sterling-daily-band",
    description: overrides.description ?? "Lightweight everyday band",
    sku: overrides.sku ?? "AUR-101",
    status: "active",
    availabilityStatus: "available",
    stockMode: "standard",
    trackInventory: true,
    fulfilmentOptions: "both",
    deliveryLeadDays: 3,
    maxDeliveryRadiusKm: 15,
    grossWeight: 5.5,
    netWeight: 5.5,
    attributes: {},
    pricing: {},
    metadata: {},
    pricingSummary: makeSummary(),
    images: [],
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("Customer UX Navigation, Mega Menu & Budget Tiers", () => {
  it("uses the standardized search placeholder across header and drawer", () => {
    expect(SEARCH_INPUT_PLACEHOLDER).toBe(
      "Search rings, necklaces, earrings, jewellers and more..."
    );
  });

  it("maps every mega menu link cleanly to live app paths without placeholder anchors or exchange UI", () => {
    expect(MEGA_MENU_ITEMS.length).toBeGreaterThanOrEqual(7);
    const validPathPrefix = /^\/(category\/|search|collections|shops|custom-request|help|faqs|guides\/|compare|legal\/)/;

    for (const group of MEGA_MENU_ITEMS) {
      expect(group.href).toMatch(validPathPrefix);
      expect(group.featuredCard.href).toMatch(validPathPrefix);
      for (const col of group.columns) {
        expect(col.links.length).toBeGreaterThan(0);
        for (const link of col.links) {
          expect(link.href).toMatch(validPathPrefix);
          expect(link.label.toLowerCase()).not.toContain("exchange");
        }
      }
    }
  });

  it("provides all 8 budget tiers (including fashion-first ₹499 & ₹999) mapped strictly to valid search URLs", () => {
    expect(PRICE_BUDGET_TIERS).toHaveLength(8);
    expect(PRICE_BUDGET_TIERS.map((t) => t.label)).toEqual([
      "Under ₹499",
      "Under ₹999",
      "Under ₹5,000",
      "Under ₹10,000",
      "Under ₹25,000",
      "Under ₹50,000",
      "₹50,000 – ₹1,00,000",
      "Above ₹1,00,000",
    ]);

    for (const tier of PRICE_BUDGET_TIERS) {
      const url = new URL(`https://aurivon.in${tier.href}`);
      const parsed = parseDiscoverySearchParams(
        Object.fromEntries(url.searchParams.entries())
      );
      expect(parsed.minPrice ?? undefined).toBe(tier.minPrice);
      expect(parsed.maxPrice ?? undefined).toBe(tier.maxPrice);
      const rebuilt = buildDiscoverySearchParams(parsed).toString();
      expect(rebuilt).toContain(tier.maxPrice ? `maxPrice=${tier.maxPrice}` : `minPrice=${tier.minPrice}`);
    }
  });

  it("includes curated collection hubs and resolves collection slugs case-insensitively", () => {
    expect(CURATED_COLLECTION_DEFINITIONS.map((c) => c.slug)).toEqual([
      "daily-wear",
      "wedding",
      "festive",
      "modern-minimal",
      "traditional",
      "gifting",
      "party-wear",
      "under-50k",
      "new-arrivals",
    ]);
    expect(getCuratedCollectionDefinition("WEDDING")?.title).toBe("Wedding Edit");
    expect(getCuratedCollectionDefinition("non-existent")).toBeNull();
    expect(MATERIAL_DISCOVERY_TILES).toHaveLength(6);
  });

  it("organizes footer navigation cleanly without fabricated phone numbers or social handles", () => {
    expect(FOOTER_NAVIGATION_COLUMNS.map((c) => c.id)).toEqual([
      "about",
      "support",
      "information",
      "discover",
    ]);

    for (const col of FOOTER_NAVIGATION_COLUMNS) {
      for (const link of col.links) {
        expect(link.href.startsWith("/")).toBe(true);
        expect(link.label.toLowerCase()).not.toContain("exchange");
      }
    }

    const emptyEnvSupport = resolveConfiguredPublicSupport({});
    expect(emptyEnvSupport.supportEmail).toBeNull();
    expect(emptyEnvSupport.supportPhone).toBeNull();
    expect(emptyEnvSupport.socialLinks).toEqual([]);

    const configuredSupport = resolveConfiguredPublicSupport({
      NEXT_PUBLIC_SUPPORT_EMAIL: "care@aurivon.in",
      NEXT_PUBLIC_SOCIAL_INSTAGRAM_URL: "https://instagram.com/aurivon.in",
      NEXT_PUBLIC_SOCIAL_FACEBOOK_URL: "javascript:alert(1)",
    });
    expect(configuredSupport.supportEmail).toBe("care@aurivon.in");
    expect(configuredSupport.socialLinks).toEqual([
      { label: "Instagram", href: "https://instagram.com/aurivon.in" },
    ]);
  });

  it("builds taxonomy count lookups accurately for active categories only", () => {
    const counts = buildTaxonomyCountLookup([
      {
        id: "1",
        name: "Rings",
        slug: "rings",
        parentId: null,
        taxonomyLevel: "category",
        description: null,
        imageUrl: null,
        sortOrder: 10,
        isActive: true,
        productCount: 14,
      },
      {
        id: "2",
        name: "Hidden",
        slug: "hidden",
        parentId: null,
        taxonomyLevel: "category",
        description: null,
        imageUrl: null,
        sortOrder: 20,
        isActive: false,
        productCount: 99,
      },
    ]);
    expect(counts).toEqual({ rings: 14 });
  });
});

describe("Homepage Merchandising Slicing & Multi-Shop Distribution", () => {
  it("excludes quote-only or hidden-price products from fixed-budget matches like Under ₹50K", () => {
    const pricedUnder50k = makeProduct({
      id: "p1",
      title: "Silver Filigree Ring",
      pricingSummary: makeSummary({ estimatedTotal: "4200.00" }),
    });
    const quoteOnlyWithNumber = makeProduct({
      id: "p2",
      title: "22K Gold Bridal Ring",
      metadata: { purchaseMode: "QUOTATION_REQUIRED" },
      pricingSummary: makeSummary({
        pricingMode: "quote_only",
        estimatedTotal: "35000.00",
      }),
    });
    const hiddenPrice = makeProduct({
      id: "p3",
      title: "Custom Pendant",
      metadata: { isPriceVisible: false },
      pricingSummary: makeSummary({ estimatedTotal: "12000.00" }),
    });
    const over50k = makeProduct({
      id: "p4",
      title: "Solitaire Ring",
      pricingSummary: makeSummary({ estimatedTotal: "85000.00" }),
    });

    expect(resolveEffectiveNumericPriceForTile(pricedUnder50k)).toBe(4200);
    expect(resolveEffectiveNumericPriceForTile(quoteOnlyWithNumber)).toBeNull();
    expect(resolveEffectiveNumericPriceForTile(hiddenPrice)).toBeNull();

    expect(productMatchesCuratedSlug(pricedUnder50k, "under-50k")).toBe(true);
    expect(productMatchesCuratedSlug(quoteOnlyWithNumber, "under-50k")).toBe(false);
    expect(productMatchesCuratedSlug(hiddenPrice, "under-50k")).toBe(false);
    expect(productMatchesCuratedSlug(over50k, "under-50k")).toBe(false);
  });

  it("distributes items round-robin across independent showrooms", () => {
    const pool = [
      makeProduct({ id: "a1", shopId: "shop-a" }),
      makeProduct({ id: "a2", shopId: "shop-a" }),
      makeProduct({ id: "a3", shopId: "shop-a" }),
      makeProduct({ id: "b1", shopId: "shop-b" }),
      makeProduct({ id: "c1", shopId: "shop-c" }),
    ];

    const diversified = diversifyAcrossShops(pool, 5);
    expect(diversified.slice(0, 3).map((p) => p.shopId)).toEqual([
      "shop-a",
      "shop-b",
      "shop-c",
    ]);
  });

  it("normalizes admin homepage merchandising config safely with sparse defaults", () => {
    const normalized = normalizeHomepageSectionConfig({
      showDailyWearSection: false,
      featuredCollectionSlugs: ["wedding", "invalid-slug", "under-50k"],
    });
    expect(normalized.showDailyWearSection).toBe(false);
    expect(normalized.showBudgetSection).toBe(true);
    expect(normalized.featuredCollectionSlugs).toEqual(["wedding", "under-50k"]);

    const slicesEmpty = buildHomepageMerchandisingSlices([], DEFAULT_HOMEPAGE_SECTION_CONFIG);
    expect(slicesEmpty.dailyWearProducts).toEqual([]);
    expect(slicesEmpty.weddingOccasionProducts).toEqual([]);
    expect(slicesEmpty.under50kProducts).toEqual([]);
  });
});

describe("SEO Sitemap Coverage for Redesigned Routes", () => {
  it("includes help guides cleanly and includes shops and collections only when populated", async () => {
    const fakeEmptyDb = {
      platformSetting: { findUnique: vi.fn().mockResolvedValue(null) },
      category: { findMany: vi.fn().mockResolvedValue([]) },
      shop: { findMany: vi.fn().mockResolvedValue([]) },
      product: { findMany: vi.fn().mockResolvedValue([]) },
    };

    const emptyEntries = await buildSitemapEntries(
      fakeEmptyDb as unknown as Parameters<typeof buildSitemapEntries>[0],
      "https://aurivon.in"
    );
    const emptyUrls = emptyEntries.map((e) => e.url);
    expect(emptyUrls).toContain("https://aurivon.in/help");
    expect(emptyUrls).toContain("https://aurivon.in/faqs");
    expect(emptyUrls).toContain("https://aurivon.in/guides/ring-size");
    expect(emptyUrls).not.toContain("https://aurivon.in/shops");
    expect(emptyUrls).not.toContain("https://aurivon.in/collections");

    const now = new Date("2026-12-01T10:00:00.000Z");
    const fakePopulatedDb = {
      platformSetting: { findUnique: vi.fn().mockResolvedValue(null) },
      category: { findMany: vi.fn().mockResolvedValue([]) },
      shop: {
        findMany: vi.fn().mockResolvedValue([{ slug: "dhoraji-jewellers", updatedAt: now }]),
      },
      product: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "11111111-1111-4111-8111-111111111111",
            slug: "silver-stud",
            title: "Silver Stud",
            description: "Minimal",
            categoryId: null,
            updatedAt: now,
            category: null,
            attributeValues: [],
          },
        ]),
      },
    };

    const populatedEntries = await buildSitemapEntries(
      fakePopulatedDb as unknown as Parameters<typeof buildSitemapEntries>[0],
      "https://aurivon.in"
    );
    const populatedUrls = populatedEntries.map((e) => e.url);
    expect(populatedUrls).toContain("https://aurivon.in/shops");
    expect(populatedUrls).toContain("https://aurivon.in/collections");
    expect(populatedUrls).toContain("https://aurivon.in/collections/under-50k");
    expect(populatedUrls).toContain("https://aurivon.in/shops/dhoraji-jewellers");
  });
});
