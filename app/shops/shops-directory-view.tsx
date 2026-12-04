"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  MapPin,
  Search,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import type { SerializedShop } from "@/actions/shops";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { JewelleryImage } from "@/components/ui/jewellery-image";
import {
  PLACEHOLDER_SHOP_COVER,
  getShopMonogram,
} from "@/lib/catalogue/formatters";
import { sanitizePublicMediaUrl } from "@/lib/media/url";

interface ShopsDirectoryViewProps {
  initialShops: SerializedShop[];
  initialError?: string | null;
}

export function ShopsDirectoryView({
  initialShops,
  initialError = null,
}: ShopsDirectoryViewProps) {
  const [query, setQuery] = useState("");
  const [selectedLocality, setSelectedLocality] = useState<string>("all");

  const localities = useMemo(() => {
    const unique = new Set<string>();
    for (const shop of initialShops) {
      const clean = shop.locality?.trim();
      if (clean) unique.add(clean);
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [initialShops]);

  const filteredShops = useMemo(() => {
    const cleanQ = query.trim().toLowerCase();
    return initialShops.filter((shop) => {
      if (
        selectedLocality !== "all" &&
        (shop.locality ?? "").trim().toLowerCase() !== selectedLocality.toLowerCase()
      ) {
        return false;
      }
      if (!cleanQ) return true;
      const hay = [
        shop.displayName,
        shop.description ?? "",
        shop.locality ?? "",
        shop.address ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(cleanQ);
    });
  }, [initialShops, query, selectedLocality]);

  return (
    <div>
      <div className="section-header" style={{ marginBottom: 24 }}>
        <div className="section-header-copy">
          <span className="kicker">Independent Multi-Vendor Network</span>
          <h1 style={{ margin: 0, fontSize: "clamp(28px, 3.5vw, 40px)" }}>
            Shop by Verified Jeweller
          </h1>
          <p>
            Every showroom listed here is reviewed through AURIVON&apos;s merchant KYC verification process. Explore each shop&apos;s storefront, active pieces, and branch locations.
          </p>
        </div>
        <Link href="/seller/register" className="text-link">
          Join as a Jeweller <ArrowRight size={13} />
        </Link>
      </div>

      <div className="catalog-controls" style={{ marginBottom: 24 }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div className="search-field" style={{ flex: "1 1 280px", maxWidth: 460 }}>
            <Search size={15} className="search-icon" />
            <input
              type="search"
              placeholder="Search jeweller name or Nagpur locality..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Filter verified jewellers"
            />
            {query && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setQuery("")}
                aria-label="Clear jeweller filter"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>
            Showing {filteredShops.length} of {initialShops.length} verified showroom
            {initialShops.length === 1 ? "" : "s"}
          </span>
        </div>

        {localities.length > 0 && (
          <div className="catalog-tab-strip" aria-label="Filter jewellers by locality">
            <button
              type="button"
              className={`facet-pill-btn ${selectedLocality === "all" ? "is-active" : ""}`}
              onClick={() => setSelectedLocality("all")}
            >
              All Areas ({initialShops.length})
            </button>
            {localities.map((loc) => (
              <button
                key={loc}
                type="button"
                className={`facet-pill-btn ${
                  selectedLocality.toLowerCase() === loc.toLowerCase() ? "is-active" : ""
                }`}
                onClick={() => setSelectedLocality(loc)}
              >
                {loc}
              </button>
            ))}
          </div>
        )}
      </div>

      {initialError ? (
        <ErrorState
          title="Could not load jewellers directory"
          message={initialError}
        />
      ) : filteredShops.length === 0 ? (
        <EmptyState
          title="No verified showrooms match your filter"
          description="Try clearing your search term or selecting All Areas to view every active jeweller."
          icon={Store}
          action={
            query || selectedLocality !== "all"
              ? {
                  label: "Reset Filters",
                  onClick: () => {
                    setQuery("");
                    setSelectedLocality("all");
                  },
                }
              : undefined
          }
        />
      ) : (
        <div className="jeweller-showcase-grid">
          {filteredShops.map((shop) => {
            const coverSrc = sanitizePublicMediaUrl(shop.bannerUrl, PLACEHOLDER_SHOP_COVER) || PLACEHOLDER_SHOP_COVER;
            const logoSrc = sanitizePublicMediaUrl(shop.logoUrl);
            const branchCount = shop.activeBranchCount ?? shop.branches?.length ?? 0;

            return (
              <article key={shop.id} className="jeweller-card">
                <div className="jeweller-card-cover">
                  <JewelleryImage
                    src={coverSrc}
                    alt={`${shop.displayName} showroom`}
                    fill
                    sizes="(max-width: 640px) 100vw, (max-width: 1080px) 50vw, 33vw"
                  />
                  <div className="jeweller-card-avatar">
                    {logoSrc ? (
                      <JewelleryImage
                        src={logoSrc}
                        alt={`${shop.displayName} logo`}
                        fill
                        sizes="52px"
                      />
                    ) : (
                      getShopMonogram(shop.displayName)
                    )}
                  </div>
                </div>

                <div className="jeweller-card-body">
                  <div className="jeweller-name-row">
                    <div>
                      <h3>{shop.displayName}</h3>
                      <div className="jeweller-loc">
                        <MapPin size={12} />
                        <span>{shop.locality || "Nagpur"}</span>
                      </div>
                    </div>
                    <span className="badge badge--gold">
                      <BadgeCheck size={12} /> Verified
                    </span>
                  </div>

                  <p className="jeweller-about">
                    {shop.description ||
                      "Verified local jewellery showroom offering curated gold, diamond, silver, and festive collections."}
                  </p>

                  <div className="jeweller-specs">
                    <span className="jeweller-spec-item">
                      <Sparkles size={12} color="var(--gold-dark)" />
                      <strong>{shop.productCount ?? 0}</strong> active piece
                      {shop.productCount === 1 ? "" : "s"}
                    </span>
                    {branchCount > 0 && (
                      <span className="jeweller-spec-item">
                        <Store size={12} color="var(--gold-dark)" />
                        <strong>{branchCount}</strong> branch
                        {branchCount === 1 ? "" : "es"}
                      </span>
                    )}
                  </div>

                  <div className="jeweller-card-foot">
                    <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                      Direct Storefront &amp; Enquiries
                    </span>
                    <Link
                      href={`/shops/${shop.slug}`}
                      className="button button--gold button--sm"
                    >
                      Visit Showroom <ArrowRight size={13} />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
