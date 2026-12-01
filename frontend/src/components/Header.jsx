import React, { useState, useEffect, useRef } from "react";
import {
  Search,
  Plus,
  RotateCcw,
  Zap,
  UserCheck,
  LogOut,
  Sparkles,
  UploadCloud,
  ChevronDown,
  Bell,
  CheckCircle2,
  Menu
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import SafeInput from "./SafeInput";

export default function Header({
  searchQuery,
  setSearchQuery,
  onOpenAddModal,
  onOpenImportModal,
  onOpenSandboxModal,
  onTriggerRoundRobin,
  onToggleMobileSidebar
}) {
  const { currentUser, organization, logout } = useAuth();
  const { addToast, socket } = useSocket();
  const [isResetting, setIsResetting] = useState(false);

  // Notification center state
  const [showNotifs, setShowNotifs] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const notifRef = useRef(null);

  const fetchNotifications = async () => {
    if (!currentUser) return;
    try {
      const res = await fetch("/api/notifications");
      const json = await res.json();
      if (json.success) {
        setNotifications(json.data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, [currentUser]);

  useEffect(() => {
    if (socket) {
      socket.on("notification:new", () => fetchNotifications());
      socket.on("lead:created", () => fetchNotifications());
      socket.on("lead:updated", () => fetchNotifications());
    }
    return () => {
      if (socket) {
        socket.off("notification:new");
        socket.off("lead:created");
        socket.off("lead:updated");
      }
    };
  }, [socket]);

  // Click outside to close notification popover
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setShowNotifs(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const unreadCount = notifications.filter(n => !n.isRead).length;

  const handleMarkAllRead = async () => {
    try {
      await fetch("/api/notifications/read-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: currentUser?.id })
      });
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    } catch (err) {
      console.error(err);
    }
  };

  const handleReset = async () => {
    if (!window.confirm("Reset all leads and activities to initial demo seeds?")) return;
    setIsResetting(true);
    try {
      const res = await fetch("/api/reset", { method: "POST" });
      const json = await res.json();
      if (json.success) {
        addToast({
          type: "info",
          title: "Database Reset",
          message: "Sample leads and activities restored."
        });
        window.location.reload();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <header className="header">
      {/* Mobile Drawer Trigger & Global Search */}
      <div style={{ display: "flex", alignItems: "center", gap: "12px", flex: 1, maxWidth: "460px" }}>
        <button
          type="button"
          id="btn-mobile-sidebar-toggle"
          className="mobile-menu-btn"
          onClick={onToggleMobileSidebar}
          aria-label="Toggle navigation menu"
          title="Open Menu"
        >
          <Menu size={20} />
        </button>
        <div style={{ position: "relative", width: "100%" }}>
          <Search
            size={18}
            color="var(--text-dim)"
            style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)" }}
          />
          <SafeInput
            id="global-lead-search"
            policyType="search"
            type="search"
            className="form-input"
            placeholder="Search leads, companies, phones, emails..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ paddingLeft: "38px", height: "40px", fontSize: "13.5px" }}
          />
        </div>
      </div>

      {/* Action Buttons & Persona Switcher */}
      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        {/* Quick Action: Inbound Simulation */}
        <button
          id="btn-simulate-webhook"
          className="btn btn-secondary btn-sm"
          onClick={onOpenSandboxModal}
          title="Simulate inbound lead capture from Facebook, Google Ads, or Web"
          style={{ borderColor: "rgba(99, 102, 241, 0.4)", background: "rgba(99, 102, 241, 0.08)" }}
        >
          <Sparkles size={14} color="#818cf8" />
          <span style={{ color: "#a5b4fc" }}>Lead Intake Sim</span>
        </button>

        {/* Quick Action: Round-Robin Distribution */}
        {currentUser?.role !== "Sales Executive" && (
          <button
            id="btn-trigger-round-robin"
            className="btn btn-secondary btn-sm"
            onClick={onTriggerRoundRobin}
            title="Automatically distribute all unassigned leads across sales team"
          >
            <Zap size={14} color="#38bdf8" />
            <span>Round-Robin</span>
          </button>
        )}

        {/* Quick Action: CSV Import */}
        {currentUser?.role !== "Sales Executive" && (
          <button
            id="btn-open-csv-import"
            className="btn btn-secondary btn-sm"
            onClick={onOpenImportModal}
            title="Upload CSV / Excel Batch"
          >
            <UploadCloud size={14} />
            <span>Import</span>
          </button>
        )}

        {/* Primary Action: Add Lead */}
        <button
          id="btn-add-lead-primary"
          className="btn btn-primary btn-sm"
          onClick={onOpenAddModal}
        >
          <Plus size={16} />
          <span>Add Lead</span>
        </button>

        {/* Notification Center Bell (LLD Module 8) */}
        <div style={{ position: "relative" }} ref={notifRef}>
          <button
            id="btn-notification-bell"
            className="btn-icon btn-secondary"
            onClick={() => setShowNotifs(!showNotifs)}
            title="Notifications (Module 8)"
            style={{ position: "relative" }}
          >
            <Bell size={16} />
            {unreadCount > 0 && (
              <span style={{
                position: "absolute",
                top: "4px",
                right: "4px",
                width: "8px",
                height: "8px",
                borderRadius: "50%",
                background: "var(--danger)",
                boxShadow: "0 0 6px var(--danger)"
              }} />
            )}
          </button>

          {/* Floating Notification Popover */}
          {showNotifs && (
            <div style={{
              position: "absolute",
              right: 0,
              top: "46px",
              width: "340px",
              background: "var(--bg-surface-elevated)",
              border: "1px solid var(--border-medium)",
              borderRadius: "var(--radius-lg)",
              boxShadow: "0 15px 35px rgba(0, 0, 0, 0.7)",
              zIndex: 100,
              overflow: "hidden",
              animation: "slideUp 0.2s ease"
            }}>
              <div style={{
                padding: "14px 16px",
                borderBottom: "1px solid var(--border-subtle)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between"
              }}>
                <span style={{ fontSize: "13px", fontWeight: 700, color: "#fff" }}>
                  Notifications ({unreadCount} new)
                </span>
                {unreadCount > 0 && (
                  <button
                    onClick={handleMarkAllRead}
                    style={{ background: "none", border: "none", fontSize: "11px", color: "var(--primary-400)", cursor: "pointer", fontWeight: 600 }}
                  >
                    Mark all read
                  </button>
                )}
              </div>

              <div style={{ maxHeight: "300px", overflowY: "auto", display: "flex", flexDirection: "column" }}>
                {notifications.length > 0 ? (
                  notifications.map(n => (
                    <div
                      key={n.id}
                      style={{
                        padding: "12px 16px",
                        borderBottom: "1px solid rgba(255, 255, 255, 0.04)",
                        background: n.isRead ? "transparent" : "rgba(99, 102, 241, 0.06)"
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "2px" }}>
                        <span style={{ fontSize: "12.5px", fontWeight: 700, color: n.isRead ? "#cbd5e1" : "#fff" }}>
                          {n.title}
                        </span>
                        <span style={{ fontSize: "10px", color: "var(--text-dim)" }}>
                          {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div style={{ fontSize: "11.5px", color: "var(--text-muted)", lineHeight: 1.35 }}>
                        {n.message}
                      </div>
                    </div>
                  ))
                ) : (
                  <div style={{ padding: "24px", textAlign: "center", color: "var(--text-dim)", fontSize: "12px" }}>
                    No notifications right now.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Authenticated User Identity & Tenant Badge */}
        <div style={{
          display: "flex",
          alignItems: "center",
          background: "rgba(255, 255, 255, 0.05)",
          border: "1px solid var(--border-medium)",
          borderRadius: "var(--radius-md)",
          padding: "5px 10px",
          gap: "8px"
        }}>
          <UserCheck size={16} color="var(--primary-400)" />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: "10px", color: "var(--text-dim)", textTransform: "uppercase", fontWeight: 700 }}>
              {organization?.name || currentUser?.role || "Workspace"}
            </span>
            <span style={{ color: "#fff", fontWeight: 600, fontSize: "12.5px" }}>
              {currentUser?.name} ({currentUser?.role})
            </span>
          </div>
        </div>

        {/* Sign Out button */}
        <button
          id="btn-logout"
          onClick={logout}
          className="btn-icon btn-secondary"
          title="Sign out"
        >
          <LogOut size={15} color="var(--text-muted)" />
        </button>

        {/* Reset button (Admins only) */}
        {(currentUser?.role === "Admin" || currentUser?.role === "admin" || currentUser?.role === "super_admin") && (
          <button
            id="btn-reset-demo"
            onClick={handleReset}
            disabled={isResetting}
            className="btn-icon btn-secondary"
            title="Reset database to sample demo data"
          >
            <RotateCcw size={15} color="var(--text-muted)" />
          </button>
        )}
      </div>
    </header>
  );
}
