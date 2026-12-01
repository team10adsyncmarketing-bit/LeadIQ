-- ==============================================================================
-- Migration 003: QA Hardening (Optimistic Locking, Soft Delete, Session Revocation, Indexes)
-- Safe, idempotent re-run against existing production data.
-- ==============================================================================

-- 1. Leads: optimistic locking version, soft delete, audit attribution
ALTER TABLE leads ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS deleted_by TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS updated_by TEXT;

-- 2. Users: session invalidation timestamp & audit timestamps
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_invalidated_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_by TEXT;

-- 3. Teams, followups, notes audit columns
ALTER TABLE teams ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE teams ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS updated_by TEXT;
ALTER TABLE followups ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 4. Single-use expiring password reset tokens & revoked JWT JTIs
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS revoked_tokens (
  token_hash TEXT PRIMARY KEY,
  organization_id TEXT,
  user_id TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Query performance & deduplication indexes
CREATE INDEX IF NOT EXISTS idx_leads_org_assigned_to ON leads (organization_id, assigned_to) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_org_status ON leads (organization_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_org_created_at ON leads (organization_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_org_email_lower ON leads (organization_id, lower(email)) WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> '';
CREATE INDEX IF NOT EXISTS idx_leads_org_phone ON leads (organization_id, phone) WHERE deleted_at IS NULL AND phone IS NOT NULL AND phone <> '';
CREATE INDEX IF NOT EXISTS idx_leads_org_deleted_at ON leads (organization_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_followups_org_assigned ON followups (organization_id, assigned_to, scheduled_date);

-- 6. Enable RLS on new security tables
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE revoked_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE revoked_tokens FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_org_password_reset_tokens ON password_reset_tokens;
CREATE POLICY p_org_password_reset_tokens ON password_reset_tokens
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR organization_id = current_setting('app.current_org_id', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR organization_id = current_setting('app.current_org_id', true)
  );

DROP POLICY IF EXISTS p_org_revoked_tokens ON revoked_tokens;
CREATE POLICY p_org_revoked_tokens ON revoked_tokens
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR organization_id = current_setting('app.current_org_id', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR organization_id = current_setting('app.current_org_id', true)
  );

INSERT INTO schema_migrations (version)
VALUES ('003_qa_hardening')
ON CONFLICT (version) DO NOTHING;
