import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronRight, Sparkles } from "lucide-react";
import { getHomepageDiscoveryDataAction } from "@/actions/discovery";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { JewelleryImage } from "@/components/ui/jewellery-image";
import { CURATED_COLLECTION_DEFINITIONS, PRICE_BUDGET_TIERS } from "@/lib/discovery/navigation";
import { buildCanonicalUrl } from "@/lib/seo/canonical";
import { getSiteUrl } from "@/lib/seo/config";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  const canonicalUrl = buildCanonicalUrl("/collections", getSiteUrl());
  return {
    title: "Curated Jewellery Collections",
    description:
      "Explore Daily Wear, Bridal Wedding, Festive, Modern Minimal, Traditional Heritage, Gifting, and Under ₹50K edits from verified Nagpur jewellers.",
    alternates: {
      canonical: canonicalUrl,
    },
  };
}

export default async function CollectionsIndexPage() {
  const homeRes = await getHomepageDiscoveryDataAction();
  const curatedFromDb = homeRes.success ? homeRes.data.curatedCollections ?? [] : [];
  const countBySlug = new Map(
    curatedFromDb.map((item) => [item.slug, item.productCount])
  );

  return (
    <>
      <JsonLd
        id="jsonld-collections-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Collections", pathOrUrl: "/collections" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 64 }}>
        <div className="container-wide" style={{ paddingTop: 22 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 18 }}>
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Collections</span>
          </nav>

          <div className="section-header" style={{ marginBottom: 28 }}>
            <div className="section-header-copy">
              <span className="kicker">Multi-Showroom Merchandising</span>
              <h1 style={{ margin: 0, fontSize: "clamp(28px, 3.6vw, 42px)" }}>
                Curated Jewellery Collections
              </h1>
              <p>
                Cohesive edits organized by occasion, craft tradition, and budget across verified independent showrooms.
              </p>
            </div>
            <Link href="/search" className="text-link">
              Full Catalogue Filter <ArrowRight size={13} />
            </Link>
          </div>

          <div className="collections-showcase-grid">
            {CURATED_COLLECTION_DEFINITIONS.map((col) => {
              const liveCount = countBySlug.get(col.slug);
              return (
                <Link key={col.slug} href={col.href} className="collection-feature-card">
                  <div className="collection-feature-media">
                    <JewelleryImage
                      src={col.heroImage}
                      alt={col.title}
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                    />
                  </div>
                  <div className="collection-feature-body">
                    <span className="collection-feature-eyebrow">{col.eyebrow}</span>
                    <h2>{col.title}</h2>
                    <p>{col.description}</p>
                    <div className="collection-feature-foot">
                      <span>
                        {typeof liveCount === "number" && liveCount > 0
                          ? `${liveCount} curated match${liveCount === 1 ? "" : "es"}`
                          : "Browse edit"}
                      </span>
                      <ArrowRight size={14} />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>

          <section className="budget-strip-panel" style={{ marginTop: 42 }}>
            <div className="section-header" style={{ marginBottom: 18 }}>
              <div className="section-header-copy">
                <span className="kicker">Price-Led Discovery</span>
                <h2 style={{ fontSize: "clamp(22px, 2.5vw, 30px)" }}>Shop by Budget</h2>
              </div>
              <Link href="/search" className="text-link">
                Custom Price Range <ArrowRight size={13} />
              </Link>
            </div>
            <div className="budget-tier-grid">
              {PRICE_BUDGET_TIERS.map((tier) => (
                <Link key={tier.slug} href={tier.href} className="budget-tier-card">
                  <strong>{tier.label}</strong>
                  <span>{tier.description}</span>
                </Link>
              ))}
            </div>
          </section>

          <div className="panel" style={{ marginTop: 32, padding: 22 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
              <div>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 800, color: "var(--gold-dark)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
                  <Sparkles size={13} /> Bespoke Jewellers
                </div>
                <h3 style={{ margin: "4px 0 4px", fontSize: 20 }}>
                  Looking for a custom heirloom piece?
                </h3>
                <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
                  Share reference details and connect directly with verified Nagpur goldsmiths.
                </p>
              </div>
              <Link href="/custom-request" className="button button--gold button--sm">
                Custom Design Studio <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
