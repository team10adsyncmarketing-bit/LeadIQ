import express from "express";
import { v4 as uuidv4 } from "uuid";
import { store } from "../store/index.js";
import { requireAuth, requireOrgAdmin, rejectViewerWrites, isFieldAgentRole } from "../middleware/auth.js";
import { hashPassword } from "../utils/crypto.js";
import {
  validateBody,
  validateQuery,
  validateIdParams,
  escapeCsvCell,
  stripCrLf,
  createUserSchema,
  updateUserSchema,
  createTeamSchema,
  updateTeamSchema,
  createLeadSchema,
  updateLeadSchema,
  updateLeadStatusSchema,
  bulkImportSchema,
  assignLeadSchema,
  bulkAssignSchema,
  callLogSchema,
  noteSchema,
  followUpSchema,
  updateFollowUpSchema,
  leadsQuerySchema,
  dialSchema,
  notificationsReadAllSchema,
  assignmentRulesSchema,
  dateRangeQuerySchema,
  eventsQuerySchema
} from "../utils/validation.js";
import {
  dbCreateLeadWithActivity,
  dbBulkImportLeads,
  dbUpdateLead,
  dbUpdateLeadStatus,
  dbDeleteLead,
  dbLogCall,
  dbAddNote,
  dbAddFollowUp,
  dbUpdateFollowUp,
  dbAssignLeads,
  dbUpsertUser,
  dbDeleteUser,
  dbUpsertTeam,
  dbDeleteTeam,
  dbMarkNotificationRead
} from "../db/repository.js";
import { logActivity } from "../services/activityLogger.js";
import {
  assignLead,
  executeRoundRobin,
  autoAssignLead,
  bulkAssignLeads
} from "../services/assignmentEngine.js";
import { broadcastEvent } from "../services/socketService.js";
import { dialWithOrgExotel } from "../services/providerSyncService.js";

const router = express.Router();

// Protect every route in apiRouter with verified JWT auth
router.use(requireAuth);
router.use(rejectViewerWrites);

function scopedOrgLeads(req, orgId, filters = {}) {
  const next = { ...filters };
  if (isFieldAgentRole(req.auth.role)) next.assignedTo = req.auth.userId;
  return store.getLeadsForOrg(orgId, next);
}

// ============================================================================
// Module 2: User Management (Org-Scoped, Admin-Guarded Mutations)
// ============================================================================
router.get("/users", (req, res) => {
  const orgId = req.auth.organizationId;
  const users = store.getUsersForOrg(orgId);
  const allLeads = scopedOrgLeads(req, orgId);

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

router.get("/users/:id", validateIdParams(["id"]), (req, res) => {
  const orgId = req.auth.organizationId;
  const user = store.getUserById(req.params.id, orgId);
  if (!user) return res.status(404).json({ success: false, error: "User not found" });
  res.json({ success: true, data: store.sanitizeUser(user) });
});

router.post("/users", requireOrgAdmin, validateBody(createUserSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { name, email, password, phone, role, title, team } = req.validatedBody;

  if (store.getUserByEmail(email)) {
    return res.status(409).json({ success: false, error: "User with this email already exists" });
  }

  const passwordHash = await hashPassword(password || "LeadIQ@2026");
  const candidate = {
    id: `usr_${uuidv4().slice(0, 8)}`,
    organization_id: orgId,
    org_id: orgId,
    name,
    email: email.toLowerCase(),
    password_hash: passwordHash,
    phone: phone || "",
    role: role || "Sales Executive",
    title: title || "Sales Representative",
    team: team || "Sales Squad",
    status: "active",
    capacity: 25,
    metrics: { callsToday: 0, convertedMonth: 0, targetMonth: 15 }
  };

  await dbUpsertUser(orgId, candidate);
  const newUser = store.createUser(candidate);
  res.status(201).json({ success: true, data: newUser });
});

router.put("/users/:id", requireOrgAdmin, validateIdParams(["id"]), validateBody(updateUserSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const existing = store.getUserById(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: "User not found" });

  await dbUpsertUser(orgId, { ...existing, ...req.validatedBody });
  const updated = store.updateUser(req.params.id, req.validatedBody, orgId);
  res.json({ success: true, data: updated });
});

router.delete("/users/:id", requireOrgAdmin, validateIdParams(["id"]), async (req, res) => {
  const orgId = req.auth.organizationId;
  const existing = store.getUserById(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: "User not found" });

  await dbDeleteUser(orgId, req.params.id);
  const deleted = store.deleteUser(req.params.id, orgId);
  res.json({ success: true, data: deleted });
});

// ============================================================================
// Module 3: Team Management (Org-Scoped)
// ============================================================================
router.get("/teams", (req, res) => {
  const orgId = req.auth.organizationId;
  const teams = store.getTeamsForOrg(orgId);
  const users = store.getUsersForOrg(orgId);
  const leads = scopedOrgLeads(req, orgId);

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

router.post("/teams", requireOrgAdmin, validateBody(createTeamSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { teamName, teamLeader, members, region, targetRevenue } = req.validatedBody;

  const newTeamData = {
    id: `team_${uuidv4().slice(0, 8)}`,
    organization_id: orgId,
    org_id: orgId,
    teamName,
    teamLeader: teamLeader || null,
    members: members || [],
    region: region || "General",
    targetRevenue: Number(targetRevenue) || 200000,
    currentRevenue: 0
  };

  await dbUpsertTeam(orgId, newTeamData);
  const newTeam = store.createTeam(newTeamData);
  broadcastEvent("team:created", newTeam);
  res.status(201).json({ success: true, data: newTeam });
});

router.put("/teams/:id", requireOrgAdmin, validateIdParams(["id"]), validateBody(updateTeamSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const existing = store.getTeamById(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: "Team not found" });

  await dbUpsertTeam(orgId, { ...existing, ...req.validatedBody });
  const updated = store.updateTeam(req.params.id, req.validatedBody, orgId);
  broadcastEvent("team:updated", updated);
  res.json({ success: true, data: updated });
});

router.delete("/teams/:id", requireOrgAdmin, validateIdParams(["id"]), async (req, res) => {
  const orgId = req.auth.organizationId;
  const existing = store.getTeamById(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: "Team not found" });

  await dbDeleteTeam(orgId, req.params.id);
  const deleted = store.deleteTeam(req.params.id, orgId);
  res.json({ success: true, data: deleted });
});

// ============================================================================
// Module 4: Lead Management & Export (Strictly Org-Scoped + Transactional)
// ============================================================================
router.get("/leads", validateQuery(leadsQuerySchema), (req, res) => {
  const { status, priority, source, sourceProvider, campaignId, assignedTo, search, sortBy, sortDir, page, limit } = req.validatedQuery;
  const orgId = req.auth.organizationId;
  const all = scopedOrgLeads(req, orgId, {
    status,
    priority,
    source,
    sourceProvider,
    campaignId,
    assignedTo: isFieldAgentRole(req.auth.role) ? req.auth.userId : assignedTo,
    search: search ? String(search).trim() : "",
    sortBy,
    sortDir
  });

  const total = all.length;
  const parsedPage = Math.max(1, parseInt(page, 10) || 1);
  const parsedLimit = limit ? Math.min(Math.max(1, parseInt(limit, 10) || 50), 200) : null;
  const totalPages = parsedLimit ? Math.max(1, Math.ceil(total / parsedLimit)) : 1;
  const sliced = parsedLimit
    ? all.slice((parsedPage - 1) * parsedLimit, parsedPage * parsedLimit)
    : all;

  res.json({
    success: true,
    total,
    count: sliced.length,
    page: parsedPage,
    totalPages,
    data: sliced
  });
});

router.get("/leads/export", (req, res) => {
  const orgId = req.auth.organizationId;
  const leads = scopedOrgLeads(req, orgId);
  const users = store.getUsersForOrg(orgId);

  const headers = "ID,CustomerName,Company,Phone,Email,City,LeadSource,Priority,Status,DealValue,AssignedTo,CreatedAt\n";
  const rows = leads.map(l => {
    const rep = users.find(u => u.id === l.assignedTo);
    const repName = rep ? rep.name : "Unassigned";
    return [
      escapeCsvCell(stripCrLf(l.id)),
      escapeCsvCell(stripCrLf(l.customerName || l.name)),
      escapeCsvCell(stripCrLf(l.company)),
      escapeCsvCell(stripCrLf(l.phone)),
      escapeCsvCell(stripCrLf(l.email)),
      escapeCsvCell(stripCrLf(l.city || "N/A")),
      escapeCsvCell(stripCrLf(l.leadSource || l.source)),
      escapeCsvCell(stripCrLf(l.priority)),
      escapeCsvCell(stripCrLf(l.status)),
      escapeCsvCell(Number(l.value) || 0),
      escapeCsvCell(stripCrLf(repName)),
      escapeCsvCell(stripCrLf(l.createdAt))
    ].join(",");
  }).join("\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="leads_export.csv"');
  res.status(200).send(headers + rows);
});

router.get("/leads/:id", validateIdParams(["id"]), (req, res) => {
  const orgId = req.auth.organizationId;
  const lead = store.getLeadById(req.params.id);
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }
  if (isFieldAgentRole(req.auth.role) && lead.assignedTo && lead.assignedTo !== req.auth.userId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }

  const leadActivities = store.getActivitiesForOrg(orgId, 100).filter(a => a.leadId === lead.id);
  const assignee = lead.assignedTo ? store.getUserById(lead.assignedTo, orgId) : null;

  res.json({
    success: true,
    data: {
      ...lead,
      assignee: store.sanitizeUser(assignee),
      timeline: leadActivities
    }
  });
});

router.post("/leads", validateBody(createLeadSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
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
    notes,
    tags,
    autoAssign
  } = req.validatedBody;

  const leadName = name || customerName;
  const orgLeads = scopedOrgLeads(req, orgId);
  const existing = orgLeads.find(l =>
    (email && l.email?.toLowerCase() === email.toLowerCase()) ||
    (phone && l.phone?.replace(/\D/g, "") === phone.replace(/\D/g, ""))
  );

  if (existing) {
    return res.status(409).json({
      success: false,
      error: `Duplicate detected! Lead '${existing.customerName || existing.name}' already exists in your workspace.`,
      existingLead: existing
    });
  }

  const initialNotes = notes && String(notes).trim()
    ? [{
        id: `note_${uuidv4().slice(0, 8)}`,
        authorId: req.auth.userId,
        authorName: req.auth.userName,
        text: String(notes).trim(),
        timestamp: new Date().toISOString()
      }]
    : [];

  let lead = store.createLead({
    organization_id: orgId,
    org_id: orgId,
    tenant_id: orgId,
    name: leadName,
    company,
    email: email || "",
    phone,
    city: city || "Metropolitan Area",
    source: source || leadSource || "Manual Entry",
    source_provider: "manual",
    sourceCampaign,
    priority: priority || "Medium",
    value: value ?? 15000,
    notes: initialNotes,
    tags,
    assignedBy: req.auth.userId,
    createdBy: req.auth.userId
  });

  if (autoAssign) {
    lead = autoAssignLead(lead, { id: req.auth.userId, name: req.auth.userName, role: req.auth.rawRole });
  }

  const act = logActivity({
    organizationId: orgId,
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: req.auth.userId,
    userName: req.auth.userName,
    userRole: req.auth.rawRole,
    actionType: "LEAD_CREATED",
    title: `Lead Captured (${lead.source})`,
    description: `City: ${lead.city} | Contact: ${lead.phone} | Est. Value: $${(lead.value || 0).toLocaleString()}`,
    badgeColor: "accent",
    metadata: { source: lead.source, priority: lead.priority }
  });

  try {
    await dbCreateLeadWithActivity(orgId, lead, act);
  } catch (err) {
    store.deleteLead(lead.id);
    throw err;
  }

  broadcastEvent("lead:created", lead);
  res.status(201).json({ success: true, data: lead });
});

const ALLOWED_STATUS_TRANSITIONS = {
  "New": new Set(["New", "Assigned", "Connected", "Interested", "Not Interested", "Meeting Fixed", "Proposal Sent", "Payment Pending", "Closed Won", "Closed Lost"]),
  "Assigned": new Set(["Assigned", "Connected", "Interested", "Not Interested", "Meeting Fixed", "Proposal Sent", "Payment Pending", "Closed Won", "Closed Lost"]),
  "Connected": new Set(["Connected", "Interested", "Not Interested", "Meeting Fixed", "Proposal Sent", "Payment Pending", "Closed Won", "Closed Lost"]),
  "Interested": new Set(["Connected", "Interested", "Not Interested", "Meeting Fixed", "Proposal Sent", "Payment Pending", "Closed Won", "Closed Lost"]),
  "Not Interested": new Set(["Not Interested", "Connected", "Interested", "Closed Lost"]),
  "Meeting Fixed": new Set(["Meeting Fixed", "Connected", "Interested", "Not Interested", "Proposal Sent", "Payment Pending", "Closed Won", "Closed Lost"]),
  "Proposal Sent": new Set(["Proposal Sent", "Interested", "Not Interested", "Meeting Fixed", "Payment Pending", "Closed Won", "Closed Lost"]),
  "Payment Pending": new Set(["Payment Pending", "Proposal Sent", "Closed Won", "Closed Lost"]),
  "Closed Won": new Set(["Closed Won"]),
  "Closed Lost": new Set(["Closed Lost", "Connected", "Interested"])
};

async function handleLeadPartialUpdate(req, res) {
  const orgId = req.auth.organizationId;
  const existing = store.getLeadById(req.params.id);
  if (!existing || (existing.organization_id || existing.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }
  if (isFieldAgentRole(req.auth.role) && existing.assignedTo !== req.auth.userId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }

  const { version: expectedVersion, ...updates } = req.validatedBody;
  if (expectedVersion !== undefined && Number(expectedVersion) !== Number(existing.version || 1)) {
    return res.status(409).json({
      success: false,
      error: "Conflict: lead was modified by another session. Please refresh."
    });
  }
  if (updates.status && ALLOWED_STATUS_TRANSITIONS[existing.status] && !ALLOWED_STATUS_TRANSITIONS[existing.status].has(updates.status)) {
    return res.status(400).json({
      success: false,
      error: `Invalid status transition from '${existing.status}' to '${updates.status}'.`
    });
  }

  const nextVersion = Number(existing.version || 1) + 1;
  const candidate = {
    ...existing,
    ...updates,
    version: nextVersion,
    updatedBy: req.auth.userId,
    updatedAt: new Date().toISOString()
  };

  await dbUpdateLead(orgId, candidate, expectedVersion ?? null);
  const updated = store.updateLead(req.params.id, { ...updates, version: nextVersion, updatedBy: req.auth.userId });
  broadcastEvent("lead:updated", updated);
  return res.json({ success: true, data: updated });
}

router.put("/leads/:id", validateIdParams(["id"]), validateBody(updateLeadSchema), handleLeadPartialUpdate);
router.patch("/leads/:id", validateIdParams(["id"]), validateBody(updateLeadSchema), handleLeadPartialUpdate);

router.post("/leads/import", validateBody(bulkImportSchema), (req, res) => handleBulkImport(req, res));
router.post("/leads/bulk", validateBody(bulkImportSchema), (req, res) => handleBulkImport(req, res));

async function handleBulkImport(req, res) {
  const orgId = req.auth.organizationId;
  const { leads: rawLeads, autoAssignToTeam } = req.validatedBody;
  const orgLeads = scopedOrgLeads(req, orgId);

  const createdList = [];
  let skippedDuplicates = 0;

  for (const item of rawLeads) {
    const isDup = orgLeads.concat(createdList).some(l =>
      (item.email && l.email?.toLowerCase() === item.email.toLowerCase()) ||
      (item.phone && l.phone?.replace(/\D/g, "") && l.phone?.replace(/\D/g, "") === item.phone.replace(/\D/g, ""))
    );

    if (isDup) {
      skippedDuplicates++;
      continue;
    }

    let newLead = store.createLead({
      organization_id: orgId,
      org_id: orgId,
      tenant_id: orgId,
      name: item.name || item.customerName || "Unnamed Inbound",
      company: item.company || "Independent",
      email: item.email || "",
      phone: item.phone || "",
      city: item.city || "Direct",
      source: item.source || "Excel Upload",
      source_provider: "csv",
      sourceCampaign: item.sourceCampaign || "Bulk_CSV_Batch",
      priority: item.priority || "Medium",
      value: item.value || 7500,
      tags: ["CSV Import"],
      assignedBy: req.auth.userId
    });

    if (autoAssignToTeam) {
      newLead = autoAssignLead(newLead, { id: req.auth.userId, name: req.auth.userName, role: req.auth.rawRole });
    }
    createdList.push(newLead);
  }

  const bulkAct = createdList[0]
    ? logActivity({
        organizationId: orgId,
        leadId: createdList[0].id,
        leadName: `Batch Import (${createdList.length} Leads)`,
        userId: req.auth.userId,
        userName: req.auth.userName,
        userRole: req.auth.rawRole,
        actionType: "DOCUMENT_UPLOADED",
        title: `Bulk Lead Ingestion: ${createdList.length} imported`,
        description: `Processed batch upload. ${skippedDuplicates} duplicate records filtered out.`,
        badgeColor: "primary"
      })
    : null;

  try {
    if (createdList.length > 0) {
      await dbBulkImportLeads(orgId, createdList, bulkAct);
    }
  } catch (err) {
    for (const l of createdList) store.deleteLead(l.id);
    throw err;
  }

  broadcastEvent("leads:bulk_imported", { count: createdList.length });
  res.json({
    success: true,
    importedCount: createdList.length,
    skippedDuplicates,
    data: createdList
  });
}

router.patch("/leads/:id/status", validateIdParams(["id"]), validateBody(updateLeadStatusSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { status, version: expectedVersion } = req.validatedBody;
  const lead = store.getLeadById(req.params.id);
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }
  if (isFieldAgentRole(req.auth.role) && lead.assignedTo !== req.auth.userId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }
  if (expectedVersion !== undefined && Number(expectedVersion) !== Number(lead.version || 1)) {
    return res.status(409).json({ success: false, error: "Conflict: lead was modified concurrently." });
  }

  const oldStatus = lead.status;
  if (ALLOWED_STATUS_TRANSITIONS[oldStatus] && !ALLOWED_STATUS_TRANSITIONS[oldStatus].has(status)) {
    return res.status(400).json({
      success: false,
      error: `Invalid status transition from '${oldStatus}' to '${status}'.`
    });
  }

  const oldVersion = Number(lead.version || 1);
  lead.status = status;
  lead.version = oldVersion + 1;
  lead.updatedBy = req.auth.userId;
  lead.updatedAt = new Date().toISOString();

  let badgeColor = "primary";
  let title = `Status changed to ${status}`;
  if (status === "Closed Won") {
    badgeColor = "success";
    title = `Deal Won! ($${(lead.value || 0).toLocaleString()})`;
  } else if (status === "Closed Lost") {
    badgeColor = "danger";
    title = "Deal Marked Lost";
  } else if (status === "Proposal Sent") {
    badgeColor = "info";
    title = "Proposal Dispatched";
  } else if (status === "Meeting Fixed") {
    badgeColor = "info";
    title = "Client Demo/Meeting Booked";
  }

  const act = logActivity({
    organizationId: orgId,
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: req.auth.userId,
    userName: req.auth.userName,
    userRole: req.auth.rawRole,
    actionType: "STATUS_CHANGED",
    title,
    description: `Status updated from '${oldStatus}' to '${status}'.`,
    badgeColor,
    metadata: { oldStatus, newStatus: status, dealValue: lead.value }
  });

  try {
    await dbUpdateLeadStatus(orgId, lead, act, expectedVersion ?? null);
  } catch (err) {
    lead.status = oldStatus;
    lead.version = oldVersion;
    throw err;
  }

  store.save();
  broadcastEvent("lead:updated", lead);
  res.json({ success: true, data: lead });
});

router.delete("/leads/:id", validateIdParams(["id"]), async (req, res) => {
  const orgId = req.auth.organizationId;
  const lead = store.getLeadById(req.params.id);
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }
  if (isFieldAgentRole(req.auth.role) && lead.assignedTo !== req.auth.userId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }

  await dbDeleteLead(orgId, req.params.id, req.auth.userId);
  lead.deletedAt = new Date().toISOString();
  lead.deletedBy = req.auth.userId;
  store.save();
  broadcastEvent("lead:deleted", { id: req.params.id });
  res.json({ success: true, data: lead });
});

// ============================================================================
// Module 5: Assignment Engine & Aliases (Org-Scoped + Transactional)
// ============================================================================
router.post("/leads/:id/assign", validateIdParams(["id"]), validateBody(assignLeadSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { userId } = req.validatedBody;
  try {
    const updatedLead = assignLead(req.params.id, userId, { id: req.auth.userId, name: req.auth.userName, role: req.auth.rawRole }, orgId);
    const latestAct = store.getActivitiesForOrg(orgId, 1)[0] || null;
    await dbAssignLeads(orgId, [updatedLead], latestAct ? [latestAct] : []);
    res.json({ success: true, data: updatedLead });
  } catch (err) {
    const code = err.message.includes("Permission Denied") ? 403 : (err.message.includes("not found") ? 404 : 400);
    res.status(code).json({ success: false, error: err.message });
  }
});

router.post("/assignLead", validateBody(assignLeadSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { leadId, userId } = req.validatedBody;
  if (!leadId) return res.status(400).json({ success: false, error: "leadId is required" });
  try {
    const updatedLead = assignLead(leadId, userId, { id: req.auth.userId, name: req.auth.userName, role: req.auth.rawRole }, orgId);
    const latestAct = store.getActivitiesForOrg(orgId, 1)[0] || null;
    await dbAssignLeads(orgId, [updatedLead], latestAct ? [latestAct] : []);
    res.json({ success: true, data: updatedLead });
  } catch (err) {
    const code = err.message.includes("not found") ? 404 : 400;
    res.status(code).json({ success: false, error: err.message });
  }
});

router.post("/reassignLead", validateBody(assignLeadSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { leadId, userId } = req.validatedBody;
  if (!leadId) return res.status(400).json({ success: false, error: "leadId is required" });
  try {
    const updatedLead = assignLead(leadId, userId, { id: req.auth.userId, name: req.auth.userName, role: req.auth.rawRole }, orgId);
    const latestAct = store.getActivitiesForOrg(orgId, 1)[0] || null;
    await dbAssignLeads(orgId, [updatedLead], latestAct ? [latestAct] : []);
    res.json({ success: true, data: updatedLead });
  } catch (err) {
    const code = err.message.includes("not found") ? 404 : 400;
    res.status(code).json({ success: false, error: err.message });
  }
});

router.post("/bulkAssign", validateBody(bulkAssignSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { leadIds, targetUserId } = req.validatedBody;
  try {
    const updated = bulkAssignLeads(leadIds, targetUserId, { id: req.auth.userId, name: req.auth.userName, role: req.auth.rawRole, organizationId: orgId }, orgId);
    await dbAssignLeads(orgId, updated);
    res.json({ success: true, count: updated.length, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post("/assignment/bulk", validateBody(bulkAssignSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { leadIds, targetUserId } = req.validatedBody;
  try {
    const updated = bulkAssignLeads(leadIds, targetUserId, { id: req.auth.userId, name: req.auth.userName, role: req.auth.rawRole, organizationId: orgId }, orgId);
    await dbAssignLeads(orgId, updated);
    res.json({ success: true, count: updated.length, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post("/assignment/round-robin", async (req, res) => {
  const orgId = req.auth.organizationId;
  try {
    const result = executeRoundRobin(orgId);
    if (result.updatedLeads?.length) {
      await dbAssignLeads(orgId, result.updatedLeads);
    }
    res.json({ success: true, assignedCount: result.assignedCount, details: result.details });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get("/assignment/rules", (req, res) => {
  const orgId = req.auth.organizationId;
  const rules = store.getAssignmentRules().filter(r => !r.organization_id || r.organization_id === orgId);
  res.json({ success: true, data: rules });
});

router.post("/assignment/rules", requireOrgAdmin, validateBody(assignmentRulesSchema), (req, res) => {
  const orgId = req.auth.organizationId;
  const { rules } = req.validatedBody;
  const scopedRules = rules.map(r => ({ ...r, organization_id: orgId, org_id: orgId }));
  const saved = store.saveAssignmentRules(scopedRules);
  broadcastEvent("assignment_rules:updated", saved);
  res.json({ success: true, data: saved });
});

// ============================================================================
// Module 6: Activity Tracking, Dialing & Call Logs (Org-Scoped + Transactional)
// ============================================================================
router.get("/activities", validateQuery(eventsQuerySchema), (req, res) => {
  const orgId = req.auth.organizationId;
  const limit = Math.min(Number(req.validatedQuery.limit) || 100, 500);
  const list = store.getActivitiesForOrg(orgId, limit);
  res.json({ success: true, count: list.length, data: list });
});

router.get("/activities/:leadId", validateIdParams(["leadId"]), (req, res) => {
  const orgId = req.auth.organizationId;
  const lead = store.getLeadById(req.params.leadId);
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }
  const list = store.getActivitiesForOrg(orgId, 100).filter(a => a.leadId === req.params.leadId);
  res.json({ success: true, count: list.length, data: list });
});

router.post("/leads/:id/dial", validateIdParams(["id"]), validateBody(dialSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const lead = store.getLeadById(req.params.id);
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }
  const agent = req.validatedBody?.agentPhone || store.getUserById(req.auth.userId, orgId)?.phone || "";
  try {
    const result = await dialWithOrgExotel(orgId, { from: agent, to: lead.phone });
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.post("/leads/:id/call", validateIdParams(["id"]), validateBody(callLogSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { duration, outcome, notes, recordingUrl } = req.validatedBody;
  const lead = store.getLeadById(req.params.id);
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }

  lead.callsCount = (lead.callsCount || 0) + 1;
  lead.lastContactedAt = new Date().toISOString();
  if (["New", "Assigned"].includes(lead.status) && outcome === "Connected") {
    lead.status = "Connected";
  }
  lead.updatedAt = new Date().toISOString();

  let newNote = null;
  if (notes) {
    newNote = {
      id: `note_${uuidv4().slice(0, 8)}`,
      authorId: req.auth.userId,
      authorName: req.auth.userName,
      text: `Call Log ${outcome}. ${notes}`,
      timestamp: new Date().toISOString()
    };
    lead.notes.unshift(newNote);
  }

  const durationFormatted = `${Math.floor(duration / 60)}m ${duration % 60}s`;
  const act = logActivity({
    organizationId: orgId,
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: req.auth.userId,
    userName: req.auth.userName,
    userRole: req.auth.rawRole,
    actionType: "CALL_MADE",
    title: `Call: ${outcome} (${durationFormatted})`,
    description: notes ? `Notes: "${notes}"` : `Completed voice call to ${lead.phone}.`,
    badgeColor: outcome === "Connected" ? "success" : "warning",
    metadata: { duration, outcome, recordingUrl, phone: lead.phone }
  });

  await dbLogCall(orgId, lead, newNote, act);
  store.save();

  broadcastEvent("lead:updated", lead);
  broadcastEvent("call:logged", { leadId: lead.id, outcome, duration });
  res.json({ success: true, data: lead, callDetails: { duration, outcome, notes } });
});

router.post(["/leads/:id/note", "/leads/:id/notes"], validateIdParams(["id"]), validateBody(noteSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { text } = req.validatedBody;
  const lead = store.getLeadById(req.params.id);
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }

  const newNote = {
    id: `note_${uuidv4().slice(0, 8)}`,
    authorId: req.auth.userId,
    authorName: req.auth.userName,
    text,
    timestamp: new Date().toISOString()
  };

  lead.notes.unshift(newNote);
  lead.updatedAt = new Date().toISOString();

  const act = logActivity({
    organizationId: orgId,
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: req.auth.userId,
    userName: req.auth.userName,
    userRole: req.auth.rawRole,
    actionType: "NOTE_ADDED",
    title: `Note Added by ${req.auth.userName}`,
    description: text,
    badgeColor: "info"
  });

  await dbAddNote(orgId, lead, newNote, act);
  store.save();

  broadcastEvent("lead:updated", lead);
  res.status(201).json({ success: true, data: newNote, lead });
});

router.post(["/leads/:id/follow-up", "/leads/:id/followup"], validateIdParams(["id"]), validateBody(followUpSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const { scheduledDate, scheduledTime, type, notes } = req.validatedBody;
  const lead = store.getLeadById(req.params.id);
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, error: "Lead not found" });
  }

  const followUp = store.addFollowUp({
    organization_id: orgId,
    org_id: orgId,
    leadId: lead.id,
    leadName: lead.name,
    company: lead.company,
    userId: req.auth.userId,
    userName: req.auth.userName,
    scheduledDate,
    scheduledTime,
    type: type || "Callback",
    notes: notes || "Follow-up discussion"
  });

  const act = logActivity({
    organizationId: orgId,
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: req.auth.userId,
    userName: req.auth.userName,
    userRole: req.auth.rawRole,
    actionType: "FOLLOWUP_SCHEDULED",
    title: `Follow-up Scheduled: ${type || "Callback"}`,
    description: `Set for ${scheduledDate} at ${scheduledTime}. Memo: "${notes || ""}"`,
    badgeColor: "primary"
  });

  await dbAddFollowUp(orgId, followUp, act);
  broadcastEvent("followup:created", followUp);
  res.status(201).json({ success: true, data: followUp });
});

router.get("/follow-ups", (req, res) => {
  const orgId = req.auth.organizationId;
  const requestedUser = req.query.userId || null;
  const effectiveUser = req.auth.isAdmin ? requestedUser : req.auth.userId;
  const list = store.getFollowUpsForOrg(orgId, effectiveUser);
  res.json({ success: true, count: list.length, data: list });
});

router.patch("/follow-ups/:id", validateIdParams(["id"]), validateBody(updateFollowUpSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const existing = store.getFollowUpsForOrg(orgId, null).find(f => f.id === req.params.id);
  if (!existing) {
    return res.status(404).json({ success: false, error: "Follow-up not found" });
  }
  if (!req.auth.isAdmin && existing.userId && existing.userId !== req.auth.userId) {
    return res.status(404).json({ success: false, error: "Follow-up not found" });
  }
  Object.assign(existing, req.validatedBody, { updatedAt: new Date().toISOString() });
  await dbUpdateFollowUp(orgId, existing);
  store.save();
  broadcastEvent("followup:updated", existing);
  res.json({ success: true, data: existing });
});

// ============================================================================
// Module 8: Notification System (Org-Scoped)
// ============================================================================
router.get("/notifications", (req, res) => {
  const orgId = req.auth.organizationId;
  const list = store.getNotificationsForOrg(orgId, req.query.userId || null);
  res.json({ success: true, count: list.length, data: list });
});

router.patch("/notifications/:id/read", validateIdParams(["id"]), async (req, res) => {
  const orgId = req.auth.organizationId;
  const notif = store.markNotificationRead(req.params.id, orgId);
  if (!notif) return res.status(404).json({ success: false, error: "Notification not found" });
  await dbMarkNotificationRead(orgId, req.params.id);
  res.json({ success: true, data: notif });
});

router.post("/notifications/read-all", validateBody(notificationsReadAllSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  store.markAllNotificationsRead(req.validatedBody?.userId || null, orgId);
  await dbMarkNotificationRead(orgId, null);
  res.json({ success: true, message: "All notifications marked as read" });
});

// ============================================================================
// Module 9: Reports & Analytics (Strictly Org-Scoped + Date Range Checked)
// ============================================================================
function parseReportDateRange(req, res) {
  const parsed = dateRangeQuerySchema.safeParse(req.query || {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0] || {};
    res.status(400).json({
      success: false,
      field: issue.path?.join(".") || "dateRange",
      rule: issue.params?.rule || "date",
      error: issue.message || "Invalid date range query parameter"
    });
    return null;
  }
  const { from, to } = parsed.data;
  let fromMs = from ? Date.parse(from) : null;
  let toMs = to ? Date.parse(to) : null;
  if (fromMs !== null && toMs !== null && fromMs > toMs) {
    res.status(400).json({
      success: false,
      field: "from",
      rule: "date_order",
      error: "Invalid date range: 'from' cannot be after 'to'."
    });
    return null;
  }
  return { fromMs, toMs };
}

function filterByDateRange(items, range, dateKey = "createdAt") {
  if (!range || (range.fromMs === null && range.toMs === null)) return items;
  return items.filter(item => {
    const ts = Date.parse(item[dateKey] || item.timestamp || 0);
    if (Number.isNaN(ts)) return false;
    if (range.fromMs !== null && ts < range.fromMs) return false;
    if (range.toMs !== null && ts > range.toMs + 86399999) return false;
    return true;
  });
}

router.get("/reports/daily", (req, res) => {
  const range = parseReportDateRange(req, res);
  if (!range) return;
  const orgId = req.auth.organizationId;
  const leads = filterByDateRange(scopedOrgLeads(req, orgId), range, "createdAt");
  const activities = filterByDateRange(store.getActivitiesForOrg(orgId, 200), range, "timestamp");

  const callsToday = activities.filter(a => a.actionType === "CALL_MADE").length;
  const leadsCapturedToday = leads.filter(l => (Date.now() - new Date(l.createdAt).getTime()) < 86400000).length;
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
  const range = parseReportDateRange(req, res);
  if (!range) return;
  const orgId = req.auth.organizationId;
  const leads = filterByDateRange(scopedOrgLeads(req, orgId), range, "createdAt");
  const won = leads.filter(l => l.status === "Closed Won");
  const wonRevenue = won.reduce((acc, curr) => acc + (Number(curr.value) || 0), 0);
  const conversionRate = leads.length > 0 ? ((won.length / leads.length) * 100).toFixed(1) : "0";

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
  const range = parseReportDateRange(req, res);
  if (!range) return;
  const orgId = req.auth.organizationId;
  const leads = filterByDateRange(scopedOrgLeads(req, orgId), range, "createdAt");
  const totalPipeline = leads.reduce((acc, curr) => acc + (Number(curr.value) || 0), 0);
  const wonRevenue = leads.filter(l => l.status === "Closed Won").reduce((acc, curr) => acc + (Number(curr.value) || 0), 0);

  const sourceBreakdown = {};
  leads.forEach(l => {
    const src = l.source || l.leadSource || "Website";
    sourceBreakdown[src] = (sourceBreakdown[src] || 0) + 1;
  });

  res.json({
    success: true,
    data: {
      period: "Current Month (Q4)",
      totalPipeline,
      wonRevenue,
      targetQuota: 250000,
      quotaAttainment: `${Math.round((wonRevenue / 250000) * 100) || 0}%`,
      sourceBreakdown
    }
  });
});

router.get("/reports/employee", (req, res) => {
  const range = parseReportDateRange(req, res);
  if (!range) return;
  const orgId = req.auth.organizationId;
  const orgUsers = store.getUsersForOrg(orgId).filter(u => u.role === "Sales Executive");
  const scopedUsers = isFieldAgentRole(req.auth.role)
    ? orgUsers.filter(u => u.id === req.auth.userId)
    : orgUsers;
  const allLeads = filterByDateRange(scopedOrgLeads(req, orgId), range, "createdAt");
  const activities = filterByDateRange(store.getActivitiesForOrg(orgId, 500), range, "timestamp");

  const report = scopedUsers.map(user => {
    const repLeads = allLeads.filter(l => l.assignedTo === user.id);
    const wonLeads = repLeads.filter(l => l.status === "Closed Won");
    const repCalls = activities.filter(a => a.userId === user.id && a.actionType === "CALL_MADE").length;
    const revenue = wonLeads.reduce((acc, curr) => acc + (Number(curr.value) || 0), 0);

    return {
      userId: user.id,
      name: user.name,
      avatar: user.avatar,
      title: user.title,
      leadsAssigned: repLeads.length,
      callsMade: repCalls + (Number(user.metrics?.callsToday) || 0),
      dealsWon: wonLeads.length,
      revenueGenerated: revenue,
      conversionRate: repLeads.length > 0 ? `${((wonLeads.length / repLeads.length) * 100).toFixed(1)}%` : "0%"
    };
  });

  res.json({ success: true, data: report });
});

router.get("/dashboard/admin", (req, res) => handleAdminAnalytics(req, res));

router.get("/dashboard/teamleader", (req, res) => {
  const orgId = req.auth.organizationId;
  const teams = store.getTeamsForOrg(orgId);
  const leads = scopedOrgLeads(req, orgId);
  const users = store.getUsersForOrg(orgId);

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
  const orgId = req.auth.organizationId;
  const user = store.getUserById(req.auth.userId, orgId) || store.getSalesExecutives(orgId)[0];
  const leads = scopedOrgLeads(req, orgId, { assignedTo: user?.id });
  const followUps = store.getFollowUpsForOrg(orgId, user?.id);

  res.json({
    success: true,
    data: {
      user: store.sanitizeUser(user),
      assignedLeadsCount: leads.length,
      pendingFollowUps: followUps.filter(f => f.status === "Pending").length,
      wonRevenue: leads.filter(l => l.status === "Closed Won").reduce((acc, curr) => acc + (curr.value || 0), 0),
      leads
    }
  });
});

router.get("/analytics/dashboard", (req, res) => handleAdminAnalytics(req, res));

function handleAdminAnalytics(req, res) {
  const orgId = req.auth.organizationId;
  const allLeads = scopedOrgLeads(req, orgId);
  const allActivities = store.getActivitiesForOrg(orgId, 100);
  const users = store.getUsersForOrg(orgId);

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
    const src = l.source || l.leadSource || "Website";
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

// Inbound webhook simulator (scoped to authenticated org)
router.post("/webhook/lead", validateBody(createLeadSchema), async (req, res) => {
  const orgId = req.auth.organizationId;
  const {
    source = "Website",
    leadSource,
    name,
    customerName,
    email,
    phone,
    city = "Mumbai",
    company = "Inbound Prospect",
    sourceCampaign = "Webhook_Live_Intake",
    autoAssign = true
  } = req.validatedBody;

  const resolvedName = name || customerName;
  let lead = store.createLead({
    organization_id: orgId,
    org_id: orgId,
    tenant_id: orgId,
    name: resolvedName,
    company,
    email: email || "",
    phone,
    city,
    source: source || leadSource,
    source_provider: "website",
    sourceCampaign,
    priority: "High",
    value: 15000,
    tags: ["Inbound Webhook", source || leadSource]
  });

  if (autoAssign) {
    lead = autoAssignLead(lead);
  }

  const act = logActivity({
    organizationId: orgId,
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: req.auth.userId,
    userName: `${lead.source} Ingestor`,
    userRole: "Automated Webhook",
    actionType: "LEAD_CREATED",
    title: `Live Inbound Lead via ${lead.source}`,
    description: `City: ${city} | Campaign: ${sourceCampaign} | Contact: ${phone}`,
    badgeColor: "accent"
  });

  await dbCreateLeadWithActivity(orgId, lead, act);
  broadcastEvent("lead:created", lead);
  res.status(201).json({
    success: true,
    message: "Webhook processed and lead ingested successfully",
    data: lead
  });
});

// Admin-only org demo reset
router.post("/reset", requireOrgAdmin, (_req, res) => {
  store.reset();
  broadcastEvent("store:reset", {});
  res.json({ success: true, message: "Database reset to initial demo seeds" });
});

export default router;
