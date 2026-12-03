import type { Metadata } from "next";
import { getHomepageDiscoveryDataAction } from "@/actions/discovery";
import MarketplaceHomeView from "@/components/marketplace-home-view";
import { JsonLd } from "@/components/seo/json-ld";
import type { HomepageDiscoveryPayload } from "@/lib/discovery/types";
import { buildHomeMetadata } from "@/lib/seo/metadata";
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
} from "@/lib/seo/structured-data";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildHomeMetadata();
}

const FALLBACK_HOME_PAYLOAD: HomepageDiscoveryPayload = {
  shops: [],
  featuredCategories: [],
  popularCollections: [],
  featuredProducts: [],
  recentProducts: [],
  recommendedProducts: [],
  goldRates: null,
  totalActiveProducts: 0,
  totalActiveShops: 0,
};

export default async function HomePage() {
  const homeRes = await getHomepageDiscoveryDataAction();
  const initialPayload = homeRes.success ? homeRes.data : FALLBACK_HOME_PAYLOAD;
  const initialError = homeRes.success
    ? null
    : homeRes.error.message || "Unable to load live marketplace highlights.";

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
