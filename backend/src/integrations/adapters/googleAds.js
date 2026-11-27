import crypto from "crypto";
import { processInboundLead } from "../../services/leadIngestionService.js";
import { store } from "../../store/index.js";

/**
 * Google Ads Lead Form Webhook Adapter
 * Compliant with Google Ads Lead Form Asset Webhook specification.
 */

export function validateGoogleKey(incomingKey, configuredKey) {
  if (!configuredKey) return true;
  if (!incomingKey) return false;
  try {
    const a = Buffer.from(incomingKey);
    const b = Buffer.from(configuredKey);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch (err) {
    return false;
  }
}

export async function handleGoogleAdsWebhook(payload) {
  const settings = store.getSettings();

  // 1. Validate Google Webhook Key
  const incomingKey = payload.google_key || payload.googleKey || payload.key || "";
  const isValid = validateGoogleKey(incomingKey, settings.googleAdsKey);

  if (!isValid) {
    throw new Error("Unauthorized: Invalid or missing Google Ads webhook key.");
  }

  // 2. Parse Google Ads user_column_data
  let firstName = "";
  let lastName = "";
  let fullName = "";
  let email = "";
  let phone = "";
  let company = "Google Ads Inbound";
  let jobTitle = "";
  const customAnswers = {};

  if (Array.isArray(payload.user_column_data)) {
    for (const col of payload.user_column_data) {
      const colId = (col.column_id || "").toUpperCase();
      const val = col.string_value || "";

      if (colId.includes("FIRST_NAME")) firstName = val;
      else if (colId.includes("LAST_NAME")) lastName = val;
      else if (colId.includes("FULL_NAME")) fullName = val;
      else if (colId.includes("EMAIL") || colId.includes("WORK_EMAIL")) email = val;
      else if (colId.includes("PHONE") || colId.includes("WORK_PHONE")) phone = val;
      else if (colId.includes("COMPANY_NAME")) company = val;
      else if (colId.includes("JOB_TITLE")) jobTitle = val;
      else if (colId) {
        customAnswers[colId] = val;
      }
    }
  } else {
    // Fallback if flat or simulated payload
    firstName = payload.firstName || "";
    lastName = payload.lastName || "";
    fullName = payload.name || payload.fullName || "";
    email = payload.email || "";
    phone = payload.phone || payload.phoneNumber || "";
    company = payload.company || company;
  }

  const computedName = fullName || `${firstName} ${lastName}`.trim() || "Google Search Prospect";
  const externalLeadId = payload.lead_id || payload.leadId || `gads_${Date.now()}`;
  const campaignId = payload.campaign_id ? String(payload.campaign_id) : "";
  const formId = payload.form_id ? String(payload.form_id) : "";
  const isTest = Boolean(payload.is_test || payload.isTest);

  const normalized = {
    full_name: computedName,
    first_name: firstName || computedName.split(" ")[0],
    last_name: lastName || computedName.split(" ").slice(1).join(" "),
    email: email.trim().toLowerCase(),
    phone: phone.trim(),
    company,
    job_title: jobTitle,
    source: "Google Ads",
    source_platform: "google",
    source_form_id: formId,
    external_lead_id: externalLeadId,
    campaign_id: campaignId,
    campaign_name: campaignId ? `Google_Campaign_${campaignId}` : "Google_High_Intent_Search",
    custom_fields: customAnswers,
    city: payload.city || "Search Inbound",
    priority: "High",
    value: 25000,
    tags: ["Google Ads", isTest ? "Test Lead" : "Live Search Intent"],
    metadata: {
      lead_id: externalLeadId,
      campaign_id: campaignId,
      form_id: formId,
      is_test: isTest
    },
    isTest
  };

  const deliveryId = `gads_deliv_${externalLeadId}_${Date.now()}`;

  return await processInboundLead({
    provider: "googleAds",
    deliveryId,
    externalLeadId,
    rawPayload: payload,
    normalizedData: normalized,
    isTest
  });
}
