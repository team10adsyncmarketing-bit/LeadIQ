# LeadFlow CRM — Phase 4 Product & Engineering Roadmap

This document specifies **Item 1 (Implemented)** and **Items 2–8 (Planned Architecture & Exact Data Model Changes)** for LeadFlow CRM's next SaaS milestones.

---

## 1. Google OAuth Login (Implemented)
- **Status**: Implemented in `backend/src/routes/auth.js`, `backend/src/utils/crypto.js`, `frontend/src/context/AuthContext.jsx`, and `frontend/src/components/AuthScreen.jsx`.
- **Security Controls**:
  - Strict server-side `redirect_uri` allowlisting (`GOOGLE_LOGIN_REDIRECT_URI`, `APP_PUBLIC_URL`, `FRONTEND_URL`, `localhost` dev origins).
  - Signed short-lived HMAC `state` (`signOAuthState` / `verifyOAuthState`) + **PKCE (`S256` code_challenge / code_verifier)**.
  - Verified Google OAuth `access_token` / `refresh_token` encrypted at rest with AES-256-GCM (`v1:...`) in `integration_tokens` linked to `integrations(provider='google_auth')`.
  - Tenant-aware account linking by `email` (links existing org user or provisions an isolated tenant `organizations` + `users` row inside `dbRegisterOrgAndAdmin`).

---

## 2. Subscription Billing & Plan Limits (Stripe / Razorpay)
- **Scope**: Organization-level subscription plans (`starter`, `growth`, `enterprise`), metered usage limits (seats, monthly leads, active integrations, webhook calls), self-serve checkout, portal upgrades/cancellations, and idempotent billing webhooks.
- **Exact Data Model Changes**:
  - Extend `organizations`:
    - `plan_tier TEXT NOT NULL DEFAULT 'starter'`
    - `subscription_status TEXT NOT NULL DEFAULT 'trialing'` (`trialing | active | past_due | canceled`)
    - `trial_ends_at TIMESTAMPTZ`
    - `billing_customer_id TEXT`
    - `seat_limit INTEGER NOT NULL DEFAULT 5`
    - `monthly_lead_limit INTEGER NOT NULL DEFAULT 1000`
  - New table `subscriptions`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `provider TEXT NOT NULL` (`stripe | razorpay`), `external_subscription_id TEXT UNIQUE NOT NULL`, `plan_id TEXT NOT NULL`, `status TEXT NOT NULL`, `current_period_start TIMESTAMPTZ`, `current_period_end TIMESTAMPTZ`, `cancel_at_period_end BOOLEAN DEFAULT FALSE`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
  - New table `billing_events` (idempotency via `external_event_id UNIQUE`):
    - `id TEXT PRIMARY KEY`, `organization_id TEXT REFERENCES organizations(id)`, `provider TEXT NOT NULL`, `external_event_id TEXT UNIQUE NOT NULL`, `event_type TEXT NOT NULL`, `payload JSONB`, `processed_at TIMESTAMPTZ`.
  - Enforce RLS policy on `subscriptions` and `billing_events` scoped by `organization_id`.

---

## 3. Team Invitations & Role-Based Permissions Matrix
- **Scope**: Email/token invite workflow (`Admin` invites `Team Leader` / `Sales Executive` / `Viewer` into the same `organization_id`), expiring single-use invite tokens, seat-limit checks, and granular permission enforcement per action (`leads.export`, `leads.delete`, `integrations.manage`, `billing.manage`).
- **Exact Data Model Changes**:
  - New table `organization_invitations`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `email TEXT NOT NULL`, `role TEXT NOT NULL`, `token_hash TEXT UNIQUE NOT NULL`, `invited_by TEXT REFERENCES users(id) ON DELETE SET NULL`, `status TEXT NOT NULL DEFAULT 'pending'` (`pending | accepted | revoked | expired`), `expires_at TIMESTAMPTZ NOT NULL`, `accepted_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
    - Unique partial index on `(organization_id, lower(email)) WHERE status = 'pending'`.
  - Extend `users`:
    - `permissions JSONB NOT NULL DEFAULT '{}'::jsonb` (optional role overrides).
    - `last_login_at TIMESTAMPTZ`.

---

## 4. Custom Fields & Dynamic Pipeline Stages
- **Scope**: Allow each tenant (`organization_id`) to define custom lead attributes (`text`, `number`, `select`, `date`, `boolean`) and custom Kanban/status pipeline stages with win probabilities and ordering, without altering core SQL columns.
- **Exact Data Model Changes**:
  - New table `custom_field_definitions`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `entity_type TEXT NOT NULL DEFAULT 'lead'`, `field_key TEXT NOT NULL`, `label TEXT NOT NULL`, `field_type TEXT NOT NULL`, `options JSONB NOT NULL DEFAULT '[]'::jsonb`, `is_required BOOLEAN NOT NULL DEFAULT FALSE`, `display_order INTEGER NOT NULL DEFAULT 0`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `UNIQUE(organization_id, entity_type, field_key)`.
  - New table `pipeline_stages`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `name TEXT NOT NULL`, `slug TEXT NOT NULL`, `color TEXT NOT NULL DEFAULT '#6366f1'`, `position INTEGER NOT NULL`, `win_probability INTEGER NOT NULL DEFAULT 0`, `is_closed_won BOOLEAN DEFAULT FALSE`, `is_closed_lost BOOLEAN DEFAULT FALSE`, `UNIQUE(organization_id, slug)`.
  - `leads.custom_fields` (existing `JSONB`) validates against `custom_field_definitions` with `zod` dynamically per org; GIN index on `leads.custom_fields` for fast filtering.

---

## 5. Multi-Step Email & WhatsApp Drip Sequences
- **Scope**: Automated follow-up workflows triggered by lead creation, status change, or inactivity (e.g., Day 0 WhatsApp welcome -> Day 2 Email case study -> Day 5 Rep call task), automatically halting on reply or status transition to `Closed Won` / `Closed Lost`.
- **Exact Data Model Changes**:
  - New table `drip_sequences`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `name TEXT NOT NULL`, `trigger_event TEXT NOT NULL`, `trigger_filter JSONB NOT NULL DEFAULT '{}'::jsonb`, `active BOOLEAN NOT NULL DEFAULT TRUE`, `created_at TIMESTAMPTZ`.
  - New table `drip_steps`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `sequence_id TEXT NOT NULL REFERENCES drip_sequences(id) ON DELETE CASCADE`, `step_order INTEGER NOT NULL`, `delay_minutes INTEGER NOT NULL DEFAULT 0`, `channel TEXT NOT NULL` (`whatsapp | email | task`), `template_id TEXT`, `subject TEXT`, `body TEXT NOT NULL`, `UNIQUE(sequence_id, step_order)`.
  - New table `drip_enrollments`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `sequence_id TEXT NOT NULL REFERENCES drip_sequences(id) ON DELETE CASCADE`, `lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE`, `current_step INTEGER NOT NULL DEFAULT 1`, `status TEXT NOT NULL DEFAULT 'active'` (`active | paused | completed | exited`), `next_run_at TIMESTAMPTZ`, `exit_reason TEXT`, `created_at TIMESTAMPTZ`, `UNIQUE(sequence_id, lead_id)`.
  - Executed reliably via Cloudflare Queues + scheduled maintenance cron sweep.

---

## 6. Two-Way Email Sync (Gmail / Microsoft 365) & Calendar Booking
- **Scope**: Per-rep OAuth mailbox & calendar connection to log inbound/outbound lead email threads directly on the lead timeline and embed rep availability links that book meetings into `followups` automatically.
- **Exact Data Model Changes**:
  - Extend `integrations` `provider` enum/values to include `gmail`, `microsoft_365`, `google_calendar`.
  - New table `lead_emails`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE`, `user_id TEXT REFERENCES users(id) ON DELETE SET NULL`, `external_message_id TEXT NOT NULL`, `thread_id TEXT`, `direction TEXT NOT NULL` (`inbound | outbound`), `from_address TEXT NOT NULL`, `to_addresses JSONB NOT NULL`, `subject TEXT`, `body_preview TEXT`, `sent_at TIMESTAMPTZ NOT NULL`, `UNIQUE(organization_id, external_message_id)`.
  - Extend `followups`:
    - `external_calendar_event_id TEXT`, `meeting_url TEXT`, `attendee_email TEXT`.

---

## 7. Compliance, GDPR/DPDP Audit Log & Data Erasure Pipeline
- **Scope**: Immutable security/audit trail for logins, exports, role changes, and key rotations, plus automated customer data export & verifiable erasure ("Right to be Forgotten") aligned with `/data-deletion` and `/privacy`.
- **Exact Data Model Changes**:
  - New table `audit_logs` (append-only, indexed on `(organization_id, created_at DESC)`):
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `actor_user_id TEXT`, `action TEXT NOT NULL`, `resource_type TEXT NOT NULL`, `resource_id TEXT`, `request_id TEXT`, `ip_address TEXT`, `metadata JSONB NOT NULL DEFAULT '{}'::jsonb`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  - New table `data_erasure_requests`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `subject_email TEXT`, `subject_phone TEXT`, `requested_by TEXT`, `status TEXT NOT NULL DEFAULT 'queued'` (`queued | completed | failed`), `completed_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.

---

## 8. Outbound Webhooks & Public REST API v2 with Rate Quotas
- **Scope**: Tenant-configured outbound webhook subscriptions (signed with `X-LeadIQ-Signature` HMAC-SHA256) fired asynchronously via Cloudflare Queues when leads are created, assigned, or won, plus scoped API keys (`read:leads`, `write:leads`) with per-org rate limiting in Durable Objects/Redis.
- **Exact Data Model Changes**:
  - New table `outbound_webhook_endpoints`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `url TEXT NOT NULL`, `secret_ciphertext TEXT NOT NULL`, `events JSONB NOT NULL DEFAULT '["lead.created","lead.status_changed"]'::jsonb`, `enabled BOOLEAN NOT NULL DEFAULT TRUE`, `last_status_code INTEGER`, `last_delivered_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  - New table `outbound_webhook_deliveries`:
    - `id TEXT PRIMARY KEY`, `organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`, `endpoint_id TEXT NOT NULL REFERENCES outbound_webhook_endpoints(id) ON DELETE CASCADE`, `event_type TEXT NOT NULL`, `payload JSONB NOT NULL`, `status TEXT NOT NULL` (`pending | delivered | failed | dead_letter`), `attempts INTEGER NOT NULL DEFAULT 0`, `response_code INTEGER`, `next_retry_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  - Extend `api_keys`:
    - `scopes JSONB NOT NULL DEFAULT '["read:leads","write:leads"]'::jsonb`, `rate_limit_per_min INTEGER NOT NULL DEFAULT 120`.
