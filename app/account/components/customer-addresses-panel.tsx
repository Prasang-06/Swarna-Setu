"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, MapPin, Plus, Star, Trash2, Edit3 } from "lucide-react";
import {
  createCustomerAddressAction,
  deleteCustomerAddressAction,
  listCustomerAddressesAction,
  setDefaultCustomerAddressAction,
  updateCustomerAddressAction,
} from "@/actions/fulfilment";
import type { CustomerAddressDTO } from "@/lib/fulfilment/types";

const EMPTY_FORM = {
  label: "Home",
  recipientName: "",
  phone: "",
  alternatePhone: "",
  addressLine1: "",
  addressLine2: "",
  landmark: "",
  city: "Nagpur",
  district: "Nagpur",
  state: "Maharashtra",
  postalCode: "",
  isDefault: false,
};

export function CustomerAddressesPanel({
  onToast,
}: {
  onToast?: (msg: string, type?: "success" | "error" | "info") => void;
}) {
  const [addresses, setAddresses] = useState<CustomerAddressDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadAddresses = useCallback(async () => {
    setLoading(true);
    const res = await listCustomerAddressesAction();
    if (res.success) {
      setAddresses(res.data);
    } else {
      onToast?.(res.error.message || "Could not load saved addresses.", "error");
    }
    setLoading(false);
  }, [onToast]);

  useEffect(() => {
    void loadAddresses();
  }, [loadAddresses]);

  function openNewForm() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, isDefault: addresses.length === 0 });
    setShowForm(true);
  }

  function openEditForm(addr: CustomerAddressDTO) {
    setEditingId(addr.id);
    setForm({
      label: addr.label || "Home",
      recipientName: addr.recipientName,
      phone: addr.phone,
      alternatePhone: addr.alternatePhone || "",
      addressLine1: addr.addressLine1,
      addressLine2: addr.addressLine2 || "",
      landmark: addr.landmark || "",
      city: addr.city,
      district: addr.district || "",
      state: addr.state,
      postalCode: addr.postalCode,
      isDefault: addr.isDefault,
    });
    setShowForm(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    const payload = {
      ...form,
      alternatePhone: form.alternatePhone.trim() || null,
      addressLine2: form.addressLine2.trim() || null,
      landmark: form.landmark.trim() || null,
      district: form.district.trim() || null,
      country: "IN",
    };

    const res = editingId
      ? await updateCustomerAddressAction(editingId, payload)
      : await createCustomerAddressAction(payload);
    setSaving(false);

    if (res.success) {
      onToast?.(editingId ? "Delivery address updated." : "Delivery address saved.", "success");
      setShowForm(false);
      setEditingId(null);
      await loadAddresses();
    } else {
      onToast?.(res.error.message || "Could not save address.", "error");
    }
  }

  async function handleSetDefault(id: string) {
    const res = await setDefaultCustomerAddressAction(id);
    if (res.success) {
      onToast?.("Default delivery address updated.", "success");
      await loadAddresses();
    } else {
      onToast?.(res.error.message || "Could not update default address.", "error");
    }
  }

  async function handleDelete(id: string) {
    const res = await deleteCustomerAddressAction(id);
    if (res.success) {
      onToast?.("Address removed.", "info");
      await loadAddresses();
    } else {
      onToast?.(res.error.message || "Could not delete address.", "error");
    }
  }

  return (
    <div>
      <div className="section-header">
        <div className="section-header-copy">
          <span className="kicker">Delivery &amp; Checkout Book</span>
          <h2>Saved Delivery Addresses</h2>
          <p>Manage verified delivery addresses used during Direct Buy and home delivery checkout.</p>
        </div>
        <button type="button" className="button button--gold button--sm" onClick={openNewForm}>
          <Plus size={14} /> Add Delivery Address
        </button>
      </div>

      {showForm && (
        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-head">
            <div>
              <h2>{editingId ? "Edit Address" : "Add New Address"}</h2>
              <p>Indian 6-digit PIN code and 10-digit mobile number required for insured courier OTP verification.</p>
            </div>
          </div>
          <div className="panel-body">
            <form onSubmit={handleSubmit}>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="addr-label">Address Label</label>
                  <input
                    id="addr-label"
                    value={form.label}
                    onChange={(e) => setForm({ ...form, label: e.target.value })}
                    placeholder="Home / Office"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="addr-name">Recipient Full Name *</label>
                  <input
                    id="addr-name"
                    required
                    value={form.recipientName}
                    onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="addr-phone">10-Digit Mobile *</label>
                  <input
                    id="addr-phone"
                    required
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="9876543210"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="addr-pin">6-Digit PIN Code *</label>
                  <input
                    id="addr-pin"
                    required
                    value={form.postalCode}
                    onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                    placeholder="440010"
                  />
                </div>
                <div className="form-field form-field--full">
                  <label htmlFor="addr-line1">Address Line 1 *</label>
                  <input
                    id="addr-line1"
                    required
                    value={form.addressLine1}
                    onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
                    placeholder="Flat / House No., Building, Street"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="addr-line2">Address Line 2</label>
                  <input
                    id="addr-line2"
                    value={form.addressLine2}
                    onChange={(e) => setForm({ ...form, addressLine2: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="addr-landmark">Landmark</label>
                  <input
                    id="addr-landmark"
                    value={form.landmark}
                    onChange={(e) => setForm({ ...form, landmark: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="addr-city">City *</label>
                  <input
                    id="addr-city"
                    required
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="addr-state">State *</label>
                  <input
                    id="addr-state"
                    required
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                  />
                </div>
              </div>

              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, marginTop: 12, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={form.isDefault}
                  onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
                />
                Set as default delivery address
              </label>

              <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
                <button type="submit" disabled={saving} className="button button--gold button--sm">
                  {saving ? "Saving..." : editingId ? "Update Address" : "Save Address"}
                </button>
                <button
                  type="button"
                  className="button button--light button--sm"
                  onClick={() => setShowForm(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {loading ? (
        <div className="panel" style={{ padding: "40px 20px", textAlign: "center", color: "var(--muted)" }}>
          Loading saved addresses...
        </div>
      ) : addresses.length === 0 ? (
        <div className="panel" style={{ padding: "48px 24px", textAlign: "center" }}>
          <MapPin size={34} color="var(--gold-dark)" style={{ margin: "0 auto 12px" }} />
          <h3 style={{ margin: "0 0 8px" }}>No Saved Delivery Addresses</h3>
          <p style={{ color: "var(--muted)", fontSize: 13, maxWidth: 440, margin: "0 auto 18px" }}>
            Save a home or workplace address to speed up Direct Buy checkout and verify delivery serviceability.
          </p>
          <button type="button" className="button button--gold button--sm" onClick={openNewForm}>
            <Plus size={14} /> Add Your First Address
          </button>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
          {addresses.map((addr) => (
            <div
              className="panel"
              key={addr.id}
              style={{ borderColor: addr.isDefault ? "var(--gold)" : undefined }}
            >
              <div className="panel-head">
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <strong>{addr.label || "Delivery Address"}</strong>
                    {addr.isDefault && (
                      <span className="badge badge--success">
                        <CheckCircle2 size={11} /> Default
                      </span>
                    )}
                  </div>
                  <p style={{ marginTop: 4 }}>{addr.recipientName} · {addr.phone}</p>
                </div>
              </div>
              <div className="panel-body">
                <p style={{ fontSize: 13, lineHeight: 1.6, margin: "0 0 14px" }}>
                  {addr.addressLine1}
                  {addr.addressLine2 ? `, ${addr.addressLine2}` : ""}
                  {addr.landmark ? ` (Near ${addr.landmark})` : ""}
                  <br />
                  {addr.city}, {addr.state} — <strong>{addr.postalCode}</strong>
                </p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() => openEditForm(addr)}
                  >
                    <Edit3 size={12} /> Edit
                  </button>
                  {!addr.isDefault && (
                    <button
                      type="button"
                      className="button button--quiet button--sm"
                      onClick={() => void handleSetDefault(addr.id)}
                    >
                      <Star size={12} /> Set Default
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button--quiet button--sm"
                    style={{ color: "var(--red)" }}
                    onClick={() => void handleDelete(addr.id)}
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
