import { store } from "../store/index.js";
import { encryptTokenAES, decryptTokenAES, generateSecureToken } from "../utils/crypto.js";
import { normalizePhoneE164 } from "../utils/phoneNormalizer.js";
import { ingestLead, registerPostIngestHook } from "./leadIngestionPipeline.js";
import { broadcastEvent } from "./socketService.js";
import {
  dbUpsertIntegration,
  dbSaveWebhookEvent,
  dbSaveWhatsappMessage
} from "../db/repository.js";

registerPostIngestHook((orgId, lead) => appendLeadToGoogleSheet(orgId, lead));

const GRAPH_VERSION = "v20.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export function getProviderCatalog() {
  return [
    {
      provider: "meta",
      name: "Facebook & Instagram Lead Ads",
      description: "Auto-sync instant lead form submissions from your Facebook Pages and Instagram Ads.",
      category: "Ads",
      authType: "oauth",
      comingSoon: false
    },
    {
      provider: "google_ads",
      name: "Google Ads Lead Forms",
      description: "Capture Search, YouTube & Discovery lead form extensions in real time.",
      category: "Ads",
      authType: "oauth",
      comingSoon: false
    },
    {
      provider: "website",
      name: "Website Forms",
      description: "Embed HTML/JS forms, WordPress plugin, or Zapier/Make webhooks on day one.",
      category: "Website",
      authType: "public_key",
      comingSoon: false
    },
    {
      provider: "whatsapp",
      name: "WhatsApp Business",
      description: "Connect Cloud API via Embedded Signup for two-way chats & lead capture.",
      category: "Messaging",
      authType: "oauth",
      comingSoon: false
    },
    {
      provider: "exotel",
      name: "Exotel Calling",
      description: "Click-to-call cloud telephony using your organization's Exotel credentials.",
      category: "Telephony",
      authType: "credentials",
      comingSoon: false
    },
    {
      provider: "google_sheets",
      name: "Google Sheets",
      description: "Automatically append every new CRM lead into your chosen Google Spreadsheet.",
      category: "Automation",
      authType: "oauth",
      comingSoon: false
    },
    {
      provider: "tiktok",
      name: "TikTok Lead Generation",
      description: "Direct TikTok Instant Forms sync for high-velocity social campaigns.",
      category: "Ads",
      authType: "oauth",
      comingSoon: true
    },
    {
      provider: "linkedin",
      name: "LinkedIn Lead Gen Forms",
      description: "B2B Sponsored Content & Message Ad lead form synchronization.",
      category: "Ads",
      authType: "oauth",
      comingSoon: true
    }
  ];
}

export function checkPlatformCredentials(provider) {
  switch (provider) {
    case "meta": {
      const appId = process.env.META_APP_ID || "";
      const appSecret = process.env.META_APP_SECRET || "";
      return {
        configured: Boolean(appId && appSecret),
        appId,
        appSecret,
        verifyToken: process.env.META_WEBHOOK_VERIFY_TOKEN || process.env.META_VERIFY_TOKEN || "leadflow_meta_verify_secret_2026"
      };
    }
    case "whatsapp": {
      const appId = process.env.WHATSAPP_APP_ID || process.env.META_APP_ID || "";
      const appSecret = process.env.WHATSAPP_APP_SECRET || process.env.META_APP_SECRET || "";
      return {
        configured: Boolean(appId && appSecret),
        appId,
        appSecret,
        verifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || process.env.META_WEBHOOK_VERIFY_TOKEN || "leadflow_whatsapp_verify_2026"
      };
    }
    case "google_ads": {
      const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
      const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";
      const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN || process.env.GOOGLE_DEVELOPER_TOKEN || "";
      return {
        configured: Boolean(clientId && clientSecret),
        clientId,
        clientSecret,
        developerToken,
        developerTokenApproved: Boolean(developerToken)
      };
    }
    case "google_sheets": {
      const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
      const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";
      return {
        configured: Boolean(clientId && clientSecret),
        clientId,
        clientSecret
      };
    }
    case "website":
    case "exotel":
      return { configured: true };
    default:
      return { configured: false };
  }
}

export function buildOAuthAuthorizeUrl(provider, redirectUri, signedState) {
  const creds = checkPlatformCredentials(provider);
  if (!creds.configured) return null;

  if (provider === "meta") {
    const params = new URLSearchParams({
      client_id: creds.appId,
      redirect_uri: redirectUri,
      state: signedState,
      response_type: "code",
      scope: "pages_show_list,pages_read_engagement,pages_manage_metadata,leads_retrieval"
    });
    return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params.toString()}`;
  }

  if (provider === "whatsapp") {
    const params = new URLSearchParams({
      client_id: creds.appId,
      redirect_uri: redirectUri,
      state: signedState,
      response_type: "code",
      scope: "whatsapp_business_management,whatsapp_business_messaging,business_management"
    });
    return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params.toString()}`;
  }

  if (provider === "google_ads") {
    const params = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: redirectUri,
      state: signedState,
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      scope: "https://www.googleapis.com/auth/adwords https://www.googleapis.com/auth/userinfo.email"
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  if (provider === "google_sheets") {
    const params = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: redirectUri,
      state: signedState,
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      scope: "https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/userinfo.email"
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  return null;
}

export async function exchangeOAuthCode(provider, code, redirectUri) {
  const creds = checkPlatformCredentials(provider);
  if (!creds.configured) {
    throw new Error(`Platform credentials for ${provider} are not configured in server secrets.`);
  }

  if (provider === "meta" || provider === "whatsapp") {
    const shortUrl = `${GRAPH_BASE}/oauth/access_token?` + new URLSearchParams({
      client_id: creds.appId,
      client_secret: creds.appSecret,
      redirect_uri: redirectUri,
      code
    }).toString();

    const shortRes = await fetch(shortUrl);
    const shortJson = await shortRes.json();
    if (!shortRes.ok || shortJson.error) {
      throw new Error(shortJson.error?.message || "Meta OAuth code exchange failed");
    }

    // Exchange for long-lived 60-day user token
    let accessToken = shortJson.access_token;
    let expiresIn = shortJson.expires_in || 5184000;
    const longUrl = `${GRAPH_BASE}/oauth/access_token?` + new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: creds.appId,
      client_secret: creds.appSecret,
      fb_exchange_token: shortJson.access_token
    }).toString();
    const longRes = await fetch(longUrl);
    const longJson = await longRes.json();
    if (longRes.ok && longJson.access_token) {
      accessToken = longJson.access_token;
      expiresIn = longJson.expires_in || expiresIn;
    }

    const meRes = await fetch(`${GRAPH_BASE}/me?fields=id,name&access_token=${encodeURIComponent(accessToken)}`);
    const meJson = await meRes.json();

    return {
      accessToken,
      refreshToken: null,
      expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
      externalAccountId: meJson.id || `${provider}_acct`,
      displayName: meJson.name || (provider === "whatsapp" ? "WhatsApp Business Account" : "Meta Business Account"),
      scopes: provider === "whatsapp"
        ? ["whatsapp_business_management", "whatsapp_business_messaging"]
        : ["pages_show_list", "pages_read_engagement", "pages_manage_metadata", "leads_retrieval"]
    };
  }

  if (provider === "google_ads" || provider === "google_sheets") {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code"
      }).toString()
    });
    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || tokenJson.error) {
      throw new Error(tokenJson.error_description || tokenJson.error || "Google OAuth code exchange failed");
    }

    let email = "";
    try {
      const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` }
      });
      const userJson = await userRes.json();
      email = userJson.email || "";
    } catch {
      // Optional userinfo
    }

    return {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token || null,
      expiresAt: new Date(Date.now() + (tokenJson.expires_in || 3600) * 1000).toISOString(),
      externalAccountId: email || `${provider}_google_acct`,
      displayName: email || (provider === "google_ads" ? "Google Ads Account" : "Google Sheets Account"),
      scopes: (tokenJson.scope || "").split(" ").filter(Boolean)
    };
  }

  throw new Error(`Unsupported OAuth provider: ${provider}`);
}

export async function refreshGoogleAccessToken(refreshToken) {
  const creds = checkPlatformCredentials("google_ads");
  if (!creds.configured || !refreshToken) {
    throw new Error("Missing Google OAuth credentials or refresh token.");
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      grant_type: "refresh_token"
    }).toString()
  });
  const json = await res.json();
  if (!res.ok || json.error || !json.access_token) {
    throw new Error(json.error_description || json.error || "Google token refresh failed");
  }
  return {
    accessToken: json.access_token,
    expiresAt: new Date(Date.now() + (json.expires_in || 3600) * 1000).toISOString()
  };
}

export async function getValidAccessToken(organizationId, integration) {
  const tokenRec = store.getIntegrationTokens(organizationId, integration.id);
  if (!tokenRec?.encrypted_access_token) return null;

  let accessToken = await decryptTokenAES(tokenRec.encrypted_access_token);
  if (!accessToken) return null;

  const expTs = tokenRec.expires_at ? new Date(tokenRec.expires_at).getTime() : 0;
  const needsRefresh = expTs && expTs - Date.now() < 5 * 60 * 1000;

  if (needsRefresh && (integration.provider === "google_ads" || integration.provider === "google_sheets") && tokenRec.encrypted_refresh_token) {
    const refreshToken = await decryptTokenAES(tokenRec.encrypted_refresh_token);
    if (refreshToken) {
      const refreshed = await refreshGoogleAccessToken(refreshToken);
      accessToken = refreshed.accessToken;
      store.setIntegrationTokens(organizationId, integration.id, {
        encrypted_access_token: await encryptTokenAES(accessToken),
        expires_at: refreshed.expiresAt
      });
    }
  }
  return accessToken;
}

// -----------------------------------------------------------------------------
// Meta Pages, Leadgen Subscription & Historical Sync
// -----------------------------------------------------------------------------
export async function fetchMetaPagesAndForms(userAccessToken) {
  const pagesRes = await fetch(
    `${GRAPH_BASE}/me/accounts?fields=id,name,access_token,category&access_token=${encodeURIComponent(userAccessToken)}`
  );
  const pagesJson = await pagesRes.json();
  if (!pagesRes.ok || pagesJson.error) {
    throw new Error(pagesJson.error?.message || "Unable to list Facebook Pages");
  }

  const pages = [];
  for (const page of pagesJson.data || []) {
    let forms = [];
    try {
      const formsRes = await fetch(
        `${GRAPH_BASE}/${page.id}/leadgen_forms?fields=id,name,status,leads_count&access_token=${encodeURIComponent(page.access_token)}`
      );
      const formsJson = await formsRes.json();
      if (formsRes.ok && Array.isArray(formsJson.data)) {
        forms = formsJson.data;
      }
    } catch {
      // Page may lack leads_retrieval approval yet
    }
    pages.push({
      id: page.id,
      name: page.name,
      category: page.category || "Page",
      pageAccessToken: page.access_token,
      forms
    });
  }
  return pages;
}

export async function subscribeMetaPageToLeadgen(pageId, pageAccessToken) {
  const res = await fetch(`${GRAPH_BASE}/${pageId}/subscribed_apps`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      subscribed_fields: "leadgen",
      access_token: pageAccessToken
    }).toString()
  });
  const json = await res.json();
  if (!res.ok || json.error || json.success === false) {
    throw new Error(json.error?.message || `Failed to subscribe Page ${pageId} to leadgen webhooks`);
  }
  return true;
}

function mapMetaFieldData(fieldData = []) {
  const mapped = {};
  for (const field of fieldData) {
    const key = String(field.name || "").toLowerCase();
    const val = Array.isArray(field.values) ? field.values[0] : field.value;
    if (!val) continue;
    if (key.includes("full_name") || key === "name") mapped.name = val;
    else if (key === "first_name") mapped.first_name = val;
    else if (key === "last_name") mapped.last_name = val;
    else if (key.includes("phone") || key.includes("mobile") || key.includes("whatsapp")) mapped.phone = val;
    else if (key.includes("email")) mapped.email = val;
    else if (key.includes("company") || key.includes("business")) mapped.company = val;
    else if (key.includes("city")) mapped.city = val;
    else mapped[key] = val;
  }
  return mapped;
}

export async function processMetaLeadgenId(organizationId, integration, leadgenId, pageId, formId) {
  const sourceRec = store.findLeadSourceByExternal("meta", pageId, formId);
  let accessToken = null;
  if (sourceRec?.config?.encrypted_page_token) {
    accessToken = await decryptTokenAES(sourceRec.config.encrypted_page_token);
  }
  if (!accessToken) {
    accessToken = await getValidAccessToken(organizationId, integration);
  }
  if (!accessToken) {
    throw new Error("No Meta access token available for organization.");
  }

  const res = await fetch(
    `${GRAPH_BASE}/${leadgenId}?fields=id,created_time,field_data,ad_id,ad_name,adset_id,campaign_id,campaign_name,form_id&access_token=${encodeURIComponent(accessToken)}`
  );
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error?.message || `Meta Graph API error fetching lead ${leadgenId}`);
  }

  const parsedFields = mapMetaFieldData(data.field_data || []);
  if (data.campaign_id) {
    store.upsertCampaign(organizationId, "meta", data.campaign_id, data.campaign_name || data.campaign_id);
  }

  return ingestLead({
    connectionId: "conn_facebook_leads",
    source: sourceRec?.name ? `Facebook – ${sourceRec.name}` : "Facebook Lead Ads",
    payload: {
      ...parsedFields,
      external_lead_id: data.id || leadgenId,
      form_id: data.form_id || formId,
      campaign_id: data.campaign_id || null,
      campaign_name: data.campaign_name || "Meta Lead Ads",
      ad_id: data.ad_id || null,
      created_time: data.created_time
    },
    options: {
      orgId: organizationId,
      sourceProvider: "meta",
      integrationId: integration?.id,
      leadSourceId: sourceRec?.id
    }
  });
}

export async function syncMetaHistoricalLeads(organizationId, integration) {
  const sources = store.listLeadSources(organizationId, integration.id).filter(s => s.enabled && s.external_form_id);
  const sinceTs = Math.floor((Date.now() - 30 * 24 * 60 * 60 * 1000) / 1000);
  let imported = 0;

  for (const src of sources) {
    const token = src.config?.encrypted_page_token
      ? await decryptTokenAES(src.config.encrypted_page_token)
      : await getValidAccessToken(organizationId, integration);
    if (!token) continue;

    let nextUrl = `${GRAPH_BASE}/${src.external_form_id}/leads?fields=id,created_time,field_data,ad_id,campaign_id,campaign_name,form_id&limit=50&access_token=${encodeURIComponent(token)}`;
    let pagesFetched = 0;
    while (nextUrl && pagesFetched < 5) {
      pagesFetched += 1;
      const res = await fetch(nextUrl);
      const json = await res.json();
      if (!res.ok || json.error) {
        throw new Error(json.error?.message || "Meta historical sync failed");
      }
      for (const item of json.data || []) {
        const createdSec = item.created_time ? Math.floor(new Date(item.created_time).getTime() / 1000) : sinceTs;
        if (createdSec < sinceTs) {
          nextUrl = null;
          break;
        }
        const parsedFields = mapMetaFieldData(item.field_data || []);
        const result = await ingestLead({
          connectionId: "conn_facebook_leads",
          source: `Facebook – ${src.name}`,
          payload: {
            ...parsedFields,
            external_lead_id: item.id,
            form_id: item.form_id || src.external_form_id,
            campaign_id: item.campaign_id || null,
            campaign_name: item.campaign_name || "Meta Lead Ads"
          },
          options: {
            orgId: organizationId,
            sourceProvider: "meta",
            integrationId: integration.id,
            leadSourceId: src.id
          }
        });
        if (result.success && !result.duplicate) imported += 1;
      }
      if (nextUrl) nextUrl = json.paging?.next || null;
    }
  }

  store.upsertIntegration(organizationId, "meta", {
    last_synced_at: new Date().toISOString(),
    last_error: null
  });
  return { imported };
}

// -----------------------------------------------------------------------------
// Google Ads Customer Listing & Sync
// -----------------------------------------------------------------------------
export async function listGoogleAdsCustomers(accessToken) {
  const creds = checkPlatformCredentials("google_ads");
  if (!creds.developerToken) {
    return {
      developerTokenMissing: true,
      customers: [],
      note: "GOOGLE_ADS_DEVELOPER_TOKEN is pending approval. Webhook lead delivery works right now."
    };
  }
  const res = await fetch("https://googleads.googleapis.com/v18/customers:listAccessibleCustomers", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": creds.developerToken
    }
  });
  const json = await res.json();
  if (!res.ok || json.error) {
    return {
      developerTokenMissing: false,
      customers: [],
      note: json.error?.message || "Unable to list Google Ads customers (developer token may be test-only)."
    };
  }
  const customers = (json.resourceNames || []).map(rn => {
    const id = rn.replace("customers/", "");
    return { id, name: `Google Ads Account ${id}` };
  });
  return { developerTokenMissing: false, customers, note: null };
}

export async function syncGoogleAdsLeads(organizationId, integration) {
  const creds = checkPlatformCredentials("google_ads");
  if (!creds.developerToken) {
    return {
      imported: 0,
      note: "Pending GOOGLE_ADS_DEVELOPER_TOKEN approval. Webhook lead delivery remains active."
    };
  }
  const accessToken = await getValidAccessToken(organizationId, integration);
  if (!accessToken) throw new Error("Google Ads token missing or expired.");
  const customerIds = integration.config?.selectedCustomerIds || [];
  const loginCustomerId = integration.config?.loginCustomerId || customerIds[0];
  let imported = 0;

  for (const custId of customerIds) {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": creds.developerToken,
      "Content-Type": "application/json"
    };
    if (loginCustomerId) headers["login-customer-id"] = String(loginCustomerId);

    const res = await fetch(`https://googleads.googleapis.com/v18/customers/${custId}/googleAds:searchStream`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: "SELECT lead_form_submission_data.id, lead_form_submission_data.campaign, lead_form_submission_data.lead_form_submission_fields, lead_form_submission_data.submission_date_time FROM lead_form_submission_data ORDER BY lead_form_submission_data.submission_date_time DESC LIMIT 50"
      })
    });
    if (!res.ok) continue;
    const chunks = await res.json();
    for (const chunk of Array.isArray(chunks) ? chunks : [chunks]) {
      for (const row of chunk.results || []) {
        const sub = row.leadFormSubmissionData;
        if (!sub) continue;
        const fields = {};
        for (const f of sub.leadFormSubmissionFields || []) {
          const t = String(f.fieldType || "").toLowerCase();
          if (t.includes("name")) fields.name = fields.name ? `${fields.name} ${f.fieldValue}` : f.fieldValue;
          else if (t.includes("phone")) fields.phone = f.fieldValue;
          else if (t.includes("email")) fields.email = f.fieldValue;
          else if (t.includes("company")) fields.company = f.fieldValue;
        }
        const result = await ingestLead({
          connectionId: "conn_universal_webhook",
          source: "Google Ads Lead Form",
          payload: {
            ...fields,
            external_lead_id: sub.id,
            campaign_id: sub.campaign || null,
            campaign_name: "Google Ads Campaign"
          },
          options: {
            orgId: organizationId,
            sourceProvider: "google_ads",
            integrationId: integration.id
          }
        });
        if (result.success && !result.duplicate) imported += 1;
      }
    }
  }
  store.upsertIntegration(organizationId, "google_ads", {
    last_synced_at: new Date().toISOString(),
    last_error: null
  });
  return { imported };
}

// -----------------------------------------------------------------------------
// Google Sheets Picker & Auto-Append
// -----------------------------------------------------------------------------
export async function listGoogleSpreadsheets(accessToken) {
  const res = await fetch(
    "https://www.googleapis.com/drive/v3/files?q=mimeType='application/vnd.google-apps.spreadsheet' and trashed=false&fields=files(id,name)&pageSize=25",
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const json = await res.json();
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || "Failed to list Google Spreadsheets");
  }
  return json.files || [];
}

export async function appendLeadToGoogleSheet(organizationId, lead) {
  const integration = store.getIntegration(organizationId, "google_sheets");
  if (!integration || integration.status !== "connected") return false;
  const spreadsheetId = integration.config?.spreadsheetId;
  if (!spreadsheetId) return false;

  const accessToken = await getValidAccessToken(organizationId, integration);
  if (!accessToken) return false;

  const sheetName = integration.config?.sheetName || "Sheet1";
  const columns = integration.config?.columnMapping || ["createdAt", "name", "phone", "email", "company", "source", "campaign_name", "status"];
  const row = columns.map(col => String(lead[col] ?? ""));

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(sheetName)}!A1:append?valueInputOption=USER_ENTERED`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ values: [row] })
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    store.upsertIntegration(organizationId, "google_sheets", {
      last_error: `Sheet append failed: ${errText.slice(0, 200)}`
    });
    return false;
  }
  store.upsertIntegration(organizationId, "google_sheets", {
    last_synced_at: new Date().toISOString(),
    last_error: null
  });
  return true;
}

// -----------------------------------------------------------------------------
// WhatsApp Business Cloud API
// -----------------------------------------------------------------------------
export async function fetchWhatsAppBusinessAssets(accessToken) {
  const res = await fetch(
    `${GRAPH_BASE}/me/businesses?fields=id,name,owned_whatsapp_business_accounts{id,name,phone_numbers{id,display_phone_number,verified_name}}&access_token=${encodeURIComponent(accessToken)}`
  );
  const json = await res.json();
  if (!res.ok || json.error) {
    return { wabas: [], note: json.error?.message || "Pending WhatsApp Business permissions approval" };
  }
  const wabas = [];
  for (const biz of json.data || []) {
    for (const waba of biz.owned_whatsapp_business_accounts?.data || []) {
      wabas.push({
        wabaId: waba.id,
        name: waba.name || biz.name,
        phoneNumbers: waba.phone_numbers?.data || []
      });
    }
  }
  return { wabas, note: null };
}

export async function listWhatsAppTemplates(organizationId) {
  const integration = store.getIntegration(organizationId, "whatsapp");
  if (!integration || integration.status !== "connected") {
    return { templates: [], note: "WhatsApp Business is not connected." };
  }
  const wabaId = integration.config?.wabaId;
  const accessToken = await getValidAccessToken(organizationId, integration);
  if (!wabaId || !accessToken) {
    return { templates: [], note: "WABA ID or token missing. Complete Embedded Signup." };
  }
  const res = await fetch(`${GRAPH_BASE}/${wabaId}/message_templates?limit=50&access_token=${encodeURIComponent(accessToken)}`);
  const json = await res.json();
  if (!res.ok || json.error) {
    return { templates: [], note: json.error?.message || "Could not load approved WhatsApp templates." };
  }
  const approved = (json.data || []).filter(t => t.status === "APPROVED");
  return { templates: approved, note: null };
}

export async function sendWhatsAppMessage(organizationId, { leadId, phone, type = "text", text, templateName, languageCode = "en_US" }) {
  const integration = store.getIntegration(organizationId, "whatsapp");
  if (!integration || integration.status !== "connected") {
    throw new Error("WhatsApp Business is not connected for this organization.");
  }
  const phoneNumberId = integration.config?.phoneNumberId;
  const accessToken = await getValidAccessToken(organizationId, integration);
  if (!phoneNumberId || !accessToken) {
    throw new Error("WhatsApp Phone Number ID or Business Token is missing. Reconnect WhatsApp.");
  }

  const org = store.ensureOrganization(organizationId);
  const normalizedPhone = normalizePhoneE164(phone, org.default_country || "IN");
  const waRecipient = normalizedPhone.replace(/^\+/, "");

  // Enforce 24-hour customer service window for free-text messages
  if (type === "text") {
    const history = store.listWhatsappMessages(organizationId, leadId);
    const lastInbound = [...history].reverse().find(m => m.direction === "inbound");
    const within24h = lastInbound && (Date.now() - new Date(lastInbound.created_at).getTime()) < 24 * 3600 * 1000;
    if (!within24h) {
      throw new Error("24-hour WhatsApp session window is closed (no inbound reply in last 24h). Send an approved template message instead.");
    }
  }

  const graphPayload = type === "template"
    ? {
        messaging_product: "whatsapp",
        to: waRecipient,
        type: "template",
        template: { name: templateName, language: { code: languageCode } }
      }
    : {
        messaging_product: "whatsapp",
        to: waRecipient,
        type: "text",
        text: { body: text }
      };

  const res = await fetch(`${GRAPH_BASE}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(graphPayload)
  });
  const json = await res.json();
  if (!res.ok || json.error) {
    const errMsg = json.error?.message || "WhatsApp Cloud API failed to send message.";
    const failedMsg = store.addWhatsappMessage({
      organization_id: organizationId,
      integration_id: integration.id,
      lead_id: leadId,
      direction: "outbound",
      phone_e164: normalizedPhone,
      message_type: type,
      template_name: templateName || null,
      body: type === "template" ? `[Template: ${templateName}]` : text,
      status: "failed",
      error: errMsg
    });
    await dbSaveWhatsappMessage(organizationId, failedMsg);
    throw new Error(errMsg);
  }

  const messageId = json.messages?.[0]?.id || null;
  const saved = store.addWhatsappMessage({
    organization_id: organizationId,
    integration_id: integration.id,
    lead_id: leadId,
    external_message_id: messageId,
    direction: "outbound",
    phone_e164: normalizedPhone,
    message_type: type,
    template_name: templateName || null,
    body: type === "template" ? `[Template: ${templateName}]` : text,
    status: "sent"
  });
  await dbSaveWhatsappMessage(organizationId, saved);
  return saved;
}

export async function processWhatsAppWebhookPayload(organizationId, integration, payload) {
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      const contacts = value.contacts || [];
      for (const msg of value.messages || []) {
        const fromRaw = msg.from || "";
        const phoneE164 = fromRaw.startsWith("+") ? fromRaw : `+${fromRaw}`;
        const contactName = contacts.find(c => c.wa_id === msg.from)?.profile?.name || `WhatsApp ${phoneE164}`;
        const bodyText = msg.text?.body || msg.button?.text || `[${msg.type || "message"}]`;

        let lead = store.findRecentLeadByContact(organizationId, phoneE164, "", 24 * 365);
        if (!lead) {
          const ingested = await ingestLead({
            connectionId: "conn_whatsapp_click",
            source: "WhatsApp Business",
            payload: {
              name: contactName,
              phone: phoneE164,
              message: bodyText,
              external_lead_id: `wa_${msg.id}`
            },
            options: {
              orgId: organizationId,
              sourceProvider: "whatsapp",
              integrationId: integration?.id
            }
          });
          lead = ingested.lead;
        }
        store.addWhatsappMessage({
          organization_id: organizationId,
          integration_id: integration?.id,
          lead_id: lead?.id || null,
          external_message_id: msg.id,
          direction: "inbound",
          phone_e164: phoneE164,
          message_type: msg.type || "text",
          body: bodyText,
          status: "received",
          raw_payload: msg
        });
      }
      for (const st of value.statuses || []) {
        const errMsg = st.errors?.[0]?.title || st.errors?.[0]?.message || null;
        store.updateWhatsappMessageStatus(st.id, st.status, errMsg);
      }
    }
  }
}

// -----------------------------------------------------------------------------
// Exotel Per-Tenant Validation & Dialing
// -----------------------------------------------------------------------------
export async function validateExotelCredentials({ apiKey, apiToken, accountSid, subdomain = "api.exotel.com" }) {
  if (!apiKey || !apiToken || !accountSid) {
    throw new Error("Exotel API Key, API Token, and Account SID are required.");
  }
  const cleanSubdomain = String(subdomain).replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const authHeader = "Basic " + btoa(`${apiKey}:${apiToken}`);
  const url = `https://${cleanSubdomain}/v1/Accounts/${encodeURIComponent(accountSid)}.json`;
  const res = await fetch(url, { headers: { Authorization: authHeader } });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Exotel API rejected credentials (${res.status}): ${txt.slice(0, 150) || "Check API Key, Token, SID, and Subdomain."}`);
  }
  const json = await res.json().catch(() => ({}));
  return { valid: true, account: json.Account || { Sid: accountSid } };
}

export async function dialWithOrgExotel(organizationId, { from, to }) {
  const integration = store.getIntegration(organizationId, "exotel");
  if (!integration || integration.status !== "connected") {
    return { dialed: false, simulated: true, reason: "Exotel not connected for organization" };
  }
  const tokenRec = store.getIntegrationTokens(organizationId, integration.id);
  const rawCreds = tokenRec?.encrypted_access_token ? await decryptTokenAES(tokenRec.encrypted_access_token) : "";
  if (!rawCreds) {
    return { dialed: false, simulated: true, reason: "Missing Exotel credentials" };
  }
  const creds = JSON.parse(rawCreds);
  const cleanSubdomain = String(creds.subdomain || "api.exotel.com").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const authHeader = "Basic " + btoa(`${creds.apiKey}:${creds.apiToken}`);
  const res = await fetch(`https://${cleanSubdomain}/v1/Accounts/${encodeURIComponent(creds.accountSid)}/Calls/connect.json`, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      From: from,
      To: to,
      CallerId: creds.virtualNumber || integration.config?.virtualNumber || ""
    }).toString()
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.RestException?.Message || `Exotel call connect failed (${res.status})`);
  }
  return { dialed: true, simulated: false, callSid: json.Call?.Sid || null };
}

// -----------------------------------------------------------------------------
// Webhook Queue Processing, Exponential Backoff & Cron Maintenance
// -----------------------------------------------------------------------------
export async function processQueuedWebhookEvent(eventId) {
  const ev = (store.webhookEvents || []).find(e => e.id === eventId);
  if (!ev) return { ok: false, error: "Webhook event not found" };

  const attempts = (ev.attempts || 0) + 1;
  try {
    const integration = ev.integration_id
      ? store.getIntegration(ev.organization_id, ev.integration_id)
      : store.getIntegration(ev.organization_id, ev.provider);

    if (ev.provider === "meta") {
      const { leadgenId, pageId, formId } = ev.payload || {};
      await processMetaLeadgenId(ev.organization_id, integration, leadgenId, pageId, formId);
    } else if (ev.provider === "whatsapp") {
      await processWhatsAppWebhookPayload(ev.organization_id, integration, ev.payload);
    } else if (ev.provider === "google_ads") {
      const body = ev.payload || {};
      const fields = {};
      for (const col of body.user_column_data || []) {
        const id = String(col.column_id || col.column_name || "").toLowerCase();
        if (id.includes("name")) fields.name = fields.name ? `${fields.name} ${col.string_value}` : col.string_value;
        else if (id.includes("phone")) fields.phone = col.string_value;
        else if (id.includes("email")) fields.email = col.string_value;
        else if (id.includes("company")) fields.company = col.string_value;
      }
      await ingestLead({
        connectionId: "conn_universal_webhook",
        source: "Google Ads Lead Form",
        payload: {
          ...body,
          ...fields,
          external_lead_id: body.lead_id || ev.external_event_id,
          campaign_id: body.campaign_id || null,
          form_id: body.form_id || null
        },
        options: {
          orgId: ev.organization_id,
          sourceProvider: "google_ads",
          integrationId: integration?.id
        }
      });
    }

    const updatedEv = store.updateWebhookEvent(ev.id, { status: "processed", attempts, error: null, next_retry_at: null });
    if (updatedEv) await dbSaveWebhookEvent(ev.organization_id, updatedEv);
    return { ok: true };
  } catch (err) {
    const maxAttempts = 3;
    const isDead = attempts >= maxAttempts;
    const backoffMs = Math.pow(3, attempts) * 60 * 1000; // 3m, 9m, 27m
    const updatedEv = store.updateWebhookEvent(ev.id, {
      status: isDead ? "dead_letter" : "failed",
      attempts,
      error: err.message || "Queue processing failed",
      next_retry_at: isDead ? null : new Date(Date.now() + backoffMs).toISOString()
    });
    if (updatedEv) await dbSaveWebhookEvent(ev.organization_id, updatedEv);
    return { ok: false, deadLetter: isDead, error: err.message };
  }
}

export async function runScheduledMaintenance() {
  const summary = { refreshed: 0, markedReconnect: 0, retriedEvents: 0, synced: 0 };

  // 1. Token refresh check for expiring tokens (< 24h)
  for (const tokenRec of store.listAllIntegrationTokens()) {
    const integration = store.getIntegration(tokenRec.organization_id, tokenRec.integration_id);
    if (!integration || integration.status !== "connected") continue;
    if (!tokenRec.expires_at) continue;
    const msLeft = new Date(tokenRec.expires_at).getTime() - Date.now();
    if (msLeft > 24 * 3600 * 1000) continue;

    try {
      if ((integration.provider === "google_ads" || integration.provider === "google_sheets") && tokenRec.encrypted_refresh_token) {
        const refreshTok = await decryptTokenAES(tokenRec.encrypted_refresh_token);
        const refreshed = await refreshGoogleAccessToken(refreshTok);
        store.setIntegrationTokens(tokenRec.organization_id, integration.id, {
          encrypted_access_token: await encryptTokenAES(refreshed.accessToken),
          expires_at: refreshed.expiresAt
        });
        summary.refreshed += 1;
      } else if (msLeft <= 0) {
        throw new Error("OAuth access token expired. Please reconnect.");
      }
    } catch (err) {
      store.upsertIntegration(tokenRec.organization_id, integration.provider, {
        status: "needs_reconnect",
        last_error: err.message || "Token refresh failed. Reconnect required."
      });
      store.addNotification({
        userId: "usr_admin",
        title: `${integration.display_name} Needs Reconnect`,
        message: err.message || "Automatic token refresh failed. Please reconnect in Integrations.",
        type: "integration_error"
      });
      broadcastEvent("integration:updated", { id: integration.id, status: "needs_reconnect" });
      summary.markedReconnect += 1;
    }
  }

  // 2. Retry failed webhook events past next_retry_at
  const now = Date.now();
  for (const ev of store.webhookEvents || []) {
    if (ev.status === "failed" && (!ev.next_retry_at || new Date(ev.next_retry_at).getTime() <= now)) {
      await processQueuedWebhookEvent(ev.id);
      summary.retriedEvents += 1;
    }
  }

  // 3. Incremental sync fallback for connected Meta & Google Ads integrations
  for (const integration of store.integrations || []) {
    if (integration.status !== "connected") continue;
    try {
      if (integration.provider === "meta") {
        await syncMetaHistoricalLeads(integration.organization_id, integration);
        summary.synced += 1;
      } else if (integration.provider === "google_ads") {
        await syncGoogleAdsLeads(integration.organization_id, integration);
        summary.synced += 1;
      }
    } catch (err) {
      store.upsertIntegration(integration.organization_id, integration.provider, {
        last_error: err.message
      });
    }
  }

  return summary;
}

export function generateDefaultGoogleAdsWebhookSecret() {
  return generateSecureToken("gads", 16);
}
