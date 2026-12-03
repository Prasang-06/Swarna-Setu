import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { searchPublicCatalogueAction } from "@/actions/discovery";
import { getTaxonomyTreeAction } from "@/actions/taxonomy";
import { JsonLd } from "@/components/seo/json-ld";
import { SiteFooter } from "@/components/site-footer";
import { ErrorState } from "@/components/ui/error-state";
import { getProductPathId } from "@/lib/catalogue/formatters";
import { parseDiscoverySearchParams } from "@/lib/discovery/schemas";
import type { DiscoverySearchResult } from "@/lib/discovery/types";
import {
  buildCategoryCanonicalPath,
  hasNonCanonicalSearchParams,
} from "@/lib/seo/canonical";
import {
  CATEGORY_PRESENTATION_METADATA,
  DEFAULT_CATEGORY_HERO_IMAGE,
  isCuratedCollectionSlug,
} from "@/lib/seo/curated-collections";
import {
  buildCategoryMetadata,
  buildNoIndexMetadata,
} from "@/lib/seo/metadata";
import {
  buildBreadcrumbListJsonLd,
  buildCollectionPageJsonLd,
} from "@/lib/seo/structured-data";
import { getAncestorChain } from "@/lib/taxonomy/tree";
import type { TaxonomyNodeDTO, TaxonomyTreeDTO } from "@/lib/taxonomy/types";
import { CategoryDetailView } from "./category-detail-view";

export const dynamic = "force-dynamic";

type CategorySearchParams = Record<string, string | string[] | undefined>;

async function resolveCategoryTarget(rawSlug: string): Promise<
  | null
  | { kind: "error"; loadError: string }
  | {
      kind: "ok";
      taxonomyTree: TaxonomyTreeDTO;
      nodes: TaxonomyNodeDTO[];
      matchedNode: TaxonomyNodeDTO | null;
      title: string;
      subtitle: string;
      seoDescription: string;
      heroImg: string;
    }
> {
  const treeRes = await getTaxonomyTreeAction();
  const taxonomyTree = treeRes.success
    ? treeRes.data
    : { nodes: [], roots: [] };
  const nodes: TaxonomyNodeDTO[] = taxonomyTree.nodes;
  const matchedNode =
    nodes.find((node) => node.slug.toLowerCase() === rawSlug) ?? null;
  const curated = isCuratedCollectionSlug(rawSlug);

  if (!matchedNode && !curated) {
    if (!treeRes.success) {
      return {
        kind: "error",
        loadError:
          treeRes.error.message || "Unable to load jewellery categories right now.",
      };
    }
    return null;
  }

  const presentation = CATEGORY_PRESENTATION_METADATA[rawSlug];
  const title = presentation?.title || matchedNode?.name || rawSlug;
  const subtitle =
    matchedNode?.description ||
    presentation?.subtitle ||
    `Explore fine jewellery pieces in ${matchedNode?.name || rawSlug} from verified Nagpur showrooms.`;
  const seoDescription =
    matchedNode?.description || presentation?.seoDescription || subtitle;
  const heroImg =
    matchedNode?.imageUrl || presentation?.heroImg || DEFAULT_CATEGORY_HERO_IMAGE;

  return {
    kind: "ok",
    taxonomyTree,
    nodes,
    matchedNode,
    title,
    subtitle,
    seoDescription,
    heroImg,
  };
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<CategorySearchParams>;
}): Promise<Metadata> {
  const { slug } = await params;
  const rawSlug = decodeURIComponent(slug || "").trim().toLowerCase();
  const resolvedSearchParams = searchParams ? await searchParams : undefined;

  if (!rawSlug) {
    return buildNoIndexMetadata({
      title: "Collection Not Found",
      description: "The requested jewellery category does not exist or is inactive.",
    });
  }

  const resolved = await resolveCategoryTarget(rawSlug);
  if (!resolved) {
    return buildNoIndexMetadata({
      title: "Collection Not Found",
      description: "The requested jewellery category does not exist or is inactive.",
    });
  }
  if (resolved.kind === "error") {
    return buildNoIndexMetadata({
      title: "Collection Temporarily Unavailable",
      description: resolved.loadError,
    });
  }

  return buildCategoryMetadata({
    slug: rawSlug,
    title: resolved.title,
    description: resolved.seoDescription,
    imageUrl: resolved.heroImg,
    hasSearchOrFilterParams: hasNonCanonicalSearchParams(resolvedSearchParams),
  });
}

const EMPTY_CATEGORY_RESULT: DiscoverySearchResult = {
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

export default async function CategoryDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<CategorySearchParams>;
}) {
  const { slug } = await params;
  const rawSlug = decodeURIComponent(slug || "").trim().toLowerCase();
  if (!rawSlug) {
    notFound();
  }

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const resolved = await resolveCategoryTarget(rawSlug);
  if (!resolved) {
    notFound();
  }
  if (resolved.kind === "error") {
    return (
      <>
        <main className="page-shell" id="main-content" style={{ padding: "40px 0 60px" }}>
          <div className="container-wide">
            <ErrorState
              title="Unable to load jewellery category"
              message={resolved.loadError}
            />
            <div style={{ marginTop: 18, display: "flex", gap: 10, justifyContent: "center" }}>
              <Link href="/search" className="button button--gold button--sm">
                Browse Full Search
              </Link>
              <Link href="/" className="button button--light button--sm">
                Return Home
              </Link>
            </div>
          </div>
        </main>
        <SiteFooter />
      </>
    );
  }

  const initialState = parseDiscoverySearchParams(resolvedSearchParams, {
    defaultCategorySlug: rawSlug,
  });
  initialState.categorySlug = rawSlug;

  const searchRes = await searchPublicCatalogueAction(initialState);
  const initialResult = searchRes.success ? searchRes.data : EMPTY_CATEGORY_RESULT;
  const initialError = searchRes.success
    ? null
    : searchRes.error.message || "Unable to load jewellery pieces in this category.";

  const nodeMap = new Map(resolved.nodes.map((n) => [n.id, n]));
  const ancestors = resolved.matchedNode
    ? getAncestorChain(resolved.matchedNode.id, nodeMap)
    : [];

  const breadcrumbItems = [
    { name: "Home", pathOrUrl: "/" },
    ...(ancestors.length > 0
      ? ancestors.map((crumb) => ({
          name: crumb.name,
          pathOrUrl: buildCategoryCanonicalPath(crumb.slug),
        }))
      : [
          {
            name: resolved.title,
            pathOrUrl: buildCategoryCanonicalPath(rawSlug),
          },
        ]),
  ];

  const collectionJsonLd = buildCollectionPageJsonLd({
    name: resolved.title,
    description: resolved.seoDescription,
    canonicalPath: buildCategoryCanonicalPath(rawSlug),
    numberOfItems: initialResult.total,
    productLinks: initialResult.products.map((p) => ({
      name: p.title,
      path: `/product/${getProductPathId(p)}`,
    })),
  });

  return (
    <>
      <JsonLd
        id="jsonld-category-breadcrumbs"
        data={buildBreadcrumbListJsonLd(breadcrumbItems)}
      />
      <JsonLd id="jsonld-category-collection" data={collectionJsonLd} />
      <CategoryDetailView
        slug={rawSlug}
        title={resolved.title}
        subtitle={resolved.subtitle}
        heroImg={resolved.heroImg}
        initialState={initialState}
        initialResult={initialResult}
        initialError={initialError}
        taxonomyTree={resolved.taxonomyTree}
      />
    </>
  );
}
