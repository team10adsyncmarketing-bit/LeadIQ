import React, { useState, useEffect } from "react";
import {
  Share2,
  MessageSquare,
  Globe,
  PhoneCall,
  FileSpreadsheet,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Copy,
  Check,
  Download,
  Send,
  X,
  Sliders,
  ShieldCheck,
  Clock,
  RotateCcw,
  Lock,
  Bell
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import SafeInput from "../components/SafeInput";

const PROVIDER_ICONS = {
  meta: { icon: Share2, color: "#3b82f6", bg: "rgba(59, 130, 246, 0.14)" },
  google_ads: { icon: Sparkles, color: "#f59e0b", bg: "rgba(245, 158, 11, 0.14)" },
  website: { icon: Globe, color: "#10b981", bg: "rgba(16, 185, 129, 0.14)" },
  whatsapp: { icon: MessageSquare, color: "#22c55e", bg: "rgba(34, 197, 94, 0.14)" },
  exotel: { icon: PhoneCall, color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.14)" },
  google_sheets: { icon: FileSpreadsheet, color: "#14b8a6", bg: "rgba(20, 184, 166, 0.14)" },
  tiktok: { icon: Sparkles, color: "#ec4899", bg: "rgba(236, 72, 153, 0.14)" },
  linkedin: { icon: Share2, color: "#0ea5e9", bg: "rgba(14, 165, 233, 0.14)" }
};

function StatusBadge({ status }) {
  const map = {
    connected: { label: "Connected", color: "#10b981", bg: "rgba(16, 185, 129, 0.14)" },
    needs_reconnect: { label: "Needs reconnect", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.14)" },
    error: { label: "Error", color: "#ef4444", bg: "rgba(239, 68, 68, 0.14)" },
    pending_approval: { label: "Pending platform approval", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.14)" },
    coming_soon: { label: "Coming soon", color: "#94a3b8", bg: "rgba(148, 163, 184, 0.12)" },
    disconnected: { label: "Not connected", color: "#94a3b8", bg: "rgba(148, 163, 184, 0.12)" }
  };
  const cfg = map[status] || map.disconnected;
  return (
    <span style={{
      fontSize: "11px",
      fontWeight: 700,
      padding: "4px 10px",
      borderRadius: "999px",
      color: cfg.color,
      background: cfg.bg,
      border: `1px solid ${cfg.color}33`,
      whiteSpace: "nowrap"
    }}>
      {cfg.label}
    </span>
  );
}

export default function SocialIntegrationsView() {
  const { users, currentUser } = useAuth();
  const { addToast, socket } = useSocket();

  const [cards, setCards] = useState([]);
  const [teams, setTeams] = useState([]);
  const [failedEvents, setFailedEvents] = useState([]);
  const [isAdmin, setIsAdmin] = useState(true);
  const [loading, setLoading] = useState(true);

  const [managedCard, setManagedCard] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [syncingProvider, setSyncingProvider] = useState(null);
  const [sendingTestLead, setSendingTestLead] = useState(false);

  // Meta Page multi-select state
  const [selectedPageIds, setSelectedPageIds] = useState([]);
  const [selectedFormIds, setSelectedFormIds] = useState([]);

  // Google Ads & Sheets state
  const [selectedCustomerIds, setSelectedCustomerIds] = useState([]);
  const [selectedSheetId, setSelectedSheetId] = useState("");
  const [selectedSheetName, setSelectedSheetName] = useState("Sheet1");

  // Exotel form state
  const [exotelForm, setExotelForm] = useState({
    apiKey: "",
    apiToken: "",
    accountSid: "",
    subdomain: "api.exotel.com",
    virtualNumber: ""
  });
  const [testingExotel, setTestingExotel] = useState(false);
  const [savingExotel, setSavingExotel] = useState(false);

  // Website code snippet tab
  const [snippetTab, setSnippetTab] = useState("html");

  const fetchIntegrations = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/integrations");
      const json = await res.json();
      if (json.success) {
        setCards(json.cards || []);
        setIsAdmin(Boolean(json.isAdmin));
        if (managedCard) {
          const refreshed = (json.cards || []).find(c => c.provider === managedCard.provider);
          if (refreshed) setManagedCard(refreshed);
        }
      }
    } catch (err) {
      console.error(err);
      addToast({ type: "error", title: "Load Error", message: "Could not load integrations." });
    } finally {
      setLoading(false);
    }
  };

  const fetchSupportingData = async () => {
    try {
      const [tRes, fRes] = await Promise.all([
        fetch("/api/teams"),
        fetch("/api/integrations/events/failed")
      ]);
      const tJson = await tRes.json().catch(() => ({}));
      const fJson = await fRes.json().catch(() => ({}));
      if (tJson.success) setTeams(tJson.data || []);
      if (fJson.success) setFailedEvents(fJson.events || []);
    } catch {
      // Ignore non-admin 403 for failed events
    }
  };

  useEffect(() => {
    fetchIntegrations();
    fetchSupportingData();
  }, [currentUser?.id]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    const oauthError = params.get("error");
    if (connected) {
      addToast({ type: "success", title: "Integration Connected", message: `Successfully authorized ${connected}.` });
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (oauthError) {
      addToast({ type: "error", title: "Authorization Error", message: oauthError });
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (!socket) return;
    const reload = () => {
      fetchIntegrations();
      fetchSupportingData();
    };
    socket.on("integration:updated", reload);
    socket.on("lead:created", reload);
    return () => {
      socket.off("integration:updated", reload);
      socket.off("lead:created", reload);
    };
  }, [socket]);

  const copyText = (key, value) => {
    navigator.clipboard.writeText(value || "");
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const openManageDrawer = (card) => {
    setManagedCard(card);
    const cfg = card.integration?.config || {};
    setSelectedPageIds((card.sources || []).map(s => s.external_page_id).filter(Boolean));
    setSelectedFormIds((card.sources || []).map(s => s.external_form_id).filter(Boolean));
    setSelectedCustomerIds(cfg.selectedCustomerIds || []);
    setSelectedSheetId(cfg.spreadsheetId || cfg.availableSpreadsheets?.[0]?.id || "");
    setSelectedSheetName(cfg.sheetName || "Sheet1");
    setExotelForm(prev => ({
      ...prev,
      accountSid: cfg.accountSid || "",
      subdomain: cfg.subdomain || "api.exotel.com",
      virtualNumber: cfg.virtualNumber || ""
    }));
  };

  const handlePrimaryAction = async (card) => {
    if (card.comingSoon) {
      const res = await fetch(`/api/integrations/${card.provider}/interest`, { method: "POST" });
      const json = await res.json();
      if (json.success) {
        addToast({ type: "info", title: "Interest Recorded", message: json.message });
        fetchIntegrations();
      }
      return;
    }

    if (card.status === "connected" || card.provider === "website" || card.provider === "exotel") {
      openManageDrawer(card);
      return;
    }

    if (!isAdmin) {
      addToast({ type: "error", title: "Admin Only", message: "Only organization admins can connect integrations." });
      return;
    }

    try {
      const res = await fetch(`/api/integrations/${card.provider}/connect`);
      const json = await res.json();
      if (json.authUrl) {
        window.location.href = json.authUrl;
      } else {
        addToast({
          type: "info",
          title: json.pendingApproval ? "Pending Platform Approval" : "Setup Required",
          message: json.message || json.error || "Unable to start OAuth."
        });
        fetchIntegrations();
        openManageDrawer(card);
      }
    } catch (err) {
      addToast({ type: "error", title: "Connect Error", message: err.message });
    }
  };

  const handleSyncNow = async (provider) => {
    try {
      setSyncingProvider(provider);
      const res = await fetch(`/api/integrations/${provider}/sync`, { method: "POST" });
      const json = await res.json();
      if (json.success) {
        addToast({ type: "success", title: "Sync Complete", message: `Imported ${json.imported || 0} leads from ${provider}.` });
        fetchIntegrations();
      } else {
        addToast({ type: "error", title: "Sync Failed", message: json.error || "Sync failed." });
      }
    } finally {
      setSyncingProvider(null);
    }
  };

  const handleSaveAssignmentRule = async (provider, mode, targetId = "") => {
    const res = await fetch(`/api/integrations/${provider}/settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ defaultAssignment: { mode, targetId } })
    });
    const json = await res.json();
    if (json.success) {
      addToast({ type: "success", title: "Routing Saved", message: "Default assignment rule updated." });
      fetchIntegrations();
    } else {
      addToast({ type: "error", title: "Error", message: json.error || "Could not update routing." });
    }
  };

  const handleDisconnect = async (provider) => {
    const res = await fetch(`/api/integrations/${provider}/disconnect`, { method: "POST" });
    const json = await res.json();
    if (json.success) {
      addToast({ type: "info", title: "Disconnected", message: `${provider} disconnected and tokens cleared.` });
      setManagedCard(null);
      fetchIntegrations();
    } else {
      addToast({ type: "error", title: "Error", message: json.error || "Disconnect failed." });
    }
  };

  const handleSaveMetaResources = async () => {
    const res = await fetch("/api/integrations/meta/select-resources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pageIds: selectedPageIds, formIds: selectedFormIds, runBackfill: true })
    });
    const json = await res.json();
    if (json.success) {
      addToast({ type: "success", title: "Pages Subscribed", message: `Saved ${json.sources?.length || 0} sources.` });
      fetchIntegrations();
    } else {
      addToast({ type: "error", title: "Subscription Failed", message: json.error });
    }
  };

  const handleSaveGoogleAdsCustomers = async () => {
    const res = await fetch("/api/integrations/google_ads/select-resources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerIds: selectedCustomerIds })
    });
    const json = await res.json();
    if (json.success) {
      addToast({ type: "success", title: "Saved", message: "Google Ads customer accounts updated." });
      fetchIntegrations();
    } else {
      addToast({ type: "error", title: "Error", message: json.error });
    }
  };

  const handleSaveGoogleSheet = async () => {
    const avail = managedCard?.integration?.config?.availableSpreadsheets || [];
    const sheetObj = avail.find(s => s.id === selectedSheetId);
    const res = await fetch("/api/integrations/google_sheets/select-resources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spreadsheetId: selectedSheetId,
        spreadsheetName: sheetObj?.name || selectedSheetId,
        sheetName: selectedSheetName
      })
    });
    const json = await res.json();
    if (json.success) {
      addToast({ type: "success", title: "Google Sheet Linked", message: "New leads will append automatically." });
      fetchIntegrations();
    } else {
      addToast({ type: "error", title: "Error", message: json.error });
    }
  };

  const handleTestWebsiteLead = async (endpoint) => {
    try {
      setSendingTestLead(true);
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Website Test Lead",
          phone: `+9198${Math.floor(10000000 + Math.random() * 89999999)}`,
          email: `test_${Date.now()}@example.com`,
          company: "Website Demo Co",
          message: "Sent from Website Forms test button",
          source: "Website",
          is_test: true
        })
      });
      const json = await res.json();
      if (json.success) {
        addToast({ type: "success", title: "Test Lead Created", message: `Lead ID ${json.leadId} added to Lead Inbox.` });
        fetchIntegrations();
      } else {
        addToast({ type: "error", title: "Test Failed", message: json.error });
      }
    } finally {
      setSendingTestLead(false);
    }
  };

  const handleExotelAction = async (mode) => {
    if (mode === "test") setTestingExotel(true);
    else setSavingExotel(true);
    try {
      const res = await fetch(`/api/integrations/exotel/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(exotelForm)
      });
      const json = await res.json();
      if (json.success) {
        addToast({
          type: "success",
          title: mode === "test" ? "Exotel Verified" : "Exotel Connected",
          message: json.message || "Credentials saved encrypted."
        });
        if (mode === "connect") fetchIntegrations();
      } else {
        addToast({ type: "error", title: "Exotel Error", message: json.error });
      }
    } finally {
      setTestingExotel(false);
      setSavingExotel(false);
    }
  };

  const handleRetryFailedEvent = async (eventId) => {
    const res = await fetch(`/api/integrations/events/${eventId}/retry`, { method: "POST" });
    const json = await res.json();
    if (json.success) {
      addToast({ type: "success", title: "Event Reprocessed", message: "Webhook event processed cleanly." });
    } else {
      addToast({ type: "error", title: "Retry Failed", message: json.error || "Could not process event." });
    }
    fetchSupportingData();
  };

  const htmlSnippet = managedCard?.websiteEndpoint
    ? `<form action="${managedCard.websiteEndpoint}" method="POST">\n  <input type="text" name="name" placeholder="Full Name" required />\n  <input type="tel" name="phone" placeholder="Phone Number" required />\n  <input type="email" name="email" placeholder="Email Address" />\n  <input type="text" name="_hp_trap" style="display:none" tabindex="-1" autocomplete="off" />\n  <button type="submit">Send Inquiry</button>\n</form>`
    : "";

  const jsSnippet = managedCard?.websiteEndpoint
    ? `fetch("${managedCard.websiteEndpoint}", {\n  method: "POST",\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify({\n    name: "Jane Doe",\n    phone: "+919876543210",\n    email: "jane@company.com",\n    source: "Website"\n  })\n}).then(r => r.json()).then(console.log);`
    : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {!isAdmin && (
        <div style={{
          padding: "12px 16px",
          borderRadius: "10px",
          background: "rgba(245, 158, 11, 0.1)",
          border: "1px solid rgba(245, 158, 11, 0.3)",
          color: "#fbbf24",
          display: "flex",
          alignItems: "center",
          gap: "10px",
          fontSize: "13px"
        }}>
          <Lock size={16} />
          Read-only view: only organization Admins can connect, configure, or disconnect integrations.
        </div>
      )}

      {/* 8 Privyr-style Integration Cards */}
      {loading ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))", gap: "18px" }}>
          {[1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} className="card" style={{ height: "210px", opacity: 0.45 }} />
          ))}
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))", gap: "18px" }}>
          {cards.map((card) => {
            const visual = PROVIDER_ICONS[card.provider] || PROVIDER_ICONS.website;
            const Icon = visual.icon;
            const btnLabel = card.comingSoon
              ? (card.integration?.config?.notifyRequested ? "Notify Requested" : "Notify me")
              : card.status === "needs_reconnect"
                ? "Reconnect"
                : (card.status === "connected" || card.provider === "website" || card.provider === "exotel")
                  ? "Manage"
                  : "Connect";

            return (
              <div
                key={card.provider}
                className="card"
                style={{
                  padding: "20px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "16px"
                }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", marginBottom: "12px" }}>
                    <div style={{
                      width: "42px",
                      height: "42px",
                      borderRadius: "12px",
                      background: visual.bg,
                      color: visual.color,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center"
                    }}>
                      <Icon size={20} />
                    </div>
                    <StatusBadge status={card.status} />
                  </div>

                  <h3 style={{ fontSize: "16px", fontWeight: 700, margin: "0 0 6px" }}>{card.name}</h3>
                  <p style={{ fontSize: "13px", color: "var(--text-muted)", margin: 0, lineHeight: 1.45 }}>
                    {card.description}
                  </p>

                  {card.approvalNote && (
                    <div style={{
                      marginTop: "10px",
                      fontSize: "11.5px",
                      color: "#fbbf24",
                      background: "rgba(245, 158, 11, 0.08)",
                      padding: "6px 10px",
                      borderRadius: "8px"
                    }}>
                      {card.approvalNote}
                    </div>
                  )}

                  {card.lastError && (
                    <div style={{
                      marginTop: "10px",
                      fontSize: "11.5px",
                      color: "#f87171",
                      background: "rgba(239, 68, 68, 0.08)",
                      padding: "6px 10px",
                      borderRadius: "8px"
                    }}>
                      {card.lastError}
                    </div>
                  )}
                </div>

                <div style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingTop: "12px",
                  borderTop: "1px solid var(--border-subtle)"
                }}>
                  <div style={{ fontSize: "11.5px", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: "6px" }}>
                    <Clock size={12} />
                    {card.lastSyncedAt ? `Synced ${new Date(card.lastSyncedAt).toLocaleString()}` : "Not synced yet"}
                  </div>

                  <button
                    className={`btn ${card.status === "connected" ? "btn-secondary" : "btn-primary"}`}
                    disabled={!isAdmin && !card.comingSoon && card.status !== "connected"}
                    onClick={() => handlePrimaryAction(card)}
                    style={{ padding: "7px 14px", fontSize: "12.5px" }}
                  >
                    {card.comingSoon && <Bell size={13} />}
                    {btnLabel}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Failed / Dead-letter Webhook Events (Admin only) */}
      {isAdmin && (
        <div className="card" style={{ padding: "20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <div>
              <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>Failed & Dead-Letter Webhook Events</h3>
              <p style={{ margin: "2px 0 0", fontSize: "12px", color: "var(--text-muted)" }}>
                Events that exhausted automatic retries can be inspected and retried here.
              </p>
            </div>
            <button className="btn btn-secondary" onClick={fetchSupportingData} style={{ fontSize: "12px", padding: "6px 12px" }}>
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
          {failedEvents.length === 0 ? (
            <div style={{ fontSize: "13px", color: "var(--text-muted)", padding: "12px 0" }}>
              No failed webhook events. All queued deliveries succeeded.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {failedEvents.map(ev => (
                <div key={ev.id} style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "10px 14px",
                  borderRadius: "8px",
                  background: "rgba(239, 68, 68, 0.06)",
                  border: "1px solid rgba(239, 68, 68, 0.2)"
                }}>
                  <div>
                    <div style={{ fontSize: "13px", fontWeight: 600 }}>
                      {ev.provider} · {ev.external_event_id} ({ev.status}, attempts: {ev.attempts})
                    </div>
                    <div style={{ fontSize: "12px", color: "#f87171" }}>{ev.error || "Unknown processing error"}</div>
                  </div>
                  <button className="btn btn-secondary" onClick={() => handleRetryFailedEvent(ev.id)} style={{ fontSize: "12px" }}>
                    <RotateCcw size={13} /> Retry
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Manage Integration Drawer */}
      {managedCard && (
        <div style={{
          position: "fixed",
          inset: 0,
          background: "rgba(0, 0, 0, 0.65)",
          zIndex: 1000,
          display: "flex",
          justifyContent: "flex-end"
        }}>
          <div style={{
            width: "min(560px, 100vw)",
            height: "100%",
            background: "var(--bg-surface)",
            borderLeft: "1px solid var(--border-subtle)",
            padding: "24px",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: "20px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 800 }}>{managedCard.name}</h2>
                <div style={{ marginTop: "6px", display: "flex", alignItems: "center", gap: "10px" }}>
                  <StatusBadge status={managedCard.status} />
                  {managedCard.lastSyncedAt && (
                    <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                      Last synced {new Date(managedCard.lastSyncedAt).toLocaleString()}
                    </span>
                  )}
                </div>
              </div>
              <button className="btn btn-secondary" onClick={() => setManagedCard(null)} style={{ padding: "8px" }}>
                <X size={16} />
              </button>
            </div>

            {managedCard.lastError && (
              <div style={{
                padding: "12px 14px",
                borderRadius: "10px",
                background: "rgba(239, 68, 68, 0.1)",
                border: "1px solid rgba(239, 68, 68, 0.3)",
                color: "#f87171",
                fontSize: "13px"
              }}>
                <strong>Plain-language error:</strong> {managedCard.lastError}
              </div>
            )}

            {managedCard.approvalNote && (
              <div style={{
                padding: "12px 14px",
                borderRadius: "10px",
                background: "rgba(245, 158, 11, 0.1)",
                border: "1px solid rgba(245, 158, 11, 0.3)",
                color: "#fbbf24",
                fontSize: "13px"
              }}>
                {managedCard.approvalNote}
              </div>
            )}

            {/* Top Action Bar */}
            {isAdmin && (managedCard.provider === "meta" || managedCard.provider === "google_ads") && managedCard.status === "connected" && (
              <div style={{ display: "flex", gap: "10px" }}>
                <button
                  className="btn btn-primary"
                  disabled={syncingProvider === managedCard.provider}
                  onClick={() => handleSyncNow(managedCard.provider)}
                >
                  <RefreshCw size={14} /> {syncingProvider === managedCard.provider ? "Syncing..." : "Sync now"}
                </button>
              </div>
            )}

            {/* Provider-specific panels */}
            {managedCard.provider === "website" && (
              <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ fontWeight: 700, fontSize: "14px" }}>Your Organization Website Endpoint</div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <SafeInput policyType="url" className="form-input" readOnly value={managedCard.websiteEndpoint || ""} style={{ fontSize: "12px" }} />
                  <button className="btn btn-secondary" onClick={() => copyText("webUrl", managedCard.websiteEndpoint)}>
                    {copiedKey === "webUrl" ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {["html", "js", "wordpress"].map(t => (
                    <button
                      key={t}
                      className={`btn ${snippetTab === t ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => setSnippetTab(t)}
                      style={{ fontSize: "12px", padding: "6px 10px" }}
                    >
                      {t === "html" ? "HTML Form" : t === "js" ? "JavaScript Fetch" : "WordPress / Webflow"}
                    </button>
                  ))}
                </div>

                {snippetTab !== "wordpress" ? (
                  <div style={{ position: "relative" }}>
                    <pre style={{
                      margin: 0,
                      padding: "12px",
                      borderRadius: "8px",
                      background: "rgba(0,0,0,0.35)",
                      fontSize: "11.5px",
                      overflowX: "auto"
                    }}>
                      {snippetTab === "html" ? htmlSnippet : jsSnippet}
                    </pre>
                    <button
                      className="btn btn-secondary"
                      onClick={() => copyText("snippet", snippetTab === "html" ? htmlSnippet : jsSnippet)}
                      style={{ position: "absolute", top: "8px", right: "8px", padding: "5px 8px", fontSize: "11px" }}
                    >
                      {copiedKey === "snippet" ? <Check size={12} /> : <Copy size={12} />}
                    </button>
                  </div>
                ) : (
                  <div style={{ fontSize: "12.5px", color: "var(--text-muted)", lineHeight: 1.5 }}>
                    <p style={{ margin: "0 0 8px" }}>
                      <strong>Elementor Pro / Webflow / Zapier / Make:</strong> Point your form webhook POST action to the URL above.
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await fetch("/api/integrations/website/wordpress-plugin.php");
                          if (!res.ok) throw new Error("Download failed");
                          const blob = await res.blob();
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = "leadiq-website-forms.php";
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          URL.revokeObjectURL(url);
                        } catch (err) {
                          addToast({ type: "error", title: "Download Failed", message: err.message });
                        }
                      }}
                      className="btn btn-secondary"
                      style={{ display: "inline-flex", alignItems: "center", gap: "6px", textDecoration: "none", fontSize: "12px" }}
                    >
                      <Download size={14} /> Download WordPress Plugin (.php)
                    </button>
                  </div>
                )}

                <button
                  className="btn btn-primary"
                  disabled={sendingTestLead}
                  onClick={() => handleTestWebsiteLead(managedCard.websiteEndpoint)}
                >
                  <Send size={14} /> {sendingTestLead ? "Sending..." : "Send test lead"}
                </button>
              </div>
            )}

            {managedCard.provider === "exotel" && (
              <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ fontWeight: 700, fontSize: "14px" }}>Exotel Organization Credentials</div>
                <p style={{ margin: 0, fontSize: "12px", color: "var(--text-muted)" }}>
                  Found in your Exotel Dashboard → Settings → API Settings. Credentials are verified before saving and encrypted at rest.
                </p>
                <SafeInput policyType="token" className="form-input" placeholder="Exotel API Key" value={exotelForm.apiKey} onChange={e => setExotelForm({ ...exotelForm, apiKey: e.target.value })} />
                <SafeInput policyType="token" className="form-input" type="password" placeholder="Exotel API Token" value={exotelForm.apiToken} onChange={e => setExotelForm({ ...exotelForm, apiToken: e.target.value })} />
                <SafeInput policyType="token" className="form-input" placeholder="Account SID" value={exotelForm.accountSid} onChange={e => setExotelForm({ ...exotelForm, accountSid: e.target.value })} />
                <SafeInput policyType="token" className="form-input" placeholder="Subdomain (e.g. api.exotel.com)" value={exotelForm.subdomain} onChange={e => setExotelForm({ ...exotelForm, subdomain: e.target.value })} />
                <SafeInput policyType="phone" className="form-input" type="tel" placeholder="Virtual ExoPhone Number (e.g. 08012345678)" value={exotelForm.virtualNumber} onChange={e => setExotelForm({ ...exotelForm, virtualNumber: e.target.value })} />
                {isAdmin && (
                  <div style={{ display: "flex", gap: "10px", marginTop: "4px" }}>
                    <button className="btn btn-secondary" disabled={testingExotel} onClick={() => handleExotelAction("test")}>
                      {testingExotel ? "Testing..." : "Test connection"}
                    </button>
                    <button className="btn btn-primary" disabled={savingExotel} onClick={() => handleExotelAction("connect")}>
                      {savingExotel ? "Saving..." : "Save & Connect"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {managedCard.provider === "meta" && managedCard.integration?.config?.availablePages && (
              <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ fontWeight: 700, fontSize: "14px" }}>Connected Facebook Pages & Forms</div>
                {managedCard.integration.config.availablePages.map(page => (
                  <label key={page.id} style={{ display: "flex", alignItems: "flex-start", gap: "10px", fontSize: "13px", cursor: "pointer" }}>
                    <SafeInput
                      type="checkbox"
                      checked={selectedPageIds.includes(page.id)}
                      onChange={(e) => {
                        setSelectedPageIds(prev => e.target.checked ? [...prev, page.id] : prev.filter(x => x !== page.id));
                      }}
                    />
                    <div>
                      <div style={{ fontWeight: 600 }}>{page.name}</div>
                      <div style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>
                        {page.forms?.length || 0} lead forms
                      </div>
                    </div>
                  </label>
                ))}
                {isAdmin && (
                  <button className="btn btn-primary" onClick={handleSaveMetaResources}>
                    Subscribe Pages & Sync 30 Days
                  </button>
                )}
              </div>
            )}

            {managedCard.provider === "google_ads" && (
              <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ fontWeight: 700, fontSize: "14px" }}>Google Ads Lead Form Webhook</div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <SafeInput policyType="url" className="form-input" readOnly value={managedCard.googleAdsWebhookUrl || ""} style={{ fontSize: "12px" }} />
                  <button className="btn btn-secondary" onClick={() => copyText("gadsUrl", managedCard.googleAdsWebhookUrl)}>
                    {copiedKey === "gadsUrl" ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <SafeInput policyType="token" className="form-input" readOnly value={managedCard.googleAdsWebhookKey || ""} style={{ fontSize: "12px" }} />
                  <button className="btn btn-secondary" onClick={() => copyText("gadsKey", managedCard.googleAdsWebhookKey)}>
                    {copiedKey === "gadsKey" ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
                {(managedCard.integration?.config?.availableCustomers || []).length > 0 && (
                  <>
                    <div style={{ fontWeight: 600, fontSize: "13px", marginTop: "6px" }}>Customer Accounts</div>
                    {managedCard.integration.config.availableCustomers.map(c => (
                      <label key={c.id} style={{ display: "flex", gap: "8px", fontSize: "13px" }}>
                        <SafeInput
                          type="checkbox"
                          checked={selectedCustomerIds.includes(c.id)}
                          onChange={e => setSelectedCustomerIds(prev => e.target.checked ? [...prev, c.id] : prev.filter(x => x !== c.id))}
                        />
                        {c.name} ({c.id})
                      </label>
                    ))}
                    {isAdmin && <button className="btn btn-primary" onClick={handleSaveGoogleAdsCustomers}>Save Accounts</button>}
                  </>
                )}
              </div>
            )}

            {managedCard.provider === "google_sheets" && (
              <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ fontWeight: 700, fontSize: "14px" }}>Select Target Spreadsheet</div>
                <select className="form-select" value={selectedSheetId} onChange={e => setSelectedSheetId(e.target.value)}>
                  <option value="">Select Spreadsheet...</option>
                  {(managedCard.integration?.config?.availableSpreadsheets || []).map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <SafeInput policyType="label" className="form-input" placeholder="Sheet Tab Name (e.g. Sheet1)" value={selectedSheetName} onChange={e => setSelectedSheetName(e.target.value)} />
                {isAdmin && <button className="btn btn-primary" onClick={handleSaveGoogleSheet}>Save Spreadsheet</button>}
              </div>
            )}

            {/* Default Assignment Rule Toggle */}
            <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ fontWeight: 700, fontSize: "14px", display: "flex", alignItems: "center", gap: "6px" }}>
                <Sliders size={14} /> Default Assignment Rule
              </div>
              <select
                className="form-select"
                disabled={!isAdmin}
                value={managedCard.integration?.config?.defaultAssignment?.mode || "round_robin"}
                onChange={e => handleSaveAssignmentRule(managedCard.provider, e.target.value, "")}
              >
                <option value="round_robin">Round Robin (All Active Agents)</option>
                <option value="specific_agent">Specific Agent</option>
                <option value="team">Specific Team</option>
              </select>

              {managedCard.integration?.config?.defaultAssignment?.mode === "specific_agent" && (
                <select
                  className="form-select"
                  disabled={!isAdmin}
                  value={managedCard.integration?.config?.defaultAssignment?.targetId || ""}
                  onChange={e => handleSaveAssignmentRule(managedCard.provider, "specific_agent", e.target.value)}
                >
                  <option value="">Choose Agent...</option>
                  {users.map(u => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
                </select>
              )}

              {managedCard.integration?.config?.defaultAssignment?.mode === "team" && (
                <select
                  className="form-select"
                  disabled={!isAdmin}
                  value={managedCard.integration?.config?.defaultAssignment?.targetId || ""}
                  onChange={e => handleSaveAssignmentRule(managedCard.provider, "team", e.target.value)}
                >
                  <option value="">Choose Team...</option>
                  {teams.map(t => <option key={t.id} value={t.id}>{t.teamName}</option>)}
                </select>
              )}
            </div>

            {/* Recent Leads Mini List */}
            <div className="card" style={{ padding: "16px" }}>
              <div style={{ fontWeight: 700, fontSize: "14px", marginBottom: "10px" }}>
                Recent Leads from {managedCard.name}
              </div>
              {(managedCard.recentLeads || []).length === 0 ? (
                <div style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                  No leads received from this source yet.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {managedCard.recentLeads.map(l => (
                    <div key={l.id} style={{
                      padding: "8px 10px",
                      borderRadius: "8px",
                      background: "rgba(255,255,255,0.03)",
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "12.5px"
                    }}>
                      <div>
                        <div style={{ fontWeight: 600 }}>{l.name}</div>
                        <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>{l.phone || l.email}</div>
                      </div>
                      <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                        {l.createdAt ? new Date(l.createdAt).toLocaleDateString() : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {isAdmin && managedCard.status === "connected" && managedCard.provider !== "website" && (
              <button
                className="btn btn-secondary"
                onClick={() => handleDisconnect(managedCard.provider)}
                style={{ color: "#f87171", borderColor: "rgba(239, 68, 68, 0.3)" }}
              >
                Disconnect {managedCard.name}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
