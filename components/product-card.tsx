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
import { resolveProductPurchasePolicy } from "@/lib/catalogue/purchasing";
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
  const cardPrice = formatCardPriceInfo(product.pricingSummary);
  const purchasePolicy = resolveProductPurchasePolicy(product);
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
          {purityLabel || product.category?.name || "Fine Jewellery"}
        </span>

        <button
          type="button"
          className={`favorite-toggle-btn ${isCompared ? "is-saved" : ""}`}
          style={{ right: 46 }}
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
            <Store size={11} /> {product.shop.displayName}{" "}
            <BadgeCheck size={11} color="var(--gold-dark)" />
          </Link>
        )}

        <Link href={productHref}>
          <h3>{product.title}</h3>
        </Link>

        <div className="product-meta-specs">
          {formatWeightGrams(product.grossWeight, product.netWeight)} ·{" "}
          {product.taxonomy?.displayPath || product.category?.name || "Fine Jewellery"}
          {product.pricingSummary?.metalFinishNote
            ? ` · ${product.pricingSummary.metalFinishNote}`
            : ""}
          {purchasePolicy.canDirectBuy && (
            <div style={{ marginTop: 4, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span
                style={{
                  fontSize: 9.5,
                  fontWeight: 700,
                  color: "#065f46",
                  background: "#ecfdf5",
                  border: "1px solid #a7f3d0",
                  padding: "1px 6px",
                  borderRadius: 4,
                }}
              >
                Ready to Buy
              </span>
              {purchasePolicy.supportsDelivery && (
                <span
                  style={{
                    fontSize: 9.5,
                    fontWeight: 600,
                    color: "var(--gold-dark)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 3,
                  }}
                >
                  <Truck size={10} /> Delivery Available
                </span>
              )}
            </div>
          )}
        </div>

        <div className="product-card-foot" style={{ flexWrap: "wrap" }}>
          <div className="product-price-block">
            <div
              className="product-price-val"
              style={{ fontSize: cardPrice.isQuoteOnly ? 12.5 : 15 }}
            >
              {cardPrice.primaryLabel}
            </div>
            <span
              className="product-price-mode"
              style={{ color: cardPrice.isStaleOrFallback ? "var(--gold-dark)" : undefined }}
            >
              {cardPrice.secondaryLabel} · {formatAvailabilityLabel(product.availabilityStatus)}
            </span>
          </div>

          {purchasePolicy.canDirectBuy ? (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="button button--light button--sm"
                onClick={() => addToCart(product.id, 1)}
                title="Add to shopping bag"
                aria-label={`Add ${product.title} to bag`}
              >
                <ShoppingBag size={12} /> Add
              </button>
              <Link
                href={`/checkout?productId=${product.id}&qty=1`}
                className="button button--gold button--sm"
              >
                Buy Now <ArrowRight size={12} />
              </Link>
              {purchasePolicy.canRequestQuotation && onEnquire && (
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  onClick={() => onEnquire(product)}
                >
                  Quote
                </button>
              )}
            </div>
          ) : purchasePolicy.primaryAction === "unavailable" ? (
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <Link href={productHref} className="button button--light button--sm">
                {purchasePolicy.directBuyDisabledReason || "Unavailable"}
              </Link>
            </div>
          ) : onEnquire ? (
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className="button button--light button--sm"
                onClick={() => onEnquire(product)}
              >
                Request Quote
              </button>
              <Link href={productHref} className="button button--gold button--sm">
                View <ArrowRight size={12} />
              </Link>
            </div>
          ) : (
            <Link href={productHref} className="button button--gold button--sm">
              {ctaLabel === "View Piece" ? "Request Quotation" : ctaLabel}
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

