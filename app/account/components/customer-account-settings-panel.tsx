"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { KeyRound, ShieldCheck, ArrowRight } from "lucide-react";
import { createClient as createBrowserSupabase } from "@/lib/supabase/client";
import { CustomerNotificationPreferencesPanel } from "./customer-notification-preferences-panel";

export function CustomerAccountSettingsPanel({
  onToast,
}: {
  onToast?: (msg: string, type?: "success" | "error" | "info") => void;
}) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  async function handlePasswordUpdate(e: FormEvent) {
    e.preventDefault();
    setPwFeedback(null);
    if (newPassword.length < 6) {
      setPwFeedback({ type: "error", message: "Password must be at least 6 characters long." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwFeedback({ type: "error", message: "Passwords do not match." });
      return;
    }

    setUpdatingPassword(true);
    try {
      const supabase = createBrowserSupabase();
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setPwFeedback({ type: "error", message: error.message });
        onToast?.(error.message, "error");
      } else {
        setPwFeedback({ type: "success", message: "Your account password has been updated cleanly." });
        setNewPassword("");
        setConfirmPassword("");
        onToast?.("Password updated successfully.", "success");
      }
    } catch {
      setPwFeedback({ type: "error", message: "Unable to update password right now." });
    } finally {
      setUpdatingPassword(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 22 }}>
      <CustomerNotificationPreferencesPanel />

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Account Security &amp; Password</h2>
            <p>Update your sign-in password (or manage your Google SSO security) without affecting saved orders.</p>
          </div>
          <KeyRound size={18} color="var(--gold-dark)" />
        </div>
        <div className="panel-body">
          {pwFeedback && (
            <div
              style={{
                padding: "10px 14px",
                borderRadius: "var(--radius)",
                marginBottom: 14,
                fontSize: 12.5,
                background: pwFeedback.type === "success" ? "var(--green-soft)" : "var(--red-soft)",
                color: pwFeedback.type === "success" ? "var(--green)" : "var(--red)",
              }}
            >
              {pwFeedback.message}
            </div>
          )}

          <form onSubmit={handlePasswordUpdate} style={{ maxWidth: 460, display: "grid", gap: 12 }}>
            <div className="form-field">
              <label htmlFor="cust-new-pw">New Password</label>
              <input
                id="cust-new-pw"
                type="password"
                autoComplete="new-password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="cust-confirm-pw">Confirm New Password</label>
              <input
                id="cust-confirm-pw"
                type="password"
                autoComplete="new-password"
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                required
              />
            </div>
            <div>
              <button type="submit" disabled={updatingPassword} className="button button--gold button--sm">
                {updatingPassword ? "Updating..." : "Update Password"}
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Privacy, Consent &amp; Data Rights</h2>
            <p>Exercise DPDP Act access/correction/erasure requests or file a formal marketplace grievance.</p>
          </div>
          <ShieldCheck size={18} color="var(--gold-dark)" />
        </div>
        <div className="panel-body" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link href="/legal/privacy" className="button button--light button--sm">
            Privacy Rights &amp; Data Requests <ArrowRight size={13} />
          </Link>
          <Link href="/legal/grievance" className="button button--quiet button--sm">
            Grievance Redressal Desk <ArrowRight size={13} />
          </Link>
        </div>
      </div>
    </div>
  );
}
