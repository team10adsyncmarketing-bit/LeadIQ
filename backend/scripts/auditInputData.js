import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { Pool } from "@neondatabase/serverless";
import { validateFieldByType } from "../../shared/inputPolicy.js";

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env") });

const CHECKS = [
  { table: "organizations", columns: [{ col: "name", type: "label" }] },
  {
    table: "users",
    columns: [
      { col: "name", type: "name" },
      { col: "email", type: "email" },
      { col: "phone", type: "phone", optional: true },
      { col: "title", type: "label", optional: true },
      { col: "team", type: "label", optional: true }
    ]
  },
  {
    table: "teams",
    columns: [
      { col: "team_name", type: "label" },
      { col: "region", type: "label", optional: true }
    ]
  },
  {
    table: "leads",
    columns: [
      { col: "name", type: "name" },
      { col: "email", type: "email", optional: true },
      { col: "phone", type: "phone", optional: true },
      { col: "company", type: "label", optional: true },
      { col: "city", type: "label", optional: true },
      { col: "source", type: "label", optional: true },
      { col: "campaign_name", type: "label", optional: true },
      { col: "message", type: "note", optional: true }
    ]
  },
  {
    table: "lead_notes",
    columns: [
      { col: "author_name", type: "name", optional: true },
      { col: "text", type: "note" }
    ]
  },
  {
    table: "followups",
    columns: [
      { col: "lead_name", type: "name", optional: true },
      { col: "company", type: "label", optional: true },
      { col: "user_name", type: "name", optional: true },
      { col: "notes", type: "note", optional: true }
    ]
  },
  {
    table: "lead_activities",
    columns: [
      { col: "title", type: "label", optional: true },
      { col: "description", type: "note", optional: true }
    ]
  },
  {
    table: "api_keys",
    columns: [{ col: "name", type: "label" }]
  }
];

function extractOffendingChars(val, type) {
  const str = String(val ?? "");
  const chars = new Set();
  for (const ch of str) {
    const check = validateFieldByType(type, type === "phone" ? `+${ch.replace(/\+/g, "")}`.padEnd(10, "0") : ch, { required: false });
    if (!check.ok && /[\W\p{P}\p{S}\p{N}]/u.test(ch)) {
      chars.add(ch === "\n" ? "\\n" : ch === "\r" ? "\\r" : ch === "\t" ? "\\t" : ch);
    }
  }
  return Array.from(chars).slice(0, 10);
}

async function runAudit() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is missing");
    process.exit(1);
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  const findings = [];
  const byTable = {};

  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.bypass_rls', 'on', true)");

    for (const spec of CHECKS) {
      const colNames = ["id", ...spec.columns.map(c => c.col)];
      const res = await client.query(`SELECT ${colNames.join(", ")} FROM ${spec.table}`);
      byTable[spec.table] = { rowsScanned: res.rowCount, violations: 0 };

      for (const row of res.rows) {
        for (const c of spec.columns) {
          const val = row[c.col];
          if ((val === null || val === undefined || String(val).trim() === "") && c.optional) continue;
          const v = validateFieldByType(c.type, val ?? "", { required: !c.optional });
          if (!v.ok) {
            byTable[spec.table].violations += 1;
            findings.push({
              table: spec.table,
              rowId: row.id,
              column: c.col,
              rule: c.type,
              reason: v.error,
              offendingChars: extractOffendingChars(val, c.type),
              length: String(val ?? "").length
            });
          }
        }
      }
    }

    await client.query("COMMIT");
    console.log(JSON.stringify({ totalViolations: findings.length, summary: byTable, sampleFindings: findings.slice(0, 50) }, null, 2));
  } finally {
    client.release();
    await pool.end();
  }
}

runAudit().catch((err) => {
  console.error("Audit error:", err.message);
  process.exit(1);
});
