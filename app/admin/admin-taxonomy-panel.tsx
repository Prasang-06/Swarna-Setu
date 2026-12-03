"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Check, Layers, Plus, Power, Sliders, Trash2 } from "lucide-react";
import { ErrorState } from "@/components/ui/error-state";
import {
  createAttributeDefinitionAction,
  createTaxonomyCategoryAction,
  deleteTaxonomyCategoryAction,
  removeCategoryAttributeBindingAction,
  setAttributeOptionStatusAction,
  setTaxonomyCategoryStatusAction,
  updateAttributeDefinitionAction,
  upsertAttributeOptionAction,
  upsertCategoryAttributeBindingAction,
  type AdminTaxonomyWorkspaceDTO,
} from "@/actions/taxonomy";
import {
  ATTRIBUTE_DATA_TYPES,
  ATTRIBUTE_GROUPS,
  ATTRIBUTE_GROUP_LABELS,
  type AttributeDataType,
  type AttributeGroup,
  type TaxonomyLevel,
  type TaxonomyNodeDTO,
} from "@/lib/taxonomy/types";
import { resolveEffectiveAttributesForNode } from "@/lib/taxonomy/tree";

interface AdminTaxonomyPanelProps {
  workspace: AdminTaxonomyWorkspaceDTO | null;
  error: string | null;
  onRefresh: () => Promise<void>;
  showToast: (msg: string, tone?: "success" | "error" | "info") => void;
}

export function AdminTaxonomyPanel({
  workspace,
  error,
  onRefresh,
  showToast,
}: AdminTaxonomyPanelProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [busyAction, setBusyAction] = useState(false);

  // Create Taxonomy Node Form
  const [catName, setCatName] = useState("");
  const [catSlug, setCatSlug] = useState("");
  const [catLevel, setCatLevel] = useState<TaxonomyLevel>("subcategory");
  const [catParentId, setCatParentId] = useState("");
  const [catSortOrder, setCatSortOrder] = useState("100");
  const [catDesc, setCatDesc] = useState("");

  // Create Attribute Definition Form
  const [attrCode, setAttrCode] = useState("");
  const [attrLabel, setAttrLabel] = useState("");
  const [attrGroup, setAttrGroup] = useState<AttributeGroup>("characteristics");
  const [attrType, setAttrType] = useState<AttributeDataType>("single_select");
  const [attrUnitsRaw, setAttrUnitsRaw] = useState("");
  const [attrFilterable, setAttrFilterable] = useState(true);

  // Option Add Form
  const [optionAttrId, setOptionAttrId] = useState("");
  const [optionValue, setOptionValue] = useState("");
  const [optionLabel, setOptionLabel] = useState("");

  // Bind Attribute to Selected Category Form
  const [bindAttrId, setBindAttrId] = useState("");
  const [bindRequired, setBindRequired] = useState(false);
  const [bindInherit, setBindInherit] = useState(true);
  const [bindOrder, setBindOrder] = useState("50");

  const nodeMap = useMemo(() => {
    const map = new Map<string, TaxonomyNodeDTO>();
    for (const n of workspace?.tree.nodes ?? []) {
      map.set(n.id, n);
    }
    return map;
  }, [workspace]);

  const defMap = useMemo(() => {
    const map = new Map((workspace?.definitions ?? []).map((d) => [d.id, d]));
    return map;
  }, [workspace]);

  const activeCategoryId = selectedNodeId || workspace?.tree.nodes[0]?.id || "";
  const selectedNode = activeCategoryId ? nodeMap.get(activeCategoryId) ?? null : null;

  const effectiveForSelected = useMemo(() => {
    if (!workspace || !selectedNode) return [];
    return resolveEffectiveAttributesForNode(
      selectedNode.id,
      nodeMap,
      workspace.bindings,
      defMap,
      { includeInactiveDefinitions: true }
    );
  }, [workspace, selectedNode, nodeMap, defMap]);

  if (error) {
    return (
      <div className="panel">
        <ErrorState title="Could not load taxonomy governance" message={error} onRetry={onRefresh} />
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="panel">
        <div className="panel-body">Loading taxonomy tree &amp; typed attribute engine...</div>
      </div>
    );
  }

  const eligibleParents = workspace.tree.nodes.filter((n) =>
    catLevel === "subcategory"
      ? n.taxonomyLevel === "category"
      : catLevel === "product_type"
      ? n.taxonomyLevel === "subcategory"
      : false
  );

  async function handleCreateCategory(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusyAction(true);
    const res = await createTaxonomyCategoryAction({
      name: catName.trim(),
      slug: catSlug.trim().toLowerCase(),
      taxonomyLevel: catLevel,
      parentId: catLevel === "category" ? null : catParentId || null,
      sortOrder: Number(catSortOrder) || 100,
      description: catDesc.trim() || undefined,
      isActive: true,
    });
    setBusyAction(false);
    if (!res.success) {
      showToast(res.error.message || "Could not create taxonomy node.", "error");
      return;
    }
    showToast(`Created taxonomy ${res.data.taxonomyLevel}: "${res.data.name}".`, "success");
    setCatName("");
    setCatSlug("");
    setCatDesc("");
    setSelectedNodeId(res.data.id);
    await onRefresh();
  }

  async function handleToggleCategoryStatus(node: TaxonomyNodeDTO) {
    setBusyAction(true);
    const res = await setTaxonomyCategoryStatusAction(
      node.id,
      !node.isActive,
      `Admin ${node.isActive ? "deactivated" : "activated"} taxonomy node '${node.name}'`
    );
    setBusyAction(false);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast(`Taxonomy node "${node.name}" ${res.data.isActive ? "activated" : "deactivated"}.`, "info");
    await onRefresh();
  }

  async function handleDeleteCategory(node: TaxonomyNodeDTO) {
    setBusyAction(true);
    const res = await deleteTaxonomyCategoryAction(node.id);
    setBusyAction(false);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast(`Deleted unused taxonomy node "${node.name}".`, "info");
    if (selectedNodeId === node.id) setSelectedNodeId("");
    await onRefresh();
  }

  async function handleCreateAttribute(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusyAction(true);
    const units = attrUnitsRaw
      .split(",")
      .map((u) => u.trim())
      .filter(Boolean);
    const res = await createAttributeDefinitionAction({
      code: attrCode.trim().toLowerCase(),
      label: attrLabel.trim(),
      attributeGroup: attrGroup,
      dataType: attrType,
      unitOptions: attrType === "measurement" ? units : [],
      defaultUnit: attrType === "measurement" && units[0] ? units[0] : null,
      isFilterable: attrFilterable,
      isPublic: true,
      sortOrder: 100,
      isActive: true,
    });
    setBusyAction(false);
    if (!res.success) {
      showToast(res.error.message || "Could not create attribute definition.", "error");
      return;
    }
    showToast(`Created attribute "${res.data.label}" (${res.data.dataType}).`, "success");
    setAttrCode("");
    setAttrLabel("");
    setAttrUnitsRaw("");
    await onRefresh();
  }

  async function handleAddOption(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const targetAttrId =
      optionAttrId ||
      workspace?.definitions.find((d) => d.dataType === "single_select" || d.dataType === "multi_select")
        ?.id ||
      "";
    if (!targetAttrId) return;
    setBusyAction(true);
    const res = await upsertAttributeOptionAction(targetAttrId, {
      value: optionValue.trim(),
      label: optionLabel.trim() || optionValue.trim(),
      sortOrder: 50,
      isActive: true,
    });
    setBusyAction(false);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast(`Saved option "${optionValue}" on ${res.data.label}.`, "success");
    setOptionValue("");
    setOptionLabel("");
    await onRefresh();
  }

  async function handleToggleAttributeActive(id: string, currentlyActive: boolean, label: string) {
    setBusyAction(true);
    const res = await updateAttributeDefinitionAction(id, { isActive: !currentlyActive });
    setBusyAction(false);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast(`Attribute "${label}" ${!currentlyActive ? "activated" : "deactivated"}.`, "info");
    await onRefresh();
  }

  async function handleToggleOptionActive(optionId: string, currentlyActive: boolean) {
    setBusyAction(true);
    const res = await setAttributeOptionStatusAction(optionId, !currentlyActive);
    setBusyAction(false);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    await onRefresh();
  }

  async function handleBindAttribute(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedNode) return;
    const targetAttr = bindAttrId || workspace?.definitions[0]?.id || "";
    if (!targetAttr) return;
    setBusyAction(true);
    const res = await upsertCategoryAttributeBindingAction({
      categoryId: selectedNode.id,
      attributeId: targetAttr,
      isRequired: bindRequired,
      inheritToChildren: bindInherit,
      displayOrder: Number(bindOrder) || 50,
      isActive: true,
    });
    setBusyAction(false);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast(`Saved attribute rule on "${selectedNode.name}".`, "success");
    await onRefresh();
  }

  async function handleRemoveDirectBinding(bindingId: string) {
    setBusyAction(true);
    const res = await removeCategoryAttributeBindingAction(bindingId);
    setBusyAction(false);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast("Removed direct binding from category node (product history preserved).", "info");
    await onRefresh();
  }

  const selectDefinitions = workspace.definitions.filter(
    (d) => d.dataType === "single_select" || d.dataType === "multi_select"
  );

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {/* Panel 1: 3-Level Jewellery Taxonomy Hierarchy & Governance */}
      <div className="panel" style={{ marginBottom: 0 }}>
        <div className="panel-head">
          <div>
            <h2>Jewellery Taxonomy Tree ({workspace.tree.nodes.length} Nodes)</h2>
            <p>
              3-level hierarchy (Category &rarr; Subcategory &rarr; Product Type) with PostgreSQL cycle/depth protection and safe deactivation.
            </p>
          </div>
          <span className="badge badge--gold">Platform Admin Governance Only</span>
        </div>

        <div className="panel-body" style={{ display: "grid", gap: 18 }}>
          <form
            onSubmit={handleCreateCategory}
            style={{
              padding: "14px 16px",
              background: "var(--paper-2)",
              borderRadius: "var(--radius)",
              border: "1px solid var(--line)",
            }}
          >
            <strong style={{ fontSize: 12.5, display: "block", marginBottom: 10 }}>
              Add New Category / Subcategory / Product Type
            </strong>
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="tax-level">Hierarchy Level *</label>
                <select
                  id="tax-level"
                  value={catLevel}
                  onChange={(e) => {
                    const next = e.target.value as TaxonomyLevel;
                    setCatLevel(next);
                    setCatParentId("");
                  }}
                >
                  <option value="category">1. Category (Root)</option>
                  <option value="subcategory">2. Subcategory (Under Category)</option>
                  <option value="product_type">3. Product Type (Under Subcategory)</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="tax-parent">Parent Node {catLevel === "category" ? "(None for Root)" : "*"}</label>
                <select
                  id="tax-parent"
                  disabled={catLevel === "category"}
                  required={catLevel !== "category"}
                  value={catParentId}
                  onChange={(e) => setCatParentId(e.target.value)}
                >
                  <option value="">
                    {catLevel === "category" ? "Root Level (No Parent)" : "Select parent node..."}
                  </option>
                  {eligibleParents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.slug})
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="tax-name">Display Name *</label>
                <input
                  id="tax-name"
                  required
                  placeholder="e.g. Lab-Grown Diamonds"
                  value={catName}
                  onChange={(e) => {
                    const v = e.target.value;
                    setCatName(v);
                    if (!catSlug) {
                      setCatSlug(
                        v
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "-")
                          .replace(/^-|-$/g, "")
                      );
                    }
                  }}
                />
              </div>

              <div className="form-field">
                <label htmlFor="tax-slug">URL Slug *</label>
                <input
                  id="tax-slug"
                  required
                  pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
                  placeholder="e.g. lab-grown-diamonds"
                  value={catSlug}
                  onChange={(e) => setCatSlug(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="tax-sort">Sort Order</label>
                <input
                  id="tax-sort"
                  type="number"
                  value={catSortOrder}
                  onChange={(e) => setCatSortOrder(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="tax-desc">Short Description (Optional)</label>
                <input
                  id="tax-desc"
                  placeholder="Shown on category header..."
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                />
              </div>
            </div>

            <div className="form-actions" style={{ marginTop: 10 }}>
              <button type="submit" className="button button--gold button--sm" disabled={busyAction}>
                <Plus size={13} /> Create Taxonomy Node
              </button>
            </div>
          </form>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name &amp; Slug</th>
                  <th>Level</th>
                  <th>Parent</th>
                  <th>Usage (Direct / Children)</th>
                  <th>Status</th>
                  <th>Governance Actions</th>
                </tr>
              </thead>
              <tbody>
                {workspace.tree.nodes.map((node) => {
                  const parent = node.parentId ? nodeMap.get(node.parentId) : null;
                  const usage = workspace.usageByCategoryId[node.id] ?? { directProducts: 0, directChildren: 0 };
                  const isSelected = activeCategoryId === node.id;
                  return (
                    <tr
                      key={node.id}
                      style={{ background: isSelected ? "var(--gold-soft)" : undefined }}
                    >
                      <td>
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(node.id)}
                          style={{
                            background: "transparent",
                            border: "none",
                            padding: 0,
                            textAlign: "left",
                            cursor: "pointer",
                          }}
                        >
                          <strong style={{ display: "block", color: "var(--ink)" }}>{node.name}</strong>
                          <code style={{ fontSize: 11 }}>{node.slug}</code>
                        </button>
                      </td>
                      <td>
                        <span className="badge badge--info">{node.taxonomyLevel}</span>
                      </td>
                      <td>{parent ? parent.name : "— Root —"}</td>
                      <td>
                        {usage.directProducts} products · {usage.directChildren} children
                      </td>
                      <td>
                        <span className={`badge ${node.isActive ? "badge--success" : "badge--danger"}`}>
                          {node.isActive ? "active" : "inactive"}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="button button--light button--sm"
                            onClick={() => setSelectedNodeId(node.id)}
                          >
                            <Sliders size={11} /> Rules
                          </button>
                          <button
                            type="button"
                            className="button button--quiet button--sm"
                            disabled={busyAction}
                            onClick={() => void handleToggleCategoryStatus(node)}
                          >
                            <Power size={11} /> {node.isActive ? "Deactivate" : "Activate"}
                          </button>
                          <button
                            type="button"
                            className="button button--danger button--sm"
                            disabled={busyAction}
                            onClick={() => void handleDeleteCategory(node)}
                            title="Deletes only if unused by products and children"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Panel 2: Category-Attribute Inheritance & Requiredness Binding Matrix */}
      {selectedNode && (
        <div className="panel" style={{ marginBottom: 0 }}>
          <div className="panel-head">
            <div>
              <h2>
                Attribute Rules &amp; Inheritance: {selectedNode.name}{" "}
                <span className="badge badge--gold">{selectedNode.taxonomyLevel}</span>
              </h2>
              <p>
                Inherited attributes cascade downwards; direct rules on this node override requiredness without mutating ancestors.
              </p>
            </div>
            <select
              className="select"
              aria-label="Select taxonomy node for rules"
              value={selectedNode.id}
              onChange={(e) => setSelectedNodeId(e.target.value)}
            >
              {workspace.tree.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  [{n.taxonomyLevel}] {n.name}
                </option>
              ))}
            </select>
          </div>

          <div className="panel-body" style={{ display: "grid", gap: 16 }}>
            <form
              onSubmit={handleBindAttribute}
              style={{
                display: "flex",
                gap: 10,
                flexWrap: "wrap",
                alignItems: "flex-end",
                padding: "12px 14px",
                background: "var(--paper-2)",
                borderRadius: "var(--radius)",
                border: "1px solid var(--line)",
              }}
            >
              <div className="form-field" style={{ flex: "1 1 220px", margin: 0 }}>
                <label htmlFor="bind-attr">Bind / Override Attribute</label>
                <select
                  id="bind-attr"
                  value={bindAttrId || workspace.definitions[0]?.id || ""}
                  onChange={(e) => setBindAttrId(e.target.value)}
                >
                  {workspace.definitions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} ({d.code} · {d.dataType})
                    </option>
                  ))}
                </select>
              </div>

              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, paddingBottom: 8 }}>
                <input
                  type="checkbox"
                  checked={bindRequired}
                  onChange={(e) => setBindRequired(e.target.checked)}
                />
                Required on Node
              </label>

              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, paddingBottom: 8 }}>
                <input
                  type="checkbox"
                  checked={bindInherit}
                  onChange={(e) => setBindInherit(e.target.checked)}
                />
                Inherit to Children
              </label>

              <div className="form-field" style={{ width: 90, margin: 0 }}>
                <label htmlFor="bind-order">Order</label>
                <input
                  id="bind-order"
                  type="number"
                  value={bindOrder}
                  onChange={(e) => setBindOrder(e.target.value)}
                />
              </div>

              <button type="submit" className="button button--gold button--sm" disabled={busyAction}>
                <Check size={13} /> Save Binding Rule
              </button>
            </form>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Attribute</th>
                    <th>Group &amp; Type</th>
                    <th>Requirement</th>
                    <th>Inheritance Source</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {effectiveForSelected.map((ea) => {
                    const directBinding = workspace.bindings.find(
                      (b) => b.categoryId === selectedNode.id && b.attributeId === ea.attribute.id
                    );
                    return (
                      <tr key={ea.attribute.id}>
                        <td>
                          <strong>{ea.attribute.label}</strong>
                          <div style={{ fontSize: 11, color: "var(--muted)" }}>
                            <code>{ea.attribute.code}</code>
                          </div>
                        </td>
                        <td>
                          <span style={{ fontSize: 12 }}>
                            {ATTRIBUTE_GROUP_LABELS[ea.attribute.attributeGroup]} · <code>{ea.attribute.dataType}</code>
                          </span>
                        </td>
                        <td>
                          <span className={`badge ${ea.isRequired ? "badge--warning" : "badge--info"}`}>
                            {ea.isRequired ? "Required *" : "Optional"}
                          </span>
                        </td>
                        <td>
                          {ea.inherited ? (
                            <span style={{ fontSize: 12, color: "var(--muted)" }}>
                              Inherited from <strong>{ea.sourceCategoryName}</strong>
                            </span>
                          ) : (
                            <span className="badge badge--success">Direct Override / Binding</span>
                          )}
                        </td>
                        <td>
                          {directBinding ? (
                            <button
                              type="button"
                              className="button button--danger button--sm"
                              disabled={busyAction}
                              onClick={() => void handleRemoveDirectBinding(directBinding.id)}
                            >
                              <Trash2 size={11} /> Remove Direct
                            </button>
                          ) : (
                            <span style={{ fontSize: 11, color: "var(--muted)" }}>Managed via ancestor</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Panel 3: Typed Jewellery Attribute Definitions & Select Options */}
      <div className="panel" style={{ marginBottom: 0 }}>
        <div className="panel-head">
          <div>
            <h2>Typed Attribute Definitions &amp; Select Options ({workspace.definitions.length})</h2>
            <p>
              Reusable normalized attribute catalog decoupled from Gold Rate Pricing profiles and immutable quotations.
            </p>
          </div>
          <Layers size={18} color="var(--gold-dark)" />
        </div>

        <div className="panel-body" style={{ display: "grid", gap: 18 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
            <form
              onSubmit={handleCreateAttribute}
              style={{
                padding: "14px 16px",
                background: "var(--paper-2)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
              }}
            >
              <strong style={{ fontSize: 12.5, display: "block", marginBottom: 10 }}>
                Create Attribute Definition
              </strong>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="attr-code">Unique Code *</label>
                  <input
                    id="attr-code"
                    required
                    pattern="^[a-z][a-z0-9_]*$"
                    placeholder="e.g. clasp_style"
                    value={attrCode}
                    onChange={(e) => setAttrCode(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="attr-label">Display Label *</label>
                  <input
                    id="attr-label"
                    required
                    placeholder="e.g. Clasp Style"
                    value={attrLabel}
                    onChange={(e) => setAttrLabel(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="attr-group">Specification Group</label>
                  <select
                    id="attr-group"
                    value={attrGroup}
                    onChange={(e) => setAttrGroup(e.target.value as AttributeGroup)}
                  >
                    {ATTRIBUTE_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {ATTRIBUTE_GROUP_LABELS[g]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="attr-type">Data Type</label>
                  <select
                    id="attr-type"
                    value={attrType}
                    onChange={(e) => setAttrType(e.target.value as AttributeDataType)}
                  >
                    {ATTRIBUTE_DATA_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                {attrType === "measurement" && (
                  <div className="form-field form-field--full">
                    <label htmlFor="attr-units">Measurement Units (comma-separated)</label>
                    <input
                      id="attr-units"
                      placeholder="e.g. mm, cm, inches"
                      value={attrUnitsRaw}
                      onChange={(e) => setAttrUnitsRaw(e.target.value)}
                    />
                  </div>
                )}
                <label className="form-field form-field--full" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={attrFilterable}
                    onChange={(e) => setAttrFilterable(e.target.checked)}
                  />
                  <span>Expose as Backend Filterable Attribute</span>
                </label>
              </div>
              <div className="form-actions" style={{ marginTop: 10 }}>
                <button type="submit" className="button button--gold button--sm" disabled={busyAction}>
                  <Plus size={13} /> Add Attribute Definition
                </button>
              </div>
            </form>

            <form
              onSubmit={handleAddOption}
              style={{
                padding: "14px 16px",
                background: "var(--paper-2)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
              }}
            >
              <strong style={{ fontSize: 12.5, display: "block", marginBottom: 10 }}>
                Add Controlled Option to Select Attribute
              </strong>
              <div className="form-grid">
                <div className="form-field form-field--full">
                  <label htmlFor="opt-attr">Select Attribute *</label>
                  <select
                    id="opt-attr"
                    value={optionAttrId || selectDefinitions[0]?.id || ""}
                    onChange={(e) => setOptionAttrId(e.target.value)}
                  >
                    {selectDefinitions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label} ({d.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="opt-val">Stored Option Value *</label>
                  <input
                    id="opt-val"
                    required
                    placeholder="e.g. Rose-Gold Plated"
                    value={optionValue}
                    onChange={(e) => setOptionValue(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="opt-label">Display Label *</label>
                  <input
                    id="opt-label"
                    required
                    placeholder="e.g. Rose-Gold Plated"
                    value={optionLabel}
                    onChange={(e) => setOptionLabel(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-actions" style={{ marginTop: 10 }}>
                <button type="submit" className="button button--light button--sm" disabled={busyAction}>
                  <Plus size={13} /> Upsert Select Option
                </button>
              </div>
            </form>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Attribute &amp; Code</th>
                  <th>Group</th>
                  <th>Type / Units</th>
                  <th>Active Option Values</th>
                  <th>Flags &amp; Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {workspace.definitions.map((def) => (
                  <tr key={def.id}>
                    <td>
                      <strong>{def.label}</strong>
                      <div>
                        <code style={{ fontSize: 11 }}>{def.code}</code>
                      </div>
                    </td>
                    <td>{ATTRIBUTE_GROUP_LABELS[def.attributeGroup]}</td>
                    <td>
                      <code>{def.dataType}</code>
                      {def.unitOptions.length > 0 && (
                        <div style={{ fontSize: 11, color: "var(--muted)" }}>
                          Units: {def.unitOptions.join(", ")}
                        </div>
                      )}
                    </td>
                    <td style={{ maxWidth: 320 }}>
                      {def.options.length > 0 ? (
                        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                          {def.options.map((o) => (
                            <button
                              key={o.id}
                              type="button"
                              className={`badge ${o.isActive ? "badge--info" : "badge--danger"}`}
                              style={{ border: "none", cursor: "pointer" }}
                              onClick={() => void handleToggleOptionActive(o.id, o.isActive)}
                              title="Click to toggle option active state (historical records preserved)"
                            >
                              {o.label}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span style={{ color: "var(--muted)", fontSize: 11 }}>Direct scalar input</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${def.isActive ? "badge--success" : "badge--danger"}`}>
                        {def.isActive ? "active" : "inactive"}
                      </span>
                      {def.pricingOverlapKey && (
                        <div style={{ fontSize: 10.5, color: "var(--gold-dark)", marginTop: 3 }}>
                          Advisory hint: {def.pricingOverlapKey}
                        </div>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="button button--quiet button--sm"
                        disabled={busyAction}
                        onClick={() => void handleToggleAttributeActive(def.id, def.isActive, def.label)}
                      >
                        <Power size={11} /> {def.isActive ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

