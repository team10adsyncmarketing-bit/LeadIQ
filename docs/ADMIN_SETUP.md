# LeadIQ 2.0 — Platform Owner Integration Setup Guide (ADMIN_SETUP.md)

This setup is performed **once by the SaaS platform owner**. End-user admins in customer workspaces **never** touch developer consoles, API keys, tokens, or webhook configurations.

---

## 1. Meta for Developers (Facebook & Instagram Lead Ads + WhatsApp Embedded Signup)

### A. Create Your Business App
1. Go to [developers.facebook.com](https://developers.facebook.com/) &rarr; **My Apps** &rarr; **Create App**.
2. Select **Other** &rarr; Next &rarr; Select **Business** as the app type.
3. App Name: `LeadIQ Lead Automation` (or your company name).
4. Associate your verified **Meta Business Account**.

### B. Add Products & Required Permissions
Add the following products from the App Dashboard:
1. **Facebook Login for Business**:
   - Under Settings &rarr; Valid OAuth Redirect URIs, add:
     `https://<YOUR_APP_DOMAIN>/api/oauth/facebook/callback`
     `https://<YOUR_APP_DOMAIN>/api/oauth/whatsapp/callback`
2. **Webhooks**:
   - Subscribe to the **Page** topic.
   - Callback URL: `https://<YOUR_APP_DOMAIN>/api/webhooks/meta`
   - Verify Token: Matches your `META_WEBHOOK_VERIFY_TOKEN` (e.g. `leadflow_meta_verify_secret_2026`).
   - Subscribe to field: `leadgen`.
3. **WhatsApp Business Platform**:
   - Enable **Embedded Signup** to allow users to connect WhatsApp via a popup.
   - Webhook Callback URL: `https://<YOUR_APP_DOMAIN>/api/webhooks/whatsapp/webhook`
   - Subscribe to field: `messages`.

### C. Permissions Required for App Review
Submit these permissions for App Review (Standard &rarr; Advanced Access):
- `pages_show_list` (Lists customer’s Facebook Pages)
- `pages_manage_metadata` (Subscribes Webhook to customer Pages)
- `leads_retrieval` (Retrieves full prospect lead data via Graph API)
- `pages_read_engagement` (Reads Page metadata)
- `whatsapp_business_management` (Manages customer WABA)
- `whatsapp_business_messaging` (Enables inbound/outbound messaging)

> [!NOTE]
> **Developer Mode**: While awaiting Meta App Review approval, your app runs in Developer Mode. Only accounts added as **Testers** or **Developers** in your Meta App Dashboard can connect their live pages. All other users can test using our built-in Sandbox simulator.

### D. Compliance URLs (Already Live in LeadIQ)
- **Privacy Policy URL**: `https://<YOUR_APP_DOMAIN>/privacy`
- **User Data Deletion Callback URL**: `https://<YOUR_APP_DOMAIN>/data-deletion`

---

## 2. Google Ads Lead Form Extensions

### A. Google Cloud Console Setup
1. Open [console.cloud.google.com](https://console.cloud.google.com/) &rarr; Create Project: `LeadIQ Google Ads Lead Sync`.
2. Enable the **Google Ads API**.
3. Configure the **OAuth Consent Screen** (User Type: External):
   - Scopes: `https://www.googleapis.com/auth/adwords`
4. Create **OAuth 2.0 Client ID** (Web Application):
   - Authorized Redirect URI: `https://<YOUR_APP_DOMAIN>/api/oauth/google/callback`

### B. Global Google Ads Webhook Receiver
- LeadIQ provides a single universal webhook receiver for all Google Ads accounts:
  `https://<YOUR_APP_DOMAIN>/api/webhooks/google`
- Webhook Key: Matches `GOOGLE_ADS_WEBHOOK_KEY` in your Cloudflare/Node environment.
- The server automatically maps incoming `lead_id` and `form_id` to the matching customer workspace.

---

## 3. LinkedIn Developer Portal (Lead Gen Forms)

1. Navigate to [developer.linkedin.com](https://developer.linkedin.com/) &rarr; **Create App**.
2. Associate your verified LinkedIn Company Page.
3. Under the **Products** tab, request access to **Lead Sync API** (under the Marketing Developer Platform).
4. Under **Auth** &rarr; OAuth 2.0 settings:
   - Authorized redirect URLs for your app:
     `https://<YOUR_APP_DOMAIN>/api/oauth/linkedin/callback`
5. Approved Scopes:
   - `r_ads_leadgen_automation` (Fetches form responses)
   - `r_basicprofile` (Identifies user profile name & avatar)
   - `rw_ads` (Manages lead webhooks)
6. Webhook Endpoint:
   `https://<YOUR_APP_DOMAIN>/api/webhooks/linkedin`

---

## 4. Master Environment Variables Checklist

Set these environment variables in your server configuration (Cloudflare Workers Secrets or Node.js `.env`):

```ini
# Application Domain
APP_PUBLIC_URL=https://crm.yourcompany.com
PORT=5000
NODE_ENV=production

# Server Master Key for AES-GCM OAuth Token Encryption (At Rest)
ENCRYPTION_KEY=your_32_character_master_secret_key_here

# Meta (Facebook, Instagram & WhatsApp)
META_APP_ID=your_meta_app_id
META_APP_SECRET=your_meta_app_secret
META_WEBHOOK_VERIFY_TOKEN=leadflow_meta_verify_secret_2026

# Google Ads
GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your_google_client_secret
GOOGLE_ADS_WEBHOOK_KEY=your_google_webhook_key_2026

# LinkedIn Marketing Platform
LINKEDIN_CLIENT_ID=your_linkedin_client_id
LINKEDIN_CLIENT_SECRET=your_linkedin_client_secret


# Supabase (Optional for direct PostgreSQL & Realtime)
SUPABASE_URL=https://your-supabase-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
```

---

## 5. How LeadIQ Routes Inbound Webhooks Automatically

```text
               Global Webhook Event Arrives
               POST /api/webhooks/{meta|google|linkedin}
                                │
                                ▼
         [Verify Signature (HMAC-SHA256 / Buffer Safe)]
                                │
                                ▼
         [Extract platform form_id or page_id from payload]
                                │
                                ▼
         [Lookup social_sources table in Database]
                                │
                                ▼
         [Match destination org_id / workspace automatically]
                                │
                                ▼
         [Run ingestLead() with workspace rules & deduplication]
                                │
                                ▼
   [Insert into Lead Queue, Auto-Assign Rep, Realtime Socket Dispatch]
```

End users **never need to set up webhooks or paste tokens**. Once they authorize via OAuth and tick their forms, all routing is handled dynamically by the platform.
