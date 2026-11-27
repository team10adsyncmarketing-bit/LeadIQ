import express from "express";
import { store } from "../store/index.js";
import { ingestLead } from "../services/leadIngestionPipeline.js";

const router = express.Router();

/**
 * API Key Authentication Middleware for /api/v1 routes
 */
async function requireApiKey(req, res, next) {
  const authHeader = req.headers.authorization || "";
  let apiKey = null;

  if (authHeader.startsWith("Bearer ")) {
    apiKey = authHeader.slice(7).trim();
  } else if (req.headers["x-leadiq-key"]) {
    apiKey = req.headers["x-leadiq-key"];
  } else if (req.headers["x-api-key"]) {
    apiKey = req.headers["x-api-key"];
  }

  if (!apiKey) {
    return res.status(401).json({
      success: false,
      error: "Authentication required. Provide your API key via 'Authorization: Bearer <key>' or 'X-LeadIQ-Key' header."
    });
  }

  const validRecord = await store.validateApiKey(apiKey);
  if (!validRecord) {
    return res.status(401).json({
      success: false,
      error: "Invalid or revoked API key."
    });
  }

  req.apiKey = validRecord;
  next();
}

// ==============================================================================
// 1. INBOUND LEAD REST API: POST /api/v1/leads
// ==============================================================================
router.post("/leads", requireApiKey, async (req, res) => {
  const body = req.body || {};

  // Basic validation
  if (!body.name && !body.email && !body.phone) {
    return res.status(400).json({
      success: false,
      error: "Validation failed: At least one contact attribute (name, email, or phone) must be provided."
    });
  }

  const result = await ingestLead({
    connectionId: "conn_zapier",
    source: body.source || "REST API / Zapier",
    payload: body,
    headers: req.headers,
    options: {
      defaultCountry: body.country || process.env.DEFAULT_COUNTRY || "IN",
      dedupeAction: body.dedupe_action || "merge"
    }
  });

  return res.status(result.statusCode || 201).json(result);
});

// ==============================================================================
// 2. API KEYS MANAGEMENT ENDPOINTS
// ==============================================================================
router.get("/api-keys", (req, res) => {
  const keys = store.getApiKeys();
  res.json({
    success: true,
    keys
  });
});

router.post("/api-keys", async (req, res) => {
  const { name } = req.body || {};
  const created = await store.createApiKey({
    name: name || "Production API Key",
    createdBy: "admin"
  });

  res.status(201).json({
    success: true,
    message: "API key generated successfully. Copy your key now as it will not be shown again.",
    keyRecord: created.keyRecord,
    plainKey: created.plainKey
  });
});

router.delete("/api-keys/:id", (req, res) => {
  const { id } = req.params;
  const revoked = store.revokeApiKey(id);
  if (!revoked) {
    return res.status(404).json({ success: false, error: "API key not found." });
  }
  res.json({ success: true, message: "API key has been revoked." });
});

export default router;
