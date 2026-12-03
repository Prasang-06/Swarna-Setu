"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Bell,
  Check,
  CreditCard,
  FileText,
  Lock,
  Mail,
  Package,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  getMyNotificationPreferencesAction,
  updateMyNotificationPreferencesAction,
} from "@/actions/notifications";
import type { SerializedNotificationPreference } from "@/lib/notifications/types";

export function CustomerNotificationPreferencesPanel() {
  const [prefs, setPrefs] = useState<SerializedNotificationPreference | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        const res = await getMyNotificationPreferencesAction();
        if (res.success && res.data) {
          setPrefs(res.data);
        }
      } catch {
        // Ignore
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!prefs) return;

    try {
      setSaving(true);
      setFeedback(null);
      const res = await updateMyNotificationPreferencesAction({
        inAppEnabled: prefs.inAppEnabled,
        emailEnabled: prefs.emailEnabled,
        orderUpdates: prefs.orderUpdates,
        paymentUpdates: prefs.paymentUpdates,
        enquiryUpdates: prefs.enquiryUpdates,
        customRequestUpdates: prefs.customRequestUpdates,
        quotationUpdates: prefs.quotationUpdates,
        inventoryAlerts: prefs.inventoryAlerts,
        moderationAlerts: prefs.moderationAlerts,
        securityAlerts: true, // Always locked
      });

      if (res.success) {
        setPrefs(res.data);
        setFeedback({
          type: "success",
          message: "Notification preferences saved successfully.",
        });
        setTimeout(() => setFeedback(null), 3500);
      } else {
        setFeedback({
          type: "error",
          message: res.error.message || "Failed to update preferences.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to update preferences.",
      });
    } finally {
      setSaving(false);
    }
  }

  function toggleField(field: keyof SerializedNotificationPreference) {
    if (!prefs) return;
    if (field === "securityAlerts") return; // Locked
    setPrefs({
      ...prefs,
      [field]: !prefs[field],
    });
  }

  if (loading) {
    return (
      <div className="panel" style={{ padding: "40px", textAlign: "center", color: "#70695E" }}>
        Loading notification settings...
      </div>
    );
  }

  if (!prefs) {
    return (
      <div className="panel" style={{ padding: "40px", textAlign: "center", color: "#70695E" }}>
        Unable to load preferences. Please refresh and try again.
      </div>
    );
  }

  return (
    <div className="panel" style={{ background: "#FFFFFF", borderRadius: "10px", border: "1px solid #E7DFD5" }}>
      <div
        className="panel-head"
        style={{
          padding: "20px 24px",
          borderBottom: "1px solid #E7DFD5",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div>
          <h2 style={{ margin: "0 0 4px", fontSize: "18px", color: "#1C1917" }}>
            Notification &amp; Communication Preferences
          </h2>
          <p style={{ margin: 0, fontSize: "13px", color: "#70695E" }}>
            Manage delivery channels and decide which marketplace events reach you
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} style={{ padding: "24px" }}>
        {feedback && (
          <div
            style={{
              padding: "12px 16px",
              borderRadius: "6px",
              marginBottom: "20px",
              fontSize: "13px",
              background: feedback.type === "success" ? "#F0F9F5" : "#FEF2F2",
              border: feedback.type === "success" ? "1px solid #A7F3D0" : "1px solid #FECACA",
              color: feedback.type === "success" ? "#065F46" : "#991B1B",
            }}
          >
            {feedback.message}
          </div>
        )}

        {/* Primary Delivery Channels */}
        <div style={{ marginBottom: "28px" }}>
          <h3 style={{ fontSize: "15px", color: "#722631", margin: "0 0 12px" }}>
            Primary Delivery Channels
          </h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "12px",
                padding: "16px",
                border: "1px solid #E7DFD5",
                borderRadius: "8px",
                cursor: "pointer",
                background: prefs.inAppEnabled ? "#FAF8F5" : "#FFFFFF",
              }}
            >
              <input
                type="checkbox"
                checked={prefs.inAppEnabled}
                onChange={() => toggleField("inAppEnabled")}
                style={{ marginTop: "4px" }}
              />
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <Bell size={16} color="#B38738" />
                  <strong style={{ fontSize: "14px", color: "#1C1917" }}>In-App Notifications</strong>
                </div>
                <p style={{ margin: "4px 0 0", fontSize: "12px", color: "#70695E" }}>
                  Display bell alerts, toast banners, and activity lists when logged in.
                </p>
              </div>
            </label>

            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "12px",
                padding: "16px",
                border: "1px solid #E7DFD5",
                borderRadius: "8px",
                cursor: "pointer",
                background: prefs.emailEnabled ? "#FAF8F5" : "#FFFFFF",
              }}
            >
              <input
                type="checkbox"
                checked={prefs.emailEnabled}
                onChange={() => toggleField("emailEnabled")}
                style={{ marginTop: "4px" }}
              />
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <Mail size={16} color="#B38738" />
                  <strong style={{ fontSize: "14px", color: "#1C1917" }}>Email Dispatch</strong>
                </div>
                <p style={{ margin: "4px 0 0", fontSize: "12px", color: "#70695E" }}>
                  Receive privacy-safe transactional notifications to your registered email.
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Category Subscriptions */}
        <div style={{ marginBottom: "28px" }}>
          <h3 style={{ fontSize: "15px", color: "#722631", margin: "0 0 12px" }}>
            Event Categories
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {/* Orders */}
            <label
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "12px 16px",
                border: "1px solid #E7DFD5",
                borderRadius: "6px",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <Package size={16} color="#70695E" />
                <div>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: "#1C1917" }}>
                    Order Lifecycle &amp; Collection Passes
                  </div>
                  <div style={{ fontSize: "12px", color: "#70695E" }}>
                    Order confirmation, in-store readiness, and handover tokens.
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.orderUpdates}
                onChange={() => toggleField("orderUpdates")}
              />
            </label>

            {/* Payments */}
            <label
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "12px 16px",
                border: "1px solid #E7DFD5",
                borderRadius: "6px",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <CreditCard size={16} color="#70695E" />
                <div>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: "#1C1917" }}>
                    Payment Confirmations &amp; Receipts
                  </div>
                  <div style={{ fontSize: "12px", color: "#70695E" }}>
                    Advance payments, balance settlement, and refund advisories.
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.paymentUpdates}
                onChange={() => toggleField("paymentUpdates")}
              />
            </label>

            {/* Quotations */}
            <label
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "12px 16px",
                border: "1px solid #E7DFD5",
                borderRadius: "6px",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <FileText size={16} color="#70695E" />
                <div>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: "#1C1917" }}>
                    Showroom Quotations &amp; Revisions
                  </div>
                  <div style={{ fontSize: "12px", color: "#70695E" }}>
                    New price quotations, live rate expiry updates, and revised estimates.
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.quotationUpdates}
                onChange={() => toggleField("quotationUpdates")}
              />
            </label>

            {/* Custom requests */}
            <label
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "12px 16px",
                border: "1px solid #E7DFD5",
                borderRadius: "6px",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <Sparkles size={16} color="#70695E" />
                <div>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: "#1C1917" }}>
                    Custom Jewellery &amp; Design Studio
                  </div>
                  <div style={{ fontSize: "12px", color: "#70695E" }}>
                    Artisan responses to your bespoke designs and CAD drawings.
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.customRequestUpdates}
                onChange={() => toggleField("customRequestUpdates")}
              />
            </label>

            {/* Mandatory Security Alerts */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "12px 16px",
                border: "1px solid #E7DFD5",
                borderRadius: "6px",
                background: "#FAF8F5",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <ShieldCheck size={16} color="#722631" />
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ fontSize: "13px", fontWeight: 700, color: "#722631" }}>
                      Security Alerts &amp; Critical Notices
                    </span>
                    <span
                      style={{
                        background: "#E7DFD5",
                        color: "#722631",
                        fontSize: "10px",
                        fontWeight: 700,
                        padding: "2px 6px",
                        borderRadius: "4px",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "3px",
                      }}
                    >
                      <Lock size={10} /> MANDATORY
                    </span>
                  </div>
                  <div style={{ fontSize: "12px", color: "#70695E" }}>
                    Password changes, unauthorized login alerts, and terms updates. Cannot be disabled.
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={true}
                disabled={true}
                style={{ cursor: "not-allowed" }}
              />
            </div>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="submit"
            disabled={saving}
            className="button button--gold"
            style={{
              padding: "10px 24px",
              background: "#B38738",
              color: "#FFFFFF",
              border: "none",
              borderRadius: "6px",
              fontSize: "14px",
              fontWeight: 600,
              cursor: saving ? "not-allowed" : "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            <Save size={15} />
            {saving ? "Saving..." : "Save Preferences"}
          </button>
        </div>
      </form>
    </div>
  );
}
