"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Store, ArrowRight, Lock, Mail, AlertCircle, CheckCircle2 } from "lucide-react";
import {
  getSessionSummaryAction,
  signInWithPortalAction,
  signOutAction,
  type SessionSummary,
} from "@/actions/auth";
import { emitSessionUpdated, sanitizeReturnUrl } from "@/lib/catalogue/formatters";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { PortalRoleTabs } from "@/components/auth/portal-role-tabs";
import { resolveOAuthErrorDisplay } from "@/lib/supabase/config";

const SELLER_QUERY_ERRORS: Record<string, string> = {
  no_active_shop: "Your account does not currently have an active jeweller showroom membership.",
  unauthorized_shop: "You do not have permission to access that showroom workspace.",
  account_inactive: "Your account is currently suspended or inactive. Please contact platform governance.",
  unauthenticated: "Please sign in with your showroom credentials to access the Jeweller Portal.",
  oauth_cancelled: "Google sign in was cancelled. You may sign in with email or try Google again.",
  oauth_failed: "Google sign in could not be completed. Please try again or use your password.",
  oauth_missing_code: "Google authentication code was missing. Please try again.",
};

export interface SellerLoginViewProps {
  initialReturnUrl?: string | null;
  initialError?: string | null;
  initialReason?: string | null;
  initialReset?: boolean;
}

export function SellerLoginView({
  initialReturnUrl = null,
  initialError = null,
  initialReason = null,
  initialReset = false,
}: SellerLoginViewProps) {
  const router = useRouter();
  const returnUrl = initialReturnUrl;
  const errorParam = initialError;
  const resetSuccess = initialReset;

  const [session, setSession] = useState<SessionSummary | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(
    resolveOAuthErrorDisplay(errorParam, initialReason, SELLER_QUERY_ERRORS, "Sign in required.")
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
      portal: "seller",
      returnUrl,
    });
    setBusy(false);

    if (res.success) {
      emitSessionUpdated();
      router.push(res.data.redirectTo);
      router.refresh();
    } else {
      setError(res.error.message || "Authentication failed. Only accounts with showroom membership can access this portal.");
    }
  }

  async function handleSignOut() {
    await signOutAction();
    setSession({ authenticated: false, portalRole: "guest", availablePortals: [], shopMemberships: [], platformRoles: [] });
    emitSessionUpdated();
    router.refresh();
  }

  return (
    <div
      className="auth-page-shell auth-page-shell--full"
      style={{
        background: "radial-gradient(ellipse at top, #242019, #141311)",
        color: "#faf7f2",
      }}
    >
      <div
        className="auth-card"
        style={{
          maxWidth: 480,
          background: "#1c1a17",
          border: "1px solid rgba(212, 170, 98, 0.25)",
          borderRadius: 14,
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.6)",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: "50%",
              background: "rgba(179, 135, 56, 0.15)",
              border: "1px solid rgba(212, 170, 98, 0.35)",
              color: "var(--gold)",
              display: "grid",
              placeItems: "center",
              margin: "0 auto 16px",
            }}
          >
            <Store size={26} />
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
            AURIVON Merchant Desk
          </span>
          <h1 style={{ fontSize: 24, margin: "0 0 8px", color: "#fff" }}>
            Jeweller Showroom Portal
          </h1>
          <p style={{ color: "#a39c90", fontSize: 13, margin: 0, lineHeight: 1.6 }}>
            Manage your showroom profile, publish jewellery catalogue pieces, import CSV batches, and respond to customer enquiries.
          </p>
        </div>

        <PortalRoleTabs activePortal="seller" theme="dark" />

        {resetSuccess && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "12px 14px",
              background: "rgba(56, 168, 82, 0.16)",
              border: "1px solid rgba(56, 168, 82, 0.4)",
              color: "#a3e635",
              borderRadius: 8,
              fontSize: 12.5,
              marginBottom: 18,
            }}
          >
            <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
            <span>Password updated. Please sign in to your jeweller showroom account.</span>
          </div>
        )}

        {error && (
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: "12px 14px",
              background: "rgba(168, 56, 56, 0.2)",
              border: "1px solid rgba(168, 56, 56, 0.4)",
              color: "#f09a91",
              borderRadius: 8,
              fontSize: 12.5,
              marginBottom: 20,
              lineHeight: 1.5,
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {session?.authenticated && session.shopMemberships.length > 0 && (
          <div
            style={{
              padding: "14px 16px",
              background: "rgba(56, 168, 82, 0.15)",
              border: "1px solid rgba(56, 168, 82, 0.4)",
              color: "#a3e635",
              borderRadius: 8,
              fontSize: 12.5,
              marginBottom: 20,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
              <CheckCircle2 size={16} /> Signed in as {session.displayName || session.email} ({session.shopMemberships[0].displayName})
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="button button--gold button--sm"
                onClick={() => router.push(sanitizeReturnUrl(returnUrl, "/seller/dashboard"))}
              >
                Open Showroom Dashboard <ArrowRight size={13} />
              </button>
              <Link href="/seller/onboarding" className="button button--light button--sm">
                Onboarding &amp; KYC
              </Link>
              <button
                type="button"
                className="button button--quiet button--sm"
                onClick={handleSignOut}
                style={{ color: "#ded7cc" }}
              >
                Sign Out / Switch
              </button>
            </div>
          </div>
        )}

        {session?.authenticated && session.shopMemberships.length === 0 && (
          <div
            style={{
              padding: "12px 14px",
              background: "rgba(179, 135, 56, 0.15)",
              border: "1px solid rgba(212, 170, 98, 0.35)",
              color: "var(--gold)",
              borderRadius: 8,
              fontSize: 12,
              marginBottom: 20,
              lineHeight: 1.5,
            }}
          >
            <strong>Note:</strong> You are currently signed in as <strong>{session.displayName || session.email}</strong> ({session.portalRole}). Signing in below will switch to your showroom member account.
          </div>
        )}

        <div style={{ marginBottom: 20 }}>
          <GoogleSignInButton
            portal="seller"
            returnUrl={returnUrl}
            theme="gold"
            onError={(err) => setError(err)}
          />
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            marginBottom: 20,
            color: "#a39c90",
            fontSize: 12,
          }}
        >
          <div style={{ flex: 1, height: 1, background: "rgba(212, 170, 98, 0.2)" }} />
          <span>or sign in with password</span>
          <div style={{ flex: 1, height: 1, background: "rgba(212, 170, 98, 0.2)" }} />
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 16 }}>
            <label htmlFor="seller-email" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6, color: "#ded7cc" }}>
              Showroom Email Address
            </label>
            <div className="search-field" style={{ width: "100%", background: "#24221d", borderColor: "#38342d" }}>
              <Mail size={15} className="search-icon" color="#a39c90" />
              <input
                id="seller-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@showroom.com"
                required
                style={{ color: "#fff" }}
              />
            </div>
          </div>

          <div style={{ marginBottom: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <label htmlFor="seller-password" style={{ fontSize: 12, fontWeight: 700, color: "#ded7cc" }}>Password</label>
              <Link
                href="/forgot-password?portal=seller"
                style={{ fontSize: 11.5, color: "var(--gold)", fontWeight: 600, textDecoration: "underline" }}
              >
                Forgot password?
              </Link>
            </div>
            <div className="search-field" style={{ width: "100%", background: "#24221d", borderColor: "#38342d" }}>
              <Lock size={15} className="search-icon" color="#a39c90" />
              <input
                id="seller-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                style={{ color: "#fff" }}
              />
            </div>
          </div>

          <button
            type="submit"
            className="button button--gold"
            style={{ width: "100%", justifyContent: "center", padding: "12px 18px", fontSize: 13 }}
            disabled={busy}
          >
            {busy ? "Authorizing Showroom..." : "Sign In to Jeweller Workspace"} <ArrowRight size={14} />
          </button>
        </form>

        <div style={{ marginTop: 24, paddingTop: 18, borderTop: "1px solid #38342d", textAlign: "center", fontSize: 12.5, color: "#a39c90" }}>
          New jewellery showroom in Nagpur?{" "}
          <Link href="/seller/register" style={{ color: "var(--gold)", fontWeight: 700, textDecoration: "underline" }}>
            Register Your Showroom
          </Link>
        </div>

        <div style={{ marginTop: 14, textAlign: "center", fontSize: 12, display: "flex", justifyContent: "center", gap: 14, flexWrap: "wrap" }}>
          <Link href="/login" style={{ color: "#a39c90", textDecoration: "underline" }}>
            &larr; Customer Login
          </Link>
          <span style={{ color: "#4e4940" }}>·</span>
          <Link href="/" style={{ color: "#70695e" }}>
            Browse Marketplace
          </Link>
        </div>
      </div>
    </div>
  );
}
