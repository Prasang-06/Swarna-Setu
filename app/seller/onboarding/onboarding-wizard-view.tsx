"use client";

import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  FileText,
  Lock,
  RefreshCw,
  Save,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
} from "lucide-react";
import { useDemoStore } from "@/components/demo-store";
import {
  getShopOnboardingWorkspaceAction,
  removeShopKycDocumentAction,
  saveShopOnboardingDraftAction,
  submitShopOnboardingApplicationAction,
  uploadShopKycDocumentAction,
} from "@/actions/onboarding";
import {
  BUSINESS_ENTITY_TYPES,
  BUSINESS_ENTITY_TYPE_LABELS,
  KYC_DOCUMENT_TYPES,
  KYC_DOCUMENT_TYPE_LABELS,
  type BusinessEntityType,
  type KycDocumentType,
} from "@/lib/onboarding/schemas";
import type {
  OnboardingApplicationDTO,
  ShopOnboardingWorkspaceDTO,
} from "@/lib/onboarding/types";
import { niceDate } from "@/lib/catalogue/formatters";

interface OnboardingWizardViewProps {
  user: {
    id: string;
    displayName: string;
    email: string | null;
  };
  memberships: Array<{
    shopId: string;
    role: string;
    shop: {
      id: string;
      slug: string;
      displayName: string;
      verificationStatus: string;
      sellingStatus: string;
    };
  }>;
  initialWorkspace: ShopOnboardingWorkspaceDTO;
  initialRequestedStep?: number;
}

interface OnboardingFormState {
  tradeDisplayName: string;
  legalBusinessName: string;
  businessEntityType: "" | BusinessEntityType;
  contactPersonName: string;
  contactPhone: string;
  contactEmail: string;
  websiteUrl: string;
  businessSummary: string;
  gstin: string;
  pan: string;
  bisHallmarkLicense: string;
  bisHallmarkAuthority: string;
  bisHallmarkValidUntil: string;
  registeredAddressLine1: string;
  registeredAddressLine2: string;
  locality: string;
  city: string;
  state: string;
  pincode: string;
  onboardingNotes: string;
  declarationAccepted: boolean;
}

function mapAppToFormState(
  app: OnboardingApplicationDTO,
  shop: ShopOnboardingWorkspaceDTO["shop"]
): OnboardingFormState {
  return {
    tradeDisplayName: app.tradeDisplayName || shop.displayName || "",
    legalBusinessName: app.legalBusinessName ?? shop.legalName ?? "",
    businessEntityType: app.businessEntityType ?? "",
    contactPersonName: app.contactPersonName ?? "",
    contactPhone: app.contactPhone ?? shop.contactPhone ?? "",
    contactEmail: app.contactEmail ?? shop.contactEmail ?? "",
    websiteUrl: app.websiteUrl ?? shop.website ?? "",
    businessSummary: app.businessSummary ?? shop.description ?? "",
    gstin: app.gstin ?? "",
    pan: app.pan ?? "",
    bisHallmarkLicense: app.bisHallmarkLicense ?? "",
    bisHallmarkAuthority: app.bisHallmarkAuthority ?? "",
    bisHallmarkValidUntil: app.bisHallmarkValidUntil ?? "",
    registeredAddressLine1: app.registeredAddressLine1 ?? shop.address ?? "",
    registeredAddressLine2: app.registeredAddressLine2 ?? "",
    locality: app.locality ?? shop.locality ?? "",
    city: app.city ?? "Nagpur",
    state: app.state ?? "Maharashtra",
    pincode: app.pincode ?? "",
    onboardingNotes: app.onboardingNotes ?? "",
    declarationAccepted: Boolean(app.declarationAccepted),
  };
}

const STEPS = [
  { id: 1, title: "Showroom & Contact", subtitle: "Business & applicant details" },
  { id: 2, title: "Compliance & Address", subtitle: "GSTIN, PAN, BIS & premises" },
  { id: 3, title: "Private KYC Vault", subtitle: "Encrypted document upload" },
  { id: 4, title: "Review & Status", subtitle: "Confirm & submit application" },
] as const;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatVerificationStatusHeading(status: string): string {
  switch (status) {
    case "not_submitted":
      return "Onboarding Draft in Progress (Not Yet Submitted)";
    case "submitted":
      return "Application Submitted — Pending Manual Verification";
    case "under_review":
      return "KYC Application Under Platform Review";
    case "verified":
      return "Verified & Approved Jewellery Showroom";
    case "rejected":
      return "Application Returned — Updates Required";
    case "suspended":
      return "Showroom Selling Status Suspended";
    default:
      return `Verification Status: ${status}`;
  }
}

export default function OnboardingWizardView({
  user,
  memberships,
  initialWorkspace,
  initialRequestedStep,
}: OnboardingWizardViewProps) {
  const router = useRouter();
  const { showToast } = useDemoStore();
  const kycFileInputRef = useRef<HTMLInputElement | null>(null);

  const [workspace, setWorkspace] = useState<ShopOnboardingWorkspaceDTO>(initialWorkspace);
  const [form, setForm] = useState<OnboardingFormState>(() =>
    mapAppToFormState(initialWorkspace.application, initialWorkspace.shop)
  );
  const [step, setStep] = useState<number>(() => {
    if (initialRequestedStep && initialRequestedStep >= 1 && initialRequestedStep <= 4) {
      return initialRequestedStep;
    }
    if (initialWorkspace.shop.verificationStatus !== "not_submitted") {
      return 4;
    }
    return initialWorkspace.application.currentStep || 1;
  });

  const [savingDraft, setSavingDraft] = useState(false);
  const [submittingApp, setSubmittingApp] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [formBannerError, setFormBannerError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Private KYC upload state
  const [docType, setDocType] = useState<KycDocumentType>("gst_certificate");
  const [docTitle, setDocTitle] = useState("");
  const [docReference, setDocReference] = useState("");
  const [docNotes, setDocNotes] = useState("");
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [removingDocId, setRemovingDocId] = useState<string | null>(null);

  const shop = workspace.shop;
  const isDraftOrRejected =
    shop.verificationStatus === "not_submitted" || shop.verificationStatus === "rejected";
  const canEdit = workspace.canEditOnboarding && workspace.isEditableStatus;

  const maxSizeMb = useMemo(() => {
    return (workspace.policy.maxFileSizeBytes / (1024 * 1024))
      .toFixed(1)
      .replace(/\.0$/, "");
  }, [workspace.policy.maxFileSizeBytes]);

  function extractIssues(issues?: Array<{ field?: string; message: string }>) {
    const map: Record<string, string> = {};
    for (const issue of issues ?? []) {
      if (issue.field && !map[issue.field]) {
        map[issue.field] = issue.message;
      }
    }
    setFieldErrors(map);
  }

  async function refreshWorkspace(targetShopId = shop.id) {
    setRefreshing(true);
    const res = await getShopOnboardingWorkspaceAction(targetShopId);
    setRefreshing(false);
    if (!res.success) {
      showToast(res.error.message || "Could not refresh onboarding state.", "error");
      return;
    }
    setWorkspace(res.data);
    setForm(mapAppToFormState(res.data.application, res.data.shop));
  }

  function buildDraftPayload(targetStep: number) {
    return {
      currentStep: targetStep,
      tradeDisplayName: form.tradeDisplayName,
      legalBusinessName: form.legalBusinessName || null,
      businessEntityType: form.businessEntityType || null,
      contactPersonName: form.contactPersonName || null,
      contactPhone: form.contactPhone || null,
      contactEmail: form.contactEmail || null,
      websiteUrl: form.websiteUrl || null,
      businessSummary: form.businessSummary || null,
      gstin: form.gstin || null,
      pan: form.pan || null,
      bisHallmarkLicense: form.bisHallmarkLicense || null,
      bisHallmarkAuthority: form.bisHallmarkAuthority || null,
      bisHallmarkValidUntil: form.bisHallmarkValidUntil || null,
      registeredAddressLine1: form.registeredAddressLine1 || null,
      registeredAddressLine2: form.registeredAddressLine2 || null,
      locality: form.locality || null,
      city: form.city || null,
      state: form.state || null,
      pincode: form.pincode || null,
      onboardingNotes: form.onboardingNotes || null,
      declarationAccepted: form.declarationAccepted,
    };
  }

  async function handleSaveDraft(nextStep?: number) {
    if (!canEdit) return;
    setFormBannerError("");
    setFieldErrors({});
    setSavingDraft(true);

    const stepToSave = nextStep ?? step;
    const res = await saveShopOnboardingDraftAction(shop.id, buildDraftPayload(stepToSave));
    setSavingDraft(false);

    if (!res.success) {
      extractIssues(res.error.details);
      setFormBannerError(res.error.message || "Could not save onboarding draft.");
      showToast(res.error.message || "Draft validation failed.", "error");
      return;
    }

    setWorkspace((prev) => ({
      ...prev,
      application: res.data,
      shop: {
        ...prev.shop,
        displayName: res.data.tradeDisplayName,
        legalName: res.data.legalBusinessName,
        locality: res.data.locality,
        address: res.data.registeredAddressLine1,
        contactEmail: res.data.contactEmail,
        contactPhone: res.data.contactPhone,
        website: res.data.websiteUrl,
        description: res.data.businessSummary,
      },
    }));

    if (nextStep && nextStep !== step) {
      setStep(nextStep);
    }

    showToast(
      nextStep && nextStep > step
        ? `Saved progress & continued to Step ${nextStep}.`
        : "Onboarding draft saved to PostgreSQL.",
      "success"
    );
  }

  async function handleUploadKycDocument(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canEdit) return;
    setFormBannerError("");
    setFieldErrors({});

    const file = kycFileInputRef.current?.files?.[0];
    if (!file) {
      setFieldErrors({ file: "Select a PDF, JPEG, PNG, or WebP document first." });
      showToast("Select a KYC document file first.", "error");
      return;
    }

    const fd = new FormData();
    fd.set("file", file);
    fd.set("documentType", docType);
    if (docTitle.trim()) fd.set("documentTitle", docTitle.trim());
    if (docReference.trim()) fd.set("documentReference", docReference.trim());
    if (docNotes.trim()) fd.set("notes", docNotes.trim());

    setUploadingDoc(true);
    const res = await uploadShopKycDocumentAction(shop.id, fd);
    setUploadingDoc(false);

    if (!res.success) {
      extractIssues(res.error.details);
      setFormBannerError(res.error.message || "KYC document upload failed.");
      showToast(res.error.message || "KYC document upload failed.", "error");
      return;
    }

    setDocTitle("");
    setDocReference("");
    setDocNotes("");
    if (kycFileInputRef.current) kycFileInputRef.current.value = "";
    showToast("KYC document stored in private encrypted vault.", "success");
    await refreshWorkspace(shop.id);
  }

  async function handleRemoveKycDocument(documentId: string) {
    if (!canEdit) return;
    setRemovingDocId(documentId);
    const res = await removeShopKycDocumentAction(shop.id, documentId);
    setRemovingDocId(null);

    if (!res.success) {
      showToast(res.error.message || "Could not remove document.", "error");
      return;
    }

    showToast("KYC document removed from active submission.", "info");
    await refreshWorkspace(shop.id);
  }

  async function handleSubmitApplication() {
    if (!canEdit || !isDraftOrRejected) return;
    setFormBannerError("");
    setFieldErrors({});
    setSubmittingApp(true);

    const res = await submitShopOnboardingApplicationAction(shop.id, buildDraftPayload(4));
    setSubmittingApp(false);

    if (!res.success) {
      extractIssues(res.error.details);
      setFormBannerError(res.error.message || "Please review highlighted fields before submitting.");
      showToast(res.error.message || "Submission incomplete.", "error");
      return;
    }

    setWorkspace(res.data);
    setForm(mapAppToFormState(res.data.application, res.data.shop));
    setStep(4);
    showToast(
      "Showroom application submitted! Platform Administration will review your KYC details.",
      "success"
    );
    router.refresh();
  }

  return (
    <main style={{ minHeight: "100vh", background: "var(--paper)", padding: "28px 18px 64px" }}>
      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        {/* Header Bar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 16,
            flexWrap: "wrap",
            marginBottom: 20,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6, flexWrap: "wrap" }}>
              <Link href="/seller/dashboard" className="button button--quiet button--sm">
                <ArrowLeft size={13} /> Jeweller Dashboard
              </Link>
              <span className="hero-eyebrow" style={{ margin: 0 }}>
                Module 04A · Private Onboarding &amp; KYC Vault
              </span>
            </div>
            <h1 style={{ fontSize: 28, margin: "4px 0 4px" }}>{shop.displayName}</h1>
            <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
              Signed in as <strong>{user.displayName}</strong> ({workspace.callerRole}) · Last draft
              saved {niceDate(workspace.application.draftSavedAt)}
            </p>
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {memberships.length > 1 && (
              <select
                aria-label="Switch showroom onboarding workspace"
                className="select"
                value={shop.id}
                onChange={(e) => {
                  const nextShopId = e.target.value;
                  router.push(`/seller/onboarding?shopId=${nextShopId}`);
                  void refreshWorkspace(nextShopId);
                }}
              >
                {memberships.map((m) => (
                  <option key={m.shopId} value={m.shopId}>
                    {m.shop.displayName} ({m.role})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              className="button button--light button--sm"
              onClick={() => void refreshWorkspace(shop.id)}
              disabled={refreshing}
            >
              <RefreshCw size={13} /> {refreshing ? "Syncing..." : "Refresh"}
            </button>
          </div>
        </div>

        {/* Status Summary Banner */}
        <div
          style={{
            background:
              shop.verificationStatus === "verified"
                ? "var(--green-soft)"
                : shop.verificationStatus === "rejected" || shop.verificationStatus === "suspended"
                ? "var(--red-soft)"
                : "#fbf3df",
            border: `1px solid ${
              shop.verificationStatus === "verified"
                ? "var(--green)"
                : shop.verificationStatus === "rejected" || shop.verificationStatus === "suspended"
                ? "var(--red)"
                : "var(--gold)"
            }`,
            borderRadius: "var(--radius)",
            padding: "16px 18px",
            marginBottom: 20,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flex: 1 }}>
            {shop.verificationStatus === "verified" ? (
              <CheckCircle2 size={20} color="var(--green)" style={{ flexShrink: 0, marginTop: 2 }} />
            ) : shop.verificationStatus === "rejected" || shop.verificationStatus === "suspended" ? (
              <AlertTriangle size={20} color="var(--red)" style={{ flexShrink: 0, marginTop: 2 }} />
            ) : (
              <Clock size={20} color="var(--gold-dark)" style={{ flexShrink: 0, marginTop: 2 }} />
            )}
            <div style={{ fontSize: 13 }}>
              <strong style={{ display: "block", marginBottom: 4 }}>
                {formatVerificationStatusHeading(shop.verificationStatus)}
              </strong>
              <span style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                {shop.verificationStatus === "not_submitted" &&
                  "Your draft persists directly in PostgreSQL across sessions. Complete your compliance identifiers and optional KYC documents before submitting for manual Platform Administration review."}
                {shop.verificationStatus === "submitted" &&
                  "Your onboarding dossier is locked in the review queue with selling status pending. You may still attach supplementary KYC documents prior to active verification review or stage draft catalogue items in your dashboard."}
                {shop.verificationStatus === "under_review" &&
                  "Platform Verification team is actively inspecting your business records and KYC files. Editing is temporarily locked during review."}
                {shop.verificationStatus === "verified" &&
                  "Showroom verification is complete and your selling status is active on the AURIVON marketplace."}
                {shop.verificationStatus === "rejected" &&
                  "Please review any feedback below, update your business details or KYC documents, and re-submit your application."}
                {shop.verificationStatus === "suspended" &&
                  "Your showroom selling privileges are suspended. Contact Platform Governance for assistance."}
              </span>
            </div>
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <span
              className={`badge ${
                shop.verificationStatus === "verified"
                  ? "badge--success"
                  : shop.verificationStatus === "rejected" || shop.verificationStatus === "suspended"
                  ? "badge--danger"
                  : "badge--warning"
              }`}
            >
              Verification: {shop.verificationStatus}
            </span>
            <span
              className={`badge ${shop.sellingStatus === "active" ? "badge--success" : "badge--warning"}`}
            >
              Selling: {shop.sellingStatus}
            </span>
          </div>
        </div>

        {/* Policy-Neutral Governance Callout */}
        <div className="inline-note" style={{ marginBottom: 22 }}>
          <Lock size={14} style={{ display: "inline", marginRight: 6, verticalAlign: "text-bottom" }} />
          <strong>Private Data Boundary &amp; Open Compliance Policy:</strong> GSTIN, PAN, BIS Hallmark
          licence details, and KYC files stay strictly inside AURIVON&apos;s private bucket (
          <code>{workspace.policy.bucketName}</code>) and are never displayed on public storefronts or
          accessed by unprivileged shop staff. Regulatory document types remain optional while platform
          verification checklists are finalized.
        </div>

        {/* 4-Step Stepper */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: 10,
            marginBottom: 22,
          }}
        >
          {STEPS.map((s) => {
            const active = step === s.id;
            const completed =
              (s.id === 1 && Boolean(form.tradeDisplayName && form.contactPersonName && form.contactPhone)) ||
              (s.id === 2 && Boolean(form.registeredAddressLine1 && form.locality && form.pincode)) ||
              (s.id === 3 && workspace.documents.length > 0) ||
              (s.id === 4 && shop.verificationStatus !== "not_submitted");

            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                style={{
                  textAlign: "left",
                  padding: "12px 14px",
                  borderRadius: "var(--radius)",
                  border: `1.5px solid ${active ? "var(--gold-dark)" : "var(--line)"}`,
                  background: active ? "#fff" : "var(--paper-2)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  boxShadow: active ? "0 6px 18px rgba(28, 25, 23, 0.06)" : "none",
                }}
              >
                <span
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: "50%",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 12,
                    fontWeight: 800,
                    background: active
                      ? "var(--gold-dark)"
                      : completed
                      ? "var(--green-soft)"
                      : "var(--line)",
                    color: active ? "#fff" : completed ? "var(--green)" : "var(--muted)",
                    flexShrink: 0,
                  }}
                >
                  {completed && !active ? <Check size={14} /> : s.id}
                </span>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--ink)" }}>{s.title}</div>
                  <div style={{ fontSize: 11, color: "var(--muted)" }}>{s.subtitle}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Form Error Summary */}
        {formBannerError && (
          <div
            role="alert"
            style={{
              background: "var(--red-soft)",
              border: "1px solid var(--red)",
              color: "var(--red)",
              borderRadius: "var(--radius)",
              padding: "12px 14px",
              fontSize: 13,
              marginBottom: 18,
              display: "flex",
              alignItems: "center",
              gap: 10,
            }}
          >
            <AlertCircle size={17} style={{ flexShrink: 0 }} />
            <span>{formBannerError}</span>
          </div>
        )}

        {/* STEP 1: SHOWROOM & CONTACT IDENTITY */}
        {step === 1 && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Step 1 · Business &amp; Authorized Contact Identity</h2>
                <p>Core showroom display identity and the proprietor or authorized onboarding representative.</p>
              </div>
              <span className="badge badge--gold">Persisted in PostgreSQL</span>
            </div>
            <div className="panel-body">
              <div className="form-grid">
                <LightField
                  id="ob-display-name"
                  label="Showroom Trade / Display Name *"
                  error={fieldErrors.tradeDisplayName}
                >
                  <input
                    id="ob-display-name"
                    value={form.tradeDisplayName}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, tradeDisplayName: e.target.value })}
                    placeholder="e.g. Heritage Gold Palace"
                  />
                </LightField>

                <LightField
                  id="ob-legal-name"
                  label="Registered Legal Business Name (Optional)"
                  error={fieldErrors.legalBusinessName}
                >
                  <input
                    id="ob-legal-name"
                    value={form.legalBusinessName}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, legalBusinessName: e.target.value })}
                    placeholder="e.g. Heritage Gold & Diamonds Pvt Ltd"
                  />
                </LightField>

                <LightField
                  id="ob-entity-type"
                  label="Legal Entity Constitution (Optional)"
                  error={fieldErrors.businessEntityType}
                >
                  <select
                    id="ob-entity-type"
                    value={form.businessEntityType}
                    disabled={!canEdit}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        businessEntityType: e.target.value as "" | BusinessEntityType,
                      })
                    }
                  >
                    <option value="">Not specified</option>
                    {BUSINESS_ENTITY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {BUSINESS_ENTITY_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </LightField>

                <LightField
                  id="ob-contact-person"
                  label="Authorized Contact / Proprietor Name *"
                  error={fieldErrors.contactPersonName}
                >
                  <input
                    id="ob-contact-person"
                    value={form.contactPersonName}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, contactPersonName: e.target.value })}
                    placeholder="e.g. Rajesh Soni"
                  />
                </LightField>

                <LightField
                  id="ob-contact-phone"
                  label="Business Contact Phone *"
                  error={fieldErrors.contactPhone}
                >
                  <input
                    id="ob-contact-phone"
                    type="tel"
                    value={form.contactPhone}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                    placeholder="+91 98220 00000"
                  />
                </LightField>

                <LightField
                  id="ob-contact-email"
                  label="Business Contact Email *"
                  error={fieldErrors.contactEmail}
                >
                  <input
                    id="ob-contact-email"
                    type="email"
                    value={form.contactEmail}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                    placeholder="compliance@showroom.com"
                  />
                </LightField>

                <LightField
                  id="ob-website"
                  label="Official Website URL (Optional)"
                  error={fieldErrors.websiteUrl}
                >
                  <input
                    id="ob-website"
                    type="url"
                    value={form.websiteUrl}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, websiteUrl: e.target.value })}
                    placeholder="https://yourshowroom.com"
                  />
                </LightField>

                <div className="form-field form-field--full">
                  <label htmlFor="ob-summary">Showroom Heritage &amp; Craftsmanship Overview (Optional)</label>
                  <textarea
                    id="ob-summary"
                    rows={3}
                    value={form.businessSummary}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, businessSummary: e.target.value })}
                    placeholder="Describe heritage years, specialties (22K bridal, temple gold, diamond solitaires), and Nagpur showroom milestones..."
                  />
                  {fieldErrors.businessSummary && (
                    <span style={{ color: "var(--red)", fontSize: 11.5 }}>{fieldErrors.businessSummary}</span>
                  )}
                </div>
              </div>

              <div className="form-actions" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="button button--light"
                  disabled={!canEdit || savingDraft}
                  onClick={() => void handleSaveDraft(1)}
                >
                  <Save size={14} /> {savingDraft ? "Saving..." : "Save Draft"}
                </button>
                <button
                  type="button"
                  className="button button--gold"
                  disabled={savingDraft}
                  onClick={() => (canEdit ? void handleSaveDraft(2) : setStep(2))}
                >
                  {canEdit ? "Save & Continue to Compliance" : "Next: Compliance & Address"}{" "}
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* STEP 2: COMPLIANCE IDENTIFIERS & REGISTERED ADDRESS */}
        {step === 2 && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Step 2 · Regulatory Identifiers &amp; Registered Showroom Address</h2>
                <p>
                  Enter GSTIN, PAN, BIS Hallmark registration (optional under current baseline), and complete
                  registered premises coordinates.
                </p>
              </div>
              <span className="badge badge--gold">Private Verification Only</span>
            </div>
            <div className="panel-body">
              <div className="form-grid">
                <LightField
                  id="ob-gstin"
                  label="GSTIN (Optional · 15-char Indian format)"
                  error={fieldErrors.gstin}
                >
                  <input
                    id="ob-gstin"
                    value={form.gstin}
                    disabled={!canEdit}
                    maxLength={15}
                    onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
                    placeholder="e.g. 27AABCU9603R1ZM"
                  />
                </LightField>

                <LightField
                  id="ob-pan"
                  label="Business / Proprietor PAN (Optional · 10-char format)"
                  error={fieldErrors.pan}
                >
                  <input
                    id="ob-pan"
                    value={form.pan}
                    disabled={!canEdit}
                    maxLength={10}
                    onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
                    placeholder="e.g. AABCU9603R"
                  />
                </LightField>

                <LightField
                  id="ob-bis-license"
                  label="BIS Hallmark Certificate / Licence No. (Optional)"
                  error={fieldErrors.bisHallmarkLicense}
                >
                  <input
                    id="ob-bis-license"
                    value={form.bisHallmarkLicense}
                    disabled={!canEdit}
                    onChange={(e) =>
                      setForm({ ...form, bisHallmarkLicense: e.target.value.toUpperCase() })
                    }
                    placeholder="e.g. BIS-NGP-784512"
                  />
                </LightField>

                <LightField
                  id="ob-bis-authority"
                  label="BIS Issuing Regional Office (Optional)"
                  error={fieldErrors.bisHallmarkAuthority}
                >
                  <input
                    id="ob-bis-authority"
                    value={form.bisHallmarkAuthority}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, bisHallmarkAuthority: e.target.value })}
                    placeholder="e.g. BIS Nagpur Branch Office"
                  />
                </LightField>

                <LightField
                  id="ob-bis-valid"
                  label="BIS Licence Valid Until (Optional)"
                  error={fieldErrors.bisHallmarkValidUntil}
                >
                  <input
                    id="ob-bis-valid"
                    type="date"
                    value={form.bisHallmarkValidUntil}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, bisHallmarkValidUntil: e.target.value })}
                  />
                </LightField>

                <div />

                <LightField
                  id="ob-addr1"
                  label="Registered Showroom Street Address *"
                  error={fieldErrors.registeredAddressLine1}
                >
                  <input
                    id="ob-addr1"
                    value={form.registeredAddressLine1}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, registeredAddressLine1: e.target.value })}
                    placeholder="Shop / Floor, Complex, Main Road"
                  />
                </LightField>

                <LightField
                  id="ob-addr2"
                  label="Landmark / Suite (Optional)"
                  error={fieldErrors.registeredAddressLine2}
                >
                  <input
                    id="ob-addr2"
                    value={form.registeredAddressLine2}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, registeredAddressLine2: e.target.value })}
                    placeholder="Opposite landmark or jewellery arcade"
                  />
                </LightField>

                <LightField
                  id="ob-locality"
                  label="Locality / Jewellery Market *"
                  error={fieldErrors.locality}
                >
                  <input
                    id="ob-locality"
                    value={form.locality}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, locality: e.target.value })}
                    placeholder="e.g. Dharampeth / Itwari Sarafa"
                  />
                </LightField>

                <LightField id="ob-city" label="City *" error={fieldErrors.city}>
                  <input
                    id="ob-city"
                    value={form.city}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="Nagpur"
                  />
                </LightField>

                <LightField id="ob-state" label="State *" error={fieldErrors.state}>
                  <input
                    id="ob-state"
                    value={form.state}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    placeholder="Maharashtra"
                  />
                </LightField>

                <LightField id="ob-pincode" label="6-Digit PIN Code *" error={fieldErrors.pincode}>
                  <input
                    id="ob-pincode"
                    inputMode="numeric"
                    maxLength={6}
                    value={form.pincode}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                    placeholder="440010"
                  />
                </LightField>

                <div className="form-field form-field--full">
                  <label htmlFor="ob-notes">Notes for Verification Reviewer (Optional)</label>
                  <textarea
                    id="ob-notes"
                    rows={2}
                    value={form.onboardingNotes}
                    disabled={!canEdit}
                    onChange={(e) => setForm({ ...form, onboardingNotes: e.target.value })}
                    placeholder="Any clarifications regarding trade name vs legal entity name or premises verification timing..."
                  />
                  {fieldErrors.onboardingNotes && (
                    <span style={{ color: "var(--red)", fontSize: 11.5 }}>{fieldErrors.onboardingNotes}</span>
                  )}
                </div>
              </div>

              <div className="form-actions" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="button button--quiet"
                    onClick={() => setStep(1)}
                  >
                    <ArrowLeft size={14} /> Step 1
                  </button>
                  <button
                    type="button"
                    className="button button--light"
                    disabled={!canEdit || savingDraft}
                    onClick={() => void handleSaveDraft(2)}
                  >
                    <Save size={14} /> {savingDraft ? "Saving..." : "Save Draft"}
                  </button>
                </div>

                <button
                  type="button"
                  className="button button--gold"
                  disabled={savingDraft}
                  onClick={() => (canEdit ? void handleSaveDraft(3) : setStep(3))}
                >
                  {canEdit ? "Save & Continue to KYC Vault" : "Next: Private KYC Vault"}{" "}
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* STEP 3: PRIVATE KYC DOCUMENT VAULT */}
        {step === 3 && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Step 3 · Private KYC Document Vault</h2>
                <p>
                  Accepted formats: PDF, JPEG, PNG, WebP (up to {maxSizeMb} MB each · max{" "}
                  {workspace.policy.maxDocumentsPerShop} documents). Files are stored privately in{" "}
                  <code>{workspace.policy.bucketName}</code> and verified by binary signature + SHA-256.
                </p>
              </div>
              <span className="badge badge--warning">
                {workspace.documents.length} / {workspace.policy.maxDocumentsPerShop} Uploaded
              </span>
            </div>

            <div className="panel-body">
              {canEdit && (
                <form
                  onSubmit={handleUploadKycDocument}
                  style={{
                    background: "var(--paper-2)",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: 18,
                    marginBottom: 22,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      marginBottom: 14,
                      flexWrap: "wrap",
                    }}
                  >
                    <strong style={{ fontSize: 14 }}>Upload KYC / Compliance Document</strong>
                    <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                      Mandatory checklist currently optional (Decisions 01 &amp; 23 open)
                    </span>
                  </div>

                  <div className="form-grid">
                    <LightField
                      id="kyc-doc-type"
                      label="Document Category *"
                      error={fieldErrors.documentType}
                    >
                      <select
                        id="kyc-doc-type"
                        value={docType}
                        onChange={(e) => setDocType(e.target.value as KycDocumentType)}
                      >
                        {KYC_DOCUMENT_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {KYC_DOCUMENT_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </LightField>

                    <LightField
                      id="kyc-doc-title"
                      label="Document Label (Optional)"
                      error={fieldErrors.documentTitle}
                    >
                      <input
                        id="kyc-doc-title"
                        value={docTitle}
                        onChange={(e) => setDocTitle(e.target.value)}
                        placeholder="e.g. FY26 GST Certificate"
                      />
                    </LightField>

                    <LightField
                      id="kyc-doc-ref"
                      label="Certificate Reference / ID (Optional)"
                      error={fieldErrors.documentReference}
                    >
                      <input
                        id="kyc-doc-ref"
                        value={docReference}
                        onChange={(e) => setDocReference(e.target.value)}
                        placeholder="Optional reference code"
                      />
                    </LightField>

                    <LightField id="kyc-doc-file" label="Document File (PDF / Image) *" error={fieldErrors.file}>
                      <input
                        ref={kycFileInputRef}
                        id="kyc-doc-file"
                        type="file"
                        accept="application/pdf,image/jpeg,image/png,image/webp"
                      />
                    </LightField>

                    <div className="form-field form-field--full">
                      <label htmlFor="kyc-doc-notes">Notes (Optional)</label>
                      <input
                        id="kyc-doc-notes"
                        value={docNotes}
                        onChange={(e) => setDocNotes(e.target.value)}
                        placeholder="Any page/document clarification for verification review"
                      />
                    </div>
                  </div>

                  <div style={{ marginTop: 14, display: "flex", justifyContent: "flex-end" }}>
                    <button type="submit" className="button button--gold" disabled={uploadingDoc}>
                      <Upload size={14} />{" "}
                      {uploadingDoc ? "Validating & Encrypting Upload..." : "Upload to Private Vault"}
                    </button>
                  </div>
                </form>
              )}

              {/* Uploaded KYC Documents List */}
              {workspace.documents.length === 0 ? (
                <div
                  style={{
                    border: "1px dashed var(--line)",
                    borderRadius: "var(--radius)",
                    padding: "28px 18px",
                    textAlign: "center",
                    color: "var(--muted)",
                    fontSize: 13,
                    marginBottom: 18,
                  }}
                >
                  <FileText size={28} style={{ margin: "0 auto 8px", opacity: 0.65 }} />
                  <p style={{ margin: 0 }}>
                    No KYC documents uploaded yet. You may upload GST, PAN, BIS hallmark, or showroom
                    address documents above, or proceed to Review &amp; Submit if preparing basic
                    registration details first.
                  </p>
                </div>
              ) : (
                <div className="table-wrap" style={{ marginBottom: 18 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Category &amp; Label</th>
                        <th>File &amp; Format</th>
                        <th>Size &amp; SHA-256</th>
                        <th>Uploaded</th>
                        <th>Private Access</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workspace.documents.map((doc) => (
                        <tr key={doc.id}>
                          <td>
                            <strong style={{ display: "block" }}>
                              {KYC_DOCUMENT_TYPE_LABELS[doc.documentType] ?? doc.documentType}
                            </strong>
                            {doc.documentTitle && (
                              <span style={{ fontSize: 11.5, color: "var(--muted)", display: "block" }}>
                                {doc.documentTitle}
                              </span>
                            )}
                            {doc.documentReference && (
                              <span style={{ fontSize: 11, color: "var(--muted)" }}>
                                Ref: <code>{doc.documentReference}</code>
                              </span>
                            )}
                          </td>
                          <td>
                            <div style={{ fontWeight: 600, fontSize: 12.5 }}>{doc.originalFileName}</div>
                            <span style={{ fontSize: 11, color: "var(--muted)" }}>{doc.mimeType}</span>
                          </td>
                          <td>
                            <div>{formatFileSize(doc.fileSizeBytes)}</div>
                            <code style={{ fontSize: 10.5, color: "var(--muted)" }}>
                              {doc.sha256Checksum.slice(0, 12)}...
                            </code>
                          </td>
                          <td>{niceDate(doc.createdAt)}</td>
                          <td>
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              <a
                                href={doc.retrievalPath}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="button button--light button--sm"
                              >
                                <ExternalLink size={12} /> View
                              </a>
                              {canEdit && (
                                <button
                                  type="button"
                                  className="button button--quiet button--sm"
                                  disabled={removingDocId === doc.id}
                                  onClick={() => void handleRemoveKycDocument(doc.id)}
                                >
                                  <Trash2 size={12} />{" "}
                                  {removingDocId === doc.id ? "Removing..." : "Remove"}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="form-actions" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <button type="button" className="button button--quiet" onClick={() => setStep(2)}>
                  <ArrowLeft size={14} /> Step 2: Compliance
                </button>
                <button type="button" className="button button--gold" onClick={() => setStep(4)}>
                  Continue to Review &amp; Submit <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* STEP 4: REVIEW, SUBMIT & VERIFICATION STATUS */}
        {step === 4 && (
          <div style={{ display: "grid", gap: 20 }}>
            <section className="panel" style={{ marginBottom: 0 }}>
              <div className="panel-head">
                <div>
                  <h2>Step 4 · Review, Declaration &amp; Application Status</h2>
                  <p>
                    Verify all showroom business information before final submission for manual Platform
                    Administration review.
                  </p>
                </div>
                <span className="badge badge--gold">
                  {shop.verificationStatus === "not_submitted" ? "Ready to Submit" : shop.verificationStatus}
                </span>
              </div>

              <div className="panel-body">
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                    gap: 14,
                    marginBottom: 20,
                  }}
                >
                  <SummaryBox
                    icon={<Store size={15} />}
                    title="Showroom Identity & Contact"
                    rows={[
                      ["Display Name", form.tradeDisplayName || "—"],
                      ["Legal Business Name", form.legalBusinessName || "Not provided"],
                      [
                        "Entity Type",
                        form.businessEntityType
                          ? BUSINESS_ENTITY_TYPE_LABELS[form.businessEntityType]
                          : "Not specified",
                      ],
                      ["Primary Contact", form.contactPersonName || "—"],
                      ["Phone", form.contactPhone || "—"],
                      ["Email", form.contactEmail || "—"],
                    ]}
                    onEdit={canEdit ? () => setStep(1) : undefined}
                  />

                  <SummaryBox
                    icon={<ShieldCheck size={15} />}
                    title="Compliance & Registered Address"
                    rows={[
                      ["GSTIN", form.gstin || "Optional / Not entered"],
                      ["PAN", form.pan || "Optional / Not entered"],
                      ["BIS Hallmark Licence", form.bisHallmarkLicense || "Optional / Not entered"],
                      ["Street Address", form.registeredAddressLine1 || "—"],
                      [
                        "City / State / PIN",
                        [form.locality, form.city, form.state, form.pincode]
                          .filter(Boolean)
                          .join(", ") || "—",
                      ],
                      ["KYC Documents", `${workspace.documents.length} uploaded privately`],
                    ]}
                    onEdit={canEdit ? () => setStep(2) : undefined}
                  />
                </div>

                {isDraftOrRejected && canEdit ? (
                  <div
                    style={{
                      background: "var(--paper-2)",
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      padding: 18,
                    }}
                  >
                    <label
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 10,
                        cursor: "pointer",
                        fontSize: 13,
                        lineHeight: 1.55,
                      }}
                    >
                      <input
                        id="ob-declaration"
                        type="checkbox"
                        checked={form.declarationAccepted}
                        onChange={(e) =>
                          setForm({ ...form, declarationAccepted: e.target.checked })
                        }
                        style={{ width: "auto", marginTop: 3 }}
                      />
                      <span>
                        <strong>Applicant Accuracy Declaration *:</strong> I confirm that I am authorized to
                        register <strong>{form.tradeDisplayName || shop.displayName}</strong> on AURIVON,
                        all submitted showroom and compliance details are accurate, and I understand the
                        showroom will remain in <code>pending</code> selling status until manual Platform
                        Administration verification completes.
                      </span>
                    </label>
                    {fieldErrors.declarationAccepted && (
                      <div style={{ color: "var(--red)", fontSize: 12, marginTop: 8 }}>
                        {fieldErrors.declarationAccepted}
                      </div>
                    )}

                    <div
                      className="form-actions"
                      style={{ justifyContent: "space-between", flexWrap: "wrap", marginTop: 18 }}
                    >
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="button button--quiet"
                          onClick={() => setStep(3)}
                        >
                          <ArrowLeft size={14} /> Step 3: KYC Vault
                        </button>
                        <button
                          type="button"
                          className="button button--light"
                          disabled={savingDraft || submittingApp}
                          onClick={() => void handleSaveDraft(4)}
                        >
                          <Save size={14} /> Save Draft
                        </button>
                      </div>

                      <button
                        type="button"
                        className="button button--gold"
                        disabled={submittingApp || savingDraft}
                        onClick={() => void handleSubmitApplication()}
                      >
                        <FileCheck2 size={15} />{" "}
                        {submittingApp
                          ? "Submitting Application..."
                          : shop.verificationStatus === "rejected"
                          ? "Re-Submit Showroom Application"
                          : "Submit Showroom Application"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      background: "#fff",
                      border: "1px solid var(--gold)",
                      borderRadius: "var(--radius)",
                      padding: 20,
                    }}
                  >
                    <h3 style={{ margin: "0 0 8px", fontSize: 17, display: "flex", alignItems: "center", gap: 8 }}>
                      <Building2 size={18} color="var(--gold-dark)" />
                      What Happens Next
                    </h3>
                    <ol style={{ margin: "0 0 14px", paddingLeft: 18, fontSize: 13, lineHeight: 1.7, color: "var(--ink)" }}>
                      <li>
                        <strong>Manual Verification Queue (Module 08):</strong> Authorized AURIVON Platform
                        Verification Administrators review your submitted showroom profile, compliance numbers,
                        and private KYC documents.
                      </li>
                      <li>
                        <strong>No Automatic Activation:</strong> Your showroom remains in{" "}
                        <code>{shop.sellingStatus}</code> selling status until approved, protecting customer
                        trust on the Nagpur marketplace.
                      </li>
                      <li>
                        <strong>Prepare Privately Meanwhile:</strong> Open your Jeweller Dashboard to add
                        private product drafts, photographs, pricing profiles, and test quotations.
                      </li>
                    </ol>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <Link href="/seller/dashboard" className="button button--gold">
                        Open Jeweller Dashboard <ArrowRight size={14} />
                      </Link>
                      {canEdit && (
                        <button
                          type="button"
                          className="button button--light"
                          onClick={() => setStep(3)}
                        >
                          Manage KYC Documents
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Verification & Onboarding Status Timeline */}
            <section className="panel" style={{ marginBottom: 0 }}>
              <div className="panel-head">
                <div>
                  <h2>Verification &amp; Status History Timeline</h2>
                  <p>Immutable chronological record from `shop_status_history`.</p>
                </div>
                <span className="badge badge--info">{workspace.statusHistory.length} Event(s)</span>
              </div>
              <div className="panel-body">
                {workspace.statusHistory.length === 0 ? (
                  <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
                    No status history events recorded yet.
                  </p>
                ) : (
                  <div style={{ display: "grid", gap: 10 }}>
                    {workspace.statusHistory.map((item) => (
                      <div
                        key={item.id}
                        style={{
                          padding: "10px 12px",
                          background: "var(--paper-2)",
                          border: "1px solid var(--line)",
                          borderRadius: 6,
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 10,
                          flexWrap: "wrap",
                          fontSize: 12.5,
                        }}
                      >
                        <div>
                          <span className="badge badge--gold">
                            {item.oldStatus ? `${item.oldStatus} -> ${item.newStatus}` : item.newStatus}
                          </span>
                          <span style={{ marginLeft: 10, fontWeight: 500 }}>
                            {item.reason || "Status recorded"}
                          </span>
                        </div>
                        <span style={{ color: "var(--muted)", fontSize: 11.5 }}>
                          {niceDate(item.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}

function LightField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && <span style={{ color: "var(--red)", fontSize: 11.5, marginTop: 3 }}>{error}</span>}
    </div>
  );
}

function SummaryBox({
  icon,
  title,
  rows,
  onEdit,
}: {
  icon: ReactNode;
  title: string;
  rows: Array<[string, string]>;
  onEdit?: () => void;
}) {
  return (
    <div
      style={{
        background: "var(--paper-2)",
        border: "1px solid var(--line)",
        borderRadius: "var(--radius)",
        padding: 16,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 12,
        }}
      >
        <strong style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13.5 }}>
          {icon} {title}
        </strong>
        {onEdit && (
          <button type="button" className="button button--quiet button--sm" onClick={onEdit}>
            Edit
          </button>
        )}
      </div>
      <div style={{ display: "grid", gap: 6, fontSize: 12.5 }}>
        {rows.map(([label, value]) => (
          <div
            key={label}
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 10,
              borderBottom: "1px dashed var(--line)",
              paddingBottom: 4,
            }}
          >
            <span style={{ color: "var(--muted)" }}>{label}</span>
            <strong style={{ textAlign: "right" }}>{value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
