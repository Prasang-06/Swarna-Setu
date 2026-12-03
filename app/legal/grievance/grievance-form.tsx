"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Send, ShieldAlert } from "lucide-react";
import { submitGrievanceTicketAction } from "@/actions/legal";
import { useDemoStore } from "@/components/demo-store";
import { niceDate } from "@/lib/catalogue/formatters";

interface SubmittedTicket {
  ticketNumber: string;
  nature: string;
  acknowledgedAt: string;
  deadlineAt: string;
}

export function GrievanceFormSection() {
  const { showToast } = useDemoStore();
  const [recentTickets, setRecentTickets] = useState<SubmittedTicket[]>([]);
  const [submittedTicket, setSubmittedTicket] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    nature: "Showroom Communication",
    description: "",
    website: "",
  });

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    if (!form.name.trim() || !form.phone.trim() || form.description.trim().length < 10) {
      const msg = "Please fill your name, phone number, and a description (min 10 characters).";
      setErrorMsg(msg);
      showToast(msg, "error");
      return;
    }

    setBusy(true);
    try {
      const res = await submitGrievanceTicketAction(form);
      if (res.success) {
        setRecentTickets((prev) => [res.data, ...prev]);
        setSubmittedTicket(res.data.ticketNumber);
        setForm({
          name: "",
          email: "",
          phone: "",
          nature: "Showroom Communication",
          description: "",
          website: "",
        });
        showToast(`Grievance Ticket ${res.data.ticketNumber} recorded.`, "success");
      } else {
        setErrorMsg(res.error.message);
        showToast(res.error.message, "error");
      }
    } catch {
      const msg = "Could not submit your grievance ticket right now.";
      setErrorMsg(msg);
      showToast(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Register a Grievance Ticket</h2>
            <p>Acknowledged grievance ledger for customers and partner showrooms</p>
          </div>
          <ShieldAlert size={18} color="var(--gold-dark)" aria-hidden="true" />
        </div>

        <div className="panel-body">
          {submittedTicket ? (
            <div style={{ textAlign: "center", padding: "30px 10px" }}>
              <CheckCircle2 size={40} color="var(--green)" style={{ margin: "0 auto 12px" }} aria-hidden="true" />
              <h3 style={{ fontSize: 16, marginBottom: 6 }}>Grievance Ticket Recorded</h3>
              <p style={{ fontSize: 13, color: "var(--muted)", maxWidth: 360, margin: "0 auto 16px" }}>
                Reference Code: <strong style={{ color: "var(--ink)" }}>{submittedTicket}</strong>
                <br />
                Save this ticket reference for follow-up under the 48-hour acknowledgment &amp;
                30-day statutory review window.
              </p>
              <button
                type="button"
                className="button button--light button--sm"
                onClick={() => setSubmittedTicket(null)}
              >
                Submit Another Ticket
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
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
                <label htmlFor="grv-website">Website</label>
                <input
                  id="grv-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                />
              </div>

              <div className="form-grid">
                <div className="form-field form-field--full">
                  <label htmlFor="grv-nature">Nature of Issue *</label>
                  <select
                    id="grv-nature"
                    value={form.nature}
                    onChange={(e) => setForm({ ...form, nature: e.target.value })}
                  >
                    <option value="Showroom Communication">Showroom Communication / Response Delay</option>
                    <option value="Order & Fulfilment">Direct Buy Order / Delivery / Passcode Issue</option>
                    <option value="Listing & Specifications">Listing Weight / Price / Catalogue Inaccuracy</option>
                    <option value="Authenticity & Hallmarking">Hallmarking, HUID or Purity Question</option>
                    <option value="Account & Privacy">Account or Privacy Concern</option>
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor="grv-name">Full Name *</label>
                  <input
                    id="grv-name"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Ramesh Patel"
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="grv-phone">Contact Mobile Number *</label>
                  <input
                    id="grv-phone"
                    required
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="9876500001"
                  />
                </div>

                <div className="form-field form-field--full">
                  <label htmlFor="grv-email">Email Address</label>
                  <input
                    id="grv-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="you@example.com"
                  />
                </div>

                <div className="form-field form-field--full">
                  <label htmlFor="grv-desc">Detailed Description *</label>
                  <textarea
                    id="grv-desc"
                    required
                    rows={4}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Mention order number, quotation ID, showroom name, and concise factual details..."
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
                  {busy ? "Recording Ticket..." : "Log Grievance Ticket"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {recentTickets.length > 0 && (
        <div className="panel" style={{ gridColumn: "1 / -1", marginTop: 10 }}>
          <div className="panel-head">
            <div>
              <h2>Submitted Tickets This Session</h2>
              <p>Persisted in the AURIVON compliance log</p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Ticket ID</th>
                  <th>Issue Nature</th>
                  <th>Target Statutory Deadline</th>
                  <th>Recorded Status</th>
                </tr>
              </thead>
              <tbody>
                {recentTickets.map((g) => (
                  <tr key={g.ticketNumber}>
                    <td><strong>{g.ticketNumber}</strong></td>
                    <td>{g.nature}</td>
                    <td>{niceDate(g.deadlineAt)}</td>
                    <td><span className="badge badge--gold">Logged</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
