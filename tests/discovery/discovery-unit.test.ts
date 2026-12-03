import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SerializedProduct } from "@/actions/catalogue";
import type { PublicPriceSummaryDTO } from "@/lib/pricing/types";
import type {
  AttributeDefinitionDTO,
  SerializedProductAttributeValue,
  TaxonomyNodeDTO,
} from "@/lib/taxonomy/types";
import {
  buildAppliedFilterChips,
  buildDiscoverySearchParams,
  discoveryQueryValidationSchema,
  MAX_SEARCH_QUERY_LENGTH,
  normalizeSearchQuery,
  normalizeSortOption,
  parseDiscoverySearchParams,
} from "@/lib/discovery/schemas";
import {
  buildDynamicCompareMatrix,
  computeDiscoverySimilarityScore,
  extractNumericApprovedPrice,
  isEligiblePublicProduct,
  selectComplementaryProducts,
  selectMoreFromShop,
  selectSimilarProducts,
} from "@/lib/discovery/recommendations";
import { escapeSqlLikePattern } from "@/lib/discovery/server";
import {
  sanitizeExternalWebsiteUrl,
  sanitizePublicMediaUrl,
} from "@/lib/media/url";
import {
  getProductGalleryImages,
  getProductPrimaryImage,
  PLACEHOLDER_JEWELLERY_IMAGE,
} from "@/lib/catalogue/formatters";
import { buildShopMetadata } from "@/lib/seo/metadata";
import type { SerializedShop } from "@/actions/shops";

function makePriceSummary(
  overrides: Partial<PublicPriceSummaryDTO> = {}
): PublicPriceSummaryDTO {
  return {
    pricingMode: "dynamic_metal",
    isManualPrice: false,
    isStaleRate: false,
    isManualRateSource: false,
    isHolidayOrWeekendRate: false,
    isRateUnavailable: false,
    rateUnavailableReason: null,
    currency: "INR",
    metalType: "gold",
    purityCode: "916",
    purityDisplayLabel: "22K Gold (916)",
    metalFinishNote: null,
    netMetalWeight: "12.500",
    applicableRatePerGram: "7400.00",
    rateEffectiveDate: "2026-11-10",
    rateFetchedAt: "2026-11-10T06:00:00.000Z",
    rateType: "SPOT",
    rateProviderCode: "manual_admin",
    metalValue: "92500.00",
    makingCharges: "11100.00",
    makingChargeRuleLabel: "12%",
    wastageCharges: "0.00",
    wastageRuleLabel: null,
    stoneValue: "0.00",
    otherCharges: "0.00",
    otherChargesLabel: null,
    preTaxTotal: "103600.00",
    taxRatePercent: "3.00",
    taxLabel: "GST (3%)",
    taxDisplayMode: "exclusive",
    taxAmount: "3108.00",
    estimatedTotal: "106708.00",
    displayPriceLabel: "₹1,06,708",
    priceSourceBadge: "Indicative live gold estimate",
    calculatedAt: "2026-11-10T06:05:00.000Z",
    lineItems: [],
    ...overrides,
  };
}

function makeTypedAttr(
  overrides: Partial<SerializedProductAttributeValue> & {
    code: string;
    label: string;
    displayValue: string;
  }
): SerializedProductAttributeValue {
  return {
    attributeId: `attr-${overrides.code}`,
    attributeGroup: "characteristics",
    dataType: "single_select",
    value: overrides.displayValue,
    unit: null,
    isRequiredInCategory: false,
    isCompatibleWithCategory: true,
    isActiveDefinition: true,
    pricingOverlapKey: null,
    ...overrides,
  };
}

function makeProduct(overrides: Partial<SerializedProduct> = {}): SerializedProduct {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    shopId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    categoryId: "cat-necklaces",
    title: "Royal Kundan Temple Necklace",
    slug: "royal-kundan-temple-necklace",
    description: "Handcrafted 22K gold bridal necklace.",
    sku: "RKTN-001",
    grossWeight: 28.5,
    netWeight: 26.2,
    status: "active",
    availabilityStatus: "in_stock",
    stockMode: "standard",
    trackInventory: true,
    attributes: {},
    pricing: {},
    metadata: {},
    pricingSummary: makePriceSummary(),
    taxonomy: {
      assignedCategoryId: "cat-necklaces",
      category: {
        id: "cat-necklaces",
        name: "Necklaces",
        slug: "necklaces",
        taxonomyLevel: "category",
        isActive: true,
      },
      subcategory: null,
      productType: null,
      path: [
        {
          id: "cat-necklaces",
          name: "Necklaces",
          slug: "necklaces",
          taxonomyLevel: "category",
          isActive: true,
        },
      ],
      displayPath: "Necklaces",
      hasInactiveNode: false,
    },
    typedAttributes: [
      makeTypedAttr({
        code: "purity",
        label: "Purity",
        attributeGroup: "material_metal",
        displayValue: "22K Gold (916)",
        value: "916",
      }),
      makeTypedAttr({
        code: "metal_type",
        label: "Metal Type",
        attributeGroup: "material_metal",
        displayValue: "Gold",
        value: "gold",
      }),
      makeTypedAttr({
        code: "stone_type",
        label: "Stone Type",
        attributeGroup: "stones",
        displayValue: "Kundan",
        value: "Kundan",
      }),
      makeTypedAttr({
        code: "occasion",
        label: "Occasion",
        attributeGroup: "characteristics",
        displayValue: "Bridal",
        value: ["Bridal"],
      }),
    ],
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-10T10:00:00.000Z",
    publishedAt: "2026-11-10T10:00:00.000Z",
    category: {
      id: "cat-necklaces",
      name: "Necklaces",
      slug: "necklaces",
      parentId: null,
      taxonomyLevel: "category",
    },
    images: [],
    shop: {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      slug: "heritage-gold-house",
      displayName: "Heritage Gold House",
      verificationStatus: "verified",
      locality: "Dharampeth, Nagpur",
    },
    ...overrides,
  };
}

describe("Module 06 — Discovery Query Normalization, Serialization & Chips", () => {
  it("normalizes search queries cleanly and enforces max length", () => {
    expect(normalizeSearchQuery("   22k   Temple   Haram  ")).toBe("22k Temple Haram");
    expect(normalizeSearchQuery("   ")).toBeUndefined();
    expect(normalizeSearchQuery(null)).toBeUndefined();

    const longInput = "a".repeat(MAX_SEARCH_QUERY_LENGTH + 40);
    expect(normalizeSearchQuery(longInput)).toHaveLength(MAX_SEARCH_QUERY_LENGTH);
  });

  it("normalizes sort options contextually based on presence of a search query", () => {
    expect(normalizeSortOption(undefined, true)).toBe("relevance");
    expect(normalizeSortOption(undefined, false)).toBe("newest");
    expect(normalizeSortOption("featured", true)).toBe("relevance");
    expect(normalizeSortOption("featured", false)).toBe("newest");
    expect(normalizeSortOption("relevance", false)).toBe("newest");
    expect(normalizeSortOption("price-asc", false)).toBe("price-asc");
    expect(normalizeSortOption("weight-desc", true)).toBe("weight-desc");
    expect(normalizeSortOption("nonexistent_sort", false)).toBe("newest");
  });

  it("parses malformed & complex URL searchParams safely without throwing", () => {
    const shopUuid = "11111111-1111-4111-8111-111111111111";
    const parsed = parseDiscoverySearchParams(
      {
        q: "  Kundan   Set ",
        cat: "Necklaces",
        sub: "Bridal-Sets",
        shop: shopUuid,
        purity: "916",
        metal: "gold",
        avail: "made_to_order",
        minPrice: "150000",
        maxPrice: "80000", // intentionally inverted to verify safe URL swap
        attr_hallmark_bis: "true",
        attr_stone_cut: "polki, uncut",
        attr_ignored: "all",
        sort: "price-desc",
        page: "9999",
        limit: "200",
      },
      { defaultCategorySlug: "all" }
    );

    expect(parsed.search).toBe("Kundan Set");
    expect(parsed.categorySlug).toBe("necklaces");
    expect(parsed.subcategorySlug).toBe("bridal-sets");
    expect(parsed.shopId).toBe(shopUuid);
    expect(parsed.minPrice).toBe(80000);
    expect(parsed.maxPrice).toBe(150000);
    expect(parsed.attributeFilters).toEqual({
      hallmark_bis: true,
      stone_cut: ["polki", "uncut"],
    });
    expect(parsed.page).toBe(500);
    expect(parsed.limit).toBe(60);
    expect(parsed.sort).toBe("price-desc");

    // Invalid UUIDs & negative numbers are discarded safely
    const malformed = parseDiscoverySearchParams({
      shop: "not-a-uuid",
      minPrice: "-500",
      avail: "hacked_status",
      page: "-2",
    });
    expect(malformed.shopId).toBeUndefined();
    expect(malformed.minPrice).toBeNull();
    expect(malformed.availabilityStatus).toBeUndefined();
    expect(malformed.page).toBe(1);
  });

  it("validates inverted minPrice > maxPrice via discoveryQueryValidationSchema", () => {
    const res = discoveryQueryValidationSchema.safeParse({
      minPrice: 200000,
      maxPrice: 100000,
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].path).toEqual(["minPrice"]);
    }
  });

  it("round-trips state cleanly through buildDiscoverySearchParams", () => {
    const shopId = "22222222-2222-4222-8222-222222222222";
    const qs = buildDiscoverySearchParams(
      {
        search: "Mangalsutra",
        categorySlug: "mangalsutras",
        shopId,
        purity: "916",
        minPrice: 50000,
        maxPrice: 120000,
        attributeFilters: { hallmark_bis: true, design_style: ["Temple", "Antique"] },
        sort: "relevance",
        page: 1,
      },
      { includeCategoryParam: true }
    );

    expect(qs.get("q")).toBe("Mangalsutra");
    expect(qs.get("cat")).toBe("mangalsutras");
    expect(qs.get("shop")).toBe(shopId);
    expect(qs.get("purity")).toBe("916");
    expect(qs.get("minPrice")).toBe("50000");
    expect(qs.get("maxPrice")).toBe("120000");
    expect(qs.get("attr_hallmark_bis")).toBe("true");
    expect(qs.get("attr_design_style")).toBe("Temple,Antique");
    // Default sort for active search ("relevance") & page 1 are cleanly omitted
    expect(qs.has("sort")).toBe(false);
    expect(qs.has("page")).toBe(false);
  });

  it("builds removable applied filter chips with taxonomy/shop/option labels", () => {
    const shopId = "22222222-2222-4222-8222-222222222222";
    const nodes: TaxonomyNodeDTO[] = [
      {
        id: "n1",
        parentId: null,
        name: "Rings",
        slug: "rings",
        description: null,
        taxonomyLevel: "category",
        imageUrl: null,
        sortOrder: 1,
        isActive: true,
      },
    ];
    const attrs: AttributeDefinitionDTO[] = [
      {
        id: "a1",
        code: "purity",
        label: "Purity",
        description: null,
        attributeGroup: "material_metal",
        dataType: "single_select",
        unitOptions: [],
        defaultUnit: null,
        validationRules: {},
        pricingOverlapKey: "purity_code",
        isFilterable: true,
        isPublic: true,
        sortOrder: 1,
        isActive: true,
        options: [
          {
            id: "o1",
            attributeId: "a1",
            value: "916",
            label: "22K (916)",
            sortOrder: 1,
            isActive: true,
          },
        ],
      },
      {
        id: "a2",
        code: "bis_hallmarked",
        label: "BIS Hallmarked",
        description: null,
        attributeGroup: "characteristics",
        dataType: "boolean",
        unitOptions: [],
        defaultUnit: null,
        validationRules: {},
        pricingOverlapKey: null,
        isFilterable: true,
        isPublic: true,
        sortOrder: 2,
        isActive: true,
        options: [],
      },
    ];

    const state = parseDiscoverySearchParams({
      q: "Solitaire",
      cat: "rings",
      shop: shopId,
      purity: "916",
      minPrice: "45000",
      attr_bis_hallmarked: "true",
    });

    const chips = buildAppliedFilterChips(state, {
      taxonomyNodes: nodes,
      shops: [{ id: shopId, displayName: "Alankar Nagpur" }],
      attributes: attrs,
      includeCategoryChip: true,
    });

    expect(chips.map((c) => `${c.paramKey}:${c.valueLabel}`)).toEqual([
      'q:"Solitaire"',
      "cat:Rings",
      "shop:Alankar Nagpur",
      "purity:22K (916)",
      "minPrice:₹45,000",
      "attr_bis_hallmarked:Yes",
    ]);
  });

  it("escapes SQL LIKE/ILIKE wildcards literally", () => {
    expect(escapeSqlLikePattern("100% Gold_916\\Hallmark")).toBe(
      "100\\% Gold\\_916\\\\Hallmark"
    );
    expect(escapeSqlLikePattern("R & S's Jewel")).toBe("R & S's Jewel");
  });
});

describe("Module 06 — Eligibility, Price Extraction & Recommendations", () => {
  it("enforces public product visibility rules and out-of-stock policy", () => {
    const active = makeProduct();
    const draft = makeProduct({ status: "draft" });
    const pendingShop = makeProduct({
      shop: {
        id: "b",
        slug: "b",
        displayName: "Pending",
        verificationStatus: "pending",
        locality: null,
      },
    });
    const inactiveCat = makeProduct({
      taxonomy: {
        assignedCategoryId: "c1",
        category: { id: "c1", name: "Old", slug: "old", taxonomyLevel: "category", isActive: false },
        subcategory: null,
        productType: null,
        path: [],
        displayPath: "Old",
        hasInactiveNode: true,
      },
    });
    const outOfStock = makeProduct({ availabilityStatus: "out_of_stock" });

    expect(isEligiblePublicProduct(active, false)).toBe(true);
    expect(isEligiblePublicProduct(draft, true)).toBe(false);
    expect(isEligiblePublicProduct(pendingShop, true)).toBe(false);
    expect(isEligiblePublicProduct(inactiveCat, true)).toBe(false);
    expect(isEligiblePublicProduct(outOfStock, false)).toBe(false);
    expect(isEligiblePublicProduct(outOfStock, true)).toBe(true);
  });

  it("extracts valid approved numeric prices while treating quote_only & rate_unavailable as null", () => {
    expect(extractNumericApprovedPrice(makeProduct())).toBe(106708);
    expect(
      extractNumericApprovedPrice(
        makeProduct({
          pricingSummary: makePriceSummary({ pricingMode: "quote_only", estimatedTotal: "50000" }),
        })
      )
    ).toBeNull();
    expect(
      extractNumericApprovedPrice(
        makeProduct({
          pricingSummary: makePriceSummary({
            isRateUnavailable: true,
            isManualPrice: false,
            estimatedTotal: "50000",
          }),
        })
      )
    ).toBeNull();
    expect(
      extractNumericApprovedPrice(
        makeProduct({
          pricingSummary: makePriceSummary({
            pricingMode: "manual_fixed",
            isManualPrice: true,
            isRateUnavailable: true,
            estimatedTotal: "75500.00",
          }),
        })
      )
    ).toBe(75500);
  });

  it("ranks similar, complementary, and more-from-shop recommendations accurately", () => {
    const anchor = makeProduct({
      id: "anchor",
      shopId: "shop-1",
      grossWeight: 30,
      pricingSummary: makePriceSummary({ estimatedTotal: "180000" }),
    });

    const verySimilar = makeProduct({
      id: "sim-1",
      shopId: "shop-2",
      grossWeight: 28,
      pricingSummary: makePriceSummary({ estimatedTotal: "175000" }),
    });

    const partialSimilar = makeProduct({
      id: "sim-2",
      shopId: "shop-2",
      categoryId: "cat-rings",
      category: { id: "cat-rings", name: "Rings", slug: "rings", taxonomyLevel: "category" },
      taxonomy: {
        assignedCategoryId: "cat-rings",
        category: { id: "cat-rings", name: "Rings", slug: "rings", taxonomyLevel: "category", isActive: true },
        subcategory: null,
        productType: null,
        path: [],
        displayPath: "Rings",
        hasInactiveNode: false,
      },
      typedAttributes: [
        makeTypedAttr({ code: "purity", label: "Purity", displayValue: "18K (750)", value: "750" }),
      ],
      pricingSummary: makePriceSummary({ estimatedTotal: "40000" }),
    });

    const matchingEarrings = makeProduct({
      id: "comp-earrings",
      shopId: "shop-1",
      categoryId: "cat-earrings",
      category: { id: "cat-earrings", name: "Earrings", slug: "earrings", taxonomyLevel: "category" },
      taxonomy: {
        assignedCategoryId: "cat-earrings",
        category: {
          id: "cat-earrings",
          name: "Earrings",
          slug: "earrings",
          taxonomyLevel: "category",
          isActive: true,
        },
        subcategory: null,
        productType: null,
        path: [],
        displayPath: "Earrings",
        hasInactiveNode: false,
      },
    });

    const draftHidden = makeProduct({ id: "hidden-draft", shopId: "shop-1", status: "draft" });
    const oosShopItem = makeProduct({
      id: "oos-shop",
      shopId: "shop-1",
      availabilityStatus: "out_of_stock",
    });

    const pool = [anchor, partialSimilar, verySimilar, matchingEarrings, draftHidden, oosShopItem];

    expect(
      computeDiscoverySimilarityScore(anchor, verySimilar)
    ).toBeGreaterThan(computeDiscoverySimilarityScore(anchor, partialSimilar));

    const similar = selectSimilarProducts(anchor, pool, { limit: 4, allowOutOfStock: false });
    expect(similar[0]?.id).toBe("sim-1");
    expect(similar.some((p) => p.id === "anchor" || p.id === "hidden-draft" || p.id === "oos-shop")).toBe(
      false
    );

    const complementary = selectComplementaryProducts(anchor, pool, {
      limit: 4,
      excludeIds: ["sim-1"],
      allowOutOfStock: false,
    });
    expect(complementary.map((p) => p.id)).toContain("comp-earrings");
    expect(complementary.every((p) => p.taxonomy?.category?.slug !== "necklaces")).toBe(true);

    const shopMore = selectMoreFromShop(anchor, pool, { limit: 4, allowOutOfStock: false });
    expect(shopMore.map((p) => p.id)).toEqual(["comp-earrings"]);
  });
});

describe("Module 06 — Adaptive Dynamic Compare Matrix", () => {
  it("handles empty comparison safely and counts unavailable requested products", () => {
    const empty = buildDynamicCompareMatrix([], { requestedCount: 2 });
    expect(empty.products).toHaveLength(0);
    expect(empty.missingOrUnavailableCount).toBe(2);
    expect(empty.rows).toHaveLength(0);
  });

  it("distinguishes category-inapplicable specs (not_applicable) from missing specs (not_specified) and flags differences", () => {
    const necklace = makeProduct({
      id: "p-necklace",
      categoryId: "cat-necklaces",
      category: { id: "cat-necklaces", name: "Necklaces", slug: "necklaces", taxonomyLevel: "category" },
      typedAttributes: [
        makeTypedAttr({
          code: "purity",
          label: "Purity",
          attributeGroup: "material_metal",
          displayValue: "22K Gold (916)",
        }),
        makeTypedAttr({
          code: "necklace_length",
          label: "Necklace Length",
          attributeGroup: "physical",
          displayValue: "18 in",
        }),
      ],
    });

    const ring = makeProduct({
      id: "p-ring",
      title: "Solitaire Diamond Ring",
      categoryId: "cat-rings",
      category: { id: "cat-rings", name: "Rings", slug: "rings", taxonomyLevel: "category" },
      taxonomy: {
        assignedCategoryId: "cat-rings",
        category: { id: "cat-rings", name: "Rings", slug: "rings", taxonomyLevel: "category", isActive: true },
        subcategory: null,
        productType: null,
        path: [],
        displayPath: "Rings",
        hasInactiveNode: false,
      },
      grossWeight: 5.4,
      typedAttributes: [
        makeTypedAttr({
          code: "purity",
          label: "Purity",
          attributeGroup: "material_metal",
          displayValue: "18K Gold (750)",
        }),
        makeTypedAttr({
          code: "ring_size",
          label: "Ring Size",
          attributeGroup: "physical",
          displayValue: "14 (Indian)",
        }),
      ],
    });

    const matrix = buildDynamicCompareMatrix([necklace, ring], {
      requestedCount: 3, // 1 ID missing/archived
      effectiveAttrCodesByProductId: {
        "p-necklace": ["purity", "necklace_length", "clasp_type"],
        "p-ring": ["purity", "ring_size"],
      },
    });

    expect(matrix.crossCategoryWarning).toBe(true);
    expect(matrix.missingOrUnavailableCount).toBe(1);

    const purityRow = matrix.rows.find((r) => r.key === "attr_purity");
    expect(purityRow?.hasDifferences).toBe(true);
    expect(purityRow?.values.map((v) => v.displayValue)).toEqual([
      "22K Gold (916)",
      "18K Gold (750)",
    ]);

    const necklaceLenRow = matrix.rows.find((r) => r.key === "attr_necklace_length");
    expect(necklaceLenRow?.hasDifferences).toBe(true);
    expect(necklaceLenRow?.values).toEqual([
      { productId: "p-necklace", displayValue: "18 in", applicability: "applicable" },
      { productId: "p-ring", displayValue: "N/A (Rings)", applicability: "not_applicable" },
    ]);

    const ringSizeRow = matrix.rows.find((r) => r.key === "attr_ring_size");
    expect(ringSizeRow?.values).toEqual([
      { productId: "p-necklace", displayValue: "N/A (Necklaces)", applicability: "not_applicable" },
      { productId: "p-ring", displayValue: "14 (Indian)", applicability: "applicable" },
    ]);

    // If neither product specified clasp_type, empty row is suppressed cleanly
    expect(matrix.rows.find((r) => r.key === "attr_clasp_type")).toBeUndefined();
  });

  it("marks same-category unspecified attributes as not_specified instead of not_applicable", () => {
    const n1 = makeProduct({
      id: "n1",
      typedAttributes: [
        makeTypedAttr({
          code: "necklace_length",
          label: "Necklace Length",
          attributeGroup: "physical",
          displayValue: "20 in",
        }),
      ],
    });
    const n2 = makeProduct({
      id: "n2",
      typedAttributes: [],
    });

    const matrix = buildDynamicCompareMatrix([n1, n2], {
      effectiveAttrCodesByProductId: {
        n1: ["necklace_length"],
        n2: ["necklace_length"],
      },
    });

    expect(matrix.crossCategoryWarning).toBe(false);
    const lenRow = matrix.rows.find((r) => r.key === "attr_necklace_length");
    expect(lenRow?.values).toEqual([
      { productId: "n1", displayValue: "20 in", applicability: "applicable" },
      { productId: "n2", displayValue: "Not specified", applicability: "not_specified" },
    ]);
  });
});

describe("Module 06 — Hardening: Media URL Sanitization & Parameterized Shop SEO", () => {
  it("sanitizes public media URLs and blocks unsafe schemes, traversal, and credentials", () => {
    expect(sanitizePublicMediaUrl("/api/media/shops/abc/products/def/img.png")).toBe(
      "/api/media/shops/abc/products/def/img.png"
    );
    expect(
      sanitizePublicMediaUrl("https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?w=900")
    ).toBe("https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?w=900");

    const maliciousInputs = [
      "javascript:alert(1)",
      "DATA:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "//evil.example.com/payload.png",
      "/\\evil.example.com/payload.png",
      "/https://evil.example.com/payload.png",
      "/api/media/shops/../secrets/key.png",
      "https://user:pass@example.com/avatar.png",
      "https://example.com/line\nbreak.png",
      "",
      "   ",
    ];
    for (const raw of maliciousInputs) {
      expect(sanitizePublicMediaUrl(raw)).toBeNull();
    }

    expect(sanitizeExternalWebsiteUrl("/shops/local")).toBeNull();
    expect(sanitizeExternalWebsiteUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeExternalWebsiteUrl("https://user:secret@jeweller.in")).toBeNull();
    expect(sanitizeExternalWebsiteUrl("https://shreealankar.in/collections")).toBe(
      "https://shreealankar.in/collections"
    );
  });

  it("falls back safely in getProductPrimaryImage and getProductGalleryImages for unsafe paths", () => {
    expect(
      getProductPrimaryImage({
        images: [
          { storagePath: "javascript:alert(1)", isPrimary: true },
          { storagePath: "/api/media/shops/s1/products/p1/safe.webp", isPrimary: false },
        ],
      })
    ).toBe("/api/media/shops/s1/products/p1/safe.webp");

    expect(
      getProductPrimaryImage({
        images: [{ storagePath: "data:image/svg+xml,<svg/>", isPrimary: true }],
      })
    ).toBe(PLACEHOLDER_JEWELLERY_IMAGE);

    expect(
      getProductGalleryImages({
        images: [
          { storagePath: "javascript:void(0)", isPrimary: true, sortOrder: 0 },
          { storagePath: "//attacker.tld/a.jpg", isPrimary: false, sortOrder: 1 },
        ],
      })
    ).toEqual([PLACEHOLDER_JEWELLERY_IMAGE]);
  });

  it("marks filtered/paginated shop profiles as noindex, follow while keeping canonical clean and strips unsafe OG media", () => {
    const shop: SerializedShop = {
      id: "shop-1",
      slug: "shree-alankar-nagpur",
      displayName: "Shree Alankar Jewellers",
      description: "Verified Sitabuldi flagship showroom.",
      logoUrl: "javascript:alert(1)",
      bannerUrl: "//evil.tld/banner.png",
      contactEmail: null,
      contactPhone: null,
      address: null,
      locality: "Sitabuldi, Nagpur",
      website: null,
      verificationStatus: "verified",
      sellingStatus: "active",
    };

    const cleanMeta = buildShopMetadata(shop, "https://swarnasetu.in");
    expect(cleanMeta.alternates?.canonical).toBe(
      "https://swarnasetu.in/shops/shree-alankar-nagpur"
    );
    expect(cleanMeta.robots).toEqual({ index: true, follow: true });
    const cleanOgImages = (
      cleanMeta.openGraph as { images?: Array<{ url?: string; width?: number; height?: number }> } | undefined
    )?.images;
    expect(cleanOgImages).toHaveLength(1);
    expect(cleanOgImages?.[0]?.url).toBe("https://swarnasetu.in/og-aurivon.png");
    expect(cleanOgImages?.[0]?.url).not.toContain("javascript:");
    expect(cleanOgImages?.[0]?.url).not.toContain("evil.tld");
    expect(cleanOgImages?.[0]).toMatchObject({ width: 1200, height: 630 });

    const filteredMeta = buildShopMetadata(shop, "https://swarnasetu.in", {
      hasSearchOrFilterParams: true,
    });
    expect(filteredMeta.alternates?.canonical).toBe(
      "https://swarnasetu.in/shops/shree-alankar-nagpur"
    );
    expect(filteredMeta.robots).toEqual({ index: false, follow: true });
  });
});


