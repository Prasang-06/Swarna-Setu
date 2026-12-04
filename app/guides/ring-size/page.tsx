import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronRight, Ruler } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildCanonicalUrl } from "@/lib/seo/canonical";
import { getSiteUrl } from "@/lib/seo/config";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export function generateMetadata(): Metadata {
  const canonicalUrl = buildCanonicalUrl("/guides/ring-size", getSiteUrl());
  return {
    title: "Indian Ring Size & Measurement Guide",
    description:
      "Measure your finger accurately and convert inner diameter or circumference into standard Indian ring sizes (Sizes 8 to 22) on AURIVON.",
    alternates: { canonical: canonicalUrl },
  };
}

const INDIAN_RING_SIZES = [
  { size: "8", diameterMm: "15.3 mm", circumferenceMm: "48.0 mm" },
  { size: "10", diameterMm: "15.9 mm", circumferenceMm: "50.0 mm" },
  { size: "12", diameterMm: "16.6 mm", circumferenceMm: "52.0 mm" },
  { size: "14", diameterMm: "17.2 mm", circumferenceMm: "54.0 mm" },
  { size: "16", diameterMm: "17.8 mm", circumferenceMm: "56.0 mm" },
  { size: "18", diameterMm: "18.5 mm", circumferenceMm: "58.1 mm" },
  { size: "20", diameterMm: "19.1 mm", circumferenceMm: "60.0 mm" },
  { size: "22", diameterMm: "19.7 mm", circumferenceMm: "61.9 mm" },
];

export default function RingSizeGuidePage() {
  return (
    <>
      <JsonLd
        id="jsonld-ring-size-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Help Centre", pathOrUrl: "/help" },
          { name: "Ring Size Guide", pathOrUrl: "/guides/ring-size" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 64 }}>
        <div className="container-wide" style={{ paddingTop: 22 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 18 }}>
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <Link href="/help">Help Centre</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Ring Size Guide</span>
          </nav>

          <div className="section-header" style={{ marginBottom: 28 }}>
            <div className="section-header-copy">
              <span className="kicker">Sizing &amp; Fit</span>
              <h1 style={{ margin: 0, fontSize: "clamp(28px, 3.5vw, 40px)" }}>
                Indian Ring Size &amp; Measurement Guide
              </h1>
              <p>
                Match your measurement against the Indian sizing options listed on AURIVON rings before ordering or requesting a showroom quote.
              </p>
            </div>
            <Link href="/category/rings" className="text-link">
              Browse Rings <ArrowRight size={13} />
            </Link>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 22 }}>
            <section className="panel" style={{ padding: 24 }}>
              <div className="help-icon-box"><Ruler size={20} /></div>
              <h2 style={{ fontSize: 19, marginBottom: 10 }}>How to Measure at Home</h2>
              <ol style={{ fontSize: 13.5, color: "var(--muted)", lineHeight: 1.85, paddingLeft: 18, margin: 0 }}>
                <li>
                  <strong>Existing Ring Method:</strong> Place a ring that fits comfortably flat on a millimeter ruler and measure the exact <em>inside diameter</em> across the widest centre point (excluding the metal band wall).
                </li>
                <li>
                  <strong>Strip Method:</strong> Wrap a non-stretchy paper strip snugly around the base of your finger, mark the overlap, and measure its length in millimeters for your circumference.
                </li>
                <li>
                  <strong>Best Timing:</strong> Measure in the evening when fingers are warm and at natural size; if between sizes, opt for the slightly larger size — especially for wide bands.
                </li>
              </ol>
            </section>

            <section className="panel" style={{ padding: 24 }}>
              <h2 style={{ fontSize: 19, marginBottom: 12 }}>Indian Standard Size Chart</h2>
              <div className="table-wrap">
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid var(--line)", textAlign: "left" }}>
                      <th style={{ padding: "8px 10px" }}>Indian Size</th>
                      <th style={{ padding: "8px 10px" }}>Inner Diameter</th>
                      <th style={{ padding: "8px 10px" }}>Circumference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {INDIAN_RING_SIZES.map((row) => (
                      <tr key={row.size} style={{ borderBottom: "1px solid var(--line)" }}>
                        <td style={{ padding: "8px 10px", fontWeight: 700 }}>Size {row.size}</td>
                        <td style={{ padding: "8px 10px", color: "var(--muted)" }}>{row.diameterMm}</td>
                        <td style={{ padding: "8px 10px", color: "var(--muted)" }}>{row.circumferenceMm}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p style={{ marginTop: 12, fontSize: 12, color: "var(--muted)" }}>
                Filter directly by size or look for the <strong>Resizable After Purchase</strong> specification on product detail pages.
              </p>
            </section>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
