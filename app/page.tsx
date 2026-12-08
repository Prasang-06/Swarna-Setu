import type { Metadata } from "next";
import { getHomepageDiscoveryDataAction } from "@/actions/discovery";
import MarketplaceHomeView from "@/components/marketplace-home-view";
import { JsonLd } from "@/components/seo/json-ld";
import type { HomepageDiscoveryPayload } from "@/lib/discovery/types";
import { CURATED_COLLECTION_DEFINITIONS } from "@/lib/discovery/navigation";
import {
  CATEGORY_PRESENTATION_METADATA,
  DEFAULT_CATEGORY_HERO_IMAGE,
} from "@/lib/seo/curated-collections";
import { buildHomeMetadata } from "@/lib/seo/metadata";
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
} from "@/lib/seo/structured-data";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildHomeMetadata();
}

const FALLBACK_CATEGORY_TILES = [
  { id: "cat-earrings", name: "Earrings", slug: "earrings" },
  { id: "cat-rings", name: "Rings", slug: "rings" },
  { id: "cat-necklaces", name: "Necklaces", slug: "necklaces" },
  { id: "cat-pendants", name: "Pendants", slug: "pendants" },
  { id: "cat-bangles", name: "Bangles", slug: "bangles" },
  { id: "cat-bracelets", name: "Bracelets", slug: "bracelets" },
  { id: "cat-chains", name: "Chains", slug: "chains" },
  { id: "cat-mangalsutras", name: "Mangalsutras", slug: "mangalsutras" },
  { id: "cat-nose", name: "Nose Pins", slug: "nose-jewellery" },
  { id: "cat-anklets", name: "Anklets", slug: "anklets" },
  { id: "cat-bridal", name: "Bridal Sets", slug: "bridal-sets" },
  { id: "cat-silver", name: "925 Silver", slug: "silver-jewellery" },
].map((c, idx) => ({
  id: c.id,
  parentId: null,
  taxonomyLevel: "category" as const,
  name: c.name,
  slug: c.slug,
  description: null,
  imageUrl:
    CATEGORY_PRESENTATION_METADATA[c.slug]?.heroImg ||
    DEFAULT_CATEGORY_HERO_IMAGE,
  sortOrder: idx,
  isActive: true,
  productCount: 0,
}));

const FALLBACK_HOME_PAYLOAD: HomepageDiscoveryPayload = {
  shops: [],
  featuredCategories: FALLBACK_CATEGORY_TILES,
  popularCollections: [],
  featuredProducts: [],
  recentProducts: [],
  recommendedProducts: [],
  goldRates: null,
  totalActiveProducts: 0,
  totalActiveShops: 0,
  curatedCollections: CURATED_COLLECTION_DEFINITIONS.map((def) => ({
    slug: def.slug,
    title: def.title,
    subtitle: def.subtitle,
    href: def.href,
    imageUrl: def.heroImage,
    productCount: 0,
    kind: "curated" as const,
  })),
};

export default async function HomePage() {
  const homeRes = await getHomepageDiscoveryDataAction();
  const initialPayload = homeRes.success ? homeRes.data : FALLBACK_HOME_PAYLOAD;
  const initialError = homeRes.success
    ? null
    : "Live showroom inventory is temporarily unavailable. Browse curated collections and categories while we reconnect.";

  return (
    <>
      <JsonLd id="jsonld-home-organization" data={buildOrganizationJsonLd()} />
      <JsonLd id="jsonld-home-website" data={buildWebSiteJsonLd()} />
      <MarketplaceHomeView
        initialPayload={initialPayload}
        initialError={initialError}
      />
    </>
  );
}
