import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, ShieldAlert } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildLegalMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";
import { CookiePreferencesTrigger } from "./cookie-preferences-trigger";
import { PrivacyRequestForm } from "./privacy-request-form";

export const metadata: Metadata = buildLegalMetadata({
  slug: "privacy",
  title: "Privacy Policy & Data Rights",
  description:
    "How AURIVON processes account data, showroom enquiries, orders, delivery addresses, cookies, and privacy requests.",
});

export default function PrivacyPolicyPage() {
  return (
    <>
      <JsonLd
        id="jsonld-legal-privacy-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Privacy Policy", pathOrUrl: "/legal/privacy" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="page-heading">
          <div className="pdp-breadcrumb">
            <Link href="/">Home</Link>
            <ChevronRight size={12} aria-hidden="true" />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Privacy Policy &amp; Data Rights</span>
          </div>

          <span className="hero-eyebrow" style={{ marginBottom: 6 }}>
            Pre-Launch Privacy Notice · Pending Qualified Legal Counsel Review
          </span>
          <h1>Privacy Policy &amp; Data Rights</h1>
          <p style={{ color: "var(--muted)", maxWidth: 740, fontSize: 13, lineHeight: 1.8 }}>
            This notice describes the actual personal data flows implemented across AURIVON ({" "}
            <a href="https://aurivon.in" style={{ color: "var(--gold-dark)", textDecoration: "underline" }}>
              aurivon.in
            </a>
            ). Final legal entity identifiers, retention durations, and DPO appointments marked below require formal founder sign-off and review by qualified Indian legal counsel prior to public commercial launch.
          </p>
        </div>

        <div className="demo-banner" style={{ marginBottom: 24 }}>
          <ShieldAlert size={18} aria-hidden="true" />
          <div>
            <strong>Legal Counsel &amp; Founder Review Notice:</strong> This draft accurately documents
            technical data processing in the application today, but it has <strong>not yet been approved by qualified Indian legal counsel</strong> under India&apos;s Digital Personal Data Protection (DPDP) Act, 2023. Items marked <code>[Founder Review Required]</code> must be completed before launch.
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
            gap: 24,
            marginBottom: 36,
            alignItems: "start",
          }}
        >
          <div className="panel" style={{ padding: "26px 30px" }}>
            <article style={{ display: "flex", flexDirection: "column", gap: 20, fontSize: 13, lineHeight: 1.8, color: "var(--ink)" }}>
              <section>
                <h2 style={{ fontSize: 16, marginBottom: 6, color: "var(--ink)" }}>
                  1. Data Fiduciary &amp; Entity Disclosure
                </h2>
                <p>
                  <strong>Platform Brand:</strong> AURIVON (https://aurivon.in)<br />
                  <strong>Legal Entity &amp; CIN:</strong> [Founder Review Required: Confirm registered corporate entity name and CIN/LLPIN]<br />
                  <strong>Registered Office Address:</strong> [Founder Review Required: Enter complete physical registered address]<br />
                  <strong>Data Protection / Privacy Contact:</strong> [Founder Review Required: Enter verified DPO / privacy email and phone number]
                </p>
              </section>

              <section>
                <h2 style={{ fontSize: 16, marginBottom: 6, color: "var(--ink)" }}>
                  2. Personal &amp; Commercial Information We Process
                </h2>
                <ul style={{ paddingLeft: 18, margin: 0, display: "grid", gap: 6 }}>
                  <li><strong>Customer Account &amp; Profile Details:</strong> Name, email address, phone number, and account status linked to your Supabase Auth user ID.</li>
                  <li><strong>Showroom Seller &amp; Onboarding Records:</strong> Owner/staff names, showroom trade and legal names, business address, branches, GSTIN/PAN/BIS hallmark license metadata, and private KYC documents uploaded by applicants.</li>
                  <li><strong>Orders, Quotations &amp; Enquiries:</strong> Product enquiries, custom jewellery design briefs and reference images, itemized showroom quotations, Direct Buy order items, collection passcodes, and payment status metadata.</li>
                  <li><strong>Delivery Addresses &amp; Fulfilment Snapshots:</strong> Saved delivery recipient names, street addresses, landmarks, city/state/postal codes, and phone numbers stored in immutable order delivery snapshots when Shop &amp; Deliver is chosen.</li>
                </ul>
              </section>

              <section>
                <h2 style={{ fontSize: 16, marginBottom: 6, color: "var(--ink)" }}>
                  3. Authentication Providers, Cookies &amp; Consent
                </h2>
                <p>
                  Authentication supports email/password and optional Google OAuth via Supabase Auth SSR HTTP-only session cookies. Shopping bag (`aurivon-cart-v1`), theme preference (`aurivon-theme`), and consent preferences (`aurivon-cookie-consent-v1` / `aurivon_consent`) are essential functional preferences stored locally in your browser.
                </p>
                <p style={{ marginTop: 8 }}>
                  Optional analytics and campaign attribution trackers are <strong>disabled by default</strong> and activate only when you opt in via Cookie Preferences. Essential authentication cookies remain active so sign-in and checkout security function properly.{" "}
                  <CookiePreferencesTrigger />
                </p>
              </section>

              <section>
                <h2 style={{ fontSize: 16, marginBottom: 6, color: "var(--ink)" }}>
                  4. Marketplace Analytics &amp; Privacy Minimization
                </h2>
                <p>
                  AURIVON records internal operational events (product views, category discovery, bag/checkout funnels, and server-verified orders/quotations) in `analytics_events` for showroom and platform reporting. Analytics payloads intentionally exclude email addresses, phone numbers, passwords, tokens, and delivery addresses. When configured and consented, optional Google Analytics 4 (`gtag.js`) operates only under explicit analytics consent.
                </p>
              </section>

              <section>
                <h2 style={{ fontSize: 16, marginBottom: 6, color: "var(--ink)" }}>
                  5. Storage Security &amp; Tenant Isolation
                </h2>
                <p>
                  Data is stored in PostgreSQL with Row-Level Security (RLS) enforced across customer accounts, partner showrooms, orders, addresses, and KYC ledgers. Private media assets (KYC documents and custom design references) reside in private Supabase Storage buckets accessed only via authenticated authorization checks. Staff rosters expose display names and roles without exposing peer staff phone numbers or private emails.
                </p>
              </section>

              <section>
                <h2 style={{ fontSize: 16, marginBottom: 6, color: "var(--ink)" }}>
                  6. Service Providers &amp; Showroom Sharing
                </h2>
                <p>
                  Information required to fulfil an enquiry, quotation, collection handover, or delivery is shared strictly with the specific verified partner showroom you transact with. Infrastructure sub-processors include PostgreSQL hosting, Supabase Auth/Storage, transactional email delivery providers, and (only when activated) authorized payment gateways or courier partners.
                </p>
              </section>

              <section>
                <h2 style={{ fontSize: 16, marginBottom: 6, color: "var(--ink)" }}>
                  7. Retention, Erasure &amp; Customer Requests
                </h2>
                <p>
                  [Founder Review Required: Specify statutory retention durations for tax invoices, order/delivery audit logs, inactive accounts, and KYC records after closure.] You may submit access, correction, or erasure requests using the adjacent Data Rights form, or reach our Grievance Desk at <Link href="/legal/grievance" style={{ color: "var(--gold-dark)", textDecoration: "underline" }}>/legal/grievance</Link>.
                </p>
              </section>
            </article>
          </div>

          <PrivacyRequestForm />
        </div>
      </main>

      <SiteFooter />
    </>
  );
}
