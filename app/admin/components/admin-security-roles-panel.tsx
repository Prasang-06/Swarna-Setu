"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldAlert, ShieldCheck, UserPlus, XCircle } from "lucide-react";
import {
  assignPlatformRoleAction,
  getAdminSecurityMonitoringAction,
  listAdminPlatformRolesAction,
  revokePlatformRoleAction,
  type AdminRoleAssignmentDTO,
  type AdminSecurityTelemetryDTO,
} from "@/actions/admin-operations";
import { niceDate } from "@/lib/catalogue/formatters";

const ROLE_OPTIONS = [
  "founder_ceo",
  "founder_cto",
  "super_admin",
  "platform.admin",
  "ops_admin",
  "verification_admin",
  "moderation_admin",
  "support_admin",
  "finance_admin",
] as const;

export function AdminSecurityRolesPanel({
  onToast,
}: {
  onToast?: (msg: string, type?: "success" | "error" | "info") => void;
}) {
  const [telemetry, setTelemetry] = useState<AdminSecurityTelemetryDTO | null>(null);
  const [assignments, setAssignments] = useState<AdminRoleAssignmentDTO[]>([]);
  const [rolePerms, setRolePerms] = useState<Array<{ roleCode: string; permissions: string[] }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [roleCode, setRoleCode] = useState<string>("verification_admin");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [secRes, roleRes] = await Promise.all([
      getAdminSecurityMonitoringAction(),
      listAdminPlatformRolesAction(),
    ]);
    if (secRes.success) setTelemetry(secRes.data);
    else setError(secRes.error.message);

    if (roleRes.success) {
      setAssignments(roleRes.data.assignments);
      setRolePerms(roleRes.data.rolePermissions);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleAssignRole(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await assignPlatformRoleAction({ email, roleCode, reason });
    setBusy(false);
    if (res.success) {
      onToast?.(`Assigned role ${roleCode} cleanly.`, "success");
      setEmail("");
      setReason("");
      await loadAll();
    } else {
      onToast?.(res.error.message, "error");
    }
  }

  async function handleRevoke(assignment: AdminRoleAssignmentDTO) {
    setBusy(true);
    const res = await revokePlatformRoleAction({
      assignmentId: assignment.id,
      reason: `Administrative revocation of ${assignment.roleCode} via Security Console`,
    });
    setBusy(false);
    if (res.success) {
      onToast?.(`Revoked ${assignment.roleCode}.`, "info");
      await loadAll();
    } else {
      onToast?.(res.error.message, "error");
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && (
        <div className="panel" style={{ padding: 16, borderColor: "var(--red)", color: "var(--red)" }}>
          {error}
        </div>
      )}

      {/* Security & Operational Telemetry */}
      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Security &amp; Operational Health Monitoring</h2>
            <p>Live database connectivity, credential readiness posture (booleans only), and queued risk alerts.</p>
          </div>
          <button type="button" className="button button--light button--sm" onClick={() => void loadAll()}>
            <RefreshCw size={13} /> Refresh Telemetry
          </button>
        </div>
        <div className="panel-body">
          {loading || !telemetry ? (
            <p style={{ color: "var(--muted)", margin: 0 }}>Checking operational telemetry...</p>
          ) : (
            <div style={{ display: "grid", gap: 16 }}>
              <div className="metric-grid" style={{ marginBottom: 0 }}>
                <div className="metric-card">
                  <div className="metric-top"><span>DB Health &amp; Latency</span><ShieldCheck size={14} color="var(--green)" /></div>
                  <div className="metric-value">{telemetry.dbLatencyMs ?? "—"} ms</div>
                  <div className="metric-foot">PostgreSQL connected</div>
                </div>
                <div className="metric-card">
                  <div className="metric-top"><span>Active Admin Assignments</span><ShieldCheck size={14} color="var(--blue)" /></div>
                  <div className="metric-value">{telemetry.activeAdminsCount}</div>
                  <div className="metric-foot">{telemetry.suspendedAccountsCount} suspended accounts</div>
                </div>
                <div className="metric-card">
                  <div className="metric-top"><span>Outbox Backlog / Failures</span><ShieldAlert size={14} color="var(--gold-dark)" /></div>
                  <div className="metric-value">{telemetry.pendingOutboxCount} / {telemetry.failedOutboxCount}</div>
                  <div className="metric-foot">Pending / failed deliveries</div>
                </div>
                <div className="metric-card">
                  <div className="metric-top"><span>Open Disputes &amp; Cancels</span><ShieldAlert size={14} color="var(--red)" /></div>
                  <div className="metric-value">{telemetry.openDisputesCount + telemetry.pendingCancellationsCount}</div>
                  <div className="metric-foot">{telemetry.openDisputesCount} disputes · {telemetry.pendingCancellationsCount} cancels</div>
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span className="badge badge--info">ENV: {telemetry.environmentPosture.nodeEnv}</span>
                <span className={`badge ${telemetry.environmentPosture.paymentGatewayConfigured ? "badge--success" : "badge--warning"}`}>
                  Payment Gateway: {telemetry.environmentPosture.paymentGatewayConfigured ? "Configured" : "Not Configured"}
                </span>
                <span className={`badge ${telemetry.environmentPosture.paymentWebhookSecretConfigured ? "badge--success" : "badge--warning"}`}>
                  Payment Webhook Secret: {telemetry.environmentPosture.paymentWebhookSecretConfigured ? "Set" : "Unset"}
                </span>
                <span className={`badge ${telemetry.environmentPosture.courierWebhookSecretConfigured ? "badge--success" : "badge--warning"}`}>
                  Courier Webhook Secret: {telemetry.environmentPosture.courierWebhookSecretConfigured ? "Set" : "Unset"}
                </span>
                <span className={`badge ${telemetry.environmentPosture.cronSecretConfigured ? "badge--success" : "badge--warning"}`}>
                  CRON_SECRET: {telemetry.environmentPosture.cronSecretConfigured ? "Set" : "Unset"}
                </span>
                <span className={`badge ${telemetry.environmentPosture.turnstileConfigured ? "badge--success" : "badge--muted"}`}>
                  Turnstile Anti-Spam: {telemetry.environmentPosture.turnstileConfigured ? "Active" : "Optional / Off"}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Platform Role Assignments */}
      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Platform Role &amp; Permission Management ({assignments.length})</h2>
            <p>Assign or revoke administrative roles (requires <code>admin.users.manage</code> / <code>super_admin</code>).</p>
          </div>
        </div>
        <div className="panel-body">
          <form onSubmit={handleAssignRole} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginBottom: 18 }}>
            <input
              type="email"
              required
              placeholder="Existing account email..."
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ padding: "8px 10px", borderRadius: "var(--radius)", border: "1px solid var(--line)" }}
            />
            <select
              aria-label="Admin role to assign"
              className="select"
              value={roleCode}
              onChange={(e) => setRoleCode(e.target.value)}
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <input
              type="text"
              required
              minLength={5}
              placeholder="Audit reason..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              style={{ padding: "8px 10px", borderRadius: "var(--radius)", border: "1px solid var(--line)" }}
            />
            <button type="submit" disabled={busy} className="button button--gold button--sm">
              <UserPlus size={14} /> Grant Role
            </button>
          </form>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Administrator</th>
                  <th>Role Code</th>
                  <th>Account Status</th>
                  <th>Assigned On</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.displayName || "Admin User"}</strong>
                      <small style={{ display: "block", color: "var(--muted)" }}>{a.email}</small>
                    </td>
                    <td><span className="badge badge--info">{a.roleCode}</span></td>
                    <td><span className={`badge ${a.accountStatus === "active" ? "badge--success" : "badge--danger"}`}>{a.accountStatus}</span></td>
                    <td>{niceDate(a.assignedAt)}</td>
                    <td>
                      <button
                        type="button"
                        disabled={busy}
                        className="button button--quiet button--sm"
                        style={{ color: "var(--red)" }}
                        onClick={() => void handleRevoke(a)}
                      >
                        <XCircle size={13} /> Revoke
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {rolePerms.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: 15, marginBottom: 10 }}>Database Role-Permission Matrix</h3>
              <div style={{ display: "grid", gap: 8 }}>
                {rolePerms.map((rp) => (
                  <div
                    key={rp.roleCode}
                    style={{
                      padding: "10px 12px",
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      background: "var(--paper-2)",
                      fontSize: 12,
                    }}
                  >
                    <strong>{rp.roleCode}:</strong>{" "}
                    <span style={{ color: "var(--muted)" }}>{rp.permissions.join(", ")}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
