"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileCheck2,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Store,
  User,
} from "lucide-react";
import {
  getSessionSummaryAction,
  type SessionSummary,
} from "@/actions/auth";
import {
  startAuthenticatedOnboardingAction,
  startJewellerOnboardingAction,
} from "@/actions/onboarding";
import { useDemoStore } from "@/components/demo-store";
import { emitSessionUpdated } from "@/lib/catalogue/formatters";
import {
  BUSINESS_ENTITY_TYPES,
  BUSINESS_ENTITY_TYPE_LABELS,
  type BusinessEntityType,
} from "@/lib/onboarding/schemas";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";

const STEP_PREVIEW = [
  { num: 1, title: "Showroom & Account" },
  { num: 2, title: "Compliance & Address" },
  { num: 3, title: "Private KYC Vault" },
  { num: 4, title: "Review & Submit" },
];

export default function SellerRegisterPage() {
  const router = useRouter();
  const { showToast } = useDemoStore();

  const [session, setSession] = useState<SessionSummary | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);

  const [form, setForm] = useState({
    shopName: "",
    ownerName: "",
    legalName: "",
    businessEntityType: "" as "" | BusinessEntityType,
    email: "",
    phone: "",
    locality: "Nagpur",
    address: "",
    city: "Nagpur",
    state: "Maharashtra",
    pincode: "",
    password: "",
    website: "",
  });

  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSessionSummaryAction()
      .then((res) => {
        if (!active) return;
        if (res.success) {
          setSession(res.data);
          if (res.data.authenticated) {
            setForm((prev) => ({
              ...prev,
              ownerName: prev.ownerName || res.data.displayName || "",
              email: prev.email || res.data.email || "",
            }));
          }
        }
        setSessionLoaded(true);
      })
      .catch(() => {
        if (active) setSessionLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const hasActiveShop = Boolean(session?.authenticated && session.shopMemberships.length > 0);
  const isAuthenticatedWithoutShop = Boolean(session?.authenticated && session.shopMemberships.length === 0);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setFieldErrors({});
    setBusy(true);

    const payload = {
      ownerName: form.ownerName,
      email: form.email,
      phone: form.phone,
      shopName: form.shopName,
      legalName: form.legalName || null,
      businessEntityType: form.businessEntityType || null,
      locality: form.locality,
      address: form.address || null,
      city: form.city || null,
      state: form.state || null,
      pincode: form.pincode || null,
      submitImmediately: false,
    };

    const res = isAuthenticatedWithoutShop
      ? await startAuthenticatedOnboardingAction(payload)
      : await startJewellerOnboardingAction({
          ...payload,
          password: form.password,
          website: form.website,
        });

    setBusy(false);

    if (res.success) {
      if ("requiresEmailConfirmation" in res.data && res.data.requiresEmailConfirmation) {
        setConfirmationEmail(form.email.trim());
        showToast(
          "Draft saved! Confirm your email and sign in to continue KYC onboarding.",
          "info"
        );
      } else {
        emitSessionUpdated();
        showToast("Step 1 saved to PostgreSQL. Continuing to Compliance & Address.", "success");
        router.push(res.data.redirectTo);
        router.refresh();
      }
      return;
    }

    const mappedFields: Record<string, string> = {};
    for (const issue of res.error.details ?? []) {
      if (issue.field && !mappedFields[issue.field]) {
        mappedFields[issue.field] = issue.message;
      }
    }
    setFieldErrors(mappedFields);
    setError(res.error.message || "Could not initialize showroom onboarding.");
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "radial-gradient(ellipse at top, #242019, #141311)",
        color: "#faf7f2",
        display: "grid",
        placeItems: "center",
        padding: "36px 16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 680,
          background: "#1c1a17",
          border: "1px solid rgba(212, 170, 98, 0.28)",
          borderRadius: 14,
          padding: "36px 32px",
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.6)",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <div
            style={{
              width: 50,
              height: 50,
              borderRadius: "50%",
              background: "rgba(179, 135, 56, 0.15)",
              border: "1px solid rgba(212, 170, 98, 0.35)",
              color: "var(--gold)",
              display: "grid",
              placeItems: "center",
              margin: "0 auto 14px",
            }}
          >
            <Building2 size={24} />
          </div>
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 800,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "var(--gold)",
              display: "block",
              marginBottom: 4,
            }}
          >
            AURIVON Jeweller Onboarding · Step 1 of 4
          </span>
          <h1 style={{ fontSize: 25, margin: "0 0 8px", color: "#fff" }}>
            Onboard Your Jewellery Showroom
          </h1>
          <p style={{ color: "#a39c90", fontSize: 13, margin: 0, lineHeight: 1.6 }}>
            Start your multi-step showroom onboarding draft. Business compliance identifiers and private KYC
            files are collected securely in Steps 2–3 and stored separately from public storefront data.
          </p>
        </div>

        {/* 4-Step Progress Preview */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
            gap: 8,
            marginBottom: 24,
          }}
        >
          {STEP_PREVIEW.map((step) => {
            const active = step.num === 1;
            return (
              <div
                key={step.num}
                style={{
                  padding: "10px 10px",
                  borderRadius: 8,
                  background: active ? "rgba(179, 135, 56, 0.16)" : "#23201b",
                  border: `1px solid ${active ? "rgba(212, 170, 98, 0.55)" : "#35312a"}`,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <span
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: "50%",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 11,
                    fontWeight: 800,
                    background: active ? "var(--gold)" : "#35312a",
                    color: active ? "#141311" : "#a39c90",
                    flexShrink: 0,
                  }}
                >
                  {step.num}
                </span>
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: active ? 700 : 500,
                    color: active ? "#fff" : "#9c9589",
                  }}
                >
                  {step.title}
                </span>
              </div>
            );
          })}
        </div>

        {sessionLoaded && hasActiveShop ? (
          <div
            style={{
              background: "#23201b",
              border: "1px solid rgba(212, 170, 98, 0.35)",
              borderRadius: 10,
              padding: "22px 20px",
              textAlign: "center",
            }}
          >
            <FileCheck2 size={34} color="var(--gold)" style={{ margin: "0 auto 10px" }} />
            <h2 style={{ fontSize: 18, color: "#fff", margin: "0 0 8px" }}>
              Showroom Workspace Already Linked
            </h2>
            <p style={{ fontSize: 13, color: "#a39c90", lineHeight: 1.6, marginBottom: 18 }}>
              Signed in as <strong style={{ color: "#fff" }}>{session?.email}</strong> for{" "}
              <strong style={{ color: "#fff" }}>{session?.shopMemberships[0]?.displayName}</strong>{" "}
              (Status: <code>{session?.shopMemberships[0]?.verificationStatus}</code>).
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <Link href="/seller/onboarding" className="button button--gold">
                Continue Onboarding &amp; KYC <ArrowRight size={14} />
              </Link>
              <Link href="/seller/dashboard" className="button button--light">
                Open Jeweller Dashboard
              </Link>
            </div>
          </div>
        ) : confirmationEmail ? (
          <div style={{ textAlign: "center", padding: "18px 8px" }}>
            <CheckCircle2 size={42} color="var(--green)" style={{ margin: "0 auto 12px" }} />
            <h2 style={{ fontSize: 18, color: "#fff", marginBottom: 8 }}>
              Step 1 Draft Saved · Confirm Business Email
            </h2>
            <p style={{ fontSize: 13, color: "#a39c90", lineHeight: 1.6, marginBottom: 20 }}>
              We created your onboarding draft and sent a verification link to{" "}
              <strong style={{ color: "#fff" }}>{confirmationEmail}</strong>. Confirm your address and
              sign in to complete GSTIN, PAN, BIS details, and private KYC uploads.
            </p>
            <Link
              href="/seller/login?returnUrl=%2Fseller%2Fonboarding"
              className="button button--gold"
              style={{ width: "100%", justifyContent: "center" }}
            >
              Sign In to Resume Onboarding <ArrowRight size={14} />
            </Link>
          </div>
        ) : (
          <>
            {error && (
              <div
                role="alert"
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 10,
                  padding: "12px 14px",
                  background: "rgba(168, 56, 56, 0.2)",
                  border: "1px solid rgba(168, 56, 56, 0.45)",
                  color: "#f4aaa1",
                  borderRadius: 8,
                  fontSize: 12.5,
                  marginBottom: 18,
                }}
              >
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{error}</span>
              </div>
            )}

            {!session?.authenticated && (
              <>
                <div style={{ marginBottom: 18 }}>
                  <GoogleSignInButton
                    portal="seller"
                    returnUrl="/seller/onboarding"
                    label="Continue with Google"
                    theme="gold"
                    onError={(err) => setError(err)}
                  />
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    marginBottom: 18,
                    color: "#a39c90",
                    fontSize: 12,
                  }}
                >
                  <div style={{ flex: 1, height: 1, background: "rgba(212, 170, 98, 0.2)" }} />
                  <span>or register showroom with email</span>
                  <div style={{ flex: 1, height: 1, background: "rgba(212, 170, 98, 0.2)" }} />
                </div>
              </>
            )}

            <form onSubmit={handleSubmit} noValidate>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
                  gap: 14,
                  marginBottom: 14,
                }}
              >
                <DarkField
                  id="sr-shop"
                  label="Showroom Display Name *"
                  error={fieldErrors.shopName}
                >
                  <div className="search-field" style={{ width: "100%", background: "#24221d", borderColor: fieldErrors.shopName ? "#c95f55" : "#38342d" }}>
                    <Store size={14} className="search-icon" color="#a39c90" />
                    <input
                      id="sr-shop"
                      type="text"
                      value={form.shopName}
                      onChange={(e) => setForm({ ...form, shopName: e.target.value })}
                      placeholder="e.g. Vardhaman Heritage Jewellers"
                      required
                      style={{ color: "#fff" }}
                    />
                  </div>
                </DarkField>

                <DarkField
                  id="sr-owner"
                  label="Proprietor / Contact Name *"
                  error={fieldErrors.ownerName}
                >
                  <div className="search-field" style={{ width: "100%", background: "#24221d", borderColor: fieldErrors.ownerName ? "#c95f55" : "#38342d" }}>
                    <User size={14} className="search-icon" color="#a39c90" />
                    <input
                      id="sr-owner"
                      type="text"
                      value={form.ownerName}
                      onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                      placeholder="e.g. Rajesh Soni"
                      required
                      style={{ color: "#fff" }}
                    />
                  </div>
                </DarkField>

                <DarkField
                  id="sr-legal"
                  label="Registered Legal Name (Optional)"
                  error={fieldErrors.legalName}
                >
                  <input
                    id="sr-legal"
                    type="text"
                    value={form.legalName}
                    onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                    placeholder="e.g. Vardhaman Bullion Pvt Ltd"
                    style={darkInputStyle(Boolean(fieldErrors.legalName))}
                  />
                </DarkField>

                <DarkField
                  id="sr-entity"
                  label="Business Constitution (Optional)"
                  error={fieldErrors.businessEntityType}
                >
                  <select
                    id="sr-entity"
                    value={form.businessEntityType}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        businessEntityType: e.target.value as "" | BusinessEntityType,
                      })
                    }
                    style={darkInputStyle(Boolean(fieldErrors.businessEntityType))}
                  >
                    <option value="">Select if known (can complete later)</option>
                    {BUSINESS_ENTITY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {BUSINESS_ENTITY_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </DarkField>

                <DarkField
                  id="sr-email"
                  label="Business Email *"
                  error={fieldErrors.email}
                >
                  <div className="search-field" style={{ width: "100%", background: "#24221d", borderColor: fieldErrors.email ? "#c95f55" : "#38342d" }}>
                    <Mail size={14} className="search-icon" color="#a39c90" />
                    <input
                      id="sr-email"
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="owner@showroom.com"
                      required
                      disabled={isAuthenticatedWithoutShop}
                      style={{ color: "#fff" }}
                    />
                  </div>
                </DarkField>

                <DarkField
                  id="sr-phone"
                  label="Showroom Contact Phone *"
                  error={fieldErrors.phone}
                >
                  <div className="search-field" style={{ width: "100%", background: "#24221d", borderColor: fieldErrors.phone ? "#c95f55" : "#38342d" }}>
                    <Phone size={14} className="search-icon" color="#a39c90" />
                    <input
                      id="sr-phone"
                      type="tel"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="+91 98220 00000"
                      required
                      style={{ color: "#fff" }}
                    />
                  </div>
                </DarkField>

                <DarkField
                  id="sr-loc"
                  label="Showroom Locality / Market *"
                  error={fieldErrors.locality}
                >
                  <div className="search-field" style={{ width: "100%", background: "#24221d", borderColor: fieldErrors.locality ? "#c95f55" : "#38342d" }}>
                    <MapPin size={14} className="search-icon" color="#a39c90" />
                    <input
                      id="sr-loc"
                      type="text"
                      value={form.locality}
                      onChange={(e) => setForm({ ...form, locality: e.target.value })}
                      placeholder="e.g. Dharampeth, Nagpur"
                      required
                      style={{ color: "#fff" }}
                    />
                  </div>
                </DarkField>

                <DarkField
                  id="sr-pincode"
                  label="PIN Code (Optional in Step 1)"
                  error={fieldErrors.pincode}
                >
                  <input
                    id="sr-pincode"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={form.pincode}
                    onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                    placeholder="e.g. 440010"
                    style={darkInputStyle(Boolean(fieldErrors.pincode))}
                  />
                </DarkField>
              </div>

              <div style={{ marginBottom: 14 }}>
                <DarkField
                  id="sr-addr"
                  label="Registered Showroom Street Address (Can refine in Step 2)"
                  error={fieldErrors.address}
                >
                  <input
                    id="sr-addr"
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="Shop No., Building / Lane, Landmark, Nagpur"
                    style={darkInputStyle(Boolean(fieldErrors.address))}
                  />
                </DarkField>
              </div>

              {!isAuthenticatedWithoutShop && (
                <div style={{ marginBottom: 18 }}>
                  <DarkField
                    id="sr-pass"
                    label="Workspace Password (min. 6 characters) *"
                    error={fieldErrors.password}
                  >
                    <div className="search-field" style={{ width: "100%", background: "#24221d", borderColor: fieldErrors.password ? "#c95f55" : "#38342d" }}>
                      <Lock size={14} className="search-icon" color="#a39c90" />
                      <input
                        id="sr-pass"
                        type="password"
                        autoComplete="new-password"
                        value={form.password}
                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                        placeholder="••••••••"
                        minLength={6}
                        required
                        style={{ color: "#fff" }}
                      />
                    </div>
                  </DarkField>
                </div>
              )}

              <div
                style={{
                  padding: "11px 14px",
                  background: "#24221d",
                  border: "1px solid #35312a",
                  borderRadius: 8,
                  fontSize: 11.5,
                  color: "#b7b0a4",
                  lineHeight: 1.55,
                  marginBottom: 18,
                  display: "flex",
                  gap: 10,
                  alignItems: "flex-start",
                }}
              >
                <ShieldCheck size={16} color="var(--gold)" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Privacy &amp; Verification Policy:</strong> Your draft saves securely in PostgreSQL as{" "}
                  <code>not_submitted</code> / <code>pending</code>. In Steps 2–4 you may provide GSTIN, PAN,
                  BIS Hallmark details, and private KYC files before submitting. Showrooms are{" "}
                  <strong>never automatically activated</strong>; public visibility starts only after manual
                  Platform Administration verification.
                </div>
              </div>

              <div className="sr-only" aria-hidden="true">
                <label htmlFor="seller-reg-website">Company Website</label>
                <input
                  id="seller-reg-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                />
              </div>

              <button
                type="submit"
                className="button button--gold"
                style={{ width: "100%", justifyContent: "center", padding: "12px 18px", fontSize: 13.5 }}
                disabled={busy}
              >
                {busy ? "Saving Step 1 Draft..." : "Save Step 1 Draft & Continue to KYC Details"}{" "}
                <ArrowRight size={15} />
              </button>
            </form>
          </>
        )}

        <div style={{ marginTop: 20, textAlign: "center", fontSize: 12.5, color: "#a39c90" }}>
          Already started onboarding or verified?{" "}
          <Link href="/seller/login" style={{ color: "var(--gold)", fontWeight: 700, textDecoration: "underline" }}>
            Sign In to Continue
          </Link>
        </div>
      </div>
    </div>
  );
}

function darkInputStyle(hasError: boolean) {
  return {
    width: "100%",
    background: "#24221d",
    border: `1px solid ${hasError ? "#c95f55" : "#38342d"}`,
    borderRadius: 6,
    padding: "9px 12px",
    color: "#fff",
    fontSize: 13,
  };
}

function DarkField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        style={{ display: "block", fontSize: 11.5, fontWeight: 700, marginBottom: 5, color: "#ded7cc" }}
      >
        {label}
      </label>
      {children}
      {error && (
        <div style={{ fontSize: 11.5, color: "#f4aaa1", marginTop: 4 }}>{error}</div>
      )}
    </div>
  );
}
