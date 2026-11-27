/**
 * LeadFlow CRM - Omnichannel Integration Registry
 * Defines all supported providers, required credentials, capabilities, and dynamic health status.
 */

export const PROVIDERS = {
  website: {
    id: "website",
    name: "Website & Landing Page Ingestion",
    category: "Web & Forms",
    description: "Capture inbound leads directly from WordPress, Webflow, Shopify, Framer, and custom HTML/React websites via authenticated REST API or embed script.",
    logo: "Globe",
    capabilities: ["instant_webhook", "api_key_auth", "embed_widget", "custom_fields", "spam_honeypot"],
    supportedMethods: ["REST POST", "Embed Script", "HTML Form"],
    requiredEnv: ["APP_PUBLIC_URL"],
    authType: "api_key"
  },
  meta: {
    id: "meta",
    name: "Meta Lead Ads (Facebook & Instagram)",
    category: "Paid Social Ads",
    description: "Receive instant leads generated from Facebook & Instagram Instant Forms with real-time Graph API webhook verification and automatic leadgen retrieval.",
    logo: "Share2",
    capabilities: ["instant_webhook", "sha256_signature", "ad_campaign_tracking", "form_mapping"],
    supportedMethods: ["Meta Graph Webhooks v20.0+", "OAuth 2.0 Leadgen"],
    requiredEnv: ["META_APP_ID", "META_APP_SECRET", "META_WEBHOOK_VERIFY_TOKEN"],
    authType: "oauth_webhook",
    docsUrl: "https://developers.facebook.com/docs/marketing-api/guides/lead-ads/quickstart/webhooks"
  },
  googleAds: {
    id: "googleAds",
    name: "Google Ads Lead Form Assets",
    category: "Search & Display Ads",
    description: "Direct real-time webhook listener for Google Search, YouTube, and Discovery Lead Form Extensions with Google Key authentication.",
    logo: "Search",
    capabilities: ["instant_webhook", "google_key_auth", "user_column_parsing", "test_lead_handling"],
    supportedMethods: ["Google Ads Webhook Lead Delivery"],
    requiredEnv: ["GOOGLE_ADS_WEBHOOK_SECRET"],
    authType: "secret_key",
    docsUrl: "https://support.google.com/google-ads/answer/9474384"
  },
  whatsapp: {
    id: "whatsapp",
    name: "WhatsApp Business Platform",
    category: "Conversational Messaging",
    description: "Capture inbound enquiries and customer clicks from WhatsApp Click-to-Chat ads via the official Meta Cloud API with phone-to-lead resolution.",
    logo: "MessageSquare",
    capabilities: ["meta_cloud_api", "instant_webhook", "contact_dedup", "conversation_link"],
    supportedMethods: ["Meta WhatsApp Cloud API v20.0+"],
    requiredEnv: ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_VERIFY_TOKEN"],
    authType: "bearer_token",
    docsUrl: "https://developers.facebook.com/docs/whatsapp/cloud-api"
  },
  linkedIn: {
    id: "linkedIn",
    name: "LinkedIn Lead Gen Forms",
    category: "B2B Social Ads",
    description: "Synchronize high-intent B2B prospect submissions from Sponsored InMail and Sponsored Content Lead Gen forms.",
    logo: "Linkedin",
    capabilities: ["oauth2", "lead_sync_api", "company_title_enrichment"],
    supportedMethods: ["LinkedIn Lead Sync API v2"],
    requiredEnv: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
    authType: "oauth2",
    docsUrl: "https://learn.microsoft.com/en-us/linkedin/marketing/integrations/lead-generation/lead-sync"
  },

  csv: {
    id: "csv",
    name: "CSV & Excel Lead Import",
    category: "Batch Intake",
    description: "Bulk import leads from cold lists, trade show badge scans, and legacy CRM exports with field mapping, dedup, and automatic validation.",
    logo: "FileSpreadsheet",
    capabilities: ["batch_processing", "column_mapping", "deduplication", "error_quarantine"],
    supportedMethods: ["Direct File Upload (CSV, XLSX)"],
    requiredEnv: [],
    authType: "none"
  },
  customWebhook: {
    id: "customWebhook",
    name: "Custom Webhook & REST Ingestion API",
    category: "Developer API",
    description: "Connect proprietary internal tools, Zapier, Make.com, n8n, or backend microservices to pipe leads securely with signature checks.",
    logo: "Terminal",
    capabilities: ["rest_api", "api_key_auth", "custom_json", "rate_limited"],
    supportedMethods: ["POST /api/webhook/lead"],
    requiredEnv: [],
    authType: "api_key"
  }
};

/**
 * Computes REAL connection status for a provider based on configured credentials.
 * Status values: 'Connected' | 'Setup Required' | 'Not Connected' | 'Error' | 'Reauthorization Required'
 */
export function getProviderStatus(providerId, settings = {}) {
  const p = PROVIDERS[providerId];
  if (!p) return { status: "Not Connected", reason: "Unknown provider" };

  switch (providerId) {
    case "website":
      return {
        status: settings.apiKey ? "Connected" : "Setup Required",
        message: settings.apiKey ? "API Key active and ready to receive form leads" : "Generate an API Key to enable website ingestion",
        isReady: Boolean(settings.apiKey)
      };

    case "googleAds":
      if (settings.googleAdsKey) {
        return {
          status: "Connected",
          message: "Google Ads webhook key active. Add Webhook URL and Key in Google Ads Asset Manager.",
          isReady: true
        };
      }
      return {
        status: "Not Connected",
        message: "No Google Ads webhook key configured.",
        isReady: false
      };

    case "meta":
      if (settings.metaAccessToken) {
        return {
          status: "Connected",
          message: "Meta Graph API token active. Leadgen subscriptions listening.",
          isReady: true
        };
      }
      if (settings.metaVerifyToken) {
        return {
          status: "Setup Required",
          message: "Webhook handshake token set. Add Meta App ID, Secret, and Page Access Token for automated lead retrieval.",
          isReady: true // Handshake works, retrieval needs token or direct payload
        };
      }
      return {
        status: "Not Connected",
        message: "Configure Meta Webhook Verify Token and App credentials.",
        isReady: false
      };

    case "whatsapp":
      if (settings.whatsAppAccessToken && settings.whatsAppPhoneNumberId) {
        return {
          status: "Connected",
          message: "WhatsApp Cloud API connected. Inbound messaging webhook live.",
          isReady: true
        };
      }
      if (settings.whatsAppVerifyToken) {
        return {
          status: "Setup Required",
          message: "Webhook verify token set. Configure WhatsApp Access Token and Phone Number ID from Meta Business Manager.",
          isReady: false
        };
      }
      return {
        status: "Not Connected",
        message: "WhatsApp Business Platform not configured.",
        isReady: false
      };

    case "linkedIn":
      if (settings.linkedInAccessToken) {
        return {
          status: "Connected",
          message: "LinkedIn Lead Sync API connected.",
          isReady: true
        };
      }
      if (settings.linkedInClientId || settings.linkedInClientSecret) {
        return {
          status: "Setup Required",
          message: "Client credentials configured. Complete LinkedIn OAuth 2.0 authorization.",
          isReady: false
        };
      }
      return {
        status: "Not Connected",
        message: "LinkedIn Lead Gen Forms not configured.",
        isReady: false
      };


    case "csv":
      return {
        status: "Connected",
        message: "Ready to import CSV / Excel files anytime.",
        isReady: true
      };

    case "customWebhook":
      return {
        status: settings.apiKey ? "Connected" : "Setup Required",
        message: "Secure JSON webhook endpoint active with API Key verification.",
        isReady: Boolean(settings.apiKey)
      };

    default:
      return { status: "Not Connected", message: "Provider not configured", isReady: false };
  }
}
