import React, { useState, useEffect } from "react";
import { Users, Shield, Plus, DollarSign, Target, Award, UserPlus, CheckCircle2, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import SafeInput from "../components/SafeInput";

export default function TeamsView() {
  const { users, currentUser } = useAuth();
  const { socket, addToast } = useSocket();

  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddTeamModal, setShowAddTeamModal] = useState(false);

  // New team form state
  const [teamName, setTeamName] = useState("");
  const [teamLeader, setTeamLeader] = useState("");
  const [region, setRegion] = useState("North America");
  const [targetRevenue, setTargetRevenue] = useState("200000");
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchTeams = async () => {
    try {
      const res = await fetch("/api/teams");
      const json = await res.json();
      if (json.success) {
        setTeams(json.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTeams();
  }, []);

  useEffect(() => {
    if (socket) {
      socket.on("team:created", () => fetchTeams());
      socket.on("team:updated", () => fetchTeams());
      socket.on("lead:updated", () => fetchTeams());
    }
    return () => {
      if (socket) {
        socket.off("team:created");
        socket.off("team:updated");
        socket.off("lead:updated");
      }
    };
  }, [socket]);

  const handleCreateTeam = async (e) => {
    e.preventDefault();
    if (!teamName) return;
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamName,
          teamLeader: teamLeader || users.find(u => u.role === "Team Leader")?.id || users[0].id,
          members: selectedMembers,
          region,
          targetRevenue: Number(targetRevenue)
        })
      });
      const json = await res.json();
      if (json.success) {
        addToast({
          type: "success",
          title: "Team Created",
          message: `Team '${teamName}' established successfully.`
        });
        setShowAddTeamModal(false);
        setTeamName("");
        setSelectedMembers([]);
        fetchTeams();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleMemberSelection = (userId) => {
    setSelectedMembers(prev => 
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  const salesReps = users.filter(u => u.role === "Sales Executive");

  return (
    <div>
      {/* Top Banner */}
      <div style={{
        padding: "24px 28px",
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
            <Shield size={16} color="var(--primary-400)" />
            <span style={{ fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--primary-400)", fontWeight: 700 }}>
              Module 3: Organization & Team Management
            </span>
          </div>
          <h2 style={{ fontSize: "22px", color: "#fff", marginBottom: "6px" }}>
            Sales Teams & Squad Hierarchy
          </h2>
          <p style={{ fontSize: "13.5px", color: "var(--text-muted)", maxWidth: "680px" }}>
            Configure sales squads, appoint team leaders, assign members, and track revenue quota attainment.
          </p>
        </div>

        {currentUser?.role === "Admin" && (
          <button
            id="btn-create-team"
            className="btn btn-primary"
            onClick={() => setShowAddTeamModal(true)}
          >
            <UserPlus size={16} />
            <span>+ Create New Team</span>
          </button>
        )}
      </div>

      {/* Teams Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(440px, 1fr))", gap: "20px" }}>
        {teams.map(team => {
          const quotaPercent = Math.min(100, Math.round(((team.currentRevenue || 0) / (team.targetRevenue || 1)) * 100));

          return (
            <div
              key={team.id}
              className="glass-panel"
              style={{
                padding: "24px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between"
              }}
            >
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "14px" }}>
                  <div>
                    <span style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      textTransform: "uppercase",
                      padding: "3px 8px",
                      borderRadius: "6px",
                      background: "rgba(99, 102, 241, 0.15)",
                      color: "#818cf8",
                      border: "1px solid rgba(99, 102, 241, 0.3)"
                    }}>
                      {team.region || "Global"}
                    </span>
                    <h3 style={{ fontSize: "19px", color: "#fff", marginTop: "8px" }}>
                      {team.teamName}
                    </h3>
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: "11px", color: "var(--text-dim)", textTransform: "uppercase", fontWeight: 700 }}>
                      Quota Attained
                    </div>
                    <div style={{ fontSize: "16px", fontWeight: 800, color: "#34d399", fontFamily: "var(--font-mono)" }}>
                      {quotaPercent}%
                    </div>
                  </div>
                </div>

                {/* Team Leader Profile */}
                <div style={{
                  padding: "12px 14px",
                  background: "rgba(255, 255, 255, 0.02)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "var(--radius-md)",
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  marginBottom: "16px"
                }}>
                  {team.leader?.avatar && (
                    <img src={team.leader.avatar} alt="Leader" className="avatar" style={{ width: "36px", height: "36px" }} />
                  )}
                  <div>
                    <div style={{ fontSize: "11px", color: "var(--text-dim)", textTransform: "uppercase", fontWeight: 700 }}>
                      Team Leader / Head
                    </div>
                    <div style={{ fontSize: "14px", fontWeight: 600, color: "#fff" }}>
                      {team.leader?.name || team.leaderName || "Assigned Leader"}
                    </div>
                  </div>
                </div>

                {/* Revenue Target Progress Bar */}
                <div style={{ marginBottom: "18px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "6px" }}>
                    <span style={{ color: "var(--text-muted)" }}>Closed Revenue: <strong style={{ color: "#fff" }}>₹{((team.currentRevenue || 0)).toLocaleString("en-IN")}</strong></span>
                    <span style={{ color: "var(--text-dim)" }}>Target: ₹{(team.targetRevenue || 0).toLocaleString("en-IN")}</span>
                  </div>
                  <div style={{ width: "100%", height: "8px", background: "rgba(255,255,255,0.06)", borderRadius: "999px", overflow: "hidden" }}>
                    <div style={{
                      width: `${quotaPercent}%`,
                      height: "100%",
                      background: "var(--grad-emerald)",
                      borderRadius: "999px"
                    }} />
                  </div>
                </div>

                {/* Members List */}
                <div>
                  <div style={{ fontSize: "12px", color: "var(--text-dim)", textTransform: "uppercase", fontWeight: 700, marginBottom: "8px" }}>
                    Team Representatives ({team.memberUsers?.length || 0})
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                    {team.memberUsers && team.memberUsers.length > 0 ? (
                      team.memberUsers.map(member => (
                        <div
                          key={member.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            padding: "6px 10px",
                            background: "rgba(255, 255, 255, 0.04)",
                            border: "1px solid var(--border-subtle)",
                            borderRadius: "var(--radius-md)"
                          }}
                        >
                          <img src={member.avatar} alt={member.name} className="avatar" style={{ width: "20px", height: "20px" }} />
                          <span style={{ fontSize: "12px", color: "#fff", fontWeight: 500 }}>{member.name}</span>
                          <span style={{ fontSize: "10.5px", color: "#38bdf8", fontWeight: 700 }}>
                            ({member.stats?.activeDeals || 0} deals)
                          </span>
                        </div>
                      ))
                    ) : (
                      <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>No reps assigned yet</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create Team Modal */}
      {showAddTeamModal && (
        <div className="modal-overlay" onClick={() => setShowAddTeamModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "540px", padding: "28px" }}>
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
                  <Users size={20} color="var(--primary-400)" />
                </div>
                <div>
                  <h3 style={{ fontSize: "18px", color: "#fff" }}>Create Sales Team</h3>
                  <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>Form a squad and assign a team leader</p>
                </div>
              </div>
              <button className="btn-icon btn-secondary" onClick={() => setShowAddTeamModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateTeam}>
              <div style={{ marginBottom: "14px" }}>
                <label className="form-label">Team Name *</label>
                <SafeInput
                  policyType="label"
                  type="text"
                  className="form-input"
                  placeholder="e.g. APAC Growth Unit"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "14px" }}>
                <div>
                  <label className="form-label">Appointed Team Leader</label>
                  <select
                    className="form-select"
                    value={teamLeader}
                    onChange={(e) => setTeamLeader(e.target.value)}
                  >
                    {users.map(u => (
                      <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="form-label">Territory / Region</label>
                  <SafeInput
                    policyType="label"
                    type="text"
                    className="form-input"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ marginBottom: "16px" }}>
                <label className="form-label">Target Revenue Goal (₹)</label>
                <SafeInput
                  policyType="number"
                  type="number"
                  className="form-input"
                  value={targetRevenue}
                  onChange={(e) => setTargetRevenue(e.target.value)}
                  step="10000"
                />
              </div>

              <div style={{ marginBottom: "20px" }}>
                <label className="form-label">Assign Sales Executives</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", maxHeight: "150px", overflowY: "auto" }}>
                  {salesReps.map(rep => {
                    const isSelected = selectedMembers.includes(rep.id);
                    return (
                      <div
                        key={rep.id}
                        onClick={() => toggleMemberSelection(rep.id)}
                        style={{
                          padding: "8px 12px",
                          borderRadius: "8px",
                          border: `1px solid ${isSelected ? "var(--primary-400)" : "var(--border-subtle)"}`,
                          background: isSelected ? "rgba(99, 102, 241, 0.15)" : "transparent",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: "8px"
                        }}
                      >
                        <SafeInput
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          style={{ accentColor: "var(--primary-400)" }}
                        />
                        <span style={{ fontSize: "12.5px", color: isSelected ? "#fff" : "var(--text-muted)" }}>
                          {rep.name}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddTeamModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
                  <CheckCircle2 size={16} />
                  <span>{isSubmitting ? "Creating Team..." : "Save Team"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
