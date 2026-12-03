import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { searchPublicCatalogueAction } from "@/actions/discovery";
import { getTaxonomyTreeAction } from "@/actions/taxonomy";
import { CatalogueExplorer } from "@/components/discovery/catalogue-explorer";
import { SiteFooter } from "@/components/site-footer";
import { parseDiscoverySearchParams } from "@/lib/discovery/schemas";
import type { DiscoverySearchResult } from "@/lib/discovery/types";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type SearchPageParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({
  searchParams,
}: {
  searchParams?: Promise<SearchPageParams>;
}): Promise<Metadata> {
  const resolved = searchParams ? await searchParams : {};
  const parsed = parseDiscoverySearchParams(resolved);
  const title = parsed.search
    ? `Search Results for "${parsed.search}"`
    : "Search Jewellery & Verified Showrooms";
  const description = parsed.search
    ? `Explore verified Nagpur jewellery pieces and showrooms matching "${parsed.search}" on AURIVON.`
    : "Search gold, diamond, silver, bridal jewellery and verified neighbourhood showrooms across Nagpur.";

  return buildNoIndexMetadata({
    title,
    description,
    canonicalPath: "/search",
    follow: true,
  });
}

const EMPTY_SEARCH_RESULT: DiscoverySearchResult = {
  products: [],
  total: 0,
  page: 1,
  limit: 24,
  totalPages: 0,
  allowOutOfStockPublic: true,
  effectiveFilterAttributes: [],
  availableShops: [],
  availableAvailabilityStatuses: [],
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams?: Promise<SearchPageParams>;
}) {
  const resolved = searchParams ? await searchParams : {};
  const initialState = parseDiscoverySearchParams(resolved);

  const [searchRes, treeRes] = await Promise.all([
    searchPublicCatalogueAction(initialState),
    getTaxonomyTreeAction(),
  ]);

  const initialResult = searchRes.success ? searchRes.data : EMPTY_SEARCH_RESULT;
  const initialError = searchRes.success
    ? null
    : searchRes.error.message || "Unable to load jewellery search results.";
  const taxonomyTree = treeRes.success
    ? treeRes.data
    : { nodes: [], roots: [] };

  return (
    <>
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="container-wide" style={{ paddingTop: 18 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 16 }}>
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <Link href="/category/all">Collection</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Search</span>
          </nav>

          <CatalogueExplorer
            mode="search"
            initialState={initialState}
            initialResult={initialResult}
            initialError={initialError}
            taxonomyTree={taxonomyTree}
            emptyTitle={
              initialState.search
                ? `No verified jewellery found for "${initialState.search}"`
                : "No pieces match the selected filters"
            }
          />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

