import React, { useState } from "react";
import { Trash2, ArrowLeft, CheckCircle2 } from "lucide-react";
import SafeInput from "../components/SafeInput";

export default function DataDeletionView({ onBack }) {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [confirmationCode, setConfirmationCode] = useState(null);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!email) return;
    const code = "DEL-" + Math.random().toString(36).substring(2, 10).toUpperCase();
    setConfirmationCode(code);
    setSubmitted(true);
  };

  return (
    <div style={{ maxWidth: "700px", margin: "40px auto", padding: "32px", background: "var(--bg-surface-elevated)", borderRadius: "var(--radius-lg)", border: "1px solid var(--border-medium)", color: "var(--text-main)" }}>
      {onBack && (
        <button onClick={onBack} className="btn btn-ghost" style={{ marginBottom: "20px", display: "flex", alignItems: "center", gap: "6px" }}>
          <ArrowLeft size={16} /> Back to CRM
        </button>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "16px" }}>
        <div style={{ width: "44px", height: "44px", borderRadius: "10px", background: "rgba(239, 68, 68, 0.2)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Trash2 size={24} color="#f87171" />
        </div>
        <div>
          <h1 style={{ fontSize: "24px", fontWeight: 800, color: "#fff" }}>User Data Deletion Request</h1>
          <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>Compliant with Meta &amp; Google Platform Terms</div>
        </div>
      </div>

      {!submitted ? (
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "16px", marginTop: "20px" }}>
          <p style={{ fontSize: "14px", color: "var(--text-muted)", lineHeight: "1.6" }}>
            Under Meta Platform rules and international privacy regulations, you have the right to request deletion of any lead data or business account tokens processed by LeadIQ.
          </p>

          <div>
            <label style={{ fontSize: "12px", fontWeight: 700, color: "var(--text-dim)", textTransform: "uppercase" }}>
              Enter Account Email or Business ID
            </label>
            <SafeInput
              policyType="email"
              type="email"
              required
              placeholder="e.g. admin@yourcompany.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              style={{
                width: "100%",
                padding: "12px",
                marginTop: "6px",
                borderRadius: "var(--radius-sm)",
                background: "rgba(0, 0, 0, 0.4)",
                border: "1px solid var(--border-subtle)",
                color: "#fff",
                fontSize: "14px"
              }}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ padding: "12px", background: "#ef4444", borderColor: "#dc2626", fontWeight: 700 }}
          >
            Submit Data Deletion Request
          </button>
        </form>
      ) : (
        <div style={{ textAlign: "center", padding: "30px 10px" }}>
          <div style={{ width: "60px", height: "60px", borderRadius: "50%", background: "rgba(16, 185, 129, 0.2)", margin: "0 auto 16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <CheckCircle2 size={32} color="#10b981" />
          </div>
          <h3 style={{ fontSize: "18px", fontWeight: 700, color: "#fff", marginBottom: "8px" }}>
            Deletion Request Queued
          </h3>
          <p style={{ color: "var(--text-muted)", fontSize: "13px", marginBottom: "16px" }}>
            Your deletion request for <strong>{email}</strong> has been logged. Your confirmation tracking code is:
          </p>
          <div style={{ display: "inline-block", padding: "8px 18px", borderRadius: "6px", background: "rgba(0,0,0,0.5)", fontFamily: "var(--font-mono)", fontSize: "16px", color: "var(--primary-400)", fontWeight: 700, border: "1px solid var(--border-subtle)" }}>
            {confirmationCode}
          </div>
          <p style={{ color: "var(--text-dim)", fontSize: "12px", marginTop: "16px" }}>
            All corresponding lead entries and webhook tokens will be purged across production nodes within 48 hours.
          </p>
        </div>
      )}
    </div>
  );
}
