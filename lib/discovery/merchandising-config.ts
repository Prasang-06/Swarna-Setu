import type { PrismaClient } from "@prisma/client";
import type { SerializedProduct } from "@/actions/catalogue";
import { getProductAttribute } from "@/lib/catalogue/formatters";
import { CURATED_COLLECTION_DEFINITIONS } from "@/lib/discovery/navigation";
import { sanitizePublicMediaUrl } from "@/lib/media/url";
import type {
  HomepageAnnouncementItem,
  HomepageEditorialCampaignConfig,
  HomepageHeroSlideConfig,
  HomepageSectionConfig,
  PopularCollectionTile,
} from "@/lib/discovery/types";

export const HOMEPAGE_MERCHANDISING_SETTING_KEY = "homepage.merchandising";

export const DEFAULT_ANNOUNCEMENT_ITEMS: HomepageAnnouncementItem[] = [
  {
    text: "Verified Neighbourhood Showrooms Across Nagpur",
    href: "/shops",
  },
  {
    text: "Explore Wedding, Festive & Daily Wear Collections",
    href: "/collections",
  },
  {
    text: "Direct Buy Eligible Silver & Fashion · Showroom Quotations for Fine Gold",
    href: "/guides/fulfilment",
  },
];

export const DEFAULT_HERO_SLIDES: HomepageHeroSlideConfig[] = [
  {
    id: "heritage-bridal-showcase",
    eyebrow: "AURIVON · Multi-Showroom Heritage Showcase",
    heading: "Timeless Jewellery from Trusted Showrooms",
    subheading:
      "Discover heirloom bridal gold, handcrafted kundan, and curated creations from verified independent jewellers across Nagpur.",
    ctaLabel: "Explore Collection",
    ctaHref: "/collections/wedding",
    secondaryCtaLabel: "Discover Jewellers",
    secondaryCtaHref: "/shops",
    desktopImageUrl: "/images/campaigns/hero-bridal-desktop.jpg",
    mobileImageUrl: "/images/campaigns/hero-bridal-mobile.jpg",
    alt: "Model wearing handcrafted 22K Indian gold kundan necklace, jhumkas, and engraved bangles",
  },
  {
    id: "everyday-fine-edit",
    eyebrow: "AURIVON · Everyday Fine & Silver Edit",
    heading: "Everyday Grace Crafted to Stay",
    subheading:
      "Solitaire rings, minimalist diamond pendants, and ready-to-buy 925 sterling pieces with transparent pricing and showroom guidance.",
    ctaLabel: "Shop Daily Wear",
    ctaHref: "/collections/daily-wear",
    secondaryCtaLabel: "Browse Full Catalogue",
    secondaryCtaHref: "/search",
    desktopImageUrl: "/images/campaigns/hero-everyday-desktop.jpg",
    mobileImageUrl: "/images/campaigns/hero-everyday-mobile.jpg",
    alt: "Diamond solitaire ring, 18K gold pendant chain, diamond studs, and sterling silver filigree cuff on warm stone",
  },
];

export const DEFAULT_EDITORIAL_CAMPAIGNS: HomepageEditorialCampaignConfig[] = [
  {
    id: "thoughtful-gifts",
    eyebrow: "Thoughtful Keepsakes",
    title: "Thoughtful Gifts",
    subtitle:
      "Celebrate anniversaries, birthdays, and family milestones with fine pendants, studs, and ready-to-buy 925 silver accents.",
    ctaLabel: "Explore Gifting",
    href: "/collections/gifting",
    imageUrl: "/images/campaigns/campaign-gifting.jpg",
    alt: "Curated fine jewellery gift assortment on warm ivory linen",
  },
  {
    id: "everyday-elegance",
    eyebrow: "Workwear & Daily Style",
    title: "Everyday Elegance",
    subtitle:
      "Understated rings, sleek box chains, and contemporary silhouettes built for effortless daily comfort.",
    ctaLabel: "View Daily Edit",
    href: "/collections/daily-wear",
    imageUrl: "/images/campaigns/campaign-minimal.jpg",
    alt: "Minimalist diamond ring, pendant, and sterling bracelet on travertine stone",
  },
  {
    id: "crafted-special-moments",
    eyebrow: "Bridal & Auspicious Traditions",
    title: "Crafted for Special Moments",
    subtitle:
      "Pair traditional Maharashtrian craftsmanship with personalized showroom consultation for weddings and muhurat ceremonies.",
    ctaLabel: "Discover Traditional Craft",
    href: "/collections/traditional",
    imageUrl: "/images/campaigns/campaign-heritage.jpg",
    alt: "Intricate antique gold choker and layered mango mala crafted in regional Indian goldsmith tradition",
  },
];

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
  showOccasionsSection: true,
  showCampaignsSection: true,
  showAssuranceSection: true,
  showSameDaySection: true,
  showGoldSpotlightSection: true,
  featuredCollectionSlugs: CURATED_COLLECTION_DEFINITIONS.map((c) => c.slug),
  announcementEnabled: true,
  announcementItems: DEFAULT_ANNOUNCEMENT_ITEMS,
  heroSlides: DEFAULT_HERO_SLIDES,
  editorialCampaigns: DEFAULT_EDITORIAL_CAMPAIGNS,
};

function normalizeAnnouncementItems(raw: unknown): HomepageAnnouncementItem[] {
  if (!Array.isArray(raw)) return DEFAULT_ANNOUNCEMENT_ITEMS;
  const parsed = raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const rec = item as Record<string, unknown>;
      const text = typeof rec.text === "string" ? rec.text.trim().slice(0, 140) : "";
      if (!text) return null;
      const hrefRaw = typeof rec.href === "string" ? rec.href.trim() : "";
      const href = hrefRaw.startsWith("/") ? hrefRaw : undefined;
      return { text, href };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);
  return parsed.length > 0 ? parsed : DEFAULT_ANNOUNCEMENT_ITEMS;
}

function normalizeSafeRoute(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\")) {
    return trimmed;
  }
  return fallback;
}

function normalizeHeroSlides(raw: unknown): HomepageHeroSlideConfig[] {
  if (!Array.isArray(raw)) return DEFAULT_HERO_SLIDES;
  const parsed = raw
    .map((item, idx): HomepageHeroSlideConfig | null => {
      if (!item || typeof item !== "object") return null;
      const rec = item as Record<string, unknown>;
      const fallbackSlide = DEFAULT_HERO_SLIDES[idx % DEFAULT_HERO_SLIDES.length];
      const heading =
        typeof rec.heading === "string" && rec.heading.trim()
          ? rec.heading.trim().slice(0, 110)
          : "";
      if (!heading) return null;
      const desktopImageUrl =
        sanitizePublicMediaUrl(rec.desktopImageUrl, fallbackSlide.desktopImageUrl) ||
        fallbackSlide.desktopImageUrl;
      const mobileImageUrl =
        sanitizePublicMediaUrl(rec.mobileImageUrl, desktopImageUrl) ||
        fallbackSlide.mobileImageUrl;
      return {
        id:
          typeof rec.id === "string" && rec.id.trim()
            ? rec.id.trim().slice(0, 60)
            : `slide-${idx + 1}`,
        eyebrow:
          typeof rec.eyebrow === "string" && rec.eyebrow.trim()
            ? rec.eyebrow.trim().slice(0, 80)
            : fallbackSlide.eyebrow,
        heading,
        subheading:
          typeof rec.subheading === "string" && rec.subheading.trim()
            ? rec.subheading.trim().slice(0, 220)
            : fallbackSlide.subheading,
        ctaLabel:
          typeof rec.ctaLabel === "string" && rec.ctaLabel.trim()
            ? rec.ctaLabel.trim().slice(0, 40)
            : fallbackSlide.ctaLabel,
        ctaHref: normalizeSafeRoute(rec.ctaHref, fallbackSlide.ctaHref),
        secondaryCtaLabel:
          typeof rec.secondaryCtaLabel === "string" && rec.secondaryCtaLabel.trim()
            ? rec.secondaryCtaLabel.trim().slice(0, 40)
            : fallbackSlide.secondaryCtaLabel,
        secondaryCtaHref: rec.secondaryCtaHref
          ? normalizeSafeRoute(rec.secondaryCtaHref, "/shops")
          : fallbackSlide.secondaryCtaHref,
        desktopImageUrl,
        mobileImageUrl,
        alt:
          typeof rec.alt === "string" && rec.alt.trim()
            ? rec.alt.trim().slice(0, 160)
            : heading,
      };
    })
    .filter((s): s is HomepageHeroSlideConfig => s !== null);
  return parsed.length > 0 ? parsed.slice(0, 4) : DEFAULT_HERO_SLIDES;
}

function normalizeEditorialCampaigns(raw: unknown): HomepageEditorialCampaignConfig[] {
  if (!Array.isArray(raw)) return DEFAULT_EDITORIAL_CAMPAIGNS;
  const parsed = raw
    .map((item, idx): HomepageEditorialCampaignConfig | null => {
      if (!item || typeof item !== "object") return null;
      const rec = item as Record<string, unknown>;
      const fallbackCard =
        DEFAULT_EDITORIAL_CAMPAIGNS[idx % DEFAULT_EDITORIAL_CAMPAIGNS.length];
      const title =
        typeof rec.title === "string" && rec.title.trim()
          ? rec.title.trim().slice(0, 80)
          : "";
      if (!title) return null;
      const imageUrl =
        sanitizePublicMediaUrl(rec.imageUrl, fallbackCard.imageUrl) ||
        fallbackCard.imageUrl;
      return {
        id:
          typeof rec.id === "string" && rec.id.trim()
            ? rec.id.trim().slice(0, 60)
            : `campaign-${idx + 1}`,
        eyebrow:
          typeof rec.eyebrow === "string" && rec.eyebrow.trim()
            ? rec.eyebrow.trim().slice(0, 60)
            : fallbackCard.eyebrow,
        title,
        subtitle:
          typeof rec.subtitle === "string" && rec.subtitle.trim()
            ? rec.subtitle.trim().slice(0, 180)
            : fallbackCard.subtitle,
        ctaLabel:
          typeof rec.ctaLabel === "string" && rec.ctaLabel.trim()
            ? rec.ctaLabel.trim().slice(0, 40)
            : fallbackCard.ctaLabel,
        href: normalizeSafeRoute(rec.href, fallbackCard.href),
        imageUrl,
        alt:
          typeof rec.alt === "string" && rec.alt.trim()
            ? rec.alt.trim().slice(0, 160)
            : title,
      };
    })
    .filter((c): c is HomepageEditorialCampaignConfig => c !== null);
  return parsed.length > 0 ? parsed.slice(0, 4) : DEFAULT_EDITORIAL_CAMPAIGNS;
}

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
    showOccasionsSection: boolOrDefault("showOccasionsSection", true),
    showCampaignsSection: boolOrDefault("showCampaignsSection", true),
    showAssuranceSection: boolOrDefault("showAssuranceSection", true),
    featuredCollectionSlugs:
      featuredCollectionSlugs.length > 0
        ? Array.from(new Set(featuredCollectionSlugs))
        : DEFAULT_HOMEPAGE_SECTION_CONFIG.featuredCollectionSlugs,
    announcementEnabled: boolOrDefault("announcementEnabled", true),
    announcementItems: normalizeAnnouncementItems(obj.announcementItems),
    heroSlides: normalizeHeroSlides(obj.heroSlides),
    editorialCampaigns: normalizeEditorialCampaigns(obj.editorialCampaigns),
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
    case "party-wear":
      return productHasOccasionOrStyle(
        product,
        /\b(party|cocktail|evening|statement|sangeet|western|glam)\b/i
      );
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
  under999Products: SerializedProduct[];
  bestsellerProducts: SerializedProduct[];
  sameDayProducts: SerializedProduct[];
  goldSpotlightProducts: SerializedProduct[];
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
  const under999Pool = pool.filter((p) => {
    const price = resolveEffectiveNumericPriceForTile(p);
    return price !== null && price <= 999;
  });
  const sameDayPool = pool.filter(
    (p) =>
      Boolean(p.sameDayEligible) &&
      Boolean(p.shop?.sameDayConfigured) &&
      p.stockMode === "standard" &&
      p.inStock !== false
  );
  const goldSpotlightPool = pool.filter(
    (p) =>
      p.materialType === "gold" ||
      p.pricingSummary?.metalType?.toLowerCase() === "gold"
  );

  // Trending & bestsellers prioritize active items with imagery & diverse jewellers
  const withPhotos = pool.filter((p) => (p.images?.length ?? 0) > 0);
  const trendingPool = withPhotos.length >= 4 ? withPhotos : pool;
  const bestsellerPool = [...trendingPool].reverse();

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
    under999Products: diversifyAcrossShops(under999Pool, 8),
    bestsellerProducts: diversifyAcrossShops(bestsellerPool, 8),
    sameDayProducts: diversifyAcrossShops(sameDayPool, 8),
    goldSpotlightProducts: diversifyAcrossShops(goldSpotlightPool, 8),
    curatedCollections,
  };
}
