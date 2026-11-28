import { neon } from "@neondatabase/serverless";

let cachedSql = null;
let cachedConnStr = null;
let schemaReady = false;
let syncQueue = Promise.resolve();

export function getDatabaseUrl() {
  return (process.env.DATABASE_URL || "").trim();
}

export function isNeonConfigured() {
  const url = getDatabaseUrl();
  return Boolean(url && (url.startsWith("postgres://") || url.startsWith("postgresql://")));
}

export function getSql() {
  const url = getDatabaseUrl();
  if (!url) return null;
  if (!cachedSql || cachedConnStr !== url) {
    if (!url.includes("-pooler.")) {
      console.warn("[Neon] Notice: DATABASE_URL does not appear to use a pooled (-pooler) endpoint; pooled connections are recommended for Cloudflare Workers.");
    }
    cachedSql = neon(url);
    cachedConnStr = url;
    schemaReady = false;
  }
  return cachedSql;
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    public_key TEXT UNIQUE NOT NULL,
    webhook_signing_secret TEXT NOT NULL,
    default_country TEXT NOT NULL DEFAULT 'IN',
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS integrations (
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
  )`,
  `CREATE TABLE IF NOT EXISTS integration_tokens (
    id TEXT PRIMARY KEY,
    integration_id TEXT NOT NULL UNIQUE,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    encrypted_access_token TEXT NOT NULL,
    encrypted_refresh_token TEXT,
    expires_at TIMESTAMPTZ,
    scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS lead_sources (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    integration_id TEXT NOT NULL,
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
  )`,
  `CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    provider TEXT NOT NULL,
    external_id TEXT NOT NULL,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, provider, external_id)
  )`,
  `CREATE TABLE IF NOT EXISTS webhook_events (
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
  )`,
  `CREATE TABLE IF NOT EXISTS leads (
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
  )`,
  `CREATE TABLE IF NOT EXISTS lead_activities (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    lead_id TEXT NOT NULL,
    user_id TEXT,
    action_type TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS followups (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_tenant',
    lead_id TEXT NOT NULL,
    assigned_to TEXT,
    title TEXT NOT NULL,
    due_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS whatsapp_messages (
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
  )`
];

export async function ensureNeonSchema() {
  const sql = getSql();
  if (!sql) return false;
  if (schemaReady) return true;

  for (const stmt of SCHEMA_STATEMENTS) {
    await sql.query(stmt);
  }
  schemaReady = true;
  return true;
}

export async function loadStateFromNeon() {
  const sql = getSql();
  if (!sql) return null;
  await ensureNeonSchema();
  const rows = await sql.query("SELECT value FROM app_state WHERE key = $1", ["store_snapshot"]);
  if (rows && rows.length > 0 && rows[0].value) {
    return typeof rows[0].value === "string" ? JSON.parse(rows[0].value) : rows[0].value;
  }
  return null;
}

async function persistSnapshotAndTables(data) {
  const sql = getSql();
  if (!sql) return;
  await ensureNeonSchema();

  // 1. Persist full snapshot for instant hydration
  await sql.query(
    `INSERT INTO app_state (key, value, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    ["store_snapshot", JSON.stringify(data)]
  );

  // 2. Sync normalized relational tables for SQL querying & reporting
  for (const org of data.organizations || []) {
    await sql.query(
      `INSERT INTO organizations (id, name, public_key, webhook_signing_secret, default_country, timezone, settings, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, COALESCE($8::timestamptz, NOW()), NOW())
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         default_country = EXCLUDED.default_country,
         timezone = EXCLUDED.timezone,
         settings = EXCLUDED.settings,
         updated_at = NOW()`,
      [
        org.id,
        org.name || org.id,
        org.public_key,
        org.webhook_signing_secret || "",
        org.default_country || "IN",
        org.timezone || "Asia/Kolkata",
        JSON.stringify(org.settings || {}),
        org.created_at || null
      ]
    );
  }

  for (const integ of data.integrations || []) {
    await sql.query(
      `INSERT INTO integrations (id, organization_id, provider, status, display_name, external_account_id, config, connected_by, last_synced_at, last_error, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::timestamptz, $10, COALESCE($11::timestamptz, NOW()), NOW())
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         display_name = EXCLUDED.display_name,
         external_account_id = EXCLUDED.external_account_id,
         config = EXCLUDED.config,
         last_synced_at = EXCLUDED.last_synced_at,
         last_error = EXCLUDED.last_error,
         updated_at = NOW()`,
      [
        integ.id,
        integ.organization_id || "default_tenant",
        integ.provider,
        integ.status || "disconnected",
        integ.display_name || integ.provider,
        integ.external_account_id || null,
        JSON.stringify(integ.config || {}),
        integ.connected_by || null,
        integ.last_synced_at || null,
        integ.last_error || null,
        integ.created_at || null
      ]
    );
  }

  for (const tok of data.integrationTokens || []) {
    await sql.query(
      `INSERT INTO integration_tokens (id, integration_id, organization_id, encrypted_access_token, encrypted_refresh_token, expires_at, scopes, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::jsonb, COALESCE($8::timestamptz, NOW()), NOW())
       ON CONFLICT (integration_id) DO UPDATE SET
         encrypted_access_token = EXCLUDED.encrypted_access_token,
         encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
         expires_at = EXCLUDED.expires_at,
         scopes = EXCLUDED.scopes,
         updated_at = NOW()`,
      [
        tok.id,
        tok.integration_id,
        tok.organization_id || "default_tenant",
        tok.encrypted_access_token || "",
        tok.encrypted_refresh_token || null,
        tok.expires_at || null,
        JSON.stringify(tok.scopes || []),
        tok.created_at || null
      ]
    );
  }

  for (const lead of (data.leads || []).slice(0, 200)) {
    await sql.query(
      `INSERT INTO leads (id, organization_id, name, phone, email, company, source, source_provider, external_lead_id, campaign_id, campaign_name, form_id, status, priority, value, assigned_to, raw_payload, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, COALESCE($18::timestamptz, NOW()), NOW())
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         priority = EXCLUDED.priority,
         assigned_to = EXCLUDED.assigned_to,
         value = EXCLUDED.value,
         updated_at = NOW()`,
      [
        lead.id,
        lead.organization_id || lead.org_id || "default_tenant",
        lead.name || lead.full_name || "Lead",
        lead.phone || "",
        lead.email || "",
        lead.company || "",
        lead.source || "Website",
        lead.source_provider || lead.source_platform || null,
        lead.external_lead_id || null,
        lead.campaign_id || null,
        lead.campaign_name || lead.sourceCampaign || null,
        lead.form_id || lead.source_form_id || null,
        lead.status || "New",
        lead.priority || "Medium",
        Number(lead.value) || 0,
        lead.assignedTo || lead.assigned_employee_id || null,
        JSON.stringify(lead.raw_payload || {}),
        lead.createdAt || null
      ]
    );
  }

  for (const ev of (data.webhookEvents || []).slice(0, 100)) {
    await sql.query(
      `INSERT INTO webhook_events (id, provider, external_event_id, organization_id, integration_id, payload, status, attempts, next_retry_at, error, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9::timestamptz, $10, COALESCE($11::timestamptz, NOW()), NOW())
       ON CONFLICT (external_event_id) DO UPDATE SET
         status = EXCLUDED.status,
         attempts = EXCLUDED.attempts,
         next_retry_at = EXCLUDED.next_retry_at,
         error = EXCLUDED.error,
         updated_at = NOW()`,
      [
        ev.id,
        ev.provider,
        ev.external_event_id,
        ev.organization_id || "default_tenant",
        ev.integration_id || null,
        JSON.stringify(ev.payload || {}),
        ev.status || "received",
        ev.attempts || 0,
        ev.next_retry_at || null,
        ev.error || null,
        ev.created_at || null
      ]
    );
  }

  for (const msg of (data.whatsappMessages || []).slice(-100)) {
    await sql.query(
      `INSERT INTO whatsapp_messages (id, organization_id, integration_id, lead_id, external_message_id, direction, phone_e164, message_type, template_name, body, status, error, raw_payload, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, COALESCE($14::timestamptz, NOW()))
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         error = EXCLUDED.error`,
      [
        msg.id,
        msg.organization_id || "default_tenant",
        msg.integration_id || null,
        msg.lead_id || null,
        msg.external_message_id || null,
        msg.direction || "outbound",
        msg.phone_e164 || "",
        msg.message_type || "text",
        msg.template_name || null,
        msg.body || "",
        msg.status || "sent",
        msg.error || null,
        JSON.stringify(msg.raw_payload || {}),
        msg.created_at || null
      ]
    );
  }
}

export function enqueueNeonSync(data) {
  if (!isNeonConfigured()) return Promise.resolve();
  syncQueue = syncQueue
    .then(() => persistSnapshotAndTables(data))
    .catch((err) => {
      console.error("[Neon] Sync failed:", err.message);
    });
  return syncQueue;
}

export async function checkNeonHealth() {
  const sql = getSql();
  if (!sql) {
    return { configured: false, connected: false, provider: "local_store" };
  }
  try {
    await sql.query("SELECT 1 AS ok");
    return { configured: true, connected: true, provider: "neon_postgres" };
  } catch (err) {
    const safeMsg = String(err?.message || "Connection error").replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[REDACTED_DB_URL]");
    console.error("[Neon] Health check failed:", safeMsg);
    return { configured: true, connected: false, provider: "neon_postgres", error: safeMsg };
  }
}
