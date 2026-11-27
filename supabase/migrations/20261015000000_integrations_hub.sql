-- ==============================================================================
-- LEADFLOW / LEADIQ - PRIVYR-STYLE INTEGRATIONS HUB SUPABASE MIGRATION
-- Version: 20261015000000
-- ==============================================================================

-- 1. Enable UUID Extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Integration Connections Table
CREATE TABLE IF NOT EXISTS integration_connections (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL DEFAULT 'default_tenant',
    type TEXT NOT NULL, -- 'universal_webhook', 'facebook_leads', 'google_sheets', 'zapier', 'website_embed', 'wordpress', 'typeform', 'calendly', 'whatsapp_click', 'call_to_lead', 'csv_import'
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Automation', -- 'Ads', 'Forms', 'Website', 'Automation', 'Messaging', 'Import'
    description TEXT,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    secret_hash TEXT,
    status TEXT NOT NULL DEFAULT 'not_connected', -- 'not_connected', 'connected', 'error'
    created_by TEXT,
    last_event_at TIMESTAMPTZ,
    lead_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for speedy org queries
CREATE INDEX IF NOT EXISTS idx_connections_org_type ON integration_connections(org_id, type);
CREATE INDEX IF NOT EXISTS idx_connections_status ON integration_connections(status);

-- 3. Integration Events Audit Table
CREATE TABLE IF NOT EXISTS integration_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    connection_id TEXT NOT NULL REFERENCES integration_connections(id) ON DELETE CASCADE,
    org_id TEXT NOT NULL DEFAULT 'default_tenant',
    status TEXT NOT NULL, -- 'success', 'failed', 'duplicate'
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    error TEXT,
    lead_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_conn ON integration_events(connection_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_org ON integration_events(org_id, created_at DESC);

-- 4. API Keys Table
CREATE TABLE IF NOT EXISTS api_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    org_id TEXT NOT NULL DEFAULT 'default_tenant',
    name TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    created_by TEXT,
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_org ON api_keys(org_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);

-- 5. Field Mappings Table
CREATE TABLE IF NOT EXISTS field_mappings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    connection_id TEXT NOT NULL UNIQUE REFERENCES integration_connections(id) ON DELETE CASCADE,
    mappings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Assignment Rules Table
CREATE TABLE IF NOT EXISTS assignment_rules (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL DEFAULT 'default_tenant',
    name TEXT NOT NULL,
    priority INT NOT NULL DEFAULT 10,
    condition JSONB NOT NULL DEFAULT '{}'::jsonb,
    action JSONB NOT NULL DEFAULT '{}'::jsonb,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assignment_rules_org ON assignment_rules(org_id, priority ASC);

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- Only admins of the same organization can manage integration resources
-- ==============================================================================

ALTER TABLE integration_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE field_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_rules ENABLE ROW LEVEL SECURITY;

-- Helper function to check if current user is admin of org
CREATE OR REPLACE FUNCTION is_org_admin(target_org_id TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN (
        auth.jwt() ->> 'role' IN ('admin', 'super_admin') 
        AND auth.jwt() ->> 'org_id' = target_org_id
    ) OR (
        auth.role() = 'service_role'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 1. Policies for integration_connections
CREATE POLICY "Admins can view org connections"
    ON integration_connections FOR SELECT
    USING (is_org_admin(org_id));

CREATE POLICY "Admins can insert org connections"
    ON integration_connections FOR INSERT
    WITH CHECK (is_org_admin(org_id));

CREATE POLICY "Admins can update org connections"
    ON integration_connections FOR UPDATE
    USING (is_org_admin(org_id));

CREATE POLICY "Admins can delete org connections"
    ON integration_connections FOR DELETE
    USING (is_org_admin(org_id));

-- 2. Policies for integration_events
CREATE POLICY "Admins can view org events"
    ON integration_events FOR SELECT
    USING (is_org_admin(org_id));

CREATE POLICY "Service can insert events"
    ON integration_events FOR INSERT
    WITH CHECK (true);

-- 3. Policies for api_keys
CREATE POLICY "Admins can view and manage api keys"
    ON api_keys FOR ALL
    USING (is_org_admin(org_id));

-- 4. Policies for field_mappings
CREATE POLICY "Admins can manage field mappings"
    ON field_mappings FOR ALL
    USING (EXISTS (
        SELECT 1 FROM integration_connections c 
        WHERE c.id = field_mappings.connection_id AND is_org_admin(c.org_id)
    ));

-- 5. Policies for assignment_rules
CREATE POLICY "Admins can manage assignment rules"
    ON assignment_rules FOR ALL
    USING (is_org_admin(org_id));
