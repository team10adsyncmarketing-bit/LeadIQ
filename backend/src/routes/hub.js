import express from "express";
import { store } from "../store/index.js";
import { ingestLead } from "../services/leadIngestionPipeline.js";
import { requireAuth, requireOrgAdmin, isAdminRole } from "../middleware/auth.js";
import { dbDeleteLead } from "../db/repository.js";
import {
  publicLeadSchema,
  eventsQuerySchema,
  validateQuery,
  validateIdParams,
  validateCsvFilePayload,
  validateCsvRowsStrict
} from "../utils/validation.js";

const router = express.Router();
router.use(requireAuth);

// Track CSV batch imports scoped by orgId for undo capability
const csvImportBatches = new Map(); // batchId -> { orgId, leadIds }

function maskConnection(conn, role, appPublicUrl) {
  const includeSecret = isAdminRole(role);
  const { secret, ...rest } = conn;
  return {
    ...rest,
    has_secret: Boolean(secret),
    webhook_url: includeSecret
      ? `${appPublicUrl}/api/webhooks/leads/${conn.id}${secret ? `?token=${secret}` : ""}`
      : `${appPublicUrl}/api/webhooks/leads/${conn.id}`,
    curl_example: includeSecret
      ? `curl -X POST "${appPublicUrl}/api/webhooks/leads/${conn.id}${secret ? `?token=${secret}` : ""}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name": "Sarah Connor", "phone": "+1555019283", "email": "sarah@cyberdyne.com", "message": "Demo request"}'`
      : undefined
  };
}

// ==============================================================================
// 1. GET ALL INTEGRATION CONNECTIONS
// ==============================================================================
router.get("/connections", (req, res) => {
  const { category } = req.query;
  const orgId = req.auth.organizationId;
  const connections = store.getConnections(category).filter(
    c => !c.org_id || c.org_id === orgId || c.org_id === "default_tenant"
  );
  const host = req.get("host") || "localhost:5000";
  const protocol = req.protocol || "http";
  const appPublicUrl = process.env.APP_PUBLIC_URL || `${protocol}://${host}`;

  const mapped = connections.map(c => maskConnection(c, req.auth.role, appPublicUrl));

  res.json({
    success: true,
    connections: mapped
  });
});

// ==============================================================================
// 1B. GET CONNECTED OAUTH SOCIAL ACCOUNTS (/settings/integrations/social)
// ==============================================================================
router.get("/social/connections", (req, res) => {
  const connections = store.getSocialConnections(req.auth.organizationId);
  res.json({
    success: true,
    connections
  });
});

router.post("/social/connections/:id/toggle-pause", requireOrgAdmin, validateIdParams(["id"]), (req, res) => {
  const { id } = req.params;
  const conn = store.getSocialConnection(id);
  if (!conn || conn.org_id !== req.auth.organizationId) {
    return res.status(404).json({ success: false, error: "Connection not found" });
  }

  const nextStatus = conn.status === "paused" ? "connected" : "paused";
  store.updateSocialConnectionStatus(id, nextStatus);

  res.json({
    success: true,
    status: nextStatus,
    message: `Account is now ${nextStatus}.`
  });
});

// ==============================================================================
// 2. GET SINGLE CONNECTION DETAILS & FIELD MAPPING
// ==============================================================================
router.get("/connections/:id", validateIdParams(["id"]), (req, res) => {
  const { id } = req.params;
  const orgId = req.auth.organizationId;
  const connection = store.getConnection(id, orgId);
  if (!connection) {
    return res.status(404).json({ success: false, error: "Connection not found" });
  }

  const mapping = store.getFieldMapping(id);
  const host = req.get("host") || "localhost:5000";
  const protocol = req.protocol || "http";
  const appPublicUrl = process.env.APP_PUBLIC_URL || `${protocol}://${host}`;

  res.json({
    success: true,
    connection: {
      ...maskConnection(connection, req.auth.role, appPublicUrl),
      field_mappings: mapping?.mappings || {}
    }
  });
});

// ==============================================================================
// 3. UPDATE FIELD MAPPINGS FOR CONNECTION
// ==============================================================================
router.post("/connections/:id/mapping", requireOrgAdmin, validateIdParams(["id"]), (req, res) => {
  const { id } = req.params;
  const orgId = req.auth.organizationId;
  const connection = store.getConnection(id, orgId);
  if (!connection) {
    return res.status(404).json({ success: false, error: "Connection not found" });
  }
  const { mappings } = req.body || {};

  const saved = store.saveFieldMapping(id, mappings);
  res.json({
    success: true,
    message: "Field mappings updated successfully.",
    field_mappings: saved.mappings
  });
});

// ==============================================================================
// 4. TRIGGER TEST LEAD FOR 60-SECOND WIZARD
// ==============================================================================
router.post("/connections/:id/test", validateIdParams(["id"]), async (req, res) => {
  const { id } = req.params;
  const orgId = req.auth.organizationId;
  const connection = store.getConnection(id, orgId);
  if (!connection) {
    return res.status(404).json({ success: false, error: "Connection not found" });
  }

  let customPayload;
  if (req.body?.payload) {
    const parsed = publicLeadSchema.safeParse(req.body.payload);
    if (!parsed.success) {
      const issue = parsed.error.issues[0] || {};
      return res.status(400).json({
        success: false,
        field: issue.path?.join(".") || "payload",
        rule: issue.params?.rule || issue.code || "validation",
        error: issue.message || "Invalid test payload"
      });
    }
    customPayload = parsed.data;
  } else {
    customPayload = {
      name: "Aarav Sharma",
      phone: "+919876543210",
      email: "aarav.sharma@enterprise.in",
      company: "Apex Solutions India",
      city: "Mumbai",
      message: "Interested in the enterprise product demonstration.",
      source: connection.name
    };
  }

  const result = await ingestLead({
    connectionId: connection.id,
    source: connection.name,
    payload: customPayload,
    options: {
      orgId,
      isTest: true,
      dedupeAction: "merge"
    }
  });

  res.json(result);
});

// ==============================================================================
// 5. DISCONNECT CONNECTION
// ==============================================================================
router.post("/connections/:id/disconnect", requireOrgAdmin, validateIdParams(["id"]), (req, res) => {
  const { id } = req.params;
  const orgId = req.auth.organizationId;
  const existing = store.getConnection(id, orgId);
  if (!existing) {
    return res.status(404).json({ success: false, error: "Connection not found" });
  }
  const updated = store.updateConnection(id, {
    status: "not_connected"
  });
  res.json({ success: true, message: "Connection disconnected.", connection: updated });
});

// ==============================================================================
// 6. GET RECENT INBOUND EVENTS (AUDIT LOG - LAST 100)
// ==============================================================================
router.get("/events", validateQuery(eventsQuerySchema), (req, res) => {
  const { connection_id, limit } = req.validatedQuery;
  const orgId = req.auth.organizationId;
  const events = store.getEvents(connection_id || null, limit || 500)
    .filter(e => (e.org_id || e.organization_id || "default_tenant") === orgId)
    .slice(0, limit || 100);
  res.json({
    success: true,
    count: events.length,
    events
  });
});

// ==============================================================================
// 7. RETRY INBOUND EVENT (ONE-CLICK RETRY ACTION)
// ==============================================================================
router.post("/events/:id/retry", requireOrgAdmin, validateIdParams(["id"]), async (req, res) => {
  const { id } = req.params;
  const orgId = req.auth.organizationId;
  const event = store.getEvent(id);
  if (!event || (event.org_id || event.organization_id || "default_tenant") !== orgId) {
    return res.status(404).json({ success: false, error: "Event not found" });
  }

  const result = await ingestLead({
    connectionId: event.connection_id,
    source: "Retry Dispatcher",
    payload: event.payload || {},
    options: {
      orgId,
      isTest: true,
      dedupeAction: "merge"
    }
  });

  res.json({
    success: true,
    message: "Event retry executed.",
    result
  });
});

// ==============================================================================
// 8. CSV IMPORT: PREVIEW, IMPORT WITH DEDUPE REPORT & UNDO
// ==============================================================================
router.post("/csv/preview", (req, res) => {
  const { rows = [], filename, mimeType, sizeBytes } = req.body || {};
  const fileCheck = validateCsvFilePayload({ filename, mimeType, sizeBytes });
  if (!fileCheck.ok) {
    return res.status(400).json({ success: false, ...fileCheck });
  }
  const checked = validateCsvRowsStrict(rows);
  if (!checked.ok) {
    return res.status(400).json({ success: false, error: checked.error, field: checked.field, rule: checked.rule, row: checked.row });
  }

  const sample = checked.rows[0] || {};
  const columns = Object.keys(sample);

  const detected = {};
  for (const col of columns) {
    const c = col.toLowerCase();
    if (c.includes("name")) detected[col] = "name";
    else if (c.includes("phone") || c.includes("mobile") || c.includes("tel")) detected[col] = "phone";
    else if (c.includes("email") || c.includes("mail")) detected[col] = "email";
    else if (c.includes("company") || c.includes("org")) detected[col] = "company";
    else if (c.includes("message") || c.includes("note")) detected[col] = "message";
  }

  res.json({
    success: true,
    totalRows: checked.rows.length,
    columns,
    detectedMappings: detected,
    previewRows: checked.rows.slice(0, 5)
  });
});

router.post("/csv/import", requireOrgAdmin, async (req, res) => {
  const { rows = [], dedupeAction = "skip", filename, mimeType, sizeBytes } = req.body || {};
  const fileCheck = validateCsvFilePayload({ filename, mimeType, sizeBytes });
  if (!fileCheck.ok) {
    return res.status(400).json({ success: false, ...fileCheck });
  }
  const checked = validateCsvRowsStrict(rows);
  if (!checked.ok) {
    return res.status(400).json({ success: false, error: checked.error, field: checked.field, rule: checked.rule, row: checked.row });
  }
  const orgId = req.auth.organizationId;
  const batchId = `batch_${Date.now()}`;
  const importedLeadIds = [];
  let skippedCount = 0;
  let createdCount = 0;

  for (const row of checked.rows) {
    const result = await ingestLead({
      connectionId: "conn_csv_import",
      source: "CSV Import",
      payload: row,
      options: {
        orgId,
        dedupeAction
      }
    });

    if (result.duplicate && result.action === "skipped") {
      skippedCount++;
    } else if (result.success && result.leadId) {
      createdCount++;
      importedLeadIds.push(result.leadId);
    }
  }

  csvImportBatches.set(batchId, { orgId, leadIds: importedLeadIds });

  res.json({
    success: true,
    batchId,
    totalProcessed: checked.rows.length,
    createdCount,
    skippedCount,
    message: `Import complete. ${createdCount} leads created, ${skippedCount} duplicate leads handled.`
  });
});

router.post("/csv/undo/:batch_id", requireOrgAdmin, validateIdParams(["batch_id"]), async (req, res) => {
  const { batch_id } = req.params;
  const orgId = req.auth.organizationId;
  const entry = csvImportBatches.get(batch_id);
  if (!entry || entry.orgId !== orgId || !entry.leadIds.length) {
    return res.status(404).json({ success: false, error: "Batch not found or already undone." });
  }

  let deletedCount = 0;
  for (const id of entry.leadIds) {
    const removed = store.deleteLead(id);
    await dbDeleteLead(orgId, id);
    if (removed) deletedCount++;
  }

  csvImportBatches.delete(batch_id);

  res.json({
    success: true,
    deletedCount,
    message: `Undo successful. Removed ${deletedCount} leads from import batch.`
  });
});

export default router;
