"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ShieldCheck, Lock, Mail, AlertCircle, ArrowRight, ShieldAlert, CheckCircle2 } from "lucide-react";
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

const ADMIN_QUERY_ERRORS: Record<string, string> = {
  forbidden:
    "Access denied. Your account does not hold an authorized Platform Administrator role in platform_role_assignments.",
  account_inactive: "Your administrator account is inactive or suspended.",
  unauthenticated: "Please sign in with provisioned administrator credentials.",
  oauth_cancelled: "Google sign in was cancelled. You may sign in with credentials or try Google again.",
  oauth_failed: "Google sign in could not be completed. Please try again or use your password.",
  oauth_missing_code: "Google authentication code was missing. Please try again.",
};

export interface AdminLoginViewProps {
  initialReturnUrl?: string | null;
  initialError?: string | null;
  initialReason?: string | null;
  initialReset?: boolean;
}

export function AdminLoginView({
  initialReturnUrl = null,
  initialError = null,
  initialReason = null,
  initialReset = false,
}: AdminLoginViewProps) {
  const router = useRouter();
  const returnUrl = initialReturnUrl;
  const errorParam = initialError;
  const resetSuccess = initialReset;

  const [session, setSession] = useState<SessionSummary | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(
    resolveOAuthErrorDisplay(errorParam, initialReason, ADMIN_QUERY_ERRORS, "Administrator authentication required.")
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
      portal: "admin",
      returnUrl,
    });
    setBusy(false);

    if (res.success) {
      emitSessionUpdated();
      router.push(res.data.redirectTo);
      router.refresh();
    } else {
      setError(
        res.error.message ||
          "Authentication failed: Administrative privileges required. Please verify your credentials."
      );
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
        background: "radial-gradient(ellipse at top, #182232, #0d121c 80%)",
        color: "#f0f4fc",
      }}
    >
      <div
        className="auth-card"
        style={{
          maxWidth: 460,
          background: "#121927",
          border: "1px solid rgba(80, 120, 180, 0.28)",
          borderRadius: 14,
          boxShadow: "0 28px 70px rgba(0, 0, 0, 0.7)",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <div
            style={{
              width: 54,
              height: 54,
              borderRadius: "50%",
              background: "rgba(59, 130, 246, 0.12)",
              border: "1px solid rgba(96, 165, 250, 0.4)",
              color: "#60a5fa",
              display: "grid",
              placeItems: "center",
              margin: "0 auto 16px",
            }}
          >
            <ShieldCheck size={28} />
          </div>
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 800,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "#93c5fd",
              display: "block",
              marginBottom: 4,
            }}
          >
            AURIVON Central Governance
          </span>
          <h1 style={{ fontSize: 24, margin: "0 0 8px", color: "#fff", fontWeight: 700 }}>
            Platform Administration
          </h1>
          <p style={{ color: "#94a3b8", fontSize: 13, margin: 0, lineHeight: 1.6 }}>
            Authorized console for showroom verification, catalogue moderation, user oversight, and immutable audit inspection.
          </p>
        </div>

        <PortalRoleTabs activePortal="admin" theme="slate" />

        {resetSuccess && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "12px 14px",
              background: "rgba(56, 168, 82, 0.16)",
              border: "1px solid rgba(56, 168, 82, 0.4)",
              color: "#86efac",
              borderRadius: 8,
              fontSize: 12.5,
              marginBottom: 18,
            }}
          >
            <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
            <span>Administrator password updated. Please sign in to verify credentials.</span>
          </div>
        )}

        {error && (
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: "12px 14px",
              background: "rgba(220, 38, 38, 0.18)",
              border: "1px solid rgba(239, 68, 68, 0.4)",
              color: "#fca5a5",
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

        {session?.authenticated && session.portalRole === "admin" && (
          <div
            style={{
              padding: "14px 16px",
              background: "rgba(59, 130, 246, 0.15)",
              border: "1px solid rgba(96, 165, 250, 0.4)",
              color: "#93c5fd",
              borderRadius: 8,
              fontSize: 12.5,
              marginBottom: 20,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
              <ShieldCheck size={16} color="#60a5fa" /> Authenticated as {session.displayName || session.email} ({session.platformRoles.join(", ")})
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="button button--gold button--sm"
                onClick={() => router.push(sanitizeReturnUrl(returnUrl, "/admin/dashboard"))}
              >
                Go to Admin Dashboard <ArrowRight size={13} />
              </button>
              <button
                type="button"
                className="button button--quiet button--sm"
                onClick={handleSignOut}
                style={{ color: "#cbd5e1" }}
              >
                Sign Out / Switch
              </button>
            </div>
          </div>
        )}

        {session?.authenticated && session.portalRole !== "admin" && (
          <div
            style={{
              padding: "12px 14px",
              background: "rgba(245, 158, 11, 0.12)",
              border: "1px solid rgba(245, 158, 11, 0.35)",
              color: "#fbbf24",
              borderRadius: 8,
              fontSize: 12,
              marginBottom: 20,
              lineHeight: 1.5,
            }}
          >
            <strong>Note:</strong> You are currently signed in as <strong>{session.displayName || session.email}</strong> ({session.portalRole}). Authenticating below will switch to your Platform Administrator session.
          </div>
        )}

        <div style={{ marginBottom: 20 }}>
          <GoogleSignInButton
            portal="admin"
            returnUrl={returnUrl}
            theme="dark"
            onError={(err) => setError(err)}
          />
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            marginBottom: 20,
            color: "#64748b",
            fontSize: 12,
          }}
        >
          <div style={{ flex: 1, height: 1, background: "rgba(80, 120, 180, 0.2)" }} />
          <span>or sign in with admin credentials</span>
          <div style={{ flex: 1, height: 1, background: "rgba(80, 120, 180, 0.2)" }} />
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 16 }}>
            <label htmlFor="admin-email" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6, color: "#cbd5e1" }}>
              Administrator Email
            </label>
            <div className="search-field" style={{ width: "100%", background: "#1a2334", borderColor: "#2d3c54" }}>
              <Mail size={15} className="search-icon" color="#94a3b8" />
              <input
                id="admin-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@company.com"
                required
                style={{ color: "#fff" }}
              />
            </div>
          </div>

          <div style={{ marginBottom: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <label htmlFor="admin-password" style={{ fontSize: 12, fontWeight: 700, color: "#cbd5e1" }}>Password</label>
              <Link
                href="/forgot-password?portal=admin"
                style={{ fontSize: 11.5, color: "#93c5fd", fontWeight: 600, textDecoration: "underline" }}
              >
                Forgot password?
              </Link>
            </div>
            <div className="search-field" style={{ width: "100%", background: "#1a2334", borderColor: "#2d3c54" }}>
              <Lock size={15} className="search-icon" color="#94a3b8" />
              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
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
            {busy ? "Validating Privileges..." : "Authenticate Administrator"} <ArrowRight size={14} />
          </button>
        </form>

        <div
          style={{
            marginTop: 24,
            padding: "12px 14px",
            background: "rgba(30, 41, 59, 0.6)",
            border: "1px solid #26354b",
            borderRadius: 8,
            fontSize: 11.5,
            color: "#94a3b8",
            lineHeight: 1.5,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, color: "#cbd5e1", marginBottom: 4 }}>
            <ShieldAlert size={13} color="#f59e0b" /> Restricted Governance Zone
          </div>
          Public registration is disabled. Administrator privileges are granted strictly via provisioned platform role assignments. All sign-in and governance events are written to the immutable audit log.
        </div>

        <div style={{ marginTop: 20, textAlign: "center", fontSize: 12, display: "flex", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
          <Link href="/login" style={{ color: "#94a3b8", textDecoration: "underline" }}>
            &larr; Customer Login
          </Link>
          <span style={{ color: "#334155" }}>·</span>
          <Link href="/" style={{ color: "#64748b" }}>
            Return to Storefront
          </Link>
        </div>
      </div>
    </div>
  );
}
