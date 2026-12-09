"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ExternalLink,
  FileText,
  History,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import {
  executeShowroomGovernanceDecisionAction,
  getAdminShowroomDetailAction,
  type AdminShowroomDetailDTO,
} from "@/actions/admin-governance";
import type { ShowroomGovernanceDecision } from "@/lib/admin/schemas";
import { niceDate } from "@/lib/catalogue/formatters";

interface AdminShowroomDetailModalProps {
  shopId: string;
  onClose: () => void;
  onUpdated: (message: string) => Promise<void> | void;
}

const DECISION_META: Record<
  ShowroomGovernanceDecision,
  { label: string; tone: "green" | "red" | "gold" | "burgundy"; confirmPrompt: string }
> = {
  approve: {
    label: "Approve & Activate",
    tone: "green",
    confirmPrompt: "Confirm approving verification and activating this showroom for marketplace visibility?",
  },
  request_info: {
    label: "Request More Info",
    tone: "gold",
    confirmPrompt: "Move application to under review and record an information request for the applicant?",
  },
  reject: {
    label: "Reject Application",
    tone: "red",
    confirmPrompt: "Confirm rejecting this showroom onboarding application?",
  },
  restrict: {
    label: "Restrict Selling",
    tone: "burgundy",
    confirmPrompt: "Place this showroom into restricted selling mode while preserving verification records?",
  },
  suspend: {
    label: "Suspend Showroom",
    tone: "red",
    confirmPrompt: "Confirm suspending this showroom? Public listings will immediately be hidden.",
  },
  reinstate: {
    label: "Reinstate Showroom",
    tone: "green",
    confirmPrompt: "Confirm reinstating this showroom to verified & active status?",
  },
};

export function AdminShowroomDetailModal({
  shopId,
  onClose,
  onUpdated,
}: AdminShowroomDetailModalProps) {
  const [detail, setDetail] = useState<AdminShowroomDetailDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedDecision, setSelectedDecision] = useState<ShowroomGovernanceDecision | null>(null);
  const [reason, setReason] = useState("");
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [allowWithoutBranch, setAllowWithoutBranch] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      const res = await getAdminShowroomDetailAction(shopId);
      if (!active) return;
      if (!res.success) {
        setError(res.error.message || "Failed to load showroom governance dossier.");
      } else {
        setDetail(res.data);
      }
      setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, [shopId]);

  async function handleSubmitDecision(e: FormEvent) {
    e.preventDefault();
    if (!detail || !selectedDecision) return;
    if (!confirmChecked) {
      setActionError("Please tick the confirmation checkbox before submitting this governance decision.");
      return;
    }

    setSubmitting(true);
    setActionError(null);
    const res = await executeShowroomGovernanceDecisionAction({
      shopId: detail.id,
      decision: selectedDecision,
      reason: reason.trim(),
      expectedUpdatedAt: detail.updatedAt,
      allowWithoutPhysicalBranch: allowWithoutBranch,
    });
    setSubmitting(false);

    if (!res.success) {
      setActionError(res.error.message || "Could not complete showroom governance decision.");
      return;
    }

    await onUpdated(
      `Showroom '${detail.displayName}' updated to ${res.data.verificationStatus} / ${res.data.sellingStatus}.`
    );
    onClose();
  }

  const availableDecisions: ShowroomGovernanceDecision[] = detail
    ? detail.verificationStatus === "verified"
      ? detail.sellingStatus === "restricted"
        ? ["reinstate", "suspend"]
        : ["restrict", "suspend"]
      : detail.verificationStatus === "suspended"
      ? ["reinstate"]
      : ["approve", "request_info", "reject", "suspend"]
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(28, 25, 23, 0.55)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Showroom Verification & Governance Dossier"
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
              Showroom Governance Dossier
            </p>
            <h2
              className="text-2xl font-semibold mt-0.5"
              style={{ fontFamily: "var(--font-serif)" }}
            >
              {detail?.displayName || "Loading showroom..."}
            </h2>
            {detail && (
              <p className="text-xs mt-1" style={{ color: "var(--muted)" }}>
                Slug: <code>{detail.slug}</code> · Verification:{" "}
                <strong className="uppercase">{detail.verificationStatus}</strong> · Selling:{" "}
                <strong className="uppercase">{detail.sellingStatus}</strong>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close showroom dossier"
            className="rounded-lg p-2 border transition"
            style={{ borderColor: "var(--line)", color: "var(--ink)" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading && (
          <div className="py-12 text-center text-sm" style={{ color: "var(--muted)" }}>
            Loading showroom verification records, private KYC references, branches, and audit history...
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
          <div className="mt-5 space-y-6">
            {/* Business & Onboarding Summary */}
            <section
              className="rounded-lg border p-4"
              style={{ background: "var(--paper-2)", borderColor: "var(--line)" }}
            >
              <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
                <ShieldCheck className="w-4 h-4" style={{ color: "var(--gold)" }} />
                Business & Onboarding Application Details
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div>
                  <span style={{ color: "var(--muted)" }}>Legal Name</span>
                  <p className="font-medium mt-0.5">
                    {detail.onboardingApplication?.legalBusinessName || detail.legalName || "Not provided"}
                  </p>
                </div>
                <div>
                  <span style={{ color: "var(--muted)" }}>Entity Type</span>
                  <p className="font-medium mt-0.5 uppercase">
                    {detail.onboardingApplication?.businessEntityType || "—"}
                  </p>
                </div>
                <div>
                  <span style={{ color: "var(--muted)" }}>Contact</span>
                  <p className="font-medium mt-0.5">
                    {detail.contactEmail || detail.onboardingApplication?.contactEmail || "—"} ·{" "}
                    {detail.contactPhone || detail.onboardingApplication?.contactPhone || "—"}
                  </p>
                </div>
                <div>
                  <span style={{ color: "var(--muted)" }}>GSTIN</span>
                  <p className="font-mono mt-0.5">
                    {detail.onboardingApplication?.gstinNumber || "Not submitted"}
                  </p>
                </div>
                <div>
                  <span style={{ color: "var(--muted)" }}>PAN</span>
                  <p className="font-mono mt-0.5">
                    {detail.onboardingApplication?.panNumber || "Not submitted"}
                  </p>
                </div>
                <div>
                  <span style={{ color: "var(--muted)" }}>BIS Hallmark Licence</span>
                  <p className="font-mono mt-0.5">
                    {detail.onboardingApplication?.bisHallmarkLicense || "Not submitted"}
                  </p>
                </div>
                <div className="md:col-span-2">
                  <span style={{ color: "var(--muted)" }}>Address & Locality</span>
                  <p className="mt-0.5">
                    {detail.onboardingApplication?.registeredAddressLine1 || detail.address || "—"}{" "}
                    {detail.locality ? `(${detail.locality})` : ""}
                  </p>
                </div>
                <div>
                  <span style={{ color: "var(--muted)" }}>Branch Eligibility</span>
                  <p
                    className="font-semibold mt-0.5"
                    style={{ color: detail.branchEligible ? "var(--green)" : "var(--red)" }}
                  >
                    {detail.activeBranchCount} active branch(es) —{" "}
                    {detail.branchEligible ? "Eligible" : "Requires ≥ 1 active branch"}
                  </p>
                </div>
              </div>
              {detail.onboardingApplication?.adminReviewNotes && (
                <div
                  className="mt-3 rounded border p-2.5 text-xs"
                  style={{ background: "var(--paper)", borderColor: "var(--line)" }}
                >
                  <span className="font-semibold" style={{ color: "var(--burgundy)" }}>
                    Last Admin Review Note:
                  </span>{" "}
                  {detail.onboardingApplication.adminReviewNotes}{" "}
                  {detail.onboardingApplication.lastReviewerName && (
                    <span style={{ color: "var(--muted)" }}>
                      — {detail.onboardingApplication.lastReviewerName}
                    </span>
                  )}
                </div>
              )}
            </section>

            {/* Private KYC Documents */}
            <section
              className="rounded-lg border p-4"
              style={{ borderColor: "var(--line)", background: "var(--paper)" }}
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Lock className="w-4 h-4" style={{ color: "var(--burgundy)" }} />
                  Private KYC Documents ({detail.kycDocuments.length})
                </h3>
                <span className="text-[11px]" style={{ color: "var(--muted)" }}>
                  Served via authenticated private proxy (/api/kyc/…) · Access is audit-logged
                </span>
              </div>
              {detail.kycDocuments.length === 0 ? (
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  No KYC documents uploaded for this showroom.
                </p>
              ) : (
                <div className="space-y-2">
                  {detail.kycDocuments.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
                      style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 shrink-0" style={{ color: "var(--gold)" }} />
                        <div className="min-w-0">
                          <p className="font-medium truncate">
                            {doc.documentTitle || doc.documentType} — {doc.originalFileName}
                          </p>
                          <p style={{ color: "var(--muted)" }}>
                            {doc.mimeType} · {(doc.fileSizeBytes / 1024).toFixed(1)} KB · Uploaded{" "}
                            {niceDate(doc.createdAt)}
                          </p>
                        </div>
                      </div>
                      <a
                        href={doc.retrievalPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-medium shrink-0"
                        style={{
                          borderColor: "var(--gold)",
                          color: "var(--gold-dark)",
                          background: "var(--gold-subtle)",
                        }}
                      >
                        Inspect Securely
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Branches & Team Roster */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <section
                className="rounded-lg border p-4"
                style={{ borderColor: "var(--line)" }}
              >
                <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
                  <Building2 className="w-4 h-4" style={{ color: "var(--gold)" }} />
                  Showroom Branches ({detail.branches.length})
                </h3>
                {detail.branches.length === 0 ? (
                  <p className="text-xs" style={{ color: "var(--muted)" }}>
                    No branches configured.
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {detail.branches.map((b) => (
                      <li
                        key={b.id}
                        className="rounded border p-2.5 flex items-start justify-between gap-2"
                        style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                      >
                        <div>
                          <p className="font-medium">
                            {b.name} {b.isPrimary && <span style={{ color: "var(--gold-dark)" }}>(Primary)</span>}
                          </p>
                          <p style={{ color: "var(--muted)" }}>
                            {[b.address, b.locality, b.city].filter(Boolean).join(", ") || "—"}
                          </p>
                        </div>
                        <span className="uppercase font-semibold text-[10px] px-2 py-0.5 rounded border">
                          {b.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section
                className="rounded-lg border p-4"
                style={{ borderColor: "var(--line)" }}
              >
                <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
                  <Users className="w-4 h-4" style={{ color: "var(--gold)" }} />
                  Ownership & Team Memberships ({detail.memberships.length})
                </h3>
                {detail.memberships.length === 0 ? (
                  <p className="text-xs" style={{ color: "var(--muted)" }}>
                    No team memberships linked.
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {detail.memberships.map((m) => (
                      <li
                        key={m.id}
                        className="rounded border p-2.5 flex items-start justify-between gap-2"
                        style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                      >
                        <div>
                          <p className="font-medium">{m.displayName || m.email || m.userId}</p>
                          <p style={{ color: "var(--muted)" }}>
                            {m.email || "No email"} · Account: {m.accountStatus}
                          </p>
                        </div>
                        <span className="uppercase font-semibold text-[10px] px-2 py-0.5 rounded border">
                          {m.role} · {m.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Governance Decision Workflow */}
            <section
              className="rounded-lg border p-4"
              style={{ borderColor: "var(--gold)", background: "var(--gold-subtle)" }}
            >
              <h3 className="text-sm font-semibold flex items-center gap-2 mb-2">
                <ShieldAlert className="w-4 h-4" style={{ color: "var(--burgundy)" }} />
                Administrative Verification & Governance Decision
              </h3>
              <p className="text-xs mb-3" style={{ color: "var(--muted)" }}>
                All decisions enforce server-side role checks, non-self-verification blocks, optimistic concurrency,
                and write an immutable audit log entry.
              </p>

              <div className="flex flex-wrap gap-2 mb-4">
                {availableDecisions.map((dec) => {
                  const meta = DECISION_META[dec];
                  const isSelected = selectedDecision === dec;
                  return (
                    <button
                      key={dec}
                      type="button"
                      onClick={() => {
                        setSelectedDecision(dec);
                        setConfirmChecked(false);
                        setAllowWithoutBranch(false);
                        setActionError(null);
                      }}
                      className="rounded-md px-3 py-1.5 text-xs font-semibold border transition"
                      style={{
                        borderColor: isSelected ? "var(--burgundy)" : "var(--line-strong)",
                        background: isSelected ? "var(--burgundy)" : "var(--paper)",
                        color: isSelected ? "#ffffff" : "var(--ink)",
                      }}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>

              {selectedDecision && (
                <form onSubmit={handleSubmitDecision} className="space-y-3">
                  <div>
                    <label
                      htmlFor="showroom-governance-reason"
                      className="block text-xs font-semibold mb-1"
                    >
                      Mandatory Administrative Reason (min. 5 characters)
                    </label>
                    <textarea
                      id="showroom-governance-reason"
                      rows={3}
                      required
                      minLength={5}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Document the KYC review findings, policy basis, or requested corrections..."
                      className="w-full rounded-lg border px-3 py-2 text-xs"
                      style={{
                        background: "var(--paper)",
                        borderColor: "var(--line-strong)",
                        color: "var(--ink)",
                      }}
                    />
                  </div>

                  {!detail.branchEligible && (selectedDecision === "approve" || selectedDecision === "reinstate") && (
                    <div
                      className="rounded-lg border p-3 text-xs space-y-2"
                      style={{ background: "var(--paper)", borderColor: "var(--gold)" }}
                    >
                      <p style={{ color: "var(--gold-dark)", margin: 0 }}>
                        This showroom currently has 0 active physical branches. Normally ≥ 1 active branch is required.
                      </p>
                      <label className="flex items-start gap-2 cursor-pointer font-semibold">
                        <input
                          type="checkbox"
                          checked={allowWithoutBranch}
                          onChange={(e) => setAllowWithoutBranch(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>
                          Admin Override: Approve &amp; allow selling with 0 physical branches (demo or online-only seller)
                        </span>
                      </label>
                    </div>
                  )}

                  <label className="flex items-start gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmChecked}
                      onChange={(e) => setConfirmChecked(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>{DECISION_META[selectedDecision].confirmPrompt}</span>
                  </label>

                  {actionError && (
                    <p className="text-xs font-medium" style={{ color: "var(--red)" }}>
                      {actionError}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={submitting || reason.trim().length < 5 || !confirmChecked}
                      className="inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
                      style={{ background: "var(--burgundy)", color: "#ffffff" }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {submitting ? "Recording decision..." : `Confirm ${DECISION_META[selectedDecision].label}`}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDecision(null);
                        setReason("");
                        setConfirmChecked(false);
                        setAllowWithoutBranch(false);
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

            {/* Verification Status & Audit History */}
            <section
              className="rounded-lg border p-4"
              style={{ borderColor: "var(--line)" }}
            >
              <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
                <History className="w-4 h-4" style={{ color: "var(--gold)" }} />
                Verification & Governance History ({detail.statusHistory.length})
              </h3>
              {detail.statusHistory.length === 0 ? (
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  No prior verification transitions recorded.
                </p>
              ) : (
                <div className="space-y-2 text-xs">
                  {detail.statusHistory.map((h) => (
                    <div
                      key={h.id}
                      className="rounded border px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                      style={{ borderColor: "var(--line)", background: "var(--paper-2)" }}
                    >
                      <div>
                        <span className="font-semibold uppercase">
                          {h.oldStatus || "initial"} → {h.newStatus}
                        </span>
                        {h.reason && <p className="mt-0.5">{h.reason}</p>}
                      </div>
                      <div className="text-right" style={{ color: "var(--muted)" }}>
                        <p>{h.actorName || "System"}</p>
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

