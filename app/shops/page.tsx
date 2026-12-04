import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { listPublicShopsAction } from "@/actions/shops";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildCanonicalUrl } from "@/lib/seo/canonical";
import { getSiteUrl } from "@/lib/seo/config";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";
import { ShopsDirectoryView } from "./shops-directory-view";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  const canonicalUrl = buildCanonicalUrl("/shops", getSiteUrl());
  return {
    title: "Verified Jewellers Directory",
    description:
      "Browse KYC-verified neighbourhood jewellery showrooms on AURIVON. Compare collections, showroom locations, branches, and contact each jeweller directly.",
    alternates: {
      canonical: canonicalUrl,
    },
  };
}

export default async function ShopsDirectoryPage() {
  const shopsRes = await listPublicShopsAction();
  const shops = shopsRes.success ? shopsRes.data : [];
  const loadError = shopsRes.success
    ? null
    : shopsRes.error.message || "Unable to load verified jewellers right now.";

  return (
    <>
      <JsonLd
        id="jsonld-shops-directory-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Verified Jewellers", pathOrUrl: "/shops" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="container-wide" style={{ paddingTop: 22 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 18 }}>
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Verified Jewellers</span>
          </nav>

          <ShopsDirectoryView initialShops={shops} initialError={loadError} />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
