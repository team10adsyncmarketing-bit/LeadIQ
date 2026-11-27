import { processInboundLead } from "../../services/leadIngestionService.js";

/**
 * Website & Landing Page Ingestion Adapter
 * Normalizes custom website contact forms, WordPress forms, Webflow, and landing pages.
 */
export async function handleWebsiteLead(payload, headers = {}) {
  // 1. Honeypot Anti-Spam Check
  if (payload.honeypot || payload._gotcha || payload.bot_field) {
    return { success: false, message: "Spam submission rejected by honeypot filter" };
  }

  // 2. Extract & Normalize Fields
  const fullName = (
    payload.name || 
    payload.fullName || 
    payload.full_name || 
    `${payload.firstName || payload.first_name || ""} ${payload.lastName || payload.last_name || ""}`.trim() || 
    "Website Visitor"
  );

  const email = (payload.email || payload.emailAddress || "").trim().toLowerCase();
  const phone = (payload.phone || payload.phoneNumber || payload.mobile || "").trim();

  if (!email && !phone) {
    throw new Error("Validation Error: Either email or phone number is required.");
  }

  const normalized = {
    full_name: fullName,
    first_name: payload.firstName || payload.first_name || fullName.split(" ")[0] || "",
    last_name: payload.lastName || payload.last_name || fullName.split(" ").slice(1).join(" ") || "",
    email,
    phone,
    company: payload.company || payload.organization || payload.companyName || "Direct Inquiry",
    job_title: payload.jobTitle || payload.job_title || payload.title || "",
    website: payload.website || payload.url || "",
    message: payload.message || payload.comments || payload.inquiry || "",
    source: payload.source || "Website Contact Form",
    source_platform: "website",
    source_form_id: payload.formId || payload.form_id || "website_primary_form",
    campaign_name: payload.campaign || payload.utm_campaign || payload.sourceCampaign || "Website Inbound",
    campaign_id: payload.utm_id || "",
    landing_page: payload.landingPage || payload.landing_page || payload.page_url || "",
    custom_fields: payload.customFields || payload.custom_fields || {},
    city: payload.city || payload.location || "Online Inbound",
    priority: payload.priority || (payload.company ? "High" : "Medium"),
    value: Number(payload.budget || payload.value) || 12000,
    tags: ["Website", payload.campaign || "Inbound Form"],
    isTest: Boolean(payload.isTest || payload.test)
  };

  const deliveryId = headers["x-request-id"] || `web_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const externalLeadId = payload.leadId || payload.externalId || null;

  return await processInboundLead({
    provider: "website",
    deliveryId,
    externalLeadId,
    rawPayload: payload,
    normalizedData: normalized,
    isTest: normalized.isTest
  });
}
