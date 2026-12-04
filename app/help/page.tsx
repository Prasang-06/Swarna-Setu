import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  BookOpen,
  ChevronRight,
  HelpCircle,
  MessageSquareText,
  PackageCheck,
  Ruler,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
} from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildCanonicalUrl } from "@/lib/seo/canonical";
import { getSiteUrl } from "@/lib/seo/config";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export function generateMetadata(): Metadata {
  const canonicalUrl = buildCanonicalUrl("/help", getSiteUrl());
  return {
    title: "Help Centre & How AURIVON Works",
    description:
      "Learn how to shop ready-to-buy jewellery or request itemized showroom quotations, compare jewellers, verify sellers, and track orders on AURIVON.",
    alternates: { canonical: canonicalUrl },
  };
}

export default function HelpCentrePage() {
  return (
    <>
      <JsonLd
        id="jsonld-help-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Help Centre", pathOrUrl: "/help" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 64 }}>
        <div className="container-wide" style={{ paddingTop: 22 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 18 }}>
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Help Centre</span>
          </nav>

          <div className="section-header" style={{ marginBottom: 28 }}>
            <div className="section-header-copy">
              <span className="kicker">Customer Support &amp; Marketplace Guide</span>
              <h1 style={{ margin: 0, fontSize: "clamp(28px, 3.5vw, 40px)" }}>
                How AURIVON Works &amp; Customer Help
              </h1>
              <p>
                Everything you need to browse verified Nagpur showrooms, shop eligible items directly, request quotations for gold or bespoke jewellery, and track your orders.
              </p>
            </div>
            <Link href="/faqs" className="text-link">
              View All FAQs <ArrowRight size={13} />
            </Link>
          </div>

          <div className="help-topic-grid" style={{ marginBottom: 34 }}>
            <div className="panel" style={{ padding: 22 }}>
              <div className="help-icon-box"><ShoppingBag size={20} /></div>
              <h2 style={{ fontSize: 18, marginBottom: 6 }}>How to Shop (Buy Now vs Quotation)</h2>
              <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7, marginBottom: 14 }}>
                Eligible ready-to-buy artificial, silver, and fixed-price listings display <strong>Add to Cart</strong> and <strong>Buy Now</strong>. Fine gold and quotation-only pieces allow you to submit a <strong>Request Quotation</strong> directly to the showroom.
              </p>
              <Link href="/category/all" className="text-link">
                Browse All Jewellery <ArrowRight size={12} />
              </Link>
            </div>

            <div className="panel" style={{ padding: 22 }}>
              <div className="help-icon-box"><PackageCheck size={20} /></div>
              <h2 style={{ fontSize: 18, marginBottom: 6 }}>Shop &amp; Collect vs Delivery</h2>
              <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7, marginBottom: 14 }}>
                Inspect your order at a showroom counter with single-use passcode confirmation, or choose showroom delivery on items where the jeweller has enabled delivery.
              </p>
              <Link href="/guides/fulfilment" className="text-link">
                Read Fulfilment Guide <ArrowRight size={12} />
              </Link>
            </div>

            <div className="panel" style={{ padding: 22 }}>
              <div className="help-icon-box"><BadgeCheck size={20} /></div>
              <h2 style={{ fontSize: 18, marginBottom: 6 }}>Seller Verification Process</h2>
              <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7, marginBottom: 14 }}>
                Every public jeweller on AURIVON submits KYC documentation, showroom branch details, and business declarations reviewed by Platform Administration before activation.
              </p>
              <Link href="/guides/seller-verification" className="text-link">
                How We Verify Sellers <ArrowRight size={12} />
              </Link>
            </div>

            <div className="panel" style={{ padding: 22 }}>
              <div className="help-icon-box"><Ruler size={20} /></div>
              <h2 style={{ fontSize: 18, marginBottom: 6 }}>Ring Size &amp; Measurements</h2>
              <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7, marginBottom: 14 }}>
                Convert your diameter or circumference into standard Indian ring sizes (Sizes 8–22) before placing a Direct Buy order or requesting custom sizing.
              </p>
              <Link href="/guides/ring-size" className="text-link">
                Open Ring Size Guide <ArrowRight size={12} />
              </Link>
            </div>

            <div className="panel" style={{ padding: 22 }}>
              <div className="help-icon-box"><BookOpen size={20} /></div>
              <h2 style={{ fontSize: 18, marginBottom: 6 }}>Jewellery Care Guide</h2>
              <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7, marginBottom: 14 }}>
                Practical storage and cleaning tips tailored to 22K gold, diamond settings, 925 sterling silver, gemstones, pearls, and fashion jewellery.
              </p>
              <Link href="/guides/jewellery-care" className="text-link">
                Read Care Instructions <ArrowRight size={12} />
              </Link>
            </div>

            <div className="panel" style={{ padding: 22 }}>
              <div className="help-icon-box"><ShieldCheck size={20} /></div>
              <h2 style={{ fontSize: 18, marginBottom: 6 }}>Grievance &amp; Support Desk</h2>
              <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7, marginBottom: 14 }}>
                Need help with an order, quotation response, or listing detail? Track updates in your Customer Account or log an official support &amp; grievance ticket.
              </p>
              <Link href="/legal/grievance" className="text-link">
                Contact Support Desk <ArrowRight size={12} />
              </Link>
            </div>
          </div>

          <section className="panel" style={{ padding: 24 }}>
            <h2 style={{ fontSize: 20, marginBottom: 14 }}>Quick Account Shortcuts</h2>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <Link href="/customer/orders" className="button button--light button--sm">
                <PackageCheck size={14} /> Track My Orders
              </Link>
              <Link href="/customer/bookings" className="button button--light button--sm">
                <MessageSquareText size={14} /> Track Enquiries &amp; Quotations
              </Link>
              <Link href="/shops" className="button button--light button--sm">
                <Store size={14} /> Directory of Verified Jewellers
              </Link>
              <Link href="/custom-request" className="button button--gold button--sm">
                <Sparkles size={14} /> Custom Design Studio
              </Link>
              <Link href="/faqs" className="button button--light button--sm">
                <HelpCircle size={14} /> Read FAQs
              </Link>
            </div>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
