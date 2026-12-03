// =============================================================================
// AURIVON — MODULE 09: ADMIN ORDERS & GOVERNANCE PANEL
// =============================================================================

"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ShoppingBag,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  User,
  ShieldCheck,
  AlertTriangle,
  RotateCcw,
  X,
  ChevronRight,
  Eye,
  RefreshCw,
  Sliders,
  DollarSign,
  AlertCircle,
  HelpCircle,
} from "lucide-react";
import {
  listAdminOrdersAction,
  getAdminOrderDetailAction,
  reviewOrderCancellationRequestAction,
  resolveOrderDisputeAction,
  adminOverrideOrderStatusAction,
} from "@/actions/orders";
import {
  listAdminDisputesAction,
  listAdminQuotationsAction,
  type AdminDisputeRecordDTO,
  type AdminQuotationRecordDTO,
} from "@/actions/admin-operations";
import type { OrderDTO, OrderStatus } from "@/lib/orders/types";
import { formatInrAmount, niceDate } from "@/lib/catalogue/formatters";

interface AdminOrdersPanelProps {
  onToast: (message: string, tone?: "success" | "error" | "info") => void;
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

export function AdminOrdersPanel({ onToast }: AdminOrdersPanelProps) {
  const [activeSubView, setActiveSubView] = useState<"orders" | "disputes" | "quotations">("orders");
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [disputes, setDisputes] = useState<AdminDisputeRecordDTO[]>([]);
  const [quotations, setQuotations] = useState<AdminQuotationRecordDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Detail Modal
  const [selectedOrder, setSelectedOrder] = useState<OrderDTO | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Admin Override Modal
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [overrideTargetStatus, setOverrideTargetStatus] = useState<OrderStatus>("cancelled");
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideSubmitting, setOverrideSubmitting] = useState(false);

  // Cancellation Review Modal
  const [cancellationModalOpen, setCancellationModalOpen] = useState(false);
  const [cancellationRequestId, setCancellationRequestId] = useState("");
  const [cancellationDecision, setCancellationDecision] = useState<"approve" | "reject">("approve");
  const [cancellationNotes, setCancellationNotes] = useState("");
  const [cancellationSubmitting, setCancellationSubmitting] = useState(false);

  // Dispute Resolution Modal
  const [disputeModalOpen, setDisputeModalOpen] = useState(false);
  const [disputeId, setDisputeId] = useState("");
  const [disputeResolution, setDisputeResolution] = useState("");
  const [disputeSubmitting, setDisputeSubmitting] = useState(false);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const [res, dispRes, quoteRes] = await Promise.all([
        listAdminOrdersAction({
          status: statusFilter === "all" ? undefined : (statusFilter as OrderStatus),
          search: searchQuery.trim() || undefined,
          page,
          limit: 15,
        }),
        listAdminDisputesAction(),
        listAdminQuotationsAction(),
      ]);

      if (res.success && res.data) {
        const list = Array.isArray(res.data) ? res.data : (res.data as any).items || [];
        setOrders(list);
        setTotalCount(list.length);
        setTotalPages(1);
      } else {
        const errMsg = !res.success ? (typeof res.error === "string" ? res.error : res.error.message) : "Failed to load orders";
        onToast(errMsg, "error");
      }

      if (dispRes.success) {
        setDisputes(dispRes.data);
      }
      if (quoteRes.success) {
        setQuotations(quoteRes.data);
      }
    } catch {
      onToast("Network error while loading orders", "error");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchQuery, page, onToast]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const handleOpenDetail = async (orderId: string) => {
    setDetailLoading(true);
    try {
      const res = await getAdminOrderDetailAction(orderId);
      if (res.success && res.data) {
        setSelectedOrder(res.data);
      } else {
        const errMsg = !res.success ? (typeof res.error === "string" ? res.error : res.error.message) : "Failed to load order dossier";
        onToast(errMsg, "error");
      }
    } catch {
      onToast("Network error opening order dossier", "error");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleOverrideStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    if (!overrideReason.trim()) {
      onToast("Emergency override requires a comprehensive reason", "error");
      return;
    }

    setOverrideSubmitting(true);
    try {
      const res = await adminOverrideOrderStatusAction({
        orderId: selectedOrder.id,
        toStatus: overrideTargetStatus,
        reason: overrideReason.trim(),
      });

      if (res.success && res.data) {
        onToast(`Order ${selectedOrder.orderNumber} status overridden to ${overrideTargetStatus}`, "success");
        setSelectedOrder(res.data);
        setOverrideModalOpen(false);
        setOverrideReason("");
        loadOrders();
      } else {
        const errMsg = !res.success ? (typeof res.error === "string" ? res.error : res.error.message) : "Failed to override order status";
        onToast(errMsg, "error");
      }
    } catch {
      onToast("Network error executing status override", "error");
    } finally {
      setOverrideSubmitting(false);
    }
  };

  const handleReviewCancellation = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || !cancellationRequestId) return;

    setCancellationSubmitting(true);
    try {
      const res = await reviewOrderCancellationRequestAction({
        requestId: cancellationRequestId,
        decision: cancellationDecision,
        reviewNotes: cancellationNotes.trim() || undefined,
      });

      if (res.success) {
        onToast(`Cancellation request ${cancellationDecision}d successfully`, "success");
        setCancellationModalOpen(false);
        setCancellationNotes("");
        // Reload details
        handleOpenDetail(selectedOrder.id);
        loadOrders();
      } else {
        const errMsg = !res.success ? (typeof res.error === "string" ? res.error : res.error.message) : "Failed to review cancellation request";
        onToast(errMsg, "error");
      }
    } catch {
      onToast("Network error reviewing cancellation request", "error");
    } finally {
      setCancellationSubmitting(false);
    }
  };

  const handleResolveDispute = async (e: FormEvent) => {
    e.preventDefault();
    if (!disputeId) return;
    if (!disputeResolution.trim()) {
      onToast("Resolution notes are required", "error");
      return;
    }

    setDisputeSubmitting(true);
    try {
      const res = await resolveOrderDisputeAction({
        disputeId,
        resolutionNotes: disputeResolution.trim(),
      });

      if (res.success) {
        onToast("Dispute resolved successfully", "success");
        setDisputeModalOpen(false);
        setDisputeResolution("");
        if (selectedOrder) {
          handleOpenDetail(selectedOrder.id);
        }
        loadOrders();
      } else {
        const errMsg = !res.success ? (typeof res.error === "string" ? res.error : res.error.message) : "Failed to resolve dispute";
        onToast(errMsg, "error");
      }
    } catch {
      onToast("Network error resolving dispute", "error");
    } finally {
      setDisputeSubmitting(false);
    }
  };

  return (
    <div style={{ display: "grid", gap: 24 }}>
      {/* HEADER & FILTER BAR */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #E5E7EB",
          borderRadius: 12,
          padding: 24,
          boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
        }}
      >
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
          <div>
            <h1
              style={{
                fontFamily: "var(--font-serif-cormorant, Cormorant Garamond, serif)",
                fontSize: 28,
                fontWeight: 600,
                color: "#1F2937",
                margin: 0,
              }}
            >
              Platform Orders &amp; Fulfilment Governance
            </h1>
            <p style={{ margin: "4px 0 0", color: "#6B7280", fontSize: 14 }}>
              Inspect cross-showroom customer orders, audit collection certificates, review cancellation disputes, and manage emergency status overrides.
            </p>
          </div>
          <button
            onClick={() => loadOrders()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "8px 16px",
              borderRadius: 8,
              border: "1px solid #D1D5DB",
              background: "#F9FAFB",
              color: "#374151",
              fontSize: 14,
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>

        {/* Sub-view Switcher: Orders / Disputes / Quotations Across All Shops */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
          <button
            type="button"
            className={`button button--sm ${activeSubView === "orders" ? "button--gold" : "button--light"}`}
            onClick={() => setActiveSubView("orders")}
          >
            Orders Across Shops ({orders.length})
          </button>
          <button
            type="button"
            className={`button button--sm ${activeSubView === "disputes" ? "button--gold" : "button--light"}`}
            onClick={() => setActiveSubView("disputes")}
          >
            Disputes Queue ({disputes.length})
          </button>
          <button
            type="button"
            className={`button button--sm ${activeSubView === "quotations" ? "button--gold" : "button--light"}`}
            onClick={() => setActiveSubView("quotations")}
          >
            Quotations Across Shops ({quotations.length})
          </button>
        </div>

        {/* Search & Status Filters */}
        {activeSubView === "orders" && (
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ position: "relative", flex: "1 1 280px" }}>
            <Search
              size={16}
              style={{
                position: "absolute",
                left: 12,
                top: "50%",
                transform: "translateY(-50%)",
                color: "#9CA3AF",
              }}
            />
            <input
              type="text"
              placeholder="Search by Order #, Customer, or Showroom..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              style={{
                width: "100%",
                padding: "8px 12px 8px 36px",
                borderRadius: 8,
                border: "1px solid #D1D5DB",
                fontSize: 14,
                boxSizing: "border-box",
              }}
            />
          </div>

          <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => {
                  setStatusFilter(f.id);
                  setPage(1);
                }}
                style={{
                  padding: "6px 14px",
                  borderRadius: 20,
                  fontSize: 13,
                  fontWeight: 500,
                  border: statusFilter === f.id ? "1px solid #B38738" : "1px solid #E5E7EB",
                  background: statusFilter === f.id ? "#FAF8F5" : "#FFFFFF",
                  color: statusFilter === f.id ? "#722631" : "#4B5563",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        )}
      </div>

      {/* DISPUTES QUEUE */}
      {activeSubView === "disputes" && (
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: 12,
            overflow: "hidden",
            boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
          }}
        >
          {disputes.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "#6B7280" }}>
              No order disputes across marketplace showrooms.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: 13.5 }}>
                <thead style={{ background: "#F9FAFB", borderBottom: "1px solid #E5E7EB" }}>
                  <tr>
                    <th style={{ padding: "12px 16px" }}>Order #</th>
                    <th style={{ padding: "12px 16px" }}>Showroom</th>
                    <th style={{ padding: "12px 16px" }}>Opened By</th>
                    <th style={{ padding: "12px 16px" }}>Category &amp; Claim</th>
                    <th style={{ padding: "12px 16px" }}>Status</th>
                    <th style={{ padding: "12px 16px", textAlign: "right" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {disputes.map((d) => (
                    <tr key={d.id} style={{ borderBottom: "1px solid #F3F4F6" }}>
                      <td style={{ padding: "12px 16px", fontWeight: 700 }}>{d.orderNumber}</td>
                      <td style={{ padding: "12px 16px" }}>{d.shopName}</td>
                      <td style={{ padding: "12px 16px" }}>
                        {d.openerName} <small style={{ color: "#6B7280" }}>({d.initiatorRole})</small>
                      </td>
                      <td style={{ padding: "12px 16px", maxWidth: 300 }}>
                        <strong style={{ display: "block", fontSize: 12 }}>{d.disputeCategory}</strong>
                        <span style={{ color: "#4B5563" }}>{d.claimDetails}</span>
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <span className="badge badge--gold">{d.status}</span>
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {d.status !== "resolved" && d.status !== "closed" ? (
                          <button
                            type="button"
                            className="button button--gold button--sm"
                            onClick={() => {
                              setDisputeId(d.id);
                              setDisputeResolution(d.resolutionNotes ?? "");
                              setDisputeModalOpen(true);
                            }}
                          >
                            Resolve
                          </button>
                        ) : (
                          <span style={{ fontSize: 12, color: "#065F46" }}>
                            {d.resolutionNotes || "Resolved"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* QUOTATIONS ACROSS SHOPS */}
      {activeSubView === "quotations" && (
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: 12,
            overflow: "hidden",
            boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
          }}
        >
          {quotations.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "#6B7280" }}>
              No quotations recorded across showrooms yet.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: 13.5 }}>
                <thead style={{ background: "#F9FAFB", borderBottom: "1px solid #E5E7EB" }}>
                  <tr>
                    <th style={{ padding: "12px 16px" }}>Quotation #</th>
                    <th style={{ padding: "12px 16px" }}>Showroom</th>
                    <th style={{ padding: "12px 16px" }}>Customer</th>
                    <th style={{ padding: "12px 16px" }}>Item</th>
                    <th style={{ padding: "12px 16px" }}>Total</th>
                    <th style={{ padding: "12px 16px" }}>Status</th>
                    <th style={{ padding: "12px 16px" }}>Valid Until</th>
                  </tr>
                </thead>
                <tbody>
                  {quotations.map((q) => (
                    <tr key={q.id} style={{ borderBottom: "1px solid #F3F4F6" }}>
                      <td style={{ padding: "12px 16px", fontWeight: 700 }}>
                        {q.quotationNumber} v{q.versionNumber}
                      </td>
                      <td style={{ padding: "12px 16px" }}>{q.shopName}</td>
                      <td style={{ padding: "12px 16px" }}>
                        {q.customerName}
                        {q.customerEmail && (
                          <small style={{ display: "block", color: "#6B7280" }}>{q.customerEmail}</small>
                        )}
                      </td>
                      <td style={{ padding: "12px 16px" }}>{q.productTitle}</td>
                      <td style={{ padding: "12px 16px", fontWeight: 600 }}>
                        {formatInrAmount(q.adjustedTotal, q.currency)}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <span className="badge badge--gold">{q.status}</span>
                      </td>
                      <td style={{ padding: "12px 16px", color: "#6B7280" }}>{niceDate(q.validUntil)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ORDERS LISTING TABLE */}
      {activeSubView === "orders" && (
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #E5E7EB",
          borderRadius: 12,
          overflow: "hidden",
          boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
        }}
      >
        {loading ? (
          <div style={{ padding: 48, textAlign: "center", color: "#6B7280" }}>
            <RefreshCw size={24} style={{ animation: "spin 1s linear infinite", marginBottom: 8 }} />
            <p>Loading platform orders...</p>
          </div>
        ) : orders.length === 0 ? (
          <div style={{ padding: 48, textAlign: "center", color: "#6B7280" }}>
            <ShoppingBag size={40} style={{ margin: "0 auto 12px", color: "#9CA3AF" }} />
            <h3 style={{ fontSize: 16, fontWeight: 600, color: "#1F2937", margin: "0 0 4px" }}>
              No platform orders found
            </h3>
            <p style={{ fontSize: 14, margin: 0 }}>Try clearing your search query or status filter.</p>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#F9FAFB", borderBottom: "1px solid #E5E7EB", color: "#4B5563" }}>
                  <th style={{ padding: "12px 16px", fontWeight: 600 }}>Order #</th>
                  <th style={{ padding: "12px 16px", fontWeight: 600 }}>Date</th>
                  <th style={{ padding: "12px 16px", fontWeight: 600 }}>Customer</th>
                  <th style={{ padding: "12px 16px", fontWeight: 600 }}>Showroom</th>
                  <th style={{ padding: "12px 16px", fontWeight: 600 }}>Amount</th>
                  <th style={{ padding: "12px 16px", fontWeight: 600 }}>Status</th>
                  <th style={{ padding: "12px 16px", fontWeight: 600 }}>Payment</th>
                  <th style={{ padding: "12px 16px", fontWeight: 600, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr
                    key={ord.id}
                    style={{
                      borderBottom: "1px solid #E5E7EB",
                      transition: "background 0.15s ease",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "#FAF8F5")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <td style={{ padding: "12px 16px", fontWeight: 600, color: "#1F2937" }}>
                      {ord.orderNumber}
                    </td>
                    <td style={{ padding: "12px 16px", color: "#6B7280" }}>
                      {niceDate(ord.createdAt)}
                    </td>
                    <td style={{ padding: "12px 16px", color: "#374151" }}>
                      {ord.customerName || ord.customerEmail || "Customer"}
                    </td>
                    <td style={{ padding: "12px 16px", color: "#374151" }}>
                      {ord.shopName || "Showroom"}
                    </td>
                    <td style={{ padding: "12px 16px", fontWeight: 600, color: "#722631" }}>
                      {formatInrAmount(ord.totalAmount)}
                    </td>
                    <td style={{ padding: "12px 16px" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "2px 8px",
                          borderRadius: 4,
                          fontSize: 12,
                          fontWeight: 600,
                          textTransform: "uppercase",
                          background:
                            ord.status === "completed"
                              ? "#ECFDF5"
                              : ord.status === "cancelled"
                              ? "#FEF2F2"
                              : ord.status === "ready_for_collection"
                              ? "#FEF3C7"
                              : "#EFF6FF",
                          color:
                            ord.status === "completed"
                              ? "#065F46"
                              : ord.status === "cancelled"
                              ? "#991B1B"
                              : ord.status === "ready_for_collection"
                              ? "#92400E"
                              : "#1E40AF",
                        }}
                      >
                        {ord.status.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td style={{ padding: "12px 16px" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "2px 8px",
                          borderRadius: 4,
                          fontSize: 12,
                          fontWeight: 500,
                          background:
                            ord.paymentStatus === "paid"
                              ? "#ECFDF5"
                              : ord.paymentStatus === "failed"
                              ? "#FEF2F2"
                              : "#F3F4F6",
                          color:
                            ord.paymentStatus === "paid"
                              ? "#065F46"
                              : ord.paymentStatus === "failed"
                              ? "#991B1B"
                              : "#4B5563",
                        }}
                      >
                        {ord.paymentStatus}
                      </span>
                    </td>
                    <td style={{ padding: "12px 16px", textAlign: "right" }}>
                      <button
                        onClick={() => handleOpenDetail(ord.id)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "4px 10px",
                          borderRadius: 6,
                          border: "1px solid #D1D5DB",
                          background: "#FFFFFF",
                          color: "#374151",
                          fontSize: 12,
                          fontWeight: 500,
                          cursor: "pointer",
                        }}
                      >
                        <Eye size={14} />
                        Dossier
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div
            style={{
              padding: "12px 24px",
              borderTop: "1px solid #E5E7EB",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              fontSize: 13,
              color: "#6B7280",
            }}
          >
            <div>
              Showing page {page} of {totalPages} ({totalCount} total orders)
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                style={{
                  padding: "4px 12px",
                  borderRadius: 6,
                  border: "1px solid #D1D5DB",
                  background: page <= 1 ? "#F3F4F6" : "#FFFFFF",
                  color: page <= 1 ? "#9CA3AF" : "#374151",
                  cursor: page <= 1 ? "not-allowed" : "pointer",
                }}
              >
                Previous
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                style={{
                  padding: "4px 12px",
                  borderRadius: 6,
                  border: "1px solid #D1D5DB",
                  background: page >= totalPages ? "#F3F4F6" : "#FFFFFF",
                  color: page >= totalPages ? "#9CA3AF" : "#374151",
                  cursor: page >= totalPages ? "not-allowed" : "pointer",
                }}
              >
                Next
              </button>
            </div>
          </div>
        )}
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
            zIndex: 100,
            padding: 20,
          }}
        >
          <div
            style={{
              background: "#FFFFFF",
              borderRadius: 16,
              maxWidth: 850,
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.1)",
              padding: 24,
              display: "grid",
              gap: 20,
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                borderBottom: "1px solid #E5E7EB",
                paddingBottom: 16,
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <h2
                    style={{
                      fontFamily: "var(--font-serif-cormorant, Cormorant Garamond, serif)",
                      fontSize: 24,
                      fontWeight: 600,
                      color: "#1F2937",
                      margin: 0,
                    }}
                  >
                    Order Dossier: {selectedOrder.orderNumber}
                  </h2>
                  <span
                    style={{
                      padding: "2px 8px",
                      borderRadius: 4,
                      fontSize: 12,
                      fontWeight: 600,
                      textTransform: "uppercase",
                      background:
                        selectedOrder.status === "completed"
                          ? "#ECFDF5"
                          : selectedOrder.status === "cancelled"
                          ? "#FEF2F2"
                          : "#EFF6FF",
                      color:
                        selectedOrder.status === "completed"
                          ? "#065F46"
                          : selectedOrder.status === "cancelled"
                          ? "#991B1B"
                          : "#1E40AF",
                    }}
                  >
                    {selectedOrder.status.replace(/_/g, " ")}
                  </span>
                </div>
                <p style={{ margin: "4px 0 0", color: "#6B7280", fontSize: 13 }}>
                  Created on {niceDate(selectedOrder.createdAt)} • Showroom:{" "}
                  <strong>{selectedOrder.shopName}</strong>
                </p>
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={() => setOverrideModalOpen(true)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 12px",
                    borderRadius: 6,
                    border: "1px solid #B91C1C",
                    background: "#FEF2F2",
                    color: "#991B1B",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <AlertTriangle size={14} />
                  Emergency Override
                </button>
                <button
                  onClick={() => setSelectedOrder(null)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#9CA3AF",
                    cursor: "pointer",
                    padding: 4,
                  }}
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Key Grid: Customer, Financials, Collection Branch */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                gap: 16,
              }}
            >
              <div
                style={{
                  background: "#F9FAFB",
                  border: "1px solid #E5E7EB",
                  borderRadius: 10,
                  padding: 16,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#4B5563", marginBottom: 8 }}>
                  <User size={16} />
                  <span style={{ fontSize: 12, fontWeight: 600, textTransform: "uppercase" }}>Customer</span>
                </div>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#1F2937" }}>
                  {selectedOrder.customerName || "AURIVON Customer"}
                </div>
                <div style={{ fontSize: 13, color: "#6B7280" }}>{selectedOrder.customerEmail}</div>
                {selectedOrder.customerPhone && (
                  <div style={{ fontSize: 13, color: "#6B7280" }}>{selectedOrder.customerPhone}</div>
                )}
              </div>

              <div
                style={{
                  background: "#F9FAFB",
                  border: "1px solid #E5E7EB",
                  borderRadius: 10,
                  padding: 16,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#4B5563", marginBottom: 8 }}>
                  <DollarSign size={16} />
                  <span style={{ fontSize: 12, fontWeight: 600, textTransform: "uppercase" }}>Financials</span>
                </div>
                <div style={{ fontSize: 18, fontWeight: 700, color: "#722631" }}>
                  {formatInrAmount(selectedOrder.totalAmount)}
                </div>
                <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                  Subtotal: {formatInrAmount(selectedOrder.subtotalAmount)} | Tax: {formatInrAmount(selectedOrder.taxAmount)}
                </div>
                <div style={{ fontSize: 12, color: "#374151", marginTop: 4 }}>
                  Payment: <strong>{selectedOrder.paymentStatus}</strong>
                </div>
              </div>

              <div
                style={{
                  background: "#F9FAFB",
                  border: "1px solid #E5E7EB",
                  borderRadius: 10,
                  padding: 16,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#4B5563", marginBottom: 8 }}>
                  <MapPin size={16} />
                  <span style={{ fontSize: 12, fontWeight: 600, textTransform: "uppercase" }}>Collection Counter</span>
                </div>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#1F2937" }}>
                  {selectedOrder.branchName || "Main Showroom Branch"}
                </div>
                <div style={{ fontSize: 12, color: "#6B7280" }}>
                  {selectedOrder.branchAddress || "Showroom Address"}
                </div>
                <div style={{ fontSize: 12, color: "#B38738", fontWeight: 600, marginTop: 4 }}>
                  Pass Code: {selectedOrder.collectionPassCode || "N/A"}
                </div>
              </div>
            </div>

            {/* Line Items */}
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 600, color: "#1F2937", margin: "0 0 12px" }}>
                Order Items ({selectedOrder.items?.length || 0})
              </h3>
              <div
                style={{
                  border: "1px solid #E5E7EB",
                  borderRadius: 10,
                  overflow: "hidden",
                }}
              >
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, textAlign: "left" }}>
                  <thead>
                    <tr style={{ background: "#F9FAFB", borderBottom: "1px solid #E5E7EB", color: "#4B5563" }}>
                      <th style={{ padding: "8px 12px", fontWeight: 600 }}>Item</th>
                      <th style={{ padding: "8px 12px", fontWeight: 600 }}>SKU</th>
                      <th style={{ padding: "8px 12px", fontWeight: 600 }}>Purity / Weight</th>
                      <th style={{ padding: "8px 12px", fontWeight: 600 }}>Qty</th>
                      <th style={{ padding: "8px 12px", fontWeight: 600, textAlign: "right" }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedOrder.items?.map((item) => (
                      <tr key={item.id} style={{ borderBottom: "1px solid #E5E7EB" }}>
                        <td style={{ padding: "8px 12px", fontWeight: 500, color: "#1F2937" }}>
                          {item.productName}
                        </td>
                        <td style={{ padding: "8px 12px", color: "#6B7280" }}>{item.sku || "—"}</td>
                        <td style={{ padding: "8px 12px", color: "#6B7280" }}>
                          {item.purityCode || "22KT"} {item.metalType || "Gold"} • {item.netWeightGrams || item.grossWeightGrams || 0}g
                        </td>
                        <td style={{ padding: "8px 12px", color: "#1F2937" }}>{item.quantity}</td>
                        <td style={{ padding: "8px 12px", fontWeight: 600, color: "#722631", textAlign: "right" }}>
                          {formatInrAmount(item.totalPrice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Active Cancellation / Dispute Banners */}
            {selectedOrder.cancellationRequests && selectedOrder.cancellationRequests.length > 0 && (
              <div
                style={{
                  background: "#FEF2F2",
                  border: "1px solid #FCA5A5",
                  borderRadius: 10,
                  padding: 16,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#991B1B" }}>
                    <AlertCircle size={18} />
                    <span style={{ fontSize: 14, fontWeight: 600 }}>
                      Cancellation Request ({selectedOrder.cancellationRequests[0].status})
                    </span>
                  </div>
                  {selectedOrder.cancellationRequests[0].status === "pending_review" && (
                    <button
                      onClick={() => {
                        setCancellationRequestId(selectedOrder.cancellationRequests![0].id);
                        setCancellationModalOpen(true);
                      }}
                      style={{
                        padding: "4px 12px",
                        borderRadius: 6,
                        border: "1px solid #B91C1C",
                        background: "#FFFFFF",
                        color: "#991B1B",
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Review Request
                    </button>
                  )}
                </div>
                <p style={{ margin: "6px 0 0", fontSize: 13, color: "#7F1D1D" }}>
                  Reason: <em>&ldquo;{selectedOrder.cancellationRequests[0].reasonDetails}&rdquo;</em>
                </p>
              </div>
            )}

            {selectedOrder.disputes && selectedOrder.disputes.length > 0 && (
              <div
                style={{
                  background: "#FFFBEB",
                  border: "1px solid #FCD34D",
                  borderRadius: 10,
                  padding: 16,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#92400E" }}>
                    <HelpCircle size={18} />
                    <span style={{ fontSize: 14, fontWeight: 600 }}>
                      Customer Dispute ({selectedOrder.disputes[0].status})
                    </span>
                  </div>
                  {selectedOrder.disputes[0].status === "open" && (
                    <button
                      onClick={() => {
                        setDisputeId(selectedOrder.disputes![0].id);
                        setDisputeModalOpen(true);
                      }}
                      style={{
                        padding: "4px 12px",
                        borderRadius: 6,
                        border: "1px solid #D97706",
                        background: "#FFFFFF",
                        color: "#92400E",
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Resolve Dispute
                    </button>
                  )}
                </div>
                <p style={{ margin: "6px 0 0", fontSize: 13, color: "#78350F" }}>
                  Complaint: <em>&ldquo;{selectedOrder.disputes[0].claimDetails}&rdquo;</em>
                </p>
              </div>
            )}

            {/* Status History Audit Trail */}
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 600, color: "#1F2937", margin: "0 0 12px" }}>
                Immutable Status History &amp; Audit Trail
              </h3>
              <div
                style={{
                  border: "1px solid #E5E7EB",
                  borderRadius: 10,
                  padding: 16,
                  background: "#FAFAFA",
                  display: "grid",
                  gap: 12,
                }}
              >
                {selectedOrder.statusHistory?.map((h) => (
                  <div
                    key={h.id}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 12,
                      fontSize: 13,
                    }}
                  >
                    <div
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        background: "#B38738",
                        marginTop: 6,
                        flexShrink: 0,
                      }}
                    />
                    <div>
                      <div style={{ fontWeight: 600, color: "#1F2937" }}>
                        {h.fromStatus ? `${h.fromStatus} → ` : ""}
                        <span style={{ color: "#722631" }}>{h.toStatus}</span>
                        <span style={{ fontWeight: 400, color: "#9CA3AF", marginLeft: 8 }}>
                          {niceDate(h.createdAt)}
                        </span>
                      </div>
                      {h.reason && (
                        <div style={{ color: "#4B5563", fontSize: 12, marginTop: 2 }}>
                          Reason: {h.reason}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EMERGENCY OVERRIDE MODAL */}
      {overrideModalOpen && selectedOrder && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 110,
            padding: 20,
          }}
        >
          <form
            onSubmit={handleOverrideStatus}
            style={{
              background: "#FFFFFF",
              borderRadius: 14,
              maxWidth: 500,
              width: "100%",
              padding: 24,
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.2)",
              display: "grid",
              gap: 16,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#991B1B" }}>
                <AlertTriangle size={20} />
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Emergency Status Override</h3>
              </div>
              <button
                type="button"
                onClick={() => setOverrideModalOpen(false)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "#9CA3AF" }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ margin: 0, fontSize: 13, color: "#4B5563" }}>
              Administrative overrides bypass standard role transitions and are permanently recorded in platform audit logs.
            </p>

            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 500, color: "#374151", marginBottom: 6 }}>
                Target Order Status
              </label>
              <select
                value={overrideTargetStatus}
                onChange={(e) => setOverrideTargetStatus(e.target.value as OrderStatus)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid #D1D5DB",
                  fontSize: 14,
                }}
              >
                <option value="pending_payment">pending_payment</option>
                <option value="payment_confirmed">payment_confirmed</option>
                <option value="seller_accepted">seller_accepted</option>
                <option value="processing">processing</option>
                <option value="ready_for_collection">ready_for_collection</option>
                <option value="completed">completed</option>
                <option value="cancelled">cancelled</option>
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 500, color: "#374151", marginBottom: 6 }}>
                Mandatory Administrative Justification
              </label>
              <textarea
                required
                rows={3}
                placeholder="State the regulatory, fraud, or customer dispute reason for this override..."
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid #D1D5DB",
                  fontSize: 14,
                  boxSizing: "border-box",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setOverrideModalOpen(false)}
                style={{
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: "1px solid #D1D5DB",
                  background: "#FFFFFF",
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={overrideSubmitting}
                style={{
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: "none",
                  background: "#991B1B",
                  color: "#FFFFFF",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: overrideSubmitting ? "not-allowed" : "pointer",
                }}
              >
                {overrideSubmitting ? "Overriding..." : "Confirm Override"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CANCELLATION REVIEW MODAL */}
      {cancellationModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 110,
            padding: 20,
          }}
        >
          <form
            onSubmit={handleReviewCancellation}
            style={{
              background: "#FFFFFF",
              borderRadius: 14,
              maxWidth: 480,
              width: "100%",
              padding: 24,
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.2)",
              display: "grid",
              gap: 16,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: "#1F2937" }}>
                Review Cancellation Request
              </h3>
              <button
                type="button"
                onClick={() => setCancellationModalOpen(false)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "#9CA3AF" }}
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 500, color: "#374151", marginBottom: 6 }}>
                Administrative Decision
              </label>
              <div style={{ display: "flex", gap: 16 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
                  <input
                    type="radio"
                    name="decision"
                    value="approve"
                    checked={cancellationDecision === "approve"}
                    onChange={() => setCancellationDecision("approve")}
                  />
                  Approve (Cancels Order &amp; Releases Stock)
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
                  <input
                    type="radio"
                    name="decision"
                    value="reject"
                    checked={cancellationDecision === "reject"}
                    onChange={() => setCancellationDecision("reject")}
                  />
                  Reject Request
                </label>
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 500, color: "#374151", marginBottom: 6 }}>
                Review Notes (Optional)
              </label>
              <textarea
                rows={3}
                placeholder="Notes for customer and showroom records..."
                value={cancellationNotes}
                onChange={(e) => setCancellationNotes(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid #D1D5DB",
                  fontSize: 14,
                  boxSizing: "border-box",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                onClick={() => setCancellationModalOpen(false)}
                style={{
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: "1px solid #D1D5DB",
                  background: "#FFFFFF",
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={cancellationSubmitting}
                style={{
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: "none",
                  background: cancellationDecision === "approve" ? "#065F46" : "#B91C1C",
                  color: "#FFFFFF",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: cancellationSubmitting ? "not-allowed" : "pointer",
                }}
              >
                {cancellationSubmitting ? "Submitting..." : `Confirm ${cancellationDecision}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DISPUTE RESOLUTION MODAL */}
      {disputeModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 110,
            padding: 20,
          }}
        >
          <form
            onSubmit={handleResolveDispute}
            style={{
              background: "#FFFFFF",
              borderRadius: 14,
              maxWidth: 480,
              width: "100%",
              padding: 24,
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.2)",
              display: "grid",
              gap: 16,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: "#1F2937" }}>
                Resolve Customer Dispute
              </h3>
              <button
                type="button"
                onClick={() => setDisputeModalOpen(false)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "#9CA3AF" }}
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 500, color: "#374151", marginBottom: 6 }}>
                Resolution Findings &amp; Settlement Notes
              </label>
              <textarea
                required
                rows={4}
                placeholder="Explain the agreed resolution reached between customer and jeweller..."
                value={disputeResolution}
                onChange={(e) => setDisputeResolution(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid #D1D5DB",
                  fontSize: 14,
                  boxSizing: "border-box",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                onClick={() => setDisputeModalOpen(false)}
                style={{
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: "1px solid #D1D5DB",
                  background: "#FFFFFF",
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={disputeSubmitting}
                style={{
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: "none",
                  background: "#B38738",
                  color: "#FFFFFF",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: disputeSubmitting ? "not-allowed" : "pointer",
                }}
              >
                {disputeSubmitting ? "Resolving..." : "Mark Resolved"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
