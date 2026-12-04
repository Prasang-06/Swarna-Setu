"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Gem, ArrowRight, Lock, Mail, AlertCircle, CheckCircle2 } from "lucide-react";
import {
  getSessionSummaryAction,
  signInWithPortalAction,
  signOutAction,
  type SessionSummary,
} from "@/actions/auth";
import { emitSessionUpdated, sanitizeReturnUrl } from "@/lib/catalogue/formatters";
import { SiteFooter } from "@/components/site-footer";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { PortalRoleTabs } from "@/components/auth/portal-role-tabs";
import { resolveOAuthErrorDisplay } from "@/lib/supabase/config";

const QUERY_ERRORS: Record<string, string> = {
  unauthenticated: "Please sign in to access your customer account.",
  account_inactive: "Your account is currently inactive or suspended. Please contact support.",
  forbidden: "You do not have permission to view that route with your current session.",
  oauth_cancelled: "Google sign in was cancelled. You may sign in with email or try Google again.",
  oauth_failed: "Google sign in could not be completed. Please try again or use your password.",
  oauth_missing_code: "Google authentication code was missing. Please try again.",
};

export interface CustomerLoginViewProps {
  initialReturnUrl?: string | null;
  initialError?: string | null;
  initialReason?: string | null;
  initialReset?: boolean;
}

export function CustomerLoginView({
  initialReturnUrl = null,
  initialError = null,
  initialReason = null,
  initialReset = false,
}: CustomerLoginViewProps) {
  const router = useRouter();
  const returnUrl = initialReturnUrl;
  const errorParam = initialError;
  const resetSuccess = initialReset;

  const [session, setSession] = useState<SessionSummary | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(
    resolveOAuthErrorDisplay(errorParam, initialReason, QUERY_ERRORS, "Please sign in to continue.")
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getSessionSummaryAction()
      .then((res) => {
        if (active && res.success) setSession(res.data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);

    const res = await signInWithPortalAction({
      email,
      password,
      portal: "customer",
      returnUrl,
    });
    setBusy(false);

    if (res.success) {
      emitSessionUpdated();
      router.push(res.data.redirectTo);
      router.refresh();
    } else {
      setError(res.error.message || "Authentication failed. Please verify your credentials.");
    }
  }

  async function handleSignOut() {
    await signOutAction();
    setSession({ authenticated: false, portalRole: "guest", availablePortals: [], shopMemberships: [], platformRoles: [] });
    emitSessionUpdated();
    router.refresh();
  }

  return (
    <>
      <main className="page-shell auth-page-shell">
        <div
          className="auth-card"
          style={{
            maxWidth: 440,
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-lg)",
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ textAlign: "center", marginBottom: 24 }}>
            <Link href="/" className="brand" style={{ display: "inline-flex", justifyContent: "center", marginBottom: 16 }}>
              <span className="brand-mark"><Gem size={20} /></span>
              <span className="brand-copy">
                <strong>AURIVON</strong>
                <small>CUSTOMER STOREFRONT</small>
              </span>
            </Link>
            <h1 style={{ fontSize: 22, margin: "0 0 6px" }}>Sign In to Your Account</h1>
            <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>
              Shop verified artificial jewellery, track orders, and manage showroom quotations.
            </p>
          </div>

          <PortalRoleTabs activePortal="customer" theme="light" />

          {resetSuccess && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 14px",
                background: "var(--green-soft)",
                color: "var(--green)",
                borderRadius: "var(--radius)",
                fontSize: 12.5,
                marginBottom: 18,
              }}
            >
              <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
              <span>Your password has been updated. Please sign in with your new password.</span>
            </div>
          )}

          {session?.authenticated && (
            <div
              style={{
                padding: "12px 14px",
                background: "var(--green-soft)",
                color: "var(--green)",
                borderRadius: "var(--radius)",
                fontSize: 12.5,
                marginBottom: 18,
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                <CheckCircle2 size={16} /> Signed in as {session.displayName || session.email}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="button button--gold button--sm"
                  onClick={() => router.push(sanitizeReturnUrl(returnUrl, "/customer/account"))}
                >
                  Go to My Account <ArrowRight size={13} />
                </button>
                <button type="button" className="button button--light button--sm" onClick={handleSignOut}>
                  Sign Out
                </button>
              </div>
            </div>
          )}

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
            <span>or sign in with email</span>
            <div style={{ flex: 1, height: 1, background: "var(--line)" }} />
          </div>

          <form onSubmit={handleSubmit}>
            <div style={{ marginBottom: 16 }}>
              <label htmlFor="customer-email" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                Email Address
              </label>
              <div className="search-field" style={{ width: "100%" }}>
                <Mail size={15} className="search-icon" />
                <input
                  id="customer-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
                />
              </div>
            </div>

            <div style={{ marginBottom: 22 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <label htmlFor="customer-password" style={{ fontSize: 12, fontWeight: 700 }}>Password</label>
                <Link
                  href="/forgot-password?portal=customer"
                  style={{ fontSize: 11.5, color: "var(--gold-dark)", fontWeight: 600, textDecoration: "underline" }}
                >
                  Forgot password?
                </Link>
              </div>
              <div className="search-field" style={{ width: "100%" }}>
                <Lock size={15} className="search-icon" />
                <input
                  id="customer-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              className="button button--gold"
              style={{ width: "100%", justifyContent: "center" }}
              disabled={busy}
            >
              {busy ? "Authenticating..." : "Sign In to AURIVON"} <ArrowRight size={14} />
            </button>
          </form>

          <div style={{ marginTop: 22, paddingTop: 18, borderTop: "1px solid var(--line)", textAlign: "center", fontSize: 12.5, color: "var(--muted)" }}>
            New customer?{" "}
            <Link
              href={returnUrl ? `/register?returnUrl=${encodeURIComponent(returnUrl)}` : "/register"}
              style={{ color: "var(--gold-dark)", fontWeight: 700, textDecoration: "underline" }}
            >
              Create an account
            </Link>
          </div>

          <div style={{ marginTop: 12, textAlign: "center", fontSize: 12, color: "var(--muted)", display: "flex", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
            <Link href="/seller/login" style={{ color: "var(--ink)", fontWeight: 600, textDecoration: "underline" }}>
              Jeweller Showroom Login
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/" style={{ color: "var(--muted)" }}>
              Browse Marketplace
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter compact />
    </>
  );
}
