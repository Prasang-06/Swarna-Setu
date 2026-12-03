"use client";

import { useCallback, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Crown,
  FilePlus2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from "lucide-react";
import {
  createDepartmentWorkflowReportAction,
  founderOverrideDepartmentWorkflowAction,
  getFounderDepartmentsWorkspaceAction,
  resolveDepartmentWorkflowAction,
  runFounderPaymentReconciliationAction,
  type DepartmentSummaryCardDTO,
  type FounderDepartmentsWorkspaceDTO,
  type PaymentReconciliationSummaryDTO,
} from "@/actions/founder";
import type { DepartmentCode } from "@/lib/admin/founder-authority";
import { formatInrAmount, niceDate } from "@/lib/catalogue/formatters";

export function AdminFounderDepartmentsPanel({
  initialWorkspace,
  initialError,
  onNavigateSection,
  onToast,
}: {
  initialWorkspace: FounderDepartmentsWorkspaceDTO | null;
  initialError?: string | null;
  onNavigateSection?: (section: string) => void;
  onToast?: (msg: string, type?: "success" | "error" | "info") => void;
}) {
  const [workspace, setWorkspace] = useState<FounderDepartmentsWorkspaceDTO | null>(initialWorkspace);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [selectedDept, setSelectedDept] = useState<DepartmentCode>("executive");
  const [loading, setLoading] = useState(false);

  const [reconciliation, setReconciliation] = useState<PaymentReconciliationSummaryDTO | null>(null);
  const [reconciling, setReconciling] = useState(false);

  // Create workflow/report form state
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState("escalation");
  const [newPriority, setNewPriority] = useState("high");
  const [headAvailable, setHeadAvailable] = useState(false);
  const [newSummary, setNewSummary] = useState("");
  const [creating, setCreating] = useState(false);

  // Override / Resolution per workflow
  const [reasonById, setReasonById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const refreshWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await getFounderDepartmentsWorkspaceAction();
    setLoading(false);
    if (res.success) {
      setWorkspace(res.data);
    } else {
      setError(res.error.message);
    }
  }, []);

  async function handleRunReconciliation() {
    setReconciling(true);
    const res = await runFounderPaymentReconciliationAction();
    setReconciling(false);
    if (res.success) {
      setReconciliation(res.data);
      onToast?.(`Payment reconciliation complete (${res.data.integrityStatus}).`, "success");
    } else {
      onToast?.(res.error.message, "error");
    }
  }

  async function handleCreateWorkflow(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    const res = await createDepartmentWorkflowReportAction({
      departmentCode: selectedDept,
      title: newTitle,
      workflowType: newType,
      priority: newPriority,
      headAvailable,
      summary: newSummary,
    });
    setCreating(false);
    if (res.success) {
      onToast?.(`Logged ${selectedDept} workflow "${res.data.title}".`, "success");
      setNewTitle("");
      setNewSummary("");
      await refreshWorkspace();
    } else {
      onToast?.(res.error.message, "error");
    }
  }

  async function handleFounderOverride(workflowId: string) {
    const reason = (reasonById[workflowId] || "").trim();
    if (reason.length < 5) {
      onToast?.("Founder Override requires an audit justification (minimum 5 characters).", "error");
      return;
    }
    setBusyId(workflowId);
    const res = await founderOverrideDepartmentWorkflowAction({ workflowId, reason });
    setBusyId(null);
    if (res.success) {
      onToast?.(
        `Founder Override recorded by ${workspace?.caller.founderTitle ?? workspace?.caller.displayName}.`,
        "success"
      );
      setReasonById((prev) => ({ ...prev, [workflowId]: "" }));
      await refreshWorkspace();
    } else {
      onToast?.(res.error.message, "error");
    }
  }

  async function handleResolveWorkflow(workflowId: string) {
    const resolutionNotes = (reasonById[workflowId] || "").trim();
    if (resolutionNotes.length < 5) {
      onToast?.("Enter resolution notes (minimum 5 characters).", "error");
      return;
    }
    setBusyId(workflowId);
    const res = await resolveDepartmentWorkflowAction({ workflowId, resolutionNotes });
    setBusyId(null);
    if (res.success) {
      onToast?.("Department workflow resolved with audit attribution.", "success");
      setReasonById((prev) => ({ ...prev, [workflowId]: "" }));
      await refreshWorkspace();
    } else {
      onToast?.(res.error.message, "error");
    }
  }

  if (!workspace) {
    return (
      <div className="panel">
        <div className="panel-body">
          <p style={{ color: error ? "var(--red)" : "var(--muted)", margin: 0 }}>
            {error || "Department workspace not loaded yet."}
          </p>
          <button type="button" className="button button--light button--sm" onClick={() => void refreshWorkspace()} style={{ marginTop: 12 }}>
            <RefreshCw size={13} /> Retry Load
          </button>
        </div>
      </div>
    );
  }

  const activeDept: DepartmentSummaryCardDTO =
    workspace.departments.find((d) => d.code === selectedDept) ?? workspace.departments[0];

  const shortcutSectionMap: Record<DepartmentCode, string> = {
    executive: "analytics",
    finance: "payments",
    operations: "orders",
    marketing: "notifications",
    strategy: "pricing",
    technology: "security",
  };

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {/* Founder Authority & Assurance Header */}
      <div className="panel">
        <div className="panel-head">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <Crown size={18} color="var(--gold-dark)" />
              <h2 style={{ margin: 0 }}>
                {workspace.caller.isFounder
                  ? `${workspace.caller.founderTitle} — Independent Organization Authority`
                  : "Departmental Governance Workspace"}
              </h2>
            </div>
            <p style={{ marginTop: 4 }}>
              {workspace.caller.isFounder
                ? "Equal organization-wide Founder Authority across all 6 departments. Independent of CFO/CEO availability or co-founder online state."
                : "Scoped strictly by verified database department permissions."}
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span className={`badge ${workspace.caller.authAssurance.hasMfa ? "badge--success" : workspace.caller.authAssurance.isFreshAuth ? "badge--info" : "badge--warning"}`}>
              {workspace.caller.authAssurance.hasMfa
                ? "MFA Verified (AAL2)"
                : workspace.caller.authAssurance.isFreshAuth
                ? "Fresh Session (<30m)"
                : "Step-Up Re-Auth Required"}
            </span>
            {!workspace.caller.authAssurance.hasMfa && !workspace.caller.authAssurance.isFreshAuth && (
              <a className="button button--gold button--sm" href="/admin/login?returnUrl=/admin/dashboard">
                <Lock size={13} /> Re-Authenticate
              </a>
            )}
            <button type="button" className="button button--light button--sm" onClick={() => void refreshWorkspace()} disabled={loading}>
              <RefreshCw size={13} /> {loading ? "Syncing..." : "Sync All"}
            </button>
          </div>
        </div>
      </div>

      {/* Six Department Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 12 }}>
        {workspace.departments.map((dept) => {
          const isSelected = dept.code === activeDept.code;
          return (
            <button
              key={dept.code}
              type="button"
              onClick={() => setSelectedDept(dept.code)}
              className="panel"
              style={{
                textAlign: "left",
                padding: 14,
                cursor: "pointer",
                borderColor: isSelected ? "var(--gold-dark)" : "var(--line)",
                background: isSelected ? "var(--paper-2)" : "var(--paper)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <strong style={{ fontSize: 15 }}>{dept.label}</strong>
                {!dept.canRead ? (
                  <span className="badge badge--danger">Locked</span>
                ) : dept.canOverride ? (
                  <span className="badge badge--gold">Founder Override</span>
                ) : (
                  <span className="badge badge--info">{dept.canManage ? "Manage" : "Read"}</span>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 4 }}>{dept.headTitle}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 10, fontSize: 11.5 }}>
                <span>Open: <strong>{dept.openWorkflowCount}</strong></span>
                <span>Overridden: <strong>{dept.takenOverCount}</strong></span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Department Details */}
      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>{activeDept.label} Department Dashboard</h2>
            <p>{activeDept.summary}</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {activeDept.code === "finance" || activeDept.code === "executive" ? (
              <button
                type="button"
                className="button button--gold button--sm"
                onClick={() => void handleRunReconciliation()}
                disabled={reconciling}
              >
                <Activity size={13} /> {reconciling ? "Reconciling..." : "Run Payment Reconciliation"}
              </button>
            ) : null}
            {onNavigateSection && activeDept.canRead && (
              <button
                type="button"
                className="button button--light button--sm"
                onClick={() => onNavigateSection(shortcutSectionMap[activeDept.code])}
              >
                Open Full {activeDept.label} Tools
              </button>
            )}
          </div>
        </div>

        <div className="panel-body" style={{ display: "grid", gap: 18 }}>
          {!activeDept.canRead ? (
            <div style={{ padding: 16, borderRadius: "var(--radius)", border: "1px solid var(--red)", color: "var(--red)" }}>
              Access denied: your current role does not hold <code>department.{activeDept.code}.read</code>.
            </div>
          ) : (
            <>
              <div className="metric-grid" style={{ marginBottom: 0 }}>
                {activeDept.metrics.map((m) => (
                  <div className="metric-card" key={m.label}>
                    <div className="metric-top">
                      <span>{m.label}</span>
                      <ShieldCheck size={14} color="var(--gold-dark)" />
                    </div>
                    <div className="metric-value">
                      {m.label.includes("INR") ? formatInrAmount(String(m.value)) : m.value}
                    </div>
                  </div>
                ))}
              </div>

              {reconciliation && (activeDept.code === "finance" || activeDept.code === "executive") && (
                <div
                  style={{
                    padding: 14,
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--line)",
                    background: "var(--paper-2)",
                    display: "grid",
                    gap: 6,
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>Payment Reconciliation Report ({niceDate(reconciliation.executedAt)})</strong>
                    <span className={`badge ${reconciliation.integrityStatus === "healthy" ? "badge--success" : "badge--danger"}`}>
                      {reconciliation.integrityStatus}
                    </span>
                  </div>
                  <div>
                    Executed By: <strong>{reconciliation.executedByRole}</strong>
                    {reconciliation.functionalRole ? ` (${reconciliation.functionalRole})` : ""} · Captured:{" "}
                    <strong>{formatInrAmount(String(reconciliation.capturedPaymentsTotalInr))}</strong> ({reconciliation.capturedPaymentsCount}) · Approved Refunds:{" "}
                    <strong>{formatInrAmount(String(reconciliation.approvedRefundsTotalInr))}</strong> · Refund Ceiling Anomalies:{" "}
                    <strong>{reconciliation.refundCeilingAnomaliesCount}</strong> · Unverified Webhooks:{" "}
                    <strong>{reconciliation.unverifiedWebhookEventsCount}</strong>
                  </div>
                </div>
              )}

              {/* Log Report / Workflow Escalation */}
              {activeDept.canManage && (
                <form
                  onSubmit={handleCreateWorkflow}
                  style={{
                    display: "grid",
                    gap: 10,
                    padding: 14,
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    background: "var(--paper-2)",
                  }}
                >
                  <strong style={{ fontSize: 13 }}>
                    <FilePlus2 size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
                    Log {activeDept.label} Head Report / Operational Workflow
                  </strong>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8 }}>
                    <input
                      required
                      minLength={4}
                      placeholder="Workflow or report title..."
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      style={{ padding: "7px 10px", borderRadius: "var(--radius)", border: "1px solid var(--line)" }}
                    />
                    <select className="select" value={newType} onChange={(e) => setNewType(e.target.value)} aria-label="Workflow type">
                      <option value="report">Department Report</option>
                      <option value="escalation">Operational Escalation</option>
                      <option value="settlement_review">Settlement Review</option>
                      <option value="refund_escalation">Refund Escalation</option>
                      <option value="operational_takeover">Head Unavailable Takeover</option>
                      <option value="security_action">Security Action</option>
                      <option value="strategy_initiative">Strategy Initiative</option>
                    </select>
                    <select className="select" value={newPriority} onChange={(e) => setNewPriority(e.target.value)} aria-label="Workflow priority">
                      <option value="low">Low</option>
                      <option value="normal">Normal</option>
                      <option value="high">High</option>
                      <option value="critical">Critical</option>
                    </select>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={!headAvailable}
                        onChange={(e) => setHeadAvailable(!e.target.checked)}
                      />
                      Department Head Offline
                    </label>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <input
                      required
                      minLength={5}
                      placeholder="Report findings, blockage details, or operational summary..."
                      value={newSummary}
                      onChange={(e) => setNewSummary(e.target.value)}
                      style={{ flex: 1, minWidth: 220, padding: "7px 10px", borderRadius: "var(--radius)", border: "1px solid var(--line)" }}
                    />
                    <button type="submit" disabled={creating} className="button button--gold button--sm">
                      {creating ? "Recording..." : "Add Department Record"}
                    </button>
                  </div>
                </form>
              )}

              {/* Workflows & Founder Override Table */}
              <div>
                <h3 style={{ fontSize: 15, marginBottom: 10 }}>
                  {activeDept.label} Reports &amp; Workflows ({activeDept.workflows.length})
                </h3>
                {activeDept.workflows.length === 0 ? (
                  <p style={{ color: "var(--muted)", margin: 0 }}>No open workflows or escalations logged for {activeDept.label} yet.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Title &amp; Summary</th>
                          <th>Head Status</th>
                          <th>Status &amp; Attribution</th>
                          <th>Founder Override / Resolution</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeDept.workflows.map((wf) => (
                          <tr key={wf.id}>
                            <td>
                              <strong>{wf.title}</strong>
                              <small style={{ display: "block", color: "var(--muted)" }}>
                                {wf.workflowType} · {wf.priority} · {niceDate(wf.createdAt)}
                              </small>
                              <div style={{ fontSize: 12, marginTop: 4 }}>{wf.summary}</div>
                            </td>
                            <td>
                              <span className={`badge ${wf.headAvailable ? "badge--info" : "badge--warning"}`}>
                                {wf.headAvailable ? "Head Online" : "Head Offline"}
                              </span>
                              <small style={{ display: "block", color: "var(--muted)", marginTop: 4 }}>
                                {wf.assignedHeadRole || activeDept.headTitle}
                              </small>
                            </td>
                            <td>
                              <span className={`badge ${wf.status === "resolved" ? "badge--success" : wf.status === "taken_over" ? "badge--gold" : "badge--info"}`}>
                                {wf.status}
                              </span>
                              {wf.takenOverByRole && (
                                <small style={{ display: "block", color: "var(--muted)", marginTop: 4 }}>
                                  Override: {wf.takenOverByRole} ({wf.takenOverFunctionalRole})
                                </small>
                              )}
                              {wf.resolutionNotes && (
                                <small style={{ display: "block", color: "var(--green)", marginTop: 4 }}>
                                  {wf.resolutionNotes}
                                </small>
                              )}
                            </td>
                            <td>
                              {wf.status !== "resolved" && wf.status !== "closed" ? (
                                <div style={{ display: "grid", gap: 6, minWidth: 230 }}>
                                  <input
                                    placeholder="Override or resolution audit note..."
                                    value={reasonById[wf.id] ?? ""}
                                    onChange={(e) =>
                                      setReasonById((prev) => ({ ...prev, [wf.id]: e.target.value }))
                                    }
                                    style={{ padding: "5px 8px", fontSize: 12, borderRadius: "var(--radius)", border: "1px solid var(--line)" }}
                                  />
                                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                    {activeDept.canOverride && wf.status !== "taken_over" && (
                                      <button
                                        type="button"
                                        disabled={busyId === wf.id}
                                        className="button button--gold button--sm"
                                        onClick={() => void handleFounderOverride(wf.id)}
                                      >
                                        <Zap size={12} /> Founder Override
                                      </button>
                                    )}
                                    {activeDept.canManage && (
                                      <button
                                        type="button"
                                        disabled={busyId === wf.id}
                                        className="button button--light button--sm"
                                        onClick={() => void handleResolveWorkflow(wf.id)}
                                      >
                                        <CheckCircle2 size={12} /> Resolve
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <span style={{ fontSize: 12, color: "var(--muted)" }}>
                                  Resolved {wf.resolvedAt ? niceDate(wf.resolvedAt) : ""}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Independent Attribution Notice */}
      <div className="panel">
        <div className="panel-body" style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5, color: "var(--muted)" }}>
          <ShieldAlert size={16} color="var(--gold-dark)" />
          <span>
            Every Founder Override, refund approval, settlement verification, and reconciliation is stamped with the acting founder&apos;s UUID, distinct role code (<code>founder_ceo</code> or <code>founder_cto</code>), and assurance level in PostgreSQL <code>audit_logs</code>.
          </span>
        </div>
      </div>
    </div>
  );
}
