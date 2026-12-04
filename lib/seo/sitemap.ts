import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { getCatalogueInventoryPolicy } from "@/lib/inventory/policy";
import {
  buildCanonicalUrl,
  buildCategoryCanonicalPath,
  buildLegalCanonicalPath,
  buildProductCanonicalPath,
  buildShopCanonicalPath,
} from "./canonical";
import { getSiteUrl } from "./config";

const STATIC_PUBLIC_LEGAL_SLUGS = [
  "about",
  "policies",
  "terms",
  "privacy",
  "grievance",
] as const;

const STATIC_PUBLIC_GUIDE_PATHS = [
  "/help",
  "/faqs",
  "/guides/fulfilment",
  "/guides/seller-verification",
  "/guides/jewellery-care",
  "/guides/ring-size",
] as const;

const CURATED_COLLECTION_HUB_SLUGS = [
  "daily-wear",
  "wedding",
  "festive",
  "modern-minimal",
  "traditional",
  "gifting",
  "under-50k",
  "new-arrivals",
] as const;

type SitemapDbClient = Pick<
  typeof db,
  "category" | "shop" | "product" | "platformSetting"
>;

/**
 * Generates the indexable public XML sitemap dataset dynamically from PostgreSQL.
 *
 * Includes strictly:
 * - Homepage (`/`)
 * - Public legal & informational pages (`/legal/*`)
 * - Active taxonomy categories/subcategories/product types (excluding any node with an inactive ancestor)
 * - Non-empty curated collection routes (`/category/all`, `/category/gold`, `/category/diamonds`, `/category/bridal`)
 * - Active public products belonging to verified active showrooms (excluding draft/pending_review/rejected/inactive/archived, and honoring out-of-stock policy)
 * - Verified active showrooms (`/shops/[slug]`)
 *
 * Excludes auth, admin, seller, customer, compare, query-parameterized, and duplicate URLs.
 */
export async function buildSitemapEntries(
  prismaClient: SitemapDbClient = db,
  siteUrl: string = getSiteUrl()
): Promise<MetadataRoute.Sitemap> {
  const policy = await getCatalogueInventoryPolicy(prismaClient as typeof db);

  const [categories, shops, products] = await Promise.all([
    prismaClient.category.findMany({
      where: { isActive: true },
      select: {
        id: true,
        slug: true,
        parentId: true,
        updatedAt: true,
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prismaClient.shop.findMany({
      where: {
        sellingStatus: "active",
        verificationStatus: "verified",
      },
      select: {
        slug: true,
        updatedAt: true,
      },
      orderBy: { updatedAt: "desc" },
    }),
    prismaClient.product.findMany({
      where: {
        status: "active",
        shop: {
          sellingStatus: "active",
          verificationStatus: "verified",
        },
        ...(!policy.allowPublicDisplayWhenOutOfStock
          ? { availabilityStatus: { not: "out_of_stock" } }
          : {}),
      },
      select: {
        id: true,
        slug: true,
        title: true,
        description: true,
        categoryId: true,
        updatedAt: true,
        category: {
          select: { slug: true },
        },
        attributeValues: {
          where: {
            attribute: {
              isPublic: true,
              isActive: true,
              code: { in: ["metal_type", "stone_type", "occasion"] },
            },
          },
          select: {
            valueText: true,
            attribute: { select: { code: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  const activeCategoryMap = new Map(categories.map((c) => [c.id, c]));

  // Verify entire ancestor chain is active so child nodes under disabled parents stay excluded
  function hasActiveAncestorChain(categoryId: string): boolean {
    const visited = new Set<string>();
    let currentId: string | null = categoryId;
    while (currentId) {
      if (visited.has(currentId)) return false;
      visited.add(currentId);
      const node = activeCategoryMap.get(currentId);
      if (!node) return false;
      currentId = node.parentId;
    }
    return true;
  }

  const latestProductDate = products[0]?.updatedAt;
  const latestShopDate = shops[0]?.updatedAt;
  const latestCatalogDate =
    latestProductDate && latestShopDate
      ? latestProductDate > latestShopDate
        ? latestProductDate
        : latestShopDate
      : latestProductDate ?? latestShopDate;

  const entryMap = new Map<string, MetadataRoute.Sitemap[number]>();

  const upsertEntry = (
    url: string,
    opts: {
      lastModified?: Date;
      changeFrequency?: MetadataRoute.Sitemap[number]["changeFrequency"];
      priority?: number;
    }
  ) => {
    const existing = entryMap.get(url);
    if (!existing) {
      entryMap.set(url, {
        url,
        ...(opts.lastModified ? { lastModified: opts.lastModified } : {}),
        ...(opts.changeFrequency ? { changeFrequency: opts.changeFrequency } : {}),
        ...(opts.priority !== undefined ? { priority: opts.priority } : {}),
      });
      return;
    }

    if (
      opts.lastModified &&
      (!existing.lastModified ||
        new Date(existing.lastModified) < opts.lastModified)
    ) {
      existing.lastModified = opts.lastModified;
    }
  };

  // 1. Homepage
  upsertEntry(buildCanonicalUrl("/", siteUrl), {
    ...(latestCatalogDate ? { lastModified: latestCatalogDate } : {}),
    changeFrequency: "daily",
    priority: 1.0,
  });

  // 2. Public Legal & Informational Pages
  for (const legalSlug of STATIC_PUBLIC_LEGAL_SLUGS) {
    upsertEntry(buildCanonicalUrl(buildLegalCanonicalPath(legalSlug), siteUrl), {
      changeFrequency: "monthly",
      priority: 0.4,
    });
  }

  for (const guidePath of STATIC_PUBLIC_GUIDE_PATHS) {
    upsertEntry(buildCanonicalUrl(guidePath, siteUrl), {
      changeFrequency: "monthly",
      priority: 0.5,
    });
  }

  if (shops.length > 0) {
    upsertEntry(buildCanonicalUrl("/shops", siteUrl), {
      lastModified: latestShopDate,
      changeFrequency: "daily",
      priority: 0.85,
    });
  }

  if (products.length > 0) {
    upsertEntry(buildCanonicalUrl("/collections", siteUrl), {
      lastModified: latestProductDate,
      changeFrequency: "daily",
      priority: 0.8,
    });
    for (const colSlug of CURATED_COLLECTION_HUB_SLUGS) {
      upsertEntry(buildCanonicalUrl(`/collections/${colSlug}`, siteUrl), {
        lastModified: latestProductDate,
        changeFrequency: "daily",
        priority: 0.78,
      });
    }
  }

  // 3. Curated Public Collection Routes (include only when non-empty to prevent thin/empty hubs)
  if (products.length > 0) {
    upsertEntry(buildCanonicalUrl(buildCategoryCanonicalPath("all"), siteUrl), {
      lastModified: latestProductDate,
      changeFrequency: "daily",
      priority: 0.85,
    });

    const hasGold = products.some((p) => {
      const attrs = p.attributeValues
        .filter((a) => a.attribute.code === "metal_type")
        .map((a) => a.valueText ?? "")
        .join(" ");
      return /22k|gold/i.test(`${p.title} ${p.description || ""} ${attrs}`);
    });
    if (hasGold) {
      upsertEntry(buildCanonicalUrl(buildCategoryCanonicalPath("gold"), siteUrl), {
        lastModified: latestProductDate,
        changeFrequency: "daily",
        priority: 0.85,
      });
    }

    const hasDiamonds = products.some((p) => {
      const attrs = p.attributeValues
        .filter((a) => a.attribute.code === "stone_type")
        .map((a) => a.valueText ?? "")
        .join(" ");
      const catSlug = p.category?.slug?.toLowerCase() ?? "";
      return (
        catSlug.includes("diamond") ||
        /diamond|solitaire|polki/i.test(`${p.title} ${p.description || ""} ${attrs}`)
      );
    });
    if (hasDiamonds) {
      upsertEntry(buildCanonicalUrl(buildCategoryCanonicalPath("diamonds"), siteUrl), {
        lastModified: latestProductDate,
        changeFrequency: "daily",
        priority: 0.85,
      });
    }

    const hasBridal = products.some((p) => {
      const attrs = p.attributeValues
        .filter((a) => a.attribute.code === "occasion")
        .map((a) => a.valueText ?? "")
        .join(" ");
      const catSlug = p.category?.slug?.toLowerCase() ?? "";
      return (
        ["bridal-sets", "jewellery-sets", "necklaces"].includes(catSlug) ||
        /bridal/i.test(`${p.title} ${p.description || ""} ${attrs}`)
      );
    });
    if (hasBridal) {
      upsertEntry(buildCanonicalUrl(buildCategoryCanonicalPath("bridal"), siteUrl), {
        lastModified: latestProductDate,
        changeFrequency: "daily",
        priority: 0.85,
      });
    }
  }

  // 4. Active Taxonomy Categories & Subcategories (with active ancestor chain)
  for (const category of categories) {
    if (!hasActiveAncestorChain(category.id)) {
      continue;
    }
    const catUrl = buildCanonicalUrl(
      buildCategoryCanonicalPath(category.slug),
      siteUrl
    );
    upsertEntry(catUrl, {
      lastModified: category.updatedAt,
      changeFrequency: "daily",
      priority: 0.8,
    });
  }

  // 5. Verified Active Jeweller Storefronts
  for (const shop of shops) {
    const shopUrl = buildCanonicalUrl(buildShopCanonicalPath(shop.slug), siteUrl);
    upsertEntry(shopUrl, {
      lastModified: shop.updatedAt,
      changeFrequency: "daily",
      priority: 0.85,
    });
  }

  // 6. Active Public Products in Verified Active Showrooms
  for (const product of products) {
    const productUrl = buildCanonicalUrl(
      buildProductCanonicalPath({ id: product.id, slug: product.slug }),
      siteUrl
    );
    upsertEntry(productUrl, {
      lastModified: product.updatedAt,
      changeFrequency: "weekly",
      priority: 0.75,
    });
  }

  return Array.from(entryMap.values()).slice(0, 45000);
}

