"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CheckCheck,
  ExternalLink,
  Filter,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import {
  listMyNotificationsAction,
  markNotificationReadAction,
  markAllNotificationsReadAction,
} from "@/actions/notifications";
import type { SerializedNotification } from "@/lib/notifications/types";

export function CustomerNotificationsPanel() {
  const [notifications, setNotifications] = useState<SerializedNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  async function loadData(pageNumber = 1, filterUnread = unreadOnly) {
    try {
      setLoading(true);
      const res = await listMyNotificationsAction({
        page: pageNumber,
        limit: 10,
        unreadOnly: filterUnread,
      });
      if (res.success && res.data) {
        setNotifications(res.data.items);
        setUnreadCount(res.data.unreadCount);
        setTotalCount(res.data.totalCount);
        setTotalPages(res.data.totalPages);
        setPage(res.data.page);
      }
    } catch {
      // Ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData(1, unreadOnly);
  }, [unreadOnly]);

  async function handleMarkRead(id: string) {
    try {
      await markNotificationReadAction(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      setActionMessage("Marked as read");
      setTimeout(() => setActionMessage(null), 2500);
    } catch {
      // Ignore
    }
  }

  async function handleMarkAllRead() {
    try {
      await markAllNotificationsReadAction();
      setNotifications((prev) =>
        prev.map((n) => ({ ...n, readAt: new Date().toISOString() }))
      );
      setUnreadCount(0);
      setActionMessage("All notifications marked as read");
      setTimeout(() => setActionMessage(null), 2500);
    } catch {
      // Ignore
    }
  }

  function formatTime(isoStr: string): string {
    try {
      const d = new Date(isoStr);
      return d.toLocaleDateString("en-IN", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoStr;
    }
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
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div>
          <h2 style={{ margin: "0 0 4px", fontSize: "18px", color: "#1C1917" }}>
            Activity &amp; Notifications
          </h2>
          <p style={{ margin: 0, fontSize: "13px", color: "#70695E" }}>
            Updates on your jewellery orders, quotations, and security notices
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          {actionMessage && (
            <span style={{ fontSize: "12px", color: "#B38738", fontWeight: 600 }}>
              {actionMessage}
            </span>
          )}

          <button
            type="button"
            className="button button--light button--sm"
            onClick={() => setUnreadOnly(!unreadOnly)}
            style={{
              padding: "6px 12px",
              fontSize: "12px",
              background: unreadOnly ? "#FAF8F5" : "#FFFFFF",
              border: unreadOnly ? "1px solid #B38738" : "1px solid #E7DFD5",
              color: unreadOnly ? "#722631" : "#1C1917",
              borderRadius: "6px",
              cursor: "pointer",
            }}
          >
            <Filter size={13} style={{ marginRight: "4px" }} />
            {unreadOnly ? "Showing Unread" : "All Notifications"}
          </button>

          {unreadCount > 0 && (
            <button
              type="button"
              className="button button--gold button--sm"
              onClick={handleMarkAllRead}
              style={{
                padding: "6px 12px",
                fontSize: "12px",
                background: "#B38738",
                color: "#FFFFFF",
                border: "none",
                borderRadius: "6px",
                cursor: "pointer",
                fontWeight: 600,
              }}
            >
              <CheckCheck size={14} style={{ marginRight: "4px" }} />
              Mark all read ({unreadCount})
            </button>
          )}

          <button
            type="button"
            onClick={() => loadData(page, unreadOnly)}
            style={{
              background: "none",
              border: "1px solid #E7DFD5",
              borderRadius: "6px",
              padding: "6px 10px",
              cursor: "pointer",
              color: "#70695E",
            }}
            title="Refresh notifications"
          >
            <RefreshCw size={13} className={loading ? "spin" : ""} />
          </button>
        </div>
      </div>

      <div className="panel-body" style={{ padding: "0" }}>
        {loading && notifications.length === 0 ? (
          <div style={{ padding: "48px 24px", textAlign: "center", color: "#70695E" }}>
            Loading notification history...
          </div>
        ) : notifications.length === 0 ? (
          <div style={{ padding: "64px 24px", textAlign: "center", color: "#70695E" }}>
            <Bell size={36} style={{ margin: "0 auto 12px", opacity: 0.3 }} />
            <h3 style={{ margin: "0 0 6px", fontSize: "16px", color: "#1C1917" }}>
              {unreadOnly ? "No unread notifications" : "No notifications yet"}
            </h3>
            <p style={{ margin: 0, fontSize: "13px" }}>
              {unreadOnly
                ? "You have acknowledged all recent notifications."
                : "You will receive updates here when you place orders or receive jewellery quotations."}
            </p>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {notifications.map((item) => {
              const isUnread = !item.readAt;
              return (
                <div
                  key={item.id}
                  style={{
                    padding: "16px 24px",
                    borderBottom: "1px solid #F3EDE5",
                    background: isUnread ? "rgba(179, 135, 56, 0.04)" : "#FFFFFF",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "16px",
                  }}
                >
                  <div style={{ display: "flex", gap: "12px", flex: 1 }}>
                    <div
                      style={{
                        width: "10px",
                        height: "10px",
                        borderRadius: "50%",
                        background: isUnread ? "#B38738" : "transparent",
                        marginTop: "6px",
                        flexShrink: 0,
                      }}
                    />
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                        <strong style={{ fontSize: "14px", color: isUnread ? "#722631" : "#1C1917" }}>
                          {item.title}
                        </strong>
                        <span style={{ fontSize: "11px", color: "#9E978E" }}>
                          {formatTime(item.createdAt)}
                        </span>
                      </div>
                      <p style={{ margin: "0 0 8px", fontSize: "13px", color: "#70695E", lineHeight: 1.5 }}>
                        {item.safePreview}
                      </p>
                      <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                        <Link
                          href={item.targetPath}
                          onClick={() => {
                            if (isUnread) void handleMarkRead(item.id);
                          }}
                          style={{
                            fontSize: "12px",
                            color: "#B38738",
                            fontWeight: 600,
                            textDecoration: "none",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                          }}
                        >
                          View Details <ExternalLink size={12} />
                        </Link>

                        {isUnread && (
                          <button
                            type="button"
                            onClick={() => handleMarkRead(item.id)}
                            style={{
                              background: "none",
                              border: "none",
                              fontSize: "12px",
                              color: "#70695E",
                              cursor: "pointer",
                              textDecoration: "underline",
                              padding: 0,
                            }}
                          >
                            Mark as read
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div
            style={{
              padding: "16px 24px",
              borderTop: "1px solid #E7DFD5",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              background: "#FAF8F5",
            }}
          >
            <span style={{ fontSize: "12px", color: "#70695E" }}>
              Page {page} of {totalPages} ({totalCount} total)
            </span>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => loadData(page - 1)}
                style={{
                  padding: "4px 10px",
                  fontSize: "12px",
                  border: "1px solid #E7DFD5",
                  borderRadius: "4px",
                  background: page <= 1 ? "#EFECE6" : "#FFFFFF",
                  cursor: page <= 1 ? "not-allowed" : "pointer",
                }}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => loadData(page + 1)}
                style={{
                  padding: "4px 10px",
                  fontSize: "12px",
                  border: "1px solid #E7DFD5",
                  borderRadius: "4px",
                  background: page >= totalPages ? "#EFECE6" : "#FFFFFF",
                  cursor: page >= totalPages ? "not-allowed" : "pointer",
                }}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

