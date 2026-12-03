"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Gem,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import {
  signInForInvitationAction,
  signOutAction,
  type SessionSummary,
} from "@/actions/auth";
import { acceptTeamInvitationAction } from "@/actions/team";
import { emitSessionUpdated } from "@/lib/catalogue/formatters";
import { SiteFooter } from "@/components/site-footer";

export default function AcceptInviteView({
  initialToken,
  initialSession,
}: {
  initialToken: string;
  initialSession: SessionSummary | null;
}) {
  const router = useRouter();

  const [token, setToken] = useState(initialToken);
  const [session, setSession] = useState<SessionSummary | null>(initialSession);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acceptedResult, setAcceptedResult] = useState<{
    shopDisplayName: string;
    assignedRole: string;
    redirectTo: string;
  } | null>(null);

  const returnPathWithToken = token.trim()
    ? `/seller/accept-invite?token=${encodeURIComponent(token.trim())}`
    : "/seller/accept-invite";

  async function handleSignIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSigningIn(true);

    const res = await signInForInvitationAction({ email, password });
    setSigningIn(false);

    if (!res.success) {
      setError(res.error.message || "Authentication failed.");
      return;
    }

    setSession(res.data.summary);
    emitSessionUpdated();
    router.refresh();
  }

  async function handleSignOut() {
    setError(null);
    await signOutAction();
    setSession({
      authenticated: false,
      portalRole: "guest",
      shopMemberships: [],
      platformRoles: [],
    });
    emitSessionUpdated();
    router.refresh();
  }

  async function handleAcceptInvitation(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!token.trim()) {
      setError("Paste or open a valid showroom invitation token link to continue.");
      return;
    }

    setError(null);
    setAccepting(true);
    const res = await acceptTeamInvitationAction(token.trim());
    setAccepting(false);

    if (!res.success) {
      setError(res.error.message || "Could not accept invitation.");
      return;
    }

    emitSessionUpdated();
    setAcceptedResult({
      shopDisplayName: res.data.shopDisplayName,
      assignedRole: res.data.assignedRole,
      redirectTo: res.data.redirectTo,
    });
  }

  return (
    <>
      <main
        className="page-shell"
        style={{ minHeight: "82vh", display: "grid", placeItems: "center", padding: "40px 20px" }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 500,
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
                <small>SHOWROOM TEAM INVITATION</small>
              </span>
            </Link>
            <h1 style={{ fontSize: 22, margin: "0 0 6px" }}>Accept Showroom Team Invitation</h1>
            <p style={{ color: "var(--muted)", fontSize: 13, margin: 0, lineHeight: 1.55 }}>
              Joining a jeweller showroom workspace requires signing in with the exact invited email address.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 10,
                padding: "11px 14px",
                background: "var(--red-soft)",
                color: "var(--red)",
                borderRadius: "var(--radius)",
                fontSize: 12.5,
                marginBottom: 18,
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}

          {acceptedResult ? (
            <div
              style={{
                background: "var(--green-soft)",
                border: "1px solid var(--green)",
                borderRadius: "var(--radius)",
                padding: "20px 18px",
                textAlign: "center",
              }}
            >
              <CheckCircle2 size={38} color="var(--green)" style={{ margin: "0 auto 10px" }} />
              <h2 style={{ fontSize: 18, margin: "0 0 6px" }}>
                Welcome to {acceptedResult.shopDisplayName}
              </h2>
              <p style={{ fontSize: 13, color: "var(--ink)", margin: "0 0 18px", lineHeight: 1.55 }}>
                Your showroom membership has been activated with the role{" "}
                <strong>{acceptedResult.assignedRole}</strong>.
              </p>
              <button
                type="button"
                className="button button--gold"
                style={{ width: "100%", justifyContent: "center" }}
                onClick={() => {
                  router.push(acceptedResult.redirectTo);
                  router.refresh();
                }}
              >
                Open Jeweller Workspace <ArrowRight size={14} />
              </button>
            </div>
          ) : session?.authenticated ? (
            <>
              <div
                style={{
                  background: "var(--paper-2)",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                  padding: "12px 14px",
                  marginBottom: 18,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12.5 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
                    Signed In Account
                  </div>
                  <strong>{session.email || session.displayName}</strong>
                </div>
                <button type="button" className="button button--light button--sm" onClick={() => void handleSignOut()}>
                  Switch Account
                </button>
              </div>

              <form onSubmit={handleAcceptInvitation}>
                <div style={{ marginBottom: 18 }}>
                  <label htmlFor="invite-token-input" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    Invitation Security Token
                  </label>
                  <div className="search-field" style={{ width: "100%" }}>
                    <KeyRound size={15} className="search-icon" />
                    <input
                      id="invite-token-input"
                      type="text"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder="Paste invitation token from email link"
                      required
                    />
                  </div>
                </div>

                <div
                  style={{
                    background: "var(--paper-2)",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: "10px 12px",
                    fontSize: 11.5,
                    color: "var(--muted)",
                    marginBottom: 18,
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 8,
                  }}
                >
                  <ShieldCheck size={15} style={{ flexShrink: 0, marginTop: 1, color: "var(--gold-dark)" }} />
                  <span>
                    Acceptance is atomic and verifies that your signed-in email matches the owner&apos;s invitation.
                    Team permissions follow fail-closed least-privilege defaults.
                  </span>
                </div>

                <button
                  type="submit"
                  className="button button--gold"
                  style={{ width: "100%", justifyContent: "center" }}
                  disabled={accepting || !token.trim()}
                >
                  <UserPlus size={14} />{" "}
                  {accepting ? "Verifying & Activating Membership..." : "Accept Invitation & Join Showroom"}
                </button>
              </form>
            </>
          ) : (
            <>
              <div
                style={{
                  background: "var(--paper-2)",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                  padding: "11px 14px",
                  marginBottom: 18,
                  fontSize: 12.5,
                  color: "var(--ink)",
                }}
              >
                Sign in with the email address that received this invitation before activating your showroom membership.
              </div>

              <form onSubmit={handleSignIn}>
                <div style={{ marginBottom: 14 }}>
                  <label htmlFor="invite-login-email" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    Invited Email Address
                  </label>
                  <div className="search-field" style={{ width: "100%" }}>
                    <Mail size={15} className="search-icon" />
                    <input
                      id="invite-login-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="staff@showroom.com"
                      required
                    />
                  </div>
                </div>

                <div style={{ marginBottom: 20 }}>
                  <label htmlFor="invite-login-password" style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    Account Password
                  </label>
                  <div className="search-field" style={{ width: "100%" }}>
                    <Lock size={15} className="search-icon" />
                    <input
                      id="invite-login-password"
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
                  disabled={signingIn}
                >
                  {signingIn ? "Signing In..." : "Sign In to Accept Invitation"} <ArrowRight size={14} />
                </button>
              </form>

              <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--line)", textAlign: "center", fontSize: 12.5, color: "var(--muted)" }}>
                Don&apos;t have an AURIVON account yet?{" "}
                <Link
                  href={`/customer/register?returnUrl=${encodeURIComponent(returnPathWithToken)}`}
                  style={{ color: "var(--gold-dark)", fontWeight: 700, textDecoration: "underline" }}
                >
                  Create Account First
                </Link>
              </div>
            </>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

