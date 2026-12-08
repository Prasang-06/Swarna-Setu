"use server";

import "server-only";
import { db } from "@/lib/db";
import { assertAuthenticatedUser } from "@/lib/auth/action-auth";
import { getCurrentSession, hasActiveAccount } from "@/lib/auth/session";
import { AppError, NotFoundError, ValidationError } from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { getCatalogueInventoryPolicy } from "@/lib/inventory/policy";
import { normalizeOperatingHoursForDisplay } from "@/lib/shops/profile-schemas";
import { sanitizePublicMediaUrl } from "@/lib/media/url";
import {
  CATEGORY_PRESENTATION_METADATA,
  DEFAULT_CATEGORY_HERO_IMAGE,
} from "@/lib/seo/curated-collections";
import {
  loadPublicTaxonomyTreeWithCounts,
  loadTaxonomyCatalog,
  resolveEffectiveAttributesForNode,
} from "@/lib/taxonomy/server";
import type { TaxonomyNodeDTO } from "@/lib/taxonomy/types";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import { getPublicCurrentGoldRatesAction } from "./pricing";
import type { SerializedShop } from "./shops";
import type { SerializedProduct } from "./catalogue";
import {
  buildDynamicCompareMatrix,
  computeDiscoverySimilarityScore,
  selectComplementaryProducts,
  selectMoreFromShop,
  selectSimilarProducts,
} from "@/lib/discovery/recommendations";
import {
  compareIdsInputSchema,
  discoveryQueryValidationSchema,
  MAX_COMPARE_PRODUCTS,
  MAX_RECENTLY_VIEWED_ITEMS,
  normalizeSearchQuery,
  normalizeSortOption,
  parseDiscoverySearchParams,
  productIdInputSchema,
  wishlistBatchIdsSchema,
} from "@/lib/discovery/schemas";
import {
  buildPublicProductInclude,
  escapeSqlLikePattern,
  executePublicCatalogueQuery,
  findRankedSearchMatchIds,
  loadPublicProductsByIds,
  resolveActiveHierarchyCategories,
  serializePublicProduct,
  type PublicProductRow,
} from "@/lib/discovery/server";
import {
  buildHomepageMerchandisingSlices,
  loadHomepageSectionConfig,
} from "@/lib/discovery/merchandising-config";
import type {
  CompareMatrixResult,
  DiscoveryFilterState,
  DiscoverySearchResult,
  DiscoverySearchSuggestionResult,
  HomepageDiscoveryPayload,
  PopularCollectionTile,
  ProductRecommendationsResult,
  RecentlyViewedResult,
  WishlistSyncResult,
} from "@/lib/discovery/types";

const MAX_DB_RECENTLY_VIEWED_ROWS = 25;

function toDiscoveryState(
  rawInput: Partial<DiscoveryFilterState> | Record<string, unknown> = {}
): DiscoveryFilterState {
  // Distinguish structured DiscoveryFilterState from flat URL searchParams
  const hasUrlParamKeys =
    "q" in rawInput ||
    "cat" in rawInput ||
    "sub" in rawInput ||
    "minPrice" in rawInput ||
    "maxPrice" in rawInput ||
    Object.keys(rawInput).some((k) => k.startsWith("attr_"));

  if (
    hasUrlParamKeys &&
    typeof rawInput.minPrice !== "number" &&
    typeof rawInput.maxPrice !== "number" &&
    !("attributeFilters" in rawInput)
  ) {
    return parseDiscoverySearchParams(
      rawInput as Record<string, string | string[] | undefined>
    );
  }

  const candidate = rawInput as Partial<DiscoveryFilterState>;
  const search = normalizeSearchQuery(candidate.search);
  const sort = normalizeSortOption(candidate.sort, Boolean(search));

  const parsed = discoveryQueryValidationSchema.safeParse({
    search,
    categorySlug: candidate.categorySlug?.trim() || undefined,
    subcategorySlug: candidate.subcategorySlug?.trim() || undefined,
    productTypeSlug: candidate.productTypeSlug?.trim() || undefined,
    shopId: candidate.shopId?.trim() || undefined,
    purity: candidate.purity?.trim() || undefined,
    metalType: candidate.metalType?.trim() || undefined,
    metalColour: candidate.metalColour?.trim() || undefined,
    stoneType: candidate.stoneType?.trim() || undefined,
    designStyle: candidate.designStyle?.trim() || undefined,
    occasion: candidate.occasion?.trim() || undefined,
    availabilityStatus: candidate.availabilityStatus,
    minPrice: candidate.minPrice ?? null,
    maxPrice: candidate.maxPrice ?? null,
    sort,
    page: candidate.page ?? 1,
    limit: candidate.limit ?? 24,
  });

  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message || "Invalid discovery filter parameters.",
      parsed.error.issues.map((issue) => ({
        field: issue.path.join(".") || "filters",
        code: "INVALID_FIELD",
        message: issue.message,
      }))
    );
  }

  return {
    ...parsed.data,
    attributeFilters: candidate.attributeFilters ?? {},
    sort,
  };
}

/**
 * Public discovery: Server-side search, multi-facet filter, sort & pagination query engine.
 */
export async function searchPublicCatalogueAction(
  rawInput: Partial<DiscoveryFilterState> | Record<string, unknown> = {}
): Promise<ActionResponse<DiscoverySearchResult>> {
  try {
    const state = toDiscoveryState(rawInput);
    const result = await executePublicCatalogueQuery(db, state);
    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Public discovery: Fast server-backed instant search suggestions for Products,
 * Verified Showrooms, and Active Categories using safe literal SQL pattern matching.
 */
export async function getSearchSuggestionsAction(
  rawQuery: string
): Promise<ActionResponse<DiscoverySearchSuggestionResult>> {
  try {
    const query = normalizeSearchQuery(rawQuery);
    if (!query || query.length < 1) {
      return successResponse({
        products: [],
        shops: [],
        categories: [],
        totalMatchingProducts: 0,
      });
    }

    const [policy, taxonomyCounts, taxonomyCtx] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadPublicTaxonomyTreeWithCounts(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: false,
      }),
    ]);

    const { activeChainIds } = resolveActiveHierarchyCategories(taxonomyCtx);
    const lowerQ = query.toLowerCase();

    const matchingCategories = taxonomyCounts.flatWithCounts
      .filter(
        (node) =>
          (node.productCount ?? 0) > 0 &&
          (node.name.toLowerCase().includes(lowerQ) ||
            node.slug.toLowerCase().includes(lowerQ))
      )
      .slice(0, 4);

    const likePattern = `%${escapeSqlLikePattern(query)}%`;
    const oosShopProdFilter = policy.allowPublicDisplayWhenOutOfStock
      ? ""
      : "AND p.availability_status <> 'out_of_stock'";

    const matchedShopRows = await db.$queryRawUnsafe<
      Array<{
        id: string;
        slug: string;
        display_name: string;
        description: string | null;
        logo_url: string | null;
        banner_url: string | null;
        locality: string | null;
        verification_status: string;
        selling_status: string;
        product_count: number;
      }>
    >(
      `
        SELECT
          s.id,
          s.slug,
          s.display_name,
          s.description,
          s.logo_url,
          s.banner_url,
          s.locality,
          s.verification_status,
          s.selling_status,
          COUNT(p.id)::int AS product_count
        FROM public.shops s
        LEFT JOIN public.products p
          ON p.shop_id = s.id
         AND p.status = 'active'
         AND (p.category_id IS NULL OR p.category_id = ANY($2::uuid[]))
         ${oosShopProdFilter}
        WHERE s.selling_status = 'active'
          AND s.verification_status = 'verified'
          AND (
            s.display_name ILIKE $1 ESCAPE '\\'
            OR COALESCE(s.locality, '') ILIKE $1 ESCAPE '\\'
          )
        GROUP BY s.id
        ORDER BY product_count DESC, s.display_name ASC
        LIMIT 3
      `,
      likePattern,
      activeChainIds
    );

    const shops: SerializedShop[] = matchedShopRows.map((row) => ({
      id: row.id,
      slug: row.slug,
      displayName: row.display_name,
      description: row.description,
      logoUrl: sanitizePublicMediaUrl(row.logo_url),
      bannerUrl: sanitizePublicMediaUrl(row.banner_url),
      contactEmail: null,
      contactPhone: null,
      address: null,
      locality: row.locality,
      website: null,
      verificationStatus: row.verification_status,
      sellingStatus: row.selling_status,
      productCount: Number(row.product_count) || 0,
    }));

    const hits = await findRankedSearchMatchIds(db, query, policy, {
      activeCategoryIds: activeChainIds,
      limit: 500,
    });

    const topProductIds = hits.slice(0, 5).map((h) => h.id);
    const { products } =
      topProductIds.length > 0
        ? await loadPublicProductsByIds(db, topProductIds)
        : { products: [] };

    return successResponse({
      products,
      shops,
      categories: matchingCategories,
      totalMatchingProducts: hits.length,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Public discovery: Loads verified active products strictly by UUID list
 * (without full-catalogue 50/60 cap), identifying any unavailable IDs.
 */
export async function getPublicProductsByIdsAction(
  rawIds: string[]
): Promise<ActionResponse<{ products: SerializedProduct[]; unavailableIds: string[] }>> {
  try {
    const parsed = wishlistBatchIdsSchema.safeParse(rawIds);
    const ids = parsed.success ? parsed.data : [];
    const { products, unavailableIds } = await loadPublicProductsByIds(db, ids);
    return successResponse({ products, unavailableIds });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Public discovery: Builds an adaptive side-by-side comparison matrix for up to 4
 * eligible products, cleanly separating `not_applicable` specs from `not_specified`.
 */
export async function getPublicCompareProductsAction(
  rawIds: string[]
): Promise<ActionResponse<CompareMatrixResult>> {
  try {
    const parsed = compareIdsInputSchema.safeParse(rawIds);
    const ids = parsed.success ? parsed.data.slice(0, MAX_COMPARE_PRODUCTS) : [];

    if (ids.length === 0) {
      return successResponse(buildDynamicCompareMatrix([], { requestedCount: 0 }));
    }

    const { products, taxonomyCtx } = await loadPublicProductsByIds(db, ids);
    const { activeNodeMap } = resolveActiveHierarchyCategories(taxonomyCtx);

    const effectiveAttrCodesByProductId: Record<string, string[]> = {};
    for (const p of products) {
      if (p.categoryId && activeNodeMap.has(p.categoryId)) {
        const effective = resolveEffectiveAttributesForNode(
          p.categoryId,
          activeNodeMap,
          taxonomyCtx.bindings,
          taxonomyCtx.defMap,
          { includeInactiveDefinitions: false }
        );
        effectiveAttrCodesByProductId[p.id] = effective
          .filter((ea) => ea.attribute.isActive && ea.attribute.isPublic)
          .map((ea) => ea.attribute.code);
      } else {
        effectiveAttrCodesByProductId[p.id] = (p.typedAttributes ?? [])
          .filter((a) => a.isActiveDefinition && a.isCompatibleWithCategory)
          .map((a) => a.code);
      }
    }

    return successResponse(
      buildDynamicCompareMatrix(products, {
        requestedCount: ids.length,
        effectiveAttrCodesByProductId,
      })
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Public discovery: DB-backed jewellery recommendations (`similarProducts`,
 * `moreFromShop`, `complementaryProducts`), strictly respecting visibility,
 * shop verification, active taxonomy chains, and stock policies.
 */
export async function getProductRecommendationsAction(options: {
  productId?: string;
  recentProductIds?: string[];
  limit?: number;
}): Promise<ActionResponse<ProductRecommendationsResult>> {
  try {
    const recLimit = Math.min(8, Math.max(1, options.limit ?? 4));
    const [policy, taxonomyCtx] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
    ]);

    const { activeChainIds } = resolveActiveHierarchyCategories(taxonomyCtx);
    const include = buildPublicProductInclude(false);
    const visibilityWhere = {
      status: "active",
      shop: {
        sellingStatus: "active",
        verificationStatus: "verified",
      },
      OR: [{ categoryId: null }, { categoryId: { in: activeChainIds } }],
      ...(!policy.allowPublicDisplayWhenOutOfStock
        ? { availabilityStatus: { not: "out_of_stock" } }
        : {}),
    };

    if (options.productId) {
      const anchorRes = await loadPublicProductsByIds(db, [options.productId]);
      const anchor = anchorRes.products[0];
      if (!anchor) {
        throw new NotFoundError("Active jewellery item");
      }

      const [sameShopRows, marketplaceRows] = await Promise.all([
        db.product.findMany({
          where: {
            ...visibilityWhere,
            shopId: anchor.shopId,
            id: { not: anchor.id },
          },
          orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
          take: 24,
          include,
        }),
        db.product.findMany({
          where: {
            ...visibilityWhere,
            id: { not: anchor.id },
          },
          orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
          take: 60,
          include,
        }),
      ]);

      const seen = new Set<string>();
      const candidatePool: SerializedProduct[] = [];
      for (const row of [...sameShopRows, ...marketplaceRows]) {
        if (seen.has(row.id) || row.id === anchor.id) continue;
        seen.add(row.id);
        candidatePool.push(serializePublicProduct(row as PublicProductRow, taxonomyCtx));
      }

      const similarProducts = selectSimilarProducts(anchor, candidatePool, {
        limit: recLimit,
        allowOutOfStock: policy.allowPublicDisplayWhenOutOfStock,
      });

      const moreFromShop = selectMoreFromShop(anchor, candidatePool, {
        limit: recLimit,
        allowOutOfStock: policy.allowPublicDisplayWhenOutOfStock,
      });

      const complementaryProducts = selectComplementaryProducts(anchor, candidatePool, {
        limit: recLimit,
        excludeIds: similarProducts.map((p) => p.id),
        allowOutOfStock: policy.allowPublicDisplayWhenOutOfStock,
      });

      return successResponse({
        similarProducts,
        moreFromShop,
        complementaryProducts,
      });
    }

    const recentIds = wishlistBatchIdsSchema.parse(options.recentProductIds ?? []).slice(0, 8);
    if (recentIds.length === 0) {
      return successResponse({
        similarProducts: [],
        moreFromShop: [],
        complementaryProducts: [],
      });
    }

    const { products: seeds } = await loadPublicProductsByIds(db, recentIds);
    if (seeds.length === 0) {
      return successResponse({
        similarProducts: [],
        moreFromShop: [],
        complementaryProducts: [],
      });
    }

    const poolRows = await db.product.findMany({
      where: {
        ...visibilityWhere,
        id: { notIn: seeds.map((s) => s.id) },
      },
      orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: 60,
      include,
    });

    const pool = poolRows.map((row) =>
      serializePublicProduct(row as PublicProductRow, taxonomyCtx)
    );

    const scored = pool
      .map((candidate) => {
        const bestScore = seeds.reduce((maxScore, seed) => {
          const s = computeDiscoverySimilarityScore(seed, candidate);
          return s > maxScore ? s : maxScore;
        }, 0);
        return { candidate, score: bestScore };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, recLimit)
      .map((item) => item.candidate);

    return successResponse({
      similarProducts: scored,
      moreFromShop: [],
      complementaryProducts: [],
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Public discovery: Loads a verified active showroom's full public metadata, active
 * branches, operating hours, FULL-CATALOGUE root category breakdown (never capped at 50),
 * and server-paginated/filtered storefront listings.
 */
export async function getPublicShopCatalogueAction(
  shopSlug: string,
  rawFilters: Partial<DiscoveryFilterState> = {}
): Promise<
  ActionResponse<{
    shop: SerializedShop;
    catalogue: DiscoverySearchResult;
    categoryBreakdown: Array<{
      id: string;
      name: string;
      slug: string;
      count: number;
    }>;
  }>
> {
  try {
    const cleanSlug = decodeURIComponent(shopSlug || "").trim();
    if (!cleanSlug) {
      throw new NotFoundError("Showroom");
    }

    const [policy, taxonomyCtx, shopRow] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: false,
      }),
      db.shop.findUnique({
        where: { slug: cleanSlug },
        include: {
          operatingHours: {
            orderBy: { dayOrder: "asc" },
          },
          branches: {
            where: { status: "active" },
            orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
            select: {
              id: true,
              name: true,
              address: true,
              locality: true,
              city: true,
              state: true,
              pincode: true,
              latitude: true,
              longitude: true,
              contactPhone: true,
              isPrimary: true,
            },
          },
        },
      }),
    ]);

    if (
      !shopRow ||
      shopRow.sellingStatus !== "active" ||
      shopRow.verificationStatus !== "verified"
    ) {
      throw new NotFoundError("Showroom");
    }

    const { activeChainIds, activeNodeMap } = resolveActiveHierarchyCategories(taxonomyCtx);

    const [groupedCounts, totalActiveCount, catalogue] = await Promise.all([
      db.product.groupBy({
        by: ["categoryId"],
        where: {
          shopId: shopRow.id,
          status: "active",
          categoryId: { in: activeChainIds },
          ...(!policy.allowPublicDisplayWhenOutOfStock
            ? { availabilityStatus: { not: "out_of_stock" } }
            : {}),
        },
        _count: { _all: true },
      }),
      db.product.count({
        where: {
          shopId: shopRow.id,
          status: "active",
          OR: [{ categoryId: null }, { categoryId: { in: activeChainIds } }],
          ...(!policy.allowPublicDisplayWhenOutOfStock
            ? { availabilityStatus: { not: "out_of_stock" } }
            : {}),
        },
      }),
      executePublicCatalogueQuery(db, {
        ...rawFilters,
        shopId: shopRow.id,
        limit: rawFilters.limit ?? 18,
      }),
    ]);

    // Aggregate shop product counts strictly up to active root category level
    const rootCountMap = new Map<string, { node: TaxonomyNodeDTO; count: number }>();
    for (const row of groupedCounts) {
      if (!row.categoryId) continue;
      let cursor = activeNodeMap.get(row.categoryId);
      while (cursor && cursor.parentId) {
        const parent = activeNodeMap.get(cursor.parentId);
        if (!parent) break;
        cursor = parent;
      }
      if (!cursor) continue;
      const existing = rootCountMap.get(cursor.id);
      if (existing) {
        existing.count += row._count._all;
      } else {
        rootCountMap.set(cursor.id, { node: cursor, count: row._count._all });
      }
    }

    const categoryBreakdown = Array.from(rootCountMap.values())
      .map((entry) => ({
        id: entry.node.id,
        name: entry.node.name,
        slug: entry.node.slug,
        count: entry.count,
      }))
      .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.name.localeCompare(b.name)));

    const shop: SerializedShop = {
      id: shopRow.id,
      slug: shopRow.slug,
      displayName: shopRow.displayName,
      description: shopRow.description,
      logoUrl: sanitizePublicMediaUrl(shopRow.logoUrl),
      bannerUrl: sanitizePublicMediaUrl(shopRow.bannerUrl),
      contactEmail: shopRow.contactEmail,
      contactPhone: shopRow.contactPhone,
      address: shopRow.address,
      locality: shopRow.locality,
      website: shopRow.website,
      verificationStatus: shopRow.verificationStatus,
      sellingStatus: shopRow.sellingStatus,
      updatedAt: shopRow.updatedAt.toISOString(),
      operatingHours: normalizeOperatingHoursForDisplay(shopRow.operatingHours),
      productCount: totalActiveCount,
      activeBranchCount: shopRow.branches.length,
      branches: shopRow.branches.map((b) => ({
        id: b.id,
        name: b.name,
        address: b.address,
        locality: b.locality,
        city: b.city,
        state: b.state,
        pincode: b.pincode,
        latitude: b.latitude !== null ? Number(b.latitude) : null,
        longitude: b.longitude !== null ? Number(b.longitude) : null,
        contactPhone: b.contactPhone,
        isPrimary: b.isPrimary,
      })),
    };

    return successResponse({
      shop,
      catalogue,
      categoryBreakdown,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Public discovery: Database-backed homepage merchandising & discovery payload.
 */
export async function getPublicAnnouncementConfigAction(): Promise<
  ActionResponse<{
    enabled: boolean;
    items: Array<{ text: string; href?: string }>;
  }>
> {
  try {
    const config = await loadHomepageSectionConfig(db);
    return successResponse({
      enabled: config.announcementEnabled !== false,
      items: config.announcementItems ?? [],
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function getHomepageDiscoveryDataAction(
  rawGuestRecentIds: string[] = []
): Promise<ActionResponse<HomepageDiscoveryPayload>> {
  try {
    const [
      policy,
      taxonomyCounts,
      taxonomyCtx,
      goldRatesRes,
      session,
      merchandisingConfig,
    ] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      loadPublicTaxonomyTreeWithCounts(db),
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
      getPublicCurrentGoldRatesAction(),
      getCurrentSession(),
      loadHomepageSectionConfig(db),
    ]);

    const { activeChainIds } = resolveActiveHierarchyCategories(taxonomyCtx);
    const oosWhere = !policy.allowPublicDisplayWhenOutOfStock
      ? { availabilityStatus: { not: "out_of_stock" } }
      : {};

    const productWhere = {
      status: "active",
      shop: {
        sellingStatus: "active",
        verificationStatus: "verified",
      },
      OR: [{ categoryId: null }, { categoryId: { in: activeChainIds } }],
      ...oosWhere,
    };

    let seedRecentIds: string[] = [];
    if (session && hasActiveAccount(session)) {
      const dbRecent = await db.customerRecentlyViewed.findMany({
        where: { userId: session.user.id },
        orderBy: { viewedAt: "desc" },
        take: 6,
        select: { productId: true },
      });
      seedRecentIds = dbRecent.map((r) => r.productId);
    } else {
      seedRecentIds = wishlistBatchIdsSchema
        .parse(rawGuestRecentIds)
        .slice(0, 6);
    }

    const [shopRows, recentRows, totalActiveProducts] = await Promise.all([
      db.shop.findMany({
        where: {
          sellingStatus: "active",
          verificationStatus: "verified",
        },
        orderBy: { displayName: "asc" },
        include: {
          branches: {
            where: { status: "active" },
            select: { id: true },
          },
          _count: {
            select: {
              products: {
                where: {
                  status: "active",
                  OR: [{ categoryId: null }, { categoryId: { in: activeChainIds } }],
                  ...oosWhere,
                },
              },
            },
          },
        },
      }),
      db.product.findMany({
        where: productWhere,
        orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        take: 48,
        include: buildPublicProductInclude(false),
      }),
      db.product.count({ where: productWhere }),
    ]);

    const shops: SerializedShop[] = shopRows
      .map((s) => ({
        id: s.id,
        slug: s.slug,
        displayName: s.displayName,
        description: s.description,
        logoUrl: sanitizePublicMediaUrl(s.logoUrl),
        bannerUrl: sanitizePublicMediaUrl(s.bannerUrl),
        contactEmail: s.contactEmail,
        contactPhone: s.contactPhone,
        address: s.address,
        locality: s.locality,
        website: s.website,
        verificationStatus: s.verificationStatus,
        sellingStatus: s.sellingStatus,
        productCount: s._count.products,
        activeBranchCount: s.branches.length,
      }))
      .sort((a, b) => (b.productCount ?? 0) - (a.productCount ?? 0));

    const allSerializedRecent = recentRows.map((row) =>
      serializePublicProduct(row as PublicProductRow, taxonomyCtx)
    );

    const recentProducts = allSerializedRecent.slice(0, 8);

    // Featured showcase prioritizes verified items with imagery and diverse showrooms
    const withImages = allSerializedRecent.filter((p) => (p.images?.length ?? 0) > 0);
    const withoutImages = allSerializedRecent.filter((p) => (p.images?.length ?? 0) === 0);
    const featuredProducts = [...withImages, ...withoutImages].slice(0, 12);

    // Personalized or curated diverse recommendations strictly from eligible items
    let recommendedProducts: SerializedProduct[] = [];
    if (seedRecentIds.length > 0) {
      const { products: seeds } = await loadPublicProductsByIds(db, seedRecentIds);
      if (seeds.length > 0) {
        const seedIdSet = new Set(seeds.map((s) => s.id));
        const recPool = allSerializedRecent.filter((p) => !seedIdSet.has(p.id));
        recommendedProducts = recPool
          .map((candidate) => ({
            candidate,
            score: seeds.reduce(
              (best, seed) => Math.max(best, computeDiscoverySimilarityScore(seed, candidate)),
              0
            ),
          }))
          .filter((entry) => entry.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 4)
          .map((entry) => entry.candidate);
      }
    }

    if (recommendedProducts.length === 0) {
      const seenCats = new Set<string>();
      const diverse: SerializedProduct[] = [];
      for (const item of featuredProducts) {
        const catKey = item.taxonomy?.category?.slug || item.category?.slug || item.id;
        if (!seenCats.has(catKey)) {
          seenCats.add(catKey);
          diverse.push(item);
        }
        if (diverse.length >= 4) break;
      }
      if (diverse.length < 4) {
        for (const item of featuredProducts) {
          if (!diverse.some((d) => d.id === item.id)) {
            diverse.push(item);
          }
          if (diverse.length >= 4) break;
        }
      }
      recommendedProducts = diverse;
    }

    const CATEGORY_PRIORITY = [
      "earrings",
      "rings",
      "necklaces",
      "pendants",
      "bangles",
      "bracelets",
      "chains",
      "mangalsutras",
      "nose-jewellery",
      "anklets",
      "bridal-sets",
      "silver-jewellery",
    ];

    // Active root categories with rolled-up hierarchical DB counts
    const rootNodes = taxonomyCounts.tree.roots
      .filter((c) => c.isActive)
      .map((c) => {
        const meta = CATEGORY_PRESENTATION_METADATA[c.slug.toLowerCase()];
        const fallbackImg = meta?.heroImg || DEFAULT_CATEGORY_HERO_IMAGE;
        return {
          ...c,
          imageUrl: sanitizePublicMediaUrl(c.imageUrl, fallbackImg) || fallbackImg,
        };
      })
      .sort((a, b) => {
        const aPrio = CATEGORY_PRIORITY.indexOf(a.slug.toLowerCase());
        const bPrio = CATEGORY_PRIORITY.indexOf(b.slug.toLowerCase());
        const aRank = aPrio === -1 ? 99 : aPrio;
        const bRank = bPrio === -1 ? 99 : bPrio;
        if (aRank !== bRank) return aRank - bRank;
        return (b.productCount ?? 0) - (a.productCount ?? 0);
      });

    // Build DB-backed Popular Collections from active categories + curated collections
    const popularCollections: PopularCollectionTile[] = rootNodes
      .filter((c) => (c.productCount ?? 0) > 0)
      .slice(0, 4)
      .map((c) => {
        const meta = CATEGORY_PRESENTATION_METADATA[c.slug.toLowerCase()];
        const fallbackImg = meta?.heroImg || DEFAULT_CATEGORY_HERO_IMAGE;
        return {
          slug: c.slug,
          title: c.name,
          subtitle: meta?.subtitle || c.description || "Verified atelier creations",
          href: `/category/${c.slug}`,
          imageUrl: sanitizePublicMediaUrl(c.imageUrl, fallbackImg) || fallbackImg,
          productCount: c.productCount ?? 0,
          kind: "taxonomy",
        };
      });

    const merchandisingSlices = buildHomepageMerchandisingSlices(
      allSerializedRecent,
      merchandisingConfig
    );

    return successResponse({
      shops,
      featuredCategories: rootNodes.slice(0, 12),
      popularCollections,
      featuredProducts,
      recentProducts,
      recommendedProducts,
      goldRates: goldRatesRes.success ? goldRatesRes.data : null,
      totalActiveProducts,
      totalActiveShops: shops.length,
      dailyWearProducts: merchandisingSlices.dailyWearProducts,
      weddingOccasionProducts: merchandisingSlices.weddingOccasionProducts,
      trendingProducts: merchandisingSlices.trendingProducts,
      under50kProducts: merchandisingSlices.under50kProducts,
      under999Products: merchandisingSlices.under999Products,
      bestsellerProducts: merchandisingSlices.bestsellerProducts,
      sameDayProducts: merchandisingSlices.sameDayProducts,
      goldSpotlightProducts: merchandisingSlices.goldSpotlightProducts,
      curatedCollections: merchandisingSlices.curatedCollections,
      merchandisingConfig,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Authenticated Customer: Loads persistent PostgreSQL wishlist ordered newest-saved-first,
 * supports paginated slicing while preserving full `activeIds`, and cleans up any
 * orphaned/inactive/deactivated items cleanly.
 */
export async function getMyWishlistAction(options: {
  page?: number;
  limit?: number;
} = {}): Promise<ActionResponse<WishlistSyncResult>> {
  try {
    const session = await assertAuthenticatedUser();
    const rawLimit = Number.isFinite(options.limit) ? Number(options.limit) : 50;
    const limit = Math.min(60, Math.max(1, Math.trunc(rawLimit)));
    const requestedPage = Number.isFinite(options.page) ? Math.max(1, Math.trunc(Number(options.page))) : 1;

    const rows = await db.customerWishlistItem.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      select: { productId: true },
    });

    const orderedIds = rows.map((r) => r.productId);
    if (orderedIds.length === 0) {
      return successResponse({
        items: [],
        activeIds: [],
        unavailableRemovedCount: 0,
        mergedGuestCount: 0,
        totalCount: 0,
        page: 1,
        limit,
        totalPages: 0,
      });
    }

    const { products, unavailableIds } = await loadPublicProductsByIds(db, orderedIds);

    if (unavailableIds.length > 0) {
      await db.customerWishlistItem.deleteMany({
        where: {
          userId: session.user.id,
          productId: { in: unavailableIds },
        },
      });
    }

    const totalCount = products.length;
    const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / limit);
    const page = totalPages === 0 ? 1 : Math.min(requestedPage, totalPages);
    const offset = (page - 1) * limit;
    const pagedItems = products.slice(offset, offset + limit);

    return successResponse({
      items: pagedItems,
      activeIds: products.map((p) => p.id),
      unavailableRemovedCount: unavailableIds.length,
      mergedGuestCount: 0,
      totalCount,
      page,
      limit,
      totalPages,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Authenticated Customer: Duplicate-safe toggle of a wishlist product in PostgreSQL.
 */
export async function toggleWishlistAction(
  rawProductId: string
): Promise<ActionResponse<{ isWishlisted: boolean; activeIds: string[] }>> {
  try {
    const session = await assertAuthenticatedUser();
    const parsedId = productIdInputSchema.safeParse(rawProductId);
    if (!parsedId.success) {
      throw new ValidationError("A valid jewellery product ID is required.");
    }
    const productId = parsedId.data;

    const existing = await db.customerWishlistItem.findUnique({
      where: {
        userId_productId: {
          userId: session.user.id,
          productId,
        },
      },
      select: { id: true },
    });

    let isWishlisted = false;
    if (existing) {
      await db.customerWishlistItem.deleteMany({
        where: {
          userId: session.user.id,
          productId,
        },
      });
      isWishlisted = false;
    } else {
      const { products } = await loadPublicProductsByIds(db, [productId]);
      if (products.length === 0) {
        throw new ValidationError("This jewellery piece is currently unavailable to save.");
      }
      await db.customerWishlistItem.createMany({
        data: [{ userId: session.user.id, productId }],
        skipDuplicates: true,
      });
      isWishlisted = true;
    }

    const updatedRows = await db.customerWishlistItem.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      select: { productId: true },
    });

    return successResponse({
      isWishlisted,
      activeIds: updatedRows.map((r) => r.productId),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Authenticated Customer: Explicit owner-scoped removal of one wishlist entry.
 */
export async function removeWishlistItemAction(
  rawProductId: string
): Promise<ActionResponse<{ activeIds: string[] }>> {
  try {
    const session = await assertAuthenticatedUser();
    const parsedId = productIdInputSchema.safeParse(rawProductId);
    if (!parsedId.success) {
      throw new ValidationError("A valid jewellery product ID is required.");
    }

    await db.customerWishlistItem.deleteMany({
      where: {
        userId: session.user.id,
        productId: parsedId.data,
      },
    });

    const rows = await db.customerWishlistItem.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      select: { productId: true },
    });

    return successResponse({
      activeIds: rows.map((r) => r.productId),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Authenticated Customer: Safely merges guest browser wishlist IDs into the signed-in
 * user's PostgreSQL wishlist without duplicates, while cleaning unavailable items.
 */
export async function syncGuestWishlistAction(
  rawGuestIds: string[]
): Promise<ActionResponse<WishlistSyncResult>> {
  try {
    const session = await assertAuthenticatedUser();
    const guestIds = wishlistBatchIdsSchema.parse(rawGuestIds ?? []);

    let mergedGuestCount = 0;
    if (guestIds.length > 0) {
      const { products: validGuestProducts } = await loadPublicProductsByIds(db, guestIds);
      const validGuestIds = validGuestProducts.map((p) => p.id);

      if (validGuestIds.length > 0) {
        const inserted = await db.customerWishlistItem.createMany({
          data: validGuestIds.map((productId) => ({
            userId: session.user.id,
            productId,
          })),
          skipDuplicates: true,
        });
        mergedGuestCount = inserted.count;
      }
    }

    const rows = await db.customerWishlistItem.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      select: { productId: true },
    });

    const orderedIds = rows.map((r) => r.productId);
    const { products, unavailableIds } = await loadPublicProductsByIds(db, orderedIds);

    if (unavailableIds.length > 0) {
      await db.customerWishlistItem.deleteMany({
        where: {
          userId: session.user.id,
          productId: { in: unavailableIds },
        },
      });
    }

    return successResponse({
      items: products,
      activeIds: products.map((p) => p.id),
      unavailableRemovedCount: unavailableIds.length,
      mergedGuestCount,
      totalCount: products.length,
      page: 1,
      limit: Math.max(products.length, 50),
      totalPages: products.length === 0 ? 0 : 1,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

async function pruneRecentlyViewedExcess(userId: string): Promise<void> {
  const excess = await db.customerRecentlyViewed.findMany({
    where: { userId },
    orderBy: { viewedAt: "desc" },
    skip: MAX_DB_RECENTLY_VIEWED_ROWS,
    select: { id: true },
  });
  if (excess.length > 0) {
    await db.customerRecentlyViewed.deleteMany({
      where: {
        userId,
        id: { in: excess.map((e) => e.id) },
      },
    });
  }
}

/**
 * Product View Tracking: Records an authenticated customer's product view atomically
 * in `customer_recently_viewed` (updating `viewed_at` without duplicates).
 * Returns `{ persisted: false }` cleanly for unauthenticated guests.
 */
export async function recordRecentlyViewedAction(
  rawProductId: string
): Promise<ActionResponse<{ persisted: boolean }>> {
  try {
    const parsedId = productIdInputSchema.safeParse(rawProductId);
    if (!parsedId.success) {
      return successResponse({ persisted: false });
    }

    const session = await getCurrentSession();
    if (!session || !hasActiveAccount(session)) {
      return successResponse({ persisted: false });
    }

    const { products } = await loadPublicProductsByIds(db, [parsedId.data]);
    if (products.length === 0) {
      return successResponse({ persisted: false });
    }

    await db.customerRecentlyViewed.upsert({
      where: {
        userId_productId: {
          userId: session.user.id,
          productId: parsedId.data,
        },
      },
      create: {
        userId: session.user.id,
        productId: parsedId.data,
        viewedAt: new Date(),
      },
      update: {
        viewedAt: new Date(),
      },
    });

    await pruneRecentlyViewedExcess(session.user.id);
    return successResponse({ persisted: true });
  } catch {
    return successResponse({ persisted: false });
  }
}

/**
 * Authenticated Customer: Retrieves recently viewed public products ordered newest-viewed first.
 */
export async function getMyRecentlyViewedAction(options: {
  excludeProductId?: string;
  limit?: number;
} = {}): Promise<ActionResponse<RecentlyViewedResult>> {
  try {
    const session = await assertAuthenticatedUser();
    const takeLimit = Math.min(
      MAX_RECENTLY_VIEWED_ITEMS,
      Math.max(1, options.limit ?? 12)
    );

    const rows = await db.customerRecentlyViewed.findMany({
      where: {
        userId: session.user.id,
        ...(options.excludeProductId ? { productId: { not: options.excludeProductId } } : {}),
      },
      orderBy: { viewedAt: "desc" },
      take: MAX_DB_RECENTLY_VIEWED_ROWS,
      select: { productId: true },
    });

    const orderedIds = rows.map((r) => r.productId);
    if (orderedIds.length === 0) {
      return successResponse({ items: [], totalCount: 0 });
    }

    const { products } = await loadPublicProductsByIds(db, orderedIds);
    return successResponse({
      items: products.slice(0, takeLimit),
      totalCount: products.length,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Authenticated Customer: Safely merges guest recently viewed IDs on login.
 */
export async function syncGuestRecentlyViewedAction(
  rawGuestIds: string[]
): Promise<ActionResponse<RecentlyViewedResult>> {
  try {
    const session = await assertAuthenticatedUser();
    const guestIds = wishlistBatchIdsSchema
      .parse(rawGuestIds ?? [])
      .slice(0, MAX_RECENTLY_VIEWED_ITEMS);

    if (guestIds.length > 0) {
      const { products: validProducts } = await loadPublicProductsByIds(db, guestIds);
      const validIds = validProducts.map((p) => p.id);
      const baseMs = Date.now();

      for (let i = 0; i < validIds.length; i++) {
        const productId = validIds[i];
        const guestTs = new Date(baseMs - i * 1000);
        const existing = await db.customerRecentlyViewed.findUnique({
          where: {
            userId_productId: { userId: session.user.id, productId },
          },
          select: { id: true, viewedAt: true },
        });
        if (!existing) {
          await db.customerRecentlyViewed.createMany({
            data: [{ userId: session.user.id, productId, viewedAt: guestTs }],
            skipDuplicates: true,
          });
        }
      }
      await pruneRecentlyViewedExcess(session.user.id);
    }

    const refreshed = await getMyRecentlyViewedAction({ limit: MAX_RECENTLY_VIEWED_ITEMS });
    if (!refreshed.success) {
      return refreshed;
    }
    return successResponse(refreshed.data);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Authenticated Customer: Clears only the signed-in user's recently viewed history.
 */
export async function clearMyRecentlyViewedAction(): Promise<
  ActionResponse<{ cleared: boolean }>
> {
  try {
    const session = await assertAuthenticatedUser();
    await db.customerRecentlyViewed.deleteMany({
      where: { userId: session.user.id },
    });
    return successResponse({ cleared: true });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
