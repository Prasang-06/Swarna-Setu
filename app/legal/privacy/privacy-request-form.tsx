"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Lock, Send } from "lucide-react";
import { submitPrivacyRequestAction } from "@/actions/legal";
import { useDemoStore } from "@/components/demo-store";

export function PrivacyRequestForm() {
  const { showToast } = useDemoStore();
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [requestForm, setRequestForm] = useState({
    name: "",
    email: "",
    phone: "",
    requestType: "access" as "access" | "correction" | "deletion",
    details: "",
    website: "",
  });

  async function handleSubmitRequest(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    if (!requestForm.name.trim() || !requestForm.phone.trim()) {
      const msg = "Please provide your name and phone number for identity verification.";
      setErrorMsg(msg);
      showToast(msg, "error");
      return;
    }

    setBusy(true);
    try {
      const res = await submitPrivacyRequestAction(requestForm);
      if (res.success) {
        setSubmittedRef(res.data.referenceId);
        setRequestForm({
          name: "",
          email: "",
          phone: "",
          requestType: "access",
          details: "",
          website: "",
        });
        showToast(
          `Privacy request (${res.data.requestType.toUpperCase()}) recorded with ref ${res.data.referenceId}.`,
          "success"
        );
      } else {
        setErrorMsg(res.error.message);
        showToast(res.error.message, "error");
      }
    } catch {
      const msg = "Could not submit your privacy request right now.";
      setErrorMsg(msg);
      showToast(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Exercise Your Data Rights</h2>
          <p>Submit Access, Correction, or Deletion Requests</p>
        </div>
        <Lock size={18} color="var(--gold-dark)" aria-hidden="true" />
      </div>

      <div className="panel-body">
        {submittedRef ? (
          <div style={{ textAlign: "center", padding: "30px 10px" }}>
            <CheckCircle2 size={40} color="var(--green)" style={{ margin: "0 auto 12px" }} aria-hidden="true" />
            <h3 style={{ fontSize: 16, marginBottom: 6 }}>Request Recorded</h3>
            <p style={{ fontSize: 12.5, color: "var(--muted)", maxWidth: 360, margin: "0 auto 16px" }}>
              Reference ID: <code>{submittedRef}</code>. Keep this reference code for follow-up
              with the AURIVON Data Privacy Desk.
            </p>
            <button
              type="button"
              className="button button--light button--sm"
              onClick={() => setSubmittedRef(null)}
            >
              Submit Another Request
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmitRequest}>
            {errorMsg && (
              <div
                role="alert"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "10px 12px",
                  marginBottom: 14,
                  borderRadius: "var(--radius)",
                  background: "var(--red-soft)",
                  color: "var(--red)",
                  fontSize: 12.5,
                }}
              >
                <AlertCircle size={15} aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="sr-only" aria-hidden="true">
              <label htmlFor="prv-website">Website</label>
              <input
                id="prv-website"
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={requestForm.website}
                onChange={(e) => setRequestForm({ ...requestForm, website: e.target.value })}
              />
            </div>

            <div className="form-grid">
              <div className="form-field form-field--full">
                <label htmlFor="prv-type">Right You Wish to Exercise *</label>
                <select
                  id="prv-type"
                  value={requestForm.requestType}
                  onChange={(e) =>
                    setRequestForm({
                      ...requestForm,
                      requestType: e.target.value as "access" | "correction" | "deletion",
                    })
                  }
                >
                  <option value="access">Access Personal Data &amp; Enquiry History</option>
                  <option value="correction">Correct or Update Phone / Email Records</option>
                  <option value="deletion">Request Erasure of Non-Statutory Records</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="prv-name">Full Name *</label>
                <input
                  id="prv-name"
                  required
                  value={requestForm.name}
                  onChange={(e) => setRequestForm({ ...requestForm, name: e.target.value })}
                  placeholder="e.g. Sonal Joshi"
                />
              </div>

              <div className="form-field">
                <label htmlFor="prv-phone">Registered Mobile *</label>
                <input
                  id="prv-phone"
                  required
                  type="tel"
                  value={requestForm.phone}
                  onChange={(e) => setRequestForm({ ...requestForm, phone: e.target.value })}
                  placeholder="9876511001"
                />
              </div>

              <div className="form-field form-field--full">
                <label htmlFor="prv-email">Email Address</label>
                <input
                  id="prv-email"
                  type="email"
                  value={requestForm.email}
                  onChange={(e) => setRequestForm({ ...requestForm, email: e.target.value })}
                  placeholder="you@example.com"
                />
              </div>

              <div className="form-field form-field--full">
                <label htmlFor="prv-details">Details of Request</label>
                <textarea
                  id="prv-details"
                  rows={3}
                  value={requestForm.details}
                  onChange={(e) => setRequestForm({ ...requestForm, details: e.target.value })}
                  placeholder="Specify which showroom enquiry, order, or profile record this request pertains to."
                />
              </div>
            </div>

            <div style={{ marginTop: 18 }}>
              <button
                type="submit"
                className="button button--gold"
                style={{ width: "100%", justifyContent: "center" }}
                disabled={busy}
              >
                <Send size={14} aria-hidden="true" />{" "}
                {busy ? "Recording Request..." : "Submit Privacy Request"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
