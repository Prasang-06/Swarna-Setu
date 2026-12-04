"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useEffect, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Check,
  CheckCircle2,
  Clock,
  HelpCircle,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import { useDemoStore } from "@/components/demo-store";
import { ProductCard } from "@/components/product-card";
import { SiteFooter } from "@/components/site-footer";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { JewelleryImage } from "@/components/ui/jewellery-image";
import type { SerializedProduct } from "@/actions/catalogue";
import { getProductRecommendationsAction } from "@/actions/discovery";
import { submitEnquiryAction, type SerializedEnquiry } from "@/actions/enquiries";
import { getSessionSummaryAction } from "@/actions/auth";
import {
  MATERIAL_DISCOVERY_TILES,
  PRICE_BUDGET_TIERS,
} from "@/lib/discovery/navigation";
import { DEFAULT_HOMEPAGE_SECTION_CONFIG } from "@/lib/discovery/merchandising-config";
import type { HomepageDiscoveryPayload } from "@/lib/discovery/types";
import { sanitizePublicMediaUrl } from "@/lib/media/url";
import {
  DEFAULT_CATEGORY_HERO_IMAGE,
  CATEGORY_PRESENTATION_METADATA,
} from "@/lib/seo/curated-collections";
import {
  PLACEHOLDER_SHOP_COVER,
  formatAvailabilityLabel,
  formatInrAmount,
  formatWeightGrams,
  getProductPrimaryImage,
  getShopMonogram,
  niceDate,
} from "@/lib/catalogue/formatters";

interface MarketplaceHomeViewProps {
  initialPayload: HomepageDiscoveryPayload;
  initialError?: string | null;
}

const QUICK_DISCOVERY_LINKS = [
  { href: "/search", label: "Explore All Jewellery" },
  { href: "/category/gold", label: "22K Gold" },
  { href: "/category/diamonds", label: "Diamonds & Solitaires" },
  { href: "/category/bridal", label: "Bridal & Heirloom" },
  { href: "/category/mangalsutras", label: "Mangalsutras" },
  { href: "/search?avail=made_to_order", label: "Made to Order" },
];

export default function MarketplaceHomeView({
  initialPayload,
  initialError = null,
}: MarketplaceHomeViewProps) {
  const router = useRouter();
  const { recentlyViewedIds, isAuthenticatedUser, hydrated, showToast } =
    useDemoStore();

  const {
    shops,
    featuredCategories,
    featuredProducts,
    recentProducts,
    goldRates,
    totalActiveProducts,
    totalActiveShops,
    dailyWearProducts = [],
    weddingOccasionProducts = [],
    trendingProducts = [],
    under50kProducts = [],
    curatedCollections = [],
    merchandisingConfig = DEFAULT_HOMEPAGE_SECTION_CONFIG,
  } = initialPayload;

  const activeCategoryTiles = featuredCategories.filter(
    (c) => (c.productCount ?? 0) > 0
  );
  const categoryDisplayTiles =
    activeCategoryTiles.length > 0 ? activeCategoryTiles : featuredCategories;

  const showcaseProducts =
    trendingProducts.length > 0 ? trendingProducts : featuredProducts;

  const [recommendedProducts, setRecommendedProducts] = useState<
    SerializedProduct[]
  >(initialPayload.recommendedProducts);

  // Modal state for direct enquiry / custom studio
  const [modalProduct, setModalProduct] = useState<SerializedProduct | null>(
    null
  );
  const [customOpen, setCustomOpen] = useState(false);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submittedEnquiry, setSubmittedEnquiry] =
    useState<SerializedEnquiry | null>(null);

  const [form, setForm] = useState({
    name: "",
    phone: "",
    email: "",
    contact: "Phone",
    budget: "",
    notes: "",
    shopId: shops[0]?.id ?? "",
  });

  useEffect(() => {
    setRecommendedProducts(initialPayload.recommendedProducts);
  }, [initialPayload.recommendedProducts]);

  useEffect(() => {
    getSessionSummaryAction()
      .then((res) => {
        if (res.success && res.data.authenticated) {
          setIsSignedIn(true);
          setForm((prev) => ({
            ...prev,
            name: prev.name || res.data.displayName || "",
            email: prev.email || res.data.email || "",
            phone: prev.phone || res.data.phone || "",
          }));
        } else {
          setIsSignedIn(false);
        }
      })
      .catch(() => {});
  }, []);

  // Personalize guest recommendations from recent browsing history safely on client
  const recentKey = recentlyViewedIds.slice(0, 6).join(",");
  useEffect(() => {
    if (!hydrated || isAuthenticatedUser || !recentKey) return;
    let active = true;
    const seedIds = recentKey.split(",").filter(Boolean);
    getProductRecommendationsAction({
      recentProductIds: seedIds,
      limit: 4,
    })
      .then((res) => {
        if (!active || !res.success) return;
        if (res.data.similarProducts.length > 0) {
          setRecommendedProducts(res.data.similarProducts);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [hydrated, isAuthenticatedUser, recentKey]);

  function openEnquiryModal(product: SerializedProduct | null, custom = false) {
    if (!product && shops.length === 0) {
      showToast(
        "No verified showrooms are currently active to receive enquiries.",
        "error"
      );
      return;
    }
    setSubmittedEnquiry(null);
    setModalProduct(product);
    setCustomOpen(custom);
    setForm((prev) => ({
      ...prev,
      notes: "",
      budget: "",
      shopId: product?.shopId ?? (prev.shopId || shops[0]?.id || ""),
    }));
  }

  function closeEnquiryModal() {
    setModalProduct(null);
    setCustomOpen(false);
    setBusy(false);
    setSubmittedEnquiry(null);
  }

  async function submitRequest(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const targetShopId = modalProduct?.shopId || form.shopId;
    if (!targetShopId) {
      showToast("Please select an active Nagpur showroom.", "error");
      return;
    }

    setBusy(true);
    const composedNotes = [
      form.notes.trim() ||
        (modalProduct
          ? `Enquiry regarding ${modalProduct.title}`
          : "Custom jewellery design request."),
      form.budget ? `Budget preference: ${form.budget}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const res = await submitEnquiryAction({
      shopId: targetShopId,
      productId: modalProduct?.id ?? null,
      customerName: form.name.trim(),
      customerEmail: form.email.trim(),
      customerPhone: form.phone.trim() || null,
      message: composedNotes,
      enquiryType: modalProduct ? "product_enquiry" : "custom_design",
      metadata: {
        preferredContact: form.contact,
        budgetPreference: form.budget || null,
      },
    });
    setBusy(false);

    if (res.success) {
      setSubmittedEnquiry(res.data);
      showToast(
        `Enquiry submitted to ${res.data.shop?.displayName || "showroom"}!`,
        "success"
      );
    } else {
      showToast(
        res.error.message ||
          "Could not submit enquiry. Please check your details.",
        "error"
      );
    }
  }

  return (
    <>
      <main className="main" id="main-content">
        {/* Hero Section */}
        <section className="hero-wrapper" aria-labelledby="hero-title">
          <div className="container-wide hero">
            <div className="hero-copy">
              <div className="hero-eyebrow">
                Heirloom Craft · Neighbourhood Jewellers · Nagpur
              </div>
              <h1 id="hero-title">
                Find the piece.
                <br />
                <em>Meet the maker.</em>
              </h1>
              <p className="hero-lead">
                Explore authentic jewellery showcases from verified neighbourhood
                showrooms across Nagpur. Inspect weights and details, submit
                direct enquiries, and consult artisans in store.
              </p>
              <div className="hero-actions">
                <Link className="button button--gold" href="/search">
                  Explore Collection <ArrowRight size={15} />
                </Link>
                <Link className="button button--quiet" href="/shops">
                  Explore Jewellers
                </Link>
                <button
                  type="button"
                  className="button button--light"
                  onClick={() => openEnquiryModal(null, true)}
                >
                  <Sparkles size={14} color="var(--gold-dark)" /> Custom Studio
                </button>
              </div>

              <div className="hero-proof-strip">
                <div className="hero-proof-item">
                  <Check size={14} />
                  <span>Verified Nagpur Showrooms</span>
                </div>
                <div className="hero-proof-item">
                  <Check size={14} />
                  <span>Direct Showroom Quotations</span>
                </div>
                <div className="hero-proof-item">
                  <Check size={14} />
                  <span>In-Store Inspection &amp; Handover</span>
                </div>
              </div>
            </div>

            <div className="hero-visual-frame">
              <div className="hero-art">
                <JewelleryImage
                  src="https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=1400&q=85"
                  alt="Fine gold necklace crafted in Nagpur"
                  fill
                  priority
                  sizes="(max-width: 820px) 100vw, 520px"
                />
                <div className="hero-art-caption">
                  <span>TRADITION MEETS TIMELESS CRAFT</span>
                  <strong>Bespoke jewellery, made closer.</strong>
                </div>
              </div>

              <div className="hero-floating-card">
                <span>Verified Partners</span>
                <strong>
                  {totalActiveShops.toString().padStart(2, "0")} Showrooms Live
                </strong>
                <small style={{ color: "var(--muted)", fontSize: 10 }}>
                  {totalActiveProducts} Active Catalogue Creations
                </small>
              </div>

              <div className="hero-floating-note">
                <div className="hero-note-icon">
                  <ShieldCheck size={20} />
                </div>
                <div>
                  <strong>Clearer before you visit</strong>
                  <small>Compare specifications. Enquire directly.</small>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Trust Bar */}
        <div className="trust-bar" id="trust">
          <div className="container-wide trust-bar-inner">
            <div className="trust-bar-item">
              <Store size={18} /> Platform-Verified Showrooms
            </div>
            <div className="trust-bar-item">
              <BadgeCheck size={18} /> Transparent Weight &amp; Purity Specs
            </div>
            <div className="trust-bar-item">
              <Sparkles size={18} /> Bespoke &amp; Trousseau Requests
            </div>
            <div className="trust-bar-item">
              <MapPin size={18} /> Direct In-Store Consultation in Nagpur
            </div>
          </div>
        </div>

        {initialError && (
          <div className="container-wide" style={{ paddingTop: 24 }}>
            <ErrorState
              title="Unable to load live marketplace showcase"
              message={initialError}
              onRetry={() => router.refresh()}
            />
          </div>
        )}

        {/* Benchmark Bullion Reference Strip */}
        {goldRates && (
          <section
            aria-label="Reference Bullion Rates"
            className="bullion-strip"
            style={{
              background: "var(--paper-2)",
              borderBottom: "1px solid var(--line)",
              padding: "14px 0",
            }}
          >
            <div
              className="container-wide bullion-strip-inner"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 12,
              }}
            >
              <div
                className="bullion-strip-meta"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <span
                  className={`badge ${
                    goldRates.policySummary.providerLicenseConfirmed
                      ? "badge--success"
                      : "badge--warning"
                  }`}
                >
                  {goldRates.rates.some((r) => !r.isManualFallback) &&
                  goldRates.policySummary.providerLicenseConfirmed
                    ? "Authorised Rate Feed"
                    : "Admin Reference / Fallback Rate Board"}
                </span>
                <span className="bullion-strip-caption" style={{ fontSize: 12, color: "var(--muted)" }}>
                  {goldRates.rates.length > 0
                    ? `Session: ${goldRates.policySummary.rateSelectionSession} · Indicative estimates include configurable ${goldRates.policySummary.taxLabel} (${goldRates.policySummary.taxRatePercent}% ${goldRates.policySummary.taxDisplayMode}).`
                    : "Dynamic rate-linked gold estimates await Admin manual reference entry or commercial API activation; Seller Fixed prices and Direct Quotes remain active."}
                </span>
              </div>

              {goldRates.rates.length > 0 && (
                <div
                  className="bullion-strip-rates"
                  style={{
                    display: "flex",
                    gap: 10,
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  {goldRates.rates.slice(0, 4).map((rate) => (
                    <div
                      key={rate.id}
                      style={{
                        background: "var(--paper)",
                        border: "1px solid var(--line)",
                        borderRadius: "var(--radius)",
                        padding: "6px 12px",
                        fontSize: 12,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <strong style={{ color: "var(--ink)" }}>
                        {rate.metalType.toUpperCase()} {rate.purityCode}
                      </strong>
                      <span style={{ fontWeight: 800, color: "var(--gold-dark)" }}>
                        {formatInrAmount(rate.ratePerGram, rate.currency)}/g
                      </span>
                      <span style={{ fontSize: 10.5, color: "var(--muted)" }}>
                        ({rate.rateType} · {niceDate(rate.effectiveDate)})
                      </span>
                      {rate.isManualFallback && (
                        <span className="badge badge--warning" style={{ fontSize: 9.5 }}>
                          Manual Fallback
                        </span>
                      )}
                      {rate.isHolidayOrWeekend && (
                        <span className="badge badge--info" style={{ fontSize: 9.5 }}>
                          <Clock size={9} /> Carry-Forward
                        </span>
                      )}
                      {rate.isStale && (
                        <span className="badge badge--danger" style={{ fontSize: 9.5 }}>
                          <AlertTriangle size={9} /> Stale
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 1. Shop by Category */}
        {merchandisingConfig.showCategorySection && (
          <section className="section" id="categories" aria-labelledby="cat-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Discover by Category</span>
                  <h2 id="cat-title">Shop by Category.</h2>
                  <p>
                    Browse rings, earrings, necklaces, bangles, mangalsutras, and
                    heirloom sets from verified local jewellers.
                  </p>
                </div>
                <Link className="text-link" href="/category/all">
                  All categories <ArrowRight size={14} />
                </Link>
              </div>

              {categoryDisplayTiles.length > 0 ? (
                <div className="category-tiles-grid">
                  {categoryDisplayTiles.map((cat) => {
                    const meta =
                      CATEGORY_PRESENTATION_METADATA[cat.slug.toLowerCase()];
                    const fallbackCatImg =
                      meta?.heroImg || DEFAULT_CATEGORY_HERO_IMAGE;
                    return (
                      <Link
                        key={cat.id}
                        href={`/category/${cat.slug}`}
                        className="category-tile"
                      >
                        <div className="category-tile-art">
                          <img
                            src={
                              sanitizePublicMediaUrl(cat.imageUrl, fallbackCatImg) ||
                              fallbackCatImg
                            }
                            alt={cat.name}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <strong>{cat.name}</strong>
                        <span>
                          {cat.productCount ?? 0}{" "}
                          {(cat.productCount ?? 0) === 1 ? "piece" : "pieces"}
                          {meta?.subtitle ? ` · ${meta.subtitle}` : ""}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              ) : !initialError ? (
                <EmptyState
                  title="Categories are updating"
                  description="Use full catalogue search to explore all active pieces."
                />
              ) : null}

              <div
                style={{
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                  marginTop: 22,
                  alignItems: "center",
                }}
              >
                {QUICK_DISCOVERY_LINKS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="facet-pill-btn"
                    style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* 2. Shop by Material */}
        {merchandisingConfig.showMaterialSection && (
          <section className="section section--alt" id="materials" aria-labelledby="material-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Pure Metals &amp; Styles</span>
                  <h2 id="material-title">Shop by Material.</h2>
                  <p>
                    Jump straight to 22K gold, fine diamonds, 925 sterling silver,
                    precious gemstones, or ready-to-buy fashion jewellery.
                  </p>
                </div>
                <Link className="text-link" href="/search">
                  Explore all materials <ArrowRight size={14} />
                </Link>
              </div>

              <div className="material-cards-grid">
                {MATERIAL_DISCOVERY_TILES.map((mat) => (
                  <Link key={mat.slug} href={mat.href} className="material-card">
                    <span className="material-tag">{mat.accentTag}</span>
                    <strong>{mat.label}</strong>
                    <p>{mat.subtitle}</p>
                    <span className="material-cta">
                      Browse <ArrowRight size={12} />
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* 3. Shop by Budget */}
        {merchandisingConfig.showBudgetSection && (
          <section className="section" id="budget" aria-labelledby="budget-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Price-Led Discovery</span>
                  <h2 id="budget-title">Shop by Budget.</h2>
                  <p>
                    Filter verified listings with confirmed active pricing across
                    showrooms. Quotation-required pieces remain available for direct
                    custom enquiry.
                  </p>
                </div>
                <Link className="text-link" href="/collections/under-50k">
                  Browse Under ₹50K <ArrowRight size={14} />
                </Link>
              </div>

              <div className="budget-tier-grid">
                {PRICE_BUDGET_TIERS.map((tier) => (
                  <Link key={tier.slug} href={tier.href} className="budget-tier-card">
                    <strong>{tier.label}</strong>
                    <span>{tier.description}</span>
                    <span className="budget-tier-arrow">
                      View pieces <ArrowRight size={12} />
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* 4. Featured Collections */}
        {merchandisingConfig.showCollectionsSection &&
          curatedCollections.length > 0 && (
            <section
              className="section section--alt"
              id="collections"
              aria-labelledby="collections-title"
            >
              <div className="container-wide">
                <div className="section-header">
                  <div className="section-header-copy">
                    <span className="kicker">Multi-Showroom Edits</span>
                    <h2 id="collections-title">Curated Jewellery Collections.</h2>
                    <p>
                      Discover Daily Wear, Bridal, Festive, Modern Minimal,
                      Traditional Craft, and Gifting edits across independent
                      jewellers.
                    </p>
                  </div>
                  <Link className="text-link" href="/collections">
                    View all collections <ArrowRight size={14} />
                  </Link>
                </div>

                <div className="collections-rail-grid">
                  {curatedCollections.slice(0, 8).map((col) => (
                    <Link key={col.slug} href={col.href} className="category-tile">
                      <div className="category-tile-art">
                        <img
                          src={
                            sanitizePublicMediaUrl(
                              col.imageUrl,
                              DEFAULT_CATEGORY_HERO_IMAGE
                            ) || DEFAULT_CATEGORY_HERO_IMAGE
                          }
                          alt={col.title}
                          loading="lazy"
                          decoding="async"
                        />
                      </div>
                      <strong>{col.title}</strong>
                      <span>
                        {col.productCount > 0
                          ? `${col.productCount} piece${col.productCount === 1 ? "" : "s"} · `
                          : ""}
                        {col.subtitle}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            </section>
          )}

        {/* 5. Daily Wear Jewellery (Data-Driven, Auto-Hidden if Empty) */}
        {merchandisingConfig.showDailyWearSection && dailyWearProducts.length > 0 && (
          <section className="section" aria-labelledby="daily-wear-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Everyday Essentials</span>
                  <h2 id="daily-wear-title">Daily Wear Selection.</h2>
                  <p>
                    Light-weight rings, office studs, chains, and wearable everyday
                    jewellery across verified showrooms.
                  </p>
                </div>
                <Link className="text-link" href="/collections/daily-wear">
                  Explore Daily Wear <ArrowRight size={14} />
                </Link>
              </div>
              <div className="products-grid home-product-rail">
                {dailyWearProducts.map((product) => (
                  <ProductCard
                    key={`daily-${product.id}`}
                    product={product}
                    onEnquire={(p) => openEnquiryModal(p, false)}
                  />
                ))}
              </div>
            </div>
          </section>
        )}

        {/* 6. Wedding & Occasion Jewellery (Data-Driven, Auto-Hidden if Empty) */}
        {merchandisingConfig.showWeddingOccasionSection &&
          weddingOccasionProducts.length > 0 && (
            <section className="section section--alt" aria-labelledby="wedding-title">
              <div className="container-wide">
                <div className="section-header">
                  <div className="section-header-copy">
                    <span className="kicker">Bridal &amp; Ceremonial</span>
                    <h2 id="wedding-title">Wedding &amp; Occasion Edit.</h2>
                    <p>
                      Heirloom necklaces, chokers, bangles, and engagement pieces
                      for showroom consultation or direct enquiry.
                    </p>
                  </div>
                  <Link className="text-link" href="/collections/wedding">
                    Explore Wedding Edit <ArrowRight size={14} />
                  </Link>
                </div>
                <div className="products-grid home-product-rail">
                  {weddingOccasionProducts.map((product) => (
                    <ProductCard
                      key={`wedding-${product.id}`}
                      product={product}
                      onEnquire={(p) => openEnquiryModal(p, false)}
                    />
                  ))}
                </div>
              </div>
            </section>
          )}

        {/* 7. Trending Jewellery / Featured Showcase */}
        {merchandisingConfig.showTrendingSection && (
          <section
            className="section"
            id="discover"
            aria-labelledby="discover-title"
          >
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Trending Across Jewellers</span>
                  <h2 id="discover-title">Trending &amp; Featured Pieces.</h2>
                  <p>
                    Inspect weight specs, Direct Buy eligibility, and showroom
                    pricing across verified Nagpur showrooms.
                  </p>
                </div>
                <Link href="/search" className="button button--gold button--sm">
                  Search All {totalActiveProducts} Pieces{" "}
                  <ArrowRight size={13} />
                </Link>
              </div>

              {showcaseProducts.length > 0 ? (
                <div className="products-grid">
                  {showcaseProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onEnquire={(p) => openEnquiryModal(p, false)}
                    />
                  ))}
                </div>
              ) : initialError ? (
                <ErrorState
                  title="Featured jewellery could not be loaded"
                  message={initialError}
                  onRetry={() => router.refresh()}
                />
              ) : (
                <EmptyState
                  title="No verified pieces published yet"
                  description="Approved showcase items from Nagpur showrooms will appear here once published."
                />
              )}
            </div>
          </section>
        )}

        {/* 8. Under ₹50K Finds (Data-Driven, Auto-Hidden if Empty) */}
        {merchandisingConfig.showUnder50kSection && under50kProducts.length > 0 && (
          <section className="section section--alt" aria-labelledby="under50k-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Smart Budget Picks</span>
                  <h2 id="under50k-title">Verified Pieces Under ₹50,000.</h2>
                  <p>
                    Ready-to-buy and priced fine jewellery verified at ₹50,000 or
                    below across participating showrooms.
                  </p>
                </div>
                <Link className="text-link" href="/collections/under-50k">
                  Shop Under ₹50K <ArrowRight size={14} />
                </Link>
              </div>

              <div className="products-grid home-product-rail">
                {under50kProducts.map((product) => (
                  <ProductCard
                    key={`u50-${product.id}`}
                    product={product}
                    onEnquire={(p) => openEnquiryModal(p, false)}
                  />
                ))}
              </div>
            </div>
          </section>
        )}

        {/* 9. Recommended / Recently Viewed */}
        {merchandisingConfig.showRecentlyViewedSection &&
          recommendedProducts.length > 0 && (
            <section
              className="section"
              aria-labelledby="recommended-title"
            >
              <div className="container-wide">
                <div className="section-header">
                  <div className="section-header-copy">
                    <span className="kicker">
                      {recentlyViewedIds.length > 0
                        ? "Based on Your Browsing"
                        : "Tailored Selections"}
                    </span>
                    <h2 id="recommended-title">
                      {recentlyViewedIds.length > 0
                        ? "Inspired by Your Recently Viewed"
                        : "Recommended For You"}
                    </h2>
                    <p>
                      {recentlyViewedIds.length > 0
                        ? "Picked from verified showrooms based on pieces you recently explored."
                        : "Distinct handcrafted highlights across Nagpur's verified categories."}
                    </p>
                  </div>
                  <Link className="text-link" href="/search">
                    View more <ArrowRight size={14} />
                  </Link>
                </div>

                <div className="products-grid home-product-rail">
                  {recommendedProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onEnquire={(p) => openEnquiryModal(p, false)}
                    />
                  ))}
                </div>
              </div>
            </section>
          )}

        {/* 10. Featured Jewellers & Independent Showrooms Directory */}
        {merchandisingConfig.showFeaturedJewellersSection && (
          <section
            className="section section--alt"
            id="shops"
            aria-labelledby="shops-title"
          >
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Explore Independent Shops</span>
                  <h2 id="shops-title">Verified Neighbourhood Jewellers.</h2>
                  <p>
                    Every public showroom has been reviewed and approved by Platform
                    Administration. Visit each jeweller&apos;s digital storefront
                    or contact them directly.
                  </p>
                </div>
                <Link href="/shops" className="button button--light button--sm">
                  View All {totalActiveShops} Jewellers <ArrowRight size={13} />
                </Link>
              </div>

            {shops.length > 0 ? (
              <div className="jeweller-showcase-grid">
                {shops.map((shop) => {
                  const safeBanner =
                    sanitizePublicMediaUrl(shop.bannerUrl, PLACEHOLDER_SHOP_COVER) ||
                    PLACEHOLDER_SHOP_COVER;
                  const safeLogo = sanitizePublicMediaUrl(shop.logoUrl);
                  return (
                  <article className="jeweller-card" key={shop.id}>
                    <div className="jeweller-card-cover">
                      <img
                        src={safeBanner}
                        alt={`${shop.displayName} showroom`}
                        loading="lazy"
                        decoding="async"
                      />
                      <div
                        className="jeweller-card-avatar"
                        style={{ overflow: "hidden" }}
                      >
                        {safeLogo ? (
                          <img
                            src={safeLogo}
                            alt={`${shop.displayName} logo`}
                            loading="lazy"
                            decoding="async"
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "cover",
                            }}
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
                            <MapPin size={12} /> {shop.locality || "Nagpur"}
                          </div>
                        </div>
                        <span className="badge badge--success">
                          <BadgeCheck size={12} /> Verified
                        </span>
                      </div>

                      <p className="jeweller-about">
                        {shop.description ||
                          "Verified Nagpur fine jewellery showroom accepting product and custom design enquiries."}
                      </p>

                      <div className="jeweller-specs">
                        <div className="jeweller-spec-item">
                          <span>{shop.productCount ?? 0} active listings</span>
                        </div>
                        {typeof shop.activeBranchCount === "number" &&
                          shop.activeBranchCount > 0 && (
                            <>
                              <span>·</span>
                              <div className="jeweller-spec-item">
                                <span>
                                  {shop.activeBranchCount}{" "}
                                  {shop.activeBranchCount === 1
                                    ? "showroom branch"
                                    : "branches"}
                                </span>
                              </div>
                            </>
                          )}
                      </div>

                      <div className="jeweller-card-foot">
                        <span style={{ fontSize: 11, color: "var(--muted)" }}>
                          Direct Showroom Enquiry
                        </span>
                        <Link
                          href={`/shops/${shop.slug}`}
                          className="button button--gold button--sm"
                        >
                          Visit Showroom <ArrowUpRight size={13} />
                        </Link>
                      </div>
                    </div>
                  </article>
                  );
                })}
              </div>
            ) : initialError ? (
              <ErrorState
                title="Verified showrooms could not be loaded"
                message={initialError}
                onRetry={() => router.refresh()}
              />
            ) : (
              <EmptyState
                title="No verified showrooms published yet"
                description="Verified showrooms in Nagpur will appear here as soon as administrative review completes."
              />
            )}
          </div>
        </section>
        )}

        {/* 11. New Arrivals */}
        {merchandisingConfig.showNewArrivalsSection && recentProducts.length > 0 && (
          <section
            className="section"
            aria-labelledby="recent-title"
          >
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Latest Additions</span>
                  <h2 id="recent-title">New Arrivals.</h2>
                  <p>
                    Freshly approved designs published by verified ateliers across
                    Nagpur.
                  </p>
                </div>
                <Link className="text-link" href="/collections/new-arrivals">
                  Browse new arrivals <ArrowRight size={14} />
                </Link>
              </div>

              <div className="products-grid home-product-rail">
                {recentProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onEnquire={(p) => openEnquiryModal(p, false)}
                  />
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Custom Jewellery Design Studio Banner */}
        <section className="section" id="custom" aria-labelledby="custom-title">
          <div className="container-wide">
            <div className="custom-banner">
              <div className="custom-banner-copy">
                <span className="custom-banner-eyebrow">
                  <Sparkles size={13} /> Your Vision, Their Craft
                </span>
                <h2 id="custom-title">
                  Have a design in mind?
                  <br />
                  Let&apos;s make it personal.
                </h2>
                <p>
                  Share design notes, preferred purity, approximate weight or
                  heirloom restyling ideas with a verified Nagpur showroom. Your
                  enquiry routes directly into their showroom desk for
                  quotation.
                </p>
                <div className="hero-actions">
                  <Link
                    href="/custom-request"
                    className="button button--gold"
                  >
                    Start a Custom Design Request <ArrowRight size={15} />
                  </Link>
                </div>
              </div>

              <div className="custom-banner-art" style={{ position: "relative" }}>
                <JewelleryImage
                  src="https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=1100&q=80"
                  alt="Fine Indian bridal craftsmanship"
                  fill
                  priority
                  sizes="(max-width: 820px) 100vw, 520px"
                />
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section
          className="section section--alt"
          id="how-it-works"
          aria-labelledby="steps-title"
        >
          <div className="container-wide">
            <div className="section-header">
              <div className="section-header-copy">
                <span className="kicker">The Experience</span>
                <h2 id="steps-title">
                  From Discovery to Showroom Consultation.
                </h2>
                <p>
                  A straightforward discovery and direct enquiry workflow
                  designed around in-store jewellery verification.
                </p>
              </div>
            </div>

            <div className="steps-grid">
              <div className="step-card">
                <span className="step-number">01</span>
                <h3>Discover Verified Shops</h3>
                <p>
                  Explore verified neighbourhood jewellers across Nagpur and
                  compare individual showroom collections.
                </p>
              </div>

              <div className="step-card">
                <span className="step-number">02</span>
                <h3>Review Specifications</h3>
                <p>
                  Inspect gross and net weights, availability status,
                  photographs, and declared attributes side-by-side.
                </p>
              </div>

              <div className="step-card">
                <span className="step-number">03</span>
                <h3>Buy Direct or Request Quotation</h3>
                <p>
                  Checkout eligible fixed-price items directly online or send
                  product and custom enquiries straight into the showroom desk.
                </p>
              </div>

              <div className="step-card">
                <span className="step-number">04</span>
                <h3>Shop &amp; Collect or Delivery</h3>
                <p>
                  Choose verified in-store counter inspection &amp; collection or
                  showroom delivery where enabled by the participating jeweller.
                </p>
              </div>
            </div>

            <div className="home-support-strip">
              <div className="home-support-copy">
                <HelpCircle size={18} color="var(--gold-dark)" />
                <div>
                  <strong>Need sizing help, care tips, or guidance on Showroom Collection vs Delivery?</strong>
                  <span>Explore customer guides, verification standards, and FAQs.</span>
                </div>
              </div>
              <div className="home-support-links">
                <Link href="/help" className="facet-pill-btn">Help Centre</Link>
                <Link href="/guides/ring-size" className="facet-pill-btn">Ring Size Guide</Link>
                <Link href="/guides/jewellery-care" className="facet-pill-btn">Jewellery Care</Link>
                <Link href="/faqs" className="facet-pill-btn">FAQs</Link>
              </div>
            </div>
          </div>
        </section>

        {/* Jeweller Onboarding Callout */}
        <section className="section home-seller-callout">
          <div className="container-wide">
            <div
              className="home-seller-callout-card"
              style={{
                background: "var(--paper-2)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius-lg)",
                padding: "48px 36px",
                textAlign: "center",
              }}
            >
              <span
                className="hero-eyebrow"
                style={{ justifyContent: "center" }}
              >
                For Neighbourhood Jewellers
              </span>
              <h2
                style={{
                  fontSize: "clamp(28px, 3.5vw, 42px)",
                  margin: "12px 0 10px",
                }}
              >
                Operate an independent showroom in Nagpur?
              </h2>
              <p
                style={{
                  color: "var(--muted)",
                  maxWidth: 580,
                  margin: "0 auto 24px",
                  lineHeight: 1.8,
                }}
              >
                Publish your showroom catalogue, import CSV inventory securely,
                and manage customer enquiries through our dedicated Jeweller
                Portal.
              </p>
              <div
                style={{
                  display: "flex",
                  gap: 12,
                  justifyContent: "center",
                  flexWrap: "wrap",
                }}
              >
                <Link href="/seller/login" className="button button--dark">
                  Jeweller Portal Login <ArrowRight size={14} />
                </Link>
                <Link href="/seller/register" className="button button--quiet">
                  Register Your Showroom <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />

      {/* Direct Showroom Enquiry / Custom Design Modal */}
      {(modalProduct || customOpen) && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeEnquiryModal();
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="request-title"
          >
            <div className="modal-header">
              <div>
                <span className="hero-eyebrow" style={{ marginBottom: 4 }}>
                  {modalProduct
                    ? "Direct Product Enquiry"
                    : "Custom Jewellery Design Studio"}
                </span>
                <h2 id="request-title">
                  {submittedEnquiry
                    ? "Enquiry Sent to Showroom"
                    : modalProduct
                    ? `Enquire: ${modalProduct.title}`
                    : "Share Your Custom Design Idea"}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={closeEnquiryModal}
                aria-label="Close form"
              >
                <X size={18} />
              </button>
            </div>

            {submittedEnquiry ? (
              <div style={{ textAlign: "center", padding: "18px 8px" }}>
                <CheckCircle2
                  size={44}
                  color="var(--green)"
                  style={{ margin: "0 auto 12px" }}
                />
                <h3 style={{ fontSize: 18, marginBottom: 6 }}>
                  Sent to {submittedEnquiry.shop?.displayName || "Showroom"}
                </h3>
                <p
                  style={{
                    fontSize: 13,
                    color: "var(--muted)",
                    lineHeight: 1.6,
                    marginBottom: 16,
                  }}
                >
                  Reference:{" "}
                  <code>{submittedEnquiry.referenceNumber || submittedEnquiry.id}</code>
                  <br />
                  Status:{" "}
                  <span className="badge badge--info">
                    {submittedEnquiry.status}
                  </span>
                </p>
                <p
                  style={{
                    fontSize: 12.5,
                    color: "var(--muted)",
                    marginBottom: 22,
                  }}
                >
                  Track seller responses and formal quotations anytime in your
                  Enquiries dashboard.
                </p>
                <div
                  style={{
                    display: "flex",
                    gap: 10,
                    justifyContent: "center",
                    flexWrap: "wrap",
                  }}
                >
                  <Link
                    href="/customer/bookings"
                    className="button button--gold button--sm"
                    onClick={closeEnquiryModal}
                  >
                    Track My Enquiries <ArrowRight size={13} />
                  </Link>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={closeEnquiryModal}
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : !isSignedIn ? (
              <div style={{ textAlign: "center", padding: "18px 8px" }}>
                <p
                  style={{
                    fontSize: 13.5,
                    color: "var(--muted)",
                    lineHeight: 1.7,
                    marginBottom: 18,
                  }}
                >
                  Sign in to your AURIVON customer account to send direct enquiries
                  or bespoke design briefs and track formal showroom quotations.
                </p>
                <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                  <Link
                    href={
                      modalProduct
                        ? `/customer/login?returnUrl=${encodeURIComponent(
                            `/product/${modalProduct.slug || modalProduct.id}`
                          )}`
                        : "/customer/login?returnUrl=%2Fcustom-request"
                    }
                    className="button button--gold button--sm"
                    onClick={closeEnquiryModal}
                  >
                    Sign In to Enquire <ArrowRight size={13} />
                  </Link>
                  <Link
                    href="/custom-request"
                    className="button button--light button--sm"
                    onClick={closeEnquiryModal}
                  >
                    Open Custom Jewellery Studio
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <p
                  style={{
                    color: "var(--muted)",
                    fontSize: 12,
                    lineHeight: 1.7,
                    marginBottom: 18,
                  }}
                >
                  {modalProduct ? (
                    <>
                      Your enquiry routes straight to{" "}
                      <strong>
                        {modalProduct.shop?.displayName ||
                          "the verified showroom"}
                      </strong>{" "}
                      in {modalProduct.shop?.locality || "Nagpur"}. The showroom
                      team will respond with quotation details and viewing
                      slots.
                    </>
                  ) : (
                    "Choose a verified Nagpur showroom to receive your custom jewellery brief."
                  )}
                </p>

                {modalProduct && (
                  <div
                    style={{
                      display: "flex",
                      gap: 14,
                      alignItems: "center",
                      padding: "12px 14px",
                      background: "var(--paper-2)",
                      borderRadius: "var(--radius)",
                      marginBottom: 18,
                      border: "1px solid var(--line)",
                    }}
                  >
                    <img
                      src={getProductPrimaryImage(modalProduct)}
                      alt={modalProduct.title}
                      style={{
                        width: 54,
                        height: 54,
                        objectFit: "cover",
                        borderRadius: 6,
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ fontSize: 13, display: "block" }}>
                        {modalProduct.title}
                      </strong>
                      <span style={{ fontSize: 11, color: "var(--muted)" }}>
                        {formatWeightGrams(
                          modalProduct.grossWeight,
                          modalProduct.netWeight
                        )}{" "}
                        · {formatAvailabilityLabel(modalProduct.availabilityStatus)}
                      </span>
                    </div>
                  </div>
                )}

                <form onSubmit={submitRequest}>
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor="customer-name">Full Name *</label>
                      <input
                        id="customer-name"
                        autoComplete="name"
                        required
                        maxLength={100}
                        value={form.name}
                        onChange={(e) =>
                          setForm({ ...form, name: e.target.value })
                        }
                        placeholder="e.g. Ananya Deshmukh"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="customer-email">Email Address *</label>
                      <input
                        id="customer-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={form.email}
                        onChange={(e) =>
                          setForm({ ...form, email: e.target.value })
                        }
                        placeholder="you@example.com"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="customer-phone">
                        Mobile Number (10 digits)
                      </label>
                      <input
                        id="customer-phone"
                        autoComplete="tel"
                        type="tel"
                        value={form.phone}
                        onChange={(e) =>
                          setForm({ ...form, phone: e.target.value })
                        }
                        placeholder="9876543210"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="contact-method">Preferred Contact</label>
                      <select
                        id="contact-method"
                        value={form.contact}
                        onChange={(e) =>
                          setForm({ ...form, contact: e.target.value })
                        }
                      >
                        <option value="Phone">Phone Call</option>
                        <option value="WhatsApp">WhatsApp</option>
                        <option value="Email">Email</option>
                      </select>
                    </div>

                    {customOpen && (
                      <>
                        <div className="form-field">
                          <label htmlFor="preferred-shop">
                            Select Verified Showroom *
                          </label>
                          <select
                            id="preferred-shop"
                            required
                            value={form.shopId}
                            onChange={(e) =>
                              setForm({ ...form, shopId: e.target.value })
                            }
                          >
                            {shops.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.displayName} ({s.locality || "Nagpur"})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="form-field">
                          <label htmlFor="budget">
                            Estimated Budget Range (Optional)
                          </label>
                          <select
                            id="budget"
                            value={form.budget}
                            onChange={(e) =>
                              setForm({ ...form, budget: e.target.value })
                            }
                          >
                            <option value="">
                              Prefer showroom recommendation
                            </option>
                            <option value="Under ₹50,000">Under ₹50,000</option>
                            <option value="₹50,000 – ₹1,50,000">
                              ₹50,000 – ₹1,50,000
                            </option>
                            <option value="₹1,50,000 – ₹3,00,000">
                              ₹1,50,000 – ₹3,00,000
                            </option>
                            <option value="₹3,00,000+">
                              ₹3,00,000+ (Bridal / Trousseau)
                            </option>
                          </select>
                        </div>
                      </>
                    )}

                    <div className="form-field form-field--full">
                      <label htmlFor="request-notes">
                        Message / Specifications *
                      </label>
                      <textarea
                        id="request-notes"
                        required
                        minLength={5}
                        maxLength={1500}
                        value={form.notes}
                        onChange={(e) =>
                          setForm({ ...form, notes: e.target.value })
                        }
                        placeholder="Specify ring/bangle sizing, purity preference, viewing schedule, or bespoke details."
                      />
                    </div>
                  </div>

                  <div className="form-actions" style={{ marginTop: 16 }}>
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={closeEnquiryModal}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="button button--gold"
                    >
                      {busy ? "Submitting..." : "Submit Showroom Enquiry"}{" "}
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
