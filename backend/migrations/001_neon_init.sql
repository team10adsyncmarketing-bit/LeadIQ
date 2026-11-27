-- ==============================================================================
-- LEADIQ 2.0 - NEON POSTGRES SCHEMA (Standard PostgreSQL 16+)
-- Idempotent migration: safe to run multiple times in Neon SQL Editor or CLI.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    public_key TEXT UNIQUE NOT NULL,
    webhook_signing_secret TEXT NOT NULL,
    default_country TEXT NOT NULL DEFAULT 'IN',
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_neon_orgs_public_key ON organizations(public_key);

CREATE TABLE IF NOT EXISTS integrations (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    provider TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'disconnected',
    display_name TEXT NOT NULL,
    external_account_id TEXT,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    connected_by TEXT,
    last_synced_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_neon_integrations_org_provider ON integrations(organization_id, provider);
CREATE INDEX IF NOT EXISTS idx_neon_integrations_org_status ON integrations(organization_id, status);

CREATE TABLE IF NOT EXISTS integration_tokens (
    id TEXT PRIMARY KEY,
    integration_id TEXT NOT NULL UNIQUE REFERENCES integrations(id) ON DELETE CASCADE,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    encrypted_access_token TEXT NOT NULL,
    encrypted_refresh_token TEXT,
    expires_at TIMESTAMPTZ,
    scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_neon_tokens_org ON integration_tokens(organization_id);

CREATE TABLE IF NOT EXISTS lead_sources (
    id TEXT PRIMARY KEY,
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
CREATE INDEX IF NOT EXISTS idx_neon_lead_sources_org ON lead_sources(organization_id, provider);
CREATE INDEX IF NOT EXISTS idx_neon_lead_sources_page ON lead_sources(external_page_id);
CREATE INDEX IF NOT EXISTS idx_neon_lead_sources_form ON lead_sources(external_form_id);

CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    provider TEXT NOT NULL,
    external_id TEXT NOT NULL,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, provider, external_id)
);

CREATE TABLE IF NOT EXISTS webhook_events (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    external_event_id TEXT UNIQUE NOT NULL,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    integration_id TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'received',
    attempts INT NOT NULL DEFAULT 0,
    next_retry_at TIMESTAMPTZ,
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_neon_webhook_events_org_status ON webhook_events(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_neon_webhook_events_created ON webhook_events(created_at DESC);

CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    company TEXT,
    source TEXT NOT NULL DEFAULT 'Website',
    source_provider TEXT,
    external_lead_id TEXT,
    campaign_id TEXT,
    campaign_name TEXT,
    form_id TEXT,
    status TEXT NOT NULL DEFAULT 'New',
    priority TEXT NOT NULL DEFAULT 'Medium',
    value NUMERIC NOT NULL DEFAULT 0,
    assigned_to TEXT,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_neon_leads_org_created ON leads(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_neon_leads_org_status ON leads(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_neon_leads_org_phone ON leads(organization_id, phone);
CREATE INDEX IF NOT EXISTS idx_neon_leads_org_email ON leads(organization_id, email);

CREATE TABLE IF NOT EXISTS lead_activities (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    lead_id TEXT NOT NULL,
    user_id TEXT,
    action_type TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_neon_activities_org_created ON lead_activities(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS followups (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    lead_id TEXT NOT NULL,
    assigned_to TEXT,
    title TEXT NOT NULL,
    due_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    integration_id TEXT,
    lead_id TEXT,
    external_message_id TEXT UNIQUE,
    direction TEXT NOT NULL,
    phone_e164 TEXT NOT NULL,
    message_type TEXT NOT NULL DEFAULT 'text',
    template_name TEXT,
    body TEXT,
    status TEXT NOT NULL DEFAULT 'sent',
    error TEXT,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_neon_wa_messages_lead ON whatsapp_messages(organization_id, lead_id, created_at);
