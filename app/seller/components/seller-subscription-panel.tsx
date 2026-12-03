"use client";

import { useEffect, useState, useTransition } from "react";
import {
  CreditCard,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ArrowUpRight,
  RefreshCw,
  FileText,
  Layers,
  Users,
  Store,
  Boxes,
  Sparkles,
  XCircle,
  HelpCircle,
} from "lucide-react";
import {
  getShopSubscriptionWorkspaceAction,
  requestShopSubscriptionAction,
  cancelShopSubscriptionAction,
  submitManualSettlementAction,
  type ShopSubscriptionWorkspaceData,
} from "@/actions/subscriptions";
import type {
  SerializedSubscriptionPlan,
  SerializedSubscriptionInvoice,
  BillingInterval,
} from "@/lib/subscriptions/types";

interface SellerSubscriptionPanelProps {
  shopId: string;
  isOwner: boolean;
}

export function SellerSubscriptionPanel({
  shopId,
  isOwner,
}: SellerSubscriptionPanelProps) {
  const [data, setData] = useState<ShopSubscriptionWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Modal states
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [selectedInterval, setSelectedInterval] = useState<BillingInterval>("monthly");

  const [cancellationModalOpen, setCancellationModalOpen] = useState(false);
  const [cancellationReason, setCancellationReason] = useState("");
  const [cancelAtPeriodEnd, setCancelAtPeriodEnd] = useState(true);

  const [settlementModalOpen, setSettlementModalOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] =
    useState<SerializedSubscriptionInvoice | null>(null);
  const [manualRef, setManualRef] = useState("");
  const [manualNotes, setManualNotes] = useState("");

  const [isPending, startTransition] = useTransition();

  const loadWorkspace = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getShopSubscriptionWorkspaceAction(shopId);
      if (res.success) {
        setData(res.data);
      } else {
        setError(res.error.message || "Failed to load subscription details.");
      }
    } catch (err) {
      setError("An unexpected error occurred while loading subscription data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWorkspace();
  }, [shopId]);

  const handleSubscribe = () => {
    if (!selectedPlanId) return;
    setError(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const res = await requestShopSubscriptionAction({
        shopId,
        planId: selectedPlanId,
        billingInterval: selectedInterval,
        autoRenew: true,
      });

      if (res.success) {
        setUpgradeModalOpen(false);
        setSuccessMessage("Subscription updated successfully! Invoice generated.");
        await loadWorkspace();
      } else {
        setError(res.error.message || "Could not complete subscription request.");
      }
    });
  };

  const handleCancelSubscription = () => {
    if (!cancellationReason.trim()) {
      setError("Please specify a reason for cancellation.");
      return;
    }
    setError(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const res = await cancelShopSubscriptionAction({
        shopId,
        reason: cancellationReason,
        cancelAtPeriodEnd,
      });

      if (res.success) {
        setCancellationModalOpen(false);
        setCancellationReason("");
        setSuccessMessage(
          cancelAtPeriodEnd
            ? "Cancellation scheduled for the end of the current billing cycle."
            : "Subscription cancelled immediately."
        );
        await loadWorkspace();
      } else {
        setError(res.error.message || "Could not cancel subscription.");
      }
    });
  };

  const handleSubmitSettlement = () => {
    if (!selectedInvoice || !manualRef.trim()) {
      setError("Please provide a valid payment/UTR transaction reference.");
      return;
    }
    setError(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const res = await submitManualSettlementAction({
        shopId,
        invoiceId: selectedInvoice.id,
        amount: selectedInvoice.amount,
        settlementType: "manual_bank_transfer",
        manualReference: manualRef,
        manualNotes,
      });

      if (res.success) {
        setSettlementModalOpen(false);
        setSelectedInvoice(null);
        setManualRef("");
        setManualNotes("");
        setSuccessMessage(
          "Settlement proof submitted successfully! A platform administrator will verify the transaction."
        );
        await loadWorkspace();
      } else {
        setError(res.error.message || "Failed to submit settlement proof.");
      }
    });
  };

  if (loading) {
    return (
      <div style={{ padding: "40px", textAlign: "center", color: "#666" }}>
        <RefreshCw
          className="animate-spin"
          size={24}
          style={{ margin: "0 auto 12px", color: "#B38738" }}
        />
        <p>Loading showroom subscription and entitlement metrics...</p>
      </div>
    );
  }

  const sub = data?.subscription;
  const entitlements = data?.entitlements;
  const currentPlan = sub?.plan;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* HEADER & NOTICES */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "16px",
        }}
      >
        <div>
          <h2
            style={{
              fontSize: "22px",
              fontWeight: 700,
              fontFamily: "var(--font-serif, serif)",
              color: "#1A1A1A",
              margin: "0 0 6px",
            }}
          >
            Showroom Subscription &amp; Monetisation
          </h2>
          <p style={{ margin: 0, fontSize: "14px", color: "#666" }}>
            Manage your showroom plan, active listing quotas, staff limits, and
            billing records.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px" }}>
          <button
            type="button"
            className="button button--secondary button--sm"
            onClick={loadWorkspace}
            disabled={isPending}
            style={{ display: "flex", alignItems: "center", gap: "6px" }}
          >
            <RefreshCw size={14} className={isPending ? "animate-spin" : ""} />
            Refresh
          </button>
          {isOwner && (
            <button
              type="button"
              className="button button--primary button--sm"
              onClick={() => {
                if (data?.plans && data.plans.length > 0) {
                  setSelectedPlanId(currentPlan?.id || data.plans[0].id);
                  setSelectedInterval(sub?.billingInterval || "monthly");
                }
                setUpgradeModalOpen(true);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                background: "#722631",
                color: "#FFFFFF",
              }}
            >
              <Sparkles size={14} color="#B38738" />
              {sub ? "Change / Upgrade Plan" : "Choose Subscription Plan"}
            </button>
          )}
        </div>
      </div>

      {/* FEEDBACK MESSAGES */}
      {error && (
        <div
          style={{
            padding: "12px 16px",
            background: "#FEF2F2",
            border: "1px solid #FCA5A5",
            borderRadius: "6px",
            color: "#991B1B",
            fontSize: "14px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div
          style={{
            padding: "12px 16px",
            background: "#ECFDF5",
            border: "1px solid #6EE7B7",
            borderRadius: "6px",
            color: "#065F46",
            fontSize: "14px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <CheckCircle2 size={16} />
          <span>{successMessage}</span>
        </div>
      )}

      {/* STATUS BANNER FOR GRACE PERIOD OR SUSPENSION */}
      {sub?.status === "grace_period" && (
        <div
          style={{
            padding: "16px",
            background: "#FFFBEB",
            border: "1px solid #FCD34D",
            borderRadius: "8px",
            color: "#92400E",
            display: "flex",
            gap: "12px",
            alignItems: "center",
          }}
        >
          <Clock size={20} color="#D97706" />
          <div style={{ flex: 1 }}>
            <strong style={{ display: "block", fontSize: "14px" }}>
              Grace Period Active
            </strong>
            <span style={{ fontSize: "13px" }}>
              Your subscription renewal is past due. A 7-day operational grace period
              is active until{" "}
              {sub.gracePeriodEndsAt
                ? new Date(sub.gracePeriodEndsAt).toLocaleDateString()
                : "the configured cutoff"}
              . Please settle outstanding invoices to avoid catalogue suspension.
            </span>
          </div>
        </div>
      )}

      {sub?.status === "suspended" && (
        <div
          style={{
            padding: "16px",
            background: "#FEF2F2",
            border: "1px solid #F87171",
            borderRadius: "8px",
            color: "#991B1B",
            display: "flex",
            gap: "12px",
            alignItems: "center",
          }}
        >
          <ShieldAlert size={20} color="#DC2626" />
          <div style={{ flex: 1 }}>
            <strong style={{ display: "block", fontSize: "14px" }}>
              Showroom Selling Capability Suspended
            </strong>
            <span style={{ fontSize: "13px" }}>
              Your grace period has expired without confirmed settlement. New product
              creations and public product purchases are paused. Your existing showroom
              catalogue data is safely preserved. Settle your pending invoice to restore
              active operations immediately.
            </span>
          </div>
        </div>
      )}

      {/* PLAN & USAGE OVERVIEW */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "20px",
        }}
      >
        {/* CURRENT PLAN CARD */}
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: "8px",
            padding: "20px",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span
              style={{
                fontSize: "12px",
                fontWeight: 600,
                color: "#B38738",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
              }}
            >
              Current Showroom Plan
            </span>
            <span
              style={{
                padding: "3px 10px",
                borderRadius: "12px",
                fontSize: "12px",
                fontWeight: 600,
                textTransform: "capitalize",
                background:
                  sub?.status === "active"
                    ? "#DCFCE7"
                    : sub?.status === "grace_period"
                    ? "#FEF3C7"
                    : sub?.status === "suspended"
                    ? "#FEE2E2"
                    : "#F3F4F6",
                color:
                  sub?.status === "active"
                    ? "#166534"
                    : sub?.status === "grace_period"
                    ? "#92400E"
                    : sub?.status === "suspended"
                    ? "#991B1B"
                    : "#4B5563",
              }}
            >
              {sub?.status || "Unsubscribed"}
            </span>
          </div>

          <div>
            <h3
              style={{
                fontSize: "20px",
                fontWeight: 700,
                fontFamily: "var(--font-serif, serif)",
                color: "#1A1A1A",
                margin: "0 0 4px",
              }}
            >
              {currentPlan?.name || "No Active Plan"}
            </h3>
            <p style={{ margin: 0, fontSize: "13px", color: "#666" }}>
              {currentPlan?.description ||
                "Choose a subscription plan to unlock full marketplace capabilities."}
            </p>
          </div>

          {currentPlan && (
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: "6px",
                padding: "12px",
                background: "#FAF8F5",
                borderRadius: "6px",
                border: "1px solid #EADBCC",
              }}
            >
              <span
                style={{ fontSize: "24px", fontWeight: 700, color: "#722631" }}
              >
                ₹{currentPlan.price.toLocaleString("en-IN")}
              </span>
              <span style={{ fontSize: "12px", color: "#666" }}>
                / {sub?.billingInterval || "monthly"}
              </span>
              {currentPlan.introductoryPrice && (
                <span
                  style={{
                    marginLeft: "auto",
                    fontSize: "11px",
                    color: "#B38738",
                    fontWeight: 600,
                  }}
                >
                  ₹{currentPlan.introductoryPrice} pilot rate applied
                </span>
              )}
            </div>
          )}

          {sub && (
            <div
              style={{
                fontSize: "12px",
                color: "#666",
                display: "flex",
                flexDirection: "column",
                gap: "6px",
                borderTop: "1px solid #F3F4F6",
                paddingTop: "12px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Current Period Start:</span>
                <strong>
                  {new Date(sub.currentPeriodStart).toLocaleDateString()}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Next Renewal Date:</span>
                <strong>
                  {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                </strong>
              </div>
              {sub.cancelAtPeriodEnd && (
                <div style={{ color: "#B91C1C", marginTop: "4px" }}>
                  Cancellation requested (active until{" "}
                  {new Date(sub.currentPeriodEnd).toLocaleDateString()})
                </div>
              )}
            </div>
          )}

          {isOwner && sub && sub.status !== "cancelled" && (
            <div style={{ marginTop: "auto", paddingTop: "8px" }}>
              <button
                type="button"
                className="button button--light button--sm"
                onClick={() => setCancellationModalOpen(true)}
                style={{ color: "#991B1B", width: "100%", justifyContent: "center" }}
              >
                Request Cancellation
              </button>
            </div>
          )}
        </div>

        {/* ENTITLEMENT METRICS & USAGE */}
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: "8px",
            padding: "20px",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span
              style={{
                fontSize: "12px",
                fontWeight: 600,
                color: "#B38738",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
              }}
            >
              Entitlements &amp; Usage
            </span>
            <span style={{ fontSize: "11px", color: "#666" }}>
              Server-enforced limits
            </span>
          </div>

          {entitlements ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {/* Product Listings Quota */}
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "13px",
                    marginBottom: "4px",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <Boxes size={14} color="#722631" /> Active Listings
                  </span>
                  <span>
                    <strong>{entitlements.usage.activeListings}</strong> /{" "}
                    {entitlements.entitlements.maxActiveListings}
                  </span>
                </div>
                <div
                  style={{
                    height: "8px",
                    background: "#F3F4F6",
                    borderRadius: "4px",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${Math.min(
                        100,
                        (entitlements.usage.activeListings /
                          Math.max(1, entitlements.entitlements.maxActiveListings)) *
                          100
                      )}%`,
                      background:
                        entitlements.usage.activeListings >=
                        entitlements.entitlements.maxActiveListings
                          ? "#EF4444"
                          : "#B38738",
                      borderRadius: "4px",
                    }}
                  />
                </div>
              </div>

              {/* Staff Accounts Quota */}
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "13px",
                    marginBottom: "4px",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <Users size={14} color="#722631" /> Staff Accounts
                  </span>
                  <span>
                    <strong>{entitlements.usage.staffAccounts}</strong> /{" "}
                    {entitlements.entitlements.maxStaffAccounts}
                  </span>
                </div>
                <div
                  style={{
                    height: "8px",
                    background: "#F3F4F6",
                    borderRadius: "4px",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${Math.min(
                        100,
                        (entitlements.usage.staffAccounts /
                          Math.max(1, entitlements.entitlements.maxStaffAccounts)) *
                          100
                      )}%`,
                      background:
                        entitlements.usage.staffAccounts >=
                        entitlements.entitlements.maxStaffAccounts
                          ? "#EF4444"
                          : "#722631",
                      borderRadius: "4px",
                    }}
                  />
                </div>
              </div>

              {/* Showroom Branches Quota */}
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "13px",
                    marginBottom: "4px",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <Store size={14} color="#722631" /> Registered Branches
                  </span>
                  <span>
                    <strong>{entitlements.usage.branches}</strong> /{" "}
                    {entitlements.entitlements.maxBranches}
                  </span>
                </div>
                <div
                  style={{
                    height: "8px",
                    background: "#F3F4F6",
                    borderRadius: "4px",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${Math.min(
                        100,
                        (entitlements.usage.branches /
                          Math.max(1, entitlements.entitlements.maxBranches)) *
                          100
                      )}%`,
                      background: "#10B981",
                      borderRadius: "4px",
                    }}
                  />
                </div>
              </div>

              {/* Plan Feature Badges */}
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "6px",
                  marginTop: "6px",
                  borderTop: "1px solid #F3F4F6",
                  paddingTop: "12px",
                }}
              >
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: "12px",
                    fontSize: "11px",
                    fontWeight: 500,
                    background: entitlements.entitlements.allowBulkImport
                      ? "#EFF6FF"
                      : "#F3F4F6",
                    color: entitlements.entitlements.allowBulkImport
                      ? "#1D4ED8"
                      : "#9CA3AF",
                  }}
                >
                  Bulk Import:{" "}
                  {entitlements.entitlements.allowBulkImport ? "Enabled" : "Locked"}
                </span>
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: "12px",
                    fontSize: "11px",
                    fontWeight: 500,
                    background: entitlements.entitlements.allowAdvancedAnalytics
                      ? "#EFF6FF"
                      : "#F3F4F6",
                    color: entitlements.entitlements.allowAdvancedAnalytics
                      ? "#1D4ED8"
                      : "#9CA3AF",
                  }}
                >
                  Analytics:{" "}
                  {entitlements.entitlements.allowAdvancedAnalytics
                    ? "Enabled"
                    : "Locked"}
                </span>
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: "12px",
                    fontSize: "11px",
                    fontWeight: 500,
                    background: entitlements.entitlements.allowCustomStorefront
                      ? "#EFF6FF"
                      : "#F3F4F6",
                    color: entitlements.entitlements.allowCustomStorefront
                      ? "#1D4ED8"
                      : "#9CA3AF",
                  }}
                >
                  Custom Storefront:{" "}
                  {entitlements.entitlements.allowCustomStorefront
                    ? "Enabled"
                    : "Locked"}
                </span>
              </div>
            </div>
          ) : (
            <p style={{ fontSize: "13px", color: "#666" }}>
              No active entitlements resolved.
            </p>
          )}
        </div>
      </div>

      {/* BILLING INVOICES & SETTLEMENTS */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #E5E7EB",
          borderRadius: "8px",
          padding: "20px",
        }}
      >
        <h3
          style={{
            fontSize: "16px",
            fontWeight: 700,
            color: "#1A1A1A",
            margin: "0 0 16px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <FileText size={16} color="#B38738" />
          Subscription Invoices &amp; Offline Settlements
        </h3>

        {data?.invoices && data.invoices.length > 0 ? (
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: "13px",
                textAlign: "left",
              }}
            >
              <thead>
                <tr
                  style={{
                    borderBottom: "1px solid #E5E7EB",
                    color: "#6B7280",
                    fontWeight: 600,
                  }}
                >
                  <th style={{ padding: "8px 12px" }}>Invoice #</th>
                  <th style={{ padding: "8px 12px" }}>Period</th>
                  <th style={{ padding: "8px 12px" }}>Amount</th>
                  <th style={{ padding: "8px 12px" }}>Due Date</th>
                  <th style={{ padding: "8px 12px" }}>Status</th>
                  <th style={{ padding: "8px 12px", textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.invoices.map((inv) => (
                  <tr
                    key={inv.id}
                    style={{
                      borderBottom: "1px solid #F3F4F6",
                    }}
                  >
                    <td style={{ padding: "10px 12px", fontWeight: 600 }}>
                      {inv.invoiceNumber}
                    </td>
                    <td style={{ padding: "10px 12px", color: "#666" }}>
                      {new Date(inv.periodStart).toLocaleDateString()} –{" "}
                      {new Date(inv.periodEnd).toLocaleDateString()}
                    </td>
                    <td style={{ padding: "10px 12px", fontWeight: 600 }}>
                      ₹{inv.amount.toLocaleString("en-IN")}
                    </td>
                    <td style={{ padding: "10px 12px", color: "#666" }}>
                      {new Date(inv.dueDate).toLocaleDateString()}
                    </td>
                    <td style={{ padding: "10px 12px" }}>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "12px",
                          fontSize: "11px",
                          fontWeight: 600,
                          textTransform: "capitalize",
                          background:
                            inv.status === "paid" ? "#DCFCE7" : "#FEF3C7",
                          color: inv.status === "paid" ? "#166534" : "#92400E",
                        }}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td style={{ padding: "10px 12px", textAlign: "right" }}>
                      {inv.status !== "paid" && isOwner && (
                        <button
                          type="button"
                          className="button button--secondary button--sm"
                          onClick={() => {
                            setSelectedInvoice(inv);
                            setSettlementModalOpen(true);
                          }}
                        >
                          Submit Proof
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: "13px", color: "#666" }}>
            No subscription invoices recorded yet.
          </p>
        )}
      </div>

      {/* RECENT SUBSCRIPTION HISTORY */}
      {data?.history && data.history.length > 0 && (
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: "8px",
            padding: "20px",
          }}
        >
          <h3
            style={{
              fontSize: "16px",
              fontWeight: 700,
              color: "#1A1A1A",
              margin: "0 0 16px",
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            <Clock size={16} color="#B38738" />
            Subscription Audit History
          </h3>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {data.history.slice(0, 5).map((h) => (
              <div
                key={h.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "12px",
                  padding: "8px 12px",
                  background: "#FAF8F5",
                  borderRadius: "6px",
                }}
              >
                <div>
                  <strong>
                    {h.fromStatus ? `${h.fromStatus} → ` : ""}
                    {h.toStatus}
                  </strong>
                  <span style={{ color: "#666", marginLeft: "8px" }}>
                    {h.reason}
                  </span>
                </div>
                <span style={{ color: "#9CA3AF" }}>
                  {new Date(h.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* UPGRADE / PLAN CHANGE MODAL */}
      {upgradeModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "16px",
          }}
        >
          <div
            style={{
              background: "#FFFFFF",
              borderRadius: "12px",
              maxWidth: "600px",
              width: "100%",
              padding: "24px",
              display: "flex",
              flexDirection: "column",
              gap: "20px",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <h3
                style={{
                  fontSize: "18px",
                  fontWeight: 700,
                  fontFamily: "var(--font-serif, serif)",
                  margin: 0,
                }}
              >
                Select Showroom Subscription Plan
              </h3>
              <button
                type="button"
                onClick={() => setUpgradeModalOpen(false)}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  color: "#9CA3AF",
                }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {data?.plans.map((p) => {
                const isSelected = selectedPlanId === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => setSelectedPlanId(p.id)}
                    style={{
                      border: isSelected
                        ? "2px solid #722631"
                        : "1px solid #E5E7EB",
                      background: isSelected ? "#FAF8F5" : "#FFFFFF",
                      borderRadius: "8px",
                      padding: "14px",
                      cursor: "pointer",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: "15px",
                          fontWeight: 700,
                          color: "#1A1A1A",
                        }}
                      >
                        {p.name}
                      </div>
                      <div style={{ fontSize: "12px", color: "#666" }}>
                        {p.entitlements.maxActiveListings} listings •{" "}
                        {p.entitlements.maxStaffAccounts} staff •{" "}
                        {p.entitlements.maxBranches} branches
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div
                        style={{
                          fontSize: "16px",
                          fontWeight: 700,
                          color: "#722631",
                        }}
                      >
                        ₹{p.price.toLocaleString("en-IN")}
                      </div>
                      <div style={{ fontSize: "11px", color: "#666" }}>
                        / {p.billingInterval}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "10px",
                borderTop: "1px solid #F3F4F6",
                paddingTop: "16px",
              }}
            >
              <button
                type="button"
                className="button button--light button--sm"
                onClick={() => setUpgradeModalOpen(false)}
                disabled={isPending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button--primary button--sm"
                onClick={handleSubscribe}
                disabled={isPending || !selectedPlanId}
                style={{ background: "#722631", color: "#FFFFFF" }}
              >
                {isPending ? "Confirming..." : "Confirm Subscription"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL SETTLEMENT PROOF MODAL */}
      {settlementModalOpen && selectedInvoice && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "16px",
          }}
        >
          <div
            style={{
              background: "#FFFFFF",
              borderRadius: "12px",
              maxWidth: "500px",
              width: "100%",
              padding: "24px",
              display: "flex",
              flexDirection: "column",
              gap: "16px",
            }}
          >
            <h3
              style={{
                fontSize: "18px",
                fontWeight: 700,
                fontFamily: "var(--font-serif, serif)",
                margin: 0,
              }}
            >
              Submit Bank Transfer / Settlement Proof
            </h3>

            <p style={{ margin: 0, fontSize: "13px", color: "#666" }}>
              Settlement for invoice <strong>{selectedInvoice.invoiceNumber}</strong> (
              ₹{selectedInvoice.amount.toLocaleString("en-IN")}).
            </p>

            <div>
              <label
                style={{
                  display: "block",
                  fontSize: "12px",
                  fontWeight: 600,
                  marginBottom: "4px",
                }}
              >
                Transaction / UTR Reference Number *
              </label>
              <input
                type="text"
                className="input"
                placeholder="e.g. UTR123456789 or BANK-TXN-987"
                value={manualRef}
                onChange={(e) => setManualRef(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div>
              <label
                style={{
                  display: "block",
                  fontSize: "12px",
                  fontWeight: 600,
                  marginBottom: "4px",
                }}
              >
                Additional Settlement Notes (Optional)
              </label>
              <textarea
                className="input"
                placeholder="Bank name, remitter account name, or branch details"
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
                rows={3}
                style={{ width: "100%" }}
              />
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "10px",
                borderTop: "1px solid #F3F4F6",
                paddingTop: "12px",
              }}
            >
              <button
                type="button"
                className="button button--light button--sm"
                onClick={() => setSettlementModalOpen(false)}
                disabled={isPending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button--primary button--sm"
                onClick={handleSubmitSettlement}
                disabled={isPending || !manualRef.trim()}
                style={{ background: "#722631", color: "#FFFFFF" }}
              >
                {isPending ? "Submitting..." : "Submit Proof for Review"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CANCELLATION MODAL */}
      {cancellationModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "16px",
          }}
        >
          <div
            style={{
              background: "#FFFFFF",
              borderRadius: "12px",
              maxWidth: "500px",
              width: "100%",
              padding: "24px",
              display: "flex",
              flexDirection: "column",
              gap: "16px",
            }}
          >
            <h3
              style={{
                fontSize: "18px",
                fontWeight: 700,
                color: "#991B1B",
                margin: 0,
              }}
            >
              Request Subscription Cancellation
            </h3>

            <p style={{ margin: 0, fontSize: "13px", color: "#666" }}>
              Please note that your showroom data and existing orders will be safely
              preserved. New jewellery listings will be locked upon cancellation.
            </p>

            <div>
              <label
                style={{
                  display: "block",
                  fontSize: "12px",
                  fontWeight: 600,
                  marginBottom: "4px",
                }}
              >
                Reason for Cancellation *
              </label>
              <textarea
                className="input"
                placeholder="Please share feedback to help us improve AURIVON"
                value={cancellationReason}
                onChange={(e) => setCancellationReason(e.target.value)}
                rows={3}
                style={{ width: "100%" }}
              />
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={cancelAtPeriodEnd}
                onChange={(e) => setCancelAtPeriodEnd(e.target.checked)}
              />
              Cancel at end of current billing period (Recommended)
            </label>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "10px",
                borderTop: "1px solid #F3F4F6",
                paddingTop: "12px",
              }}
            >
              <button
                type="button"
                className="button button--light button--sm"
                onClick={() => setCancellationModalOpen(false)}
                disabled={isPending}
              >
                Keep Subscription
              </button>
              <button
                type="button"
                className="button button--danger button--sm"
                onClick={handleCancelSubscription}
                disabled={isPending || !cancellationReason.trim()}
              >
                {isPending ? "Cancelling..." : "Confirm Cancellation"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

