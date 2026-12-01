import React, { useState, useEffect } from "react";
import { 
  Globe, 
  Share2, 
  Search, 
  MessageSquare,
  FileSpreadsheet,
  Copy, 
  Check, 
  Key, 
  Sparkles, 
  Code, 
  Send, 
  Trash2,
  RefreshCw,
  CheckCircle2,
  Clock,
  Activity,
  Layers,
  FileText,
  PhoneCall,
  Zap,
  RotateCcw,
  X,
  ChevronRight,
  Filter
} from "lucide-react";
import { useSocket } from "../context/SocketContext";
import SocialIntegrationsView from "./SocialIntegrationsView";
import SafeInput from "../components/SafeInput";

export default function IntegrationsView() {
  const { addToast, socket } = useSocket();

  // Navigation Tabs: 'social', 'hub', 'logs', 'apikeys'
  const [activeTab, setActiveTab] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("connected") || window.location.pathname.includes("/social")) {
      return "social";
    }
    return "social"; // Default to Privyr-style 1-click OAuth connect
  });
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");

  // Data States
  const [connections, setConnections] = useState([]);
  const [loadingConnections, setLoadingConnections] = useState(true);
  const [events, setEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [apiKeys, setApiKeys] = useState([]);
  const [loadingKeys, setLoadingKeys] = useState(false);

  // Active Connection for 3-Step Wizard Drawer
  const [activeConnection, setActiveConnection] = useState(null);
  const [wizardStep, setWizardStep] = useState(1);
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [copiedField, setCopiedField] = useState(null);

  // Wizard Test Lead State
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testResponse, setTestResponse] = useState(null);
  const [waitingLeadReceived, setWaitingLeadReceived] = useState(false);
  const [receivedLeadData, setReceivedLeadData] = useState(null);

  // Field Mapping State inside Wizard
  const [fieldMappings, setFieldMappings] = useState({});
  const [isSavingMapping, setIsSavingMapping] = useState(false);

  // Inspection & Payload Modals
  const [inspectEvent, setInspectEvent] = useState(null);
  const [retryingEventId, setRetryingEventId] = useState(null);

  // New API Key Modal State
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [createdPlainKey, setCreatedPlainKey] = useState(null);
  const [isCreatingKey, setIsCreatingKey] = useState(false);

  // WhatsApp QR Generator state
  const [waPhone, setWaPhone] = useState("+91 98765 43210");
  const [waMessage, setWaMessage] = useState("Namaste! I would like to learn more about your services.");
  const [waCampaign, setWaCampaign] = useState("whatsapp_inbound_india");

  // Fetch Connections
  const fetchConnections = async () => {
    try {
      setLoadingConnections(true);
      const res = await fetch("/api/hub/connections");
      const json = await res.json();
      if (json.success) {
        setConnections(json.connections || []);
      }
    } catch (err) {
      console.error(err);
      addToast({ type: "error", title: "Error", message: "Failed to load integration connections" });
    } finally {
      setLoadingConnections(false);
    }
  };

  // Fetch Events Audit Log
  const fetchEvents = async () => {
    try {
      setLoadingEvents(true);
      const res = await fetch("/api/hub/events?limit=100");
      const json = await res.json();
      if (json.success) {
        setEvents(json.events || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingEvents(false);
    }
  };

  // Fetch API Keys
  const fetchApiKeys = async () => {
    try {
      setLoadingKeys(true);
      const res = await fetch("/api/v1/api-keys");
      const json = await res.json();
      if (json.success) {
        setApiKeys(json.keys || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingKeys(false);
    }
  };

  useEffect(() => {
    fetchConnections();
    fetchEvents();
    fetchApiKeys();
  }, []);

  // Listen to Real-Time Inbound Leads via Socket.IO
  useEffect(() => {
    if (!socket) return;

    const handleInboundLead = (data) => {
      // If wizard is open and listening for this connection
      if (activeConnection && (!data.connectionId || data.connectionId === activeConnection.id)) {
        setWaitingLeadReceived(true);
        setReceivedLeadData(data);
        addToast({
          type: "success",
          title: "Lead Received Instantly!",
          message: `${data.leadName || "Prospect"} was ingested & auto-assigned.`
        });
      }

      // Refresh connections & events
      fetchConnections();
      fetchEvents();
    };

    socket.on("integration:lead_received", handleInboundLead);
    socket.on("lead:created", () => {
      fetchConnections();
      fetchEvents();
    });

    return () => {
      socket.off("integration:lead_received", handleInboundLead);
    };
  }, [socket, activeConnection]);

  // Open 3-Step Wizard for a Connection
  const handleOpenWizard = (conn) => {
    setActiveConnection(conn);
    setWizardStep(1);
    setIsWizardOpen(true);
    setWaitingLeadReceived(false);
    setReceivedLeadData(null);
    setTestResponse(null);
    setFieldMappings(conn.field_mappings || {
      name: "name",
      phone: "phone",
      email: "email",
      company: "company",
      message: "message"
    });
  };

  // Copy to Clipboard Helper
  const handleCopy = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(key);
    addToast({ type: "success", title: "Copied!", message: "Copied to clipboard." });
    setTimeout(() => setCopiedField(null), 2500);
  };

  // Trigger Send Test Lead in Step 2
  const handleSendTestLead = async () => {
    if (!activeConnection) return;
    setIsSendingTest(true);
    try {
      const res = await fetch(`/api/hub/connections/${activeConnection.id}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payload: {
            name: "Alex Rivera (Test Lead)",
            phone: "+1 555-890-1234",
            email: "alex.rivera@solartest.com",
            company: "Solar Dynamics Inc",
            message: "Interested in the commercial solar subscription plan.",
            source: activeConnection.name,
            is_test: true
          }
        })
      });
      const json = await res.json();
      setTestResponse(json);

      if (json.success) {
        addToast({
          type: "success",
          title: "Test Lead Sent!",
          message: `Ingested successfully and assigned to ${json.assignedTo || "Sales Rep"}`
        });
        setWizardStep(3);
        setWaitingLeadReceived(true);
        setReceivedLeadData({
          leadName: "Alex Rivera (Test Lead)",
          assignedTo: json.assignedTo,
          leadId: json.leadId
        });
      } else {
        addToast({ type: "error", title: "Test Failed", message: json.error || "Could not ingest lead" });
      }
    } catch (err) {
      console.error(err);
      addToast({ type: "error", title: "Test Error", message: "Network error sending test lead" });
    } finally {
      setIsSendingTest(false);
    }
  };

  // Save Field Mapping in Step 1
  const handleSaveMapping = async () => {
    if (!activeConnection) return;
    setIsSavingMapping(true);
    try {
      const res = await fetch(`/api/hub/connections/${activeConnection.id}/mapping`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mappings: fieldMappings })
      });
      const json = await res.json();
      if (json.success) {
        addToast({ type: "success", title: "Mappings Saved", message: "Custom field mappings updated." });
      }
    } catch (err) {
      console.error(err);
      addToast({ type: "error", title: "Error", message: "Failed to save mappings" });
    } finally {
      setIsSavingMapping(false);
    }
  };

  // Retry an Event from the Activity Log
  const handleRetryEvent = async (eventId) => {
    setRetryingEventId(eventId);
    try {
      const res = await fetch(`/api/hub/events/${eventId}/retry`, { method: "POST" });
      const json = await res.json();
      if (json.success) {
        addToast({ type: "success", title: "Event Retried", message: "Inbound lead re-processed." });
        fetchEvents();
        fetchConnections();
      } else {
        addToast({ type: "error", title: "Retry Failed", message: json.error || "Error retrying event" });
      }
    } catch (err) {
      console.error(err);
      addToast({ type: "error", title: "Error", message: "Network error during retry" });
    } finally {
      setRetryingEventId(null);
    }
  };

  // Create API Key
  const handleCreateApiKey = async () => {
    if (!newKeyName.trim()) return;
    setIsCreatingKey(true);
    try {
      const res = await fetch("/api/v1/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newKeyName.trim() })
      });
      const json = await res.json();
      if (json.success) {
        setCreatedPlainKey(json.plainKey);
        fetchApiKeys();
        addToast({ type: "success", title: "Key Created", message: "Make sure to copy your key now." });
      }
    } catch (err) {
      console.error(err);
      addToast({ type: "error", title: "Error", message: "Failed to generate API key" });
    } finally {
      setIsCreatingKey(false);
    }
  };

  // Revoke API Key
  const handleRevokeKey = async (id) => {
    if (!confirm("Are you sure you want to revoke this API key? Applications using it will lose access.")) return;
    try {
      const res = await fetch(`/api/v1/api-keys/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        addToast({ type: "info", title: "Key Revoked", message: "API key is now inactive." });
        fetchApiKeys();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Categories Filter List
  const categories = ["All", "Ads", "Forms", "Website", "Automation", "Messaging", "Import"];

  // Filtered Connections
  const filteredConnections = connections.filter(c => {
    const matchesCategory = selectedCategory === "All" || c.category.toLowerCase() === selectedCategory.toLowerCase();
    const matchesSearch = !searchQuery || 
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
      c.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.category.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  // Logo / Icon mapper
  const getProviderIcon = (type) => {
    switch (type) {
      case "facebook_leads":
        return <Share2 size={24} color="#1877F2" />;
      case "google_sheets":
        return <FileSpreadsheet size={24} color="#0F9D58" />;
      case "zapier":
        return <Zap size={24} color="#FF4F00" />;
      case "website_embed":
        return <Code size={24} color="#818cf8" />;
      case "wordpress":
        return <Globe size={24} color="#21759B" />;
      case "typeform":
        return <FileText size={24} color="#262627" />;
      case "whatsapp_click":
        return <MessageSquare size={24} color="#25D366" />;
      case "call_to_lead":
        return <PhoneCall size={24} color="#06b6d4" />;
      case "csv_import":
        return <FileSpreadsheet size={24} color="#a855f7" />;
      default:
        return <Sparkles size={24} color="#6366f1" />;
    }
  };

  return (
    <div className="integrations-page-container" style={{ padding: "28px", maxWidth: "1500px", margin: "0 auto" }}>
      
      {/* Page Header */}
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        flexWrap: "wrap",
        gap: "16px",
        marginBottom: "24px"
      }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "6px" }}>
            <h1 style={{ fontSize: "28px", fontWeight: 800, letterSpacing: "-0.03em" }}>
              Integrations <span style={{ color: "var(--primary-400)" }}>Hub</span>
            </h1>
            <span style={{
              background: "linear-gradient(135deg, rgba(99, 102, 241, 0.2), rgba(16, 185, 129, 0.2))",
              border: "1px solid rgba(16, 185, 129, 0.4)",
              color: "#34d399",
              padding: "4px 10px",
              borderRadius: "20px",
              fontSize: "12px",
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: "6px"
            }}>
              <Zap size={13} />
              Connect in 60s
            </span>
          </div>
          <p style={{ color: "var(--text-muted)", fontSize: "14px", maxWidth: "680px" }}>
            Connect any lead source in under 60 seconds with zero coding. All leads are automatically normalized, deduped, assigned to sales executives, and alerted in real time.
          </p>
        </div>

        {/* Global Navigation Tabs */}
        <div style={{
          display: "flex",
          background: "rgba(22, 29, 49, 0.7)",
          border: "1px solid var(--border-subtle)",
          padding: "4px",
          borderRadius: "var(--radius-md)",
          gap: "4px"
        }}>
          <button
            onClick={() => setActiveTab("social")}
            className={`btn ${activeTab === "social" ? "btn-primary" : "btn-ghost"}`}
            style={{ fontSize: "13px", padding: "8px 16px", display: "flex", alignItems: "center", gap: "6px" }}
          >
            <Share2 size={15} />
            1-Click Social Connect
            <span style={{ fontSize: "10px", padding: "1px 6px", borderRadius: "8px", background: "rgba(16, 185, 129, 0.2)", color: "#34d399", fontWeight: 700 }}>
              Privyr
            </span>
          </button>
          <button
            onClick={() => setActiveTab("hub")}
            className={`btn ${activeTab === "hub" ? "btn-primary" : "btn-ghost"}`}
            style={{ fontSize: "13px", padding: "8px 16px" }}
          >
            <Layers size={15} style={{ marginRight: "6px" }} />
            Webhooks &amp; Forms
          </button>
          <button
            onClick={() => { setActiveTab("logs"); fetchEvents(); }}
            className={`btn ${activeTab === "logs" ? "btn-primary" : "btn-ghost"}`}
            style={{ fontSize: "13px", padding: "8px 16px" }}
          >
            <Activity size={15} style={{ marginRight: "6px" }} />
            Recent Activity ({events.length})
          </button>
          <button
            onClick={() => { setActiveTab("apikeys"); fetchApiKeys(); }}
            className={`btn ${activeTab === "apikeys" ? "btn-primary" : "btn-ghost"}`}
            style={{ fontSize: "13px", padding: "8px 16px" }}
          >
            <Key size={15} style={{ marginRight: "6px" }} />
            REST API Keys
          </button>
        </div>
      </div>

      {/* =========================================================================
          TAB 0: 1-CLICK SOCIAL CONNECT (PRIVYR OAUTH EXPERIENCE)
          ========================================================================= */}
      {activeTab === "social" && (
        <SocialIntegrationsView />
      )}

      {/* =========================================================================
          TAB 1: INTEGRATIONS HUB CATALOG (UNIVERSAL WEBHOOKS & FORMS)
          ========================================================================= */}
      {activeTab === "hub" && (
        <>
          {/* Controls Bar: Category Pills & Search */}
          <div style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "14px",
            marginBottom: "24px",
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid var(--border-subtle)",
            padding: "12px 18px",
            borderRadius: "var(--radius-md)"
          }}>
            {/* Category Filter Pills */}
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {categories.map(cat => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "20px",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                    border: selectedCategory === cat ? "1px solid var(--primary-500)" : "1px solid var(--border-subtle)",
                    background: selectedCategory === cat ? "rgba(99, 102, 241, 0.2)" : "rgba(255, 255, 255, 0.03)",
                    color: selectedCategory === cat ? "#fff" : "var(--text-muted)",
                    transition: "all 0.2s ease"
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div style={{ position: "relative", minWidth: "260px" }}>
              <Search size={15} style={{ position: "absolute", left: "12px", top: "12px", color: "var(--text-dim)" }} />
              <SafeInput
                policyType="search"
                type="search"
                placeholder="Search integrations..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  width: "100%",
                  padding: "9px 12px 9px 36px",
                  fontSize: "13px",
                  borderRadius: "var(--radius-sm)",
                  background: "rgba(0, 0, 0, 0.3)",
                  border: "1px solid var(--border-subtle)",
                  color: "#fff"
                }}
              />
            </div>
          </div>

          {/* Cards Grid */}
          {loadingConnections ? (
            <div style={{ textAlign: "center", padding: "60px 0", color: "var(--text-dim)" }}>
              <RefreshCw size={28} className="spin" style={{ marginBottom: "12px" }} />
              <div>Loading Integrations Hub...</div>
            </div>
          ) : filteredConnections.length === 0 ? (
            <div style={{
              textAlign: "center",
              padding: "60px 20px",
              background: "rgba(255, 255, 255, 0.01)",
              border: "1px dashed var(--border-medium)",
              borderRadius: "var(--radius-lg)"
            }}>
              <Filter size={36} color="var(--text-dim)" style={{ marginBottom: "12px" }} />
              <div style={{ fontSize: "16px", fontWeight: 700, color: "#fff", marginBottom: "6px" }}>
                No Integrations Found
              </div>
              <p style={{ color: "var(--text-muted)", fontSize: "13px" }}>
                Try adjusting your category filter or search query.
              </p>
            </div>
          ) : (
            <div style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))",
              gap: "20px"
            }}>
              {filteredConnections.map(conn => {
                const isConnected = conn.status === "connected";
                const isError = conn.status === "error";

                return (
                  <div
                    key={conn.id}
                    onClick={() => handleOpenWizard(conn)}
                    style={{
                      background: "linear-gradient(145deg, rgba(26, 34, 57, 0.6) 0%, rgba(16, 21, 36, 0.5) 100%)",
                      border: isConnected ? "1px solid rgba(16, 185, 129, 0.3)" : "1px solid var(--border-subtle)",
                      borderRadius: "var(--radius-lg)",
                      padding: "22px",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      transition: "all 0.25s ease",
                      position: "relative",
                      overflow: "hidden"
                    }}
                    onMouseEnter={e => {
                      e.currentTarget.style.transform = "translateY(-3px)";
                      e.currentTarget.style.borderColor = "var(--primary-400)";
                      e.currentTarget.style.boxShadow = "0 12px 30px rgba(0, 0, 0, 0.4)";
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.transform = "translateY(0)";
                      e.currentTarget.style.borderColor = isConnected ? "rgba(16, 185, 129, 0.3)" : "var(--border-subtle)";
                      e.currentTarget.style.boxShadow = "none";
                    }}
                  >
                    <div>
                      {/* Top Header */}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "16px" }}>
                        <div style={{
                          width: "48px",
                          height: "48px",
                          borderRadius: "12px",
                          background: "rgba(255, 255, 255, 0.05)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          border: "1px solid var(--border-subtle)"
                        }}>
                          {getProviderIcon(conn.type)}
                        </div>

                        {/* Status Badge */}
                        <div style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                          padding: "4px 10px",
                          borderRadius: "16px",
                          fontSize: "11px",
                          fontWeight: 700,
                          background: isConnected 
                            ? "rgba(16, 185, 129, 0.15)" 
                            : (isError ? "rgba(239, 68, 68, 0.15)" : "rgba(255, 255, 255, 0.05)"),
                          color: isConnected 
                            ? "#34d399" 
                            : (isError ? "#f87171" : "var(--text-dim)"),
                          border: `1px solid ${isConnected ? "rgba(16, 185, 129, 0.3)" : (isError ? "rgba(239, 68, 68, 0.3)" : "rgba(255, 255, 255, 0.08)")}`
                        }}>
                          <span style={{
                            width: "6px",
                            height: "6px",
                            borderRadius: "50%",
                            background: isConnected ? "#10b981" : (isError ? "#ef4444" : "var(--text-dim)")
                          }}></span>
                          {isConnected ? "Connected" : (isError ? "Error" : "Not connected")}
                        </div>
                      </div>

                      {/* Title & One-Line Description */}
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                        <h3 style={{ fontSize: "16px", fontWeight: 700, color: "#fff" }}>
                          {conn.name}
                        </h3>
                        <span style={{
                          fontSize: "10px",
                          padding: "2px 6px",
                          borderRadius: "4px",
                          background: "rgba(99, 102, 241, 0.15)",
                          color: "#a5b4fc",
                          border: "1px solid rgba(99, 102, 241, 0.25)"
                        }}>
                          {conn.category}
                        </span>
                      </div>
                      <p style={{ color: "var(--text-muted)", fontSize: "13px", lineHeight: "1.4", minHeight: "36px" }}>
                        {conn.description}
                      </p>
                    </div>

                    {/* Bottom Metadata & Connect Action */}
                    <div style={{
                      marginTop: "20px",
                      paddingTop: "14px",
                      borderTop: "1px solid var(--border-subtle)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between"
                    }}>
                      <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                        <div>Received: <strong style={{ color: "#fff" }}>{conn.lead_count || 0}</strong> leads</div>
                        <div>Last lead: <strong style={{ color: "var(--text-muted)" }}>{conn.last_event_at ? new Date(conn.last_event_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "Never"}</strong></div>
                      </div>

                      <button
                        className="btn btn-secondary"
                        style={{ fontSize: "12px", padding: "6px 12px", display: "flex", alignItems: "center", gap: "4px" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenWizard(conn);
                        }}
                      >
                        Setup (60s)
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* =========================================================================
          TAB 2: RECENT ACTIVITY LOG TAB (AUDIT TRAIL - LAST 100)
          ========================================================================= */}
      {activeTab === "logs" && (
        <div style={{
          background: "var(--bg-glass-card)",
          border: "1px solid var(--border-subtle)",
          borderRadius: "var(--radius-lg)",
          padding: "22px"
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
            <div>
              <h2 style={{ fontSize: "18px", fontWeight: 700, color: "#fff" }}>
                Recent Inbound Activity Log
              </h2>
              <p style={{ color: "var(--text-muted)", fontSize: "13px" }}>
                Live audit trail of the last 100 webhook events received from external channels.
              </p>
            </div>
            <button
              onClick={fetchEvents}
              className="btn btn-secondary"
              style={{ fontSize: "12px", padding: "6px 12px" }}
            >
              <RefreshCw size={13} style={{ marginRight: "6px" }} className={loadingEvents ? "spin" : ""} />
              Refresh Events
            </button>
          </div>

          {loadingEvents ? (
            <div style={{ textAlign: "center", padding: "40px 0", color: "var(--text-dim)" }}>
              <RefreshCw size={24} className="spin" style={{ marginBottom: "8px" }} />
              <div>Fetching event logs...</div>
            </div>
          ) : events.length === 0 ? (
            <div style={{ textAlign: "center", padding: "40px 0", color: "var(--text-dim)" }}>
              <Activity size={32} style={{ marginBottom: "8px" }} />
              <div>No webhook events logged yet. Connect a channel or click "Send Test Lead".</div>
            </div>
          ) : (
            <div className="table-container" style={{ overflowX: "auto" }}>
              <table className="data-table" style={{ width: "100%", fontSize: "13px" }}>
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Channel / Connection</th>
                    <th>Prospect Info</th>
                    <th>Lead ID</th>
                    <th>Time</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map(evt => {
                    const isSuccess = evt.status === "success";
                    const isDuplicate = evt.status === "duplicate";
                    const isFailed = evt.status === "failed";

                    const prospectName = evt.payload?.name || evt.payload?.full_name || "Anonymous";
                    const prospectEmail = evt.payload?.email || "No email";
                    const prospectPhone = evt.payload?.phone || "No phone";

                    return (
                      <tr key={evt.id}>
                        <td>
                          <span style={{
                            padding: "3px 8px",
                            borderRadius: "12px",
                            fontSize: "11px",
                            fontWeight: 700,
                            background: isSuccess ? "rgba(16, 185, 129, 0.2)" : (isDuplicate ? "rgba(245, 158, 11, 0.2)" : "rgba(239, 68, 68, 0.2)"),
                            color: isSuccess ? "#34d399" : (isDuplicate ? "#fbbf24" : "#f87171"),
                            border: `1px solid ${isSuccess ? "rgba(16, 185, 129, 0.3)" : (isDuplicate ? "rgba(245, 158, 11, 0.3)" : "rgba(239, 68, 68, 0.3)")}`
                          }}>
                            {evt.status.toUpperCase()}
                          </span>
                        </td>
                        <td>
                          <code style={{ fontFamily: "var(--font-mono)", fontSize: "11px", color: "#a5b4fc" }}>
                            {evt.connection_id}
                          </code>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: "#fff" }}>{prospectName}</div>
                          <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>{prospectEmail} • {prospectPhone}</div>
                        </td>
                        <td>
                          {evt.lead_id ? (
                            <span style={{ fontFamily: "var(--font-mono)", fontSize: "11px", color: "var(--accent-cyan)" }}>
                              {evt.lead_id}
                            </span>
                          ) : (
                            <span style={{ color: "var(--text-dim)" }}>-</span>
                          )}
                        </td>
                        <td style={{ color: "var(--text-muted)", fontSize: "12px" }}>
                          {new Date(evt.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button
                              className="btn btn-ghost"
                              style={{ padding: "4px 8px", fontSize: "11px" }}
                              onClick={() => setInspectEvent(evt)}
                              title="Inspect Payload"
                            >
                              <FileText size={13} style={{ marginRight: "4px" }} />
                              Payload
                            </button>
                            <button
                              className="btn btn-secondary"
                              style={{ padding: "4px 8px", fontSize: "11px" }}
                              onClick={() => handleRetryEvent(evt.id)}
                              disabled={retryingEventId === evt.id}
                              title="Retry Webhook Ingestion"
                            >
                              <RotateCcw size={12} className={retryingEventId === evt.id ? "spin" : ""} style={{ marginRight: "4px" }} />
                              Retry
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 3: REST API KEYS MANAGEMENT (FOR ZAPIER, MAKE, N8N)
          ========================================================================= */}
      {activeTab === "apikeys" && (
        <div style={{
          background: "var(--bg-glass-card)",
          border: "1px solid var(--border-subtle)",
          borderRadius: "var(--radius-lg)",
          padding: "24px"
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "20px" }}>
            <div>
              <h2 style={{ fontSize: "18px", fontWeight: 700, color: "#fff" }}>
                Inbound REST API Keys
              </h2>
              <p style={{ color: "var(--text-muted)", fontSize: "13px", maxWidth: "600px" }}>
                Use these API keys to authenticate direct HTTP requests from Zapier, Make, n8n, or backend scripts at <code style={{ color: "var(--primary-400)" }}>POST /api/v1/leads</code>.
              </p>
            </div>
            <button
              onClick={() => {
                setNewKeyName("");
                setCreatedPlainKey(null);
                setIsKeyModalOpen(true);
              }}
              className="btn btn-primary"
              style={{ fontSize: "13px" }}
            >
              <Key size={14} style={{ marginRight: "6px" }} />
              + Create New API Key
            </button>
          </div>

          {loadingKeys ? (
            <div style={{ textAlign: "center", padding: "40px", color: "var(--text-dim)" }}>
              <RefreshCw size={24} className="spin" />
            </div>
          ) : apiKeys.length === 0 ? (
            <div style={{
              textAlign: "center",
              padding: "40px",
              background: "rgba(0, 0, 0, 0.2)",
              borderRadius: "var(--radius-md)",
              border: "1px dashed var(--border-subtle)"
            }}>
              <Key size={32} color="var(--text-dim)" style={{ marginBottom: "8px" }} />
              <div style={{ color: "#fff", fontWeight: 600 }}>No Active API Keys</div>
              <p style={{ color: "var(--text-muted)", fontSize: "12px", marginTop: "4px" }}>
                Generate your first API key to connect automated webhook workflows.
              </p>
            </div>
          ) : (
            <div className="table-container">
              <table className="data-table" style={{ width: "100%", fontSize: "13px" }}>
                <thead>
                  <tr>
                    <th>Key Name</th>
                    <th>Key Prefix</th>
                    <th>Created By</th>
                    <th>Created At</th>
                    <th>Last Used</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {apiKeys.map(k => (
                    <tr key={k.id}>
                      <td style={{ fontWeight: 600, color: "#fff" }}>{k.name}</td>
                      <td>
                        <code style={{ fontFamily: "var(--font-mono)", fontSize: "12px", color: "var(--primary-400)" }}>
                          {k.prefix}
                        </code>
                      </td>
                      <td style={{ color: "var(--text-muted)" }}>{k.created_by || "Admin"}</td>
                      <td style={{ color: "var(--text-dim)" }}>{new Date(k.created_at).toLocaleDateString()}</td>
                      <td style={{ color: k.last_used_at ? "#34d399" : "var(--text-dim)" }}>
                        {k.last_used_at ? new Date(k.last_used_at).toLocaleDateString() : "Never"}
                      </td>
                      <td>
                        <button
                          onClick={() => handleRevokeKey(k.id)}
                          className="btn btn-ghost"
                          style={{ color: "#f87171", fontSize: "12px", padding: "4px 8px" }}
                        >
                          <Trash2 size={13} style={{ marginRight: "4px" }} />
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Quick Code Example */}
          <div style={{ marginTop: "24px", padding: "16px", borderRadius: "var(--radius-md)", background: "rgba(0, 0, 0, 0.4)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: "12px", fontWeight: 700, color: "#a5b4fc", marginBottom: "6px" }}>
              Ready-to-use cURL Example:
            </div>
            <pre style={{ margin: 0, fontSize: "12px", fontFamily: "var(--font-mono)", color: "#e2e8f0", overflowX: "auto" }}>
{`curl -X POST "${window.location.origin}/api/v1/leads" \\
  -H "Authorization: Bearer <YOUR_API_KEY>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "Jane Miller",
    "phone": "+1 555-432-1098",
    "email": "jane.miller@techcorp.com",
    "company": "TechCorp Solutions",
    "message": "Inquiry via Zapier CRM sync"
  }'`}
            </pre>
          </div>
        </div>
      )}

      {/* =========================================================================
          STEP-BY-STEP WIZARD SLIDE-OVER DRAWER (3 STEPS MAXIMUM)
          ========================================================================= */}
      {isWizardOpen && activeConnection && (
        <div style={{
          position: "fixed",
          top: 0,
          right: 0,
          bottom: 0,
          width: "560px",
          maxWidth: "100vw",
          background: "var(--bg-surface-elevated)",
          borderLeft: "1px solid var(--border-medium)",
          boxShadow: "-10px 0 40px rgba(0, 0, 0, 0.7)",
          zIndex: 1000,
          display: "flex",
          flexDirection: "column",
          animation: "slideInRight 0.25s ease-out"
        }}>
          {/* Drawer Header */}
          <div style={{
            padding: "20px 24px",
            borderBottom: "1px solid var(--border-subtle)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <div style={{
                width: "40px",
                height: "40px",
                borderRadius: "10px",
                background: "rgba(255, 255, 255, 0.05)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center"
              }}>
                {getProviderIcon(activeConnection.type)}
              </div>
              <div>
                <h3 style={{ fontSize: "17px", fontWeight: 700, color: "#fff" }}>
                  {activeConnection.name}
                </h3>
                <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                  Connect in under 60 seconds • Zero Code
                </div>
              </div>
            </div>

            <button
              onClick={() => setIsWizardOpen(false)}
              className="btn btn-ghost"
              style={{ padding: "6px", borderRadius: "50%" }}
            >
              <X size={18} />
            </button>
          </div>

          {/* Stepper Progress Indicator (3 Steps Maximum) */}
          <div style={{
            display: "flex",
            borderBottom: "1px solid var(--border-subtle)",
            background: "rgba(0, 0, 0, 0.2)"
          }}>
            {[
              { num: 1, label: "Configure" },
              { num: 2, label: "Send Test Lead" },
              { num: 3, label: "Live Verification" }
            ].map(step => (
              <div
                key={step.num}
                onClick={() => setWizardStep(step.num)}
                style={{
                  flex: 1,
                  padding: "12px",
                  textAlign: "center",
                  cursor: "pointer",
                  borderBottom: wizardStep === step.num ? "2px solid var(--primary-400)" : "2px solid transparent",
                  background: wizardStep === step.num ? "rgba(99, 102, 241, 0.1)" : "transparent",
                  color: wizardStep === step.num ? "#fff" : "var(--text-dim)",
                  fontSize: "12px",
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px"
                }}
              >
                <span style={{
                  width: "18px",
                  height: "18px",
                  borderRadius: "50%",
                  fontSize: "10px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: wizardStep === step.num ? "var(--primary-500)" : "rgba(255, 255, 255, 0.1)",
                  color: "#fff"
                }}>
                  {step.num}
                </span>
                {step.label}
              </div>
            ))}
          </div>

          {/* Drawer Body Area */}
          <div style={{ flex: 1, overflowY: "auto", padding: "24px" }}>
            
            {/* ---------------------------------------------------------------
                STEP 1: CONNECT & CONFIGURE
                --------------------------------------------------------------- */}
            {wizardStep === 1 && (
              <div>
                <div style={{ marginBottom: "20px" }}>
                  <div style={{ fontSize: "14px", fontWeight: 700, color: "#fff", marginBottom: "4px" }}>
                    Step 1: Copy Your Webhook URL
                  </div>
                  <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                    Paste this unique webhook destination into your form builder, CRM trigger, or website backend.
                  </p>
                </div>

                {/* Webhook URL Input with Copy Button */}
                <div style={{ marginBottom: "16px" }}>
                  <label style={{ fontSize: "11px", fontWeight: 700, color: "var(--text-dim)", textTransform: "uppercase" }}>
                    Webhook Destination URL
                  </label>
                  <div style={{ display: "flex", gap: "8px", marginTop: "6px" }}>
                    <SafeInput
                      policyType="url"
                      type="text"
                      readOnly
                      value={activeConnection.webhook_url}
                      style={{
                        flex: 1,
                        padding: "10px 12px",
                        fontSize: "12px",
                        fontFamily: "var(--font-mono)",
                        borderRadius: "var(--radius-sm)",
                        background: "rgba(0, 0, 0, 0.4)",
                        border: "1px solid var(--border-subtle)",
                        color: "#a5b4fc"
                      }}
                    />
                    <button
                      onClick={() => handleCopy(activeConnection.webhook_url, "url")}
                      className="btn btn-secondary"
                      style={{ padding: "0 14px", fontSize: "12px", display: "flex", alignItems: "center", gap: "6px" }}
                    >
                      {copiedField === "url" ? <Check size={14} color="#34d399" /> : <Copy size={14} />}
                      Copy
                    </button>
                  </div>
                </div>

                {/* Secret Token */}
                {activeConnection.secret && (
                  <div style={{ marginBottom: "20px" }}>
                    <label style={{ fontSize: "11px", fontWeight: 700, color: "var(--text-dim)", textTransform: "uppercase" }}>
                      Secret Token (X-LeadIQ-Key)
                    </label>
                    <div style={{ display: "flex", gap: "8px", marginTop: "6px" }}>
                      <SafeInput
                        policyType="token"
                        type="text"
                        readOnly
                        value={activeConnection.secret}
                        style={{
                          flex: 1,
                          padding: "8px 12px",
                          fontSize: "12px",
                          fontFamily: "var(--font-mono)",
                          borderRadius: "var(--radius-sm)",
                          background: "rgba(0, 0, 0, 0.4)",
                          border: "1px solid var(--border-subtle)",
                          color: "#e2e8f0"
                        }}
                      />
                      <button
                        onClick={() => handleCopy(activeConnection.secret, "secret")}
                        className="btn btn-ghost"
                        style={{ padding: "0 10px", fontSize: "12px" }}
                      >
                        {copiedField === "secret" ? <Check size={14} color="#34d399" /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                )}

                {/* Provider Specific Helpers */}
                {activeConnection.type === "google_sheets" && (
                  <div style={{
                    padding: "16px",
                    borderRadius: "var(--radius-md)",
                    background: "rgba(15, 157, 88, 0.1)",
                    border: "1px solid rgba(15, 157, 88, 0.3)",
                    marginBottom: "20px"
                  }}>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "#34d399", marginBottom: "6px" }}>
                      Google Apps Script Snippet (1-Click Copy)
                    </div>
                    <ol style={{ fontSize: "12px", color: "var(--text-muted)", paddingLeft: "18px", marginBottom: "12px" }}>
                      <li>In Google Sheets or Forms &rarr; click <strong>Extensions &gt; Apps Script</strong>.</li>
                      <li>Paste this code &amp; click Save.</li>
                      <li>Click <strong>Triggers</strong> &gt; Add Trigger: "On form submit".</li>
                    </ol>
                    <button
                      onClick={() => handleCopy(`function onFormSubmit(e) {
  var payload = e.namedValues || e.values || {};
  UrlFetchApp.fetch("${activeConnection.webhook_url}", {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload)
  });
}`, "gscript")}
                      className="btn btn-primary"
                      style={{ fontSize: "12px", padding: "6px 14px" }}
                    >
                      {copiedField === "gscript" ? <Check size={14} /> : <Copy size={14} />}
                      Copy Apps Script Snippet
                    </button>
                  </div>
                )}

                {activeConnection.type === "website_embed" && (
                  <div style={{
                    padding: "16px",
                    borderRadius: "var(--radius-md)",
                    background: "rgba(99, 102, 241, 0.1)",
                    border: "1px solid rgba(99, 102, 241, 0.3)",
                    marginBottom: "20px"
                  }}>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "#a5b4fc", marginBottom: "6px" }}>
                      1-Line Auto-Capture Script
                    </div>
                    <p style={{ fontSize: "12px", color: "var(--text-muted)", marginBottom: "10px" }}>
                      Drop this tag into your website. It automatically catches form submissions with zero backend changes:
                    </p>
                    <pre style={{ padding: "8px", background: "rgba(0, 0, 0, 0.5)", borderRadius: "4px", fontSize: "11px", color: "#e2e8f0", overflowX: "auto" }}>
{`<script src="${window.location.origin}/api/webhooks/embed.js" data-connection-id="${activeConnection.id}"></script>`}
                    </pre>
                    <button
                      onClick={() => handleCopy(`<script src="${window.location.origin}/api/webhooks/embed.js" data-connection-id="${activeConnection.id}"></script>`, "embed_script")}
                      className="btn btn-secondary"
                      style={{ fontSize: "12px", padding: "6px 14px", marginTop: "10px" }}
                    >
                      {copiedField === "embed_script" ? <Check size={14} /> : <Copy size={14} />}
                      Copy &lt;script&gt; Tag
                    </button>
                  </div>
                )}

                {activeConnection.type === "whatsapp_click" && (
                  <div style={{
                    padding: "16px",
                    borderRadius: "var(--radius-md)",
                    background: "rgba(37, 211, 102, 0.1)",
                    border: "1px solid rgba(37, 211, 102, 0.3)",
                    marginBottom: "20px"
                  }}>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "#34d399", marginBottom: "8px" }}>
                      WhatsApp Link &amp; QR Generator
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "12px" }}>
                      <SafeInput
                        policyType="phone"
                        type="tel"
                        placeholder="Business Phone (e.g. +15551234567)"
                        value={waPhone}
                        onChange={e => setWaPhone(e.target.value)}
                        style={{ padding: "8px 10px", fontSize: "12px", borderRadius: "4px", background: "rgba(0, 0, 0, 0.4)", border: "1px solid var(--border-subtle)", color: "#fff" }}
                      />
                      <SafeInput
                        policyType="note"
                        type="text"
                        placeholder="Prefilled Message"
                        value={waMessage}
                        onChange={e => setWaMessage(e.target.value)}
                        style={{ padding: "8px 10px", fontSize: "12px", borderRadius: "4px", background: "rgba(0, 0, 0, 0.4)", border: "1px solid var(--border-subtle)", color: "#fff" }}
                      />
                    </div>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button
                        onClick={() => {
                          const link = `https://wa.me/${waPhone.replace(/\\D/g, "")}?text=${encodeURIComponent(waMessage)}`;
                          handleCopy(link, "wa_link");
                        }}
                        className="btn btn-primary"
                        style={{ fontSize: "12px" }}
                      >
                        {copiedField === "wa_link" ? <Check size={14} /> : <Copy size={14} />}
                        Copy WhatsApp Chat Link
                      </button>
                    </div>
                  </div>
                )}

                {/* Visual Field Mapping Editor */}
                <div style={{
                  padding: "16px",
                  borderRadius: "var(--radius-md)",
                  background: "rgba(255, 255, 255, 0.02)",
                  border: "1px solid var(--border-subtle)",
                  marginBottom: "20px"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "#fff" }}>
                      Visual Field Mapping
                    </div>
                    <button
                      onClick={handleSaveMapping}
                      disabled={isSavingMapping}
                      className="btn btn-secondary"
                      style={{ fontSize: "11px", padding: "4px 10px" }}
                    >
                      {isSavingMapping ? "Saving..." : "Save Mapping"}
                    </button>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "12px" }}>
                    {[
                      { key: "name", label: "Full Name" },
                      { key: "phone", label: "Phone Number" },
                      { key: "email", label: "Email Address" },
                      { key: "company", label: "Company Name" },
                      { key: "message", label: "Message / Query" }
                    ].map(field => (
                      <div key={field.key} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <span style={{ color: "var(--text-dim)", fontSize: "11px" }}>{field.label}:</span>
                        <SafeInput
                          policyType="label"
                          type="text"
                          value={fieldMappings[field.key] || ""}
                          onChange={e => setFieldMappings({ ...fieldMappings, [field.key]: e.target.value })}
                          placeholder={field.key}
                          style={{
                            padding: "6px 8px",
                            fontSize: "12px",
                            borderRadius: "4px",
                            background: "rgba(0, 0, 0, 0.4)",
                            border: "1px solid var(--border-subtle)",
                            color: "#fff"
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Ready to copy cURL */}
                <div style={{ marginBottom: "24px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                    <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--text-dim)", textTransform: "uppercase" }}>
                      Ready-to-copy cURL
                    </span>
                    <button
                      onClick={() => handleCopy(activeConnection.curl_example, "curl")}
                      className="btn btn-ghost"
                      style={{ fontSize: "11px", padding: "2px 6px" }}
                    >
                      {copiedField === "curl" ? "Copied" : "Copy cURL"}
                    </button>
                  </div>
                  <pre style={{ padding: "12px", background: "rgba(0, 0, 0, 0.5)", borderRadius: "var(--radius-sm)", fontSize: "11px", color: "#e2e8f0", overflowX: "auto" }}>
                    {activeConnection.curl_example}
                  </pre>
                </div>

                {/* Bottom Step Progression */}
                <button
                  onClick={() => setWizardStep(2)}
                  className="btn btn-primary"
                  style={{ width: "100%", padding: "12px", fontSize: "14px" }}
                >
                  Continue to Step 2: Send Test Lead &rarr;
                </button>
              </div>
            )}

            {/* ---------------------------------------------------------------
                STEP 2: SEND TEST LEAD
                --------------------------------------------------------------- */}
            {wizardStep === 2 && (
              <div>
                <div style={{ marginBottom: "20px" }}>
                  <div style={{ fontSize: "14px", fontWeight: 700, color: "#fff", marginBottom: "4px" }}>
                    Step 2: Send a Test Lead
                  </div>
                  <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                    Click below to send a sample prospect into LeadFlow to verify normalization, deduplication, and automatic sales rep assignment.
                  </p>
                </div>

                <div style={{
                  padding: "16px",
                  borderRadius: "var(--radius-md)",
                  background: "rgba(0, 0, 0, 0.4)",
                  border: "1px solid var(--border-subtle)",
                  marginBottom: "20px"
                }}>
                  <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--text-dim)", textTransform: "uppercase", marginBottom: "8px" }}>
                    Test Payload Preview
                  </div>
                  <pre style={{ fontSize: "12px", color: "#a5b4fc", margin: 0, fontFamily: "var(--font-mono)" }}>
{JSON.stringify({
  name: "Aarav Sharma (Test Lead)",
  phone: "+91 98765 43210",
  email: "aarav.sharma@enterprise.in",
  company: "Apex Solutions India",
  city: "Mumbai",
  message: "Interested in the commercial deployment plan.",
  source: activeConnection.name
}, null, 2)}
                  </pre>
                </div>

                <button
                  onClick={handleSendTestLead}
                  disabled={isSendingTest}
                  className="btn btn-primary"
                  style={{ width: "100%", padding: "14px", fontSize: "14px", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}
                >
                  <Send size={16} />
                  {isSendingTest ? "Ingesting & Assigning..." : "Send Test Lead Now"}
                </button>

                {testResponse && (
                  <div style={{
                    marginTop: "20px",
                    padding: "14px",
                    borderRadius: "var(--radius-md)",
                    background: testResponse.success ? "rgba(16, 185, 129, 0.1)" : "rgba(239, 68, 68, 0.1)",
                    border: `1px solid ${testResponse.success ? "rgba(16, 185, 129, 0.3)" : "rgba(239, 68, 68, 0.3)"}`
                  }}>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: testResponse.success ? "#34d399" : "#f87171" }}>
                      {testResponse.success ? "✅ Test Ingestion Succeeded!" : "❌ Ingestion Error"}
                    </div>
                    <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "4px" }}>
                      {testResponse.message}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ---------------------------------------------------------------
                STEP 3: LIVE VERIFICATION & REALTIME RADAR
                --------------------------------------------------------------- */}
            {wizardStep === 3 && (
              <div style={{ textAlign: "center", padding: "30px 10px" }}>
                {!waitingLeadReceived ? (
                  <div>
                    {/* Pulsing Radar Ring */}
                    <div style={{
                      width: "80px",
                      height: "80px",
                      borderRadius: "50%",
                      margin: "0 auto 24px",
                      background: "rgba(99, 102, 241, 0.15)",
                      border: "2px solid var(--primary-400)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      animation: "pulseGlow 2s infinite"
                    }}>
                      <Clock size={36} color="var(--primary-400)" />
                    </div>

                    <h4 style={{ fontSize: "18px", fontWeight: 700, color: "#fff", marginBottom: "6px" }}>
                      Waiting for First Lead...
                    </h4>
                    <p style={{ color: "var(--text-muted)", fontSize: "13px", maxWidth: "380px", margin: "0 auto 20px" }}>
                      Listening on live WebSockets. Submit a form or run your curl command now. This panel will turn green as soon as it arrives!
                    </p>

                    <button
                      onClick={handleSendTestLead}
                      className="btn btn-secondary"
                      style={{ fontSize: "12px" }}
                    >
                      Trigger Simulated Submission
                    </button>
                  </div>
                ) : (
                  <div>
                    {/* Vibrant Green Checkmark Circle */}
                    <div style={{
                      width: "80px",
                      height: "80px",
                      borderRadius: "50%",
                      margin: "0 auto 24px",
                      background: "rgba(16, 185, 129, 0.2)",
                      border: "2px solid #10b981",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      boxShadow: "0 0 30px rgba(16, 185, 129, 0.4)"
                    }}>
                      <CheckCircle2 size={42} color="#10b981" />
                    </div>

                    <h4 style={{ fontSize: "20px", fontWeight: 800, color: "#fff", marginBottom: "6px" }}>
                      Connected Successfully in 60s!
                    </h4>
                    <p style={{ color: "#34d399", fontSize: "13px", marginBottom: "20px", fontWeight: 600 }}>
                      Lead arrived &amp; routed into active sales queue.
                    </p>

                    <div style={{
                      padding: "16px",
                      borderRadius: "var(--radius-md)",
                      background: "rgba(0, 0, 0, 0.3)",
                      border: "1px solid var(--border-subtle)",
                      textAlign: "left",
                      marginBottom: "24px"
                    }}>
                      <div style={{ fontSize: "11px", color: "var(--text-dim)", textTransform: "uppercase" }}>Latest Ingested Lead</div>
                      <div style={{ fontSize: "15px", fontWeight: 700, color: "#fff", marginTop: "2px" }}>
                        {receivedLeadData?.leadName || "Alex Rivera"}
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--primary-400)", marginTop: "4px" }}>
                        Assigned To: <strong>{receivedLeadData?.assignedTo || "Alex Morgan"}</strong>
                      </div>
                    </div>

                    <button
                      onClick={() => setIsWizardOpen(false)}
                      className="btn btn-primary"
                      style={{ width: "100%", padding: "12px" }}
                    >
                      Done &amp; Return to Hub
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          INSPECT PAYLOAD MODAL
          ========================================================================= */}
      {inspectEvent && (
        <div className="modal-overlay">
          <div className="modal-card" style={{ maxWidth: "600px" }}>
            <div className="modal-header">
              <h3 style={{ fontSize: "17px", fontWeight: 700, color: "#fff" }}>
                Webhook Event Payload
              </h3>
              <button onClick={() => setInspectEvent(null)} className="btn btn-ghost" style={{ padding: "4px" }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: "20px" }}>
              <div style={{ display: "flex", gap: "10px", marginBottom: "12px" }}>
                <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>Connection: <strong>{inspectEvent.connection_id}</strong></span>
                <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>Status: <strong style={{ color: inspectEvent.status === "success" ? "#34d399" : "#f87171" }}>{inspectEvent.status}</strong></span>
              </div>
              <pre style={{
                padding: "14px",
                borderRadius: "var(--radius-sm)",
                background: "rgba(0, 0, 0, 0.5)",
                fontSize: "12px",
                color: "#e2e8f0",
                maxHeight: "350px",
                overflowY: "auto",
                fontFamily: "var(--font-mono)"
              }}>
                {JSON.stringify(inspectEvent.payload, null, 2)}
              </pre>
              {inspectEvent.error && (
                <div style={{ marginTop: "12px", padding: "10px", borderRadius: "4px", background: "rgba(239, 68, 68, 0.15)", color: "#f87171", fontSize: "12px" }}>
                  <strong>Error trace:</strong> {inspectEvent.error}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button onClick={() => setInspectEvent(null)} className="btn btn-primary">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          CREATE NEW API KEY MODAL
          ========================================================================= */}
      {isKeyModalOpen && (
        <div className="modal-overlay">
          <div className="modal-card" style={{ maxWidth: "500px" }}>
            <div className="modal-header">
              <h3 style={{ fontSize: "17px", fontWeight: 700, color: "#fff" }}>
                Create Inbound API Key
              </h3>
              <button onClick={() => setIsKeyModalOpen(false)} className="btn btn-ghost" style={{ padding: "4px" }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: "20px" }}>
              {!createdPlainKey ? (
                <div>
                  <label style={{ fontSize: "12px", fontWeight: 700, color: "var(--text-dim)" }}>
                    Key Name / Integration Label
                  </label>
                  <SafeInput
                    policyType="label"
                    type="text"
                    placeholder="e.g. Zapier Production, Make Scenarios, n8n Flow"
                    value={newKeyName}
                    onChange={e => setNewKeyName(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px",
                      marginTop: "6px",
                      borderRadius: "var(--radius-sm)",
                      background: "rgba(0, 0, 0, 0.3)",
                      border: "1px solid var(--border-subtle)",
                      color: "#fff"
                    }}
                  />
                  <p style={{ fontSize: "11px", color: "var(--text-muted)", marginTop: "8px" }}>
                    This key will grant write access to ingest leads directly into the CRM.
                  </p>
                </div>
              ) : (
                <div>
                  <div style={{
                    padding: "12px",
                    borderRadius: "var(--radius-sm)",
                    background: "rgba(16, 185, 129, 0.15)",
                    color: "#34d399",
                    fontSize: "12px",
                    marginBottom: "12px"
                  }}>
                    API key created! Copy this key now. For security, it will not be shown again.
                  </div>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <SafeInput
                      policyType="token"
                      type="text"
                      readOnly
                      value={createdPlainKey}
                      style={{
                        flex: 1,
                        padding: "10px",
                        fontSize: "12px",
                        fontFamily: "var(--font-mono)",
                        borderRadius: "var(--radius-sm)",
                        background: "rgba(0, 0, 0, 0.4)",
                        border: "1px solid var(--border-subtle)",
                        color: "#a5b4fc"
                      }}
                    />
                    <button
                      onClick={() => handleCopy(createdPlainKey, "api_plain")}
                      className="btn btn-primary"
                    >
                      {copiedField === "api_plain" ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div className="modal-footer">
              {!createdPlainKey ? (
                <>
                  <button onClick={() => setIsKeyModalOpen(false)} className="btn btn-ghost">
                    Cancel
                  </button>
                  <button
                    onClick={handleCreateApiKey}
                    disabled={isCreatingKey || !newKeyName.trim()}
                    className="btn btn-primary"
                  >
                    {isCreatingKey ? "Generating..." : "Generate Key"}
                  </button>
                </>
              ) : (
                <button onClick={() => setIsKeyModalOpen(false)} className="btn btn-primary">
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
