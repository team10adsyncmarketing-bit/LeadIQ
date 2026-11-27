import express from "express";
import { store } from "../store/index.js";
import { ingestLead } from "../services/leadIngestionPipeline.js";

const router = express.Router();

// Track CSV batch imports for undo capability
const csvImportBatches = new Map(); // batchId -> [leadIds]

// ==============================================================================
// 1. GET ALL INTEGRATION CONNECTIONS
// ==============================================================================
router.get("/connections", (req, res) => {
  const { category } = req.query;
  const connections = store.getConnections(category);
  const host = req.get("host") || "localhost:5000";
  const protocol = req.protocol || "http";
  const appPublicUrl = process.env.APP_PUBLIC_URL || `${protocol}://${host}`;

  const mapped = connections.map(c => ({
    ...c,
    webhook_url: `${appPublicUrl}/api/webhooks/leads/${c.id}${c.secret ? `?token=${c.secret}` : ""}`,
    curl_example: `curl -X POST "${appPublicUrl}/api/webhooks/leads/${c.id}${c.secret ? `?token=${c.secret}` : ""}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name": "Sarah Connor", "phone": "+1555019283", "email": "sarah@cyberdyne.com", "message": "Demo request"}'`
  }));

  res.json({
    success: true,
    connections: mapped
  });
});

// ==============================================================================
// 1B. GET CONNECTED OAUTH SOCIAL ACCOUNTS (/settings/integrations/social)
// ==============================================================================
router.get("/social/connections", (req, res) => {
  const connections = store.getSocialConnections();
  res.json({
    success: true,
    connections
  });
});

router.post("/social/connections/:id/toggle-pause", (req, res) => {
  const { id } = req.params;
  const conn = store.getSocialConnection(id);
  if (!conn) {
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
router.get("/connections/:id", (req, res) => {
  const { id } = req.params;
  const connection = store.getConnection(id);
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
      ...connection,
      webhook_url: `${appPublicUrl}/api/webhooks/leads/${connection.id}${connection.secret ? `?token=${connection.secret}` : ""}`,
      curl_example: `curl -X POST "${appPublicUrl}/api/webhooks/leads/${connection.id}${connection.secret ? `?token=${connection.secret}` : ""}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name": "Sarah Connor", "phone": "+1555019283", "email": "sarah@cyberdyne.com", "message": "Demo request"}'`,
      field_mappings: mapping?.mappings || {}
    }
  });
});

// ==============================================================================
// 3. UPDATE FIELD MAPPINGS FOR CONNECTION
// ==============================================================================
router.post("/connections/:id/mapping", (req, res) => {
  const { id } = req.params;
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
router.post("/connections/:id/test", async (req, res) => {
  const { id } = req.params;
  const connection = store.getConnection(id);
  if (!connection) {
    return res.status(404).json({ success: false, error: "Connection not found" });
  }

  const customPayload = req.body.payload || {
    name: "Aarav Sharma (Test Lead)",
    phone: "+91 98765 43210",
    email: "aarav.sharma@enterprise.in",
    company: "Apex Solutions India",
    city: "Mumbai",
    message: "Interested in the enterprise product demonstration.",
    source: connection.name
  };

  const result = await ingestLead({
    connectionId: connection.id,
    source: connection.name,
    payload: customPayload,
    options: {
      isTest: true,
      dedupeAction: "merge"
    }
  });

  res.json(result);
});

// ==============================================================================
// 5. DISCONNECT CONNECTION
// ==============================================================================
router.post("/connections/:id/disconnect", (req, res) => {
  const { id } = req.params;
  const updated = store.updateConnection(id, {
    status: "not_connected"
  });
  if (!updated) {
    return res.status(404).json({ success: false, error: "Connection not found" });
  }
  res.json({ success: true, message: "Connection disconnected.", connection: updated });
});

// ==============================================================================
// 6. GET RECENT INBOUND EVENTS (AUDIT LOG - LAST 100)
// ==============================================================================
router.get("/events", (req, res) => {
  const { connection_id, limit } = req.query;
  const events = store.getEvents(connection_id || null, parseInt(limit) || 100);
  res.json({
    success: true,
    count: events.length,
    events
  });
});

// ==============================================================================
// 7. RETRY INBOUND EVENT (ONE-CLICK RETRY ACTION)
// ==============================================================================
router.post("/events/:id/retry", async (req, res) => {
  const { id } = req.params;
  const event = store.getEvent(id);
  if (!event) {
    return res.status(404).json({ success: false, error: "Event not found" });
  }

  const result = await ingestLead({
    connectionId: event.connection_id,
    source: "Retry Dispatcher",
    payload: event.payload || {},
    options: {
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
  const { rows = [] } = req.body;
  if (!rows || rows.length === 0) {
    return res.status(400).json({ success: false, error: "No CSV rows received" });
  }

  const sample = rows[0] || {};
  const columns = Object.keys(sample);

  // Auto-detect mappings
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
    totalRows: rows.length,
    columns,
    detectedMappings: detected,
    previewRows: rows.slice(0, 5)
  });
});

router.post("/csv/import", async (req, res) => {
  const { rows = [], dedupeAction = "skip" } = req.body;
  const batchId = `batch_${Date.now()}`;
  const importedLeadIds = [];
  let skippedCount = 0;
  let createdCount = 0;

  for (const row of rows) {
    const result = await ingestLead({
      connectionId: "conn_csv_import",
      source: "CSV / Excel Import",
      payload: row,
      options: {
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

  csvImportBatches.set(batchId, importedLeadIds);

  res.json({
    success: true,
    batchId,
    totalProcessed: rows.length,
    createdCount,
    skippedCount,
    message: `Import complete. ${createdCount} leads created, ${skippedCount} duplicate leads handled.`
  });
});

router.post("/csv/undo/:batch_id", (req, res) => {
  const { batch_id } = req.params;
  const leadIds = csvImportBatches.get(batch_id) || [];
  if (!leadIds.length) {
    return res.status(404).json({ success: false, error: "Batch not found or already undone." });
  }

  let deletedCount = 0;
  for (const id of leadIds) {
    const removed = store.deleteLead(id);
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
