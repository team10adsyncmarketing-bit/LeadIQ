import React, { useState, useEffect } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { SocketProvider, useSocket } from "./context/SocketContext";
import { SAFE_ID_REGEX } from "../../shared/inputPolicy.js";

import Sidebar from "./components/Sidebar";
import Header from "./components/Header";
import AuthScreen from "./components/AuthScreen";
import LeadDetailDrawer from "./components/LeadDetailDrawer";
import CallModal from "./components/CallModal";
import AddLeadModal from "./components/AddLeadModal";
import BulkImportModal from "./components/BulkImportModal";
import WebhookSandboxModal from "./components/WebhookSandboxModal";

import DashboardView from "./views/DashboardView";
import LeadsView from "./views/LeadsView";
import FollowUpsView from "./views/FollowUpsView";
import AssignmentEngineView from "./views/AssignmentEngineView";
import ActivitiesAuditView from "./views/ActivitiesAuditView";
import TeamsView from "./views/TeamsView";
import ReportsView from "./views/ReportsView";
import IntegrationsView from "./views/IntegrationsView";
import PrivacyPolicyView from "./views/PrivacyPolicyView";
import DataDeletionView from "./views/DataDeletionView";

function MainApp() {
  const { currentUser, loading } = useAuth();
  const { addToast } = useSocket();

  const [currentTab, setCurrentTab] = useState(() => {
    const path = window.location.pathname;
    if (path === "/privacy") return "privacy";
    if (path === "/data-deletion") return "data-deletion";
    if (path.startsWith("/leads/")) return "leads";
    if (path.includes("/integrations") || window.location.search.includes("connected=")) return "integrations";
    return "dashboard";
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Modals & Drawer State
  const [selectedLeadId, setSelectedLeadId] = useState(() => {
    const path = window.location.pathname;
    if (path.startsWith("/leads/")) {
      try {
        const raw = decodeURIComponent(path.slice("/leads/".length)).trim();
        return SAFE_ID_REGEX.test(raw) ? raw : null;
      } catch {
        return null;
      }
    }
    return null;
  });
  const [callLead, setCallLead] = useState(null);
  const [isAddLeadOpen, setIsAddLeadOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isSandboxOpen, setIsSandboxOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (callLead) setCallLead(null);
      else if (isAddLeadOpen) setIsAddLeadOpen(false);
      else if (isImportOpen) setIsImportOpen(false);
      else if (isSandboxOpen) setIsSandboxOpen(false);
      else if (selectedLeadId) setSelectedLeadId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [callLead, isAddLeadOpen, isImportOpen, isSandboxOpen, selectedLeadId]);

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>
        Loading workspace...
      </div>
    );
  }

  if (!currentUser && currentTab !== "privacy" && currentTab !== "data-deletion") {
    return <AuthScreen />;
  }

  const handleTriggerRoundRobin = async () => {
    try {
      const res = await fetch("/api/assignment/round-robin", { method: "POST" });
      const json = await res.json();
      if (json.success) {
        addToast({
          type: "success",
          title: "Round-Robin Executed",
          message: `Distributed ${json.assignedCount} leads evenly across active sales reps.`
        });
      }
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className={`app-container ${isSidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      {/* Mobile Drawer Backdrop */}
      {isMobileSidebarOpen && (
        <div 
          className="sidebar-backdrop" 
          onClick={() => setIsMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Responsive Sidebar */}
      <Sidebar 
        currentTab={currentTab} 
        setCurrentTab={(tab) => {
          setCurrentTab(tab);
          setIsMobileSidebarOpen(false);
        }}
        isCollapsed={isSidebarCollapsed}
        setIsCollapsed={setIsSidebarCollapsed}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <div className="main-content">
        <Header
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          onOpenAddModal={() => setIsAddLeadOpen(true)}
          onOpenImportModal={() => setIsImportOpen(true)}
          onOpenSandboxModal={() => setIsSandboxOpen(true)}
          onTriggerRoundRobin={handleTriggerRoundRobin}
          onToggleMobileSidebar={() => setIsMobileSidebarOpen(prev => !prev)}
        />

        <main className="content-body">
          {currentTab === "dashboard" && (
            <DashboardView
              onSelectLead={(id) => setSelectedLeadId(id)}
              onOpenCallModal={(lead) => setCallLead(lead)}
              onOpenAddLead={() => setIsAddLeadOpen(true)}
              onNavigateIntegrations={() => setCurrentTab("integrations")}
            />
          )}

          {currentTab === "leads" && (
            <LeadsView
              searchQuery={searchQuery}
              onSelectLead={(id) => setSelectedLeadId(id)}
              onOpenCallModal={(lead) => setCallLead(lead)}
              onOpenAddLead={() => setIsAddLeadOpen(true)}
            />
          )}

          {currentTab === "followups" && (
            <FollowUpsView
              onSelectLead={(id) => setSelectedLeadId(id)}
              onOpenCallModal={(lead) => setCallLead(lead)}
            />
          )}

          {currentTab === "assignment" && (
            <AssignmentEngineView
              onSelectLead={(id) => setSelectedLeadId(id)}
            />
          )}

          {currentTab === "teams" && (
            <TeamsView />
          )}

          {currentTab === "reports" && (
            <ReportsView />
          )}

          {currentTab === "integrations" && (
            <IntegrationsView />
          )}

          {currentTab === "activities" && (
            <ActivitiesAuditView
              onSelectLead={(id) => setSelectedLeadId(id)}
            />
          )}

          {currentTab === "privacy" && (
            <PrivacyPolicyView onBack={() => setCurrentTab("dashboard")} />
          )}

          {currentTab === "data-deletion" && (
            <DataDeletionView onBack={() => setCurrentTab("dashboard")} />
          )}
        </main>
      </div>

      {/* Lead Details Slide-over Drawer */}
      {selectedLeadId && (
        <LeadDetailDrawer
          leadId={selectedLeadId}
          onClose={() => setSelectedLeadId(null)}
          onOpenCallModal={(lead) => setCallLead(lead)}
        />
      )}

      {/* Click-to-Call Interactive Modal */}
      {callLead && (
        <CallModal
          lead={callLead}
          onClose={() => setCallLead(null)}
        />
      )}

      {/* Add Lead Form Modal */}
      {isAddLeadOpen && (
        <AddLeadModal
          onClose={() => setIsAddLeadOpen(false)}
        />
      )}

      {/* CSV / Excel Bulk Import Modal */}
      {isImportOpen && (
        <BulkImportModal
          onClose={() => setIsImportOpen(false)}
        />
      )}

      {/* Inbound Lead Webhook Sandbox Modal */}
      {isSandboxOpen && (
        <WebhookSandboxModal
          onClose={() => setIsSandboxOpen(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <SocketProvider>
        <MainApp />
      </SocketProvider>
    </AuthProvider>
  );
}
