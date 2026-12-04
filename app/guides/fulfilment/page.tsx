import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronRight, MapPin, ShieldCheck, Store, Truck } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildCanonicalUrl } from "@/lib/seo/canonical";
import { getSiteUrl } from "@/lib/seo/config";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export function generateMetadata(): Metadata {
  const canonicalUrl = buildCanonicalUrl("/guides/fulfilment", getSiteUrl());
  return {
    title: "Shop & Collect & Delivery Guide",
    description:
      "Understand how Shop & Collect showroom counter pickup and Shop & Deliver home delivery work for eligible AURIVON orders.",
    alternates: { canonical: canonicalUrl },
  };
}

export default function FulfilmentGuidePage() {
  return (
    <>
      <JsonLd
        id="jsonld-fulfilment-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Help Centre", pathOrUrl: "/help" },
          { name: "Fulfilment Guide", pathOrUrl: "/guides/fulfilment" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 64 }}>
        <div className="container-wide" style={{ paddingTop: 22 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 18 }}>
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <Link href="/help">Help Centre</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Shop &amp; Collect vs Delivery</span>
          </nav>

          <div className="section-header" style={{ marginBottom: 28 }}>
            <div className="section-header-copy">
              <span className="kicker">Fulfilment &amp; Handover</span>
              <h1 style={{ margin: 0, fontSize: "clamp(28px, 3.5vw, 40px)" }}>
                Shop &amp; Collect and Delivery Guide
              </h1>
              <p>
                Every item clearly displays the fulfilment methods supported by its showroom before checkout or enquiry.
              </p>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: 22, marginBottom: 28 }}>
            <section className="panel" style={{ padding: 24 }}>
              <div className="help-icon-box"><Store size={20} /></div>
              <h2 style={{ fontSize: 19, marginBottom: 10 }}>Option 1: Shop &amp; Collect (In-Store Counter)</h2>
              <p style={{ fontSize: 13.5, color: "var(--muted)", lineHeight: 1.7 }}>
                Reserve or complete a Direct Buy order and pick up directly at the jeweller&apos;s designated showroom branch.
              </p>
              <ul style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.8, paddingLeft: 18, marginTop: 10 }}>
                <li>Inspect weight, finish, and physical condition at the counter before final handover.</li>
                <li>Receive a single-use collection passcode verified by the showroom team on pickup.</li>
                <li>Branch address and opening hours are displayed clearly on your order confirmation.</li>
              </ul>
            </section>

            <section className="panel" style={{ padding: 24 }}>
              <div className="help-icon-box"><Truck size={20} /></div>
              <h2 style={{ fontSize: 19, marginBottom: 10 }}>Option 2: Shop &amp; Deliver (Where Configured)</h2>
              <p style={{ fontSize: 13.5, color: "var(--muted)", lineHeight: 1.7 }}>
                When a participating showroom enables delivery for a product, you can enter a saved delivery address during Direct Buy checkout.
              </p>
              <ul style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.8, paddingLeft: 18, marginTop: 10 }}>
                <li>Delivery eligibility, lead time (in days), and service zones are set per product by the seller.</li>
                <li>Your address details are recorded securely as an immutable delivery snapshot on the order.</li>
                <li>Track fulfilment updates and recipient OTP confirmation (where enabled) inside My Orders.</li>
              </ul>
            </section>
          </div>

          <section className="panel" style={{ padding: 22 }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
              <ShieldCheck size={20} color="var(--gold-dark)" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <h2 style={{ fontSize: 16, marginBottom: 4 }}>Transparent Operational Disclosure</h2>
                <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7, margin: 0 }}>
                  Live courier dispatch and online payment capture require configured production gateway and courier provider credentials. Jewellery specifications, invoices, and packaging are issued directly by the fulfilling showroom.
                </p>
              </div>
            </div>
            <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Link href="/customer/orders" className="button button--light button--sm">
                View My Orders <ArrowRight size={13} />
              </Link>
              <Link href="/shops" className="button button--gold button--sm">
                <MapPin size={13} /> Browse Participating Showrooms
              </Link>
            </div>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
