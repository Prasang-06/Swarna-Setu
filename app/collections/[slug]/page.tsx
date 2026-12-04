import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ChevronRight } from "lucide-react";
import { searchPublicCatalogueAction } from "@/actions/discovery";
import { getTaxonomyTreeAction } from "@/actions/taxonomy";
import { CatalogueExplorer } from "@/components/discovery/catalogue-explorer";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import {
  CURATED_COLLECTION_DEFINITIONS,
  getCuratedCollectionDefinition,
} from "@/lib/discovery/navigation";
import { parseDiscoverySearchParams } from "@/lib/discovery/schemas";
import type { DiscoveryFilterState, DiscoverySearchResult } from "@/lib/discovery/types";
import { buildCanonicalUrl, hasNonCanonicalSearchParams } from "@/lib/seo/canonical";
import { getSiteUrl, SEO_DEFAULTS } from "@/lib/seo/config";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export const dynamic = "force-dynamic";

type CollectionSearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<CollectionSearchParams>;
}): Promise<Metadata> {
  const { slug } = await params;
  const col = getCuratedCollectionDefinition(decodeURIComponent(slug || ""));
  if (!col) {
    return buildNoIndexMetadata({
      title: "Collection Not Found",
      description: "The requested curated collection does not exist.",
    });
  }

  const resolved = searchParams ? await searchParams : undefined;
  const canonicalPath = `/collections/${col.slug}`;
  const hasParams = hasNonCanonicalSearchParams(resolved);

  if (hasParams) {
    return buildNoIndexMetadata({
      title: `${col.title} Collection`,
      description: col.description,
      canonicalPath,
      follow: true,
    });
  }

  return {
    title: `${col.title} Collection`,
    description: col.description,
    alternates: {
      canonical: buildCanonicalUrl(canonicalPath, getSiteUrl()),
    },
    openGraph: {
      title: `${col.title} — ${SEO_DEFAULTS.siteName}`,
      description: col.description,
      url: buildCanonicalUrl(canonicalPath, getSiteUrl()),
      siteName: SEO_DEFAULTS.siteName,
      type: "website",
    },
  };
}

const EMPTY_RESULT: DiscoverySearchResult = {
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

export default async function CuratedCollectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<CollectionSearchParams>;
}) {
  const { slug } = await params;
  const col = getCuratedCollectionDefinition(decodeURIComponent(slug || ""));
  if (!col) {
    notFound();
  }

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const parsedParams = parseDiscoverySearchParams(resolvedSearchParams, {
    defaultLimit: 24,
  });

  const initialState: DiscoveryFilterState = {
    ...parsedParams,
    ...col.filterPatch,
    sort:
      resolvedSearchParams.sort && typeof resolvedSearchParams.sort === "string"
        ? parsedParams.sort
        : col.filterPatch.sort ?? parsedParams.sort,
  };

  const [catalogueRes, treeRes] = await Promise.all([
    searchPublicCatalogueAction(initialState),
    getTaxonomyTreeAction(),
  ]);

  const initialResult = catalogueRes.success ? catalogueRes.data : EMPTY_RESULT;
  const initialError = catalogueRes.success
    ? null
    : catalogueRes.error.message || "Unable to load collection catalogue.";
  const taxonomyTree = treeRes.success
    ? treeRes.data
    : { nodes: [], roots: [] };

  return (
    <>
      <JsonLd
        id={`jsonld-collection-${col.slug}-breadcrumbs`}
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Collections", pathOrUrl: "/collections" },
          { name: col.title, pathOrUrl: `/collections/${col.slug}` },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="container-wide" style={{ paddingTop: 18 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 16 }}>
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <Link href="/collections">Collections</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>{col.title}</span>
          </nav>

          <section className="category-hero-band" style={{ marginBottom: 24 }}>
            <span className="kicker" style={{ display: "block", fontSize: 10, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.14em", color: "var(--gold-dark)", marginBottom: 6 }}>
              {col.eyebrow}
            </span>
            <h1 style={{ margin: "0 0 8px", fontSize: "clamp(28px, 3.4vw, 40px)" }}>
              {col.title}
            </h1>
            <p style={{ margin: "0 0 14px", color: "var(--muted)", maxWidth: 680, fontSize: 13.5, lineHeight: 1.7 }}>
              {col.description}
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {CURATED_COLLECTION_DEFINITIONS.filter((other) => other.slug !== col.slug)
                .slice(0, 5)
                .map((other) => (
                  <Link
                    key={other.slug}
                    href={other.href}
                    className="facet-pill-btn"
                  >
                    {other.title}
                  </Link>
                ))}
              <Link href="/shops" className="facet-pill-btn">
                All Jewellers <ArrowRight size={10} style={{ marginLeft: 4, verticalAlign: "middle" }} />
              </Link>
            </div>
          </section>

          <CatalogueExplorer
            mode="collection"
            initialState={initialState}
            initialResult={initialResult}
            initialError={initialError}
            taxonomyTree={taxonomyTree}
            lockedCollectionPatch={col.filterPatch}
            emptyTitle={`No active jewellery currently matches ${col.title}`}
            emptyDescription="Try clearing extra filters, switching to another collection, or exploring all verified showroom listings."
          />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
