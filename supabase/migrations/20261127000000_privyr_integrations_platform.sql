-- ==============================================================================
-- LEADIQ 2.0 - PRIVYR-STYLE MULTI-TENANT INTEGRATIONS PLATFORM MIGRATION
-- Version: 20261127000000
-- Idempotent migration: safe to re-run, preserves all existing data.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------------------------
-- 1. Organizations (Multi-tenant root + Website Public Key)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    public_key TEXT UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(12), 'hex'),
    webhook_signing_secret TEXT NOT NULL DEFAULT encode(gen_random_bytes(24), 'hex'),
    default_country TEXT NOT NULL DEFAULT 'IN',
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_organizations_public_key ON organizations(public_key);

-- ------------------------------------------------------------------------------
-- 2. Integrations (Public metadata per organization + provider; NO tokens here)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS integrations (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    provider TEXT NOT NULL CHECK (
        provider IN ('meta', 'google_ads', 'whatsapp', 'exotel', 'tiktok', 'linkedin', 'website', 'google_sheets')
    ),
    status TEXT NOT NULL DEFAULT 'disconnected' CHECK (
        status IN ('connected', 'needs_reconnect', 'error', 'disconnected', 'pending_approval')
    ),
    display_name TEXT NOT NULL,
    external_account_id TEXT,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    connected_by TEXT,
    last_synced_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_integrations_org_provider ON integrations(organization_id, provider);
CREATE INDEX IF NOT EXISTS idx_integrations_org_status ON integrations(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_integrations_created_at ON integrations(created_at DESC);

-- ------------------------------------------------------------------------------
-- 3. Integration Tokens (Encrypted AES-GCM secrets; service_role ONLY)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS integration_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    integration_id TEXT NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    encrypted_access_token TEXT NOT NULL,
    encrypted_refresh_token TEXT,
    expires_at TIMESTAMPTZ,
    scopes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (integration_id)
);

CREATE INDEX IF NOT EXISTS idx_integration_tokens_org ON integration_tokens(organization_id);
CREATE INDEX IF NOT EXISTS idx_integration_tokens_expires ON integration_tokens(expires_at);

-- ------------------------------------------------------------------------------
-- 4. Lead Sources (Connected Pages, Lead Forms, Sheets, Numbers)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lead_sources (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    integration_id TEXT NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    external_page_id TEXT,
    external_form_id TEXT,
    campaign_ref TEXT,
    name TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_lead_at TIMESTAMPTZ,
    lead_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_sources_org_provider ON lead_sources(organization_id, provider);
CREATE INDEX IF NOT EXISTS idx_lead_sources_page ON lead_sources(external_page_id);
CREATE INDEX IF NOT EXISTS idx_lead_sources_form ON lead_sources(external_form_id);

-- ------------------------------------------------------------------------------
-- 5. Campaigns (External ad campaign catalog per org)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    provider TEXT NOT NULL,
    external_id TEXT NOT NULL,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, provider, external_id)
);

CREATE INDEX IF NOT EXISTS idx_campaigns_org_created ON campaigns(organization_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 6. Webhook Events (Idempotency, Queue Retries, Dead-Letter)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS webhook_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    provider TEXT NOT NULL,
    external_event_id TEXT UNIQUE NOT NULL,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    integration_id TEXT REFERENCES integrations(id) ON DELETE SET NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'failed', 'dead_letter')),
    attempts INT NOT NULL DEFAULT 0,
    next_retry_at TIMESTAMPTZ,
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_org_status ON webhook_events(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_webhook_events_org_created ON webhook_events(organization_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 7. Leads (Create if missing, or extend existing table safely)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    company TEXT,
    source TEXT NOT NULL DEFAULT 'Website',
    source_provider TEXT,
    external_lead_id TEXT,
    campaign_id TEXT,
    form_id TEXT,
    status TEXT NOT NULL DEFAULT 'New',
    priority TEXT NOT NULL DEFAULT 'Medium',
    assigned_to TEXT,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE leads ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'default_tenant';
ALTER TABLE leads ADD COLUMN IF NOT EXISTS source_provider TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS external_lead_id TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS campaign_id TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS form_id TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS uq_leads_org_provider_external_id
    ON leads(organization_id, source_provider, external_lead_id)
    WHERE source_provider IS NOT NULL AND external_lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_leads_org_created ON leads(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_org_status ON leads(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_leads_org_phone ON leads(organization_id, phone);
CREATE INDEX IF NOT EXISTS idx_leads_org_email ON leads(organization_id, email);

-- ------------------------------------------------------------------------------
-- 8. Lead Activities, Followups, Assignments, Automation Rules, WhatsApp Messages
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lead_activities (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    actor_id TEXT,
    type TEXT NOT NULL,
    description TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE lead_activities ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'default_tenant';
CREATE INDEX IF NOT EXISTS idx_lead_activities_org_created ON lead_activities(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_activities_lead ON lead_activities(lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS followups (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    assigned_to TEXT,
    title TEXT NOT NULL,
    due_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE followups ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'default_tenant';
CREATE INDEX IF NOT EXISTS idx_followups_org_status ON followups(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_followups_org_created ON followups(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS assignments (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    assigned_to TEXT,
    assigned_by TEXT,
    strategy TEXT NOT NULL DEFAULT 'round_robin',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE assignments ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'default_tenant';
CREATE INDEX IF NOT EXISTS idx_assignments_org_created ON assignments(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS automation_rules (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    name TEXT NOT NULL,
    trigger_event TEXT NOT NULL DEFAULT 'lead_created',
    conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
    actions JSONB NOT NULL DEFAULT '{}'::jsonb,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'default_tenant';
CREATE INDEX IF NOT EXISTS idx_automation_rules_org ON automation_rules(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    integration_id TEXT REFERENCES integrations(id) ON DELETE SET NULL,
    lead_id TEXT REFERENCES leads(id) ON DELETE SET NULL,
    external_message_id TEXT UNIQUE,
    direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
    phone_e164 TEXT NOT NULL,
    message_type TEXT NOT NULL DEFAULT 'text',
    template_name TEXT,
    body TEXT,
    status TEXT NOT NULL DEFAULT 'sent',
    error TEXT,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_messages_org_created ON whatsapp_messages(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_messages_lead ON whatsapp_messages(lead_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 9. Helper Functions & Row-Level Security (RLS)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION current_org_id()
RETURNS TEXT AS $$
BEGIN
    RETURN COALESCE(
        auth.jwt() ->> 'organization_id',
        auth.jwt() ->> 'org_id'
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION is_org_admin_v2(target_org_id TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN (
        auth.role() = 'service_role'
        OR (
            (auth.jwt() ->> 'role') IN ('admin', 'super_admin')
            AND current_org_id() = target_org_id
        )
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION is_org_member(target_org_id TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN (
        auth.role() = 'service_role'
        OR current_org_id() = target_org_id
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_messages ENABLE ROW LEVEL SECURITY;

-- Organizations
DROP POLICY IF EXISTS "Org members read org" ON organizations;
CREATE POLICY "Org members read org" ON organizations FOR SELECT USING (is_org_member(id));
DROP POLICY IF EXISTS "Org admins update org" ON organizations;
CREATE POLICY "Org admins update org" ON organizations FOR UPDATE USING (is_org_admin_v2(id));

-- Integrations (All org members can view non-secret status; only admins mutate)
DROP POLICY IF EXISTS "Org members read integrations" ON integrations;
CREATE POLICY "Org members read integrations" ON integrations FOR SELECT USING (is_org_member(organization_id));
DROP POLICY IF EXISTS "Org admins manage integrations" ON integrations;
CREATE POLICY "Org admins manage integrations" ON integrations FOR ALL USING (is_org_admin_v2(organization_id));

-- Integration Tokens (STRICT: service_role ONLY; never browser-readable)
DROP POLICY IF EXISTS "Service role only integration tokens" ON integration_tokens;
CREATE POLICY "Service role only integration tokens" ON integration_tokens FOR ALL USING (auth.role() = 'service_role');

-- Lead Sources
DROP POLICY IF EXISTS "Org members read lead sources" ON lead_sources;
CREATE POLICY "Org members read lead sources" ON lead_sources FOR SELECT USING (is_org_member(organization_id));
DROP POLICY IF EXISTS "Org admins manage lead sources" ON lead_sources;
CREATE POLICY "Org admins manage lead sources" ON lead_sources FOR ALL USING (is_org_admin_v2(organization_id));

-- Campaigns
DROP POLICY IF EXISTS "Org members read campaigns" ON campaigns;
CREATE POLICY "Org members read campaigns" ON campaigns FOR SELECT USING (is_org_member(organization_id));
DROP POLICY IF EXISTS "Org admins manage campaigns" ON campaigns;
CREATE POLICY "Org admins manage campaigns" ON campaigns FOR ALL USING (is_org_admin_v2(organization_id));

-- Webhook Events (Admin + service_role only)
DROP POLICY IF EXISTS "Org admins manage webhook events" ON webhook_events;
CREATE POLICY "Org admins manage webhook events" ON webhook_events FOR ALL USING (is_org_admin_v2(organization_id));

-- Leads, Activities, Followups, Assignments, Automation Rules, WhatsApp Messages
DROP POLICY IF EXISTS "Org members access leads" ON leads;
CREATE POLICY "Org members access leads" ON leads FOR ALL USING (is_org_member(organization_id));

DROP POLICY IF EXISTS "Org members access lead activities" ON lead_activities;
CREATE POLICY "Org members access lead activities" ON lead_activities FOR ALL USING (is_org_member(organization_id));

DROP POLICY IF EXISTS "Org members access followups" ON followups;
CREATE POLICY "Org members access followups" ON followups FOR ALL USING (is_org_member(organization_id));

DROP POLICY IF EXISTS "Org members access assignments" ON assignments;
CREATE POLICY "Org members access assignments" ON assignments FOR ALL USING (is_org_member(organization_id));

DROP POLICY IF EXISTS "Org admins manage automation rules" ON automation_rules;
CREATE POLICY "Org admins manage automation rules" ON automation_rules FOR ALL USING (is_org_admin_v2(organization_id));

DROP POLICY IF EXISTS "Org members access whatsapp messages" ON whatsapp_messages;
CREATE POLICY "Org members access whatsapp messages" ON whatsapp_messages FOR ALL USING (is_org_member(organization_id));
