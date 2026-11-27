import express from "express";
import { store } from "../store/index.js";
import { ingestLead } from "../services/leadIngestionPipeline.js";
import { hmacSha256, timingSafeEqualWeb } from "../utils/crypto.js";

const router = express.Router();

// ==============================================================================
// 1. UNIVERSAL WEBHOOK: POST /api/webhooks/leads/:connection_id
// Authenticated via URL secret query (?token=...) or X-LeadIQ-Key header
// Accepts both JSON and application/x-www-form-urlencoded
// ==============================================================================
router.post("/leads/:connection_id", async (req, res) => {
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

  // Spam Honeypot Detection (Plain HTML form embeds)
  if (req.body._hp_trap || req.body.honeypot || req.body._bot_check) {
    return res.status(200).json({
      success: true,
      message: "Submission acknowledged (spam filter active)."
    });
  }

  const payload = req.body || {};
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

  const configuredToken = store.getSettings()?.metaVerifyToken || "leadflow_meta_verify_secret_2026";

  if (mode === "subscribe" && token === configuredToken) {
    return res.status(200).send(challenge);
  }
  return res.status(403).send("Verification token mismatch");
});

router.post("/meta", async (req, res) => {
  const settings = store.getSettings();
  const signature = req.headers["x-hub-signature-256"];

  // Webhook Signature verification via Web Crypto HMAC-SHA256 if secret configured
  if (settings?.metaAppSecret && signature) {
    const rawBodyString = JSON.stringify(req.body);
    const expectedSig = "sha256=" + await hmacSha256(settings.metaAppSecret, rawBodyString);
    if (!timingSafeEqualWeb(signature, expectedSig)) {
      return res.status(401).json({ error: "Invalid Meta HMAC signature." });
    }
  }

  const entries = req.body.entry || [];
  for (const entry of entries) {
    const changes = entry.changes || [];
    for (const change of changes) {
      if (change.field === "leadgen") {
        const val = change.value;
        const matchedSource = store.findSocialSourceByFormId(val.form_id) || store.findSocialSourceByPageId(val.page_id);
        const orgId = matchedSource?.org_id || "default_tenant";

        await ingestLead({
          connectionId: "conn_facebook_leads",
          source: "Facebook & Instagram Lead Ads",
          payload: {
            lead_id: val.leadgen_id,
            form_id: val.form_id,
            page_id: val.page_id,
            ad_id: val.ad_id,
            campaign_id: val.campaign_id,
            name: val.full_name || val.name || `Meta Lead #${val.leadgen_id}`,
            email: val.email || `lead_${val.leadgen_id}@meta-leads.com`,
            phone: val.phone_number || val.phone || "",
            company: val.company_name || "Social Prospect"
          },
          headers: req.headers,
          options: { orgId }
        });

        if (matchedSource) {
          store.incrementSocialSourceLead(matchedSource.id);
        }
      }
    }
  }

  return res.status(200).send("EVENT_RECEIVED");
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
    return res.status(400).json({ error: "No caller phone number detected in payload" });
  }

  const result = await ingestLead({
    connectionId: "conn_call_to_lead",
    source: "Missed Call / IVR",
    payload: {
      name: body.CallerName || `Caller (${callerNumber.slice(-4)})`,
      phone: callerNumber,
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
