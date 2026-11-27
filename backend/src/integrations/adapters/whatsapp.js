import { processInboundLead } from "../../services/leadIngestionService.js";
import { store } from "../../store/index.js";

/**
 * WhatsApp Business Platform Adapter (Meta Cloud API)
 * Ingests inbound conversations and Click-to-WhatsApp ad referrals into the unified CRM inbox.
 */

export async function handleWhatsAppWebhook(payload) {
  // Meta WhatsApp Cloud API payload format:
  // { object: "whatsapp_business_account", entry: [ { id: "...", changes: [ { value: { messaging_product: "whatsapp", metadata: { phone_number_id: "..." }, contacts: [ { profile: { name: "..." }, wa_id: "..." } ], messages: [ { from: "...", id: "wamid.HB...", text: { body: "..." }, timestamp: "..." } ] } } ] } ] }

  const entries = payload.entry || [];
  const results = [];

  if (entries.length > 0) {
    for (const entry of entries) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        const messages = value.messages || [];
        const contacts = value.contacts || [];

        for (const msg of messages) {
          const fromPhone = msg.from ? `+${msg.from}` : "";
          const msgId = msg.id || `wa_msg_${Date.now()}`;
          const msgText = msg.text?.body || msg.button?.text || "Inbound WhatsApp Message";

          // Match contact name from contacts array if available
          const contactObj = contacts.find(c => c.wa_id === msg.from);
          const profileName = contactObj?.profile?.name || "WhatsApp Inquirer";

          // Check if message came from Click-to-WhatsApp Facebook/Instagram ad referral
          const referral = msg.referral || {};
          const adId = referral.ad_id || "";
          const campaignName = referral.headline || referral.source_url ? "WhatsApp_Click_To_Chat_Ad" : "WhatsApp_Direct_Inquiry";

          const normalized = {
            full_name: profileName,
            first_name: profileName.split(" ")[0] || "Inbound",
            last_name: profileName.split(" ").slice(1).join(" ") || "",
            phone: fromPhone,
            email: "",
            company: "WhatsApp Contact",
            message: msgText,
            source: "WhatsApp",
            source_platform: "whatsapp",
            source_account_id: value.metadata?.phone_number_id || "",
            external_lead_id: msgId,
            campaign_name: campaignName,
            ad_id: adId,
            city: "Mobile Messaging",
            priority: "High",
            value: 15000,
            tags: ["WhatsApp", "Mobile Inbound", "Conversational"],
            custom_fields: {
              wa_message_id: msgId,
              referral_source: referral.source_type || "Direct"
            },
            isTest: Boolean(payload.is_test || payload.isTest)
          };

          const res = await processInboundLead({
            provider: "whatsapp",
            deliveryId: `wa_deliv_${msgId}`,
            externalLeadId: msgId,
            rawPayload: msg,
            normalizedData: normalized,
            isTest: normalized.isTest
          });
          results.push(res);
        }
      }
    }
  } else {
    // Direct or simulation payload
    const fromPhone = payload.phone || payload.from || "+1 (555) 789-0123";
    const profileName = payload.name || payload.profileName || "WhatsApp Inbound Prospect";
    const msgId = payload.messageId || payload.id || `wa_${Date.now()}`;

    const normalized = {
      full_name: profileName,
      first_name: profileName.split(" ")[0],
      last_name: profileName.split(" ").slice(1).join(" "),
      phone: fromPhone,
      email: payload.email || "",
      company: payload.company || "WhatsApp Contact",
      message: payload.message || payload.text || "Hello, I am interested in your services.",
      source: "WhatsApp",
      source_platform: "whatsapp",
      external_lead_id: msgId,
      campaign_name: payload.campaign || "WhatsApp_Click_To_Chat_Promo",
      city: "Mobile Messaging",
      priority: "High",
      value: 16000,
      tags: ["WhatsApp", "Inbound Chat"],
      metadata: payload,
      isTest: Boolean(payload.is_test || payload.isTest)
    };

    const res = await processInboundLead({
      provider: "whatsapp",
      deliveryId: `wa_deliv_${msgId}`,
      externalLeadId: msgId,
      rawPayload: payload,
      normalizedData: normalized,
      isTest: normalized.isTest
    });
    results.push(res);
  }

  return results.length === 1 ? results[0] : { success: true, count: results.length, results };
}
