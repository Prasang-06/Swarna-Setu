"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Bell,
  CheckCircle,
  Clock,
  ExternalLink,
  Filter,
  Megaphone,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Users,
} from "lucide-react";
import {
  listAdminOutboxDeliveriesAction,
  adminRetryFailedOutboxAction,
  processNotificationOutboxAction,
  createAdminBroadcastAction,
} from "@/actions/notifications";
import type {
  SerializedOutboxEntry,
  SerializedAdminBroadcast,
  BroadcastTargetAudience,
  OutboxProcessingResult,
} from "@/lib/notifications/types";

export function AdminNotificationsPanel() {
  const [activeTab, setActiveTab] = useState<"outbox" | "broadcast">("outbox");

  // Outbox state
  const [outboxItems, setOutboxItems] = useState<SerializedOutboxEntry[]>([]);
  const [outboxStatus, setOutboxStatus] = useState<string>("");
  const [outboxPage, setOutboxPage] = useState(1);
  const [outboxTotalPages, setOutboxTotalPages] = useState(1);
  const [outboxTotalCount, setOutboxTotalCount] = useState(0);
  const [outboxLoading, setOutboxLoading] = useState(false);
  const [processingOutbox, setProcessingOutbox] = useState(false);
  const [processResult, setProcessResult] = useState<OutboxProcessingResult | null>(null);

  // Broadcast state
  const [broadcastAudience, setBroadcastAudience] = useState<BroadcastTargetAudience>("all_users");
  const [broadcastTitle, setBroadcastTitle] = useState("");
  const [broadcastMessage, setBroadcastMessage] = useState("");
  const [broadcastPath, setBroadcastPath] = useState("");
  const [broadcasting, setBroadcasting] = useState(false);
  const [broadcastSuccess, setBroadcastSuccess] = useState<SerializedAdminBroadcast | null>(null);
  const [broadcastError, setBroadcastError] = useState<string | null>(null);

  // Feedback message
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadOutbox(page = 1, status = outboxStatus) {
    try {
      setOutboxLoading(true);
      const res = await listAdminOutboxDeliveriesAction({
        page,
        limit: 15,
        status: status || undefined,
      });
      if (res.success && res.data) {
        setOutboxItems(res.data.items);
        setOutboxTotalCount(res.data.totalCount);
        setOutboxTotalPages(res.data.totalPages);
        setOutboxPage(res.data.page);
      }
    } catch {
      // Ignore
    } finally {
      setOutboxLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab === "outbox") {
      void loadOutbox(1, outboxStatus);
    }
  }, [activeTab, outboxStatus]);

  async function handleRetry(outboxId: string) {
    try {
      const res = await adminRetryFailedOutboxAction({ outboxId });
      if (res.success) {
        setFeedback("Outbox delivery requeued for immediate retry.");
        setTimeout(() => setFeedback(null), 3000);
        void loadOutbox(outboxPage, outboxStatus);
      } else {
        setFeedback(res.error?.message || "Failed to requeue outbox entry.");
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Retry request failed.");
    }
  }

  async function handleTriggerOutboxWorker() {
    try {
      setProcessingOutbox(true);
      setProcessResult(null);
      const res = await processNotificationOutboxAction({ batchSize: 30, maxAttempts: 3 });
      if (res.success && res.data) {
        setProcessResult(res.data);
        setFeedback(
          `Processed ${res.data.totalExamined} items (${res.data.deliveredCount} delivered, ${res.data.failedCount} failed).`
        );
        setTimeout(() => setFeedback(null), 5000);
        void loadOutbox(outboxPage, outboxStatus);
      }
    } catch {
      setFeedback("Failed to trigger outbox processing.");
    } finally {
      setProcessingOutbox(false);
    }
  }

  async function handleSendBroadcast(e: FormEvent) {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastMessage.trim()) return;

    try {
      setBroadcasting(true);
      setBroadcastSuccess(null);
      setBroadcastError(null);

      const res = await createAdminBroadcastAction({
        targetAudience: broadcastAudience,
        title: broadcastTitle.trim(),
        message: broadcastMessage.trim(),
        targetPath: broadcastPath.trim() || undefined,
      });

      if (res.success) {
        setBroadcastSuccess(res.data);
        setBroadcastTitle("");
        setBroadcastMessage("");
        setBroadcastPath("");
      } else {
        setBroadcastError(res.error.message || "Failed to publish broadcast.");
      }
    } catch (err) {
      setBroadcastError(err instanceof Error ? err.message : "Failed to publish broadcast.");
    } finally {
      setBroadcasting(false);
    }
  }

  function getStatusBadge(status: string) {
    switch (status) {
      case "delivered":
        return (
          <span style={{ padding: "2px 8px", borderRadius: "10px", fontSize: "11px", fontWeight: 700, background: "#ECFDF5", color: "#065F46" }}>
            Delivered
          </span>
        );
      case "pending":
        return (
          <span style={{ padding: "2px 8px", borderRadius: "10px", fontSize: "11px", fontWeight: 700, background: "#EFF6FF", color: "#1E40AF" }}>
            Pending
          </span>
        );
      case "sending":
        return (
          <span style={{ padding: "2px 8px", borderRadius: "10px", fontSize: "11px", fontWeight: 700, background: "#FEF3C7", color: "#92400E" }}>
            Sending...
          </span>
        );
      case "failed":
        return (
          <span style={{ padding: "2px 8px", borderRadius: "10px", fontSize: "11px", fontWeight: 700, background: "#FEF2F2", color: "#991B1B" }}>
            Failed
          </span>
        );
      case "dead_letter":
        return (
          <span style={{ padding: "2px 8px", borderRadius: "10px", fontSize: "11px", fontWeight: 700, background: "#4B5563", color: "#FFFFFF" }}>
            Dead Letter
          </span>
        );
      case "skipped_preference":
        return (
          <span style={{ padding: "2px 8px", borderRadius: "10px", fontSize: "11px", fontWeight: 700, background: "#F3F4F6", color: "#6B7280" }}>
            Opted Out
          </span>
        );
      default:
        return <span>{status}</span>;
    }
  }

  return (
    <div style={{ background: "#FFFFFF", borderRadius: "10px", border: "1px solid #E7DFD5", overflow: "hidden" }}>
      {/* Sub-header navigation */}
      <div
        style={{
          padding: "16px 24px",
          background: "#FAF8F5",
          borderBottom: "1px solid #E7DFD5",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", gap: "10px" }}>
          <button
            type="button"
            onClick={() => setActiveTab("outbox")}
            style={{
              padding: "8px 16px",
              borderRadius: "6px",
              border: "1px solid",
              borderColor: activeTab === "outbox" ? "#B38738" : "#E7DFD5",
              background: activeTab === "outbox" ? "#FFFFFF" : "transparent",
              color: activeTab === "outbox" ? "#722631" : "#70695E",
              fontWeight: activeTab === "outbox" ? 700 : 500,
              fontSize: "13px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "6px",
            }}
          >
            <Clock size={15} /> Outbox &amp; Delivery Ledger
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("broadcast")}
            style={{
              padding: "8px 16px",
              borderRadius: "6px",
              border: "1px solid",
              borderColor: activeTab === "broadcast" ? "#B38738" : "#E7DFD5",
              background: activeTab === "broadcast" ? "#FFFFFF" : "transparent",
              color: activeTab === "broadcast" ? "#722631" : "#70695E",
              fontWeight: activeTab === "broadcast" ? 700 : 500,
              fontSize: "13px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "6px",
            }}
          >
            <Megaphone size={15} /> Platform Broadcasts
          </button>
        </div>

        {feedback && (
          <span style={{ fontSize: "12px", color: "#B38738", fontWeight: 600 }}>
            {feedback}
          </span>
        )}
      </div>

      {/* TAB 1: OUTBOX DELIVERY MONITOR */}
      {activeTab === "outbox" && (
        <div style={{ padding: "20px 24px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "16px",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <span style={{ fontSize: "13px", color: "#70695E", fontWeight: 600 }}>
                Status Filter:
              </span>
              {["", "pending", "delivered", "failed", "dead_letter"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setOutboxStatus(st)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: "4px",
                    fontSize: "12px",
                    border: "1px solid",
                    borderColor: outboxStatus === st ? "#B38738" : "#E7DFD5",
                    background: outboxStatus === st ? "#FAF8F5" : "#FFFFFF",
                    color: outboxStatus === st ? "#722631" : "#1C1917",
                    cursor: "pointer",
                    fontWeight: outboxStatus === st ? 700 : 400,
                  }}
                >
                  {st === "" ? "All" : st.replace("_", " ")}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                onClick={handleTriggerOutboxWorker}
                disabled={processingOutbox}
                style={{
                  padding: "6px 14px",
                  background: "#B38738",
                  color: "#FFFFFF",
                  border: "none",
                  borderRadius: "6px",
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: processingOutbox ? "not-allowed" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <Play size={13} />
                {processingOutbox ? "Dispatching..." : "Process Outbox"}
              </button>

              <button
                type="button"
                onClick={() => loadOutbox(outboxPage, outboxStatus)}
                style={{
                  padding: "6px 10px",
                  background: "#FFFFFF",
                  border: "1px solid #E7DFD5",
                  borderRadius: "6px",
                  cursor: "pointer",
                  color: "#70695E",
                }}
                title="Refresh table"
              >
                <RefreshCw size={13} className={outboxLoading ? "spin" : ""} />
              </button>
            </div>
          </div>

          {/* Table */}
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ background: "#FAF8F5", borderBottom: "1px solid #E7DFD5", textAlign: "left" }}>
                  <th style={{ padding: "10px 12px", color: "#70695E", fontWeight: 600 }}>Recipient</th>
                  <th style={{ padding: "10px 12px", color: "#70695E", fontWeight: 600 }}>Event &amp; Subject</th>
                  <th style={{ padding: "10px 12px", color: "#70695E", fontWeight: 600 }}>Status</th>
                  <th style={{ padding: "10px 12px", color: "#70695E", fontWeight: 600 }}>Attempts</th>
                  <th style={{ padding: "10px 12px", color: "#70695E", fontWeight: 600 }}>Next Retry / Delivered</th>
                  <th style={{ padding: "10px 12px", color: "#70695E", fontWeight: 600 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {outboxLoading && outboxItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: "32px", textAlign: "center", color: "#70695E" }}>
                      Loading outbox queue...
                    </td>
                  </tr>
                ) : outboxItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: "40px", textAlign: "center", color: "#70695E" }}>
                      No outbox delivery records found matching criteria.
                    </td>
                  </tr>
                ) : (
                  outboxItems.map((entry) => (
                    <tr key={entry.id} style={{ borderBottom: "1px solid #F3EDE5" }}>
                      <td style={{ padding: "10px 12px" }}>
                        <div style={{ fontWeight: 600, color: "#1C1917" }}>{entry.recipientEmail}</div>
                        {entry.recipientName && (
                          <div style={{ fontSize: "11px", color: "#70695E" }}>{entry.recipientName}</div>
                        )}
                      </td>
                      <td style={{ padding: "10px 12px" }}>
                        <div style={{ fontSize: "12px", color: "#722631", fontWeight: 600 }}>
                          {entry.eventType}
                        </div>
                        <div style={{ color: "#1C1917", maxWidth: "260px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {entry.subject}
                        </div>
                      </td>
                      <td style={{ padding: "10px 12px" }}>{getStatusBadge(entry.status)}</td>
                      <td style={{ padding: "10px 12px" }}>
                        {entry.attempts} / {entry.maxAttempts}
                      </td>
                      <td style={{ padding: "10px 12px", fontSize: "12px", color: "#70695E" }}>
                        {entry.deliveredAt ? (
                          <span style={{ color: "#065F46" }}>
                            Delivered: {new Date(entry.deliveredAt).toLocaleTimeString()}
                          </span>
                        ) : entry.nextRetryAt ? (
                          <span>Next: {new Date(entry.nextRetryAt).toLocaleTimeString()}</span>
                        ) : (
                          <span>-</span>
                        )}
                        {entry.lastError && (
                          <div style={{ color: "#991B1B", fontSize: "11px", marginTop: "2px", maxWidth: "200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            Err: {entry.lastError}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: "10px 12px" }}>
                        {(entry.status === "failed" || entry.status === "dead_letter") && (
                          <button
                            type="button"
                            onClick={() => handleRetry(entry.id)}
                            style={{
                              padding: "4px 8px",
                              fontSize: "11px",
                              background: "#FAF8F5",
                              border: "1px solid #B38738",
                              color: "#722631",
                              borderRadius: "4px",
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "center",
                              gap: "4px",
                            }}
                          >
                            <RotateCcw size={11} /> Retry
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {outboxTotalPages > 1 && (
            <div
              style={{
                marginTop: "16px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: "12px",
                color: "#70695E",
              }}
            >
              <span>
                Page {outboxPage} of {outboxTotalPages} ({outboxTotalCount} entries)
              </span>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  disabled={outboxPage <= 1}
                  onClick={() => loadOutbox(outboxPage - 1)}
                  style={{
                    padding: "4px 10px",
                    border: "1px solid #E7DFD5",
                    borderRadius: "4px",
                    background: outboxPage <= 1 ? "#EFECE6" : "#FFFFFF",
                    cursor: outboxPage <= 1 ? "not-allowed" : "pointer",
                  }}
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={outboxPage >= outboxTotalPages}
                  onClick={() => loadOutbox(outboxPage + 1)}
                  style={{
                    padding: "4px 10px",
                    border: "1px solid #E7DFD5",
                    borderRadius: "4px",
                    background: outboxPage >= outboxTotalPages ? "#EFECE6" : "#FFFFFF",
                    cursor: outboxPage >= outboxTotalPages ? "not-allowed" : "pointer",
                  }}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BROADCAST ANNOUNCEMENTS */}
      {activeTab === "broadcast" && (
        <div style={{ padding: "24px" }}>
          <div style={{ maxWidth: "680px" }}>
            <h3 style={{ fontSize: "16px", color: "#1C1917", margin: "0 0 4px" }}>
              Create Platform Announcement
            </h3>
            <p style={{ fontSize: "13px", color: "#70695E", margin: "0 0 20px" }}>
              Publish an administrative broadcast to active marketplace participants.
            </p>

            {broadcastSuccess && (
              <div
                style={{
                  padding: "16px",
                  borderRadius: "8px",
                  background: "#F0F9F5",
                  border: "1px solid #A7F3D0",
                  marginBottom: "20px",
                  fontSize: "13px",
                  color: "#065F46",
                }}
              >
                <strong>Broadcast Published Successfully!</strong>
                <p style={{ margin: "4px 0 0" }}>
                  Dispatched announcement &ldquo;{broadcastSuccess.title}&rdquo; to{" "}
                  {broadcastSuccess.totalRecipients} {broadcastSuccess.targetAudience.replace("_", " ")}.
                </p>
              </div>
            )}

            {broadcastError && (
              <div
                style={{
                  padding: "14px",
                  borderRadius: "6px",
                  background: "#FEF2F2",
                  border: "1px solid #FECACA",
                  marginBottom: "20px",
                  fontSize: "13px",
                  color: "#991B1B",
                }}
              >
                {broadcastError}
              </div>
            )}

            <form onSubmit={handleSendBroadcast}>
              <div style={{ marginBottom: "16px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: 600, color: "#1C1917", marginBottom: "6px" }}>
                  Target Audience *
                </label>
                <select
                  value={broadcastAudience}
                  onChange={(e) => setBroadcastAudience(e.target.value as BroadcastTargetAudience)}
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: "6px",
                    border: "1px solid #E7DFD5",
                    fontSize: "13px",
                    background: "#FFFFFF",
                  }}
                >
                  <option value="all_users">All Active Platform Users (Customers &amp; Sellers)</option>
                  <option value="customers_only">Customers / Shoppers Only</option>
                  <option value="sellers_only">Jewellers &amp; Showroom Staff Only</option>
                </select>
              </div>

              <div style={{ marginBottom: "16px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: 600, color: "#1C1917", marginBottom: "6px" }}>
                  Announcement Title *
                </label>
                <input
                  type="text"
                  value={broadcastTitle}
                  onChange={(e) => setBroadcastTitle(e.target.value)}
                  placeholder="e.g. Nagpur Marketplace Diwali Festive Hours"
                  required
                  maxLength={120}
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: "6px",
                    border: "1px solid #E7DFD5",
                    fontSize: "13px",
                  }}
                />
              </div>

              <div style={{ marginBottom: "16px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: 600, color: "#1C1917", marginBottom: "6px" }}>
                  Announcement Message *
                </label>
                <textarea
                  value={broadcastMessage}
                  onChange={(e) => setBroadcastMessage(e.target.value)}
                  placeholder="Detail the announcement for marketplace users..."
                  required
                  rows={4}
                  maxLength={3000}
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: "6px",
                    border: "1px solid #E7DFD5",
                    fontSize: "13px",
                    fontFamily: "inherit",
                  }}
                />
              </div>

              <div style={{ marginBottom: "24px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: 600, color: "#1C1917", marginBottom: "6px" }}>
                  Target Destination Path (Optional)
                </label>
                <input
                  type="text"
                  value={broadcastPath}
                  onChange={(e) => setBroadcastPath(e.target.value)}
                  placeholder="e.g. /category/gold or /guidelines"
                  maxLength={250}
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: "6px",
                    border: "1px solid #E7DFD5",
                    fontSize: "13px",
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={broadcasting}
                style={{
                  padding: "10px 24px",
                  background: "#722631",
                  color: "#FFFFFF",
                  border: "none",
                  borderRadius: "6px",
                  fontSize: "14px",
                  fontWeight: 600,
                  cursor: broadcasting ? "not-allowed" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <Send size={15} />
                {broadcasting ? "Broadcasting..." : "Publish Announcement"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
