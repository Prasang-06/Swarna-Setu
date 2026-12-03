"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Gem, Mail, ShieldCheck, Store } from "lucide-react";
import { requestPasswordRecoveryAction, type PortalType } from "@/actions/auth";

const PORTAL_THEME: Record<
  PortalType,
  {
    bg: string;
    cardBg: string;
    border: string;
    text: string;
    muted: string;
    eyebrow: string;
    title: string;
    subtitle: string;
    loginHref: string;
    loginLabel: string;
    inputBg: string;
    inputColor: string;
  }
> = {
  customer: {
    bg: "var(--cream)",
    cardBg: "var(--paper)",
    border: "1px solid var(--line)",
    text: "var(--ink)",
    muted: "var(--muted)",
    eyebrow: "AURIVON Customer Account",
    title: "Reset Your Password",
    subtitle: "Enter your customer account email address and we will send a secure password recovery link.",
    loginHref: "/login",
    loginLabel: "Back to Customer Sign In",
    inputBg: "var(--paper)",
    inputColor: "var(--ink)",
  },
  seller: {
    bg: "radial-gradient(ellipse at top, #242019, #141311)",
    cardBg: "#1c1a17",
    border: "1px solid rgba(212, 170, 98, 0.25)",
    text: "#faf7f2",
    muted: "#a39c90",
    eyebrow: "AURIVON Merchant Desk",
    title: "Showroom Password Recovery",
    subtitle: "Enter your registered showroom email address to receive a password reset link.",
    loginHref: "/seller/login",
    loginLabel: "Back to Jeweller Login",
    inputBg: "#24221d",
    inputColor: "#ffffff",
  },
  admin: {
    bg: "radial-gradient(ellipse at top, #182232, #0d121c 80%)",
    cardBg: "#121927",
    border: "1px solid rgba(80, 120, 180, 0.28)",
    text: "#f0f4fc",
    muted: "#94a3b8",
    eyebrow: "AURIVON Central Governance",
    title: "Administrator Password Recovery",
    subtitle: "Enter your provisioned administrator email address to receive a secure recovery link.",
    loginHref: "/admin/login",
    loginLabel: "Back to Admin Login",
    inputBg: "#1a2334",
    inputColor: "#ffffff",
  },
};

export function ForgotPasswordView({
  initialPortal = "customer",
  initialError = null,
}: {
  initialPortal?: PortalType;
  initialError?: string | null;
}) {
  const portal: PortalType = initialPortal;
  const ui = PORTAL_THEME[portal];

  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    initialError === "recovery_expired"
      ? "That recovery link has expired or already been used. Please request a new reset link."
      : ""
  );
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const origin = typeof window !== "undefined" ? window.location.origin : undefined;
    const res = await requestPasswordRecoveryAction({ email, portal, website, origin });
    setBusy(false);

    if (res.success) {
      setSentMessage(res.data.message);
    } else {
      setError(res.error.message || "Could not process password recovery request.");
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: ui.bg,
        color: ui.text,
        display: "grid",
        placeItems: "center",
        padding: "40px 20px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 460,
          background: ui.cardBg,
          border: ui.border,
          borderRadius: 14,
          padding: "36px 32px",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.25)",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 46, height: 46, borderRadius: "50%", background: "rgba(179,135,56,0.14)", color: "var(--gold)", marginBottom: 14 }}>
            {portal === "admin" ? <ShieldCheck size={22} /> : portal === "seller" ? <Store size={22} /> : <Gem size={22} />}
          </div>
          <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--gold)", marginBottom: 6 }}>
            {ui.eyebrow}
          </div>
          <h1 style={{ fontSize: 22, margin: "0 0 8px", color: ui.text }}>{ui.title}</h1>
          <p style={{ fontSize: 13, margin: 0, color: ui.muted, lineHeight: 1.55 }}>{ui.subtitle}</p>
        </div>

        {error && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "10px 14px",
              background: "rgba(180, 48, 48, 0.16)",
              color: portal === "customer" ? "var(--red)" : "#fca5a5",
              borderRadius: 8,
              fontSize: 12.5,
              marginBottom: 18,
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {sentMessage ? (
          <div
            style={{
              padding: "16px 14px",
              background: "rgba(38, 128, 72, 0.14)",
              border: "1px solid rgba(56, 168, 82, 0.35)",
              borderRadius: 10,
              fontSize: 13,
              lineHeight: 1.6,
              marginBottom: 18,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, marginBottom: 6 }}>
              <CheckCircle2 size={16} color="var(--green)" /> Recovery Link Dispatched
            </div>
            <p style={{ margin: 0, color: ui.muted }}>{sentMessage}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div style={{ marginBottom: 18 }}>
              <label htmlFor="recovery-email" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6, color: ui.text }}>
                Registered Email Address
              </label>
              <div className="search-field" style={{ width: "100%", background: ui.inputBg }}>
                <Mail size={15} className="search-icon" />
                <input
                  id="recovery-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
                  style={{ color: ui.inputColor }}
                />
              </div>
            </div>

            <div className="sr-only" aria-hidden="true">
              <label htmlFor="recovery-website">Website</label>
              <input
                id="recovery-website"
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="button button--gold"
              style={{ width: "100%", justifyContent: "center" }}
              disabled={busy}
            >
              {busy ? "Sending Recovery Link..." : "Send Recovery Link"} <ArrowRight size={14} />
            </button>
          </form>
        )}

        <div style={{ marginTop: 22, textAlign: "center", fontSize: 12.5 }}>
          <Link href={ui.loginHref} style={{ color: "var(--gold)", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ArrowLeft size={13} /> {ui.loginLabel}
          </Link>
        </div>
      </div>
    </main>
  );
}
