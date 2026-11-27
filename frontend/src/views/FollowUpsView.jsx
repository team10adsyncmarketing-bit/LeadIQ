import React, { useState, useEffect } from "react";
import { Calendar, Clock, Phone, MessageSquare, CheckCircle2, AlertCircle, Building, User } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";

export default function FollowUpsView({ onSelectLead, onOpenCallModal }) {
  const { currentUser } = useAuth();
  const { socket, addToast } = useSocket();

  const [followUps, setFollowUps] = useState([]);
  const [filter, setFilter] = useState("ALL"); // 'ALL', 'TODAY', 'PENDING'
  const [loading, setLoading] = useState(true);

  const fetchFollowUps = async () => {
    try {
      const url = currentUser?.role === "Sales Executive" 
        ? `/api/follow-ups?userId=${currentUser.id}`
        : `/api/follow-ups`;
      const res = await fetch(url);
      const json = await res.json();
      if (json.success) {
        setFollowUps(json.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFollowUps();
  }, [currentUser]);

  useEffect(() => {
    if (socket) {
      socket.on("followup:created", () => fetchFollowUps());
    }
    return () => {
      if (socket) socket.off("followup:created");
    };
  }, [socket]);

  const todayStr = new Date().toISOString().split('T')[0];

  const filteredList = followUps.filter(item => {
    if (filter === "TODAY") return item.scheduledDate === todayStr;
    if (filter === "PENDING") return item.status === "Pending";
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
        alignItems: "center",
        justifyContent: "space-between"
      }}>
        <div>
          <h2 style={{ fontSize: "20px", color: "#fff", display: "flex", alignItems: "center", gap: "8px" }}>
            <Calendar size={20} color="var(--primary-400)" />
            <span>Follow-up Management & Reminders</span>
          </h2>
          <p style={{ fontSize: "13px", color: "var(--text-muted)" }}>
            Callbacks, demos, and customer commitments with automated notification alerts
          </p>
        </div>

        <div style={{ display: "flex", gap: "8px" }}>
          <button
            className={`btn btn-sm ${filter === "ALL" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setFilter("ALL")}
          >
            All Follow-ups ({followUps.length})
          </button>
          <button
            className={`btn btn-sm ${filter === "TODAY" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setFilter("TODAY")}
          >
            Today's Scheduled
          </button>
        </div>
      </div>

      {/* Follow-up Cards Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: "16px" }}>
        {filteredList.length > 0 ? (
          filteredList.map(item => {
            const isToday = item.scheduledDate === todayStr;
            return (
              <div
                key={item.id}
                className="glass-panel"
                style={{
                  padding: "18px 20px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  borderColor: isToday ? "rgba(99, 102, 241, 0.4)" : undefined,
                  boxShadow: isToday ? "0 0 15px rgba(99, 102, 241, 0.15)" : undefined
                }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px" }}>
                    <span style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      textTransform: "uppercase",
                      padding: "2px 8px",
                      borderRadius: "6px",
                      background: isToday ? "rgba(16, 185, 129, 0.15)" : "rgba(255, 255, 255, 0.05)",
                      color: isToday ? "#34d399" : "var(--text-muted)",
                      border: `1px solid ${isToday ? "rgba(16, 185, 129, 0.3)" : "var(--border-subtle)"}`
                    }}>
                      {isToday ? "Due Today" : item.scheduledDate}
                    </span>
                    <span style={{ fontSize: "12px", color: "var(--primary-400)", fontWeight: 600, display: "flex", alignItems: "center", gap: "4px" }}>
                      <Clock size={13} />
                      {item.scheduledTime}
                    </span>
                  </div>

                  <h3
                    style={{ fontSize: "16px", color: "#fff", cursor: "pointer", marginBottom: "4px" }}
                    onClick={() => onSelectLead(item.leadId)}
                  >
                    {item.leadName}
                  </h3>

                  <div style={{ fontSize: "12px", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: "6px", marginBottom: "12px" }}>
                    <Building size={12} />
                    <span>{item.company}</span>
                  </div>

                  <div style={{
                    padding: "10px",
                    background: "rgba(255, 255, 255, 0.02)",
                    borderRadius: "8px",
                    border: "1px solid rgba(255, 255, 255, 0.04)",
                    fontSize: "12.5px",
                    color: "var(--text-main)",
                    lineHeight: 1.4,
                    marginBottom: "14px"
                  }}>
                    <strong style={{ color: "#818cf8" }}>{item.type}: </strong>
                    {item.notes}
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
                  <span style={{ fontSize: "11.5px", color: "var(--text-dim)" }}>
                    Owner: <strong style={{ color: "#fff" }}>{item.userName}</strong>
                  </span>

                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => onSelectLead(item.leadId)}
                  >
                    Open Lead File
                  </button>
                </div>
              </div>
            );
          })
        ) : (
          <div style={{ gridColumn: "1 / -1", textAlign: "center", padding: "40px", color: "var(--text-dim)" }}>
            No scheduled follow-ups matching this filter.
          </div>
        )}
      </div>
    </div>
  );
}
