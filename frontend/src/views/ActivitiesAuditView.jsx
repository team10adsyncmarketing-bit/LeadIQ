import React, { useState, useEffect } from "react";
import { History, Search, Filter, Phone, CheckCircle2, MessageSquare, Calendar, User, Sparkles, FileText } from "lucide-react";
import { useSocket } from "../context/SocketContext";
import SafeInput from "../components/SafeInput";

export default function ActivitiesAuditView({ onSelectLead }) {
  const { socket } = useSocket();

  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState("ALL");
  const [search, setSearch] = useState("");

  const fetchActivities = async () => {
    try {
      const res = await fetch("/api/activities?limit=100");
      const json = await res.json();
      if (json.success) {
        setActivities(json.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchActivities();
  }, []);

  useEffect(() => {
    if (socket) {
      socket.on("activity:new", (newAct) => {
        setActivities(prev => [newAct, ...prev]);
      });
    }
    return () => {
      if (socket) socket.off("activity:new");
    };
  }, [socket]);

  const filtered = activities.filter(act => {
    if (filterType !== "ALL" && act.actionType !== filterType) return false;
    if (search) {
      const q = search.toLowerCase();
      const matchTitle = act.title?.toLowerCase().includes(q);
      const matchDesc = act.description?.toLowerCase().includes(q);
      const matchUser = act.userName?.toLowerCase().includes(q);
      const matchLead = act.leadName?.toLowerCase().includes(q);
      if (!matchTitle && !matchDesc && !matchUser && !matchLead) return false;
    }
    return true;
  });

  return (
    <div>
      {/* Top Banner */}
      <div style={{
        padding: "20px 24px",
        background: "var(--bg-glass-card)",
        border: "1px solid var(--border-subtle)",
        borderRadius: "var(--radius-lg)",
        marginBottom: "20px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "14px"
      }}>
        <div>
          <h2 style={{ fontSize: "20px", color: "#fff", display: "flex", alignItems: "center", gap: "8px" }}>
            <History size={20} color="var(--primary-400)" />
            <span>Complete Employee Activity & Audit Trail</span>
          </h2>
          <p style={{ fontSize: "13px", color: "var(--text-muted)" }}>
            Immutable, real-time logging of every call, follow-up, note, lead status update, and assignment
          </p>
        </div>

        {/* Filter by action type & local search */}
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div style={{ position: "relative" }}>
            <Search size={15} color="var(--text-dim)" style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)" }} />
            <SafeInput
              policyType="search"
              type="search"
              className="form-input"
              placeholder="Search audit trail..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ paddingLeft: "32px", height: "36px", fontSize: "12.5px", width: "200px" }}
            />
          </div>

          <select
            className="form-select"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            style={{ width: "auto", height: "36px", padding: "4px 10px", fontSize: "12.5px" }}
          >
            <option value="ALL">All Action Types</option>
            <option value="CALL_MADE">Calls Logged</option>
            <option value="STATUS_CHANGED">Status Changes</option>
            <option value="NOTE_ADDED">Notes Added</option>
            <option value="FOLLOWUP_SCHEDULED">Follow-ups</option>
            <option value="LEAD_ASSIGNED">Lead Assignments</option>
            <option value="LEAD_CREATED">Lead Creation</option>
            <option value="DOCUMENT_UPLOADED">Data Imports</option>
          </select>
        </div>
      </div>

      {/* Activity Trail List */}
      <div className="glass-panel" style={{ padding: "20px" }}>
        <div className="activity-feed-list">
          {filtered.length > 0 ? (
            filtered.map(act => (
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
                      act.badgeColor === "info" ? "#38bdf8" : "#818cf8",
                  width: "38px",
                  height: "38px"
                }}>
                  {act.actionType === "CALL_MADE" && <Phone size={16} />}
                  {act.actionType === "STATUS_CHANGED" && <CheckCircle2 size={16} />}
                  {act.actionType === "LEAD_ASSIGNED" && <User size={16} />}
                  {act.actionType === "LEAD_CREATED" && <Sparkles size={16} />}
                  {act.actionType === "NOTE_ADDED" && <MessageSquare size={16} />}
                  {act.actionType === "FOLLOWUP_SCHEDULED" && <Calendar size={16} />}
                  {act.actionType === "DOCUMENT_UPLOADED" && <FileText size={16} />}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "3px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{ fontWeight: 700, fontSize: "14px", color: "#fff" }}>
                        {act.title}
                      </span>
                      <span style={{
                        fontSize: "10.5px",
                        fontWeight: 600,
                        padding: "1px 6px",
                        borderRadius: "4px",
                        background: "rgba(255, 255, 255, 0.05)",
                        color: "var(--text-dim)"
                      }}>
                        {act.actionType}
                      </span>
                    </div>

                    <span style={{ fontSize: "11px", color: "var(--text-dim)", flexShrink: 0 }}>
                      {new Date(act.timestamp).toLocaleDateString()} {new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                  </div>

                  <div style={{ fontSize: "13px", color: "var(--text-muted)", marginBottom: "4px", lineHeight: 1.4 }}>
                    {act.description}
                  </div>

                  <div style={{ fontSize: "11.5px", color: "var(--text-dim)", display: "flex", gap: "12px" }}>
                    <span>Operator: <strong style={{ color: "#818cf8" }}>{act.userName}</strong> ({act.userRole})</span>
                    {act.leadName && <span>Lead: <strong style={{ color: "#fff" }}>{act.leadName}</strong></span>}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div style={{ textAlign: "center", padding: "40px", color: "var(--text-dim)" }}>
              No activities found matching criteria.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
