import React from "react";
import { ShieldCheck, ArrowLeft, Lock } from "lucide-react";

export default function PrivacyPolicyView({ onBack }) {
  return (
    <div style={{ maxWidth: "800px", margin: "40px auto", padding: "32px", background: "var(--bg-surface-elevated)", borderRadius: "var(--radius-lg)", border: "1px solid var(--border-medium)", color: "var(--text-main)" }}>
      {onBack && (
        <button onClick={onBack} className="btn btn-ghost" style={{ marginBottom: "20px", display: "flex", alignItems: "center", gap: "6px" }}>
          <ArrowLeft size={16} /> Back to CRM
        </button>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "16px" }}>
        <div style={{ width: "44px", height: "44px", borderRadius: "10px", background: "rgba(99, 102, 241, 0.2)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <ShieldCheck size={24} color="var(--primary-400)" />
        </div>
        <div>
          <h1 style={{ fontSize: "24px", fontWeight: 800, color: "#fff" }}>LeadIQ Privacy Policy</h1>
          <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>Last updated: October 15, 2026</div>
        </div>
      </div>

      <div style={{ fontSize: "14px", lineHeight: "1.7", color: "var(--text-muted)", display: "flex", flexDirection: "column", gap: "16px" }}>
        <p>
          LeadIQ (“we”, “us”, or “our”) provides enterprise sales team management and lead automation services. This Privacy Policy describes how we collect, use, and protect lead information retrieved via third-party advertising platforms (Meta Lead Ads, Google Ads, LinkedIn Lead Gen, and WhatsApp Business Platform).
        </p>

        <h3 style={{ color: "#fff", fontSize: "16px", fontWeight: 700 }}>1. Data We Collect</h3>
        <p>
          When you authorize a social or ad integration, LeadIQ retrieves customer contact details (such as full name, email address, phone number, company name, and form answers) solely on behalf of your authorized business organization for customer relationship management.
        </p>

        <h3 style={{ color: "#fff", fontSize: "16px", fontWeight: 700 }}>2. How Data is Used &amp; Protected</h3>
        <p>
          All access tokens and API credentials are encrypted at rest using <strong>Web Crypto AES-GCM</strong>. Ingested lead data is isolated per multi-tenant workspace with strict Row Level Security (RLS). We never sell, rent, or share prospect data with third parties.
        </p>

        <h3 style={{ color: "#fff", fontSize: "16px", fontWeight: 700 }}>3. Data Retention and Deletion</h3>
        <p>
          Data is retained only as long as your workspace account remains active. Users may request immediate data deletion at any time by visiting our <a href="/data-deletion" style={{ color: "var(--primary-400)", textDecoration: "underline" }}>Data Deletion Page</a>.
        </p>

        <h3 style={{ color: "#fff", fontSize: "16px", fontWeight: 700 }}>4. Contact</h3>
        <p>
          For privacy inquiries or compliance verification, please contact our Data Protection Officer at <strong>privacy@leadiq-crm.com</strong>.
        </p>
      </div>
    </div>
  );
}
