import { store } from "../store/index.js";
import { logActivity } from "./activityLogger.js";
import { broadcastEvent } from "./socketService.js";

/**
 * Assign a single lead to a specific user (or team)
 */
export function assignLead(leadId, targetId, actorUser = null) {
  const lead = store.getLeadById(leadId);
  if (!lead) throw new Error("Lead not found");

  // RBAC Permission Check: Sales Executive cannot reassign leads belonging to others
  if (actorUser?.role === "Sales Executive" && lead.assignedTo && lead.assignedTo !== actorUser.id) {
    throw new Error("Permission Denied: Sales Executives cannot reassign leads owned by other team members.");
  }

  // Check if target is a team or a user
  const isTeam = targetId.startsWith("team_") || Boolean(store.getTeamById(targetId));
  let targetUser = null;
  let targetTeam = null;

  if (isTeam) {
    targetTeam = store.getTeamById(targetId);
    if (!targetTeam) throw new Error("Target team not found");
    // Pick an active member in team via round robin if members exist
    if (targetTeam.members && targetTeam.members.length > 0) {
      const activeMembers = targetTeam.members
        .map(mId => store.getUserById(mId))
        .filter(u => u && u.status === "active");
      if (activeMembers.length > 0) {
        targetUser = activeMembers[store.roundRobinIndex % activeMembers.length];
        store.roundRobinIndex++;
      }
    }
  } else {
    targetUser = store.getUserById(targetId);
    if (!targetUser) throw new Error("Target user not found");
    if (targetUser.team) {
      targetTeam = store.getTeams().find(t => t.id === targetUser.team || t.teamName === targetUser.team);
    }
  }

  const oldAssignee = lead.assignedTo ? store.getUserById(lead.assignedTo) : null;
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

  // Record in assignment history
  if (!Array.isArray(lead.assignment_history)) {
    lead.assignment_history = [];
  }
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

  // Log activity
  logActivity({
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

  // Broadcast lead updated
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
 * Round-Robin distribution across all active sales executives
 */
export function executeRoundRobin() {
  const reps = store.getSalesExecutives();
  if (reps.length === 0) throw new Error("No active sales executives available");

  const unassignedLeads = store.getLeads({ assignedTo: "unassigned" });
  if (unassignedLeads.length === 0) return { assignedCount: 0, details: [] };

  const results = [];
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

    results.push({ leadId: lead.id, leadName: lead.name, assignedTo: assignedRep.name });
  }

  store.roundRobinIndex = currentIndex % reps.length;
  store.save();

  broadcastEvent("leads:bulk_assigned", { count: results.length });
  return { assignedCount: results.length, details: results };
}

/**
 * Workload-balanced auto-assignment for single incoming lead
 */
export function autoAssignLead(lead, actor = null) {
  const reps = store.getSalesExecutives();
  if (reps.length === 0) return lead;

  // Calculate current workload of each rep (active leads not won/lost)
  const allLeads = store.getLeads();
  const repWorkloads = reps.map(rep => {
    const activeCount = allLeads.filter(
      l => l.assignedTo === rep.id && !["Closed Won", "Closed Lost"].includes(l.status)
    ).length;
    return { rep, activeCount };
  });

  // Sort by lowest workload first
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
 * Bulk assign specific array of lead IDs to a target user or team
 */
export function bulkAssignLeads(leadIds, targetId, actorUser) {
  const isTeam = targetId.startsWith("team_") || Boolean(store.getTeamById(targetId));
  let targetUser = null;
  let targetTeam = null;

  if (isTeam) {
    targetTeam = store.getTeamById(targetId);
    if (!targetTeam) throw new Error("Target team not found");
  } else {
    targetUser = store.getUserById(targetId);
    if (!targetUser) throw new Error("Target user not found");
  }

  const updatedLeads = [];
  for (const id of leadIds) {
    const lead = store.getLeadById(id);
    if (lead) {
      let finalAssigneeId = targetUser ? targetUser.id : null;
      let finalTeamId = targetTeam ? targetTeam.id : null;

      // If assigning to a team, distribute among team members
      if (isTeam && targetTeam.members && targetTeam.members.length > 0) {
        const activeMembers = targetTeam.members
          .map(mId => store.getUserById(mId))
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
