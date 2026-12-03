"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  History,
  Package,
  ShieldAlert,
  Store,
  X,
} from "lucide-react";
import {
  executeProductModerationDecisionAction,
  getAdminProductModerationDetailAction,
  type AdminProductModerationDetailDTO,
} from "@/actions/admin-governance";
import type { ProductModerationDecision } from "@/lib/admin/schemas";
import {
  formatAvailabilityLabel,
  formatProductStatusLabel,
  formatStockModeLabel,
  formatWeightGrams,
  niceDate,
  PLACEHOLDER_JEWELLERY_IMAGE,
} from "@/lib/catalogue/formatters";

interface AdminProductDetailModalProps {
  productId: string;
  onClose: () => void;
  onUpdated: (message: string) => Promise<void> | void;
}

const PRODUCT_DECISION_META: Record<
  ProductModerationDecision,
  { label: string; requireReason: boolean; confirmText: string }
> = {
  approve: {
    label: "Approve Listing",
    requireReason: false,
    confirmText: "Approve this listing for active marketplace visibility (subject to publication gates)?",
  },
  request_corrections: {
    label: "Request Corrections",
    requireReason: true,
    confirmText: "Return this product to draft with a mandatory correction notice for the jeweller?",
  },
  reject: {
    label: "Reject Listing",
    requireReason: true,
    confirmText: "Reject this listing and record the policy violation reason?",
  },
  deactivate: {
    label: "Deactivate",
    requireReason: true,
    confirmText: "Move this listing to inactive status (hidden from marketplace search)?",
  },
  archive: {
    label: "Archive",
    requireReason: true,
    confirmText: "Archive this listing? Archived products cannot be directly approved.",
  },
};

export function AdminProductDetailModal({
  productId,
  onClose,
  onUpdated,
}: AdminProductDetailModalProps) {
  const [detail, setDetail] = useState<AdminProductModerationDetailDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [decision, setDecision] = useState<ProductModerationDecision | null>(null);
  const [reason, setReason] = useState("");
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      const res = await getAdminProductModerationDetailAction(productId);
      if (!active) return;
      if (!res.success) {
        setError(res.error.message || "Failed to load product moderation dossier.");
      } else {
        setDetail(res.data);
      }
      setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, [productId]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!detail || !decision) return;
    if (!confirmChecked) {
      setActionError("Please tick the confirmation checkbox first.");
      return;
    }

    setSubmitting(true);
    setActionError(null);
    const res = await executeProductModerationDecisionAction({
      productId: detail.id,
      decision,
      reason: reason.trim() || undefined,
      expectedUpdatedAt: detail.updatedAt,
    });
    setSubmitting(false);

    if (!res.success) {
      setActionError(res.error.message || "Could not complete product moderation.");
      return;
    }

    await onUpdated(
      `Product '${detail.title}' moderated to '${formatProductStatusLabel(res.data.status)}'.`
    );
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(28, 25, 23, 0.55)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Product Catalogue Moderation Dossier"
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-xl border p-6"
        style={{
          background: "var(--paper)",
          borderColor: "var(--line-strong)",
          boxShadow: "var(--shadow-lg)",
          color: "var(--ink)",
        }}
      >
        <div
          className="flex items-start justify-between gap-4 pb-4 border-b"
          style={{ borderColor: "var(--line)" }}
        >
          <div>
            <p className="text-xs uppercase tracking-widest" style={{ color: "var(--gold)" }}>
              Product Catalogue Moderation
            </p>
            <h2
              className="text-2xl font-semibold mt-0.5"
              style={{ fontFamily: "var(--font-serif)" }}
            >
              {detail?.title || "Loading product..."}
            </h2>
            {detail && (
              <p className="text-xs mt-1" style={{ color: "var(--muted)" }}>
                SKU: <code>{detail.sku || "—"}</code> · Status:{" "}
                <strong className="uppercase">{formatProductStatusLabel(detail.status)}</strong> ·
                Availability: {formatAvailabilityLabel(detail.availabilityStatus)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product dossier"
            className="rounded-lg p-2 border"
            style={{ borderColor: "var(--line)" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading && (
          <div className="py-12 text-center text-sm" style={{ color: "var(--muted)" }}>
            Loading product specifications, photographs, attributes, and moderation history...
          </div>
        )}

        {error && (
          <div
            className="mt-4 rounded-lg border p-4 text-sm flex items-center gap-2"
            style={{ background: "var(--red-soft)", borderColor: "var(--red)", color: "var(--red)" }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {detail && !loading && (
          <div className="mt-5 space-y-5">
            {/* Diagnostic Flags */}
            {detail.diagnosticFlags.length > 0 && (
              <div
                className="rounded-lg border p-3 text-xs space-y-1"
                style={{
                  background: "var(--burgundy-soft)",
                  borderColor: "var(--burgundy)",
                  color: "var(--burgundy)",
                }}
              >
                <p className="font-semibold flex items-center gap-1.5">
                  <Flag className="w-3.5 h-3.5" />
                  Listing Quality & Risk Signals ({detail.diagnosticFlags.length})
                </p>
                <ul className="list-disc pl-5 space-y-0.5">
                  {detail.diagnosticFlags.map((flag, idx) => (
                    <li key={idx}>{flag}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Showroom & Core Specs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <section
                className="rounded-lg border p-4 text-xs space-y-2"
                style={{ background: "var(--paper-2)", borderColor: "var(--line)" }}
              >
                <h3 className="text-sm font-semibold flex items-center gap-1.5">
                  <Store className="w-4 h-4" style={{ color: "var(--gold)" }} />
                  Showroom & Taxonomy
                </h3>
                <p>
                  <span style={{ color: "var(--muted)" }}>Showroom:</span>{" "}
                  <strong>{detail.shop.displayName}</strong> ({detail.shop.verificationStatus} /{" "}
                  {detail.shop.sellingStatus})
                </p>
                <p>
                  <span style={{ color: "var(--muted)" }}>Category:</span>{" "}
                  <strong>{detail.category?.name || "Uncategorised"}</strong>
                </p>
                <p>
                  <span style={{ color: "var(--muted)" }}>Weights:</span> Gross{" "}
                  {formatWeightGrams(detail.grossWeight)} · Net {formatWeightGrams(detail.netWeight)}
                </p>
                <p>
                  <span style={{ color: "var(--muted)" }}>Stock Mode:</span>{" "}
                  {formatStockModeLabel(detail.stockMode)} (Inventory tracking:{" "}
                  {detail.trackInventory ? "On" : "Off"})
                </p>
                {detail.statusReason && (
                  <p>
                    <span style={{ color: "var(--muted)" }}>Current Status Reason:</span>{" "}
                    <span>{detail.statusReason}</span>
                  </p>
                )}
              </section>

              <section
                className="rounded-lg border p-4 text-xs space-y-2"
                style={{ borderColor: "var(--line)" }}
              >
                <h3 className="text-sm font-semibold flex items-center gap-1.5">
                  <Package className="w-4 h-4" style={{ color: "var(--gold)" }} />
                  Typed Jewellery Attributes ({detail.attributes.length})
                </h3>
                {detail.attributes.length === 0 ? (
                  <p style={{ color: "var(--muted)" }}>No structured attribute values recorded.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {detail.attributes.map((a) => (
                      <div
                        key={a.code}
                        className="rounded border px-2 py-1"
                        style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                      >
                        <span className="block text-[10px]" style={{ color: "var(--muted)" }}>
                          {a.label}
                        </span>
                        <span className="font-medium">{a.valueDisplay}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Description & Photographs */}
            <section
              className="rounded-lg border p-4 text-xs space-y-3"
              style={{ borderColor: "var(--line)" }}
            >
              <h3 className="text-sm font-semibold">Description & Photographs</h3>
              <p className="whitespace-pre-line" style={{ color: "var(--ink-secondary)" }}>
                {detail.description || "No description provided."}
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                {detail.images.length === 0 ? (
                  <p style={{ color: "var(--muted)" }}>No images uploaded.</p>
                ) : (
                  detail.images.map((img) => (
                    <div
                      key={img.id}
                      className="w-24 h-24 rounded-lg border overflow-hidden relative"
                      style={{ borderColor: "var(--line)" }}
                    >
                      <img
                        src={img.storagePath || PLACEHOLDER_JEWELLERY_IMAGE}
                        alt={img.altText || detail.title}
                        className="w-full h-full object-cover"
                      />
                      {img.isPrimary && (
                        <span
                          className="absolute bottom-0 inset-x-0 text-[10px] text-center py-0.5 font-semibold"
                          style={{ background: "rgba(28,25,23,0.7)", color: "#ffffff" }}
                        >
                          Primary
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Moderation Decision Form */}
            <section
              className="rounded-lg border p-4"
              style={{ borderColor: "var(--gold)", background: "var(--gold-subtle)" }}
            >
              <h3 className="text-sm font-semibold flex items-center gap-1.5 mb-1">
                <ShieldAlert className="w-4 h-4" style={{ color: "var(--burgundy)" }} />
                Catalogue Moderation Decision
              </h3>
              <p className="text-xs mb-3" style={{ color: "var(--muted)" }}>
                Moderation preserves stock quantities, pricing profiles, and bullion snapshots verbatim.
              </p>

              <div className="flex flex-wrap gap-2 mb-4">
                {(Object.keys(PRODUCT_DECISION_META) as ProductModerationDecision[]).map((dec) => {
                  const meta = PRODUCT_DECISION_META[dec];
                  const selected = decision === dec;
                  return (
                    <button
                      key={dec}
                      type="button"
                      onClick={() => {
                        setDecision(dec);
                        setConfirmChecked(false);
                        setActionError(null);
                      }}
                      className="rounded-md px-3 py-1.5 text-xs font-semibold border transition"
                      style={{
                        borderColor: selected ? "var(--burgundy)" : "var(--line-strong)",
                        background: selected ? "var(--burgundy)" : "var(--paper)",
                        color: selected ? "#ffffff" : "var(--ink)",
                      }}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>

              {decision && (
                <form onSubmit={handleSubmit} className="space-y-3">
                  <div>
                    <label
                      htmlFor="product-mod-reason"
                      className="block text-xs font-semibold mb-1"
                    >
                      {PRODUCT_DECISION_META[decision].requireReason
                        ? "Mandatory Moderation Reason (min. 5 characters)"
                        : "Moderation Note (optional)"}
                    </label>
                    <textarea
                      id="product-mod-reason"
                      rows={3}
                      required={PRODUCT_DECISION_META[decision].requireReason}
                      minLength={PRODUCT_DECISION_META[decision].requireReason ? 5 : undefined}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Explain the review outcome or specific corrections required from the jeweller..."
                      className="w-full rounded-lg border px-3 py-2 text-xs"
                      style={{
                        background: "var(--paper)",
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
                    <span>{PRODUCT_DECISION_META[decision].confirmText}</span>
                  </label>

                  {actionError && (
                    <p className="text-xs font-medium" style={{ color: "var(--red)" }}>
                      {actionError}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={
                        submitting ||
                        !confirmChecked ||
                        (PRODUCT_DECISION_META[decision].requireReason && reason.trim().length < 5)
                      }
                      className="inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
                      style={{ background: "var(--burgundy)", color: "#ffffff" }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {submitting ? "Applying moderation..." : `Confirm ${PRODUCT_DECISION_META[decision].label}`}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDecision(null);
                        setReason("");
                        setConfirmChecked(false);
                        setActionError(null);
                      }}
                      className="rounded-md px-3 py-2 text-xs border"
                      style={{ borderColor: "var(--line-strong)", background: "var(--paper)" }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </section>

            {/* Moderation History */}
            <section
              className="rounded-lg border p-4"
              style={{ borderColor: "var(--line)" }}
            >
              <h3 className="text-sm font-semibold flex items-center gap-1.5 mb-3">
                <History className="w-4 h-4" style={{ color: "var(--gold)" }} />
                Product Moderation & Content History ({detail.moderationHistory.length})
              </h3>
              {detail.moderationHistory.length === 0 ? (
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  No moderation events recorded yet for this product.
                </p>
              ) : (
                <div className="space-y-2 text-xs">
                  {detail.moderationHistory.map((h) => (
                    <div
                      key={h.id}
                      className="rounded border px-3 py-2 flex flex-wrap justify-between gap-2"
                      style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                    >
                      <div>
                        <p className="font-mono font-semibold">{h.action}</p>
                        {h.reason && <p className="mt-0.5">{h.reason}</p>}
                      </div>
                      <div className="text-right" style={{ color: "var(--muted)" }}>
                        <p>
                          {h.actorName || "System"} ({h.actorRole || "—"})
                        </p>
                        <p>{niceDate(h.createdAt)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

