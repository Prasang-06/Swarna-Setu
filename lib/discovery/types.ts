import type { SerializedProduct } from "@/actions/catalogue";
import type { PublicGoldRateBoardDTO } from "@/actions/pricing";
import type { SerializedShop } from "@/actions/shops";
import type {
  AttributeDefinitionDTO,
  TaxonomyNodeDTO,
} from "@/lib/taxonomy/types";

export const DISCOVERY_SORT_OPTIONS = [
  "relevance",
  "newest",
  "popularity",
  "price-asc",
  "price-desc",
  "weight-asc",
  "weight-desc",
  "title-asc",
] as const;

export type DiscoverySortOption = (typeof DISCOVERY_SORT_OPTIONS)[number];

export const PUBLIC_AVAILABILITY_FILTER_OPTIONS = [
  "available",
  "in_stock",
  "low_stock",
  "made_to_order",
  "custom_order",
  "on_enquiry",
  "out_of_stock",
] as const;

export type PublicAvailabilityFilterOption =
  (typeof PUBLIC_AVAILABILITY_FILTER_OPTIONS)[number];

export interface DiscoveryFilterState {
  search?: string;
  categorySlug?: string;
  subcategorySlug?: string;
  productTypeSlug?: string;
  shopId?: string;
  purity?: string;
  metalType?: string;
  metalColour?: string;
  stoneType?: string;
  designStyle?: string;
  occasion?: string;
  availabilityStatus?: PublicAvailabilityFilterOption;
  sameDayOnly?: boolean;
  directBuyOnly?: boolean;
  city?: string;
  minPrice?: number | null;
  maxPrice?: number | null;
  attributeFilters: Record<string, string | string[] | boolean>;
  sort: DiscoverySortOption;
  page: number;
  limit: number;
}

export interface DiscoveryAppliedFilterChip {
  key: string;
  label: string;
  valueLabel: string;
  paramKey: string;
}

export interface DiscoveryFacetCategoryNode {
  id: string;
  name: string;
  slug: string;
  taxonomyLevel: string;
  productCount: number;
}

export interface DiscoverySearchResult {
  products: SerializedProduct[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  allowOutOfStockPublic: boolean;
  effectiveFilterAttributes: AttributeDefinitionDTO[];
  availableShops: Array<{
    id: string;
    slug: string;
    displayName: string;
    locality: string | null;
    productCount?: number;
  }>;
  availableAvailabilityStatuses: Array<{
    value: PublicAvailabilityFilterOption;
    label: string;
  }>;
}

export interface DiscoverySearchSuggestionResult {
  products: SerializedProduct[];
  shops: SerializedShop[];
  categories: TaxonomyNodeDTO[];
  totalMatchingProducts: number;
}

export interface ProductRecommendationsResult {
  similarProducts: SerializedProduct[];
  moreFromShop: SerializedProduct[];
  complementaryProducts: SerializedProduct[];
}

export type CompareCellApplicability =
  | "applicable"
  | "not_specified"
  | "not_applicable";

export interface CompareMatrixCell {
  productId: string;
  displayValue: string | null;
  applicability: CompareCellApplicability;
}

export interface CompareMatrixRow {
  key: string;
  label: string;
  group: "core" | "metal" | "stones" | "category_spec" | "showroom";
  values: CompareMatrixCell[];
  hasDifferences: boolean;
}

export interface CompareMatrixResult {
  products: SerializedProduct[];
  requestedCount: number;
  missingOrUnavailableCount: number;
  crossCategoryWarning: boolean;
  rows: CompareMatrixRow[];
}

export interface PopularCollectionTile {
  slug: string;
  title: string;
  subtitle: string;
  href: string;
  imageUrl: string;
  productCount: number;
  kind: "curated" | "taxonomy";
}

export interface HomepageAnnouncementItem {
  text: string;
  href?: string;
}

export interface HomepageHeroSlideConfig {
  id: string;
  eyebrow: string;
  heading: string;
  subheading: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  desktopImageUrl: string;
  mobileImageUrl: string;
  alt: string;
}

export interface HomepageEditorialCampaignConfig {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  href: string;
  imageUrl: string;
  alt: string;
}

export interface HomepageSectionConfig {
  showCategorySection: boolean;
  showMaterialSection: boolean;
  showBudgetSection: boolean;
  showCollectionsSection: boolean;
  showDailyWearSection: boolean;
  showWeddingOccasionSection: boolean;
  showTrendingSection: boolean;
  showNewArrivalsSection: boolean;
  showUnder50kSection: boolean;
  showFeaturedJewellersSection: boolean;
  showRecentlyViewedSection: boolean;
  showOccasionsSection?: boolean;
  showCampaignsSection?: boolean;
  showAssuranceSection?: boolean;
  showSameDaySection?: boolean;
  showGoldSpotlightSection?: boolean;
  featuredCollectionSlugs: string[];
  announcementEnabled?: boolean;
  announcementItems?: HomepageAnnouncementItem[];
  heroSlides?: HomepageHeroSlideConfig[];
  editorialCampaigns?: HomepageEditorialCampaignConfig[];
}

export interface HomepageDiscoveryPayload {
  shops: SerializedShop[];
  featuredCategories: TaxonomyNodeDTO[];
  popularCollections: PopularCollectionTile[];
  featuredProducts: SerializedProduct[];
  recentProducts: SerializedProduct[];
  recommendedProducts: SerializedProduct[];
  goldRates: PublicGoldRateBoardDTO | null;
  totalActiveProducts: number;
  totalActiveShops: number;
  dailyWearProducts?: SerializedProduct[];
  weddingOccasionProducts?: SerializedProduct[];
  trendingProducts?: SerializedProduct[];
  under50kProducts?: SerializedProduct[];
  under999Products?: SerializedProduct[];
  bestsellerProducts?: SerializedProduct[];
  sameDayProducts?: SerializedProduct[];
  goldSpotlightProducts?: SerializedProduct[];
  curatedCollections?: PopularCollectionTile[];
  merchandisingConfig?: HomepageSectionConfig;
}

export interface WishlistSyncResult {
  items: SerializedProduct[];
  activeIds: string[];
  unavailableRemovedCount: number;
  mergedGuestCount: number;
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface RecentlyViewedResult {
  items: SerializedProduct[];
  totalCount: number;
}

