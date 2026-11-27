import { processInboundLead } from "../../services/leadIngestionService.js";
import { store } from "../../store/index.js";

/**
 * LinkedIn Lead Gen Forms Adapter
 * Ingests enterprise B2B lead submissions from LinkedIn Sponsored Content & Lead Gen forms.
 */

export async function handleLinkedInWebhook(payload) {
  // LinkedIn Lead Sync delivers form responses:
  // { leadgen_id: '...', form_id: '...', account_id: '...', response_data: [ { name: 'first_name', value: '...' } ] }
  
  let firstName = "";
  let lastName = "";
  let fullName = "";
  let email = "";
  let phone = "";
  let company = "LinkedIn Enterprise Prospect";
  let title = "Executive";

  if (Array.isArray(payload.response_data)) {
    for (const field of payload.response_data) {
      const fName = (field.name || "").toLowerCase();
      const fVal = field.value || "";
      if (fName.includes("first_name")) firstName = fVal;
      else if (fName.includes("last_name")) lastName = fVal;
      else if (fName.includes("full_name")) fullName = fVal;
      else if (fName.includes("email")) email = fVal;
      else if (fName.includes("phone")) phone = fVal;
      else if (fName.includes("company")) company = fVal;
      else if (fName.includes("title") || fName.includes("job")) title = fVal;
    }
  } else {
    firstName = payload.firstName || "";
    lastName = payload.lastName || "";
    fullName = payload.name || payload.fullName || "";
    email = payload.email || "";
    phone = payload.phone || "";
    company = payload.company || company;
    title = payload.title || payload.jobTitle || title;
  }

  const computedName = fullName || `${firstName} ${lastName}`.trim() || "LinkedIn Enterprise Lead";
  const externalLeadId = payload.form_response_id || payload.lead_id || payload.leadgen_id || `li_${Date.now()}`;
  const campaignId = payload.campaign_id ? String(payload.campaign_id) : "";
  const formId = payload.form_id ? String(payload.form_id) : "";

  const normalized = {
    full_name: computedName,
    first_name: firstName || computedName.split(" ")[0],
    last_name: lastName || computedName.split(" ").slice(1).join(" "),
    email: email.trim().toLowerCase(),
    phone: phone.trim() || "+1 (555) 432-1098",
    company,
    job_title: title,
    source: "LinkedIn",
    source_platform: "linkedin",
    source_account_id: payload.account_id || "",
    source_form_id: formId,
    external_lead_id: externalLeadId,
    campaign_id: campaignId,
    campaign_name: payload.campaign_name || "LinkedIn_B2B_Executive_Targeting",
    priority: "High",
    value: 35000,
    tags: ["LinkedIn", "B2B Enterprise", "Lead Gen Form"],
    metadata: payload,
    isTest: Boolean(payload.is_test || payload.isTest)
  };

  const deliveryId = `li_deliv_${externalLeadId}_${Date.now()}`;

  return await processInboundLead({
    provider: "linkedIn",
    deliveryId,
    externalLeadId,
    rawPayload: payload,
    normalizedData: normalized,
    isTest: normalized.isTest
  });
}
