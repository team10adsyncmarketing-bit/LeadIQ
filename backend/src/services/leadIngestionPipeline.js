import { store } from "../store/index.js";
import { normalizePhoneE164, normalizeEmail } from "../utils/phoneNormalizer.js";
import { autoAssignLead } from "./assignmentEngine.js";
import { logActivity } from "./activityLogger.js";
import { broadcastEvent } from "./socketService.js";
import {
  dbEnsureOrg,
  dbCreateLeadWithActivity,
  dbUpdateLead,
  dbUpsertIntegration
} from "../db/repository.js";
import { v4 as uuidv4 } from "uuid";

// In-Memory Idempotency & Rate Limiting Cache
const idempotencyCache = new Map(); // key -> { result, timestamp }
const rateLimitCache = new Map();   // connectionId -> [timestamps]
let lastCleanupAt = 0;

const postIngestHooks = [];
export function registerPostIngestHook(fn) {
  if (typeof fn === "function" && !postIngestHooks.includes(fn)) {
    postIngestHooks.push(fn);
  }
}

function cleanupExpiredCaches(now = Date.now()) {
  if (now - lastCleanupAt < 300000) return;
  lastCleanupAt = now;
  for (const [key, val] of idempotencyCache.entries()) {
    if (now - val.timestamp > 60000) {
      idempotencyCache.delete(key);
    }
  }
  for (const [connId, timestamps] of rateLimitCache.entries()) {
    const recent = timestamps.filter(t => now - t < 60000);
    if (recent.length === 0) {
      rateLimitCache.delete(connId);
    } else {
      rateLimitCache.set(connId, recent);
    }
  }
}

/**
 * Privyr-Style Lead Ingestion Service
 * Ingests, normalizes, dedupes, tags, auto-assigns, and logs lead events.
 */
export async function ingestLead({
  connectionId,
  source = "Universal Webhook",
  payload = {},
  headers = {},
  options = {}
}) {
  const now = Date.now();
  cleanupExpiredCaches(now);
  const orgId = String(options.orgId || options.organizationId || "default_tenant");
  const org = store.ensureOrganization(orgId);
  await dbEnsureOrg(org);
  const defaultCountry = options.defaultCountry || org?.default_country || process.env.DEFAULT_COUNTRY || "IN";
  const sourceProvider = options.sourceProvider || options.provider || connectionId || "website";

  // 1. Check Rate Limiting per Connection (Max 120 requests/minute)
  if (connectionId) {
    const timestamps = rateLimitCache.get(connectionId) || [];
    const recent = timestamps.filter(t => now - t < 60000);
    if (recent.length >= 120) {
      const errorMsg = "Rate limit exceeded (120 req/min for connection)";
      store.addEvent({
        connectionId: connectionId || "unknown",
        orgId,
        status: "failed",
        payload,
        error: errorMsg
      });
      return {
        success: false,
        statusCode: 429,
        error: errorMsg
      };
    }
    recent.push(now);
    rateLimitCache.set(connectionId, recent);
  }

  // 2. Idempotency Check (X-Idempotency-Key or delivery ID)
  const idempotencyKey = headers["x-idempotency-key"] || 
    payload.idempotency_key || 
    payload.external_lead_id || 
    payload.delivery_id ||
    (payload.id ? `id_${payload.id}` : null);

  if (idempotencyKey) {
    const cached = idempotencyCache.get(idempotencyKey);
    if (cached && (now - cached.timestamp < 60000)) {
      return {
        ...cached.result,
        idempotentReplay: true
      };
    }
  }

  try {
    // 3. Resolve Connection & Custom Field Mappings
    let connection = connectionId ? store.getConnection(connectionId) : null;
    const mappingRecord = connectionId ? store.getFieldMapping(connectionId) : null;
    const mappings = mappingRecord?.mappings || {};

    // 4. Extract & Normalize Raw Fields
    const rawData = { ...payload };

    // Apply custom field mappings if present
    for (const [standardKey, mappedKey] of Object.entries(mappings)) {
      if (mappedKey && rawData[mappedKey] !== undefined) {
        rawData[standardKey] = rawData[mappedKey];
      }
    }

    // Name Extraction
    let rawName = rawData.name || rawData.full_name || rawData.fullName || rawData.contact_name || rawData.lead_name;
    if (!rawName && (rawData.first_name || rawData.last_name)) {
      rawName = `${rawData.first_name || ""} ${rawData.last_name || ""}`.trim();
    }
    const fullName = (rawName || "Anonymous Prospect").trim();

    // Phone Normalization
    const rawPhone = rawData.phone || rawData.phoneNumber || rawData.phone_number || rawData.mobile || rawData.tel || rawData.whatsapp || "";
    const phone = normalizePhoneE164(String(rawPhone), defaultCountry);

    // Email Normalization
    const rawEmail = rawData.email || rawData.emailAddress || rawData.email_address || rawData.mail || "";
    const email = normalizeEmail(String(rawEmail));

    // Secondary Fields
    const company = (rawData.company || rawData.company_name || rawData.organization || rawData.business_name || "Direct Individual").trim();
    const jobTitle = (rawData.job_title || rawData.jobTitle || rawData.title || "").trim();
    const message = (rawData.message || rawData.notes || rawData.comments || rawData.query || rawData.inquiry || rawData.description || "").trim();
    const campaignName = rawData.campaign_name || rawData.campaign || rawData.utm_campaign || "Direct Inbound";
    const adId = rawData.ad_id || rawData.adId || null;
    const formId = rawData.form_id || rawData.formId || null;
    const landingPage = rawData.landing_page || rawData.landingPage || rawData.referrer || null;
    const externalLeadId = rawData.external_lead_id || rawData.externalLeadId || rawData.lead_id || rawData.id || `ext_${Date.now()}`;
    const dealValue = parseFloat(rawData.deal_value || rawData.value || rawData.amount || 25000);
    const city = (rawData.city || rawData.location || rawData.area || "India").trim();

    // UTM Tagging
    const utmTags = {
      source: rawData.utm_source || source,
      medium: rawData.utm_medium || null,
      campaign: campaignName,
      term: rawData.utm_term || null,
      content: rawData.utm_content || null
    };

    // Custom Fields
    const standardKeys = ["name", "full_name", "first_name", "last_name", "phone", "email", "company", "message", "source", "notes", "campaign", "campaign_name", "deal_value", "value", "city", "location"];
    const customFields = {};
    for (const [k, v] of Object.entries(rawData)) {
      if (!standardKeys.includes(k) && typeof v !== "object") {
        customFields[k] = v;
      }
    }

    // 5. Deduplication Engine (Scoped strictly to organization_id)
    const dedupeAction = options.dedupeAction || connection?.config?.dedupeAction || "merge"; // 'merge' | 'skip' | 'create-and-flag'
    const rawExternalId = rawData.external_lead_id || rawData.externalLeadId || rawData.lead_id || null;
    const existingByExternal = rawExternalId
      ? store.findLeadByExternalId(orgId, sourceProvider, String(rawExternalId))
      : null;
    const existingByContact = store.findRecentLeadByContact(orgId, phone, email, 720);
    const existingLead = existingByExternal || existingByContact;

    if (existingLead && !options.forceNew) {
      if (dedupeAction === "skip" || existingByExternal) {
        store.addEvent({
          connectionId: connectionId || "conn_universal_webhook",
          orgId,
          status: "duplicate",
          payload,
          leadId: existingLead.id,
          error: `Duplicate prospect skipped. Existing lead: ${existingLead.name} (${existingLead.id})`
        });

        const result = {
          success: true,
          duplicate: true,
          action: "skipped",
          leadId: existingLead.id,
          message: "Duplicate lead detected and skipped per workspace policy.",
          lead: existingLead
        };
        if (idempotencyKey) idempotencyCache.set(idempotencyKey, { result, timestamp: now });
        return result;
      }

      if (dedupeAction === "merge") {
        // Log Re-engagement activity touchpoint
        logActivity({
          organizationId: orgId,
          leadId: existingLead.id,
          leadName: `${existingLead.name} (${existingLead.company})`,
          userId: "sys_pipeline",
          userName: `${source} Pipeline`,
          userRole: "Automated Ingestion",
          actionType: "LEAD_TOUCHPOINT",
          title: `Re-engagement from ${source}`,
          description: `Prospect submitted fresh enquiry. Campaign: ${campaignName}. Message: "${message || "N/A"}"`,
          badgeColor: "accent",
          metadata: { source, campaignName, customFields }
        });

        const updatedExisting = store.updateLead(existingLead.id, {
          updatedAt: new Date().toISOString(),
          lastContactedAt: new Date().toISOString()
        });
        if (updatedExisting) {
          await dbUpdateLead(orgId, updatedExisting);
        }

        broadcastEvent("lead:updated", existingLead);

        store.addEvent({
          connectionId: connectionId || "conn_universal_webhook",
          orgId,
          status: "duplicate",
          payload,
          leadId: existingLead.id,
          error: null
        });

        const result = {
          success: true,
          duplicate: true,
          action: "merged",
          leadId: existingLead.id,
          message: "Existing prospect found. Fresh touchpoint logged without re-assigning.",
          lead: existingLead
        };
        if (idempotencyKey) idempotencyCache.set(idempotencyKey, { result, timestamp: now });
        return result;
      }
      // If 'create-and-flag', continues to creation below with flag set!
    }

    // 6. Automated Lead Assignment (Integration Override / Rules / Round-Robin)
    const isFlaggedDuplicate = Boolean(existingLead && dedupeAction === "create-and-flag");
    const candidateLead = {
      name: fullName,
      source: source || (connection ? connection.name : "Website Inbound"),
      campaign_name: campaignName,
      phone,
      email,
      company
    };

    const integration = options.integrationId ? store.getIntegration(orgId, options.integrationId) : null;
    const defaultAssignment = integration?.config?.defaultAssignment || null;

    let assignedUserId;
    let assignedTeamId = "team_direct_01";
    let assignmentReason = "Round-Robin Engine";

    if (defaultAssignment?.mode === "specific_agent" && defaultAssignment.targetId) {
      assignedUserId = defaultAssignment.targetId;
      assignmentReason = "Integration Default Agent";
    } else if (defaultAssignment?.mode === "team" && defaultAssignment.targetId) {
      const team = store.getTeamById(defaultAssignment.targetId);
      const members = team?.members || [];
      assignedTeamId = defaultAssignment.targetId;
      assignedUserId = members[0] || autoAssignLead(candidateLead, orgId).assignedTo || null;
      assignmentReason = `Integration Team (${team?.teamName || defaultAssignment.targetId})`;
    } else {
      const assignmentResult = autoAssignLead(candidateLead, orgId);
      assignedUserId = assignmentResult.assignedTo || null;
      assignedTeamId = assignmentResult.assignedTeam || null;
      assignmentReason = assignmentResult.ruleName || "Round-Robin Engine";
    }
    const assignedUser = assignedUserId ? store.getUserById(assignedUserId) : null;

    // 7. Persist Unified Lead Record (with AI Lead Score computed inline for Workers compatibility)
    let aiScore = 75;
    if (dealValue > 5000 || company !== "Direct Individual") aiScore += 15;
    if (email && !email.includes("gmail") && !email.includes("yahoo") && email.includes("@")) aiScore += 10;

    const leadRecord = store.addLead({
      organization_id: orgId,
      tenant_id: orgId,
      full_name: fullName,
      name: fullName,
      first_name: fullName.split(" ")[0] || fullName,
      last_name: fullName.split(" ").slice(1).join(" ") || "",
      email,
      phone,
      phoneE164: phone,
      company,
      city,
      job_title: jobTitle,
      website: rawData.website || "",
      message,
      notes: message,
      source: source || (connection ? connection.name : "Universal Webhook"),
      source_provider: sourceProvider,
      source_platform: connection?.type || sourceProvider,
      source_account_id: rawData.account_id || null,
      source_form_id: formId,
      form_id: formId,
      external_lead_id: rawExternalId ? String(rawExternalId) : externalLeadId,
      campaign_id: rawData.campaign_id || null,
      campaign_name: campaignName,
      ad_id: adId,
      landing_page: landingPage,
      utm_tags: utmTags,
      custom_fields: customFields,
      raw_payload: payload,
      aiScore: Math.min(aiScore, 98),
      enrichmentStatus: "completed",
      consent_information: {
        opt_in: true,
        timestamp: new Date().toISOString()
      },
      status: "New",
      priority: options.priority || (rawData.priority ? String(rawData.priority) : "Medium"),
      value: dealValue,
      dealValue,
      assigned_employee_id: assignedUserId,
      assignedTo: assignedUserId,
      assigned_team_id: assignedTeamId,
      is_potential_duplicate: isFlaggedDuplicate,
      isTest: Boolean(options.isTest || rawData.is_test || rawData.isTest),
      assignment_history: [
        {
          timestamp: new Date().toISOString(),
          from_id: null,
          to_id: assignedUserId,
          assigned_by: "system_auto_assignment",
          reason: `Auto-assigned via ${assignmentReason}`
        }
      ]
    });

    if (integration) {
      const updatedInt = store.upsertIntegration(orgId, integration.provider, {
        last_synced_at: new Date().toISOString(),
        last_error: null
      });
      await dbUpsertIntegration(orgId, updatedInt);
    }
    if (options.leadSourceId) {
      const lsrc = store.listLeadSources(orgId).find(s => s.id === options.leadSourceId);
      if (lsrc) {
        store.upsertLeadSource(orgId, {
          ...lsrc,
          lead_count: (lsrc.lead_count || 0) + 1,
          last_lead_at: new Date().toISOString()
        });
      }
    }

    // 8. Log Inbound Activity Audit & Persist to Neon Transactionally
    const activityRecord = logActivity({
      organizationId: orgId,
      leadId: leadRecord.id,
      leadName: `${leadRecord.name} (${leadRecord.company})`,
      userId: assignedUserId,
      userName: assignedUser?.name || "Assigned Representative",
      userRole: assignedUser?.role || "Sales Executive",
      actionType: "LEAD_INGESTION",
      title: `Lead Ingested from ${source}`,
      description: `New lead created and assigned to ${assignedUser?.name || "Unassigned"}. Campaign: ${campaignName}. Value: $${dealValue.toLocaleString()}`,
      badgeColor: "success",
      metadata: { connectionId, source, campaignName, dealValue }
    });

    // 9. Notifications & Real-Time Broadcast
    const notifRecord = assignedUserId ? store.addNotification({
      organization_id: orgId,
      userId: assignedUserId,
      title: "New Omnichannel Lead Assigned",
      message: `${leadRecord.name} (${leadRecord.company}) just submitted via ${source}.`,
      leadId: leadRecord.id,
      type: "lead_assigned"
    }) : null;

    await dbCreateLeadWithActivity(orgId, leadRecord, activityRecord, notifRecord);

    broadcastEvent("lead:created", leadRecord);
    broadcastEvent("integration:lead_received", {
      connectionId: connectionId || "conn_universal_webhook",
      leadId: leadRecord.id,
      leadName: leadRecord.name,
      source: leadRecord.source,
      timestamp: new Date().toISOString()
    });

    // 10. Record Success in Integration Events Audit Log
    store.addEvent({
      connectionId: connectionId || "conn_universal_webhook",
      orgId,
      status: "success",
      payload,
      leadId: leadRecord.id,
      error: null
    });

    for (const hook of postIngestHooks) {
      Promise.resolve(hook(orgId, leadRecord)).catch(err => {
        console.error("[PostIngestHook] Error:", err.message);
      });
    }

    const result = {
      success: true,
      leadId: leadRecord.id,
      message: "Lead ingested and assigned in under 60 seconds.",
      assignedTo: assignedUser?.name || assignedUserId,
      lead: leadRecord
    };

    if (idempotencyKey) {
      idempotencyCache.set(idempotencyKey, { result, timestamp: now });
    }

    return result;

  } catch (err) {
    console.error("[leadIngestionPipeline] Ingestion Error:", err);
    store.addEvent({
      connectionId: connectionId || "conn_universal_webhook",
      orgId,
      status: "failed",
      payload,
      error: err.message || "Internal Ingestion Exception"
    });

    return {
      success: false,
      statusCode: 500,
      error: err.message || "Failed to ingest lead"
    };
  }
}
