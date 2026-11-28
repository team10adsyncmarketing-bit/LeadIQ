import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import dotenv from "dotenv";
import { Pool } from "@neondatabase/serverless";

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env") });

export async function runMigrationsFromDisk(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to run migrations.");
  }
  const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../migrations");
  const files = fs.readdirSync(migrationsDir)
    .filter(f => f.endsWith(".sql"))
    .sort();

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    for (const file of files) {
      const sqlText = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sqlText);
        await client.query("COMMIT");
        console.log(`✅ Applied migration: ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${file} failed: ${err.message}`);
      }
    }
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runMigrationsFromDisk()
    .then(() => {
      console.log("All Neon PostgreSQL migrations applied cleanly.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("Migration runner error:", err.message);
      process.exit(1);
    });
}
