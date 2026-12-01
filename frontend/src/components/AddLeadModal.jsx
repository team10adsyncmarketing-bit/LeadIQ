import React, { useState } from "react";
import { X, UserPlus, Sparkles, Building, Phone, Mail, DollarSign, Layers } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import SafeInput from "./SafeInput";
import { validateFieldByType } from "../../../shared/inputPolicy.js";

export default function AddLeadModal({ onClose, onLeadCreated }) {
  const { currentUser } = useAuth();
  const { addToast } = useSocket();

  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [source, setSource] = useState("Website");
  const [priority, setPriority] = useState("High");
  const [value, setValue] = useState("15000");
  const [autoAssign, setAutoAssign] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage("");
    const checks = [
      validateFieldByType("name", name, { required: true }),
      validateFieldByType("label", company, { required: false }),
      validateFieldByType("email", email, { required: false }),
      validateFieldByType("phone", phone, { required: true }),
      validateFieldByType("number", value, { required: false, max: 1_000_000_000 })
    ];
    const failed = checks.find(c => !c.ok);
    if (failed) {
      setErrorMessage(failed.error);
      addToast({ type: "error", title: "Validation Error", message: failed.error });
      return;
    }
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          company,
          email,
          phone,
          source,
          priority,
          value: Number(value),
          autoAssign
        })
      });

      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || json.message || "Failed to create lead";
        setErrorMessage(msg);
        addToast({ type: "error", title: "Lead Creation Failed", message: msg });
        return;
      }

      if (json.success) {
        addToast({
          type: "success",
          title: "Lead Created",
          message: `${json.data.name} has been added to the CRM pipeline.`
        });
        if (onLeadCreated) onLeadCreated(json.data);
        onClose();
      }
    } catch (err) {
      setErrorMessage(err.message || "Network error occurred");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "560px", padding: "28px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div style={{
              width: "38px",
              height: "38px",
              borderRadius: "10px",
              background: "rgba(99, 102, 241, 0.15)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center"
            }}>
              <UserPlus size={20} color="var(--primary-400)" />
            </div>
            <div>
              <h3 style={{ fontSize: "18px", color: "#fff" }}>Add New Inbound Lead</h3>
              <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>Enter contact details and trigger routing rules</p>
            </div>
          </div>
          <button className="btn-icon btn-secondary" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {errorMessage && (
          <div style={{
            background: "rgba(239, 68, 68, 0.15)",
            border: "1px solid rgba(239, 68, 68, 0.3)",
            color: "#f87171",
            padding: "10px 14px",
            borderRadius: "8px",
            fontSize: "13px",
            marginBottom: "16px"
          }}>
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px", marginBottom: "14px" }}>
            <div>
              <label className="form-label">Full Name *</label>
              <SafeInput
                id="add-lead-name"
                policyType="name"
                type="text"
                className="form-input"
                placeholder="e.g. Jonathan Davis"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="form-label">Company / Organization</label>
              <SafeInput
                id="add-lead-company"
                policyType="label"
                type="text"
                className="form-input"
                placeholder="e.g. Apex Dynamics Ltd"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px", marginBottom: "14px" }}>
            <div>
              <label className="form-label">Email Address</label>
              <SafeInput
                id="add-lead-email"
                policyType="email"
                type="email"
                className="form-input"
                placeholder="rajesh@company.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="form-label">Phone Number (with +91) *</label>
              <SafeInput
                id="add-lead-phone"
                policyType="phone"
                type="tel"
                className="form-input"
                placeholder="+919876543210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "12px", marginBottom: "16px" }}>
            <div>
              <label className="form-label">Lead Source</label>
              <select
                id="add-lead-source"
                className="form-select"
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                <option value="WhatsApp">WhatsApp Inbound</option>
                <option value="IndiaMART">IndiaMART BuyLead</option>
                <option value="Justdial">Justdial Enquiry</option>
                <option value="Website">Website Form</option>
                <option value="Facebook Ads">Facebook Lead Ads</option>
                <option value="Google Ads">Google Ads</option>
                <option value="Instagram">Instagram Lead Ad</option>
                <option value="Missed Call / IVR">Missed Call / Exotel</option>
                <option value="Google Forms">Google Forms</option>
                <option value="QR Code">QR Code Intake</option>
                <option value="Excel Upload">Excel / CSV</option>
                <option value="Manual Entry">Manual Entry</option>
              </select>
            </div>
            <div>
              <label className="form-label">Priority</label>
              <select
                id="add-lead-priority"
                className="form-select"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                <option value="High">High Priority</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <div>
              <label className="form-label">Est. Value (₹)</label>
              <SafeInput
                id="add-lead-value"
                policyType="number"
                type="number"
                className="form-input"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                step="1000"
              />
            </div>
          </div>

          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid var(--border-subtle)",
            borderRadius: "var(--radius-md)",
            padding: "12px 16px",
            marginBottom: "20px",
            display: "flex",
            alignItems: "center",
            gap: "10px"
          }}>
            <SafeInput
              type="checkbox"
              id="auto-assign-checkbox"
              checked={autoAssign}
              onChange={(e) => setAutoAssign(e.target.checked)}
              style={{ width: "18px", height: "18px", cursor: "pointer", accentColor: "var(--primary-400)" }}
            />
            <label htmlFor="auto-assign-checkbox" style={{ fontSize: "13px", color: "var(--text-main)", cursor: "pointer" }}>
              <strong>Automatic Workload-Balancing Assignment</strong>
              <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                Routes to the sales executive with the lowest active deal queue.
              </div>
            </label>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" id="btn-submit-new-lead" className="btn btn-primary" disabled={isSubmitting}>
              <Sparkles size={16} />
              <span>{isSubmitting ? "Creating Lead..." : "Save & Ingest Lead"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
