"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useEffect, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Award,
  BadgeCheck,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  HelpCircle,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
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
  OCCASION_DISCOVERY_TILES,
  PRICE_BUDGET_TIERS,
} from "@/lib/discovery/navigation";
import {
  DEFAULT_EDITORIAL_CAMPAIGNS,
  DEFAULT_HERO_SLIDES,
  DEFAULT_HOMEPAGE_SECTION_CONFIG,
} from "@/lib/discovery/merchandising-config";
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
    under999Products = [],
    bestsellerProducts = [],
    sameDayProducts = [],
    goldSpotlightProducts = [],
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
  const featuredShops = shops.slice(0, 6);
  const heroSlides =
    merchandisingConfig.heroSlides && merchandisingConfig.heroSlides.length > 0
      ? merchandisingConfig.heroSlides
      : DEFAULT_HERO_SLIDES;
  const editorialCampaigns =
    merchandisingConfig.editorialCampaigns && merchandisingConfig.editorialCampaigns.length > 0
      ? merchandisingConfig.editorialCampaigns
      : DEFAULT_EDITORIAL_CAMPAIGNS;

  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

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
    if (heroSlides.length <= 1 || heroPaused) return;
    const timer = window.setInterval(() => {
      setActiveSlideIdx((prev) => (prev + 1) % heroSlides.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [heroSlides.length, heroPaused]);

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
        {/* Editorial Hero Campaign Banner (Separate Desktop & Mobile Crops) */}
        {(() => {
          const slide = heroSlides[activeSlideIdx % heroSlides.length];
          return (
            <section
              className="hero-campaign-section"
              aria-labelledby="hero-title"
              onMouseEnter={() => setHeroPaused(true)}
              onMouseLeave={() => setHeroPaused(false)}
              onFocusCapture={() => setHeroPaused(true)}
              onBlurCapture={() => setHeroPaused(false)}
            >
              <div className="hero-campaign-media">
                <div className="hero-campaign-img hero-campaign-img--desktop">
                  <JewelleryImage
                    src={slide.desktopImageUrl}
                    alt={slide.alt}
                    fill
                    priority
                    sizes="100vw"
                  />
                </div>
                <div className="hero-campaign-img hero-campaign-img--mobile">
                  <JewelleryImage
                    src={slide.mobileImageUrl || slide.desktopImageUrl}
                    alt={slide.alt}
                    fill
                    priority
                    sizes="100vw"
                  />
                </div>
                <div className="hero-campaign-scrim" aria-hidden="true" />
              </div>

              <div className="container-wide hero-campaign-inner">
                <div className="hero-campaign-copy">
                  <div className="hero-campaign-eyebrow">
                    <span>{slide.eyebrow}</span>
                  </div>
                  <h1 id="hero-title">{slide.heading}</h1>
                  <p className="hero-campaign-lead">{slide.subheading}</p>

                  <div className="hero-campaign-actions">
                    <Link className="button button--gold" href={slide.ctaHref}>
                      {slide.ctaLabel} <ArrowRight size={15} />
                    </Link>
                    {slide.secondaryCtaLabel && slide.secondaryCtaHref && (
                      <Link className="button hero-secondary-cta" href={slide.secondaryCtaHref}>
                        {slide.secondaryCtaLabel}
                      </Link>
                    )}
                    <button
                      type="button"
                      className="button hero-tertiary-cta"
                      onClick={() => openEnquiryModal(null, true)}
                    >
                      <Sparkles size={14} /> Custom Studio
                    </button>
                  </div>

                  <div className="hero-campaign-meta">
                    <div className="hero-campaign-stat">
                      <Store size={14} aria-hidden="true" />
                      <span>
                        {totalActiveShops > 0 ? (
                          <>
                            <strong>{totalActiveShops}</strong> Verified Showrooms
                          </>
                        ) : (
                          <>Verified Independent Showrooms</>
                        )}
                      </span>
                    </div>
                    {totalActiveProducts > 0 && (
                      <>
                        <span className="hero-meta-dot" aria-hidden="true">·</span>
                        <div className="hero-campaign-stat">
                          <Sparkles size={14} aria-hidden="true" />
                          <span>
                            <strong>{totalActiveProducts}</strong> Curated Pieces
                          </span>
                        </div>
                      </>
                    )}
                    <span className="hero-meta-dot" aria-hidden="true">·</span>
                    <div className="hero-campaign-stat">
                      <ShieldCheck size={14} aria-hidden="true" />
                      <span>Direct Buy &amp; Showroom Quotations</span>
                    </div>
                  </div>
                </div>
              </div>

              {heroSlides.length > 1 && (
                <div className="hero-campaign-controls" aria-label="Campaign banner slides">
                  <button
                    type="button"
                    className="hero-slide-arrow"
                    aria-label="Previous campaign slide"
                    onClick={() =>
                      setActiveSlideIdx((prev) => (prev - 1 + heroSlides.length) % heroSlides.length)
                    }
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <div className="hero-slide-dots" role="tablist" aria-label="Choose campaign slide">
                    {heroSlides.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        role="tab"
                        aria-selected={idx === activeSlideIdx % heroSlides.length}
                        aria-label={`View slide ${idx + 1}: ${s.heading}`}
                        className={`hero-slide-dot ${idx === activeSlideIdx % heroSlides.length ? "is-active" : ""}`}
                        onClick={() => setActiveSlideIdx(idx)}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    className="hero-slide-arrow"
                    aria-label="Next campaign slide"
                    onClick={() => setActiveSlideIdx((prev) => (prev + 1) % heroSlides.length)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </section>
          );
        })()}

        {/* Trust Bar */}
        <div className="trust-bar" id="trust">
          <div className="container-wide trust-bar-inner">
            <div className="trust-bar-item">
              <Store size={17} /> Platform-Verified Jewellers
            </div>
            <div className="trust-bar-item">
              <BadgeCheck size={17} /> Transparent Specs &amp; Pricing
            </div>
            <div className="trust-bar-item">
              <Sparkles size={17} /> Direct Buy &amp; Quotations
            </div>
            <div className="trust-bar-item">
              <MapPin size={17} /> Showroom Collection &amp; Delivery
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
                          <JewelleryImage
                            src={
                              sanitizePublicMediaUrl(cat.imageUrl, fallbackCatImg) ||
                              fallbackCatImg
                            }
                            alt={cat.name}
                            fill
                            sizes="(max-width: 640px) 38vw, (max-width: 1080px) 25vw, 18vw"
                          />
                        </div>
                        <strong>{cat.name}</strong>
                        <span>
                          {(cat.productCount ?? 0) > 0
                            ? `${cat.productCount} ${cat.productCount === 1 ? "piece" : "pieces"}`
                            : "Explore craft"}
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
                    <div className="material-card-media">
                      <JewelleryImage
                        src={mat.imageUrl}
                        alt={mat.label}
                        fill
                        sizes="(max-width: 720px) 44vw, 18vw"
                      />
                    </div>
                    <div className="material-card-body">
                      <span className="material-tag">{mat.accentTag}</span>
                      <strong>{mat.label}</strong>
                      <p>{mat.subtitle}</p>
                      <span className="material-cta">
                        Browse <ArrowRight size={12} />
                      </span>
                    </div>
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

                <div className="collection-editorial-grid">
                  {curatedCollections.slice(0, 8).map((col) => (
                    <Link key={col.slug} href={col.href} className="collection-editorial-card">
                      <div className="collection-editorial-media">
                        <JewelleryImage
                          src={
                            sanitizePublicMediaUrl(
                              col.imageUrl,
                              DEFAULT_CATEGORY_HERO_IMAGE
                            ) || DEFAULT_CATEGORY_HERO_IMAGE
                          }
                          alt={col.title}
                          fill
                          sizes="(max-width: 640px) 70vw, (max-width: 1080px) 50vw, 25vw"
                        />
                        <div className="collection-editorial-scrim" aria-hidden="true" />
                      </div>
                      <div className="collection-editorial-overlay">
                        <span className="collection-editorial-count">
                          {col.productCount > 0
                            ? `${col.productCount} piece${col.productCount === 1 ? "" : "s"}`
                            : "Curated Edit"}
                        </span>
                        <strong>{col.title}</strong>
                        <p>{col.subtitle}</p>
                        <span className="collection-editorial-cta">
                          Explore Edit <ArrowRight size={12} />
                        </span>
                      </div>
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

        {/* 5b. Under ₹999 Fashion Finds & Same-Day Eligible Highlights */}
        {under999Products.length > 0 && (
          <section className="section section--alt" aria-labelledby="under-999-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Everyday Fashion Under ₹999</span>
                  <h2 id="under-999-title">Trendy Ready-Stock Picks Under ₹999.</h2>
                  <p>
                    Affordable artificial, oxidised, and plated fashion jewellery ready for direct online purchase.
                  </p>
                </div>
                <Link className="text-link" href="/search?maxPrice=999">
                  Shop all Under ₹999 <ArrowRight size={14} />
                </Link>
              </div>
              <div className="products-grid home-product-rail">
                {under999Products.map((product) => (
                  <ProductCard
                    key={`u999-${product.id}`}
                    product={product}
                    onEnquire={(p) => openEnquiryModal(p, false)}
                  />
                ))}
              </div>
            </div>
          </section>
        )}

        {merchandisingConfig.showSameDaySection !== false && sameDayProducts.length > 0 && (
          <section className="section" aria-labelledby="same-day-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Hyperlocal Express</span>
                  <h2 id="same-day-title">Same-Day Delivery Eligible.</h2>
                  <p>
                    Ready-stock fashion &amp; jewellery pieces from verified local showrooms offering configured same-day dispatch.
                  </p>
                </div>
                <Link className="text-link" href="/search?sameDay=1">
                  Explore Same-Day Items <ArrowRight size={14} />
                </Link>
              </div>
              <div className="products-grid home-product-rail">
                {sameDayProducts.map((product) => (
                  <ProductCard
                    key={`sameday-${product.id}`}
                    product={product}
                    onEnquire={(p) => openEnquiryModal(p, false)}
                  />
                ))}
              </div>
            </div>
          </section>
        )}

        {bestsellerProducts.length > 0 && (
          <section className="section section--alt" aria-labelledby="bestsellers-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Popular Across Showrooms</span>
                  <h2 id="bestsellers-title">Bestselling Picks.</h2>
                  <p>
                    Frequently chosen styles spanning fashion essentials, silver accents, and fine atelier crafts.
                  </p>
                </div>
                <Link className="text-link" href="/search?sort=popularity">
                  View all Bestsellers <ArrowRight size={14} />
                </Link>
              </div>
              <div className="products-grid home-product-rail">
                {bestsellerProducts.map((product) => (
                  <ProductCard
                    key={`best-${product.id}`}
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

            {featuredShops.length > 0 ? (
              <div className="jeweller-showcase-grid">
                {featuredShops.map((shop) => {
                  const safeBanner =
                    sanitizePublicMediaUrl(shop.bannerUrl, PLACEHOLDER_SHOP_COVER) ||
                    PLACEHOLDER_SHOP_COVER;
                  const safeLogo = sanitizePublicMediaUrl(shop.logoUrl);
                  return (
                  <article className="jeweller-card" key={shop.id}>
                    <div className="jeweller-card-cover">
                      <JewelleryImage
                        src={safeBanner}
                        alt={`${shop.displayName} showroom`}
                        fill
                        sizes="(max-width: 720px) 100vw, (max-width: 1080px) 50vw, 33vw"
                      />
                      <div
                        className="jeweller-card-avatar"
                        style={{ overflow: "hidden" }}
                      >
                        {safeLogo ? (
                          <JewelleryImage
                            src={safeLogo}
                            alt={`${shop.displayName} logo`}
                            width={52}
                            height={52}
                            sizes="52px"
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
                        {(shop.productCount ?? 0) > 0 && (
                          <div className="jeweller-spec-item">
                            <span>{shop.productCount} active listings</span>
                          </div>
                        )}
                        {(shop.productCount ?? 0) > 0 &&
                          typeof shop.activeBranchCount === "number" &&
                          shop.activeBranchCount > 0 && <span>·</span>}
                        {typeof shop.activeBranchCount === "number" &&
                          shop.activeBranchCount > 0 && (
                            <div className="jeweller-spec-item">
                              <span>
                                {shop.activeBranchCount}{" "}
                                {shop.activeBranchCount === 1
                                  ? "showroom branch"
                                  : "branches"}
                              </span>
                            </div>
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

        {/* Shop by Occasion */}
        {merchandisingConfig.showOccasionsSection !== false && (
          <section className="section section--alt" id="occasions" aria-labelledby="occasions-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Milestones &amp; Celebrations</span>
                  <h2 id="occasions-title">Shop by Occasion.</h2>
                  <p>
                    Discover jewellery suited to weddings, engagements, anniversaries, festive mornings, and everyday styling.
                  </p>
                </div>
                <Link className="text-link" href="/collections">
                  Explore all edits <ArrowRight size={14} />
                </Link>
              </div>

              <div className="occasion-cards-grid">
                {OCCASION_DISCOVERY_TILES.map((occ) => (
                  <Link key={occ.slug} href={occ.href} className="occasion-card">
                    <div className="occasion-card-media">
                      <JewelleryImage
                        src={occ.imageUrl}
                        alt={occ.label}
                        fill
                        sizes="(max-width: 640px) 48vw, (max-width: 1080px) 32vw, 18vw"
                      />
                      <div className="occasion-card-scrim" aria-hidden="true" />
                    </div>
                    <div className="occasion-card-copy">
                      <span>{occ.eyebrow}</span>
                      <strong>{occ.label}</strong>
                      <small>{occ.subtitle}</small>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Gifting & Editorial Campaigns (Admin Configurable) */}
        {merchandisingConfig.showCampaignsSection !== false && editorialCampaigns.length > 0 && (
          <section className="section" id="campaigns" aria-labelledby="campaigns-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Editorial Campaigns</span>
                  <h2 id="campaigns-title">Gifting &amp; Signature Stories.</h2>
                  <p>
                    Curated visual edits highlighting gifting moments, contemporary styling, and regional artistry across Nagpur jewellers.
                  </p>
                </div>
                <Link className="text-link" href="/collections/gifting">
                  Browse Gifting <ArrowRight size={14} />
                </Link>
              </div>

              <div className="campaigns-editorial-grid">
                {editorialCampaigns.map((camp) => (
                  <Link key={camp.id} href={camp.href} className="campaign-editorial-card">
                    <div className="campaign-editorial-media">
                      <JewelleryImage
                        src={camp.imageUrl}
                        alt={camp.alt}
                        fill
                        sizes="(max-width: 720px) 100vw, 33vw"
                      />
                    </div>
                    <div className="campaign-editorial-body">
                      <span className="campaign-editorial-eyebrow">{camp.eyebrow}</span>
                      <h3>{camp.title}</h3>
                      <p>{camp.subtitle}</p>
                      <span className="campaign-editorial-cta">
                        {camp.ctaLabel} <ArrowRight size={13} />
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Secondary Heritage Spotlight: Fine Gold Jewellery */}
        {merchandisingConfig.showGoldSpotlightSection !== false && goldSpotlightProducts.length > 0 && (
          <section className="section" aria-labelledby="gold-spotlight-title">
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Fine Heritage Showroom Collection</span>
                  <h2 id="gold-spotlight-title">Gold Jewellery &amp; Bridal Consultation.</h2>
                  <p>
                    22K &amp; 18K gold necklaces, bangles, and mangalsutras with live bullion rate references and showroom quotations.
                  </p>
                </div>
                <Link className="text-link" href="/category/gold">
                  Browse Gold Jewellery <ArrowRight size={14} />
                </Link>
              </div>
              <div className="products-grid home-product-rail">
                {goldSpotlightProducts.map((product) => (
                  <ProductCard
                    key={`gold-spot-${product.id}`}
                    product={product}
                    onEnquire={(p) => openEnquiryModal(p, false)}
                  />
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Custom Jewellery Design Studio Banner */}
        <section className="section section--alt" id="custom" aria-labelledby="custom-title">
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
                  src="/images/categories/cat-bridal.jpg"
                  alt="Handcrafted bridal gold and gemstone craftsmanship"
                  fill
                  sizes="(max-width: 820px) 100vw, 520px"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Trust & Shopping Assurance */}
        {merchandisingConfig.showAssuranceSection !== false && (
          <section
            className="section"
            id="how-it-works"
            aria-labelledby="steps-title"
          >
            <div className="container-wide">
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">The AURIVON Assurance</span>
                  <h2 id="steps-title">
                    From Discovery to Showroom Handover.
                  </h2>
                  <p>
                    Clear marketplace standards across verified jeweller listings, quotation workflows, showroom collection, and seller-configured delivery.
                  </p>
                </div>
              </div>

              <div className="steps-grid">
                <div className="step-card">
                  <span className="step-number">01</span>
                  <div className="step-icon-line"><Award size={16} color="var(--gold-dark)" /></div>
                  <h3>Verified Jewellers</h3>
                  <p>
                    Public storefronts belong only to jewellers whose KYC documentation and showroom profiles have been approved by Platform Administration.
                  </p>
                </div>

                <div className="step-card">
                  <span className="step-number">02</span>
                  <div className="step-icon-line"><ShieldCheck size={16} color="var(--gold-dark)" /></div>
                  <h3>Transparent Information</h3>
                  <p>
                    Inspect declared weights, purity, attributes, pricing mode, and stock availability before buying directly or submitting a formal enquiry.
                  </p>
                </div>

                <div className="step-card">
                  <span className="step-number">03</span>
                  <div className="step-icon-line"><Store size={16} color="var(--gold-dark)" /></div>
                  <h3>Shop &amp; Collect</h3>
                  <p>
                    Reserve pieces online and visit the fulfilling Nagpur showroom branch with your single-use collection passcode for in-store inspection.
                  </p>
                </div>

                <div className="step-card">
                  <span className="step-number">04</span>
                  <div className="step-icon-line"><Truck size={16} color="var(--gold-dark)" /></div>
                  <h3>Shop &amp; Deliver</h3>
                  <p>
                    Direct courier or showroom dispatch is available on eligible pieces where configured for home delivery across supported PIN codes.
                  </p>
                </div>
              </div>

              <div className="home-support-strip">
                <div className="home-support-copy">
                  <HelpCircle size={18} color="var(--gold-dark)" />
                  <div>
                    <strong>Need sizing help, care guidance, or fulfilment details?</strong>
                    <span>Explore verified customer guides, checkout policies, and FAQs.</span>
                  </div>
                </div>
                <div className="home-support-links">
                  <Link href="/help" className="facet-pill-btn">Help Centre</Link>
                  <Link href="/guides/ring-size" className="facet-pill-btn">Ring Size Guide</Link>
                  <Link href="/guides/jewellery-care" className="facet-pill-btn">Jewellery Care</Link>
                  <Link href="/guides/fulfilment" className="facet-pill-btn">Fulfilment Guide</Link>
                  <Link href="/faqs" className="facet-pill-btn">FAQs</Link>
                </div>
              </div>
            </div>
          </section>
        )}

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
