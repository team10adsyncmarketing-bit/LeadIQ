import React, { useState, useEffect } from "react";
import { 
  Filter, 
  Table, 
  Kanban, 
  Phone, 
  MessageSquare, 
  User, 
  Sparkles, 
  CheckSquare, 
  Square,
  ArrowRight,
  MoreVertical,
  Plus,
  Download,
  Globe,
  Share2,
  Search,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Layers,
  FileSpreadsheet
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";

export default function LeadsView({ searchQuery, onSelectLead, onOpenCallModal, onOpenAddLead }) {
  const { users, currentUser } = useAuth();
  const { socket, addToast } = useSocket();

  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState("table"); // 'table' or 'kanban'
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [priorityFilter, setPriorityFilter] = useState("ALL");
  const [sourceFilter, setSourceFilter] = useState("ALL");
  const [providerFilter, setProviderFilter] = useState("ALL");
  const [assigneeFilter, setAssigneeFilter] = useState(
    currentUser?.role === "Sales Executive" ? currentUser.id : "ALL"
  );
  const [campaignFilter, setCampaignFilter] = useState("ALL");
  const [newLeadIds, setNewLeadIds] = useState([]);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const playChime = () => {
    if (!soundEnabled || typeof window === "undefined") return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch {
      // Ignore autoplay restrictions
    }
  };

  // Bulk selection state
  const [selectedLeadIds, setSelectedLeadIds] = useState([]);
  const [bulkTargetUser, setBulkTargetUser] = useState("");
  const [bulkTargetStatus, setBulkTargetStatus] = useState("");
  const [isBulkAssigning, setIsBulkAssigning] = useState(false);

  const fetchLeads = async () => {
    try {
      const queryParams = new URLSearchParams();
      if (statusFilter !== "ALL") queryParams.append("status", statusFilter);
      if (priorityFilter !== "ALL") queryParams.append("priority", priorityFilter);
      if (sourceFilter !== "ALL") queryParams.append("source", sourceFilter);
      if (providerFilter !== "ALL") queryParams.append("sourceProvider", providerFilter);
      if (assigneeFilter !== "ALL") queryParams.append("assignedTo", assigneeFilter);
      if (searchQuery) queryParams.append("search", searchQuery);

      const res = await fetch(`/api/leads?${queryParams.toString()}`);
      const json = await res.json();
      if (json.success) {
        let data = json.data;
        if (campaignFilter !== "ALL") {
          data = data.filter(l => (l.campaign_name || l.sourceCampaign) === campaignFilter);
        }
        setLeads(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeads();
  }, [statusFilter, priorityFilter, sourceFilter, providerFilter, assigneeFilter, campaignFilter, searchQuery]);

  useEffect(() => {
    if (socket) {
      socket.on("lead:created", (lead) => {
        if (lead?.id) {
          setNewLeadIds(prev => [lead.id, ...prev].slice(0, 20));
          setTimeout(() => {
            setNewLeadIds(prev => prev.filter(id => id !== lead.id));
          }, 30000);
        }
        playChime();
        fetchLeads();
      });
      socket.on("lead:updated", () => fetchLeads());
      socket.on("lead:deleted", () => fetchLeads());
      socket.on("leads:bulk_assigned", () => fetchLeads());
      socket.on("leads:bulk_imported", () => fetchLeads());
      socket.on("leads:cleared", () => fetchLeads());
    }
    return () => {
      if (socket) {
        socket.off("lead:created");
        socket.off("lead:updated");
        socket.off("lead:deleted");
        socket.off("leads:bulk_assigned");
        socket.off("leads:bulk_imported");
        socket.off("leads:cleared");
      }
    };
  }, [socket]);

  // Handle multi-select
  const toggleSelectLead = (id, e) => {
    e.stopPropagation();
    setSelectedLeadIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const selectAllVisible = () => {
    if (selectedLeadIds.length === leads.length && leads.length > 0) {
      setSelectedLeadIds([]);
    } else {
      setSelectedLeadIds(leads.map(l => l.id));
    }
  };

  const handleExecuteBulkAssign = async () => {
    if (!bulkTargetUser || selectedLeadIds.length === 0) return;
    setIsBulkAssigning(true);
    try {
      const res = await fetch("/api/assignment/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadIds: selectedLeadIds,
          targetUserId: bulkTargetUser
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        addToast({ type: "error", title: "Bulk Assignment Failed", message: json.error || "Unable to bulk assign" });
      }
      if (json.success) {
        addToast({
          type: "success",
          title: "Bulk Assignment Complete",
          message: `Reassigned ${json.count} leads successfully.`
        });
        setSelectedLeadIds([]);
        fetchLeads();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsBulkAssigning(false);
    }
  };

  const handleExecuteBulkStatus = async () => {
    if (!bulkTargetStatus || selectedLeadIds.length === 0) return;
    try {
      for (const id of selectedLeadIds) {
        await fetch(`/api/leads/${id}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: bulkTargetStatus })
        });
      }
      addToast({
        type: "success",
        title: "Bulk Status Updated",
        message: `Updated status to "${bulkTargetStatus}" for ${selectedLeadIds.length} leads.`
      });
      setSelectedLeadIds([]);
      fetchLeads();
    } catch (err) {
      console.error(err);
    }
  };

  const kanbanColumns = [
    { id: "New", title: "New Inbound", color: "#38bdf8" },
    { id: "Assigned", title: "Assigned", color: "#818cf8" },
    { id: "Connected", title: "Connected", color: "#c084fc" },
    { id: "Interested", title: "Interested", color: "#fbbf24" },
    { id: "Meeting Fixed", title: "Meeting Fixed", color: "#60a5fa" },
    { id: "Proposal Sent", title: "Proposal Sent 📄", color: "#a855f7" },
    { id: "Payment Pending", title: "Payment Pending", color: "#f472b6" },
    { id: "Closed Won", title: "Closed Won 🏆", color: "#34d399" },
    { id: "Closed Lost", title: "Closed Lost", color: "#f87171" }
  ];

  const getStatusBadgeClass = (status) => {
    switch (status) {
      case "New": return "badge-new";
      case "Assigned": return "badge-assigned";
      case "Connected": return "badge-connected";
      case "Interested": return "badge-interested";
      case "Meeting Fixed": return "badge-meeting";
      case "Proposal Sent": return "badge-proposal";
      case "Payment Pending": return "badge-payment";
      case "Closed Won": return "badge-won";
      case "Closed Lost": return "badge-lost";
      default: return "badge-busy";
    }
  };

  const getSourceIcon = (source) => {
    const s = (source || "").toLowerCase();
    if (s.includes("facebook") || s.includes("meta") || s.includes("instagram")) return <Share2 size={12} color="#60a5fa" />;
    if (s.includes("google")) return <Search size={12} color="#f59e0b" />;
    if (s.includes("whatsapp")) return <MessageSquare size={12} color="#10b981" />;
    if (s.includes("indiamart")) return <Sparkles size={12} color="#f97316" />;
    if (s.includes("justdial")) return <Phone size={12} color="#eab308" />;
    if (s.includes("linkedin")) return <Globe size={12} color="#0ea5e9" />;
    if (s.includes("csv") || s.includes("excel")) return <FileSpreadsheet size={12} color="#34d399" />;
    return <Globe size={12} color="#38bdf8" />;
  };

  // KPI calculations
  const totalLeads = leads.length;
  const newToday = leads.filter(l => {
    const d = new Date(l.createdAt);
    const today = new Date();
    return d.toDateString() === today.toDateString();
  }).length;
  const unassignedCount = leads.filter(l => !l.assignedTo && !l.assigned_employee_id).length;
  const assignedToMeCount = leads.filter(l => l.assignedTo === currentUser?.id || l.assigned_employee_id === currentUser?.id).length;
  const closedWonCount = leads.filter(l => l.status === "Closed Won").length;
  const totalValue = leads.reduce((sum, l) => sum + (Number(l.value) || 0), 0);

  // Extract unique campaigns
  const uniqueCampaigns = Array.from(new Set(leads.map(l => l.campaign_name || l.sourceCampaign).filter(Boolean)));

  return (
    <div>
      {/* KPI Metric Summary Cards */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
        gap: "14px",
        marginBottom: "20px"
      }}>
        <div className="card" style={{ padding: "14px 18px" }}>
          <div style={{ fontSize: "11px", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>
            Total Pipeline Leads
          </div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: "#fff", marginTop: "2px" }}>
            {totalLeads}
          </div>
        </div>

        <div className="card" style={{ padding: "14px 18px" }}>
          <div style={{ fontSize: "11px", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>
            New Leads Today
          </div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: "#38bdf8", marginTop: "2px" }}>
            {newToday}
          </div>
        </div>

        <div 
          className="card" 
          style={{ 
            padding: "14px 18px",
            border: unassignedCount > 0 ? "1px solid rgba(245, 158, 11, 0.4)" : undefined,
            background: unassignedCount > 0 ? "rgba(245, 158, 11, 0.05)" : undefined,
            cursor: "pointer"
          }}
          onClick={() => setAssigneeFilter(assigneeFilter === "unassigned" ? "ALL" : "unassigned")}
        >
          <div style={{ fontSize: "11px", color: unassignedCount > 0 ? "#fbbf24" : "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>
            Unassigned Queue
          </div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: unassignedCount > 0 ? "#fbbf24" : "#94a3b8", marginTop: "2px" }}>
            {unassignedCount}
          </div>
        </div>

        <div className="card" style={{ padding: "14px 18px" }}>
          <div style={{ fontSize: "11px", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>
            Assigned to Me
          </div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: "#818cf8", marginTop: "2px" }}>
            {assignedToMeCount}
          </div>
        </div>

        <div className="card" style={{ padding: "14px 18px" }}>
          <div style={{ fontSize: "11px", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>
            Deals Closed Won
          </div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: "#34d399", marginTop: "2px" }}>
            {closedWonCount}
          </div>
        </div>

        <div className="card" style={{ padding: "14px 18px" }}>
          <div style={{ fontSize: "11px", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>
            Pipeline Volume
          </div>
          <div style={{ fontSize: "20px", fontWeight: 700, color: "#34d399", marginTop: "2px" }}>
            ₹{totalValue.toLocaleString("en-IN")}
          </div>
        </div>
      </div>

      {/* Top Filter Bar & View Toggle */}
      <div style={{
        background: "var(--bg-glass-card)",
        border: "1px solid var(--border-subtle)",
        borderRadius: "var(--radius-lg)",
        padding: "16px 20px",
        marginBottom: "20px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "14px"
      }}>
        {/* Filters */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", color: "var(--text-dim)", fontSize: "12px", fontWeight: 700, textTransform: "uppercase" }}>
            <Filter size={14} />
            <span>Filters:</span>
          </div>

          <select
            id="filter-status-select"
            className="form-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ width: "auto", height: "36px", padding: "4px 10px", fontSize: "12.5px" }}
          >
            <option value="ALL">All Stages</option>
            <option value="New">New</option>
            <option value="Assigned">Assigned</option>
            <option value="Connected">Connected</option>
            <option value="Interested">Interested</option>
            <option value="Meeting Fixed">Meeting Fixed</option>
            <option value="Proposal Sent">Proposal Sent</option>
            <option value="Payment Pending">Payment Pending</option>
            <option value="Closed Won">Closed Won</option>
            <option value="Closed Lost">Closed Lost</option>
          </select>

          <select
            id="filter-priority-select"
            className="form-select"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            style={{ width: "auto", height: "36px", padding: "4px 10px", fontSize: "12.5px" }}
          >
            <option value="ALL">All Priorities</option>
            <option value="High">High Priority</option>
            <option value="Medium">Medium Priority</option>
            <option value="Low">Low Priority</option>
          </select>

          <select
            id="filter-source-select"
            className="form-select"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            style={{ width: "auto", height: "36px", padding: "4px 10px", fontSize: "12.5px" }}
          >
            <option value="ALL">All Omnichannel Sources</option>
            <option value="WhatsApp">WhatsApp Inbound</option>
            <option value="IndiaMART">IndiaMART BuyLeads</option>
            <option value="Justdial">Justdial Leads</option>
            <option value="Website">Website</option>
            <option value="Facebook Ads">Facebook Ads</option>
            <option value="Instagram Ads">Instagram Ads</option>
            <option value="Google Ads">Google Ads</option>
            <option value="LinkedIn">LinkedIn</option>
            <option value="Missed Call / IVR">Missed Call / Exotel</option>
            <option value="CSV Import">CSV Import</option>
          </select>

          <select
            className="form-select"
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            style={{ width: "auto", height: "36px", padding: "4px 10px", fontSize: "12.5px" }}
          >
            <option value="ALL">All Integrations</option>
            <option value="meta">Meta Lead Ads</option>
            <option value="google_ads">Google Ads</option>
            <option value="website">Website Forms</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="exotel">Exotel</option>
            <option value="google_sheets">Google Sheets</option>
          </select>

          <button
            type="button"
            className={`btn ${soundEnabled ? "btn-secondary" : "btn-ghost"}`}
            onClick={() => setSoundEnabled(prev => !prev)}
            title="Toggle new-lead chime alert"
            style={{ height: "36px", padding: "4px 10px", fontSize: "12px" }}
          >
            {soundEnabled ? "🔔 Sound On" : "🔕 Muted"}
          </button>

          {uniqueCampaigns.length > 0 && (
            <select
              className="form-select"
              value={campaignFilter}
              onChange={(e) => setCampaignFilter(e.target.value)}
              style={{ width: "auto", height: "36px", padding: "4px 10px", fontSize: "12.5px" }}
            >
              <option value="ALL">All Campaigns ({uniqueCampaigns.length})</option>
              {uniqueCampaigns.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          )}

          {currentUser?.role !== "Sales Executive" && (
            <select
              id="filter-assignee-select"
              className="form-select"
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              style={{ width: "auto", height: "36px", padding: "4px 10px", fontSize: "12.5px" }}
            >
              <option value="ALL">All Assignees</option>
              <option value="unassigned">⚠️ Unassigned Leads</option>
              {users.filter(u => u.role === "Sales Executive").map(rep => (
                <option key={rep.id} value={rep.id}>{rep.name}</option>
              ))}
            </select>
          )}
        </div>

        {/* View Mode Toggle & Actions */}
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div style={{
            display: "flex",
            background: "rgba(0, 0, 0, 0.3)",
            borderRadius: "var(--radius-md)",
            padding: "3px",
            border: "1px solid var(--border-subtle)"
          }}>
            <button
              onClick={() => setViewMode("table")}
              style={{
                padding: "6px 12px",
                border: "none",
                borderRadius: "6px",
                background: viewMode === "table" ? "rgba(99, 102, 241, 0.25)" : "transparent",
                color: viewMode === "table" ? "#fff" : "var(--text-muted)",
                fontSize: "12.5px",
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "6px"
              }}
            >
              <Table size={14} />
              <span>Table</span>
            </button>

            <button
              onClick={() => setViewMode("kanban")}
              style={{
                padding: "6px 12px",
                border: "none",
                borderRadius: "6px",
                background: viewMode === "kanban" ? "rgba(99, 102, 241, 0.25)" : "transparent",
                color: viewMode === "kanban" ? "#fff" : "var(--text-muted)",
                fontSize: "12.5px",
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "6px"
              }}
            >
              <Kanban size={14} />
              <span>Pipeline</span>
            </button>
          </div>

          <button 
            id="btn-export-leads-csv"
            className="btn btn-secondary btn-sm"
            onClick={() => window.open("/api/leads/export", "_blank")}
            title="Export leads to CSV"
          >
            <Download size={14} />
            <span>Export CSV</span>
          </button>

          <button className="btn btn-primary btn-sm" onClick={onOpenAddLead}>
            <Plus size={15} />
            <span>Add Lead</span>
          </button>
        </div>
      </div>

      {/* Bulk Action Toolbar */}
      {selectedLeadIds.length > 0 && (
        <div style={{
          background: "rgba(99, 102, 241, 0.12)",
          border: "1px solid rgba(99, 102, 241, 0.4)",
          borderRadius: "var(--radius-md)",
          padding: "12px 20px",
          marginBottom: "16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px"
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ fontWeight: 700, fontSize: "14px", color: "#818cf8" }}>
              {selectedLeadIds.length} leads selected
            </span>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setSelectedLeadIds([])}
              style={{ fontSize: "11px", padding: "3px 8px" }}
            >
              Clear
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>Reassign to:</span>
            <select
              className="form-select"
              value={bulkTargetUser}
              onChange={(e) => setBulkTargetUser(e.target.value)}
              style={{ width: "auto", height: "34px", padding: "2px 8px", fontSize: "12px" }}
            >
              <option value="">Select Rep...</option>
              {users.filter(u => u.role === "Sales Executive").map(rep => (
                <option key={rep.id} value={rep.id}>{rep.name}</option>
              ))}
            </select>
            <button
              className="btn btn-primary btn-sm"
              onClick={handleExecuteBulkAssign}
              disabled={!bulkTargetUser || isBulkAssigning}
            >
              Apply Reassignment
            </button>

            <span style={{ fontSize: "12px", color: "var(--text-muted)", marginLeft: "8px" }}>Set Status:</span>
            <select
              className="form-select"
              value={bulkTargetStatus}
              onChange={(e) => setBulkTargetStatus(e.target.value)}
              style={{ width: "auto", height: "34px", padding: "2px 8px", fontSize: "12px" }}
            >
              <option value="">Select Stage...</option>
              <option value="Connected">Connected</option>
              <option value="Interested">Interested</option>
              <option value="Meeting Fixed">Meeting Fixed</option>
              <option value="Proposal Sent">Proposal Sent</option>
              <option value="Closed Won">Closed Won</option>
              <option value="Closed Lost">Closed Lost</option>
            </select>
            <button
              className="btn btn-secondary btn-sm"
              onClick={handleExecuteBulkStatus}
              disabled={!bulkTargetStatus}
            >
              Update Status
            </button>
          </div>
        </div>
      )}

      {/* Table View */}
      {viewMode === "table" ? (
        <div className="glass-panel" style={{ padding: "0", overflow: "hidden" }}>
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: "40px", textAlign: "center" }}>
                    <button
                      onClick={selectAllVisible}
                      style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-dim)" }}
                    >
                      {selectedLeadIds.length === leads.length && leads.length > 0 ? (
                        <CheckSquare size={16} color="var(--primary-400)" />
                      ) : (
                        <Square size={16} />
                      )}
                    </button>
                  </th>
                  <th>Lead Contact</th>
                  <th>Company & Title</th>
                  <th>Stage / Status</th>
                  <th>Priority</th>
                  <th>Deal Value</th>
                  <th>Omnichannel Source</th>
                  <th>Campaign</th>
                  <th>Assigned Owner</th>
                  <th>Ingested</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {leads.length > 0 ? (
                  leads.map((lead) => {
                    const isSelected = selectedLeadIds.includes(lead.id);
                    const isNewHighlight = newLeadIds.includes(lead.id);
                    const assignedRep = users.find(u => u.id === lead.assignedTo || u.id === lead.assigned_employee_id);
                    return (
                      <tr
                        key={lead.id}
                        onClick={() => onSelectLead(lead.id)}
                        style={{
                          background: isNewHighlight
                            ? "rgba(16, 185, 129, 0.12)"
                            : (isSelected ? "rgba(99, 102, 241, 0.08)" : undefined)
                        }}
                      >
                        <td style={{ textAlign: "center" }} onClick={(e) => toggleSelectLead(lead.id, e)}>
                          {isSelected ? (
                            <CheckSquare size={16} color="var(--primary-400)" />
                          ) : (
                            <Square size={16} color="var(--border-medium)" />
                          )}
                        </td>

                        <td>
                          <div style={{ fontWeight: 600, color: "#fff", display: "flex", alignItems: "center", gap: "6px" }}>
                            {lead.full_name || lead.name}
                            {isNewHighlight && (
                              <span style={{
                                fontSize: "10px",
                                fontWeight: 800,
                                padding: "2px 6px",
                                borderRadius: "999px",
                                background: "#10b981",
                                color: "#022c22"
                              }}>
                                NEW
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: "11.5px", color: "var(--text-dim)", fontFamily: "var(--font-mono)" }}>
                            {lead.phone || "No phone"}
                          </div>
                        </td>

                        <td>
                          <div style={{ fontWeight: 500, color: "#f1f5f9" }}>{lead.company || "Independent"}</div>
                          <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                            {lead.job_title || lead.email || "No email"}
                          </div>
                        </td>

                        <td>
                          <span className={`badge ${getStatusBadgeClass(lead.status)}`}>
                            {lead.status}
                          </span>
                        </td>

                        <td>
                          <span className={`badge priority-${(lead.priority || "medium").toLowerCase()}`}>
                            {lead.priority}
                          </span>
                        </td>

                        <td style={{ fontWeight: 700, color: "#34d399", fontFamily: "var(--font-mono)" }}>
                          ₹{(lead.value || 0).toLocaleString("en-IN")}
                        </td>

                        <td>
                          <span style={{
                            fontSize: "11.5px",
                            padding: "3px 8px",
                            borderRadius: "6px",
                            background: "rgba(255, 255, 255, 0.05)",
                            color: "#38bdf8",
                            border: "1px solid rgba(56, 189, 248, 0.2)",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px"
                          }}>
                            {getSourceIcon(lead.source)}
                            {lead.source}
                          </span>
                        </td>

                        <td>
                          <div style={{ fontSize: "12px", color: "var(--text-secondary)" }}>
                            {lead.campaign_name || lead.sourceCampaign || "Inbound"}
                          </div>
                          {(lead.form_id || lead.source_form_id) && (
                            <div style={{ fontSize: "10.5px", color: "var(--text-dim)" }}>
                              Form: {lead.form_id || lead.source_form_id}
                            </div>
                          )}
                        </td>

                        <td>
                          {assignedRep ? (
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              <img src={assignedRep.avatar} alt={assignedRep.name} className="avatar" style={{ width: "22px", height: "22px" }} />
                              <span style={{ fontSize: "12.5px" }}>{assignedRep.name}</span>
                            </div>
                          ) : (
                            <span style={{ fontSize: "11.5px", color: "#fbbf24", fontWeight: 700, background: "rgba(245, 158, 11, 0.1)", padding: "2px 6px", borderRadius: "4px" }}>
                              Unassigned
                            </span>
                          )}
                        </td>

                        <td style={{ fontSize: "11.5px", color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                          <div>{new Date(lead.createdAt).toLocaleDateString([], { month: "short", day: "numeric" })}</div>
                          <div style={{ fontSize: "10.5px" }}>{new Date(lead.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
                        </td>

                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "inline-flex", gap: "6px" }} onClick={(e) => e.stopPropagation()}>
                            <button
                              className="btn btn-secondary btn-icon btn-sm"
                              title="Make Call"
                              onClick={() => onOpenCallModal(lead)}
                            >
                              <Phone size={14} color="#38bdf8" />
                            </button>
                            <button
                              className="btn btn-secondary btn-icon btn-sm"
                              title="Chat on WhatsApp"
                              onClick={() => {
                                let clean = (lead.phone || "").replace(/\D/g, "");
                                if (clean.length === 10) clean = `91${clean}`;
                                else if (clean.length === 11 && clean.startsWith("0")) clean = `91${clean.slice(1)}`;
                                const greeting = encodeURIComponent(`Hi ${lead.name || 'there'}, this is regarding your inquiry with our sales team!`);
                                window.open(`https://wa.me/${clean}?text=${greeting}`, "_blank");
                              }}
                            >
                              <MessageSquare size={14} color="#34d399" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={11} style={{ textAlign: "center", padding: "60px 20px" }}>
                      <div style={{ maxWidth: "420px", margin: "0 auto" }}>
                        <div style={{
                          width: "48px",
                          height: "48px",
                          borderRadius: "12px",
                          background: "rgba(99, 102, 241, 0.15)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          margin: "0 auto 14px"
                        }}>
                          <Sparkles size={24} color="var(--primary-400)" />
                        </div>
                        <h4 style={{ fontSize: "16px", color: "#fff", marginBottom: "6px" }}>
                          No Inbound Leads Matching Filter
                        </h4>
                        <p style={{ fontSize: "13px", color: "var(--text-muted)", marginBottom: "16px" }}>
                          Your pipeline is ready and waiting for live leads from your website forms, Facebook Lead Ads, or Google Ads campaigns.
                        </p>
                        <button className="btn btn-primary btn-sm" onClick={onOpenAddLead}>
                          <Plus size={14} />
                          <span>+ Add Lead Manually</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Kanban Pipeline View */
        <div style={{
          display: "flex",
          gap: "16px",
          overflowX: "auto",
          paddingBottom: "16px",
          minHeight: "560px"
        }}>
          {kanbanColumns.map((col) => {
            const colLeads = leads.filter((l) => l.status === col.id);
            const colValue = colLeads.reduce((acc, curr) => acc + (curr.value || 0), 0);

            return (
              <div
                key={col.id}
                className="kanban-column"
                style={{
                  minWidth: "280px",
                  maxWidth: "300px",
                  background: "rgba(16, 21, 36, 0.7)",
                  borderRadius: "var(--radius-lg)",
                  border: "1px solid var(--border-subtle)",
                  display: "flex",
                  flexDirection: "column"
                }}
              >
                {/* Column Header */}
                <div style={{
                  padding: "14px 16px",
                  borderBottom: "1px solid var(--border-subtle)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between"
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: col.color }} />
                    <span style={{ fontWeight: 700, fontSize: "13px", color: "#fff" }}>
                      {col.title}
                    </span>
                  </div>
                  <span style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: "10px",
                    background: "rgba(255, 255, 255, 0.08)",
                    color: "var(--text-muted)"
                  }}>
                    {colLeads.length}
                  </span>
                </div>

                {/* Column Deal Total */}
                <div style={{ padding: "8px 16px", fontSize: "11px", color: "var(--text-dim)", borderBottom: "1px solid var(--border-subtle)" }}>
                  Total: <span style={{ color: "#34d399", fontWeight: 600 }}>₹{colValue.toLocaleString("en-IN")}</span>
                </div>

                {/* Column Cards */}
                <div style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "10px", flex: 1, overflowY: "auto" }}>
                  {colLeads.length > 0 ? (
                    colLeads.map((lead) => {
                      const rep = users.find(u => u.id === lead.assignedTo || u.id === lead.assigned_employee_id);
                      return (
                        <div
                          key={lead.id}
                          className="kanban-card"
                          onClick={() => onSelectLead(lead.id)}
                          style={{
                            padding: "14px",
                            background: "rgba(255, 255, 255, 0.03)",
                            border: "1px solid var(--border-subtle)",
                            borderRadius: "var(--radius-md)",
                            cursor: "pointer",
                            transition: "all 0.2s ease"
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "6px" }}>
                            <span style={{ fontWeight: 600, fontSize: "13.5px", color: "#fff" }}>
                              {lead.name}
                            </span>
                            <span style={{ fontSize: "12px", fontWeight: 700, color: "#34d399", fontFamily: "var(--font-mono)" }}>
                              ₹{(lead.value || 0).toLocaleString("en-IN")}
                            </span>
                          </div>

                          <div style={{ fontSize: "12px", color: "var(--text-muted)", marginBottom: "10px" }}>
                            {lead.company}
                          </div>

                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span style={{
                              fontSize: "11px",
                              padding: "2px 6px",
                              borderRadius: "4px",
                              background: "rgba(56, 189, 248, 0.1)",
                              color: "#38bdf8",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px"
                            }}>
                              {getSourceIcon(lead.source)}
                              {lead.source}
                            </span>

                            {rep ? (
                              <img src={rep.avatar} alt={rep.name} className="avatar" style={{ width: "20px", height: "20px" }} title={rep.name} />
                            ) : (
                              <span style={{ fontSize: "10px", color: "#fbbf24" }}>Unassigned</span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div style={{ textAlign: "center", padding: "30px 10px", color: "var(--text-dim)", fontSize: "12px" }}>
                      No deals in this stage
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
