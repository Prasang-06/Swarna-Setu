"use client";

import Link from "next/link";
import { useState, useMemo, useEffect, useRef, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Heart,
  Info,
  MapPin,
  Minus,
  Phone,
  Plus,
  Scale,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  X,
} from "lucide-react";
import { useDemoStore } from "@/components/demo-store";
import { JewelleryImage } from "@/components/ui/jewellery-image";
import { ProductCard } from "@/components/product-card";
import { SiteFooter } from "@/components/site-footer";
import type { SerializedProduct } from "@/actions/catalogue";
import { getPublicProductsByIdsAction } from "@/actions/discovery";
import { submitEnquiryAction, type SerializedEnquiry } from "@/actions/enquiries";
import { checkProductPinDeliveryAction } from "@/actions/fulfilment";
import type { SessionSummary } from "@/actions/auth";
import type { SerializedShop } from "@/actions/shops";
import type { DeliveryEligibilityResult } from "@/lib/fulfilment/types";
import type { ProductRecommendationsResult } from "@/lib/discovery/types";
import {
  formatAvailabilityLabel,
  formatInrAmount,
  formatWeightGrams,
  getProductAttribute,
  getProductGalleryImages,
  getProductPrimaryImage,
  niceDate,
} from "@/lib/catalogue/formatters";
import {
  isProductCustomisationAvailable,
  resolveProductPurchasePolicy,
} from "@/lib/catalogue/purchasing";
import {
  formatMaterialDisplayLabel,
  resolveCompareAtDiscount,
} from "@/lib/catalogue/materials";
import { trackClientAnalyticsEvent } from "@/lib/analytics/client";

const RING_SIZES = ["10", "12", "14 (Standard)", "16", "18", "20"];
const BANGLE_SIZES = ['2.4 (2.25" dia)', '2.6 (2.375" Standard)', '2.8 (2.50" dia)'];
const CHAIN_LENGTHS = ["16 inches", "18 inches (Standard)", "20 inches"];

interface ProductDetailViewProps {
  product: SerializedProduct;
  initialRecommendations: ProductRecommendationsResult;
  shopBranches: NonNullable<SerializedShop["branches"]>;
  initialRecentlyViewed: SerializedProduct[] | null;
  initialSession: SessionSummary | null;
}

export function ProductDetailView({
  product,
  initialRecommendations,
  shopBranches,
  initialRecentlyViewed,
  initialSession,
}: ProductDetailViewProps) {
  const {
    favorites,
    compareIds,
    recentlyViewedIds,
    hydrated,
    toggleFavorite,
    toggleCompare,
    recordRecentlyViewed,
    addToCart,
    showToast,
  } = useDemoStore();

  const [selectedImgIdx, setSelectedImgIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState("");
  const defaultVariant =
    (product.variants && product.variants.find((v) => v.isDefault)) ||
    (product.variants && product.variants[0]) ||
    null;
  const [selectedVariantId, setSelectedVariantId] = useState<string>(defaultVariant?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [pinInput, setPinInput] = useState("");
  const [pinCheckBusy, setPinCheckBusy] = useState(false);
  const [pinCheckResult, setPinCheckResult] = useState<DeliveryEligibilityResult | null>(null);
  const [pinCheckError, setPinCheckError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [customMode, setCustomMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submittedEnquiry, setSubmittedEnquiry] =
    useState<SerializedEnquiry | null>(null);
  const [recentProducts, setRecentProducts] = useState<SerializedProduct[]>(
    initialRecentlyViewed ?? []
  );

  const recordedProductIdRef = useRef<string | null>(null);

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    metal: true,
    stone: true,
    general: true,
    description: true,
  });

  const [form, setForm] = useState({
    name: initialSession?.authenticated ? initialSession.displayName || "" : "",
    email: initialSession?.authenticated ? initialSession.email || "" : "",
    phone: initialSession?.authenticated ? initialSession.phone || "" : "",
    contact: "Phone",
    customisationDetails: "",
    notes: "",
  });

  useEffect(() => {
    setSelectedImgIdx(0);
    setSelectedOption("");
    setModalOpen(false);
    setSubmittedEnquiry(null);
    recordedProductIdRef.current = null;
  }, [product.id]);

  // Record product view once hydration finishes so auth DB sync & guest storage both work cleanly
  useEffect(() => {
    if (!hydrated || recordedProductIdRef.current === product.id) return;
    recordedProductIdRef.current = product.id;
    recordRecentlyViewed(product.id);
    trackClientAnalyticsEvent({
      eventName: "product_view",
      productId: product.id,
      shopId: product.shopId,
      categoryId: product.categoryId,
    });
  }, [hydrated, product.id, product.shopId, product.categoryId, recordRecentlyViewed]);

  // Resolve recently viewed products from DB via UUID lookup when client history changes
  const recentIdsKey = recentlyViewedIds
    .filter((id) => id !== product.id)
    .slice(0, 4)
    .join(",");

  useEffect(() => {
    if (!hydrated) return;
    const targetIds = recentIdsKey.split(",").filter(Boolean);
    if (targetIds.length === 0) {
      if (!initialRecentlyViewed || initialRecentlyViewed.length === 0) {
        setRecentProducts([]);
      }
      return;
    }

    let active = true;
    getPublicProductsByIdsAction(targetIds)
      .then((res) => {
        if (!active || !res.success) return;
        setRecentProducts(res.data.products);
      })
      .catch(() => { });

    return () => {
      active = false;
    };
  }, [hydrated, recentIdsKey, initialRecentlyViewed]);

  const gallery = useMemo(() => getProductGalleryImages(product), [product]);
  const galleryAltTexts = useMemo(() => {
    const sorted = [...(product.images ?? [])].sort((a, b) => {
      if (Boolean(a.isPrimary) !== Boolean(b.isPrimary)) return a.isPrimary ? -1 : 1;
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    });
    return sorted.map(
      (img, idx) => img.altText?.trim() || `${product.title} photo ${idx + 1}`
    );
  }, [product]);

  const optionConfig = useMemo(() => {
    const pathSlugs = new Set([
      ...(product.taxonomy?.path?.map((n) => n.slug.toLowerCase()) ?? []),
      (product.category?.slug || "").toLowerCase(),
    ]);
    if (
      pathSlugs.has("rings") ||
      pathSlugs.has("solitaire-ring") ||
      pathSlugs.has("couple-bands")
    ) {
      return { title: "Preferred Ring Size (Optional)", options: RING_SIZES };
    }
    if (pathSlugs.has("bangles") || pathSlugs.has("gold-bangle")) {
      return { title: "Preferred Bangle Size (Optional)", options: BANGLE_SIZES };
    }
    if (
      pathSlugs.has("chains") ||
      pathSlugs.has("gold-chain") ||
      pathSlugs.has("necklaces") ||
      pathSlugs.has("mangalsutras")
    ) {
      return {
        title: "Preferred Chain / Drop Length (Optional)",
        options: CHAIN_LENGTHS,
      };
    }
    return null;
  }, [product]);

  const shop = product.shop;
  if (!shop) {
    return null;
  }

  const { similarProducts, moreFromShop, complementaryProducts } =
    initialRecommendations;

  const purityAttr = getProductAttribute(product, "purity");
  const metalTypeAttr = getProductAttribute(product, "metalType");
  const hallmarkAttr = getProductAttribute(product, "hallmark");
  const huidAttr = getProductAttribute(product, "huid");
  const stoneDetailsAttr = getProductAttribute(product, "stoneDetails");

  const typedMetalPhysicalAttrs = (product.typedAttributes ?? []).filter(
    (a) =>
      a.isCompatibleWithCategory &&
      (a.attributeGroup === "material_metal" || a.attributeGroup === "physical")
  );
  const typedStoneAttrs = (product.typedAttributes ?? []).filter(
    (a) => a.isCompatibleWithCategory && a.attributeGroup === "stones"
  );
  const typedCharacteristicsAttrs = (product.typedAttributes ?? []).filter(
    (a) => a.isCompatibleWithCategory && a.attributeGroup === "characteristics"
  );
  const taxonomyBreadcrumb = product.taxonomy?.path ?? [];

  const isSaved = favorites.includes(product.id);
  const isCompared = compareIds.includes(product.id);
  const purchasePolicy = resolveProductPurchasePolicy(product);
  const activeVariant =
    (product.variants || []).find((v) => v.id === selectedVariantId) ?? null;
  const activeUnitPrice =
    activeVariant?.priceInr && activeVariant.priceInr > 0
      ? activeVariant.priceInr
      : purchasePolicy.unitPrice;
  const activeCompareAt = resolveCompareAtDiscount(
    activeUnitPrice,
    activeVariant?.compareAtPrice ?? product.compareAtPrice
  );
  const materialDisplay =
    formatMaterialDisplayLabel(product.materialType) || metalTypeAttr;
  const isCustomisable = isProductCustomisationAvailable(product);

  async function handleCheckDeliveryPin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pin = pinInput.trim();
    if (!/^[1-9]\d{5}$/.test(pin)) {
      setPinCheckError("Enter a valid 6-digit Indian PIN code (e.g. 440001).");
      setPinCheckResult(null);
      return;
    }
    setPinCheckBusy(true);
    setPinCheckError(null);
    const res = await checkProductPinDeliveryAction({
      productId: product.id,
      destinationPincode: pin,
      quantity,
    });
    setPinCheckBusy(false);
    if (res.success) {
      setPinCheckResult(res.data);
    } else {
      setPinCheckResult(null);
      setPinCheckError(res.error.message);
    }
  }
  const isUnavailable =
    product.availabilityStatus === "unavailable" ||
    product.availabilityStatus === "out_of_stock" ||
    purchasePolicy.isOutOfStock;

  function openEnquiryModal(asCustom: boolean) {
    if (product.status !== "active") {
      showToast("Enquiries are disabled because this listing is not currently active.", "error");
      return;
    }
    setCustomMode(asCustom);
    setSubmittedEnquiry(null);
    setModalOpen(true);
  }

  async function handleSubmitEnquiry(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setBusy(true);
    const notesSummary = [
      customMode
        ? `Custom modification enquiry for: ${product.title}`
        : `Product quotation enquiry for: ${product.title}`,
      selectedOption ? `Preferred size/length: ${selectedOption}` : null,
      form.customisationDetails.trim()
        ? `Customisation details: ${form.customisationDetails.trim()}`
        : null,
      form.notes.trim() || null,
    ]
      .filter(Boolean)
      .join(" · ");

    const res = await submitEnquiryAction({
      shopId: product.shopId,
      productId: product.id,
      customerName: form.name.trim(),
      customerEmail: form.email.trim(),
      customerPhone: form.phone.trim() || null,
      message: notesSummary,
      enquiryType: customMode ? "custom_design" : "product_enquiry",
      metadata: {
        selectedOption: selectedOption || null,
        customisationDetails: form.customisationDetails.trim() || null,
        preferredContact: form.contact,
      },
    });
    setBusy(false);

    if (res.success) {
      setSubmittedEnquiry(res.data);
      showToast(
        `Enquiry routed to ${shop?.displayName || "showroom"}!`,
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
      <main className="page-shell pdp-main-shell" id="main-content">
        <div className="container-wide" style={{ padding: "18px 0 12px" }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb">
            <Link href="/">Home</Link>
            <ChevronRight size={11} />
            <Link href="/category/all">Collection</Link>
            {taxonomyBreadcrumb.map((crumb) => (
              <span
                key={crumb.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <ChevronRight size={11} />
                <Link href={`/category/${crumb.slug}`}>{crumb.name}</Link>
              </span>
            ))}
            <ChevronRight size={11} />
            <Link href={`/shops/${shop.slug}`}>{shop.displayName}</Link>
            <ChevronRight size={11} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>
              {product.title}
            </span>
          </nav>
        </div>

        {isUnavailable && (
          <div className="container-wide" style={{ marginBottom: 16 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "14px 18px",
                background: "var(--burgundy-soft)",
                color: "var(--burgundy)",
                borderRadius: "var(--radius)",
                border: "1px solid rgba(114, 38, 49, 0.25)",
                fontSize: 12.5,
              }}
            >
              <ShieldAlert size={18} style={{ flexShrink: 0 }} />
              <div>
                <strong>
                  Currently {formatAvailabilityLabel(product.availabilityStatus)}:
                </strong>{" "}
                You may still request a custom reproduction or viewing inquiry
                with {shop.displayName}.
              </div>
            </div>
          </div>
        )}

        <div className="container-wide">
          <div className="product-detail-hero">
            <div className="pdp-gallery">
              <div className="pdp-main-image-wrap">
                <JewelleryImage
                  src={gallery[selectedImgIdx] || getProductPrimaryImage(product)}
                  alt={galleryAltTexts[selectedImgIdx] || product.title}
                  fill
                  priority
                  sizes="(max-width: 820px) 100vw, 560px"
                />

                {purityAttr && (
                  <span className="pdp-image-badge">
                    <ShieldCheck size={13} color="var(--gold)" /> {purityAttr}
                  </span>
                )}

                <button
                  type="button"
                  className={`pdp-image-fav-btn ${isSaved ? "is-saved" : ""}`}
                  onClick={() => toggleFavorite(product.id)}
                  aria-label={
                    isSaved ? "Remove from saved" : "Save piece to wishlist"
                  }
                  title={isSaved ? "Saved to wishlist" : "Save to wishlist"}
                >
                  <Heart size={18} fill={isSaved ? "currentColor" : "none"} />
                </button>
              </div>

              {gallery.length > 1 && (
                <div
                  className="pdp-thumbnails"
                  role="tablist"
                  aria-label="Product image gallery thumbnails"
                >
                  {gallery.map((imgUrl, idx) => (
                    <button
                      key={idx}
                      type="button"
                      role="tab"
                      aria-selected={selectedImgIdx === idx}
                      className={`pdp-thumb-btn ${selectedImgIdx === idx ? "is-active" : ""
                        }`}
                      onClick={() => setSelectedImgIdx(idx)}
                      aria-label={`View photo ${idx + 1}`}
                    >
                      <img
                        src={imgUrl}
                        alt={
                          galleryAltTexts[idx] ||
                          `${product.title} photo ${idx + 1}`
                        }
                        loading="lazy"
                        decoding="async"
                      />
                    </button>
                  ))}
                </div>
              )}

              <div className="pdp-trust-ribbon">
                <div className="pdp-trust-item">
                  <BadgeCheck size={16} color="var(--gold)" />
                  <strong>Verified Showroom</strong>
                  <span>Platform-approved partner</span>
                </div>
                <div className="pdp-trust-item">
                  <Store size={16} color="var(--gold)" />
                  <strong>In-Store Inspection</strong>
                  <span>Verify physically before buying</span>
                </div>
                <div className="pdp-trust-item">
                  {purchasePolicy.canDirectBuy ? (
                    <>
                      <ShoppingBag size={16} color="var(--gold)" />
                      <strong>Direct Online Order</strong>
                      <span>
                        {purchasePolicy.supportsDelivery
                          ? "Delivery & showroom pickup"
                          : "Instant showroom reservation"}
                      </span>
                    </>
                  ) : (
                    <>
                      <Scale size={16} color="var(--gold)" />
                      <strong>Direct Quotation</strong>
                      <span>Itemized quote from showroom</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="pdp-info">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Link
                    href={`/shops/${shop.slug}`}
                    className="pdp-shop-badge-link"
                  >
                    <Store size={14} />
                    <span>
                      Showroom: <strong>{shop.displayName}</strong>
                    </span>
                    <BadgeCheck size={14} color="var(--gold-dark)" />
                  </Link>
                  {shopBranches.length > 0 && (
                    <Link
                      href={`/shops/${shop.slug}#branches`}
                      className="badge badge--gold"
                      style={{ textDecoration: "none" }}
                    >
                      <MapPin size={11} /> {shopBranches.length}{" "}
                      {shopBranches.length === 1 ? "Branch" : "Branches"}
                    </Link>
                  )}
                </div>

                <span
                  className={`badge ${isUnavailable ? "badge--warning" : "badge--success"
                    }`}
                >
                  {formatAvailabilityLabel(product.availabilityStatus)}
                </span>
              </div>

              <div>
                <h1 className="pdp-title">{product.title}</h1>
                <div
                  className="pdp-sku-bar"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 14,
                      flexWrap: "wrap",
                    }}
                  >
                    {product.sku && (
                      <span>
                        SKU: <strong>{product.sku}</strong>
                      </span>
                    )}
                    <span>{shop.locality || "Nagpur"}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== "undefined") {
                        navigator.clipboard?.writeText(window.location.href);
                        showToast(
                          "Product link copied to clipboard.",
                          "success"
                        );
                      }
                    }}
                    style={{
                      background: "var(--paper-2)",
                      border: "1px solid var(--line)",
                      color: "var(--gold-dark)",
                      fontSize: 11,
                      fontWeight: 700,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "4px 8px",
                      borderRadius: 4,
                    }}
                  >
                    <Share2 size={12} /> Share Piece
                  </button>
                </div>
              </div>

              <div className="pdp-price-box">
                {(() => {
                  const ps = product.pricingSummary;
                  if (ps && ps.isManualPrice && ps.estimatedTotal) {
                    return (
                      <>
                        <div className="pdp-price-header">
                          <div>
                            <span
                              style={{
                                fontSize: 11,
                                color: "var(--muted)",
                                textTransform: "uppercase",
                                letterSpacing: "0.06em",
                                display: "block",
                              }}
                            >
                              Showroom Selling Price
                            </span>
                            <span className="pdp-price-amount">
                              {formatInrAmount(activeUnitPrice ?? ps.estimatedTotal, ps.currency)}
                            </span>
                            {activeCompareAt && (
                              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                                <span style={{ fontSize: 14, color: "var(--muted)", textDecoration: "line-through" }}>
                                  {formatInrAmount(activeCompareAt.compareAtPrice, ps.currency)}
                                </span>
                                <span className="badge badge--success">
                                  Save {activeCompareAt.discountPercent}% (₹{activeCompareAt.savingsInr.toLocaleString("en-IN")})
                                </span>
                              </div>
                            )}
                          </div>
                          <span className="pdp-price-type-pill fixed">
                            Seller Fixed Price
                          </span>
                        </div>
                        {ps.metalFinishNote && (
                          <div style={{ fontSize: 12, color: "var(--muted)" }}>
                            <strong>Finish / Tone Note:</strong>{" "}
                            {ps.metalFinishNote} ({ps.purityDisplayLabel})
                          </div>
                        )}
                        <p className="pdp-price-explainer">
                          Set directly by <strong>{shop.displayName}</strong> as
                          a fixed catalogue price (independent of automated
                          metal rate recalculation).{" "}
                          {purchasePolicy.canDirectBuy
                            ? "Eligible for direct checkout via AURIVON."
                            : "Final invoice & applicable taxes are confirmed in store."}
                        </p>
                      </>
                    );
                  }

                  if (
                    ps &&
                    ps.pricingMode === "dynamic_metal" &&
                    ps.isRateUnavailable
                  ) {
                    return (
                      <>
                        <div className="pdp-price-header">
                          <div>
                            <span
                              style={{
                                fontSize: 11,
                                color: "var(--muted)",
                                textTransform: "uppercase",
                                letterSpacing: "0.06em",
                                display: "block",
                              }}
                            >
                              Dynamic {ps.purityDisplayLabel} Pricing
                            </span>
                            <span
                              className="pdp-price-amount"
                              style={{ fontSize: 24 }}
                            >
                              Price on Showroom Enquiry
                            </span>
                          </div>
                          <span className="pdp-price-type-pill quote">
                            Benchmark Rate Pending
                          </span>
                        </div>
                        <div
                          className="pdp-rate-timestamp"
                          style={{
                            borderColor: "var(--red)",
                            color: "var(--red)",
                          }}
                        >
                          <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                          <span>
                            {ps.rateUnavailableReason ||
                              "Benchmark bullion rate is currently unavailable for this metal & purity."}
                          </span>
                        </div>
                        <p className="pdp-price-explainer">
                          Submit a direct showroom enquiry below to receive an
                          itemized formal quotation from{" "}
                          <strong>{shop.displayName}</strong>.
                        </p>
                      </>
                    );
                  }

                  if (
                    ps &&
                    ps.pricingMode === "dynamic_metal" &&
                    ps.estimatedTotal
                  ) {
                    return (
                      <>
                        <div className="pdp-price-header">
                          <div>
                            <span
                              style={{
                                fontSize: 11,
                                color: "var(--muted)",
                                textTransform: "uppercase",
                                letterSpacing: "0.06em",
                                display: "block",
                              }}
                            >
                              Indicative Dynamic Price ({ps.purityDisplayLabel})
                            </span>
                            <span className="pdp-price-amount">
                              Est.{" "}
                              {formatInrAmount(ps.estimatedTotal, ps.currency)}
                            </span>
                          </div>
                          <span className="pdp-price-type-pill indicative">
                            Indicative Estimate
                          </span>
                        </div>

                        <div
                          style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
                        >
                          {ps.isManualRateSource ? (
                            <span className="badge badge--warning">
                              Admin Reference / Fallback Rate (Non-Live)
                            </span>
                          ) : (
                            <span className="badge badge--success">
                              Authorised Rate-Linked
                            </span>
                          )}
                          {ps.isHolidayOrWeekendRate && (
                            <span className="badge badge--info">
                              <Clock size={11} /> Weekend / Holiday Carry-Forward
                            </span>
                          )}
                          {ps.isStaleRate && (
                            <span className="badge badge--danger">
                              <AlertTriangle size={11} /> Stale Rate Reference
                            </span>
                          )}
                        </div>

                        {ps.applicableRatePerGram && (
                          <div className="pdp-rate-timestamp">
                            <Clock
                              size={14}
                              style={{
                                flexShrink: 0,
                                color: "var(--gold-dark)",
                              }}
                            />
                            <span>
                              Rate Applied ({ps.purityDisplayLabel}):{" "}
                              <strong>
                                {formatInrAmount(
                                  ps.applicableRatePerGram,
                                  ps.currency
                                )}
                                /g
                              </strong>
                              {ps.rateType ? ` · ${ps.rateType}` : ""}
                              {ps.rateEffectiveDate
                                ? ` · Effective ${niceDate(
                                  ps.rateEffectiveDate
                                )}`
                                : ""}
                              {ps.rateFetchedAt
                                ? ` · Logged ${niceDate(ps.rateFetchedAt)}`
                                : ""}
                            </span>
                          </div>
                        )}

                        {ps.metalFinishNote && (
                          <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                            <strong>Finish / Tone Note:</strong>{" "}
                            {ps.metalFinishNote} (bullion rate reflects underlying{" "}
                            <strong>{ps.purityDisplayLabel}</strong> alloy
                            purity)
                          </div>
                        )}

                        {ps.lineItems && ps.lineItems.length > 0 && (
                          <table
                            className="pdp-breakdown-table"
                            aria-label="Estimated price breakdown"
                          >
                            <tbody>
                              {ps.lineItems.map((item) => (
                                <tr
                                  key={item.key}
                                  className={
                                    item.key === "estimated_total"
                                      ? "pdp-breakdown-highlight"
                                      : undefined
                                  }
                                >
                                  <td>
                                    <div
                                      style={{
                                        fontWeight:
                                          item.key === "estimated_total"
                                            ? 800
                                            : 600,
                                      }}
                                    >
                                      {item.label}
                                    </div>
                                    <div
                                      style={{
                                        fontSize: 10.5,
                                        color: "var(--muted)",
                                      }}
                                    >
                                      {item.detail}
                                    </div>
                                  </td>
                                  <td>
                                    {formatInrAmount(item.amount, ps.currency)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}

                        <p className="pdp-price-explainer">
                          Indicative breakdown only ({ps.taxLabel || "GST"}{" "}
                          {ps.taxRatePercent || "3.00"}% {ps.taxDisplayMode}).
                          Live external feeds remain unactivated until licensed
                          API approval. Final payable price is locked only when{" "}
                          <strong>{shop.displayName}</strong> issues a formal
                          quotation.
                        </p>
                      </>
                    );
                  }

                  return (
                    <>
                      <div className="pdp-price-header">
                        <div>
                          <span
                            style={{
                              fontSize: 11,
                              color: "var(--muted)",
                              textTransform: "uppercase",
                              letterSpacing: "0.06em",
                              display: "block",
                            }}
                          >
                            Commercial Terms
                          </span>
                          <span
                            className="pdp-price-amount"
                            style={{ fontSize: 24 }}
                          >
                            Price on Request
                          </span>
                        </div>
                        <span className="pdp-price-type-pill quote">
                          Showroom Quotation
                        </span>
                      </div>

                      <p className="pdp-price-explainer">
                        Final pricing—including prevailing metal rate, exact net
                        weight, stones, making charges, and applicable taxes—is
                        confirmed directly by <strong>{shop.displayName}</strong>{" "}
                        upon reviewing your enquiry.
                      </p>
                    </>
                  );
                })()}
              </div>

              {product.variants && product.variants.length > 0 ? (
                <div className="pdp-options-container">
                  <div className="pdp-options-header">
                    <strong>Select Variant ({product.variants[0]?.optionName || "Option"})</strong>
                    {activeVariant?.sku && (
                      <small style={{ color: "var(--muted)" }}>SKU: {activeVariant.sku}</small>
                    )}
                  </div>
                  <div className="pdp-options-grid" role="radiogroup" aria-label="Select product variant">
                    {product.variants.map((variant) => {
                      const active = variant.id === selectedVariantId;
                      return (
                        <button
                          key={variant.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`pdp-option-pill ${active ? "is-selected" : ""}`}
                          onClick={() => {
                            setSelectedVariantId(variant.id);
                            setSelectedOption(variant.optionValue);
                          }}
                        >
                          {variant.optionValue}
                          {variant.priceInr ? ` · ₹${variant.priceInr.toLocaleString("en-IN")}` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : optionConfig ? (
                <div className="pdp-options-container">
                  <div className="pdp-options-header">
                    <strong>{optionConfig.title}</strong>
                  </div>
                  <div
                    className="pdp-options-grid"
                    role="radiogroup"
                    aria-label={optionConfig.title}
                  >
                    {optionConfig.options.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        role="radio"
                        aria-checked={selectedOption === opt}
                        className={`pdp-option-pill ${selectedOption === opt ? "is-selected" : ""
                          }`}
                        onClick={() =>
                          setSelectedOption((prev) => (prev === opt ? "" : opt))
                        }
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Purchasing & Fulfilment Eligibility Box */}
              <div
                style={{
                  background: "var(--paper-2)",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                  padding: "12px 14px",
                  display: "grid",
                  gap: 6,
                  fontSize: 12,
                }}
              >
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  {materialDisplay && (
                    <span className="badge badge--light">
                      Material: {materialDisplay}
                    </span>
                  )}
                  <span className={`badge ${purchasePolicy.canDirectBuy ? "badge--success" : "badge--gold"}`}>
                    {purchasePolicy.canDirectBuy
                      ? purchasePolicy.canRequestQuotation
                        ? "Direct Buy & Quotation Eligible"
                        : "Direct Online Purchase Available"
                      : purchasePolicy.isOutOfStock
                        ? "Out of Stock"
                        : "Showroom Quotation Required"}
                  </span>
                  {purchasePolicy.canDirectBuy && product.sameDayEligible && product.shop?.sameDayConfigured && (
                    <span className="badge badge--success" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <Clock size={11} /> Same-Day Delivery Eligible
                    </span>
                  )}
                  {purchasePolicy.supportsDelivery && (
                    <span className="badge badge--info" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <Truck size={11} /> Home Delivery Eligible
                      {product.deliveryLeadDays ? ` (${product.deliveryLeadDays}d prep)` : ""}
                    </span>
                  )}
                  {purchasePolicy.supportsCollection && (
                    <span className="badge badge--light" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <Store size={11} /> Showroom Collection
                    </span>
                  )}
                  <span className="badge badge--light" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Sparkles size={11} />{" "}
                    {isCustomisable ? "Customisation Available" : "Standard Design"}
                  </span>
                </div>
                {!purchasePolicy.supportsDelivery && purchasePolicy.deliveryBlockedReason && (
                  <div style={{ color: "var(--muted)", fontSize: 11.5 }}>
                    {purchasePolicy.deliveryBlockedReason}
                  </div>
                )}

                {/* Interactive PIN Code Delivery Checker */}
                <form
                  onSubmit={handleCheckDeliveryPin}
                  style={{
                    marginTop: 6,
                    paddingTop: 10,
                    borderTop: "1px solid var(--line)",
                    display: "grid",
                    gap: 6,
                  }}
                >
                  <label htmlFor="pdp-pin-check" style={{ fontWeight: 700, fontSize: 12 }}>
                    Check Delivery &amp; Same-Day Eligibility (Nagpur / India PIN Code)
                  </label>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      id="pdp-pin-check"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="Enter 6-digit PIN (e.g. 440001)"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      style={{ flex: 1, padding: "7px 10px", fontSize: 12.5, borderRadius: "var(--radius)", border: "1px solid var(--line)" }}
                    />
                    <button
                      type="submit"
                      className="button button--light button--sm"
                      disabled={pinCheckBusy}
                    >
                      {pinCheckBusy ? "Checking..." : "Check PIN"}
                    </button>
                  </div>
                  {pinCheckError && (
                    <div style={{ fontSize: 11.5, color: "var(--red)" }}>{pinCheckError}</div>
                  )}
                  {pinCheckResult && (
                    <div
                      style={{
                        padding: "8px 10px",
                        borderRadius: "var(--radius)",
                        background:
                          pinCheckResult.status === "SAME_DAY_AVAILABLE"
                            ? "#ecfdf5"
                            : pinCheckResult.eligible
                              ? "var(--paper)"
                              : "#fef3f2",
                        border: "1px solid var(--line)",
                        fontSize: 11.5,
                      }}
                    >
                      <strong style={{ display: "block", marginBottom: 2 }}>
                        {pinCheckResult.status.replace(/_/g, " ")} · {pinCheckResult.estimatedWindowLabel}
                      </strong>
                      <span>{pinCheckResult.message}</span>
                      {pinCheckResult.shippingFee !== null && (
                        <span style={{ display: "block", marginTop: 2, color: "var(--muted)" }}>
                          Estimated delivery fee:{" "}
                          {pinCheckResult.shippingFee === 0
                            ? "Free"
                            : `₹${pinCheckResult.shippingFee.toLocaleString("en-IN")}`}
                        </span>
                      )}
                    </div>
                  )}
                  <div style={{ fontSize: 11, color: "var(--muted)" }}>
                    Hygiene &amp; quality inspection: Easy pickup/return support for transit-damaged fashion items via Order Support; bespoke/pierced items follow showroom terms.
                  </div>
                </form>
              </div>

              <div className="pdp-actions-stack">
                {purchasePolicy.canDirectBuy ? (
                  <>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "8px 12px",
                        border: "1px solid var(--line)",
                        borderRadius: "var(--radius)",
                        background: "var(--paper)",
                      }}
                    >
                      <span style={{ fontSize: 13, fontWeight: 600 }}>Quantity</span>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                        <button
                          type="button"
                          className="icon-button"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                          disabled={quantity <= 1}
                          aria-label="Decrease quantity"
                        >
                          <Minus size={14} />
                        </button>
                        <strong style={{ minWidth: 22, textAlign: "center" }}>{quantity}</strong>
                        <button
                          type="button"
                          className="icon-button"
                          onClick={() => setQuantity((q) => Math.min(10, q + 1))}
                          disabled={quantity >= 10}
                          aria-label="Increase quantity"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="pdp-dual-actions">
                      <Link
                        id="pdp-primary-cta"
                        href={`/checkout?productId=${product.id}&qty=${quantity}${
                          activeVariant ? `&variantId=${encodeURIComponent(activeVariant.id)}` : ""
                        }${selectedOption ? `&opt=${encodeURIComponent(selectedOption)}` : ""}`}
                        className="button button--gold pdp-primary-cta"
                      >
                        Buy Now <ArrowRight size={16} />
                      </Link>

                      <button
                        type="button"
                        id="pdp-add-to-cart"
                        className="button button--light pdp-primary-cta"
                        onClick={() =>
                          addToCart(product.id, quantity, selectedOption || undefined, true)
                        }
                      >
                        <ShoppingBag size={16} /> Add to Cart
                      </button>
                    </div>

                    {purchasePolicy.canRequestQuotation && (
                      <button
                        type="button"
                        className="button button--quiet"
                        onClick={() => openEnquiryModal(false)}
                      >
                        Request Quotation <ArrowRight size={14} />
                      </button>
                    )}
                  </>
                ) : purchasePolicy.primaryAction === "unavailable" ? (
                  <button
                    type="button"
                    id="pdp-primary-cta"
                    className="button button--light pdp-primary-cta"
                    disabled
                  >
                    {purchasePolicy.directBuyDisabledReason || "Currently Out of Stock"}
                  </button>
                ) : (
                  <button
                    type="button"
                    id="pdp-primary-cta"
                    className="button button--gold pdp-primary-cta"
                    onClick={() => openEnquiryModal(false)}
                  >
                    Request Quotation
                    <ArrowRight size={16} />
                  </button>
                )}

                <div className="pdp-secondary-actions">
                  <button
                    type="button"
                    className="button button--quiet"
                    onClick={() => openEnquiryModal(true)}
                  >
                    <Sparkles size={14} color="var(--gold-dark)" /> Request
                    Customization
                  </button>

                  <button
                    type="button"
                    className={`button ${isCompared ? "button--gold" : "button--light"
                      }`}
                    onClick={() => toggleCompare(product.id)}
                  >
                    <Scale size={14} />{" "}
                    {isCompared ? "In Comparison" : "Compare Specs"}
                  </button>

                  {shop.contactPhone && (
                    <a
                      className="button button--light"
                      href={`tel:${shop.contactPhone.replace(/[^+\d]/g, "")}`}
                    >
                      <Phone size={14} /> Call Showroom
                    </a>
                  )}
                </div>

                {compareIds.length > 0 && (
                  <div style={{ textAlign: "center", marginTop: 4 }}>
                    <Link
                      href="/compare"
                      className="text-link"
                      style={{ fontSize: 11, fontWeight: 700 }}
                    >
                      View Side-by-Side Comparison Matrix ({compareIds.length}{" "}
                      pieces) &rarr;
                    </Link>
                  </div>
                )}
              </div>

              <div className="pdp-accordions">
                <div
                  className={`pdp-accordion-item ${openSections.metal ? "is-open" : ""
                    }`}
                >
                  <button
                    type="button"
                    className="pdp-accordion-trigger"
                    onClick={() =>
                      setOpenSections((s) => ({ ...s, metal: !s.metal }))
                    }
                    aria-expanded={openSections.metal}
                  >
                    <span className="pdp-accordion-title">
                      <Scale size={16} color="var(--gold-dark)" />
                      Weight, Purity &amp; Specifications
                    </span>
                    <ChevronDown size={16} className="pdp-accordion-icon" />
                  </button>
                  {openSections.metal && (
                    <div className="pdp-accordion-content">
                      <table className="pdp-specs-table">
                        <tbody>
                          {(product.taxonomy?.displayPath ||
                            product.category?.name) && (
                              <tr>
                                <td>Classification</td>
                                <td>
                                  {product.taxonomy?.displayPath ||
                                    product.category?.name}
                                </td>
                              </tr>
                            )}
                          <tr>
                            <td>Gross Weight</td>
                            <td>
                              {product.grossWeight
                                ? `${product.grossWeight} g`
                                : purchasePolicy.isGoldMaterial
                                  ? "Confirmed on enquiry"
                                  : "Not applicable"}
                            </td>
                          </tr>
                          <tr>
                            <td>Net Weight</td>
                            <td>
                              {product.netWeight
                                ? `${product.netWeight} g`
                                : purchasePolicy.isGoldMaterial
                                  ? "Confirmed on enquiry"
                                  : "Not applicable"}
                            </td>
                          </tr>
                          {typedMetalPhysicalAttrs.length > 0 ? (
                            typedMetalPhysicalAttrs.map((attr) => (
                              <tr key={attr.attributeId}>
                                <td>{attr.label}</td>
                                <td>
                                  {attr.code === "huid" ? (
                                    <code>{attr.displayValue}</code>
                                  ) : (
                                    attr.displayValue
                                  )}
                                </td>
                              </tr>
                            ))
                          ) : (
                            <>
                              {purityAttr && (
                                <tr>
                                  <td>Declared Purity</td>
                                  <td>{purityAttr}</td>
                                </tr>
                              )}
                              {metalTypeAttr && (
                                <tr>
                                  <td>Metal Type</td>
                                  <td>{metalTypeAttr}</td>
                                </tr>
                              )}
                              {hallmarkAttr && (
                                <tr>
                                  <td>Hallmarking</td>
                                  <td>{hallmarkAttr}</td>
                                </tr>
                              )}
                              {huidAttr && (
                                <tr>
                                  <td>HUID Reference</td>
                                  <td>
                                    <code>{huidAttr}</code>
                                  </td>
                                </tr>
                              )}
                            </>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {(typedStoneAttrs.length > 0 || stoneDetailsAttr) && (
                  <div
                    className={`pdp-accordion-item ${openSections.stone ? "is-open" : ""
                      }`}
                  >
                    <button
                      type="button"
                      className="pdp-accordion-trigger"
                      onClick={() =>
                        setOpenSections((s) => ({ ...s, stone: !s.stone }))
                      }
                      aria-expanded={openSections.stone}
                    >
                      <span className="pdp-accordion-title">
                        <Sparkles size={16} color="var(--gold-dark)" />
                        Stone &amp; Embellishments
                      </span>
                      <ChevronDown size={16} className="pdp-accordion-icon" />
                    </button>
                    {openSections.stone && (
                      <div className="pdp-accordion-content">
                        {typedStoneAttrs.length > 0 && (
                          <table
                            className="pdp-specs-table"
                            style={{ marginBottom: stoneDetailsAttr ? 10 : 0 }}
                          >
                            <tbody>
                              {typedStoneAttrs.map((attr) => (
                                <tr key={attr.attributeId}>
                                  <td>{attr.label}</td>
                                  <td>{attr.displayValue}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                        {stoneDetailsAttr && <p>{stoneDetailsAttr}</p>}
                      </div>
                    )}
                  </div>
                )}

                {(product.description || typedCharacteristicsAttrs.length > 0) && (
                  <div
                    className={`pdp-accordion-item ${openSections.description ? "is-open" : ""
                      }`}
                  >
                    <button
                      type="button"
                      className="pdp-accordion-trigger"
                      onClick={() =>
                        setOpenSections((s) => ({
                          ...s,
                          description: !s.description,
                        }))
                      }
                      aria-expanded={openSections.description}
                    >
                      <span className="pdp-accordion-title">
                        <Store size={16} color="var(--gold-dark)" />
                        Description &amp; Craftsmanship
                      </span>
                      <ChevronDown size={16} className="pdp-accordion-icon" />
                    </button>
                    {openSections.description && (
                      <div className="pdp-accordion-content">
                        {product.description && (
                          <p
                            style={{
                              lineHeight: 1.8,
                              marginBottom:
                                typedCharacteristicsAttrs.length > 0 ? 12 : 0,
                            }}
                          >
                            {product.description}
                          </p>
                        )}
                        {typedCharacteristicsAttrs.length > 0 && (
                          <table className="pdp-specs-table">
                            <tbody>
                              {typedCharacteristicsAttrs.map((attr) => (
                                <tr key={attr.attributeId}>
                                  <td>{attr.label}</td>
                                  <td>{attr.displayValue}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div
                  className={`pdp-accordion-item ${openSections.general ? "is-open" : ""
                    }`}
                >
                  <button
                    type="button"
                    className="pdp-accordion-trigger"
                    onClick={() =>
                      setOpenSections((s) => ({ ...s, general: !s.general }))
                    }
                    aria-expanded={openSections.general}
                  >
                    <span className="pdp-accordion-title">
                      <Info size={16} color="var(--gold-dark)" />
                      Showroom Location &amp; Branches
                    </span>
                    <ChevronDown size={16} className="pdp-accordion-icon" />
                  </button>
                  {openSections.general && (
                    <div className="pdp-accordion-content">
                      <table className="pdp-specs-table">
                        <tbody>
                          <tr>
                            <td>Showroom</td>
                            <td>
                              <Link
                                href={`/shops/${shop.slug}`}
                                style={{
                                  color: "var(--gold-dark)",
                                  fontWeight: 700,
                                }}
                              >
                                {shop.displayName}
                              </Link>
                            </td>
                          </tr>
                          {(shop.address || shop.locality) && (
                            <tr>
                              <td>Address</td>
                              <td>
                                {[shop.address, shop.locality]
                                  .filter(Boolean)
                                  .join(", ")}
                              </td>
                            </tr>
                          )}
                          {shop.contactPhone && (
                            <tr>
                              <td>Phone</td>
                              <td>{shop.contactPhone}</td>
                            </tr>
                          )}
                          {shop.contactEmail && (
                            <tr>
                              <td>Email</td>
                              <td>{shop.contactEmail}</td>
                            </tr>
                          )}
                        </tbody>
                      </table>

                      {shopBranches.length > 0 && (
                        <div style={{ marginTop: 14 }}>
                          <div
                            style={{
                              fontSize: 11,
                              fontWeight: 800,
                              textTransform: "uppercase",
                              letterSpacing: "0.06em",
                              color: "var(--gold-dark)",
                              marginBottom: 8,
                            }}
                          >
                            Active Showroom Counters ({shopBranches.length})
                          </div>
                          <div style={{ display: "grid", gap: 8 }}>
                            {shopBranches.map((branch) => (
                              <div
                                key={branch.id}
                                style={{
                                  background: "var(--paper-2)",
                                  border: "1px solid var(--line)",
                                  borderRadius: 8,
                                  padding: "8px 10px",
                                  fontSize: 12,
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 6,
                                    marginBottom: 2,
                                  }}
                                >
                                  <strong>{branch.name}</strong>
                                  {branch.isPrimary && (
                                    <span
                                      className="badge badge--gold"
                                      style={{ fontSize: 9.5 }}
                                    >
                                      Primary Counter
                                    </span>
                                  )}
                                </div>
                                {(branch.address ||
                                  branch.locality ||
                                  branch.city) && (
                                    <div style={{ color: "var(--muted)" }}>
                                      {[
                                        branch.address,
                                        branch.locality,
                                        branch.city,
                                        branch.pincode,
                                      ]
                                        .filter(Boolean)
                                        .join(", ")}
                                    </div>
                                  )}
                                {branch.contactPhone && (
                                  <div
                                    style={{
                                      marginTop: 3,
                                      color: "var(--gold-dark)",
                                      fontWeight: 600,
                                    }}
                                  >
                                    {branch.contactPhone}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {similarProducts.length > 0 && (
            <section
              className="section"
              style={{ paddingTop: 48, paddingBottom: 16 }}
            >
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Same Category</span>
                  <h2>Similar Jewellery Pieces</h2>
                </div>
                <Link
                  href={`/category/${product.category?.slug || "all"}`}
                  className="text-link"
                >
                  View category <ArrowRight size={13} />
                </Link>
              </div>
              <div className="products-grid">
                {similarProducts.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            </section>
          )}

          {complementaryProducts.length > 0 && (
            <section
              className="section"
              style={{ paddingTop: 24, paddingBottom: 16 }}
            >
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Curated Pairing</span>
                  <h2>You May Also Like</h2>
                </div>
                <Link href="/search" className="text-link">
                  Explore pairs <ArrowRight size={13} />
                </Link>
              </div>
              <div className="products-grid">
                {complementaryProducts.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            </section>
          )}

          {moreFromShop.length > 0 && (
            <section
              className="section"
              style={{ paddingTop: 24, paddingBottom: 16 }}
            >
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Showroom Collection</span>
                  <h2>More from {shop.displayName}</h2>
                </div>
                <Link href={`/shops/${shop.slug}`} className="text-link">
                  Visit Showroom <ArrowRight size={13} />
                </Link>
              </div>
              <div className="products-grid">
                {moreFromShop.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            </section>
          )}

          {recentProducts.length > 0 && (
            <section
              className="section"
              style={{ paddingTop: 24, paddingBottom: 32 }}
            >
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">History</span>
                  <h2>Recently Viewed</h2>
                </div>
              </div>
              <div className="products-grid">
                {recentProducts.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            </section>
          )}
        </div>
      </main>

      <SiteFooter />

      {modalOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pdp-enquiry-title"
          >
            <div className="modal-header">
              <div>
                <span className="hero-eyebrow" style={{ marginBottom: 4 }}>
                  {customMode
                    ? "Custom Design & Quotation Request"
                    : "Request Quotation"}
                </span>
                <h2 id="pdp-enquiry-title">
                  {submittedEnquiry
                    ? "Enquiry Sent to Showroom"
                    : customMode
                      ? `Customize & Request Quotation: ${product.title}`
                      : `Request Quotation: ${product.title}`}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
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
                  Submitted to {shop.displayName}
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
                    onClick={() => setModalOpen(false)}
                  >
                    Track My Enquiries
                  </Link>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() => setModalOpen(false)}
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : !initialSession?.authenticated ? (
              <div style={{ textAlign: "center", padding: "18px 8px" }}>
                <p
                  style={{
                    fontSize: 13.5,
                    color: "var(--muted)",
                    lineHeight: 1.7,
                    marginBottom: 18,
                  }}
                >
                  Sign in to your customer account to request an official quotation for{" "}
                  <strong>{product.title}</strong> from <strong>{shop.displayName}</strong> and track responses securely.
                </p>
                <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                  <Link
                    href={`/customer/login?returnUrl=${encodeURIComponent(
                      `/product/${product.slug || product.id}`
                    )}`}
                    className="button button--gold button--sm"
                    onClick={() => setModalOpen(false)}
                  >
                    Sign In to Continue <ArrowRight size={13} />
                  </Link>
                  <Link
                    href={`/custom-request?shopId=${product.shopId}`}
                    className="button button--light button--sm"
                    onClick={() => setModalOpen(false)}
                  >
                    Open Custom Jewellery Studio
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: "flex",
                    gap: 12,
                    alignItems: "center",
                    padding: "10px 12px",
                    background: "var(--paper-2)",
                    borderRadius: "var(--radius)",
                    marginBottom: 16,
                    border: "1px solid var(--line)",
                  }}
                >
                  <img
                    src={getProductPrimaryImage(product)}
                    alt={
                      product.images?.find((img) => img.isPrimary)?.altText ||
                      product.images?.[0]?.altText ||
                      product.title
                    }
                    decoding="async"
                    style={{
                      width: 48,
                      height: 48,
                      objectFit: "cover",
                      borderRadius: 6,
                    }}
                  />
                  <div style={{ flex: 1 }}>
                    <strong style={{ fontSize: 13, display: "block" }}>
                      {product.title}
                    </strong>
                    <span style={{ fontSize: 11, color: "var(--muted)" }}>
                      {shop.displayName} ·{" "}
                      {formatWeightGrams(
                        product.grossWeight,
                        product.netWeight
                      )}
                    </span>
                  </div>
                </div>

                <form onSubmit={handleSubmitEnquiry}>
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor="pdp-name">Full Name *</label>
                      <input
                        id="pdp-name"
                        required
                        value={form.name}
                        onChange={(e) =>
                          setForm({ ...form, name: e.target.value })
                        }
                        placeholder="Your full name"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pdp-email">Email Address *</label>
                      <input
                        id="pdp-email"
                        type="email"
                        required
                        value={form.email}
                        onChange={(e) =>
                          setForm({ ...form, email: e.target.value })
                        }
                        placeholder="you@example.com"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pdp-phone">
                        Mobile Number (10 digits)
                      </label>
                      <input
                        id="pdp-phone"
                        type="tel"
                        value={form.phone}
                        onChange={(e) =>
                          setForm({ ...form, phone: e.target.value })
                        }
                        placeholder="9876543210"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pdp-contact">Preferred Contact</label>
                      <select
                        id="pdp-contact"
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

                    <div className="form-field form-field--full">
                      <label htmlFor="pdp-custom-details">
                        Customisation Details {isCustomisable ? "(Available for this piece)" : "(Optional)"}
                      </label>
                      <input
                        id="pdp-custom-details"
                        type="text"
                        value={form.customisationDetails}
                        onChange={(e) =>
                          setForm({ ...form, customisationDetails: e.target.value })
                        }
                        placeholder="e.g. Ring size 14, 22K rose-gold finish, engraving initials, chain length 18 in"
                      />
                    </div>

                    <div className="form-field form-field--full">
                      <label htmlFor="pdp-notes">Customer Notes *</label>
                      <textarea
                        id="pdp-notes"
                        required
                        minLength={5}
                        rows={4}
                        value={form.notes}
                        onChange={(e) =>
                          setForm({ ...form, notes: e.target.value })
                        }
                        placeholder="Ask for itemized quote, making charge details, showroom viewing appointment, or custom specifications."
                      />
                    </div>
                  </div>

                  <div className="form-actions" style={{ marginTop: 16 }}>
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={() => setModalOpen(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="button button--gold"
                    >
                      {busy ? "Sending..." : "Submit Enquiry"}{" "}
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
