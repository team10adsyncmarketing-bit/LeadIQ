import express from "express";
import { store } from "../store/index.js";
import { ingestLead } from "../services/leadIngestionPipeline.js";
import { hmacSha256, timingSafeEqualWeb, verifyMetaSignature } from "../utils/crypto.js";
import { processQueuedWebhookEvent } from "../services/providerSyncService.js";
import { dbSaveWebhookEvent } from "../db/repository.js";
import { publicLeadSchema, phoneSchema, validateIdParams } from "../utils/validation.js";

const router = express.Router();

async function dispatchWebhookEvent(eventId) {
  if (globalThis.__CLOUDFLARE_QUEUE__) {
    try {
      await globalThis.__CLOUDFLARE_QUEUE__.send({ eventId });
      return;
    } catch (err) {
      console.warn("[Webhooks] Queue send failed, running inline fallback:", err.message);
    }
  }
  const work = processQueuedWebhookEvent(eventId);
  if (globalThis.__CLOUDFLARE_EXEC_CTX__ && typeof globalThis.__CLOUDFLARE_EXEC_CTX__.waitUntil === "function") {
    globalThis.__CLOUDFLARE_EXEC_CTX__.waitUntil(work);
  } else {
    await work;
  }
}

// ==============================================================================
// 1. UNIVERSAL WEBHOOK: POST /api/webhooks/leads/:connection_id
// Authenticated via URL secret query (?token=...) or X-LeadIQ-Key header
// Accepts both JSON and application/x-www-form-urlencoded
// ==============================================================================
router.post("/leads/:connection_id", validateIdParams(["connection_id"]), async (req, res) => {
  const { connection_id } = req.params;
  const token = req.query.token || req.query.key || req.headers["x-leadiq-key"] || req.headers["x-api-key"];

  const connection = store.getConnection(connection_id);
  if (!connection) {
    return res.status(404).json({
      success: false,
      error: `Integration connection '${connection_id}' not found.`
    });
  }

  // Token Validation if configured
  if (connection.secret && token && !timingSafeEqualWeb(token, connection.secret)) {
    return res.status(401).json({
      success: false,
      error: "Invalid or unauthorized webhook secret token."
    });
  }

  const rawBody = req.body || {};
  // Spam Honeypot Detection (Plain HTML form embeds)
  if (rawBody._hp_trap || rawBody.honeypot || rawBody._bot_check) {
    return res.status(200).json({
      success: true,
      message: "Submission acknowledged (spam filter active)."
    });
  }

  const parsed = publicLeadSchema.safeParse(rawBody);
  if (!parsed.success) {
    const issue = parsed.error.issues[0] || {};
    return res.status(400).json({
      success: false,
      field: issue.path?.join(".") || "body",
      rule: issue.params?.rule || issue.code || "validation",
      error: issue.message || "Validation failed"
    });
  }

  const payload = parsed.data;
  const result = await ingestLead({
    connectionId: connection.id,
    source: connection.name || "Universal Webhook",
    payload,
    headers: req.headers,
    options: {
      dedupeAction: connection.config?.dedupeAction || "merge",
      defaultCountry: connection.config?.defaultCountry || process.env.DEFAULT_COUNTRY || "IN"
    }
  });

  return res.status(result.statusCode || 200).json(result);
});

// ==============================================================================
// 2. FACEBOOK & INSTAGRAM LEAD ADS WEBHOOK HANDSHAKE & INGESTION
// ==============================================================================
router.get("/meta", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  const configuredToken =
    process.env.META_WEBHOOK_VERIFY_TOKEN ||
    process.env.META_VERIFY_TOKEN ||
    store.getSettings()?.metaVerifyToken ||
    "leadflow_meta_verify_secret_2026";

  if (mode === "subscribe" && token === configuredToken) {
    return res.status(200).send(challenge);
  }
  return res.status(403).send("Verification token mismatch");
});

router.post("/meta", async (req, res) => {
  const settings = store.getSettings();
  const appSecret = process.env.META_APP_SECRET || settings?.metaAppSecret || "";
  const signature = req.headers["x-hub-signature-256"];
  const rawBodyString = req.rawBody || JSON.stringify(req.body || {});

  if (appSecret) {
    const valid = await verifyMetaSignature(rawBodyString, signature, appSecret);
    if (!valid) {
      return res.status(401).json({ error: "Invalid Meta HMAC signature." });
    }
  }

  const entries = req.body?.entry || [];
  for (const entry of entries) {
    for (const change of entry.changes || []) {
      if (change.field === "leadgen" && change.value) {
        const val = change.value;
        const leadSource = store.findLeadSourceByExternal("meta", val.page_id, val.form_id);
        const socialSource = store.findSocialSourceByFormId(val.form_id) || store.findSocialSourceByPageId(val.page_id);
        const orgId = leadSource?.organization_id || socialSource?.org_id || "default_tenant";
        const integration = leadSource?.integration_id
          ? store.getIntegration(orgId, leadSource.integration_id)
          : store.getIntegration(orgId, "meta");

        const extEventId = `meta:${val.leadgen_id || `${val.page_id}_${entry.time || Date.now()}`}`;
        const { event, duplicate } = store.recordWebhookEvent({
          provider: "meta",
          external_event_id: extEventId,
          organization_id: orgId,
          integration_id: integration?.id || null,
          payload: {
            leadgenId: val.leadgen_id,
            pageId: val.page_id,
            formId: val.form_id,
            adId: val.ad_id,
            campaignId: val.campaign_id,
            raw: val
          },
          status: "received"
        });
        await dbSaveWebhookEvent(orgId, event);

        if (!duplicate) {
          // If inline payload already has full contact fields (local/sandbox tests) without Graph token, ingest directly; otherwise queue Graph fetch
          if (!integration && (val.full_name || val.name || val.phone_number || val.email)) {
            await ingestLead({
              connectionId: "conn_facebook_leads",
              source: "Facebook & Instagram Lead Ads",
              payload: {
                external_lead_id: val.leadgen_id,
                form_id: val.form_id,
                page_id: val.page_id,
                ad_id: val.ad_id,
                campaign_id: val.campaign_id,
                name: val.full_name || val.name || `Meta Lead #${val.leadgen_id}`,
                email: val.email || "",
                phone: val.phone_number || val.phone || "",
                company: val.company_name || "Social Prospect"
              },
              headers: req.headers,
              options: { orgId, sourceProvider: "meta" }
            });
            const updatedEv = store.updateWebhookEvent(event.id, { status: "processed", attempts: 1 });
            if (updatedEv) await dbSaveWebhookEvent(orgId, updatedEv);
          } else {
            await dispatchWebhookEvent(event.id);
          }
        }

        if (socialSource) {
          store.incrementSocialSourceLead(socialSource.id);
        }
      }
    }
  }

  return res.status(200).send("EVENT_RECEIVED");
});

// ==============================================================================
// 2B. WHATSAPP BUSINESS CLOUD API WEBHOOK: GET & POST /api/webhooks/whatsapp
// ==============================================================================
router.get("/whatsapp", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  const configuredToken =
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ||
    process.env.META_WEBHOOK_VERIFY_TOKEN ||
    "leadflow_whatsapp_verify_2026";

  if (mode === "subscribe" && token === configuredToken) {
    return res.status(200).send(challenge);
  }
  return res.status(403).send("Verification token mismatch");
});

router.post("/whatsapp", async (req, res) => {
  const appSecret = process.env.WHATSAPP_APP_SECRET || process.env.META_APP_SECRET || "";
  const signature = req.headers["x-hub-signature-256"];
  const rawBodyString = req.rawBody || JSON.stringify(req.body || {});

  if (appSecret) {
    const valid = await verifyMetaSignature(rawBodyString, signature, appSecret);
    if (!valid) {
      return res.status(401).json({ error: "Invalid WhatsApp HMAC signature." });
    }
  }

  const entries = req.body?.entry || [];
  const phoneNumberId = entries?.[0]?.changes?.[0]?.value?.metadata?.phone_number_id || "";
  const integration = phoneNumberId
    ? store.findIntegrationByConfig("whatsapp", i => i.config?.phoneNumberId === phoneNumberId)
    : null;
  const orgId = integration?.organization_id || "default_tenant";
  const firstMsgId = entries?.[0]?.changes?.[0]?.value?.messages?.[0]?.id
    || entries?.[0]?.changes?.[0]?.value?.statuses?.[0]?.id
    || `${Date.now()}`;

  const { event, duplicate } = store.recordWebhookEvent({
    provider: "whatsapp",
    external_event_id: `wa:${firstMsgId}`,
    organization_id: orgId,
    integration_id: integration?.id || null,
    payload: req.body || {},
    status: "received"
  });

  if (!duplicate) {
    await dispatchWebhookEvent(event.id);
  }
  return res.status(200).send("EVENT_RECEIVED");
});

// ==============================================================================
// 3. GOOGLE ADS LEAD FORM WEBHOOK: POST /api/webhooks/google-ads (and /google)
// ==============================================================================
router.post("/google-ads", async (req, res) => {
  const body = req.body || {};
  const googleKey = body.google_key || req.headers["x-google-key"] || req.query.key || "";
  const integration = googleKey
    ? store.findIntegrationByConfig("google_ads", i => i.config?.webhookKey === googleKey)
    : null;

  if (!integration && googleKey) {
    return res.status(401).json({ success: false, error: "Invalid google_key for Google Ads webhook." });
  }

  const orgId = integration?.organization_id || "default_tenant";
  const extId = `gads:${body.lead_id || Date.now()}`;
  const { event, duplicate } = store.recordWebhookEvent({
    provider: "google_ads",
    external_event_id: extId,
    organization_id: orgId,
    integration_id: integration?.id || null,
    payload: body,
    status: "received"
  });

  if (!duplicate) {
    await dispatchWebhookEvent(event.id);
  }
  return res.status(200).json({ success: true, eventId: event.id, duplicate });
});

// ==============================================================================
// 3. GOOGLE ADS LEAD FORM ASSETS WEBHOOK: POST /api/webhooks/google
// ==============================================================================
router.post("/google", async (req, res) => {
  const body = req.body || {};
  const formId = body.form_id || body.lead_form_id || "g_form_01";
  const matchedSource = store.findSocialSourceByFormId(formId);
  const orgId = matchedSource?.org_id || "default_tenant";

  // Parse user_column_data if present
  let name = body.name || "Google Prospect";
  let email = body.email || "";
  let phone = body.phone || "";
  let company = body.company || "Google Search Prospect";

  if (Array.isArray(body.user_column_data)) {
    for (const col of body.user_column_data) {
      const type = (col.column_id || col.string_value || "").toUpperCase();
      const val = col.string_value || "";
      if (type.includes("FULL_NAME") || type.includes("NAME")) name = val;
      else if (type.includes("EMAIL")) email = val;
      else if (type.includes("PHONE")) phone = val;
      else if (type.includes("COMPANY")) company = val;
    }
  }

  const result = await ingestLead({
    connectionId: "conn_google_ads",
    source: "Google Ads Lead Extensions",
    payload: {
      name,
      email,
      phone,
      company,
      external_lead_id: body.lead_id || `g_lead_${Date.now()}`,
      campaign_id: body.campaign_id,
      campaign_name: body.campaign_name || "Google Performance Max",
      form_id: formId,
      is_test: Boolean(body.is_test)
    },
    headers: req.headers,
    options: { orgId }
  });

  if (matchedSource) {
    store.incrementSocialSourceLead(matchedSource.id);
  }

  return res.status(200).json({
    google_key: body.google_key || "leadflow_verified",
    status: "success",
    leadId: result.leadId
  });
});

// ==============================================================================
// 4. LINKEDIN LEAD GEN WEBHOOK: POST /api/webhooks/linkedin
// ==============================================================================
router.post("/linkedin", async (req, res) => {
  const body = req.body || {};
  const formId = body.form_id || body.leadGenFormUrn || "li_form_01";
  const matchedSource = store.findSocialSourceByFormId(formId);
  const orgId = matchedSource?.org_id || "default_tenant";

  const result = await ingestLead({
    connectionId: "conn_linkedin",
    source: "LinkedIn Lead Gen",
    payload: {
      name: body.name || `${body.firstName || "LinkedIn"} ${body.lastName || "Executive"}`.trim(),
      email: body.email || body.emailAddress || "",
      phone: body.phone || body.phoneNumber || "",
      company: body.companyName || body.company || "LinkedIn Partner",
      job_title: body.jobTitle || body.title || "Business Lead",
      external_lead_id: body.leadId || `li_${Date.now()}`,
      form_id: formId
    },
    headers: req.headers,
    options: { orgId }
  });

  if (matchedSource) {
    store.incrementSocialSourceLead(matchedSource.id);
  }

  return res.status(200).json({ success: true, leadId: result.leadId });
});


// ==============================================================================
// 6. MISSED CALL / TWILIO / EXOTEL INBOUND CALL-TO-LEAD HOOK
// ==============================================================================
router.post("/call-to-lead", async (req, res) => {
  const body = req.body || {};
  const callerNumber = body.From || body.Caller || body.CallFrom || body.caller_number || "";
  const callSid = body.CallSid || body.CallId || `call_${Date.now()}`;
  const dialWhom = body.To || body.DialWhomNumber || "Sales Line";

  if (!callerNumber) {
    return res.status(400).json({ success: false, field: "From", rule: "phone", error: "No caller phone number detected in payload" });
  }
  const phoneCheck = phoneSchema.safeParse(String(callerNumber).replace(/\s+/g, ""));
  if (!phoneCheck.success) {
    return res.status(400).json({
      success: false,
      field: "From",
      rule: "phone",
      error: phoneCheck.error.issues[0]?.message || "Invalid caller phone number"
    });
  }

  const result = await ingestLead({
    connectionId: "conn_call_to_lead",
    source: "Missed Call",
    payload: {
      name: body.CallerName || `Caller ${phoneCheck.data.slice(-4)}`,
      phone: phoneCheck.data,
      company: "Inbound Phone Prospect",
      message: `Missed call / inbound phone ring on line ${dialWhom}. Call SID: ${callSid}`,
      external_lead_id: callSid,
      priority: "Urgent",
      deal_value: 3000
    },
    headers: req.headers,
    options: {
      priority: "Urgent",
      dedupeAction: "merge"
    }
  });

  // Return standard TwiML if requested or JSON
  if (req.headers["user-agent"]?.includes("Twilio") || req.query.twiml) {
    res.type("text/xml");
    return res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>Thank you for calling. Our sales team has been notified and will call you back immediately.</Say></Response>`);
  }

  return res.status(200).json({
    success: true,
    message: "Call lead captured and assigned with Urgent priority.",
    leadId: result.leadId
  });
});

// ==============================================================================
// 7. INDIAMART BUY-LEAD PUSH API: POST /api/webhooks/indiamart
// ==============================================================================
router.post("/indiamart", async (req, res) => {
  const body = req.body || {};
  const name = body.SENDER_NAME || body.sender_name || body.name || "IndiaMART Buyer";
  const phone = body.SENDER_MOBILE || body.sender_mobile || body.mobile || body.SENDER_MOBILE_ALT || "";
  const email = body.SENDER_EMAIL || body.sender_email || body.email || "";
  const company = body.SENDER_COMPANY || body.sender_company || body.company || "IndiaMART Trade Prospect";
  const message = body.ENQ_MESSAGE || body.QUERY_MESSAGE || body.query_message || body.message || body.SUBJECT || body.PRODUCT_NAME || "Inquiry from IndiaMART";
  const city = body.SENDER_CITY || body.GLUSR_USR_CITY || body.city || body.SENDER_STATE || body.GLUSR_USR_STATE || "India";
  const externalLeadId = body.QUERY_ID || body.query_id || `im_${Date.now()}`;

  const result = await ingestLead({
    connectionId: "conn_indiamart",
    source: "IndiaMART",
    payload: {
      name,
      phone,
      email,
      company,
      message,
      city,
      external_lead_id: externalLeadId,
      campaign_name: body.PRODUCT_NAME || "IndiaMART BuyLead Push",
      priority: "High",
      deal_value: 25000
    },
    headers: req.headers,
    options: {
      defaultCountry: "IN",
      dedupeAction: "merge"
    }
  });

  return res.status(200).json({
    success: true,
    message: "IndiaMART lead successfully ingested and routed.",
    leadId: result.leadId
  });
});

// ==============================================================================
// 8. JUSTDIAL LEAD SYNC API: POST & GET /api/webhooks/justdial
// ==============================================================================
router.all("/justdial", async (req, res) => {
  const data = req.method === "POST" ? (req.body || {}) : req.query;
  const name = data.name || data.caller_name || data.lead_name || "Justdial Lead";
  const phone = data.mobile || data.phone || data.lead_mobile || "";
  const email = data.email || "";
  const city = data.city || data.area || "India";
  const category = data.category || data.search_term || data.pincode ? `Enquiry (${data.category || data.pincode})` : "Justdial Inbound";
  const externalLeadId = data.leadid || data.lead_id || `jd_${Date.now()}`;

  const result = await ingestLead({
    connectionId: "conn_justdial",
    source: "Justdial",
    payload: {
      name,
      phone,
      email,
      company: data.company || "Justdial Inbound Prospect",
      city,
      message: `Enquiry for ${category} in ${city}`,
      external_lead_id: externalLeadId,
      campaign_name: category,
      priority: "High",
      deal_value: 20000
    },
    headers: req.headers,
    options: {
      defaultCountry: "IN",
      dedupeAction: "merge"
    }
  });

  return res.status(200).json({
    success: true,
    message: "Justdial lead captured and assigned successfully.",
    leadId: result.leadId
  });
});

// ==============================================================================
// 4. EMBEDDABLE WEBSITE FORM AUTO-CAPTURE SCRIPT (GET /api/webhooks/embed.js)
// ==============================================================================
router.get("/embed.js", (req, res) => {
  res.type("application/javascript");
  res.send(`
(function() {
  console.log("[LeadFlow] Initializing 60-Second Form Auto-Capture...");
  var scriptTag = document.currentScript;
  var connectionId = (scriptTag && scriptTag.getAttribute("data-connection-id")) || "conn_website_embed";
  var endpoint = (scriptTag && scriptTag.getAttribute("data-endpoint")) || window.location.origin + "/api/webhooks/leads/" + connectionId;

  function handleFormSubmit(e) {
    var form = e.target;
    if (form.getAttribute("data-leadflow-ignore")) return;

    var formData = new FormData(form);
    var payload = {};
    formData.forEach(function(value, key) {
      payload[key] = value;
    });

    // Check honeypot
    if (payload._hp_trap) return;

    // Attach current page attribution
    payload.landing_page = window.location.href;
    payload.referrer = document.referrer;

    // Dispatch beacon or fetch
    try {
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).catch(function(err) { console.error("[LeadFlow Capture] Fetch error:", err); });
    } catch(err) {}
  }

  window.addEventListener("DOMContentLoaded", function() {
    var forms = document.querySelectorAll("form");
    forms.forEach(function(f) {
      f.addEventListener("submit", handleFormSubmit);
    });
  });
})();
  `);
});

export default router;
