"use client";

import { useEffect, useState, useTransition } from "react";
import {
  CreditCard,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  RefreshCw,
  Plus,
  Layers,
  FileCheck,
  Sliders,
  XCircle,
  HelpCircle,
  Play,
  Edit2,
} from "lucide-react";
import {
  getAdminSubscriptionWorkspaceAction,
  createSubscriptionPlanAction,
  updateSubscriptionPlanAction,
  reviewManualSettlementAction,
  applyAdminAdjustmentAction,
  adminOverrideSubscriptionStatusAction,
  triggerSubscriptionRenewalJobAction,
  type AdminSubscriptionWorkspaceData,
} from "@/actions/subscriptions";
import type {
  SerializedSubscriptionPlan,
  SerializedShopSubscription,
  SubscriptionStatus,
  AdjustmentType,
  BillingInterval,
} from "@/lib/subscriptions/types";

export function AdminSubscriptionsPanel() {
  const [data, setData] = useState<AdminSubscriptionWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<
    "plans" | "subscriptions" | "settlements" | "adjustments"
  >("plans");

  // Plan creation modal
  const [createPlanModalOpen, setCreatePlanModalOpen] = useState(false);
  const [newPlanCode, setNewPlanCode] = useState("");
  const [newPlanName, setNewPlanName] = useState("");
  const [newPlanDesc, setNewPlanDesc] = useState("");
  const [newPlanPrice, setNewPlanPrice] = useState("1500");
  const [newPlanInterval, setNewPlanInterval] = useState<BillingInterval>("monthly");
  const [newPlanListings, setNewPlanListings] = useState("50");
  const [newPlanStaff, setNewPlanStaff] = useState("3");
  const [newPlanBranches, setNewPlanBranches] = useState("1");
  const [newPlanBulkImport, setNewPlanBulkImport] = useState(false);

  // Status override modal
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [selectedSubForOverride, setSelectedSubForOverride] =
    useState<SerializedShopSubscription | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<SubscriptionStatus>("active");
  const [overrideReason, setOverrideReason] = useState("");

  // Settlement review modal
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [selectedPaymentForReview, setSelectedPaymentForReview] = useState<any>(null);
  const [reviewDecision, setReviewDecision] = useState<"confirm" | "reject">("confirm");
  const [reviewNotes, setReviewNotes] = useState("");

  // Adjustment modal
  const [adjustmentModalOpen, setAdjustmentModalOpen] = useState(false);
  const [adjShopId, setAdjShopId] = useState("");
  const [adjSubId, setAdjSubId] = useState("");
  const [adjType, setAdjType] = useState<AdjustmentType>("grace_extension");
  const [adjReason, setAdjReason] = useState("");
  const [adjDays, setAdjDays] = useState("7");

  const [isPending, startTransition] = useTransition();

  const loadWorkspace = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAdminSubscriptionWorkspaceAction();
      if (res.success) {
        setData(res.data);
      } else {
        setError(res.error.message || "Failed to load admin subscription workspace.");
      }
    } catch {
      setError("An unexpected error occurred while loading admin subscriptions.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWorkspace();
  }, []);

  const handleCreatePlan = () => {
    setError(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const res = await createSubscriptionPlanAction({
        code: newPlanCode.trim().toLowerCase(),
        name: newPlanName.trim(),
        description: newPlanDesc.trim() || undefined,
        billingInterval: newPlanInterval,
        price: Number(newPlanPrice) || 0,
        trialPeriodDays: 0,
        gracePeriodDays: 7,
        status: "active",
        isPublic: true,
        entitlements: {
          maxActiveListings: Number(newPlanListings) || 50,
          maxStaffAccounts: Number(newPlanStaff) || 3,
          maxBranches: Number(newPlanBranches) || 1,
          allowBulkImport: newPlanBulkImport,
          allowAdvancedAnalytics: false,
          allowCustomStorefront: false,
          allowFeaturedPromotions: false,
        },
      });

      if (res.success) {
        setCreatePlanModalOpen(false);
        setNewPlanCode("");
        setNewPlanName("");
        setNewPlanDesc("");
        setSuccessMessage("New subscription plan created successfully.");
        await loadWorkspace();
      } else {
        setError(res.error.message || "Failed to create subscription plan.");
      }
    });
  };

  const handleOverrideStatus = () => {
    if (!selectedSubForOverride || !overrideReason.trim()) {
      setError("Reason is required for administrative status override.");
      return;
    }
    setError(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const res = await adminOverrideSubscriptionStatusAction({
        shopId: selectedSubForOverride.shopId,
        subscriptionId: selectedSubForOverride.id,
        targetStatus: overrideStatus,
        reason: overrideReason,
      });

      if (res.success) {
        setOverrideModalOpen(false);
        setSelectedSubForOverride(null);
        setOverrideReason("");
        setSuccessMessage(`Subscription status updated to ${overrideStatus}.`);
        await loadWorkspace();
      } else {
        setError(res.error.message || "Failed to override subscription status.");
      }
    });
  };

  const handleReviewSettlement = () => {
    if (!selectedPaymentForReview) return;
    setError(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const res = await reviewManualSettlementAction({
        paymentId: selectedPaymentForReview.id,
        decision: reviewDecision,
        notes: reviewNotes,
      });

      if (res.success) {
        setReviewModalOpen(false);
        setSelectedPaymentForReview(null);
        setReviewNotes("");
        setSuccessMessage(
          reviewDecision === "confirm"
            ? "Settlement confirmed! Subscription activated."
            : "Settlement rejected."
        );
        await loadWorkspace();
      } else {
        setError(res.error.message || "Failed to review settlement.");
      }
    });
  };

  const handleApplyAdjustment = () => {
    if (!adjShopId || !adjSubId || !adjReason.trim()) {
      setError("Shop ID, Subscription ID, and reason are required.");
      return;
    }
    setError(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const res = await applyAdminAdjustmentAction({
        shopId: adjShopId,
        subscriptionId: adjSubId,
        adjustmentType: adjType,
        reason: adjReason,
        details: {
          additionalDays: Number(adjDays) || 7,
        },
      });

      if (res.success) {
        setAdjustmentModalOpen(false);
        setAdjReason("");
        setSuccessMessage("Administrative adjustment applied successfully.");
        await loadWorkspace();
      } else {
        setError(res.error.message || "Failed to apply adjustment.");
      }
    });
  };

  const handleTriggerRenewalWorker = () => {
    setError(null);
    setSuccessMessage(null);
    startTransition(async () => {
      const res = await triggerSubscriptionRenewalJobAction();
      if (res.success) {
        setSuccessMessage(
          `Renewal worker finished: ${res.data.processedCount} processed, ${res.data.gracePeriodCount} entered grace, ${res.data.suspendedCount} suspended.`
        );
        await loadWorkspace();
      } else {
        setError(res.error.message || "Failed to run renewal worker.");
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
        <p>Loading subscription governance portal...</p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* HEADER & ACTIONS */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div>
          <h2
            style={{
              fontSize: "20px",
              fontWeight: 700,
              fontFamily: "var(--font-serif, serif)",
              color: "#1A1A1A",
              margin: 0,
            }}
          >
            Subscription &amp; Monetisation Governance
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#666" }}>
            Oversee jeweller plans, entitlements, offline settlements, and
            administrative lifecycle policies.
          </p>
        </div>

        <div style={{ display: "flex", gap: "8px" }}>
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
          <button
            type="button"
            className="button button--secondary button--sm"
            onClick={handleTriggerRenewalWorker}
            disabled={isPending}
            title="Execute daily renewal & grace period checks"
            style={{ display: "flex", alignItems: "center", gap: "6px" }}
          >
            <Play size={14} color="#B38738" />
            Run Renewal Worker
          </button>
          <button
            type="button"
            className="button button--primary button--sm"
            onClick={() => setCreatePlanModalOpen(true)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              background: "#722631",
              color: "#FFFFFF",
            }}
          >
            <Plus size={14} />
            Create Plan
          </button>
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

      {/* SUB-NAVIGATION TABS */}
      <div
        style={{
          display: "flex",
          borderBottom: "1px solid #E5E7EB",
          gap: "8px",
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab("plans")}
          style={{
            padding: "10px 16px",
            fontSize: "13px",
            fontWeight: 600,
            background: "none",
            border: "none",
            borderBottom:
              activeTab === "plans" ? "2px solid #722631" : "2px solid transparent",
            color: activeTab === "plans" ? "#722631" : "#6B7280",
            cursor: "pointer",
          }}
        >
          Subscription Plans ({data?.plans.length || 0})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("subscriptions")}
          style={{
            padding: "10px 16px",
            fontSize: "13px",
            fontWeight: 600,
            background: "none",
            border: "none",
            borderBottom:
              activeTab === "subscriptions"
                ? "2px solid #722631"
                : "2px solid transparent",
            color: activeTab === "subscriptions" ? "#722631" : "#6B7280",
            cursor: "pointer",
          }}
        >
          Showroom Subscriptions ({data?.subscriptions.length || 0})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("settlements")}
          style={{
            padding: "10px 16px",
            fontSize: "13px",
            fontWeight: 600,
            background: "none",
            border: "none",
            borderBottom:
              activeTab === "settlements"
                ? "2px solid #722631"
                : "2px solid transparent",
            color: activeTab === "settlements" ? "#722631" : "#6B7280",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "6px",
          }}
        >
          Pending Settlements ({data?.pendingSettlements.length || 0})
          {(data?.pendingSettlements.length || 0) > 0 && (
            <span
              style={{
                background: "#DC2626",
                color: "#FFFFFF",
                fontSize: "10px",
                padding: "1px 6px",
                borderRadius: "10px",
                fontWeight: 700,
              }}
            >
              {data?.pendingSettlements.length}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: SUBSCRIPTION PLANS */}
      {activeTab === "plans" && (
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: "8px",
            overflow: "hidden",
          }}
        >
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
                    background: "#FAF8F5",
                    borderBottom: "1px solid #E5E7EB",
                    color: "#6B7280",
                    fontWeight: 600,
                  }}
                >
                  <th style={{ padding: "10px 14px" }}>Plan Name &amp; Code</th>
                  <th style={{ padding: "10px 14px" }}>Interval</th>
                  <th style={{ padding: "10px 14px" }}>Standard Price</th>
                  <th style={{ padding: "10px 14px" }}>Intro Price</th>
                  <th style={{ padding: "10px 14px" }}>Entitlements</th>
                  <th style={{ padding: "10px 14px" }}>Status</th>
                  <th style={{ padding: "10px 14px" }}>Public</th>
                </tr>
              </thead>
              <tbody>
                {data?.plans.map((p) => (
                  <tr key={p.id} style={{ borderBottom: "1px solid #F3F4F6" }}>
                    <td style={{ padding: "12px 14px" }}>
                      <strong style={{ display: "block", color: "#1A1A1A" }}>
                        {p.name}
                      </strong>
                      <code style={{ fontSize: "11px", color: "#666" }}>
                        {p.code}
                      </code>
                    </td>
                    <td style={{ padding: "12px 14px", textTransform: "capitalize" }}>
                      {p.billingInterval}
                    </td>
                    <td style={{ padding: "12px 14px", fontWeight: 600 }}>
                      ₹{p.price.toLocaleString("en-IN")}
                    </td>
                    <td style={{ padding: "12px 14px", color: "#666" }}>
                      {p.introductoryPrice
                        ? `₹${p.introductoryPrice.toLocaleString("en-IN")}`
                        : "—"}
                    </td>
                    <td style={{ padding: "12px 14px", fontSize: "12px", color: "#4B5563" }}>
                      {p.entitlements.maxActiveListings} listings •{" "}
                      {p.entitlements.maxStaffAccounts} staff •{" "}
                      {p.entitlements.maxBranches} branches
                    </td>
                    <td style={{ padding: "12px 14px" }}>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "12px",
                          fontSize: "11px",
                          fontWeight: 600,
                          textTransform: "capitalize",
                          background:
                            p.status === "active" ? "#DCFCE7" : "#F3F4F6",
                          color: p.status === "active" ? "#166534" : "#6B7280",
                        }}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td style={{ padding: "12px 14px" }}>
                      {p.isPublic ? "Yes" : "No"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: SHOWROOM SUBSCRIPTIONS */}
      {activeTab === "subscriptions" && (
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: "8px",
            overflow: "hidden",
          }}
        >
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
                    background: "#FAF8F5",
                    borderBottom: "1px solid #E5E7EB",
                    color: "#6B7280",
                    fontWeight: 600,
                  }}
                >
                  <th style={{ padding: "10px 14px" }}>Shop ID</th>
                  <th style={{ padding: "10px 14px" }}>Plan</th>
                  <th style={{ padding: "10px 14px" }}>Status</th>
                  <th style={{ padding: "10px 14px" }}>Period Start</th>
                  <th style={{ padding: "10px 14px" }}>Period End</th>
                  <th style={{ padding: "10px 14px", textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {data?.subscriptions.map((s) => (
                  <tr key={s.id} style={{ borderBottom: "1px solid #F3F4F6" }}>
                    <td style={{ padding: "12px 14px" }}>
                      <code style={{ fontSize: "11px" }}>{s.shopId.slice(0, 13)}...</code>
                    </td>
                    <td style={{ padding: "12px 14px", fontWeight: 600 }}>
                      {s.plan?.name || s.planId}
                    </td>
                    <td style={{ padding: "12px 14px" }}>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "12px",
                          fontSize: "11px",
                          fontWeight: 600,
                          textTransform: "capitalize",
                          background:
                            s.status === "active"
                              ? "#DCFCE7"
                              : s.status === "grace_period"
                              ? "#FEF3C7"
                              : s.status === "suspended"
                              ? "#FEE2E2"
                              : "#F3F4F6",
                          color:
                            s.status === "active"
                              ? "#166534"
                              : s.status === "grace_period"
                              ? "#92400E"
                              : s.status === "suspended"
                              ? "#991B1B"
                              : "#4B5563",
                        }}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td style={{ padding: "12px 14px", color: "#666" }}>
                      {new Date(s.currentPeriodStart).toLocaleDateString()}
                    </td>
                    <td style={{ padding: "12px 14px", color: "#666" }}>
                      {new Date(s.currentPeriodEnd).toLocaleDateString()}
                    </td>
                    <td style={{ padding: "12px 14px", textAlign: "right" }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "flex-end",
                          gap: "6px",
                        }}
                      >
                        <button
                          type="button"
                          className="button button--secondary button--sm"
                          onClick={() => {
                            setSelectedSubForOverride(s);
                            setOverrideStatus(s.status);
                            setOverrideModalOpen(true);
                          }}
                        >
                          Status Override
                        </button>
                        <button
                          type="button"
                          className="button button--light button--sm"
                          onClick={() => {
                            setAdjShopId(s.shopId);
                            setAdjSubId(s.id);
                            setAdjustmentModalOpen(true);
                          }}
                        >
                          Adjustment
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: PENDING SETTLEMENTS */}
      {activeTab === "settlements" && (
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: "8px",
            overflow: "hidden",
          }}
        >
          {data?.pendingSettlements && data.pendingSettlements.length > 0 ? (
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
                      background: "#FAF8F5",
                      borderBottom: "1px solid #E5E7EB",
                      color: "#6B7280",
                      fontWeight: 600,
                    }}
                  >
                    <th style={{ padding: "10px 14px" }}>Showroom</th>
                    <th style={{ padding: "10px 14px" }}>Amount</th>
                    <th style={{ padding: "10px 14px" }}>Reference / UTR</th>
                    <th style={{ padding: "10px 14px" }}>Notes</th>
                    <th style={{ padding: "10px 14px" }}>Submitted At</th>
                    <th style={{ padding: "10px 14px", textAlign: "right" }}>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {data.pendingSettlements.map((p) => (
                    <tr key={p.id} style={{ borderBottom: "1px solid #F3F4F6" }}>
                      <td style={{ padding: "12px 14px", fontWeight: 600 }}>
                        {p.shopName || p.shopId.slice(0, 8)}
                      </td>
                      <td style={{ padding: "12px 14px", fontWeight: 600 }}>
                        ₹{p.amount.toLocaleString("en-IN")}
                      </td>
                      <td style={{ padding: "12px 14px" }}>
                        <code
                          style={{
                            background: "#FAF8F5",
                            padding: "2px 6px",
                            borderRadius: "4px",
                          }}
                        >
                          {p.manualReference || p.paymentReference}
                        </code>
                      </td>
                      <td style={{ padding: "12px 14px", color: "#666" }}>
                        {p.manualNotes || "—"}
                      </td>
                      <td style={{ padding: "12px 14px", color: "#666" }}>
                        {new Date(p.createdAt).toLocaleString()}
                      </td>
                      <td style={{ padding: "12px 14px", textAlign: "right" }}>
                        <button
                          type="button"
                          className="button button--secondary button--sm"
                          onClick={() => {
                            setSelectedPaymentForReview(p);
                            setReviewDecision("confirm");
                            setReviewModalOpen(true);
                          }}
                        >
                          Verify Settlement
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ padding: "30px", textAlign: "center", color: "#666" }}>
              <CheckCircle2
                size={28}
                style={{ margin: "0 auto 8px", color: "#10B981" }}
              />
              <p style={{ margin: 0 }}>
                No pending offline settlements awaiting review.
              </p>
            </div>
          )}
        </div>
      )}

      {/* CREATE PLAN MODAL */}
      {createPlanModalOpen && (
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
              gap: "14px",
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
              Create New Subscription Plan
            </h3>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                Plan Code (Slug) *
              </label>
              <input
                type="text"
                className="input"
                placeholder="e.g. boutique_starter"
                value={newPlanCode}
                onChange={(e) => setNewPlanCode(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                Display Name *
              </label>
              <input
                type="text"
                className="input"
                placeholder="e.g. Boutique Showroom"
                value={newPlanName}
                onChange={(e) => setNewPlanName(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                  Standard Price (₹) *
                </label>
                <input
                  type="number"
                  className="input"
                  value={newPlanPrice}
                  onChange={(e) => setNewPlanPrice(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                  Billing Interval *
                </label>
                <select
                  className="input"
                  value={newPlanInterval}
                  onChange={(e) => setNewPlanInterval(e.target.value as any)}
                  style={{ width: "100%" }}
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annual</option>
                </select>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                  Max Listings
                </label>
                <input
                  type="number"
                  className="input"
                  value={newPlanListings}
                  onChange={(e) => setNewPlanListings(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                  Max Staff
                </label>
                <input
                  type="number"
                  className="input"
                  value={newPlanStaff}
                  onChange={(e) => setNewPlanStaff(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                  Max Branches
                </label>
                <input
                  type="number"
                  className="input"
                  value={newPlanBranches}
                  onChange={(e) => setNewPlanBranches(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
            </div>

            <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
              <input
                type="checkbox"
                checked={newPlanBulkImport}
                onChange={(e) => setNewPlanBulkImport(e.target.checked)}
              />
              Allow CSV/JSON Bulk Catalogue Import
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
                onClick={() => setCreatePlanModalOpen(false)}
                disabled={isPending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button--primary button--sm"
                onClick={handleCreatePlan}
                disabled={isPending || !newPlanCode || !newPlanName}
                style={{ background: "#722631", color: "#FFFFFF" }}
              >
                {isPending ? "Creating..." : "Save Plan"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STATUS OVERRIDE MODAL */}
      {overrideModalOpen && selectedSubForOverride && (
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
              maxWidth: "460px",
              width: "100%",
              padding: "24px",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            <h3 style={{ fontSize: "18px", fontWeight: 700, margin: 0 }}>
              Administrative Status Override
            </h3>

            <p style={{ margin: 0, fontSize: "13px", color: "#666" }}>
              Target Showroom: <code>{selectedSubForOverride.shopId}</code>
            </p>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                Target Subscription Status *
              </label>
              <select
                className="input"
                value={overrideStatus}
                onChange={(e) => setOverrideStatus(e.target.value as any)}
                style={{ width: "100%" }}
              >
                <option value="active">Active</option>
                <option value="grace_period">Grace Period</option>
                <option value="suspended">Suspended</option>
                <option value="cancelled">Cancelled</option>
                <option value="expired">Expired</option>
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                Auditable Justification / Reason *
              </label>
              <textarea
                className="input"
                placeholder="Specify the reason for overriding status"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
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
                onClick={() => setOverrideModalOpen(false)}
                disabled={isPending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button--primary button--sm"
                onClick={handleOverrideStatus}
                disabled={isPending || !overrideReason.trim()}
                style={{ background: "#722631", color: "#FFFFFF" }}
              >
                {isPending ? "Applying..." : "Apply Status Override"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REVIEW SETTLEMENT MODAL */}
      {reviewModalOpen && selectedPaymentForReview && (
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
              maxWidth: "480px",
              width: "100%",
              padding: "24px",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            <h3 style={{ fontSize: "18px", fontWeight: 700, margin: 0 }}>
              Verify Showroom Offline Settlement
            </h3>

            <div
              style={{
                padding: "12px",
                background: "#FAF8F5",
                borderRadius: "6px",
                fontSize: "13px",
                display: "flex",
                flexDirection: "column",
                gap: "4px",
              }}
            >
              <div>
                <strong>Amount:</strong> ₹
                {selectedPaymentForReview.amount?.toLocaleString("en-IN")}
              </div>
              <div>
                <strong>Reference / UTR:</strong>{" "}
                <code>{selectedPaymentForReview.manualReference}</code>
              </div>
              <div>
                <strong>Remitter Notes:</strong>{" "}
                {selectedPaymentForReview.manualNotes || "None"}
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                Verification Decision
              </label>
              <div style={{ display: "flex", gap: "16px", marginTop: "4px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <input
                    type="radio"
                    name="decision"
                    checked={reviewDecision === "confirm"}
                    onChange={() => setReviewDecision("confirm")}
                  />
                  Confirm &amp; Activate
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <input
                    type="radio"
                    name="decision"
                    checked={reviewDecision === "reject"}
                    onChange={() => setReviewDecision("reject")}
                  />
                  Reject Settlement
                </label>
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                Finance Review Notes
              </label>
              <textarea
                className="input"
                placeholder="Bank statement confirmation reference or rejection reason"
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                rows={2}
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
                onClick={() => setReviewModalOpen(false)}
                disabled={isPending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button--primary button--sm"
                onClick={handleReviewSettlement}
                disabled={isPending}
                style={{
                  background: reviewDecision === "confirm" ? "#10B981" : "#DC2626",
                  color: "#FFFFFF",
                }}
              >
                {isPending ? "Processing..." : "Submit Decision"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADJUSTMENT MODAL */}
      {adjustmentModalOpen && (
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
              maxWidth: "460px",
              width: "100%",
              padding: "24px",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            <h3 style={{ fontSize: "18px", fontWeight: 700, margin: 0 }}>
              Apply Administrative Adjustment
            </h3>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                Adjustment Type
              </label>
              <select
                className="input"
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as any)}
                style={{ width: "100%" }}
              >
                <option value="grace_extension">Extend Grace Period</option>
                <option value="waiver">Operational Fee Waiver</option>
                <option value="credit">Store Credit</option>
              </select>
            </div>

            {adjType === "grace_extension" && (
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                  Additional Grace Days
                </label>
                <input
                  type="number"
                  className="input"
                  value={adjDays}
                  onChange={(e) => setAdjDays(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
            )}

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600 }}>
                Auditable Adjustment Justification *
              </label>
              <textarea
                className="input"
                placeholder="Reason for adjustment"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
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
                onClick={() => setAdjustmentModalOpen(false)}
                disabled={isPending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button--primary button--sm"
                onClick={handleApplyAdjustment}
                disabled={isPending || !adjReason.trim()}
                style={{ background: "#722631", color: "#FFFFFF" }}
              >
                {isPending ? "Applying..." : "Grant Adjustment"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

