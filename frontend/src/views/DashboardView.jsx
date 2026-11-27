import React, { useState, useEffect } from "react";
import { 
  Users, 
  TrendingUp, 
  DollarSign, 
  PhoneCall, 
  Sparkles, 
  CheckCircle2, 
  ArrowUpRight,
  Clock, 
  Flame,
  PieChart,
  ShieldAlert,
  CalendarDays
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";

export default function DashboardView({ onSelectLead, onOpenCallModal, onOpenAddLead, onNavigateIntegrations }) {
  const { currentUser } = useAuth();
  const { socket } = useSocket();

  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchAnalytics = async () => {
    try {
      const res = await fetch("/api/analytics/dashboard");
      const json = await res.json();
      if (json.success) {
        setAnalytics(json.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();

    if (socket) {
      socket.on("activity:new", () => fetchAnalytics());
      socket.on("lead:updated", () => fetchAnalytics());
      socket.on("lead:created", () => fetchAnalytics());
      socket.on("call:logged", () => fetchAnalytics());
    }

    return () => {
      if (socket) {
        socket.off("activity:new");
        socket.off("lead:updated");
        socket.off("lead:created");
        socket.off("call:logged");
      }
    };
  }, [socket]);

  const isExecutive = currentUser?.role === "Sales Executive";

  if (loading || !analytics) {
    return (
      <div style={{ padding: "40px", textAlign: "center", color: "var(--text-muted)" }}>
        Loading real-time sales intelligence...
      </div>
    );
  }

  const { metrics, leaderboard, recentActivities, sourceBreakdown } = analytics;

  return (
    <div>
      {/* Welcome Banner */}
      <div style={{
        padding: "24px 28px",
        background: "var(--grad-dark-card)",
        border: "1px solid var(--border-medium)",
        borderRadius: "var(--radius-lg)",
        marginBottom: "24px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        boxShadow: "var(--shadow-md)"
      }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
            <span className="pulse-dot"></span>
            <span style={{ fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.08em", color: "#34d399", fontWeight: 700 }}>
              Live System Status • Active Sync
            </span>
          </div>
          <h1 style={{ fontSize: "26px", color: "#fff", marginBottom: "6px" }}>
            {isExecutive ? `Welcome back, ${currentUser.name} 👋` : `Sales Operations & Team Intelligence`}
          </h1>
          <p style={{ fontSize: "14px", color: "var(--text-muted)", maxWidth: "700px" }}>
            {isExecutive 
              ? `You have active customer touches today. Log your calls, schedule follow-ups, and update deal statuses in real time.`
              : `Centralized lead collection, automated assignment monitoring, and real-time team audit logs.`}
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px" }}>
          <button 
            id="dash-add-lead-btn"
            className="btn btn-primary"
            onClick={onOpenAddLead}
          >
            <Sparkles size={16} />
            <span>+ Ingest New Lead</span>
          </button>
        </div>
      </div>

      {/* Privyr-Style First-Run Prompt Banner */}
      {!isExecutive && (
        <div style={{
          padding: "16px 22px",
          background: "linear-gradient(135deg, rgba(99, 102, 241, 0.15) 0%, rgba(16, 185, 129, 0.15) 100%)",
          border: "1px solid rgba(16, 185, 129, 0.35)",
          borderRadius: "var(--radius-lg)",
          marginBottom: "24px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "14px",
          boxShadow: "0 4px 20px rgba(0, 0, 0, 0.2)"
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div style={{
              width: "42px",
              height: "42px",
              borderRadius: "10px",
              background: "rgba(16, 185, 129, 0.2)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              border: "1px solid rgba(16, 185, 129, 0.4)"
            }}>
              <Sparkles size={20} color="#34d399" />
            </div>
            <div>
              <div style={{ fontSize: "15px", fontWeight: 700, color: "#fff", display: "flex", alignItems: "center", gap: "8px" }}>
                Connect your first lead source
                <span style={{ fontSize: "11px", padding: "2px 8px", borderRadius: "10px", background: "rgba(16, 185, 129, 0.25)", color: "#34d399", fontWeight: 700 }}>
                  Privyr 60s Connect
                </span>
              </div>
              <div style={{ fontSize: "13px", color: "var(--text-muted)", marginTop: "2px" }}>
                Capture leads automatically from Facebook, Instagram, WhatsApp, or Google Ads with zero code.
              </div>
            </div>
          </div>

          <button
            onClick={onNavigateIntegrations}
            className="btn btn-primary"
            style={{
              padding: "9px 18px",
              fontSize: "13px",
              fontWeight: 700,
              background: "linear-gradient(135deg, #10b981 0%, #059669 100%)",
              border: "none",
              boxShadow: "0 0 16px rgba(16, 185, 129, 0.35)",
              display: "flex",
              alignItems: "center",
              gap: "6px"
            }}
          >
            <span>Connect in 60s</span>
            <ArrowUpRight size={15} />
          </button>
        </div>
      )}

      {/* KPI Metrics Grid */}
      <div className="metrics-grid">
        <div className="metric-card" style={{ "--card-accent": "var(--grad-primary)" }}>
          <div className="metric-header">
            <span className="metric-title">Total Leads Captured</span>
            <div className="metric-icon-wrap" style={{ background: "rgba(99, 102, 241, 0.15)" }}>
              <Users size={18} color="var(--primary-400)" />
            </div>
          </div>
          <div className="metric-value">{metrics.totalLeads}</div>
          <div className="metric-footer">
            <span style={{ color: "#34d399", fontWeight: 600 }}>{metrics.newLeads} Fresh</span>
            <span>• {metrics.assignedLeads} In Progress</span>
          </div>
        </div>

        <div className="metric-card" style={{ "--card-accent": "var(--grad-emerald)" }}>
          <div className="metric-header">
            <span className="metric-title">Closed Won Revenue</span>
            <div className="metric-icon-wrap" style={{ background: "rgba(16, 185, 129, 0.15)" }}>
              <DollarSign size={18} color="var(--success)" />
            </div>
          </div>
          <div className="metric-value">₹{metrics.wonRevenue.toLocaleString("en-IN")}</div>
          <div className="metric-footer">
            <span style={{ color: "#34d399", fontWeight: 600 }}>{metrics.convertedLeads} Deals Won</span>
            <span>(₹{metrics.totalPipelineValue.toLocaleString("en-IN")} Pipeline)</span>
          </div>
        </div>

        <div className="metric-card" style={{ "--card-accent": "var(--grad-cyan)" }}>
          <div className="metric-header">
            <span className="metric-title">Lead Conversion Rate</span>
            <div className="metric-icon-wrap" style={{ background: "rgba(6, 182, 212, 0.15)" }}>
              <TrendingUp size={18} color="var(--accent-cyan)" />
            </div>
          </div>
          <div className="metric-value">{metrics.conversionRate}%</div>
          <div className="metric-footer">
            <span style={{ color: "var(--accent-cyan)", fontWeight: 600 }}>{metrics.convertedLeads} won</span>
            <span>/ {metrics.totalLeads} total leads</span>
          </div>
        </div>

        <div className="metric-card" style={{ "--card-accent": "var(--grad-sunset)" }}>
          <div className="metric-header">
            <span className="metric-title">Calls & Interactions Today</span>
            <div className="metric-icon-wrap" style={{ background: "rgba(245, 158, 11, 0.15)" }}>
              <PhoneCall size={18} color="var(--warning)" />
            </div>
          </div>
          <div className="metric-value">
            {leaderboard.reduce((acc, curr) => acc + (curr.callsMade || 0), 0)}
          </div>
          <div className="metric-footer">
            <span style={{ color: "var(--warning)", fontWeight: 600 }}>Across 4 Sales Reps</span>
            <span>• Real-time call tracking</span>
          </div>
        </div>
      </div>

      {/* Main Grid: Team Leaderboard & Live Activity Stream */}
      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: "24px" }}>
        {/* Left Column: Sales Team Leaderboard */}
        <div className="glass-panel" style={{ padding: "24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
            <div>
              <h3 style={{ fontSize: "17px", color: "#fff" }}>Sales Team Performance & Activity</h3>
              <p style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                Live metrics tracked per executive: calls made, pipeline revenue, and conversion
              </p>
            </div>
            <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--primary-400)", background: "rgba(99, 102, 241, 0.15)", padding: "4px 8px", borderRadius: "6px" }}>
              Live Telemetry
            </span>
          </div>

          <div className="table-responsive">
            <table className="data-table" style={{ fontSize: "13px" }}>
              <thead>
                <tr>
                  <th>Executive</th>
                  <th>Calls Made</th>
                  <th>Active Deals</th>
                  <th>Deals Won</th>
                  <th>Revenue Closed</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((rep) => (
                  <tr key={rep.id}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <img 
                          src={rep.avatar} 
                          alt={rep.name} 
                          className="avatar" 
                          style={{ width: "32px", height: "32px" }}
                        />
                        <div>
                          <div style={{ fontWeight: 600, color: "#fff" }}>{rep.name}</div>
                          <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>{rep.title}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span style={{ fontWeight: 600, color: "#38bdf8" }}>
                        {rep.callsMade} calls
                      </span>
                    </td>
                    <td>
                      <span style={{ fontWeight: 600, color: "#fbbf24" }}>
                        {rep.activeLeads} active
                      </span>
                    </td>
                    <td>
                      <span style={{ fontWeight: 700, color: "#34d399" }}>
                        {rep.dealsWon}
                      </span>
                    </td>
                    <td>
                      <span style={{ fontWeight: 700, color: "#fff", fontFamily: "var(--font-mono)" }}>
                        ₹{rep.revenueGenerated.toLocaleString("en-IN")}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Lead Source Distribution */}
          <div style={{ marginTop: "24px", paddingTop: "20px", borderTop: "1px solid var(--border-subtle)" }}>
            <h4 style={{ fontSize: "14px", color: "#fff", marginBottom: "12px", display: "flex", alignItems: "center", gap: "8px" }}>
              <PieChart size={16} color="var(--primary-400)" />
              <span>Inbound Leads Channel Breakdown</span>
            </h4>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {Object.entries(sourceBreakdown).map(([src, count]) => (
                <div key={src} style={{
                  background: "rgba(255, 255, 255, 0.03)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "8px",
                  padding: "8px 12px",
                  fontSize: "12px",
                  display: "flex",
                  alignItems: "center",
                  gap: "8px"
                }}>
                  <span style={{ color: "var(--text-muted)" }}>{src}</span>
                  <span style={{ fontWeight: 700, color: "#fff", background: "rgba(99, 102, 241, 0.2)", padding: "2px 6px", borderRadius: "4px" }}>
                    {count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Live Activity Feed (Module 5 & Module 10) */}
        <div className="glass-panel" style={{ padding: "24px", display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
            <div>
              <h3 style={{ fontSize: "17px", color: "#fff", display: "flex", alignItems: "center", gap: "8px" }}>
                <span className="pulse-dot"></span>
                <span>Live Activity Stream</span>
              </h3>
              <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                Audited real-time actions across all sales team members
              </p>
            </div>
          </div>

          <div style={{ flex: 1, overflowY: "auto", maxHeight: "480px" }} className="activity-feed-list">
            {recentActivities.length > 0 ? (
              recentActivities.map((act) => (
                <div 
                  key={act.id} 
                  className="activity-item"
                  style={{ cursor: act.leadId ? "pointer" : "default" }}
                  onClick={() => act.leadId && onSelectLead(act.leadId)}
                >
                  <div className="activity-icon-badge" style={{
                    background: act.badgeColor === "success" ? "rgba(16, 185, 129, 0.15)" :
                               act.badgeColor === "warning" ? "rgba(245, 158, 11, 0.15)" :
                               act.badgeColor === "info" ? "rgba(6, 182, 212, 0.15)" : "rgba(99, 102, 241, 0.15)",
                    color: act.badgeColor === "success" ? "#34d399" :
                           act.badgeColor === "warning" ? "#fbbf24" :
                           act.badgeColor === "info" ? "#38bdf8" : "#818cf8"
                  }}>
                    {act.actionType === "CALL_MADE" && <PhoneCall size={14} />}
                    {act.actionType === "STATUS_CHANGED" && <CheckCircle2 size={14} />}
                    {act.actionType === "LEAD_ASSIGNED" && <Users size={14} />}
                    {act.actionType === "LEAD_CREATED" && <Sparkles size={14} />}
                    {act.actionType === "NOTE_ADDED" && <Clock size={14} />}
                    {act.actionType === "DOCUMENT_UPLOADED" && <DollarSign size={14} />}
                    {act.actionType === "FOLLOWUP_SCHEDULED" && <CalendarDays size={14} />}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                      <span style={{ fontWeight: 600, fontSize: "13px", color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {act.title}
                      </span>
                      <span style={{ fontSize: "10.5px", color: "var(--text-dim)", flexShrink: 0, marginLeft: "8px" }}>
                        {new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <div style={{ fontSize: "12px", color: "var(--text-muted)", margin: "2px 0", lineHeight: 1.35 }}>
                      {act.description}
                    </div>
                    <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                      {act.userName} • <span style={{ color: "#818cf8" }}>{act.leadName}</span>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--text-dim)" }}>
                <Sparkles size={28} color="var(--primary-400)" style={{ margin: "0 auto 10px", opacity: 0.8 }} />
                <div style={{ fontSize: "14px", color: "#fff", fontWeight: 600 }}>Ready for Inbound Traffic</div>
                <div style={{ fontSize: "12px", marginTop: "4px" }}>
                  Connect your website form, Facebook Ads, or Google Ads to stream leads directly into your live dashboard.
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
