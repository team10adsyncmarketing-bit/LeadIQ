import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { Pool } from "@neondatabase/serverless";

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env") });

async function checkConsistency() {
  const dbUrl = (process.env.DATABASE_URL || "").trim();
  if (!dbUrl) {
    console.error("DATABASE_URL is not configured.");
    process.exit(1);
  }

  const pool = new Pool({ connectionString: dbUrl });
  const client = await pool.connect();
  const report = {};

  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.bypass_rls', 'on', true)");

    const checks = [
      {
        name: "orphan_leads_without_org",
        sql: "SELECT l.id, l.organization_id FROM leads l LEFT JOIN organizations o ON o.id = l.organization_id WHERE o.id IS NULL"
      },
      {
        name: "orphan_activities_without_lead",
        sql: "SELECT a.id, a.lead_id FROM lead_activities a LEFT JOIN leads l ON l.id = a.lead_id WHERE l.id IS NULL"
      },
      {
        name: "orphan_followups_without_lead",
        sql: "SELECT f.id, f.lead_id FROM followups f LEFT JOIN leads l ON l.id = f.lead_id WHERE l.id IS NULL"
      },
      {
        name: "orphan_notes_without_lead",
        sql: "SELECT n.id, n.lead_id FROM lead_notes n LEFT JOIN leads l ON l.id = n.lead_id WHERE l.id IS NULL"
      },
      {
        name: "orphan_tokens_without_integration",
        sql: "SELECT t.id, t.integration_id FROM integration_tokens t LEFT JOIN integrations i ON i.id = t.integration_id WHERE i.id IS NULL"
      },
      {
        name: "orphan_sources_without_integration",
        sql: "SELECT s.id, s.integration_id FROM lead_sources s LEFT JOIN integrations i ON i.id = s.integration_id WHERE i.id IS NULL"
      },
      {
        name: "duplicate_external_leads",
        sql: "SELECT organization_id, source_provider, external_lead_id, COUNT(*)::int AS cnt FROM leads WHERE source_provider IS NOT NULL AND external_lead_id IS NOT NULL AND external_lead_id <> '' GROUP BY 1,2,3 HAVING COUNT(*) > 1"
      },
      {
        name: "leads_missing_org_id",
        sql: "SELECT id FROM leads WHERE organization_id IS NULL OR organization_id = ''"
      }
    ];

    let totalIssues = 0;
    for (const c of checks) {
      const res = await client.query(c.sql);
      report[c.name] = { count: res.rows.length, rows: res.rows.slice(0, 20) };
      totalIssues += res.rows.length;
    }

    await client.query("COMMIT");
    console.log(JSON.stringify({ totalIssues, report }, null, 2));
  } finally {
    client.release();
    await pool.end();
  }
}

checkConsistency().catch((err) => {
  console.error("Consistency check failed:", err.message);
  process.exit(1);
});
