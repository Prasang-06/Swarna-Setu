"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Gem, ArrowRight, User, Mail, Phone, Lock, AlertCircle, CheckCircle2 } from "lucide-react";
import { registerCustomerAction } from "@/actions/auth";
import { useDemoStore } from "@/components/demo-store";
import { emitSessionUpdated, sanitizeReturnUrl } from "@/lib/catalogue/formatters";
import { SiteFooter } from "@/components/site-footer";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";

export interface CustomerRegisterViewProps {
  initialReturnUrl?: string | null;
}

export function CustomerRegisterView({
  initialReturnUrl = null,
}: CustomerRegisterViewProps) {
  const router = useRouter();
  const returnUrl = initialReturnUrl;
  const { showToast } = useDemoStore();

  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    website: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);

    const res = await registerCustomerAction(form);
    setBusy(false);

    if (res.success) {
      if (res.data.requiresEmailConfirmation) {
        setConfirmationEmail(form.email.trim());
        showToast("Account created! Please check your email to confirm before signing in.", "info");
      } else {
        emitSessionUpdated();
        showToast("Account created successfully! Welcome to AURIVON.", "success");
        const safeNext = sanitizeReturnUrl(returnUrl, res.data.redirectTo);
        router.push(safeNext);
        router.refresh();
      }
    } else {
      setError(res.error.message || "Registration failed.");
    }
  }

  return (
    <>
      <main className="page-shell" style={{ minHeight: "80vh", display: "grid", placeItems: "center", padding: "40px 20px" }}>
        <div
          style={{
            width: "100%",
            maxWidth: 460,
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-lg)",
            padding: "36px 32px",
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ textAlign: "center", marginBottom: 24 }}>
            <Link href="/" className="brand" style={{ display: "inline-flex", justifyContent: "center", marginBottom: 16 }}>
              <span className="brand-mark"><Gem size={20} /></span>
              <span className="brand-copy">
                <strong>AURIVON</strong>
                <small>CUSTOMER REGISTRATION</small>
              </span>
            </Link>
            <h1 style={{ fontSize: 22, margin: "0 0 6px" }}>Create Customer Account</h1>
            <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>
              Save favourite jewellery, track Direct Buy orders, and manage showroom quotations.
            </p>
          </div>

          {confirmationEmail ? (
            <div style={{ textAlign: "center", padding: "18px 8px" }}>
              <CheckCircle2 size={42} color="var(--green)" style={{ margin: "0 auto 12px" }} />
              <h2 style={{ fontSize: 18, marginBottom: 8 }}>Confirm Your Email Address</h2>
              <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.6, marginBottom: 20 }}>
                We sent a confirmation link to <strong>{confirmationEmail}</strong>. Once confirmed, sign in to access your customer account.
              </p>
              <Link href="/login" className="button button--gold" style={{ width: "100%", justifyContent: "center" }}>
                Go to Sign In <ArrowRight size={14} />
              </Link>
            </div>
          ) : (
            <>
              {error && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 14px",
                    background: "var(--red-soft)",
                    color: "var(--red)",
                    borderRadius: "var(--radius)",
                    fontSize: 12.5,
                    marginBottom: 20,
                  }}
                >
                  <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              <div style={{ marginBottom: 20 }}>
                <GoogleSignInButton
                  portal="customer"
                  returnUrl={returnUrl}
                  label="Sign up with Google"
                  theme="light"
                  onError={(err) => setError(err)}
                />
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  marginBottom: 20,
                  color: "var(--muted)",
                  fontSize: 12,
                }}
              >
                <div style={{ flex: 1, height: 1, background: "var(--line)" }} />
                <span>or register with email</span>
                <div style={{ flex: 1, height: 1, background: "var(--line)" }} />
              </div>

              <form onSubmit={handleSubmit}>
                <div style={{ marginBottom: 14 }}>
                  <label htmlFor="reg-name" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    Full Name
                  </label>
                  <div className="search-field" style={{ width: "100%" }}>
                    <User size={15} className="search-icon" />
                    <input
                      id="reg-name"
                      type="text"
                      autoComplete="name"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="e.g. Anjali Patil"
                      required
                    />
                  </div>
                </div>

                <div style={{ marginBottom: 14 }}>
                  <label htmlFor="reg-email" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    Email Address
                  </label>
                  <div className="search-field" style={{ width: "100%" }}>
                    <Mail size={15} className="search-icon" />
                    <input
                      id="reg-email"
                      type="email"
                      autoComplete="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="name@example.com"
                      required
                    />
                  </div>
                </div>

                <div style={{ marginBottom: 14 }}>
                  <label htmlFor="reg-phone" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    Mobile Number (Nagpur / Indian format)
                  </label>
                  <div className="search-field" style={{ width: "100%" }}>
                    <Phone size={15} className="search-icon" />
                    <input
                      id="reg-phone"
                      type="tel"
                      autoComplete="tel"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="+91 98765 43210"
                      required
                    />
                  </div>
                </div>

                <div style={{ marginBottom: 22 }}>
                  <label htmlFor="reg-password" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    Password (min. 6 characters)
                  </label>
                  <div className="search-field" style={{ width: "100%" }}>
                    <Lock size={15} className="search-icon" />
                    <input
                      id="reg-password"
                      type="password"
                      autoComplete="new-password"
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                      placeholder="••••••••"
                      minLength={6}
                      required
                    />
                  </div>
                </div>

                <div className="sr-only" aria-hidden="true">
                  <label htmlFor="reg-website">Website</label>
                  <input
                    id="reg-website"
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
                  style={{ width: "100%", justifyContent: "center" }}
                  disabled={busy}
                >
                  {busy ? "Creating Account..." : "Create Account & Continue"} <ArrowRight size={14} />
                </button>
              </form>
            </>
          )}

          <div style={{ marginTop: 20, textAlign: "center", fontSize: 12.5, color: "var(--muted)" }}>
            Already have an account?{" "}
            <Link
              href={returnUrl ? `/login?returnUrl=${encodeURIComponent(returnUrl)}` : "/login"}
              style={{ color: "var(--gold-dark)", fontWeight: 700, textDecoration: "underline" }}
            >
              Sign In
            </Link>
          </div>

          <div style={{ marginTop: 10, textAlign: "center", fontSize: 12, color: "var(--muted)" }}>
            Registering a jewellery showroom?{" "}
            <Link href="/seller/register" style={{ color: "var(--ink)", fontWeight: 600, textDecoration: "underline" }}>
              Jeweller Onboarding &rarr;
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
