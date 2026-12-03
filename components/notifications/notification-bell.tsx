"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { Bell, CheckCheck, ExternalLink } from "lucide-react";
import {
  listMyNotificationsAction,
  markNotificationReadAction,
  markAllNotificationsReadAction,
} from "@/actions/notifications";
import type { SerializedNotification } from "@/lib/notifications/types";

interface NotificationBellProps {
  portalHref?: string;
}

export function NotificationBell({ portalHref }: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<SerializedNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadNotifications = async () => {
    setLoading(true);
    try {
      const res = await listMyNotificationsAction({ limit: 25 });
      if (res.success) {
        setNotifications(res.data.items);
        setUnreadCount(res.data.unreadCount);
      }
    } catch {
      // Ignore silent failure on poll
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
    const interval = setInterval(loadNotifications, 45000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleEsc);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      loadNotifications();
    }
  };

  const handleMarkRead = async (notificationId: string, targetPath?: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, readAt: new Date().toISOString() } : n))
    );
    setUnreadCount((c) => Math.max(0, c - 1));

    await markNotificationReadAction(notificationId);

    if (targetPath && typeof window !== "undefined") {
      setOpen(false);
      window.location.href = targetPath;
    }
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) =>
      prev.map((n) => (n.readAt ? n : { ...n, readAt: new Date().toISOString() }))
    );
    setUnreadCount(0);
    await markAllNotificationsReadAction();
  };

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      const diffMins = Math.floor((Date.now() - d.getTime()) / 60000);
      if (diffMins < 1) return "Just now";
      if (diffMins < 60) return `${diffMins}m ago`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `${diffHours}h ago`;
      return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    } catch {
      return "";
    }
  };

  return (
    <div ref={containerRef} className="notification-bell-wrap" style={{ position: "relative" }}>
      <button
        type="button"
        onClick={handleToggle}
        className="header-action-btn"
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
        title="Notifications & Activity Updates"
        style={{ position: "relative" }}
      >
        <Bell size={18} strokeWidth={1.8} />
        {unreadCount > 0 && (
          <span
            className="action-badge"
            style={{
              position: "absolute",
              top: "-2px",
              right: "-2px",
              background: "var(--burgundy)",
              color: "#FFFFFF",
              fontSize: "10px",
              fontWeight: 700,
              borderRadius: "10px",
              minWidth: "16px",
              height: "16px",
              padding: "0 4px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
        <span className="action-label" style={{ fontSize: "11px", marginTop: "2px" }}>
          Alerts
        </span>
      </button>

      {open && (
        <div
          className="notification-dropdown-menu"
          role="dialog"
          aria-label="Notification Center"
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            right: 0,
            width: "360px",
            maxWidth: "92vw",
            background: "var(--paper)",
            color: "var(--ink)",
            border: "1px solid var(--line)",
            borderRadius: "10px",
            boxShadow: "var(--shadow)",
            zIndex: 1000,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            style={{
              padding: "12px 16px",
              background: "var(--paper-2)",
              borderBottom: "1px solid var(--line)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <strong style={{ fontSize: "14px", color: "var(--ink)" }}>Notifications</strong>
              {unreadCount > 0 && (
                <span className="badge badge--gold" style={{ fontSize: 11 }}>
                  {unreadCount} new
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  fontSize: "12px",
                  color: "var(--gold-dark)",
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "2px 4px",
                }}
              >
                <CheckCheck size={14} aria-hidden="true" /> Mark all read
              </button>
            )}
          </div>

          <div style={{ maxHeight: "380px", overflowY: "auto", padding: "6px 0" }}>
            {loading && notifications.length === 0 ? (
              <div style={{ padding: "24px", textAlign: "center", color: "var(--muted)", fontSize: "13px" }}>
                Loading notifications...
              </div>
            ) : notifications.length === 0 ? (
              <div style={{ padding: "32px 16px", textAlign: "center", color: "var(--muted)" }}>
                <Bell size={28} style={{ margin: "0 auto 8px", opacity: 0.35 }} aria-hidden="true" />
                <p style={{ margin: 0, fontSize: "13px" }}>No notifications right now.</p>
                <small style={{ color: "var(--muted)" }}>You are completely caught up.</small>
              </div>
            ) : (
              notifications.map((n) => {
                const isUnread = !n.readAt;
                return (
                  <button
                    type="button"
                    key={n.id}
                    onClick={() => handleMarkRead(n.id, n.targetPath)}
                    className={`notification-row-btn ${isUnread ? "is-unread" : ""}`}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "10px 16px",
                      border: "none",
                      borderBottom: "1px solid var(--line)",
                      cursor: "pointer",
                      background: isUnread ? "var(--gold-subtle)" : "var(--paper)",
                      display: "flex",
                      gap: "10px",
                      alignItems: "flex-start",
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: "8px",
                        height: "8px",
                        borderRadius: "50%",
                        background: isUnread ? "var(--gold-dark)" : "transparent",
                        marginTop: "5px",
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "baseline",
                          marginBottom: "2px",
                          gap: 8,
                        }}
                      >
                        <strong
                          style={{
                            fontSize: "13px",
                            color: isUnread ? "var(--burgundy)" : "var(--ink)",
                            fontWeight: isUnread ? 700 : 600,
                          }}
                        >
                          {n.title}
                        </strong>
                        <span style={{ fontSize: "11px", color: "var(--muted)", flexShrink: 0 }}>
                          {formatTime(n.createdAt)}
                        </span>
                      </div>
                      <p
                        style={{
                          margin: 0,
                          fontSize: "12px",
                          color: "var(--muted)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {n.safePreview}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {portalHref && (
            <div
              style={{
                padding: "10px 16px",
                background: "var(--paper-2)",
                borderTop: "1px solid var(--line)",
                textAlign: "center",
              }}
            >
              <Link
                href={portalHref}
                onClick={() => setOpen(false)}
                style={{
                  fontSize: "12px",
                  color: "var(--gold-dark)",
                  fontWeight: 600,
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                View all activity <ExternalLink size={12} aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
