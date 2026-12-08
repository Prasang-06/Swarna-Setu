"use client";

import Link from "next/link";
import { ArrowRight, BadgeCheck, Heart, Scale, ShieldCheck, ShoppingBag, Store, Truck } from "lucide-react";
import { useDemoStore } from "@/components/demo-store";
import type { SerializedProduct } from "@/actions/catalogue";
import {
  formatAvailabilityLabel,
  formatCardPriceInfo,
  formatWeightGrams,
  getProductAttribute,
  getProductPathId,
  getProductPrimaryImage,
} from "@/lib/catalogue/formatters";
import {
  isProductCustomisationAvailable,
  resolveProductPurchasePolicy,
} from "@/lib/catalogue/purchasing";
import { formatMaterialDisplayLabel } from "@/lib/catalogue/materials";
import { JewelleryImage } from "@/components/ui/jewellery-image";

interface ProductCardProps {
  product: SerializedProduct;
  onEnquire?: (product: SerializedProduct) => void;
  ctaLabel?: string;
}

export function ProductCard({
  product,
  onEnquire,
  ctaLabel = "View Piece",
}: ProductCardProps) {
  const { favorites, compareIds, toggleFavorite, toggleCompare, addToCart } = useDemoStore();
  const isSaved = favorites.includes(product.id);
  const isCompared = compareIds.includes(product.id);
  const productHref = `/product/${getProductPathId(product)}`;
  const purityLabel = getProductAttribute(product, "purity");
  const metalLabel =
    formatMaterialDisplayLabel(product.materialType) ||
    getProductAttribute(product, "metalType");
  const cardPrice = formatCardPriceInfo(product.pricingSummary);
  const purchasePolicy = resolveProductPurchasePolicy(product);
  const isCustomisable = isProductCustomisationAvailable(product);
  const showSameDayBadge = Boolean(
    purchasePolicy.canDirectBuy &&
      product.sameDayEligible &&
      product.shop?.sameDayConfigured &&
      !purchasePolicy.isOutOfStock
  );
  const compareDiscount = purchasePolicy.compareAtDiscount;
  const weightOrMaterialText =
    product.grossWeight || product.netWeight
      ? formatWeightGrams(product.grossWeight, product.netWeight)
      : metalLabel || product.pricingSummary?.purityDisplayLabel || "Ready Finish";
  const primaryImageAlt =
    product.images?.find((img) => img.isPrimary)?.altText ||
    product.images?.[0]?.altText ||
    product.title;

  return (
    <article className="product-card">
      <div className="product-image-wrap">
        <Link href={productHref} aria-label={`View ${product.title}`} style={{ display: "block", position: "relative", width: "100%", height: "100%" }}>
          <JewelleryImage
            src={getProductPrimaryImage(product)}
            alt={primaryImageAlt}
            fill
            sizes="(max-width: 580px) 50vw, (max-width: 1080px) 33vw, 25vw"
          />
        </Link>

        <span className="product-hallmark-tag">
          <ShieldCheck size={11} color="var(--gold-dark)" />{" "}
          {purityLabel || metalLabel || product.category?.name || "Fine Jewellery"}
        </span>

        <button
          type="button"
          className={`favorite-toggle-btn product-compare-btn ${isCompared ? "is-saved" : ""}`}
          onClick={() => toggleCompare(product.id)}
          aria-label={`Compare ${product.title}`}
          title={isCompared ? "In comparison matrix" : "Compare specifications"}
        >
          <Scale size={14} />
        </button>

        <button
          type="button"
          className={`favorite-toggle-btn ${isSaved ? "is-saved" : ""}`}
          onClick={() => toggleFavorite(product.id)}
          aria-label={isSaved ? `Remove ${product.title} from saved` : `Save ${product.title}`}
          title={isSaved ? "Saved to wishlist" : "Save to wishlist"}
        >
          <Heart size={15} fill={isSaved ? "currentColor" : "none"} />
        </button>
      </div>

      <div className="product-body">
        {product.shop && (
          <Link href={`/shops/${product.shop.slug}`} className="product-shop-badge">
            <Store size={11} aria-hidden="true" />
            <span className="product-shop-name">{product.shop.displayName}</span>
            <BadgeCheck size={11} color="var(--gold-dark)" aria-hidden="true" />
          </Link>
        )}

        <Link href={productHref}>
          <h3>{product.title}</h3>
        </Link>

        <div className="product-meta-specs">
          <span className="product-spec-line">
            {weightOrMaterialText} ·{" "}
            {product.taxonomy?.displayPath || product.category?.name || "Fine Jewellery"}
            {product.pricingSummary?.metalFinishNote
              ? ` · ${product.pricingSummary.metalFinishNote}`
              : ""}
          </span>
          {(purchasePolicy.canDirectBuy || purchasePolicy.supportsDelivery || isCustomisable || showSameDayBadge) && (
            <div className="product-policy-pills">
              {showSameDayBadge && (
                <span className="product-pill product-pill--delivery" style={{ background: "#ecfdf5", color: "#065f46", borderColor: "#10b981" }}>
                  <Truck size={10} aria-hidden="true" /> Same-Day Delivery
                </span>
              )}
              {purchasePolicy.canDirectBuy && (
                <span className="product-pill product-pill--direct">
                  Direct Buy
                </span>
              )}
              {!showSameDayBadge && purchasePolicy.supportsDelivery && (
                <span className="product-pill product-pill--delivery">
                  <Truck size={10} aria-hidden="true" /> Delivery
                </span>
              )}
              {isCustomisable && (
                <span className="product-pill product-pill--custom">
                  Customisable
                </span>
              )}
            </div>
          )}
        </div>

        <div className="product-card-foot">
          <div className="product-price-block">
            <div
              className="product-price-val"
              style={{ fontSize: cardPrice.isQuoteOnly ? 13 : 15, display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}
            >
              <span>{cardPrice.primaryLabel}</span>
              {compareDiscount && (
                <>
                  <span style={{ fontSize: 11.5, color: "var(--muted)", textDecoration: "line-through", fontWeight: 500 }}>
                    ₹{compareDiscount.compareAtPrice.toLocaleString("en-IN")}
                  </span>
                  <span style={{ fontSize: 10.5, color: "#065f46", fontWeight: 700 }}>
                    {compareDiscount.discountPercent}% OFF
                  </span>
                </>
              )}
            </div>
            <span
              className="product-price-mode"
              style={{ color: cardPrice.isStaleOrFallback ? "var(--gold-dark)" : undefined }}
            >
              {cardPrice.secondaryLabel} · {formatAvailabilityLabel(product.availabilityStatus)}
            </span>
          </div>

          {purchasePolicy.canDirectBuy ? (
            <div className="product-card-actions product-card-actions--direct">
              <button
                type="button"
                className="button button--light button--sm product-cart-btn"
                onClick={() => addToCart(product.id, 1)}
                title="Add to Cart"
                aria-label={`Add ${product.title} to Cart`}
              >
                <ShoppingBag size={13} aria-hidden="true" /> <span>Add</span>
              </button>
              <Link
                href={`/checkout?productId=${product.id}&qty=1`}
                className="button button--gold button--sm product-buy-btn"
              >
                Buy Now <ArrowRight size={12} aria-hidden="true" />
              </Link>
              {purchasePolicy.canRequestQuotation && (
                onEnquire ? (
                  <button
                    type="button"
                    className="button button--quiet button--sm product-quote-btn"
                    onClick={() => onEnquire(product)}
                  >
                    Request Quotation
                  </button>
                ) : (
                  <Link
                    href={productHref}
                    className="button button--quiet button--sm product-quote-btn"
                  >
                    Request Quotation
                  </Link>
                )
              )}
            </div>
          ) : purchasePolicy.primaryAction === "unavailable" ? (
            <div className="product-card-actions">
              <Link href={productHref} className="button button--light button--sm">
                {purchasePolicy.directBuyDisabledReason || "Unavailable"}
              </Link>
            </div>
          ) : onEnquire ? (
            <div className="product-card-actions">
              <button
                type="button"
                className="button button--gold button--sm product-buy-btn"
                onClick={() => onEnquire(product)}
              >
                Request Quotation
              </button>
              <Link href={productHref} className="button button--light button--sm product-view-link">
                View <ArrowRight size={12} aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className="product-card-actions">
              <Link href={productHref} className="button button--gold button--sm product-buy-btn">
                {ctaLabel === "View Piece" ? "Request Quotation" : ctaLabel}
              </Link>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

