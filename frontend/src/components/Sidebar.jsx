import React from "react";
import { 
  LayoutDashboard, 
  Users, 
  Workflow, 
  History, 
  Sparkles, 
  Radio,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  X
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";

export default function Sidebar({ 
  currentTab, 
  setCurrentTab,
  isCollapsed = false,
  setIsCollapsed,
  isMobileOpen = false,
  onCloseMobile
}) {
  const { currentUser } = useAuth();
  const { isConnected } = useSocket();

  const isExecutive = currentUser?.role === "Sales Executive";
  const isTeamLead = currentUser?.role === "Team Leader";
  const isAdmin = currentUser?.role === "Admin";

  const navItems = [
    {
      id: "dashboard",
      label: isExecutive ? "Executive Portal" : (isTeamLead ? "Team Leader Hub" : "Executive Dashboard"),
      icon: LayoutDashboard,
      badge: null
    },
    {
      id: "leads",
      label: isExecutive ? "My Assigned Leads" : "All Leads & Pipeline",
      icon: Workflow,
      badge: null
    },
    {
      id: "followups",
      label: "Follow-ups & Calendar",
      icon: CalendarDays,
      badge: null
    },
    ...(!isExecutive ? [
      {
        id: "assignment",
        label: "Assignment Engine",
        icon: Users,
        badge: "Auto"
      }
    ] : []),
    ...(!isExecutive ? [
      {
        id: "teams",
        label: "Teams & Hierarchy",
        icon: Users,
        badge: "LLD"
      }
    ] : []),
    {
      id: "activities",
      label: "Live Activity Audit",
      icon: History,
      badge: "Live"
    },
    ...(!isExecutive ? [
      {
        id: "reports",
        label: "Business Reports",
        icon: LayoutDashboard,
        badge: "LLD"
      },
      {
        id: "integrations",
        label: "Website & Ads Ingestion",
        icon: Sparkles,
        badge: "Real-Time"
      }
    ] : [])
  ];

  return (
    <aside className={`sidebar ${isCollapsed ? "collapsed" : ""} ${isMobileOpen ? "mobile-open" : ""}`}>
      {/* Brand Header */}
      <div className="sidebar-header" style={{
        padding: isCollapsed ? "20px 0" : "20px 18px",
        display: "flex",
        alignItems: "center",
        justifyContent: isCollapsed ? "center" : "space-between",
        borderBottom: "1px solid var(--border-subtle)"
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div 
            onClick={() => isCollapsed && setIsCollapsed && setIsCollapsed(false)}
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "12px",
              background: "var(--grad-primary)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 0 18px rgba(99, 102, 241, 0.45)",
              flexShrink: 0,
              cursor: isCollapsed ? "pointer" : "default"
            }}
            title="LeadFlow CRM 2.0"
          >
            <Sparkles size={20} color="#fff" />
          </div>
          {!isCollapsed && (
            <div className="sidebar-logo-text">
              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span style={{ fontFamily: "var(--font-heading)", fontSize: "18px", fontWeight: 800, color: "#fff", letterSpacing: "-0.03em" }}>
                  Lead<span style={{ color: "var(--primary-400)" }}>Flow</span>
                </span>
                <span style={{
                  background: "rgba(99, 102, 241, 0.2)",
                  color: "#818cf8",
                  fontSize: "10px",
                  fontWeight: 700,
                  padding: "2px 6px",
                  borderRadius: "4px",
                  border: "1px solid rgba(99, 102, 241, 0.3)"
                }}>
                  2.0
                </span>
              </div>
              <div style={{ fontSize: "11px", color: "var(--text-dim)", fontWeight: 500 }}>
                Sales & Lead Platform
              </div>
            </div>
          )}
        </div>

        {/* Mobile Close Button */}
        {isMobileOpen && (
          <button 
            type="button"
            onClick={onCloseMobile}
            style={{
              color: "var(--text-muted)",
              padding: "6px",
              borderRadius: "8px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "rgba(255, 255, 255, 0.05)"
            }}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <div style={{ padding: "10px 0", flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        {!isCollapsed && <div className="nav-section-title">Navigation</div>}
        {navItems.map(item => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-link ${isActive ? "active" : ""}`}
              onClick={() => {
                setCurrentTab(item.id);
                if (onCloseMobile) onCloseMobile();
              }}
              title={item.label}
            >
              <Icon size={19} style={{ flexShrink: 0 }} />
              <span className="nav-label" style={{ flex: 1 }}>{item.label}</span>
              {item.badge && !isCollapsed && (
                <span className="nav-badge-pill" style={{
                  fontSize: "10px",
                  fontWeight: 700,
                  padding: "2px 6px",
                  borderRadius: "10px",
                  background: item.badge === "Live" ? "rgba(16, 185, 129, 0.2)" : "rgba(99, 102, 241, 0.2)",
                  color: item.badge === "Live" ? "#34d399" : "#a5b4fc",
                  border: `1px solid ${item.badge === "Live" ? "rgba(16, 185, 129, 0.3)" : "rgba(99, 102, 241, 0.3)"}`,
                  whiteSpace: "nowrap"
                }}>
                  {item.badge}
                </span>
              )}
              {item.badge && isCollapsed && (
                <span style={{
                  position: "absolute",
                  top: "8px",
                  right: "8px",
                  width: "6px",
                  height: "6px",
                  borderRadius: "50%",
                  background: item.badge === "Live" ? "var(--success)" : "var(--primary-400)"
                }} />
              )}
            </button>
          );
        })}
      </div>

      {/* Real-time Status Card & Active Persona */}
      <div className="sidebar-status-card" style={{
        padding: isCollapsed ? "12px 0" : "14px 16px",
        margin: isCollapsed ? "8px auto" : "8px 12px",
        borderRadius: "var(--radius-md)",
        background: "rgba(255, 255, 255, 0.03)",
        border: "1px solid var(--border-subtle)",
        width: isCollapsed ? "44px" : "calc(100% - 24px)"
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: isCollapsed ? "center" : "space-between", marginBottom: isCollapsed ? "0" : "10px" }} title={isConnected ? "Real-time Socket Connected" : "Socket Reconnecting..."}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span className="pulse-dot" style={{ background: isConnected ? "var(--success)" : "var(--danger)" }}></span>
            {!isCollapsed && (
              <span className="sidebar-footer-text" style={{ fontSize: "12px", fontWeight: 600, color: isConnected ? "#34d399" : "#f87171" }}>
                {isConnected ? "Live Socket Sync" : "Connecting..."}
              </span>
            )}
          </div>
          {!isCollapsed && <Radio size={14} color={isConnected ? "#34d399" : "#f87171"} />}
        </div>

        {currentUser && (
          <div style={{ 
            display: "flex", 
            alignItems: "center", 
            gap: "10px", 
            marginTop: isCollapsed ? "8px" : "10px", 
            paddingTop: isCollapsed ? "8px" : "10px", 
            borderTop: "1px solid rgba(255, 255, 255, 0.05)",
            justifyContent: isCollapsed ? "center" : "flex-start"
          }}>
            <img 
              src={currentUser.avatar} 
              alt={currentUser.name} 
              className="avatar" 
              style={{ width: "32px", height: "32px", flexShrink: 0 }}
              title={`${currentUser.name} (${currentUser.role})`}
            />
            {!isCollapsed && (
              <div className="sidebar-footer-text" style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: "13px", fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {currentUser.name}
                </div>
                <div style={{ fontSize: "11px", color: "var(--text-muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {currentUser.role}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop Collapse / Expand Toggle Bar */}
      {setIsCollapsed && (
        <button
          type="button"
          className="sidebar-collapse-toggle"
          onClick={() => setIsCollapsed(!isCollapsed)}
          title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        >
          {isCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          <span className="sidebar-footer-text">{isCollapsed ? "" : "Collapse Sidebar"}</span>
        </button>
      )}
    </aside>
  );
}
