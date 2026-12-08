import "server-only";
import type { PrismaClient, ProductPriceSnapshot, ProductPricingProfile } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { SerializedProduct } from "@/actions/catalogue";
import { formatAvailabilityLabel } from "@/lib/catalogue/formatters";
import {
  normalizeFulfilmentOption,
  normalizePurchaseMode,
} from "@/lib/catalogue/purchasing";
import { normalizeProductMaterial } from "@/lib/catalogue/materials";
import { getCatalogueInventoryPolicy } from "@/lib/inventory/policy";
import type { CatalogueInventoryPolicyConfig } from "@/lib/inventory/types";
import { extractPublicPriceSummary } from "@/lib/pricing/recalculation-service";
import {
  loadTaxonomyCatalog,
  resolveEffectiveAttributesForNode,
  serializeProductTaxonomyData,
  type TaxonomyCatalogContext,
} from "@/lib/taxonomy/server";
import { getDescendantCategoryIds } from "@/lib/taxonomy/tree";
import type {
  AttributeDefinitionDTO,
  TaxonomyLevel,
  TaxonomyNodeDTO,
} from "@/lib/taxonomy/types";
import { normalizeSearchQuery, parseDiscoverySearchParams } from "./schemas";
import type {
  DiscoveryFilterState,
  DiscoverySearchResult,
  PublicAvailabilityFilterOption,
} from "./types";

export type DiscoveryDbClient = typeof db | PrismaClient;

export const PUBLIC_PRICING_PROFILE_SELECT = {
  pricingMode: true,
  metalType: true,
  purityCode: true,
  metalFinishNote: true,
  netMetalWeight: true,
  manualSellingPrice: true,
  otherChargesLabel: true,
  currency: true,
  updatedAt: true,
} as const;

export const PUBLIC_PRODUCT_ATTRIBUTE_VALUES_INCLUDE = {
  include: {
    attribute: {
      include: {
        options: {
          orderBy: [{ sortOrder: "asc" as const }, { label: "asc" as const }],
        },
      },
    },
  },
} satisfies Prisma.Product$attributeValuesArgs;

export function buildPublicProductInclude(includeShopContact: boolean = false) {
  return {
    category: {
      select: {
        id: true,
        name: true,
        slug: true,
        parentId: true,
        taxonomyLevel: true,
      },
    },
    images: {
      orderBy: [{ isPrimary: "desc" as const }, { sortOrder: "asc" as const }, { createdAt: "asc" as const }],
    },
    variants: {
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }],
    },
    attributeValues: PUBLIC_PRODUCT_ATTRIBUTE_VALUES_INCLUDE,
    pricingProfile: {
      select: PUBLIC_PRICING_PROFILE_SELECT,
    },
    priceSnapshots: {
      where: { isCurrent: true },
      take: 1,
    },
    inventoryItems: {
      select: {
        quantityOnHand: true,
        quantityReserved: true,
      },
    },
    shop: {
      select: includeShopContact
        ? {
            id: true,
            slug: true,
            displayName: true,
            verificationStatus: true,
            locality: true,
            address: true,
            contactPhone: true,
            contactEmail: true,
            deliveryEnabled: true,
            deliverySettings: {
              select: {
                isEnabled: true,
                rateType: true,
                sameDayEnabled: true,
                deliverySuspended: true,
              },
            },
          }
        : {
            id: true,
            slug: true,
            displayName: true,
            verificationStatus: true,
            locality: true,
            deliveryEnabled: true,
            deliverySettings: {
              select: {
                isEnabled: true,
                rateType: true,
                sameDayEnabled: true,
                deliverySuspended: true,
              },
            },
          },
    },
  } satisfies Prisma.ProductInclude;
}

type PublicPricingProfileSubset = Pick<
  ProductPricingProfile,
  | "pricingMode"
  | "metalType"
  | "purityCode"
  | "metalFinishNote"
  | "netMetalWeight"
  | "manualSellingPrice"
  | "otherChargesLabel"
  | "currency"
  | "updatedAt"
>;

type AttributeValueRowWithDef = Prisma.ProductAttributeValueGetPayload<{
  include: {
    attribute: {
      include: {
        options: true;
      };
    };
  };
}>;

export type PublicProductRow = Prisma.ProductGetPayload<{
  include: ReturnType<typeof buildPublicProductInclude>;
}> & {
  attributeValues?: AttributeValueRowWithDef[];
  priceSnapshots?: ProductPriceSnapshot[];
  pricingProfile?: PublicPricingProfileSubset | null;
};

/**
 * Projects a raw PostgreSQL Product row into a strictly scrubbed, zero-leak `SerializedProduct`.
 * Never exposes internal `pricing`, `metadata`, lifecycle audit columns, inventory stock counts,
 * `manualOverrideReason`, `calculatedDynamicTotal`, or non-public attributes.
 */
export function serializePublicProduct(
  product: PublicProductRow,
  taxonomyCtx: TaxonomyCatalogContext
): SerializedProduct {
  const pricingSummary =
    product.priceSnapshots || product.pricingProfile
      ? extractPublicPriceSummary({
          priceSnapshots: product.priceSnapshots,
          pricingProfile: product.pricingProfile,
        })
      : null;

  const taxonomyExtra = serializeProductTaxonomyData(
    {
      categoryId: product.categoryId,
      netWeight: product.netWeight,
      grossWeight: product.grossWeight,
      attributeValues: product.attributeValues,
      pricingProfile:
        product.pricingProfile && "metalType" in product.pricingProfile
          ? {
              metalType: product.pricingProfile.metalType,
              purityCode: product.pricingProfile.purityCode,
              metalFinishNote: product.pricingProfile.metalFinishNote,
              netMetalWeight: product.pricingProfile.netMetalWeight,
            }
          : null,
    },
    taxonomyCtx,
    {
      publicOnly: true,
      includePricingOverlapHints: false,
    }
  );

  const rawMeta = (product.metadata as Record<string, unknown> | null) ?? {};
  const explicitPurchaseMode = normalizePurchaseMode(
    product.purchaseMode ?? rawMeta.purchaseMode
  );
  const customisationAvailable =
    typeof product.customisable === "boolean"
      ? product.customisable
      : typeof rawMeta.customisationAvailable === "boolean"
        ? rawMeta.customisationAvailable
        : null;
  const materialType =
    normalizeProductMaterial(product.materialType) ??
    normalizeProductMaterial(product.pricingProfile?.metalType) ??
    normalizeProductMaterial((product.attributes as Record<string, unknown> | null)?.metalType);
  const styleTags = Array.isArray(product.styleTags)
    ? (product.styleTags as unknown[]).filter((t): t is string => typeof t === "string")
    : [];
  const occasionTags = Array.isArray(product.occasionTags)
    ? (product.occasionTags as unknown[]).filter((t): t is string => typeof t === "string")
    : [];
  const hasInventoryRows = Array.isArray(product.inventoryItems);
  const hasInventoryRecord = hasInventoryRows ? product.inventoryItems!.length > 0 : undefined;
  const inStock = hasInventoryRows
    ? product.inventoryItems!.some((row) => row.quantityOnHand - row.quantityReserved > 0)
    : undefined;

  const shopDeliveryConfigured = product.shop
    ? Boolean(
        product.shop.deliveryEnabled &&
          product.shop.deliverySettings?.isEnabled &&
          !product.shop.deliverySettings?.deliverySuspended &&
          product.shop.deliverySettings.rateType !== "unconfigured" &&
          product.shop.deliverySettings.rateType !== "pending_quotation"
      )
    : false;
  const shopSameDayConfigured = Boolean(
    shopDeliveryConfigured && product.shop?.deliverySettings?.sameDayEnabled
  );

  return {
    id: product.id,
    shopId: product.shopId,
    categoryId: product.categoryId,
    title: product.title,
    slug: product.slug,
    description: product.description,
    sku: product.sku,
    grossWeight: product.grossWeight ? Number(product.grossWeight) : null,
    netWeight: product.netWeight ? Number(product.netWeight) : null,
    status: product.status,
    availabilityStatus: product.availabilityStatus,
    stockMode: product.stockMode,
    trackInventory: product.stockMode === "standard",
    fulfilmentOptions: normalizeFulfilmentOption(product.fulfilmentOptions),
    deliveryLeadDays: product.deliveryLeadDays ?? null,
    purchaseMode: explicitPurchaseMode,
    customisationAvailable,
    materialType,
    compareAtPrice: product.compareAtPrice ? Number(product.compareAtPrice) : null,
    fixedPriceInr: product.fixedPriceInr ? Number(product.fixedPriceInr) : null,
    sameDayEligible: Boolean(product.sameDayEligible),
    prepTimeMinutes: product.prepTimeMinutes ?? null,
    isFeatured: Boolean(product.isFeatured),
    featuredRank: product.featuredRank ?? null,
    styleTags,
    occasionTags,
    variants: (product.variants ?? []).map((v) => ({
      id: v.id,
      productId: v.productId,
      sku: v.sku,
      title: v.title,
      optionName: v.optionName,
      optionValue: v.optionValue,
      priceInr: v.priceInr ? Number(v.priceInr) : null,
      compareAtPrice: v.compareAtPrice ? Number(v.compareAtPrice) : null,
      grossWeight: v.grossWeight ? Number(v.grossWeight) : null,
      isDefault: v.isDefault,
      isActive: v.isActive,
      sortOrder: v.sortOrder,
    })),
    ...(inStock !== undefined ? { inStock } : {}),
    ...(hasInventoryRecord !== undefined ? { hasInventoryRecord } : {}),
    attributes: (product.attributes as Record<string, unknown>) ?? {},
    pricing: {},
    metadata: {},
    pricingSummary,
    taxonomy: taxonomyExtra.taxonomy,
    typedAttributes: taxonomyExtra.typedAttributes,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
    category: product.category
      ? {
          id: product.category.id,
          name: product.category.name,
          slug: product.category.slug,
          ...(product.category.parentId !== undefined
            ? { parentId: product.category.parentId }
            : {}),
          ...(product.category.taxonomyLevel
            ? { taxonomyLevel: product.category.taxonomyLevel as TaxonomyLevel }
            : {}),
        }
      : null,
    images: product.images?.map((img) => ({
      id: img.id,
      productId: img.productId,
      storagePath: img.storagePath,
      altText: img.altText,
      sortOrder: img.sortOrder,
      isPrimary: img.isPrimary,
      createdAt: img.createdAt.toISOString(),
    })),
    shop: product.shop
      ? {
          id: product.shop.id,
          slug: product.shop.slug,
          displayName: product.shop.displayName,
          verificationStatus: product.shop.verificationStatus,
          locality: product.shop.locality,
          ...("address" in product.shop ? { address: product.shop.address } : {}),
          ...("contactPhone" in product.shop ? { contactPhone: product.shop.contactPhone } : {}),
          ...("contactEmail" in product.shop ? { contactEmail: product.shop.contactEmail } : {}),
          deliveryEnabled: shopDeliveryConfigured,
          sameDayConfigured: shopSameDayConfigured,
        }
      : undefined,
  };
}

/**
 * Escapes `\`, `%`, and `_` so PostgreSQL `ILIKE $1 ESCAPE '\'` treats special characters literally.
 */
export function escapeSqlLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

/**
 * Resolves all active categories whose entire ancestor chain is active.
 */
export function resolveActiveHierarchyCategories(taxonomyCtx: TaxonomyCatalogContext): {
  activeChainIds: string[];
  activeChainIdSet: Set<string>;
  activeNodes: TaxonomyNodeDTO[];
  activeNodeMap: Map<string, TaxonomyNodeDTO>;
} {
  const activeChainIds: string[] = [];
  const activeChainIdSet = new Set<string>();
  const activeNodes: TaxonomyNodeDTO[] = [];

  for (const node of taxonomyCtx.nodes) {
    if (!node.isActive) continue;
    const visited = new Set<string>();
    let cursor: string | null = node.id;
    let valid = true;
    while (cursor) {
      if (visited.has(cursor)) {
        valid = false;
        break;
      }
      visited.add(cursor);
      const curr = taxonomyCtx.nodeMap.get(cursor);
      if (!curr || !curr.isActive) {
        valid = false;
        break;
      }
      cursor = curr.parentId;
    }
    if (valid) {
      activeChainIds.push(node.id);
      activeChainIdSet.add(node.id);
      activeNodes.push(node);
    }
  }

  return {
    activeChainIds,
    activeChainIdSet,
    activeNodes,
    activeNodeMap: new Map(activeNodes.map((n) => [n.id, n])),
  };
}

const SEARCH_ATTRIBUTE_VALUE_SYNONYMS: Record<string, Record<string, string[]>> = {
  purity: {
    "916": ["22K", "916"],
    "22k": ["22K", "916"],
    "750": ["18K", "750"],
    "18k": ["18K", "750"],
    "999": ["24K", "999"],
    "24k": ["24K", "999"],
    "585": ["14K", "585"],
    "14k": ["14K", "585"],
    "925": ["925", "925 Silver", "925 Sterling Silver"],
    "925 silver": ["925", "925 Silver"],
    "950": ["950", "950 Platinum"],
  },
};

function expandAttributeFilterTerms(
  def: AttributeDefinitionDTO,
  rawValues: string[]
): string[] {
  const expanded = new Set<string>();
  for (const raw of rawValues) {
    const clean = raw.trim();
    if (!clean) continue;
    expanded.add(clean);

    const lower = clean.toLowerCase();
    for (const opt of def.options) {
      if (!opt.isActive) continue;
      if (opt.value.toLowerCase() === lower || opt.label.toLowerCase() === lower) {
        expanded.add(opt.value);
      }
    }

    const synList = SEARCH_ATTRIBUTE_VALUE_SYNONYMS[def.code]?.[lower];
    if (synList) {
      for (const s of synList) {
        expanded.add(s);
        for (const opt of def.options) {
          if (opt.value.toLowerCase() === s.toLowerCase()) {
            expanded.add(opt.value);
          }
        }
      }
    }
  }
  return Array.from(expanded);
}

function tokenizeSearchQuery(normalizedQuery: string): string[] {
  const rawTokens = normalizedQuery.split(" ").filter(Boolean);
  const meaningful = rawTokens.filter(
    (tok) => !/^(&|\||-|\+|and|or)$/i.test(tok)
  );
  if (meaningful.length > 0) {
    return meaningful.slice(0, 6);
  }
  return rawTokens.slice(0, 6);
}

/**
 * Executes parameterized PostgreSQL full multi-field search + deterministic relevance scoring.
 * Never allows SQL wildcards (`%`, `_`, `\`) to broaden matches, and strictly restricts to
 * public active products in verified active showrooms + public active attributes.
 */
export async function findRankedSearchMatchIds(
  client: DiscoveryDbClient,
  rawQuery: string,
  policy: CatalogueInventoryPolicyConfig,
  options: {
    activeCategoryIds?: string[];
    shopId?: string;
    limit?: number;
  } = {}
): Promise<Array<{ id: string; score: number }>> {
  const normalized = normalizeSearchQuery(rawQuery);
  if (!normalized) return [];

  const tokens = tokenizeSearchQuery(normalized);
  if (tokens.length === 0) return [];

  const fullLike = `%${escapeSqlLikePattern(normalized)}%`;
  const exactLower = normalized.toLowerCase();
  const prefixLike = `${escapeSqlLikePattern(normalized)}%`;

  const params: unknown[] = [fullLike, exactLower, prefixLike];
  const oosClause = policy.allowPublicDisplayWhenOutOfStock
    ? ""
    : "AND p.availability_status <> 'out_of_stock'";

  let shopClause = "";
  if (options.shopId) {
    params.push(options.shopId);
    shopClause = `AND p.shop_id = $${params.length}::uuid`;
  }

  let activeCatClause = "";
  if (options.activeCategoryIds) {
    params.push(options.activeCategoryIds);
    activeCatClause = `AND (p.category_id IS NULL OR p.category_id = ANY($${params.length}::uuid[]))`;
  }

  const singleFieldMatchExpr = (paramRef: string) => `(
    p.title ILIKE ${paramRef} ESCAPE '\\'
    OR COALESCE(p.description, '') ILIKE ${paramRef} ESCAPE '\\'
    OR COALESCE(p.sku, '') ILIKE ${paramRef} ESCAPE '\\'
    OR COALESCE(p.material_type, '') ILIKE ${paramRef} ESCAPE '\\'
    OR COALESCE(p.style_tags::text, '') ILIKE ${paramRef} ESCAPE '\\'
    OR COALESCE(p.occasion_tags::text, '') ILIKE ${paramRef} ESCAPE '\\'
    OR COALESCE(c.name, '') ILIKE ${paramRef} ESCAPE '\\'
    OR COALESCE(c_p1.name, '') ILIKE ${paramRef} ESCAPE '\\'
    OR COALESCE(c_p2.name, '') ILIKE ${paramRef} ESCAPE '\\'
    OR s.display_name ILIKE ${paramRef} ESCAPE '\\'
    OR COALESCE(s.locality, '') ILIKE ${paramRef} ESCAPE '\\'
    OR COALESCE(p.attributes::text, '') ILIKE ${paramRef} ESCAPE '\\'
    OR EXISTS (
      SELECT 1
      FROM public.product_attribute_values pav
      JOIN public.attribute_definitions ad ON ad.id = pav.attribute_id
      LEFT JOIN public.attribute_options ao
        ON ao.attribute_id = ad.id
       AND ao.is_active = true
       AND (
         lower(ao.value) = lower(COALESCE(pav.value_text, ''))
         OR (
           pav.value_json IS NOT NULL
           AND jsonb_typeof(pav.value_json::jsonb) = 'array'
           AND EXISTS (
             SELECT 1
             FROM jsonb_array_elements_text(pav.value_json::jsonb) elem
             WHERE lower(elem) = lower(ao.value)
           )
         )
       )
      WHERE pav.product_id = p.id
        AND ad.is_public = true
        AND ad.is_active = true
        AND (
          COALESCE(pav.value_text, '') ILIKE ${paramRef} ESCAPE '\\'
          OR COALESCE(ao.label, '') ILIKE ${paramRef} ESCAPE '\\'
          OR (pav.value_json IS NOT NULL AND pav.value_json::text ILIKE ${paramRef} ESCAPE '\\')
        )
    )
  )`;

  const tokenPredicates: string[] = [];
  for (const token of tokens) {
    params.push(`%${escapeSqlLikePattern(token)}%`);
    const ref = `$${params.length}`;
    tokenPredicates.push(singleFieldMatchExpr(ref));
  }

  const combinedSearchClause =
    tokenPredicates.length === 1
      ? singleFieldMatchExpr("$1")
      : `(${singleFieldMatchExpr("$1")} OR (${tokenPredicates.join(" AND ")}))`;

  const limitNum = options.limit ?? 500;
  params.push(limitNum);
  const limitRef = `$${params.length}`;

  const sql = `
    SELECT
      p.id,
      (
        CASE WHEN lower(p.title) = $2 THEN 140 ELSE 0 END +
        CASE WHEN p.title ILIKE $3 ESCAPE '\\' THEN 85 ELSE 0 END +
        CASE WHEN p.title ILIKE $1 ESCAPE '\\' THEN 55 ELSE 0 END +
        CASE WHEN lower(COALESCE(p.sku, '')) = $2 THEN 120 ELSE 0 END +
        CASE WHEN COALESCE(p.sku, '') ILIKE $1 ESCAPE '\\' THEN 65 ELSE 0 END +
        CASE WHEN (COALESCE(c.name, '') ILIKE $1 ESCAPE '\\' OR COALESCE(c_p1.name, '') ILIKE $1 ESCAPE '\\' OR COALESCE(c_p2.name, '') ILIKE $1 ESCAPE '\\') THEN 42 ELSE 0 END +
        CASE WHEN (s.display_name ILIKE $1 ESCAPE '\\' OR COALESCE(s.locality, '') ILIKE $1 ESCAPE '\\') THEN 38 ELSE 0 END +
        CASE WHEN EXISTS (
          SELECT 1
          FROM public.product_attribute_values pav
          JOIN public.attribute_definitions ad ON ad.id = pav.attribute_id
          LEFT JOIN public.attribute_options ao
            ON ao.attribute_id = ad.id
           AND ao.is_active = true
           AND (
             lower(ao.value) = lower(COALESCE(pav.value_text, ''))
             OR (
               pav.value_json IS NOT NULL
               AND jsonb_typeof(pav.value_json::jsonb) = 'array'
               AND EXISTS (
                 SELECT 1
                 FROM jsonb_array_elements_text(pav.value_json::jsonb) elem
                 WHERE lower(elem) = lower(ao.value)
               )
             )
           )
          WHERE pav.product_id = p.id
            AND ad.is_public = true
            AND ad.is_active = true
            AND (
              COALESCE(pav.value_text, '') ILIKE $1 ESCAPE '\\'
              OR COALESCE(ao.label, '') ILIKE $1 ESCAPE '\\'
              OR (pav.value_json IS NOT NULL AND pav.value_json::text ILIKE $1 ESCAPE '\\')
            )
        ) THEN 36 ELSE 0 END +
        CASE WHEN COALESCE(p.description, '') ILIKE $1 ESCAPE '\\' THEN 18 ELSE 0 END +
        10
      )::int AS score
    FROM public.products p
    JOIN public.shops s ON s.id = p.shop_id
    LEFT JOIN public.categories c ON c.id = p.category_id
    LEFT JOIN public.categories c_p1 ON c_p1.id = c.parent_id
    LEFT JOIN public.categories c_p2 ON c_p2.id = c_p1.parent_id
    WHERE p.status = 'active'
      AND s.selling_status = 'active'
      AND s.verification_status = 'verified'
      ${oosClause}
      ${shopClause}
      ${activeCatClause}
      AND ${combinedSearchClause}
    ORDER BY score DESC, p.published_at DESC NULLS LAST, p.created_at DESC, p.id ASC
    LIMIT ${limitRef}
  `;

  const rows = await client.$queryRawUnsafe<Array<{ id: string; score: number }>>(sql, ...params);
  return rows.map((r) => ({ id: r.id, score: Number(r.score) }));
}

const EFFECTIVE_PUBLIC_PRICE_SQL = `
  CASE
    WHEN LOWER(COALESCE(p.metadata->>'isPriceVisible', 'true')) = 'false' THEN NULL
    WHEN LOWER(COALESCE(p.metadata->>'purchaseMode', '')) IN ('quote_only', 'quotation_required') THEN NULL
    WHEN snap.id IS NOT NULL THEN
      CASE
        WHEN snap.pricing_mode = 'quote_only' THEN NULL
        WHEN snap.is_rate_unavailable = true AND snap.is_manual_price = false THEN NULL
        WHEN snap.is_manual_price = true THEN NULLIF(COALESCE(snap.manual_selling_price, snap.estimated_total), 0)
        ELSE NULLIF(snap.estimated_total, 0)
      END
    WHEN prof.id IS NOT NULL AND prof.is_pricing_active = true AND prof.pricing_mode = 'manual_fixed' THEN
      NULLIF(prof.manual_selling_price, 0)
    ELSE NULL
  END
`;

async function filterCandidateIdsByPublicPriceRange(
  client: DiscoveryDbClient,
  candidateIds: string[],
  minPrice: number | null | undefined,
  maxPrice: number | null | undefined
): Promise<string[]> {
  if (candidateIds.length === 0) return [];
  const sql = `
    SELECT p.id
    FROM public.products p
    LEFT JOIN public.product_price_snapshots snap
      ON snap.product_id = p.id AND snap.is_current = true
    LEFT JOIN public.product_pricing_profiles prof
      ON prof.product_id = p.id
    WHERE p.id = ANY($1::uuid[])
      AND (${EFFECTIVE_PUBLIC_PRICE_SQL}) IS NOT NULL
      AND (${EFFECTIVE_PUBLIC_PRICE_SQL}) > 0
      AND ($2::numeric IS NULL OR (${EFFECTIVE_PUBLIC_PRICE_SQL}) >= $2::numeric)
      AND ($3::numeric IS NULL OR (${EFFECTIVE_PUBLIC_PRICE_SQL}) <= $3::numeric)
  `;
  const rows = await client.$queryRawUnsafe<Array<{ id: string }>>(
    sql,
    candidateIds,
    minPrice ?? null,
    maxPrice ?? null
  );
  return rows.map((r) => r.id);
}

async function paginateCandidateIdsByPublicPriceSql(
  client: DiscoveryDbClient,
  candidateIds: string[],
  direction: "asc" | "desc",
  skip: number,
  take: number
): Promise<string[]> {
  if (candidateIds.length === 0 || take <= 0) return [];
  const orderDir = direction === "desc" ? "DESC NULLS LAST" : "ASC NULLS LAST";
  const sql = `
    SELECT p.id
    FROM public.products p
    LEFT JOIN public.product_price_snapshots snap
      ON snap.product_id = p.id AND snap.is_current = true
    LEFT JOIN public.product_pricing_profiles prof
      ON prof.product_id = p.id
    WHERE p.id = ANY($1::uuid[])
    ORDER BY (${EFFECTIVE_PUBLIC_PRICE_SQL}) ${orderDir},
             p.published_at DESC NULLS LAST,
             p.created_at DESC,
             p.id ASC
    OFFSET $2::int
    LIMIT $3::int
  `;
  const rows = await client.$queryRawUnsafe<Array<{ id: string }>>(sql, candidateIds, skip, take);
  return rows.map((r) => r.id);
}

/**
 * Core server-side public discovery query engine powering:
 * - `/search`
 * - `/category/[slug]`
 * - `/shops/[slug]` filtered catalogue
 * - `listPublicCatalogueAction`
 */
export async function executePublicCatalogueQuery(
  client: DiscoveryDbClient,
  rawState: Partial<DiscoveryFilterState> = {}
): Promise<DiscoverySearchResult> {
  const search = normalizeSearchQuery(rawState.search);
  const page = Math.max(1, rawState.page ?? 1);
  const limit = Math.min(60, Math.max(1, rawState.limit ?? 24));
  const skip = (page - 1) * limit;
  const sort = rawState.sort ?? (search ? "relevance" : "newest");

  const [policy, taxonomyCtx] = await Promise.all([
    getCatalogueInventoryPolicy(client as typeof db),
    loadTaxonomyCatalog(client as typeof db, {
      includeInactiveCategories: true,
      includeInactiveAttributes: true,
    }),
  ]);

  const { activeChainIds, activeNodes, activeNodeMap } =
    resolveActiveHierarchyCategories(taxonomyCtx);

  const andClauses: Prisma.ProductWhereInput[] = [
    {
      OR: [{ categoryId: null }, { categoryId: { in: activeChainIds } }],
    },
  ];

  // Category / Subcategory / Product Type resolution
  let resolvedScopeNode: TaxonomyNodeDTO | null = null;
  let forceZeroMatches = false;

  const applyCategorySlugClause = (slugRaw: string | undefined, recordTargetNode: boolean) => {
    const slug = slugRaw?.trim().toLowerCase();
    if (!slug || slug === "all") return;

    const matchedNode = taxonomyCtx.nodes.find((n) => n.slug.toLowerCase() === slug) ?? null;
    if (matchedNode) {
      if (!activeNodeMap.has(matchedNode.id)) {
        // Inactive category or inactive ancestor must return 0 matches safely
        forceZeroMatches = true;
        return;
      }
      if (recordTargetNode) {
        resolvedScopeNode = matchedNode;
      }
      const descIds = getDescendantCategoryIds(matchedNode.id, activeNodes, {
        includeSelf: true,
        activeOnly: true,
      });
      andClauses.push({ categoryId: { in: descIds } });
      return;
    }

    if (slug === "gold" || slug === "gold-22k") {
      andClauses.push({
        OR: [
          { title: { contains: "22K", mode: "insensitive" } },
          { title: { contains: "Gold", mode: "insensitive" } },
          { description: { contains: "22K", mode: "insensitive" } },
          {
            attributeValues: {
              some: {
                attribute: { code: "metal_type", isPublic: true, isActive: true },
                valueText: { contains: "gold", mode: "insensitive" },
              },
            },
          },
        ],
      });
      return;
    }

    if (slug === "diamonds") {
      const diamondNode = activeNodes.find((n) => n.slug.toLowerCase() === "diamond-jewellery");
      const diamondIds = diamondNode
        ? getDescendantCategoryIds(diamondNode.id, activeNodes, {
            includeSelf: true,
            activeOnly: true,
          })
        : [];
      if (diamondNode && recordTargetNode) {
        resolvedScopeNode = diamondNode;
      }
      andClauses.push({
        OR: [
          ...(diamondIds.length > 0 ? [{ categoryId: { in: diamondIds } }] : []),
          { title: { contains: "Diamond", mode: "insensitive" } },
          { title: { contains: "Solitaire", mode: "insensitive" } },
          { description: { contains: "Diamond", mode: "insensitive" } },
          { description: { contains: "Solitaire", mode: "insensitive" } },
          {
            attributeValues: {
              some: {
                attribute: { code: "stone_type", isPublic: true, isActive: true },
                valueText: { contains: "diamond", mode: "insensitive" },
              },
            },
          },
        ],
      });
      return;
    }

    if (slug === "bridal") {
      const bridalNodes = activeNodes.filter((n) =>
        ["bridal-sets", "jewellery-sets", "necklaces"].includes(n.slug.toLowerCase())
      );
      const bridalIds = Array.from(
        new Set(
          bridalNodes.flatMap((n) =>
            getDescendantCategoryIds(n.id, activeNodes, {
              includeSelf: true,
              activeOnly: true,
            })
          )
        )
      );
      andClauses.push({
        OR: [
          ...(bridalIds.length > 0 ? [{ categoryId: { in: bridalIds } }] : []),
          { title: { contains: "Bridal", mode: "insensitive" } },
          {
            attributeValues: {
              some: {
                attribute: { code: "occasion", isPublic: true, isActive: true },
                valueJson: { array_contains: ["Bridal"] },
              },
            },
          },
        ],
      });
      return;
    }

    // Unknown or non-existent slug
    forceZeroMatches = true;
  };

  applyCategorySlugClause(rawState.categorySlug, true);
  applyCategorySlugClause(rawState.subcategorySlug, true);
  applyCategorySlugClause(rawState.productTypeSlug, true);

  // Merge top-level convenience facet fields into dynamic attribute filters
  const mergedAttrFilters: Record<string, string | string[] | boolean> = {
    ...(rawState.attributeFilters ?? {}),
  };
  if (rawState.purity && mergedAttrFilters.purity === undefined) {
    mergedAttrFilters.purity = rawState.purity;
  }
  if (rawState.metalType && mergedAttrFilters.metal_type === undefined) {
    mergedAttrFilters.metal_type = rawState.metalType;
  }
  if (rawState.metalColour && mergedAttrFilters.metal_colour === undefined) {
    mergedAttrFilters.metal_colour = rawState.metalColour;
  }
  if (rawState.stoneType && mergedAttrFilters.stone_type === undefined) {
    mergedAttrFilters.stone_type = rawState.stoneType;
  }
  if (rawState.designStyle && mergedAttrFilters.design_style === undefined) {
    mergedAttrFilters.design_style = rawState.designStyle;
  }
  if (rawState.occasion && mergedAttrFilters.occasion === undefined) {
    mergedAttrFilters.occasion = rawState.occasion;
  }

  for (const [attrCode, rawFilterVal] of Object.entries(mergedAttrFilters)) {
    if (
      rawFilterVal === undefined ||
      rawFilterVal === null ||
      rawFilterVal === "" ||
      rawFilterVal === "all" ||
      (Array.isArray(rawFilterVal) && rawFilterVal.length === 0)
    ) {
      continue;
    }

    const def = taxonomyCtx.definitions.find(
      (d) => d.code === attrCode && d.isActive && d.isPublic
    );
    if (!def) {
      // Fail-closed: probing private, inactive, or nonexistent attributes returns 0 matches
      forceZeroMatches = true;
      continue;
    }

    if (def.dataType === "boolean") {
      const boolVal = rawFilterVal === true || rawFilterVal === "true";
      andClauses.push({
        attributeValues: {
          some: {
            attributeId: def.id,
            valueBoolean: boolVal,
          },
        },
      });
    } else if (def.dataType === "number" || def.dataType === "measurement") {
      const num = Number(Array.isArray(rawFilterVal) ? rawFilterVal[0] : rawFilterVal);
      if (Number.isFinite(num)) {
        andClauses.push({
          attributeValues: {
            some: {
              attributeId: def.id,
              valueNumber: new Prisma.Decimal(num),
            },
          },
        });
      }
    } else if (def.dataType === "multi_select") {
      const rawVals = Array.isArray(rawFilterVal)
        ? rawFilterVal.map((v) => String(v).trim()).filter(Boolean)
        : [String(rawFilterVal).trim()].filter(Boolean);
      const terms = expandAttributeFilterTerms(def, rawVals);
      if (terms.length > 0) {
        andClauses.push({
          attributeValues: {
            some: {
              attributeId: def.id,
              OR: [
                ...terms.map((t) => ({ valueJson: { array_contains: [t] } })),
                ...terms.map((t) => ({ valueText: { equals: t, mode: "insensitive" as const } })),
              ],
            },
          },
        });
      }
    } else if (def.dataType === "date") {
      const strVal = String(Array.isArray(rawFilterVal) ? rawFilterVal[0] : rawFilterVal).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(strVal)) {
        andClauses.push({
          attributeValues: {
            some: {
              attributeId: def.id,
              valueDate: new Date(`${strVal}T00:00:00.000Z`),
            },
          },
        });
      }
    } else {
      const rawVals = Array.isArray(rawFilterVal)
        ? rawFilterVal.map((v) => String(v).trim()).filter(Boolean)
        : [String(rawFilterVal).trim()].filter(Boolean);
      const terms = expandAttributeFilterTerms(def, rawVals);
      if (terms.length > 0) {
        andClauses.push({
          attributeValues: {
            some: {
              attributeId: def.id,
              OR: terms.map((t) => ({
                valueText: { equals: t, mode: "insensitive" as const },
              })),
            },
          },
        });
      }
    }
  }

  // Availability filter honoring platform OOS policy
  if (rawState.availabilityStatus) {
    if (
      rawState.availabilityStatus === "out_of_stock" &&
      !policy.allowPublicDisplayWhenOutOfStock
    ) {
      forceZeroMatches = true;
    } else {
      andClauses.push({ availabilityStatus: rawState.availabilityStatus });
    }
  } else if (!policy.allowPublicDisplayWhenOutOfStock) {
    andClauses.push({ availabilityStatus: { not: "out_of_stock" } });
  }

  if (rawState.sameDayOnly) {
    andClauses.push({
      sameDayEligible: true,
      stockMode: "standard",
      availabilityStatus: { notIn: ["out_of_stock", "unavailable"] },
      shop: {
        deliveryEnabled: true,
        deliverySettings: {
          is: {
            isEnabled: true,
            sameDayEnabled: true,
            deliverySuspended: false,
          },
        },
      },
    });
  }

  if (rawState.directBuyOnly) {
    andClauses.push({
      stockMode: "standard",
      OR: [{ purchaseMode: null }, { purchaseMode: { not: "quote_only" } }],
    });
  }

  if (rawState.city && rawState.city !== "all") {
    andClauses.push({
      shop: {
        OR: [
          { locality: { contains: rawState.city, mode: "insensitive" } },
          { address: { contains: rawState.city, mode: "insensitive" } },
        ],
      },
    });
  }

  // Server-side ranked search via safe parameterized ILIKE
  let searchScoreMap = new Map<string, number>();
  let orderedSearchIds: string[] = [];
  if (search && !forceZeroMatches) {
    const searchHits = await findRankedSearchMatchIds(client, search, policy, {
      activeCategoryIds: activeChainIds,
      shopId: rawState.shopId,
    });
    if (searchHits.length === 0) {
      forceZeroMatches = true;
    } else {
      orderedSearchIds = searchHits.map((h) => h.id);
      searchScoreMap = new Map(searchHits.map((h) => [h.id, h.score]));
      andClauses.push({ id: { in: orderedSearchIds } });
    }
  }

  // Compute category-adaptive filterable attributes & active verified showrooms for UI facets
  const effectiveFilterAttributes: AttributeDefinitionDTO[] = resolvedScopeNode
    ? resolveEffectiveAttributesForNode(
        (resolvedScopeNode as TaxonomyNodeDTO).id,
        activeNodeMap,
        taxonomyCtx.bindings,
        taxonomyCtx.defMap,
        { includeInactiveDefinitions: false }
      )
        .filter((ea) => ea.attribute.isActive && ea.attribute.isPublic && ea.attribute.isFilterable)
        .map((ea) => ({
          ...ea.attribute,
          options: ea.attribute.options.filter((o) => o.isActive),
        }))
    : taxonomyCtx.definitions
        .filter((d) => d.isActive && d.isPublic && d.isFilterable)
        .map((d) => ({
          ...d,
          options: d.options.filter((o) => o.isActive),
        }));

  const availableAvailabilityStatuses: DiscoverySearchResult["availableAvailabilityStatuses"] = (
    policy.allowPublicDisplayWhenOutOfStock
      ? [
          "available",
          "in_stock",
          "low_stock",
          "made_to_order",
          "custom_order",
          "on_enquiry",
          "out_of_stock",
        ]
      : ["available", "in_stock", "low_stock", "made_to_order", "custom_order", "on_enquiry"]
  ).map((val) => ({
    value: val as PublicAvailabilityFilterOption,
    label: formatAvailabilityLabel(val),
  }));

  const shopsList = await client.shop.findMany({
    where: {
      sellingStatus: "active",
      verificationStatus: "verified",
    },
    orderBy: { displayName: "asc" },
    select: {
      id: true,
      slug: true,
      displayName: true,
      locality: true,
      _count: {
        select: {
          products: {
            where: {
              status: "active",
              OR: [{ categoryId: null }, { categoryId: { in: activeChainIds } }],
              ...(!policy.allowPublicDisplayWhenOutOfStock
                ? { availabilityStatus: { not: "out_of_stock" } }
                : {}),
            },
          },
        },
      },
    },
  });

  const availableShops = shopsList.map((s) => ({
    id: s.id,
    slug: s.slug,
    displayName: s.displayName,
    locality: s.locality,
    productCount: s._count.products,
  }));

  if (forceZeroMatches) {
    return {
      products: [],
      total: 0,
      page,
      limit,
      totalPages: 0,
      allowOutOfStockPublic: policy.allowPublicDisplayWhenOutOfStock,
      effectiveFilterAttributes,
      availableShops,
      availableAvailabilityStatuses,
    };
  }

  const baseWhere: Prisma.ProductWhereInput = {
    status: "active",
    shop: {
      sellingStatus: "active",
      verificationStatus: "verified",
    },
    ...(rawState.shopId ? { shopId: rawState.shopId } : {}),
    AND: andClauses,
  };

  const hasPriceRange =
    (rawState.minPrice !== null && rawState.minPrice !== undefined) ||
    (rawState.maxPrice !== null && rawState.maxPrice !== undefined);

  // If minPrice or maxPrice is set, narrow candidate IDs in SQL over valid numeric approved prices
  let finalWhere = baseWhere;
  if (hasPriceRange) {
    const preCandidates = await client.product.findMany({
      where: baseWhere,
      select: { id: true },
    });
    const preIds = preCandidates.map((r) => r.id);
    const priceMatchedIds = await filterCandidateIdsByPublicPriceRange(
      client,
      preIds,
      rawState.minPrice,
      rawState.maxPrice
    );
    if (priceMatchedIds.length === 0) {
      return {
        products: [],
        total: 0,
        page,
        limit,
        totalPages: 0,
        allowOutOfStockPublic: policy.allowPublicDisplayWhenOutOfStock,
        effectiveFilterAttributes,
        availableShops,
        availableAvailabilityStatuses,
      };
    }
    finalWhere = {
      ...baseWhere,
      id: { in: priceMatchedIds },
    };
  }

  const include = buildPublicProductInclude(false);
  let total = 0;
  let productRows: PublicProductRow[] = [];

  if (sort === "relevance" && search && orderedSearchIds.length > 0) {
    const matchedRows = await client.product.findMany({
      where: finalWhere,
      select: { id: true, publishedAt: true, createdAt: true },
    });
    matchedRows.sort((a, b) => {
      const sA = searchScoreMap.get(a.id) ?? 0;
      const sB = searchScoreMap.get(b.id) ?? 0;
      if (sB !== sA) return sB - sA;
      const tA = (a.publishedAt ?? a.createdAt).getTime();
      const tB = (b.publishedAt ?? b.createdAt).getTime();
      if (tB !== tA) return tB - tA;
      return a.id.localeCompare(b.id);
    });
    total = matchedRows.length;
    const pageIds = matchedRows.slice(skip, skip + limit).map((r) => r.id);
    if (pageIds.length > 0) {
      const unordered = await client.product.findMany({
        where: { id: { in: pageIds } },
        include,
      });
      const byId = new Map(unordered.map((row) => [row.id, row]));
      productRows = pageIds
        .map((id) => byId.get(id))
        .filter((row): row is PublicProductRow => Boolean(row));
    }
  } else if (sort === "price-asc" || sort === "price-desc") {
    const candidateIdsRows = await client.product.findMany({
      where: finalWhere,
      select: { id: true },
    });
    const candidateIds = candidateIdsRows.map((r) => r.id);
    total = candidateIds.length;
    const pageIds = await paginateCandidateIdsByPublicPriceSql(
      client,
      candidateIds,
      sort === "price-desc" ? "desc" : "asc",
      skip,
      limit
    );
    if (pageIds.length > 0) {
      const unordered = await client.product.findMany({
        where: { id: { in: pageIds } },
        include,
      });
      const byId = new Map(unordered.map((row) => [row.id, row]));
      productRows = pageIds
        .map((id) => byId.get(id))
        .filter((row): row is PublicProductRow => Boolean(row));
    }
  } else {
    let orderBy: Prisma.ProductOrderByWithRelationInput[];
    if (sort === "popularity") {
      orderBy = [
        { orderItems: { _count: "desc" } },
        { isFeatured: "desc" },
        { publishedAt: { sort: "desc", nulls: "last" } },
        { createdAt: "desc" },
      ];
    } else if (sort === "weight-asc") {
      orderBy = [
        { grossWeight: { sort: "asc", nulls: "last" } },
        { createdAt: "desc" },
        { id: "asc" },
      ];
    } else if (sort === "weight-desc") {
      orderBy = [
        { grossWeight: { sort: "desc", nulls: "last" } },
        { createdAt: "desc" },
        { id: "asc" },
      ];
    } else if (sort === "title-asc") {
      orderBy = [{ title: "asc" }, { id: "asc" }];
    } else {
      orderBy = [
        { publishedAt: { sort: "desc", nulls: "last" } },
        { createdAt: "desc" },
        { id: "asc" },
      ];
    }

    const [countRes, rowsRes] = await Promise.all([
      client.product.count({ where: finalWhere }),
      client.product.findMany({
        where: finalWhere,
        skip,
        take: limit,
        orderBy,
        include,
      }),
    ]);
    total = countRes;
    productRows = rowsRes as PublicProductRow[];
  }

  return {
    products: productRows.map((row) => serializePublicProduct(row, taxonomyCtx)),
    total,
    page,
    limit,
    totalPages: total > 0 ? Math.ceil(total / limit) : 0,
    allowOutOfStockPublic: policy.allowPublicDisplayWhenOutOfStock,
    effectiveFilterAttributes,
    availableShops,
    availableAvailabilityStatuses,
  };
}

/**
 * Loads exact eligible public products by UUID list, preserving caller order and
 * identifying any requested IDs that are no longer publicly eligible.
 */
export async function loadPublicProductsByIds(
  client: DiscoveryDbClient,
  orderedIds: string[],
  options: { includeShopContact?: boolean } = {}
): Promise<{
  products: SerializedProduct[];
  unavailableIds: string[];
  taxonomyCtx: TaxonomyCatalogContext;
}> {
  const uniqueIds = Array.from(new Set(orderedIds));
  const [policy, taxonomyCtx] = await Promise.all([
    getCatalogueInventoryPolicy(client as typeof db),
    loadTaxonomyCatalog(client as typeof db, {
      includeInactiveCategories: true,
      includeInactiveAttributes: true,
    }),
  ]);

  if (uniqueIds.length === 0) {
    return { products: [], unavailableIds: [], taxonomyCtx };
  }

  const { activeChainIds } = resolveActiveHierarchyCategories(taxonomyCtx);

  const rows = await client.product.findMany({
    where: {
      id: { in: uniqueIds },
      status: "active",
      shop: {
        sellingStatus: "active",
        verificationStatus: "verified",
      },
      ...(!policy.allowPublicDisplayWhenOutOfStock
        ? { availabilityStatus: { not: "out_of_stock" } }
        : {}),
      OR: [{ categoryId: null }, { categoryId: { in: activeChainIds } }],
    },
    include: buildPublicProductInclude(options.includeShopContact ?? false),
  });

  const byId = new Map(
    rows.map((r) => [r.id, serializePublicProduct(r as PublicProductRow, taxonomyCtx)])
  );

  const products: SerializedProduct[] = [];
  const unavailableIds: string[] = [];

  for (const id of uniqueIds) {
    const found = byId.get(id);
    if (found) {
      products.push(found);
    } else {
      unavailableIds.push(id);
    }
  }

  return { products, unavailableIds, taxonomyCtx };
}

export { parseDiscoverySearchParams };
