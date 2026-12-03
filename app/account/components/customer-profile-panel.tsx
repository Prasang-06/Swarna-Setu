"use client";

import { useState } from "react";
import Image from "next/image";
import {
  User,
  Mail,
  Phone,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  Lock,
  Edit3,
  Save,
  X,
  LogOut,
  Sparkles,
  ShoppingBag,
  Heart,
  Bell,
  Fingerprint,
} from "lucide-react";
import { updateCustomerProfileAction } from "@/actions/auth";

interface CustomerProfilePanelProps {
  user: {
    id: string;
    displayName: string;
    email: string | null;
    phone: string | null;
    avatarPath?: string | null;
    accountStatus?: string;
  };
  onSignOut: () => void;
  onTabChange?: (tab: any) => void;
  onProfileUpdated?: (updated: { displayName: string; phone: string | null }) => void;
}

export function CustomerProfilePanel({
  user,
  onSignOut,
  onTabChange,
  onProfileUpdated,
}: CustomerProfilePanelProps) {
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(user.displayName || "");
  const [phone, setPhone] = useState(user.phone || "");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const isGoogleUser = Boolean(
    user.avatarPath?.includes("googleusercontent.com") ||
    (user.email && user.email.toLowerCase().endsWith("@gmail.com"))
  );

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);

    try {
      const res = await updateCustomerProfileAction({
        displayName: displayName.trim(),
        phone: phone.trim() ? phone.trim() : null,
      });

      if (res.success && res.data) {
        setFeedback({ type: "success", message: "Profile details updated successfully." });
        setEditing(false);
        if (onProfileUpdated) {
          onProfileUpdated({
            displayName: res.data.displayName,
            phone: res.data.phone,
          });
        }
      } else {
        const errorMsg = !res.success ? res.error.message : "Failed to update profile. Please try again.";
        setFeedback({
          type: "error",
          message: errorMsg,
        });
      }
    } catch {
      setFeedback({ type: "error", message: "Network error occurred while saving." });
    } finally {
      setSaving(false);
    }
  }

  const initials = (user.displayName || user.email || "AU")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {/* 1. Header Profile Banner */}
      <div
        style={{
          background: "linear-gradient(135deg, var(--paper) 0%, rgba(212, 170, 98, 0.08) 100%)",
          border: "1px solid var(--line)",
          borderRadius: "var(--radius)",
          padding: "28px 32px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 20,
          boxShadow: "var(--shadow-sm)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          {/* Avatar / Picture */}
          <div
            style={{
              position: "relative",
              width: 72,
              height: 72,
              borderRadius: "50%",
              overflow: "hidden",
              border: "2px solid var(--gold)",
              background: "var(--paper)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              boxShadow: "0 2px 8px rgba(0,0,0,0.08)",
            }}
          >
            {user.avatarPath ? (
              <Image
                src={user.avatarPath}
                alt={user.displayName}
                width={72}
                height={72}
                style={{ objectFit: "cover" }}
                unoptimized
              />
            ) : (
              <span style={{ fontSize: 22, fontWeight: 700, color: "var(--gold-dark)" }}>
                {initials}
              </span>
            )}
          </div>

          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "var(--ink)" }}>
                {user.displayName}
              </h2>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 11,
                  fontWeight: 600,
                  padding: "3px 8px",
                  borderRadius: 12,
                  background: "rgba(34, 197, 94, 0.12)",
                  color: "#16a34a",
                  border: "1px solid rgba(34, 197, 94, 0.25)",
                }}
              >
                <CheckCircle2 size={12} /> Active Account
              </span>
              {isGoogleUser && (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 11,
                    fontWeight: 600,
                    padding: "3px 8px",
                    borderRadius: 12,
                    background: "rgba(66, 133, 244, 0.12)",
                    color: "#2563eb",
                    border: "1px solid rgba(66, 133, 244, 0.25)",
                  }}
                >
                  <Sparkles size={11} /> Google Verified
                </span>
              )}
            </div>
            <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 13 }}>
              {user.email || "No email linked"}
            </p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10 }}>
          {!editing && (
            <button
              type="button"
              className="button button--light button--sm"
              onClick={() => setEditing(true)}
              style={{ gap: 6 }}
            >
              <Edit3 size={14} /> Edit Details
            </button>
          )}
          <button
            type="button"
            className="button button--light button--sm"
            onClick={onSignOut}
            title="Sign out of customer account"
            style={{ gap: 6, color: "var(--red)" }}
          >
            <LogOut size={14} /> Sign Out
          </button>
        </div>
      </div>

      {feedback && (
        <div
          style={{
            padding: "12px 16px",
            borderRadius: "var(--radius)",
            fontSize: 13,
            fontWeight: 500,
            background: feedback.type === "success" ? "rgba(34, 197, 94, 0.1)" : "rgba(239, 68, 68, 0.1)",
            color: feedback.type === "success" ? "#15803d" : "#b91c1c",
            border: `1px solid ${feedback.type === "success" ? "rgba(34, 197, 94, 0.3)" : "rgba(239, 68, 68, 0.3)"}`,
          }}
        >
          {feedback.message}
        </div>
      )}

      {/* 2. Profile Details & Editing Form */}
      <div
        style={{
          background: "var(--paper)",
          border: "1px solid var(--line)",
          borderRadius: "var(--radius)",
          padding: 28,
          boxShadow: "var(--shadow-sm)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "var(--ink)" }}>
              Account Identity &amp; Contact Information
            </h3>
            <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--muted)" }}>
              Your verified details used for showroom collection passes and delivery shipments
            </p>
          </div>
        </div>

        {editing ? (
          <form onSubmit={handleSave}>
            <div className="checkout-two-col" style={{ gap: 20, marginBottom: 20 }}>
              <div className="form-field">
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 6, color: "var(--ink)" }}>
                  Full Name / Display Name *
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  placeholder="Enter your full name"
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--line)",
                    background: "var(--paper)",
                    color: "var(--ink)",
                    fontSize: 13.5,
                  }}
                />
              </div>

              <div className="form-field">
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 6, color: "var(--ink)" }}>
                  Mobile Phone Number
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--line)",
                    background: "var(--paper)",
                    color: "var(--ink)",
                    fontSize: 13.5,
                  }}
                />
                <span style={{ fontSize: 11, color: "var(--muted)", marginTop: 4, display: "block" }}>
                  Used for SMS order tracking and showroom OTP verification
                </span>
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="button button--quiet button--sm"
                onClick={() => {
                  setDisplayName(user.displayName);
                  setPhone(user.phone || "");
                  setEditing(false);
                }}
                disabled={saving}
              >
                <X size={14} /> Cancel
              </button>
              <button
                type="submit"
                className="button button--gold button--sm"
                disabled={saving}
                style={{ gap: 6 }}
              >
                <Save size={14} /> {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: 20,
            }}
          >
            {/* Field: Full Name */}
            <div
              style={{
                padding: "16px 18px",
                background: "rgba(0,0,0,0.02)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)", fontSize: 11.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 6 }}>
                <User size={14} color="var(--gold-dark)" /> Display Name
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
                {user.displayName}
              </div>
            </div>

            {/* Field: Email */}
            <div
              style={{
                padding: "16px 18px",
                background: "rgba(0,0,0,0.02)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)", fontSize: 11.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 6 }}>
                <Mail size={14} color="var(--gold-dark)" /> Primary Email
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
                {user.email || "Not linked"}
              </div>
            </div>

            {/* Field: Phone */}
            <div
              style={{
                padding: "16px 18px",
                background: "rgba(0,0,0,0.02)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)", fontSize: 11.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 6 }}>
                <Phone size={14} color="var(--gold-dark)" /> Contact Phone
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
                {user.phone ? user.phone : (
                  <span style={{ fontSize: 12, fontStyle: "italic", color: "var(--muted)" }}>
                    Not provided · <button type="button" onClick={() => setEditing(true)} style={{ background: "none", border: "none", color: "var(--gold-dark)", cursor: "pointer", textDecoration: "underline", padding: 0 }}>Add phone</button>
                  </span>
                )}
              </div>
            </div>

            {/* Field: Sign-In Method */}
            <div
              style={{
                padding: "16px 18px",
                background: "rgba(0,0,0,0.02)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)", fontSize: 11.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 6 }}>
                <Lock size={14} color="var(--gold-dark)" /> Authentication Method
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
                {isGoogleUser ? "Google Single Sign-On" : "Email & Password"}
              </div>
            </div>

            {/* Field: Customer UUID */}
            <div
              style={{
                padding: "16px 18px",
                background: "rgba(0,0,0,0.02)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)", fontSize: 11.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 6 }}>
                <Fingerprint size={14} color="var(--gold-dark)" /> Customer Patron ID
              </div>
              <div style={{ fontSize: 12.5, fontFamily: "monospace", color: "var(--ink)", fontWeight: 600 }}>
                AUR-{user.id.slice(0, 8).toUpperCase()}
              </div>
            </div>

            {/* Field: Account Status */}
            <div
              style={{
                padding: "16px 18px",
                background: "rgba(0,0,0,0.02)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)", fontSize: 11.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 6 }}>
                <ShieldCheck size={14} color="var(--gold-dark)" /> Status &amp; Tier
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#16a34a" }}>
                Active · Verified Patron
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. Quick Navigation Hub */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
          gap: 16,
        }}
      >
        <div
          onClick={() => onTabChange && onTabChange("orders")}
          style={{
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius)",
            padding: 20,
            cursor: "pointer",
            transition: "all 0.15s ease",
            display: "flex",
            alignItems: "center",
            gap: 16,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--gold)")}
          onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--line)")}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: "rgba(212, 170, 98, 0.12)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--gold-dark)",
            }}
          >
            <ShoppingBag size={20} />
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
              My Orders &amp; Collection Passes
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>
              Track jewellery orders and view Showroom Passes
            </div>
          </div>
        </div>

        <div
          onClick={() => onTabChange && onTabChange("wishlist")}
          style={{
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius)",
            padding: 20,
            cursor: "pointer",
            transition: "all 0.15s ease",
            display: "flex",
            alignItems: "center",
            gap: 16,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--gold)")}
          onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--line)")}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: "rgba(239, 68, 68, 0.08)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--red)",
            }}
          >
            <Heart size={20} />
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
              Saved Wishlist Designs
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>
              Curated fine jewellery and custom pieces
            </div>
          </div>
        </div>

        <div
          onClick={() => onTabChange && onTabChange("notifications")}
          style={{
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius)",
            padding: 20,
            cursor: "pointer",
            transition: "all 0.15s ease",
            display: "flex",
            alignItems: "center",
            gap: 16,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--gold)")}
          onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--line)")}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: "rgba(34, 197, 94, 0.1)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#16a34a",
            }}
          >
            <Bell size={20} />
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
              Notification Center
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>
              Price alerts, quotation updates and messages
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
