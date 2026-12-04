import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BadgeCheck, ChevronRight, FileCheck2, ShieldAlert, Store } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildCanonicalUrl } from "@/lib/seo/canonical";
import { getSiteUrl } from "@/lib/seo/config";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export function generateMetadata(): Metadata {
  const canonicalUrl = buildCanonicalUrl("/guides/seller-verification", getSiteUrl());
  return {
    title: "Seller Verification Process",
    description:
      "How AURIVON reviews jeweller onboarding applications, showroom KYC documents, and active branch status before public storefront activation.",
    alternates: { canonical: canonicalUrl },
  };
}

export default function SellerVerificationGuidePage() {
  return (
    <>
      <JsonLd
        id="jsonld-seller-verification-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Help Centre", pathOrUrl: "/help" },
          { name: "Seller Verification", pathOrUrl: "/guides/seller-verification" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 64 }}>
        <div className="container-wide" style={{ paddingTop: 22 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 18 }}>
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <Link href="/help">Help Centre</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Seller Verification</span>
          </nav>

          <div className="section-header" style={{ marginBottom: 28 }}>
            <div className="section-header-copy">
              <span className="kicker">Marketplace Trust Architecture</span>
              <h1 style={{ margin: 0, fontSize: "clamp(28px, 3.5vw, 40px)" }}>
                How Showrooms Are Verified on AURIVON
              </h1>
              <p>
                Only showrooms reviewed and approved by Platform Administration appear publicly in AURIVON search, categories, collections, and order flows.
              </p>
            </div>
            <Link href="/shops" className="text-link">
              Browse Verified Jewellers <ArrowRight size={13} />
            </Link>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: 20, marginBottom: 28 }}>
            <section className="panel" style={{ padding: 22 }}>
              <div className="help-icon-box"><FileCheck2 size={20} /></div>
              <h2 style={{ fontSize: 18, marginBottom: 8 }}>1. KYC &amp; Business Documentation</h2>
              <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
                Prospective sellers submit their legal business name, trade display name, owner or authorised representative details, address, and supporting business registration documents (such as GSTIN, PAN, and BIS registration numbers where applicable).
              </p>
            </section>

            <section className="panel" style={{ padding: 22 }}>
              <div className="help-icon-box"><Store size={20} /></div>
              <h2 style={{ fontSize: 18, marginBottom: 8 }}>2. Active Showroom Branch Check</h2>
              <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
                Every storefront must configure at least one active physical showroom branch profile before administrative activation is permitted, ensuring genuine local accountability.
              </p>
            </section>

            <section className="panel" style={{ padding: 22 }}>
              <div className="help-icon-box"><BadgeCheck size={20} /></div>
              <h2 style={{ fontSize: 18, marginBottom: 8 }}>3. Admin Gating &amp; Ongoing Moderation</h2>
              <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
                Platform governance teams approve, restrict, or suspend non-compliant listings and storefronts with immutable audit logs. Suspended or unverified shops are automatically hidden from public discovery.
              </p>
            </section>
          </div>

          <section className="panel" style={{ padding: 22 }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
              <ShieldAlert size={20} color="var(--gold-dark)" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <h2 style={{ fontSize: 16, marginBottom: 4 }}>Clear Responsibility Boundary</h2>
                <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7, margin: 0 }}>
                  Platform verification checks showroom business identity and onboarding records; AURIVON does not act as an assaying laboratory. Participating jewellers remain directly responsible for physical hallmarking, gemological certification, invoices, and after-sales commitments on the items they sell.
                </p>
              </div>
            </div>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
