"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Boxes,
  Check,
  History,
  Lock,
  PackageCheck,
  Save,
  X,
} from "lucide-react";
import {
  adjustProductInventoryAction,
  getProductInventoryDetailAction,
  transferBranchInventoryAction,
  updateProductInventorySettingsAction,
} from "@/actions/inventory";
import {
  formatAvailabilityLabel,
  formatMovementTypeLabel,
  formatProductStatusLabel,
  formatStockModeLabel,
  niceDate,
} from "@/lib/catalogue/formatters";
import type { InventoryAdjustmentAction } from "@/lib/inventory/schemas";
import type {
  ProductInventoryWorkspaceDTO,
  ProductStockMode,
} from "@/lib/inventory/types";

export interface SellerInventoryModalProps {
  open: boolean;
  productId: string | null;
  activeShopId: string;
  canUpdateInventory: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  showToast: (msg: string, tone?: "success" | "error" | "info") => void;
}

const UNASSIGNED_POOL_VALUE = "__unassigned__";

const ADJUSTMENT_ACTION_OPTIONS: Array<{
  value: InventoryAdjustmentAction;
  label: string;
  helper: string;
}> = [
  { value: "restock", label: "Restock / New Intake (+Qty)", helper: "Adds positive stock to location" },
  { value: "manual_set", label: "Stock Count Override (=Qty)", helper: "Sets exact physical on-hand count (0+)" },
  { value: "manual_delta", label: "Manual Correction (+/-Qty)", helper: "Applies signed adjustment (non-zero integer)" },
  { value: "damage_loss", label: "Damage / Loss Write-off (-Qty)", helper: "Reduces on-hand count cleanly" },
  { value: "reservation_hold", label: "Showroom Hold (+Reserved)", helper: "Holds available stock for client viewing" },
  { value: "reservation_release", label: "Release Hold (-Reserved)", helper: "Returns reserved units to available stock" },
];

const STOCK_MODE_OPTIONS: Array<{ value: ProductStockMode; label: string }> = [
  { value: "standard", label: "Tracked Physical Stock" },
  { value: "made_to_order", label: "Made to Order" },
  { value: "custom_order", label: "Custom Order" },
  { value: "on_enquiry", label: "Available on Enquiry" },
  { value: "unquantified", label: "Showroom Display (Unquantified)" },
];

export function SellerInventoryModal({
  open,
  productId,
  activeShopId,
  canUpdateInventory,
  onClose,
  onUpdated,
  showToast,
}: SellerInventoryModalProps) {
  const [workspace, setWorkspace] = useState<ProductInventoryWorkspaceDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Stock mode form
  const [stockModeInput, setStockModeInput] = useState<ProductStockMode>("standard");
  const [stockModeReason, setStockModeReason] = useState("");
  const [savingMode, setSavingMode] = useState(false);

  // Adjustment form
  const [adjLocation, setAdjLocation] = useState<string>(UNASSIGNED_POOL_VALUE);
  const [adjAction, setAdjAction] = useState<InventoryAdjustmentAction>("restock");
  const [adjQuantity, setAdjQuantity] = useState("1");
  const [adjThreshold, setAdjThreshold] = useState("");
  const [adjBin, setAdjBin] = useState("");
  const [adjRefCode, setAdjRefCode] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [savingAdj, setSavingAdj] = useState(false);

  // Transfer form
  const [trfFrom, setTrfFrom] = useState<string>(UNASSIGNED_POOL_VALUE);
  const [trfTo, setTrfTo] = useState<string>("");
  const [trfQuantity, setTrfQuantity] = useState("1");
  const [trfRefCode, setTrfRefCode] = useState("");
  const [trfReason, setTrfReason] = useState("");
  const [savingTransfer, setSavingTransfer] = useState(false);

  function syncFormsFromWorkspace(ws: ProductInventoryWorkspaceDTO) {
    setStockModeInput(ws.summary.stockMode);
    const defaultLoc =
      ws.items[0]?.branchId ??
      ws.branches.find((b) => b.status === "active")?.id ??
      UNASSIGNED_POOL_VALUE;
    setAdjLocation(defaultLoc);
    const matchedItem = ws.items.find((i) => (i.branchId ?? UNASSIGNED_POOL_VALUE) === defaultLoc);
    setAdjThreshold(
      matchedItem?.lowStockThreshold !== null && matchedItem?.lowStockThreshold !== undefined
        ? String(matchedItem.lowStockThreshold)
        : ""
    );
    setAdjBin(matchedItem?.binLocation ?? "");

    const firstSourceWithStock = ws.items.find((i) => i.quantityAvailable > 0);
    const sourceVal = firstSourceWithStock?.branchId ?? UNASSIGNED_POOL_VALUE;
    setTrfFrom(sourceVal);

    const activeBranchDest = ws.branches.find(
      (b) => b.status === "active" && b.id !== sourceVal
    );
    setTrfTo(
      activeBranchDest?.id ?? (sourceVal !== UNASSIGNED_POOL_VALUE ? UNASSIGNED_POOL_VALUE : "")
    );
  }

  async function reloadWorkspace(currentShopId: string, currentProductId: string) {
    const res = await getProductInventoryDetailAction(currentShopId, currentProductId);
    if (!res.success) {
      setLoadError(res.error.message || "Could not load inventory ledger.");
      return;
    }
    setWorkspace(res.data);
    setLoadError(null);
    setStockModeInput(res.data.summary.stockMode);
  }

  useEffect(() => {
    if (!open || !productId || !activeShopId) {
      setWorkspace(null);
      setLoadError(null);
      setActionError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setActionError(null);

    getProductInventoryDetailAction(activeShopId, productId)
      .then((res) => {
        if (cancelled) return;
        setLoading(false);
        if (res.success) {
          setWorkspace(res.data);
          syncFormsFromWorkspace(res.data);
        } else {
          setLoadError(res.error.message || "Could not load inventory ledger.");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false);
          setLoadError("Unexpected error loading inventory details.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, productId, activeShopId]);

  const activeBranches = useMemo(
    () => (workspace?.branches ?? []).filter((b) => b.status === "active"),
    [workspace]
  );

  const selectedAdjBranch = useMemo(() => {
    if (!workspace || adjLocation === UNASSIGNED_POOL_VALUE) return null;
    return workspace.branches.find((b) => b.id === adjLocation) ?? null;
  }, [workspace, adjLocation]);

  const adjustmentLocationOptions = useMemo(() => {
    if (!workspace) return [];
    const opts: Array<{ value: string; label: string; isInactive: boolean }> = [
      { value: UNASSIGNED_POOL_VALUE, label: "Unassigned Showroom Pool", isInactive: false },
    ];
    for (const b of workspace.branches) {
      const hasRow = workspace.items.some((i) => i.branchId === b.id);
      if (b.status === "active" || hasRow) {
        opts.push({
          value: b.id,
          label: `${b.name}${b.locality ? ` (${b.locality})` : ""}${
            b.status === "inactive" ? " [INACTIVE — Restock Blocked]" : ""
          }`,
          isInactive: b.status === "inactive",
        });
      }
    }
    return opts;
  }, [workspace]);

  const transferSourceOptions = useMemo(() => {
    if (!workspace) return [];
    const opts: Array<{ value: string; label: string; available: number }> = [];
    for (const item of workspace.items) {
      opts.push({
        value: item.branchId ?? UNASSIGNED_POOL_VALUE,
        label: `${item.branchName || "Unassigned Showroom Pool"}${
          item.branchStatus === "inactive" ? " [Inactive]" : ""
        } (${item.quantityAvailable} avail.)`,
        available: item.quantityAvailable,
      });
    }
    if (opts.length === 0) {
      opts.push({ value: UNASSIGNED_POOL_VALUE, label: "Unassigned Showroom Pool (0 avail.)", available: 0 });
    }
    return opts;
  }, [workspace]);

  const transferDestOptions = useMemo(() => {
    if (!workspace) return [];
    const opts: Array<{ value: string; label: string }> = [];
    if (trfFrom !== UNASSIGNED_POOL_VALUE) {
      opts.push({ value: UNASSIGNED_POOL_VALUE, label: "Unassigned Showroom Pool" });
    }
    for (const b of activeBranches) {
      if (b.id !== trfFrom) {
        opts.push({
          value: b.id,
          label: `${b.name}${b.locality ? ` (${b.locality})` : ""}`,
        });
      }
    }
    return opts;
  }, [workspace, activeBranches, trfFrom]);

  if (!open || !productId) return null;

  function prefillAdjustmentForLocation(locationValue: string) {
    setAdjLocation(locationValue);
    const row = workspace?.items.find(
      (i) => (i.branchId ?? UNASSIGNED_POOL_VALUE) === locationValue
    );
    setAdjThreshold(
      row?.lowStockThreshold !== null && row?.lowStockThreshold !== undefined
        ? String(row.lowStockThreshold)
        : ""
    );
    setAdjBin(row?.binLocation ?? "");
  }

  async function handleSaveStockMode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!workspace || !canUpdateInventory) return;
    setActionError(null);
    setSavingMode(true);
    const res = await updateProductInventorySettingsAction(activeShopId, workspace.product.id, {
      stockMode: stockModeInput,
      trackInventory: stockModeInput === "standard",
      reason: stockModeReason.trim() || undefined,
    });
    setSavingMode(false);

    if (!res.success) {
      const msg = res.error.message || "Could not update stock mode.";
      setActionError(msg);
      showToast(msg, "error");
      return;
    }

    showToast(`Stock tracking mode set to '${formatStockModeLabel(res.data.stockMode)}'.`, "success");
    setStockModeReason("");
    await reloadWorkspace(activeShopId, workspace.product.id);
    await onUpdated();
  }

  async function handleSubmitAdjustment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!workspace || !canUpdateInventory) return;
    setActionError(null);

    const parsedQty = Number(adjQuantity.trim());
    if (!Number.isInteger(parsedQty)) {
      const msg = "Stock quantity must be a whole integer.";
      setActionError(msg);
      showToast(msg, "error");
      return;
    }

    let parsedThreshold: number | null | undefined = undefined;
    if (adjThreshold.trim() !== "") {
      const tNum = Number(adjThreshold.trim());
      if (!Number.isInteger(tNum) || tNum < 0) {
        const msg = "Low-stock threshold must be a whole number >= 0.";
        setActionError(msg);
        showToast(msg, "error");
        return;
      }
      parsedThreshold = tNum;
    } else {
      parsedThreshold = null;
    }

    setSavingAdj(true);
    const res = await adjustProductInventoryAction(activeShopId, workspace.product.id, {
      branchId: adjLocation === UNASSIGNED_POOL_VALUE ? null : adjLocation,
      action: adjAction,
      quantity: parsedQty,
      reason: adjReason.trim(),
      referenceCode: adjRefCode.trim() || null,
      lowStockThreshold: parsedThreshold,
      binLocation: adjBin.trim() || null,
    });
    setSavingAdj(false);

    if (!res.success) {
      const msg = res.error.details?.[0]?.message || res.error.message || "Inventory adjustment rejected.";
      setActionError(msg);
      showToast(msg, "error");
      return;
    }

    showToast(
      `Recorded inventory movement (${res.data.movement.quantityDelta >= 0 ? "+" : ""}${res.data.movement.quantityDelta} on-hand).`,
      "success"
    );
    setAdjReason("");
    setAdjRefCode("");
    await reloadWorkspace(activeShopId, workspace.product.id);
    await onUpdated();
  }

  async function handleSubmitTransfer(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!workspace || !canUpdateInventory) return;
    setActionError(null);

    const parsedQty = Number(trfQuantity.trim());
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      const msg = "Transfer quantity must be a positive integer.";
      setActionError(msg);
      showToast(msg, "error");
      return;
    }

    if (!trfTo) {
      const msg = "Select a valid active destination location.";
      setActionError(msg);
      showToast(msg, "error");
      return;
    }

    setSavingTransfer(true);
    const res = await transferBranchInventoryAction(activeShopId, workspace.product.id, {
      fromBranchId: trfFrom === UNASSIGNED_POOL_VALUE ? null : trfFrom,
      toBranchId: trfTo === UNASSIGNED_POOL_VALUE ? null : trfTo,
      quantity: parsedQty,
      reason: trfReason.trim(),
      referenceCode: trfRefCode.trim() || null,
    });
    setSavingTransfer(false);

    if (!res.success) {
      const msg = res.error.details?.[0]?.message || res.error.message || "Branch transfer rejected.";
      setActionError(msg);
      showToast(msg, "error");
      return;
    }

    showToast(`Transferred ${parsedQty} unit(s) cleanly across showroom locations.`, "success");
    setTrfReason("");
    setTrfRefCode("");
    await reloadWorkspace(activeShopId, workspace.product.id);
    await onUpdated();
  }

  const isRestockingInactiveBranch =
    selectedAdjBranch?.status === "inactive" &&
    (adjAction === "restock" || (adjAction === "manual_delta" && Number(adjQuantity) > 0));

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !savingAdj && !savingTransfer && !savingMode) {
          onClose();
        }
      }}
    >
      <div
        className="modal-card"
        style={{ width: "min(960px, 100%)", maxHeight: "92vh", overflowY: "auto" }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="inventory-modal-title"
      >
        <div className="modal-header">
          <div>
            <div className="hero-eyebrow">Showroom Stock &amp; Branch Ledger (Pricing Isolated)</div>
            <h2 id="inventory-modal-title">
              {workspace ? workspace.product.title : "Loading Inventory Ledger..."}
            </h2>
            {workspace && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6, alignItems: "center" }}>
                {workspace.product.sku && (
                  <span className="badge badge--gold">SKU: {workspace.product.sku}</span>
                )}
                <span className="badge badge--info">
                  {formatProductStatusLabel(workspace.product.status)}
                </span>
                <span className="badge badge--info">
                  {formatAvailabilityLabel(workspace.product.availabilityStatus)}
                </span>
                <span className="badge badge--gold">
                  {formatStockModeLabel(workspace.summary.stockMode)}
                </span>
              </div>
            )}
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close inventory modal">
            <X size={17} />
          </button>
        </div>

        {loading && !workspace ? (
          <div style={{ padding: 28, textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
            Loading multi-branch inventory snapshot &amp; movement ledger...
          </div>
        ) : loadError ? (
          <div
            style={{
              background: "var(--red-soft)",
              border: "1px solid var(--red)",
              color: "var(--red)",
              borderRadius: "var(--radius)",
              padding: "12px 14px",
              fontSize: 12.5,
            }}
          >
            {loadError}
          </div>
        ) : workspace ? (
          <div style={{ display: "grid", gap: 18 }}>
            {!canUpdateInventory && (
              <div className="inline-note">
                <Lock size={13} style={{ display: "inline", marginRight: 6 }} />
                <strong>View-Only Inventory Access:</strong> You have <code>inventory.read</code> access.
                Only showroom owners or members granted <code>inventory.update</code> can record stock
                adjustments, branch transfers, or tracking-mode changes.
              </div>
            )}

            {actionError && (
              <div
                role="alert"
                style={{
                  background: "var(--red-soft)",
                  border: "1px solid var(--red)",
                  color: "var(--red)",
                  borderRadius: "var(--radius)",
                  padding: "10px 14px",
                  fontSize: 12.5,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                <span>{actionError}</span>
              </div>
            )}

            {/* KPI Summary Row */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                gap: 10,
              }}
            >
              <div className="metric-card" style={{ padding: 12 }}>
                <div className="metric-top">
                  <span>On Hand</span>
                  <Boxes size={14} />
                </div>
                <div className="metric-value" style={{ fontSize: 24 }}>
                  {workspace.summary.totalOnHand}
                </div>
                <div className="metric-foot">Physical showroom units</div>
              </div>

              <div className="metric-card" style={{ padding: 12 }}>
                <div className="metric-top">
                  <span>Reserved</span>
                  <Lock size={14} />
                </div>
                <div className="metric-value" style={{ fontSize: 24 }}>
                  {workspace.summary.totalReserved}
                </div>
                <div className="metric-foot">Client showroom holds</div>
              </div>

              <div className="metric-card" style={{ padding: 12 }}>
                <div className="metric-top">
                  <span>Available</span>
                  <PackageCheck size={14} />
                </div>
                <div className="metric-value" style={{ fontSize: 24 }}>
                  {workspace.summary.totalAvailable}
                </div>
                <div className="metric-foot">
                  Default low-stock threshold: {workspace.policy.lowStockThresholdDefault}
                </div>
              </div>

              <div className="metric-card" style={{ padding: 12 }}>
                <div className="metric-top">
                  <span>Stock Locations</span>
                  <ArrowRightLeft size={14} />
                </div>
                <div className="metric-value" style={{ fontSize: 24 }}>
                  {workspace.summary.locationCount}
                </div>
                <div className="metric-foot">
                  {workspace.summary.branchCount} branch · Pool {workspace.summary.unassignedAvailable} avail.
                </div>
              </div>
            </div>

            {/* Tracking Mode Selector */}
            <form
              onSubmit={handleSaveStockMode}
              style={{
                background: "var(--paper-2)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
                padding: "12px 14px",
                display: "flex",
                gap: 10,
                flexWrap: "wrap",
                alignItems: "flex-end",
              }}
            >
              <div className="form-field" style={{ flex: "1 1 220px" }}>
                <label htmlFor="inv-stock-mode">Inventory Tracking Mode</label>
                <select
                  id="inv-stock-mode"
                  disabled={!canUpdateInventory || savingMode}
                  value={stockModeInput}
                  onChange={(e) => setStockModeInput(e.target.value as ProductStockMode)}
                >
                  {STOCK_MODE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field" style={{ flex: "1 1 220px" }}>
                <label htmlFor="inv-mode-reason">Mode Change Note (Optional)</label>
                <input
                  id="inv-mode-reason"
                  maxLength={300}
                  disabled={!canUpdateInventory || savingMode}
                  placeholder="Reason if switching stock tracking mode..."
                  value={stockModeReason}
                  onChange={(e) => setStockModeReason(e.target.value)}
                />
              </div>
              {canUpdateInventory && (
                <button
                  type="submit"
                  className="button button--light button--sm"
                  disabled={savingMode || stockModeInput === workspace.summary.stockMode}
                >
                  <Save size={13} /> {savingMode ? "Saving..." : "Update Mode"}
                </button>
              )}
            </form>

            {!workspace.summary.trackInventory && (
              <div className="inline-note">
                <strong>Non-Tracked Listing ({formatStockModeLabel(workspace.summary.stockMode)}):</strong>{" "}
                Physical quantity adjustments and branch transfers are disabled for non-tracked modes while
                all historical ledger records remain preserved. Switch back to{" "}
                <em>Tracked Physical Stock</em> above to resume quantity management.
              </div>
            )}

            {/* Location Breakdown Table */}
            <div style={{ border: "1px solid var(--line)", borderRadius: "var(--radius)", overflow: "hidden" }}>
              <div
                style={{
                  padding: "10px 14px",
                  background: "var(--paper-2)",
                  borderBottom: "1px solid var(--line)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                <span>Location Stock Snapshot</span>
                <span style={{ fontSize: 11, fontWeight: 500, color: "var(--muted)" }}>
                  Stock updates never recalculate pricing or issued quotations
                </span>
              </div>
              {workspace.items.length === 0 ? (
                <div style={{ padding: 16, fontSize: 12.5, color: "var(--muted)" }}>
                  No location stock rows recorded yet. Use the <strong>Adjust Physical Stock</strong> form
                  below to initialize opening inventory for the unassigned showroom pool or a physical branch.
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Location</th>
                        <th>On Hand</th>
                        <th>Reserved</th>
                        <th>Available</th>
                        <th>Threshold</th>
                        <th>Bin</th>
                        <th>Health</th>
                        {canUpdateInventory && workspace.summary.trackInventory && <th>Quick Fill</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {workspace.items.map((item) => {
                        const locKey = item.branchId ?? UNASSIGNED_POOL_VALUE;
                        return (
                          <tr key={item.id}>
                            <td>
                              <strong>{item.branchName || "Unassigned Showroom Pool"}</strong>
                              {item.branchStatus === "inactive" && (
                                <span
                                  className="badge badge--danger"
                                  style={{ marginLeft: 6, fontSize: 9.5 }}
                                >
                                  Inactive Branch
                                </span>
                              )}
                            </td>
                            <td>{item.quantityOnHand}</td>
                            <td>{item.quantityReserved}</td>
                            <td>
                              <strong>{item.quantityAvailable}</strong>
                            </td>
                            <td>
                              {item.effectiveLowStockThreshold}
                              {item.lowStockThreshold === null ? " (default)" : ""}
                            </td>
                            <td>{item.binLocation || "—"}</td>
                            <td>
                              {item.isOutOfStock ? (
                                <span className="badge badge--danger">Out of Stock</span>
                              ) : item.isLowStock ? (
                                <span className="badge badge--warning">Low Stock</span>
                              ) : (
                                <span className="badge badge--success">In Stock</span>
                              )}
                            </td>
                            {canUpdateInventory && workspace.summary.trackInventory && (
                              <td>
                                <div style={{ display: "flex", gap: 6 }}>
                                  <button
                                    type="button"
                                    className="button button--light button--sm"
                                    onClick={() => prefillAdjustmentForLocation(locKey)}
                                  >
                                    Adjust
                                  </button>
                                  {item.quantityAvailable > 0 && (
                                    <button
                                      type="button"
                                      className="button button--quiet button--sm"
                                      onClick={() => {
                                        setTrfFrom(locKey);
                                        if (trfTo === locKey) {
                                          const alt =
                                            locKey !== UNASSIGNED_POOL_VALUE
                                              ? UNASSIGNED_POOL_VALUE
                                              : activeBranches[0]?.id ?? "";
                                          setTrfTo(alt);
                                        }
                                      }}
                                    >
                                      Transfer Out
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Dual Forms: Adjustment & Intra-Shop Branch Transfer */}
            {canUpdateInventory && workspace.summary.trackInventory && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                  gap: 16,
                }}
              >
                {/* Adjust Physical Stock */}
                <form
                  onSubmit={handleSubmitAdjustment}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: 16,
                    background: "var(--paper)",
                  }}
                >
                  <strong style={{ fontSize: 13.5, display: "block", marginBottom: 10 }}>
                    Adjust Physical Stock &amp; Holds
                  </strong>
                  <div className="form-grid">
                    <div className="form-field form-field--full">
                      <label htmlFor="adj-loc">Target Location *</label>
                      <select
                        id="adj-loc"
                        disabled={savingAdj}
                        value={adjLocation}
                        onChange={(e) => prefillAdjustmentForLocation(e.target.value)}
                      >
                        {adjustmentLocationOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="adj-action">Operation *</label>
                      <select
                        id="adj-action"
                        disabled={savingAdj}
                        value={adjAction}
                        onChange={(e) => setAdjAction(e.target.value as InventoryAdjustmentAction)}
                      >
                        {ADJUSTMENT_ACTION_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="adj-qty">Quantity (Whole Integer) *</label>
                      <input
                        id="adj-qty"
                        type="number"
                        step="1"
                        required
                        disabled={savingAdj}
                        value={adjQuantity}
                        onChange={(e) => setAdjQuantity(e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="adj-threshold">Location Low-Stock Threshold</label>
                      <input
                        id="adj-threshold"
                        type="number"
                        min="0"
                        step="1"
                        disabled={savingAdj}
                        placeholder={`Default (${workspace.policy.lowStockThresholdDefault})`}
                        value={adjThreshold}
                        onChange={(e) => setAdjThreshold(e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="adj-bin">Vault / Showcase Bin</label>
                      <input
                        id="adj-bin"
                        maxLength={120}
                        disabled={savingAdj}
                        placeholder="e.g. Safe-B2 / Case-04"
                        value={adjBin}
                        onChange={(e) => setAdjBin(e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="adj-ref">Reference / Voucher #</label>
                      <input
                        id="adj-ref"
                        maxLength={120}
                        disabled={savingAdj}
                        placeholder="e.g. GRN-2026-14"
                        value={adjRefCode}
                        onChange={(e) => setAdjRefCode(e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="adj-reason">Mandatory Audit Reason *</label>
                      <input
                        id="adj-reason"
                        required
                        minLength={3}
                        maxLength={500}
                        disabled={savingAdj}
                        placeholder="Why stock changed..."
                        value={adjReason}
                        onChange={(e) => setAdjReason(e.target.value)}
                      />
                    </div>
                  </div>

                  {isRestockingInactiveBranch && (
                    <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--red)" }}>
                      Restocking an inactive branch is disabled. Reactivate the branch first or transfer
                      existing units out to an active branch.
                    </div>
                  )}

                  <div className="form-actions" style={{ marginTop: 14 }}>
                    <button
                      type="submit"
                      className="button button--gold button--sm"
                      disabled={savingAdj || isRestockingInactiveBranch}
                    >
                      <Check size={13} /> {savingAdj ? "Recording..." : "Record Stock Movement"}
                    </button>
                  </div>
                </form>

                {/* Transfer Between Showroom Locations */}
                <form
                  onSubmit={handleSubmitTransfer}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: 16,
                    background: "var(--paper)",
                  }}
                >
                  <strong style={{ fontSize: 13.5, display: "block", marginBottom: 10 }}>
                    Intra-Showroom Stock Transfer
                  </strong>
                  <div className="form-grid">
                    <div className="form-field form-field--full">
                      <label htmlFor="trf-from">Source Location *</label>
                      <select
                        id="trf-from"
                        disabled={savingTransfer}
                        value={trfFrom}
                        onChange={(e) => {
                          const nextFrom = e.target.value;
                          setTrfFrom(nextFrom);
                          if (trfTo === nextFrom) {
                            const alt =
                              nextFrom !== UNASSIGNED_POOL_VALUE
                                ? UNASSIGNED_POOL_VALUE
                                : activeBranches.find((b) => b.id !== nextFrom)?.id ?? "";
                            setTrfTo(alt);
                          }
                        }}
                      >
                        {transferSourceOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-field form-field--full">
                      <label htmlFor="trf-to">Active Destination Location *</label>
                      <select
                        id="trf-to"
                        disabled={savingTransfer}
                        value={trfTo}
                        onChange={(e) => setTrfTo(e.target.value)}
                      >
                        {transferDestOptions.length === 0 ? (
                          <option value="">No active destination branches available</option>
                        ) : (
                          transferDestOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))
                        )}
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="trf-qty">Transfer Quantity *</label>
                      <input
                        id="trf-qty"
                        type="number"
                        min="1"
                        step="1"
                        required
                        disabled={savingTransfer}
                        value={trfQuantity}
                        onChange={(e) => setTrfQuantity(e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="trf-ref">Transfer Challan / Ref #</label>
                      <input
                        id="trf-ref"
                        maxLength={120}
                        disabled={savingTransfer}
                        placeholder="Optional ref (auto-generated if blank)"
                        value={trfRefCode}
                        onChange={(e) => setTrfRefCode(e.target.value)}
                      />
                    </div>

                    <div className="form-field form-field--full">
                      <label htmlFor="trf-reason">Mandatory Transfer Reason *</label>
                      <input
                        id="trf-reason"
                        required
                        minLength={3}
                        maxLength={500}
                        disabled={savingTransfer}
                        placeholder="e.g. Moving display stock to Flagship branch"
                        value={trfReason}
                        onChange={(e) => setTrfReason(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="form-actions" style={{ marginTop: 14 }}>
                    <button
                      type="submit"
                      className="button button--light button--sm"
                      disabled={savingTransfer || !trfTo || workspace.items.length === 0}
                    >
                      <ArrowRightLeft size={13} />{" "}
                      {savingTransfer ? "Transferring..." : "Execute Branch Transfer"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Immutable Ledger History */}
            <div style={{ border: "1px solid var(--line)", borderRadius: "var(--radius)", overflow: "hidden" }}>
              <div
                style={{
                  padding: "10px 14px",
                  background: "var(--paper-2)",
                  borderBottom: "1px solid var(--line)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <History size={14} /> Append-Only Stock Movement Ledger ({workspace.movements.length})
                </span>
                <span style={{ fontSize: 11, fontWeight: 500, color: "var(--muted)" }}>
                  Database-enforced immutable audit trail
                </span>
              </div>

              {workspace.movements.length === 0 ? (
                <div style={{ padding: 14, fontSize: 12.5, color: "var(--muted)" }}>
                  No stock movements recorded yet for this jewellery piece.
                </div>
              ) : (
                <div className="table-wrap" style={{ maxHeight: 280, overflowY: "auto" }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Event</th>
                        <th>Location</th>
                        <th>Delta</th>
                        <th>Before &rarr; After</th>
                        <th>Reason &amp; Reference</th>
                        <th>Actor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workspace.movements.map((m) => (
                        <tr key={m.id}>
                          <td style={{ whiteSpace: "nowrap" }}>{niceDate(m.createdAt)}</td>
                          <td>
                            <span className="badge badge--info">
                              {formatMovementTypeLabel(m.movementType)}
                            </span>
                          </td>
                          <td>{m.branchName || "Unassigned Pool"}</td>
                          <td>
                            {m.quantityDelta !== 0 && (
                              <strong
                                style={{
                                  color: m.quantityDelta > 0 ? "var(--green)" : "var(--red)",
                                  display: "block",
                                }}
                              >
                                {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta} on-hand
                              </strong>
                            )}
                            {m.reservedDelta !== 0 && (
                              <span style={{ fontSize: 11, color: "var(--gold-dark)", display: "block" }}>
                                {m.reservedDelta > 0 ? `+${m.reservedDelta}` : m.reservedDelta} reserved
                              </span>
                            )}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            On-hand: {m.beforeOnHand} &rarr; {m.afterOnHand}
                            {(m.beforeReserved > 0 || m.afterReserved > 0) && (
                              <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
                                Res: {m.beforeReserved} &rarr; {m.afterReserved}
                              </div>
                            )}
                          </td>
                          <td>
                            <div style={{ fontSize: 12 }}>{m.reason}</div>
                            {m.referenceCode && (
                              <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
                                Ref: <code>{m.referenceCode}</code>
                              </div>
                            )}
                          </td>
                          <td>{m.actorName || "Showroom User"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

