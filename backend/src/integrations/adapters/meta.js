import crypto from "crypto";
import { processInboundLead } from "../../services/leadIngestionService.js";
import { store } from "../../store/index.js";

/**
 * Meta (Facebook & Instagram) Lead Ads Adapter
 * Supports official Meta Webhooks, HMAC signature verification, and field data extraction.
 */

export function verifyMetaSignature(rawBody, signature, secret) {
  if (!secret || !signature) return true; // Signature check skipped if no secret configured
  try {
    const [algo, hash] = signature.split("=");
    if (algo !== "sha256") return false;

    const expectedHash = crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("hex");

    return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(expectedHash));
  } catch (err) {
    console.error("[MetaAdapter] Signature validation error:", err);
    return false;
  }
}

export async function handleMetaWebhook(payload, headers = {}) {
  const settings = store.getSettings();

  // 1. Signature Check if Secret Configured
  if (settings.metaAppSecret && headers["x-hub-signature-256"]) {
    const rawBody = typeof payload === "string" ? payload : JSON.stringify(payload);
    const isValid = verifyMetaSignature(rawBody, headers["x-hub-signature-256"], settings.metaAppSecret);
    if (!isValid) {
      throw new Error("Invalid Meta Webhook Signature (x-hub-signature-256)");
    }
  }

  // 2. Parse Meta Webhook Structure
  // Meta delivers: { object: 'page', entry: [ { id: '...', time: 123, changes: [ { value: { leadgen_id, form_id, page_id, ... }, field: 'leadgen' } ] } ] }
  const entries = payload.entry || [];
  const results = [];

  if (entries.length > 0) {
    for (const entry of entries) {
      for (const change of entry.changes || []) {
        if (change.field === "leadgen") {
          const val = change.value || {};
          const leadgenId = val.leadgen_id || `leadgen_${Date.now()}`;
          const formId = val.form_id || "";
          const pageId = val.page_id || "";
          const adId = val.ad_id || "";

          let leadData = {
            full_name: "Meta Lead Inbound",
            email: "",
            phone: "",
            company: "Meta Ad Respondent",
            sourceCampaign: "Facebook_Lead_Ads_Campaign"
          };

          // If field_data is provided directly (common in test tools or simulated webhooks)
          if (val.field_data && Array.isArray(val.field_data)) {
            for (const field of val.field_data) {
              const fName = field.name?.toLowerCase() || "";
              const fVal = field.values?.[0] || "";
              if (fName.includes("name") || fName === "full_name") leadData.full_name = fVal;
              else if (fName.includes("email")) leadData.email = fVal;
              else if (fName.includes("phone")) leadData.phone = fVal;
              else if (fName.includes("company")) leadData.company = fVal;
            }
          } else if (val.name || val.email || val.phone) {
            leadData.full_name = val.name || leadData.full_name;
            leadData.email = val.email || "";
            leadData.phone = val.phone || "";
            leadData.company = val.company || leadData.company;
          }

          // If Meta Graph API Token is configured, attempt fetch from Graph API
          if (settings.metaAccessToken && val.leadgen_id) {
            try {
              const graphUrl = `https://graph.facebook.com/v20.0/${val.leadgen_id}?access_token=${settings.metaAccessToken}`;
              const graphRes = await fetch(graphUrl);
              if (graphRes.ok) {
                const graphData = await graphRes.json();
                if (graphData.field_data) {
                  for (const f of graphData.field_data) {
                    const fName = f.name?.toLowerCase() || "";
                    const fVal = f.values?.[0] || "";
                    if (fName.includes("name")) leadData.full_name = fVal;
                    else if (fName.includes("email")) leadData.email = fVal;
                    else if (fName.includes("phone")) leadData.phone = fVal;
                    else if (fName.includes("company")) leadData.company = fVal;
                  }
                }
                if (graphData.campaign_name) leadData.sourceCampaign = graphData.campaign_name;
              }
            } catch (graphErr) {
              console.warn("[MetaAdapter] Graph API fetch warning (using fallback data):", graphErr.message);
            }
          }

          const isInstagram = val.platform === "instagram" || (leadData.sourceCampaign && leadData.sourceCampaign.toLowerCase().includes("instagram"));
          const sourceName = isInstagram ? "Instagram Ads" : "Facebook Ads";

          const normalized = {
            full_name: leadData.full_name,
            email: leadData.email,
            phone: leadData.phone || "+1 (555) 019-9922",
            company: leadData.company,
            source: sourceName,
            source_platform: "meta",
            source_account_id: pageId,
            source_form_id: formId,
            external_lead_id: leadgenId,
            campaign_name: leadData.sourceCampaign,
            ad_id: adId,
            city: val.city || "Social Inbound",
            priority: "High",
            value: 20000,
            tags: [sourceName, "Instant Form", "Real-Time Ingestion"],
            metadata: val,
            isTest: Boolean(val.is_test || payload.is_test)
          };

          const res = await processInboundLead({
            provider: "meta",
            deliveryId: `meta_${entry.id}_${Date.now()}`,
            externalLeadId: leadgenId,
            rawPayload: change,
            normalizedData: normalized,
            isTest: normalized.isTest
          });
          results.push(res);
        }
      }
    }
  } else {
    // Direct or flat payload format (e.g. from developer testing or simplified webhook tester)
    const isInstagram = payload.source?.toLowerCase().includes("instagram") || payload.platform === "instagram";
    const sourceName = isInstagram ? "Instagram Ads" : "Facebook Ads";

    const normalized = {
      full_name: payload.name || payload.fullName || "Meta Instant Lead",
      email: payload.email || "",
      phone: payload.phone || "+1 (555) 018-8833",
      company: payload.company || "Social Ad Prospect",
      source: sourceName,
      source_platform: "meta",
      source_account_id: payload.page_id || payload.accountId || "meta_page_prod",
      source_form_id: payload.form_id || payload.formId || "meta_form_01",
      external_lead_id: payload.leadgen_id || payload.externalId || `meta_${Date.now()}`,
      campaign_name: payload.campaign || payload.campaign_name || "FB_Retargeting_HighIntent",
      ad_id: payload.ad_id || "",
      city: payload.city || "Social Inbound",
      priority: "High",
      value: Number(payload.value) || 22000,
      tags: [sourceName, "Social Ad Inbound"],
      metadata: payload,
      isTest: Boolean(payload.is_test || payload.isTest)
    };

    const res = await processInboundLead({
      provider: "meta",
      deliveryId: `meta_${Date.now()}`,
      externalLeadId: normalized.external_lead_id,
      rawPayload: payload,
      normalizedData: normalized,
      isTest: normalized.isTest
    });
    results.push(res);
  }

  return results.length === 1 ? results[0] : { success: true, count: results.length, results };
}
