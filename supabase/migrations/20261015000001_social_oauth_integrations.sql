-- ==============================================================================
-- LEADFLOW / LEADIQ - SOCIAL OAUTH INTEGRATIONS & AUTOMATED SOURCES
-- Version: 20261015000001
-- ==============================================================================

-- 1. Enable UUID Extension if not already enabled
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Social Connections Table (OAuth Connected Accounts)
CREATE TABLE IF NOT EXISTS social_connections (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL DEFAULT 'default_tenant',
    platform TEXT NOT NULL, -- 'facebook', 'instagram', 'whatsapp', 'linkedin', 'google'
    external_account_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    avatar_url TEXT,
    encrypted_access_token TEXT NOT NULL,
    encrypted_refresh_token TEXT,
    expires_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'connected', -- 'connected', 'needs_reconnect', 'paused', 'error'
    connected_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_social_conn_org_platform ON social_connections(org_id, platform);
CREATE INDEX IF NOT EXISTS idx_social_conn_status ON social_connections(status);

-- 3. Social Sources Table (Selected Pages, Lead Forms & WhatsApp Phone Numbers)
CREATE TABLE IF NOT EXISTS social_sources (
    id TEXT PRIMARY KEY,
    connection_id TEXT NOT NULL REFERENCES social_connections(id) ON DELETE CASCADE,
    org_id TEXT NOT NULL DEFAULT 'default_tenant',
    external_page_id TEXT,
    external_form_id TEXT NOT NULL,
    form_name TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_lead_at TIMESTAMPTZ,
    lead_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Fast lookup for inbound webhooks routing by platform form or page ID
CREATE INDEX IF NOT EXISTS idx_social_sources_form ON social_sources(external_form_id);
CREATE INDEX IF NOT EXISTS idx_social_sources_page ON social_sources(external_page_id);
CREATE INDEX IF NOT EXISTS idx_social_sources_conn ON social_sources(connection_id);

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

ALTER TABLE social_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_sources ENABLE ROW LEVEL SECURITY;

-- Policy for social_connections (Only org admins, tokens hidden via view or omitted)
CREATE POLICY "Admins can view social connections"
    ON social_connections FOR SELECT
    USING (
        (auth.jwt() ->> 'role' IN ('admin', 'super_admin') AND auth.jwt() ->> 'org_id' = org_id)
        OR auth.role() = 'service_role'
    );

CREATE POLICY "Admins can manage social connections"
    ON social_connections FOR ALL
    USING (
        (auth.jwt() ->> 'role' IN ('admin', 'super_admin') AND auth.jwt() ->> 'org_id' = org_id)
        OR auth.role() = 'service_role'
    );

-- Policy for social_sources
CREATE POLICY "Admins can view and manage social sources"
    ON social_sources FOR ALL
    USING (
        (auth.jwt() ->> 'role' IN ('admin', 'super_admin') AND auth.jwt() ->> 'org_id' = org_id)
        OR auth.role() = 'service_role'
    );
