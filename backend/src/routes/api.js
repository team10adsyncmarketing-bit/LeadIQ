import express from "express";
import { store } from "../store/index.js";
import { logActivity } from "../services/activityLogger.js";
import {
  assignLead,
  executeRoundRobin,
  autoAssignLead,
  bulkAssignLeads
} from "../services/assignmentEngine.js";
import { broadcastEvent } from "../services/socketService.js";
import { dialWithOrgExotel } from "../services/providerSyncService.js";
import { v4 as uuidv4 } from "uuid";

const router = express.Router();

// ==========================================
// Module 1: Authentication & Authorization (LLD)
// ==========================================
router.post("/login", (req, res) => {
  const { email, password } = req.body;
  const user = store.getUsers().find(u => u.email.toLowerCase() === (email || "").toLowerCase());
  if (!user) {
    return res.status(401).json({ success: false, message: "Invalid credentials" });
  }

  const token = `jwt_token_${uuidv4()}`;
  const refreshToken = `jwt_refresh_${uuidv4()}`;

  logActivity({
    leadId: null,
    leadName: "System Auth",
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    actionType: "LOGIN_LOG",
    title: `User Logged In (${user.role})`,
    description: `${user.name} logged in from Web Client.`,
    badgeColor: "info"
  });

  res.json({
    success: true,
    message: "Login successful",
    token,
    refreshToken,
    user
  });
});

router.post("/logout", (req, res) => {
  res.json({ success: true, message: "Logged out successfully" });
});

router.post("/forgot-password", (req, res) => {
  const { email } = req.body;
  res.json({
    success: true,
    message: `Password reset OTP dispatched to ${email || "registered email"}.`
  });
});

router.post("/refresh-token", (req, res) => {
  res.json({
    success: true,
    token: `jwt_token_${uuidv4()}`
  });
});

// ==========================================
// Module 2: User Management (LLD)
// ==========================================
router.get("/users", (req, res) => {
  const users = store.getUsers();
  const allLeads = store.getLeads();

  // Enrich sales reps with dynamic real-time workload stats
  const enrichedUsers = users.map(user => {
    if (user.role === "Sales Executive") {
      const repLeads = allLeads.filter(l => l.assignedTo === user.id);
      const activeLeads = repLeads.filter(l => !["Closed Won", "Closed Lost"].includes(l.status));
      const closedWon = repLeads.filter(l => l.status === "Closed Won");
      const pipelineValue = repLeads.reduce((acc, curr) => acc + (curr.value || 0), 0);

      return {
        ...user,
        stats: {
          totalAssigned: repLeads.length,
          activeDeals: activeLeads.length,
          wonDeals: closedWon.length,
          pipelineValue
        }
      };
    }
    return user;
  });

  res.json({ success: true, data: enrichedUsers });
});

router.get("/users/:id", (req, res) => {
  const user = store.getUserById(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: "User not found" });
  res.json({ success: true, data: user });
});

router.post("/users", (req, res) => {
  const { name, email, phone, role, title, team } = req.body;
  if (!name || !email) {
    return res.status(400).json({ success: false, message: "Name and email are required" });
  }

  const newUser = store.createUser({
    name,
    email,
    phone: phone || "+1 (555) 000-0000",
    role: role || "Sales Executive",
    title: title || "Sales Representative",
    team: team || "North America Team Alpha"
  });

  res.status(201).json({ success: true, data: newUser });
});

router.put("/users/:id", (req, res) => {
  const updated = store.updateUser(req.params.id, req.body);
  if (!updated) return res.status(404).json({ success: false, message: "User not found" });
  res.json({ success: true, data: updated });
});

router.delete("/users/:id", (req, res) => {
  const deleted = store.deleteUser(req.params.id);
  if (!deleted) return res.status(404).json({ success: false, message: "User not found" });
  res.json({ success: true, data: deleted });
});

// ==========================================
// Module 3: Team Management (LLD)
// ==========================================
router.get("/teams", (req, res) => {
  const teams = store.getTeams();
  const users = store.getUsers();
  const leads = store.getLeads();

  const enrichedTeams = teams.map(team => {
    const leader = users.find(u => u.id === team.teamLeader);
    const memberUsers = users.filter(u => team.members?.includes(u.id));
    const teamDeals = leads.filter(l => team.members?.includes(l.assignedTo));
    const wonRevenue = teamDeals
      .filter(l => l.status === "Closed Won")
      .reduce((acc, curr) => acc + (curr.value || 0), 0);

    return {
      ...team,
      leader,
      memberUsers,
      totalMembers: memberUsers.length,
      currentRevenue: wonRevenue || team.currentRevenue || 0
    };
  });

  res.json({ success: true, data: enrichedTeams });
});

router.post("/teams", (req, res) => {
  const { teamName, teamLeader, members, region, targetRevenue } = req.body;
  if (!teamName) {
    return res.status(400).json({ success: false, message: "Team name is required" });
  }
  const newTeam = store.createTeam({
    teamName,
    teamLeader,
    members: members || [],
    region: region || "General",
    targetRevenue: Number(targetRevenue) || 200000
  });

  broadcastEvent("team:created", newTeam);
  res.status(201).json({ success: true, data: newTeam });
});

router.put("/teams/:id", (req, res) => {
  const updated = store.updateTeam(req.params.id, req.body);
  if (!updated) return res.status(404).json({ success: false, message: "Team not found" });
  broadcastEvent("team:updated", updated);
  res.json({ success: true, data: updated });
});

router.delete("/teams/:id", (req, res) => {
  const deleted = store.deleteTeam(req.params.id);
  if (!deleted) return res.status(404).json({ success: false, message: "Team not found" });
  res.json({ success: true, data: deleted });
});

// ==========================================
// Module 4: Lead Management & Export (LLD)
// ==========================================
router.get("/leads", (req, res) => {
  const { status, priority, source, sourceProvider, campaignId, assignedTo, search } = req.query;
  const orgId = req.auth?.organizationId || "default_tenant";
  const leads = store.getLeadsForOrg(orgId, {
    status,
    priority,
    source,
    sourceProvider,
    campaignId,
    assignedTo,
    search
  });
  res.json({ success: true, count: leads.length, data: leads });
});

// Export Leads to CSV (Specified in LLD Section 4)
router.get("/leads/export", (req, res) => {
  const orgId = req.auth?.organizationId || "default_tenant";
  const leads = store.getLeadsForOrg(orgId);
  const users = store.getUsers();

  const headers = "ID,CustomerName,Company,Phone,Email,City,LeadSource,Priority,Status,DealValue,AssignedTo,CreatedAt\n";
  const rows = leads.map(l => {
    const rep = users.find(u => u.id === l.assignedTo);
    const repName = rep ? rep.name.replace(/,/g, '') : "Unassigned";
    return `"${l.id}","${l.customerName || l.name}","${l.company}","${l.phone}","${l.email}","${l.city || 'N/A'}","${l.leadSource || l.source}","${l.priority}","${l.status}","${l.value || 0}","${repName}","${l.createdAt}"`;
  }).join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", 'attachment; filename="leads_export.csv"');
  res.status(200).send(headers + rows);
});

router.get("/leads/:id", (req, res) => {
  const orgId = req.auth?.organizationId || "default_tenant";
  const lead = store.getLeadById(req.params.id);
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, message: "Lead not found" });
  }

  const leadActivities = store.getActivities(100).filter(a => a.leadId === lead.id);
  const assignee = lead.assignedTo ? store.getUserById(lead.assignedTo) : null;

  res.json({
    success: true,
    data: {
      ...lead,
      assignee,
      timeline: leadActivities
    }
  });
});

router.post("/leads", (req, res) => {
  const { 
    name, 
    customerName, 
    company, 
    email, 
    phone, 
    city, 
    source, 
    leadSource, 
    sourceCampaign, 
    priority, 
    value, 
    tags, 
    autoAssign, 
    actorUser 
  } = req.body;

  const leadName = name || customerName;
  if (!leadName || !phone) {
    return res.status(400).json({ success: false, message: "Lead name and phone number are required" });
  }

  // Duplicate detection check by email or phone
  const existing = store.getLeads().find(l => 
    (email && l.email?.toLowerCase() === email.toLowerCase()) || 
    (l.phone?.replace(/\D/g, '') === phone.replace(/\D/g, ''))
  );

  if (existing) {
    return res.status(409).json({
      success: false,
      message: `Duplicate detected! Lead '${existing.customerName || existing.name}' already exists with this phone/email.`,
      existingLead: existing
    });
  }

  let lead = store.createLead({
    name: leadName,
    company,
    email,
    phone,
    city: city || "Metropolitan Area",
    source: source || leadSource || "Manual Entry",
    sourceCampaign,
    priority,
    value,
    tags,
    assignedBy: actorUser?.id || "usr_admin"
  });

  // Log creation activity
  logActivity({
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: actorUser?.id || "usr_admin",
    userName: actorUser?.name || "Admin Intake",
    userRole: actorUser?.role || "Admin",
    actionType: "LEAD_CREATED",
    title: `Lead Captured (${lead.source})`,
    description: `City: ${lead.city} | Contact: ${lead.phone} | Est. Value: $${(lead.value || 0).toLocaleString()}`,
    badgeColor: "accent",
    metadata: { source: lead.source, priority: lead.priority }
  });

  if (autoAssign) {
    lead = autoAssignLead(lead, actorUser);
  }

  broadcastEvent("lead:created", lead);
  res.status(201).json({ success: true, data: lead });
});

router.put("/leads/:id", (req, res) => {
  const updated = store.updateLead(req.params.id, req.body);
  if (!updated) return res.status(404).json({ success: false, message: "Lead not found" });
  broadcastEvent("lead:updated", updated);
  res.json({ success: true, data: updated });
});

// Import bulk leads alias
router.post("/leads/import", (req, res) => {
  // Same logic as /leads/bulk
  return handleBulkImport(req, res);
});

router.post("/leads/bulk", (req, res) => {
  return handleBulkImport(req, res);
});

function handleBulkImport(req, res) {
  const { leads: rawLeads, autoAssignToTeam, actorUser } = req.body;
  if (!Array.isArray(rawLeads) || rawLeads.length === 0) {
    return res.status(400).json({ success: false, message: "Leads array is required" });
  }

  const createdList = [];
  let skippedDuplicates = 0;

  for (const item of rawLeads) {
    const isDup = store.getLeads().some(l => 
      (item.email && l.email?.toLowerCase() === item.email.toLowerCase()) || 
      (item.phone && l.phone?.replace(/\D/g, '') === item.phone.replace(/\D/g, ''))
    );

    if (isDup) {
      skippedDuplicates++;
      continue;
    }

    let newLead = store.createLead({
      name: item.name || item.customerName || "Unnamed Inbound",
      company: item.company || "Independent",
      email: item.email || "",
      phone: item.phone || "+1 (555) 000-0000",
      city: item.city || "New York",
      source: item.source || item.leadSource || "Excel Upload",
      sourceCampaign: item.sourceCampaign || "Bulk_CSV_Batch",
      priority: item.priority || "Medium",
      value: item.value || 7500,
      tags: item.tags || ["CSV Import"],
      assignedBy: actorUser?.id || "usr_admin"
    });

    if (autoAssignToTeam) {
      newLead = autoAssignLead(newLead, actorUser);
    }

    createdList.push(newLead);
  }

  logActivity({
    leadId: createdList[0]?.id || "bulk",
    leadName: `Batch Import (${createdList.length} Leads)`,
    userId: actorUser?.id || "usr_admin",
    userName: actorUser?.name || "Data Import Admin",
    userRole: actorUser?.role || "Admin",
    actionType: "DOCUMENT_UPLOADED",
    title: `Bulk Lead Ingestion: ${createdList.length} imported`,
    description: `Processed batch upload. ${skippedDuplicates} duplicate records filtered out.`,
    badgeColor: "primary"
  });

  broadcastEvent("leads:bulk_imported", { count: createdList.length });
  res.json({
    success: true,
    importedCount: createdList.length,
    skippedDuplicates,
    data: createdList
  });
}

// Status update (With Proposal Sent support)
router.patch("/leads/:id/status", (req, res) => {
  const { status, actorUser } = req.body;
  const lead = store.getLeadById(req.params.id);
  if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

  const oldStatus = lead.status;
  lead.status = status;
  lead.updatedAt = new Date().toISOString();

  let badgeColor = "primary";
  let title = `Status changed to ${status}`;
  if (status === "Closed Won") {
    badgeColor = "success";
    title = `Deal Won! 🎉 ($${(lead.value || 0).toLocaleString()})`;
  } else if (status === "Closed Lost") {
    badgeColor = "danger";
    title = `Deal Marked Lost ⚠️`;
  } else if (status === "Proposal Sent") {
    badgeColor = "info";
    title = `Proposal Dispatched 📄`;
  } else if (status === "Meeting Fixed") {
    badgeColor = "info";
    title = `Client Demo/Meeting Booked 📅`;
  }

  logActivity({
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: actorUser?.id || "usr_rep_1",
    userName: actorUser?.name || "Sales Executive",
    userRole: actorUser?.role || "Sales Executive",
    actionType: "STATUS_CHANGED",
    title,
    description: `Status updated from '${oldStatus}' to '${status}'.`,
    badgeColor,
    metadata: { oldStatus, newStatus: status, dealValue: lead.value }
  });

  broadcastEvent("lead:updated", lead);
  res.json({ success: true, data: lead });
});

router.delete("/leads/:id", (req, res) => {
  const { actorUser } = req.body;
  const deleted = store.deleteLead(req.params.id);
  if (!deleted) return res.status(404).json({ success: false, message: "Lead not found" });

  logActivity({
    leadId: deleted.id,
    leadName: `${deleted.name} (${deleted.company})`,
    userId: actorUser?.id || "usr_admin",
    userName: actorUser?.name || "Admin",
    userRole: actorUser?.role || "Admin",
    actionType: "DOCUMENT_UPLOADED",
    title: `Lead Deleted`,
    description: `Lead '${deleted.name}' was removed from the database.`,
    badgeColor: "danger"
  });

  broadcastEvent("lead:deleted", { id: req.params.id });
  res.json({ success: true, data: deleted });
});

// ==========================================
// Module 5: Assignment Engine & Aliases (LLD)
// ==========================================
router.post("/leads/:id/assign", (req, res) => {
  const { userId, actorUser } = req.body;
  try {
    const updatedLead = assignLead(req.params.id, userId, actorUser);
    res.json({ success: true, data: updatedLead });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// LLD explicit endpoint: POST /assignLead
router.post("/assignLead", (req, res) => {
  const { leadId, userId, actorUser } = req.body;
  try {
    const updatedLead = assignLead(leadId, userId, actorUser);
    res.json({ success: true, data: updatedLead });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// LLD explicit endpoint: POST /reassignLead
router.post("/reassignLead", (req, res) => {
  const { leadId, userId, actorUser } = req.body;
  try {
    const updatedLead = assignLead(leadId, userId, actorUser);
    res.json({ success: true, data: updatedLead });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// LLD explicit endpoint: POST /bulkAssign
router.post("/bulkAssign", (req, res) => {
  const { leadIds, targetUserId, actorUser } = req.body;
  if (!Array.isArray(leadIds) || !targetUserId) {
    return res.status(400).json({ success: false, message: "leadIds array and targetUserId required" });
  }
  try {
    const updated = bulkAssignLeads(leadIds, targetUserId, actorUser);
    res.json({ success: true, count: updated.length, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post("/assignment/bulk", (req, res) => {
  const { leadIds, targetUserId, actorUser } = req.body;
  if (!Array.isArray(leadIds) || !targetUserId) {
    return res.status(400).json({ success: false, message: "leadIds array and targetUserId required" });
  }
  try {
    const updated = bulkAssignLeads(leadIds, targetUserId, actorUser);
    res.json({ success: true, count: updated.length, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post("/assignment/round-robin", (req, res) => {
  try {
    const result = executeRoundRobin();
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.get("/assignment/rules", (req, res) => {
  const rules = store.getAssignmentRules();
  res.json({ success: true, data: rules });
});

router.post("/assignment/rules", (req, res) => {
  const { rules } = req.body;
  if (!Array.isArray(rules)) {
    return res.status(400).json({ success: false, message: "rules array required" });
  }
  const saved = store.saveAssignmentRules(rules);
  broadcastEvent("assignment_rules:updated", saved);
  res.json({ success: true, data: saved });
});

// ==========================================
// Module 6: Activity Tracking & Logs (LLD)
// ==========================================
router.get("/activities", (req, res) => {
  const limit = parseInt(req.query.limit) || 100;
  const list = store.getActivities(limit);
  res.json({ success: true, count: list.length, data: list });
});

// LLD explicit endpoint: GET /activities/:leadId
router.get("/activities/:leadId", (req, res) => {
  const list = store.getActivities(100).filter(a => a.leadId === req.params.leadId);
  res.json({ success: true, count: list.length, data: list });
});

// Click-to-Dial via Per-Organization Exotel Integration (falls back cleanly if not connected)
router.post("/leads/:id/dial", async (req, res) => {
  const orgId = req.auth?.organizationId || "default_tenant";
  const lead = store.getLeadById(req.params.id);
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, message: "Lead not found" });
  }
  const agent = req.body?.agentPhone || store.getUserById(req.auth?.userId)?.phone || "";
  try {
    const result = await dialWithOrgExotel(orgId, { from: agent, to: lead.phone });
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// Call Management (Click-to-Call, Duration, Outcome)
router.post("/leads/:id/call", (req, res) => {
  const { duration, outcome, notes, recordingUrl, actorUser } = req.body;
  const lead = store.getLeadById(req.params.id);
  if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

  lead.callsCount = (lead.callsCount || 0) + 1;
  lead.lastContactedAt = new Date().toISOString();
  if (["New", "Assigned"].includes(lead.status) && outcome === "Connected") {
    lead.status = "Connected";
  }
  lead.updatedAt = new Date().toISOString();

  if (notes) {
    lead.notes.unshift({
      id: `note_${uuidv4().slice(0, 8)}`,
      authorId: actorUser?.id || "unknown",
      authorName: actorUser?.name || "Representative",
      text: `[Call Log - ${outcome}] ${notes}`,
      timestamp: new Date().toISOString()
    });
  }

  const durationFormatted = `${Math.floor((duration || 0) / 60)}m ${(duration || 0) % 60}s`;

  logActivity({
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: actorUser?.id || "usr_rep_1",
    userName: actorUser?.name || "Sales Rep",
    userRole: actorUser?.role || "Sales Executive",
    actionType: "CALL_MADE",
    title: `Call: ${outcome} (${durationFormatted})`,
    description: notes ? `Notes: "${notes}"` : `Completed voice call to ${lead.phone}.`,
    badgeColor: outcome === "Connected" ? "success" : "warning",
    metadata: { duration, outcome, recordingUrl, phone: lead.phone }
  });

  broadcastEvent("lead:updated", lead);
  broadcastEvent("call:logged", { leadId: lead.id, outcome, duration });

  res.json({ success: true, data: lead, callDetails: { duration, outcome, notes } });
});

router.post("/leads/:id/note", (req, res) => {
  const { text, actorUser } = req.body;
  const lead = store.getLeadById(req.params.id);
  if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

  const newNote = {
    id: `note_${uuidv4().slice(0, 8)}`,
    authorId: actorUser?.id || "unknown",
    authorName: actorUser?.name || "Sales Rep",
    text,
    timestamp: new Date().toISOString()
  };

  lead.notes.unshift(newNote);
  lead.updatedAt = new Date().toISOString();

  logActivity({
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: actorUser?.id || "usr_rep_1",
    userName: actorUser?.name || "Sales Rep",
    userRole: actorUser?.role || "Sales Executive",
    actionType: "NOTE_ADDED",
    title: `Note Added by ${actorUser?.name || 'Representative'}`,
    description: text,
    badgeColor: "info"
  });

  broadcastEvent("lead:updated", lead);
  res.json({ success: true, data: newNote, lead });
});

router.post("/leads/:id/follow-up", (req, res) => {
  const { scheduledDate, scheduledTime, type, notes, actorUser } = req.body;
  const lead = store.getLeadById(req.params.id);
  if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

  const followUp = store.addFollowUp({
    leadId: lead.id,
    leadName: lead.name,
    company: lead.company,
    userId: actorUser?.id || lead.assignedTo || "usr_rep_1",
    userName: actorUser?.name || "Assigned Executive",
    scheduledDate,
    scheduledTime,
    type: type || "Callback",
    notes: notes || "Follow-up discussion"
  });

  logActivity({
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: actorUser?.id || "usr_rep_1",
    userName: actorUser?.name || "Sales Rep",
    userRole: actorUser?.role || "Sales Executive",
    actionType: "FOLLOWUP_SCHEDULED",
    title: `Follow-up Scheduled: ${type}`,
    description: `Set for ${scheduledDate} at ${scheduledTime}. Memo: "${notes}"`,
    badgeColor: "primary"
  });

  broadcastEvent("followup:created", followUp);
  res.json({ success: true, data: followUp });
});

router.get("/follow-ups", (req, res) => {
  const { userId } = req.query;
  const list = store.getFollowUps(userId);
  res.json({ success: true, count: list.length, data: list });
});

// ==========================================
// Module 8: Notification System (LLD)
// ==========================================
router.get("/notifications", (req, res) => {
  const { userId } = req.query;
  const list = store.getNotifications(userId);
  res.json({ success: true, count: list.length, data: list });
});

router.patch("/notifications/:id/read", (req, res) => {
  const notif = store.markNotificationRead(req.params.id);
  res.json({ success: true, data: notif });
});

router.post("/notifications/read-all", (req, res) => {
  const { userId } = req.body;
  store.markAllNotificationsRead(userId);
  res.json({ success: true, message: "All notifications marked as read" });
});

// ==========================================
// Module 9: Reports & Analytics (LLD)
// ==========================================
router.get("/reports/daily", (req, res) => {
  const leads = store.getLeads();
  const activities = store.getActivities(200);

  const callsToday = activities.filter(a => a.actionType === "CALL_MADE").length;
  const leadsCapturedToday = leads.filter(l => {
    const diff = Date.now() - new Date(l.createdAt).getTime();
    return diff < 86400000;
  }).length;
  const dealsClosedToday = leads.filter(l => l.status === "Closed Won").length;

  res.json({
    success: true,
    data: {
      period: "Today",
      callsToday,
      leadsCapturedToday,
      dealsClosedToday,
      activitiesToday: activities.slice(0, 15)
    }
  });
});

router.get("/reports/weekly", (req, res) => {
  const leads = store.getLeads();
  const won = leads.filter(l => l.status === "Closed Won");
  const wonRevenue = won.reduce((acc, curr) => acc + (curr.value || 0), 0);
  const conversionRate = leads.length > 0 ? ((won.length / leads.length) * 100).toFixed(1) : 0;

  res.json({
    success: true,
    data: {
      period: "Last 7 Days",
      totalLeads: leads.length,
      dealsWon: won.length,
      wonRevenue,
      conversionRate: `${conversionRate}%`,
      avgResponseTime: "4.2 minutes"
    }
  });
});

router.get("/reports/monthly", (req, res) => {
  const leads = store.getLeads();
  const totalPipeline = leads.reduce((acc, curr) => acc + (curr.value || 0), 0);
  const wonRevenue = leads.filter(l => l.status === "Closed Won").reduce((acc, curr) => acc + (curr.value || 0), 0);

  const sourceBreakdown = {};
  leads.forEach(l => {
    sourceBreakdown[l.source || l.leadSource] = (sourceBreakdown[l.source || l.leadSource] || 0) + 1;
  });

  res.json({
    success: true,
    data: {
      period: "Current Month (Q4)",
      totalPipeline,
      wonRevenue,
      targetQuota: 250000,
      quotaAttainment: `${Math.round((wonRevenue / 250000) * 100)}%`,
      sourceBreakdown
    }
  });
});

router.get("/reports/employee", (req, res) => {
  const users = store.getUsers().filter(u => u.role === "Sales Executive");
  const allLeads = store.getLeads();
  const activities = store.getActivities(500);

  const report = users.map(user => {
    const repLeads = allLeads.filter(l => l.assignedTo === user.id);
    const wonLeads = repLeads.filter(l => l.status === "Closed Won");
    const repCalls = activities.filter(a => a.userId === user.id && a.actionType === "CALL_MADE").length;
    const revenue = wonLeads.reduce((acc, curr) => acc + (curr.value || 0), 0);

    return {
      userId: user.id,
      name: user.name,
      avatar: user.avatar,
      title: user.title,
      leadsAssigned: repLeads.length,
      callsMade: repCalls + (user.metrics?.callsToday || 0),
      dealsWon: wonLeads.length,
      revenueGenerated: revenue,
      conversionRate: repLeads.length > 0 ? `${((wonLeads.length / repLeads.length) * 100).toFixed(1)}%` : "0%"
    };
  });

  res.json({ success: true, data: report });
});

// ==========================================
// Dashboard Modules (LLD Section 4 Explicit Endpoints)
// ==========================================
router.get("/dashboard/admin", (req, res) => {
  return handleAdminAnalytics(req, res);
});

router.get("/dashboard/teamleader", (req, res) => {
  const teams = store.getTeams();
  const leads = store.getLeads();
  const users = store.getUsers();

  res.json({
    success: true,
    data: {
      teams,
      teamMembers: users.filter(u => u.role === "Sales Executive"),
      activeDeals: leads.filter(l => !["Closed Won", "Closed Lost"].includes(l.status)).length,
      wonDeals: leads.filter(l => l.status === "Closed Won").length
    }
  });
});

router.get("/dashboard/executive", (req, res) => {
  const { userId } = req.query;
  const user = store.getUserById(userId) || store.getSalesExecutives()[0];
  const leads = store.getLeads({ assignedTo: user?.id });
  const followUps = store.getFollowUps(user?.id);

  res.json({
    success: true,
    data: {
      user,
      assignedLeadsCount: leads.length,
      pendingFollowUps: followUps.filter(f => f.status === "Pending").length,
      wonRevenue: leads.filter(l => l.status === "Closed Won").reduce((acc, curr) => acc + (curr.value || 0), 0),
      leads
    }
  });
});

router.get("/analytics/dashboard", (req, res) => {
  return handleAdminAnalytics(req, res);
});

function handleAdminAnalytics(req, res) {
  const allLeads = store.getLeads();
  const allActivities = store.getActivities(100);
  const users = store.getUsers();

  const totalLeads = allLeads.length;
  const newLeads = allLeads.filter(l => l.status === "New").length;
  const assignedLeads = allLeads.filter(l => l.assignedTo && !["Closed Won", "Closed Lost"].includes(l.status)).length;
  const convertedLeads = allLeads.filter(l => l.status === "Closed Won").length;
  const lostLeads = allLeads.filter(l => l.status === "Closed Lost").length;

  const totalPipelineValue = allLeads.reduce((acc, curr) => acc + (curr.value || 0), 0);
  const wonRevenue = allLeads
    .filter(l => l.status === "Closed Won")
    .reduce((acc, curr) => acc + (curr.value || 0), 0);

  const conversionRate = totalLeads > 0 ? ((convertedLeads / totalLeads) * 100).toFixed(1) : 0;

  const sourceBreakdown = {};
  allLeads.forEach(l => {
    const src = l.source || l.leadSource;
    sourceBreakdown[src] = (sourceBreakdown[src] || 0) + 1;
  });

  const statusBreakdown = {};
  allLeads.forEach(l => {
    statusBreakdown[l.status] = (statusBreakdown[l.status] || 0) + 1;
  });

  const reps = users.filter(u => u.role === "Sales Executive");
  const leaderboard = reps.map(rep => {
    const repLeads = allLeads.filter(l => l.assignedTo === rep.id);
    const callsCount = repLeads.reduce((acc, curr) => acc + (curr.callsCount || 0), 0);
    const wonCount = repLeads.filter(l => l.status === "Closed Won").length;
    const repRevenue = repLeads
      .filter(l => l.status === "Closed Won")
      .reduce((acc, curr) => acc + (curr.value || 0), 0);

    return {
      id: rep.id,
      name: rep.name,
      avatar: rep.avatar,
      title: rep.title,
      callsMade: callsCount + (rep.metrics?.callsToday || 0),
      dealsWon: wonCount,
      revenueGenerated: repRevenue,
      activeLeads: repLeads.filter(l => !["Closed Won", "Closed Lost"].includes(l.status)).length
    };
  }).sort((a, b) => b.revenueGenerated - a.revenueGenerated);

  res.json({
    success: true,
    data: {
      metrics: {
        totalLeads,
        newLeads,
        assignedLeads,
        convertedLeads,
        lostLeads,
        totalPipelineValue,
        wonRevenue,
        conversionRate
      },
      sourceBreakdown,
      statusBreakdown,
      leaderboard,
      recentActivities: allActivities.slice(0, 10)
    }
  });
}

// Inbound webhook simulation
router.post("/webhook/lead", (req, res) => {
  const {
    source = "Website",
    leadSource,
    name,
    customerName,
    email,
    phone,
    city = "San Francisco",
    company = "Inbound Prospect",
    sourceCampaign = "Webhook_Live_Intake",
    autoAssign = true
  } = req.body;

  const resolvedName = name || customerName;
  if (!resolvedName || !phone) {
    return res.status(400).json({ success: false, message: "Webhook requires at least name and phone" });
  }

  let lead = store.createLead({
    name: resolvedName,
    company,
    email,
    phone,
    city,
    source: source || leadSource,
    sourceCampaign,
    priority: "High",
    value: Math.floor(Math.random() * 30000) + 10000,
    tags: ["Inbound Webhook", source || leadSource]
  });

  logActivity({
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: "sys_webhook",
    userName: `${lead.source} Ingestor`,
    userRole: "Automated Webhook",
    actionType: "LEAD_CREATED",
    title: `⚡ Live Inbound Lead via ${lead.source}`,
    description: `City: ${city} | Campaign: ${sourceCampaign} | Contact: ${phone}`,
    badgeColor: "accent"
  });

  if (autoAssign) {
    lead = autoAssignLead(lead);
  }

  broadcastEvent("lead:created", lead);
  res.status(201).json({
    success: true,
    message: "Webhook processed and lead ingested successfully",
    data: lead
  });
});

// Reset demo store
router.post("/reset", (req, res) => {
  store.reset();
  broadcastEvent("store:reset", {});
  res.json({ success: true, message: "Database reset to initial demo seeds" });
});

export default router;
