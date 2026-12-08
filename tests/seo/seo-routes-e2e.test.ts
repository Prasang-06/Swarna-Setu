import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { NextRequest } from "next/server";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

await vi.hoisted(async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (match) {
        const key = match[1];
        if (key === "NODE_ENV") continue;
        let val = match[2].trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
});

vi.mock("server-only", () => ({}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    getAll: () => [],
    get: () => undefined,
    set: () => {},
    delete: () => {},
  })),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  permanentRedirect: (url: string) => {
    throw new Error(`NEXT_PERMANENT_REDIRECT:${url}`);
  },
}));

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCatalogueInventoryPolicy } from "@/lib/inventory/policy";
import { buildSitemapEntries } from "@/lib/seo/sitemap";
import { metadata as adminMetadata } from "@/app/admin/layout";
import { metadata as sellerMetadata } from "@/app/seller/layout";
import { metadata as customerMetadata } from "@/app/customer/layout";
import { metadata as accountMetadata } from "@/app/account/layout";
import { metadata as compareMetadata } from "@/app/compare/page";
import {
  default as CategoryPage,
  generateMetadata as generateCategoryMetadata,
} from "@/app/category/[slug]/page";
import {
  default as ProductPage,
  generateMetadata as generateProductMetadata,
} from "@/app/product/[id]/page";
import {
  default as ShopPage,
  generateMetadata as generateShopMetadata,
} from "@/app/shops/[slug]/page";
import { GET as kycGetRoute } from "@/app/api/kyc/[...path]/route";

const hasLiveDb = Boolean(process.env.DATABASE_URL);
const describeLive = hasLiveDb ? describe : describe.skip;

function collectJsonLdNodes(node: ReactNode): Array<{ id?: string; data: unknown }> {
  const results: Array<{ id?: string; data: unknown }> = [];
  const visit = (item: unknown) => {
    if (!item || typeof item !== "object") return;
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    const el = item as {
      type?: { name?: string };
      props?: { id?: string; data?: unknown; children?: ReactNode };
    };
    if (el.props && el.props.data && el.props.id?.startsWith("jsonld-")) {
      results.push({ id: el.props.id, data: el.props.data });
    }
    if (el.props?.children) {
      visit(el.props.children);
    }
  };
  visit(node);
  return results;
}

describeLive("Technical SEO Foundation — Live Database & Route Integration Suite", () => {
  const runTag = `seo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const siteUrl = "https://marketplace.swarnasetu.in";

  let activeCategoryId = "";
  let activeSubcategoryId = "";
  let inactiveCategoryId = "";
  let orphanedChildCategoryId = "";

  const activeCategorySlug = `${runTag}-rings`;
  const activeSubcategorySlug = `${runTag}-solitaire`;
  const inactiveCategorySlug = `${runTag}-hidden-cat`;
  const orphanedChildSlug = `${runTag}-orphaned-child`;

  let verifiedShopId = "";
  let pendingShopId = "";
  let suspendedShopId = "";

  const verifiedShopSlug = `${runTag}-verified-showroom`;
  const pendingShopSlug = `${runTag}-pending-showroom`;
  const suspendedShopSlug = `${runTag}-suspended-showroom`;

  let pricedProductId = "";
  let quoteProductId = "";
  let draftProductId = "";
  let pendingReviewProductId = "";
  let rejectedProductId = "";
  let inactiveProductId = "";
  let outOfStockProductId = "";
  let unverifiedShopProductId = "";

  const pricedProductSlug = `${runTag}-priced-necklace`;
  const quoteProductSlug = `${runTag}-quote-bangle`;
  const draftProductSlug = `${runTag}-draft-piece`;
  const pendingReviewProductSlug = `${runTag}-pending-piece`;
  const rejectedProductSlug = `${runTag}-rejected-piece`;
  const inactiveProductSlug = `${runTag}-inactive-piece`;
  const outOfStockProductSlug = `${runTag}-oos-piece`;
  const unverifiedShopProductSlug = `${runTag}-unverified-shop-piece`;

  beforeAll(async () => {
    // 1. Taxonomy fixtures: active chain + inactive parent + active child under inactive parent
    const activeCat = await db.category.create({
      data: {
        name: `SEO Active Category ${runTag}`,
        slug: activeCategorySlug,
        description: "Test category for live SEO verification.",
        taxonomyLevel: "category",
        isActive: true,
      },
    });
    activeCategoryId = activeCat.id;

    const activeSub = await db.category.create({
      data: {
        parentId: activeCategoryId,
        name: `SEO Active Subcategory ${runTag}`,
        slug: activeSubcategorySlug,
        taxonomyLevel: "subcategory",
        isActive: true,
      },
    });
    activeSubcategoryId = activeSub.id;

    const inactiveCat = await db.category.create({
      data: {
        name: `SEO Inactive Category ${runTag}`,
        slug: inactiveCategorySlug,
        taxonomyLevel: "category",
        isActive: false,
      },
    });
    inactiveCategoryId = inactiveCat.id;

    const orphanedChild = await db.category.create({
      data: {
        parentId: inactiveCategoryId,
        name: `SEO Orphaned Subcategory ${runTag}`,
        slug: orphanedChildSlug,
        taxonomyLevel: "subcategory",
        isActive: true,
      },
    });
    orphanedChildCategoryId = orphanedChild.id;

    // 2. Shop fixtures: verified active + branch + hours vs pending & suspended
    const verifiedShop = await db.shop.create({
      data: {
        slug: verifiedShopSlug,
        displayName: `SEO Verified Showroom ${runTag}`,
        description: "BIS 916 gold showroom in Nagpur for automated SEO integration checks.",
        verificationStatus: "verified",
        sellingStatus: "active",
        locality: "Sitabuldi, Nagpur",
        address: "101 Main Bullion Market",
        contactPhone: "+91 712 2221111",
      },
    });
    verifiedShopId = verifiedShop.id;

    await db.shopBranch.create({
      data: {
        shopId: verifiedShopId,
        name: "Sitabuldi Flagship Counter",
        address: "101 Main Bullion Market",
        locality: "Sitabuldi",
        city: "Nagpur",
        state: "Maharashtra",
        pincode: "440012",
        latitude: new Prisma.Decimal("21.143200"),
        longitude: new Prisma.Decimal("79.080600"),
        contactPhone: "+91 712 2221111",
        isPrimary: true,
        status: "active",
      },
    });

    await db.shopOperatingHour.create({
      data: {
        shopId: verifiedShopId,
        dayOfWeek: "monday",
        dayOrder: 1,
        isOpen: true,
        openTime: "11:00",
        closeTime: "20:00",
      },
    });

    const pendingShop = await db.shop.create({
      data: {
        slug: pendingShopSlug,
        displayName: `SEO Pending Showroom ${runTag}`,
        verificationStatus: "submitted",
        sellingStatus: "pending",
        locality: "Nagpur",
      },
    });
    pendingShopId = pendingShop.id;

    const suspendedShop = await db.shop.create({
      data: {
        slug: suspendedShopSlug,
        displayName: `SEO Suspended Showroom ${runTag}`,
        verificationStatus: "verified",
        sellingStatus: "suspended",
        locality: "Nagpur",
      },
    });
    suspendedShopId = suspendedShop.id;

    // 3. Product fixtures
    const pricedProd = await db.product.create({
      data: {
        shopId: verifiedShopId,
        categoryId: activeCategoryId,
        title: `22K Gold Heritage Necklace ${runTag}`,
        slug: pricedProductSlug,
        description: "Verified active 22K gold test piece with fixed manual estimate.",
        sku: `SKU-${runTag.toUpperCase()}-1`,
        status: "active",
        availabilityStatus: "available",
        grossWeight: new Prisma.Decimal("28.500"),
        netWeight: new Prisma.Decimal("26.800"),
      },
    });
    pricedProductId = pricedProd.id;

    await db.productImage.create({
      data: {
        productId: pricedProductId,
        storagePath: `/api/media/shops/${verifiedShopId}/products/${pricedProductId}/front.jpg`,
        altText: "22K Gold Heritage Necklace crisp front view",
        sortOrder: 0,
        isPrimary: true,
      },
    });

    const pricedProfile = await db.productPricingProfile.create({
      data: {
        productId: pricedProductId,
        shopId: verifiedShopId,
        pricingMode: "manual_fixed",
        metalType: "gold",
        purityCode: "22K",
        manualSellingPrice: new Prisma.Decimal("185000.00"),
        currency: "INR",
      },
    });

    await db.productPriceSnapshot.create({
      data: {
        productId: pricedProductId,
        shopId: verifiedShopId,
        pricingProfileId: pricedProfile.id,
        pricingMode: "manual_fixed",
        isManualPrice: true,
        currency: "INR",
        estimatedTotal: new Prisma.Decimal("185000.00"),
        manualSellingPrice: new Prisma.Decimal("185000.00"),
        isCurrent: true,
      },
    });

    const quoteProd = await db.product.create({
      data: {
        shopId: verifiedShopId,
        categoryId: activeSubcategoryId,
        title: `Made To Order Bridal Kangan ${runTag}`,
        slug: quoteProductSlug,
        status: "active",
        availabilityStatus: "made_to_order",
        grossWeight: new Prisma.Decimal("34.000"),
        netWeight: new Prisma.Decimal("34.000"),
      },
    });
    quoteProductId = quoteProd.id;

    const quoteProfile = await db.productPricingProfile.create({
      data: {
        productId: quoteProductId,
        shopId: verifiedShopId,
        pricingMode: "quote_only",
        metalType: "gold",
        purityCode: "22K",
        currency: "INR",
      },
    });

    await db.productPriceSnapshot.create({
      data: {
        productId: quoteProductId,
        shopId: verifiedShopId,
        pricingProfileId: quoteProfile.id,
        pricingMode: "quote_only",
        currency: "INR",
        estimatedTotal: null,
        isCurrent: true,
      },
    });

    const draftProd = await db.product.create({
      data: {
        shopId: verifiedShopId,
        categoryId: activeCategoryId,
        title: `Draft Piece ${runTag}`,
        slug: draftProductSlug,
        status: "draft",
        availabilityStatus: "available",
      },
    });
    draftProductId = draftProd.id;

    const pendingRevProd = await db.product.create({
      data: {
        shopId: verifiedShopId,
        categoryId: activeCategoryId,
        title: `Pending Review Piece ${runTag}`,
        slug: pendingReviewProductSlug,
        status: "pending_review",
        availabilityStatus: "available",
      },
    });
    pendingReviewProductId = pendingRevProd.id;

    const rejectedProd = await db.product.create({
      data: {
        shopId: verifiedShopId,
        categoryId: activeCategoryId,
        title: `Rejected Piece ${runTag}`,
        slug: rejectedProductSlug,
        status: "rejected",
        availabilityStatus: "available",
      },
    });
    rejectedProductId = rejectedProd.id;

    const inactiveProd = await db.product.create({
      data: {
        shopId: verifiedShopId,
        categoryId: activeCategoryId,
        title: `Inactive Piece ${runTag}`,
        slug: inactiveProductSlug,
        status: "inactive",
        availabilityStatus: "available",
      },
    });
    inactiveProductId = inactiveProd.id;

    const oosProd = await db.product.create({
      data: {
        shopId: verifiedShopId,
        categoryId: activeCategoryId,
        title: `Out Of Stock Piece ${runTag}`,
        slug: outOfStockProductSlug,
        status: "active",
        availabilityStatus: "out_of_stock",
      },
    });
    outOfStockProductId = oosProd.id;

    const unverifiedShopProd = await db.product.create({
      data: {
        shopId: pendingShopId,
        categoryId: activeCategoryId,
        title: `Hidden Pending Shop Piece ${runTag}`,
        slug: unverifiedShopProductSlug,
        status: "active",
        availabilityStatus: "available",
      },
    });
    unverifiedShopProductId = unverifiedShopProd.id;
  });

  afterAll(async () => {
    const shopIds = [verifiedShopId, pendingShopId, suspendedShopId].filter(Boolean);
    const productIds = [
      pricedProductId,
      quoteProductId,
      draftProductId,
      pendingReviewProductId,
      rejectedProductId,
      inactiveProductId,
      outOfStockProductId,
      unverifiedShopProductId,
    ].filter(Boolean);
    const childCatIds = [orphanedChildCategoryId, activeSubcategoryId].filter(Boolean);
    const parentCatIds = [inactiveCategoryId, activeCategoryId].filter(Boolean);

    if (productIds.length > 0) {
      await db.product.deleteMany({ where: { id: { in: productIds } } }).catch(() => {});
    }
    if (shopIds.length > 0) {
      await db.shop.deleteMany({ where: { id: { in: shopIds } } }).catch(() => {});
    }
    if (childCatIds.length > 0) {
      await db.category.deleteMany({ where: { id: { in: childCatIds } } }).catch(() => {});
    }
    if (parentCatIds.length > 0) {
      await db.category.deleteMany({ where: { id: { in: parentCatIds } } }).catch(() => {});
    }
  });

  describe("1. Dynamic XML Sitemap Inclusion & Strict Exclusions", () => {
    it("includes only eligible public routes with unique canonicals and excludes drafts, inactive taxonomy, unverified shops, and private routes", async () => {
      const policy = await getCatalogueInventoryPolicy(db);
      const entries = await buildSitemapEntries(db, siteUrl);
      const urls = entries.map((e) => e.url);

      // Zero duplicates
      expect(new Set(urls).size).toBe(urls.length);

      // Core static routes + legal pages
      expect(urls).toContain(`${siteUrl}/`);
      expect(urls).toContain(`${siteUrl}/legal/about`);
      expect(urls).toContain(`${siteUrl}/legal/policies`);
      expect(urls).toContain(`${siteUrl}/legal/terms`);
      expect(urls).toContain(`${siteUrl}/legal/privacy`);
      expect(urls).toContain(`${siteUrl}/legal/grievance`);
      expect(urls).toContain(`${siteUrl}/category/all`);

      // Eligible taxonomy & verified shop & active public products
      expect(urls).toContain(`${siteUrl}/category/${activeCategorySlug}`);
      expect(urls).toContain(`${siteUrl}/category/${activeSubcategorySlug}`);
      expect(urls).toContain(`${siteUrl}/shops/${verifiedShopSlug}`);
      expect(urls).toContain(`${siteUrl}/product/${pricedProductSlug}`);
      expect(urls).toContain(`${siteUrl}/product/${quoteProductSlug}`);

      const pricedEntry = entries.find((e) => e.url === `${siteUrl}/product/${pricedProductSlug}`);
      expect(pricedEntry?.lastModified).toBeInstanceOf(Date);

      // Out-of-stock visibility honors live platform policy
      if (policy.allowPublicDisplayWhenOutOfStock) {
        expect(urls).toContain(`${siteUrl}/product/${outOfStockProductSlug}`);
      } else {
        expect(urls).not.toContain(`${siteUrl}/product/${outOfStockProductSlug}`);
      }

      // Also verify sitemap hides out-of-stock products immediately when policy switches to false
      const strictOosDb: Parameters<typeof buildSitemapEntries>[0] = {
        category: db.category,
        shop: db.shop,
        product: db.product,
        platformSetting: {
          ...db.platformSetting,
          findUnique: (async () => ({
            value: { ...policy, allowPublicDisplayWhenOutOfStock: false },
          })) as unknown as typeof db.platformSetting.findUnique,
        },
      };
      const strictOosEntries = await buildSitemapEntries(strictOosDb, siteUrl);
      expect(strictOosEntries.map((e) => e.url)).not.toContain(
        `${siteUrl}/product/${outOfStockProductSlug}`
      );

      // Strict exclusions
      expect(urls).not.toContain(`${siteUrl}/product/${pricedProductId}`);
      expect(urls).not.toContain(`${siteUrl}/category/${inactiveCategorySlug}`);
      expect(urls).not.toContain(`${siteUrl}/category/${orphanedChildSlug}`);
      expect(urls).not.toContain(`${siteUrl}/shops/${pendingShopSlug}`);
      expect(urls).not.toContain(`${siteUrl}/shops/${suspendedShopSlug}`);
      expect(urls).not.toContain(`${siteUrl}/product/${draftProductSlug}`);
      expect(urls).not.toContain(`${siteUrl}/product/${pendingReviewProductSlug}`);
      expect(urls).not.toContain(`${siteUrl}/product/${rejectedProductSlug}`);
      expect(urls).not.toContain(`${siteUrl}/product/${inactiveProductSlug}`);
      expect(urls).not.toContain(`${siteUrl}/product/${unverifiedShopProductSlug}`);

      for (const url of urls) {
        expect(url).not.toMatch(/^https?:\/\/[^/]+\/(admin|seller|customer|account|compare|api\/kyc)(?:\/|$)/);
        expect(url).not.toContain("?");
      }
    });
  });

  describe("2. Category Route SSR Metadata, Query Noindex & Real 404 Handling", () => {
    it("generates indexable metadata and JSON-LD for active taxonomy and curated slugs", async () => {
      const metaClean = await generateCategoryMetadata({
        params: Promise.resolve({ slug: activeCategorySlug }),
      });
      expect(metaClean.robots).toEqual({ index: true, follow: true });
      expect(metaClean.alternates?.canonical).toMatch(
        new RegExp(`/category/${activeCategorySlug}$`)
      );

      const metaSearch = await generateCategoryMetadata({
        params: Promise.resolve({ slug: activeCategorySlug }),
        searchParams: Promise.resolve({ q: "heritage" }),
      });
      expect(metaSearch.robots).toEqual({ index: false, follow: true });
      expect(metaSearch.alternates?.canonical).toMatch(
        new RegExp(`/category/${activeCategorySlug}$`)
      );

      const pageTree = await CategoryPage({
        params: Promise.resolve({ slug: activeCategorySlug }),
      });
      const ld = collectJsonLdNodes(pageTree);
      expect(ld.some((n) => n.id === "jsonld-category-breadcrumbs")).toBe(true);
      expect(ld.some((n) => n.id === "jsonld-category-collection")).toBe(true);
    });

    it("triggers real notFound() and noindex metadata on inactive or non-existent category slugs", async () => {
      const inactiveMeta = await generateCategoryMetadata({
        params: Promise.resolve({ slug: inactiveCategorySlug }),
      });
      expect(inactiveMeta.robots).toMatchObject({ index: false });

      await expect(
        CategoryPage({ params: Promise.resolve({ slug: inactiveCategorySlug }) })
      ).rejects.toThrow("NEXT_NOT_FOUND");

      await expect(
        CategoryPage({ params: Promise.resolve({ slug: `${runTag}-does-not-exist` }) })
      ).rejects.toThrow("NEXT_NOT_FOUND");
    });
  });

  describe("3. Product Detail Route Canonical Redirect, Real Offer Gate & 404 Safety", () => {
    it("emits canonical metadata & Product Offer JSON-LD for priced piece, and omits Offer on quote_only piece", async () => {
      const pricedMeta = await generateProductMetadata({
        params: Promise.resolve({ id: pricedProductSlug }),
      });
      expect(pricedMeta.robots).toEqual({ index: true, follow: true });
      expect(pricedMeta.alternates?.canonical).toMatch(
        new RegExp(`/product/${pricedProductSlug}$`)
      );

      const pricedPage = await ProductPage({
        params: Promise.resolve({ id: pricedProductSlug }),
      });
      const pricedLd = collectJsonLdNodes(pricedPage);
      const productLd = pricedLd.find((n) => n.id === "jsonld-product")?.data as Record<
        string,
        unknown
      >;
      expect(productLd["@type"]).toBe("Product");
      expect(productLd.offers).toMatchObject({
        "@type": "Offer",
        priceCurrency: "INR",
        price: "185000.00",
        availability: "https://schema.org/InStock",
      });

      const quotePage = await ProductPage({
        params: Promise.resolve({ id: quoteProductSlug }),
      });
      const quoteLd = collectJsonLdNodes(quotePage).find((n) => n.id === "jsonld-product")
        ?.data as Record<string, unknown>;
      expect(quoteLd["@type"]).toBe("Product");
      expect(quoteLd.offers).toBeUndefined();
      expect(quoteLd.aggregateRating).toBeUndefined();
    });

    it("permanently redirects raw UUID product URLs to the canonical slug URL", async () => {
      await expect(
        ProductPage({ params: Promise.resolve({ id: pricedProductId }) })
      ).rejects.toThrow(`NEXT_PERMANENT_REDIRECT:/product/${pricedProductSlug}`);
    });

    it("triggers notFound() and noindex for draft, pending_review, rejected, inactive, and unverified-shop products, and honors policy for out_of_stock", async () => {
      const policy = await getCatalogueInventoryPolicy(db);
      const hiddenSlugs = [
        draftProductSlug,
        pendingReviewProductSlug,
        rejectedProductSlug,
        inactiveProductSlug,
        unverifiedShopProductSlug,
        randomUUID(),
        ...(!policy.allowPublicDisplayWhenOutOfStock ? [outOfStockProductSlug] : []),
      ];

      for (const hiddenSlug of hiddenSlugs) {
        const hiddenMeta = await generateProductMetadata({
          params: Promise.resolve({ id: hiddenSlug }),
        });
        expect(hiddenMeta.robots).toMatchObject({ index: false });

        await expect(
          ProductPage({ params: Promise.resolve({ id: hiddenSlug }) })
        ).rejects.toThrow("NEXT_NOT_FOUND");
      }

      if (policy.allowPublicDisplayWhenOutOfStock) {
        const oosMeta = await generateProductMetadata({
          params: Promise.resolve({ id: outOfStockProductSlug }),
        });
        expect(oosMeta.robots).toEqual({ index: true, follow: true });
      }
    });
  });

  describe("4. Jeweller Storefront Route Visibility, JewelryStore JSON-LD & PII Isolation", () => {
    it("renders verified showroom metadata and truthful JewelryStore JSON-LD without private KYC fields", async () => {
      const shopMeta = await generateShopMetadata({
        params: Promise.resolve({ slug: verifiedShopSlug }),
      });
      expect(shopMeta.robots).toEqual({ index: true, follow: true });
      expect(shopMeta.alternates?.canonical).toMatch(
        new RegExp(`/shops/${verifiedShopSlug}$`)
      );

      const shopPage = await ShopPage({
        params: Promise.resolve({ slug: verifiedShopSlug }),
      });
      const storeLd = collectJsonLdNodes(shopPage).find((n) => n.id === "jsonld-shop")
        ?.data as Record<string, unknown>;
      expect(storeLd["@type"]).toBe("JewelryStore");
      expect(storeLd.address).toMatchObject({
        addressLocality: "Nagpur",
        addressRegion: "Maharashtra",
        postalCode: "440012",
      });
      expect(storeLd.geo).toMatchObject({
        latitude: 21.1432,
        longitude: 79.0806,
      });
      expect(storeLd.openingHoursSpecification).toHaveLength(1);
      expect(storeLd.aggregateRating).toBeUndefined();
      expect(JSON.stringify(storeLd)).not.toContain("gstin");
      expect(JSON.stringify(storeLd)).not.toContain("pan");
    });

    it("triggers notFound() and noindex for unverified/pending and suspended shops", async () => {
      for (const hiddenShopSlug of [pendingShopSlug, suspendedShopSlug, `${runTag}-missing-shop`]) {
        const meta = await generateShopMetadata({
          params: Promise.resolve({ slug: hiddenShopSlug }),
        });
        expect(meta.robots).toMatchObject({ index: false });

        await expect(
          ShopPage({ params: Promise.resolve({ slug: hiddenShopSlug }) })
        ).rejects.toThrow("NEXT_NOT_FOUND");
      }
    });
  });

  describe("5. Private Portal Noindex Layouts & KYC API X-Robots-Tag Headers", () => {
    it("enforces noindex metadata across /admin, /seller, /customer, /account, and /compare", () => {
      expect(adminMetadata.robots).toMatchObject({ index: false, follow: false });
      expect(sellerMetadata.robots).toMatchObject({ index: false, follow: false });
      expect(customerMetadata.robots).toMatchObject({ index: false, follow: false });
      expect(accountMetadata.robots).toMatchObject({ index: false, follow: false });
      expect(compareMetadata.robots).toMatchObject({ index: false, follow: true });
    });

    it("returns X-Robots-Tag: noindex, nofollow on private /api/kyc responses", async () => {
      const kycRes = await kycGetRoute(new NextRequest("http://localhost:3000/api/kyc/bad/path"), {
        params: Promise.resolve({ path: ["bad", "path"] }),
      });
      expect(kycRes.status).toBe(400);
      expect(kycRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");

      const validFormatUnauth = await kycGetRoute(
        new NextRequest(
          `http://localhost:3000/api/kyc/shops/${verifiedShopId}/kyc/sample-doc.pdf`
        ),
        {
          params: Promise.resolve({
            path: ["shops", verifiedShopId, "kyc", "sample-doc.pdf"],
          }),
        }
      );
      expect(validFormatUnauth.status).toBe(401);
      expect(validFormatUnauth.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    });
  });
});
