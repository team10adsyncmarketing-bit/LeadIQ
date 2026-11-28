import express from "express";
import { store } from "../store/index.js";
import { requireAuth, requireOrgAdmin } from "../middleware/auth.js";
import {
  dbEnsureOrg,
  dbUpsertIntegration,
  dbDisconnectIntegration
} from "../db/repository.js";
import { exotelCredentialsSchema, publicLeadSchema } from "../utils/validation.js";
import {
  encryptTokenAES,
  hmacSha256,
  timingSafeEqualWeb,
  signOAuthState,
  verifyOAuthState
} from "../utils/crypto.js";
import { ingestLead } from "../services/leadIngestionPipeline.js";
import {
  getProviderCatalog,
  checkPlatformCredentials,
  buildOAuthAuthorizeUrl,
  exchangeOAuthCode,
  fetchMetaPagesAndForms,
  subscribeMetaPageToLeadgen,
  syncMetaHistoricalLeads,
  listGoogleAdsCustomers,
  syncGoogleAdsLeads,
  listGoogleSpreadsheets,
  fetchWhatsAppBusinessAssets,
  listWhatsAppTemplates,
  sendWhatsAppMessage,
  validateExotelCredentials,
  processQueuedWebhookEvent,
  generateDefaultGoogleAdsWebhookSecret
} from "../services/providerSyncService.js";

const privyrRouter = express.Router();
export const publicLeadsRouter = express.Router();

const publicRateLimit = new Map();

function getPublicAppUrl(req) {
  const configured = (process.env.APP_PUBLIC_URL || "").trim().replace(/\/$/, "");
  if (configured) return configured;
  const host = req.get("host") || "localhost:5000";
  const protocol = req.protocol || "http";
  return `${protocol}://${host}`;
}

function getFrontendRedirectBase() {
  const rawAppUrl = (process.env.FRONTEND_URL || process.env.APP_PUBLIC_URL || "").trim().replace(/\/$/, "");
  if (!rawAppUrl || rawAppUrl === "http://localhost:5000") {
    return "http://localhost:5173";
  }
  return rawAppUrl;
}

function sanitizeIntegrationForBrowser(integration) {
  if (!integration) return null;
  const config = { ...(integration.config || {}) };
  // Never leak encrypted page tokens or secret keys unnecessarily; keep non-secret metadata
  delete config.encryptedPageTokens;
  if (Array.isArray(config.availablePages)) {
    config.availablePages = config.availablePages.map(p => ({
      id: p.id,
      name: p.name,
      category: p.category,
      forms: p.forms || []
    }));
  }
  return {
    ...integration,
    config
  };
}

// =============================================================================
// 1. LIST ALL PRIVYR-STYLE INTEGRATION CARDS FOR ORGANIZATION
// =============================================================================
privyrRouter.get("/", requireAuth, async (req, res) => {
  const orgId = req.auth.organizationId;
  const org = store.ensureOrganization(orgId);
  await dbEnsureOrg(org);
  const existing = store.listIntegrations(orgId);
  const orgLeads = store.getLeadsForOrg(orgId);
  const baseUrl = getPublicAppUrl(req);

  const cards = [];
  for (const meta of getProviderCatalog()) {
    let record = existing.find(i => i.provider === meta.provider) || null;

    if (meta.provider === "website" && !record) {
      record = store.upsertIntegration(orgId, "website", {
        status: "connected",
        display_name: "Website Forms & Generic Webhooks",
        external_account_id: org.public_key,
        config: {
          publicKey: org.public_key,
          endpointUrl: `${baseUrl}/api/public/leads/${org.public_key}`,
          defaultAssignment: { mode: "round_robin" }
        }
      });
      await dbUpsertIntegration(orgId, record);
    }

    if (meta.provider === "google_ads" && record && !record.config?.webhookKey) {
      record = store.upsertIntegration(orgId, "google_ads", {
        config: {
          ...record.config,
          webhookKey: generateDefaultGoogleAdsWebhookSecret()
        }
      });
      await dbUpsertIntegration(orgId, record);
    }

    const creds = checkPlatformCredentials(meta.provider);
    const recentLeads = orgLeads
      .filter(l => l.source_provider === meta.provider || (meta.provider === "website" && !l.source_provider && l.source === "Website"))
      .slice(0, 5)
      .map(l => ({
        id: l.id,
        name: l.name,
        phone: l.phone,
        email: l.email,
        source: l.source,
        campaign: l.campaign_name || l.sourceCampaign,
        createdAt: l.createdAt || l.created_at
      }));

    let approvalNote = null;
    if (!meta.comingSoon && !creds.configured) {
      approvalNote = "Pending platform approval: server app credentials not yet configured.";
    } else if (meta.provider === "google_ads" && !creds.developerTokenApproved) {
      approvalNote = "Google Ads Developer Token pending approval — Lead Form webhook mode is ready.";
    }

    const sanitized = sanitizeIntegrationForBrowser(record);
    const googleWebhookKey = record?.config?.webhookKey || generateDefaultGoogleAdsWebhookSecret();

    cards.push({
      ...meta,
      integration: sanitized,
      status: meta.comingSoon ? "coming_soon" : (record?.status || "disconnected"),
      displayName: record?.display_name || meta.name,
      lastSyncedAt: record?.last_synced_at || null,
      lastError: record?.last_error || null,
      sources: record?.sources || [],
      recentLeads,
      platformConfigured: creds.configured,
      approvalNote,
      websiteEndpoint: meta.provider === "website" ? `${baseUrl}/api/public/leads/${org.public_key}` : null,
      websiteSigningSecret: meta.provider === "website" && req.auth?.isAdmin ? org.webhook_signing_secret : null,
      googleAdsWebhookUrl: meta.provider === "google_ads" ? `${baseUrl}/api/webhooks/google-ads` : null,
      googleAdsWebhookKey: meta.provider === "google_ads" ? googleWebhookKey : null
    });
  }

  return res.json({
    success: true,
    organization: {
      id: org.id,
      name: org.name,
      publicKey: org.public_key,
      defaultCountry: org.default_country
    },
    isAdmin: Boolean(req.auth?.isAdmin),
    cards
  });
});

// =============================================================================
// 2. START OAUTH CONNECT FLOW (SIGNED SHORT-LIVED STATE)
// =============================================================================
privyrRouter.get("/:provider/connect", requireAuth, requireOrgAdmin, async (req, res) => {
  const { provider } = req.params;
  const orgId = req.auth.organizationId;
  const baseUrl = getPublicAppUrl(req);
  const redirectUri = `${baseUrl}/api/integrations/${provider}/callback`;

  const creds = checkPlatformCredentials(provider);
  if (!creds.configured) {
    store.upsertIntegration(orgId, provider, {
      status: "pending_approval",
      last_error: `Pending platform approval: ${provider} OAuth credentials are not configured yet.`
    });
    return res.status(200).json({
      success: false,
      pendingApproval: true,
      status: "pending_approval",
      message: `Pending platform approval: ${provider} app credentials are awaiting configuration in server secrets.`
    });
  }

  const state = await signOAuthState({
    organization_id: orgId,
    user_id: req.auth.userId,
    provider
  });

  const authUrl = buildOAuthAuthorizeUrl(provider, redirectUri, state);
  if (!authUrl) {
    return res.status(400).json({ success: false, error: `Unsupported OAuth provider: ${provider}` });
  }

  if (req.query.redirect === "1") {
    return res.redirect(authUrl);
  }
  return res.json({ success: true, authUrl, mode: "live" });
});

// =============================================================================
// 3. OAUTH CALLBACK (VERIFY SIGNED STATE, ENCRYPT TOKENS, FETCH RESOURCES)
// =============================================================================
privyrRouter.get("/:provider/callback", async (req, res) => {
  const { provider } = req.params;
  const { code, state, error: oauthErr, error_description } = req.query;
  const frontendBase = getFrontendRedirectBase();

  if (oauthErr) {
    return res.redirect(`${frontendBase}/integrations?error=${encodeURIComponent(error_description || oauthErr)}`);
  }

  const verifiedState = await verifyOAuthState(state);
  if (!verifiedState || verifiedState.provider !== provider) {
    return res.status(403).send("Invalid or expired OAuth state signature. Please restart Connect.");
  }

  const orgId = verifiedState.organization_id || "default_tenant";
  const baseUrl = getPublicAppUrl(req);
  const redirectUri = `${baseUrl}/api/integrations/${provider}/callback`;

  try {
    const exchanged = await exchangeOAuthCode(provider, String(code || ""), redirectUri);
    const configUpdates = {
      defaultAssignment: { mode: "round_robin" }
    };

    if (provider === "meta") {
      try {
        const pages = await fetchMetaPagesAndForms(exchanged.accessToken);
        const encryptedPageTokens = {};
        for (const p of pages) {
          encryptedPageTokens[p.id] = await encryptTokenAES(p.pageAccessToken);
        }
        configUpdates.availablePages = pages.map(p => ({
          id: p.id,
          name: p.name,
          category: p.category,
          forms: p.forms
        }));
        configUpdates.encryptedPageTokens = encryptedPageTokens;
      } catch (err) {
        configUpdates.resourceNote = err.message;
      }
    } else if (provider === "google_ads") {
      const custRes = await listGoogleAdsCustomers(exchanged.accessToken);
      configUpdates.availableCustomers = custRes.customers || [];
      configUpdates.developerTokenNote = custRes.note || null;
      configUpdates.webhookKey = generateDefaultGoogleAdsWebhookSecret();
    } else if (provider === "google_sheets") {
      try {
        configUpdates.availableSpreadsheets = await listGoogleSpreadsheets(exchanged.accessToken);
      } catch (err) {
        configUpdates.resourceNote = err.message;
      }
    } else if (provider === "whatsapp") {
      const waAssets = await fetchWhatsAppBusinessAssets(exchanged.accessToken);
      configUpdates.availableWabas = waAssets.wabas || [];
      if (waAssets.wabas?.[0]) {
        configUpdates.wabaId = waAssets.wabas[0].wabaId;
        const firstPhone = waAssets.wabas[0].phoneNumbers?.[0];
        if (firstPhone) {
          configUpdates.phoneNumberId = firstPhone.id;
          configUpdates.displayPhoneNumber = firstPhone.display_phone_number;
        }
      }
    }

    const integration = store.upsertIntegration(orgId, provider, {
      status: "connected",
      display_name: exchanged.displayName,
      external_account_id: exchanged.externalAccountId,
      connected_by: verifiedState.user_id,
      last_synced_at: new Date().toISOString(),
      last_error: null,
      config: configUpdates
    });

    const tokenRec = {
      encrypted_access_token: await encryptTokenAES(exchanged.accessToken),
      encrypted_refresh_token: exchanged.refreshToken ? await encryptTokenAES(exchanged.refreshToken) : null,
      expires_at: exchanged.expiresAt,
      scopes: exchanged.scopes || []
    };
    store.setIntegrationTokens(orgId, integration.id, tokenRec);
    await dbUpsertIntegration(orgId, integration, tokenRec);

    return res.redirect(`${frontendBase}/integrations?connected=${encodeURIComponent(provider)}&integrationId=${encodeURIComponent(integration.id)}`);
  } catch (err) {
    const failedInt = store.upsertIntegration(orgId, provider, {
      status: "error",
      last_error: err.message || "OAuth authorization failed"
    });
    await dbUpsertIntegration(orgId, failedInt);
    return res.redirect(`${frontendBase}/integrations?error=${encodeURIComponent(err.message || "OAuth failed")}`);
  }
});

// =============================================================================
// 4. SELECT RESOURCES (PAGES, FORMS, CUSTOMERS, SHEETS, WABA)
// =============================================================================
privyrRouter.post("/:provider/select-resources", requireAuth, requireOrgAdmin, async (req, res) => {
  const { provider } = req.params;
  const orgId = req.auth.organizationId;
  const integration = store.getIntegration(orgId, provider);
  if (!integration) {
    return res.status(404).json({ success: false, error: "Integration not found" });
  }

  try {
    if (provider === "meta") {
      const { pageIds = [], formIds = [], runBackfill = true } = req.body || {};
      const availPages = integration.config?.availablePages || [];
      const encTokens = integration.config?.encryptedPageTokens || {};
      const selectedSources = [];

      for (const pid of pageIds) {
        const page = availPages.find(p => p.id === pid);
        const encPageTok = encTokens[pid];
        if (encPageTok) {
          const { decryptTokenAES } = await import("../utils/crypto.js");
          const plainPageTok = await decryptTokenAES(encPageTok);
          if (plainPageTok) {
            await subscribeMetaPageToLeadgen(pid, plainPageTok);
          }
        }
        const pageForms = (page?.forms || []).filter(f => !formIds.length || formIds.includes(f.id));
        if (pageForms.length > 0) {
          for (const f of pageForms) {
            selectedSources.push(store.upsertLeadSource(orgId, {
              integration_id: integration.id,
              provider: "meta",
              external_page_id: pid,
              external_form_id: f.id,
              name: `${page?.name || pid} – ${f.name}`,
              config: { encrypted_page_token: encPageTok || null }
            }));
          }
        } else {
          selectedSources.push(store.upsertLeadSource(orgId, {
            integration_id: integration.id,
            provider: "meta",
            external_page_id: pid,
            external_form_id: null,
            name: page?.name || `Page ${pid}`,
            config: { encrypted_page_token: encPageTok || null }
          }));
        }
      }

      let backfillResult = { imported: 0 };
      if (runBackfill) {
        backfillResult = await syncMetaHistoricalLeads(orgId, integration).catch(() => ({ imported: 0 }));
      }
      return res.json({ success: true, sources: selectedSources, backfill: backfillResult });
    }

    if (provider === "google_ads") {
      const { customerIds = [], loginCustomerId = null } = req.body || {};
      const updated = store.upsertIntegration(orgId, "google_ads", {
        config: { selectedCustomerIds: customerIds, loginCustomerId }
      });
      await dbUpsertIntegration(orgId, updated);
      return res.json({ success: true, integration: sanitizeIntegrationForBrowser(updated) });
    }

    if (provider === "google_sheets") {
      const { spreadsheetId, spreadsheetName, sheetName = "Sheet1", columnMapping } = req.body || {};
      const updated = store.upsertIntegration(orgId, "google_sheets", {
        config: {
          spreadsheetId,
          spreadsheetName,
          sheetName,
          columnMapping: columnMapping || ["createdAt", "name", "phone", "email", "company", "source", "campaign_name", "status"]
        }
      });
      await dbUpsertIntegration(orgId, updated);
      return res.json({ success: true, integration: sanitizeIntegrationForBrowser(updated) });
    }

    if (provider === "whatsapp") {
      const { wabaId, phoneNumberId, displayPhoneNumber, accessToken } = req.body || {};
      const updated = store.upsertIntegration(orgId, "whatsapp", {
        status: "connected",
        display_name: displayPhoneNumber ? `WhatsApp (${displayPhoneNumber})` : "WhatsApp Business",
        external_account_id: phoneNumberId || wabaId,
        config: { wabaId, phoneNumberId, displayPhoneNumber }
      });
      let tokenRec = null;
      if (accessToken) {
        tokenRec = {
          encrypted_access_token: await encryptTokenAES(accessToken),
          scopes: ["whatsapp_business_management", "whatsapp_business_messaging"]
        };
        store.setIntegrationTokens(orgId, updated.id, tokenRec);
      }
      await dbUpsertIntegration(orgId, updated, tokenRec);
      return res.json({ success: true, integration: sanitizeIntegrationForBrowser(updated) });
    }

    return res.status(400).json({ success: false, error: `Resource selection not applicable for ${provider}` });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// =============================================================================
// 5. SYNC NOW, UPDATE ASSIGNMENT SETTINGS, DISCONNECT, COMING SOON INTEREST
// =============================================================================
privyrRouter.post("/:provider/sync", requireAuth, requireOrgAdmin, async (req, res) => {
  const { provider } = req.params;
  const orgId = req.auth.organizationId;
  const integration = store.getIntegration(orgId, provider);
  if (!integration || integration.status !== "connected") {
    return res.status(400).json({ success: false, error: `${provider} is not connected.` });
  }

  try {
    let result = { imported: 0 };
    if (provider === "meta") result = await syncMetaHistoricalLeads(orgId, integration);
    else if (provider === "google_ads") result = await syncGoogleAdsLeads(orgId, integration);
    else {
      store.upsertIntegration(orgId, provider, { last_synced_at: new Date().toISOString() });
    }
    return res.json({ success: true, ...result });
  } catch (err) {
    store.upsertIntegration(orgId, provider, { last_error: err.message });
    return res.status(500).json({ success: false, error: err.message });
  }
});

privyrRouter.patch("/:provider/settings", requireAuth, requireOrgAdmin, async (req, res) => {
  const { provider } = req.params;
  const orgId = req.auth.organizationId;
  const { defaultAssignment } = req.body || {};
  const updated = store.upsertIntegration(orgId, provider, {
    config: { defaultAssignment }
  });
  await dbUpsertIntegration(orgId, updated);
  res.json({ success: true, integration: sanitizeIntegrationForBrowser(updated) });
});

privyrRouter.post("/:provider/disconnect", requireAuth, requireOrgAdmin, async (req, res) => {
  const { provider } = req.params;
  const orgId = req.auth.organizationId;
  const updated = store.disconnectIntegration(orgId, provider);
  if (!updated) {
    return res.status(404).json({ success: false, error: "Integration not found" });
  }
  await dbDisconnectIntegration(orgId, updated.id);
  res.json({ success: true, integration: sanitizeIntegrationForBrowser(updated) });
});

privyrRouter.post("/:provider/interest", requireAuth, async (req, res) => {
  const { provider } = req.params;
  const orgId = req.auth.organizationId;
  const updated = store.upsertIntegration(orgId, provider, {
    config: { notifyRequested: true, notifyRequestedAt: new Date().toISOString(), requestedBy: req.auth.userId }
  });
  await dbUpsertIntegration(orgId, updated);
  res.json({ success: true, integration: sanitizeIntegrationForBrowser(updated), message: `We'll notify you when ${provider} launches.` });
});

// =============================================================================
// 6. EXOTEL PER-TENANT TEST & CONNECT
// =============================================================================
privyrRouter.post("/exotel/test", requireAuth, requireOrgAdmin, async (req, res) => {
  const parsed = exotelCredentialsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid Exotel credentials" });
  }
  try {
    const result = await validateExotelCredentials(parsed.data);
    res.json({ success: true, ...result, message: "Exotel credentials verified." });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

privyrRouter.post("/exotel/connect", requireAuth, requireOrgAdmin, async (req, res) => {
  const orgId = req.auth.organizationId;
  const parsed = exotelCredentialsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid Exotel credentials" });
  }
  const { apiKey, apiToken, accountSid, subdomain, virtualNumber } = parsed.data;
  try {
    await validateExotelCredentials({ apiKey, apiToken, accountSid, subdomain });
    const integration = store.upsertIntegration(orgId, "exotel", {
      status: "connected",
      display_name: `Exotel (${virtualNumber || accountSid})`,
      external_account_id: accountSid,
      connected_by: req.auth.userId,
      last_synced_at: new Date().toISOString(),
      last_error: null,
      config: { accountSid, subdomain, virtualNumber }
    });
    const tokenRec = {
      encrypted_access_token: await encryptTokenAES(JSON.stringify({ apiKey, apiToken, accountSid, subdomain, virtualNumber })),
      scopes: ["voice_calls"]
    };
    store.setIntegrationTokens(orgId, integration.id, tokenRec);
    await dbUpsertIntegration(orgId, integration, tokenRec);
    res.json({ success: true, integration: sanitizeIntegrationForBrowser(integration) });
  } catch (err) {
    const failedInt = store.upsertIntegration(orgId, "exotel", { status: "error", last_error: err.message });
    await dbUpsertIntegration(orgId, failedInt);
    res.status(400).json({ success: false, error: err.message });
  }
});

// =============================================================================
// 7. FAILED / DEAD-LETTER WEBHOOK EVENTS & RETRY
// =============================================================================
privyrRouter.get("/events/failed", requireAuth, requireOrgAdmin, (req, res) => {
  const orgId = req.auth.organizationId;
  const events = store.listWebhookEvents(orgId, { status: ["failed", "dead_letter"] });
  res.json({ success: true, events });
});

privyrRouter.post("/events/:id/retry", requireAuth, requireOrgAdmin, async (req, res) => {
  const orgId = req.auth.organizationId;
  const ev = store.getWebhookEventById(orgId, req.params.id);
  if (!ev) {
    return res.status(404).json({ success: false, error: "Webhook event not found" });
  }
  const outcome = await processQueuedWebhookEvent(ev.id);
  res.json({ success: outcome.ok, ...outcome });
});

// =============================================================================
// 8. DOWNLOADABLE WORDPRESS PLUGIN FOR WEBSITE FORMS
// =============================================================================
privyrRouter.get("/website/wordpress-plugin.php", requireAuth, (req, res) => {
  const orgId = req.auth?.organizationId || "default_tenant";
  const org = store.ensureOrganization(orgId);
  const endpoint = `${getPublicAppUrl(req)}/api/public/leads/${org.public_key}`;
  const php = `<?php
/**
 * Plugin Name: LeadIQ Website Forms Connector
 * Description: Automatically sends Elementor, Contact Form 7, and WPForms submissions to LeadIQ CRM.
 * Version: 1.0.0
 */
if (!defined('ABSPATH')) exit;

define('LEADIQ_WEBHOOK_URL', '${endpoint}');

add_action('wpcf7_mail_sent', function($contact_form) {
  $submission = WPCF7_Submission::get_instance();
  if (!$submission) return;
  $data = $submission->get_posted_data();
  wp_remote_post(LEADIQ_WEBHOOK_URL, array(
    'headers' => array('Content-Type' => 'application/json'),
    'body'    => wp_json_encode(array(
      'name'    => $data['your-name'] ?? ($data['name'] ?? 'WordPress Lead'),
      'email'   => $data['your-email'] ?? ($data['email'] ?? ''),
      'phone'   => $data['your-phone'] ?? ($data['phone'] ?? ''),
      'message' => $data['your-message'] ?? ($data['message'] ?? ''),
      'source'  => 'WordPress'
    )),
    'timeout' => 5
  ));
});
`;
  res.setHeader("Content-Type", "application/x-httpd-php");
  res.setHeader("Content-Disposition", 'attachment; filename="leadiq-website-forms.php"');
  res.status(200).send(php);
});

// =============================================================================
// 9. WHATSAPP LEAD CHAT HISTORY, TEMPLATES & SEND COMPOSER
// =============================================================================
privyrRouter.get("/whatsapp/messages/:leadId", requireAuth, (req, res) => {
  const orgId = req.auth.organizationId;
  const messages = store.listWhatsappMessages(orgId, req.params.leadId);
  const lastInbound = [...messages].reverse().find(m => m.direction === "inbound");
  const windowOpen = Boolean(lastInbound && (Date.now() - new Date(lastInbound.created_at).getTime()) < 24 * 3600 * 1000);
  res.json({ success: true, messages, windowOpen });
});

privyrRouter.get("/whatsapp/templates", requireAuth, async (req, res) => {
  const orgId = req.auth.organizationId;
  const result = await listWhatsAppTemplates(orgId);
  res.json({ success: true, ...result });
});

privyrRouter.post("/whatsapp/send", requireAuth, async (req, res) => {
  const orgId = req.auth.organizationId;
  const { leadId, phone, type = "text", text, templateName, languageCode } = req.body || {};
  if (!phone) {
    return res.status(400).json({ success: false, error: "Recipient phone number is required." });
  }
  if (type === "text" && (!text || !String(text).trim())) {
    return res.status(400).json({ success: false, error: "Message text cannot be empty." });
  }
  if (type === "template" && !templateName) {
    return res.status(400).json({ success: false, error: "Template name is required outside the 24-hour window." });
  }
  try {
    const saved = await sendWhatsAppMessage(orgId, { leadId, phone, type, text, templateName, languageCode });
    res.json({ success: true, message: saved });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// =============================================================================
// 10. PUBLIC WEBSITE FORMS ENDPOINT: POST /api/public/leads/:orgPublicKey
// =============================================================================
publicLeadsRouter.post("/leads/:orgPublicKey", async (req, res) => {
  const { orgPublicKey } = req.params;
  const org = store.getOrganizationByPublicKey(orgPublicKey);
  if (!org) {
    return res.status(404).json({ success: false, error: "Invalid organization public key." });
  }

  const body = req.body || {};

  // Honeypot check (silent accept for bots)
  if (body._hp_trap || body.honeypot || body._bot_check) {
    return res.status(200).json({ success: true, status: "ignored_bot" });
  }

  const parsed = publicLeadSchema.safeParse(body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: parsed.error.issues[0]?.message || "Validation error"
    });
  }

  // Per-org public rate limiting (60 req/min)
  const now = Date.now();
  const bucket = (publicRateLimit.get(org.id) || []).filter(t => now - t < 60000);
  if (bucket.length >= 60) {
    return res.status(429).json({ success: false, error: "Rate limit exceeded for organization." });
  }
  bucket.push(now);
  publicRateLimit.set(org.id, bucket);

  // Optional rotating signing secret verification
  const providedSig = req.headers["x-webhook-signature"];
  if (providedSig && org.webhook_signing_secret) {
    const raw = req.rawBody || JSON.stringify(body);
    const expected = await hmacSha256(org.webhook_signing_secret, raw);
    if (!timingSafeEqualWeb(String(providedSig), expected)) {
      return res.status(401).json({ success: false, error: "Invalid webhook signature." });
    }
  }

  // Strict input validation (name or email or phone required; valid email/phone if present)
  const name = body.name || body.full_name || body.fullName || [body.first_name, body.last_name].filter(Boolean).join(" ");
  const phone = body.phone || body.phone_number || body.mobile || body.tel || "";
  const email = body.email || body.email_address || "";

  if (!name && !phone && !email) {
    return res.status(400).json({ success: false, error: "Validation error: provide at least name, phone, or email." });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
    return res.status(400).json({ success: false, error: "Validation error: invalid email format." });
  }
  if (phone && String(phone).replace(/[^\d]/g, "").length < 7) {
    return res.status(400).json({ success: false, error: "Validation error: phone number must contain at least 7 digits." });
  }

  const websiteInt = store.getIntegration(org.id, "website");
  const result = await ingestLead({
    connectionId: "conn_website_embed",
    source: body.source || "Website",
    payload: body,
    headers: req.headers,
    options: {
      orgId: org.id,
      sourceProvider: "website",
      integrationId: websiteInt?.id,
      isTest: Boolean(body.is_test || body.isTest)
    }
  });

  return res.status(result.statusCode || 200).json(result);
});

export default privyrRouter;
