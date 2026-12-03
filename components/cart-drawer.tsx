"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Minus,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { useDemoStore } from "./demo-store";
import { getPublicProductsByIdsAction } from "@/actions/discovery";
import type { SerializedProduct } from "@/actions/catalogue";
import {
  formatInrAmount,
  getProductPathId,
  getProductPrimaryImage,
} from "@/lib/catalogue/formatters";
import { resolveProductPurchasePolicy } from "@/lib/catalogue/purchasing";

export function CartDrawer() {
  const {
    cartItems,
    cartCount,
    cartDrawerOpen,
    setCartDrawerOpen,
    updateCartQuantity,
    removeFromCart,
    clearCart,
  } = useDemoStore();

  const [products, setProducts] = useState<SerializedProduct[]>([]);
  const [unavailableCount, setUnavailableCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const idsKey = cartItems.map((c) => c.productId).join(",");

  useEffect(() => {
    if (!cartDrawerOpen) return;
    let active = true;

    async function loadCartProducts() {
      const ids = cartItems.map((c) => c.productId);
      if (ids.length === 0) {
        setProducts([]);
        setUnavailableCount(0);
        return;
      }

      setLoading(true);
      setUnavailableCount(0);
      try {
        const res = await getPublicProductsByIdsAction(ids);
        if (!active) return;
        if (res.success) {
          const valid: SerializedProduct[] = [];
          let dropped = res.data.unavailableIds.length;
          for (const p of res.data.products) {
            const policy = resolveProductPurchasePolicy(p);
            if (policy.canDirectBuy) {
              valid.push(p);
            } else {
              dropped += 1;
            }
          }
          setProducts(valid);
          setUnavailableCount(dropped);
        }
      } catch {
        // Keep current state safely
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadCartProducts();
    return () => {
      active = false;
    };
  }, [cartDrawerOpen, idsKey]);

  const enrichedGroups = useMemo(() => {
    const productMap = new Map(products.map((p) => [p.id, p]));
    const groups = new Map<
      string,
      {
        shopId: string;
        shopName: string;
        shopSlug: string;
        items: Array<{
          product: SerializedProduct;
          quantity: number;
          selectedOption?: string;
          unitPrice: number;
          lineTotal: number;
          supportsDelivery: boolean;
          supportsCollection: boolean;
        }>;
        subtotal: number;
      }
    >();

    for (const entry of cartItems) {
      const product = productMap.get(entry.productId);
      if (!product) continue;
      const policy = resolveProductPurchasePolicy(product);
      if (!policy.canDirectBuy || !policy.unitPrice) continue;

      const shopId = product.shopId;
      const existingGroup = groups.get(shopId) ?? {
        shopId,
        shopName: product.shop?.displayName ?? "Verified Showroom",
        shopSlug: product.shop?.slug ?? "",
        items: [],
        subtotal: 0,
      };

      const lineTotal = policy.unitPrice * entry.quantity;
      existingGroup.items.push({
        product,
        quantity: entry.quantity,
        selectedOption: entry.selectedOption,
        unitPrice: policy.unitPrice,
        lineTotal,
        supportsDelivery: policy.supportsDelivery,
        supportsCollection: policy.supportsCollection,
      });
      existingGroup.subtotal += lineTotal;
      groups.set(shopId, existingGroup);
    }

    return Array.from(groups.values());
  }, [cartItems, products]);

  const grandSubtotal = useMemo(
    () => enrichedGroups.reduce((sum, g) => sum + g.subtotal, 0),
    [enrichedGroups]
  );

  if (!cartDrawerOpen) return null;

  return (
    <div
      className="saved-drawer-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCartDrawerOpen(false);
      }}
    >
      <aside
        className="saved-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Shopping Bag"
      >
        <div className="saved-drawer-head">
          <div className="saved-drawer-title">
            <span className="saved-heart-icon">
              <ShoppingBag size={16} />
            </span>
            <div>
              <h3>Shopping Bag</h3>
              <p>
                {cartCount} {cartCount === 1 ? "piece" : "pieces"} ready for checkout
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={() => setCartDrawerOpen(false)}
            aria-label="Close shopping bag"
          >
            <X size={17} />
          </button>
        </div>

        <div className="saved-drawer-body">
          {unavailableCount > 0 && (
            <div
              className="inline-note"
              style={{ marginBottom: 12, display: "flex", gap: 8, alignItems: "center" }}
            >
              <AlertTriangle size={14} style={{ flexShrink: 0 }} />
              <span>
                {unavailableCount} item{unavailableCount > 1 ? "s are" : " is"} currently out of stock, unpriced, or quotation-only and cannot enter direct checkout.
              </span>
            </div>
          )}

          {loading && enrichedGroups.length === 0 ? (
            <div className="saved-empty">
              <p>Loading your shopping bag...</p>
            </div>
          ) : enrichedGroups.length === 0 ? (
            <div className="saved-empty">
              <div className="saved-empty-icon">
                <ShoppingBag size={32} strokeWidth={1.2} />
              </div>
              <h4>Your bag is empty</h4>
              <p>
                Add ready-to-buy fashion, silver, or eligible priced jewellery pieces to check out across verified Nagpur showrooms.
              </p>
              <Link
                href="/search"
                className="button button--gold"
                onClick={() => setCartDrawerOpen(false)}
              >
                Explore Direct Buy Pieces
              </Link>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 16 }}>
              {enrichedGroups.map((group) => (
                <div
                  key={group.shopId}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: 12,
                    background: "var(--paper)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: 12,
                      fontWeight: 700,
                      color: "var(--gold-dark)",
                      paddingBottom: 8,
                      marginBottom: 10,
                      borderBottom: "1px solid var(--line)",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <Store size={13} /> {group.shopName}
                    </span>
                    <span style={{ color: "var(--ink)" }}>
                      {formatInrAmount(group.subtotal)}
                    </span>
                  </div>

                  <div className="saved-items-list" style={{ gap: 10 }}>
                    {group.items.map((item) => {
                      const href = `/product/${getProductPathId(item.product)}`;
                      return (
                        <article className="saved-item-card" key={item.product.id}>
                          <Link
                            href={href}
                            className="saved-item-thumb"
                            onClick={() => setCartDrawerOpen(false)}
                          >
                            <img
                              src={getProductPrimaryImage(item.product)}
                              alt={item.product.title}
                            />
                          </Link>
                          <div className="saved-item-info">
                            <Link href={href} onClick={() => setCartDrawerOpen(false)}>
                              <h4>{item.product.title}</h4>
                            </Link>
                            {item.selectedOption && (
                              <div className="saved-item-meta">
                                Option: {item.selectedOption}
                              </div>
                            )}
                            <div
                              className="saved-item-meta"
                              style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 2 }}
                            >
                              {item.supportsDelivery && (
                                <span style={{ color: "#065f46", fontWeight: 600 }}>
                                  <Truck size={10} style={{ display: "inline", marginRight: 2 }} />
                                  Delivery Eligible
                                </span>
                              )}
                              {item.supportsCollection && (
                                <span>Showroom Collect</span>
                              )}
                            </div>

                            <div className="saved-item-price" style={{ marginTop: 4 }}>
                              <strong>{formatInrAmount(item.lineTotal)}</strong>
                              {item.quantity > 1 && (
                                <span style={{ fontSize: 10.5, color: "var(--muted)", marginLeft: 4 }}>
                                  ({formatInrAmount(item.unitPrice)} each)
                                </span>
                              )}
                            </div>

                            <div
                              className="saved-item-actions"
                              style={{ justifyContent: "space-between", marginTop: 6 }}
                            >
                              <div
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  border: "1px solid var(--line)",
                                  borderRadius: 6,
                                  background: "var(--paper-2)",
                                }}
                              >
                                <button
                                  type="button"
                                  className="icon-button"
                                  style={{ width: 26, height: 26 }}
                                  onClick={() =>
                                    updateCartQuantity(item.product.id, item.quantity - 1)
                                  }
                                  aria-label={`Decrease quantity for ${item.product.title}`}
                                >
                                  <Minus size={12} />
                                </button>
                                <span
                                  style={{
                                    padding: "0 8px",
                                    fontSize: 12,
                                    fontWeight: 700,
                                  }}
                                >
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  className="icon-button"
                                  style={{ width: 26, height: 26 }}
                                  disabled={item.quantity >= 10}
                                  onClick={() =>
                                    updateCartQuantity(item.product.id, item.quantity + 1)
                                  }
                                  aria-label={`Increase quantity for ${item.product.title}`}
                                >
                                  <Plus size={12} />
                                </button>
                              </div>

                              <button
                                type="button"
                                className="saved-remove-btn"
                                onClick={() => removeFromCart(item.product.id)}
                                aria-label={`Remove ${item.product.title} from bag`}
                                title="Remove from bag"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {enrichedGroups.length > 0 && (
          <div className="saved-drawer-foot" style={{ display: "grid", gap: 8 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontWeight: 700,
                fontSize: 15,
              }}
            >
              <span>Items Subtotal</span>
              <span>{formatInrAmount(grandSubtotal)}</span>
            </div>
            <div className="saved-note" style={{ marginBottom: 4 }}>
              {enrichedGroups.length > 1
                ? `Multi-vendor bag across ${enrichedGroups.length} showrooms — independent orders & shipping rules apply per showroom.`
                : "Shipping charge (if home delivery is chosen) is calculated accurately at checkout using showroom delivery rules."}
            </div>
            <Link
              href="/checkout?mode=cart"
              className="button button--gold button--block"
              onClick={() => setCartDrawerOpen(false)}
            >
              Proceed to Checkout <ArrowRight size={14} />
            </Link>
            <button
              type="button"
              className="button button--light button--block"
              onClick={clearCart}
            >
              Clear Shopping Bag
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
