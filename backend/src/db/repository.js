import { isNeonConfigured, runInTenantTransaction, runSystemTransaction } from "./neon.js";

async function insertLeadRow(client, orgId, lead) {
  await client.query(
    `INSERT INTO leads (
      id, organization_id, name, phone, phone_e164, email, company, city, job_title, website, message,
      source, source_provider, source_platform, external_lead_id, campaign_id, campaign_name, form_id,
      status, priority, value, assigned_to, calls_count, tags, assignment_history, metadata, raw_payload,
      is_test, ai_score, last_contacted_at, created_at, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
      $12,$13,$14,$15,$16,$17,$18,
      $19,$20,$21,$22,$23,$24::jsonb,$25::jsonb,$26::jsonb,$27::jsonb,
      $28,$29,$30::timestamptz,COALESCE($31::timestamptz, NOW()),COALESCE($32::timestamptz, NOW())
    )
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      phone = EXCLUDED.phone,
      phone_e164 = EXCLUDED.phone_e164,
      email = EXCLUDED.email,
      company = EXCLUDED.company,
      city = EXCLUDED.city,
      status = EXCLUDED.status,
      priority = EXCLUDED.priority,
      value = EXCLUDED.value,
      assigned_to = EXCLUDED.assigned_to,
      calls_count = EXCLUDED.calls_count,
      assignment_history = EXCLUDED.assignment_history,
      last_contacted_at = EXCLUDED.last_contacted_at,
      ai_score = EXCLUDED.ai_score,
      updated_at = NOW()`,
    [
      lead.id,
      orgId,
      lead.name || lead.full_name || "Lead",
      lead.phone || "",
      lead.phoneE164 || lead.phone || "",
      lead.email || "",
      lead.company || "Individual / Self",
      lead.city || "Direct Inbound",
      lead.job_title || "",
      lead.website || "",
      lead.message || "",
      lead.source || "Website",
      lead.source_provider || lead.source_platform || "website",
      lead.source_platform || lead.source_provider || "website",
      lead.external_lead_id || null,
      lead.campaign_id || null,
      lead.campaign_name || lead.sourceCampaign || "Default Campaign",
      lead.form_id || lead.source_form_id || null,
      lead.status || "New",
      lead.priority || "Medium",
      Number(lead.value) || 0,
      lead.assignedTo || lead.assigned_employee_id || null,
      Number(lead.callsCount) || 0,
      JSON.stringify(lead.tags || []),
      JSON.stringify(lead.assignment_history || []),
      JSON.stringify(lead.metadata || {}),
      JSON.stringify(lead.raw_payload || {}),
      Boolean(lead.isTest),
      lead.aiScore ?? null,
      lead.lastContactedAt || null,
      lead.createdAt || null,
      lead.updatedAt || null
    ]
  );
}

async function insertActivityRow(client, orgId, act) {
  if (!act || !act.leadId) return;
  await client.query(
    `INSERT INTO lead_activities (
      id, organization_id, lead_id, lead_name, user_id, user_name, user_role,
      action_type, title, description, badge_color, metadata, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,COALESCE($13::timestamptz, NOW()))
    ON CONFLICT (id) DO NOTHING`,
    [
      act.id,
      orgId,
      act.leadId,
      act.leadName || "",
      act.userId || null,
      act.userName || "",
      act.userRole || "",
      act.actionType || "ACTIVITY",
      act.title || "Activity",
      act.description || "",
      act.badgeColor || "primary",
      JSON.stringify(act.metadata || {}),
      act.timestamp || null
    ]
  );
}

async function insertNotificationRow(client, orgId, notif) {
  if (!notif) return;
  await client.query(
    `INSERT INTO notifications (id, organization_id, user_id, title, message, lead_id, type, read, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9::timestamptz, NOW()))
     ON CONFLICT (id) DO UPDATE SET read = EXCLUDED.read`,
    [
      notif.id,
      orgId,
      notif.userId || null,
      notif.title || "Notification",
      notif.message || "",
      notif.leadId || null,
      notif.type || "info",
      Boolean(notif.read),
      notif.timestamp || null
    ]
  );
}

export async function dbSeedStoreIfEmpty(snapshot) {
  if (!isNeonConfigured()) return;
  await runSystemTransaction(async (client) => {
    for (const org of snapshot.organizations || []) {
      await client.query(
        `INSERT INTO organizations (id, name, public_key, webhook_signing_secret, default_country, timezone, settings, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,COALESCE($8::timestamptz,NOW()),NOW())
         ON CONFLICT (id) DO NOTHING`,
        [org.id, org.name, org.public_key, org.webhook_signing_secret || "", org.default_country || "IN", org.timezone || "Asia/Kolkata", JSON.stringify(org.settings || {}), org.created_at || null]
      );
    }
    for (const u of snapshot.users || []) {
      await client.query(
        `INSERT INTO users (id, organization_id, name, email, password_hash, role, title, avatar, phone, team, status, capacity, metrics)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           password_hash = COALESCE(users.password_hash, EXCLUDED.password_hash)`,
        [u.id, u.organization_id || u.org_id || "default_tenant", u.name, u.email.toLowerCase(), u.password_hash || null, u.role, u.title || "", u.avatar || "", u.phone || "", u.team || "", u.status || "active", u.capacity || 25, JSON.stringify(u.metrics || {})]
      );
    }
    for (const t of snapshot.teams || []) {
      await client.query(
        `INSERT INTO teams (id, organization_id, team_name, team_leader, members, region, target_revenue, current_revenue)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8)
         ON CONFLICT (id) DO NOTHING`,
        [t.id, t.organization_id || t.org_id || "default_tenant", t.teamName, t.teamLeader || null, JSON.stringify(t.members || []), t.region || "General", Number(t.targetRevenue) || 0, Number(t.currentRevenue) || 0]
      );
    }
    for (const r of snapshot.assignmentRules || []) {
      await client.query(
        `INSERT INTO assignment_rules (id, organization_id, name, priority, condition, action, enabled)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)
         ON CONFLICT (id) DO NOTHING`,
        [r.id, r.organization_id || r.org_id || "default_tenant", r.name, r.priority || 10, JSON.stringify(r.condition || {}), JSON.stringify(r.action || {}), Boolean(r.enabled)]
      );
    }
    for (const c of snapshot.connections || []) {
      await client.query(
        `INSERT INTO integration_connections (id, organization_id, type, name, category, description, config, secret_hash, status, lead_count)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)
         ON CONFLICT (id) DO NOTHING`,
        [c.id, c.org_id || c.organization_id || "default_tenant", c.type, c.name, c.category || "Automation", c.description || "", JSON.stringify(c.config || {}), c.secret || null, c.status || "not_connected", Number(c.lead_count) || 0]
      );
    }
  });
}

export async function dbEnsureOrg(org) {
  if (!isNeonConfigured()) return;
  await runSystemTransaction(async (client) => {
    await client.query(
      `INSERT INTO organizations (id, name, public_key, webhook_signing_secret, default_country, timezone, settings, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,COALESCE($8::timestamptz,NOW()),NOW())
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         default_country = EXCLUDED.default_country,
         settings = EXCLUDED.settings,
         updated_at = NOW()`,
      [org.id, org.name, org.public_key, org.webhook_signing_secret || "", org.default_country || "IN", org.timezone || "Asia/Kolkata", JSON.stringify(org.settings || {}), org.created_at || null]
    );
  });
}

export async function dbRegisterOrgAndAdmin(org, user) {
  if (!isNeonConfigured()) return;
  await runSystemTransaction(async (client) => {
    await client.query(
      `INSERT INTO organizations (id, name, public_key, webhook_signing_secret, default_country, timezone, settings)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [org.id, org.name, org.public_key, org.webhook_signing_secret, org.default_country || "IN", org.timezone || "Asia/Kolkata", JSON.stringify(org.settings || {})]
    );
    await client.query("SELECT set_config('app.bypass_rls', 'off', true)");
    await client.query("SELECT set_config('app.current_org_id', $1, true)", [org.id]);
    await client.query(
      `INSERT INTO users (id, organization_id, name, email, password_hash, role, title, avatar, phone, team, status, capacity, metrics)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)`,
      [user.id, org.id, user.name, user.email.toLowerCase(), user.password_hash, user.role, user.title || "Admin", user.avatar || "", user.phone || "", user.team || "Executive", "active", 25, JSON.stringify(user.metrics || {})]
    );
  });
}

export async function dbFindUserByEmail(email) {
  if (!isNeonConfigured()) return null;
  return runSystemTransaction(async (client) => {
    const res = await client.query("SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1", [email]);
    return res.rows[0] || null;
  });
}

export async function dbFindUserById(orgId, userId) {
  if (!isNeonConfigured()) return null;
  return runInTenantTransaction(orgId, async (client) => {
    const res = await client.query("SELECT * FROM users WHERE id = $1 AND organization_id = $2 LIMIT 1", [userId, orgId]);
    return res.rows[0] || null;
  });
}

export async function dbCreateLeadWithActivity(orgId, lead, activity = null, notification = null) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await insertLeadRow(client, orgId, lead);
    if (Array.isArray(lead.notes)) {
      for (const note of lead.notes) {
        if (note && note.id && note.text) {
          await client.query(
            `INSERT INTO lead_notes (id, organization_id, lead_id, author_id, author_name, text, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::timestamptz,NOW()))
             ON CONFLICT (id) DO NOTHING`,
            [note.id, orgId, lead.id, note.authorId || null, note.authorName || "", note.text, note.timestamp || null]
          );
        }
      }
    }
    if (activity) await insertActivityRow(client, orgId, activity);
    if (notification) await insertNotificationRow(client, orgId, notification);
  });
}

export async function dbBulkImportLeads(orgId, leadsList, bulkActivity = null, { forceFailAtIndex = -1 } = {}) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    for (let i = 0; i < leadsList.length; i++) {
      if (forceFailAtIndex === i) {
        throw new Error("Simulated mid-transaction failure for rollback verification");
      }
      await insertLeadRow(client, orgId, leadsList[i]);
    }
    if (bulkActivity) await insertActivityRow(client, orgId, bulkActivity);
  });
}

export async function dbUpdateLead(orgId, lead, expectedVersion = null) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    if (expectedVersion !== null && expectedVersion !== undefined) {
      const check = await client.query(
        "SELECT version FROM leads WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL FOR UPDATE",
        [lead.id, orgId]
      );
      if (check.rowCount === 0) throw new Error("Lead not found in organization");
      if (Number(check.rows[0].version) !== Number(expectedVersion)) {
        const err = new Error("Conflict: lead was modified by another session. Please refresh.");
        err.status = 409;
        throw err;
      }
    }
    await insertLeadRow(client, orgId, lead);
    await client.query(
      "UPDATE leads SET version = COALESCE(version, 1) + 1, updated_by = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3",
      [lead.updatedBy || null, lead.id, orgId]
    );
  });
}

export async function dbUpdateLeadStatus(orgId, lead, activity, expectedVersion = null) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    if (expectedVersion !== null && expectedVersion !== undefined) {
      const check = await client.query(
        "SELECT version FROM leads WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL FOR UPDATE",
        [lead.id, orgId]
      );
      if (check.rowCount === 0) throw new Error("Lead not found in organization");
      if (Number(check.rows[0].version) !== Number(expectedVersion)) {
        const err = new Error("Conflict: lead was modified by another session. Please refresh.");
        err.status = 409;
        throw err;
      }
    }
    const upd = await client.query(
      "UPDATE leads SET status = $1, version = COALESCE(version, 1) + 1, updated_by = $2, updated_at = NOW() WHERE id = $3 AND organization_id = $4 AND deleted_at IS NULL RETURNING id",
      [lead.status, lead.updatedBy || null, lead.id, orgId]
    );
    if (upd.rowCount === 0) throw new Error("Lead not found in organization");
    await insertActivityRow(client, orgId, activity);
  });
}

export async function dbDeleteLead(orgId, leadId, deletedBy = null) {
  if (!isNeonConfigured()) return false;
  return runInTenantTransaction(orgId, async (client) => {
    const res = await client.query(
      "UPDATE leads SET deleted_at = NOW(), deleted_by = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3 AND deleted_at IS NULL",
      [deletedBy || null, leadId, orgId]
    );
    return res.rowCount > 0;
  });
}

export async function dbHardDeleteLead(orgId, leadId) {
  if (!isNeonConfigured()) return false;
  return runInTenantTransaction(orgId, async (client) => {
    const res = await client.query("DELETE FROM leads WHERE id = $1 AND organization_id = $2", [leadId, orgId]);
    return res.rowCount > 0;
  });
}

export async function dbUpdateFollowUp(orgId, followUp) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      `UPDATE followups
       SET status = $1, scheduled_date = $2, scheduled_time = $3, notes = $4, updated_at = NOW()
       WHERE id = $5 AND organization_id = $6`,
      [followUp.status, followUp.scheduledDate, followUp.scheduledTime, followUp.notes || "", followUp.id, orgId]
    );
  });
}

export async function dbRevokeToken(tokenHash, orgId = null, userId = null, expiresAt = null) {
  if (!isNeonConfigured()) return;
  await runSystemTransaction(async (client) => {
    await client.query(
      `INSERT INTO revoked_tokens (token_hash, organization_id, user_id, expires_at)
       VALUES ($1, $2, $3, COALESCE($4::timestamptz, NOW() + INTERVAL '30 days'))
       ON CONFLICT (token_hash) DO NOTHING`,
      [tokenHash, orgId, userId, expiresAt]
    );
  });
}

export async function dbIsTokenRevoked(tokenHash) {
  if (!isNeonConfigured()) return false;
  return runSystemTransaction(async (client) => {
    const r = await client.query(
      "SELECT 1 FROM revoked_tokens WHERE token_hash = $1 AND expires_at > NOW() LIMIT 1",
      [tokenHash]
    );
    return r.rowCount > 0;
  });
}

export async function dbInvalidateUserSessions(orgId, userId) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      "UPDATE users SET session_invalidated_at = NOW(), updated_at = NOW() WHERE id = $1 AND organization_id = $2",
      [userId, orgId]
    );
  });
}

export async function dbSaveResetToken(tokenHash, orgId, userId, expiresAt) {
  if (!isNeonConfigured()) return;
  await runSystemTransaction(async (client) => {
    await client.query(
      `INSERT INTO password_reset_tokens (token_hash, organization_id, user_id, expires_at)
       VALUES ($1, $2, $3, $4::timestamptz)
       ON CONFLICT (token_hash) DO NOTHING`,
      [tokenHash, orgId, userId, expiresAt]
    );
  });
}

export async function dbConsumeResetToken(tokenHash, newPasswordHash) {
  if (!isNeonConfigured()) return null;
  return runSystemTransaction(async (client) => {
    const res = await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       RETURNING organization_id, user_id`,
      [tokenHash]
    );
    if (res.rowCount === 0) return null;
    const { organization_id, user_id } = res.rows[0];
    await client.query(
      "UPDATE users SET password_hash = $1, session_invalidated_at = NOW(), updated_at = NOW() WHERE id = $2 AND organization_id = $3",
      [newPasswordHash, user_id, organization_id]
    );
    return { organizationId: organization_id, userId: user_id };
  });
}

export async function dbLogCall(orgId, lead, note, activity) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      "UPDATE leads SET calls_count = $1, status = $2, last_contacted_at = $3::timestamptz, updated_at = NOW() WHERE id = $4 AND organization_id = $5",
      [lead.callsCount, lead.status, lead.lastContactedAt, lead.id, orgId]
    );
    if (note) {
      await client.query(
        "INSERT INTO lead_notes (id, organization_id, lead_id, author_id, author_name, text, created_at) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::timestamptz,NOW()))",
        [note.id, orgId, lead.id, note.authorId || null, note.authorName || "", note.text, note.timestamp || null]
      );
    }
    if (activity) await insertActivityRow(client, orgId, activity);
  });
}

export async function dbAddNote(orgId, lead, note, activity) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      "INSERT INTO lead_notes (id, organization_id, lead_id, author_id, author_name, text, created_at) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::timestamptz,NOW()))",
      [note.id, orgId, lead.id, note.authorId || null, note.authorName || "", note.text, note.timestamp || null]
    );
    await client.query("UPDATE leads SET updated_at = NOW() WHERE id = $1 AND organization_id = $2", [lead.id, orgId]);
    if (activity) await insertActivityRow(client, orgId, activity);
  });
}

export async function dbAddFollowUp(orgId, followUp, activity) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      `INSERT INTO followups (id, organization_id, lead_id, assigned_to, lead_name, company, user_name, scheduled_date, scheduled_time, type, title, due_at, status, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW(),$12,$13)`,
      [followUp.id, orgId, followUp.leadId, followUp.userId, followUp.leadName || "", followUp.company || "", followUp.userName || "", followUp.scheduledDate, followUp.scheduledTime, followUp.type || "Callback", `${followUp.type || "Callback"}: ${followUp.leadName || ""}`, followUp.status || "Pending", followUp.notes || ""]
    );
    if (activity) await insertActivityRow(client, orgId, activity);
  });
}

export async function dbAssignLeads(orgId, updatedLeads, activities = [], notifications = []) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    for (const lead of updatedLeads) {
      await client.query(
        "UPDATE leads SET assigned_to = $1, status = $2, assignment_history = $3::jsonb, updated_at = NOW() WHERE id = $4 AND organization_id = $5",
        [lead.assignedTo || null, lead.status, JSON.stringify(lead.assignment_history || []), lead.id, orgId]
      );
    }
    for (const act of activities) await insertActivityRow(client, orgId, act);
    for (const n of notifications) await insertNotificationRow(client, orgId, n);
  });
}

export async function dbUpsertUser(orgId, user) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      `INSERT INTO users (id, organization_id, name, email, password_hash, role, title, avatar, phone, team, status, capacity, metrics)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         email = EXCLUDED.email,
         password_hash = COALESCE(EXCLUDED.password_hash, users.password_hash),
         role = EXCLUDED.role,
         title = EXCLUDED.title,
         phone = EXCLUDED.phone,
         team = EXCLUDED.team,
         status = EXCLUDED.status,
         updated_at = NOW()`,
      [user.id, orgId, user.name, user.email.toLowerCase(), user.password_hash || null, user.role, user.title || "", user.avatar || "", user.phone || "", user.team || "", user.status || "active", user.capacity || 25, JSON.stringify(user.metrics || {})]
    );
  });
}

export async function dbDeleteUser(orgId, userId) {
  if (!isNeonConfigured()) return false;
  return runInTenantTransaction(orgId, async (client) => {
    const res = await client.query("DELETE FROM users WHERE id = $1 AND organization_id = $2", [userId, orgId]);
    return res.rowCount > 0;
  });
}

export async function dbUpsertTeam(orgId, team) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      `INSERT INTO teams (id, organization_id, team_name, team_leader, members, region, target_revenue, current_revenue)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8)
       ON CONFLICT (id) DO UPDATE SET
         team_name = EXCLUDED.team_name,
         team_leader = EXCLUDED.team_leader,
         members = EXCLUDED.members,
         region = EXCLUDED.region,
         target_revenue = EXCLUDED.target_revenue,
         updated_at = NOW()`,
      [team.id, orgId, team.teamName, team.teamLeader || null, JSON.stringify(team.members || []), team.region || "General", Number(team.targetRevenue) || 0, Number(team.currentRevenue) || 0]
    );
  });
}

export async function dbDeleteTeam(orgId, teamId) {
  if (!isNeonConfigured()) return false;
  return runInTenantTransaction(orgId, async (client) => {
    const res = await client.query("DELETE FROM teams WHERE id = $1 AND organization_id = $2", [teamId, orgId]);
    return res.rowCount > 0;
  });
}

export async function dbUpsertIntegration(orgId, integration, tokenRec = null) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      `INSERT INTO integrations (id, organization_id, provider, status, display_name, external_account_id, config, connected_by, last_synced_at, last_error, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::timestamptz,$10,COALESCE($11::timestamptz,NOW()),NOW())
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         display_name = EXCLUDED.display_name,
         external_account_id = EXCLUDED.external_account_id,
         config = EXCLUDED.config,
         last_synced_at = EXCLUDED.last_synced_at,
         last_error = EXCLUDED.last_error,
         updated_at = NOW()`,
      [integration.id, orgId, integration.provider, integration.status, integration.display_name, integration.external_account_id || null, JSON.stringify(integration.config || {}), integration.connected_by || null, integration.last_synced_at || null, integration.last_error || null, integration.created_at || null]
    );
    if (tokenRec) {
      const tokenId = tokenRec.id || `tok_${integration.id}`;
      await client.query(
        `INSERT INTO integration_tokens (id, integration_id, organization_id, encrypted_access_token, encrypted_refresh_token, expires_at, scopes, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6::timestamptz,$7::jsonb,COALESCE($8::timestamptz,NOW()),NOW())
         ON CONFLICT (integration_id) DO UPDATE SET
           encrypted_access_token = EXCLUDED.encrypted_access_token,
           encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
           expires_at = EXCLUDED.expires_at,
           scopes = EXCLUDED.scopes,
           updated_at = NOW()`,
        [tokenId, integration.id, orgId, tokenRec.encrypted_access_token || "", tokenRec.encrypted_refresh_token || null, tokenRec.expires_at || null, JSON.stringify(tokenRec.scopes || []), tokenRec.created_at || null]
      );
    }
  });
}

export async function dbDisconnectIntegration(orgId, integrationId) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      "UPDATE integrations SET status = 'disconnected', last_error = NULL, updated_at = NOW() WHERE id = $1 AND organization_id = $2",
      [integrationId, orgId]
    );
    await client.query(
      "DELETE FROM integration_tokens WHERE integration_id = $1 AND organization_id = $2",
      [integrationId, orgId]
    );
  });
}

export async function dbUpsertApiKey(orgId, keyRecord) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      `INSERT INTO api_keys (id, organization_id, name, key_hash, prefix, created_by, revoked_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz,COALESCE($8::timestamptz,NOW()))
       ON CONFLICT (id) DO UPDATE SET revoked_at = EXCLUDED.revoked_at`,
      [keyRecord.id, orgId, keyRecord.name, keyRecord.key_hash, keyRecord.prefix, keyRecord.created_by || null, keyRecord.revoked_at || null, keyRecord.created_at || null]
    );
  });
}

export async function dbSaveWebhookEvent(orgId, ev) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      `INSERT INTO webhook_events (id, provider, external_event_id, organization_id, integration_id, payload, status, attempts, next_retry_at, error, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::timestamptz,$10,COALESCE($11::timestamptz,NOW()),NOW())
       ON CONFLICT (external_event_id) DO UPDATE SET
         status = EXCLUDED.status,
         attempts = EXCLUDED.attempts,
         next_retry_at = EXCLUDED.next_retry_at,
         error = EXCLUDED.error,
         updated_at = NOW()`,
      [ev.id, ev.provider, ev.external_event_id, orgId, ev.integration_id || null, JSON.stringify(ev.payload || {}), ev.status, ev.attempts || 0, ev.next_retry_at || null, ev.error || null, ev.created_at || null]
    );
  });
}

export async function dbSaveWhatsappMessage(orgId, msg) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    await client.query(
      `INSERT INTO whatsapp_messages (id, organization_id, integration_id, lead_id, external_message_id, direction, phone_e164, message_type, template_name, body, status, error, raw_payload, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,COALESCE($14::timestamptz,NOW()))
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, error = EXCLUDED.error`,
      [msg.id, orgId, msg.integration_id || null, msg.lead_id || null, msg.external_message_id || null, msg.direction, msg.phone_e164, msg.message_type, msg.template_name || null, msg.body || "", msg.status, msg.error || null, JSON.stringify(msg.raw_payload || {}), msg.created_at || null]
    );
  });
}

export async function dbMarkNotificationRead(orgId, notifId = null) {
  if (!isNeonConfigured()) return;
  await runInTenantTransaction(orgId, async (client) => {
    if (notifId) {
      await client.query("UPDATE notifications SET read = TRUE WHERE id = $1 AND organization_id = $2", [notifId, orgId]);
    } else {
      await client.query("UPDATE notifications SET read = TRUE WHERE organization_id = $1", [orgId]);
    }
  });
}

export async function dbVerifyLeadInNeon(orgId, leadId) {
  if (!isNeonConfigured()) return null;
  return runInTenantTransaction(orgId, async (client) => {
    const res = await client.query("SELECT * FROM leads WHERE id = $1 AND organization_id = $2", [leadId, orgId]);
    return res.rows[0] || null;
  });
}

export async function dbListLeadsInNeon(orgId) {
  if (!isNeonConfigured()) return null;
  return runInTenantTransaction(orgId, async (client) => {
    const res = await client.query("SELECT * FROM leads WHERE organization_id = $1 ORDER BY created_at DESC", [orgId]);
    return res.rows;
  });
}
