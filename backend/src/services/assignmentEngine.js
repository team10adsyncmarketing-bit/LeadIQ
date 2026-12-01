import { store } from "../store/index.js";
import { normalizeRole } from "../middleware/auth.js";
import { logActivity } from "./activityLogger.js";
import { broadcastEvent } from "./socketService.js";

/**
 * Assign a single lead to a specific user (or team) within the same organization.
 */
export function assignLead(leadId, targetId, actorUser = null, organizationId = null) {
  const lead = store.getLeadById(leadId);
  const orgId = String(organizationId || lead?.organization_id || lead?.org_id || "default_tenant");
  if (!lead || (lead.organization_id || lead.org_id || "default_tenant") !== orgId) {
    throw new Error("Lead not found");
  }

  const actorRole = normalizeRole(actorUser?.role);
  if ((actorRole === "sales_executive" || actorRole === "agent" || actorRole === "viewer") && lead.assignedTo && lead.assignedTo !== actorUser.id) {
    throw new Error("Permission Denied: Sales Executives cannot reassign leads owned by other team members.");
  }

  const isTeam = targetId.startsWith("team_") || Boolean(store.getTeamById(targetId, orgId));
  let targetUser = null;
  let targetTeam = null;

  if (isTeam) {
    targetTeam = store.getTeamById(targetId, orgId);
    if (!targetTeam) throw new Error("Target team not found in organization");
    if (targetTeam.members && targetTeam.members.length > 0) {
      const activeMembers = targetTeam.members
        .map(mId => store.getUserById(mId, orgId))
        .filter(u => u && u.status === "active");
      if (activeMembers.length > 0) {
        targetUser = activeMembers[store.roundRobinIndex % activeMembers.length];
        store.roundRobinIndex++;
      }
    }
  } else {
    targetUser = store.getUserById(targetId, orgId);
    if (!targetUser) throw new Error("Target user not found in organization");
    if (targetUser.status !== "active") throw new Error("Cannot assign lead to an inactive agent");
    if (targetUser.team) {
      targetTeam = store.getTeamsForOrg(orgId).find(t => t.id === targetUser.team || t.teamName === targetUser.team);
    }
  }

  const oldAssignee = lead.assignedTo ? store.getUserById(lead.assignedTo, orgId) : null;
  const assignedUserId = targetUser ? targetUser.id : null;
  const assignedTeamId = targetTeam ? targetTeam.id : lead.assigned_team_id || null;

  lead.assignedTo = assignedUserId;
  lead.assigned_employee_id = assignedUserId;
  lead.assigned_team_id = assignedTeamId;
  lead.assignedAt = new Date().toISOString();
  if (lead.status === "New" && assignedUserId) {
    lead.status = "Assigned";
  }
  lead.updatedAt = new Date().toISOString();

  if (!Array.isArray(lead.assignment_history)) lead.assignment_history = [];
  lead.assignment_history.unshift({
    assignedTo: assignedUserId,
    assignedToName: targetUser?.name || "Unassigned",
    assignedTeam: targetTeam?.teamName || null,
    assignedBy: actorUser?.name || "System",
    assignedById: actorUser?.id || "sys",
    timestamp: new Date().toISOString(),
    reason: oldAssignee
      ? `Reassigned from ${oldAssignee.name} to ${targetUser?.name || targetTeam?.teamName}`
      : `Assigned to ${targetUser?.name || targetTeam?.teamName}`
  });

  logActivity({
    organizationId: orgId,
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: actorUser?.id || "sys_engine",
    userName: actorUser?.name || "Assignment Engine",
    userRole: actorUser?.role || "System",
    actionType: "LEAD_ASSIGNED",
    title: `Assigned to ${targetUser ? targetUser.name : targetTeam.teamName}`,
    description: oldAssignee
      ? `Reassigned from ${oldAssignee.name} to ${targetUser ? targetUser.name : targetTeam.teamName}`
      : `Fresh assignment to ${targetUser ? targetUser.name : targetTeam.teamName}`,
    badgeColor: "info",
    metadata: { leadId, assignedTo: assignedUserId, assignedTeam: assignedTeamId }
  });

  store.save();
  broadcastEvent("lead:updated", lead);

  if (targetUser) {
    broadcastEvent("notification:new", {
      userId: targetUser.id,
      title: "New Lead Assigned!",
      message: `${lead.name} from ${lead.company} has been assigned to you.`,
      leadId: lead.id
    });
  }

  return lead;
}

/**
 * Round-Robin distribution across active sales executives in the organization.
 */
export function executeRoundRobin(organizationId = "default_tenant") {
  const orgId = String(organizationId || "default_tenant");
  const reps = store.getSalesExecutives(orgId);
  if (reps.length === 0) throw new Error("No active sales executives available in organization");

  const unassignedLeads = store.getLeadsForOrg(orgId, { assignedTo: "unassigned" });
  if (unassignedLeads.length === 0) return { assignedCount: 0, details: [], updatedLeads: [] };

  const results = [];
  const updatedLeads = [];
  let currentIndex = store.roundRobinIndex;

  for (const lead of unassignedLeads) {
    const assignedRep = reps[currentIndex % reps.length];
    currentIndex++;

    lead.assignedTo = assignedRep.id;
    lead.assigned_employee_id = assignedRep.id;
    lead.assignedAt = new Date().toISOString();
    lead.status = "Assigned";
    lead.updatedAt = new Date().toISOString();

    if (!Array.isArray(lead.assignment_history)) lead.assignment_history = [];
    lead.assignment_history.unshift({
      assignedTo: assignedRep.id,
      assignedToName: assignedRep.name,
      assignedBy: "Round-Robin Engine",
      timestamp: new Date().toISOString(),
      reason: "Batch Round-Robin distribution"
    });

    logActivity({
      organizationId: orgId,
      leadId: lead.id,
      leadName: `${lead.name} (${lead.company})`,
      userId: "sys_round_robin",
      userName: "Round-Robin Engine",
      userRole: "Automated System",
      actionType: "LEAD_ASSIGNED",
      title: `Round-Robin Assigned to ${assignedRep.name}`,
      description: `Automated distribution rule executed.`,
      badgeColor: "accent",
      metadata: { leadId: lead.id, assignedTo: assignedRep.id }
    });

    updatedLeads.push(lead);
    results.push({ leadId: lead.id, leadName: lead.name, assignedTo: assignedRep.name });
  }

  store.roundRobinIndex = currentIndex % reps.length;
  store.save();

  broadcastEvent("leads:bulk_assigned", { count: results.length });
  return { assignedCount: results.length, details: results, updatedLeads };
}

/**
 * Workload-balanced auto-assignment for single incoming lead within its organization.
 */
export function autoAssignLead(lead, actor = null) {
  const orgId = String(lead.organization_id || lead.org_id || "default_tenant");
  const reps = store.getSalesExecutives(orgId);
  if (reps.length === 0) return lead;

  const allLeads = store.getLeadsForOrg(orgId);
  const repWorkloads = reps.map(rep => {
    const activeCount = allLeads.filter(
      l => l.assignedTo === rep.id && !["Closed Won", "Closed Lost"].includes(l.status)
    ).length;
    return { rep, activeCount };
  });

  repWorkloads.sort((a, b) => a.activeCount - b.activeCount);
  const bestRep = repWorkloads[0].rep;

  lead.assignedTo = bestRep.id;
  lead.assigned_employee_id = bestRep.id;
  lead.assignedAt = new Date().toISOString();
  lead.status = "Assigned";
  lead.updatedAt = new Date().toISOString();

  if (!Array.isArray(lead.assignment_history)) lead.assignment_history = [];
  lead.assignment_history.unshift({
    assignedTo: bestRep.id,
    assignedToName: bestRep.name,
    assignedBy: actor?.name || "Workload-Balancing Auto Engine",
    timestamp: new Date().toISOString(),
    reason: `Workload-Balancing (active deals: ${repWorkloads[0].activeCount})`
  });

  logActivity({
    organizationId: orgId,
    leadId: lead.id,
    leadName: `${lead.name} (${lead.company})`,
    userId: actor?.id || "sys_auto",
    userName: actor?.name || "Workload-Balancing Auto Engine",
    userRole: actor?.role || "System",
    actionType: "LEAD_ASSIGNED",
    title: `Auto-Assigned to ${bestRep.name}`,
    description: `Optimal workload routing (Rep currently has ${repWorkloads[0].activeCount} active deals).`,
    badgeColor: "success",
    metadata: { leadId: lead.id, assignedTo: bestRep.id }
  });

  broadcastEvent("lead:updated", lead);
  broadcastEvent("notification:new", {
    userId: bestRep.id,
    title: "⚡ Instant Inbound Lead Assigned",
    message: `${lead.name} from ${lead.company} (${lead.source}) assigned to you!`,
    leadId: lead.id
  });

  return lead;
}

/**
 * Bulk assign specific array of lead IDs to a target user or team within organization.
 */
export function bulkAssignLeads(leadIds, targetId, actorUser, organizationId = null) {
  const orgId = String(organizationId || actorUser?.organizationId || "default_tenant");
  const isTeam = targetId.startsWith("team_") || Boolean(store.getTeamById(targetId, orgId));
  let targetUser = null;
  let targetTeam = null;

  if (isTeam) {
    targetTeam = store.getTeamById(targetId, orgId);
    if (!targetTeam) throw new Error("Target team not found in organization");
  } else {
    targetUser = store.getUserById(targetId, orgId);
    if (!targetUser) throw new Error("Target user not found in organization");
    if (targetUser.status !== "active") throw new Error("Cannot assign leads to an inactive agent");
  }

  const updatedLeads = [];
  for (const id of leadIds) {
    const lead = store.getLeadById(id);
    if (lead && (lead.organization_id || lead.org_id || "default_tenant") === orgId) {
      let finalAssigneeId = targetUser ? targetUser.id : null;
      let finalTeamId = targetTeam ? targetTeam.id : null;

      if (isTeam && targetTeam.members && targetTeam.members.length > 0) {
        const activeMembers = targetTeam.members
          .map(mId => store.getUserById(mId, orgId))
          .filter(u => u && u.status === "active");
        if (activeMembers.length > 0) {
          finalAssigneeId = activeMembers[store.roundRobinIndex % activeMembers.length].id;
          store.roundRobinIndex++;
        }
      }

      lead.assignedTo = finalAssigneeId;
      lead.assigned_employee_id = finalAssigneeId;
      lead.assigned_team_id = finalTeamId;
      lead.assignedAt = new Date().toISOString();
      if (lead.status === "New" && finalAssigneeId) lead.status = "Assigned";
      lead.updatedAt = new Date().toISOString();

      if (!Array.isArray(lead.assignment_history)) lead.assignment_history = [];
      lead.assignment_history.unshift({
        assignedTo: finalAssigneeId,
        assignedToName: targetUser?.name || targetTeam?.teamName || "Team Assignment",
        assignedTeam: targetTeam?.teamName || null,
        assignedBy: actorUser?.name || "Admin",
        timestamp: new Date().toISOString(),
        reason: `Bulk re-allocation by ${actorUser?.name || "Admin"}`
      });

      updatedLeads.push(lead);

      logActivity({
        organizationId: orgId,
        leadId: lead.id,
        leadName: `${lead.name} (${lead.company})`,
        userId: actorUser?.id || "usr_admin",
        userName: actorUser?.name || "Admin",
        userRole: actorUser?.role || "Admin",
        actionType: "LEAD_ASSIGNED",
        title: `Bulk Assigned to ${targetUser?.name || targetTeam?.teamName}`,
        description: `Batch re-allocation of leads.`,
        badgeColor: "info"
      });
    }
  }

  store.save();
  broadcastEvent("leads:bulk_assigned", { count: updatedLeads.length });
  return updatedLeads;
}
