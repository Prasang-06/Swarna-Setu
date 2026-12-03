import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Scale, ShieldCheck, Store, Award } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildLegalMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export const metadata: Metadata = buildLegalMetadata({
  slug: "about",
  title: "About AURIVON",
  description:
    "Learn how AURIVON connects customers with verified local jewellery showrooms in Nagpur for transparent catalogue discovery and direct enquiries.",
});

export default function AboutPlatformPage() {
  return (
    <>
      <JsonLd
        id="jsonld-legal-about-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "About AURIVON", pathOrUrl: "/legal/about" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="page-heading">
          <div className="pdp-breadcrumb">
            <Link href="/">Home</Link>
            <ChevronRight size={12} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>About AURIVON</span>
          </div>

          <span className="hero-eyebrow" style={{ marginBottom: 6 }}>
            Nagpur Pilot Discovery &amp; Enquiry Platform
          </span>
          <h1>Fine Jewellery, Made Closer.</h1>
          <p style={{ color: "var(--muted)", maxWidth: 680, fontSize: 13, lineHeight: 1.8 }}>
            AURIVON connects customers with participating neighbourhood jewellery showrooms across Nagpur for digital catalogue discovery, direct showroom quotations, and in-person showroom inspection.
          </p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20, marginBottom: 36 }}>
          <div className="panel" style={{ padding: 24 }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, background: "var(--gold-soft)", color: "var(--gold-dark)", display: "grid", placeItems: "center", marginBottom: 14 }}>
              <Award size={22} />
            </div>
            <h2 style={{ fontSize: 17, marginBottom: 8 }}>Platform-Verified Showrooms</h2>
            <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
              Only jewellers reviewed and approved by Platform Administration appear publicly in the Nagpur discovery marketplace. Unverified or suspended showrooms remain hidden from public listings.
            </p>
          </div>

          <div className="panel" style={{ padding: 24 }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, background: "var(--gold-soft)", color: "var(--gold-dark)", display: "grid", placeItems: "center", marginBottom: 14 }}>
              <Scale size={22} />
            </div>
            <h2 style={{ fontSize: 17, marginBottom: 8 }}>Specification-First Discovery</h2>
            <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
              Browse jewellery specifications—including weight, category, availability status, and optional purity or hallmark attributes declared by each showroom—and request an itemized quotation directly.
            </p>
          </div>

          <div className="panel" style={{ padding: 24 }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, background: "var(--gold-soft)", color: "var(--gold-dark)", display: "grid", placeItems: "center", marginBottom: 14 }}>
              <Store size={22} />
            </div>
            <h2 style={{ fontSize: 17, marginBottom: 8 }}>In-Person Showroom Evaluation</h2>
            <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
              Every customer enquiry and custom design request routes directly to the chosen showroom team so details, live weights, assay marks, and commercial terms can be finalized directly in store.
            </p>
          </div>
        </div>

        <div className="panel" style={{ marginBottom: 36 }}>
          <div className="panel-head">
            <div>
              <h2>How the MVP Pilot Works</h2>
              <p>From digital discovery to direct showroom consultation</p>
            </div>
          </div>
          <div className="panel-body">
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
                <span className="badge badge--gold" style={{ fontSize: 14, minWidth: 28, height: 28, borderRadius: "50%", display: "grid", placeItems: "center" }}>1</span>
                <div>
                  <strong style={{ fontSize: 14, display: "block" }}>Discover Verified Nagpur Showrooms</strong>
                  <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                    Explore local jewellery showrooms and active pieces across Nagpur without fabricated pricing estimates.
                  </p>
                </div>
              </div>

              <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
                <span className="badge badge--gold" style={{ fontSize: 14, minWidth: 28, height: 28, borderRadius: "50%", display: "grid", placeItems: "center" }}>2</span>
                <div>
                  <strong style={{ fontSize: 14, display: "block" }}>Submit Product or Custom Design Enquiries</strong>
                  <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                    Send a saved-record enquiry or bespoke brief directly to the jeweller&apos;s workspace with instant tracking.
                  </p>
                </div>
              </div>

              <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
                <span className="badge badge--gold" style={{ fontSize: 14, minWidth: 28, height: 28, borderRadius: "50%", display: "grid", placeItems: "center" }}>3</span>
                <div>
                  <strong style={{ fontSize: 14, display: "block" }}>Review Showroom Response &amp; Visit In Person</strong>
                  <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                    Track enquiry statuses (<em>pending</em>, <em>in review</em>, <em>quoted</em>, <em>closed</em>) or complete Direct Buy orders for eligible artificial and non-gold pieces with Showroom Collection or configured Home Delivery.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="demo-banner">
          <ShieldCheck size={18} />
          <div>
            <strong>Pre-Launch Operations Notice:</strong>
            Direct Buy checkout is supported for eligible ready-to-buy non-gold items alongside Showroom Quotations and Custom Requests. Online payment gateway settlement and courier carrier integrations remain subject to production provider credentials and founder commercial sign-off before public launch.
          </div>
        </div>
      </main>

      <SiteFooter />
    </>
  );
}
