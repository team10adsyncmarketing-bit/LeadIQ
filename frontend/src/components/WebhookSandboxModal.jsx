import React, { useState } from "react";
import { X, Sparkles, Send, Globe, QrCode, Share2, CheckCircle2, ArrowRight } from "lucide-react";
import { useSocket } from "../context/SocketContext";

export default function WebhookSandboxModal({ onClose, onWebhookTriggered }) {
  const { addToast } = useSocket();
  const [isFiring, setIsFiring] = useState(false);
  const [selectedSource, setSelectedSource] = useState("Facebook Ads");

  const templates = [
    {
      source: "WhatsApp",
      campaign: "WhatsApp_Click_to_Chat_India",
      name: "Rajesh Kumar Patel",
      company: "Patel Solar & Infra Ltd",
      city: "Ahmedabad",
      email: "rajesh@patelsolar.in",
      phone: "+91 98200 12345",
      icon: "💬"
    },
    {
      source: "IndiaMART",
      campaign: "IndiaMART_BuyLead_Push",
      name: "Vikram Singhania",
      company: "Singhania Industrial Equipment",
      city: "Delhi NCR",
      email: "v.singhania@singhaniagroup.in",
      phone: "+91 98110 54321",
      icon: "🛒"
    },
    {
      source: "Justdial",
      campaign: "Justdial_Direct_Verified_Call",
      name: "Amit Deshmukh",
      company: "Deshmukh Precision Engineering",
      city: "Pune",
      email: "amit@deshmukheng.in",
      phone: "+91 98900 65432",
      icon: "📞"
    },
    {
      source: "Facebook Ads",
      campaign: "FB_High_Intent_LeadGen_India",
      name: "Pooja Sharma",
      company: "Apex Tech Innovations",
      city: "Mumbai",
      email: "pooja.sharma@apextech.in",
      phone: "+91 98201 98765",
      icon: "📘"
    },
    {
      source: "Google Ads",
      campaign: "Google_Search_Commercial_CRM",
      name: "Dr. Ananya Iyer",
      company: "Iyer Health Solutions",
      city: "Bengaluru",
      email: "ananya@iyerhealth.in",
      phone: "+91 99000 87654",
      icon: "🔍"
    }
  ];

  const handleFireWebhook = async (item) => {
    setIsFiring(true);
    try {
      const res = await fetch("/api/webhook/lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: item.source,
          sourceCampaign: item.campaign,
          name: item.name,
          company: item.company,
          email: item.email,
          phone: item.phone,
          autoAssign: true
        })
      });

      const json = await res.json();
      if (json.success) {
        addToast({
          type: "success",
          title: `⚡ Webhook Ingested: ${item.source}`,
          message: `${item.name} (${item.company}) was captured and assigned.`
        });
        if (onWebhookTriggered) onWebhookTriggered(json.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsFiring(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "640px", padding: "28px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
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
              <Sparkles size={20} color="var(--primary-400)" />
            </div>
            <div>
              <h3 style={{ fontSize: "18px", color: "#fff" }}>Lead Capture & Webhook Sandbox</h3>
              <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                Test instant inbound routing from Facebook, Google Ads, forms & APIs
              </p>
            </div>
          </div>
          <button className="btn-icon btn-secondary" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div style={{
          background: "rgba(255, 255, 255, 0.02)",
          border: "1px solid var(--border-subtle)",
          borderRadius: "var(--radius-md)",
          padding: "14px",
          marginBottom: "18px",
          fontSize: "12.5px",
          color: "var(--text-muted)",
          lineHeight: 1.5
        }}>
          Simulate an external platform posting an HTTP POST payload to 
          <code style={{ color: "#818cf8", background: "rgba(99, 102, 241, 0.1)", padding: "2px 6px", borderRadius: "4px", margin: "0 4px" }}>
            /api/webhook/lead
          </code>.
          Watch the system capture the lead, trigger duplicate validation, balance workload, and notify the rep via WebSocket!
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "20px" }}>
          {templates.map((item, idx) => (
            <div
              key={idx}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "14px 16px",
                background: "rgba(255, 255, 255, 0.03)",
                border: "1px solid var(--border-subtle)",
                borderRadius: "var(--radius-md)",
                transition: "all 0.2s ease"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ fontSize: "22px" }}>{item.icon}</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "#fff" }}>
                    {item.name}
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>
                    {item.company} • <span style={{ color: "#38bdf8" }}>{item.source}</span> ({item.campaign})
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => handleFireWebhook(item)}
                disabled={isFiring}
              >
                <span>Simulate Intake</span>
                <ArrowRight size={14} />
              </button>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close Sandbox
          </button>
        </div>
      </div>
    </div>
  );
}
