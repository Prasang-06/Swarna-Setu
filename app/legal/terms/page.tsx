import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, ShieldAlert } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildLegalMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export const metadata: Metadata = buildLegalMetadata({
  slug: "terms",
  title: "Terms & Conditions",
  description:
    "AURIVON Terms & Conditions covering verified jeweller storefronts, Direct Buy orders, showroom quotations, Shop & Collect, and Shop & Deliver.",
});

export default function TermsOfUsePage() {
  return (
    <>
      <JsonLd
        id="jsonld-legal-terms-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Terms & Conditions", pathOrUrl: "/legal/terms" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="page-heading">
          <div className="pdp-breadcrumb">
            <Link href="/">Home</Link>
            <ChevronRight size={12} aria-hidden="true" />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Terms &amp; Conditions</span>
          </div>

          <span className="hero-eyebrow" style={{ marginBottom: 6 }}>
            Pre-Launch Marketplace Agreement · Draft Pending Counsel Approval
          </span>
          <h1>Terms &amp; Conditions of Platform Use</h1>
          <p style={{ color: "var(--muted)", maxWidth: 740, fontSize: 13, lineHeight: 1.8 }}>
            Draft terms governing use of AURIVON (https://aurivon.in). Commercial liability clauses and policies marked below reflect technical workflows and require final founder sign-off and review by qualified Indian legal counsel before public launch.
          </p>
        </div>

        <div className="demo-banner" style={{ marginBottom: 28 }}>
          <ShieldAlert size={18} aria-hidden="true" />
          <div>
            <strong>Legal Counsel Review Notice:</strong> These Terms &amp; Conditions have{" "}
            <strong>not yet been legally approved by qualified Indian legal counsel</strong>. Every
            clause marked <code>[Founder Decision Required]</code> remains open pending founder authorization under Indian E-Commerce, Consumer Protection, and Contract laws.
          </div>
        </div>

        <div className="panel" style={{ padding: "28px 32px" }}>
          <article style={{ display: "flex", flexDirection: "column", gap: 22, fontSize: 13, lineHeight: 1.8, color: "var(--ink)" }}>
            <section>
              <h2 style={{ fontSize: 17, marginBottom: 6, color: "var(--ink)" }}>
                1. Marketplace Intermediary Role &amp; Storefronts
              </h2>
              <p>
                AURIVON operates an online multi-vendor marketplace connecting customers with independent verified jeweller storefronts. Each participating showroom is solely responsible for the lawful sale, GST compliance, physical hallmarking, and fulfilment of jewellery listed under its storefront. [Founder Decision Required: Insert registered entity name, CIN, and intermediary classification under IT Act / E-Commerce Rules.]
              </p>
            </section>

            <section>
              <h2 style={{ fontSize: 17, marginBottom: 6, color: "var(--ink)" }}>
                2. Seller Responsibilities, Descriptions &amp; Authenticity
              </h2>
              <p>
                Showrooms must submit accurate KYC records prior to verification and maintain truthful listings—including net/gross weight, metal type, purity, BIS hallmark / HUID information (where applicable), pricing mode, stock availability, and fulfilment eligibility. Showrooms may not fabricate discounts, certifications, or origin claims.
              </p>
            </section>

            <section>
              <h2 style={{ fontSize: 17, marginBottom: 6, color: "var(--ink)" }}>
                3. Purchasing Modes: Direct Buy, Quotations &amp; Custom Orders
              </h2>
              <ul style={{ paddingLeft: 18, margin: 0, display: "grid", gap: 6 }}>
                <li><strong>Direct Buy Transactions:</strong> Eligible ready-to-buy artificial, fashion, silver, and other seller-enabled non-gold pieces with confirmed prices and available tracked inventory may be added to your bag and checked out directly.</li>
                <li><strong>Request Quotation Transactions:</strong> Fine gold, dynamic metal-rate, unpriced, and high-value pieces operate via formal Request Quotation. A showroom quotation is binding only during its stated validity window and upon formal acceptance/order conversion.</li>
                <li><strong>Custom Jewellery Orders:</strong> Made-to-order and custom design requests cannot be directly checked out prior to design consultation and formal itemized quotation acceptance.</li>
              </ul>
            </section>

            <section>
              <h2 style={{ fontSize: 17, marginBottom: 6, color: "var(--ink)" }}>
                4. Fulfilment: Shop &amp; Collect and Shop &amp; Deliver
              </h2>
              <p>
                Products configured for showroom collection (Shop &amp; Collect) generate a collection passcode for physical in-store counter handover. Products marked eligible for Home Delivery (Shop &amp; Deliver) from delivery-enabled showrooms compute shipping strictly from showroom-configured rates and serviceable PIN codes; inventory is permanently deducted upon verified collection passcode or delivery OTP confirmation.
              </p>
            </section>

            <section>
              <h2 style={{ fontSize: 17, marginBottom: 6, color: "var(--ink)" }}>
                5. Pricing, Benchmark Rates &amp; Payment Status
              </h2>
              <p>
                Indicative metal calculations displayed alongside dynamic listings reflect admin-configured benchmark bullion rates and do not lock final transaction rates without an active quotation or confirmed checkout snapshot. Online gateway payments require active merchant provider configuration (`PAYMENT_PROVIDER_KEY` / `PAYMENT_PROVIDER_SECRET`); when unconfigured, orders remain pending showroom/authorised settlement verification and no automated payment capture is simulated.
              </p>
            </section>

            <section>
              <h2 style={{ fontSize: 17, marginBottom: 6, color: "var(--ink)" }}>
                6. Cancellations, Returns, Refunds &amp; Inspection
              </h2>
              <p>
                Customers retain the right to inspect weight, purity inscriptions, and physical condition during Shop &amp; Collect counter handover or OTP-verified Shop &amp; Deliver receipt. Cancellation requests and refund escalations are logged per order in your Customer Account. [Founder Decision Required: Finalize cancellation cut-off windows, custom-order non-refundability terms, damaged-in-transit return windows, and transit insurance limits per carrier agreement.]
              </p>
            </section>

            <section>
              <h2 style={{ fontSize: 17, marginBottom: 6, color: "var(--ink)" }}>
                7. Disputes, Platform Responsibilities &amp; Account Termination
              </h2>
              <p>
                Customers and showrooms may open formal order disputes or log issues via the <Link href="/legal/grievance" style={{ color: "var(--gold-dark)", textDecoration: "underline" }}>Grievance Redressal Desk</Link>. AURIVON reserves the right to suspend or revoke accounts, hide non-compliant listings, and freeze storefront selling privileges—all recorded in an immutable audit trail—upon fraud, policy violations, or suspension directives.
              </p>
            </section>

            <section>
              <h2 style={{ fontSize: 17, marginBottom: 6, color: "var(--ink)" }}>
                8. Governing Law &amp; Jurisdiction
              </h2>
              <p>
                Subject to the laws of India. [Founder Decision Required: Confirm exclusive court jurisdiction city/seat and arbitration clause following legal counsel review.]
              </p>
            </section>
          </article>
        </div>
      </main>

      <SiteFooter />
    </>
  );
}
