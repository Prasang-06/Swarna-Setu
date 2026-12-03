"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Gem,
  MessageSquare,
  RotateCcw,
  Sparkles,
  Store,
  XCircle,
} from "lucide-react";
import {
  acceptCustomerQuotationAction,
  declineCustomerQuotationAction,
  listCustomerQuotationsAction,
  requestQuotationRevisionAction,
} from "@/actions/quotations";
import { listCustomerEnquiriesWorkspaceAction, type SerializedEnquiry } from "@/actions/enquiries";
import { listCustomerCustomRequestsAction } from "@/actions/custom-requests";
import type { QuotationDTO } from "@/lib/pricing/types";
import type { SerializedCustomJewelleryRequest } from "@/lib/engagement/types";
import { formatMoney, niceDate } from "@/components/demo-store";

type SubView = "quotations" | "enquiries" | "custom_requests";

const QUOTE_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  issued: { label: "Issued · Awaiting Decision", cls: "badge--gold" },
  accepted: { label: "Accepted", cls: "badge--success" },
  revision_requested: { label: "Revision Requested", cls: "badge--warning" },
  declined: { label: "Declined", cls: "badge--danger" },
  expired: { label: "Expired", cls: "badge--muted" },
  superseded: { label: "Superseded", cls: "badge--muted" },
  withdrawn: { label: "Withdrawn", cls: "badge--muted" },
  cancelled: { label: "Cancelled", cls: "badge--danger" },
};

function formatInr(raw: string | null | undefined, fallback?: number | null): string {
  const num = raw !== null && raw !== undefined ? Number(raw) : fallback ?? 0;
  return formatMoney(Number.isFinite(num) ? num : 0);
}

export function CustomerQuotationsPanel({
  onToast,
}: {
  onToast?: (msg: string, type?: "success" | "error" | "info") => void;
}) {
  const [subView, setSubView] = useState<SubView>("quotations");
  const [quotations, setQuotations] = useState<QuotationDTO[]>([]);
  const [enquiries, setEnquiries] = useState<SerializedEnquiry[]>([]);
  const [customRequests, setCustomRequests] = useState<SerializedCustomJewelleryRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [qRes, eRes, cRes] = await Promise.all([
        listCustomerQuotationsAction(),
        listCustomerEnquiriesWorkspaceAction({ page: 1, limit: 30 }),
        listCustomerCustomRequestsAction({ page: 1, limit: 30 }),
      ]);
      if (qRes.success) setQuotations(qRes.data);
      if (eRes.success) setEnquiries(eRes.data.items);
      if (cRes.success) setCustomRequests(cRes.data.items);
      if (!qRes.success && !eRes.success && !cRes.success) {
        setError(qRes.error.message || "Unable to load your quotations and enquiries.");
      }
    } catch {
      setError("Failed to fetch quotations from server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredQuotations = useMemo(() => {
    if (statusFilter === "all") return quotations;
    return quotations.filter((q) => (q.effectiveStatus || q.status) === statusFilter);
  }, [quotations, statusFilter]);

  async function handleAccept(q: QuotationDTO) {
    setBusyId(q.id);
    const res = await acceptCustomerQuotationAction(q.id, noteDrafts[q.id]?.trim() || null, q.version);
    setBusyId(null);
    if (res.success) {
      onToast?.(`Quotation ${q.quotationNumber} accepted. You can now proceed to booking/checkout.`, "success");
      await loadAll();
    } else {
      onToast?.(res.error.message || "Could not accept quotation.", "error");
    }
  }

  async function handleDecline(q: QuotationDTO) {
    setBusyId(q.id);
    const res = await declineCustomerQuotationAction({
      quotationId: q.id,
      message: noteDrafts[q.id]?.trim() || null,
      expectedVersion: q.version,
    });
    setBusyId(null);
    if (res.success) {
      onToast?.(`Quotation ${q.quotationNumber} declined.`, "info");
      await loadAll();
    } else {
      onToast?.(res.error.message || "Could not decline quotation.", "error");
    }
  }

  async function handleRequestRevision(q: QuotationDTO) {
    const note = (noteDrafts[q.id] || "").trim();
    if (note.length < 5) {
      onToast?.("Please enter at least 5 characters explaining the revision requested.", "error");
      return;
    }
    setBusyId(q.id);
    const res = await requestQuotationRevisionAction({
      quotationId: q.id,
      message: note,
      expectedVersion: q.version,
    });
    setBusyId(null);
    if (res.success) {
      onToast?.(`Revision request sent to ${q.shopName || "showroom"}.`, "success");
      setNoteDrafts((prev) => ({ ...prev, [q.id]: "" }));
      await loadAll();
    } else {
      onToast?.(res.error.message || "Could not request revision.", "error");
    }
  }

  return (
    <div>
      <div className="section-header">
        <div className="section-header-copy">
          <span className="kicker">Showroom Quotes &amp; Commissions</span>
          <h2>My Quotations &amp; Enquiries</h2>
          <p>
            Review formal showroom quotations, accept or request revisions, and track custom jewellery requests or product enquiries.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/custom-request" className="button button--gold button--sm">
            <Sparkles size={13} /> New Custom Request
          </Link>
          <button type="button" className="button button--light button--sm" onClick={() => void loadAll()}>
            <RotateCcw size={13} /> Refresh
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="tabs" style={{ marginBottom: 20 }}>
        <button
          type="button"
          className={`tab-btn ${subView === "quotations" ? "is-active" : ""}`}
          onClick={() => setSubView("quotations")}
        >
          <ClipboardList size={14} /> Quotations ({quotations.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${subView === "enquiries" ? "is-active" : ""}`}
          onClick={() => setSubView("enquiries")}
        >
          <MessageSquare size={14} /> Product Enquiries ({enquiries.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${subView === "custom_requests" ? "is-active" : ""}`}
          onClick={() => setSubView("custom_requests")}
        >
          <Sparkles size={14} /> Custom Design Studio ({customRequests.length})
        </button>
      </div>

      {error && (
        <div className="panel" style={{ padding: 18, borderColor: "var(--red)", color: "var(--red)", marginBottom: 16 }}>
          {error}
        </div>
      )}

      {loading && (
        <div className="panel" style={{ padding: "48px 20px", textAlign: "center", color: "var(--muted)" }}>
          Loading quotations &amp; enquiry records...
        </div>
      )}

      {!loading && subView === "quotations" && (
        <div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            {[
              { id: "all", label: "All Quotes" },
              { id: "issued", label: "Awaiting Decision" },
              { id: "accepted", label: "Accepted" },
              { id: "revision_requested", label: "Revision Requested" },
              { id: "expired", label: "Expired" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className={`button button--sm ${statusFilter === f.id ? "button--gold" : "button--quiet"}`}
                onClick={() => setStatusFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredQuotations.length === 0 ? (
            <div className="panel" style={{ padding: "48px 24px", textAlign: "center" }}>
              <ClipboardList size={34} color="var(--gold-dark)" style={{ margin: "0 auto 12px" }} />
              <h3 style={{ margin: "0 0 8px" }}>No Quotations Found</h3>
              <p style={{ color: "var(--muted)", fontSize: 13, maxWidth: 460, margin: "0 auto 18px" }}>
                Formal showroom quotations for gold, diamond, or bespoke pieces appear here as soon as a jeweller issues them.
              </p>
              <Link href="/search" className="button button--gold">
                Browse Jewellery Catalogue <ArrowRight size={14} />
              </Link>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 16 }}>
              {filteredQuotations.map((q) => {
                const eff = q.effectiveStatus || q.status;
                const badgeMeta = QUOTE_STATUS_LABELS[eff] || { label: eff, cls: "badge--muted" };
                const canRespond = q.status === "issued" && !q.isExpired;
                const canConvertToOrder = q.status === "accepted";

                return (
                  <div className="panel" key={q.id}>
                    <div className="panel-head">
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 16 }}>
                            {q.quotationNumber} · v{q.versionNumber}
                          </strong>
                          <span className={`badge ${badgeMeta.cls}`}>{badgeMeta.label}</span>
                          {q.enquiryReferenceNumber && (
                            <span className="badge">Ref: {q.enquiryReferenceNumber}</span>
                          )}
                        </div>
                        <p style={{ marginTop: 4 }}>
                          {q.productTitle ? `${q.productTitle} · ` : ""}
                          Showroom:{" "}
                          {q.shopSlug ? (
                            <Link href={`/shops/${q.shopSlug}`} style={{ color: "var(--gold-dark)", fontWeight: 600 }}>
                              {q.shopName || "Verified Showroom"}
                            </Link>
                          ) : (
                            q.shopName || "Verified Showroom"
                          )}{" "}
                          · Issued {niceDate(q.issuedAt)}
                        </p>
                      </div>

                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontSize: 11, color: "var(--muted)" }}>Quoted Total</div>
                        <div style={{ fontSize: 22, fontWeight: 700, fontFamily: "var(--font-serif)" }}>
                          {formatInr(q.adjustedTotal)}
                        </div>
                        <div style={{ fontSize: 11, color: q.isExpired ? "var(--red)" : "var(--muted)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <CalendarClock size={12} /> Valid until {niceDate(q.validUntil)}
                        </div>
                      </div>
                    </div>

                    <div className="panel-body">
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, marginBottom: 14 }}>
                        <div style={{ padding: "10px 12px", borderRadius: "var(--radius)", background: "var(--paper-2)", border: "1px solid var(--line)" }}>
                          <div style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase" }}>Pre-Tax Value</div>
                          <strong>{formatInr(q.adjustedPreTax ?? q.calculatedPreTax)}</strong>
                        </div>
                        <div style={{ padding: "10px 12px", borderRadius: "var(--radius)", background: "var(--paper-2)", border: "1px solid var(--line)" }}>
                          <div style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase" }}>Tax / GST</div>
                          <strong>{formatInr(q.adjustedTax ?? q.calculatedTax)}</strong>
                        </div>
                        <div style={{ padding: "10px 12px", borderRadius: "var(--radius)", background: "var(--paper-2)", border: "1px solid var(--line)" }}>
                          <div style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase" }}>Pricing Mode</div>
                          <strong>{q.pricingMode.replace(/_/g, " ")}</strong>
                        </div>
                      </div>

                      {q.sellerNotes && (
                        <div style={{ fontSize: 12.5, padding: "10px 12px", background: "var(--paper-2)", borderRadius: "var(--radius)", marginBottom: 12 }}>
                          <strong>Showroom Notes:</strong> {q.sellerNotes}
                        </div>
                      )}

                      {q.proposedDesignDetails && (
                        <div style={{ fontSize: 12.5, padding: "10px 12px", background: "var(--paper-2)", borderRadius: "var(--radius)", marginBottom: 12 }}>
                          <strong>Proposed Craft Specifications:</strong> {q.proposedDesignDetails}
                        </div>
                      )}

                      {canRespond && (
                        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--line)", display: "grid", gap: 10 }}>
                          <label htmlFor={`quote-note-${q.id}`} style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)" }}>
                            Optional Note / Requested Revision Details
                          </label>
                          <textarea
                            id={`quote-note-${q.id}`}
                            rows={2}
                            value={noteDrafts[q.id] ?? ""}
                            onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                            placeholder="Add confirmation notes or explain weight/design adjustments to request..."
                            style={{ width: "100%", padding: "8px 10px", borderRadius: "var(--radius)", border: "1px solid var(--line)", background: "var(--paper)" }}
                          />
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              disabled={busyId === q.id}
                              className="button button--gold button--sm"
                              onClick={() => void handleAccept(q)}
                            >
                              <CheckCircle2 size={14} /> Accept Quotation
                            </button>
                            <button
                              type="button"
                              disabled={busyId === q.id}
                              className="button button--light button--sm"
                              onClick={() => void handleRequestRevision(q)}
                            >
                              <RotateCcw size={14} /> Request Revision
                            </button>
                            <button
                              type="button"
                              disabled={busyId === q.id}
                              className="button button--quiet button--sm"
                              style={{ color: "var(--red)" }}
                              onClick={() => void handleDecline(q)}
                            >
                              <XCircle size={14} /> Decline
                            </button>
                          </div>
                        </div>
                      )}

                      {canConvertToOrder && (
                        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--line)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 12, color: "var(--green)", fontWeight: 600 }}>
                            Accepted on {q.acceptedAt ? niceDate(q.acceptedAt) : "record"} — ready for booking or showroom handover scheduling.
                          </span>
                          <Link href={`/checkout?quotationId=${q.id}`} className="button button--gold button--sm">
                            Proceed to Order &amp; Collection <ArrowRight size={14} />
                          </Link>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!loading && subView === "enquiries" && (
        <div>
          {enquiries.length === 0 ? (
            <div className="panel" style={{ padding: "48px 24px", textAlign: "center" }}>
              <MessageSquare size={34} color="var(--gold-dark)" style={{ margin: "0 auto 12px" }} />
              <h3 style={{ margin: "0 0 8px" }}>No Showroom Enquiries Yet</h3>
              <p style={{ color: "var(--muted)", fontSize: 13, maxWidth: 460, margin: "0 auto 18px" }}>
                Use &ldquo;Request Quotation&rdquo; on any gold or diamond piece to start an enquiry with verified Nagpur showrooms.
              </p>
              <Link href="/search" className="button button--gold">
                Explore Jewellery <ArrowRight size={14} />
              </Link>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 14 }}>
              {enquiries.map((e) => (
                <div className="panel" key={e.id}>
                  <div className="panel-head">
                    <div>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <strong>{e.referenceNumber}</strong>
                        <span className="badge badge--gold">{e.status.replace(/_/g, " ")}</span>
                      </div>
                      <p style={{ marginTop: 4 }}>
                        <Store size={12} style={{ display: "inline", verticalAlign: "middle", marginRight: 4 }} />
                        {e.shop?.displayName || "Verified Showroom"}{e.product?.title ? ` · ${e.product.title}` : ""} · Submitted {niceDate(e.createdAt)}
                      </p>
                    </div>
                    {e.product?.slug && (
                      <Link href={`/product/${e.product.slug}`} className="button button--quiet button--sm">
                        View Piece <ArrowRight size={13} />
                      </Link>
                    )}
                  </div>
                  <div className="panel-body">
                    {e.subject && (
                      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>{e.subject}</div>
                    )}
                    <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>{e.message}</p>
                    {e.lastRespondedAt && (
                      <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--muted)" }}>
                        Last showroom response updated on {niceDate(e.lastRespondedAt)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && subView === "custom_requests" && (
        <div>
          {customRequests.length === 0 ? (
            <div className="panel" style={{ padding: "48px 24px", textAlign: "center" }}>
              <Gem size={34} color="var(--gold-dark)" style={{ margin: "0 auto 12px" }} />
              <h3 style={{ margin: "0 0 8px" }}>No Custom Jewellery Requests</h3>
              <p style={{ color: "var(--muted)", fontSize: 13, maxWidth: 460, margin: "0 auto 18px" }}>
                Share sketches, metal preference, and approximate budget with verified jewellers using Custom Design Studio.
              </p>
              <Link href="/custom-request" className="button button--gold">
                Open Custom Design Studio <ArrowRight size={14} />
              </Link>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 14 }}>
              {customRequests.map((cr) => (
                <div className="panel" key={cr.id}>
                  <div className="panel-head">
                    <div>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <strong>{cr.referenceNumber}</strong>
                        <span className="badge badge--info">{cr.status.replace(/_/g, " ")}</span>
                      </div>
                      <p style={{ marginTop: 4 }}>
                        {[cr.jewelleryType || cr.categoryName, cr.metalPreference, cr.purityPreference].filter(Boolean).join(" · ")} · Submitted {niceDate(cr.createdAt)}
                      </p>
                    </div>
                    <span className="badge">
                      <Clock size={12} /> {cr.linkedEnquiries.length} routed showroom(s)
                    </span>
                  </div>
                  <div className="panel-body">
                    <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>{cr.designDescription}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
