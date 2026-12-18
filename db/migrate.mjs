// Plain-SQL migration runner. No ORM, no hidden state.
//
//   node db/migrate.mjs status
//   node db/migrate.mjs create            apply every pending create_*.sql, in order
//   node db/migrate.mjs drop --yes        run drop_*.sql in reverse order (DESTRUCTIVE)
//
// Each file runs in its own transaction. Applied files are recorded in
// roadmap.schema_migrations. Requires DATABASE_URL (see .env.example).

import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, "migrations");

const command = process.argv[2];
const confirmed = process.argv.includes("--yes");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  fail("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
}

async function listFiles(prefix) {
  const files = (await readdir(migrationsDir))
    .filter((f) => f.startsWith(prefix) && f.endsWith(".sql"))
    .sort();
  return files;
}

async function appliedNames(client) {
  const { rows: exists } = await client.query(
    "SELECT to_regclass('roadmap.schema_migrations') IS NOT NULL AS ok",
  );
  if (!exists[0].ok) return new Set();
  const { rows } = await client.query("SELECT name FROM roadmap.schema_migrations");
  return new Set(rows.map((r) => r.name));
}

async function runFile(client, file, recordName) {
  const sql = await readFile(join(migrationsDir, file), "utf8");
  await client.query("BEGIN");
  try {
    await client.query(sql);
    if (recordName) {
      await client.query("INSERT INTO roadmap.schema_migrations (name) VALUES ($1)", [recordName]);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw new Error(`${file} failed and was rolled back: ${err.message}`);
  }
}

async function main() {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    if (command === "status") {
      const applied = await appliedNames(client);
      for (const file of await listFiles("create_")) {
        console.log(`${applied.has(file) ? "applied " : "pending "} ${file}`);
      }
      return;
    }

    if (command === "create") {
      const applied = await appliedNames(client);
      const pending = (await listFiles("create_")).filter((f) => !applied.has(f));
      if (pending.length === 0) {
        console.log("[db] nothing to apply; schema is up to date.");
        return;
      }
      for (const file of pending) {
        await runFile(client, file, file);
        console.log(`[db] applied ${file}`);
      }
      return;
    }

    if (command === "drop") {
      if (!confirmed) {
        fail("drop deletes all roadmap data. Re-run with --yes to confirm.");
      }
      const drops = (await listFiles("drop_")).reverse();
      for (const file of drops) {
        await runFile(client, file, null);
        console.log(`[db] dropped via ${file}`);
      }
      return;
    }

    fail("Usage: node db/migrate.mjs <status|create|drop --yes>");
  } finally {
    await client.end();
  }
}

function fail(message) {
  console.error(`[db] ${message}`);
  process.exit(1);
}

main().catch((err) => {
  console.error(`[db] ${err.message}`);
  process.exit(1);
});
