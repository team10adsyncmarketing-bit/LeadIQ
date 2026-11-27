import React, { useState, useEffect } from "react";
import { BarChart3, Calendar, Download, TrendingUp, DollarSign, PhoneCall, Award, Users, CheckCircle2 } from "lucide-react";

export default function ReportsView() {
  const [reportType, setReportType] = useState("daily"); // 'daily', 'weekly', 'monthly', 'employee'
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchReport = async (type) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/${type}`);
      const json = await res.json();
      if (json.success) {
        setData(json.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport(reportType);
  }, [reportType]);

  const handlePrintOrExport = () => {
    window.print();
  };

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
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "14px"
      }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
            <BarChart3 size={16} color="var(--primary-400)" />
            <span style={{ fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--primary-400)", fontWeight: 700 }}>
              Module 9: Business Intelligence & Reports
            </span>
          </div>
          <h2 style={{ fontSize: "22px", color: "#fff", marginBottom: "6px" }}>
            Operational & Performance Analytics
          </h2>
          <p style={{ fontSize: "13.5px", color: "var(--text-muted)", maxWidth: "680px" }}>
            Audit daily executive touches, weekly pipeline conversion velocity, and monthly revenue targets.
          </p>
        </div>

        <button
          className="btn btn-secondary btn-sm"
          onClick={handlePrintOrExport}
          title="Print or Save Report as PDF"
        >
          <Download size={14} />
          <span>Export Report</span>
        </button>
      </div>

      {/* Report Frequency Filter Tabs */}
      <div style={{
        display: "flex",
        background: "rgba(0, 0, 0, 0.25)",
        border: "1px solid var(--border-subtle)",
        borderRadius: "var(--radius-md)",
        padding: "4px",
        marginBottom: "20px",
        width: "fit-content"
      }}>
        <button
          onClick={() => setReportType("daily")}
          style={{
            padding: "8px 18px",
            border: "none",
            borderRadius: "6px",
            background: reportType === "daily" ? "rgba(99, 102, 241, 0.25)" : "transparent",
            color: reportType === "daily" ? "#fff" : "var(--text-muted)",
            fontSize: "13px",
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          Daily Activity Report
        </button>

        <button
          onClick={() => setReportType("weekly")}
          style={{
            padding: "8px 18px",
            border: "none",
            borderRadius: "6px",
            background: reportType === "weekly" ? "rgba(99, 102, 241, 0.25)" : "transparent",
            color: reportType === "weekly" ? "#fff" : "var(--text-muted)",
            fontSize: "13px",
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          Weekly Velocity Report
        </button>

        <button
          onClick={() => setReportType("monthly")}
          style={{
            padding: "8px 18px",
            border: "none",
            borderRadius: "6px",
            background: reportType === "monthly" ? "rgba(99, 102, 241, 0.25)" : "transparent",
            color: reportType === "monthly" ? "#fff" : "var(--text-muted)",
            fontSize: "13px",
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          Monthly Revenue & Attribution
        </button>

        <button
          onClick={() => setReportType("employee")}
          style={{
            padding: "8px 18px",
            border: "none",
            borderRadius: "6px",
            background: reportType === "employee" ? "rgba(99, 102, 241, 0.25)" : "transparent",
            color: reportType === "employee" ? "#fff" : "var(--text-muted)",
            fontSize: "13px",
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          Employee Productivity Matrix
        </button>
      </div>

      {/* Report Content Panels */}
      {loading ? (
        <div style={{ padding: "40px", textAlign: "center", color: "var(--text-muted)" }}>
          Compiling business reports...
        </div>
      ) : (
        <div>
          {reportType === "daily" && data && (
            <div>
              <div className="metrics-grid">
                <div className="metric-card" style={{ "--card-accent": "var(--grad-sunset)" }}>
                  <div className="metric-header">
                    <span className="metric-title">Today's Voice Calls</span>
                    <PhoneCall size={18} color="var(--warning)" />
                  </div>
                  <div className="metric-value">{data.callsToday}</div>
                  <div className="metric-footer">Logged telephonic customer connections</div>
                </div>

                <div className="metric-card" style={{ "--card-accent": "var(--grad-cyan)" }}>
                  <div className="metric-header">
                    <span className="metric-title">Leads Ingested Today</span>
                    <TrendingUp size={18} color="var(--accent-cyan)" />
                  </div>
                  <div className="metric-value">{data.leadsCapturedToday}</div>
                  <div className="metric-footer">Via Facebook, Google Ads, & Webhooks</div>
                </div>

                <div className="metric-card" style={{ "--card-accent": "var(--grad-emerald)" }}>
                  <div className="metric-header">
                    <span className="metric-title">Deals Closed Today</span>
                    <Award size={18} color="var(--success)" />
                  </div>
                  <div className="metric-value">{data.dealsClosedToday}</div>
                  <div className="metric-footer">Revenue recognized & contracts closed</div>
                </div>
              </div>

              <div className="glass-panel" style={{ padding: "20px" }}>
                <h3 style={{ fontSize: "16px", color: "#fff", marginBottom: "14px" }}>
                  Chronological Daily Action Log
                </h3>
                <div className="activity-feed-list">
                  {data.activitiesToday?.map(act => (
                    <div key={act.id} className="activity-item">
                      <div className="activity-icon-badge" style={{ background: "rgba(99, 102, 241, 0.15)", color: "#818cf8" }}>
                        <CheckCircle2 size={15} />
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <span style={{ fontWeight: 600, color: "#fff", fontSize: "13px" }}>{act.title}</span>
                          <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                            {new Date(act.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>{act.description}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {reportType === "weekly" && data && (
            <div className="glass-panel" style={{ padding: "24px" }}>
              <h3 style={{ fontSize: "18px", color: "#fff", marginBottom: "18px" }}>
                Weekly Sales Velocity & Turnaround
              </h3>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px", marginBottom: "20px" }}>
                <div style={{ padding: "16px", background: "rgba(255,255,255,0.02)", borderRadius: "8px", border: "1px solid var(--border-subtle)" }}>
                  <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>Total Leads Processed</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, color: "#fff", marginTop: "4px" }}>{data.totalLeads}</div>
                </div>
                <div style={{ padding: "16px", background: "rgba(255,255,255,0.02)", borderRadius: "8px", border: "1px solid var(--border-subtle)" }}>
                  <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>Conversion Rate</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, color: "#34d399", marginTop: "4px" }}>{data.conversionRate}</div>
                </div>
                <div style={{ padding: "16px", background: "rgba(255,255,255,0.02)", borderRadius: "8px", border: "1px solid var(--border-subtle)" }}>
                  <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>Avg Rep Response Time</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, color: "#38bdf8", marginTop: "4px" }}>{data.avgResponseTime}</div>
                </div>
              </div>
            </div>
          )}

          {reportType === "monthly" && data && (
            <div className="glass-panel" style={{ padding: "24px" }}>
              <h3 style={{ fontSize: "18px", color: "#fff", marginBottom: "18px" }}>
                Monthly Revenue Performance ({data.period})
              </h3>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px", marginBottom: "24px" }}>
                <div style={{ padding: "16px", background: "rgba(255,255,255,0.02)", borderRadius: "8px", border: "1px solid var(--border-subtle)" }}>
                  <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>Active Pipeline Value</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, color: "#fff", marginTop: "4px" }}>₹{(data.totalPipeline || 0).toLocaleString("en-IN")}</div>
                </div>
                <div style={{ padding: "16px", background: "rgba(255,255,255,0.02)", borderRadius: "8px", border: "1px solid var(--border-subtle)" }}>
                  <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>Closed Won Revenue</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, color: "#34d399", marginTop: "4px" }}>₹{(data.wonRevenue || 0).toLocaleString("en-IN")}</div>
                </div>
                <div style={{ padding: "16px", background: "rgba(255,255,255,0.02)", borderRadius: "8px", border: "1px solid var(--border-subtle)" }}>
                  <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>Quota Attainment</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, color: "var(--primary-400)", marginTop: "4px" }}>{data.quotaAttainment}</div>
                </div>
              </div>

              <div>
                <h4 style={{ fontSize: "14px", color: "#fff", marginBottom: "12px" }}>Source Attribution Breakdown</h4>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                  {Object.entries(data.sourceBreakdown || {}).map(([src, count]) => (
                    <div key={src} style={{ padding: "10px 14px", background: "rgba(255,255,255,0.03)", borderRadius: "8px", border: "1px solid var(--border-subtle)" }}>
                      <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>{src}: </span>
                      <strong style={{ color: "#38bdf8" }}>{count} deals</strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {reportType === "employee" && Array.isArray(data) && (
            <div className="glass-panel" style={{ padding: "20px" }}>
              <h3 style={{ fontSize: "17px", color: "#fff", marginBottom: "16px" }}>
                Individual Sales Representative Productivity Matrix
              </h3>
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Sales Executive</th>
                      <th>Leads Assigned</th>
                      <th>Calls Logged</th>
                      <th>Deals Won</th>
                      <th>Conversion Rate</th>
                      <th>Revenue Won</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.map(emp => (
                      <tr key={emp.userId}>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                            <img src={emp.avatar} alt={emp.name} className="avatar" style={{ width: "28px", height: "28px" }} />
                            <div>
                              <div style={{ fontWeight: 600, color: "#fff" }}>{emp.name}</div>
                              <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>{emp.title}</div>
                            </div>
                          </div>
                        </td>
                        <td>{emp.leadsAssigned}</td>
                        <td style={{ color: "#38bdf8", fontWeight: 600 }}>{emp.callsMade}</td>
                        <td style={{ color: "#34d399", fontWeight: 700 }}>{emp.dealsWon}</td>
                        <td>{emp.conversionRate}</td>
                        <td style={{ fontWeight: 700, color: "#fff", fontFamily: "var(--font-mono)" }}>
                          ₹{(emp.revenueGenerated || 0).toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
