"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { trackClientAnalyticsEvent } from "@/lib/analytics/client";
import { ChevronRight } from "lucide-react";
import { CatalogueExplorer } from "@/components/discovery/catalogue-explorer";
import { SiteFooter } from "@/components/site-footer";
import { sanitizePublicMediaUrl } from "@/lib/media/url";
import { DEFAULT_CATEGORY_HERO_IMAGE } from "@/lib/seo/curated-collections";
import type {
  DiscoveryFilterState,
  DiscoverySearchResult,
} from "@/lib/discovery/types";
import { getAncestorChain } from "@/lib/taxonomy/tree";
import type { TaxonomyNodeDTO, TaxonomyTreeDTO } from "@/lib/taxonomy/types";

interface CategoryDetailViewProps {
  slug: string;
  title: string;
  subtitle: string;
  heroImg: string;
  initialState: DiscoveryFilterState;
  initialResult: DiscoverySearchResult;
  initialError?: string | null;
  taxonomyTree: TaxonomyTreeDTO;
}

export function CategoryDetailView({
  slug,
  title,
  subtitle,
  heroImg,
  initialState,
  initialResult,
  initialError = null,
  taxonomyTree,
}: CategoryDetailViewProps) {
  const rawSlug = slug.toLowerCase();
  const [liveTotal, setLiveTotal] = useState(initialResult.total);

  useEffect(() => {
    setLiveTotal(initialResult.total);
  }, [initialResult.total, rawSlug]);

  const treeNodeMap = useMemo(() => {
    const map = new Map<string, TaxonomyNodeDTO>();
    for (const n of taxonomyTree.nodes) {
      map.set(n.id, n);
    }
    return map;
  }, [taxonomyTree.nodes]);

  const matchedTreeNode = useMemo(
    () =>
      taxonomyTree.nodes.find((n) => n.slug.toLowerCase() === rawSlug) ?? null,
    [taxonomyTree.nodes, rawSlug]
  );

  useEffect(() => {
    trackClientAnalyticsEvent({
      eventName: "category_view",
      categoryId: matchedTreeNode?.id ?? null,
      metadata: { categorySlug: rawSlug },
    });
  }, [rawSlug, matchedTreeNode?.id]);

  const ancestorBreadcrumb = useMemo(
    () => (matchedTreeNode ? getAncestorChain(matchedTreeNode.id, treeNodeMap) : []),
    [matchedTreeNode, treeNodeMap]
  );

  const childNavNodes = useMemo(
    () =>
      matchedTreeNode
        ? taxonomyTree.nodes.filter(
            (n) => n.parentId === matchedTreeNode.id && n.isActive
          )
        : [],
    [taxonomyTree.nodes, matchedTreeNode]
  );

  const safeHeroImg = (
    sanitizePublicMediaUrl(heroImg, DEFAULT_CATEGORY_HERO_IMAGE) ||
    DEFAULT_CATEGORY_HERO_IMAGE
  ).replace(/["\\()]/g, encodeURIComponent);

  return (
    <>
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="container-wide" style={{ padding: "18px 0 12px" }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb">
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <Link href="/#categories">Categories</Link>
            {ancestorBreadcrumb.length > 0 ? (
              ancestorBreadcrumb.map((crumb, idx) => {
                const isLast = idx === ancestorBreadcrumb.length - 1;
                return (
                  <span
                    key={crumb.id}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                  >
                    <ChevronRight size={11} />
                    {isLast ? (
                      <span style={{ color: "var(--ink)", fontWeight: 600 }}>
                        {crumb.name}
                      </span>
                    ) : (
                      <Link href={`/category/${crumb.slug}`}>{crumb.name}</Link>
                    )}
                  </span>
                );
              })
            ) : (
              <span
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <ChevronRight size={11} />
                <span style={{ color: "var(--ink)", fontWeight: 600 }}>
                  {title}
                </span>
              </span>
            )}
          </nav>

          {childNavNodes.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              {childNavNodes.map((child) => (
                <Link
                  key={child.id}
                  href={`/category/${child.slug}`}
                  className="button button--light button--sm"
                >
                  {child.name}
                  {typeof child.productCount === "number"
                    ? ` (${child.productCount})`
                    : ""}
                </Link>
              ))}
            </div>
          )}
        </div>

        <section
          style={{
            position: "relative",
            minHeight: 210,
            background: `linear-gradient(to right, rgba(20, 18, 14, 0.88), rgba(20, 18, 14, 0.55)), url("${safeHeroImg}") center/cover no-repeat`,
            color: "#fff",
            borderRadius: "var(--radius-lg)",
            overflow: "hidden",
            margin: "0 auto 32px",
            display: "flex",
            alignItems: "center",
          }}
          className="container-wide"
        >
          <div style={{ padding: "36px 36px", maxWidth: 680 }}>
            <span
              style={{
                fontSize: 10,
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: "var(--gold)",
                fontWeight: 800,
                display: "block",
                marginBottom: 8,
              }}
            >
              Curated Nagpur Showrooms · {liveTotal} Piece
              {liveTotal === 1 ? "" : "s"} Available
            </span>
            <h1
              style={{
                fontSize: "clamp(26px, 3.2vw, 38px)",
                margin: "0 0 10px",
                color: "#fff",
                fontFamily: "var(--font-serif)",
              }}
            >
              {title}
            </h1>
            <p style={{ fontSize: 13.5, color: "#ded7cc", margin: 0, lineHeight: 1.6 }}>
              {subtitle}
            </p>
          </div>
        </section>

        <section className="container-wide">
          <h2 className="sr-only">Catalogue Listings in {title}</h2>
          <CatalogueExplorer
            mode="category"
            lockedCategorySlug={rawSlug}
            initialState={initialState}
            initialResult={initialResult}
            initialError={initialError}
            taxonomyTree={taxonomyTree}
            onTotalChange={setLiveTotal}
          />
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
