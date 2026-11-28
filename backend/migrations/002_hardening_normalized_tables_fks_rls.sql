-- ==============================================================================
-- LEADIQ 2.0 - PHASE 2 HARDENING MIGRATION
-- Version: 002
-- Adds normalized tables for all entities, foreign keys, unique constraints,
-- tenant indexes, and PostgreSQL Row Level Security (RLS).
-- Idempotent: safe to re-run without dropping existing data.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- 1. Normalized Core Tenant Tables (Previously only in app_state JSON)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    password_hash TEXT,
    role TEXT NOT NULL DEFAULT 'Sales Executive',
    title TEXT DEFAULT 'Sales Executive',
    avatar TEXT,
    phone TEXT,
    team TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    capacity INT NOT NULL DEFAULT 25,
    metrics JSONB NOT NULL DEFAULT '{"callsToday":0,"convertedMonth":0,"targetMonth":15}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, email)
);
CREATE INDEX IF NOT EXISTS idx_users_org_email ON users(organization_id, LOWER(email));
CREATE INDEX IF NOT EXISTS idx_users_org_role ON users(organization_id, role);

CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    team_name TEXT NOT NULL,
    team_leader TEXT,
    members JSONB NOT NULL DEFAULT '[]'::jsonb,
    region TEXT DEFAULT 'General',
    target_revenue NUMERIC NOT NULL DEFAULT 200000,
    current_revenue NUMERIC NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_teams_org ON teams(organization_id);

-- Extend leads with normalized columns for complete DB persistence
ALTER TABLE leads ADD COLUMN IF NOT EXISTS city TEXT DEFAULT 'Direct Inbound';
ALTER TABLE leads ADD COLUMN IF NOT EXISTS calls_count INT NOT NULL DEFAULT 0;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS assignment_history JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS phone_e164 TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS last_contacted_at TIMESTAMPTZ;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS source_platform TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS message TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS job_title TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS website TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS ai_score INT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_neon_leads_org_provider_ext
    ON leads(organization_id, source_provider, external_lead_id)
    WHERE source_provider IS NOT NULL AND external_lead_id IS NOT NULL AND external_lead_id <> '';

CREATE TABLE IF NOT EXISTS lead_notes (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    lead_id TEXT NOT NULL,
    author_id TEXT,
    author_name TEXT,
    text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_notes_org_lead ON lead_notes(organization_id, lead_id, created_at DESC);

ALTER TABLE lead_activities ADD COLUMN IF NOT EXISTS lead_name TEXT;
ALTER TABLE lead_activities ADD COLUMN IF NOT EXISTS user_name TEXT;
ALTER TABLE lead_activities ADD COLUMN IF NOT EXISTS user_role TEXT;
ALTER TABLE lead_activities ADD COLUMN IF NOT EXISTS badge_color TEXT DEFAULT 'primary';

ALTER TABLE followups ADD COLUMN IF NOT EXISTS lead_name TEXT;
ALTER TABLE followups ADD COLUMN IF NOT EXISTS company TEXT;
ALTER TABLE followups ADD COLUMN IF NOT EXISTS user_name TEXT;
ALTER TABLE followups ADD COLUMN IF NOT EXISTS scheduled_date TEXT;
ALTER TABLE followups ADD COLUMN IF NOT EXISTS scheduled_time TEXT;
ALTER TABLE followups ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'Callback';
CREATE INDEX IF NOT EXISTS idx_followups_org_user ON followups(organization_id, assigned_to);

CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    user_id TEXT,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    lead_id TEXT,
    type TEXT DEFAULT 'info',
    read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_org_created ON notifications(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    name TEXT NOT NULL,
    key_hash TEXT UNIQUE NOT NULL,
    prefix TEXT NOT NULL,
    created_by TEXT,
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_api_keys_org ON api_keys(organization_id);

CREATE TABLE IF NOT EXISTS assignment_rules (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    name TEXT NOT NULL,
    priority INT NOT NULL DEFAULT 10,
    condition JSONB NOT NULL DEFAULT '{}'::jsonb,
    action JSONB NOT NULL DEFAULT '{}'::jsonb,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_assignment_rules_org ON assignment_rules(organization_id, priority ASC);

CREATE TABLE IF NOT EXISTS integration_connections (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Automation',
    description TEXT,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    secret_hash TEXT,
    status TEXT NOT NULL DEFAULT 'not_connected',
    created_by TEXT,
    last_event_at TIMESTAMPTZ,
    lead_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_int_conn_org ON integration_connections(organization_id, type);

CREATE TABLE IF NOT EXISTS integration_events (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    connection_id TEXT NOT NULL,
    status TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    error TEXT,
    lead_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_int_events_org ON integration_events(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS field_mappings (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    connection_id TEXT NOT NULL,
    mappings JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, connection_id)
);

-- ------------------------------------------------------------------------------
-- 2. Foreign Keys (Safe idempotent creation via DO block)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    -- Ensure default_tenant exists before FK checks
    INSERT INTO organizations (id, name, public_key, webhook_signing_secret)
    VALUES ('default_tenant', 'LeadIQ Default Organization', 'org_default_public', 'whsig_default_tenant_2026')
    ON CONFLICT (id) DO NOTHING;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_users_org') THEN
        ALTER TABLE users ADD CONSTRAINT fk_users_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_teams_org') THEN
        ALTER TABLE teams ADD CONSTRAINT fk_teams_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_leads_org') THEN
        ALTER TABLE leads ADD CONSTRAINT fk_leads_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_lead_notes_lead') THEN
        ALTER TABLE lead_notes ADD CONSTRAINT fk_lead_notes_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_lead_activities_lead') THEN
        ALTER TABLE lead_activities ADD CONSTRAINT fk_lead_activities_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_followups_lead') THEN
        ALTER TABLE followups ADD CONSTRAINT fk_followups_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_integrations_org') THEN
        ALTER TABLE integrations ADD CONSTRAINT fk_integrations_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_tokens_integration') THEN
        ALTER TABLE integration_tokens ADD CONSTRAINT fk_tokens_integration FOREIGN KEY (integration_id) REFERENCES integrations(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sources_integration') THEN
        ALTER TABLE lead_sources ADD CONSTRAINT fk_sources_integration FOREIGN KEY (integration_id) REFERENCES integrations(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_campaigns_org') THEN
        ALTER TABLE campaigns ADD CONSTRAINT fk_campaigns_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_webhook_events_org') THEN
        ALTER TABLE webhook_events ADD CONSTRAINT fk_webhook_events_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_wa_messages_org') THEN
        ALTER TABLE whatsapp_messages ADD CONSTRAINT fk_wa_messages_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE NOT VALID;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 3. Row-Level Security (Defense in Depth via app.current_org_id / app.bypass_rls)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    tbl TEXT;
    tenant_tables TEXT[] := ARRAY[
        'users', 'teams', 'leads', 'lead_notes', 'lead_activities', 'followups',
        'notifications', 'api_keys', 'assignment_rules', 'integrations',
        'integration_tokens', 'lead_sources', 'campaigns', 'webhook_events',
        'whatsapp_messages', 'integration_connections', 'integration_events', 'field_mappings'
    ];
BEGIN
    FOREACH tbl IN ARRAY tenant_tables LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation_policy ON %I USING (current_setting(''app.bypass_rls'', true) = ''on'' OR organization_id = NULLIF(current_setting(''app.current_org_id'', true), '''')) WITH CHECK (current_setting(''app.bypass_rls'', true) = ''on'' OR organization_id = NULLIF(current_setting(''app.current_org_id'', true), ''''))',
            tbl
        );
    END LOOP;

    ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
    ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS org_isolation_policy ON organizations;
    CREATE POLICY org_isolation_policy ON organizations
        USING (current_setting('app.bypass_rls', true) = 'on' OR id = NULLIF(current_setting('app.current_org_id', true), ''))
        WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR id = NULLIF(current_setting('app.current_org_id', true), ''));
END $$;

INSERT INTO schema_migrations (version) VALUES ('002_hardening_normalized_tables_fks_rls')
ON CONFLICT (version) DO NOTHING;
