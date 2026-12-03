// =============================================================================
// AURIVON — MODULE 09: CUSTOMER ORDERS & COLLECTION PASS PANEL
// =============================================================================

"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  ShoppingBag,
  Store,
  MapPin,
  Clock,
  CheckCircle2,
  AlertCircle,
  QrCode,
  FileText,
  ShieldCheck,
  ChevronRight,
  X,
  AlertTriangle,
  RotateCcw,
  Truck,
} from "lucide-react";
import {
  listCustomerOrdersAction,
  requestOrderCancellationAction,
  openOrderDisputeAction,
} from "@/actions/orders";
import type { OrderDTO, OrderStatus } from "@/lib/orders/types";
import { formatInrAmount, niceDate } from "@/lib/catalogue/formatters";

const STATUS_CONFIG: Record<
  OrderStatus,
  { label: string; color: string; bg: string; description: string }
> = {
  pending_payment: {
    label: "Awaiting Payment",
    color: "#854d0e",
    bg: "#fef9c3",
    description: "Your order is placed. Awaiting showroom payment confirmation.",
  },
  payment_confirmed: {
    label: "Payment Confirmed",
    color: "#065f46",
    bg: "#d1fae5",
    description: "Payment confirmed. Sent to showroom for order acceptance.",
  },
  seller_accepted: {
    label: "Showroom Accepted",
    color: "#1e40af",
    bg: "#dbeafe",
    description: "Showroom has accepted your order and is allocating inventory.",
  },
  processing: {
    label: "Preparing / Crafting",
    color: "#6b21a8",
    bg: "#f3e8ff",
    description: "The piece is being prepared for in-store collection inspection.",
  },
  ready_for_collection: {
    label: "Ready for Collection",
    color: "#065f46",
    bg: "#a7f3d0",
    description: "Piece is ready at the showroom counter! Present your Collection Pass to inspect and collect.",
  },
  ready_for_dispatch: {
    label: "Ready for Dispatch",
    color: "#0369a1",
    bg: "#e0f2fe",
    description: "Your order is packed securely in a tamper-evident box, awaiting courier dispatch.",
  },
  dispatched: {
    label: "Dispatched",
    color: "#0284c7",
    bg: "#e0f2fe",
    description: "Your package has been handed over to the courier partner.",
  },
  in_transit: {
    label: "In Transit",
    color: "#2563eb",
    bg: "#dbeafe",
    description: "Package is traveling securely through verified logistics vaults.",
  },
  out_for_delivery: {
    label: "Out for Delivery",
    color: "#0d9488",
    bg: "#ccfbf1",
    description: "Delivery executive is en route to your address. Keep your delivery OTP handy.",
  },
  delivery_attempt_failed: {
    label: "Delivery Attempt Failed",
    color: "#b45309",
    bg: "#fef3c7",
    description: "Delivery attempt was unsuccessful. A re-attempt will be scheduled.",
  },
  delivered: {
    label: "Delivered",
    color: "#15803d",
    bg: "#dcfce7",
    description: "Package has been successfully delivered and verified with OTP.",
  },
  return_initiated: {
    label: "Return Initiated",
    color: "#b91c1c",
    bg: "#fee2e2",
    description: "A return has been initiated for this package.",
  },
  returned_to_origin: {
    label: "Returned to Showroom",
    color: "#4b5563",
    bg: "#f3f4f6",
    description: "Package was returned to the showroom vault.",
  },
  completed: {
    label: "Fulfilled & Completed",
    color: "#374151",
    bg: "#f3f4f6",
    description: "Order handover and verification completed successfully.",
  },
  cancelled: {
    label: "Cancelled",
    color: "#991b1b",
    bg: "#fee2e2",
    description: "This order has been cancelled.",
  },
  payment_failed: {
    label: "Payment Failed",
    color: "#991b1b",
    bg: "#fee2e2",
    description: "Payment transaction was not completed.",
  },
};

export function CustomerOrdersPanel() {
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<OrderDTO | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Cancellation modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);

  // Dispute modal
  const [disputeModalOpen, setDisputeModalOpen] = useState(false);
  const [disputeCategory, setDisputeCategory] = useState<any>("product_condition");
  const [disputeDetails, setDisputeDetails] = useState("");
  const [disputeBusy, setDisputeBusy] = useState(false);

  const loadOrders = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await listCustomerOrdersAction();
      if (res.success) {
        setOrders(res.data);
      } else {
        setErrorMsg(res.error.message);
      }
    } catch {
      setErrorMsg("Failed to load your orders.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, []);

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || !cancelReason.trim()) return;
    setCancelBusy(true);
    setErrorMsg(null);
    try {
      const res = await requestOrderCancellationAction({
        orderId: selectedOrder.id,
        reasonCategory: "customer_changed_mind",
        reasonDetails: cancelReason.trim(),
      });
      if (res.success) {
        setSuccessMsg(res.data.message);
        setCancelModalOpen(false);
        setCancelReason("");
        setSelectedOrder(null);
        await loadOrders();
      } else {
        setErrorMsg(res.error.message);
      }
    } catch {
      setErrorMsg("Failed to process cancellation request.");
    } finally {
      setCancelBusy(false);
    }
  };

  const handleDisputeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || !disputeDetails.trim()) return;
    setDisputeBusy(true);
    setErrorMsg(null);
    try {
      const res = await openOrderDisputeAction({
        orderId: selectedOrder.id,
        disputeCategory,
        claimDetails: disputeDetails.trim(),
        evidenceUrls: [],
      });
      if (res.success) {
        setSuccessMsg("Dispute report submitted for administrative review.");
        setDisputeModalOpen(false);
        setDisputeDetails("");
        await loadOrders();
      } else {
        setErrorMsg(res.error.message);
      }
    } catch {
      setErrorMsg("Failed to submit dispute.");
    } finally {
      setDisputeBusy(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: "40px 0", textAlign: "center" }}>
        <div style={{ color: "var(--muted)", fontSize: 14 }}>Loading your orders...</div>
      </div>
    );
  }

  return (
    <div className="customer-orders-panel">
      {successMsg && (
        <div
          style={{
            padding: "12px 16px",
            background: "#ecfdf5",
            border: "1px solid #10b981",
            borderRadius: "var(--radius)",
            color: "#065f46",
            fontSize: 13,
            marginBottom: 20,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span>{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#065f46" }}
          >
            &times;
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          style={{
            padding: "12px 16px",
            background: "#fef2f2",
            border: "1px solid #ef4444",
            borderRadius: "var(--radius)",
            color: "#991b1b",
            fontSize: 13,
            marginBottom: 20,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#991b1b" }}
          >
            &times;
          </button>
        </div>
      )}

      {orders.length === 0 ? (
        <div
          style={{
            padding: "60px 20px",
            textAlign: "center",
            background: "#FAF8F5",
            border: "1px dashed var(--line)",
            borderRadius: "var(--radius-lg)",
          }}
        >
          <ShoppingBag size={44} style={{ color: "var(--gold)", margin: "0 auto 16px" }} />
          <h3 style={{ fontFamily: "var(--font-serif)", fontSize: 20, marginBottom: 8 }}>
            No Orders Placed Yet
          </h3>
          <p style={{ color: "var(--muted)", fontSize: 14, maxWidth: 440, margin: "0 auto 24px" }}>
            When you accept a showroom quotation or book a jewellery piece for in-store collection,
            your verified Collection Pass will appear here.
          </p>
          <Link href="/search" className="button button--gold">
            Explore Verified Jewellery
          </Link>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          {orders.map((ord) => {
            const statusMeta = STATUS_CONFIG[ord.status] || {
              label: ord.status,
              color: "#374151",
              bg: "#f3f4f6",
              description: "",
            };

            return (
              <div
                key={ord.id}
                style={{
                  background: "#fff",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                  padding: 20,
                  display: "flex",
                  flexDirection: "column",
                  gap: 16,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    flexWrap: "wrap",
                    gap: 12,
                    borderBottom: "1px solid var(--line)",
                    paddingBottom: 12,
                  }}
                >
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                      <span style={{ fontWeight: 700, fontSize: 15, letterSpacing: "0.02em" }}>
                        {ord.orderNumber}
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: 4,
                          background: statusMeta.bg,
                          color: statusMeta.color,
                          textTransform: "uppercase",
                          letterSpacing: "0.04em",
                        }}
                      >
                        {statusMeta.label}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>
                      Placed on {niceDate(ord.createdAt)} &bull; Showroom:{" "}
                      <strong style={{ color: "var(--ink)" }}>{ord.shopName}</strong>
                    </div>
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <div
                      style={{
                        fontSize: 16,
                        fontWeight: 700,
                        color: "var(--burgundy)",
                        fontFamily: "var(--font-serif)",
                      }}
                    >
                      {formatInrAmount(ord.totalAmount)}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>
                      {ord.paymentStatus === "paid" ? "Payment Received" : "Payment Pending"}
                    </div>
                  </div>
                </div>

                {/* Fulfilment Highlight: Home Delivery vs Showroom Collection Pass */}
                {ord.fulfilmentType === "home_delivery" ? (
                  <div
                    style={{
                      background: "rgba(3, 105, 161, 0.05)",
                      border: "1px solid rgba(3, 105, 161, 0.25)",
                      borderRadius: "var(--radius)",
                      padding: "12px 16px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 12,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <Truck size={24} style={{ color: "#0369a1" }} />
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: "#0369a1", textTransform: "uppercase" }}>
                          Home Delivery Order
                        </div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--ink)" }}>
                          {ord.deliveryDetails
                            ? `${ord.deliveryDetails.recipientName} · ${ord.deliveryDetails.city} (${ord.deliveryDetails.postalCode})`
                            : "Insured Home Delivery"}
                        </div>
                        {ord.shipments && ord.shipments[0] && (
                          <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
                            Shipment #{ord.shipments[0].shipmentNumber} &bull;{" "}
                            {ord.shipments[0].awbNumber ? `AWB ${ord.shipments[0].awbNumber}` : "Awaiting Dispatch"}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ fontSize: 12, color: "var(--muted)" }}>
                      Shipping:{" "}
                      <strong>
                        {ord.shippingAmount === 0 ? "Free" : formatInrAmount(ord.shippingAmount)}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      background: "rgba(179, 135, 56, 0.06)",
                      border: "1px solid rgba(179, 135, 56, 0.3)",
                      borderRadius: "var(--radius)",
                      padding: "12px 16px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 12,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <QrCode size={28} style={{ color: "var(--gold-dark)" }} />
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: "var(--gold-dark)", textTransform: "uppercase" }}>
                          In-Store Collection Pass
                        </div>
                        <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: "0.08em", color: "var(--ink)" }}>
                          {ord.collectionPassCode}
                        </div>
                      </div>
                    </div>

                    <div style={{ fontSize: 12, color: "var(--muted)" }}>
                      <MapPin size={13} style={{ display: "inline", verticalAlign: "middle", marginRight: 4 }} />
                      {ord.branchName ? `${ord.branchName} (${ord.branchAddress || "Flagship Counter"})` : "Showroom Flagship Desk"}
                    </div>
                  </div>
                )}

                {/* Items preview */}
                <div style={{ display: "grid", gap: 8 }}>
                  {ord.items.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 13,
                        color: "var(--ink)",
                      }}
                    >
                      <span>
                        {item.quantity}x {item.productName}
                        {item.purityCode && ` (${item.purityCode})`}
                      </span>
                      <span style={{ fontWeight: 600 }}>{formatInrAmount(item.totalPrice)}</span>
                    </div>
                  ))}
                </div>

                {/* Actions bar */}
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 4 }}>
                    <button
                    type="button"
                    className="button button--quiet"
                    style={{ fontSize: 12, padding: "6px 12px" }}
                    onClick={() => setSelectedOrder(ord)}
                  >
                    {ord.fulfilmentType === "home_delivery"
                      ? "View Order & Tracking"
                      : "View Order Dossier & Pass"}
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ORDER DOSSIER MODAL */}
      {selectedOrder && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: 20,
          }}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: "var(--radius-lg)",
              maxWidth: 640,
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
              padding: 24,
              boxShadow: "var(--shadow-lg)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                borderBottom: "1px solid var(--line)",
                paddingBottom: 16,
                marginBottom: 20,
              }}
            >
              <div>
                <h3 style={{ fontFamily: "var(--font-serif)", fontSize: 20, margin: 0 }}>
                  Order {selectedOrder.orderNumber}
                </h3>
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                  Showroom: <strong>{selectedOrder.shopName}</strong> &bull; {niceDate(selectedOrder.createdAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--muted)" }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Fulfilment Certificate / Delivery Tracking Card */}
            {selectedOrder.fulfilmentType === "home_delivery" ? (
              <div
                style={{
                  background: "#f8fafc",
                  border: "1px solid #cbd5e1",
                  borderRadius: "var(--radius)",
                  padding: 18,
                  marginBottom: 24,
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: "#0369a1", textTransform: "uppercase", marginBottom: 8 }}>
                  Home Delivery &amp; Tracking
                </div>
                {selectedOrder.deliveryDetails && (
                  <div style={{ fontSize: 13, marginBottom: 12, lineHeight: 1.5 }}>
                    <strong>{selectedOrder.deliveryDetails.recipientName}</strong> &bull;{" "}
                    {selectedOrder.deliveryDetails.phone}
                    <div>
                      {selectedOrder.deliveryDetails.addressLine1}
                      {selectedOrder.deliveryDetails.addressLine2
                        ? `, ${selectedOrder.deliveryDetails.addressLine2}`
                        : ""}
                      , {selectedOrder.deliveryDetails.city}, {selectedOrder.deliveryDetails.state} —{" "}
                      <strong>{selectedOrder.deliveryDetails.postalCode}</strong>
                    </div>
                  </div>
                )}

                {selectedOrder.shipments && selectedOrder.shipments.length > 0 ? (
                  selectedOrder.shipments.map((shp: any) => (
                    <div
                      key={shp.id}
                      style={{
                        background: "#fff",
                        border: "1px solid var(--line)",
                        borderRadius: 6,
                        padding: 12,
                        fontSize: 12.5,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
                        <span>Shipment {shp.shipmentNumber}</span>
                        <span style={{ textTransform: "uppercase", color: "#0369a1" }}>
                          {String(shp.status).replace(/_/g, " ")}
                        </span>
                      </div>
                      {shp.awbNumber && (
                        <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
                          Courier: {shp.courierProvider} &bull; AWB: <code>{shp.awbNumber}</code>
                        </div>
                      )}
                      {shp.deliveryPasscode && (
                        <div style={{ marginTop: 8, padding: 8, background: "#ccfbf1", borderRadius: 4, fontWeight: 700, color: "#0f766e" }}>
                          Delivery Handover OTP: <code>{shp.deliveryPasscode}</code>
                        </div>
                      )}
                      {Array.isArray(shp.events) && shp.events.length > 0 && (
                        <ul style={{ margin: "10px 0 0", paddingLeft: 18, fontSize: 11.5, color: "var(--muted)" }}>
                          {shp.events.map((ev: any) => (
                            <li key={ev.id} style={{ marginBottom: 4 }}>
                              <strong>{String(ev.eventStatus).replace(/_/g, " ")}</strong> — {ev.description}
                              {ev.location ? ` (${ev.location})` : ""}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))
                ) : (
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>
                    Awaiting shipment dispatch from showroom.
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{
                  background: "linear-gradient(135deg, #FAF8F5 0%, #F5F0E6 100%)",
                  border: "2px dashed var(--gold)",
                  borderRadius: "var(--radius)",
                  padding: 20,
                  textAlign: "center",
                  marginBottom: 24,
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: "var(--gold-dark)", letterSpacing: "0.06em", textTransform: "uppercase" }}>
                  Official Showroom Verification Pass
                </div>
                <div
                  style={{
                    fontSize: 26,
                    fontWeight: 800,
                    letterSpacing: "0.1em",
                    color: "var(--burgundy)",
                    margin: "8px 0",
                    fontFamily: "monospace",
                  }}
                >
                  {selectedOrder.collectionPassCode}
                </div>
                <p style={{ fontSize: 12, color: "var(--muted)", maxWidth: 440, margin: "0 auto" }}>
                  Present this code to the authorized counter staff at{" "}
                  <strong>{selectedOrder.branchName || "Designated Showroom Counter"}</strong> to inspect purity,
                  verify hallmark specifications, and take physical delivery.
                </p>
                {selectedOrder.branchAddress && (
                  <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 8 }}>
                    <MapPin size={12} style={{ display: "inline", verticalAlign: "middle", marginRight: 4 }} />
                    {selectedOrder.branchAddress}
                  </div>
                )}
              </div>
            )}

            {/* Items & Breakdown */}
            <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 12, textTransform: "uppercase", letterSpacing: "0.04em" }}>
              Jewellery Items
            </h4>
            <div style={{ display: "grid", gap: 12, marginBottom: 20 }}>
              {selectedOrder.items.map((item) => (
                <div
                  key={item.id}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: 12,
                    fontSize: 13,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}>
                    <span>{item.productName}</span>
                    <span style={{ color: "var(--burgundy)" }}>{formatInrAmount(item.totalPrice)}</span>
                  </div>
                  <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                    Qty: {item.quantity}
                    {item.purityCode ? ` • Purity: ${item.purityCode}` : ""}
                    {item.metalType ? ` • Material: ${item.metalType}` : ""}
                    {item.netWeightGrams && ` • Net Wt: ${item.netWeightGrams}g`}
                  </div>
                </div>
              ))}
            </div>

            {/* Price Summary */}
            <div
              style={{
                background: "#FAF8F5",
                borderRadius: "var(--radius)",
                padding: 16,
                fontSize: 13,
                display: "grid",
                gap: 8,
                marginBottom: 24,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", color: "var(--muted)" }}>
                <span>Subtotal</span>
                <span>{formatInrAmount(selectedOrder.subtotalAmount)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", color: "var(--muted)" }}>
                <span>Shipping Charge</span>
                <span>
                  {selectedOrder.shippingAmount === 0
                    ? "₹0"
                    : formatInrAmount(selectedOrder.shippingAmount)}
                </span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", color: "var(--muted)" }}>
                <span>Tax &amp; Showroom Duty</span>
                <span>{formatInrAmount(selectedOrder.taxAmount)}</span>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontWeight: 700,
                  fontSize: 16,
                  borderTop: "1px solid var(--line)",
                  paddingTop: 8,
                  color: "var(--ink)",
                }}
              >
                <span>Total Amount</span>
                <span style={{ color: "var(--burgundy)" }}>{formatInrAmount(selectedOrder.totalAmount)}</span>
              </div>
            </div>

            {/* Modals & Triggers */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                borderTop: "1px solid var(--line)",
                paddingTop: 16,
                flexWrap: "wrap",
                gap: 12,
              }}
            >
              <div style={{ display: "flex", gap: 10 }}>
                {selectedOrder.status !== "completed" && selectedOrder.status !== "cancelled" && (
                  <button
                    type="button"
                    className="button button--quiet"
                    style={{ fontSize: 12, color: "#991b1b" }}
                    onClick={() => setCancelModalOpen(true)}
                  >
                    <RotateCcw size={13} style={{ marginRight: 4 }} />
                    Request Cancellation
                  </button>
                )}
                <button
                  type="button"
                  className="button button--quiet"
                  style={{ fontSize: 12 }}
                  onClick={() => setDisputeModalOpen(true)}
                >
                  <AlertTriangle size={13} style={{ marginRight: 4 }} />
                  Report Issue / Dispute
                </button>
              </div>

              <button
                type="button"
                className="button button--light"
                onClick={() => setSelectedOrder(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CANCELLATION REQUEST MODAL */}
      {cancelModalOpen && selectedOrder && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1100,
            padding: 20,
          }}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: "var(--radius-lg)",
              maxWidth: 480,
              width: "100%",
              padding: 24,
            }}
          >
            <h3 style={{ fontFamily: "var(--font-serif)", fontSize: 18, marginBottom: 12 }}>
              Cancel Order {selectedOrder.orderNumber}
            </h3>
            <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 16 }}>
              {selectedOrder.status === "pending_payment"
                ? "This order has not been paid yet. Cancelling will immediately release the reserved stock."
                : "This order is confirmed. A cancellation request will be submitted to showroom staff and platform governance."}
            </p>
            <form onSubmit={handleCancelSubmit}>
              <textarea
                required
                rows={3}
                placeholder="Please state your reason for cancellation..."
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                style={{
                  width: "100%",
                  padding: 10,
                  fontSize: 13,
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                  marginBottom: 16,
                  fontFamily: "inherit",
                }}
              />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button
                  type="button"
                  className="button button--light"
                  disabled={cancelBusy}
                  onClick={() => setCancelModalOpen(false)}
                >
                  Back
                </button>
                <button
                  type="submit"
                  className="button"
                  style={{ background: "#991b1b", color: "#fff" }}
                  disabled={cancelBusy || cancelReason.trim().length < 5}
                >
                  {cancelBusy ? "Processing..." : "Confirm Cancellation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DISPUTE MODAL */}
      {disputeModalOpen && selectedOrder && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1100,
            padding: 20,
          }}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: "var(--radius-lg)",
              maxWidth: 520,
              width: "100%",
              padding: 24,
            }}
          >
            <h3 style={{ fontFamily: "var(--font-serif)", fontSize: 18, marginBottom: 12 }}>
              Open Dispute for Order {selectedOrder.orderNumber}
            </h3>
            <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 16 }}>
              Platform governance will investigate your report alongside showroom management.
            </p>
            <form onSubmit={handleDisputeSubmit}>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Category
              </label>
              <select
                value={disputeCategory}
                onChange={(e) => setDisputeCategory(e.target.value as any)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  fontSize: 13,
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                  marginBottom: 16,
                }}
              >
                <option value="product_condition">Product Condition / Damage</option>
                <option value="purity_mismatch">Purity / Karatage Mismatch</option>
                <option value="pricing_conflict">Pricing / Making Charge Conflict</option>
                <option value="collection_issue">Counter Collection Issue</option>
                <option value="other">Other Inquiry</option>
              </select>

              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Claim Details
              </label>
              <textarea
                required
                rows={4}
                placeholder="Explain the issue in detail..."
                value={disputeDetails}
                onChange={(e) => setDisputeDetails(e.target.value)}
                style={{
                  width: "100%",
                  padding: 10,
                  fontSize: 13,
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                  marginBottom: 16,
                  fontFamily: "inherit",
                }}
              />

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button
                  type="button"
                  className="button button--light"
                  disabled={disputeBusy}
                  onClick={() => setDisputeModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button button--gold"
                  disabled={disputeBusy || disputeDetails.trim().length < 10}
                >
                  {disputeBusy ? "Submitting..." : "Submit Dispute Report"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

