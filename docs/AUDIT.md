# LeadFlow CRM (LeadIQ 2.0) — Security, Persistence & Multi-Tenancy Audit

**Audit Date:** 2026-11-28  
**Runtime Audited:** React + Vite SPA (`frontend/`), Cloudflare Worker + Durable Object (`backend/src/worker.js`), Node Express (`backend/server.js`), Neon PostgreSQL (`backend/src/db/neon.js`, `backend/migrations/001_neon_init.sql`).

---

## Executive Summary

While Neon PostgreSQL connectivity (`/health`) and basic snapshot sync work, **multi-tenant isolation, authentication, normalized persistence, transactions, and input validation are critically broken or incomplete** for a multi-tenant SaaS:
1. **Authentication & Tenant Spoofing (CRITICAL):** `resolveAuthContext` trusts unverified `X-Org-Id`, `X-User-Role`, and `X-User-Id` request headers, and `POST /api/login` issues unverified `jwt_token_<uuid>` strings without password checking or signature verification.
2. **Widespread Cross-Tenant IDORs (CRITICAL):** Most endpoints in `backend/src/routes/api.js`, `hub.js`, `integrations.js`, `oauth.js`, and `v1.js` query global `store` arrays without scoping by verified `organization_id`, allowing any caller to read, modify, assign, export, or delete another tenant's leads, users, teams, follow-ups, notifications, and API keys.
3. **Dual Source of Truth & Incomplete Persistence (HIGH):** Normalized Neon tables (`leads`, `lead_activities`, `followups`, `users`, `teams`, `api_keys`, etc.) either lack tables/sync or diverge from `app_state.store_snapshot` (`leads` capped at 200 rows; deletes never remove rows from `leads`; `0` foreign keys in `public` schema).
4. **No SQL Transactions (HIGH):** Multi-step writes (lead creation + activity log + assignment, bulk import, status transitions, call logs, duplicate merges) execute in memory with async best-effort Neon sync (`enqueueNeonSync`) instead of atomic PostgreSQL transactions.
5. **Secret Exposure in Legacy Endpoints (CRITICAL):** `GET /api/integrations/config` returns raw `settings` secrets, and `GET /api/hub/connections` returns `secret` in plaintext JSON.

---

## Audit Findings Table (All 9 Areas)

| # | Area | Item / Finding | Status | Evidence (File & Line) | Severity |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1.1 | Migration Completeness | `app_state` JSONB blob acts as primary store while normalized tables (`lead_activities`, `followups`, `lead_sources`, `campaigns`) stay empty or stale | **BROKEN** | `backend/src/db/neon.js:187-368`, live Neon query (`app_state=1`, `leads=5`, `lead_activities=0`, `followups=0`) | **High** |
| 1.2 | Migration Completeness | `users`, `teams`, `notifications`, `api_keys`, `assignment_rules`, `lead_notes`, `integration_connections`, `integration_events`, `field_mappings` have **no** Neon tables in `001_neon_init.sql` or `neon.js` | **BROKEN** | `backend/migrations/001_neon_init.sql:1-169`, `backend/src/db/neon.js:24-182` | **High** |
| 1.3 | Migration Completeness | `persistSnapshotAndTables` caps `leads` at `.slice(0, 200)` and never deletes removed leads/integrations from Neon tables | **BROKEN** | `backend/src/db/neon.js:282-313` | **High** |
| 1.4 | Migration Completeness | Legacy filesystem fallback (`backend/data/db.json`) and Durable Object KV (`kv` table) still act as local/edge state caches | **RISK** | `backend/src/store/index.js:7,481-493`, `backend/src/worker.js:76-119` | **Medium** |
| 1.5 | Migration Completeness | Old `supabase/migrations/` SQL files remain in repo (unused at runtime; contain Supabase-only `auth.jwt()` / `auth.role()`) | **RISK** | `supabase/migrations/20261015000000_integrations_hub.sql:98-152`, `20261127000000_privyr_integrations_platform.sql:258-347` | **Low** |
| 1.6 | Migration Completeness | Frontend does not use `localStorage` as a database; all views fetch `/api/*` | **OK** | `frontend/src` scan (`0` `localStorage`/`supabase` hits) | **Info** |
| 2.1 | CRUD Coverage | Leads: Create/Read/Update/Delete work in memory & snapshot, but `DELETE /api/leads/:id` leaves orphaned rows in Neon `leads` table | **BROKEN** | `backend/src/routes/api.js:445-464`, `backend/src/db/neon.js:282-313` | **High** |
| 2.2 | CRUD Coverage | Users, Teams, Notes, Follow-ups, Notifications, Assignment Rules, API Keys only persist inside `app_state` JSONB blob, not normalized Neon tables | **BROKEN** | `backend/src/routes/api.js:72-192,627-716`, `backend/src/routes/v1.js:72-102` | **High** |
| 2.3 | CRUD Coverage | Integrations & `integration_tokens` upsert to Neon, but `disconnectIntegration` deletes token in memory without deleting row in Neon `integration_tokens` | **BROKEN** | `backend/src/store/index.js:1456-1467`, `backend/src/db/neon.js:259-280` | **High** |
| 2.4 | CRUD Coverage | `POST /api/reset` wipes leads/keys in store and calls `initEmpty()`, dangerous if exposed without strict admin/auth guard | **RISK** | `backend/src/routes/api.js:987-991`, `backend/src/store/index.js:833` | **High** |
| 3.1 | Data Consistency | **Zero** foreign key constraints exist in Neon `public` schema (`pg_constraint WHERE contype='f'` returned 0 `public` FKs) | **BROKEN** | `backend/src/db/neon.js:24-182` (omitted `REFERENCES`), live Neon audit query | **High** |
| 3.2 | Data Consistency | `PersistentDataStore` keeps duplicate `app_state` snapshot AND normalized tables; in-memory mutations can diverge from Neon if async `waitUntil` fails | **BROKEN** | `backend/src/db/neon.js:198-375`, `backend/src/worker.js:74-82` | **High** |
| 3.3 | Data Consistency | Leads missing `NOT NULL` / `UNIQUE(organization_id, source_provider, external_lead_id)` in Neon DDL (`backend/migrations/001_neon_init.sql`) | **RISK** | `backend/migrations/001_neon_init.sql:101-127` | **Medium** |
| 3.4 | Data Consistency | Denormalized counters (`lead_count`, `callsCount`, `currentRevenue`) are incremented in memory without transactional recount/sync | **RISK** | `backend/src/store/index.js:1580-1589`, `backend/src/routes/api.js:157,589` | **Medium** |
| 4.1 | Transactions | `POST /api/leads` (create lead + activity log + auto-assign) is not inside a DB transaction | **BROKEN** | `backend/src/routes/api.js:250-321` | **High** |
| 4.2 | Transactions | `POST /api/leads/bulk` / `/import` (loop creating leads + assigning + activity log) has no transaction or rollback on mid-batch failure | **BROKEN** | `backend/src/routes/api.js:331-400`, `backend/src/routes/hub.js:220-255` | **High** |
| 4.3 | Transactions | `PATCH /api/leads/:id/status`, `POST /api/leads/:id/call`, `POST /api/leads/:id/note`, `POST /api/leads/:id/follow-up` perform non-atomic read-modify-write + activity log | **BROKEN** | `backend/src/routes/api.js:403-443,584-690` | **High** |
| 4.4 | Transactions | `POST /api/leads/:id/assign`, `/assignLead`, `/reassignLead`, `/bulkAssign`, `/assignment/bulk`, `/assignment/round-robin` are non-atomic | **BROKEN** | `backend/src/routes/api.js:469-535`, `backend/src/services/assignmentEngine.js` | **High** |
| 4.5 | Transactions | `ingestLead` (dedupe/merge + create lead + update source counter + log activity + notification + integration event) has no DB transaction | **BROKEN** | `backend/src/services/leadIngestionPipeline.js:38-415` | **High** |
| 5.1 | Tenant Isolation | `resolveAuthContext` derives `organizationId`, `role`, and `userId` directly from unverified client headers `X-Org-Id`, `X-User-Role`, `X-User-Id` | **BROKEN** | `backend/src/middleware/auth.js:15-38` | **Critical** |
| 5.2 | Tenant Isolation | `GET/PUT/DELETE /api/users`, `/api/teams`, `PUT/PATCH/DELETE /api/leads/:id`, `POST /api/leads/:id/assign|call|note|follow-up` have **no org check (IDOR)** | **BROKEN** | `backend/src/routes/api.js:72-192,323-328,403-690` | **Critical** |
| 5.3 | Tenant Isolation | `GET /api/leads/export`, `GET /api/activities`, `GET /api/activities/:leadId`, `GET /api/follow-ups`, `GET/PATCH /api/notifications`, `GET /api/reports/*`, `GET /api/analytics/dashboard`, `GET /api/dashboard/*` are unauthenticated / missing verified tenant filter (IDOR) | **BROKEN** | `backend/src/routes/api.js:213-228,555-565,692-927` | **Critical** |
| 5.4 | Tenant Isolation | `POST /api/assignLead`, `/reassignLead`, `/bulkAssign`, `/assignment/bulk`, `/assignment/round-robin`, `/assignment/rules` have no org isolation (IDOR) | **BROKEN** | `backend/src/routes/api.js:479-550` | **Critical** |
| 5.5 | Tenant Isolation | `hub.js` (`/api/hub/*`), `integrations.js` (`/api/integrations/*`), `oauth.js` (`/api/oauth/*`), `v1.js` (`/api/v1/api-keys`) operate globally without verified `organization_id` isolation | **BROKEN** | `backend/src/routes/hub.js:13-277`, `integrations.js:33-455`, `oauth.js:60-349`, `v1.js:72-102` | **Critical** |
| 5.6 | Tenant Isolation | `privyrIntegrations.js` scopes `integrations`, `leads`, `webhookEvents`, `whatsappMessages` by `req.auth.organizationId`, but relies on spoofable `auth.js` headers | **RISK** | `backend/src/routes/privyrIntegrations.js:74-570` | **Critical** |
| 5.7 | Tenant Isolation | Postgres Row Level Security (RLS) is not enabled in Neon `public` tables | **RISK** | `backend/migrations/001_neon_init.sql:1-169` | **Medium** |
| 6.1 | Auth & Authorization | `POST /api/login` never checks a password hash (accepts any password) and returns an unsigned fake `jwt_token_<uuid>`; `POST /api/refresh-token` mints tokens unconditionally | **BROKEN** | `backend/src/routes/api.js:19-67` | **Critical** |
| 6.2 | Auth & Authorization | Non-public endpoints under `/api/*`, `/api/hub/*`, `/api/v1/api-keys`, `/api/integrations/*` accept completely unauthenticated requests (fallback to `usr_admin`) | **BROKEN** | `backend/src/middleware/auth.js:22-24` | **Critical** |
| 6.3 | Auth & Authorization | `POST /api/reset`, `POST /api/integrations/clear-all-leads`, `POST /api/users`, `DELETE /api/users/:id` lack admin role checks | **BROKEN** | `backend/src/routes/api.js:106-134,987-991`, `integrations.js:435` | **Critical** |
| 6.4 | Auth & Authorization | No rate limiting on `/api/login` or `/api/forgot-password` | **RISK** | `backend/src/routes/api.js:19-60` | **Medium** |
| 7.1 | Secrets & Tokens | `GET /api/integrations/config` returns `settings` containing `apiKey`, `metaAppSecret`, `metaAccessToken`, `whatsAppAccessToken`, `linkedInClientSecret` | **BROKEN** | `backend/src/routes/integrations.js:84-140` | **Critical** |
| 7.2 | Secrets & Tokens | `GET /api/hub/connections` and `GET /api/hub/connections/:id` return webhook `secret` unconditionally in JSON (even to non-admins) | **RISK** | `backend/src/routes/hub.js:13-30,63-84` | **High** |
| 7.3 | Secrets & Tokens | `integration_tokens` encrypts tokens with AES-256-GCM + random 12-byte IV via Web Crypto and omits them in `GET /api/integrations`, though legacy `socialConnections` is deprecated | **OK** | `backend/src/utils/crypto.js:111-156`, `privyrIntegrations.js:52-70` | **Info** |
| 7.4 | Secrets & Tokens | No key rotation documentation or versioned ciphertext prefix (`v1:iv:cipher`) for `INTEGRATION_ENCRYPTION_KEY` | **RISK** | `backend/src/utils/crypto.js:111-156` | **Low** |
| 8.1 | Backups & Recovery | Neon branch `production` exists (`curly-lab-42314311`), but no `docs/RECOVERY.md` runbook, PITR retention documentation, or branch-before-migration workflow exists | **RISK** | Missing `docs/RECOVERY.md` | **Medium** |
| 9.1 | Input & Output Safety | No `zod` schema validation on API endpoints; lengths, formats, and allowed character sets are unchecked across `api.js`, `hub.js`, `integrations.js` | **BROKEN** | `backend/src/routes/*.js` (`zod` not installed in `backend/package.json`) | **High** |
| 9.2 | Input & Output Safety | All Neon queries in `neon.js` use parameterized `$1, $2` bindings | **OK** | `backend/src/db/neon.js:187-368` | **Info** |
| 9.3 | Input & Output Safety | `oauth.js` returns raw `err.message` via `res.send("OAuth Authorization failed: " + err.message)` (unescaped text/HTML reflection risk) and CSV export lacks formula-injection escaping (`=`, `+`, `-`, `@`) | **RISK** | `backend/src/routes/oauth.js:186`, `backend/src/routes/api.js:217-222` | **Medium** |
| 9.4 | Input & Output Safety | Missing structured JSON request logging with `requestId` correlation | **RISK** | `backend/src/app.js`, `backend/src/worker.js` | **Medium** |
