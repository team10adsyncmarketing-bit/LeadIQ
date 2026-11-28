# LeadFlow CRM 2.0 (LeadIQ)

> **Sales Team Management & Real-Time Lead Tracking Platform**  
> Cloud-based centralized lead collection, auto-assignment, telephony tracking, and employee activity monitoring.

---

## ⚡ Quick Start

### 1. Start Backend Server
```bash
cd backend
npm install
# Copy backend/.env.example to backend/.env and set DATABASE_URL (pooled Neon PostgreSQL URL)
npm start
```
*Backend runs on `http://localhost:5000` with WebSocket support. The app runs purely from `DATABASE_URL` via `@neondatabase/serverless` — `neon login` / the Neon CLI is completely optional and only needed for CLI-based branch or database management.*

### 2. Start Frontend App
```bash
cd frontend
npm install
npm run dev
```
*Frontend runs on `http://localhost:5173`.*

---

## 🌟 Key Features

1. **Multi-Channel Ingestion & Deduplication**:
   - Ingest leads from Facebook Ads, Google Ads, Website Forms, QR Codes, and CSV/Excel uploads.
   - Built-in duplicate check based on phone numbers and email addresses.
   - Interactive webhook simulator sandbox for live testing.

2. **Automated Lead Assignment Engine**:
   - Round-Robin distribution across active sales representatives.
   - Workload-balancing auto-assignment (allocates incoming leads to the rep with the lowest active deal load).
   - Bulk reassignment and manual transfer tools.

3. **Telephony & Call Management**:
   - In-app interactive click-to-call modal with live duration timer.
   - Call outcome disposition tagging (`Connected`, `Busy`, `No Answer`, `Wrong Number`, `Meeting Fixed`).
   - Call notes recording and direct WhatsApp Click-to-Chat trigger.

4. **Teams & Squad Hierarchy (LLD Module 3)**:
   - Dedicated Teams view with team leaders, sales executives, and target quota attainment tracking.
   - Interactive modal to create new sales teams and allocate representatives.

5. **Business Intelligence & Reporting (LLD Module 9)**:
   - Daily Activity Reports (calls today, fresh inbound leads, deals won).
   - Weekly Velocity Reports (conversion rate, turnaround response times).
   - Monthly Revenue & Channel Attribution (pipeline size, quota progress).
   - Employee Productivity Matrix (rep-level leads, calls, deals, and closed revenue).

6. **In-App Notification Center (LLD Module 8)**:
   - Real-time notification bell with unread badge counter and floating popover.
   - "Mark all as read" action.

7. **Pipeline Enhancement & 1-Click CSV Export (LLD Module 4)**:
   - Added `Proposal Sent` stage to the Kanban pipeline and lead status machine.
   - 1-click **Export Leads (CSV)** download triggered directly from the pipeline header.

8. **Immutable Activity & Audit Trails**:
   - Every single action (calls made, notes added, status changes, deals won, lead transfers) is timestamped and recorded in real time.
   - Live stream broadcasts updates to all active users via Socket.IO.

5. **Multi-Role Portal Switcher**:
   - Seamless 1-click role switcher in the header to view the platform as **Admin**, **Team Leader**, or **Sales Executive**.

---

## 📁 Project Structure

```
d:/LEADIQ2.0/
├── backend/
│   ├── src/
│   │   ├── data/seedData.js       # Realistic initial leads, reps, & activities
│   │   ├── store/index.js         # Data store & query engine
│   │   ├── services/
│   │   │   ├── activityLogger.js  # Immutable audit logging service
│   │   │   ├── assignmentEngine.js# Round-Robin & workload balancing logic
│   │   │   └── socketService.js   # Real-time WebSocket broadcasting
│   │   └── routes/api.js          # REST API endpoints
│   ├── server.js                  # Express + Socket.IO server entry
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── context/
│   │   │   ├── AuthContext.jsx    # User role & persona switching
│   │   │   └── SocketContext.jsx  # Live socket sync & toast notifications
│   │   ├── components/
│   │   │   ├── Sidebar.jsx        # Navigation & real-time connection status
│   │   │   ├── Header.jsx         # Search, quick actions & role switcher
│   │   │   ├── LeadDetailDrawer.jsx # Touchpoint history & action drawer
│   │   │   ├── CallModal.jsx      # Click-to-call dialer & disposition logger
│   │   │   ├── AddLeadModal.jsx   # Inbound lead entry with deduplication
│   │   │   ├── BulkImportModal.jsx# Batch CSV ingestion & team allocation
│   │   │   └── WebhookSandboxModal.jsx # Live webhook intake simulator
│   │   ├── views/
│   │   │   ├── DashboardView.jsx  # Sales intelligence & team telemetry
│   │   │   ├── LeadsView.jsx      # Dual Table & Kanban pipeline view
│   │   │   ├── FollowUpsView.jsx  # Callbacks & meeting reminders
│   │   │   ├── AssignmentEngineView.jsx # Routing rules & capacity bars
│   │   │   └── ActivitiesAuditView.jsx  # Searchable employee audit trail
│   │   ├── index.css              # Glassmorphic dark design system
│   │   └── App.jsx                # Application root
│   ├── vite.config.js             # Dev server & API proxy
│   └── index.html
└── docs/
    ├── HLD.md                     # High-Level Design document
    └── IMPLEMENTATION_SUMMARY.md  # Implementation & verification summary
```

---

## 🔌 Privyr-Style Integrations Platform & Production Handoff

### 1. Supabase Migration (Idempotent)
Run [20261127000000_privyr_integrations_platform.sql](file:///d:/LEADIQ2.0/supabase/migrations/20261127000000_privyr_integrations_platform.sql) in your Supabase SQL Editor or via Supabase CLI:
```bash
supabase db push
# Or run in Supabase Dashboard -> SQL Editor (idempotent, preserves existing data)
```
Tables added/extended: `organizations`, `integrations`, `integration_tokens` (`service_role`-only RLS), `lead_sources`, `campaigns`, `webhook_events`, `leads`, `lead_activities`, `followups`, `assignments`, `automation_rules`, and `whatsapp_messages`.

### 2. Platform Credentials, Redirect URIs & Webhooks to Register

| Platform | Required Console Setup | Redirect URI / Webhook URL | Works Before Approval? |
| :--- | :--- | :--- | :--- |
| **Website Forms** | None | `POST https://leadflow-crm-2vc.pages.dev/api/public/leads/:orgPublicKey` | **Yes — works Day 1** |
| **Exotel Calling** | Org Admin enters API Key, Token, SID, Subdomain, Virtual Number in UI | Verified live via `/v1/Accounts/{sid}.json` | **Yes — works Day 1** |
| **Meta Lead Ads** | Meta Business App + App Review (`pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `leads_retrieval`) | Redirect: `https://leadflow-crm-2vc.pages.dev/api/integrations/meta/callback`<br/>Webhook: `https://leadflow-crm-2vc.pages.dev/api/webhooks/meta` | Dev/Test users only until App Review passes |
| **WhatsApp Business** | Meta App + WhatsApp Embedded Signup + Business Verification (`whatsapp_business_management`, `whatsapp_business_messaging`) | Redirect: `https://leadflow-crm-2vc.pages.dev/api/integrations/whatsapp/callback`<br/>Webhook: `https://leadflow-crm-2vc.pages.dev/api/webhooks/whatsapp` | Sandbox test numbers only until approved |
| **Google Ads** | Google Cloud OAuth Client + Google Ads API Developer Token approval | Redirect: `https://leadflow-crm-2vc.pages.dev/api/integrations/google_ads/callback`<br/>Webhook: `https://leadflow-crm-2vc.pages.dev/api/webhooks/google-ads` | Webhook mode works immediately; API account listing/sync requires approved Developer Token |
| **Google Sheets** | Google Cloud OAuth Client (`spreadsheets`, `drive.readonly`) + OAuth Consent verification | Redirect: `https://leadflow-crm-2vc.pages.dev/api/integrations/google_sheets/callback` | Test users immediately; public users after OAuth verification |

### 3. Order to Go Live
1. Set Cloudflare Worker secrets in `backend/` (`INTEGRATION_ENCRYPTION_KEY`, `OAUTH_STATE_SECRET`, `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`).
2. Deploy Worker + Queue + Cron (`cd backend && npx wrangler deploy`) and Pages (`cd frontend && npx wrangler pages deploy dist --project-name=leadflow-crm --branch=main`).
3. Enable **Website Forms** & **Exotel Calling** immediately for clients.
4. Register Meta/WhatsApp/Google redirect URIs & webhook URLs, submit Meta App Review + Google Ads Developer Token application (meanwhile the UI clearly displays `Pending platform approval` instead of crashing).

### 4. Local Webhook Testing (`cloudflared` + `curl`)
```bash
# 1. Start local backend
cd backend && npm start

# 2. Expose localhost:5000 over HTTPS
cloudflared tunnel --url http://localhost:5000

# 3. Test Website Public Endpoint
curl -X POST http://localhost:5000/api/public/leads/org_default_public \
  -H "Content-Type: application/json" \
  -d '{"name":"QA Lead","phone":"+919876543210","email":"qa@example.com","source":"Website"}'

# 4. Test Meta Webhook Handshake
curl "http://localhost:5000/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=leadflow_meta_verify_secret_2026&hub.challenge=12345"
```

### 5. Manual QA Checklist
- [ ] Switch role to `Sales Executive` in header → verify Integrations page shows read-only notice and mutation calls return `403`.
- [ ] Switch back to `Admin` → open **Website Forms → Manage** → click **Send test lead** → verify lead appears in Lead Inbox with `NEW` badge & sound/toast.
- [ ] Send duplicate phone/email via Website endpoint → verify it merges as a touchpoint activity instead of creating a duplicate lead.
- [ ] Open **Exotel Calling → Manage** → test invalid vs valid credentials.
- [ ] Open a lead drawer → **WhatsApp** tab → verify 24h window indicator & template selector.
- [ ] Run `cd backend && npm test` and `cd frontend && npm run build`.

