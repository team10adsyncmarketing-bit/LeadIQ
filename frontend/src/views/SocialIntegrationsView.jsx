import React, { useState, useEffect } from "react";
import { 
  Share2, 
  MessageSquare, 
  Briefcase, 
  Globe, 
  CheckCircle2, 
  AlertCircle, 
  RefreshCw, 
  Power, 
  Trash2, 
  Send, 
  ChevronRight, 
  Check, 
  X, 
  ShieldCheck, 
  Sparkles, 
  Sliders, 
  Layers,
  ArrowRight,
  Info
} from "lucide-react";
import { useSocket } from "../context/SocketContext";

export default function SocialIntegrationsView({ onNavigateToLeads }) {
  const { addToast, socket } = useSocket();

  const [connections, setConnections] = useState([]);
  const [loading, setLoading] = useState(true);

  // Modal State for Resource Selection (Pages, Forms)
  const [activePlatformModal, setActivePlatformModal] = useState(null); // 'facebook', 'whatsapp', 'linkedin', 'google'
  const [platformResources, setPlatformResources] = useState({ pages: [], forms: [] });
  const [selectedPages, setSelectedPages] = useState([]);
  const [selectedForms, setSelectedForms] = useState([]);
  const [backfillEnabled, setBackfillEnabled] = useState(true);
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [tempConnectionId, setTempConnectionId] = useState(null);

  // Testing & Action State
  const [testingId, setTestingId] = useState(null);
  const [disconnectingId, setDisconnectingId] = useState(null);

  // Fetch Social Connections
  const fetchSocialConnections = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/hub/social/connections");
      const json = await res.json();
      if (json.success) {
        setConnections(json.connections || []);
      }
    } catch (err) {
      console.error(err);
      addToast({ type: "error", title: "Error", message: "Failed to load social connections" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSocialConnections();

    // Check URL params for post-OAuth redirect
    const params = new URLSearchParams(window.location.search);
    const connectedPlatform = params.get("connected");
    const id = params.get("id");
    if (connectedPlatform && id) {
      setTempConnectionId(id);
      handleOpenResourceSelector(connectedPlatform, id);
      // Clean URL without refresh
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  // Listen to Socket.IO real-time lead updates
  useEffect(() => {
    if (!socket) return;
    const handleLead = () => {
      fetchSocialConnections();
    };
    socket.on("integration:lead_received", handleLead);
    socket.on("lead:created", handleLead);
    return () => {
      socket.off("integration:lead_received", handleLead);
      socket.off("lead:created", handleLead);
    };
  }, [socket]);

  // Start 1-Click OAuth Flow
  const handleStartOAuth = async (platform) => {
    try {
      const res = await fetch(`/api/oauth/${platform}/start`);
      const json = await res.json();
      if (json.success && json.authUrl) {
        // Open authorization in same window or popup
        window.location.href = json.authUrl;
      } else {
        addToast({ type: "error", title: "OAuth Error", message: json.error || "Could not start authorization." });
      }
    } catch (err) {
      console.error(err);
      addToast({ type: "error", title: "Error", message: "Failed to initiate OAuth flow." });
    }
  };

  // Open Resource Selector Modal
  const handleOpenResourceSelector = async (platform, connId) => {
    setActivePlatformModal(platform);
    setTempConnectionId(connId);
    setSelectedPages([]);
    setSelectedForms([]);
    setBackfillEnabled(true);

    try {
      const res = await fetch(`/api/oauth/${platform}/resources?connectionId=${connId || ""}`);
      const json = await res.json();
      if (json.success) {
        setPlatformResources({ pages: json.pages || [], forms: json.forms || [] });
        // Auto-select first page & its forms by default
        if (json.pages && json.pages[0]) {
          setSelectedPages([json.pages[0].id]);
          const matchingForms = (json.forms || []).filter(f => f.page_id === json.pages[0].id);
          setSelectedForms(matchingForms);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Complete Resource Selection & Backfill
  const handleCompleteSubscription = async () => {
    if (!activePlatformModal || !tempConnectionId) return;
    setIsSubscribing(true);
    try {
      const res = await fetch(`/api/oauth/${activePlatformModal}/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connectionId: tempConnectionId,
          selectedPages,
          selectedForms,
          backfill: backfillEnabled
        })
      });
      const json = await res.json();
      if (json.success) {
        addToast({
          type: "success",
          title: "Account Connected & Subscribed!",
          message: json.message || "Leads from your selected forms will appear automatically."
        });
        setActivePlatformModal(null);
        fetchSocialConnections();
      } else {
        addToast({ type: "error", title: "Setup Failed", message: json.error || "Could not subscribe forms." });
      }
    } catch (err) {
      console.error(err);
      addToast({ type: "error", title: "Error", message: "Failed to complete setup." });
    } finally {
      setIsSubscribing(false);
    }
  };

  // Toggle Pause/Resume
  const handleTogglePause = async (connId) => {
    try {
      const res = await fetch(`/api/hub/social/connections/${connId}/toggle-pause`, { method: "POST" });
      const json = await res.json();
      if (json.success) {
        addToast({
          type: "info",
          title: `Account ${json.status === "paused" ? "Paused" : "Resumed"}`,
          message: json.message
        });
        fetchSocialConnections();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Toggle Individual Form
  const handleToggleSource = async (sourceId, currentEnabled, platform) => {
    try {
      const res = await fetch(`/api/oauth/${platform}/toggle-source`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId, enabled: !currentEnabled })
      });
      const json = await res.json();
      if (json.success) {
        fetchSocialConnections();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Send Test Lead
  const handleSendTestLead = async (conn) => {
    setTestingId(conn.id);
    try {
      const res = await fetch(`/api/oauth/${conn.platform}/test-lead`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId: conn.id })
      });
      const json = await res.json();
      if (json.success) {
        addToast({
          type: "success",
          title: "Test Lead Received!",
          message: `Live test lead (${json.lead?.name || "Samantha Wright"}) was auto-assigned.`
        });
        fetchSocialConnections();
      } else {
        addToast({ type: "error", title: "Test Failed", message: json.error || "Could not send test lead." });
      }
    } catch (err) {
      console.error(err);
      addToast({ type: "error", title: "Error", message: "Network error sending test lead." });
    } finally {
      setTestingId(null);
    }
  };

  // Disconnect Account
  const handleDisconnect = async (conn) => {
    if (!confirm(`Are you sure you want to disconnect ${conn.display_name}? Incoming leads from these forms will stop syncing.`)) return;
    setDisconnectingId(conn.id);
    try {
      const res = await fetch(`/api/oauth/${conn.platform}/disconnect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId: conn.id })
      });
      const json = await res.json();
      if (json.success) {
        addToast({ type: "info", title: "Disconnected", message: "Account has been disconnected." });
        fetchSocialConnections();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setDisconnectingId(null);
    }
  };

  // Platform Definitions with Branded Aesthetics
  const platformCards = [
    {
      id: "facebook",
      name: "Facebook & Instagram Lead Ads",
      category: "Social Advertising",
      description: "Direct Meta Graph API connection. Tick your Pages and Instant Forms, and leads arrive in real time.",
      icon: <Share2 size={24} color="#1877F2" />,
      btnText: "Continue with Facebook",
      btnClass: "btn-meta",
      btnBg: "#1877F2"
    },
    {
      id: "whatsapp",
      name: "WhatsApp Business Platform",
      category: "Direct Messaging",
      description: "Meta Embedded Signup popup. Connect your WhatsApp Business number with no developer setup.",
      icon: <MessageSquare size={24} color="#25D366" />,
      btnText: "Connect WhatsApp",
      btnClass: "btn-whatsapp",
      btnBg: "#25D366"
    },
    {
      id: "google",
      name: "Google Ads Lead Form Extensions",
      category: "Search & Video",
      description: "Connect Google Ads to automatically sync Search and YouTube lead assets directly into CRM.",
      icon: <Globe size={24} color="#4285F4" />,
      btnText: "Continue with Google",
      btnClass: "btn-google",
      btnBg: "#4285F4"
    },
    {
      id: "linkedin",
      name: "LinkedIn Lead Gen Forms",
      category: "B2B Social",
      description: "Sync high-intent B2B executive leads from Sponsored Content and Message Ads automatically.",
      icon: <Briefcase size={24} color="#0A66C2" />,
      btnText: "Connect with LinkedIn",
      btnClass: "btn-linkedin",
      btnBg: "#0A66C2"
    }
  ];

  return (
    <div style={{ padding: "28px", maxWidth: "1500px", margin: "0 auto" }}>
      
      {/* Header */}
      <div style={{ marginBottom: "26px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "6px" }}>
          <h1 style={{ fontSize: "28px", fontWeight: 800, letterSpacing: "-0.03em" }}>
            1-Click <span style={{ color: "var(--primary-400)" }}>Social &amp; Ad Integrations</span>
          </h1>
          <span style={{
            background: "rgba(16, 185, 129, 0.15)",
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
            <ShieldCheck size={14} />
            Zero Dev Console Required
          </span>
        </div>
        <p style={{ color: "var(--text-muted)", fontSize: "14px", maxWidth: "780px" }}>
          Connect your official ad accounts with standard OAuth. No API keys, no webhook URLs, and no manual token management. Everything is auto-subscribed and auto-assigned.
        </p>
      </div>

      {/* Security & Architecture Highlights Banner */}
      <div style={{
        padding: "16px 20px",
        borderRadius: "var(--radius-md)",
        background: "rgba(99, 102, 241, 0.08)",
        border: "1px solid rgba(99, 102, 241, 0.2)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: "14px",
        marginBottom: "28px"
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <Sparkles size={20} color="var(--primary-400)" />
          <div style={{ fontSize: "13px", color: "#e2e8f0" }}>
            <strong>LeadIQ Multi-Tenant Cloud Architecture:</strong> Tokens are encrypted at rest using <strong>Web Crypto AES-GCM</strong>. Webhook signatures are verified in constant time.
          </div>
        </div>
        <div style={{ display: "flex", gap: "16px", fontSize: "12px", color: "var(--text-dim)" }}>
          <span>✓ Auto E.164 Phone Normalization</span>
          <span>✓ Auto Deduplication</span>
          <span>✓ 30-Day Historical Backfill</span>
        </div>
      </div>

      {/* Platform Cards Grid */}
      {loading ? (
        <div style={{ textAlign: "center", padding: "60px 0", color: "var(--text-dim)" }}>
          <RefreshCw size={28} className="spin" style={{ marginBottom: "12px" }} />
          <div>Checking connected accounts...</div>
        </div>
      ) : (
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(420px, 1fr))",
          gap: "24px"
        }}>
          {platformCards.map(platform => {
            const activeConn = connections.find(c => c.platform.toLowerCase() === platform.id.toLowerCase());
            const isConnected = activeConn && activeConn.status !== "needs_reconnect";
            const isNeedsReconnect = activeConn && activeConn.status === "needs_reconnect";
            const isPaused = activeConn && activeConn.status === "paused";

            return (
              <div
                key={platform.id}
                style={{
                  background: "linear-gradient(145deg, rgba(26, 34, 57, 0.7) 0%, rgba(16, 21, 36, 0.6) 100%)",
                  border: isConnected 
                    ? (isPaused ? "1px solid rgba(245, 158, 11, 0.4)" : "1px solid rgba(16, 185, 129, 0.4)") 
                    : (isNeedsReconnect ? "1px solid rgba(239, 68, 68, 0.5)" : "1px solid var(--border-subtle)"),
                  borderRadius: "var(--radius-lg)",
                  padding: "24px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  transition: "all 0.25s ease",
                  boxShadow: isConnected ? "0 8px 24px rgba(0, 0, 0, 0.3)" : "none"
                }}
              >
                <div>
                  {/* Card Header */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "16px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                      <div style={{
                        width: "50px",
                        height: "50px",
                        borderRadius: "12px",
                        background: "rgba(255, 255, 255, 0.05)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        border: "1px solid var(--border-subtle)"
                      }}>
                        {platform.icon}
                      </div>
                      <div>
                        <h3 style={{ fontSize: "17px", fontWeight: 700, color: "#fff" }}>
                          {platform.name}
                        </h3>
                        <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                          {platform.category}
                        </span>
                      </div>
                    </div>

                    {/* Status Badge */}
                    {activeConn ? (
                      <span style={{
                        padding: "4px 10px",
                        borderRadius: "16px",
                        fontSize: "11px",
                        fontWeight: 700,
                        background: isPaused 
                          ? "rgba(245, 158, 11, 0.15)" 
                          : (isNeedsReconnect ? "rgba(239, 68, 68, 0.15)" : "rgba(16, 185, 129, 0.15)"),
                        color: isPaused 
                          ? "#fbbf24" 
                          : (isNeedsReconnect ? "#f87171" : "#34d399"),
                        border: `1px solid ${isPaused ? "rgba(245, 158, 11, 0.3)" : (isNeedsReconnect ? "rgba(239, 68, 68, 0.3)" : "rgba(16, 185, 129, 0.3)")}`
                      }}>
                        {isPaused ? "Paused" : (isNeedsReconnect ? "Needs Reconnect" : "Active & Syncing")}
                      </span>
                    ) : (
                      <span style={{
                        padding: "4px 10px",
                        borderRadius: "16px",
                        fontSize: "11px",
                        fontWeight: 600,
                        background: "rgba(255, 255, 255, 0.04)",
                        color: "var(--text-dim)",
                        border: "1px solid var(--border-subtle)"
                      }}>
                        Not Connected
                      </span>
                    )}
                  </div>

                  {/* Reconnect Warning Alert Banner */}
                  {isNeedsReconnect && (
                    <div style={{
                      padding: "10px 14px",
                      borderRadius: "6px",
                      background: "rgba(239, 68, 68, 0.12)",
                      border: "1px solid rgba(239, 68, 68, 0.3)",
                      marginBottom: "14px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between"
                    }}>
                      <div style={{ fontSize: "12px", color: "#f87171", display: "flex", alignItems: "center", gap: "6px" }}>
                        <AlertCircle size={15} />
                        Token expired or permissions changed.
                      </div>
                      <button
                        onClick={() => handleStartOAuth(platform.id)}
                        className="btn btn-secondary"
                        style={{ fontSize: "11px", padding: "4px 8px", background: "rgba(239, 68, 68, 0.2)", borderColor: "rgba(239, 68, 68, 0.4)", color: "#fff" }}
                      >
                        Reconnect Now
                      </button>
                    </div>
                  )}

                  {/* Connected Account Overview or Default Description */}
                  {activeConn ? (
                    <div style={{
                      padding: "14px",
                      borderRadius: "var(--radius-md)",
                      background: "rgba(0, 0, 0, 0.3)",
                      border: "1px solid var(--border-subtle)",
                      marginBottom: "16px"
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
                        <img
                          src={activeConn.avatar_url || "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=80&auto=format&fit=crop&q=80"}
                          alt={activeConn.display_name}
                          style={{ width: "36px", height: "36px", borderRadius: "50%", objectFit: "cover" }}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: "14px", fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {activeConn.display_name}
                          </div>
                          <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                            Connected by {activeConn.connected_by || "Admin"}
                          </div>
                        </div>
                      </div>

                      {/* Sources summary */}
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "var(--text-muted)", paddingTop: "8px", borderTop: "1px solid rgba(255, 255, 255, 0.05)" }}>
                        <span>Active Sources: <strong style={{ color: "#fff" }}>{activeConn.enabledSourcesCount || activeConn.sourcesCount || 0} forms</strong></span>
                        <span>Leads Sync: <strong style={{ color: "#34d399" }}>Instant</strong></span>
                      </div>
                    </div>
                  ) : (
                    <p style={{ color: "var(--text-muted)", fontSize: "13px", lineHeight: "1.5", marginBottom: "20px", minHeight: "42px" }}>
                      {platform.description}
                    </p>
                  )}

                  {/* Active Subscribed Forms list (if connected) */}
                  {activeConn && activeConn.sources && activeConn.sources.length > 0 && (
                    <div style={{ marginBottom: "18px" }}>
                      <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--text-dim)", textTransform: "uppercase", marginBottom: "8px" }}>
                        Subscribed Lead Forms
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        {activeConn.sources.map(src => (
                          <div
                            key={src.id}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              padding: "8px 12px",
                              borderRadius: "6px",
                              background: "rgba(255, 255, 255, 0.02)",
                              border: "1px solid var(--border-subtle)",
                              fontSize: "12px"
                            }}
                          >
                            <span style={{ color: src.enabled ? "#e2e8f0" : "var(--text-dim)", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "260px" }}>
                              {src.form_name}
                            </span>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                              <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                                {src.lead_count || 0} leads
                              </span>
                              <input
                                type="checkbox"
                                checked={src.enabled}
                                onChange={() => handleToggleSource(src.id, src.enabled, platform.id)}
                                style={{ cursor: "pointer", accentColor: "var(--primary-500)" }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Card Action Footer */}
                <div style={{
                  paddingTop: "16px",
                  borderTop: "1px solid var(--border-subtle)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px"
                }}>
                  {!activeConn ? (
                    <button
                      onClick={() => handleStartOAuth(platform.id)}
                      className="btn"
                      style={{
                        width: "100%",
                        padding: "12px",
                        background: platform.btnBg,
                        color: "#fff",
                        fontWeight: 700,
                        fontSize: "14px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "8px",
                        borderRadius: "var(--radius-sm)",
                        border: "none",
                        boxShadow: `0 4px 14px ${platform.btnBg}40`
                      }}
                    >
                      {platform.icon}
                      {platform.btnText}
                      <ArrowRight size={15} />
                    </button>
                  ) : (
                    <div style={{ display: "flex", gap: "8px", width: "100%", flexWrap: "wrap" }}>
                      <button
                        onClick={() => handleSendTestLead(activeConn)}
                        disabled={testingId === activeConn.id}
                        className="btn btn-secondary"
                        style={{ flex: 1, fontSize: "12px", padding: "8px 12px", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}
                        title="Simulate a live webhook event to test routing"
                      >
                        <Send size={13} className={testingId === activeConn.id ? "spin" : ""} />
                        {testingId === activeConn.id ? "Testing..." : "Send Test Lead"}
                      </button>

                      <button
                        onClick={() => handleTogglePause(activeConn.id)}
                        className="btn btn-ghost"
                        style={{ fontSize: "12px", padding: "8px 10px", color: isPaused ? "#34d399" : "#fbbf24" }}
                        title={isPaused ? "Resume Lead Ingestion" : "Pause Lead Ingestion"}
                      >
                        <Power size={14} style={{ marginRight: "4px" }} />
                        {isPaused ? "Resume" : "Pause"}
                      </button>

                      <button
                        onClick={() => handleDisconnect(activeConn)}
                        disabled={disconnectingId === activeConn.id}
                        className="btn btn-ghost"
                        style={{ fontSize: "12px", padding: "8px 10px", color: "#f87171" }}
                        title="Disconnect Account"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* =========================================================================
          RESOURCE SELECTION MODAL (PAGES & LEAD FORMS CHECKLIST)
          ========================================================================= */}
      {activePlatformModal && (
        <div className="modal-overlay">
          <div className="modal-card" style={{ maxWidth: "580px" }}>
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: "18px", fontWeight: 700, color: "#fff" }}>
                  Select Pages &amp; Lead Forms
                </h3>
                <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                  Choose which forms should sync leads into LeadIQ automatically.
                </div>
              </div>
              <button onClick={() => setActivePlatformModal(null)} className="btn btn-ghost" style={{ padding: "4px" }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: "20px 24px", maxHeight: "65vh", overflowY: "auto" }}>
              {/* Pages Section */}
              <div style={{ marginBottom: "20px" }}>
                <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--text-dim)", textTransform: "uppercase", marginBottom: "8px" }}>
                  1. Choose Your Business Pages
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {platformResources.pages.map(p => (
                    <label
                      key={p.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: "10px 14px",
                        borderRadius: "var(--radius-sm)",
                        background: "rgba(255, 255, 255, 0.03)",
                        border: "1px solid var(--border-subtle)",
                        cursor: "pointer",
                        fontSize: "13px"
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selectedPages.includes(p.id)}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedPages([...selectedPages, p.id]);
                          else setSelectedPages(selectedPages.filter(id => id !== p.id));
                        }}
                        style={{ accentColor: "var(--primary-500)", width: "16px", height: "16px" }}
                      />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, color: "#fff" }}>{p.name}</div>
                        <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>{p.followers}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Lead Forms Section */}
              <div style={{ marginBottom: "20px" }}>
                <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--text-dim)", textTransform: "uppercase", marginBottom: "8px" }}>
                  2. Choose Lead Forms to Ingest
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {platformResources.forms.map(f => (
                    <label
                      key={f.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: "10px 14px",
                        borderRadius: "var(--radius-sm)",
                        background: "rgba(255, 255, 255, 0.03)",
                        border: "1px solid var(--border-subtle)",
                        cursor: "pointer",
                        fontSize: "13px"
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selectedForms.some(sf => sf.id === f.id)}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedForms([...selectedForms, f]);
                          else setSelectedForms(selectedForms.filter(sf => sf.id !== f.id));
                        }}
                        style={{ accentColor: "var(--primary-500)", width: "16px", height: "16px" }}
                      />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, color: "#fff" }}>{f.name}</div>
                        <div style={{ fontSize: "11px", color: "var(--primary-400)" }}>
                          Historical Leads: {f.lead_count || 0}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Backfill 30 Days Checkbox */}
              <div style={{
                padding: "12px 14px",
                borderRadius: "var(--radius-sm)",
                background: "rgba(16, 185, 129, 0.08)",
                border: "1px solid rgba(16, 185, 129, 0.2)"
              }}>
                <label style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "pointer", fontSize: "13px" }}>
                  <input
                    type="checkbox"
                    checked={backfillEnabled}
                    onChange={e => setBackfillEnabled(e.target.checked)}
                    style={{ accentColor: "#10b981", width: "16px", height: "16px" }}
                  />
                  <div>
                    <strong style={{ color: "#34d399" }}>Backfill last 30 days of leads</strong>
                    <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                      Automatically pulls existing prospects from these forms into your CRM pipeline.
                    </div>
                  </div>
                </label>
              </div>
            </div>

            <div className="modal-footer" style={{ padding: "16px 24px" }}>
              <button
                onClick={() => setActivePlatformModal(null)}
                className="btn btn-ghost"
              >
                Cancel
              </button>
              <button
                onClick={handleCompleteSubscription}
                disabled={isSubscribing || selectedForms.length === 0}
                className="btn btn-primary"
                style={{ padding: "10px 20px" }}
              >
                {isSubscribing ? "Subscribing & Syncing..." : `Finish Connection (${selectedForms.length} Forms)`}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
