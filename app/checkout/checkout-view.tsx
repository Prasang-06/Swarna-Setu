// =============================================================================
// AURIVON — MODULE 09 + 09B: CUSTOMER CHECKOUT VIEW COMPONENT
// Direct Online Checkout (Home Delivery & Showroom Collection) + Multi-Vendor Cart + Quotation Checkout
// =============================================================================

"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ShoppingBag,
  Store,
  MapPin,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  Truck,
  Plus,
  CheckCircle2,
  CreditCard,
} from "lucide-react";
import {
  checkoutMultiVendorAction,
  checkoutProductAction,
  convertQuotationToOrderAction,
  getCheckoutCartProductsAction,
} from "@/actions/orders";
import {
  checkDeliveryServiceabilityAction,
  createCustomerAddressAction,
} from "@/actions/fulfilment";
import { useDemoStore } from "@/components/demo-store";
import { formatInrAmount } from "@/lib/catalogue/formatters";
import { trackClientAnalyticsEvent } from "@/lib/analytics/client";
import type {
  CustomerAddressDTO,
  ShippingCalculationResult,
} from "@/lib/fulfilment/types";
import type {
  CheckoutBranchOption,
  CheckoutProductItemDTO,
  FulfilmentType,
} from "@/lib/orders/types";

interface CheckoutViewProps {
  user: {
    id: string;
    displayName: string;
    email: string;
    phone: string;
  };
  productData: CheckoutProductItemDTO | null;
  quotationData: {
    id: string;
    quotationNumber: string;
    shopId: string;
    shopName: string;
    title: string;
    price: number;
    currency: string;
    imageUrl: string;
    breakdown: Record<string, unknown>;
  } | null;
  branches: CheckoutBranchOption[];
  savedAddresses: CustomerAddressDTO[];
  initialQuantity: number;
  initialSelectedOption: string | null;
  cartMode: boolean;
  paymentGatewayConfigured: boolean;
  paymentCheckoutBlocked?: boolean;
  paymentBlockReason?: string | null;
}

interface ShippingQuoteState {
  loading: boolean;
  result: ShippingCalculationResult | null;
  error: string | null;
}

export function CheckoutView({
  user,
  productData,
  quotationData,
  branches,
  savedAddresses: initialAddresses,
  initialQuantity,
  initialSelectedOption,
  cartMode,
  paymentGatewayConfigured,
  paymentCheckoutBlocked = false,
  paymentBlockReason = null,
}: CheckoutViewProps) {
  const router = useRouter();
  const { cartItems, hydrated, clearCart, updateCartQuantity, removeFromCart } = useDemoStore();

  const isQuotation = Boolean(quotationData);

  useEffect(() => {
    trackClientAnalyticsEvent({
      eventName: "begin_checkout",
      productId: productData?.id ?? null,
      shopId: productData?.shopId ?? quotationData?.shopId ?? null,
      metadata: {
        mode: cartMode ? "cart" : quotationData ? "quotation" : "single",
        itemCount: cartMode ? cartItems.length : 1,
      },
    });
  }, [cartMode, productData?.id, productData?.shopId, quotationData?.id, quotationData?.shopId, cartItems.length]);

  // Single-item state
  const [quantity, setQuantity] = useState(initialQuantity);
  const [singleFulfilment, setSingleFulfilment] = useState<FulfilmentType>(() => {
    if (quotationData) return "in_store_collection";
    if (productData?.supportsDelivery && !productData.supportsCollection) return "home_delivery";
    if (productData?.supportsDelivery) return "home_delivery";
    return "in_store_collection";
  });
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    branches.find((b) => b.isPrimary)?.id || branches[0]?.id || ""
  );

  // Cart checkout state
  const [cartProducts, setCartProducts] = useState<CheckoutProductItemDTO[]>([]);
  const [cartLoading, setCartLoading] = useState(cartMode);
  const [shopFulfilmentMap, setShopFulfilmentMap] = useState<Record<string, FulfilmentType>>({});
  const [shopBranchMap, setShopBranchMap] = useState<Record<string, string>>({});

  // Delivery address state
  const [addresses, setAddresses] = useState<CustomerAddressDTO[]>(initialAddresses);
  const [selectedAddressId, setSelectedAddressId] = useState<string>(
    initialAddresses.find((a) => a.isDefault)?.id || initialAddresses[0]?.id || ""
  );
  const [showAddAddress, setShowAddAddress] = useState(initialAddresses.length === 0);
  const [savingAddress, setSavingAddress] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [newAddress, setNewAddress] = useState({
    label: "Home",
    recipientName: user.displayName || "",
    phone: user.phone || "",
    addressLine1: "",
    addressLine2: "",
    landmark: "",
    city: "Nagpur",
    state: "Maharashtra",
    postalCode: "",
  });

  // Live Module 09B shipping calculation keyed by shopId
  const [shippingMap, setShippingMap] = useState<Record<string, ShippingQuoteState>>({});

  const [customerNotes, setCustomerNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cartIdsKey = cartItems.map((i) => i.productId).join(",");

  useEffect(() => {
    if (!cartMode || !hydrated) return;
    let active = true;

    async function loadCart() {
      const ids = cartItems.map((c) => c.productId);
      if (ids.length === 0) {
        setCartProducts([]);
        setCartLoading(false);
        return;
      }
      setCartLoading(true);
      try {
        const res = await getCheckoutCartProductsAction(ids);
        if (!active) return;
        if (res.success) {
          setCartProducts(res.data);

          // Initialize default fulfilment & branch per shop
          const byShop = new Map<string, CheckoutProductItemDTO[]>();
          for (const p of res.data) {
            if (!p.canDirectBuy) continue;
            const list = byShop.get(p.shopId) || [];
            list.push(p);
            byShop.set(p.shopId, list);
          }

          setShopFulfilmentMap((prev) => {
            const next = { ...prev };
            for (const [shopId, items] of byShop.entries()) {
              if (!next[shopId]) {
                const allDeliver = items.every((i) => i.supportsDelivery);
                next[shopId] = allDeliver ? "home_delivery" : "in_store_collection";
              }
            }
            return next;
          });

          setShopBranchMap((prev) => {
            const next = { ...prev };
            for (const [shopId, items] of byShop.entries()) {
              if (!next[shopId]) {
                const shopBranches = items[0]?.branches || [];
                next[shopId] =
                  shopBranches.find((b) => b.isPrimary)?.id || shopBranches[0]?.id || "";
              }
            }
            return next;
          });
        } else {
          setErrorMsg(res.error.message);
        }
      } catch {
        if (active) setErrorMsg("Failed to load cart items for checkout.");
      } finally {
        if (active) setCartLoading(false);
      }
    }

    void loadCart();
    return () => {
      active = false;
    };
  }, [cartMode, hydrated, cartIdsKey]);

  const cartGroups = useMemo(() => {
    if (!cartMode) return [];
    const prodMap = new Map(cartProducts.map((p) => [p.id, p]));
    const groups = new Map<
      string,
      {
        shopId: string;
        shopName: string;
        branches: CheckoutBranchOption[];
        items: Array<{
          product: CheckoutProductItemDTO;
          quantity: number;
          selectedOption?: string;
          lineTotal: number;
        }>;
        blockedItems: CheckoutProductItemDTO[];
        subtotal: number;
        supportsDelivery: boolean;
        supportsCollection: boolean;
        deliveryBlockedReason: string | null;
      }
    >();

    for (const entry of cartItems) {
      const product = prodMap.get(entry.productId);
      if (!product) continue;

      const existing = groups.get(product.shopId) ?? {
        shopId: product.shopId,
        shopName: product.shopName,
        branches: product.branches,
        items: [],
        blockedItems: [],
        subtotal: 0,
        supportsDelivery: true,
        supportsCollection: true,
        deliveryBlockedReason: null,
      };

      if (!product.canDirectBuy) {
        existing.blockedItems.push(product);
      } else {
        const lineTotal = product.price * entry.quantity;
        existing.items.push({
          product,
          quantity: entry.quantity,
          selectedOption: entry.selectedOption,
          lineTotal,
        });
        existing.subtotal += lineTotal;
        if (!product.supportsDelivery) {
          existing.supportsDelivery = false;
          existing.deliveryBlockedReason =
            existing.deliveryBlockedReason || product.deliveryBlockedReason;
        }
        if (!product.supportsCollection) {
          existing.supportsCollection = false;
        }
      }

      groups.set(product.shopId, existing);
    }

    return Array.from(groups.values());
  }, [cartMode, cartItems, cartProducts]);

  const selectedAddress = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) ?? null,
    [addresses, selectedAddressId]
  );

  // Determine which shops currently require home delivery shipping quotes
  const activeDeliveryShops = useMemo(() => {
    if (isQuotation) return [] as Array<{ shopId: string; subtotal: number }>;
    if (productData) {
      if (singleFulfilment === "home_delivery" && productData.canDirectBuy) {
        return [{ shopId: productData.shopId, subtotal: productData.price * quantity }];
      }
      return [];
    }
    return cartGroups
      .filter((g) => g.items.length > 0 && shopFulfilmentMap[g.shopId] === "home_delivery")
      .map((g) => ({ shopId: g.shopId, subtotal: g.subtotal }));
  }, [isQuotation, productData, singleFulfilment, quantity, cartGroups, shopFulfilmentMap]);

  const deliveryCalcDepsKey = JSON.stringify({
    pin: selectedAddress?.postalCode || "",
    shops: activeDeliveryShops,
  });

  useEffect(() => {
    if (activeDeliveryShops.length === 0) {
      setShippingMap({});
      return;
    }

    if (!selectedAddress?.postalCode) {
      const next: Record<string, ShippingQuoteState> = {};
      for (const s of activeDeliveryShops) {
        next[s.shopId] = {
          loading: false,
          result: null,
          error: "Select or add a delivery address to calculate shipping charges.",
        };
      }
      setShippingMap(next);
      return;
    }

    let cancelled = false;
    setShippingMap((prev) => {
      const next = { ...prev };
      for (const s of activeDeliveryShops) {
        next[s.shopId] = { loading: true, result: null, error: null };
      }
      return next;
    });

    async function fetchShippingQuotes() {
      const entries = await Promise.all(
        activeDeliveryShops.map(async (s) => {
          const res = await checkDeliveryServiceabilityAction({
            shopId: s.shopId,
            destinationPincode: selectedAddress!.postalCode,
            orderSubtotal: s.subtotal,
          });
          return [s.shopId, res] as const;
        })
      );
      if (cancelled) return;
      const next: Record<string, ShippingQuoteState> = {};
      for (const [shopId, res] of entries) {
        if (res.success) {
          next[shopId] = { loading: false, result: res.data, error: null };
        } else {
          next[shopId] = { loading: false, result: null, error: res.error.message };
        }
      }
      setShippingMap(next);
    }

    void fetchShippingQuotes();
    return () => {
      cancelled = true;
    };
  }, [deliveryCalcDepsKey]);

  const handleSaveNewAddress = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAddress(true);
    setAddressError(null);
    try {
      const res = await createCustomerAddressAction({
        ...newAddress,
        isDefault: addresses.length === 0,
      });
      if (res.success) {
        setAddresses((prev) => [res.data, ...prev]);
        setSelectedAddressId(res.data.id);
        setShowAddAddress(false);
        setNewAddress({
          label: "Home",
          recipientName: user.displayName || "",
          phone: user.phone || "",
          addressLine1: "",
          addressLine2: "",
          landmark: "",
          city: "Nagpur",
          state: "Maharashtra",
          postalCode: "",
        });
      } else {
        setAddressError(res.error.message);
      }
    } catch {
      setAddressError("Could not save delivery address.");
    } finally {
      setSavingAddress(false);
    }
  };

  // Totals & validation
  const itemsSubtotal = useMemo(() => {
    if (quotationData) return quotationData.price;
    if (productData) return productData.price * quantity;
    return cartGroups.reduce((sum, g) => sum + g.subtotal, 0);
  }, [quotationData, productData, quantity, cartGroups]);

  const totalShipping = useMemo(() => {
    let sum = 0;
    for (const s of activeDeliveryShops) {
      const quote = shippingMap[s.shopId];
      if (quote?.result?.isAvailable) {
        sum += quote.result.shippingCharge;
      }
    }
    return sum;
  }, [activeDeliveryShops, shippingMap]);

  const grandTotal = itemsSubtotal + totalShipping;

  const shippingHasBlockers = activeDeliveryShops.some((s) => {
    const q = shippingMap[s.shopId];
    return !q || q.loading || Boolean(q.error) || !q.result?.isAvailable;
  });

  const singleBlocked = Boolean(productData && !productData.canDirectBuy);
  const cartBlockedItems = cartGroups.flatMap((g) => g.blockedItems);
  const hasCartEligibleItems = cartGroups.some((g) => g.items.length > 0);

  const canPlaceOrder =
    !busy &&
    !paymentCheckoutBlocked &&
    !shippingHasBlockers &&
    (isQuotation ||
      (productData && !singleBlocked) ||
      (cartMode && hasCartEligibleItems && cartBlockedItems.length === 0));

  const handleSubmitOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!canPlaceOrder) return;
    setBusy(true);
    setErrorMsg(null);

    try {
      if (productData) {
        const res = await checkoutProductAction({
          productId: productData.id,
          quantity,
          fulfilmentType: singleFulfilment,
          branchId: singleFulfilment !== "home_delivery" ? selectedBranchId || null : null,
          customerAddressId:
            singleFulfilment === "home_delivery" ? selectedAddressId || null : null,
          selectedAttributes: initialSelectedOption ? { option: initialSelectedOption } : {},
          customerNotes: customerNotes.trim() || null,
          idempotencyKey: `chk_${productData.id}_${user.id}_${Date.now()}`,
        });

        if (res.success) {
          router.push(
            `/customer/orders?newOrderId=${res.data.id}&code=${res.data.collectionPassCode}`
          );
        } else {
          setErrorMsg(res.error.message);
        }
      } else if (cartMode) {
        const payloadItems = cartGroups.flatMap((group) => {
          const fType = shopFulfilmentMap[group.shopId] || "in_store_collection";
          const bId = shopBranchMap[group.shopId] || null;
          return group.items.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
            selectedAttributes: item.selectedOption ? { option: item.selectedOption } : {},
            fulfilmentType: fType,
            branchId: fType !== "home_delivery" ? bId : null,
            customerAddressId: fType === "home_delivery" ? selectedAddressId || null : null,
          }));
        });

        const res = await checkoutMultiVendorAction({
          items: payloadItems,
          customerNotes: customerNotes.trim() || null,
          idempotencyKey: `mchk_${user.id}_${Date.now()}`,
        });

        if (res.success) {
          clearCart();
          const firstOrder = res.data.orders[0];
          router.push(
            `/customer/orders?newOrderGroup=${res.data.orderGroupId}${
              firstOrder ? `&newOrderId=${firstOrder.id}` : ""
            }`
          );
        } else {
          setErrorMsg(res.error.message);
        }
      } else if (quotationData) {
        const res = await convertQuotationToOrderAction({
          quotationId: quotationData.id,
          branchId: selectedBranchId || null,
          customerNotes: customerNotes.trim() || null,
          idempotencyKey: `cvt_${quotationData.id}_${user.id}_${Date.now()}`,
        });

        if (res.success) {
          router.push(
            `/customer/orders?newOrderId=${res.data.id}&code=${res.data.collectionPassCode}`
          );
        } else {
          setErrorMsg(res.error.message);
        }
      }
    } catch {
      setErrorMsg("An unexpected error occurred during checkout. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (productData && singleBlocked) {
    return (
      <div style={{ background: "var(--bg)", minHeight: "100vh", padding: "48px 20px" }}>
        <div
          style={{
            maxWidth: 680,
            margin: "0 auto",
            background: "#fff",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-lg)",
            padding: 32,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#991b1b", marginBottom: 12 }}>
            <AlertTriangle size={22} />
            <h1 style={{ fontFamily: "var(--font-serif)", fontSize: 24, margin: 0 }}>
              Direct Checkout Unavailable
            </h1>
          </div>
          <p style={{ color: "var(--muted)", fontSize: 14, lineHeight: 1.6, marginBottom: 20 }}>
            <strong>{productData.title}</strong> cannot enter direct checkout:{" "}
            {productData.directBuyDisabledReason ||
              "This piece requires a formal showroom quotation before ordering."}
          </p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Link
              href={`/product/${productData.slug || productData.id}`}
              className="button button--gold"
            >
              Return to Product &amp; Request Quotation <ArrowRight size={14} />
            </Link>
            <Link href="/search" className="button button--light">
              Browse Ready-to-Buy Pieces
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ background: "var(--bg)", minHeight: "100vh", padding: "40px 20px" }}>
      <div style={{ maxWidth: 1040, margin: "0 auto" }}>
        <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 20 }}>
          <Link href="/" className="text-link">
            Home
          </Link>{" "}
          &rarr;{" "}
          <Link href="/search" className="text-link">
            Marketplace
          </Link>{" "}
          &rarr;{" "}
          <span style={{ color: "var(--ink)" }}>
            {isQuotation
              ? "Quotation Order & Collection Pass"
              : cartMode
                ? "Multi-Vendor Bag Checkout"
                : "AURIVON Direct Checkout"}
          </span>
        </div>

        <div style={{ marginBottom: 28 }}>
          <h1
            style={{
              fontFamily: "var(--font-serif)",
              fontSize: 32,
              color: "var(--ink)",
              marginBottom: 8,
              letterSpacing: "0.02em",
            }}
          >
            {isQuotation
              ? "Showroom Order & Collection Pass"
              : cartMode
                ? "Multi-Showroom Bag Checkout"
                : "AURIVON Order Checkout"}
          </h1>
          <p style={{ color: "var(--muted)", fontSize: 14, maxWidth: 680 }}>
            {isQuotation
              ? `Convert your accepted formal quotation with ${quotationData?.shopName} into a verified Showroom Collection Pass.`
              : cartMode
                ? "Each verified showroom fulfills its own order independently with accurate shipping or collection rules."
                : `Complete your direct order from ${productData?.shopName} with home delivery or verified showroom collection.`}
          </p>
        </div>

        {errorMsg && (
          <div
            style={{
              padding: "14px 18px",
              background: "#fef2f2",
              border: "1px solid #ef4444",
              borderRadius: "var(--radius)",
              color: "#991b1b",
              fontSize: 13,
              marginBottom: 24,
            }}
          >
            <strong>Checkout Notice:</strong> {errorMsg}
          </div>
        )}

        {cartMode && !cartLoading && cartItems.length === 0 ? (
          <div
            style={{
              background: "#fff",
              border: "1px solid var(--line)",
              borderRadius: "var(--radius-lg)",
              padding: 48,
              textAlign: "center",
            }}
          >
            <ShoppingBag size={40} color="var(--gold)" style={{ margin: "0 auto 12px" }} />
            <h2 style={{ fontFamily: "var(--font-serif)", fontSize: 22 }}>
              Your Shopping Bag is Empty
            </h2>
            <p style={{ color: "var(--muted)", fontSize: 13.5, marginBottom: 20 }}>
              Add ready-to-buy jewellery pieces to proceed with checkout.
            </p>
            <Link href="/search" className="button button--gold">
              Explore Jewellery <ArrowRight size={14} />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmitOrder}>
            <div className="checkout-layout-grid">
              {/* LEFT COLUMN */}
              <div style={{ display: "grid", gap: 22 }}>
                {/* CART BLOCKED ITEMS WARNING */}
                {cartBlockedItems.length > 0 && (
                  <div
                    role="alert"
                    style={{
                      padding: 16,
                      background: "var(--red-soft)",
                      border: "1px solid var(--red)",
                      borderRadius: "var(--radius)",
                      color: "var(--red)",
                      fontSize: 13,
                    }}
                  >
                    <strong>Remove ineligible items before checkout:</strong>
                    <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                      {cartBlockedItems.map((b) => (
                        <li key={b.id} style={{ marginBottom: 6 }}>
                          {b.title} ({b.directBuyDisabledReason || "Quotation required"}){" "}
                          <button
                            type="button"
                            className="text-link"
                            style={{ marginLeft: 8, color: "var(--red)", fontWeight: 700 }}
                            onClick={() => removeFromCart(b.id)}
                          >
                            Remove from bag
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* SINGLE PRODUCT OR QUOTATION CARD */}
                {!cartMode && (
                  <div
                    style={{
                      background: "var(--paper)",
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius-lg)",
                      padding: 24,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
                      <ShoppingBag size={18} color="var(--gold)" />
                      <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                        1. Selected Jewellery Piece
                      </h2>
                    </div>

                    <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
                      <img
                        src={productData?.imageUrl || quotationData?.imageUrl}
                        alt={productData?.title || quotationData?.title || "Jewellery"}
                        style={{
                          width: 84,
                          height: 84,
                          objectFit: "cover",
                          borderRadius: "var(--radius)",
                          border: "1px solid var(--line)",
                          flexShrink: 0,
                        }}
                      />
                      <div style={{ flex: 1 }}>
                        <h3 style={{ fontSize: 17, fontWeight: 700, margin: "0 0 4px" }}>
                          {productData?.title || quotationData?.title}
                        </h3>
                        <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 6 }}>
                          Showroom: <strong>{productData?.shopName || quotationData?.shopName}</strong>
                        </div>
                        {productData && (
                          <div style={{ fontSize: 12, color: "var(--muted)", display: "flex", gap: 12, flexWrap: "wrap" }}>
                            {productData.purityCode && <span>Purity: <strong>{productData.purityCode}</strong></span>}
                            {productData.metalType && <span>Material: <strong>{productData.metalType}</strong></span>}
                            {productData.netWeight && <span>Net Wt: <strong>{productData.netWeight}g</strong></span>}
                            {initialSelectedOption && <span>Option: <strong>{initialSelectedOption}</strong></span>}
                          </div>
                        )}
                        {quotationData && (
                          <div style={{ fontSize: 12, color: "#065f46", fontWeight: 600 }}>
                            Locked Formal Quotation #{quotationData.quotationNumber}
                          </div>
                        )}
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 16, color: "var(--ink)" }}>
                        {formatInrAmount(productData?.price ?? quotationData?.price ?? 0)}
                      </div>
                    </div>

                    {!isQuotation && productData && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 12,
                          marginTop: 16,
                          paddingTop: 16,
                          borderTop: "1px solid var(--line)",
                        }}
                      >
                        <label htmlFor="checkout-qty" style={{ fontSize: 13, fontWeight: 600 }}>
                          Quantity:
                        </label>
                        <select
                          id="checkout-qty"
                          value={quantity}
                          onChange={(e) => setQuantity(parseInt(e.target.value, 10))}
                          style={{
                            padding: "6px 10px",
                            fontSize: 13,
                            border: "1px solid var(--line)",
                            borderRadius: "var(--radius)",
                          }}
                        >
                          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                            <option key={n} value={n}>
                              {n} piece{n > 1 ? "s" : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {/* SINGLE ITEM FULFILMENT METHOD */}
                {!cartMode && (
                  <div
                    style={{
                      background: "var(--paper)",
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius-lg)",
                      padding: 24,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
                      <Truck size={18} color="var(--gold)" />
                      <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                        2. Fulfilment Method
                      </h2>
                    </div>

                    <div style={{ display: "grid", gap: 10, marginBottom: 18 }}>
                      {productData && productData.supportsDelivery && (
                        <label
                          style={{
                            display: "flex",
                            alignItems: "flex-start",
                            gap: 12,
                            padding: 14,
                            border: `1px solid ${
                              singleFulfilment === "home_delivery" ? "var(--gold)" : "var(--line)"
                            }`,
                            borderRadius: "var(--radius)",
                            background: "var(--paper)",
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="radio"
                            name="singleFulfilment"
                            value="home_delivery"
                            checked={singleFulfilment === "home_delivery"}
                            onChange={() => setSingleFulfilment("home_delivery")}
                            style={{ marginTop: 3 }}
                          />
                          <div style={{ flex: 1 }}>
                            <div style={{ fontWeight: 700, fontSize: 14 }}>
                              Home Delivery (Shop &amp; Deliver)
                            </div>
                            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                              Insured dispatch to your verified delivery address
                              {productData.deliveryLeadDays
                                ? ` (${productData.deliveryLeadDays} day prep)`
                                : ""}
                              .
                            </div>
                          </div>
                        </label>
                      )}
                      {productData && !productData.supportsDelivery && productData.deliveryBlockedReason && (
                        <div className="inline-note" style={{ fontSize: 12 }}>
                          <strong>Collection Only:</strong> {productData.deliveryBlockedReason}
                        </div>
                      )}

                      {(isQuotation || productData?.supportsCollection) && (
                        <label
                          style={{
                            display: "flex",
                            alignItems: "flex-start",
                            gap: 12,
                            padding: 14,
                            border: `1px solid ${
                              singleFulfilment === "in_store_collection" ? "var(--gold)" : "var(--line)"
                            }`,
                            borderRadius: "var(--radius)",
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="radio"
                            name="singleFulfilment"
                            value="in_store_collection"
                            checked={singleFulfilment === "in_store_collection"}
                            onChange={() => setSingleFulfilment("in_store_collection")}
                            style={{ marginTop: 3 }}
                          />
                          <div style={{ flex: 1 }}>
                            <div style={{ fontWeight: 700, fontSize: 14 }}>
                              Showroom Collection (Shop &amp; Collect)
                            </div>
                            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                              Collect directly at the verified showroom counter using your Collection Pass Code.
                            </div>
                          </div>
                        </label>
                      )}
                    </div>

                    {singleFulfilment !== "home_delivery" && (
                      <div>
                        <strong style={{ fontSize: 12.5, display: "block", marginBottom: 8 }}>
                          Select Showroom Branch
                        </strong>
                        {branches.length === 0 ? (
                          <div style={{ fontSize: 13, color: "var(--muted)" }}>
                            Main Showroom Counter
                          </div>
                        ) : (
                          <div style={{ display: "grid", gap: 8 }}>
                            {branches.map((b) => (
                              <label
                                key={b.id}
                                style={{
                                  display: "flex",
                                  alignItems: "flex-start",
                                  gap: 10,
                                  padding: 10,
                                  border: `1px solid ${
                                    selectedBranchId === b.id ? "var(--gold)" : "var(--line)"
                                  }`,
                                  borderRadius: "var(--radius)",
                                  cursor: "pointer",
                                }}
                              >
                                <input
                                  type="radio"
                                  name="branchSelection"
                                  value={b.id}
                                  checked={selectedBranchId === b.id}
                                  onChange={() => setSelectedBranchId(b.id)}
                                  style={{ marginTop: 3 }}
                                />
                                <div>
                                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                                    {b.name}{" "}
                                    {b.isPrimary && (
                                      <span style={{ fontSize: 11, color: "var(--gold-dark)" }}>
                                        &bull; Flagship
                                      </span>
                                    )}
                                  </div>
                                  {b.address && (
                                    <div style={{ fontSize: 12, color: "var(--muted)" }}>
                                      {b.address}
                                    </div>
                                  )}
                                </div>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* CART VENDOR GROUPS */}
                {cartMode &&
                  cartGroups
                    .filter((g) => g.items.length > 0)
                    .map((group, idx) => {
                      const fType = shopFulfilmentMap[group.shopId] || "in_store_collection";
                      const bId = shopBranchMap[group.shopId] || "";
                      const shipQuote = shippingMap[group.shopId];
                      return (
                        <div
                          key={group.shopId}
                          style={{
                            background: "#fff",
                            border: "1px solid var(--line)",
                            borderRadius: "var(--radius-lg)",
                            padding: 24,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              borderBottom: "1px solid var(--line)",
                              paddingBottom: 12,
                              marginBottom: 16,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <Store size={18} color="var(--gold)" />
                              <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>
                                Showroom Order {idx + 1}: {group.shopName}
                              </h2>
                            </div>
                            <strong style={{ fontSize: 14 }}>
                              Subtotal: {formatInrAmount(group.subtotal)}
                            </strong>
                          </div>

                          <div style={{ display: "grid", gap: 12, marginBottom: 18 }}>
                            {group.items.map((item) => (
                              <div
                                key={item.product.id}
                                style={{
                                  display: "flex",
                                  gap: 12,
                                  alignItems: "center",
                                  paddingBottom: 10,
                                  borderBottom: "1px solid var(--line)",
                                }}
                              >
                                <img
                                  src={item.product.imageUrl}
                                  alt={item.product.title}
                                  style={{
                                    width: 56,
                                    height: 56,
                                    objectFit: "cover",
                                    borderRadius: 6,
                                  }}
                                />
                                <div style={{ flex: 1 }}>
                                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                                    {item.product.title}
                                  </div>
                                  <div style={{ fontSize: 12, color: "var(--muted)" }}>
                                    {formatInrAmount(item.product.price)} each
                                    {item.selectedOption ? ` · ${item.selectedOption}` : ""}
                                  </div>
                                </div>
                                <select
                                  value={item.quantity}
                                  onChange={(e) =>
                                    updateCartQuantity(
                                      item.product.id,
                                      parseInt(e.target.value, 10)
                                    )
                                  }
                                  style={{
                                    padding: "4px 8px",
                                    border: "1px solid var(--line)",
                                    borderRadius: 6,
                                    fontSize: 12.5,
                                  }}
                                >
                                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                                    <option key={n} value={n}>
                                      Qty {n}
                                    </option>
                                  ))}
                                </select>
                                <div style={{ fontWeight: 700, minWidth: 80, textAlign: "right" }}>
                                  {formatInrAmount(item.lineTotal)}
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* Per-showroom Fulfilment Toggle */}
                          <div style={{ display: "grid", gap: 8 }}>
                            <strong style={{ fontSize: 12.5 }}>
                              Fulfilment from {group.shopName}
                            </strong>
                            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                              {group.supportsDelivery && (
                                <button
                                  type="button"
                                  className={`button button--sm ${
                                    fType === "home_delivery" ? "button--gold" : "button--light"
                                  }`}
                                  onClick={() =>
                                    setShopFulfilmentMap((prev) => ({
                                      ...prev,
                                      [group.shopId]: "home_delivery",
                                    }))
                                  }
                                >
                                  <Truck size={13} /> Home Delivery
                                </button>
                              )}
                              {group.supportsCollection && (
                                <button
                                  type="button"
                                  className={`button button--sm ${
                                    fType === "in_store_collection"
                                      ? "button--gold"
                                      : "button--light"
                                  }`}
                                  onClick={() =>
                                    setShopFulfilmentMap((prev) => ({
                                      ...prev,
                                      [group.shopId]: "in_store_collection",
                                    }))
                                  }
                                >
                                  <Store size={13} /> Showroom Collection
                                </button>
                              )}
                            </div>
                            {!group.supportsDelivery && group.deliveryBlockedReason && (
                              <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                                {group.deliveryBlockedReason}
                              </span>
                            )}
                            {fType === "home_delivery" && shipQuote && (
                              <div style={{ fontSize: 12, marginTop: 4 }}>
                                {shipQuote.loading ? (
                                  <span style={{ color: "var(--muted)" }}>
                                    Calculating shipping via showroom rules...
                                  </span>
                                ) : shipQuote.error ? (
                                  <span style={{ color: "#991b1b", fontWeight: 600 }}>
                                    {shipQuote.error}
                                  </span>
                                ) : shipQuote.result ? (
                                  <span style={{ color: "#065f46", fontWeight: 600 }}>
                                    <CheckCircle2
                                      size={13}
                                      style={{ display: "inline", marginRight: 4, verticalAlign: "middle" }}
                                    />
                                    Shipping:{" "}
                                    {shipQuote.result.shippingCharge === 0
                                      ? "Complimentary (Free Shipping)"
                                      : formatInrAmount(shipQuote.result.shippingCharge)}{" "}
                                    · Est. {shipQuote.result.estimatedDays} days via{" "}
                                    {shipQuote.result.courierName}
                                  </span>
                                ) : null}
                              </div>
                            )}
                            {fType === "in_store_collection" && group.branches.length > 0 && (
                              <select
                                value={bId}
                                onChange={(e) =>
                                  setShopBranchMap((prev) => ({
                                    ...prev,
                                    [group.shopId]: e.target.value,
                                  }))
                                }
                                style={{
                                  marginTop: 4,
                                  padding: "7px 10px",
                                  border: "1px solid var(--line)",
                                  borderRadius: 6,
                                  fontSize: 12.5,
                                }}
                              >
                                {group.branches.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.name} {b.locality ? `(${b.locality})` : ""}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </div>
                      );
                    })}

                {/* HOME DELIVERY ADDRESS SELECTION (SHOWN WHENEVER ANY ORDER USES HOME DELIVERY) */}
                {activeDeliveryShops.length > 0 && (
                  <div
                    style={{
                      background: "var(--paper)",
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius-lg)",
                      padding: 24,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 14,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <MapPin size={18} color="var(--gold)" />
                        <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                          Delivery Address &amp; Shipping Calculation
                        </h2>
                      </div>
                      <button
                        type="button"
                        className="button button--light button--sm"
                        onClick={() => setShowAddAddress((v) => !v)}
                      >
                        <Plus size={13} /> {showAddAddress ? "Cancel New Address" : "Add Address"}
                      </button>
                    </div>

                    {addresses.length > 0 && (
                      <div style={{ display: "grid", gap: 10, marginBottom: 14 }}>
                        {addresses.map((addr) => (
                          <label
                            key={addr.id}
                            style={{
                              display: "flex",
                              alignItems: "flex-start",
                              gap: 10,
                              padding: 12,
                              border: `1px solid ${
                                selectedAddressId === addr.id ? "var(--gold)" : "var(--line)"
                              }`,
                              borderRadius: "var(--radius)",
                              background:
                                selectedAddressId === addr.id
                                  ? "var(--gold-subtle)"
                                  : "var(--paper)",
                              cursor: "pointer",
                            }}
                          >
                            <input
                              type="radio"
                              name="deliveryAddressSelection"
                              value={addr.id}
                              checked={selectedAddressId === addr.id}
                              onChange={() => setSelectedAddressId(addr.id)}
                              style={{ marginTop: 3 }}
                            />
                            <div style={{ fontSize: 13 }}>
                              <div style={{ fontWeight: 700 }}>
                                {addr.recipientName}{" "}
                                {addr.label && (
                                  <span className="badge badge--light" style={{ marginLeft: 6 }}>
                                    {addr.label}
                                  </span>
                                )}
                              </div>
                              <div style={{ color: "var(--muted)", marginTop: 2 }}>
                                {addr.addressLine1}
                                {addr.addressLine2 ? `, ${addr.addressLine2}` : ""}, {addr.city},{" "}
                                {addr.state} — <strong>{addr.postalCode}</strong>
                              </div>
                              <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 2 }}>
                                Phone: {addr.phone}
                              </div>
                            </div>
                          </label>
                        ))}
                      </div>
                    )}

                    {/* Live Shipping Status for Single Item */}
                    {productData && shippingMap[productData.shopId] && (
                      <div
                        style={{
                          padding: 12,
                          borderRadius: "var(--radius)",
                          background: shippingMap[productData.shopId].error ? "#fef2f2" : "#ecfdf5",
                          border: `1px solid ${
                            shippingMap[productData.shopId].error ? "#ef4444" : "#10b981"
                          }`,
                          color: shippingMap[productData.shopId].error ? "#991b1b" : "#065f46",
                          fontSize: 12.5,
                          marginBottom: 14,
                        }}
                      >
                        {shippingMap[productData.shopId].loading ? (
                          <span>Calculating shipping rate via Module 09B delivery rules...</span>
                        ) : shippingMap[productData.shopId].error ? (
                          <span>
                            <strong>Delivery Unavailable:</strong>{" "}
                            {shippingMap[productData.shopId].error}
                          </span>
                        ) : shippingMap[productData.shopId].result ? (
                          <span>
                            <strong>Serviceable PIN Code ({selectedAddress?.postalCode}):</strong>{" "}
                            Shipping Charge{" "}
                            {shippingMap[productData.shopId].result!.shippingCharge === 0
                              ? "FREE"
                              : formatInrAmount(
                                  shippingMap[productData.shopId].result!.shippingCharge
                                )}{" "}
                            &bull; Est. {shippingMap[productData.shopId].result!.estimatedDays}{" "}
                            days via {shippingMap[productData.shopId].result!.courierName}
                          </span>
                        ) : null}
                      </div>
                    )}

                    {showAddAddress && (
                      <div
                        style={{
                          padding: 16,
                          border: "1px solid var(--line)",
                          borderRadius: "var(--radius)",
                          background: "var(--paper-2)",
                        }}
                      >
                        <strong style={{ fontSize: 13, display: "block", marginBottom: 10 }}>
                          Add Delivery Address
                        </strong>
                        {addressError && (
                          <div style={{ color: "#991b1b", fontSize: 12, marginBottom: 10 }}>
                            {addressError}
                          </div>
                        )}
                        <div className="form-grid">
                          <div className="form-field">
                            <label htmlFor="addr-name">Recipient Name *</label>
                            <input
                              id="addr-name"
                              value={newAddress.recipientName}
                              onChange={(e) =>
                                setNewAddress({ ...newAddress, recipientName: e.target.value })
                              }
                            />
                          </div>
                          <div className="form-field">
                            <label htmlFor="addr-phone">10-Digit Mobile Phone *</label>
                            <input
                              id="addr-phone"
                              placeholder="9823000000"
                              value={newAddress.phone}
                              onChange={(e) =>
                                setNewAddress({ ...newAddress, phone: e.target.value })
                              }
                            />
                          </div>
                          <div className="form-field form-field--full">
                            <label htmlFor="addr-l1">Address Line 1 *</label>
                            <input
                              id="addr-l1"
                              placeholder="House / Flat No., Building, Street"
                              value={newAddress.addressLine1}
                              onChange={(e) =>
                                setNewAddress({ ...newAddress, addressLine1: e.target.value })
                              }
                            />
                          </div>
                          <div className="form-field">
                            <label htmlFor="addr-city">City *</label>
                            <input
                              id="addr-city"
                              value={newAddress.city}
                              onChange={(e) =>
                                setNewAddress({ ...newAddress, city: e.target.value })
                              }
                            />
                          </div>
                          <div className="form-field">
                            <label htmlFor="addr-state">State *</label>
                            <input
                              id="addr-state"
                              value={newAddress.state}
                              onChange={(e) =>
                                setNewAddress({ ...newAddress, state: e.target.value })
                              }
                            />
                          </div>
                          <div className="form-field">
                            <label htmlFor="addr-pin">6-Digit PIN Code *</label>
                            <input
                              id="addr-pin"
                              maxLength={6}
                              placeholder="440010"
                              value={newAddress.postalCode}
                              onChange={(e) =>
                                setNewAddress({ ...newAddress, postalCode: e.target.value })
                              }
                            />
                          </div>
                          <div className="form-field">
                            <label htmlFor="addr-label">Label (e.g. Home / Work)</label>
                            <input
                              id="addr-label"
                              value={newAddress.label}
                              onChange={(e) =>
                                setNewAddress({ ...newAddress, label: e.target.value })
                              }
                            />
                          </div>
                        </div>
                        <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="button button--gold button--sm"
                            disabled={savingAddress}
                            onClick={handleSaveNewAddress}
                          >
                            {savingAddress ? "Saving..." : "Save & Use This Address"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* CUSTOMER NOTES */}
                <div
                  style={{
                    background: "var(--paper)",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius-lg)",
                    padding: 24,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
                    <ShieldCheck size={18} color="var(--gold)" aria-hidden="true" />
                    <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                      Customer Contact &amp; Notes
                    </h2>
                  </div>
                  <div className="checkout-two-col" style={{ gap: 16, marginBottom: 14 }}>
                    <div>
                      <label htmlFor="checkout-customer-name" style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--muted)", marginBottom: 4 }}>
                        Customer Name
                      </label>
                      <input
                        id="checkout-customer-name"
                        type="text"
                        disabled
                        value={user.displayName}
                        style={{ width: "100%", padding: "8px 12px", fontSize: 13, background: "var(--paper-2)", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: "var(--radius)" }}
                      />
                    </div>
                    <div>
                      <label htmlFor="checkout-account-email" style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--muted)", marginBottom: 4 }}>
                        Account Email
                      </label>
                      <input
                        id="checkout-account-email"
                        type="text"
                        disabled
                        value={user.email}
                        style={{ width: "100%", padding: "8px 12px", fontSize: 13, background: "var(--paper-2)", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: "var(--radius)" }}
                      />
                    </div>
                  </div>
                  <label htmlFor="checkout-notes" style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Delivery or Counter Instructions (Optional)
                  </label>
                  <textarea
                    id="checkout-notes"
                    rows={2}
                    placeholder="e.g. Ring bell before delivery or prepare gift box..."
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    style={{
                      width: "100%",
                      padding: 10,
                      fontSize: 13,
                      background: "var(--paper-2)",
                      color: "var(--ink)",
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      fontFamily: "inherit",
                    }}
                  />
                </div>
              </div>

              {/* RIGHT COLUMN: ORDER SUMMARY & SAFE PAYMENT STATE */}
              <div
                style={{
                  background: "var(--paper)",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius-lg)",
                  padding: 24,
                  position: "sticky",
                  top: 24,
                }}
              >
                <h3
                  style={{
                    fontFamily: "var(--font-serif)",
                    fontSize: 18,
                    borderBottom: "1px solid var(--line)",
                    paddingBottom: 12,
                    marginBottom: 16,
                  }}
                >
                  Order Summary
                </h3>

                <div style={{ display: "grid", gap: 10, fontSize: 13, marginBottom: 20 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "var(--muted)" }}>
                    <span>Jewellery Subtotal</span>
                    <span>{formatInrAmount(itemsSubtotal)}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "var(--muted)" }}>
                    <span>Shipping Charges</span>
                    <span>
                      {activeDeliveryShops.length === 0
                        ? "₹0 (Showroom Collect)"
                        : shippingHasBlockers
                          ? "Pending Address/Serviceability"
                          : totalShipping === 0
                            ? "Complimentary (₹0)"
                            : formatInrAmount(totalShipping)}
                    </span>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontWeight: 800,
                      fontSize: 18,
                      borderTop: "1px solid var(--line)",
                      paddingTop: 12,
                      color: "var(--ink)",
                      fontFamily: "var(--font-serif)",
                    }}
                  >
                    <span>Total Payable</span>
                    <span style={{ color: "var(--burgundy)" }}>{formatInrAmount(grandTotal)}</span>
                  </div>
                </div>

                {/* Honest Payment Infrastructure Status (No Fake Payment Gateway) */}
                <div
                  role={paymentCheckoutBlocked ? "alert" : undefined}
                  style={{
                    background: paymentCheckoutBlocked ? "#fef2f2" : "#FAF8F5",
                    border: paymentCheckoutBlocked
                      ? "1px solid #ef4444"
                      : "1px solid rgba(179, 135, 56, 0.25)",
                    borderRadius: "var(--radius)",
                    padding: 14,
                    fontSize: 12,
                    color: paymentCheckoutBlocked ? "#991b1b" : "var(--ink)",
                    display: "grid",
                    gap: 6,
                    marginBottom: 20,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontWeight: 700,
                      color: paymentCheckoutBlocked ? "#991b1b" : "var(--gold-dark)",
                    }}
                  >
                    <CreditCard size={15} />
                    <span>
                      {paymentGatewayConfigured
                        ? "Online Payment Gateway Ready"
                        : paymentCheckoutBlocked
                          ? "Checkout Paused: Live Payment Gateway Required"
                          : "Payment Confirmation Pending Gateway Activation"}
                    </span>
                  </div>
                  <p
                    style={{
                      margin: 0,
                      color: paymentCheckoutBlocked ? "#7f1d1d" : "var(--muted)",
                      lineHeight: 1.45,
                    }}
                  >
                    {paymentGatewayConfigured
                      ? "Placing your order reserves inventory atomically and initiates verified payment processing."
                      : paymentCheckoutBlocked
                        ? paymentBlockReason ||
                          "Live payment gateway credentials are not yet configured in production. Direct checkout cannot accept orders through an unverified payment flow."
                        : activeDeliveryShops.length > 0
                          ? "Staging/development mode without live gateway credentials: placing this order creates a Pending Payment record awaiting webhook verification (no payment is simulated)."
                          : "Staging/development mode: your stock is reserved and an official Showroom Collection Pass is issued awaiting verified payment confirmation."}
                  </p>
                </div>

                {paymentCheckoutBlocked && productData && (
                  <Link
                    href={`/product/${productData.slug || productData.id}`}
                    className="button button--light button--full"
                    style={{ marginBottom: 10, justifyContent: "center" }}
                  >
                    Request Quotation Instead <ArrowRight size={15} />
                  </Link>
                )}

                <button
                  type="submit"
                  className="button button--gold button--full"
                  disabled={!canPlaceOrder}
                  style={{
                    padding: "14px 20px",
                    fontSize: 15,
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                  }}
                >
                  {paymentCheckoutBlocked
                    ? "Checkout Unavailable Without Live Gateway"
                    : busy
                      ? "Securing Stock & Creating Order..."
                      : activeDeliveryShops.length > 0
                        ? "Confirm Order & Reserve Stock"
                        : "Confirm & Generate Collection Pass"}
                  {!busy && !paymentCheckoutBlocked && <ArrowRight size={16} />}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
