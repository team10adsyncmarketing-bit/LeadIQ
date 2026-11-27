import { store } from "../store/index.js";
import { logActivity } from "./activityLogger.js";
import { broadcastEvent } from "./socketService.js";
import { autoAssignLead } from "./assignmentEngine.js";

/**
 * LeadFlow Omnichannel Lead Ingestion Service
 * Handles event logging, idempotency/dedup, normalization, auto-assignment, and real-time broadcasting.
 */
export async function processInboundLead({
  provider,
  deliveryId,
  externalLeadId,
  rawPayload,
  normalizedData,
  isTest = false
}) {
  // 1. Initial Ingestion Log Entry
  const logEntry = store.addIngestionLog({
    status: "Received",
    provider,
    deliveryId: deliveryId || `deliv_${Date.now()}`,
    externalLeadId,
    payloadSnippet: JSON.stringify(rawPayload || {}).slice(0, 300),
    isTest: Boolean(isTest || normalizedData.isTest)
  });

  try {
    // 2. Duplicate Detection & Idempotency Check
    if (externalLeadId) {
      const existing = store.findLeadByExternalId(provider, externalLeadId);
      if (existing) {
        logEntry.status = "Duplicate";
        logEntry.leadId = existing.id;
        logEntry.leadName = existing.name || existing.full_name;
        store.save();

        logActivity({
          leadId: existing.id,
          leadName: `${existing.name} (${existing.company})`,
          userId: "sys_dedup",
          userName: "Deduplication Engine",
          userRole: "System",
          actionType: "DEDUPLICATION_CHECK",
          title: `Duplicate Webhook Event Ignored (${provider})`,
          description: `Event with external ID ${externalLeadId} was already ingested. Duplicate skipped idempotently.`,
          badgeColor: "warning",
          metadata: { provider, externalLeadId, leadId: existing.id }
        });

        return {
          success: true,
          duplicate: true,
          message: "Lead already ingested. Duplicate skipped.",
          lead: existing
        };
      }
    }

    // 3. Contact Matching (Optional merge or link if existing email/phone matches)
    const existingContact = store.findLeadByContact(normalizedData.email, normalizedData.phone);
    if (existingContact && !normalizedData.forceCreateNew) {
      // Append an activity note to existing lead record rather than losing the touchpoint
      logActivity({
        leadId: existingContact.id,
        leadName: `${existingContact.name} (${existingContact.company})`,
        userId: "sys_omnichannel",
        userName: `${provider} Ingestor`,
        userRole: "Automated Ingestion",
        actionType: "LEAD_TOUCHPOINT",
        title: `Re-engagement via ${provider}`,
        description: `Customer submitted inquiry via ${normalizedData.source || provider}. Campaign: ${normalizedData.campaign_name || "N/A"}. Message: ${normalizedData.message || "None"}`,
        badgeColor: "accent",
        metadata: { provider, ...normalizedData }
      });

      // Update lastContactedAt
      store.updateLead(existingContact.id, {
        updatedAt: new Date().toISOString(),
        lastContactedAt: new Date().toISOString()
      });

      broadcastEvent("lead:updated", existingContact);

      logEntry.status = "Processed";
      logEntry.leadId = existingContact.id;
      logEntry.leadName = existingContact.name;
      store.save();

      return {
        success: true,
        reengaged: true,
        message: "Existing lead found. Re-engagement touchpoint logged.",
        lead: existingContact
      };
    }

    // 4. Determine Assignment via Assignment Engine Rules
    let assignedUserId = null;
    let assignedTeamId = null;
    let assignmentReason = "Unassigned queue";

    const settings = store.getSettings();
    if (settings.autoAssignNewLeads) {
      const rules = store.getAssignmentRules().filter(r => r.enabled);
      let ruleMatched = false;

      // Check configured priority rules
      for (const rule of rules.sort((a, b) => (a.priority || 99) - (b.priority || 99))) {
        const { field, operator, value } = rule.condition;
        let fieldValue = "";

        if (field === "source") fieldValue = normalizedData.source || "";
        else if (field === "campaign") fieldValue = normalizedData.campaign_name || normalizedData.sourceCampaign || "";
        else if (field === "city") fieldValue = normalizedData.city || "";
        else if (field === "value") fieldValue = Number(normalizedData.value) || 0;

        let isMatch = false;
        if (operator === "equals") isMatch = String(fieldValue).toLowerCase() === String(value).toLowerCase();
        else if (operator === "contains") isMatch = String(fieldValue).toLowerCase().includes(String(value).toLowerCase());
        else if (operator === "greater_than") isMatch = Number(fieldValue) > Number(value);

        if (isMatch) {
          ruleMatched = true;
          assignmentReason = `Matched Rule: "${rule.name}"`;
          if (rule.action.type === "assign_user") {
            const user = store.getUserById(rule.action.targetId);
            if (user && user.status === "active") {
              assignedUserId = user.id;
              assignedTeamId = user.team || null;
            }
          } else if (rule.action.type === "assign_team") {
            assignedTeamId = rule.action.targetId;
            // Pick a member in the team
            const team = store.getTeamById(rule.action.targetId);
            if (team && team.members && team.members.length > 0) {
              const activeMembers = team.members
                .map(mId => store.getUserById(mId))
                .filter(u => u && u.status === "active");
              if (activeMembers.length > 0) {
                assignedUserId = activeMembers[store.roundRobinIndex % activeMembers.length].id;
                store.roundRobinIndex++;
              }
            }
          } else if (rule.action.type === "round_robin_team") {
            assignedTeamId = rule.action.targetId;
            const team = store.getTeamById(rule.action.targetId);
            if (team && team.members && team.members.length > 0) {
              const activeMembers = team.members
                .map(mId => store.getUserById(mId))
                .filter(u => u && u.status === "active");
              if (activeMembers.length > 0) {
                assignedUserId = activeMembers[store.roundRobinIndex % activeMembers.length].id;
                store.roundRobinIndex++;
              }
            }
          }
          break; // Stop at highest priority matching rule
        }
      }

      // Fallback: If no rule matched, execute round-robin / capacity balancing
      if (!ruleMatched) {
        const reps = store.getSalesExecutives();
        if (reps.length > 0) {
          // Workload-balanced: Pick rep with lowest active deals
          const allLeads = store.getLeads();
          const repWorkloads = reps.map(rep => {
            const activeCount = allLeads.filter(
              l => l.assignedTo === rep.id && !["Closed Won", "Closed Lost"].includes(l.status)
            ).length;
            return { rep, activeCount };
          });
          repWorkloads.sort((a, b) => a.activeCount - b.activeCount);
          assignedUserId = repWorkloads[0].rep.id;
          assignmentReason = `Workload Balancing (Active deals: ${repWorkloads[0].activeCount})`;
        }
      }
    }

    // 5. Create Lead in Store with Unified Schema
    const leadPayload = {
      ...normalizedData,
      source: normalizedData.source || provider,
      source_platform: provider,
      external_lead_id: externalLeadId || "",
      assigned_employee_id: assignedUserId,
      assigned_team_id: assignedTeamId,
      assignedTo: assignedUserId,
      assignmentReason,
      isTest: Boolean(isTest || normalizedData.isTest)
    };

    const newLead = store.createLead(leadPayload);

    // 6. Log Ingestion Activity
    logActivity({
      leadId: newLead.id,
      leadName: `${newLead.name} (${newLead.company})`,
      userId: `sys_${provider}`,
      userName: `${provider} Inbound Channel`,
      userRole: "Automated Ingestion",
      actionType: "LEAD_CREATED",
      title: `⚡ Live Inbound Lead via ${newLead.source}`,
      description: `Campaign: ${newLead.sourceCampaign} | Contact: ${newLead.phone || newLead.email} | Status: ${newLead.status}`,
      badgeColor: "accent",
      metadata: { provider, externalLeadId, leadId: newLead.id }
    });

    if (assignedUserId) {
      const assignedRep = store.getUserById(assignedUserId);
      logActivity({
        leadId: newLead.id,
        leadName: `${newLead.name} (${newLead.company})`,
        userId: "sys_assignment_engine",
        userName: "Lead Assignment Engine",
        userRole: "System",
        actionType: "LEAD_ASSIGNED",
        title: `Auto-Assigned to ${assignedRep?.name || assignedUserId}`,
        description: assignmentReason,
        badgeColor: "success",
        metadata: { leadId: newLead.id, assignedTo: assignedUserId }
      });

      // Send rep notification
      broadcastEvent("notification:new", {
        userId: assignedUserId,
        title: `⚡ New Inbound Lead (${newLead.source})`,
        message: `${newLead.name} from ${newLead.company} has been assigned to you!`,
        leadId: newLead.id
      });
    }

    // 7. Update Ingestion Log
    logEntry.status = "Processed";
    logEntry.leadId = newLead.id;
    logEntry.leadName = newLead.name;
    store.save();

    // 8. Real-time Broadcast
    broadcastEvent("lead:created", newLead);

    return {
      success: true,
      lead: newLead
    };
  } catch (err) {
    console.error(`[LeadIngestion] Error processing ${provider} lead:`, err);
    logEntry.status = "Failed";
    logEntry.errorMessage = err.message;
    store.save();
    throw err;
  }
}
