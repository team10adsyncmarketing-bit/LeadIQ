# Cloudflare Deployment & Live Inbound Ingestion Guide

## LeadFlow CRM 2.0 (LeadIQ)

This guide provides end-to-end instructions for deploying **LeadFlow CRM** to **Cloudflare** and connecting real live leads from **Website Forms**, **Facebook & Instagram Lead Ads**, and **Google Ads Campaigns**.

---

## 1. Zero Dummy Data & Real-Time Ingestion Architecture

All hardcoded/mock leads have been removed. The database starts with a **clean slate** and persists all real incoming data directly to disk (`backend/data/db.json`) or MongoDB.

```
┌────────────────────────────────────────────────────────────────────────┐
│                        Real Inbound Channels                           │
│  • Your Website Contact Form (WordPress / Webflow / Shopify / Next.js)  │
│  • Meta (Facebook & Instagram) Lead Ads Campaign Webhooks              │
│  • Google Ads Lead Form Extensions Webhooks                            │
│  • Custom REST API & Zapier / Make Webhooks                            │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ HTTPS Webhook POST
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│               Cloudflare Network (SSL, Edge Protection)                │
│         https://crm.yourdomain.com / https://api.yourdomain.com        │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│              LeadFlow CRM Ingestion Engine (Port 5000)                 │
│  1. Duplicate Validation (Checks phone/email against database)        │
│  2. Auto-Assignment (Round-Robin / Workload-Balancing)                 │
│  3. Permanent Persistence (Stored immediately in database)             │
│  4. Socket.IO Live Broadcast (Flashing alert on Rep's dashboard)       │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Deploying the Frontend to Cloudflare Pages

### Option A: Via Cloudflare Dashboard (GitHub / GitLab)
1. Push your repository to GitHub.
2. In the [Cloudflare Dashboard](https://dash.cloudflare.com/), go to **Workers & Pages** ➔ **Create application** ➔ **Pages** ➔ **Connect to Git**.
3. Select your repository and configure the build settings:
   - **Framework preset**: `Vite`
   - **Build command**: `npm run build`
   - **Build output directory**: `frontend/dist`
   - **Root directory**: `frontend`
4. In Environment variables, set:
   - `VITE_API_URL`: `https://api.yourdomain.com` (your backend URL)
5. Click **Save and Deploy**. Cloudflare will deploy your site to `https://leadflow-crm.pages.dev` with free SSL and edge caching.

### Option B: Via Wrangler CLI (Direct Terminal Deploy)
From the `frontend` directory:
```bash
cd frontend
npm run build
npx wrangler pages deploy dist --project-name=leadflow-crm
```

The included `frontend/public/_redirects` ensures client-side SPA routing (`/* /index.html 200`) works automatically on Cloudflare Pages.

---

## 3. Deploying the Backend with Cloudflare Tunnel (`cloudflared`)

Since the backend provides real-time WebSockets (`Socket.IO`), voice call tracking, and webhook receivers, the cleanest and most secure way to run it with Cloudflare is via **Cloudflare Tunnel**.

With Cloudflare Tunnel, your server runs on your machine, VM, or VPS without opening any public router ports. Cloudflare handles SSL, DDoS protection, and custom domain routing.

### Step-by-Step Tunnel Setup:
1. Install `cloudflared`:
   - **Windows**: `winget install Cloudflare.cloudflared`
   - **Linux**: `sudo apt install cloudflared`
   - **Mac**: `brew install cloudflare/cloudflare/cloudflared`
2. Authenticate with your Cloudflare account:
   ```bash
   cloudflared tunnel login
   ```
3. Create a tunnel:
   ```bash
   cloudflared tunnel create leadflow-backend
   ```
4. Route your custom domain (e.g. `api.yourdomain.com`) to the tunnel:
   ```bash
   cloudflared tunnel route dns leadflow-backend api.yourdomain.com
   ```
5. Start your backend server:
   ```bash
   cd backend
   npm start
   ```
6. Run the tunnel to forward traffic directly to port 5000 with WebSocket support:
   ```bash
   cloudflared tunnel run --url http://localhost:5000 leadflow-backend
   ```
*Your backend is now live with HTTPS at `https://api.yourdomain.com`!*

---

## 4. Connecting Meta (Facebook & Instagram) Lead Ads

Whenever a prospect fills out a Lead Ad on Facebook or Instagram, Meta sends an instant webhook event to your CRM.

### Step 1: Open Meta for Developers
1. Go to [developers.facebook.com](https://developers.facebook.com/) and open your App (or create a Business App).
2. Add the **Webhooks** product to your app.
3. Select **Page** from the dropdown and click **Subscribe to this object**.

### Step 2: Configure the Webhook
Enter the details from your CRM's **Website & Ads Ingestion** tab:
- **Callback URL**: `https://api.yourdomain.com/api/integrations/meta/webhook`
- **Verify Token**: `leadflow_meta_verify_secret_2026` (or the token you set in your CRM)
- Click **Verify and Save**. The LeadFlow backend automatically completes the `hub.challenge` handshake.

### Step 3: Subscribe to Leadgen
1. Under Page Webhooks, locate the **leadgen** row.
2. Click **Subscribe**.
3. Under App Roles or Business Manager, grant your App permission to read leads from your Facebook Page.

### Step 4: Test Real-Time Intake
Open the official [Meta Lead Ads Testing Tool](https://developers.facebook.com/tools/lead-ads-testing):
1. Select your Facebook Page and Lead Form.
2. Click **Create Lead**.
3. Watch the lead appear on your LeadFlow CRM dashboard in real time with an audio/toast notification!

---

## 5. Connecting Google Ads Campaign Lead Forms

Google Ads allows you to attach lead forms directly to Search, Video, and Discovery campaigns.

1. Open your **Google Ads Account**.
2. Go to **Ads & assets** ➔ **Assets** ➔ **Lead form**.
3. Create or edit your Lead Form.
4. Scroll to **Manage your leads with a webhook**:
   - **Webhook URL**: `https://api.yourdomain.com/api/integrations/google-ads`
   - **Key**: `leadflow_google_ads_key_2026` (or the key in your CRM)
5. Click **Send test data**.
6. Google Ads will dispatch test lead columns (`FIRST_NAME`, `PHONE_NUMBER`, `EMAIL`).
7. Check your LeadFlow CRM pipeline—the lead appears instantly under Google Ads!

---

## 6. Embedding Real-Time Lead Capture on Any Website

You can capture leads directly from your existing website (WordPress, Webflow, Squarespace, Shopify, or custom HTML/React).

### Copy & Paste Embed Snippet:
Add this code anywhere on your website:

```html
<!-- LeadFlow CRM Real-Time Website Lead Capture Form -->
<form id="leadflow-website-form" style="display: flex; flex-direction: column; gap: 10px; max-width: 400px;">
  <input type="text" name="name" placeholder="Full Name" required style="padding: 10px; border-radius: 6px; border: 1px solid #ccc;" />
  <input type="email" name="email" placeholder="Email Address" required style="padding: 10px; border-radius: 6px; border: 1px solid #ccc;" />
  <input type="tel" name="phone" placeholder="Phone Number" required style="padding: 10px; border-radius: 6px; border: 1px solid #ccc;" />
  <input type="text" name="company" placeholder="Company Name" style="padding: 10px; border-radius: 6px; border: 1px solid #ccc;" />
  <textarea name="message" placeholder="How can we help?" rows="3" style="padding: 10px; border-radius: 6px; border: 1px solid #ccc;"></textarea>
  <button type="submit" style="padding: 12px; background: #6366f1; color: #fff; font-weight: bold; border: none; border-radius: 6px; cursor: pointer;">
    Submit Inquiry
  </button>
</form>

<script>
document.getElementById('leadflow-website-form').addEventListener('submit', function(e) {
  e.preventDefault();
  const formData = new FormData(this);
  const data = Object.fromEntries(formData.entries());
  data.source = "Website";
  data.sourceCampaign = window.location.pathname;

  fetch('https://api.yourdomain.com/api/integrations/website-lead', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  })
  .then(res => res.json())
  .then(res => {
    alert('Thank you! Our sales team has received your inquiry.');
    document.getElementById('leadflow-website-form').reset();
  })
  .catch(err => {
    console.error('Submission failed:', err);
    alert('Submission error. Please call our sales team directly.');
  });
});
</script>
```

---

## 7. Verifying Real-Time Socket.IO Synchronization

When a lead enters via any channel:
1. The **Backend Ingestion Engine** deduplicates the contact.
2. The **Assignment Engine** determines which active sales rep receives the lead (Round-Robin or least-loaded queue).
3. The **Audit Service** logs an immutable entry with exact timestamps.
4. The **Socket.IO Real-Time Layer** broadcasts the event to all connected browser clients.
5. A live notification flashes on the assigned sales representative's dashboard, ready for a **1-click call** or **WhatsApp message**!
