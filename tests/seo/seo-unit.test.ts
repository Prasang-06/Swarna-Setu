import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest, NextResponse } from "next/server";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("next/script", () => ({
  default: ({
    id,
    src,
    children,
  }: {
    id?: string;
    src?: string;
    children?: string;
  }) =>
    createElement(
      "script",
      {
        "data-mock-next-script": "true",
        ...(id ? { id } : {}),
        ...(src ? { src } : {}),
      },
      children
    ),
}));

const mockUpdateSession = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/middleware", () => ({
  updateSession: mockUpdateSession,
}));

import { validateClientEnv } from "@/lib/env.client";
import { validateServerEnv } from "@/lib/env.server";
import {
  SEO_DEFAULTS,
  normalizeSiteUrl,
  getSiteUrl,
  toAbsoluteUrl,
  getVerificationConfig,
  getGaMeasurementId,
} from "@/lib/seo/config";
import {
  normalizeCanonicalPath,
  buildCanonicalUrl,
  buildProductCanonicalPath,
  buildCategoryCanonicalPath,
  buildShopCanonicalPath,
  buildLegalCanonicalPath,
  hasNonCanonicalSearchParams,
} from "@/lib/seo/canonical";
import {
  cleanSeoText,
  truncateSeoDescription,
  buildRootLayoutMetadata,
  buildHomeMetadata,
  buildCategoryMetadata,
  buildProductMetadata,
  buildShopMetadata,
  buildLegalMetadata,
  buildNoIndexMetadata,
} from "@/lib/seo/metadata";
import {
  mapAvailabilityToSchemaOrg,
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  buildBreadcrumbListJsonLd,
  buildCollectionPageJsonLd,
  buildProductJsonLd,
  buildJewelryStoreJsonLd,
} from "@/lib/seo/structured-data";
import { safeJsonLdString, JsonLd } from "@/components/seo/json-ld";
import { GoogleAnalytics } from "@/components/analytics/google-analytics";
import robots from "@/app/robots";
import manifest from "@/app/manifest";
import { getShopMonogram } from "@/lib/catalogue/formatters";
import { CATEGORY_PRESENTATION_METADATA } from "@/lib/seo/curated-collections";
import { getXRobotsTagForPath, middleware } from "@/middleware";
import type { SerializedProduct } from "@/actions/catalogue";
import type { SerializedShop } from "@/actions/shops";
import type { PublicPriceSummaryDTO } from "@/lib/pricing/types";

const SAMPLE_SHOP: SerializedShop = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "shree-alankar-nagpur",
  displayName: "Shree Alankar Jewellers",
  description: "Trusted BIS-hallmarked gold and bridal showroom in Dharampeth, Nagpur.",
  logoUrl: "/api/media/shops/1/branding/logo.png",
  bannerUrl: "https://images.unsplash.com/photo-1611652022419-a9419f74343d?w=1200",
  contactEmail: "showroom@example.com",
  contactPhone: "+91 712 2540000",
  address: "24 West High Court Road",
  locality: "Dharampeth, Nagpur",
  website: "https://shreealankar.example.com",
  verificationStatus: "verified",
  sellingStatus: "active",
  branches: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Dharampeth Flagship",
      address: "24 West High Court Road, Dharampeth",
      locality: "Dharampeth",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440010",
      latitude: 21.1458,
      longitude: 79.0882,
      contactPhone: "+91 712 2540000",
      isPrimary: true,
    },
  ],
  operatingHours: [
    { dayOfWeek: "monday", dayOrder: 1, label: "Monday", isOpen: true, openTime: "10:30", closeTime: "20:30" },
    { dayOfWeek: "sunday", dayOrder: 7, label: "Sunday", isOpen: false, openTime: null, closeTime: null },
  ],
};

function makePricingSummary(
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
    netMetalWeight: "40.200",
    applicableRatePerGram: "7200.00",
    rateEffectiveDate: "2026-11-10",
    rateFetchedAt: "2026-11-10T10:00:00.000Z",
    rateType: "SPOT",
    rateProviderCode: "manual_admin",
    metalValue: "289440.00",
    makingCharges: "26000.00",
    makingChargeRuleLabel: "Fixed",
    wastageCharges: "0.00",
    wastageRuleLabel: null,
    stoneValue: "0.00",
    otherCharges: "0.00",
    otherChargesLabel: null,
    preTaxTotal: "315440.00",
    taxRatePercent: "3.000",
    taxLabel: "GST",
    taxDisplayMode: "exclusive",
    taxAmount: "9960.00",
    estimatedTotal: "325400.00",
    displayPriceLabel: "₹3,25,400",
    priceSourceBadge: "Estimated from rate",
    calculatedAt: "2026-11-10T10:00:00.000Z",
    lineItems: [],
    ...overrides,
  };
}

function makeProduct(overrides: Partial<SerializedProduct> = {}): SerializedProduct {
  const productId = "33333333-3333-4333-8333-333333333333";
  const categoryNode = {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Necklaces",
    slug: "necklaces",
    taxonomyLevel: "category" as const,
    isActive: true,
  };

  return {
    id: productId,
    shopId: SAMPLE_SHOP.id,
    categoryId: categoryNode.id,
    title: "22K Kolhapuri Saaj Necklace",
    slug: "22k-kolhapuri-saaj-necklace",
    description: "Handcrafted traditional Maharashtrian 22K gold bridal necklace.",
    sku: "SA-KLH-022",
    grossWeight: 42.5,
    netWeight: 40.2,
    status: "active",
    availabilityStatus: "available",
    stockMode: "standard",
    trackInventory: true,
    createdAt: "2026-11-10T10:00:00.000Z",
    updatedAt: "2026-11-10T10:00:00.000Z",
    attributes: { purity: "22K 916", metalType: "Yellow Gold" },
    pricing: {},
    metadata: {},
    pricingSummary: makePricingSummary(),
    category: {
      id: categoryNode.id,
      name: categoryNode.name,
      slug: categoryNode.slug,
    },
    taxonomy: {
      assignedCategoryId: categoryNode.id,
      category: categoryNode,
      subcategory: null,
      productType: null,
      path: [categoryNode],
      displayPath: "Necklaces",
      hasInactiveNode: false,
    },
    images: [
      {
        id: "img-1",
        productId,
        storagePath: "/api/media/shops/1/products/3/saaj.jpg",
        altText: "22K Kolhapuri Saaj yellow gold necklace front view",
        sortOrder: 0,
        isPrimary: true,
        createdAt: "2026-11-10T10:00:00.000Z",
      },
    ],
    shop: {
      id: SAMPLE_SHOP.id,
      slug: SAMPLE_SHOP.slug,
      displayName: SAMPLE_SHOP.displayName,
      verificationStatus: "verified",
      locality: "Dharampeth, Nagpur",
    },
    ...overrides,
  };
}

describe("Technical SEO Foundation — Unit & Policy Suite", () => {
  const envSnapshot = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateSession.mockImplementation(async () => ({
      supabaseResponse: NextResponse.next(),
      user: null,
    }));
  });

  afterEach(() => {
    process.env = { ...envSnapshot };
  });

  describe("1. Site URL, Verification Tokens, GA4 & Canonical Helpers", () => {
    it("normalizes site URLs cleanly and falls back to http://localhost:3000 on missing or invalid input", () => {
      expect(normalizeSiteUrl(undefined)).toBe("http://localhost:3000");
      expect(normalizeSiteUrl("")).toBe("http://localhost:3000");
      expect(normalizeSiteUrl("ftp://invalid.com")).toBe("http://localhost:3000");
      expect(normalizeSiteUrl("not-a-url")).toBe("http://localhost:3000");
      expect(normalizeSiteUrl("https://swarnasetu.in///")).toBe("https://swarnasetu.in");
      expect(getSiteUrl({ APP_URL: "https://swarnasetu.in/" })).toBe("https://swarnasetu.in");
      expect(getSiteUrl({ NEXT_PUBLIC_APP_URL: "https://shop.swarnasetu.in/" })).toBe(
        "https://shop.swarnasetu.in"
      );
    });

    it("resolves relative media/page paths to absolute URLs while rejecting dangerous protocols", () => {
      expect(toAbsoluteUrl("/api/media/shops/1/a.jpg", "https://swarnasetu.in")).toBe(
        "https://swarnasetu.in/api/media/shops/1/a.jpg"
      );
      expect(toAbsoluteUrl("https://cdn.example.com/img.webp", "https://swarnasetu.in")).toBe(
        "https://cdn.example.com/img.webp"
      );
      expect(toAbsoluteUrl("javascript:alert(1)", "https://swarnasetu.in")).toBeNull();
      expect(toAbsoluteUrl("//evil.example/a.jpg", "https://swarnasetu.in")).toBeNull();
      expect(toAbsoluteUrl("   ", "https://swarnasetu.in")).toBeNull();
    });

    it("builds canonical paths without query strings, fragments, duplicate slashes, or trailing slashes", () => {
      expect(normalizeCanonicalPath("/category/rings/?q=gold&sort=weight#top")).toBe("/category/rings");
      expect(normalizeCanonicalPath("///legal//about///")).toBe("/legal/about");
      expect(normalizeCanonicalPath("/")).toBe("/");
      expect(buildCanonicalUrl("/category/Rings/?page=2", "https://swarnasetu.in/")).toBe(
        "https://swarnasetu.in/category/Rings"
      );
      expect(buildProductCanonicalPath({ id: "uuid-1", slug: "royal-bangle" })).toBe(
        "/product/royal-bangle"
      );
      expect(buildProductCanonicalPath({ id: "uuid-1", slug: null })).toBe("/product/uuid-1");
      expect(buildCategoryCanonicalPath("RINGS")).toBe("/category/rings");
      expect(buildShopCanonicalPath("shree-alankar")).toBe("/shops/shree-alankar");
      expect(buildLegalCanonicalPath("Privacy")).toBe("/legal/privacy");
    });

    it("detects non-canonical query parameters accurately", () => {
      expect(hasNonCanonicalSearchParams(undefined)).toBe(false);
      expect(hasNonCanonicalSearchParams({})).toBe(false);
      expect(hasNonCanonicalSearchParams({ q: "   " })).toBe(false);
      expect(hasNonCanonicalSearchParams({ q: "jhumka" })).toBe(true);
      expect(hasNonCanonicalSearchParams({ sort: "weight_asc" })).toBe(true);
      expect(hasNonCanonicalSearchParams(new URLSearchParams("filter=purity"))).toBe(true);
    });

    it("never fabricates verification tokens or GA4 IDs when unset", () => {
      expect(getVerificationConfig({})).toEqual({});
      expect(getVerificationConfig({ GOOGLE_SITE_VERIFICATION: "  " })).toEqual({});
      expect(
        getVerificationConfig({
          GOOGLE_SITE_VERIFICATION: "google-token-123",
          BING_SITE_VERIFICATION: "bing-token-456",
        })
      ).toEqual({
        google: "google-token-123",
        bing: "bing-token-456",
      });

      expect(getGaMeasurementId(undefined)).toBeNull();
      expect(getGaMeasurementId("")).toBeNull();
      expect(getGaMeasurementId("UA-123456-1")).toBeNull();
      expect(getGaMeasurementId("G-BAD_CHARS!")).toBeNull();
      expect(getGaMeasurementId("g-ab12cd34ef")).toBe("G-AB12CD34EF");
    });
  });

  describe("2. Robots.txt Directives", () => {
    it("allows public pages and /api/media/ while blocking private portals, /compare, and /api/kyc", () => {
      process.env.APP_URL = "https://marketplace.swarnasetu.in";
      const result = robots();
      const primaryRule = Array.isArray(result.rules) ? result.rules[0] : result.rules;

      expect(primaryRule.allow).toContain("/");
      expect(primaryRule.allow).toContain("/api/media/");
      expect(primaryRule.disallow).toEqual(
        expect.arrayContaining([
          "/admin",
          "/admin/",
          "/seller",
          "/seller/",
          "/customer",
          "/customer/",
          "/account",
          "/account/",
          "/compare",
          "/api/kyc",
          "/api/kyc/",
        ])
      );
      expect(primaryRule.disallow).not.toContain("/_next");
      expect(primaryRule.disallow).not.toContain("/_next/");
      expect(result.sitemap).toBe("https://marketplace.swarnasetu.in/sitemap.xml");
    });
  });

  describe("3. Dynamic & Noindex Metadata Generation", () => {
    it("omits search console verification metadata when unset and injects only configured tokens", () => {
      const noVerifyMeta = buildRootLayoutMetadata({ NODE_ENV: "production" });
      expect(noVerifyMeta.verification).toBeUndefined();
      expect(noVerifyMeta.title).toEqual({
        default: SEO_DEFAULTS.defaultTitle,
        template: `%s | ${SEO_DEFAULTS.siteName}`,
      });

      const withVerifyMeta = buildRootLayoutMetadata({
        APP_URL: "https://swarnasetu.in",
        GOOGLE_SITE_VERIFICATION: "g-verify-abc",
        BING_SITE_VERIFICATION: "b-verify-xyz",
      });
      expect(withVerifyMeta.verification).toEqual({
        google: "g-verify-abc",
        other: { "msvalidate.01": "b-verify-xyz" },
      });
    });

    it("generates indexable homepage, product, shop, and legal metadata with clean canonicals", () => {
      const siteUrl = "https://swarnasetu.in";

      const homeMeta = buildHomeMetadata(siteUrl);
      expect(homeMeta.alternates?.canonical).toBe("https://swarnasetu.in/");
      expect(homeMeta.robots).toEqual({ index: true, follow: true });

      const product = makeProduct();
      const prodMeta = buildProductMetadata(product, siteUrl);
      expect(prodMeta.title).toBe("22K Kolhapuri Saaj Necklace — Shree Alankar Jewellers");
      expect(prodMeta.alternates?.canonical).toBe(
        "https://swarnasetu.in/product/22k-kolhapuri-saaj-necklace"
      );
      expect(prodMeta.openGraph?.url).toBe(
        "https://swarnasetu.in/product/22k-kolhapuri-saaj-necklace"
      );
      expect(prodMeta.robots).toEqual({ index: true, follow: true });

      const shopMeta = buildShopMetadata(SAMPLE_SHOP, siteUrl);
      expect(shopMeta.title).toBe("Shree Alankar Jewellers (Dharampeth) — Verified Showroom");
      expect(shopMeta.alternates?.canonical).toBe("https://swarnasetu.in/shops/shree-alankar-nagpur");
      expect(shopMeta.robots).toEqual({ index: true, follow: true });

      const legalMeta = buildLegalMetadata({
        slug: "about",
        title: "About AURIVON",
        description: "Platform overview.",
        siteUrl,
      });
      expect(legalMeta.alternates?.canonical).toBe("https://swarnasetu.in/legal/about");
      expect((legalMeta.openGraph as { type?: string } | undefined)?.type).toBe("article");
    });

    it("marks search/filtered category pages as noindex, follow while keeping canonical clean", () => {
      const siteUrl = "https://swarnasetu.in";
      const cleanCatMeta = buildCategoryMetadata({
        slug: "necklaces",
        title: "Heritage Necklaces",
        hasSearchOrFilterParams: false,
        siteUrl,
      });
      expect(cleanCatMeta.alternates?.canonical).toBe("https://swarnasetu.in/category/necklaces");
      expect(cleanCatMeta.robots).toEqual({ index: true, follow: true });

      const filteredCatMeta = buildCategoryMetadata({
        slug: "necklaces",
        title: "Heritage Necklaces",
        hasSearchOrFilterParams: true,
        siteUrl,
      });
      expect(filteredCatMeta.alternates?.canonical).toBe("https://swarnasetu.in/category/necklaces");
      expect(filteredCatMeta.robots).toEqual({ index: false, follow: true });
    });

    it("builds strict noindex directives via buildNoIndexMetadata and cleans dynamic text", () => {
      expect(cleanSeoText("  <script>22K\n  Ring</script>  ")).toBe("script 22K Ring /script");
      const long =
        "Exquisite handcrafted Nagpur heirloom gold necklace with uncut polki stones, delicate meenakari backside detailing, and BIS hallmark certification for bridal ceremonies.";
      const truncated = truncateSeoDescription(long, 90);
      expect(truncated.length).toBeLessThanOrEqual(90);
      expect(truncated.endsWith("...")).toBe(true);

      const noIndex = buildNoIndexMetadata({
        title: "Seller Portal",
        description: "Private dashboard.",
      });
      expect(noIndex.robots).toMatchObject({
        index: false,
        follow: false,
        nocache: true,
      });
    });
  });

  describe("4. Schema.org Structured Data & XSS-Safe <JsonLd />", () => {
    it("emits valid Organization, WebSite SearchAction, BreadcrumbList, and CollectionPage schemas", () => {
      const siteUrl = "https://swarnasetu.in";
      const org = buildOrganizationJsonLd(siteUrl);
      expect(org["@type"]).toBe("Organization");
      expect(org.url).toBe("https://swarnasetu.in/");
      expect(org.aggregateRating).toBeUndefined();

      const web = buildWebSiteJsonLd(siteUrl);
      expect(web["@type"]).toBe("WebSite");
      expect(
        (web.potentialAction as { target: { urlTemplate: string } }).target.urlTemplate
      ).toBe("https://swarnasetu.in/category/all?q={search_term_string}");

      const crumbs = buildBreadcrumbListJsonLd(
        [
          { name: "Home", pathOrUrl: "/" },
          { name: "Rings", pathOrUrl: "/category/rings" },
        ],
        siteUrl
      );
      expect(crumbs["@type"]).toBe("BreadcrumbList");
      expect(crumbs.itemListElement).toHaveLength(2);

      const collection = buildCollectionPageJsonLd({
        name: "Rings",
        description: "Verified gold rings.",
        canonicalPath: "/category/rings",
        numberOfItems: 2,
        productLinks: [
          { name: "Ring A", path: "/product/ring-a" },
          { name: "Ring B", path: "/product/ring-b" },
        ],
        siteUrl,
      });
      expect(collection["@type"]).toBe("CollectionPage");
      expect((collection.mainEntity as { "@type": string; numberOfItems: number }).numberOfItems).toBe(2);
    });

    it("emits Offer ONLY for verified numeric non-quote products and never fabricates prices or ratings", () => {
      const siteUrl = "https://swarnasetu.in";

      const dynamicProductJsonLd = buildProductJsonLd(makeProduct(), siteUrl);
      expect(dynamicProductJsonLd["@type"]).toBe("Product");
      expect(dynamicProductJsonLd.offers).toMatchObject({
        "@type": "Offer",
        priceCurrency: "INR",
        price: "325400.00",
        availability: "https://schema.org/InStock",
        seller: {
          "@type": "JewelryStore",
          name: "Shree Alankar Jewellers",
          url: "https://swarnasetu.in/shops/shree-alankar-nagpur",
        },
      });
      expect(dynamicProductJsonLd.aggregateRating).toBeUndefined();
      expect(dynamicProductJsonLd.review).toBeUndefined();

      const quoteProductJsonLd = buildProductJsonLd(
        makeProduct({
          availabilityStatus: "made_to_order",
          pricingSummary: makePricingSummary({
            pricingMode: "quote_only",
            estimatedTotal: null,
            calculatedAt: null,
            rateEffectiveDate: null,
          }),
          sku: null,
          images: [],
        }),
        siteUrl
      );
      expect(quoteProductJsonLd.offers).toBeUndefined();
      expect(quoteProductJsonLd.sku).toBeUndefined();
      expect(quoteProductJsonLd.image).toBeUndefined();

      const staleUnavailableJsonLd = buildProductJsonLd(
        makeProduct({
          pricingSummary: makePricingSummary({
            pricingMode: "dynamic_metal",
            estimatedTotal: "250000.00",
            isStaleRate: true,
            isRateUnavailable: true,
            calculatedAt: null,
            rateEffectiveDate: null,
          }),
        }),
        siteUrl
      );
      expect(staleUnavailableJsonLd.offers).toBeUndefined();

      expect(mapAvailabilityToSchemaOrg("available")).toBe("https://schema.org/InStock");
      expect(mapAvailabilityToSchemaOrg("low_stock")).toBe("https://schema.org/LimitedAvailability");
      expect(mapAvailabilityToSchemaOrg("made_to_order")).toBe("https://schema.org/PreOrder");
      expect(mapAvailabilityToSchemaOrg("custom_order")).toBe("https://schema.org/PreOrder");
      expect(mapAvailabilityToSchemaOrg("on_enquiry")).toBe("https://schema.org/InStoreOnly");
      expect(mapAvailabilityToSchemaOrg("out_of_stock")).toBe("https://schema.org/OutOfStock");
    });

    it("builds JewelryStore JSON-LD with real branch/hours data and omits missing optional properties", () => {
      const siteUrl = "https://swarnasetu.in";
      const fullStore = buildJewelryStoreJsonLd(SAMPLE_SHOP, siteUrl);
      expect(fullStore["@type"]).toBe("JewelryStore");
      expect(fullStore.address).toMatchObject({
        "@type": "PostalAddress",
        addressLocality: "Nagpur",
        addressRegion: "Maharashtra",
        postalCode: "440010",
        addressCountry: "IN",
      });
      expect(fullStore.geo).toMatchObject({
        "@type": "GeoCoordinates",
        latitude: 21.1458,
        longitude: 79.0882,
      });
      expect(fullStore.openingHoursSpecification).toHaveLength(1);
      expect(fullStore.aggregateRating).toBeUndefined();

      const minimalStore = buildJewelryStoreJsonLd(
        {
          id: "55555555-5555-4555-8555-555555555555",
          slug: "minimal-shop",
          displayName: "Minimal Shop",
          description: null,
          logoUrl: null,
          bannerUrl: null,
          contactEmail: null,
          contactPhone: null,
          address: null,
          locality: null,
          website: "not-a-valid-url",
          verificationStatus: "verified",
          sellingStatus: "active",
        },
        siteUrl
      );
      expect(minimalStore.address).toBeUndefined();
      expect(minimalStore.geo).toBeUndefined();
      expect(minimalStore.openingHoursSpecification).toBeUndefined();
      expect(minimalStore.sameAs).toBeUndefined();
    });

    it("escapes script-closing sequences in safeJsonLdString and <JsonLd />", () => {
      const maliciousPayload = {
        "@type": "Product",
        name: "Ring </script><script>alert(1)</script>\u2028\u2029",
      };
      const escaped = safeJsonLdString(maliciousPayload);
      expect(escaped).not.toContain("</script>");
      expect(escaped).toContain("\\u003c/script>");
      expect(escaped).toContain("\\u2028");
      expect(escaped).toContain("\\u2029");

      const html = renderToStaticMarkup(createElement(JsonLd, { id: "test-ld", data: maliciousPayload }));
      expect(html).toContain('type="application/ld+json"');
      expect(html).not.toContain("</script><script>");
    });
  });

  describe("5. Environment Validation & Gated Analytics", () => {
    it("accepts optional blank/populated SEO env vars without leaking server secrets", () => {
      const serverParsed = validateServerEnv({
        NODE_ENV: "production",
        GOOGLE_SITE_VERIFICATION: "   ",
        BING_SITE_VERIFICATION: "bing-check-1",
      });
      expect(serverParsed.GOOGLE_SITE_VERIFICATION).toBeUndefined();
      expect(serverParsed.BING_SITE_VERIFICATION).toBe("bing-check-1");

      const clientParsed = validateClientEnv({
        NEXT_PUBLIC_APP_URL: "https://swarnasetu.in",
        NEXT_PUBLIC_GA_MEASUREMENT_ID: "   ",
        GOOGLE_SITE_VERIFICATION: "server-only-token",
        SUPABASE_SERVICE_ROLE_KEY: "secret-key",
      });
      expect(clientParsed.NEXT_PUBLIC_GA_MEASUREMENT_ID).toBeUndefined();
      expect(Object.keys(clientParsed).every((k) => k.startsWith("NEXT_PUBLIC_"))).toBe(true);

      const validGaClient = validateClientEnv({
        NEXT_PUBLIC_GA_MEASUREMENT_ID: "G-1234ABCD56",
      });
      expect(validGaClient.NEXT_PUBLIC_GA_MEASUREMENT_ID).toBe("G-1234ABCD56");

      expect(() =>
        validateClientEnv({ NEXT_PUBLIC_GA_MEASUREMENT_ID: "INVALID-ID" })
      ).toThrowError(/NEXT_PUBLIC_GA_MEASUREMENT_ID/);
    });

    it("renders nothing from <GoogleAnalytics /> when unset or invalid, and renders gtag scripts only when valid", () => {
      delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
      expect(renderToStaticMarkup(createElement(GoogleAnalytics))).toBe("");
      expect(renderToStaticMarkup(createElement(GoogleAnalytics, { measurementId: "invalid" }))).toBe(
        ""
      );

      const gaMarkup = renderToStaticMarkup(
        createElement(GoogleAnalytics, { measurementId: "g-test9876" })
      );
      expect(gaMarkup).toContain("https://www.googletagmanager.com/gtag/js?id=G-TEST9876");
      expect(gaMarkup).toContain("gtag('config', 'G-TEST9876')");
    });
  });

  describe("6. X-Robots-Tag Middleware Policy", () => {
    it("assigns noindex headers strictly to private portals, auth pages, KYC APIs, and /compare", () => {
      expect(getXRobotsTagForPath("/admin")).toBe("noindex, nofollow");
      expect(getXRobotsTagForPath("/admin/dashboard")).toBe("noindex, nofollow");
      expect(getXRobotsTagForPath("/seller/catalogue")).toBe("noindex, nofollow");
      expect(getXRobotsTagForPath("/customer/login")).toBe("noindex, nofollow");
      expect(getXRobotsTagForPath("/account/profile")).toBe("noindex, nofollow");
      expect(getXRobotsTagForPath("/api/kyc/shops/1/kyc/pan.pdf")).toBe("noindex, nofollow");
      expect(getXRobotsTagForPath("/compare")).toBe("noindex, follow");

      expect(getXRobotsTagForPath("/")).toBeNull();
      expect(getXRobotsTagForPath("/category/necklaces")).toBeNull();
      expect(getXRobotsTagForPath("/product/kolhapuri-saaj")).toBeNull();
      expect(getXRobotsTagForPath("/shops/shree-alankar-nagpur")).toBeNull();
      expect(getXRobotsTagForPath("/legal/about")).toBeNull();
    });

    it("attaches X-Robots-Tag on middleware redirects and KYC/compare passthrough responses", async () => {
      const adminRedirectRes = await middleware(new NextRequest("http://localhost:3000/admin/users"));
      expect(adminRedirectRes.status).toBe(307);
      expect(adminRedirectRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");

      const compareRes = await middleware(new NextRequest("http://localhost:3000/compare"));
      expect(compareRes.status).toBe(200);
      expect(compareRes.headers.get("X-Robots-Tag")).toBe("noindex, follow");

      const publicProductRes = await middleware(
        new NextRequest("http://localhost:3000/product/kolhapuri-saaj")
      );
      expect(publicProductRes.status).toBe(200);
      expect(publicProductRes.headers.get("X-Robots-Tag")).toBeNull();
    });
  });

  describe("7. AURIVON Exclusive Brand & Manifest Consistency", () => {
    const legacyBrandRegex = /swarnasetu|swarnsetu/i;

    it("uses AURIVON exclusively across SEO defaults, dynamic metadata, curated collections, and JSON-LD", () => {
      const neutralUrl = "https://aurivon.example.com";

      expect(SEO_DEFAULTS.siteName).toBe("AURIVON");
      expect(SEO_DEFAULTS.legalEntityName).toBe("AURIVON Marketplace Technologies Pvt. Ltd.");
      expect(SEO_DEFAULTS.defaultTitle).toBe("AURIVON — Jewellery, made closer");
      expect(legacyBrandRegex.test(SEO_DEFAULTS.defaultDescription)).toBe(false);

      const rootMeta = buildRootLayoutMetadata({ APP_URL: neutralUrl });
      expect(rootMeta.applicationName).toBe("AURIVON");
      expect(rootMeta.openGraph?.siteName).toBe("AURIVON");
      expect(legacyBrandRegex.test(JSON.stringify(rootMeta))).toBe(false);

      const homeMeta = buildHomeMetadata(neutralUrl);
      const catMeta = buildCategoryMetadata({
        slug: "necklaces",
        title: "Heritage Necklaces",
        siteUrl: neutralUrl,
      });
      const prodMeta = buildProductMetadata(makeProduct(), neutralUrl);
      const shopMeta = buildShopMetadata(SAMPLE_SHOP, neutralUrl);
      const legalMeta = buildLegalMetadata({
        slug: "about",
        title: "About AURIVON",
        description: "Verified local jewellery discovery on AURIVON.",
        siteUrl: neutralUrl,
      });
      const orgLd = buildOrganizationJsonLd(neutralUrl);
      const webLd = buildWebSiteJsonLd(neutralUrl);

      expect(orgLd.name).toBe("AURIVON");
      expect(orgLd.legalName).toBe("AURIVON Marketplace Technologies Pvt. Ltd.");
      expect(webLd.name).toBe("AURIVON");

      for (const payload of [
        homeMeta,
        catMeta,
        prodMeta,
        shopMeta,
        legalMeta,
        orgLd,
        webLd,
        CATEGORY_PRESENTATION_METADATA,
      ]) {
        expect(legacyBrandRegex.test(JSON.stringify(payload))).toBe(false);
      }
    });

    it("serves AURIVON Web App Manifest with official brand tokens and AU fallback monogram", () => {
      const m = manifest();
      expect(m.short_name).toBe("AURIVON");
      expect(m.name).toBe("AURIVON — Jewellery, made closer");
      expect(m.background_color).toBe("#FAF8F5");
      expect(m.theme_color).toBe("#B38738");
      expect(m.icons).toEqual([
        {
          src: "/favicon.svg",
          sizes: "any",
          type: "image/svg+xml",
        },
        {
          src: "/icon-192.png",
          sizes: "192x192",
          type: "image/png",
        },
        {
          src: "/icon-512.png",
          sizes: "512x512",
          type: "image/png",
        },
      ]);
      expect(getShopMonogram("")).toBe("AU");
    });
  });
});
