"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, Gem, Lock, ShieldCheck, Store } from "lucide-react";
import { completePasswordRecoveryAction, type PortalType } from "@/actions/auth";

export function ResetPasswordView({ initialPortal = "customer" }: { initialPortal?: PortalType }) {
  const router = useRouter();
  const portal = initialPortal;
  const isDark = portal === "seller" || portal === "admin";
  const loginHref = portal === "seller" ? "/seller/login" : portal === "admin" ? "/admin/login" : "/login";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const res = await completePasswordRecoveryAction({ password, confirmPassword, portal });
    setBusy(false);

    if (res.success) {
      const target = res.data.redirectTo === "/login" ? "/login?reset=success" : `${res.data.redirectTo}?reset=success`;
      router.push(target);
      router.refresh();
    } else {
      setError(res.error.message || "Could not update password.");
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: portal === "admin" ? "#0d121c" : portal === "seller" ? "#141311" : "var(--cream)",
        color: isDark ? "#f8fafc" : "var(--ink)",
        display: "grid",
        placeItems: "center",
        padding: "40px 20px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 440,
          background: portal === "admin" ? "#121927" : portal === "seller" ? "#1c1a17" : "var(--paper)",
          border: isDark ? "1px solid rgba(212,170,98,0.28)" : "1px solid var(--line)",
          borderRadius: 14,
          padding: "36px 32px",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: 22 }}>
          <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 46, height: 46, borderRadius: "50%", background: "rgba(179,135,56,0.14)", color: "var(--gold)", marginBottom: 12 }}>
            {portal === "admin" ? <ShieldCheck size={22} /> : portal === "seller" ? <Store size={22} /> : <Gem size={22} />}
          </div>
          <h1 style={{ fontSize: 22, margin: "0 0 6px" }}>Set New Password</h1>
          <p style={{ fontSize: 13, margin: 0, color: isDark ? "#a39c90" : "var(--muted)" }}>
            Choose a strong password for your AURIVON {portal} account.
          </p>
        </div>

        {error && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "10px 14px",
              background: "rgba(180, 48, 48, 0.16)",
              color: isDark ? "#fca5a5" : "var(--red)",
              borderRadius: 8,
              fontSize: 12.5,
              marginBottom: 18,
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 16 }}>
            <label htmlFor="new-pw" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              New Password (min. 6 characters)
            </label>
            <div className="search-field" style={{ width: "100%", background: isDark ? "#1a2334" : undefined }}>
              <Lock size={15} className="search-icon" />
              <input
                id="new-pw"
                type="password"
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                style={{ color: isDark ? "#fff" : undefined }}
              />
            </div>
          </div>

          <div style={{ marginBottom: 22 }}>
            <label htmlFor="confirm-pw" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              Confirm New Password
            </label>
            <div className="search-field" style={{ width: "100%", background: isDark ? "#1a2334" : undefined }}>
              <Lock size={15} className="search-icon" />
              <input
                id="confirm-pw"
                type="password"
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                style={{ color: isDark ? "#fff" : undefined }}
              />
            </div>
          </div>

          <button
            type="submit"
            className="button button--gold"
            style={{ width: "100%", justifyContent: "center" }}
            disabled={busy}
          >
            {busy ? "Updating Password..." : "Update Password & Sign In"} <ArrowRight size={14} />
          </button>
        </form>

        <div style={{ marginTop: 20, textAlign: "center", fontSize: 12.5 }}>
          <Link href={loginHref} style={{ color: "var(--gold)", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ArrowLeft size={13} /> Return to Sign In
          </Link>
        </div>
      </div>
    </main>
  );
}
