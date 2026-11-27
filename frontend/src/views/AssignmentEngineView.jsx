import React, { useState, useEffect } from "react";
import { Zap, Users, ShieldCheck, CheckCircle2, RefreshCw, ArrowRight, BarChart2, Layers } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";

export default function AssignmentEngineView({ onSelectLead }) {
  const { users, currentUser } = useAuth();
  const { socket, addToast } = useSocket();

  const [unassignedLeads, setUnassignedLeads] = useState([]);
  const [isRunningRR, setIsRunningRR] = useState(false);
  const [loading, setLoading] = useState(true);

  const fetchUnassigned = async () => {
    try {
      const res = await fetch("/api/leads?assignedTo=unassigned");
      const json = await res.json();
      if (json.success) {
        setUnassignedLeads(json.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUnassigned();
  }, []);

  useEffect(() => {
    if (socket) {
      socket.on("lead:created", () => fetchUnassigned());
      socket.on("lead:updated", () => fetchUnassigned());
      socket.on("leads:bulk_assigned", () => fetchUnassigned());
    }
    return () => {
      if (socket) {
        socket.off("lead:created");
        socket.off("lead:updated");
        socket.off("leads:bulk_assigned");
      }
    };
  }, [socket]);

  const handleRunRoundRobin = async () => {
    setIsRunningRR(true);
    try {
      const res = await fetch("/api/assignment/round-robin", { method: "POST" });
      const json = await res.json();
      if (json.success) {
        addToast({
          type: "success",
          title: "Round-Robin Distribution Complete",
          message: `Successfully allocated ${json.assignedCount} leads across sales executives.`
        });
        fetchUnassigned();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsRunningRR(false);
    }
  };

  const salesReps = users.filter(u => u.role === "Sales Executive");

  return (
    <div>
      {/* Engine Overview Header */}
      <div style={{
        padding: "24px",
        background: "var(--grad-dark-card)",
        border: "1px solid var(--border-medium)",
        borderRadius: "var(--radius-lg)",
        marginBottom: "24px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between"
      }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
            <Zap size={16} color="#38bdf8" />
            <span style={{ fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.08em", color: "#38bdf8", fontWeight: 700 }}>
              Automated Lead Distribution Engine
            </span>
          </div>
          <h2 style={{ fontSize: "22px", color: "#fff", marginBottom: "6px" }}>
            Lead Routing, Capacity & Round-Robin Rules
          </h2>
          <p style={{ fontSize: "13.5px", color: "var(--text-muted)", maxWidth: "680px" }}>
            Eliminate lead distribution bottlenecks with automated round-robin cycles, capacity-aware workload balancing, and instant notifications.
          </p>
        </div>

        <button
          id="btn-run-round-robin-engine"
          className="btn btn-primary"
          onClick={handleRunRoundRobin}
          disabled={isRunningRR || unassignedLeads.length === 0}
          style={{ padding: "12px 22px" }}
        >
          <Zap size={16} />
          <span>{isRunningRR ? "Distributing Leads..." : `Run Round-Robin (${unassignedLeads.length} Unassigned)`}</span>
        </button>
      </div>

      {/* Grid: Rep Workloads & Unassigned Queue */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>
        {/* Executive Workload Distribution */}
        <div className="glass-panel" style={{ padding: "24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
            <div>
              <h3 style={{ fontSize: "16px", color: "#fff" }}>Sales Team Workload & Active Queue</h3>
              <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                Distribution engine balances incoming deals based on individual rep capacity
              </p>
            </div>
            <span className="badge badge-assigned" style={{ fontSize: "11px" }}>
              {salesReps.length} Reps In Rotation
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            {salesReps.map((rep) => {
              const activeCount = rep.stats?.activeDeals || 0;
              const maxCapacity = rep.capacity || 25;
              const loadPercentage = Math.min(100, Math.round((activeCount / maxCapacity) * 100));

              return (
                <div key={rep.id} style={{
                  padding: "16px",
                  background: "rgba(255, 255, 255, 0.02)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "var(--radius-md)"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <img src={rep.avatar} alt={rep.name} className="avatar" style={{ width: "36px", height: "36px" }} />
                      <div>
                        <div style={{ fontWeight: 600, color: "#fff", fontSize: "14px" }}>{rep.name}</div>
                        <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>{rep.title}</div>
                      </div>
                    </div>

                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: "13px", fontWeight: 700, color: "#38bdf8" }}>
                        {activeCount} / {maxCapacity} Deals
                      </div>
                      <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                        {loadPercentage}% Queue Capacity
                      </div>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div style={{
                    width: "100%",
                    height: "6px",
                    background: "rgba(255, 255, 255, 0.08)",
                    borderRadius: "999px",
                    overflow: "hidden"
                  }}>
                    <div style={{
                      width: `${loadPercentage}%`,
                      height: "100%",
                      background: loadPercentage > 80 ? "var(--warning)" : "var(--grad-primary)",
                      borderRadius: "999px",
                      transition: "width 0.4s ease"
                    }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Unassigned Leads In Queue */}
        <div className="glass-panel" style={{ padding: "24px", display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
            <div>
              <h3 style={{ fontSize: "16px", color: "#fff", display: "flex", alignItems: "center", gap: "8px" }}>
                <span>Unassigned Leads Waiting</span>
                <span style={{ fontSize: "12px", background: "rgba(239, 68, 68, 0.2)", color: "#f87171", padding: "2px 8px", borderRadius: "10px" }}>
                  {unassignedLeads.length}
                </span>
              </h3>
              <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                Incoming leads awaiting manual or automated assignment
              </p>
            </div>
          </div>

          <div style={{ flex: 1, overflowY: "auto", maxHeight: "400px", display: "flex", flexDirection: "column", gap: "10px" }}>
            {unassignedLeads.length > 0 ? (
              unassignedLeads.map(lead => (
                <div
                  key={lead.id}
                  onClick={() => onSelectLead(lead.id)}
                  style={{
                    padding: "12px 14px",
                    background: "rgba(255, 255, 255, 0.03)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "var(--radius-md)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    cursor: "pointer"
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, color: "#fff", fontSize: "13.5px" }}>{lead.name}</div>
                    <div style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>
                      {lead.company} • <span style={{ color: "#38bdf8" }}>{lead.source}</span>
                    </div>
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: "12px", fontWeight: 700, color: "#34d399", fontFamily: "var(--font-mono)" }}>
                      ₹{(lead.value || 0).toLocaleString("en-IN")}
                    </div>
                    <span className={`badge priority-${(lead.priority || "medium").toLowerCase()}`} style={{ fontSize: "10px", padding: "2px 6px" }}>
                      {lead.priority}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div style={{ textAlign: "center", color: "var(--text-dim)", padding: "40px" }}>
                <CheckCircle2 size={32} color="var(--success)" style={{ margin: "0 auto 8px" }} />
                <div style={{ fontSize: "14px", color: "#fff", fontWeight: 600 }}>Queue Clean!</div>
                <div style={{ fontSize: "12px" }}>All inbound leads have been assigned to sales representatives.</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Configured Lead Routing Rules */}
      <div className="card" style={{ padding: "24px", marginTop: "24px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
          <div>
            <h3 style={{ fontSize: "16px", color: "#fff", display: "flex", alignItems: "center", gap: "8px" }}>
              <Layers size={18} color="#38bdf8" />
              <span>Configured Omnichannel Routing Rules</span>
            </h3>
            <p style={{ fontSize: "12.5px", color: "var(--text-muted)", marginTop: "2px" }}>
              Priority-ordered routing logic evaluated automatically on every inbound lead ingestion
            </p>
          </div>
          <span style={{ fontSize: "12px", color: "#34d399", fontWeight: 700, background: "rgba(16, 185, 129, 0.1)", padding: "4px 10px", borderRadius: "12px", border: "1px solid rgba(16, 185, 129, 0.3)" }}>
            Engine Active
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "14px" }}>
          <div style={{
            padding: "16px",
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid var(--border-subtle)",
            borderRadius: "var(--radius-md)"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#f59e0b", textTransform: "uppercase" }}>Priority 1</span>
              <span style={{ fontSize: "11px", color: "#34d399", fontWeight: 700 }}>Enabled</span>
            </div>
            <h4 style={{ fontSize: "14px", color: "#fff", margin: "0 0 6px 0" }}>Route WhatsApp Inquiries</h4>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", lineHeight: 1.5 }}>
              <strong>Condition:</strong> <code>source == 'WhatsApp'</code><br />
              <strong>Action:</strong> Assign to Inbound Specialist (Priya Sharma)
            </div>
          </div>

          <div style={{
            padding: "16px",
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid var(--border-subtle)",
            borderRadius: "var(--radius-md)"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#f59e0b", textTransform: "uppercase" }}>Priority 2</span>
              <span style={{ fontSize: "11px", color: "#34d399", fontWeight: 700 }}>Enabled</span>
            </div>
            <h4 style={{ fontSize: "14px", color: "#fff", margin: "0 0 6px 0" }}>Route Paid Social Ads</h4>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", lineHeight: 1.5 }}>
              <strong>Condition:</strong> <code>source contains 'Ads'</code><br />
              <strong>Action:</strong> Round-Robin in Direct Inbound Squad
            </div>
          </div>

          <div style={{
            padding: "16px",
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid var(--border-subtle)",
            borderRadius: "var(--radius-md)"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#38bdf8", textTransform: "uppercase" }}>Fallback</span>
              <span style={{ fontSize: "11px", color: "#34d399", fontWeight: 700 }}>Enabled</span>
            </div>
            <h4 style={{ fontSize: "14px", color: "#fff", margin: "0 0 6px 0" }}>Workload Balancing Fallback</h4>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", lineHeight: 1.5 }}>
              <strong>Condition:</strong> No custom rule matched<br />
              <strong>Action:</strong> Assign to active rep with lowest pipeline deal load
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
