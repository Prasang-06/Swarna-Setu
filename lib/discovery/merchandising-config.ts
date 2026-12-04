import type { PrismaClient } from "@prisma/client";
import type { SerializedProduct } from "@/actions/catalogue";
import { getProductAttribute } from "@/lib/catalogue/formatters";
import { CURATED_COLLECTION_DEFINITIONS } from "@/lib/discovery/navigation";
import type {
  HomepageSectionConfig,
  PopularCollectionTile,
} from "@/lib/discovery/types";

export const HOMEPAGE_MERCHANDISING_SETTING_KEY = "homepage.merchandising";

export const DEFAULT_HOMEPAGE_SECTION_CONFIG: HomepageSectionConfig = {
  showCategorySection: true,
  showMaterialSection: true,
  showBudgetSection: true,
  showCollectionsSection: true,
  showDailyWearSection: true,
  showWeddingOccasionSection: true,
  showTrendingSection: true,
  showNewArrivalsSection: true,
  showUnder50kSection: true,
  showFeaturedJewellersSection: true,
  showRecentlyViewedSection: true,
  featuredCollectionSlugs: CURATED_COLLECTION_DEFINITIONS.map((c) => c.slug),
};

export function normalizeHomepageSectionConfig(
  raw: unknown
): HomepageSectionConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_HOMEPAGE_SECTION_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const boolOrDefault = (key: keyof HomepageSectionConfig, fallback: boolean) =>
    typeof obj[key] === "boolean" ? (obj[key] as boolean) : fallback;

  const validSlugSet = new Set(
    CURATED_COLLECTION_DEFINITIONS.map((c) => c.slug)
  );
  const featuredCollectionSlugs = Array.isArray(obj.featuredCollectionSlugs)
    ? obj.featuredCollectionSlugs
        .filter((s): s is string => typeof s === "string")
        .map((s) => s.trim().toLowerCase())
        .filter((s) => validSlugSet.has(s))
    : DEFAULT_HOMEPAGE_SECTION_CONFIG.featuredCollectionSlugs;

  return {
    showCategorySection: boolOrDefault("showCategorySection", true),
    showMaterialSection: boolOrDefault("showMaterialSection", true),
    showBudgetSection: boolOrDefault("showBudgetSection", true),
    showCollectionsSection: boolOrDefault("showCollectionsSection", true),
    showDailyWearSection: boolOrDefault("showDailyWearSection", true),
    showWeddingOccasionSection: boolOrDefault("showWeddingOccasionSection", true),
    showTrendingSection: boolOrDefault("showTrendingSection", true),
    showNewArrivalsSection: boolOrDefault("showNewArrivalsSection", true),
    showUnder50kSection: boolOrDefault("showUnder50kSection", true),
    showFeaturedJewellersSection: boolOrDefault("showFeaturedJewellersSection", true),
    showRecentlyViewedSection: boolOrDefault("showRecentlyViewedSection", true),
    featuredCollectionSlugs:
      featuredCollectionSlugs.length > 0
        ? Array.from(new Set(featuredCollectionSlugs))
        : DEFAULT_HOMEPAGE_SECTION_CONFIG.featuredCollectionSlugs,
  };
}

export async function loadHomepageSectionConfig(
  client: Pick<PrismaClient, "platformSetting">
): Promise<HomepageSectionConfig> {
  try {
    const row = await client.platformSetting.findUnique({
      where: { key: HOMEPAGE_MERCHANDISING_SETTING_KEY },
      select: { value: true },
    });
    return normalizeHomepageSectionConfig(row?.value);
  } catch {
    return { ...DEFAULT_HOMEPAGE_SECTION_CONFIG };
  }
}

/**
 * Distributes items smoothly across distinct showrooms first before repeating a showroom,
 * preventing one shop from monopolizing multi-vendor homepage carousels.
 */
export function diversifyAcrossShops(
  items: SerializedProduct[],
  limit = 8
): SerializedProduct[] {
  if (items.length <= 1) return items.slice(0, limit);
  const queues = new Map<string, SerializedProduct[]>();
  for (const item of items) {
    const key = item.shopId || item.id;
    const arr = queues.get(key);
    if (arr) arr.push(item);
    else queues.set(key, [item]);
  }
  const shopOrder = Array.from(queues.keys());
  const selected: SerializedProduct[] = [];
  let round = 0;
  while (selected.length < limit) {
    let addedInRound = false;
    for (const shopId of shopOrder) {
      const arr = queues.get(shopId)!;
      if (round < arr.length) {
        selected.push(arr[round]);
        addedInRound = true;
        if (selected.length >= limit) break;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }
  return selected;
}

function productHasOccasionOrStyle(
  product: SerializedProduct,
  keywords: RegExp
): boolean {
  const occasion = getProductAttribute(product, "occasion");
  const style = getProductAttribute(product, "designStyle");
  const catName = product.category?.name || product.taxonomy?.displayPath || "";
  const combined = [
    product.title,
    product.description ?? "",
    occasion ?? "",
    style ?? "",
    catName,
  ]
    .join(" ")
    .toLowerCase();
  return keywords.test(combined);
}

export function resolveEffectiveNumericPriceForTile(
  product: SerializedProduct
): number | null {
  const meta =
    product.metadata && typeof product.metadata === "object"
      ? (product.metadata as Record<string, unknown>)
      : {};
  const pm =
    typeof meta.purchaseMode === "string" ? meta.purchaseMode.toLowerCase() : "";
  if (
    meta.isPriceVisible === false ||
    pm === "quote_only" ||
    pm === "quotation_required"
  ) {
    return null;
  }
  const summary = product.pricingSummary;
  if (!summary || summary.pricingMode === "quote_only") return null;
  if (summary.isRateUnavailable && !summary.isManualPrice) return null;
  const raw = summary.estimatedTotal;
  const num = raw ? Number(raw) : NaN;
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function productMatchesCuratedSlug(
  product: SerializedProduct,
  slug: string
): boolean {
  switch (slug) {
    case "daily-wear":
      return productHasOccasionOrStyle(
        product,
        /\b(daily|daily wear|office|minimal|workwear|studs|chain|mangalsutra)\b/i
      );
    case "wedding":
      return productHasOccasionOrStyle(
        product,
        /\b(bridal|wedding|trousseau|engagement|saaj|haram|choker|dulhan)\b/i
      );
    case "festive":
      return productHasOccasionOrStyle(
        product,
        /\b(festive|muhurat|diwali|gudi padwa|temple|jhumka|traditional|heritage)\b/i
      );
    case "modern-minimal":
      return productHasOccasionOrStyle(
        product,
        /\b(minimal|minimalist|contemporary|modern|sleek|geometric|office|solitaire)\b/i
      );
    case "traditional":
      return productHasOccasionOrStyle(
        product,
        /\b(maharashtrian|heritage|temple|antique|filigree|kolhapuri|vati|kundan|jadau|traditional)\b/i
      );
    case "gifting":
      return productHasOccasionOrStyle(
        product,
        /\b(gift|gifting|anniversary|pendant|coin|bracelet|ring|silver)\b/i
      );
    case "under-50k": {
      const price = resolveEffectiveNumericPriceForTile(product);
      return price !== null && price <= 50000;
    }
    case "new-arrivals":
      return true;
    default:
      return false;
  }
}

export function buildHomepageMerchandisingSlices(
  pool: SerializedProduct[],
  config: HomepageSectionConfig
): {
  dailyWearProducts: SerializedProduct[];
  weddingOccasionProducts: SerializedProduct[];
  trendingProducts: SerializedProduct[];
  under50kProducts: SerializedProduct[];
  curatedCollections: PopularCollectionTile[];
} {
  const dailyWearPool = pool.filter((p) =>
    productMatchesCuratedSlug(p, "daily-wear")
  );
  const weddingPool = pool.filter((p) =>
    productMatchesCuratedSlug(p, "wedding")
  );
  const under50kPool = pool.filter((p) =>
    productMatchesCuratedSlug(p, "under-50k")
  );

  // Trending highlights active items with photography prioritized & distributed fairly across jewellers
  const withPhotos = pool.filter((p) => (p.images?.length ?? 0) > 0);
  const trendingPool = withPhotos.length >= 4 ? withPhotos : pool;

  const curatedCollections: PopularCollectionTile[] = config.featuredCollectionSlugs
    .map((slug) => CURATED_COLLECTION_DEFINITIONS.find((c) => c.slug === slug))
    .filter((def): def is NonNullable<typeof def> => Boolean(def))
    .map((def) => {
      const matched = pool.filter((p) =>
        productMatchesCuratedSlug(p, def.slug)
      );
      return {
        slug: def.slug,
        title: def.title,
        subtitle: def.subtitle,
        href: def.href,
        imageUrl: def.heroImage,
        productCount: matched.length,
        kind: "curated" as const,
      };
    });

  return {
    dailyWearProducts: diversifyAcrossShops(dailyWearPool, 8),
    weddingOccasionProducts: diversifyAcrossShops(weddingPool, 8),
    trendingProducts: diversifyAcrossShops(trendingPool, 8),
    under50kProducts: diversifyAcrossShops(under50kPool, 8),
    curatedCollections,
  };
}
