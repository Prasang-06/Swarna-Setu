// =============================================================================
// AURIVON — MODULE 09: SELLER ORDERS & FULFILMENT WORKSPACE PANEL
// =============================================================================

"use client";

import { useState, useEffect } from "react";
import {
  ShoppingBag,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  User,
  QrCode,
  AlertTriangle,
  RotateCcw,
  X,
  ChevronRight,
  ShieldCheck,
  Truck,
  Settings,
} from "lucide-react";
import {
  listSellerOrdersAction,
  updateSellerOrderStatusAction,
  completeOrderCollectionAction,
} from "@/actions/orders";
import {
  getShopDeliverySettingsAction,
  updateShopDeliverySettingsAction,
  createShipmentAction,
  dispatchShipmentAction,
  verifyDeliveryPasscodeAction,
  listThirdPartyPartnerStatusesAction,
} from "@/actions/fulfilment";
import type { OrderDTO, OrderStatus } from "@/lib/orders/types";
import type {
  DeliveryRateType,
  ThirdPartyPartnerStatusDTO,
} from "@/lib/fulfilment/types";
import { formatInrAmount, niceDate } from "@/lib/catalogue/formatters";

interface SellerOrdersPanelProps {
  shopId: string;
}

const STATUS_FILTERS: Array<{ id: string; label: string }> = [
  { id: "all", label: "All Orders" },
  { id: "pending_payment", label: "Pending Payment" },
  { id: "payment_confirmed", label: "Payment Confirmed" },
  { id: "seller_accepted", label: "Accepted" },
  { id: "processing", label: "In Processing" },
  { id: "ready_for_collection", label: "Ready for Collection" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
];

export function SellerOrdersPanel({ shopId }: SellerOrdersPanelProps) {
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [orderTypeFilter, setOrderTypeFilter] = useState<"all" | "direct_buy" | "collect" | "deliver" | "quotation">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<OrderDTO | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Handover completion modal
  const [handoverModalOpen, setHandoverModalOpen] = useState(false);
  const [handoverPassCode, setHandoverPassCode] = useState("");
  const [handoverNotes, setHandoverNotes] = useState("");
  const [handoverBusy, setHandoverBusy] = useState(false);

  // Cancellation modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);

  // Showroom Delivery Settings panel
  const [deliveryConfigOpen, setDeliveryConfigOpen] = useState(false);
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [partnerStatuses, setPartnerStatuses] = useState<ThirdPartyPartnerStatusDTO[]>([]);
  const [deliverySettings, setDeliverySettings] = useState<{
    isEnabled: boolean;
    rateType: DeliveryRateType;
    baseCharge: string;
    freeShippingThreshold: string;
    pincodesText: string;
    allowAllPincodes: boolean;
    handlingDays: string;
    courierPartner: string;
    city: string;
    originPincode: string;
    sameDayEnabled: boolean;
    sameDayCutoffTime: string;
    sameDayFee: string;
    sameDayFreeThreshold: string;
    sameDayPrepMinutes: string;
    maxDeliveryDistanceKm: string;
    sameDayPincodesText: string;
    deliverySuspended: boolean;
    suspensionReason: string;
  }>({
    isEnabled: false,
    rateType: "unconfigured",
    baseCharge: "",
    freeShippingThreshold: "",
    pincodesText: "",
    allowAllPincodes: false,
    handlingDays: "2",
    courierPartner: "manual_dispatch",
    city: "Nagpur",
    originPincode: "",
    sameDayEnabled: false,
    sameDayCutoffTime: "16:00",
    sameDayFee: "",
    sameDayFreeThreshold: "",
    sameDayPrepMinutes: "90",
    maxDeliveryDistanceKm: "12",
    sameDayPincodesText: "",
    deliverySuspended: false,
    suspensionReason: "",
  });

  // Home delivery shipment dispatch / OTP verification
  const [awbInput, setAwbInput] = useState("");
  const [deliveryOtpInput, setDeliveryOtpInput] = useState("");
  const [shipmentBusy, setShipmentBusy] = useState(false);

  const loadOrders = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await listSellerOrdersAction(shopId, {
        status: statusFilter,
        search: searchQuery,
      });
      if (res.success) {
        setOrders(res.data);
      } else {
        setErrorMsg(res.error.message);
      }
    } catch {
      setErrorMsg("Failed to load showroom orders.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, [shopId, statusFilter]);

  useEffect(() => {
    let active = true;
    Promise.all([
      getShopDeliverySettingsAction(shopId),
      listThirdPartyPartnerStatusesAction(),
    ])
      .then(([res, partnersRes]) => {
        if (!active) return;
        if (partnersRes.success) {
          setPartnerStatuses(partnersRes.data);
        }
        if (!res.success || !res.data) return;
        const d = res.data;
        setDeliverySettings({
          isEnabled: d.isEnabled,
          rateType: d.rateType,
          baseCharge: d.baseCharge !== null ? String(d.baseCharge) : "",
          freeShippingThreshold:
            d.freeShippingThreshold !== null ? String(d.freeShippingThreshold) : "",
          pincodesText: d.serviceablePincodes.join(", "),
          allowAllPincodes: d.allowAllPincodes,
          handlingDays: String(d.handlingDays ?? 2),
          courierPartner: d.courierPartner || "manual_dispatch",
          city: d.city || "Nagpur",
          originPincode: d.originPincode || "",
          sameDayEnabled: Boolean(d.sameDayEnabled),
          sameDayCutoffTime: d.sameDayCutoffTime || "16:00",
          sameDayFee: d.sameDayFee !== null ? String(d.sameDayFee) : "",
          sameDayFreeThreshold:
            d.sameDayFreeThreshold !== null ? String(d.sameDayFreeThreshold) : "",
          sameDayPrepMinutes: String(d.sameDayPrepMinutes ?? 90),
          maxDeliveryDistanceKm:
            d.maxDeliveryDistanceKm !== null ? String(d.maxDeliveryDistanceKm) : "",
          sameDayPincodesText: (d.sameDayPincodes || []).join(", "),
          deliverySuspended: Boolean(d.deliverySuspended),
          suspensionReason: d.suspensionReason || "",
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [shopId]);

  const handleSaveDeliverySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeliveryBusy(true);
    setErrorMsg(null);
    try {
      const pincodes = deliverySettings.pincodesText
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^\d{6}$/.test(s));
      const sameDayPincodes = deliverySettings.sameDayPincodesText
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^\d{6}$/.test(s));
      const res = await updateShopDeliverySettingsAction({
        shopId,
        isEnabled: deliverySettings.isEnabled,
        rateType: deliverySettings.rateType,
        baseCharge:
          deliverySettings.baseCharge.trim() !== ""
            ? Number(deliverySettings.baseCharge)
            : null,
        freeShippingThreshold:
          deliverySettings.freeShippingThreshold.trim() !== ""
            ? Number(deliverySettings.freeShippingThreshold)
            : null,
        serviceablePincodes: pincodes,
        allowAllPincodes: deliverySettings.allowAllPincodes,
        handlingDays: Math.max(1, parseInt(deliverySettings.handlingDays, 10) || 2),
        courierPartner: deliverySettings.courierPartner || "manual_dispatch",
        city: deliverySettings.city.trim() || "Nagpur",
        originPincode: deliverySettings.originPincode.trim() || null,
        sameDayEnabled: deliverySettings.sameDayEnabled,
        sameDayCutoffTime: deliverySettings.sameDayCutoffTime.trim() || "16:00",
        sameDayFee:
          deliverySettings.sameDayFee.trim() !== ""
            ? Number(deliverySettings.sameDayFee)
            : null,
        sameDayFreeThreshold:
          deliverySettings.sameDayFreeThreshold.trim() !== ""
            ? Number(deliverySettings.sameDayFreeThreshold)
            : null,
        sameDayPrepMinutes: Math.max(0, parseInt(deliverySettings.sameDayPrepMinutes, 10) || 90),
        maxDeliveryDistanceKm:
          deliverySettings.maxDeliveryDistanceKm.trim() !== ""
            ? Number(deliverySettings.maxDeliveryDistanceKm)
            : null,
        sameDayPincodes,
        deliverySuspended: deliverySettings.deliverySuspended,
        suspensionReason: deliverySettings.suspensionReason.trim() || null,
      });
      if (res.success) {
        setSuccessMsg("Showroom hyperlocal & home delivery settings saved.");
        setDeliveryConfigOpen(false);
      } else {
        setErrorMsg(res.error.message);
      }
    } catch {
      setErrorMsg("Could not save delivery settings.");
    } finally {
      setDeliveryBusy(false);
    }
  };

  const handleCreateShipment = async () => {
    if (!selectedOrder) return;
    setShipmentBusy(true);
    setErrorMsg(null);
    try {
      const res = await createShipmentAction({
        orderId: selectedOrder.id,
        shopId,
        courierProvider: "manual_dispatch",
      });
      if (res.success) {
        setSuccessMsg(`Shipment ${res.data.shipmentNumber} manifested.`);
        await loadOrders();
        setSelectedOrder(null);
      } else {
        setErrorMsg(res.error.message);
      }
    } catch {
      setErrorMsg("Failed to create shipment.");
    } finally {
      setShipmentBusy(false);
    }
  };

  const handleDispatchShipment = async (shipmentId: string) => {
    if (!awbInput.trim()) return;
    setShipmentBusy(true);
    setErrorMsg(null);
    try {
      const res = await dispatchShipmentAction({
        shipmentId,
        shopId,
        awbNumber: awbInput.trim(),
        courierProvider: "manual_dispatch",
      });
      if (res.success) {
        setSuccessMsg(`Shipment dispatched with AWB ${res.data.awbNumber}.`);
        setAwbInput("");
        await loadOrders();
        setSelectedOrder(null);
      } else {
        setErrorMsg(res.error.message);
      }
    } catch {
      setErrorMsg("Failed to record dispatch.");
    } finally {
      setShipmentBusy(false);
    }
  };

  const handleVerifyDeliveryOtp = async (shipmentId: string) => {
    if (!selectedOrder || !deliveryOtpInput.trim()) return;
    setShipmentBusy(true);
    setErrorMsg(null);
    try {
      const res = await verifyDeliveryPasscodeAction({
        orderId: selectedOrder.id,
        shipmentId,
        passcode: deliveryOtpInput.trim(),
      });
      if (res.success) {
        setSuccessMsg("Delivery OTP verified and order marked delivered.");
        setDeliveryOtpInput("");
        await loadOrders();
        setSelectedOrder(null);
      } else {
        setErrorMsg(res.error.message);
      }
    } catch {
      setErrorMsg("Failed to verify delivery passcode.");
    } finally {
      setShipmentBusy(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadOrders();
  };

  const handleStatusTransition = async (toStatus: OrderStatus, reason?: string) => {
    if (!selectedOrder) return;
    setErrorMsg(null);
    try {
      const res = await updateSellerOrderStatusAction(shopId, {
        orderId: selectedOrder.id,
        toStatus,
        reason: reason || undefined,
        expectedVersion: selectedOrder.version,
      });

      if (res.success) {
        setSuccessMsg(`Order updated to '${toStatus}'.`);
        setSelectedOrder(res.data);
        await loadOrders();
      } else {
        setErrorMsg(res.error.message);
      }
    } catch {
      setErrorMsg("Failed to update order status.");
    }
  };

  const handleHandoverComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || !handoverPassCode.trim()) return;
    setHandoverBusy(true);
    setErrorMsg(null);
    try {
      const res = await completeOrderCollectionAction(shopId, {
        orderId: selectedOrder.id,
        collectionPassCode: handoverPassCode.trim(),
        notes: handoverNotes.trim() || undefined,
      });

      if (res.success) {
        setSuccessMsg("Showroom handover verified and recorded! Stock deducted permanently.");
        setHandoverModalOpen(false);
        setHandoverPassCode("");
        setHandoverNotes("");
        setSelectedOrder(res.data);
        await loadOrders();
      } else {
        setErrorMsg(res.error.message);
      }
    } catch {
      setErrorMsg("Failed to complete showroom collection.");
    } finally {
      setHandoverBusy(false);
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || !cancelReason.trim()) return;
    setCancelBusy(true);
    setErrorMsg(null);
    try {
      await handleStatusTransition("cancelled", cancelReason.trim());
      setCancelModalOpen(false);
      setCancelReason("");
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div className="seller-orders-panel" style={{ padding: 24 }}>
      <div
        style={{
          marginBottom: 24,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h2 style={{ fontFamily: "var(--font-serif)", fontSize: 24, margin: "0 0 4px" }}>
            Showroom Orders &amp; Fulfilment
          </h2>
          <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>
            Manage showroom collection passes, home delivery dispatches, and shipping configuration.
          </p>
        </div>
        <button
          type="button"
          className="button button--light button--sm"
          onClick={() => setDeliveryConfigOpen((v) => !v)}
        >
          <Settings size={14} />{" "}
          {deliveryConfigOpen ? "Hide Delivery Settings" : "Configure Home Delivery"}
        </button>
      </div>

      {deliveryConfigOpen && (
        <form
          onSubmit={handleSaveDeliverySettings}
          style={{
            background: "#fff",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius)",
            padding: 18,
            marginBottom: 20,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <strong style={{ fontSize: 14, display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Truck size={15} color="var(--gold-dark)" /> Showroom Home Delivery Settings (Module 09B)
            </strong>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={deliverySettings.isEnabled}
                onChange={(e) =>
                  setDeliverySettings({ ...deliverySettings, isEnabled: e.target.checked })
                }
              />
              Enable Home Delivery for Eligible Products
            </label>
          </div>
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="sd-rate-type">Shipping Rate Rule</label>
              <select
                id="sd-rate-type"
                value={deliverySettings.rateType}
                onChange={(e) =>
                  setDeliverySettings({
                    ...deliverySettings,
                    rateType: e.target.value as DeliveryRateType,
                  })
                }
              >
                <option value="unconfigured">Unconfigured</option>
                <option value="free">Free Shipping (₹0)</option>
                <option value="flat_rate">Flat Rate Shipping (₹)</option>
                <option value="pending_quotation">Pending Quotation</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="sd-base-charge">Flat Shipping Charge (₹)</label>
              <input
                id="sd-base-charge"
                type="number"
                min="0"
                step="1"
                placeholder="e.g. 150"
                value={deliverySettings.baseCharge}
                onChange={(e) =>
                  setDeliverySettings({ ...deliverySettings, baseCharge: e.target.value })
                }
              />
            </div>
            <div className="form-field">
              <label htmlFor="sd-free-thresh">Free Shipping Above Order Total (₹, Optional)</label>
              <input
                id="sd-free-thresh"
                type="number"
                min="0"
                step="1"
                placeholder="e.g. 2000"
                value={deliverySettings.freeShippingThreshold}
                onChange={(e) =>
                  setDeliverySettings({
                    ...deliverySettings,
                    freeShippingThreshold: e.target.value,
                  })
                }
              />
            </div>
            <div className="form-field">
              <label htmlFor="sd-handling">Handling Days</label>
              <input
                id="sd-handling"
                type="number"
                min="0"
                max="30"
                value={deliverySettings.handlingDays}
                onChange={(e) =>
                  setDeliverySettings({ ...deliverySettings, handlingDays: e.target.value })
                }
              />
            </div>
            <div className="form-field">
              <label htmlFor="sd-city">Primary Hyperlocal City</label>
              <input
                id="sd-city"
                value={deliverySettings.city}
                onChange={(e) =>
                  setDeliverySettings({ ...deliverySettings, city: e.target.value })
                }
                placeholder="Nagpur"
              />
            </div>
            <div className="form-field">
              <label htmlFor="sd-origin-pin">Showroom Dispatch PIN Code</label>
              <input
                id="sd-origin-pin"
                maxLength={6}
                placeholder="e.g. 440001"
                value={deliverySettings.originPincode}
                onChange={(e) =>
                  setDeliverySettings({ ...deliverySettings, originPincode: e.target.value })
                }
              />
            </div>
            <div className="form-field">
              <label htmlFor="sd-partner">Preferred Delivery / Courier Partner</label>
              <select
                id="sd-partner"
                value={deliverySettings.courierPartner}
                onChange={(e) =>
                  setDeliverySettings({ ...deliverySettings, courierPartner: e.target.value })
                }
              >
                {partnerStatuses.length > 0 ? (
                  partnerStatuses.map((p) => (
                    <option key={p.providerId} value={p.providerId}>
                      {p.displayName} {p.isConfigured ? "(Ready)" : "(Credentials Required)"}
                    </option>
                  ))
                ) : (
                  <option value="manual_dispatch">Showroom Managed / Local Rider Dispatch</option>
                )}
              </select>
            </div>
            <div className="form-field form-field--full" style={{ paddingTop: 6, borderTop: "1px solid var(--line)" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={deliverySettings.sameDayEnabled}
                  onChange={(e) =>
                    setDeliverySettings({
                      ...deliverySettings,
                      sameDayEnabled: e.target.checked,
                    })
                  }
                />
                Enable Same-Day Hyperlocal Delivery (Ready-Stock Items Only)
              </label>
            </div>
            {deliverySettings.sameDayEnabled && (
              <>
                <div className="form-field">
                  <label htmlFor="sd-cutoff">Same-Day Order Cut-off Time (IST)</label>
                  <input
                    id="sd-cutoff"
                    type="time"
                    value={deliverySettings.sameDayCutoffTime}
                    onChange={(e) =>
                      setDeliverySettings({
                        ...deliverySettings,
                        sameDayCutoffTime: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="sd-prep-mins">Order Prep Time (Minutes)</label>
                  <input
                    id="sd-prep-mins"
                    type="number"
                    min="0"
                    max="1440"
                    value={deliverySettings.sameDayPrepMinutes}
                    onChange={(e) =>
                      setDeliverySettings({
                        ...deliverySettings,
                        sameDayPrepMinutes: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="sd-sameday-fee">Same-Day Delivery Fee (₹)</label>
                  <input
                    id="sd-sameday-fee"
                    type="number"
                    min="0"
                    step="1"
                    placeholder="e.g. 99"
                    value={deliverySettings.sameDayFee}
                    onChange={(e) =>
                      setDeliverySettings({ ...deliverySettings, sameDayFee: e.target.value })
                    }
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="sd-max-km">Max Same-Day Distance (km)</label>
                  <input
                    id="sd-max-km"
                    type="number"
                    min="1"
                    max="100"
                    step="0.5"
                    placeholder="e.g. 12"
                    value={deliverySettings.maxDeliveryDistanceKm}
                    onChange={(e) =>
                      setDeliverySettings({
                        ...deliverySettings,
                        maxDeliveryDistanceKm: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="form-field form-field--full">
                  <label htmlFor="sd-sameday-pins">
                    Same-Day Serviceable PIN Codes (comma-separated, e.g. Nagpur zone PINs)
                  </label>
                  <input
                    id="sd-sameday-pins"
                    placeholder="e.g. 440001, 440010, 440012, 440020"
                    value={deliverySettings.sameDayPincodesText}
                    onChange={(e) =>
                      setDeliverySettings({
                        ...deliverySettings,
                        sameDayPincodesText: e.target.value,
                      })
                    }
                  />
                </div>
              </>
            )}
            <div className="form-field form-field--full">
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "var(--red)" }}>
                <input
                  type="checkbox"
                  checked={deliverySettings.deliverySuspended}
                  onChange={(e) =>
                    setDeliverySettings({
                      ...deliverySettings,
                      deliverySuspended: e.target.checked,
                    })
                  }
                />
                Temporarily Pause / Suspend Delivery Dispatch
              </label>
            </div>
            {deliverySettings.deliverySuspended && (
              <div className="form-field form-field--full">
                <label htmlFor="sd-suspend-reason">Pause Reason Shown to Buyers</label>
                <input
                  id="sd-suspend-reason"
                  value={deliverySettings.suspensionReason}
                  onChange={(e) =>
                    setDeliverySettings({
                      ...deliverySettings,
                      suspensionReason: e.target.value,
                    })
                  }
                  placeholder="e.g. Store holiday / high local festive volume"
                />
              </div>
            )}
            <div className="form-field form-field--full">
              <label htmlFor="sd-pins">Serviceable 6-Digit PIN Codes (comma-separated)</label>
              <input
                id="sd-pins"
                placeholder="e.g. 440001, 440010, 440012"
                disabled={deliverySettings.allowAllPincodes}
                value={deliverySettings.pincodesText}
                onChange={(e) =>
                  setDeliverySettings({ ...deliverySettings, pincodesText: e.target.value })
                }
              />
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, marginTop: 6 }}>
                <input
                  type="checkbox"
                  checked={deliverySettings.allowAllPincodes}
                  onChange={(e) =>
                    setDeliverySettings({
                      ...deliverySettings,
                      allowAllPincodes: e.target.checked,
                    })
                  }
                />
                Allow all Indian PIN codes
              </label>
            </div>
          </div>
          <div className="form-actions" style={{ marginTop: 12 }}>
            <button type="submit" className="button button--gold button--sm" disabled={deliveryBusy}>
              {deliveryBusy ? "Saving..." : "Save Delivery Configuration"}
            </button>
          </div>
        </form>
      )}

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

      {/* FULFILMENT & PURCHASE MODEL TABS */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {[
          { id: "all", label: "All Orders & Journeys" },
          { id: "direct_buy", label: "Direct Buy" },
          { id: "collect", label: "Shop & Collect" },
          { id: "deliver", label: "Shop & Deliver" },
          { id: "quotation", label: "Quotation Orders" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setOrderTypeFilter(t.id as typeof orderTypeFilter)}
            className={`button button--sm ${orderTypeFilter === t.id ? "button--gold" : "button--quiet"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* FILTERS & SEARCH */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 16,
          marginBottom: 20,
        }}
      >
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`catalog-tab-btn ${statusFilter === f.id ? "is-active" : ""}`}
              style={{ fontSize: 12, padding: "6px 12px" }}
            >
              {f.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSearchSubmit} style={{ display: "flex", gap: 8 }}>
          <input
            type="text"
            placeholder="Search order #, customer, phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              padding: "6px 12px",
              fontSize: 13,
              border: "1px solid var(--line)",
              borderRadius: "var(--radius)",
              width: 240,
            }}
          />
          <button type="submit" className="button button--light button--sm">
            <Search size={14} /> Search
          </button>
        </form>
      </div>

      {/* ORDERS LIST */}
      {(() => {
        const filteredOrders = orders.filter((ord) => {
          if (orderTypeFilter === "direct_buy") return !ord.quotationId;
          if (orderTypeFilter === "quotation") return Boolean(ord.quotationId);
          if (orderTypeFilter === "collect") return ord.fulfilmentType !== "home_delivery";
          if (orderTypeFilter === "deliver") return ord.fulfilmentType === "home_delivery";
          return true;
        });

        if (loading) {
          return (
            <div style={{ padding: "40px 0", textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
              Loading showroom orders...
            </div>
          );
        }
        if (filteredOrders.length === 0) {
          return (
            <div
              style={{
                padding: "48px 20px",
                textAlign: "center",
                background: "var(--paper)",
                border: "1px dashed var(--line)",
                borderRadius: "var(--radius)",
              }}
            >
              <ShoppingBag size={36} color="var(--gold)" style={{ margin: "0 auto 12px" }} />
              <h3 style={{ fontSize: 16, fontWeight: 700, margin: "0 0 6px" }}>No orders matching current filter</h3>
              <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>
                Orders placed via Direct Buy or converted from accepted quotations will appear here.
              </p>
            </div>
          );
        }

        return (
          <div style={{ background: "var(--paper)", border: "1px solid var(--line)", borderRadius: "var(--radius)", overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ background: "var(--paper-2)", borderBottom: "1px solid var(--line)", textAlign: "left" }}>
                  <th style={{ padding: "12px 16px", fontWeight: 700 }}>Order #</th>
                  <th style={{ padding: "12px 16px", fontWeight: 700 }}>Customer</th>
                  <th style={{ padding: "12px 16px", fontWeight: 700 }}>Fulfilment / Collection</th>
                  <th style={{ padding: "12px 16px", fontWeight: 700 }}>Items</th>
                  <th style={{ padding: "12px 16px", fontWeight: 700 }}>Total (INR)</th>
                  <th style={{ padding: "12px 16px", fontWeight: 700 }}>Status</th>
                  <th style={{ padding: "12px 16px", fontWeight: 700, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((ord) => (
                <tr key={ord.id} style={{ borderBottom: "1px solid var(--line)" }}>
                  <td style={{ padding: "12px 16px", fontWeight: 700 }}>
                    <div>{ord.orderNumber}</div>
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>{niceDate(ord.createdAt)}</div>
                  </td>
                  <td style={{ padding: "12px 16px" }}>
                    <div style={{ fontWeight: 600 }}>{ord.customerName}</div>
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>{ord.customerPhone}</div>
                  </td>
                  <td style={{ padding: "12px 16px", color: "var(--muted)" }}>
                    {ord.fulfilmentType === "home_delivery" ? (
                      <span>
                        <Truck size={12} style={{ display: "inline", verticalAlign: "middle", marginRight: 4, color: "#0369a1" }} />
                        Home Delivery
                      </span>
                    ) : (
                      <span>
                        <MapPin size={12} style={{ display: "inline", verticalAlign: "middle", marginRight: 4 }} />
                        {ord.branchName || "Main Counter"}
                      </span>
                    )}
                  </td>
                  <td style={{ padding: "12px 16px" }}>
                    {ord.items.map((it) => (
                      <div key={it.id}>
                        {it.quantity}x {it.productName}
                      </div>
                    ))}
                  </td>
                  <td style={{ padding: "12px 16px", fontWeight: 700, color: "var(--burgundy)" }}>
                    {formatInrAmount(ord.totalAmount)}
                  </td>
                  <td style={{ padding: "12px 16px" }}>
                    <span
                      style={{
                        padding: "3px 8px",
                        borderRadius: 4,
                        fontSize: 11,
                        fontWeight: 600,
                        background:
                          ord.status === "completed"
                            ? "#ecfdf5"
                            : ord.status === "ready_for_collection"
                            ? "#d1fae5"
                            : ord.status === "cancelled"
                            ? "#fee2e2"
                            : "#fef9c3",
                        color:
                          ord.status === "completed" || ord.status === "ready_for_collection"
                            ? "#065f46"
                            : ord.status === "cancelled"
                            ? "#991b1b"
                            : "#854d0e",
                      }}
                    >
                      {ord.status.replace(/_/g, " ").toUpperCase()}
                    </span>
                  </td>
                  <td style={{ padding: "12px 16px", textAlign: "right" }}>
                    <button
                      type="button"
                      className="button button--light button--sm"
                      onClick={() => setSelectedOrder(ord)}
                    >
                      Inspect Dossier
                      <ChevronRight size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        );
      })()}

      {/* SELLER ORDER DETAIL MODAL */}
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
                  Order Dossier: {selectedOrder.orderNumber}
                </h3>
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                  Placed: {niceDate(selectedOrder.createdAt)} &bull; Status:{" "}
                  <strong>{selectedOrder.status}</strong>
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

            {/* Customer Details */}
            <div
              style={{
                background: "#FAF8F5",
                borderRadius: "var(--radius)",
                padding: 14,
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 12,
                fontSize: 13,
                marginBottom: 20,
              }}
            >
              <div>
                <div style={{ color: "var(--muted)", fontSize: 11 }}>Customer Name</div>
                <div style={{ fontWeight: 600 }}>{selectedOrder.customerName}</div>
              </div>
              <div>
                <div style={{ color: "var(--muted)", fontSize: 11 }}>Contact Phone</div>
                <div style={{ fontWeight: 600 }}>{selectedOrder.customerPhone}</div>
              </div>
              {selectedOrder.fulfilmentType === "home_delivery" && selectedOrder.deliveryDetails && (
                <div style={{ gridColumn: "1 / -1", borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                  <div style={{ color: "#0369a1", fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>
                    Home Delivery Address (Shipping: {formatInrAmount(selectedOrder.shippingAmount)})
                  </div>
                  <div style={{ marginTop: 2 }}>
                    <strong>{selectedOrder.deliveryDetails.recipientName}</strong> &bull;{" "}
                    {selectedOrder.deliveryDetails.phone}
                    <br />
                    {selectedOrder.deliveryDetails.addressLine1}
                    {selectedOrder.deliveryDetails.addressLine2
                      ? `, ${selectedOrder.deliveryDetails.addressLine2}`
                      : ""}
                    , {selectedOrder.deliveryDetails.city}, {selectedOrder.deliveryDetails.state} —{" "}
                    <strong>{selectedOrder.deliveryDetails.postalCode}</strong>
                  </div>
                </div>
              )}
              {selectedOrder.customerNotes && (
                <div style={{ gridColumn: "1 / -1", borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                  <div style={{ color: "var(--muted)", fontSize: 11 }}>Customer Notes:</div>
                  <div style={{ fontStyle: "italic" }}>{selectedOrder.customerNotes}</div>
                </div>
              )}
            </div>

            {/* Line Items */}
            <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Order Line Items</h4>
            <div style={{ display: "grid", gap: 8, marginBottom: 20 }}>
              {selectedOrder.items.map((it) => (
                <div
                  key={it.id}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: 12,
                    fontSize: 13,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}>
                    <span>{it.productName}</span>
                    <span style={{ color: "var(--burgundy)" }}>{formatInrAmount(it.totalPrice)}</span>
                  </div>
                  <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                    Qty: {it.quantity} &bull; Purity: {it.purityCode || "22K"} &bull; Metal: {it.metalType || "Gold"}
                    {it.netWeightGrams && ` &bull; Net Wt: ${it.netWeightGrams}g`}
                  </div>
                </div>
              ))}
            </div>

            {/* Showroom Status Action Buttons */}
            <div
              style={{
                background: "#fff",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
                padding: 16,
                marginBottom: 20,
              }}
            >
              <h4 style={{ fontSize: 13, fontWeight: 700, margin: "0 0 12px", textTransform: "uppercase" }}>
                Showroom State Transitions
              </h4>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {selectedOrder.status === "payment_confirmed" && (
                  <button
                    type="button"
                    className="button button--gold button--sm"
                    onClick={() => handleStatusTransition("seller_accepted")}
                  >
                    Accept Order &amp; Allocate Stock
                  </button>
                )}

                {selectedOrder.status === "seller_accepted" && (
                  <button
                    type="button"
                    className="button button--gold button--sm"
                    onClick={() => handleStatusTransition("processing")}
                  >
                    Start Crafting / Counter Preparation
                  </button>
                )}

                {selectedOrder.status === "processing" &&
                  selectedOrder.fulfilmentType !== "home_delivery" && (
                    <button
                      type="button"
                      className="button button--gold button--sm"
                      onClick={() => handleStatusTransition("ready_for_collection")}
                    >
                      Mark Ready for Collection
                    </button>
                  )}

                {selectedOrder.fulfilmentType === "home_delivery" &&
                  (selectedOrder.status === "seller_accepted" ||
                    selectedOrder.status === "processing") &&
                  (!selectedOrder.shipments || selectedOrder.shipments.length === 0) && (
                    <button
                      type="button"
                      className="button button--gold button--sm"
                      disabled={shipmentBusy}
                      onClick={handleCreateShipment}
                    >
                      <Truck size={14} />{" "}
                      {shipmentBusy ? "Manifesting..." : "Create Shipment & Manifest"}
                    </button>
                  )}

                {selectedOrder.fulfilmentType === "home_delivery" &&
                  selectedOrder.shipments &&
                  selectedOrder.shipments[0]?.status === "manifested" && (
                    <div style={{ display: "flex", gap: 6, alignItems: "center", width: "100%" }}>
                      <input
                        type="text"
                        placeholder="Enter AWB / Tracking Number..."
                        value={awbInput}
                        onChange={(e) => setAwbInput(e.target.value)}
                        style={{
                          flex: 1,
                          padding: "6px 10px",
                          fontSize: 12.5,
                          border: "1px solid var(--line)",
                          borderRadius: 6,
                        }}
                      />
                      <button
                        type="button"
                        className="button button--gold button--sm"
                        disabled={shipmentBusy || !awbInput.trim()}
                        onClick={() => handleDispatchShipment(selectedOrder.shipments![0].id)}
                      >
                        Dispatch Order
                      </button>
                    </div>
                  )}

                {selectedOrder.fulfilmentType === "home_delivery" &&
                  selectedOrder.shipments &&
                  ["dispatched", "in_transit", "out_for_delivery"].includes(
                    selectedOrder.shipments[0]?.status
                  ) && (
                    <div style={{ display: "flex", gap: 6, alignItems: "center", width: "100%" }}>
                      <input
                        type="text"
                        placeholder="Customer Delivery OTP..."
                        value={deliveryOtpInput}
                        onChange={(e) => setDeliveryOtpInput(e.target.value)}
                        style={{
                          flex: 1,
                          padding: "6px 10px",
                          fontSize: 12.5,
                          border: "1px solid var(--line)",
                          borderRadius: 6,
                        }}
                      />
                      <button
                        type="button"
                        className="button button--gold button--sm"
                        disabled={shipmentBusy || !deliveryOtpInput.trim()}
                        onClick={() => handleVerifyDeliveryOtp(selectedOrder.shipments![0].id)}
                      >
                        Verify Delivery OTP
                      </button>
                    </div>
                  )}

                {selectedOrder.status === "ready_for_collection" && (
                  <button
                    type="button"
                    className="button button--gold button--sm"
                    onClick={() => setHandoverModalOpen(true)}
                  >
                    <QrCode size={14} style={{ marginRight: 6 }} />
                    Verify Collection Pass &amp; Complete Handover
                  </button>
                )}

                {selectedOrder.status !== "completed" && selectedOrder.status !== "cancelled" && (
                  <button
                    type="button"
                    className="button button--light button--sm"
                    style={{ color: "#991b1b" }}
                    onClick={() => setCancelModalOpen(true)}
                  >
                    <RotateCcw size={13} style={{ marginRight: 4 }} />
                    Cancel Order
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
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

      {/* VERIFY COLLECTION PASS MODAL */}
      {handoverModalOpen && selectedOrder && (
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
              Physical Showroom Handover Verification
            </h3>
            <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 16 }}>
              Ask the customer for their official <strong>Collection Pass Code</strong> (e.g. CLP-XXXX-XXXX).
              Entering this code completes the physical handover and permanently deducts inventory.
            </p>
            <form onSubmit={handleHandoverComplete}>
              <label style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                Customer Collection Pass Code *
              </label>
              <input
                type="text"
                required
                placeholder="CLP-XXXX-XXXX"
                value={handoverPassCode}
                onChange={(e) => setHandoverPassCode(e.target.value)}
                style={{
                  width: "100%",
                  padding: 10,
                  fontSize: 16,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  border: "1px solid var(--gold)",
                  borderRadius: "var(--radius)",
                  marginBottom: 16,
                  fontFamily: "monospace",
                  textTransform: "uppercase",
                }}
              />

              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Handover / Inspection Notes (Optional)
              </label>
              <textarea
                rows={2}
                placeholder="Purity verified via in-store Karatmeter, BIS hallmark stamp checked..."
                value={handoverNotes}
                onChange={(e) => setHandoverNotes(e.target.value)}
                style={{
                  width: "100%",
                  padding: 8,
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
                  disabled={handoverBusy}
                  onClick={() => setHandoverModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button button--gold"
                  disabled={handoverBusy || !handoverPassCode.trim()}
                >
                  {handoverBusy ? "Verifying..." : "Confirm Verified Handover"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CANCELLATION REASON MODAL */}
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
              maxWidth: 440,
              width: "100%",
              padding: 24,
            }}
          >
            <h3 style={{ fontFamily: "var(--font-serif)", fontSize: 18, marginBottom: 12 }}>
              Cancel Order {selectedOrder.orderNumber}
            </h3>
            <form onSubmit={handleCancelSubmit}>
              <textarea
                required
                rows={3}
                placeholder="State mandatory reason for showroom cancellation..."
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                style={{
                  width: "100%",
                  padding: 8,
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
                  disabled={cancelBusy || cancelReason.trim().length < 3}
                >
                  {cancelBusy ? "Cancelling..." : "Confirm Cancellation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

