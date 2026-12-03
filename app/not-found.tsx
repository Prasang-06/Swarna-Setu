import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Gem, Search, Compass } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildNoIndexMetadata({
  title: "Page Not Found",
  description: "The requested jewellery page or showroom could not be located on AURIVON.",
  follow: true,
});

export default function NotFound() {
  return (
    <>
      <main className="page-shell not-found-card" id="main-content">
        <div className="not-found-number" aria-hidden="true">
          404
        </div>
        <div className="eyebrow">
          <Gem size={12} aria-hidden="true" /> This path isn&apos;t in the collection
        </div>
        <h1>We couldn&apos;t find that page.</h1>
        <p>
          The piece may have been archived, the showroom link may have changed, or the address may
          be mistyped. Explore verified AURIVON jewellery categories or search the catalogue below.
        </p>
        <div className="hero-actions" style={{ justifyContent: "center" }}>
          <Link href="/" className="button button--gold">
            <ArrowLeft size={14} aria-hidden="true" /> Back to marketplace
          </Link>
          <Link href="/search" className="button button--light">
            <Search size={14} aria-hidden="true" /> Search jewellery
          </Link>
          <Link href="/category/all" className="button button--quiet">
            <Compass size={14} aria-hidden="true" /> Browse full catalogue
          </Link>
        </div>

        <nav aria-label="Popular jewellery categories" className="not-found-categories">
          <Link href="/category/gold">Gold Jewellery</Link>
          <Link href="/category/diamonds">Certified Diamonds</Link>
          <Link href="/category/bridal">Bridal Sets</Link>
          <Link href="/category/bangles">Bangles</Link>
          <Link href="/legal/about">About AURIVON</Link>
        </nav>
      </main>
      <SiteFooter />
    </>
  );
}
