import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronRight, Sparkles } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { buildCanonicalUrl } from "@/lib/seo/canonical";
import { getSiteUrl } from "@/lib/seo/config";
import { buildBreadcrumbListJsonLd } from "@/lib/seo/structured-data";

export function generateMetadata(): Metadata {
  const canonicalUrl = buildCanonicalUrl("/guides/jewellery-care", getSiteUrl());
  return {
    title: "Jewellery Care Guide",
    description:
      "How to store, clean, and preserve gold, diamond, 925 sterling silver, gemstone, and fashion jewellery safely.",
    alternates: { canonical: canonicalUrl },
  };
}

const CARE_SECTIONS = [
  {
    title: "22K & 18K Gold Jewellery",
    tips: [
      "Store each gold piece in a separate soft fabric pouch or velvet-lined compartment to avoid micro-scratches.",
      "Remove gold bangles and rings during heavy household work or chlorine pool exposure.",
      "Clean gently in lukewarm water with mild dish soap using a soft brush, rinse thoroughly, and pat dry.",
    ],
  },
  {
    title: "Diamond & Platinum Pieces",
    tips: [
      "Apply perfumes, lotions, and hairspray before putting on diamond studs, pendants, or rings.",
      "Periodically inspect prong settings at your jeweller showroom to ensure stones remain securely seated.",
      "Clean lightly with warm soapy water and a lint-free cloth to restore brilliance.",
    ],
  },
  {
    title: "925 Sterling Silver & Gemstones",
    tips: [
      "Keep sterling silver in airtight zip pouches with anti-tarnish strips to minimize oxidation in humid weather.",
      "Never soak porous stones such as pearls, emeralds, coral, or polki in ultrasonic or chemical cleaners — wipe only with a damp soft cloth.",
    ],
  },
  {
    title: "Artificial, Plated & Fashion Jewellery",
    tips: [
      "Keep dry and avoid direct contact with perfume, sanitizer, sweat, and water to preserve surface plating.",
      "Store flat in individual zip bags after wiping gently with a dry microfiber cloth.",
    ],
  },
];

export default function JewelleryCareGuidePage() {
  return (
    <>
      <JsonLd
        id="jsonld-jewellery-care-breadcrumbs"
        data={buildBreadcrumbListJsonLd([
          { name: "Home", pathOrUrl: "/" },
          { name: "Help Centre", pathOrUrl: "/help" },
          { name: "Jewellery Care Guide", pathOrUrl: "/guides/jewellery-care" },
        ])}
      />
      <main className="page-shell" id="main-content" style={{ paddingBottom: 64 }}>
        <div className="container-wide" style={{ paddingTop: 22 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 18 }}>
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <Link href="/help">Help Centre</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>Jewellery Care Guide</span>
          </nav>

          <div className="section-header" style={{ marginBottom: 28 }}>
            <div className="section-header-copy">
              <span className="kicker">Care &amp; Longevity</span>
              <h1 style={{ margin: 0, fontSize: "clamp(28px, 3.5vw, 40px)" }}>
                Jewellery Care &amp; Storage Guide
              </h1>
              <p>
                Simple everyday habits to preserve lustre, finishes, and stone settings across fine metals and fashion pieces.
              </p>
            </div>
            <Link href="/category/all" className="text-link">
              Shop Jewellery <ArrowRight size={13} />
            </Link>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: 20 }}>
            {CARE_SECTIONS.map((sec) => (
              <section key={sec.title} className="panel" style={{ padding: 24 }}>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--gold-dark)", fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>
                  <Sparkles size={12} /> Care Standard
                </div>
                <h2 style={{ fontSize: 19, marginBottom: 12 }}>{sec.title}</h2>
                <ul style={{ fontSize: 13.5, color: "var(--muted)", lineHeight: 1.8, paddingLeft: 18, margin: 0 }}>
                  {sec.tips.map((tip) => (
                    <li key={tip} style={{ marginBottom: 6 }}>{tip}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
