import React, { useState, useEffect } from "react";
import confetti from "canvas-confetti";
import { 
  X, 
  Phone, 
  MessageSquare, 
  Mail, 
  Calendar, 
  Building, 
  User, 
  Clock, 
  CheckCircle2, 
  AlertCircle,
  Tag, 
  Sparkles,
  ArrowRight,
  Send,
  ExternalLink
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import SafeInput from "./SafeInput";

export default function LeadDetailDrawer({ leadId, onClose, onOpenCallModal, onLeadUpdated }) {
  const { users, currentUser } = useAuth();
  const { addToast } = useSocket();

  const [lead, setLead] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("timeline"); // 'timeline', 'notes', 'followup'
  const [newNote, setNewNote] = useState("");
  const [isSubmittingNote, setIsSubmittingNote] = useState(false);

  // Follow-up form state
  const [followUpDate, setFollowUpDate] = useState(new Date().toISOString().split('T')[0]);
  const [followUpTime, setFollowUpTime] = useState("14:00");
  const [followUpType, setFollowUpType] = useState("Callback");
  const [followUpNotes, setFollowUpNotes] = useState("");
  const [isSubmittingFollowup, setIsSubmittingFollowup] = useState(false);

  // WhatsApp Cloud API Composer State
  const [waMessages, setWaMessages] = useState([]);
  const [waWindowOpen, setWaWindowOpen] = useState(false);
  const [waTemplates, setWaTemplates] = useState([]);
  const [waTemplateNote, setWaTemplateNote] = useState(null);
  const [waMode, setWaMode] = useState("template"); // 'text' | 'template'
  const [waText, setWaText] = useState("");
  const [waSelectedTemplate, setWaSelectedTemplate] = useState("");
  const [waError, setWaError] = useState(null);
  const [isSendingWa, setIsSendingWa] = useState(false);

  const fetchWhatsAppThread = async () => {
    if (!leadId) return;
    try {
      const [mRes, tRes] = await Promise.all([
        fetch(`/api/integrations/whatsapp/messages/${leadId}`),
        fetch("/api/integrations/whatsapp/templates")
      ]);
      const mJson = await mRes.json();
      const tJson = await tRes.json();
      if (mJson.success) {
        setWaMessages(mJson.messages || []);
        setWaWindowOpen(Boolean(mJson.windowOpen));
        setWaMode(mJson.windowOpen ? "text" : "template");
      }
      if (tJson.success) {
        setWaTemplates(tJson.templates || []);
        setWaTemplateNote(tJson.note || null);
        if (tJson.templates?.[0]?.name && !waSelectedTemplate) {
          setWaSelectedTemplate(tJson.templates[0].name);
        }
      }
    } catch {
      // Ignore transient errors
    }
  };

  const fetchLeadDetails = async () => {
    try {
      const res = await fetch(`/api/leads/${leadId}`);
      const json = await res.json();
      if (json.success) {
        setLead(json.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (leadId) {
      fetchLeadDetails();
      fetchWhatsAppThread();
    }
  }, [leadId]);

  const handleSendWhatsApp = async (e) => {
    e.preventDefault();
    if (!lead) return;
    setWaError(null);
    setIsSendingWa(true);
    try {
      const res = await fetch("/api/integrations/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadId: lead.id,
          phone: lead.phone,
          type: waMode,
          text: waText,
          templateName: waSelectedTemplate
        })
      });
      const json = await res.json();
      if (json.success) {
        setWaText("");
        addToast({ type: "success", title: "WhatsApp Sent", message: "Message queued via WhatsApp Cloud API." });
        fetchWhatsAppThread();
      } else {
        setWaError(json.error || "Failed to send WhatsApp message.");
      }
    } catch (err) {
      setWaError(err.message);
    } finally {
      setIsSendingWa(false);
    }
  };

  const handleStatusChange = async (newStatus) => {
    if (!lead) return;
    try {
      const res = await fetch(`/api/leads/${lead.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        addToast({ type: "error", title: "Status Update Failed", message: json.error || "Unable to update status" });
        return;
      }
      if (json.success) {
        setLead(prev => ({ ...prev, status: newStatus }));
        if (onLeadUpdated) onLeadUpdated(json.data);

        // Confetti celebration if deal won!
        if (newStatus === "Closed Won") {
          confetti({
            particleCount: 120,
            spread: 70,
            origin: { y: 0.6 }
          });
          addToast({
            type: "success",
            title: "🏆 DEAL CLOSED WON!",
            message: `${lead.name} (${lead.company}) - $${(lead.value || 0).toLocaleString()} ARR!`
          });
        }
        fetchLeadDetails();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleAssignChange = async (newUserId) => {
    if (!lead) return;
    try {
      const res = await fetch(`/api/leads/${lead.id}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: newUserId })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        addToast({ type: "error", title: "Assignment Failed", message: json.error || "Unable to assign lead" });
        return;
      }
      if (json.success) {
        addToast({
          type: "info",
          title: "Lead Reassigned",
          message: `Lead transferred to ${users.find(u => u.id === newUserId)?.name}.`
        });
        fetchLeadDetails();
        if (onLeadUpdated) onLeadUpdated(json.data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!newNote.trim()) return;
    setIsSubmittingNote(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}/note`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: newNote })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        addToast({ type: "error", title: "Note Failed", message: json.error || "Unable to add note" });
        return;
      }
      if (json.success) {
        setNewNote("");
        fetchLeadDetails();
        addToast({
          type: "success",
          title: "Note Added",
          message: "Note logged into lead activity stream."
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmittingNote(false);
    }
  };

  const handleCreateFollowUp = async (e) => {
    e.preventDefault();
    setIsSubmittingFollowup(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}/follow-up`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheduledDate: followUpDate,
          scheduledTime: followUpTime,
          type: followUpType,
          notes: followUpNotes
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        addToast({ type: "error", title: "Follow-up Failed", message: json.error || "Unable to schedule follow-up" });
        return;
      }
      if (json.success) {
        setFollowUpNotes("");
        setActiveTab("timeline");
        fetchLeadDetails();
        addToast({
          type: "success",
          title: "Follow-up Scheduled",
          message: `${followUpType} set for ${followUpDate} at ${followUpTime}.`
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmittingFollowup(false);
    }
  };

  const openWhatsApp = () => {
    let cleanPhone = (lead.phone || "").replace(/\D/g, "");
    if (cleanPhone.length === 10) cleanPhone = `91${cleanPhone}`;
    else if (cleanPhone.length === 11 && cleanPhone.startsWith("0")) cleanPhone = `91${cleanPhone.slice(1)}`;
    const msg = encodeURIComponent(`Hi ${lead.name || 'there'}, this is ${currentUser?.name || "our sales team"} from LeadIQ. Reaching out regarding your inquiry! How can we assist you today?`);
    window.open(`https://wa.me/${cleanPhone}?text=${msg}`, "_blank");
  };

  const openEmail = () => {
    window.location.href = `mailto:${lead.email}?subject=Follow-up regarding your inquiry with LeadFlow&body=Hi ${lead.name},%0D%0A%0D%0AIt was a pleasure connecting with you...`;
  };

  const statuses = [
    "New",
    "Assigned",
    "Connected",
    "Interested",
    "Not Interested",
    "Meeting Fixed",
    "Proposal Sent",
    "Payment Pending",
    "Closed Won",
    "Closed Lost"
  ];

  const handleDeleteLead = async () => {
    if (!window.confirm(`Archive / delete lead "${lead.name}"?`)) return;
    try {
      const res = await fetch(`/api/leads/${lead.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        addToast({ type: "error", title: "Delete failed", message: json.error || "Unable to delete lead" });
        return;
      }
      addToast({ type: "success", title: "Lead Deleted", message: `${lead.name} has been removed.` });
      if (onLeadUpdated) onLeadUpdated();
      onClose();
    } catch (err) {
      addToast({ type: "error", title: "Delete error", message: err.message });
    }
  };

  if (!lead && loading) {
    return (
      <div className="drawer-overlay" onClick={onClose}>
        <div className="drawer-panel" onClick={(e) => e.stopPropagation()} style={{ padding: "40px", textAlign: "center" }}>
          <div style={{ color: "var(--text-muted)", fontSize: "15px" }}>Loading lead details...</div>
        </div>
      </div>
    );
  }

  if (!lead) return null;

  return (
    <div className="drawer-overlay" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        {/* Drawer Header */}
        <div style={{
          padding: "20px 28px",
          borderBottom: "1px solid var(--border-subtle)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          background: "rgba(16, 21, 36, 0.95)"
        }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
              <span className={`badge priority-${(lead.priority || "medium").toLowerCase()}`}>
                {lead.priority} Priority
              </span>
              <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>
                ID: {lead.id}
              </span>
            </div>
            <h2 style={{ fontSize: "22px", color: "#fff", display: "flex", alignItems: "center", gap: "10px", overflowWrap: "anywhere" }}>
              {lead.name}
            </h2>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              onClick={handleDeleteLead}
              className="btn btn-secondary"
              style={{ color: "#fca5a5", borderColor: "rgba(239, 68, 68, 0.35)", padding: "6px 10px", fontSize: "12px" }}
              title="Delete lead"
            >
              Delete
            </button>
            <button 
              id="btn-close-lead-drawer"
              className="btn-icon btn-secondary" 
              onClick={onClose}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Lead Summary Info Banner */}
        <div style={{
          padding: "18px 28px",
          background: "rgba(255, 255, 255, 0.02)",
          borderBottom: "1px solid var(--border-subtle)",
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: "16px"
        }}>
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-dim)", textTransform: "uppercase", fontWeight: 700 }}>Company</div>
            <div style={{ fontSize: "14px", fontWeight: 600, color: "#fff", marginTop: "2px" }}>{lead.company}</div>
          </div>
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-dim)", textTransform: "uppercase", fontWeight: 700 }}>Est. Deal Value</div>
            <div style={{ fontSize: "14px", fontWeight: 700, color: "#34d399", marginTop: "2px" }}>
              ₹{(lead.value || 0).toLocaleString("en-IN")}
            </div>
          </div>
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-dim)", textTransform: "uppercase", fontWeight: 700 }}>Source Channel</div>
            <div style={{ fontSize: "14px", fontWeight: 600, color: "#38bdf8", marginTop: "2px" }}>{lead.source}</div>
          </div>
        </div>

        {/* Quick Communication Action Bar */}
        <div style={{
          padding: "16px 28px",
          display: "flex",
          gap: "10px",
          borderBottom: "1px solid var(--border-subtle)",
          background: "rgba(16, 21, 36, 0.6)"
        }}>
          <button
            id="btn-drawer-make-call"
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={() => {
              onOpenCallModal(lead);
            }}
          >
            <Phone size={16} />
            <span>Call Customer</span>
          </button>

          <button
            id="btn-drawer-whatsapp"
            className="btn btn-emerald"
            style={{ flex: 1 }}
            onClick={openWhatsApp}
          >
            <MessageSquare size={16} />
            <span>WhatsApp</span>
          </button>

          <button
            id="btn-drawer-email"
            className="btn btn-secondary"
            onClick={openEmail}
            title="Open Email Client"
          >
            <Mail size={16} />
          </button>
        </div>

        {/* Lead Status & Assignment Bar */}
        <div style={{
          padding: "16px 28px",
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "16px",
          borderBottom: "1px solid var(--border-subtle)"
        }}>
          <div>
            <label className="form-label">Lifecycle Stage</label>
            <select
              id="lead-status-select"
              className="form-select"
              value={lead.status}
              onChange={(e) => handleStatusChange(e.target.value)}
              style={{ fontWeight: 600 }}
            >
              {statuses.map(st => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="form-label">Assigned Sales Executive</label>
            <select
              id="lead-assignee-select"
              className="form-select"
              value={lead.assignedTo || ""}
              onChange={(e) => handleAssignChange(e.target.value)}
            >
              <option value="">Unassigned</option>
              {users.filter(u => u.role === "Sales Executive").map(rep => (
                <option key={rep.id} value={rep.id}>
                  {rep.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Customer Message Banner if available */}
        {lead.message && (
          <div style={{
            padding: "14px 28px",
            background: "rgba(56, 189, 248, 0.06)",
            borderBottom: "1px solid var(--border-subtle)",
            display: "flex",
            gap: "12px",
            alignItems: "flex-start"
          }}>
            <MessageSquare size={16} color="#38bdf8" style={{ marginTop: "2px", flexShrink: 0 }} />
            <div>
              <div style={{ fontSize: "11px", color: "#38bdf8", fontWeight: 700, textTransform: "uppercase" }}>
                Inbound Prospect Message / Inquiry
              </div>
              <p style={{ fontSize: "13px", color: "#f1f5f9", margin: "4px 0 0", fontStyle: "italic", lineHeight: "1.5" }}>
                "{lead.message}"
              </p>
            </div>
          </div>
        )}

        {/* Tab Navigation */}
        <div style={{
          display: "flex",
          borderBottom: "1px solid var(--border-subtle)",
          padding: "0 28px",
          background: "rgba(16, 21, 36, 0.4)",
          overflowX: "auto"
        }}>
          <button
            onClick={() => setActiveTab("timeline")}
            style={{
              padding: "12px 18px",
              background: "none",
              border: "none",
              borderBottom: activeTab === "timeline" ? "2px solid var(--primary-400)" : "2px solid transparent",
              color: activeTab === "timeline" ? "#fff" : "var(--text-muted)",
              fontWeight: 600,
              fontSize: "13px",
              cursor: "pointer",
              whiteSpace: "nowrap"
            }}
          >
            Activity Audit Trail ({lead.timeline?.length || 0})
          </button>
          <button
            onClick={() => setActiveTab("attribution")}
            style={{
              padding: "12px 18px",
              background: "none",
              border: "none",
              borderBottom: activeTab === "attribution" ? "2px solid var(--primary-400)" : "2px solid transparent",
              color: activeTab === "attribution" ? "#fff" : "var(--text-muted)",
              fontWeight: 600,
              fontSize: "13px",
              cursor: "pointer",
              whiteSpace: "nowrap"
            }}
          >
            Attribution & Routing History
          </button>
          <button
            onClick={() => setActiveTab("notes")}
            style={{
              padding: "12px 18px",
              background: "none",
              border: "none",
              borderBottom: activeTab === "notes" ? "2px solid var(--primary-400)" : "2px solid transparent",
              color: activeTab === "notes" ? "#fff" : "var(--text-muted)",
              fontWeight: 600,
              fontSize: "13px",
              cursor: "pointer",
              whiteSpace: "nowrap"
            }}
          >
            Rep Notes ({lead.notes?.length || 0})
          </button>
          <button
            onClick={() => setActiveTab("followup")}
            style={{
              padding: "12px 18px",
              background: "none",
              border: "none",
              borderBottom: activeTab === "followup" ? "2px solid var(--primary-400)" : "2px solid transparent",
              color: activeTab === "followup" ? "#fff" : "var(--text-muted)",
              fontWeight: 600,
              fontSize: "13px",
              cursor: "pointer",
              whiteSpace: "nowrap"
            }}
          >
            + Schedule Follow-up
          </button>
          <button
            onClick={() => { setActiveTab("whatsapp"); fetchWhatsAppThread(); }}
            style={{
              padding: "12px 18px",
              background: "none",
              border: "none",
              borderBottom: activeTab === "whatsapp" ? "2px solid #22c55e" : "2px solid transparent",
              color: activeTab === "whatsapp" ? "#fff" : "var(--text-muted)",
              fontWeight: 600,
              fontSize: "13px",
              cursor: "pointer",
              whiteSpace: "nowrap"
            }}
          >
            WhatsApp ({waMessages.length})
          </button>
        </div>

        {/* Tab Content */}
        <div style={{ flex: 1, overflowY: "auto", padding: "24px 28px" }}>
          {activeTab === "timeline" && (
            <div>
              <div style={{ fontSize: "12px", color: "var(--text-dim)", marginBottom: "14px", textTransform: "uppercase", fontWeight: 700 }}>
                Chronological Touchpoints & Audits
              </div>
              <div className="activity-feed-list">
                {lead.timeline && lead.timeline.length > 0 ? (
                  lead.timeline.map((act) => (
                    <div key={act.id} className="activity-item">
                      <div className="activity-icon-badge" style={{
                        background: act.badgeColor === "success" ? "rgba(16, 185, 129, 0.15)" :
                                   act.badgeColor === "warning" ? "rgba(245, 158, 11, 0.15)" :
                                   act.badgeColor === "info" ? "rgba(6, 182, 212, 0.15)" : "rgba(99, 102, 241, 0.15)",
                        color: act.badgeColor === "success" ? "#34d399" :
                               act.badgeColor === "warning" ? "#fbbf24" :
                               act.badgeColor === "info" ? "#38bdf8" : "#818cf8"
                      }}>
                        {act.actionType === "CALL_MADE" && <Phone size={15} />}
                        {act.actionType === "STATUS_CHANGED" && <CheckCircle2 size={15} />}
                        {act.actionType === "NOTE_ADDED" && <MessageSquare size={15} />}
                        {act.actionType === "FOLLOWUP_SCHEDULED" && <Calendar size={15} />}
                        {act.actionType === "LEAD_ASSIGNED" && <User size={15} />}
                        {act.actionType === "LEAD_CREATED" && <Sparkles size={15} />}
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "3px" }}>
                          <span style={{ fontWeight: 600, fontSize: "13.5px", color: "#fff" }}>
                            {act.title}
                          </span>
                          <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                            {new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p style={{ fontSize: "12.5px", color: "var(--text-muted)", lineHeight: 1.4 }}>
                          {act.description}
                        </p>
                        <div style={{ fontSize: "11px", color: "var(--text-dim)", marginTop: "4px" }}>
                          Logged by: <span style={{ color: "#818cf8" }}>{act.userName}</span> ({act.userRole})
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div style={{ textAlign: "center", color: "var(--text-dim)", padding: "30px" }}>
                    No activity recorded yet for this lead.
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "attribution" && (
            <div>
              <div style={{ fontSize: "12px", color: "var(--text-dim)", marginBottom: "14px", textTransform: "uppercase", fontWeight: 700 }}>
                Omnichannel Ingestion Metadata
              </div>

              <div style={{
                background: "rgba(255, 255, 255, 0.02)",
                border: "1px solid var(--border-subtle)",
                borderRadius: "var(--radius-md)",
                padding: "16px",
                marginBottom: "20px",
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "14px"
              }}>
                <div>
                  <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>Source Platform</div>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: "#38bdf8", textTransform: "capitalize" }}>
                    {lead.source_platform || lead.source}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>External Lead ID</div>
                  <div style={{ fontSize: "12px", fontFamily: "var(--font-mono)", color: "#f1f5f9" }}>
                    {lead.external_lead_id || "Direct Web Inbound"}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>Ad Campaign</div>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: "#fff" }}>
                    {lead.campaign_name || lead.sourceCampaign || "Default Inbound"}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>Ad / Asset ID</div>
                  <div style={{ fontSize: "12px", fontFamily: "var(--font-mono)", color: "var(--text-muted)" }}>
                    {lead.ad_id || "N/A"}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>Form ID</div>
                  <div style={{ fontSize: "12px", fontFamily: "var(--font-mono)", color: "var(--text-muted)" }}>
                    {lead.source_form_id || "Primary Contact Form"}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>Consent & Opt-in</div>
                  <div style={{ fontSize: "12px", color: "#34d399", fontWeight: 500 }}>
                    Recorded & Verified
                  </div>
                </div>
              </div>

              <div style={{ fontSize: "12px", color: "var(--text-dim)", marginBottom: "14px", textTransform: "uppercase", fontWeight: 700 }}>
                Assignment & Reassignment History
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {lead.assignment_history && lead.assignment_history.length > 0 ? (
                  lead.assignment_history.map((hist, idx) => (
                    <div key={idx} style={{
                      padding: "12px 14px",
                      background: "rgba(255, 255, 255, 0.02)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: "var(--radius-md)",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "10px"
                    }}>
                      <User size={15} color="#818cf8" style={{ marginTop: "2px", flexShrink: 0 }} />
                      <div style={{ flex: 1 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "2px" }}>
                          <span style={{ fontSize: "13px", fontWeight: 600, color: "#fff" }}>
                            Assigned to {hist.assignedToName || hist.assignedTo}
                          </span>
                          <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                            {new Date(hist.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                          {hist.reason || "Manual or Rule Assignment"}
                        </div>
                        <div style={{ fontSize: "11px", color: "var(--text-dim)", marginTop: "4px" }}>
                          Assigned by: <span style={{ color: "#38bdf8" }}>{hist.assignedBy}</span>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div style={{ textAlign: "center", color: "var(--text-dim)", padding: "20px" }}>
                    No reassignment history recorded.
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "notes" && (
            <div>
              {/* Add Note Form */}
              <form onSubmit={handleAddNote} style={{ marginBottom: "24px" }}>
                <label className="form-label">Add Internal Sales Memo</label>
                <div style={{ display: "flex", gap: "8px" }}>
                  <SafeInput
                    as="textarea"
                    policyType="note"
                    id="drawer-add-note-input"
                    className="form-textarea"
                    rows={2}
                    placeholder="Type notes from your conversation or team updates..."
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isSubmittingNote || !newNote.trim()}
                    style={{ alignSelf: "flex-end", height: "42px" }}
                  >
                    <Send size={15} />
                  </button>
                </div>
              </form>

              {/* Notes List */}
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {lead.notes && lead.notes.length > 0 ? (
                  lead.notes.map((note) => (
                    <div key={note.id} style={{
                      padding: "14px",
                      background: "rgba(255, 255, 255, 0.03)",
                      borderRadius: "var(--radius-md)",
                      border: "1px solid var(--border-subtle)"
                    }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
                        <span style={{ fontSize: "12px", fontWeight: 700, color: "#818cf8" }}>
                          {note.authorName}
                        </span>
                        <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                          {new Date(note.timestamp).toLocaleDateString()} {new Date(note.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div style={{ fontSize: "13px", color: "var(--text-main)", lineHeight: 1.5 }}>
                        {note.text}
                      </div>
                    </div>
                  ))
                ) : (
                  <div style={{ textAlign: "center", color: "var(--text-dim)", padding: "20px" }}>
                    No notes recorded yet.
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "followup" && (
            <form onSubmit={handleCreateFollowUp}>
              <div style={{ marginBottom: "14px" }}>
                <label className="form-label">Follow-up Activity Type</label>
                <select
                  className="form-select"
                  value={followUpType}
                  onChange={(e) => setFollowUpType(e.target.value)}
                >
                  <option value="Phone Callback">Phone Callback</option>
                  <option value="Demo Meeting">Product Demo / Meeting</option>
                  <option value="WhatsApp Followup">WhatsApp Follow-up</option>
                  <option value="Payment Verification">Payment Verification</option>
                </select>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "14px" }}>
                <div>
                  <label className="form-label">Scheduled Date</label>
                  <SafeInput
                    type="date"
                    policyType="date"
                    className="form-input"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="form-label">Time</label>
                  <SafeInput
                    type="time"
                    policyType="time"
                    className="form-input"
                    value={followUpTime}
                    onChange={(e) => setFollowUpTime(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div style={{ marginBottom: "18px" }}>
                <label className="form-label">Reminder Objective / Agenda</label>
                <SafeInput
                  as="textarea"
                  policyType="note"
                  className="form-textarea"
                  rows={3}
                  placeholder="E.g. Review contract terms with legal representative..."
                  value={followUpNotes}
                  onChange={(e) => setFollowUpNotes(e.target.value)}
                />
              </div>

              <button
                type="submit"
                id="btn-save-followup"
                className="btn btn-primary"
                disabled={isSubmittingFollowup}
                style={{ width: "100%" }}
              >
                <Calendar size={16} />
                <span>{isSubmittingFollowup ? "Scheduling..." : "Save Reminder & Notify Agent"}</span>
              </button>
            </form>
          )}

          {activeTab === "whatsapp" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div style={{
                padding: "10px 14px",
                borderRadius: "8px",
                background: waWindowOpen ? "rgba(34, 197, 94, 0.1)" : "rgba(245, 158, 11, 0.1)",
                border: `1px solid ${waWindowOpen ? "rgba(34, 197, 94, 0.3)" : "rgba(245, 158, 11, 0.3)"}`,
                fontSize: "12.5px",
                color: waWindowOpen ? "#4ade80" : "#fbbf24"
              }}>
                {waWindowOpen
                  ? "24-hour WhatsApp session window is open — you can send free-text messages."
                  : "Outside 24-hour customer reply window — choose an approved template message."}
              </div>

              {waTemplateNote && (
                <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>{waTemplateNote}</div>
              )}

              {waError && (
                <div style={{
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "rgba(239, 68, 68, 0.12)",
                  color: "#f87171",
                  fontSize: "12.5px"
                }}>
                  {waError}
                </div>
              )}

              <div style={{
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                maxHeight: "240px",
                overflowY: "auto",
                padding: "10px",
                borderRadius: "8px",
                background: "rgba(0,0,0,0.2)"
              }}>
                {waMessages.length === 0 ? (
                  <div style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                    No WhatsApp messages exchanged with this lead yet.
                  </div>
                ) : waMessages.map(m => (
                  <div key={m.id} style={{
                    alignSelf: m.direction === "outbound" ? "flex-end" : "flex-start",
                    maxWidth: "85%",
                    padding: "8px 12px",
                    borderRadius: "10px",
                    background: m.direction === "outbound" ? "rgba(34, 197, 94, 0.18)" : "rgba(255,255,255,0.06)",
                    fontSize: "12.5px"
                  }}>
                    <div>{m.body}</div>
                    <div style={{ fontSize: "10.5px", color: "var(--text-muted)", marginTop: "4px" }}>
                      {m.status} · {new Date(m.created_at).toLocaleTimeString()}
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSendWhatsApp} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className={`btn ${waMode === "text" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setWaMode("text")}
                    style={{ fontSize: "12px" }}
                  >
                    Free-text (24h window)
                  </button>
                  <button
                    type="button"
                    className={`btn ${waMode === "template" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setWaMode("template")}
                    style={{ fontSize: "12px" }}
                  >
                    Approved Template
                  </button>
                </div>

                {waMode === "template" ? (
                  waTemplates.length > 0 ? (
                    <select
                      className="form-select"
                      value={waSelectedTemplate}
                      onChange={e => setWaSelectedTemplate(e.target.value)}
                    >
                      {waTemplates.map(t => (
                        <option key={t.name} value={t.name}>{t.name} ({t.language || "en_US"})</option>
                      ))}
                    </select>
                  ) : (
                    <SafeInput
                      policyType="label"
                      type="text"
                      className="form-input"
                      placeholder="Approved template name (e.g. hello_world)"
                      value={waSelectedTemplate}
                      onChange={e => setWaSelectedTemplate(e.target.value)}
                    />
                  )
                ) : (
                  <SafeInput
                    as="textarea"
                    policyType="note"
                    className="form-textarea"
                    rows={3}
                    placeholder="Type a WhatsApp reply..."
                    value={waText}
                    onChange={e => setWaText(e.target.value)}
                  />
                )}

                <button type="submit" className="btn btn-primary" disabled={isSendingWa}>
                  <Send size={14} /> {isSendingWa ? "Sending..." : "Send WhatsApp Message"}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
