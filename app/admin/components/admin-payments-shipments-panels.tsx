"use client";

import { useCallback, useEffect, useState } from "react";
import { CreditCard, RefreshCw, Truck, CheckCircle2, XCircle } from "lucide-react";
import {
  listAdminPaymentsAndRefundsAction,
  reviewAdminRefundRequestAction,
  type AdminPaymentRecordDTO,
  type AdminRefundRequestDTO,
} from "@/actions/admin-operations";
import {
  adminOverrideShipmentStatusAction,
  listAdminShipmentsAction,
  listDeliveryZonesAction,
  listThirdPartyPartnerStatusesAction,
  upsertDeliveryZoneAction,
} from "@/actions/fulfilment";
import {
  getAdminLowStockAlertsAction,
  releaseExpiredOrderReservationsAction,
} from "@/actions/inventory";
import type {
  DeliveryZoneDTO,
  ShipmentDTO,
  ThirdPartyPartnerStatusDTO,
} from "@/lib/fulfilment/types";
import type { LowStockAlertItem } from "@/lib/inventory/atomic";
import { formatInrAmount, niceDate } from "@/lib/catalogue/formatters";

export function AdminPaymentsRefundsPanel({
  onToast,
}: {
  onToast?: (msg: string, type?: "success" | "error" | "info") => void;
}) {
  const [payments, setPayments] = useState<AdminPaymentRecordDTO[]>([]);
  const [refunds, setRefunds] = useState<AdminRefundRequestDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await listAdminPaymentsAndRefundsAction();
    if (res.success) {
      setPayments(res.data.payments);
      setRefunds(res.data.refundRequests);
    } else {
      setError(res.error.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleReviewRefund(refundId: string, decision: "approved" | "rejected") {
    const adminNotes = (notesById[refundId] || "").trim();
    if (adminNotes.length < 5) {
      onToast?.("Enter review justification (minimum 5 characters).", "error");
      return;
    }
    setBusyId(refundId);
    const res = await reviewAdminRefundRequestAction({ refundId, decision, adminNotes });
    setBusyId(null);
    if (res.success) {
      onToast?.(`Refund request ${decision}.`, "success");
      await loadData();
    } else {
      onToast?.(res.error.message, "error");
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && (
        <div className="panel" style={{ padding: 16, borderColor: "var(--red)", color: "var(--red)" }}>
          {error}
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Refund Requests &amp; Settlement Review ({refunds.length})</h2>
            <p>Review customer/seller refund escalations with mandatory audit notes.</p>
          </div>
          <button type="button" className="button button--light button--sm" onClick={() => void loadData()}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
        <div className="panel-body">
          {loading ? (
            <p style={{ color: "var(--muted)", margin: 0 }}>Loading refund queue...</p>
          ) : refunds.length === 0 ? (
            <p style={{ color: "var(--muted)", margin: 0 }}>No refund requests recorded.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order #</th>
                    <th>Showroom</th>
                    <th>Amount</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Governance Review</th>
                  </tr>
                </thead>
                <tbody>
                  {refunds.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.orderNumber}</strong>
                        <small style={{ display: "block", color: "var(--muted)" }}>{niceDate(r.createdAt)}</small>
                      </td>
                      <td>{r.shopName}</td>
                      <td><strong>{formatInrAmount(r.amount)}</strong></td>
                      <td style={{ maxWidth: 260 }}>{r.reason}</td>
                      <td><span className="badge badge--gold">{r.status}</span></td>
                      <td>
                        {r.status === "requested" ? (
                          <div style={{ display: "grid", gap: 6, minWidth: 220 }}>
                            <input
                              placeholder="Audit justification..."
                              value={notesById[r.id] ?? ""}
                              onChange={(e) => setNotesById((prev) => ({ ...prev, [r.id]: e.target.value }))}
                              style={{ padding: "5px 8px", fontSize: 12, borderRadius: "var(--radius)", border: "1px solid var(--line)" }}
                            />
                            <div style={{ display: "flex", gap: 6 }}>
                              <button
                                type="button"
                                disabled={busyId === r.id}
                                className="button button--gold button--sm"
                                onClick={() => void handleReviewRefund(r.id, "approved")}
                              >
                                <CheckCircle2 size={12} /> Approve
                              </button>
                              <button
                                type="button"
                                disabled={busyId === r.id}
                                className="button button--quiet button--sm"
                                style={{ color: "var(--red)" }}
                                onClick={() => void handleReviewRefund(r.id, "rejected")}
                              >
                                <XCircle size={12} /> Reject
                              </button>
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: 12, color: "var(--muted)" }}>{r.adminNotes || "Reviewed"}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Payment Transactions Ledger ({payments.length})</h2>
            <p>Platform-wide customer payment intents, gateway references, and capture statuses.</p>
          </div>
          <CreditCard size={18} color="var(--blue)" />
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Order #</th>
                <th>Showroom</th>
                <th>Customer</th>
                <th>Provider</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", color: "var(--muted)", padding: 24 }}>
                    No payment transactions recorded yet.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <code>{p.paymentReference}</code>
                      <small style={{ display: "block", color: "var(--muted)" }}>{niceDate(p.createdAt)}</small>
                    </td>
                    <td><strong>{p.orderNumber}</strong></td>
                    <td>{p.shopName}</td>
                    <td>
                      <div>{p.customerName}</div>
                      {p.customerEmail && <small style={{ color: "var(--muted)" }}>{p.customerEmail}</small>}
                    </td>
                    <td><code>{p.provider}</code></td>
                    <td><strong>{formatInrAmount(p.amount)}</strong></td>
                    <td>
                      <span className={`badge ${p.status === "captured" || p.status === "verified" ? "badge--success" : p.status === "failed" ? "badge--danger" : "badge--warning"}`}>
                        {p.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AdminShipmentsPanel({
  onToast,
}: {
  onToast?: (msg: string, type?: "success" | "error" | "info") => void;
}) {
  const [shipments, setShipments] = useState<ShipmentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [overrideTarget, setOverrideTarget] = useState<ShipmentDTO | null>(null);
  const [overrideStatus, setOverrideStatus] = useState("in_transit");
  const [overrideReason, setOverrideReason] = useState("");
  const [busy, setBusy] = useState(false);

  const [zones, setZones] = useState<DeliveryZoneDTO[]>([]);
  const [partners, setPartners] = useState<ThirdPartyPartnerStatusDTO[]>([]);
  const [lowStockAlerts, setLowStockAlerts] = useState<LowStockAlertItem[]>([]);
  const [sweepingExpired, setSweepingExpired] = useState(false);

  const loadShipments = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [res, zonesRes, partnersRes, stockRes] = await Promise.all([
      listAdminShipmentsAction(
        statusFilter === "all" ? undefined : { status: statusFilter }
      ),
      listDeliveryZonesAction(),
      listThirdPartyPartnerStatusesAction(),
      getAdminLowStockAlertsAction(),
    ]);
    if (res.success) {
      setShipments(res.data);
    } else {
      setError(res.error.message);
    }
    if (zonesRes.success) setZones(zonesRes.data);
    if (partnersRes.success) setPartners(partnersRes.data);
    if (stockRes.success) setLowStockAlerts(stockRes.data);
    setLoading(false);
  }, [statusFilter]);

  async function handleToggleZoneSameDay(zone: DeliveryZoneDTO) {
    setBusy(true);
    const res = await upsertDeliveryZoneAction({
      id: zone.id,
      city: zone.city,
      zoneName: zone.zoneName,
      zoneCode: zone.zoneCode,
      pincodes: zone.pincodes,
      sameDaySupported: !zone.sameDaySupported,
      isActive: zone.isActive,
      maxRadiusKm: zone.maxRadiusKm,
      notes: zone.notes,
    });
    setBusy(false);
    if (res.success) {
      onToast?.(
        `Zone ${zone.zoneCode} same-day support ${res.data.sameDaySupported ? "enabled" : "disabled"}.`,
        "success"
      );
      await loadShipments();
    } else {
      onToast?.(res.error.message, "error");
    }
  }

  async function handleReleaseExpiredReservations() {
    setSweepingExpired(true);
    const res = await releaseExpiredOrderReservationsAction();
    setSweepingExpired(false);
    if (res.success) {
      onToast?.(
        `Released ${res.data.releasedOrderCount} expired unpaid checkout reservation(s).`,
        "success"
      );
      await loadShipments();
    } else {
      onToast?.(res.error.message, "error");
    }
  }

  useEffect(() => {
    void loadShipments();
  }, [loadShipments]);

  async function handleOverrideSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!overrideTarget || overrideReason.trim().length < 5) {
      onToast?.("Provide an administrative override reason (min 5 characters).", "error");
      return;
    }
    setBusy(true);
    const res = await adminOverrideShipmentStatusAction({
      shipmentId: overrideTarget.id,
      status: overrideStatus,
      reason: overrideReason.trim(),
    });
    setBusy(false);
    if (res.success) {
      onToast?.(`Shipment ${overrideTarget.shipmentNumber} updated to ${overrideStatus}.`, "success");
      setOverrideTarget(null);
      setOverrideReason("");
      await loadShipments();
    } else {
      onToast?.(res.error.message, "error");
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && (
        <div className="panel" style={{ padding: 16, borderColor: "var(--red)", color: "var(--red)" }}>
          {error}
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Collection &amp; Home Delivery Shipments ({shipments.length})</h2>
            <p>Monitor carrier manifests, AWB numbers, tracking events, and intervene on stalled dispatches.</p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <select
              aria-label="Filter shipment status"
              className="select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="manifested">Manifested</option>
              <option value="dispatched">Dispatched</option>
              <option value="in_transit">In Transit</option>
              <option value="out_for_delivery">Out for Delivery</option>
              <option value="delivered">Delivered</option>
              <option value="delivery_attempt_failed">Attempt Failed</option>
              <option value="undeliverable">Undeliverable</option>
              <option value="returned_to_origin">Returned to Origin (RTO)</option>
            </select>
            <button
              type="button"
              className="button button--light button--sm"
              disabled={sweepingExpired}
              onClick={() => void handleReleaseExpiredReservations()}
            >
              {sweepingExpired ? "Releasing..." : "Sweep Expired Reservations"}
            </button>
            <button type="button" className="button button--light button--sm" onClick={() => void loadShipments()}>
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Shipment #</th>
                <th>Courier &amp; AWB</th>
                <th>Status</th>
                <th>Dispatch Date</th>
                <th>Last Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                    Loading shipments...
                  </td>
                </tr>
              ) : shipments.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                    <Truck size={24} style={{ margin: "0 auto 8px", display: "block", opacity: 0.6 }} />
                    No shipments matching this filter.
                  </td>
                </tr>
              ) : (
                shipments.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.shipmentNumber}</strong>
                      <small style={{ display: "block", color: "var(--muted)" }}>{s.serviceType}</small>
                    </td>
                    <td>
                      <div><code>{s.courierProvider}</code></div>
                      <small style={{ color: "var(--muted)" }}>{s.awbNumber || "AWB pending"}</small>
                    </td>
                    <td><span className="badge badge--info">{s.status.replace(/_/g, " ")}</span></td>
                    <td>{s.dispatchDate ? niceDate(s.dispatchDate) : "Not dispatched"}</td>
                    <td>{niceDate(s.updatedAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="button button--light button--sm"
                        onClick={() => {
                          setOverrideTarget(s);
                          setOverrideStatus(s.status);
                        }}
                      >
                        Override Status
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {overrideTarget && (
        <div className="panel" style={{ borderColor: "var(--blue)" }}>
          <div className="panel-head">
            <div>
              <h2>Administrative Shipment Override: {overrideTarget.shipmentNumber}</h2>
              <p>Every manual shipment transition writes an immutable shipment tracking event.</p>
            </div>
          </div>
          <div className="panel-body">
            <form onSubmit={handleOverrideSubmit} style={{ display: "grid", gap: 12, maxWidth: 520 }}>
              <div className="form-field">
                <label htmlFor="ovr-ship-status">Target Status</label>
                <select
                  id="ovr-ship-status"
                  value={overrideStatus}
                  onChange={(e) => setOverrideStatus(e.target.value)}
                >
                  <option value="manifested">manifested</option>
                  <option value="dispatched">dispatched</option>
                  <option value="in_transit">in_transit</option>
                  <option value="out_for_delivery">out_for_delivery</option>
                  <option value="delivery_attempt_failed">delivery_attempt_failed</option>
                  <option value="delivered">delivered</option>
                  <option value="undeliverable">undeliverable</option>
                  <option value="return_initiated">return_initiated</option>
                  <option value="returned_to_origin">returned_to_origin</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="ovr-ship-reason">Audit Justification *</label>
                <input
                  id="ovr-ship-reason"
                  required
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Reason for administrative logistics override..."
                />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="submit" disabled={busy} className="button button--gold button--sm">
                  {busy ? "Updating..." : "Commit Override"}
                </button>
                <button type="button" className="button button--light button--sm" onClick={() => setOverrideTarget(null)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Module 15: Nagpur Delivery Zones, Third-Party Partner Readiness & Inventory Alerts */}
      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Hyperlocal Delivery Zones (Nagpur &amp; City Rollout)</h2>
            <p>Enable or pause same-day delivery eligibility per PIN-code zone only after courier &amp; seller verification.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Zone Code</th>
                <th>City &amp; Area</th>
                <th>Serviceable PINs</th>
                <th>Same-Day Status</th>
                <th>Controls</th>
              </tr>
            </thead>
            <tbody>
              {zones.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", padding: 18, color: "var(--muted)" }}>
                    No delivery zones loaded yet. Apply Module 15 database migration or add zones via admin API.
                  </td>
                </tr>
              ) : (
                zones.map((z) => (
                  <tr key={z.id}>
                    <td><code>{z.zoneCode}</code></td>
                    <td>
                      <strong>{z.zoneName}</strong>
                      <small style={{ display: "block", color: "var(--muted)" }}>{z.city}</small>
                    </td>
                    <td><small>{z.pincodes.join(", ")}</small></td>
                    <td>
                      <span className={`badge ${z.sameDaySupported ? "badge--success" : "badge--warning"}`}>
                        {z.sameDaySupported ? "Same-Day Enabled" : "Standard Only"}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={busy}
                        className="button button--light button--sm"
                        onClick={() => void handleToggleZoneSameDay(z)}
                      >
                        {z.sameDaySupported ? "Disable Same-Day" : "Enable Same-Day"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Third-Party Delivery Partner Integrations</h2>
            <p>Adapter readiness check — external partners stay fail-closed until live API credentials are configured.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Partner</th>
                <th>Mode</th>
                <th>Same-Day</th>
                <th>Environment Status</th>
              </tr>
            </thead>
            <tbody>
              {partners.map((p) => (
                <tr key={p.providerId}>
                  <td>
                    <strong>{p.displayName}</strong>
                    <small style={{ display: "block", color: "var(--muted)" }}><code>{p.providerId}</code></small>
                  </td>
                  <td>{p.mode.replace(/_/g, " ")}</td>
                  <td>{p.supportsSameDay ? "Supported" : "Standard"}</td>
                  <td>
                    <span className={`badge ${p.isConfigured ? "badge--success" : "badge--warning"}`}>
                      {p.isConfigured ? "Ready" : "Credentials Needed"}
                    </span>
                    <small style={{ display: "block", color: "var(--muted)", marginTop: 3 }}>{p.statusNote}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {lowStockAlerts.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <div>
              <h2>Platform Low-Stock &amp; Stockout Monitor ({lowStockAlerts.length})</h2>
              <p>Tracked fashion &amp; jewellery SKUs across verified showrooms requiring replenishment.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product &amp; SKU</th>
                  <th>Showroom</th>
                  <th>Available / Reserved</th>
                  <th>Severity</th>
                </tr>
              </thead>
              <tbody>
                {lowStockAlerts.slice(0, 20).map((a) => (
                  <tr key={a.inventoryItemId}>
                    <td>
                      <strong>{a.productTitle}</strong>
                      {a.sku ? <small style={{ display: "block", color: "var(--muted)" }}>{a.sku}</small> : null}
                    </td>
                    <td>{a.shopName || "Showroom"}</td>
                    <td>{a.quantityAvailable} avail · {a.quantityReserved} reserved (min {a.lowStockThreshold})</td>
                    <td>
                      <span className={`badge ${a.severity === "out_of_stock" ? "badge--danger" : "badge--warning"}`}>
                        {a.severity === "out_of_stock" ? "Out of Stock" : "Low Stock"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
