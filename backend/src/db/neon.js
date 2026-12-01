import { neon, Pool, Client } from "@neondatabase/serverless";

let cachedSql = null;
let cachedConnStr = null;
let cachedPool = null;
let cachedPoolStr = null;
let schemaReady = false;

export function getDatabaseUrl() {
  return (process.env.DATABASE_URL || "").trim();
}

export function isNeonConfigured() {
  const url = getDatabaseUrl();
  return Boolean(url && (url.startsWith("postgres://") || url.startsWith("postgresql://")));
}

export function redactDbError(err) {
  return String(err?.message || "Database error").replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[REDACTED_DB_URL]");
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

function getNodePool() {
  const url = getDatabaseUrl();
  if (!url) return null;
  if (!cachedPool || cachedPoolStr !== url) {
    cachedPool = new Pool({ connectionString: url });
    cachedPoolStr = url;
  }
  return cachedPool;
}

export async function closePool() {
  if (cachedPool) {
    try {
      await cachedPool.end();
    } catch {
      // Ignore shutdown errors
    }
    cachedPool = null;
    cachedPoolStr = null;
  }
}

/**
 * Execute an ACID PostgreSQL transaction scoped to a specific tenant (sets app.current_org_id for RLS).
 */
export async function runInTenantTransaction(organizationId, fn) {
  const url = getDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not configured.");
  }
  const orgId = String(organizationId || "");
  if (!orgId) {
    throw new Error("Tenant organizationId is required for database transactions.");
  }

  const isWorker = Boolean(globalThis.__CLOUDFLARE_WORKER__);
  const client = isWorker ? new Client(url) : await getNodePool().connect();

  if (isWorker) {
    await client.connect();
  }

  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.bypass_rls', 'off', true)");
    await client.query("SELECT set_config('app.current_org_id', $1, true)", [orgId]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback error
    }
    throw err;
  } finally {
    if (isWorker) {
      await client.end().catch(() => {});
    } else {
      client.release();
    }
  }
}

/**
 * Execute a trusted system-level transaction (e.g. login lookup, public webhook org resolution)
 * before a tenant context is established. Never pass raw unvalidated user input directly.
 */
export async function runSystemTransaction(fn) {
  const url = getDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not configured.");
  }

  const isWorker = Boolean(globalThis.__CLOUDFLARE_WORKER__);
  const client = isWorker ? new Client(url) : await getNodePool().connect();

  if (isWorker) {
    await client.connect();
  }

  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.bypass_rls', 'on', true)");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback error
    }
    throw err;
  } finally {
    if (isWorker) {
      await client.end().catch(() => {});
    } else {
      client.release();
    }
  }
}

export async function ensureNeonSchema() {
  const sql = getSql();
  if (!sql) return false;
  if (schemaReady) return true;
  // Verify schema 002 tables exist; if missing, lightweight bootstrap statements run safely
  try {
    await sql.query("SELECT 1 FROM schema_migrations WHERE version = '002_hardening_normalized_tables_fks_rls' LIMIT 1");
    schemaReady = true;
    return true;
  } catch {
    schemaReady = false;
    return false;
  }
}

export async function loadNormalizedStateFromNeon() {
  if (!isNeonConfigured()) return null;
  await ensureNeonSchema();

  return runSystemTransaction(async (client) => {
    const [
      orgsRes,
      usersRes,
      teamsRes,
      leadsRes,
      notesRes,
      actsRes,
      followUpsRes,
      notifsRes,
      keysRes,
      rulesRes,
      integsRes,
      tokensRes,
      sourcesRes,
      campaignsRes,
      whEventsRes,
      waMsgsRes,
      connsRes,
      intEventsRes,
      mappingsRes
    ] = await Promise.all([
      client.query("SELECT * FROM organizations ORDER BY created_at ASC"),
      client.query("SELECT * FROM users ORDER BY created_at ASC"),
      client.query("SELECT * FROM teams ORDER BY created_at ASC"),
      client.query("SELECT * FROM leads WHERE deleted_at IS NULL ORDER BY created_at DESC"),
      client.query("SELECT * FROM lead_notes ORDER BY created_at DESC"),
      client.query("SELECT * FROM lead_activities ORDER BY created_at DESC LIMIT 1000"),
      client.query("SELECT * FROM followups ORDER BY created_at DESC"),
      client.query("SELECT * FROM notifications ORDER BY created_at DESC LIMIT 500"),
      client.query("SELECT * FROM api_keys ORDER BY created_at DESC"),
      client.query("SELECT * FROM assignment_rules ORDER BY priority ASC"),
      client.query("SELECT * FROM integrations ORDER BY created_at ASC"),
      client.query("SELECT * FROM integration_tokens"),
      client.query("SELECT * FROM lead_sources ORDER BY created_at ASC"),
      client.query("SELECT * FROM campaigns ORDER BY created_at DESC"),
      client.query("SELECT * FROM webhook_events ORDER BY created_at DESC LIMIT 1000"),
      client.query("SELECT * FROM whatsapp_messages ORDER BY created_at ASC"),
      client.query("SELECT * FROM integration_connections ORDER BY created_at ASC"),
      client.query("SELECT * FROM integration_events ORDER BY created_at DESC LIMIT 500"),
      client.query("SELECT * FROM field_mappings")
    ]);

    if (usersRes.rows.length === 0 && leadsRes.rows.length === 0 && integsRes.rows.length === 0) {
      return null;
    }

    const notesByLead = new Map();
    for (const n of notesRes.rows) {
      if (!notesByLead.has(n.lead_id)) notesByLead.set(n.lead_id, []);
      notesByLead.get(n.lead_id).push({
        id: n.id,
        authorId: n.author_id,
        authorName: n.author_name,
        text: n.text,
        timestamp: n.created_at
      });
    }

    const leads = leadsRes.rows.map(l => ({
      id: l.id,
      _id: l.id,
      organization_id: l.organization_id,
      org_id: l.organization_id,
      tenant_id: l.organization_id,
      name: l.name,
      full_name: l.name,
      customerName: l.name,
      phone: l.phone || "",
      phoneE164: l.phone_e164 || l.phone || "",
      email: l.email || "",
      company: l.company || "Individual / Self",
      city: l.city || "Direct Inbound",
      job_title: l.job_title || "",
      website: l.website || "",
      message: l.message || "",
      source: l.source || "Website",
      leadSource: l.source || "Website",
      source_provider: l.source_provider || "website",
      source_platform: l.source_platform || l.source_provider || "website",
      external_lead_id: l.external_lead_id || "",
      campaign_id: l.campaign_id || "",
      campaign_name: l.campaign_name || "Default Campaign",
      sourceCampaign: l.campaign_name || "Default Campaign",
      form_id: l.form_id || "",
      source_form_id: l.form_id || "",
      status: l.status || "New",
      priority: l.priority || "Medium",
      value: Number(l.value) || 0,
      dealValue: Number(l.value) || 0,
      assignedTo: l.assigned_to || null,
      assigned_employee_id: l.assigned_to || null,
      callsCount: Number(l.calls_count) || 0,
      tags: Array.isArray(l.tags) ? l.tags : [],
      assignment_history: Array.isArray(l.assignment_history) ? l.assignment_history : [],
      metadata: l.metadata || {},
      raw_payload: l.raw_payload || {},
      isTest: Boolean(l.is_test),
      aiScore: l.ai_score ?? null,
      lastContactedAt: l.last_contacted_at || null,
      notes: notesByLead.get(l.id) || [],
      version: Number(l.version) || 1,
      deletedAt: l.deleted_at || null,
      createdBy: l.created_by || null,
      updatedBy: l.updated_by || null,
      createdAt: l.created_at,
      updatedAt: l.updated_at
    }));

    const fieldMappings = {};
    for (const fm of mappingsRes.rows) {
      fieldMappings[fm.connection_id] = {
        connection_id: fm.connection_id,
        organization_id: fm.organization_id,
        mappings: fm.mappings || {},
        updated_at: fm.updated_at
      };
    }

    return {
      organizations: orgsRes.rows,
      users: usersRes.rows.map(u => ({
        id: u.id,
        organization_id: u.organization_id,
        org_id: u.organization_id,
        name: u.name,
        email: u.email,
        password_hash: u.password_hash || null,
        role: u.role,
        title: u.title,
        avatar: u.avatar,
        phone: u.phone,
        team: u.team,
        status: u.status,
        capacity: u.capacity,
        sessionInvalidatedAt: u.session_invalidated_at || null,
        metrics: u.metrics || { callsToday: 0, convertedMonth: 0, targetMonth: 15 }
      })),
      teams: teamsRes.rows.map(t => ({
        id: t.id,
        organization_id: t.organization_id,
        org_id: t.organization_id,
        teamName: t.team_name,
        teamLeader: t.team_leader,
        members: Array.isArray(t.members) ? t.members : [],
        region: t.region,
        targetRevenue: Number(t.target_revenue) || 0,
        currentRevenue: Number(t.current_revenue) || 0
      })),
      leads,
      activities: actsRes.rows.map(a => ({
        id: a.id,
        organization_id: a.organization_id,
        org_id: a.organization_id,
        leadId: a.lead_id,
        leadName: a.lead_name,
        userId: a.user_id,
        userName: a.user_name,
        userRole: a.user_role,
        actionType: a.action_type,
        title: a.title,
        description: a.description,
        badgeColor: a.badge_color || "primary",
        metadata: a.metadata || {},
        timestamp: a.created_at
      })),
      followUps: followUpsRes.rows.map(f => ({
        id: f.id,
        organization_id: f.organization_id,
        org_id: f.organization_id,
        leadId: f.lead_id,
        leadName: f.lead_name,
        company: f.company,
        userId: f.assigned_to,
        userName: f.user_name,
        scheduledDate: f.scheduled_date,
        scheduledTime: f.scheduled_time,
        type: f.type,
        notes: f.notes,
        status: f.status,
        createdAt: f.created_at
      })),
      notifications: notifsRes.rows.map(n => ({
        id: n.id,
        organization_id: n.organization_id,
        org_id: n.organization_id,
        userId: n.user_id,
        title: n.title,
        message: n.message,
        leadId: n.lead_id,
        type: n.type,
        read: Boolean(n.read),
        timestamp: n.created_at
      })),
      apiKeys: keysRes.rows,
      assignmentRules: rulesRes.rows,
      integrations: integsRes.rows,
      integrationTokens: tokensRes.rows,
      leadSources: sourcesRes.rows,
      campaigns: campaignsRes.rows,
      webhookEvents: whEventsRes.rows,
      whatsappMessages: waMsgsRes.rows,
      connections: connsRes.rows,
      events: intEventsRes.rows,
      fieldMappings
    };
  });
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
    const safeMsg = redactDbError(err);
    console.error("[Neon] Health check failed:", safeMsg);
    return { configured: true, connected: false, provider: "neon_postgres", error: safeMsg };
  }
}
