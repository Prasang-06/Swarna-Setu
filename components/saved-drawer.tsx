"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, Heart, ShoppingBag, Store, Trash2, X } from "lucide-react";
import { useDemoStore } from "./demo-store";
import { getMyWishlistAction, getPublicProductsByIdsAction } from "@/actions/discovery";
import type { SerializedProduct } from "@/actions/catalogue";
import {
  formatAvailabilityLabel,
  formatCardPriceInfo,
  formatWeightGrams,
  getProductPathId,
  getProductPrimaryImage,
} from "@/lib/catalogue/formatters";
import { resolveProductPurchasePolicy } from "@/lib/catalogue/purchasing";

export function SavedDrawer() {
  const {
    favorites,
    isAuthenticatedUser,
    toggleFavorite,
    setFavoritesFromServer,
    savedDrawerOpen,
    setSavedDrawerOpen,
    addToCart,
  } = useDemoStore();
  const [products, setProducts] = useState<SerializedProduct[]>([]);
  const [unavailableCount, setUnavailableCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const favKey = favorites.join(",");

  useEffect(() => {
    if (!savedDrawerOpen) return;
    let active = true;

    async function loadDrawerItems() {
      setLoading(true);
      setUnavailableCount(0);

      try {
        if (isAuthenticatedUser) {
          const res = await getMyWishlistAction({ page: 1, limit: 50 });
          if (!active) return;
          if (res.success) {
            setProducts(res.data.items);
            setUnavailableCount(res.data.unavailableRemovedCount);
            if (res.data.unavailableRemovedCount > 0) {
              setFavoritesFromServer(res.data.activeIds);
            }
          }
        } else {
          if (favorites.length === 0) {
            setProducts([]);
            return;
          }
          const res = await getPublicProductsByIdsAction(favorites);
          if (!active) return;
          if (res.success) {
            setProducts(res.data.products);
            setUnavailableCount(res.data.unavailableIds.length);
            if (res.data.unavailableIds.length > 0) {
              setFavoritesFromServer(res.data.products.map((p) => p.id));
            }
          }
        }
      } catch {
        // Keep current view safely
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadDrawerItems();
    return () => {
      active = false;
    };
  }, [savedDrawerOpen, isAuthenticatedUser, favKey, setFavoritesFromServer]);

  if (!savedDrawerOpen) return null;

  const savedProducts = products.filter((p) => favorites.includes(p.id));

  return (
    <div
      className="saved-drawer-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSavedDrawerOpen(false);
      }}
    >
      <aside
        className="saved-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Saved jewellery"
      >
        <div className="saved-drawer-head">
          <div className="saved-drawer-title">
            <span className="saved-heart-icon">
              <Heart size={16} fill="currentColor" />
            </span>
            <div>
              <h3>Saved Pieces</h3>
              <p>
                {favorites.length} {favorites.length === 1 ? "item" : "items"} in your{" "}
                {isAuthenticatedUser ? "synced account wishlist" : "wishlist"}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={() => setSavedDrawerOpen(false)}
            aria-label="Close wishlist"
          >
            <X size={17} />
          </button>
        </div>

        <div className="saved-drawer-body">
          {unavailableCount > 0 && (
            <div className="inline-note" style={{ marginBottom: 12, display: "flex", gap: 8, alignItems: "center" }}>
              <AlertTriangle size={14} style={{ flexShrink: 0 }} />
              <span>
                {unavailableCount} saved design{unavailableCount > 1 ? "s are" : " is"} no longer publicly available and {unavailableCount > 1 ? "were" : "was"} removed cleanly.
              </span>
            </div>
          )}

          {loading && savedProducts.length === 0 ? (
            <div className="saved-empty">
              <p>Loading your saved jewellery pieces...</p>
            </div>
          ) : savedProducts.length === 0 ? (
            <div className="saved-empty">
              <div className="saved-empty-icon">
                <Heart size={32} strokeWidth={1.2} />
              </div>
              <h4>Your wishlist is empty</h4>
              <p>
                Explore verified Nagpur showrooms and tap the heart icon on any piece to shortlist it for comparison or enquiry.
              </p>
              <Link
                href="/search"
                className="button button--gold"
                onClick={() => setSavedDrawerOpen(false)}
              >
                Explore Jewellery
              </Link>
            </div>
          ) : (
            <div className="saved-items-list">
              {savedProducts.map((product) => {
                const href = `/product/${getProductPathId(product)}`;
                const cardPrice = formatCardPriceInfo(product.pricingSummary);
                const purchasePolicy = resolveProductPurchasePolicy(product);
                return (
                  <article className="saved-item-card" key={product.id}>
                    <Link
                      href={href}
                      className="saved-item-thumb"
                      onClick={() => setSavedDrawerOpen(false)}
                    >
                      <img src={getProductPrimaryImage(product)} alt={product.title} />
                    </Link>
                    <div className="saved-item-info">
                      <div className="saved-item-shop">
                        <Store size={12} /> {product.shop?.displayName ?? "Verified Showroom"}
                      </div>
                      <Link href={href} onClick={() => setSavedDrawerOpen(false)}>
                        <h4>{product.title}</h4>
                      </Link>
                      <div className="saved-item-meta">
                        <span>{formatWeightGrams(product.grossWeight, product.netWeight)}</span>
                        {" · "}
                        <span>{formatAvailabilityLabel(product.availabilityStatus)}</span>
                      </div>
                      <div className="saved-item-price">
                        <strong>{cardPrice.primaryLabel}</strong>{" "}
                        <span style={{ fontSize: 10.5, color: "var(--muted)" }}>
                          ({cardPrice.secondaryLabel})
                        </span>
                      </div>
                      <div className="saved-item-actions">
                        {purchasePolicy.canDirectBuy ? (
                          <>
                            <button
                              type="button"
                              className="button button--light button--sm"
                              onClick={() => addToCart(product.id, 1)}
                            >
                              <ShoppingBag size={12} /> Add to Cart
                            </button>
                            <Link
                              href={`/checkout?productId=${product.id}&qty=1`}
                              className="button button--gold button--sm"
                              onClick={() => setSavedDrawerOpen(false)}
                            >
                              Buy Now <ArrowRight size={12} />
                            </Link>
                          </>
                        ) : (
                          <Link
                            href={href}
                            className="button button--gold button--sm"
                            onClick={() => setSavedDrawerOpen(false)}
                          >
                            Request Quotation <ArrowRight size={12} />
                          </Link>
                        )}
                        <button
                          type="button"
                          className="saved-remove-btn"
                          onClick={() => toggleFavorite(product.id)}
                          aria-label={`Remove ${product.title} from saved`}
                          title="Remove from saved"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {savedProducts.length > 0 && (
          <div className="saved-drawer-foot" style={{ display: "grid", gap: 8 }}>
            <div className="saved-note" style={{ marginBottom: 4 }}>
              Submit an enquiry directly on any shortlisted piece to confirm current showroom availability and final pricing.
            </div>
            <Link
              href="/customer/wishlist"
              className="button button--gold button--block"
              onClick={() => setSavedDrawerOpen(false)}
            >
              Open Full Saved Wishlist
            </Link>
            <Link
              href="/compare"
              className="button button--light button--block"
              onClick={() => setSavedDrawerOpen(false)}
            >
              Open Specification Comparison
            </Link>
          </div>
        )}
      </aside>
    </div>
  );
}
