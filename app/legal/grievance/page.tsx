import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildLegalMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";
import { GrievanceFormSection } from "./grievance-form";

export const metadata: Metadata = buildLegalMetadata({
  slug: "grievance",
  title: "Grievance Redressal Desk",
  description:
    "Log customer grievances, order disputes, listing accuracy concerns, or hallmarking queries through AURIVON's grievance desk.",
});

export default function GrievanceRedressalPage() {
  return (
    <>
      <JsonLd
        id="jsonld-legal-grievance-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Grievance Redressal", pathOrUrl: "/legal/grievance" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="page-heading">
          <div className="pdp-breadcrumb">
            <Link href="/">Home</Link>
            <ChevronRight size={12} aria-hidden="true" />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Grievance Redressal</span>
          </div>

          <span className="hero-eyebrow" style={{ marginBottom: 6 }}>
            Consumer Protection &amp; Redressal Desk · Pre-Launch Governance Notice
          </span>
          <h1>Grievance Redressal Desk</h1>
          <p style={{ color: "var(--muted)", maxWidth: 700, fontSize: 13, lineHeight: 1.8 }}>
            Report order, delivery, showroom enquiry, catalogue accuracy, or hallmarking concerns directly to the AURIVON Compliance Desk.
          </p>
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
            <h2 style={{ fontSize: 18, marginBottom: 16 }}>Grievance Officer &amp; Statutory SLA Disclosure</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 14, fontSize: 13, color: "var(--ink)" }}>
              <div>
                <span style={{ color: "var(--muted)", display: "block", fontSize: 11 }}>Appointed Grievance Officer:</span>
                <strong>[Founder Review Required: Appoint named Grievance Officer &amp; Designation]</strong>
              </div>

              <div>
                <span style={{ color: "var(--muted)", display: "block", fontSize: 11 }}>Nodal Compliance Contact:</span>
                <span>[Founder Review Required: Direct official grievance email, phone, and registered physical office address]</span>
              </div>

              <div>
                <span style={{ color: "var(--muted)", display: "block", fontSize: 11 }}>Primary Intake Channel:</span>
                <span>Log tickets via the Grievance Ticket form here or escalate an order dispute from your Customer Account.</span>
              </div>
            </div>

            <div style={{ borderTop: "1px solid var(--line)", marginTop: 24, paddingTop: 18 }}>
              <h3 style={{ fontSize: 15, marginBottom: 10 }}>Statutory Redressal Targets</h3>
              <ul style={{ fontSize: 12.5, lineHeight: 1.8, paddingLeft: 18, color: "var(--muted)" }}>
                <li><strong>48-Hour Acknowledgment Target:</strong> Reference ticket number issued immediately upon submission.</li>
                <li><strong>30-Day Resolution Window:</strong> Target resolution timeframe aligned with Consumer Protection (E-Commerce) Rules, 2020.</li>
                <li><strong>Auditability:</strong> All tickets are recorded with timestamps in the AURIVON compliance log for review by Platform Administration.</li>
              </ul>
            </div>
          </div>

          <GrievanceFormSection />
        </div>
      </main>

      <SiteFooter />
    </>
  );
}
