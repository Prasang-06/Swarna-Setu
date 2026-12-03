import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Cookie, ShieldCheck, Sparkles, Store, Truck } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildLegalMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export const metadata: Metadata = buildLegalMetadata({
  slug: "policies",
  title: "Marketplace Policies",
  description:
    "AURIVON verification gating, Direct Buy vs quotation rules, Shop & Collect, Home Delivery, and listing moderation policies.",
});

export default function MarketplacePoliciesPage() {
  return (
    <>
      <JsonLd
        id="jsonld-legal-policies-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Marketplace Policies", pathOrUrl: "/legal/policies" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="page-heading">
          <div className="pdp-breadcrumb">
            <Link href="/">Home</Link>
            <ChevronRight size={12} aria-hidden="true" />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Marketplace Policies</span>
          </div>

          <span className="hero-eyebrow" style={{ marginBottom: 6 }}>
            Platform Governance &amp; Operational Disclosures
          </span>
          <h1>Marketplace Policies &amp; Operational Disclosures</h1>
          <p style={{ color: "var(--muted)", maxWidth: 720, fontSize: 13, lineHeight: 1.8 }}>
            Transparency guidelines governing storefront verification, Direct Buy vs Request Quotation eligibility, fulfilment, and listing moderation on AURIVON.
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
            gap: 24,
            marginBottom: 36,
          }}
        >
          <div className="panel" style={{ padding: 24 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span className="badge badge--gold"><Store size={13} aria-hidden="true" /> Showroom Onboarding</span>
            </div>
            <h2 style={{ fontSize: 17, marginBottom: 8 }}>Verification Gating</h2>
            <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
              New jeweller accounts enter KYC review before activation. Only showrooms verified and activated by Platform Administration appear publicly in search, storefronts, or accept customer orders and enquiries.
            </p>
          </div>

          <div className="panel" style={{ padding: 24 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span className="badge badge--info"><Truck size={13} aria-hidden="true" /> Direct Buy &amp; Fulfilment</span>
            </div>
            <h2 style={{ fontSize: 17, marginBottom: 8 }}>Direct Purchase vs Showroom Quotations</h2>
            <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
              Ready-to-buy fixed-price artificial and non-gold items support Direct Buy checkout (Shop &amp; Collect or Shop &amp; Deliver when configured by the showroom). Gold, custom, and unpriced pieces retain itemized showroom quotations.
            </p>
          </div>

          <div className="panel" style={{ padding: 24 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span className="badge badge--success"><ShieldCheck size={13} aria-hidden="true" /> Inspection &amp; Handover</span>
            </div>
            <h2 style={{ fontSize: 17, marginBottom: 8 }}>Weight &amp; Assay Verification</h2>
            <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
              Showroom Collection orders verify physical condition, gross/net scale weight, and any BIS/HUID markings prior to single-use passcode handover. Home Delivery shipments require recipient OTP confirmation where enabled.
            </p>
          </div>

          <div className="panel" style={{ padding: 24 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span className="badge badge--gold"><Sparkles size={13} aria-hidden="true" /> Listing Integrity</span>
            </div>
            <h2 style={{ fontSize: 17, marginBottom: 8 }}>Neutral Ranking &amp; Moderation</h2>
            <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
              Public discovery enforces inventory visibility rules cleanly and supports administrative moderation (active, draft, archived states) backed by append-only audit logging.
            </p>
          </div>

          <div className="panel" style={{ padding: 24 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span className="badge badge--info"><Cookie size={13} aria-hidden="true" /> Privacy &amp; Trackers</span>
            </div>
            <h2 style={{ fontSize: 17, marginBottom: 8 }}>Consent-Gated Analytics</h2>
            <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
              Optional analytics and campaign attribution operate strictly under opt-in user consent without collecting sensitive personal fields. Manage your consent choices anytime from the footer or <Link href="/legal/privacy" style={{ color: "var(--gold-dark)", textDecoration: "underline" }}>Privacy Policy</Link>.
            </p>
          </div>
        </div>
      </main>

      <SiteFooter />
    </>
  );
}
