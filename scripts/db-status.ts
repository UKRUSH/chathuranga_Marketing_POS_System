/**
 * Read-only check of what `npm run db:migrate` did to DATABASE_URL (or the local PGlite database):
 * lists the recorded migrations and whether the newest tables/columns really exist.
 * Run: npx tsx scripts/db-status.ts
 */
import fs from "node:fs";
import path from "node:path";

for (const file of [".env.local", ".env"]) {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}

type Q = (text: string) => Promise<Record<string, unknown>[]>;

async function main() {
  const url = process.env.DATABASE_URL?.trim();
  let query: Q;
  let close: () => Promise<void>;
  if (url) {
    const { tuneNetworkForRemoteDb } = await import("../lib/db/network");
    tuneNetworkForRemoteDb();
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 1 });
    query = async (text) => (await pool.query(text)).rows;
    close = () => pool.end();
    console.log(`Database: ${new URL(url).host}`);
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const client = await PGlite.create(path.resolve(process.env.PGLITE_DATA_DIR || ".data/pglite"));
    query = async (text) => (await client.query(text)).rows as Record<string, unknown>[];
    close = () => client.close();
    console.log("Database: local PGlite");
  }

  const journal = JSON.parse(fs.readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { tag: string; when: number }[] };
  const applied = await query(`select created_at, hash from drizzle.__drizzle_migrations order by created_at`);
  console.log(`\nMigrations in the project: ${journal.entries.length}   recorded in the database: ${applied.length}`);
  const appliedAt = new Set(applied.map((a) => Number(a.created_at)));
  for (const e of journal.entries) console.log(`  ${appliedAt.has(e.when) ? "recorded " : "MISSING  "} ${e.tag}`);
  const last = applied.at(-1);
  if (last) console.log(`Newest recorded timestamp: ${last.created_at} (project's newest: ${journal.entries.at(-1)?.when})`);

  const checks: [string, string][] = [
    ["routes table", `select to_regclass('public.routes') is not null as ok`],
    ["route_visits table", `select to_regclass('public.route_visits') is not null as ok`],
    ["routes.code", `select exists(select 1 from information_schema.columns where table_name='routes' and column_name='code') as ok`],
    ["customers.route_id", `select exists(select 1 from information_schema.columns where table_name='customers' and column_name='route_id') as ok`],
    ["customers.nic", `select exists(select 1 from information_schema.columns where table_name='customers' and column_name='nic') as ok`],
  ];
  console.log("\nIn the database:");
  for (const [label, sqlText] of checks) console.log(`  ${(await query(sqlText))[0]?.ok ? "yes" : "NO "}  ${label}`);
  await close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
