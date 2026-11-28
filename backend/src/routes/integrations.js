import express from "express";
import { store } from "../store/index.js";
import { requireAuth, requireOrgAdmin } from "../middleware/auth.js";
import { PROVIDERS, getProviderStatus } from "../integrations/registry.js";
import { handleWebsiteLead } from "../integrations/adapters/website.js";
import { handleMetaWebhook } from "../integrations/adapters/meta.js";
import { handleGoogleAdsWebhook } from "../integrations/adapters/googleAds.js";
import { handleWhatsAppWebhook } from "../integrations/adapters/whatsapp.js";
import { handleLinkedInWebhook } from "../integrations/adapters/linkedIn.js";
import { handleBatchLeadImport } from "../integrations/adapters/csvImport.js";
import { broadcastEvent } from "../services/socketService.js";
import { logActivity } from "../services/activityLogger.js";
import { z } from "zod";
import { urlSchema } from "../utils/validation.js";

const router = express.Router();

const SECRET_SETTINGS_KEYS = [
  "apiKey",
  "metaAppSecret",
  "metaAccessToken",
  "metaVerifyToken",
  "googleAdsKey",
  "whatsAppAccessToken",
  "whatsAppVerifyToken",
  "linkedInClientSecret",
  "linkedInAccessToken"
];

function sanitizeSettings(settings = {}) {
  const safe = { ...settings };
  for (const key of SECRET_SETTINGS_KEYS) {
    if (safe[key]) {
      safe[`${key}Configured`] = true;
      delete safe[key];
    } else {
      safe[`${key}Configured`] = false;
    }
  }
  return safe;
}

const updateConfigSchema = z.object({
  appPublicUrl: urlSchema.optional().or(z.literal("")),
  metaVerifyToken: z.string().trim().max(200).optional(),
  whatsAppVerifyToken: z.string().trim().max(200).optional(),
  metaAppSecret: z.string().trim().max(200).optional(),
  metaAccessToken: z.string().trim().max(500).optional(),
  whatsAppAccessToken: z.string().trim().max(500).optional(),
  googleAdsKey: z.string().trim().max(200).optional(),
  linkedInClientSecret: z.string().trim().max(200).optional(),
  linkedInAccessToken: z.string().trim().max(500).optional()
});

/**
 * Helper to compute the live public base URL
 * Prefers configured APP_PUBLIC_URL or dynamic request host. Never forces localhost in prod!
 */
function getBaseUrl(req) {
  const settings = store.getSettings();
  if (settings.appPublicUrl && settings.appPublicUrl.trim()) {
    return settings.appPublicUrl.replace(/\/$/, "");
  }
  if (process.env.APP_PUBLIC_URL && process.env.APP_PUBLIC_URL.trim()) {
    return process.env.APP_PUBLIC_URL.replace(/\/$/, "");
  }
  return `${req.protocol}://${req.get("host")}`;
}

// ==============================================================================
// 1. PROVIDER DIRECTORY & REAL CONNECTION STATUS
// ==============================================================================
router.get("/providers", requireAuth, (req, res) => {
  const orgId = req.auth.organizationId;
  const settings = store.getSettings();
  const allLeads = store.getLeadsForOrg(orgId);
  const allLogs = store.getIngestionLogs(500);
  const baseUrl = getBaseUrl(req);

  const providerList = Object.values(PROVIDERS).map(provider => {
    const health = getProviderStatus(provider.id, settings);

    // Compute real lead counts from persistent store
    const providerLeads = allLeads.filter(l => 
      l.source_platform === provider.id || 
      (l.source && l.source.toLowerCase().includes(provider.id.toLowerCase()))
    );

    const providerLogs = allLogs.filter(l => l.provider === provider.id);
    const lastErrorLog = providerLogs.find(l => l.status === "Failed");

    // Dynamic Webhook URL
    let webhookUrl = null;
    if (provider.id === "website") webhookUrl = `${baseUrl}/api/integrations/website-lead`;
    else if (provider.id === "meta") webhookUrl = `${baseUrl}/api/integrations/meta/webhook`;
    else if (provider.id === "googleAds") webhookUrl = `${baseUrl}/api/integrations/google-ads`;
    else if (provider.id === "whatsapp") webhookUrl = `${baseUrl}/api/integrations/whatsapp/webhook`;
    else if (provider.id === "linkedIn") webhookUrl = `${baseUrl}/api/integrations/linkedin/webhook`;
    else if (provider.id === "customWebhook") webhookUrl = `${baseUrl}/api/integrations/webhook`;

    return {
      ...provider,
      status: health.status,
      statusMessage: health.message,
      isReady: health.isReady,
      webhookUrl,
      stats: {
        totalLeadsReceived: providerLeads.length,
        lastLeadReceivedAt: providerLeads[0]?.createdAt || null,
        totalEventsProcessed: providerLogs.length,
        lastSyncError: lastErrorLog ? lastErrorLog.errorMessage : null
      }
    };
  });

  res.json({
    success: true,
    data: providerList
  });
});

// ==============================================================================
// 2. INTEGRATION SETTINGS & WEBHOOK CONFIGURATION
// ==============================================================================
router.get("/config", requireAuth, requireOrgAdmin, (req, res) => {
  const orgId = req.auth.organizationId;
  const org = store.ensureOrganization(orgId);
  const settings = store.getSettings();
  const baseUrl = getBaseUrl(req);

  const embedScript = `<!-- LeadFlow CRM Website Ingestion Widget -->
<form id="leadflow-inquiry-form" onsubmit="submitLeadFlowInquiry(event)">
  <input type="text" name="name" placeholder="Full Name" required />
  <input type="email" name="email" placeholder="Work Email" required />
  <input type="tel" name="phone" placeholder="Phone Number" required />
  <input type="text" name="company" placeholder="Company Name" />
  <textarea name="message" placeholder="How can our sales team help you?"></textarea>
  <button type="submit">Submit Request</button>
</form>

<script>
function submitLeadFlowInquiry(e) {
  e.preventDefault();
  const form = e.target;
  const data = {
    name: form.name.value,
    email: form.email.value,
    phone: form.phone.value,
    company: form.company ? form.company.value : "",
    message: form.message ? form.message.value : "",
    landingPage: window.location.href,
    sourceCampaign: "Website_Inbound_Form"
  };

  fetch("${baseUrl}/api/public/leads/${org.public_key}", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(data)
  })
  .then(res => res.json())
  .then(() => {
    alert("Thank you! Your enquiry has been received by our sales team.");
    form.reset();
  })
  .catch(err => console.error("LeadFlow submission error:", err));
}
</script>`;

  res.json({
    success: true,
    data: {
      settings: sanitizeSettings(settings),
      baseUrl,
      webhookUrls: {
        metaLeadAds: `${baseUrl}/api/integrations/meta/webhook`,
        googleAds: `${baseUrl}/api/integrations/google-ads`,
        websiteLead: `${baseUrl}/api/public/leads/${org.public_key}`,
        whatsApp: `${baseUrl}/api/integrations/whatsapp/webhook`,
        linkedIn: `${baseUrl}/api/integrations/linkedin/webhook`,
        genericWebhook: `${baseUrl}/api/integrations/webhook`
      },
      embedScript
    }
  });
});

router.post("/config", requireAuth, requireOrgAdmin, (req, res) => {
  const parsed = updateConfigSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message || "Invalid configuration payload"
    });
  }
  const updated = store.updateSettings(parsed.data);
  logActivity({
    organizationId: req.auth.organizationId,
    leadId: null,
    leadName: "Settings Update",
    userId: req.auth.userId,
    userName: req.auth.name,
    userRole: req.auth.role,
    actionType: "SETTINGS_UPDATED",
    title: "Integration Configuration Updated",
    description: "API keys, webhook tokens, or public URL updated.",
    badgeColor: "info"
  });
  res.json({ success: true, data: sanitizeSettings(updated) });
});

// ==============================================================================
// 3. INGESTION LOGS & AUDIT TRAIL
// ==============================================================================
router.get("/logs", requireAuth, (req, res) => {
  const { provider, status, limit } = req.query;
  const logs = store.getIngestionLogs(Number(limit) || 100, { provider, status });
  res.json({ success: true, data: logs });
});

// ==============================================================================
// 4. META (FACEBOOK & INSTAGRAM) LEAD ADS WEBHOOKS
// ==============================================================================
// Verification Handshake
router.get("/meta/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  const settings = store.getSettings();
  const expectedToken = settings.metaVerifyToken || "leadflow_meta_verify_secret_2026";

  if (mode === "subscribe" && token === expectedToken) {
    console.log("[Meta Webhook] Handshake verified with challenge:", challenge);
    return res.status(200).send(challenge);
  }
  return res.status(403).json({ error: "Verification token mismatch" });
});

// Event Receiver
router.post("/meta/webhook", async (req, res) => {
  try {
    await handleMetaWebhook(req.body, req.headers);
    res.status(200).send("EVENT_RECEIVED");
  } catch (err) {
    console.error("[Meta Webhook Error]:", err.message);
    res.status(500).send("ERROR");
  }
});

// ==============================================================================
// 5. GOOGLE ADS LEAD FORM WEBHOOK
// ==============================================================================
router.post("/google-ads", async (req, res) => {
  try {
    const outcome = await handleGoogleAdsWebhook(req.body);
    return res.status(200).json({
      success: true,
      lead_id: req.body.lead_id || "gads_ack",
      duplicate: Boolean(outcome.duplicate)
    });
  } catch (err) {
    console.error("[Google Ads Webhook Error]:", err.message);
    return res.status(401).json({ success: false, error: err.message });
  }
});

// ==============================================================================
// 6. WEBSITE & LANDING PAGE INGESTION
// ==============================================================================
router.post("/website-lead", async (req, res) => {
  try {
    const outcome = await handleWebsiteLead(req.body, req.headers);
    return res.status(200).json(outcome);
  } catch (err) {
    console.error("[Website Lead Error]:", err.message);
    return res.status(400).json({ success: false, error: err.message });
  }
});

// ==============================================================================
// 7. WHATSAPP BUSINESS PLATFORM WEBHOOK
// ==============================================================================
// Handshake
router.get("/whatsapp/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  const settings = store.getSettings();
  const expectedToken = settings.whatsAppVerifyToken || "leadflow_whatsapp_verify_2026";

  if (mode === "subscribe" && token === expectedToken) {
    console.log("[WhatsApp Webhook] Handshake verified successfully");
    return res.status(200).send(challenge);
  }
  return res.status(403).json({ error: "WhatsApp verification token mismatch" });
});

// Event Receiver
router.post("/whatsapp/webhook", async (req, res) => {
  try {
    const outcome = await handleWhatsAppWebhook(req.body);
    res.status(200).send("EVENT_RECEIVED");
  } catch (err) {
    console.error("[WhatsApp Webhook Error]:", err.message);
    res.status(500).send("ERROR");
  }
});

// ==============================================================================
// 8. LINKEDIN LEAD GEN WEBHOOK
// ==============================================================================
router.post("/linkedin/webhook", async (req, res) => {
  try {
    const outcome = await handleLinkedInWebhook(req.body);
    return res.status(200).json(outcome);
  } catch (err) {
    console.error("[LinkedIn Webhook Error]:", err.message);
    return res.status(400).json({ success: false, error: err.message });
  }
});



// ==============================================================================
// 10. CSV BATCH IMPORT
// ==============================================================================
router.post("/csv/import", requireAuth, requireOrgAdmin, async (req, res) => {
  try {
    const { rows, defaultSource, defaultCampaign } = req.body;
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ success: false, error: "Missing or empty rows array" });
    }
    const outcome = await handleBatchLeadImport(rows, {
      defaultSource,
      defaultCampaign,
      organizationId: req.auth.organizationId
    });
    return res.status(200).json({ success: true, ...outcome });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ==============================================================================
// 11. GENERIC CUSTOM REST WEBHOOK
// ==============================================================================
router.post("/webhook", async (req, res) => {
  try {
    const apiKey = req.headers["x-api-key"] || req.query.api_key;
    const settings = store.getSettings();

    if (settings.apiKey && apiKey !== settings.apiKey) {
      return res.status(401).json({ success: false, error: "Unauthorized: Invalid x-api-key header" });
    }

    const outcome = await handleWebsiteLead(req.body, req.headers);
    return res.status(200).json(outcome);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// ==============================================================================
// 12. PROVIDER TEST ACTIONS (Simulated Live Delivery)
// ==============================================================================
router.post("/test/:provider", requireAuth, requireOrgAdmin, async (req, res) => {
  const { provider } = req.params;
  const settings = store.getSettings();

  try {
    let outcome;
    const randomId = Math.random().toString(36).substring(2, 8);

    if (provider === "website") {
      outcome = await handleWebsiteLead({
        name: `Valeria Rossi (Test Lead ${randomId})`,
        email: `valeria.${randomId}@biotechinnovation.it`,
        phone: "+39 02 8765 4321",
        company: "Milano BioPharmaceuticals",
        jobTitle: "VP Business Development",
        message: "Requesting a live demonstration of LeadFlow enterprise tier.",
        campaign: "Website_Hero_CTA_Demo",
        isTest: true
      });
    } else if (provider === "meta" || provider === "facebook" || provider === "instagram") {
      const isIG = provider === "instagram";
      outcome = await handleMetaWebhook({
        object: "page",
        is_test: true,
        entry: [{
          id: `meta_page_${randomId}`,
          time: Date.now(),
          changes: [{
            field: "leadgen",
            value: {
              leadgen_id: `leadgen_${Date.now()}_${randomId}`,
              form_id: "form_meta_enterprise_v2",
              page_id: "page_global_hq",
              platform: isIG ? "instagram" : "facebook",
              name: isIG ? `Pooja Deshmukh (Instagram Ad ${randomId})` : `Vikram Singhania (FB Lead Ad ${randomId})`,
              email: `social.prospect.${randomId}@apexventures.in`,
              phone: "+91 98201 12345",
              company: isIG ? "Deshmukh Design & Media Pune" : "Singhania Logistics Delhi",
              city: isIG ? "Pune" : "Delhi",
              is_test: true
            }
          }]
        }]
      });
    } else if (provider === "googleAds") {
      outcome = await handleGoogleAdsWebhook({
        google_key: settings.googleAdsKey,
        lead_id: `gads_lead_${Date.now()}_${randomId}`,
        campaign_id: 88719203,
        form_id: 104492,
        is_test: true,
        user_column_data: [
          { column_id: "FULL_NAME", string_value: `Dr. Ananya Iyer (Test ${randomId})` },
          { column_id: "EMAIL", string_value: `ananya.${randomId}@iyertech.in` },
          { column_id: "PHONE_NUMBER", string_value: "+91 98110 54321" },
          { column_id: "COMPANY_NAME", string_value: "Iyer Biotech Bengaluru" },
          { column_id: "JOB_TITLE", string_value: "Director of Operations" }
        ]
      });
    } else if (provider === "whatsapp") {
      outcome = await handleWhatsAppWebhook({
        phone: `+91 98${Math.floor(10000000 + Math.random() * 90000000)}`,
        name: `Rajesh Patel (WhatsApp Inquiry ${randomId})`,
        email: `rajesh.${randomId}@pateltextiles.in`,
        company: "Patel Textiles & Exports Ahmedabad",
        city: "Ahmedabad",
        message: "Namaste! We saw your Click-to-Chat ad and want to discuss bulk pricing and demo for our team.",
        campaign: "WhatsApp_Click_To_Chat_High_Intent",
        is_test: true
      });
    } else if (provider === "linkedIn") {
      outcome = await handleLinkedInWebhook({
        form_response_id: `li_resp_${Date.now()}_${randomId}`,
        name: `Rohan Mehra (LinkedIn Lead ${randomId})`,
        email: `rohan.${randomId}@mehraadvisory.in`,
        phone: "+91 99002 67890",
        company: "Mehra Advisory Partners Mumbai",
        title: "Managing Director",
        campaign_name: "LinkedIn_Sponsored_Content_India_CXOs",
        is_test: true
      });
    } else {
      return res.status(400).json({ success: false, error: `Unknown provider '${provider}'` });
    }

    return res.status(200).json({ success: true, provider, result: outcome });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ==============================================================================
// 13. DATA SAFETY ACTIONS (Safe Test Clear vs Full Clear)
// ==============================================================================

// Safe Clear: Deletes ONLY simulated test leads for current org
router.delete("/leads/test-only", requireAuth, requireOrgAdmin, (req, res) => {
  const result = store.clearTestLeads();
  logActivity({
    organizationId: req.auth.organizationId,
    leadId: null,
    leadName: "Test Cleanup",
    userId: req.auth.userId,
    userName: req.auth.name,
    userRole: req.auth.role,
    actionType: "LEAD_DELETED",
    title: "Test Leads Purged Safely",
    description: `Removed ${result.removedCount} test leads. ${result.remainingCount} production leads preserved.`,
    badgeColor: "warning"
  });

  broadcastEvent("leads:cleared", { testOnly: true });
  res.json({
    success: true,
    message: `Safely removed ${result.removedCount} test leads. Production data intact.`,
    removedCount: result.removedCount,
    remainingCount: result.remainingCount
  });
});

// Protected Full Clear: Requires explicit confirmation code & Admin role
router.post("/clear-all-leads", requireAuth, requireOrgAdmin, (req, res) => {
  const { confirmationCode } = req.body || {};
  if (confirmationCode !== "CONFIRM_RESET_ALL_LEADS") {
    return res.status(400).json({
      success: false,
      error: "Explicit confirmationCode ('CONFIRM_RESET_ALL_LEADS') is required."
    });
  }

  store.clearAllLeads();
  logActivity({
    organizationId: req.auth.organizationId,
    leadId: null,
    leadName: "Full Database Reset",
    userId: req.auth.userId,
    userName: req.auth.name,
    userRole: req.auth.role,
    actionType: "LEAD_DELETED",
    title: "All Leads, Activities & Follow-ups Cleared",
    description: "Database reset to pristine zero-lead state.",
    badgeColor: "danger"
  });

  broadcastEvent("leads:cleared", { all: true });
  res.json({ success: true, message: "All leads, activities, and follow-ups cleared successfully." });
});

export default router;
