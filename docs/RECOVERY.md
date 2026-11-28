# LeadFlow CRM — Disaster Recovery & Database Operations Runbook

## 1. Point-in-Time Recovery (PITR) & Retention Policy

LeadFlow CRM runs its primary multi-tenant PostgreSQL state on **Neon Serverless Postgres** using normalized, foreign-key-constrained tables (`001_neon_init.sql` and `002_hardening_normalized_tables_fks_rls.sql`) with PostgreSQL Row Level Security (RLS).

- **History Retention / Restore Window**:
  - Neon **Free tier**: 6 hours to 24 hours of instant point-in-time branch restore history (default 24h on newer projects; verify in Neon Console -> Project Settings -> Storage / Restore).
  - Neon **Launch / Scale tiers**: 7 to 30 days of PITR history recommended for production SaaS workloads.
- **What is backed up automatically**:
  - Every committed PostgreSQL WAL record across `organizations`, `users`, `teams`, `leads`, `lead_notes`, `lead_activities`, `followups`, `notifications`, `api_keys`, `assignment_rules`, `integrations`, `integration_tokens`, `lead_sources`, `campaigns`, `webhook_events`, `whatsapp_messages`, `integration_connections`, `integration_events`, and `field_mappings`.
  - Encrypted OAuth credentials (`integration_tokens`) are recoverable without plaintext exposure because only AES-256-GCM ciphertext (`v1:<iv>:<cipher>`) is stored in Neon; decryption requires the Cloudflare Worker secret `INTEGRATION_ENCRYPTION_KEY` / `TOKEN_ENCRYPTION_KEY`.

> [!NOTE]
> The application runtime depends purely on `DATABASE_URL`. The Neon CLI (`neon login`) is **optional** and used only by operators for branch creation, PITR inspection, or CLI-driven database administration.

---

## 2. Branch-Before-Migration Workflow (Required Before Every Schema Change)

Never apply unverified DDL directly to `production`. Always follow this sequence:

1. **Create an isolated Neon preview/migration branch** from `production` (via Neon Console -> Branches -> Create Branch, or optional `neon branches create --name migrate-YYYYMMDD --parent production`).
2. **Apply pending migrations against the branch**:
   ```bash
   # Set DATABASE_URL in shell to the branch pooled connection string
   node backend/scripts/runMigrations.js
   ```
   Wait: check the actual script filename in `backend/` (`backend/src/db/migrate.js`) — run:
   ```bash
   node backend/src/db/migrate.js
   ```
3. **Verify schema & data integrity**:
   ```bash
   node backend/scripts/checkConsistency.js
   npm test
   ```
4. **Test Worker preview against the branch** (optional isolated Cloudflare environment):
   ```bash
   cd backend
   npx wrangler secret put DATABASE_URL --env preview
   npx wrangler deploy --env preview
   ```
5. **Apply to `production` only after checks pass with 0 issues**:
   ```bash
   node backend/src/db/migrate.js
   node backend/scripts/checkConsistency.js
   ```

---

## 3. Restore Runbook (Accidental Delete, Bad Migration, or Tenant Data Corruption)

### Scenario A: Restore Whole Database to a Timestamp Before Incident
1. **Freeze mutating traffic** if corruption is ongoing (temporarily rotate or pause offending integration webhooks or deploy maintenance route).
2. **Identify exact UTC timestamp** just before the bad query or deployment (check structured Worker logs via `requestId` or `webhook_events` / `lead_activities.created_at`).
3. **Create a recovery branch at that LSN/timestamp** in Neon Console (**Branches -> Restore** or `neon branches create --name recovery-YYYYMMDD --parent production --point-in-time <ISO-timestamp>`).
4. **Verify restored data on recovery branch**:
   ```bash
   # Point temporary verification shell to recovery branch DATABASE_URL
   node backend/scripts/checkConsistency.js
   ```
   Check counts per tenant (`organizations`, `leads`, `users`).
5. **Promote or replay**:
   - **Full DB rollback**: Use Neon's **Branch Restore** on `production` to rewind `production` to the verified timestamp (Neon automatically saves a backup branch of the pre-restore state), OR update Worker secret `DATABASE_URL` to the promoted branch and redeploy Worker (`npx wrangler deploy`).
   - **Single-tenant surgical restore**: Query rows for the affected `organization_id` from the recovery branch and `INSERT ... ON CONFLICT DO UPDATE` back into `production` inside `runInTenantTransaction(orgId, ...)`.
6. **Verify post-restore health**:
   - Call `GET /health` -> confirm `database.connected === true`.
   - Run `node backend/scripts/checkConsistency.js` -> confirm `totalIssues === 0`.

### Scenario B: Cloudflare Worker / Durable Object Desync Recovery
- LeadFlow CRM treats **Neon PostgreSQL as the single source of truth**. Durable Object SQLite in `LeadFlowBackendDO` acts only as a cold-start fallback cache.
- If a DO isolate holds stale in-memory state after a manual Neon SQL intervention or restore:
  1. Deploy a Worker revision (`cd backend && npx wrangler deploy`) or trigger isolate recycle to force `loadNormalizedStateFromNeon()` on next request.
  2. Confirm via `GET /api/leads` and `GET /health`.

---

## 4. Secret & Key Rotation Recovery

- **JWT Signing Key (`JWT_SECRET`)**: Rotating invalidates existing access/refresh tokens; users re-authenticate cleanly via Email/Password or Google OAuth.
- **OAuth Encryption Keys (`INTEGRATION_ENCRYPTION_KEY` / `TOKEN_ENCRYPTION_KEY`)**: Supports comma-separated key rotation (`newHexKey,oldHexKey`). Add the new key first in the comma-separated list so existing `v1:...` ciphertexts decrypt cleanly with the old key while newly saved tokens encrypt under the primary key.
- **Database Credentials (`DATABASE_URL`)**: Rotate password in Neon Console, update `backend/.env` locally and `npx wrangler secret put DATABASE_URL` in `backend/`.
