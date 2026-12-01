import express from "express";
import { store } from "../store/index.js";
import { ingestLead } from "../services/leadIngestionPipeline.js";
import { requireAuth, requireOrgAdmin } from "../middleware/auth.js";
import { dbUpsertApiKey } from "../db/repository.js";
import { publicLeadSchema, safeNameSchema } from "../utils/validation.js";
import { z } from "zod";

const router = express.Router();
const createApiKeySchema = z.object({
  name: safeNameSchema.optional().default("Production API Key")
});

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
  const parsed = publicLeadSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message || "Validation failed"
    });
  }

  const body = parsed.data;
  if (!body.name && !body.full_name && !body.fullName && !body.email && !body.phone) {
    return res.status(400).json({
      success: false,
      error: "Validation failed: At least one contact attribute (name, email, or phone) must be provided."
    });
  }

  const orgId = req.apiKey.organization_id || req.apiKey.org_id || "default_tenant";
  const result = await ingestLead({
    connectionId: "conn_zapier",
    source: body.source || "REST API / Zapier",
    payload: body,
    headers: req.headers,
    options: {
      orgId,
      defaultCountry: body.country || process.env.DEFAULT_COUNTRY || "IN",
      dedupeAction: body.dedupe_action || "merge"
    }
  });

  return res.status(result.statusCode || 201).json(result);
});

// ==============================================================================
// 2. API KEYS MANAGEMENT ENDPOINTS (STRICTLY ADMIN & ORG-SCOPED)
// ==============================================================================
router.get("/api-keys", requireAuth, requireOrgAdmin, (req, res) => {
  const orgId = req.auth.organizationId;
  const keys = store.getApiKeys(orgId);
  res.json({
    success: true,
    keys
  });
});

router.post("/api-keys", requireAuth, requireOrgAdmin, async (req, res) => {
  const parsed = createApiKeySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message || "Invalid API key name"
    });
  }
  const orgId = req.auth.organizationId;
  const created = await store.createApiKey({
    name: parsed.data.name,
    createdBy: req.auth.userId,
    orgId,
    organizationId: orgId
  });
  await dbUpsertApiKey(orgId, created.keyRecord);

  const safeRecord = { ...created.keyRecord };
  delete safeRecord.key_hash;

  res.status(201).json({
    success: true,
    message: "API key generated successfully. Copy your key now as it will not be shown again.",
    keyRecord: safeRecord,
    plainKey: created.plainKey
  });
});

router.delete("/api-keys/:id", requireAuth, requireOrgAdmin, async (req, res) => {
  const orgId = req.auth.organizationId;
  const { id } = req.params;
  const revoked = store.revokeApiKey(id, orgId);
  if (!revoked) {
    return res.status(404).json({ success: false, error: "API key not found." });
  }
  await dbUpsertApiKey(orgId, revoked);
  res.json({ success: true, message: "API key has been revoked." });
});

export default router;
