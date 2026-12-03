"use client";

import Link from "next/link";
import { useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  ChevronRight,
  Gem,
  HelpCircle,
  ImagePlus,
  Lock,
  Sparkles,
  Store,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { useDemoStore } from "@/components/demo-store";
import { SiteFooter } from "@/components/site-footer";
import {
  createCustomJewelleryRequestAction,
  type CustomRequestStudioOptions,
} from "@/actions/custom-requests";
import type { SerializedCustomJewelleryRequest } from "@/lib/engagement/types";

const MAX_IMAGES = 6;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/pjpeg",
  "image/png",
  "image/webp",
]);

const BUDGET_PRESETS = [
  "Under ₹75,000",
  "₹75,000 – ₹1,50,000",
  "₹1,50,000 – ₹3,50,000",
  "₹3,50,000+ (Bridal / Heirloom)",
  "Need showroom estimate",
];

interface CustomRequestStudioProps {
  options: CustomRequestStudioOptions;
  initialShopId?: string;
  customer: {
    displayName: string;
    email: string;
    phone: string;
  };
}

interface PendingImageItem {
  id: string;
  file: File;
  previewUrl: string;
}

export function CustomRequestStudio({
  options,
  initialShopId,
  customer,
}: CustomRequestStudioProps) {
  const { showToast } = useDemoStore();
  const validInitialShop =
    initialShopId && options.verifiedShowrooms.some((s) => s.id === initialShopId)
      ? [initialShopId]
      : [];

  const [isPartial, setIsPartial] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [productTypeId, setProductTypeId] = useState("");
  const [jewelleryType, setJewelleryType] = useState("");
  const [metalPreference, setMetalPreference] = useState("");
  const [purityPreference, setPurityPreference] = useState("");
  const [stonePreference, setStonePreference] = useState("");
  const [occasion, setOccasion] = useState("");
  const [designDescription, setDesignDescription] = useState("");
  const [approxWeightGrams, setApproxWeightGrams] = useState("");
  const [weightNotes, setWeightNotes] = useState("");
  const [budgetMin, setBudgetMin] = useState("");
  const [budgetMax, setBudgetMax] = useState("");
  const [budgetLabel, setBudgetLabel] = useState("");
  const [preferredContact, setPreferredContact] = useState<"phone" | "email" | "either">("phone");
  const [customerPhone, setCustomerPhone] = useState(customer.phone || "");
  const [additionalRequirements, setAdditionalRequirements] = useState("");
  const [selectedShopIds, setSelectedShopIds] = useState<string[]>(validInitialShop);
  const [pendingImages, setPendingImages] = useState<PendingImageItem[]>([]);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdRequest, setCreatedRequest] =
    useState<SerializedCustomJewelleryRequest | null>(null);

  const rootCategories = useMemo(
    () => options.taxonomyTree.roots.filter((r) => r.isActive),
    [options.taxonomyTree.roots]
  );

  const selectedRoot = useMemo(
    () => rootCategories.find((r) => r.id === categoryId) ?? null,
    [rootCategories, categoryId]
  );

  const availableSubcategories = useMemo(
    () => selectedRoot?.subcategories.filter((s) => s.isActive) ?? [],
    [selectedRoot]
  );

  const selectedSubcategory = useMemo(
    () => availableSubcategories.find((s) => s.id === subcategoryId) ?? null,
    [availableSubcategories, subcategoryId]
  );

  const availableProductTypes = useMemo(
    () => selectedSubcategory?.productTypes.filter((p) => p.isActive) ?? [],
    [selectedSubcategory]
  );

  function handleCategoryChange(nextId: string) {
    setCategoryId(nextId);
    setSubcategoryId("");
    setProductTypeId("");
    if (nextId && !jewelleryType.trim()) {
      const found = rootCategories.find((r) => r.id === nextId);
      if (found) setJewelleryType(found.name);
    }
  }

  function handleSubcategoryChange(nextId: string) {
    setSubcategoryId(nextId);
    setProductTypeId("");
    if (nextId) {
      const found = availableSubcategories.find((s) => s.id === nextId);
      if (found) setJewelleryType(found.name);
    }
  }

  function handleProductTypeChange(nextId: string) {
    setProductTypeId(nextId);
    if (nextId) {
      const found = availableProductTypes.find((p) => p.id === nextId);
      if (found) setJewelleryType(found.name);
    }
  }

  function toggleShowroom(shopId: string) {
    setSelectedShopIds((prev) => {
      if (prev.includes(shopId)) {
        return prev.filter((id) => id !== shopId);
      }
      if (prev.length >= 3) {
        showToast(
          "You can route a custom brief to at most 3 verified showrooms at once.",
          "info"
        );
        return prev;
      }
      return [...prev, shopId];
    });
  }

  function handleFilesSelected(e: ChangeEvent<HTMLInputElement>) {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (fileList.length === 0) return;

    const remaining = MAX_IMAGES - pendingImages.length;
    if (remaining <= 0) {
      showToast(`Maximum ${MAX_IMAGES} reference images allowed per request.`, "error");
      return;
    }

    const accepted: PendingImageItem[] = [];
    for (const file of fileList.slice(0, remaining)) {
      const normalizedType = file.type.toLowerCase();
      if (!ALLOWED_MIME.has(normalizedType)) {
        showToast(
          `Skipped ${file.name}: Only JPG, PNG, or WebP reference images are accepted.`,
          "error"
        );
        continue;
      }
      if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
        showToast(
          `Skipped ${file.name}: File must be between 1 byte and 5 MiB.`,
          "error"
        );
        continue;
      }
      accepted.push({
        id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    if (fileList.length > remaining) {
      showToast(
        `Only ${remaining} additional image${remaining === 1 ? "" : "s"} added (limit ${MAX_IMAGES}).`,
        "info"
      );
    }

    if (accepted.length > 0) {
      setPendingImages((prev) => [...prev, ...accepted]);
    }
  }

  function removePendingImage(id: string) {
    setPendingImages((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  }

  function resetStudio() {
    pendingImages.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setCreatedRequest(null);
    setErrorMsg(null);
    setCategoryId("");
    setSubcategoryId("");
    setProductTypeId("");
    setJewelleryType("");
    setMetalPreference("");
    setPurityPreference("");
    setStonePreference("");
    setOccasion("");
    setDesignDescription("");
    setApproxWeightGrams("");
    setWeightNotes("");
    setBudgetMin("");
    setBudgetMax("");
    setBudgetLabel("");
    setAdditionalRequirements("");
    setPendingImages([]);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);

    if (designDescription.trim().length < 10) {
      setErrorMsg("Please describe your design idea in at least 10 characters.");
      return;
    }

    const payload = {
      shopIds: selectedShopIds,
      categoryId: categoryId || null,
      subcategoryId: subcategoryId || null,
      productTypeId: productTypeId || null,
      jewelleryType: jewelleryType.trim() || null,
      metalPreference: metalPreference.trim() || null,
      purityPreference: purityPreference.trim() || null,
      stonePreference: stonePreference.trim() || null,
      designDescription: designDescription.trim(),
      occasion: occasion.trim() || null,
      approxWeightGrams: approxWeightGrams.trim() || null,
      weightNotes: weightNotes.trim() || null,
      budgetMin: budgetMin.trim() || null,
      budgetMax: budgetMax.trim() || null,
      budgetLabel: budgetLabel.trim() || null,
      preferredContact,
      customerPhone: customerPhone.trim() || null,
      additionalRequirements: additionalRequirements.trim() || null,
      isPartial,
    };

    setBusy(true);
    try {
      let res;
      if (pendingImages.length > 0) {
        const fd = new FormData();
        fd.append("payload", JSON.stringify(payload));
        for (const item of pendingImages) {
          fd.append("files", item.file);
        }
        res = await createCustomJewelleryRequestAction(fd);
      } else {
        res = await createCustomJewelleryRequestAction(payload);
      }

      if (res.success) {
        pendingImages.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        setPendingImages([]);
        setCreatedRequest(res.data);
        showToast(
          selectedShopIds.length > 0
            ? `Custom brief ${res.data.referenceNumber} sent to ${res.data.linkedEnquiries.length} showroom(s).`
            : `Custom brief ${res.data.referenceNumber} saved securely to your studio drafts.`,
          "success"
        );
      } else {
        setErrorMsg(
          res.error.message || "Could not submit your custom jewellery request."
        );
        showToast(res.error.message || "Submission failed.", "error");
      }
    } catch (err) {
      console.error("[CUSTOM STUDIO SUBMIT]", err);
      setErrorMsg("An unexpected error occurred while submitting your brief.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <main className="page-shell" id="main-content" style={{ paddingBottom: 72 }}>
        <div className="container-wide" style={{ paddingTop: 22 }}>
          <nav className="pdp-breadcrumb" aria-label="Breadcrumb">
            <Link href="/">Home</Link>
            <ChevronRight size={12} />
            <Link href="/customer/bookings">My Enquiries</Link>
            <ChevronRight size={12} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>
              Custom Jewellery Studio
            </span>
          </nav>

          <section
            style={{
              marginTop: 18,
              background: "var(--paper)",
              border: "1px solid var(--line)",
              borderRadius: "var(--radius-lg)",
              padding: "28px 30px",
              boxShadow: "var(--shadow)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 20,
                flexWrap: "wrap",
                borderBottom: "1px solid var(--line)",
                paddingBottom: 20,
                marginBottom: 24,
              }}
            >
              <div style={{ maxWidth: 680 }}>
                <span className="hero-eyebrow" style={{ marginBottom: 6 }}>
                  <Sparkles size={13} /> AURIVON Bespoke Atelier Brief
                </span>
                <h1
                  style={{
                    fontSize: "clamp(28px, 3.2vw, 40px)",
                    margin: "0 0 8px",
                    lineHeight: 1.15,
                  }}
                >
                  Commission Custom Jewellery With Verified Nagpur Jewellers.
                </h1>
                <p style={{ color: "var(--muted)", fontSize: 13.5, lineHeight: 1.7, margin: 0 }}>
                  Share your inspiration, preferred metal purity, occasion, and optional reference sketches.
                  Route your brief to up to 3 verified showrooms simultaneously or save a private draft while deciding.
                </p>
              </div>

              <div
                style={{
                  background: "var(--paper-2)",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                  padding: "12px 16px",
                  minWidth: 240,
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: "var(--gold-dark)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  Signed In Customer
                </div>
                <strong style={{ display: "block", fontSize: 14, marginTop: 4 }}>
                  {customer.displayName}
                </strong>
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                  {customer.email}
                </div>
              </div>
            </div>

            {createdRequest ? (
              <div
                style={{
                  background: "var(--paper-2)",
                  border: "1px solid rgba(179, 135, 56, 0.35)",
                  borderRadius: "var(--radius-lg)",
                  padding: "28px 24px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
                  <CheckCircle2 size={34} color="var(--green)" />
                  <div>
                    <span className="badge badge--success">
                      Custom Request Recorded
                    </span>
                    <h2 style={{ margin: "4px 0 0", fontSize: 22 }}>
                      Reference: <code>{createdRequest.referenceNumber}</code>
                    </h2>
                  </div>
                </div>

                <p style={{ fontSize: 13.5, color: "var(--muted)", lineHeight: 1.7, marginBottom: 18 }}>
                  Status:{" "}
                  <strong style={{ color: "var(--ink)" }}>{createdRequest.status}</strong>
                  {createdRequest.isPartial ? " · Exploratory Consultation Brief" : ""}
                </p>

                {createdRequest.linkedEnquiries.length > 0 ? (
                  <div style={{ marginBottom: 20 }}>
                    <h3 style={{ fontSize: 14, marginBottom: 10 }}>
                      Routed to {createdRequest.linkedEnquiries.length} Verified Showroom(s)
                    </h3>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
                        gap: 10,
                      }}
                    >
                      {createdRequest.linkedEnquiries.map((eq) => (
                        <div
                          key={eq.id}
                          style={{
                            background: "var(--paper)",
                            border: "1px solid var(--line)",
                            borderRadius: "var(--radius)",
                            padding: "12px 14px",
                          }}
                        >
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{eq.shopName}</div>
                          <div style={{ fontSize: 12, color: "var(--gold-dark)", marginTop: 3 }}>
                            Enquiry Ref: <code>{eq.referenceNumber}</code>
                          </div>
                          <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 4 }}>
                            Status: {eq.status}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      background: "rgba(179, 135, 56, 0.08)",
                      border: "1px solid rgba(179, 135, 56, 0.28)",
                      borderRadius: "var(--radius)",
                      padding: "12px 14px",
                      fontSize: 12.5,
                      marginBottom: 20,
                    }}
                  >
                    This brief is saved securely without showroom routing yet. You can route it to verified Nagpur showrooms anytime from{" "}
                    <Link href="/customer/bookings" style={{ color: "var(--gold-dark)", fontWeight: 700 }}>
                      My Enquiries &amp; Custom Requests
                    </Link>
                    .
                  </div>
                )}

                {createdRequest.attachments.length > 0 && (
                  <div style={{ marginBottom: 22 }}>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        marginBottom: 8,
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Lock size={13} color="var(--gold-dark)" /> Private Reference Images (
                      {createdRequest.attachments.length})
                    </div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      {createdRequest.attachments.map((att) => (
                        <a
                          key={att.id}
                          href={att.retrievalPath}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            display: "block",
                            width: 92,
                            border: "1px solid var(--line)",
                            borderRadius: 8,
                            overflow: "hidden",
                            background: "var(--paper)",
                          }}
                        >
                          <img
                            src={att.retrievalPath}
                            alt={att.originalFileName}
                            style={{ width: "100%", height: 76, objectFit: "cover", display: "block" }}
                          />
                          <div
                            style={{
                              padding: "4px 6px",
                              fontSize: 10,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              color: "var(--muted)",
                            }}
                          >
                            {att.originalFileName}
                          </div>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <Link href="/customer/bookings" className="button button--gold">
                    Track Requests &amp; Quotations <ArrowRight size={14} />
                  </Link>
                  <button
                    type="button"
                    className="button button--light"
                    onClick={resetStudio}
                  >
                    Create Another Brief
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit}>
                {/* Exploratory / Partial Brief Switch */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 16,
                    flexWrap: "wrap",
                    background: isPartial ? "rgba(179, 135, 56, 0.1)" : "var(--paper-2)",
                    border: `1px solid ${isPartial ? "var(--gold)" : "var(--line)"}`,
                    borderRadius: "var(--radius)",
                    padding: "14px 18px",
                    marginBottom: 24,
                  }}
                >
                  <div style={{ maxWidth: 680 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13.5 }}>
                      <HelpCircle size={16} color="var(--gold-dark)" />
                      Exploratory / Partial Brief (Not sure of weight, purity, or budget yet?)
                    </div>
                    <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--muted)", lineHeight: 1.55 }}>
                      Enable this if you have a design concept or photo and would like showrooms to recommend practical gram weight, karatage, and estimated ranges before quoting.
                    </p>
                  </div>
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      fontWeight: 700,
                      fontSize: 12.5,
                      cursor: "pointer",
                      padding: "8px 14px",
                      borderRadius: 999,
                      background: "var(--paper)",
                      border: "1px solid var(--line)",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isPartial}
                      onChange={(e) => setIsPartial(e.target.checked)}
                    />
                    Exploratory Consultation
                  </label>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    style={{
                      padding: "12px 14px",
                      borderRadius: "var(--radius)",
                      background: "var(--burgundy-soft)",
                      color: "var(--burgundy)",
                      border: "1px solid rgba(114, 38, 49, 0.28)",
                      fontSize: 13,
                      marginBottom: 20,
                      fontWeight: 600,
                    }}
                  >
                    {errorMsg}
                  </div>
                )}

                {/* Section 1: Category & Craft Classification */}
                <div style={{ marginBottom: 26 }}>
                  <h2 style={{ fontSize: 17, marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
                    <Gem size={17} color="var(--gold-dark)" /> 1. Jewellery Type &amp; Category (Optional)
                  </h2>
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor="crq-cat">Main Category</label>
                      <select
                        id="crq-cat"
                        value={categoryId}
                        onChange={(e) => handleCategoryChange(e.target.value)}
                      >
                        <option value="">Any / Open to recommendation</option>
                        {rootCategories.map((root) => (
                          <option key={root.id} value={root.id}>
                            {root.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-subcat">Subcategory</label>
                      <select
                        id="crq-subcat"
                        value={subcategoryId}
                        onChange={(e) => handleSubcategoryChange(e.target.value)}
                        disabled={availableSubcategories.length === 0}
                      >
                        <option value="">
                          {availableSubcategories.length > 0
                            ? "Select subcategory (optional)"
                            : "Select main category first"}
                        </option>
                        {availableSubcategories.map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {sub.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-ptype">Specific Piece Type</label>
                      <select
                        id="crq-ptype"
                        value={productTypeId}
                        onChange={(e) => handleProductTypeChange(e.target.value)}
                        disabled={availableProductTypes.length === 0}
                      >
                        <option value="">
                          {availableProductTypes.length > 0
                            ? "Select piece type (optional)"
                            : "Select subcategory first"}
                        </option>
                        {availableProductTypes.map((pt) => (
                          <option key={pt.id} value={pt.id}>
                            {pt.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-jtype">Style / Custom Piece Label</label>
                      <input
                        id="crq-jtype"
                        maxLength={120}
                        value={jewelleryType}
                        onChange={(e) => setJewelleryType(e.target.value)}
                        placeholder="e.g. Bridal Kundan Choker, Kolhapuri Saaj, Couple Bands"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 2: Material, Purity & Design Brief */}
                <div style={{ marginBottom: 26 }}>
                  <h2 style={{ fontSize: 17, marginBottom: 12 }}>
                    2. Materials, Purity &amp; Design Description
                  </h2>
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor="crq-metal">Preferred Metal</label>
                      <select
                        id="crq-metal"
                        value={metalPreference}
                        onChange={(e) => setMetalPreference(e.target.value)}
                      >
                        <option value="">No preference / Advise me</option>
                        {options.metalSuggestions.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-purity">Preferred Purity</label>
                      <select
                        id="crq-purity"
                        value={purityPreference}
                        onChange={(e) => setPurityPreference(e.target.value)}
                      >
                        <option value="">Not finalized / Advise me</option>
                        {options.puritySuggestions.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-stone">Gemstones / Diamonds (Optional)</label>
                      <input
                        id="crq-stone"
                        maxLength={140}
                        value={stonePreference}
                        onChange={(e) => setStonePreference(e.target.value)}
                        placeholder="e.g. Uncut Polki, South Sea Pearls, Natural Ruby"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-occasion">Occasion (Optional)</label>
                      <select
                        id="crq-occasion"
                        value={occasion}
                        onChange={(e) => setOccasion(e.target.value)}
                      >
                        <option value="">Select occasion (optional)</option>
                        {options.occasionSuggestions.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-field form-field--full">
                      <label htmlFor="crq-desc">
                        Design Vision &amp; Craft Requirements *
                      </label>
                      <textarea
                        id="crq-desc"
                        required
                        minLength={10}
                        maxLength={3500}
                        rows={4}
                        value={designDescription}
                        onChange={(e) => setDesignDescription(e.target.value)}
                        placeholder="Describe silhouette, engraving/motif details, heritage restyling notes, sizing, or finish preferences (antique matte, glossy gold, rhodium polish)."
                      />
                    </div>
                  </div>
                </div>

                {/* Section 3: Weight, Budget & Contact Preferences */}
                <div style={{ marginBottom: 26 }}>
                  <h2 style={{ fontSize: 17, marginBottom: 12 }}>
                    3. Approximate Weight, Budget &amp; Contact (Optional)
                  </h2>
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor="crq-weight">
                        Approx. Target Weight in Grams (Optional)
                      </label>
                      <input
                        id="crq-weight"
                        type="number"
                        step="0.1"
                        min="0.1"
                        max="5000"
                        value={approxWeightGrams}
                        onChange={(e) => setApproxWeightGrams(e.target.value)}
                        placeholder="e.g. 25"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-weight-notes">Weight / Sizing Note</label>
                      <input
                        id="crq-weight-notes"
                        maxLength={240}
                        value={weightNotes}
                        onChange={(e) => setWeightNotes(e.target.value)}
                        placeholder="e.g. Light enough for 8-hour comfort, 2.6 bangle size"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-bmin">Min Budget ₹ (Optional)</label>
                      <input
                        id="crq-bmin"
                        type="number"
                        min="0"
                        step="1000"
                        value={budgetMin}
                        onChange={(e) => setBudgetMin(e.target.value)}
                        placeholder="e.g. 80000"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-bmax">Max Budget ₹ (Optional)</label>
                      <input
                        id="crq-bmax"
                        type="number"
                        min="0"
                        step="1000"
                        value={budgetMax}
                        onChange={(e) => setBudgetMax(e.target.value)}
                        placeholder="e.g. 175000"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-blabel">Budget Comfort Band</label>
                      <select
                        id="crq-blabel"
                        value={budgetLabel}
                        onChange={(e) => setBudgetLabel(e.target.value)}
                      >
                        <option value="">Choose comfort band or use custom min/max</option>
                        {BUDGET_PRESETS.map((preset) => (
                          <option key={preset} value={preset}>
                            {preset}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-contact">Preferred Follow-Up</label>
                      <select
                        id="crq-contact"
                        value={preferredContact}
                        onChange={(e) =>
                          setPreferredContact(
                            e.target.value as "phone" | "email" | "either"
                          )
                        }
                      >
                        <option value="phone">Phone / Showroom Call</option>
                        <option value="email">Email Notification</option>
                        <option value="either">Either Phone or Email</option>
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-phone">Contact Phone (Optional)</label>
                      <input
                        id="crq-phone"
                        type="tel"
                        maxLength={20}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="9876543210"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="crq-extra">Timeline / Additional Notes</label>
                      <input
                        id="crq-extra"
                        maxLength={1500}
                        value={additionalRequirements}
                        onChange={(e) => setAdditionalRequirements(e.target.value)}
                        placeholder="e.g. Need ready 3 weeks before wedding date"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 4: Private Reference Images */}
                <div style={{ marginBottom: 28 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                      marginBottom: 10,
                    }}
                  >
                    <h2
                      style={{
                        fontSize: 17,
                        margin: 0,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <ImagePlus size={17} color="var(--gold-dark)" /> 4. Private Design Reference Photos ({pendingImages.length}/{MAX_IMAGES})
                    </h2>
                    <span
                      style={{
                        fontSize: 11.5,
                        color: "var(--muted)",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <Lock size={12} color="var(--gold-dark)" /> Private storage · JPG / PNG / WebP · max 5 MiB each
                    </span>
                  </div>

                  <label
                    htmlFor="crq-file-input"
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                      padding: "22px 18px",
                      border: "1.5px dashed rgba(179, 135, 56, 0.55)",
                      borderRadius: "var(--radius)",
                      background: "var(--paper-2)",
                      cursor: pendingImages.length >= MAX_IMAGES ? "not-allowed" : "pointer",
                      opacity: pendingImages.length >= MAX_IMAGES ? 0.6 : 1,
                    }}
                  >
                    <UploadCloud size={22} color="var(--gold-dark)" />
                    <span style={{ fontSize: 13, fontWeight: 700 }}>
                      Click to upload inspiration photos or hand sketches
                    </span>
                    <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                      Never publicly listed. Shared strictly with showrooms you select and AURIVON moderation if needed.
                    </span>
                    <input
                      id="crq-file-input"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      disabled={pendingImages.length >= MAX_IMAGES}
                      onChange={handleFilesSelected}
                      style={{ display: "none" }}
                    />
                  </label>

                  {pendingImages.length > 0 && (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(136px, 1fr))",
                        gap: 10,
                        marginTop: 12,
                      }}
                    >
                      {pendingImages.map((item) => (
                        <div
                          key={item.id}
                          style={{
                            border: "1px solid var(--line)",
                            borderRadius: 8,
                            overflow: "hidden",
                            background: "var(--paper)",
                            position: "relative",
                          }}
                        >
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            style={{ width: "100%", height: 100, objectFit: "cover", display: "block" }}
                          />
                          <div style={{ padding: "6px 8px", fontSize: 11 }}>
                            <div
                              style={{
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                fontWeight: 600,
                              }}
                            >
                              {item.file.name}
                            </div>
                            <div style={{ color: "var(--muted)", fontSize: 10 }}>
                              {(item.file.size / 1024).toFixed(0)} KB
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removePendingImage(item.id)}
                            aria-label={`Remove ${item.file.name}`}
                            style={{
                              position: "absolute",
                              top: 6,
                              right: 6,
                              width: 24,
                              height: 24,
                              borderRadius: "50%",
                              border: 0,
                              background: "rgba(25,20,18,0.78)",
                              color: "#fff",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              cursor: "pointer",
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section 5: Multi-Showroom Selector */}
                <div style={{ marginBottom: 28 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "baseline",
                      gap: 10,
                      flexWrap: "wrap",
                      marginBottom: 10,
                    }}
                  >
                    <h2
                      style={{
                        fontSize: 17,
                        margin: 0,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Store size={17} color="var(--gold-dark)" /> 5. Route to Verified Showrooms ({selectedShopIds.length}/3)
                    </h2>
                    <span style={{ fontSize: 12, color: "var(--muted)" }}>
                      Select 0 to save draft, or up to 3 Nagpur jewellers to receive quotes.
                    </span>
                  </div>

                  {options.verifiedShowrooms.length === 0 ? (
                    <div
                      style={{
                        padding: "14px 16px",
                        border: "1px solid var(--line)",
                        borderRadius: "var(--radius)",
                        background: "var(--paper-2)",
                        fontSize: 12.5,
                        color: "var(--muted)",
                      }}
                    >
                      No verified showrooms are active yet. You can still save your custom brief and route it once showrooms are verified.
                    </div>
                  ) : (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
                        gap: 10,
                      }}
                    >
                      {options.verifiedShowrooms.map((shop) => {
                        const checked = selectedShopIds.includes(shop.id);
                        return (
                          <button
                            key={shop.id}
                            type="button"
                            onClick={() => toggleShowroom(shop.id)}
                            style={{
                              textAlign: "left",
                              padding: "12px 14px",
                              borderRadius: "var(--radius)",
                              border: checked
                                ? "1.5px solid var(--gold-dark)"
                                : "1px solid var(--line)",
                              background: checked
                                ? "rgba(179, 135, 56, 0.1)"
                                : "var(--paper-2)",
                              cursor: "pointer",
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "flex-start",
                              gap: 10,
                            }}
                          >
                            <div>
                              <strong style={{ fontSize: 13.5, display: "block", color: "var(--ink)" }}>
                                {shop.displayName}
                              </strong>
                              <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                                {shop.locality || "Nagpur"}
                              </span>
                            </div>
                            <span
                              className={`badge ${checked ? "badge--success" : "badge--info"}`}
                              style={{ fontSize: 10, flexShrink: 0 }}
                            >
                              <BadgeCheck size={11} />
                              {checked ? "Selected" : "Select"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    flexWrap: "wrap",
                    paddingTop: 18,
                    borderTop: "1px solid var(--line)",
                  }}
                >
                  <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", maxWidth: 520 }}>
                    After showrooms respond with structured quotations, you can review gold rate breakdowns, request revisions, or inspect items at the showroom counter — with zero online payment commitment.
                  </p>
                  <button
                    type="submit"
                    disabled={busy}
                    className="button button--gold"
                  >
                    {busy
                      ? "Submitting Custom Brief..."
                      : selectedShopIds.length > 0
                      ? `Send to ${selectedShopIds.length} Showroom${selectedShopIds.length === 1 ? "" : "s"}`
                      : "Save Custom Jewellery Brief"}{" "}
                    <ArrowRight size={15} />
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

