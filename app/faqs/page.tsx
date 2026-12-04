import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildCanonicalUrl } from "@/lib/seo/canonical";
import { getSiteUrl } from "@/lib/seo/config";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export function generateMetadata(): Metadata {
  const canonicalUrl = buildCanonicalUrl("/faqs", getSiteUrl());
  return {
    title: "Frequently Asked Questions (FAQs)",
    description:
      "Answers to common questions about buying ready-to-buy jewellery, requesting quotations, showroom verification, collection, delivery, and support on AURIVON.",
    alternates: { canonical: canonicalUrl },
  };
}

const FAQ_GROUPS = [
  {
    category: "Shopping, Pricing & Budgets",
    items: [
      {
        q: "Why do some pieces show Buy Now while others show Request Quotation?",
        a: "AURIVON supports two transparent purchase flows. Eligible fixed-price fashion, artificial, and non-gold items allow instant Add to Cart and Buy Now checkout. High-value fine gold, bespoke pieces, and items marked for showroom quoting allow you to submit a direct Request Quotation to receive an itemized showroom offer before committing.",
      },
      {
        q: "How does Shop by Budget work with quotation-only items?",
        a: "Budget filters (such as Under ₹5,000, Under ₹25,000, or Under ₹50,000) match listings that have an active visible price within your chosen range. Quotation-only items without a published price are intentionally excluded from fixed-price budget ranges rather than showing estimated or misleading numbers.",
      },
      {
        q: "Can I compare jewellery from different Nagpur jewellers side-by-side?",
        a: "Yes. Tap the scale icon on any product card to add pieces from different verified showrooms into your Comparison Matrix (/compare) and inspect weights, materials, purity labels, and pricing side by side.",
      },
    ],
  },
  {
    category: "Showrooms & Verification",
    items: [
      {
        q: "Are all jewellers on AURIVON verified?",
        a: "Every public storefront on AURIVON undergoes administrative KYC verification — covering legal/trade identity, GSTIN/PAN/BIS registration metadata where applicable, and verified active showroom branch details — before becoming visible to customers.",
      },
      {
        q: "Does AURIVON itself hallmarked-certify or insure jewellery?",
        a: "No. AURIVON is a discovery, quotation, and order coordination platform connecting you with participating jewellers. Individual jewellers are responsible for the physical assay, BIS HUID hallmark stamps, gemological certificates, and invoices supplied directly with their products.",
      },
    ],
  },
  {
    category: "Collection, Delivery & Support",
    items: [
      {
        q: "How do Shop & Collect and Shop & Deliver work?",
        a: "Every Direct Buy item clearly displays its enabled fulfilment options. Shop & Collect lets you inspect the item and confirm pickup at the showroom counter using a single-use collection passcode. Shop & Deliver is available on items where the individual showroom has configured delivery lead times and service zones.",
      },
      {
        q: "Where can I report a discrepancy, dispute, or support issue?",
        a: "You can track orders from /customer/orders, review quotation threads from /customer/bookings, or raise an official timestamped ticket on our Grievance Redressal Desk (/legal/grievance).",
      },
    ],
  },
];

export default function FaqsPage() {
  return (
    <>
      <JsonLd
        id="jsonld-faqs-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "FAQs", pathOrUrl: "/faqs" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 64 }}>
        <div className="container-wide" style={{ paddingTop: 22 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 18 }}>
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <Link href="/help">Help Centre</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>FAQs</span>
          </nav>

          <div className="section-header" style={{ marginBottom: 28 }}>
            <div className="section-header-copy">
              <span className="kicker">Frequently Asked Questions</span>
              <h1 style={{ margin: 0, fontSize: "clamp(28px, 3.5vw, 40px)" }}>
                Customer FAQs
              </h1>
              <p>
                Clear answers about browsing independent jewellers, Direct Buy checkout, quotations, fulfilment, and marketplace trust.
              </p>
            </div>
            <Link href="/legal/grievance" className="text-link">
              Need direct support? <ArrowRight size={13} />
            </Link>
          </div>

          <div style={{ display: "grid", gap: 24 }}>
            {FAQ_GROUPS.map((group) => (
              <section key={group.category} className="panel" style={{ padding: 24 }}>
                <h2 style={{ fontSize: 20, marginBottom: 16, color: "var(--gold-dark)" }}>
                  {group.category}
                </h2>
                <div style={{ display: "grid", gap: 18 }}>
                  {group.items.map((item) => (
                    <div
                      key={item.q}
                      style={{
                        borderTop: "1px solid var(--line)",
                        paddingTop: 14,
                      }}
                    >
                      <h3 style={{ fontSize: 15.5, marginBottom: 6, color: "var(--ink)" }}>
                        {item.q}
                      </h3>
                      <p style={{ fontSize: 13.5, color: "var(--muted)", lineHeight: 1.7, margin: 0 }}>
                        {item.a}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
