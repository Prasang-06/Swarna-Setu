"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Edit3,
  FileText,
  ImageOff,
  Lock,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Store,
  Package,
  X,
} from "lucide-react";
import {
  getAdminPlatformSettingsWorkspaceAction,
  listAdminContentGovernanceItemsAction,
  moderateAdminContentAction,
  searchAdminAuditLogsAction,
  updateAdminPlatformSettingAction,
  updateAdminPortalMaintenanceAction,
  type AdminAuditSearchItem,
  type AdminContentModerationItem,
  type AdminPlatformSettingsWorkspaceDTO,
} from "@/actions/admin-governance";
import { exportRowsToCsv, niceDate, PLACEHOLDER_JEWELLERY_IMAGE } from "@/lib/catalogue/formatters";

interface PanelCallbacks {
  onToast: (message: string, tone?: "success" | "error" | "info") => void;
  onMutated?: () => Promise<void> | void;
}

// =============================================================================
// 1. ADMINISTRATIVE CONTENT MODERATION PANEL
// =============================================================================

export function AdminContentModerationPanel({ onToast, onMutated }: PanelCallbacks) {
  const [entityType, setEntityType] = useState<"product" | "shop">("product");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<AdminContentModerationItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [editModal, setEditModal] = useState<{
    item: AdminContentModerationItem;
    field: "title" | "description" | "displayName" | "clear_logo" | "clear_banner" | "remove_image";
    initialValue: string;
    imageId?: string;
  } | null>(null);
  const [updatedValue, setUpdatedValue] = useState("");
  const [reason, setReason] = useState("");
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await listAdminContentGovernanceItemsAction({
      entityType,
      search: appliedSearch || undefined,
      page,
      limit: 10,
    });
    if (!res.success) {
      setError(res.error.message || "Failed to load content items.");
    } else {
      setItems(res.data.items);
      setTotalCount(res.data.totalCount);
      setTotalPages(res.data.totalPages);
    }
    setLoading(false);
  }, [entityType, appliedSearch, page]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  async function handleConfirmModeration(e: FormEvent) {
    e.preventDefault();
    if (!editModal || !confirmChecked) return;
    setSubmitting(true);

    const payload =
      editModal.item.entityType === "product"
        ? {
            entityType: "product" as const,
            entityId: editModal.item.entityId,
            field: editModal.field as "title" | "description" | "remove_image",
            updatedValue:
              editModal.field === "remove_image" ? undefined : updatedValue,
            imageId: editModal.imageId,
            reason: reason.trim(),
            expectedUpdatedAt: editModal.item.updatedAt,
          }
        : {
            entityType: "shop" as const,
            entityId: editModal.item.entityId,
            field: editModal.field as "displayName" | "description" | "clear_logo" | "clear_banner",
            updatedValue:
              editModal.field === "clear_logo" || editModal.field === "clear_banner"
                ? undefined
                : updatedValue,
            reason: reason.trim(),
            expectedUpdatedAt: editModal.item.updatedAt,
          };

    const res = await moderateAdminContentAction(payload);
    setSubmitting(false);

    if (!res.success) {
      onToast(res.error.message || "Content moderation failed.", "error");
      return;
    }

    onToast(
      `Moderated ${editModal.item.entityType} field '${editModal.field}' with immutable audit trail.`,
      "success"
    );
    setEditModal(null);
    setReason("");
    setConfirmChecked(false);
    await loadItems();
    if (onMutated) await onMutated();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-widest" style={{ color: "var(--gold)" }}>
            Controlled Content Governance
          </p>
          <h2 className="text-2xl font-semibold mt-0.5" style={{ fontFamily: "var(--font-serif)" }}>
            Marketplace Content Moderation
          </h2>
          <p className="text-xs mt-1 max-w-2xl" style={{ color: "var(--muted)" }}>
            Review and remediate publicly displayed product titles, descriptions, photographs, and
            showroom profile copy, logos, and banners. Pricing, stock, weights, slugs, and ownership
            are strictly protected from modification.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setEntityType("product");
              setPage(1);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold"
            style={{
              background: entityType === "product" ? "var(--burgundy)" : "var(--paper)",
              color: entityType === "product" ? "#ffffff" : "var(--ink)",
              borderColor: entityType === "product" ? "var(--burgundy)" : "var(--line-strong)",
            }}
          >
            <Package className="w-3.5 h-3.5" />
            Product Listings
          </button>
          <button
            type="button"
            onClick={() => {
              setEntityType("shop");
              setPage(1);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold"
            style={{
              background: entityType === "shop" ? "var(--burgundy)" : "var(--paper)",
              color: entityType === "shop" ? "#ffffff" : "var(--ink)",
              borderColor: entityType === "shop" ? "var(--burgundy)" : "var(--line-strong)",
            }}
          >
            <Store className="w-3.5 h-3.5" />
            Showroom Profiles
          </button>
        </div>
      </div>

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
              entityType === "product"
                ? "Search product title, description, or showroom..."
                : "Search showroom name, slug, or description..."
            }
            className="w-full rounded-lg border pl-9 pr-3 py-2 text-xs"
            style={{ background: "var(--paper-2)", borderColor: "var(--line)", color: "var(--ink)" }}
          />
        </div>
        <button
          type="submit"
          className="rounded-lg px-4 py-2 text-xs font-semibold"
          style={{ background: "var(--ink)", color: "var(--paper)" }}
        >
          Search
        </button>
        <span className="text-xs ml-auto" style={{ color: "var(--muted)" }}>
          {totalCount} record(s)
        </span>
      </form>

      {error && (
        <div
          className="rounded-xl border p-4 text-xs flex items-center gap-2"
          style={{ background: "var(--red-soft)", borderColor: "var(--red)", color: "var(--red)" }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="py-10 text-center text-xs" style={{ color: "var(--muted)" }}>
          Loading {entityType} content for moderation...
        </div>
      ) : items.length === 0 ? (
        <div
          className="rounded-xl border p-10 text-center text-xs"
          style={{ background: "var(--paper)", borderColor: "var(--line)", color: "var(--muted)" }}
        >
          No {entityType} records found for this query.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {items.map((item) => (
            <div
              key={`${item.entityType}-${item.entityId}`}
              className="rounded-xl border p-4 space-y-3"
              style={{ background: "var(--paper)", borderColor: "var(--line)" }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-wider" style={{ color: "var(--gold)" }}>
                    {item.shopName} · {item.status}
                  </p>
                  <h3 className="text-sm font-semibold mt-0.5 truncate">{item.title}</h3>
                  <p className="text-xs mt-1 line-clamp-3" style={{ color: "var(--muted)" }}>
                    {item.description || "No public description."}
                  </p>
                </div>
                {item.mediaPreviewUrl && (
                  <img
                    src={item.mediaPreviewUrl || PLACEHOLDER_JEWELLERY_IMAGE}
                    alt={item.title}
                    className="w-16 h-16 rounded-lg object-cover border shrink-0"
                    style={{ borderColor: "var(--line)" }}
                  />
                )}
              </div>

              {item.entityType === "product" && item.images && item.images.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {item.images.map((img) => (
                    <div
                      key={img.id}
                      className="flex items-center gap-1.5 rounded border px-2 py-1 text-[11px]"
                      style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                    >
                      <span>{img.isPrimary ? "Primary photo" : "Gallery photo"}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditModal({
                            item,
                            field: "remove_image",
                            initialValue: "",
                            imageId: img.id,
                          });
                          setUpdatedValue("");
                          setReason("");
                          setConfirmChecked(false);
                        }}
                        className="inline-flex items-center gap-0.5 font-semibold"
                        style={{ color: "var(--red)" }}
                      >
                        <ImageOff className="w-3 h-3" />
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-2 border-t" style={{ borderColor: "var(--line)" }}>
                {item.entityType === "product" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditModal({ item, field: "title", initialValue: item.title });
                        setUpdatedValue(item.title);
                        setReason("");
                        setConfirmChecked(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium"
                      style={{ borderColor: "var(--line-strong)" }}
                    >
                      <Edit3 className="w-3 h-3" />
                      Moderate Title
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditModal({
                          item,
                          field: "description",
                          initialValue: item.description || "",
                        });
                        setUpdatedValue(item.description || "");
                        setReason("");
                        setConfirmChecked(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium"
                      style={{ borderColor: "var(--line-strong)" }}
                    >
                      <Edit3 className="w-3 h-3" />
                      Moderate Description
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditModal({ item, field: "displayName", initialValue: item.title });
                        setUpdatedValue(item.title);
                        setReason("");
                        setConfirmChecked(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium"
                      style={{ borderColor: "var(--line-strong)" }}
                    >
                      <Edit3 className="w-3 h-3" />
                      Moderate Name
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditModal({
                          item,
                          field: "description",
                          initialValue: item.description || "",
                        });
                        setUpdatedValue(item.description || "");
                        setReason("");
                        setConfirmChecked(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium"
                      style={{ borderColor: "var(--line-strong)" }}
                    >
                      <Edit3 className="w-3 h-3" />
                      Moderate Description
                    </button>
                    {item.mediaPreviewUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditModal({ item, field: "clear_logo", initialValue: "" });
                          setUpdatedValue("");
                          setReason("");
                          setConfirmChecked(false);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold"
                        style={{ borderColor: "var(--red)", color: "var(--red)" }}
                      >
                        <ImageOff className="w-3 h-3" />
                        Remove Logo
                      </button>
                    )}
                    {item.secondaryMediaUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditModal({ item, field: "clear_banner", initialValue: "" });
                          setUpdatedValue("");
                          setReason("");
                          setConfirmChecked(false);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold"
                        style={{ borderColor: "var(--red)", color: "var(--red)" }}
                      >
                        <ImageOff className="w-3 h-3" />
                        Remove Banner
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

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
              className="rounded-md border px-3 py-1.5 disabled:opacity-40"
              style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-md border px-3 py-1.5 disabled:opacity-40"
              style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Controlled Content Edit Modal */}
      {editModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(28, 25, 23, 0.55)" }}
          role="dialog"
          aria-modal="true"
          aria-label="Controlled Content Moderation"
        >
          <div
            className="w-full max-w-lg rounded-xl border p-6 space-y-4"
            style={{ background: "var(--paper)", borderColor: "var(--line-strong)", color: "var(--ink)" }}
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs uppercase tracking-widest" style={{ color: "var(--burgundy)" }}>
                  Controlled Content Takeover
                </p>
                <h3 className="text-lg font-semibold mt-0.5" style={{ fontFamily: "var(--font-serif)" }}>
                  {editModal.item.title} — <code>{editModal.field}</code>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditModal(null)}
                aria-label="Close modal"
                className="p-1 rounded border"
                style={{ borderColor: "var(--line)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmModeration} className="space-y-3">
              {editModal.field !== "clear_logo" &&
                editModal.field !== "clear_banner" &&
                editModal.field !== "remove_image" && (
                  <div>
                    <label
                      htmlFor="content-mod-value"
                      className="block text-xs font-semibold mb-1"
                    >
                      Updated Value
                    </label>
                    {editModal.field === "description" ? (
                      <textarea
                        id="content-mod-value"
                        rows={4}
                        value={updatedValue}
                        onChange={(e) => setUpdatedValue(e.target.value)}
                        className="w-full rounded-lg border px-3 py-2 text-xs"
                        style={{
                          background: "var(--paper-2)",
                          borderColor: "var(--line-strong)",
                          color: "var(--ink)",
                        }}
                      />
                    ) : (
                      <input
                        id="content-mod-value"
                        type="text"
                        required
                        value={updatedValue}
                        onChange={(e) => setUpdatedValue(e.target.value)}
                        className="w-full rounded-lg border px-3 py-2 text-xs"
                        style={{
                          background: "var(--paper-2)",
                          borderColor: "var(--line-strong)",
                          color: "var(--ink)",
                        }}
                      />
                    )}
                  </div>
                )}

              <div>
                <label
                  htmlFor="content-mod-reason"
                  className="block text-xs font-semibold mb-1"
                >
                  Mandatory Moderation Reason (min. 5 characters)
                </label>
                <textarea
                  id="content-mod-reason"
                  rows={3}
                  required
                  minLength={5}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Document policy violation or content remediation reason..."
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
                  I confirm this controlled edit; both previous and updated values will be preserved
                  in the immutable platform audit log.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditModal(null)}
                  className="rounded-md border px-3 py-2 text-xs"
                  style={{ borderColor: "var(--line-strong)" }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || reason.trim().length < 5 || !confirmChecked}
                  className="rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
                  style={{ background: "var(--burgundy)", color: "#ffffff" }}
                >
                  {submitting ? "Saving..." : "Apply Moderated Edit"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// =============================================================================
// 2. SEARCHABLE, PAGINATED IMMUTABLE AUDIT LOG EXPLORER
// =============================================================================

export function AdminAuditExplorerPanel({ onToast }: { onToast: PanelCallbacks["onToast"] }) {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [entityType, setEntityType] = useState("all");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<AdminAuditSearchItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await searchAdminAuditLogsAction({
      search: appliedSearch || undefined,
      entityType,
      page,
      limit: 20,
    });
    if (!res.success) {
      setError(res.error.message || "Failed to load audit logs.");
    } else {
      setLogs(res.data.items);
      setTotalCount(res.data.totalCount);
      setTotalPages(res.data.totalPages);
    }
    setLoading(false);
  }, [appliedSearch, entityType, page]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  function handleExportCsv() {
    exportRowsToCsv(
      `aurivon-audit-logs-page-${page}.csv`,
      ["Timestamp", "Action", "Entity Type", "Entity ID", "Actor", "Actor Role", "Showroom", "Reason"],
      logs.map((l) => [
        l.createdAt,
        l.action,
        l.entityType,
        l.entityId,
        l.actorName || l.actorEmail || l.actorId || "System",
        l.actorRole || "",
        l.shopName || "",
        l.reason || "",
      ])
    );
    onToast("Exported current page of audit records to CSV.", "info");
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-widest" style={{ color: "var(--gold)" }}>
            Append-Only Accountability Ledger
          </p>
          <h2 className="text-2xl font-semibold mt-0.5" style={{ fontFamily: "var(--font-serif)" }}>
            Immutable Platform Audit Logs
          </h2>
          <p className="text-xs mt-1" style={{ color: "var(--muted)" }}>
            Protected by PostgreSQL append-only triggers and ON DELETE RESTRICT foreign keys. Records
            cannot be edited or deleted by any administrator.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium disabled:opacity-40"
            style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
          >
            <Download className="w-3.5 h-3.5" />
            Export Page CSV
          </button>
          <button
            type="button"
            onClick={() => loadLogs()}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium"
            style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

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
            placeholder="Search action, actor name/email, showroom, entity ID, or reason..."
            className="w-full rounded-lg border pl-9 pr-3 py-2 text-xs"
            style={{ background: "var(--paper-2)", borderColor: "var(--line)", color: "var(--ink)" }}
          />
        </div>
        <select
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by entity type"
          className="rounded-lg border px-3 py-2 text-xs"
          style={{ background: "var(--paper-2)", borderColor: "var(--line)", color: "var(--ink)" }}
        >
          <option value="all">All Entities</option>
          <option value="shop">Showrooms</option>
          <option value="shop_kyc_document">KYC Documents</option>
          <option value="product">Products</option>
          <option value="profile">User Accounts</option>
          <option value="enquiry_report">Engagement Reports</option>
          <option value="platform_setting">Platform Settings</option>
          <option value="portal_maintenance_state">Portal Maintenance</option>
        </select>
        <button
          type="submit"
          className="rounded-lg px-4 py-2 text-xs font-semibold"
          style={{ background: "var(--ink)", color: "var(--paper)" }}
        >
          Filter
        </button>
        <span className="text-xs ml-auto" style={{ color: "var(--muted)" }}>
          {totalCount} record(s)
        </span>
      </form>

      {error && (
        <div
          className="rounded-xl border p-4 text-xs flex items-center gap-2"
          style={{ background: "var(--red-soft)", borderColor: "var(--red)", color: "var(--red)" }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div
        className="rounded-xl border overflow-hidden"
        style={{ background: "var(--paper)", borderColor: "var(--line)" }}
      >
        {loading ? (
          <div className="p-10 text-center text-xs" style={{ color: "var(--muted)" }}>
            Loading immutable audit trail...
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-xs" style={{ color: "var(--muted)" }}>
            <FileText className="w-6 h-6 mx-auto mb-2 opacity-50" />
            No audit events match your filters.
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: "var(--line)" }}>
            {logs.map((log) => {
              const isExpanded = expandedId === log.id;
              const hasDiff = Boolean(log.beforeState || log.afterState);
              return (
                <div key={log.id} className="p-3.5 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="font-mono font-semibold px-2 py-0.5 rounded"
                          style={{ background: "var(--gold-soft)", color: "var(--gold-dark)" }}
                        >
                          {log.action}
                        </span>
                        <span className="uppercase text-[10px] font-semibold" style={{ color: "var(--muted)" }}>
                          {log.entityType}
                        </span>
                        <code className="text-[11px]" style={{ color: "var(--muted)" }}>
                          {log.entityId.slice(0, 12)}…
                        </code>
                        {log.shopName && (
                          <span className="font-medium">· {log.shopName}</span>
                        )}
                      </div>
                      {log.reason && <p className="mt-1">{log.reason}</p>}
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      <p className="font-medium">
                        {log.actorName || log.actorEmail || "System"}{" "}
                        {log.actorRole && (
                          <span style={{ color: "var(--muted)" }}>({log.actorRole})</span>
                        )}
                      </p>
                      <p style={{ color: "var(--muted)" }}>{niceDate(log.createdAt)}</p>
                      {hasDiff && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : log.id)}
                          className="inline-flex items-center gap-1 font-semibold mt-1"
                          style={{ color: "var(--burgundy)" }}
                        >
                          {isExpanded ? (
                            <>
                              Hide State Diff <ChevronUp className="w-3 h-3" />
                            </>
                          ) : (
                            <>
                              Inspect Before/After <ChevronDown className="w-3 h-3" />
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && hasDiff && (
                    <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div
                        className="rounded-lg border p-2.5"
                        style={{ background: "var(--paper-2)", borderColor: "var(--line)" }}
                      >
                        <p className="text-[10px] font-semibold uppercase mb-1" style={{ color: "var(--muted)" }}>
                          Before State
                        </p>
                        <pre className="text-[11px] overflow-x-auto whitespace-pre-wrap break-all">
                          {JSON.stringify(log.beforeState ?? {}, null, 2)}
                        </pre>
                      </div>
                      <div
                        className="rounded-lg border p-2.5"
                        style={{ background: "var(--paper-2)", borderColor: "var(--line)" }}
                      >
                        <p className="text-[10px] font-semibold uppercase mb-1" style={{ color: "var(--muted)" }}>
                          After State
                        </p>
                        <pre className="text-[11px] overflow-x-auto whitespace-pre-wrap break-all">
                          {JSON.stringify(log.afterState ?? {}, null, 2)}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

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
    </div>
  );
}

// =============================================================================
// 3. PLATFORM SETTINGS, PORTAL MAINTENANCE & RBAC PERMISSIONS PANEL
// =============================================================================

export function AdminPlatformSettingsPanel({ onToast, onMutated }: PanelCallbacks) {
  const [workspace, setWorkspace] = useState<AdminPlatformSettingsWorkspaceDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [maintModal, setMaintModal] = useState<{
    portalCode: "customer" | "jeweller" | "admin";
    nextState: boolean;
    currentMessage: string;
  } | null>(null);
  const [maintMessage, setMaintMessage] = useState("");
  const [maintReason, setMaintReason] = useState("");
  const [maintConfirm, setMaintConfirm] = useState(false);
  const [savingMaint, setSavingMaint] = useState(false);

  const [settingModal, setSettingModal] = useState<{
    key:
      | "platform.info"
      | "catalogue.inventory_policy"
      | "onboarding.kyc_policy"
      | "homepage.merchandising";
    jsonText: string;
  } | null>(null);
  const [settingReason, setSettingReason] = useState("");
  const [savingSetting, setSavingSetting] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await getAdminPlatformSettingsWorkspaceAction();
    if (!res.success) {
      setError(res.error.message || "Failed to load platform settings.");
    } else {
      setWorkspace(res.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  async function handleSaveMaintenance(e: FormEvent) {
    e.preventDefault();
    if (!maintModal || !maintConfirm) return;
    setSavingMaint(true);
    const res = await updateAdminPortalMaintenanceAction({
      portalCode: maintModal.portalCode,
      isMaintenance: maintModal.nextState,
      message: maintMessage.trim() || null,
      reason: maintReason.trim(),
    });
    setSavingMaint(false);

    if (!res.success) {
      onToast(res.error.message || "Failed to update portal maintenance state.", "error");
      return;
    }

    onToast(
      `Portal '${maintModal.portalCode}' maintenance mode set to ${res.data.isMaintenance ? "ON" : "OFF"}.`,
      "success"
    );
    setMaintModal(null);
    await loadWorkspace();
    if (onMutated) await onMutated();
  }

  async function handleSaveSetting(e: FormEvent) {
    e.preventDefault();
    if (!settingModal) return;
    let parsedJson: Record<string, unknown>;
    try {
      parsedJson = JSON.parse(settingModal.jsonText);
      if (!parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)) {
        onToast("Setting value must be a valid JSON object.", "error");
        return;
      }
    } catch {
      onToast("Invalid JSON syntax. Please verify formatting.", "error");
      return;
    }

    setSavingSetting(true);
    const res = await updateAdminPlatformSettingAction({
      key: settingModal.key,
      value: parsedJson,
      reason: settingReason.trim(),
    });
    setSavingSetting(false);

    if (!res.success) {
      onToast(res.error.message || "Failed to update platform setting.", "error");
      return;
    }

    onToast(`Updated '${settingModal.key}' with immutable audit log.`, "success");
    setSettingModal(null);
    await loadWorkspace();
    if (onMutated) await onMutated();
  }

  const canManageSettings = Boolean(
    workspace?.callerPermissions.includes("platform.settings.manage") ||
      workspace?.callerPermissions.includes("platform.admin")
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-widest" style={{ color: "var(--gold)" }}>
            Platform Controls & Governance Policies
          </p>
          <h2 className="text-2xl font-semibold mt-0.5" style={{ fontFamily: "var(--font-serif)" }}>
            Platform Settings & RBAC Matrix
          </h2>
          <p className="text-xs mt-1 max-w-2xl" style={{ color: "var(--muted)" }}>
            Inspect non-secret platform policies, control per-portal maintenance states, and review
            least-privilege administrative role permissions. Secret keys are never exposed here.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadWorkspace()}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium"
          style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {error && (
        <div
          className="rounded-xl border p-4 text-xs flex items-center gap-2"
          style={{ background: "var(--red-soft)", borderColor: "var(--red)", color: "var(--red)" }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading || !workspace ? (
        <div className="py-10 text-center text-xs" style={{ color: "var(--muted)" }}>
          Loading platform configuration and role permission matrix...
        </div>
      ) : (
        <>
          {/* Per-Portal Maintenance Controls */}
          <section
            className="rounded-xl border p-5 space-y-3"
            style={{ background: "var(--paper)", borderColor: "var(--line)" }}
          >
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Settings className="w-4 h-4" style={{ color: "var(--gold)" }} />
              Emergency Portal Maintenance Controls
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {workspace.maintenanceStates.map((m) => (
                <div
                  key={m.portalCode}
                  className="rounded-lg border p-4 space-y-2 text-xs"
                  style={{
                    borderColor: m.isMaintenance ? "var(--red)" : "var(--line)",
                    background: m.isMaintenance ? "var(--red-soft)" : "var(--paper-2)",
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold uppercase tracking-wider">
                      {m.portalCode} Portal
                    </span>
                    <span
                      className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase"
                      style={{
                        background: m.isMaintenance ? "var(--red)" : "var(--green-soft)",
                        color: m.isMaintenance ? "#ffffff" : "var(--green)",
                      }}
                    >
                      {m.isMaintenance ? "Maintenance ON" : "Operational"}
                    </span>
                  </div>
                  <p style={{ color: "var(--muted)" }}>
                    {m.message || "No maintenance banner configured."}
                  </p>
                  {canManageSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        setMaintModal({
                          portalCode: m.portalCode,
                          nextState: !m.isMaintenance,
                          currentMessage: m.message || "",
                        });
                        setMaintMessage(m.message || "");
                        setMaintReason("");
                        setMaintConfirm(false);
                      }}
                      className="mt-2 rounded-md border px-3 py-1.5 text-xs font-semibold"
                      style={{
                        borderColor: "var(--line-strong)",
                        background: "var(--paper)",
                        color: "var(--ink)",
                      }}
                    >
                      {m.isMaintenance ? "Disable Maintenance" : "Enable Maintenance"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Controlled Non-Secret Platform Settings */}
          <section
            className="rounded-xl border p-5 space-y-3"
            style={{ background: "var(--paper)", borderColor: "var(--line)" }}
          >
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Lock className="w-4 h-4" style={{ color: "var(--gold)" }} />
              Controlled Platform Policies ({workspace.settings.length})
            </h3>
            <div className="space-y-3">
              {workspace.settings.map((s) => (
                <div
                  key={s.key}
                  className="rounded-lg border p-4 text-xs space-y-2"
                  style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <code className="font-semibold">{s.key}</code>
                      {s.description && (
                        <p className="mt-0.5" style={{ color: "var(--muted)" }}>
                          {s.description}
                        </p>
                      )}
                    </div>
                    {s.editable && (
                      <button
                        type="button"
                        onClick={() => {
                          setSettingModal({
                            key: s.key as
                              | "platform.info"
                              | "catalogue.inventory_policy"
                              | "onboarding.kyc_policy"
                              | "homepage.merchandising",
                            jsonText: JSON.stringify(s.value, null, 2),
                          });
                          setSettingReason("");
                        }}
                        className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-medium"
                        style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit Policy
                      </button>
                    )}
                  </div>
                  <pre
                    className="rounded border p-2.5 text-[11px] overflow-x-auto"
                    style={{ background: "var(--paper)", borderColor: "var(--line)" }}
                  >
                    {JSON.stringify(s.value, null, 2)}
                  </pre>
                  <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                    Last updated {niceDate(s.updatedAt)}
                    {s.updatedByName ? ` by ${s.updatedByName}` : ""}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Platform RBAC Matrix */}
          <section
            className="rounded-xl border p-5 space-y-3"
            style={{ background: "var(--paper)", borderColor: "var(--line)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Shield className="w-4 h-4" style={{ color: "var(--burgundy)" }} />
                Least-Privilege Platform Role-Permission Matrix
              </h3>
              <span className="text-[11px]" style={{ color: "var(--muted)" }}>
                Your active permissions: {workspace.callerPermissions.length}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {workspace.rolePermissionMatrix.map((row) => (
                <div
                  key={row.roleCode}
                  className="rounded-lg border p-3"
                  style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                >
                  <p className="font-mono font-semibold">{row.roleCode}</p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {row.permissions.map((perm) => (
                      <span
                        key={perm}
                        className="rounded px-2 py-0.5 text-[10px] font-mono border"
                        style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
                      >
                        {perm}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* Portal Maintenance Modal */}
      {maintModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(28, 25, 23, 0.55)" }}
          role="dialog"
          aria-modal="true"
          aria-label="Update Portal Maintenance State"
        >
          <div
            className="w-full max-w-lg rounded-xl border p-6 space-y-4"
            style={{ background: "var(--paper)", borderColor: "var(--line-strong)", color: "var(--ink)" }}
          >
            <div className="flex items-start justify-between">
              <h3 className="text-lg font-semibold" style={{ fontFamily: "var(--font-serif)" }}>
                {maintModal.nextState ? "Enable" : "Disable"} Maintenance —{" "}
                <span className="uppercase">{maintModal.portalCode}</span> Portal
              </h3>
              <button
                type="button"
                onClick={() => setMaintModal(null)}
                aria-label="Close modal"
                className="p-1 rounded border"
                style={{ borderColor: "var(--line)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveMaintenance} className="space-y-3 text-xs">
              <div>
                <label htmlFor="maint-msg" className="block font-semibold mb-1">
                  Public Maintenance Notice (optional)
                </label>
                <input
                  id="maint-msg"
                  type="text"
                  value={maintMessage}
                  onChange={(e) => setMaintMessage(e.target.value)}
                  placeholder="Scheduled maintenance in progress. Please check back shortly."
                  className="w-full rounded-lg border px-3 py-2"
                  style={{ background: "var(--paper-2)", borderColor: "var(--line-strong)" }}
                />
              </div>
              <div>
                <label htmlFor="maint-reason" className="block font-semibold mb-1">
                  Mandatory Operational Reason (min. 5 characters)
                </label>
                <textarea
                  id="maint-reason"
                  rows={3}
                  required
                  minLength={5}
                  value={maintReason}
                  onChange={(e) => setMaintReason(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2"
                  style={{ background: "var(--paper-2)", borderColor: "var(--line-strong)" }}
                />
              </div>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={maintConfirm}
                  onChange={(e) => setMaintConfirm(e.target.checked)}
                  className="mt-0.5"
                />
                <span>Confirm updating portal maintenance state and recording an immutable audit event.</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMaintModal(null)}
                  className="rounded-md border px-3 py-2"
                  style={{ borderColor: "var(--line-strong)" }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMaint || maintReason.trim().length < 5 || !maintConfirm}
                  className="rounded-md px-4 py-2 font-semibold disabled:opacity-50"
                  style={{ background: "var(--burgundy)", color: "#ffffff" }}
                >
                  {savingMaint ? "Updating..." : "Confirm Change"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Setting Edit Modal */}
      {settingModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(28, 25, 23, 0.55)" }}
          role="dialog"
          aria-modal="true"
          aria-label="Edit Platform Policy Setting"
        >
          <div
            className="w-full max-w-2xl rounded-xl border p-6 space-y-4"
            style={{ background: "var(--paper)", borderColor: "var(--line-strong)", color: "var(--ink)" }}
          >
            <div className="flex items-start justify-between">
              <h3 className="text-lg font-semibold" style={{ fontFamily: "var(--font-serif)" }}>
                Edit Platform Setting: <code>{settingModal.key}</code>
              </h3>
              <button
                type="button"
                onClick={() => setSettingModal(null)}
                aria-label="Close modal"
                className="p-1 rounded border"
                style={{ borderColor: "var(--line)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSetting} className="space-y-3 text-xs">
              {settingModal.key === "homepage.merchandising" && (
                <div
                  className="rounded-lg border p-3 text-[11px] space-y-1.5"
                  style={{ background: "var(--gold-subtle)", borderColor: "var(--line)" }}
                >
                  <p className="font-semibold" style={{ color: "var(--gold-dark)" }}>
                    Homepage Campaign &amp; Merchandising Keys
                  </p>
                  <p style={{ color: "var(--ink-secondary)" }}>
                    Supports section flags (<code>showCategorySection</code>, <code>showCollectionsSection</code>, <code>showOccasionsSection</code>, <code>showCampaignsSection</code>, <code>showAssuranceSection</code>), <code>announcementEnabled</code> + <code>announcementItems</code>, <code>heroSlides</code> (<code>desktopImageUrl</code>, <code>mobileImageUrl</code>, <code>heading</code>, <code>ctaHref</code>), and <code>editorialCampaigns</code>.
                  </p>
                  <p className="font-mono text-[10px]" style={{ color: "var(--muted)" }}>
                    Owned campaign assets: /images/campaigns/hero-bridal-desktop.jpg · hero-bridal-mobile.jpg · hero-everyday-desktop.jpg · hero-everyday-mobile.jpg · campaign-gifting.jpg · campaign-minimal.jpg · campaign-heritage.jpg
                  </p>
                </div>
              )}
              <div>
                <label htmlFor="setting-json" className="block font-semibold mb-1">
                  Policy JSON Value
                </label>
                <textarea
                  id="setting-json"
                  rows={10}
                  value={settingModal.jsonText}
                  onChange={(e) =>
                    setSettingModal((prev) => (prev ? { ...prev, jsonText: e.target.value } : null))
                  }
                  className="w-full rounded-lg border p-3 font-mono text-[11px]"
                  style={{ background: "var(--paper-2)", borderColor: "var(--line-strong)" }}
                />
              </div>
              <div>
                <label htmlFor="setting-reason" className="block font-semibold mb-1">
                  Mandatory Audit Reason (min. 5 characters)
                </label>
                <input
                  id="setting-reason"
                  type="text"
                  required
                  minLength={5}
                  value={settingReason}
                  onChange={(e) => setSettingReason(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2"
                  style={{ background: "var(--paper-2)", borderColor: "var(--line-strong)" }}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSettingModal(null)}
                  className="rounded-md border px-3 py-2"
                  style={{ borderColor: "var(--line-strong)" }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSetting || settingReason.trim().length < 5}
                  className="rounded-md px-4 py-2 font-semibold disabled:opacity-50"
                  style={{ background: "var(--burgundy)", color: "#ffffff" }}
                >
                  {savingSetting ? "Saving..." : "Save Policy"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

