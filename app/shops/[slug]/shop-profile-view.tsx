"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { trackClientAnalyticsEvent } from "@/lib/analytics/client";
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  Mail,
  MapPin,
  Phone,
  ShoppingBag,
  Sparkles,
  X,
} from "lucide-react";
import { CatalogueExplorer } from "@/components/discovery/catalogue-explorer";
import { useDemoStore } from "@/components/demo-store";
import { SiteFooter } from "@/components/site-footer";
import type { SerializedShop } from "@/actions/shops";
import { submitEnquiryAction, type SerializedEnquiry } from "@/actions/enquiries";
import type { SessionSummary } from "@/actions/auth";
import type {
  DiscoveryFilterState,
  DiscoverySearchResult,
} from "@/lib/discovery/types";
import { formatOperatingHoursSummary } from "@/lib/shops/profile-schemas";
import {
  PLACEHOLDER_SHOP_COVER,
  getShopMonogram,
  sanitizeExternalWebsiteUrl,
  sanitizePublicMediaUrl,
} from "@/lib/catalogue/formatters";

interface ShopProfileViewProps {
  shop: SerializedShop;
  initialState: DiscoveryFilterState;
  initialCatalogue: DiscoverySearchResult;
  categoryBreakdown: Array<{
    id: string;
    name: string;
    slug: string;
    count: number;
  }>;
  initialSession: SessionSummary | null;
}

export function ShopProfileView({
  shop,
  initialState,
  initialCatalogue,
  categoryBreakdown,
  initialSession,
}: ShopProfileViewProps) {
  const { showToast } = useDemoStore();
  const [liveCount, setLiveCount] = useState(
    shop.productCount ?? initialCatalogue.total
  );

  const [customModal, setCustomModal] = useState(false);

  useEffect(() => {
    trackClientAnalyticsEvent({
      eventName: "shop_view",
      shopId: shop.id,
      metadata: { shopSlug: shop.slug },
    });
  }, [shop.id, shop.slug]);
  const [busy, setBusy] = useState(false);
  const [submittedEnquiry, setSubmittedEnquiry] =
    useState<SerializedEnquiry | null>(null);
  const [form, setForm] = useState({
    name: initialSession?.authenticated ? initialSession.displayName || "" : "",
    phone: initialSession?.authenticated ? initialSession.phone || "" : "",
    email: initialSession?.authenticated ? initialSession.email || "" : "",
    budget: "",
    contact: "Phone",
    notes: "",
  });

  async function submitCustomEnquiry(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setBusy(true);
    const composedNotes = [
      form.notes.trim(),
      form.budget ? `Budget preference: ${form.budget}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const res = await submitEnquiryAction({
      shopId: shop.id,
      customerName: form.name.trim(),
      customerEmail: form.email.trim(),
      customerPhone: form.phone.trim() || null,
      message: composedNotes,
      enquiryType: "custom_design",
      metadata: {
        budgetPreference: form.budget || null,
        preferredContact: form.contact,
      },
    });
    setBusy(false);

    if (res.success) {
      setSubmittedEnquiry(res.data);
      showToast(
        `Custom design request routed directly to ${shop.displayName}.`,
        "success"
      );
    } else {
      showToast(
        res.error.message ||
          "Could not submit request. Please check your details.",
        "error"
      );
    }
  }

  const branches = shop.branches ?? [];

  return (
    <>
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="page-heading" style={{ padding: "20px 0 16px" }}>
          <div className="pdp-breadcrumb">
            <Link href="/">Home</Link>
            <ChevronRight size={12} />
            <Link href="/#shops">Nagpur Jewellers</Link>
            <ChevronRight size={12} />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>
              {shop.displayName}
            </span>
          </div>
        </div>

        <section
          style={{
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-lg)",
            overflow: "hidden",
            boxShadow: "var(--shadow)",
            marginBottom: 32,
          }}
        >
          <div
            style={{
              height: "clamp(180px, 24vw, 260px)",
              position: "relative",
              background: "#2e281e",
            }}
          >
            <img
              src={
                sanitizePublicMediaUrl(shop.bannerUrl, PLACEHOLDER_SHOP_COVER) ||
                PLACEHOLDER_SHOP_COVER
              }
              alt={`${shop.displayName} showroom`}
              fetchPriority="high"
              decoding="async"
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                opacity: 0.85,
              }}
            />
            <div
              style={{
                position: "absolute",
                inset: 0,
                background:
                  "linear-gradient(0deg, rgba(20, 16, 12, 0.7) 0%, transparent 60%)",
              }}
            />
            <div
              style={{
                position: "absolute",
                bottom: -28,
                left: 28,
                width: 68,
                height: 68,
                borderRadius: "var(--radius)",
                background: "var(--paper)",
                border: "2px solid var(--paper)",
                boxShadow: "var(--shadow-lg)",
                display: "grid",
                placeItems: "center",
                fontFamily: "var(--font-serif)",
                fontSize: 26,
                fontWeight: 700,
                color: "var(--gold-dark)",
                overflow: "hidden",
                zIndex: 2,
              }}
            >
              {sanitizePublicMediaUrl(shop.logoUrl) ? (
                <img
                  src={sanitizePublicMediaUrl(shop.logoUrl)!}
                  alt={`${shop.displayName} logo`}
                  decoding="async"
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                getShopMonogram(shop.displayName)
              )}
            </div>
          </div>

          <div style={{ padding: "42px 28px 24px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 20,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <h1 style={{ fontSize: "clamp(28px, 3.5vw, 42px)", margin: 0 }}>
                    {shop.displayName}
                  </h1>
                  <span className="badge badge--success">
                    <BadgeCheck size={13} /> Verified Local Jeweller
                  </span>
                </div>
                {shop.locality && (
                  <p
                    style={{
                      color: "var(--gold-dark)",
                      fontSize: 13,
                      fontWeight: 600,
                      marginTop: 4,
                    }}
                  >
                    {shop.locality}
                  </p>
                )}
              </div>

              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {shop.contactPhone && (
                  <a
                    className="button button--gold button--sm"
                    href={`tel:${shop.contactPhone.replace(/[^+\d]/g, "")}`}
                  >
                    <Phone size={14} /> Call Showroom
                  </a>
                )}
                {shop.contactEmail && (
                  <a
                    className="button button--light button--sm"
                    href={`mailto:${shop.contactEmail}`}
                  >
                    <Mail size={14} /> Email
                  </a>
                )}
                {sanitizeExternalWebsiteUrl(shop.website) && (
                  <a
                    className="button button--light button--sm"
                    href={sanitizeExternalWebsiteUrl(shop.website)!}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Website <ExternalLink size={12} />
                  </a>
                )}
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  onClick={() => {
                    setSubmittedEnquiry(null);
                    setCustomModal(true);
                  }}
                >
                  <Sparkles size={14} color="var(--gold-dark)" /> Request Custom
                  Design
                </button>
              </div>
            </div>

            {shop.description && (
              <p
                style={{
                  color: "var(--muted)",
                  fontSize: 13,
                  lineHeight: 1.8,
                  maxWidth: 840,
                  margin: "16px 0 20px",
                }}
              >
                {shop.description}
              </p>
            )}

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 24,
                flexWrap: "wrap",
                paddingTop: 16,
                borderTop: "1px solid var(--line)",
                fontSize: 12,
                color: "var(--muted)",
              }}
            >
              {(shop.address || shop.locality) && (
                <span
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <MapPin size={15} color="var(--gold-dark)" />
                  {[shop.address, shop.locality].filter(Boolean).join(", ")}
                </span>
              )}
              {shop.contactPhone && (
                <span
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <Phone size={15} color="var(--gold-dark)" />{" "}
                  {shop.contactPhone}
                </span>
              )}
              <span
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <ShoppingBag size={15} color="var(--gold-dark)" />{" "}
                {shop.productCount ?? liveCount} active catalogue pieces
              </span>
              {branches.length > 0 && (
                <a
                  href="#branches"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    color: "var(--gold-dark)",
                    fontWeight: 600,
                  }}
                >
                  <Building2 size={15} /> {branches.length} active showroom{" "}
                  {branches.length === 1 ? "branch" : "branches"}
                </a>
              )}
            </div>

            {/* Public Showroom Branches */}
            {branches.length > 0 && (
              <div
                id="branches"
                style={{
                  marginTop: 20,
                  paddingTop: 18,
                  borderTop: "1px solid var(--line)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 11,
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "var(--gold-dark)",
                  }}
                >
                  <Building2 size={13} /> Showroom Branches &amp; Collection Counters
                </div>
                <div className="branches-grid">
                  {branches.map((branch) => {
                    const addressParts = [
                      branch.address,
                      branch.locality,
                      branch.city,
                      branch.state,
                      branch.pincode,
                    ].filter(Boolean);
                    return (
                      <div className="branch-card" key={branch.id}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            flexWrap: "wrap",
                          }}
                        >
                          <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>
                            {branch.name}
                          </strong>
                          {branch.isPrimary && (
                            <span className="badge badge--gold" style={{ fontSize: 10 }}>
                              Primary Showroom
                            </span>
                          )}
                        </div>
                        {addressParts.length > 0 && (
                          <span style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>
                            <MapPin
                              size={12}
                              style={{ verticalAlign: "text-bottom", marginRight: 4 }}
                            />
                            {addressParts.join(", ")}
                          </span>
                        )}
                        {branch.contactPhone && (
                          <a
                            href={`tel:${branch.contactPhone.replace(/[^+\d]/g, "")}`}
                            style={{
                              fontSize: 12,
                              color: "var(--gold-dark)",
                              fontWeight: 600,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              marginTop: 2,
                            }}
                          >
                            <Phone size={12} /> {branch.contactPhone}
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Showroom Operating Hours */}
            {shop.operatingHours && shop.operatingHours.length > 0 && (
              <div
                style={{
                  marginTop: 18,
                  padding: "12px 14px",
                  background: "var(--paper-2)",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 11,
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "var(--gold-dark)",
                    marginBottom: 8,
                  }}
                >
                  <Clock size={13} /> Showroom Operating Hours
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                    gap: 8,
                  }}
                >
                  {shop.operatingHours.map((entry) => (
                    <div
                      key={entry.dayOfWeek}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        padding: "6px 10px",
                        borderRadius: 6,
                        background: "var(--paper)",
                        border: "1px solid var(--line)",
                        fontSize: 11.5,
                      }}
                    >
                      <strong style={{ color: "var(--ink)" }}>
                        {entry.label.slice(0, 3)}
                      </strong>
                      <span
                        style={{
                          color: entry.isOpen
                            ? "var(--ink-secondary)"
                            : "var(--muted)",
                          fontWeight: entry.isOpen ? 600 : 500,
                        }}
                      >
                        {formatOperatingHoursSummary(entry)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="section" style={{ padding: "10px 0" }}>
          <div className="section-header">
            <div className="section-header-copy">
              <span className="kicker">Showroom Collection</span>
              <h2>Handcrafted by {shop.displayName}.</h2>
              <p>
                Browse active jewellery listings available for viewing or bespoke
                creation across the complete showroom catalogue.
              </p>
            </div>
            <button
              type="button"
              className="text-link"
              style={{ background: "none", border: 0, cursor: "pointer" }}
              onClick={() => {
                setSubmittedEnquiry(null);
                setCustomModal(true);
              }}
            >
              Request custom piece from {shop.displayName}{" "}
              <Sparkles size={13} />
            </button>
          </div>

          <CatalogueExplorer
            mode="shop"
            lockedShopId={shop.id}
            shopCategoryBreakdown={categoryBreakdown}
            initialState={initialState}
            initialResult={initialCatalogue}
            emptyTitle="No matching showroom items"
            emptyDescription="Try clearing search keywords or adjusting category and specification filters."
            onTotalChange={setLiveCount}
          />
        </section>
      </main>

      <SiteFooter />

      {customModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCustomModal(false);
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="custom-shop-title"
          >
            <div className="modal-header">
              <div>
                <span className="hero-eyebrow" style={{ marginBottom: 4 }}>
                  Direct Showroom Consultation
                </span>
                <h2 id="custom-shop-title">
                  Custom Design: {shop.displayName}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setCustomModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            {submittedEnquiry ? (
              <div style={{ textAlign: "center", padding: "18px 8px" }}>
                <CheckCircle2
                  size={44}
                  color="var(--green)"
                  style={{ margin: "0 auto 12px" }}
                />
                <h3 style={{ fontSize: 18, marginBottom: 6 }}>
                  Custom Design Request Received
                </h3>
                <p
                  style={{
                    fontSize: 13,
                    color: "var(--muted)",
                    lineHeight: 1.6,
                    marginBottom: 18,
                  }}
                >
                  Enquiry Reference:{" "}
                  <code>{submittedEnquiry.referenceNumber || submittedEnquiry.id}</code>
                  <br />
                  Assigned directly to <strong>{shop.displayName}</strong>.
                </p>
                <div
                  style={{
                    display: "flex",
                    gap: 10,
                    justifyContent: "center",
                    flexWrap: "wrap",
                  }}
                >
                  <Link
                    href="/customer/bookings"
                    className="button button--gold button--sm"
                    onClick={() => setCustomModal(false)}
                  >
                    Track My Enquiries
                  </Link>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() => setCustomModal(false)}
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : !initialSession?.authenticated ? (
              <div style={{ textAlign: "center", padding: "16px 8px" }}>
                <p
                  style={{
                    fontSize: 13.5,
                    color: "var(--muted)",
                    lineHeight: 1.7,
                    marginBottom: 18,
                  }}
                >
                  Please sign in to your customer account so we can link your request to{" "}
                  <strong>{shop.displayName}</strong> and track showroom quotations securely.
                </p>
                <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                  <Link
                    href={`/customer/login?returnUrl=${encodeURIComponent(`/shops/${shop.slug}`)}`}
                    className="button button--gold button--sm"
                    onClick={() => setCustomModal(false)}
                  >
                    Sign In to Continue <ArrowRight size={13} />
                  </Link>
                  <Link
                    href={`/custom-request?shopId=${shop.id}`}
                    className="button button--light button--sm"
                    onClick={() => setCustomModal(false)}
                  >
                    Open Bespoke Studio (with Photos)
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    flexWrap: "wrap",
                    marginBottom: 14,
                  }}
                >
                  <p
                    style={{
                      color: "var(--muted)",
                      fontSize: 12,
                      lineHeight: 1.7,
                      margin: 0,
                    }}
                  >
                    This request routes directly to the artisan team at{" "}
                    <strong>{shop.displayName}</strong> (
                    {shop.locality || "Nagpur"}).
                  </p>
                  <Link
                    href={`/custom-request?shopId=${shop.id}`}
                    className="text-link"
                    style={{ fontSize: 12 }}
                    onClick={() => setCustomModal(false)}
                  >
                    <Sparkles size={13} /> Upload sketches in Custom Studio
                  </Link>
                </div>

                <form onSubmit={submitCustomEnquiry}>
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor="c-name">Full Name *</label>
                      <input
                        id="c-name"
                        required
                        maxLength={100}
                        value={form.name}
                        onChange={(e) =>
                          setForm({ ...form, name: e.target.value })
                        }
                        placeholder="Full name"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="c-email">Email Address *</label>
                      <input
                        id="c-email"
                        type="email"
                        required
                        value={form.email}
                        onChange={(e) =>
                          setForm({ ...form, email: e.target.value })
                        }
                        placeholder="you@example.com"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="c-phone">Mobile Number (10 digits)</label>
                      <input
                        id="c-phone"
                        type="tel"
                        value={form.phone}
                        onChange={(e) =>
                          setForm({ ...form, phone: e.target.value })
                        }
                        placeholder="9876543210"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="c-contact">Preferred Contact</label>
                      <select
                        id="c-contact"
                        value={form.contact}
                        onChange={(e) =>
                          setForm({ ...form, contact: e.target.value })
                        }
                      >
                        <option value="Phone">Phone Call</option>
                        <option value="WhatsApp">WhatsApp</option>
                        <option value="Email">Email</option>
                      </select>
                    </div>

                    <div className="form-field form-field--full">
                      <label htmlFor="c-budget">
                        Budget Preference (Optional)
                      </label>
                      <select
                        id="c-budget"
                        value={form.budget}
                        onChange={(e) =>
                          setForm({ ...form, budget: e.target.value })
                        }
                      >
                        <option value="">Prefer showroom recommendation</option>
                        <option value="Under ₹50,000">Under ₹50,000</option>
                        <option value="₹50,000 – ₹1,50,000">
                          ₹50,000 – ₹1,50,000
                        </option>
                        <option value="₹1,50,000 – ₹3,00,000">
                          ₹1,50,000 – ₹3,00,000
                        </option>
                        <option value="₹3,00,000+">
                          ₹3,00,000+ (Bridal / Trousseau)
                        </option>
                      </select>
                    </div>

                    <div className="form-field form-field--full">
                      <label htmlFor="c-notes">
                        Describe Your Custom Idea *
                      </label>
                      <textarea
                        id="c-notes"
                        required
                        minLength={5}
                        maxLength={1500}
                        value={form.notes}
                        onChange={(e) =>
                          setForm({ ...form, notes: e.target.value })
                        }
                        placeholder="Describe design reference, preferred purity, approximate weight, target date, or heirloom modification notes."
                      />
                    </div>
                  </div>

                  <div className="form-actions" style={{ marginTop: 16 }}>
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={() => setCustomModal(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="button button--gold"
                    >
                      {busy ? "Submitting..." : "Send Custom Request"}{" "}
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
