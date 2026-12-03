"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Ban,
  ChevronLeft,
  ChevronRight,
  Eye,
  History,
  RefreshCw,
  Search,
  Store,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  getAdminCustomerDetailAction,
  getAdminSellerDetailAction,
  listAdminCustomersAction,
  listAdminSellersAction,
  updateAdminAccountStatusAction,
  type AdminCustomerDetailDTO,
  type AdminCustomerDirectoryItem,
  type AdminSellerDetailDTO,
  type AdminSellerDirectoryItem,
} from "@/actions/admin-governance";
import { niceDate } from "@/lib/catalogue/formatters";

interface AdminAccountsPanelProps {
  mode: "customers" | "sellers";
  currentAdminId: string;
  onToast: (message: string, tone?: "success" | "error" | "info") => void;
  onMutated?: () => Promise<void> | void;
}

export function AdminAccountsPanel({
  mode,
  currentAdminId,
  onToast,
  onMutated,
}: AdminAccountsPanelProps) {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [customers, setCustomers] = useState<AdminCustomerDirectoryItem[]>([]);
  const [sellers, setSellers] = useState<AdminSellerDirectoryItem[]>([]);

  // Detail modal state
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [customerDetail, setCustomerDetail] = useState<AdminCustomerDetailDTO | null>(null);
  const [sellerDetail, setSellerDetail] = useState<AdminSellerDetailDTO | null>(null);

  // Suspend / Reinstate confirmation modal state
  const [statusModal, setStatusModal] = useState<{
    userId: string;
    label: string;
    nextStatus: "active" | "suspended";
    expectedUpdatedAt: string;
  } | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [submittingStatus, setSubmittingStatus] = useState(false);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (mode === "customers") {
      const res = await listAdminCustomersAction({
        search: appliedSearch || undefined,
        status: statusFilter,
        page,
        limit: 12,
      });
      if (!res.success) {
        setError(res.error.message || "Failed to load customer accounts.");
      } else {
        setCustomers(res.data.items);
        setTotalCount(res.data.totalCount);
        setTotalPages(res.data.totalPages);
      }
    } else {
      const res = await listAdminSellersAction({
        search: appliedSearch || undefined,
        status: statusFilter,
        page,
        limit: 12,
      });
      if (!res.success) {
        setError(res.error.message || "Failed to load seller accounts.");
      } else {
        setSellers(res.data.items);
        setTotalCount(res.data.totalCount);
        setTotalPages(res.data.totalPages);
      }
    }
    setLoading(false);
  }, [mode, appliedSearch, statusFilter, page]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  async function openDetail(userId: string) {
    setSelectedUserId(userId);
    setDetailLoading(true);
    setCustomerDetail(null);
    setSellerDetail(null);
    if (mode === "customers") {
      const res = await getAdminCustomerDetailAction(userId);
      if (!res.success) {
        onToast(res.error.message || "Could not load customer details.", "error");
        setSelectedUserId(null);
      } else {
        setCustomerDetail(res.data);
      }
    } else {
      const res = await getAdminSellerDetailAction(userId);
      if (!res.success) {
        onToast(res.error.message || "Could not load seller details.", "error");
        setSelectedUserId(null);
      } else {
        setSellerDetail(res.data);
      }
    }
    setDetailLoading(false);
  }

  async function handleConfirmStatusChange(e: FormEvent) {
    e.preventDefault();
    if (!statusModal || !confirmChecked) return;
    setSubmittingStatus(true);
    const res = await updateAdminAccountStatusAction({
      targetUserId: statusModal.userId,
      nextStatus: statusModal.nextStatus,
      reason: statusReason.trim(),
      expectedUpdatedAt: statusModal.expectedUpdatedAt,
    });
    setSubmittingStatus(false);

    if (!res.success) {
      onToast(res.error.message || "Account status update failed.", "error");
      return;
    }

    onToast(
      `Account '${statusModal.label}' is now ${res.data.accountStatus}.`,
      "success"
    );
    setStatusModal(null);
    setStatusReason("");
    setConfirmChecked(false);
    await loadDirectory();
    if (onMutated) await onMutated();
  }

  const heading = mode === "customers" ? "Customer Account Governance" : "Seller & Showroom Team Governance";
  const subtext =
    mode === "customers"
      ? "Search marketplace customer profiles, inspect enquiry and custom request activity, and suspend or reinstate accounts with mandatory audit reasons."
      : "Review jeweller owners and showroom team members, inspect showroom memberships and roles, and enforce immediate session revocation on suspension.";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-widest" style={{ color: "var(--gold)" }}>
            {mode === "customers" ? "Customer Governance" : "Seller & Team Governance"}
          </p>
          <h2 className="text-2xl font-semibold mt-0.5" style={{ fontFamily: "var(--font-serif)" }}>
            {heading}
          </h2>
          <p className="text-xs mt-1 max-w-2xl" style={{ color: "var(--muted)" }}>
            {subtext}
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadDirectory()}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium"
          style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* Search & Status Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setAppliedSearch(search.trim());
        }}
        className="flex flex-wrap items-center gap-3 rounded-xl border p-3.5"
        style={{ background: "var(--paper)", borderColor: "var(--line)" }}
      >
        <div className="relative flex-1 min-w-[220px]">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
            style={{ color: "var(--muted)" }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              mode === "customers"
                ? "Search customer name, email, or phone..."
                : "Search seller name, email, phone, or showroom..."
            }
            aria-label="Search accounts"
            className="w-full rounded-lg border pl-9 pr-3 py-2 text-xs"
            style={{
              background: "var(--paper-2)",
              borderColor: "var(--line)",
              color: "var(--ink)",
            }}
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by account status"
          className="rounded-lg border px-3 py-2 text-xs"
          style={{
            background: "var(--paper-2)",
            borderColor: "var(--line)",
            color: "var(--ink)",
          }}
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="pending">Pending</option>
          <option value="deactivated">Deactivated</option>
        </select>

        <button
          type="submit"
          className="rounded-lg px-4 py-2 text-xs font-semibold"
          style={{ background: "var(--ink)", color: "var(--paper)" }}
        >
          Search
        </button>
        <span className="text-xs ml-auto" style={{ color: "var(--muted)" }}>
          {totalCount} account(s)
        </span>
      </form>

      {/* Error State */}
      {error && (
        <div
          className="rounded-xl border p-4 text-xs flex items-center gap-2"
          style={{ background: "var(--red-soft)", borderColor: "var(--red)", color: "var(--red)" }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Table */}
      <div
        className="rounded-xl border overflow-hidden"
        style={{ background: "var(--paper)", borderColor: "var(--line)" }}
      >
        {loading ? (
          <div className="p-10 text-center text-xs" style={{ color: "var(--muted)" }}>
            Loading {mode === "customers" ? "customer" : "seller"} directory...
          </div>
        ) : (mode === "customers" ? customers.length === 0 : sellers.length === 0) ? (
          <div className="p-10 text-center text-xs" style={{ color: "var(--muted)" }}>
            <Users className="w-6 h-6 mx-auto mb-2 opacity-50" />
            No {mode === "customers" ? "customer" : "seller"} accounts match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr
                  className="border-b uppercase text-[10px] tracking-wider"
                  style={{ background: "var(--paper-2)", borderColor: "var(--line)", color: "var(--muted)" }}
                >
                  <th className="py-3 px-4">Account</th>
                  <th className="py-3 px-4">Status</th>
                  {mode === "customers" ? (
                    <th className="py-3 px-4">Activity</th>
                  ) : (
                    <th className="py-3 px-4">Showrooms & Roles</th>
                  )}
                  <th className="py-3 px-4">Joined</th>
                  <th className="py-3 px-4 text-right">Governance Actions</th>
                </tr>
              </thead>
              <tbody>
                {mode === "customers"
                  ? customers.map((c) => {
                      const isSuspended = c.accountStatus === "suspended";
                      return (
                        <tr
                          key={c.id}
                          className="border-b last:border-b-0"
                          style={{ borderColor: "var(--line)" }}
                        >
                          <td className="py-3 px-4">
                            <p className="font-semibold">{c.displayName || "Unnamed Customer"}</p>
                            <p style={{ color: "var(--muted)" }}>
                              {c.email || "No email"} {c.phone ? `· ${c.phone}` : ""}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase"
                              style={{
                                background: isSuspended ? "var(--red-soft)" : "var(--green-soft)",
                                color: isSuspended ? "var(--red)" : "var(--green)",
                              }}
                            >
                              {c.accountStatus}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <span>{c.enquiryCount} enquiries</span> ·{" "}
                            <span>{c.customRequestCount} custom requests</span>
                            {c.reportCount > 0 && (
                              <span className="ml-1 font-semibold" style={{ color: "var(--burgundy)" }}>
                                · {c.reportCount} report(s)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4" style={{ color: "var(--muted)" }}>
                            {niceDate(c.createdAt)}
                          </td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openDetail(c.id)}
                              className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-medium"
                              style={{ borderColor: "var(--line-strong)" }}
                            >
                              <Eye className="w-3 h-3" />
                              Inspect
                            </button>
                            {c.id !== currentAdminId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStatusModal({
                                    userId: c.id,
                                    label: c.displayName || c.email || c.id,
                                    nextStatus: isSuspended ? "active" : "suspended",
                                    expectedUpdatedAt: c.updatedAt,
                                  });
                                  setStatusReason("");
                                  setConfirmChecked(false);
                                }}
                                className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-semibold"
                                style={{
                                  borderColor: isSuspended ? "var(--green)" : "var(--red)",
                                  color: isSuspended ? "var(--green)" : "var(--red)",
                                  background: isSuspended ? "var(--green-soft)" : "var(--red-soft)",
                                }}
                              >
                                {isSuspended ? (
                                  <>
                                    <UserCheck className="w-3 h-3" />
                                    Reinstate
                                  </>
                                ) : (
                                  <>
                                    <Ban className="w-3 h-3" />
                                    Suspend
                                  </>
                                )}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  : sellers.map((s) => {
                      const isSuspended = s.accountStatus === "suspended";
                      return (
                        <tr
                          key={s.id}
                          className="border-b last:border-b-0"
                          style={{ borderColor: "var(--line)" }}
                        >
                          <td className="py-3 px-4">
                            <p className="font-semibold">{s.displayName || "Unnamed Seller"}</p>
                            <p style={{ color: "var(--muted)" }}>
                              {s.email || "No email"} {s.phone ? `· ${s.phone}` : ""}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase"
                              style={{
                                background: isSuspended ? "var(--red-soft)" : "var(--green-soft)",
                                color: isSuspended ? "var(--red)" : "var(--green)",
                              }}
                            >
                              {s.accountStatus}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap gap-1.5">
                              {s.memberships.map((m) => (
                                <span
                                  key={m.id}
                                  className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px]"
                                  style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                                >
                                  <Store className="w-3 h-3" style={{ color: "var(--gold)" }} />
                                  <strong>{m.shopName}</strong> ({m.role} · {m.status})
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-3 px-4" style={{ color: "var(--muted)" }}>
                            {niceDate(s.createdAt)}
                          </td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openDetail(s.id)}
                              className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-medium"
                              style={{ borderColor: "var(--line-strong)" }}
                            >
                              <Eye className="w-3 h-3" />
                              Inspect
                            </button>
                            {s.id !== currentAdminId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStatusModal({
                                    userId: s.id,
                                    label: s.displayName || s.email || s.id,
                                    nextStatus: isSuspended ? "active" : "suspended",
                                    expectedUpdatedAt: s.updatedAt,
                                  });
                                  setStatusReason("");
                                  setConfirmChecked(false);
                                }}
                                className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-semibold"
                                style={{
                                  borderColor: isSuspended ? "var(--green)" : "var(--red)",
                                  color: isSuspended ? "var(--green)" : "var(--red)",
                                  background: isSuspended ? "var(--green-soft)" : "var(--red-soft)",
                                }}
                              >
                                {isSuspended ? (
                                  <>
                                    <UserCheck className="w-3 h-3" />
                                    Reinstate
                                  </>
                                ) : (
                                  <>
                                    <Ban className="w-3 h-3" />
                                    Suspend
                                  </>
                                )}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs">
          <span style={{ color: "var(--muted)" }}>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 disabled:opacity-40"
              style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 disabled:opacity-40"
              style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Detail Inspection Modal */}
      {selectedUserId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(28, 25, 23, 0.55)" }}
          role="dialog"
          aria-modal="true"
          aria-label="Account Governance Detail"
        >
          <div
            className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-xl border p-6"
            style={{ background: "var(--paper)", borderColor: "var(--line-strong)", color: "var(--ink)" }}
          >
            <div className="flex items-start justify-between pb-3 border-b" style={{ borderColor: "var(--line)" }}>
              <div>
                <p className="text-xs uppercase tracking-widest" style={{ color: "var(--gold)" }}>
                  {mode === "customers" ? "Customer Dossier" : "Seller & Team Dossier"}
                </p>
                <h3 className="text-xl font-semibold mt-0.5" style={{ fontFamily: "var(--font-serif)" }}>
                  {customerDetail?.displayName ||
                    sellerDetail?.displayName ||
                    customerDetail?.email ||
                    sellerDetail?.email ||
                    "Loading account..."}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUserId(null)}
                aria-label="Close detail"
                className="rounded-lg p-1.5 border"
                style={{ borderColor: "var(--line)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {detailLoading ? (
              <div className="py-10 text-center text-xs" style={{ color: "var(--muted)" }}>
                Loading account activity and administrative audit history...
              </div>
            ) : customerDetail ? (
              <div className="mt-4 space-y-4 text-xs">
                <div
                  className="rounded-lg border p-3.5 grid grid-cols-2 md:grid-cols-4 gap-3"
                  style={{ background: "var(--paper-2)", borderColor: "var(--line)" }}
                >
                  <div>
                    <span style={{ color: "var(--muted)" }}>Email</span>
                    <p className="font-medium mt-0.5">{customerDetail.email || "—"}</p>
                  </div>
                  <div>
                    <span style={{ color: "var(--muted)" }}>Phone</span>
                    <p className="font-medium mt-0.5">{customerDetail.phone || "—"}</p>
                  </div>
                  <div>
                    <span style={{ color: "var(--muted)" }}>Status</span>
                    <p className="font-semibold uppercase mt-0.5">{customerDetail.accountStatus}</p>
                  </div>
                  <div>
                    <span style={{ color: "var(--muted)" }}>Created</span>
                    <p className="font-medium mt-0.5">{niceDate(customerDetail.createdAt)}</p>
                  </div>
                </div>

                <div>
                  <h4 className="font-semibold mb-2">
                    Recent Enquiries ({customerDetail.recentEnquiries.length})
                  </h4>
                  {customerDetail.recentEnquiries.length === 0 ? (
                    <p style={{ color: "var(--muted)" }}>No enquiries submitted.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {customerDetail.recentEnquiries.map((e) => (
                        <div
                          key={e.id}
                          className="rounded border px-3 py-2 flex justify-between gap-2"
                          style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                        >
                          <span>
                            <strong>{e.referenceNumber}</strong> · {e.shopName} ({e.enquiryType})
                          </span>
                          <span className="uppercase font-semibold">{e.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="font-semibold mb-2">
                    Custom Jewellery Requests ({customerDetail.recentCustomRequests.length})
                  </h4>
                  {customerDetail.recentCustomRequests.length === 0 ? (
                    <p style={{ color: "var(--muted)" }}>No custom requests submitted.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {customerDetail.recentCustomRequests.map((c) => (
                        <div
                          key={c.id}
                          className="rounded border px-3 py-2 flex justify-between gap-2"
                          style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                        >
                          <span>
                            <strong>{c.referenceNumber}</strong> · {c.jewelleryType || "Custom piece"}
                          </span>
                          <span className="uppercase font-semibold">{c.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="font-semibold flex items-center gap-1.5 mb-2">
                    <History className="w-3.5 h-3.5" style={{ color: "var(--gold)" }} />
                    Account Governance History ({customerDetail.auditHistory.length})
                  </h4>
                  {customerDetail.auditHistory.length === 0 ? (
                    <p style={{ color: "var(--muted)" }}>No administrative actions recorded.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {customerDetail.auditHistory.map((h) => (
                        <div
                          key={h.id}
                          className="rounded border px-3 py-2 flex justify-between gap-2"
                          style={{ borderColor: "var(--line)" }}
                        >
                          <div>
                            <span className="font-mono font-semibold">{h.action}</span>
                            {h.reason && <p className="mt-0.5">{h.reason}</p>}
                          </div>
                          <span style={{ color: "var(--muted)" }}>{niceDate(h.createdAt)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : sellerDetail ? (
              <div className="mt-4 space-y-4 text-xs">
                <div
                  className="rounded-lg border p-3.5 grid grid-cols-2 md:grid-cols-4 gap-3"
                  style={{ background: "var(--paper-2)", borderColor: "var(--line)" }}
                >
                  <div>
                    <span style={{ color: "var(--muted)" }}>Email</span>
                    <p className="font-medium mt-0.5">{sellerDetail.email || "—"}</p>
                  </div>
                  <div>
                    <span style={{ color: "var(--muted)" }}>Phone</span>
                    <p className="font-medium mt-0.5">{sellerDetail.phone || "—"}</p>
                  </div>
                  <div>
                    <span style={{ color: "var(--muted)" }}>Account Status</span>
                    <p className="font-semibold uppercase mt-0.5">{sellerDetail.accountStatus}</p>
                  </div>
                  <div>
                    <span style={{ color: "var(--muted)" }}>Created</span>
                    <p className="font-medium mt-0.5">{niceDate(sellerDetail.createdAt)}</p>
                  </div>
                </div>

                <div>
                  <h4 className="font-semibold mb-2">
                    Showroom Memberships ({sellerDetail.memberships.length})
                  </h4>
                  <div className="space-y-2">
                    {sellerDetail.memberships.map((m) => (
                      <div
                        key={m.id}
                        className="rounded border px-3 py-2 flex flex-wrap justify-between gap-2"
                        style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                      >
                        <div>
                          <p className="font-semibold">{m.shopName}</p>
                          <p style={{ color: "var(--muted)" }}>
                            Showroom status: {m.shopVerificationStatus} / {m.shopSellingStatus}
                          </p>
                        </div>
                        <span className="uppercase font-semibold">
                          {m.role} · {m.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="font-semibold flex items-center gap-1.5 mb-2">
                    <History className="w-3.5 h-3.5" style={{ color: "var(--gold)" }} />
                    Account Governance History ({sellerDetail.auditHistory.length})
                  </h4>
                  {sellerDetail.auditHistory.length === 0 ? (
                    <p style={{ color: "var(--muted)" }}>No administrative actions recorded.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {sellerDetail.auditHistory.map((h) => (
                        <div
                          key={h.id}
                          className="rounded border px-3 py-2 flex justify-between gap-2"
                          style={{ borderColor: "var(--line)" }}
                        >
                          <div>
                            <span className="font-mono font-semibold">{h.action}</span>
                            {h.reason && <p className="mt-0.5">{h.reason}</p>}
                          </div>
                          <span style={{ color: "var(--muted)" }}>{niceDate(h.createdAt)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Suspend / Reinstate Confirmation Modal */}
      {statusModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(28, 25, 23, 0.55)" }}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Account Status Change"
        >
          <div
            className="w-full max-w-lg rounded-xl border p-6 space-y-4"
            style={{ background: "var(--paper)", borderColor: "var(--line-strong)", color: "var(--ink)" }}
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs uppercase tracking-widest" style={{ color: "var(--burgundy)" }}>
                  Account Governance Action
                </p>
                <h3 className="text-lg font-semibold mt-0.5" style={{ fontFamily: "var(--font-serif)" }}>
                  {statusModal.nextStatus === "suspended" ? "Suspend Account" : "Reinstate Account"}:{" "}
                  {statusModal.label}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setStatusModal(null)}
                aria-label="Close confirmation dialog"
                className="p-1 rounded border"
                style={{ borderColor: "var(--line)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {statusModal.nextStatus === "suspended" && (
              <div
                className="rounded-lg border p-3 text-xs"
                style={{ background: "var(--red-soft)", borderColor: "var(--red)", color: "var(--red)" }}
              >
                Suspending this account immediately blocks existing active sessions across all Server
                Actions, protected routes, private document endpoints, and PostgreSQL RLS policies.
              </div>
            )}

            <form onSubmit={handleConfirmStatusChange} className="space-y-3">
              <div>
                <label
                  htmlFor="account-status-reason"
                  className="block text-xs font-semibold mb-1"
                >
                  Mandatory Administrative Reason (min. 5 characters)
                </label>
                <textarea
                  id="account-status-reason"
                  required
                  minLength={5}
                  rows={3}
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Provide the policy basis or incident reference for this action..."
                  className="w-full rounded-lg border px-3 py-2 text-xs"
                  style={{
                    background: "var(--paper-2)",
                    borderColor: "var(--line-strong)",
                    color: "var(--ink)",
                  }}
                />
              </div>

              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  onChange={(e) => setConfirmChecked(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I confirm changing <strong>{statusModal.label}</strong> to{" "}
                  <strong>{statusModal.nextStatus.toUpperCase()}</strong> and recording this in the
                  immutable platform audit log.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStatusModal(null)}
                  className="rounded-md border px-3 py-2 text-xs"
                  style={{ borderColor: "var(--line-strong)" }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingStatus || statusReason.trim().length < 5 || !confirmChecked}
                  className="rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
                  style={{
                    background:
                      statusModal.nextStatus === "suspended" ? "var(--red)" : "var(--green)",
                    color: "#ffffff",
                  }}
                >
                  {submittingStatus
                    ? "Applying..."
                    : statusModal.nextStatus === "suspended"
                    ? "Confirm Suspension"
                    : "Confirm Reinstatement"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

